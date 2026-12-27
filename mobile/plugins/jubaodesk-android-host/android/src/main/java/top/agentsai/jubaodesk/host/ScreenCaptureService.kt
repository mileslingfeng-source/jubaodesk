package top.agentsai.jubaodesk.host

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.util.DisplayMetrics
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max
import kotlin.math.min

class ScreenCaptureService : Service() {

    companion object {
        const val ACTION_START = "top.agentsai.jubaodesk.host.ACTION_START"
        const val ACTION_STOP = "top.agentsai.jubaodesk.host.ACTION_STOP"

        const val EXTRA_RESULT_CODE = "resultCode"
        const val EXTRA_RESULT_DATA = "resultData"
        const val EXTRA_WS_BASE = "wsBase"
        const val EXTRA_DEVICE_ID = "deviceId"
        const val EXTRA_HOST_SECRET = "hostSecret"
        const val EXTRA_QUALITY = "quality"
        const val EXTRA_APP_VERSION = "appVersion"

        private const val CHANNEL_ID = "jubaodesk_screen_host"
        private const val NOTIFICATION_ID = 26088
        private const val MAX_IN_FLIGHT_FRAMES = 2
        private const val ACK_TIMEOUT_MS = 1500L

        @Volatile
        var isHosting: Boolean = false
            private set

        @Volatile
        var isControlling: Boolean = false
            private set

        @Volatile
        var activeControllerName: String = ""
            private set

        @Volatile
        var stateListener: ((Boolean, Boolean, String, String?) -> Unit)? = null

        fun emitState(hosting: Boolean, controlling: Boolean, controllerName: String, error: String? = null) {
            isHosting = hosting
            isControlling = controlling
            activeControllerName = controllerName
            stateListener?.invoke(hosting, controlling, controllerName, error)
        }
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private var captureThread: HandlerThread? = null
    private var captureHandler: Handler? = null

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null

    private var wsClient: OkHttpClient? = null
    private var webSocket: WebSocket? = null
    private var reconnectRunnable: Runnable? = null
    private var reconnectDelayMs = 1500L
    private var stopped = false

    private var wsBase: String = "wss://desk.agentsai.top"
    private var deviceId: String = ""
    private var hostSecret: String = ""
    private var appVersion: String = "1.8.8"

    @Volatile
    private var quality: String = "auto"

    @Volatile
    private var streaming: Boolean = false

    @Volatile
    private var streamMode: String = "desktop"

    private val inFlightFrames = AtomicInteger(0)

    @Volatile
    private var lastFrameSentAt: Long = 0L

    private var captureWidth = 720
    private var captureHeight = 1280
    private var captureDpi = 240
    private var jpegQuality = 60

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent == null || intent.action == ACTION_STOP) {
            stopSelfCleanly(null)
            return START_NOT_STICKY
        }

        if (intent.action == ACTION_START) {
            stopped = false
            wsBase = intent.getStringExtra(EXTRA_WS_BASE) ?: "wss://desk.agentsai.top"
            deviceId = intent.getStringExtra(EXTRA_DEVICE_ID) ?: ""
            hostSecret = intent.getStringExtra(EXTRA_HOST_SECRET) ?: ""
            quality = intent.getStringExtra(EXTRA_QUALITY) ?: "auto"
            appVersion = intent.getStringExtra(EXTRA_APP_VERSION) ?: "1.8.8"

            val resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
            @Suppress("DEPRECATION")
            val resultData: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
            } else {
                intent.getParcelableExtra(EXTRA_RESULT_DATA)
            }

            if (deviceId.length < 6 || hostSecret.length < 16 || resultData == null) {
                stopSelfCleanly("缺少有效的屏幕共享授权参数")
                return START_NOT_STICKY
            }

            startForegroundNotification()
            initCaptureThread()

            try {
                val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                mediaProjection?.stop()
                mediaProjection = mpm.getMediaProjection(resultCode, resultData)
                mediaProjection?.registerCallback(object : MediaProjection.Callback() {
                    override fun onStop() {
                        stopSelfCleanly("系统已停止屏幕共享")
                    }
                }, mainHandler)
            } catch (e: Throwable) {
                stopSelfCleanly("启动屏幕捕获失败：${e.message ?: "权限被拒绝"}")
                return START_NOT_STICKY
            }

            emitState(true, false, "", null)
            connectWebSocket()
        }

        return START_STICKY
    }

    private fun startForegroundNotification() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "JubaoDesk 屏幕共享",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "用于保持远程协助期间的屏幕共享与后台控制连接"
            }
            nm.createNotificationChannel(channel)
        }

        val stopIntent = Intent(this, ScreenCaptureService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            1001,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification: Notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("JubaoDesk 远程协助 · 正在共享屏幕")
            .setContentText("本机已开启远程被控，随时可点击下方按钮停止共享")
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "停止共享", stopPending)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun initCaptureThread() {
        if (captureThread == null) {
            captureThread = HandlerThread("JubaoDeskCapture").apply { start() }
            captureHandler = Handler(captureThread!!.looper)
        }
    }

    private fun resolveQualityConfig(): Pair<Int, Int> {
        return when (quality) {
            "speed" -> Pair(540, 45)
            "best" -> Pair(1080, 72)
            else -> Pair(720, 60)
        }
    }

    private fun startCapturePipeline() {
        val mp = mediaProjection ?: return
        stopCapturePipeline()

        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val metrics = DisplayMetrics()
        @Suppress("DEPRECATION")
        wm.defaultDisplay.getRealMetrics(metrics)
        val rawW = max(1, metrics.widthPixels)
        val rawH = max(1, metrics.heightPixels)
        captureDpi = max(120, metrics.densityDpi)

        val (targetShortEdge, q) = resolveQualityConfig()
        jpegQuality = q
        val shortEdge = min(rawW, rawH)
        val scale = if (shortEdge > targetShortEdge) targetShortEdge.toFloat() / shortEdge.toFloat() else 1f
        captureWidth = max(2, ((rawW * scale).toInt() / 2) * 2)
        captureHeight = max(2, ((rawH * scale).toInt() / 2) * 2)

        inFlightFrames.set(0)
        lastFrameSentAt = 0L

        val reader = ImageReader.newInstance(captureWidth, captureHeight, PixelFormat.RGBA_8888, 2)
        imageReader = reader
        reader.setOnImageAvailableListener({ r ->
            val img = try {
                r.acquireLatestImage()
            } catch (_: Throwable) {
                null
            } ?: return@setOnImageAvailableListener

            try {
                if (!streaming || stopped) return@setOnImageAvailableListener
                val ws = webSocket ?: return@setOnImageAvailableListener

                val now = System.currentTimeMillis()
                if (inFlightFrames.get() >= MAX_IN_FLIGHT_FRAMES) {
                    if (now - lastFrameSentAt > ACK_TIMEOUT_MS) {
                        inFlightFrames.set(0)
                    } else {
                        return@setOnImageAvailableListener
                    }
                }

                val plane = img.planes[0]
                val buffer = plane.buffer
                val pixelStride = plane.pixelStride
                val rowStride = plane.rowStride
                val rowPadding = rowStride - pixelStride * captureWidth
                val bitmapWidth = captureWidth + rowPadding / pixelStride

                val rawBitmap = Bitmap.createBitmap(bitmapWidth, captureHeight, Bitmap.Config.ARGB_8888)
                rawBitmap.copyPixelsFromBuffer(buffer)
                val cropped = if (bitmapWidth != captureWidth) {
                    Bitmap.createBitmap(rawBitmap, 0, 0, captureWidth, captureHeight).also {
                        rawBitmap.recycle()
                    }
                } else {
                    rawBitmap
                }

                val baos = ByteArrayOutputStream(32 * 1024)
                cropped.compress(Bitmap.CompressFormat.JPEG, jpegQuality, baos)
                cropped.recycle()
                val jpegBytes = baos.toByteArray()

                if (ws.send(jpegBytes.toByteString(0, jpegBytes.size))) {
                    inFlightFrames.incrementAndGet()
                    lastFrameSentAt = now
                }
            } catch (_: Throwable) {
                // drop single corrupted frame
            } finally {
                try {
                    img.close()
                } catch (_: Throwable) {
                    // ignore
                }
            }
        }, captureHandler)

        virtualDisplay = mp.createVirtualDisplay(
            "JubaoDeskVirtualDisplay",
            captureWidth,
            captureHeight,
            captureDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            reader.surface,
            null,
            captureHandler
        )
    }

    private fun stopCapturePipeline() {
        try {
            virtualDisplay?.release()
        } catch (_: Throwable) {
            // ignore
        }
        virtualDisplay = null
        try {
            imageReader?.setOnImageAvailableListener(null, null)
            imageReader?.close()
        } catch (_: Throwable) {
            // ignore
        }
        imageReader = null
        inFlightFrames.set(0)
    }

    private fun connectWebSocket() {
        if (stopped) return
        cancelReconnect()
        try {
            webSocket?.close(1000, "reconnect")
        } catch (_: Throwable) {
            // ignore
        }

        if (wsClient == null) {
            wsClient = OkHttpClient.Builder()
                .pingInterval(25, TimeUnit.SECONDS)
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(0, TimeUnit.MILLISECONDS)
                .build()
        }

        val cleanBase = wsBase.trimEnd('/')
        val encodedSecret = URLEncoder.encode(hostSecret, "UTF-8")
        val wsUrl = "$cleanBase/ws/mobile?role=host&deviceId=$deviceId&hostSecret=$encodedSecret&deviceType=android"

        val req = Request.Builder()
            .url(wsUrl)
            .header("User-Agent", "JubaoDesk-Mobile/$appVersion")
            .build()

        webSocket = wsClient!!.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                reconnectDelayMs = 1500L
            }

            override fun onMessage(ws: WebSocket, text: String) {
                handleControlMessage(ws, text)
            }

            override fun onMessage(ws: WebSocket, bytes: ByteString) {
                // Host does not expect binary from controller
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                if (webSocket === ws) {
                    streaming = false
                    stopCapturePipeline()
                    if (!stopped) {
                        emitState(true, false, "", null)
                        scheduleReconnect()
                    }
                }
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                if (webSocket === ws) {
                    streaming = false
                    stopCapturePipeline()
                    if (!stopped) {
                        emitState(true, false, "", null)
                        scheduleReconnect()
                    }
                }
            }
        })
    }

    private fun handleControlMessage(ws: WebSocket, text: String) {
        val msg = try {
            JSONObject(text)
        } catch (_: Throwable) {
            return
        }

        when (msg.optString("type")) {
            "ping" -> {
                ws.send("""{"type":"pong"}""")
            }
            "session_start" -> {
                streamMode = msg.optString("mode", "desktop")
                val reqQuality = msg.optString("quality", "")
                if (reqQuality in listOf("auto", "best", "speed")) {
                    quality = reqQuality
                }
                val ctrlName = msg.optString("clientName", "电脑主控")
                streaming = true
                emitState(true, true, ctrlName, null)
                captureHandler?.post { startCapturePipeline() }
            }
            "session_end" -> {
                streaming = false
                emitState(true, false, "", null)
                captureHandler?.post { stopCapturePipeline() }
            }
            "quality_change" -> {
                val reqQuality = msg.optString("quality", "auto")
                if (reqQuality in listOf("auto", "best", "speed") && reqQuality != quality) {
                    quality = reqQuality
                    if (streaming) {
                        captureHandler?.post { startCapturePipeline() }
                    }
                }
            }
            "frame_ack" -> {
                val cur = inFlightFrames.decrementAndGet()
                if (cur < 0) inFlightFrames.set(0)
            }
            "tap" -> {
                if (!streaming || streamMode == "view") return
                val x = msg.optDouble("x", -1.0)
                val y = msg.optDouble("y", -1.0)
                if (x in 0.0..1.0 && y in 0.0..1.0) {
                    RemoteAccessibilityService.instance?.performTap(x, y)
                }
            }
            "long_press" -> {
                if (!streaming || streamMode == "view") return
                val x = msg.optDouble("x", -1.0)
                val y = msg.optDouble("y", -1.0)
                val dur = msg.optLong("durationMs", 650L)
                if (x in 0.0..1.0 && y in 0.0..1.0) {
                    RemoteAccessibilityService.instance?.performLongPress(x, y, dur)
                }
            }
            "swipe" -> {
                if (!streaming || streamMode == "view") return
                val x1 = msg.optDouble("x1", -1.0)
                val y1 = msg.optDouble("y1", -1.0)
                val x2 = msg.optDouble("x2", -1.0)
                val y2 = msg.optDouble("y2", -1.0)
                val dur = msg.optLong("durationMs", 260L)
                if (x1 in 0.0..1.0 && y1 in 0.0..1.0 && x2 in 0.0..1.0 && y2 in 0.0..1.0) {
                    RemoteAccessibilityService.instance?.performSwipe(x1, y1, x2, y2, dur)
                }
            }
            "nav" -> {
                if (!streaming || streamMode == "view") return
                val action = msg.optString("action", "")
                if (action.isNotEmpty()) {
                    RemoteAccessibilityService.instance?.performNav(action)
                }
            }
            "text" -> {
                if (!streaming || streamMode == "view") return
                val value = msg.optString("text", "")
                if (value.isNotEmpty()) {
                    RemoteAccessibilityService.instance?.inputText(value)
                }
            }
            "hotkey" -> {
                if (!streaming || streamMode == "view") return
                val key = msg.optString("key", "")
                if (key.isNotEmpty()) {
                    RemoteAccessibilityService.instance?.sendKey(key)
                }
            }
        }
    }

    private fun scheduleReconnect() {
        if (stopped) return
        cancelReconnect()
        val delay = reconnectDelayMs
        reconnectDelayMs = min(15_000L, (reconnectDelayMs * 1.6).toLong())
        val r = Runnable { connectWebSocket() }
        reconnectRunnable = r
        mainHandler.postDelayed(r, delay)
    }

    private fun cancelReconnect() {
        reconnectRunnable?.let { mainHandler.removeCallbacks(it) }
        reconnectRunnable = null
    }

    private fun stopSelfCleanly(error: String?) {
        stopped = true
        streaming = false
        cancelReconnect()
        try {
            webSocket?.close(1000, "host_stopped")
        } catch (_: Throwable) {
            // ignore
        }
        webSocket = null
        stopCapturePipeline()
        try {
            mediaProjection?.stop()
        } catch (_: Throwable) {
            // ignore
        }
        mediaProjection = null
        try {
            captureThread?.quitSafely()
        } catch (_: Throwable) {
            // ignore
        }
        captureThread = null
        captureHandler = null
        emitState(false, false, "", error)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    override fun onDestroy() {
        if (!stopped) {
            stopSelfCleanly(null)
        }
        super.onDestroy()
    }
}
