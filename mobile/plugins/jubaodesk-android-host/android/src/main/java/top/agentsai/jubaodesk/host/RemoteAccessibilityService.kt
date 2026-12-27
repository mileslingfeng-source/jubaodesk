package top.agentsai.jubaodesk.host

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Path
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.util.DisplayMetrics
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.lang.ref.WeakReference
import kotlin.math.max
import kotlin.math.min

class RemoteAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        private var instanceRef: WeakReference<RemoteAccessibilityService>? = null

        @Volatile
        var isRunning: Boolean = false
            private set

        val instance: RemoteAccessibilityService?
            get() = instanceRef?.get()
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instanceRef = WeakReference(this)
        isRunning = true
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Controlled on-demand via remote commands
    }

    override fun onInterrupt() {
        // Required override
    }

    override fun onDestroy() {
        isRunning = false
        instanceRef?.clear()
        instanceRef = null
        super.onDestroy()
    }

    private fun getScreenSize(): Pair<Float, Float> {
        val wm = getSystemService(Context.WINDOW_SERVICE) as? WindowManager
        if (wm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bounds = wm.currentWindowMetrics.bounds
            if (bounds.width() > 0 && bounds.height() > 0) {
                return Pair(bounds.width().toFloat(), bounds.height().toFloat())
            }
        }
        val metrics = DisplayMetrics()
        @Suppress("DEPRECATION")
        wm?.defaultDisplay?.getRealMetrics(metrics)
        val w = if (metrics.widthPixels > 0) metrics.widthPixels.toFloat() else resources.displayMetrics.widthPixels.toFloat()
        val h = if (metrics.heightPixels > 0) metrics.heightPixels.toFloat() else resources.displayMetrics.heightPixels.toFloat()
        return Pair(max(1f, w), max(1f, h))
    }

    private fun clamp01(v: Double): Float {
        return max(0.0, min(1.0, v)).toFloat()
    }

    fun performTap(nx: Double, ny: Double): Boolean {
        val (w, h) = getScreenSize()
        val x = clamp01(nx) * w
        val y = clamp01(ny) * h
        val path = Path().apply { moveTo(x, y) }
        val stroke = GestureDescription.StrokeDescription(path, 0L, 45L)
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        return dispatchGesture(gesture, null, null)
    }

    fun performLongPress(nx: Double, ny: Double, durationMs: Long = 650L): Boolean {
        val (w, h) = getScreenSize()
        val x = clamp01(nx) * w
        val y = clamp01(ny) * h
        val clamped = max(350L, min(3000L, durationMs))
        val path = Path().apply { moveTo(x, y) }
        val stroke = GestureDescription.StrokeDescription(path, 0L, clamped)
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        return dispatchGesture(gesture, null, null)
    }

    fun performSwipe(x1: Double, y1: Double, x2: Double, y2: Double, durationMs: Long = 260L): Boolean {
        val (w, h) = getScreenSize()
        val sx = clamp01(x1) * w
        val sy = clamp01(y1) * h
        val ex = clamp01(x2) * w
        val ey = clamp01(y2) * h
        val clamped = max(80L, min(1200L, durationMs))
        val path = Path().apply {
            moveTo(sx, sy)
            lineTo(ex, ey)
        }
        val stroke = GestureDescription.StrokeDescription(path, 0L, clamped)
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        return dispatchGesture(gesture, null, null)
    }

    fun performNav(action: String): Boolean {
        return when (action.lowercase()) {
            "back" -> performGlobalAction(GLOBAL_ACTION_BACK)
            "home" -> performGlobalAction(GLOBAL_ACTION_HOME)
            "recents" -> performGlobalAction(GLOBAL_ACTION_RECENTS)
            "notifications" -> performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS)
            "lock" -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)
                } else {
                    false
                }
            }
            "vol_up" -> {
                val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
                am?.adjustVolume(AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI)
                am != null
            }
            "vol_down" -> {
                val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
                am?.adjustVolume(AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
                am != null
            }
            "enter" -> sendKey("Enter")
            "backspace" -> sendKey("Backspace")
            else -> false
        }
    }

    fun inputText(text: String): Boolean {
        if (text.isEmpty()) return false
        val focusNode = findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
        if (focusNode != null) {
            try {
                val existing = if (focusNode.text != null && focusNode.text != focusNode.hintText) {
                    focusNode.text.toString()
                } else {
                    ""
                }
                val args = Bundle().apply {
                    putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, existing + text)
                }
                if (focusNode.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) {
                    return true
                }
            } catch (_: Throwable) {
                // fallback to clipboard paste
            }
        }

        return try {
            val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            clipboard?.setPrimaryClip(ClipData.newPlainText("jubaodesk", text))
            focusNode?.performAction(AccessibilityNodeInfo.ACTION_PASTE) ?: false
        } catch (_: Throwable) {
            false
        }
    }

    fun sendKey(key: String): Boolean {
        val focusNode = findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: return false
        return when (key.lowercase()) {
            "enter" -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    focusNode.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)
                } else {
                    inputText("\n")
                }
            }
            "backspace" -> {
                val cur = focusNode.text?.toString() ?: ""
                if (cur.isEmpty()) return false
                val next = cur.dropLast(1)
                val args = Bundle().apply {
                    putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, next)
                }
                focusNode.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
            }
            else -> false
        }
    }
}
