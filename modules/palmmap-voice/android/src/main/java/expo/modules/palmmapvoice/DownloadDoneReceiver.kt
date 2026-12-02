package expo.modules.palmmapvoice

import android.Manifest
import android.app.DownloadManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build

/**
 * "PalmMap x.y.z downloaded" posted by Android itself (author's report,
 * 2 December 2026: leaving the app mid-download, the notice never came until
 * the app was opened again). JavaScript's timers stop with the app in the
 * background, so the download's end was only seen on coming back; the system
 * tells this receiver as soon as the file is in, app open or not.
 *
 * Only a download JavaScript asked to be told about (`noticeWhenDone`) posts
 * anything. A tap opens the app with `palmmap://atualizacao`, which picks the
 * finished download up and opens the installer.
 */
class DownloadDoneReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != DownloadManager.ACTION_DOWNLOAD_COMPLETE) return
    val id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L)
    if (id < 0) return
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val stored = prefs.getString(id.toString(), null) ?: return
    prefs.edit().remove(id.toString()).apply()
    val parts = stored.split(SEPARATOR)
    if (parts.size < 4) return
    val (title, body, channelId, channelName) = parts
    if (!succeeded(context, id)) return
    post(context, id, title, body, channelId, channelName)
  }

  private fun succeeded(context: Context, id: Long): Boolean = try {
    val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
    dm.query(DownloadManager.Query().setFilterById(id))?.use { c ->
      c.moveToFirst() &&
        c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL
    } ?: false
  } catch (e: Exception) {
    false
  }

  private fun post(context: Context, id: Long, title: String, body: String, channelId: String, channelName: String) {
    try {
      if (Build.VERSION.SDK_INT >= 33 &&
        context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
      ) {
        return
      }
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(channelId) == null) {
        nm.createNotificationChannel(NotificationChannel(channelId, channelName, NotificationManager.IMPORTANCE_HIGH))
      }
      @Suppress("DEPRECATION")
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(context, channelId)
      } else {
        Notification.Builder(context)
      }
      val icon = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
        .takeIf { it != 0 } ?: context.applicationInfo.icon
      builder.setSmallIcon(icon)
        .setContentTitle(title)
        .setContentText(body)
        .setAutoCancel(true)
        .setColor(Color.parseColor("#2456A4"))
      context.packageManager.getLaunchIntentForPackage(context.packageName)?.let { launch ->
        launch.data = Uri.parse(OPEN_URL)
        launch.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or
          (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
        builder.setContentIntent(PendingIntent.getActivity(context, noticeId(id), launch, flags))
      }
      nm.notify(noticeId(id), builder.build())
    } catch (e: Exception) {
      // The download is there either way; the app's own notice comes on return.
    }
  }

  companion object {
    const val PREFS = "palmmap.descargasAviso"
    const val SEPARATOR = "\u0001"
    const val OPEN_URL = "palmmap://atualizacao"
    fun noticeId(id: Long): Int = 70_000 + (id % 10_000).toInt()
  }
}
