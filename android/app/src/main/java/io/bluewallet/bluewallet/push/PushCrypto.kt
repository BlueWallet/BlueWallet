package io.bluewallet.bluewallet.push

import android.util.Base64
import org.json.JSONObject
import java.math.BigInteger
import java.security.KeyFactory
import java.security.PrivateKey
import java.security.interfaces.ECPrivateKey
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * End-to-end encryption of push notifications (RFC 8291). GroundControl encrypts to the key of this device,
 * Google delivers a ciphertext, and what is below turns it into the notification. JS takes no part: it may not be running.
 */
object PushCrypto {
    const val GROUP = "group.io.bluewallet.bluewallet"
    const val TEMPLATES_KEY = "pushTemplates"
    const val REDACTED_KEY = "pushRedacted"

    /** A notification older than this says something that is no longer news; it is shown without details. */
    private const val MAX_AGE_SECONDS = 48 * 3600L
    private const val BASE64URL = Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP

    /** `publicPoint` is the uncompressed P-256 point (65 bytes) that GroundControl knows as `p256dh`. */
    class Key(val privateKey: PrivateKey, val publicPoint: ByteArray, val auth: ByteArray) {
        val p256dh: String get() = encode(publicPoint)
        val authSecret: String get() = encode(auth)
    }

    fun encode(data: ByteArray): String = Base64.encodeToString(data, BASE64URL)

    fun decode(base64url: String): ByteArray? = try {
        Base64.decode(base64url, BASE64URL)
    } catch (_: IllegalArgumentException) {
        null
    }

    /** Decrypts one `aes128gcm` record and strips the padding. Null for anything that is not a message for this key. */
    fun decrypt(body: ByteArray, key: Key): ByteArray? {
        if (body.size <= 86 + 16 || body[20].toInt() != 65) return null
        val salt = body.copyOfRange(0, 16)
        val senderPoint = body.copyOfRange(21, 86)
        if (senderPoint[0].toInt() != 4) return null

        return try {
            val sender = KeyFactory.getInstance("EC").generatePublic(
                ECPublicKeySpec(
                    ECPoint(BigInteger(1, senderPoint.copyOfRange(1, 33)), BigInteger(1, senderPoint.copyOfRange(33, 65))),
                    (key.privateKey as ECPrivateKey).params,
                ),
            )
            val secret = KeyAgreement.getInstance("ECDH").run {
                init(key.privateKey)
                doPhase(sender, true)
                generateSecret()
            }

            val ikm = hkdf(key.auth, secret, "WebPush: info\u0000".toByteArray() + key.publicPoint + senderPoint, 32)
            val contentKey = hkdf(salt, ikm, "Content-Encoding: aes128gcm\u0000".toByteArray(), 16)
            val nonce = hkdf(salt, ikm, "Content-Encoding: nonce\u0000".toByteArray(), 12)

            val record = Cipher.getInstance("AES/GCM/NoPadding").run {
                init(Cipher.DECRYPT_MODE, SecretKeySpec(contentKey, "AES"), GCMParameterSpec(128, nonce))
                doFinal(body, 86, body.size - 86)
            }

            // plaintext || 0x02 || zeros
            val delimiter = record.indexOfLast { it.toInt() != 0 }
            if (delimiter < 0 || record[delimiter].toInt() != 2) null else record.copyOfRange(0, delimiter)
        } catch (_: Exception) {
            null
        }
    }

    /** The notification as GroundControl described it, or null if it cannot be trusted or is stale. */
    fun envelope(enc: String, key: Key, nowSeconds: Long = System.currentTimeMillis() / 1000): JSONObject? {
        val plaintext = decode(enc)?.let { decrypt(it, key) } ?: return null
        return try {
            val envelope = JSONObject(String(plaintext, Charsets.UTF_8))
            val ts = envelope.optDouble("ts")
            if (envelope.optInt("v") != 1 || ts.isNaN() || nowSeconds - ts > MAX_AGE_SECONDS) null else envelope
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Title and body in the app's language. `templates` come from JS (see blue_modules/push-templates.ts).
     * Without details (nothing decrypted, the user hides them, an unknown type) the text is the generic one.
     */
    fun content(envelope: JSONObject?, templates: JSONObject, redacted: Boolean): Pair<String, String> {
        val generic = Pair("", templates.optString("generic").ifEmpty { "New notification" })
        if (envelope == null || redacted) return generic

        fun text(key: String, vararg values: Pair<String, String>): String =
            values.fold(templates.optString(key)) { result, (name, value) -> result.replace("{$name}", value) }

        val sat = (envelope.opt("sat") as? Number)?.toLong()?.toString() ?: ""
        val address = shorten(envelope.optString("address"))
        val txid = shorten(envelope.optString("txid"))
        val memo = envelope.optString("memo")

        val (title, body) = when (envelope.optInt("type")) {
            1 -> Pair(text("amount_title", "sat" to sat), if (memo.isEmpty()) text("invoice_paid_no_memo") else text("invoice_paid", "memo" to memo))
            2 -> Pair(text("amount_title", "sat" to sat), text("received_on", "address" to address))
            3 -> Pair(text("pending_title"), text("pending_body", "address" to address))
            4 -> Pair(text("confirmed_title"), text("confirmed_body", "txid" to txid))
            5 -> Pair(text("message_title"), envelope.optString("text"))
            else -> return generic
        }
        return if (title.isEmpty() || body.isEmpty()) generic else Pair(title, body)
    }

    /** Same shape as the server used to send: first 5 characters, four dots, last 4. */
    fun shorten(value: String): String = if (value.length < 10) value else "${value.take(5)}....${value.takeLast(4)}"

    /** One block of HKDF-SHA256 is all that RFC 8291 needs (at most 32 bytes). */
    private fun hkdf(salt: ByteArray, ikm: ByteArray, info: ByteArray, length: Int): ByteArray {
        val prk = hmac(salt, ikm)
        return hmac(prk, info + 1).copyOf(length)
    }

    private fun hmac(key: ByteArray, data: ByteArray): ByteArray =
        Mac.getInstance("HmacSHA256").run {
            init(SecretKeySpec(key, "HmacSHA256"))
            doFinal(data)
        }
}
