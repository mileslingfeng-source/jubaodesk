package top.agentsai.jubaodesk.host

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.provider.Settings
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "JubaoDeskAndroidHost")
class JubaoDeskAndroidHostPlugin : Plugin() {

    private var pendingWsBase: String = "wss://desk.agentsai.top"
    private var pendingDeviceId: String = ""
    private var pendingHostSecret: String = ""
    private var pendingQuality: String = "auto"
    private var pendingAppVersion: String = "1.8.8"

    override fun load() {
        super.load()
        ScreenCaptureService.stateListener = { hosting, controlling, controllerName, error ->
            val payload = JSObject().apply {
                put("hosting", hosting)
                put("controlling", controlling)
                if (controllerName.isNotEmpty()) put("controllerName", controllerName)
                if (!error.isNullOrEmpty()) put("error", error)
            }
            notifyListeners("hostStateChange", payload)
        }
    }

    override fun handleOnDestroy() {
        ScreenCaptureService.stateListener = null
        super.handleOnDestroy()
    }

    private fun isAccessibilityEnabled(): Boolean {
        if (RemoteAccessibilityService.isRunning) return true
        return try {
            val enabled = Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            ) ?: ""
            enabled.contains(RemoteAccessibilityService::class.java.name)
        } catch (_: Throwable) {
            false
        }
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        val res = JSObject().apply {
            put("supported", true)
            put("accessibilityEnabled", isAccessibilityEnabled())
            put("hosting", ScreenCaptureService.isHosting)
            put("controlling", ScreenCaptureService.isControlling)
            if (ScreenCaptureService.activeControllerName.isNotEmpty()) {
                put("controllerName", ScreenCaptureService.activeControllerName)
            }
        }
        call.resolve(res)
    }

    @PluginMethod
    fun openAccessibilitySettings(call: PluginCall) {
        try {
            val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            call.resolve(JSObject().apply { put("opened", true) })
        } catch (e: Throwable) {
            call.reject("无法打开无障碍设置页面：${e.message ?: "未知错误"}")
        }
    }

    @PluginMethod
    fun startHost(call: PluginCall) {
        val wsBase = call.getString("wsBase", "wss://desk.agentsai.top") ?: "wss://desk.agentsai.top"
        val deviceId = (call.getString("deviceId") ?: "").replace(Regex("\\D"), "")
        val hostSecret = call.getString("hostSecret") ?: ""
        val quality = call.getString("quality", "auto") ?: "auto"
        val appVersion = call.getString("appVersion", "1.8.8") ?: "1.8.8"

        if (deviceId.length < 6 || hostSecret.length < 16) {
            call.reject("缺少有效的本机设备 ID 或通信密钥")
            return
        }

        val mpm = context.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager
        if (mpm == null) {
            call.reject("当前系统不支持屏幕共享")
            return
        }

        pendingWsBase = wsBase
        pendingDeviceId = deviceId
        pendingHostSecret = hostSecret
        pendingQuality = quality
        pendingAppVersion = appVersion

        val captureIntent = mpm.createScreenCaptureIntent()
        startActivityForResult(call, captureIntent, "handleScreenCaptureResult")
    }

    @ActivityCallback
    private fun handleScreenCaptureResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK || result.data == null) {
            call.resolve(JSObject().apply {
                put("ok", false)
                put("hosting", false)
                put("message", "已取消屏幕共享授权")
            })
            return
        }

        val svcIntent = Intent(context, ScreenCaptureService::class.java).apply {
            action = ScreenCaptureService.ACTION_START
            putExtra(ScreenCaptureService.EXTRA_RESULT_CODE, result.resultCode)
            putExtra(ScreenCaptureService.EXTRA_RESULT_DATA, result.data)
            putExtra(ScreenCaptureService.EXTRA_WS_BASE, pendingWsBase)
            putExtra(ScreenCaptureService.EXTRA_DEVICE_ID, pendingDeviceId)
            putExtra(ScreenCaptureService.EXTRA_HOST_SECRET, pendingHostSecret)
            putExtra(ScreenCaptureService.EXTRA_QUALITY, pendingQuality)
            putExtra(ScreenCaptureService.EXTRA_APP_VERSION, pendingAppVersion)
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(svcIntent)
            } else {
                context.startService(svcIntent)
            }
            call.resolve(JSObject().apply {
                put("ok", true)
                put("hosting", true)
                put("message", "已开启屏幕共享与允许被控")
            })
        } catch (e: Throwable) {
            call.reject("启动后台屏幕共享服务失败：${e.message ?: "未知错误"}")
        }
    }

    @PluginMethod
    fun stopHost(call: PluginCall) {
        try {
            val stopIntent = Intent(context, ScreenCaptureService::class.java).apply {
                action = ScreenCaptureService.ACTION_STOP
            }
            context.startService(stopIntent)
        } catch (_: Throwable) {
            // service may not be running
        }
        call.resolve(JSObject().apply { put("ok", true) })
    }
}
