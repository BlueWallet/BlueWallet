package io.bluewallet.bluewallet.push

import android.app.BroadcastOptions
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Binder
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import com.facebook.react.ReactApplication
import com.wix.reactnativenotifications.core.notification.PushNotification
import java.util.UUID

/**
 * UnifiedPush (spec AND_3.1.0) delivers pushes through an app the user picks, a "distributor", instead of Google.
 * We ask the distributor for an endpoint URL, GroundControl posts ciphertexts to that URL, and the distributor
 * hands them to the receiver below. No library: the protocol is a handful of broadcasts.
 */
object UnifiedPush {
    private const val PREFS = "unifiedpush"
    private const val DISTRIBUTOR = "distributor"
    private const val TOKEN = "token"
    private const val ENDPOINT = "endpoint"
    private const val FAILURE = "failure"

    private const val ACTION_REGISTER = "org.unifiedpush.android.distributor.REGISTER"
    private const val ACTION_UNREGISTER = "org.unifiedpush.android.distributor.UNREGISTER"
    private const val ACTION_MESSAGE_ACK = "org.unifiedpush.android.distributor.MESSAGE_ACK"
    private const val ACTION_NEW_ENDPOINT = "org.unifiedpush.android.connector.NEW_ENDPOINT"
    private const val ACTION_MESSAGE = "org.unifiedpush.android.connector.MESSAGE"
    private const val ACTION_UNREGISTERED = "org.unifiedpush.android.connector.UNREGISTERED"
    private const val ACTION_REGISTRATION_FAILED = "org.unifiedpush.android.connector.REGISTRATION_FAILED"

    /** JS hears about a new endpoint through this event; the value is the endpoint. */
    const val ENDPOINT_EVENT = "UnifiedPushEndpoint"

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** Packages of the installed distributor apps. */
    fun distributors(context: Context): List<String> =
        context.packageManager.queryBroadcastReceivers(Intent(ACTION_REGISTER), 0)
            .filter { it.activityInfo.exported && it.activityInfo.packageName != context.packageName }
            .map { it.activityInfo.packageName }
            .distinct()

    /** The endpoint the distributor gave us, if any. Throws the distributor's reason when it refused the registration. */
    fun endpoint(context: Context): String? {
        val prefs = prefs(context)
        prefs.getString(FAILURE, null)?.let { throw IllegalStateException(it) }
        // an uninstalled distributor cannot tell us that its endpoint is dead
        if (prefs.getString(DISTRIBUTOR, null) !in distributors(context)) return null
        return prefs.getString(ENDPOINT, null)
    }

    /** Asks for an endpoint; the answer comes to the receiver. `vapid` is the public key of the server that will be sending. */
    fun register(context: Context, distributor: String, vapid: String?) {
        val prefs = prefs(context)
        // one registration: asking another distributor ends the previous one. the same distributor answers with the endpoint it already gave
        if (prefs.getString(DISTRIBUTOR, null) != distributor) unregister(context)
        val token = prefs.getString(TOKEN, null) ?: UUID.randomUUID().toString()
        prefs.edit().putString(DISTRIBUTOR, distributor).putString(TOKEN, token).remove(FAILURE).commit()

        val intent = Intent(ACTION_REGISTER).setPackage(distributor)
            .putExtra("token", token)
            .putExtra("features", arrayOf("org.unifiedpush.android.distributor.feature.BYTES_MESSAGE"))
            .putExtra("application", context.packageName)
        if (vapid != null) intent.putExtra("vapid", vapid)
        send(context, intent)
    }

    fun unregister(context: Context) {
        val prefs = prefs(context)
        val distributor = prefs.getString(DISTRIBUTOR, null)
        val token = prefs.getString(TOKEN, null)
        if (distributor != null && token != null) send(context, Intent(ACTION_UNREGISTER).setPackage(distributor).putExtra("token", token))
        prefs.edit().clear().commit()
    }

    /** The distributor learns who is asking from the shared identity (Android 14+) or from a PendingIntent of ours. */
    private fun send(context: Context, intent: Intent) {
        intent.putExtra("pi", PendingIntent.getBroadcast(context, 0, Intent("org.unifiedpush.dummy_app"), PendingIntent.FLAG_IMMUTABLE))
        if (Build.VERSION.SDK_INT >= 34) {
            context.sendBroadcast(intent, null, BroadcastOptions.makeBasic().setShareIdentityEnabled(true).toBundle())
        } else {
            context.sendBroadcast(intent)
        }
    }

    class Receiver : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val prefs = prefs(context)
            // the token is a secret between us and the distributor: a broadcast without it is from somebody else
            val token = intent.getStringExtra("token") ?: return
            if (token != prefs.getString(TOKEN, null)) return

            when (intent.action) {
                ACTION_NEW_ENDPOINT -> {
                    val endpoint = intent.getStringExtra("endpoint") ?: return
                    prefs.edit().putString(ENDPOINT, endpoint).remove(FAILURE).commit()
                    acknowledge(context, intent)
                    (context.applicationContext as? ReactApplication)?.reactHost?.currentReactContext?.emitDeviceEvent(ENDPOINT_EVENT, endpoint)
                }
                ACTION_MESSAGE -> {
                    val message = intent.getByteArrayExtra("bytesMessage") ?: return
                    acknowledge(context, intent)
                    try {
                        // from here on it is the same notification as a ciphertext that came through Google
                        PushNotification.get(context, Bundle().apply { putString("enc", PushCrypto.encode(message)) }).onReceived()
                    } catch (_: Exception) {
                    }
                }
                // the registration is gone; JS asks for a new one when the app starts
                ACTION_UNREGISTERED -> prefs.edit().remove(TOKEN).remove(ENDPOINT).commit()
                ACTION_REGISTRATION_FAILED -> {
                    // an endpoint that already came wins over a late failure, and a failed token must not be used again
                    if (prefs.getString(ENDPOINT, null) != null) return
                    prefs.edit().remove(TOKEN).putString(FAILURE, intent.getStringExtra("reason") ?: "INTERNAL_ERROR").commit()
                }
            }
        }

        /** Without this the distributor may deliver again, and drops an endpoint that stays unacknowledged. */
        private fun acknowledge(context: Context, intent: Intent) {
            val id = intent.getStringExtra("id") ?: return
            val distributor = prefs(context).getString(DISTRIBUTOR, null) ?: return
            context.sendBroadcast(Intent(ACTION_MESSAGE_ACK).setPackage(distributor).putExtra("token", intent.getStringExtra("token")).putExtra("id", id))
        }
    }

    /** A distributor may bind to this for a few seconds when it hands over a message: the system then lets the app do its work. */
    class RaiseToForeground : Service() {
        override fun onBind(intent: Intent?): IBinder = Binder()
    }
}
