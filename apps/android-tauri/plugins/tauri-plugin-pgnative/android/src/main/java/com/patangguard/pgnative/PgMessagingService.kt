package com.patangguard.pgnative

import android.app.PendingIntent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * FCM only shows notification messages by itself while the app is in the background. This posts the same
 * notification while the app is open, so a volunteer looking at the map still hears about a bird.
 */
class PgMessagingService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        val n = message.notification ?: return
        ensureRescueChannel(this)
        val launch = packageManager.getLaunchIntentForPackage(packageName)?.apply {
            addFlags(android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP or android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP)
            message.data[EXTRA_LINK]?.let { putExtra(EXTRA_LINK, it) }
        } ?: return
        val pending = PendingIntent.getActivity(
            this, message.data["caseId"].hashCode(), launch,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(applicationInfo.icon)
            .setContentTitle(n.title)
            .setContentText(n.body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        try {
            NotificationManagerCompat.from(this).notify(message.data["caseId"].hashCode(), notification)
        } catch (_: SecurityException) {
            // Notification permission was revoked; nothing to show.
        }
    }

    // A new token is picked up the next time the app starts and registers with the API.
    override fun onNewToken(token: String) = Unit
}
