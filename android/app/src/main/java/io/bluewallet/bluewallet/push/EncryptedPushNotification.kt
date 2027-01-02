package io.bluewallet.bluewallet.push

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.os.Bundle
import com.wix.reactnativenotifications.core.AppLaunchHelper
import com.wix.reactnativenotifications.core.AppLifecycleFacade
import com.wix.reactnativenotifications.core.JsIOHelper
import com.wix.reactnativenotifications.core.notification.PushNotification
import org.json.JSONObject

/**
 * The notifications library asks the app for every push it gets (see MainApplication). One that came as a ciphertext
 * in `enc` is decrypted first, so from there on it is an ordinary notification: shown when the app is not on screen,
 * handed to JS when it is. Any other push goes through untouched.
 */
class EncryptedPushNotification(context: Context, bundle: Bundle, facade: AppLifecycleFacade, launchHelper: AppLaunchHelper) :
    PushNotification(context, if (bundle.containsKey("enc")) decrypted(context, bundle) else bundle, facade, launchHelper, JsIOHelper()) {

    companion object {
        // the same channel JS sets up in blue_modules/notifications.ts
        private const val CHANNEL_ID = "channel_01"

        fun decrypted(context: Context, bundle: Bundle): Bundle {
            val result = Bundle(bundle)
            val enc = result.getString("enc")
            result.remove("enc")

            val key = PushKeyStore.load(context)
            val envelope = if (enc != null && key != null) PushCrypto.envelope(enc, key) else null

            val prefs = context.getSharedPreferences(PushCrypto.GROUP, Context.MODE_PRIVATE)
            val templates = try {
                JSONObject(prefs.getString(PushCrypto.TEMPLATES_KEY, null) ?: "{}")
            } catch (_: Exception) {
                JSONObject()
            }
            val (title, body) = PushCrypto.content(envelope, templates, prefs.getString(PushCrypto.REDACTED_KEY, null) == "1")

            // JS looks for type, address, txid and hash here, same as in a push that came unencrypted
            envelope?.keys()?.forEach { name -> result.putString(name, envelope.get(name).toString()) }
            if (title.isNotEmpty()) result.putString("title", title)
            result.putString("body", body)
            result.putString("android_channel_id", CHANNEL_ID)
            ensureChannel(context)
            return result
        }

        /** JS creates the channel when it starts, but the first push may come to an app that was updated and not opened yet. */
        private fun ensureChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (manager.getNotificationChannel(CHANNEL_ID) != null) return
            manager.createNotificationChannel(NotificationChannel(CHANNEL_ID, "BlueWallet notifications", NotificationManager.IMPORTANCE_HIGH))
        }
    }
}
