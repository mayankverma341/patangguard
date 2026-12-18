package com.patangguard.pgnative

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.webkit.WebView
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.firebase.messaging.FirebaseMessaging

const val CHANNEL_ID = "rescue"
const val EXTRA_LINK = "link"

/** Creates the high-importance channel rescue offers are posted to. Safe to call repeatedly. */
fun ensureRescueChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = context.getSystemService(NotificationManager::class.java)
    if (nm.getNotificationChannel(CHANNEL_ID) != null) return
    val channel = NotificationChannel(CHANNEL_ID, "Rescue alerts", NotificationManager.IMPORTANCE_HIGH).apply {
        description = "Injured birds near you that need a volunteer"
        enableVibration(true)
    }
    nm.createNotificationChannel(channel)
}

@TauriPlugin(
    permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")]
)
class NativePlugin(private val activity: Activity) : Plugin(activity) {
    /** Link from the notification that launched the app, until the web app asks for it. */
    private var pendingLink: String? = null

    override fun load(webView: WebView) {
        super.load(webView)
        ensureRescueChannel(activity)
        pendingLink = linkFrom(activity.intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val link = linkFrom(intent) ?: return
        trigger("notificationTap", JSObject().put("link", link))
    }

    /** FCM puts the message's data keys into the launch intent's extras; ours carries "link". */
    private fun linkFrom(intent: Intent?): String? =
        intent?.extras?.getString(EXTRA_LINK)?.takeIf { it.startsWith("/") }

    @Command
    fun getPushToken(invoke: Invoke) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", invoke, "notificationsCallback")
            return
        }
        fetchToken(invoke)
    }

    @PermissionCallback
    private fun notificationsCallback(invoke: Invoke) {
        if (getPermissionState("notifications") == PermissionState.GRANTED) fetchToken(invoke)
        else invoke.reject("Notification permission denied")
    }

    private fun fetchToken(invoke: Invoke) {
        FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
            if (task.isSuccessful) invoke.resolve(JSObject().put("token", task.result))
            else invoke.reject(task.exception?.message ?: "Could not get the push token")
        }
    }

    @Command
    fun takeLaunchLink(invoke: Invoke) {
        val link = pendingLink
        pendingLink = null
        invoke.resolve(JSObject().put("link", link))
    }
}
