package io.bluewallet.bluewallet.push

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.SecureRandom
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.PKCS8EncodedKeySpec
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Keeps the key of this device. Android Keystore does ECDH itself only from API 31, so the P-256 key is an ordinary
 * one, stored encrypted with an AES key that never leaves the Keystore. Neither survives a move to another device.
 */
object PushKeyStore {
    private const val PREFS = "push_encryption"
    private const val WRAPPED_KEY = "key"
    private const val PUBLIC_KEY = "public"
    private const val WRAP_ALIAS = "push_encryption_wrap"
    private const val AUTH_LENGTH = 16
    private const val IV_LENGTH = 12

    private var cached: PushCrypto.Key? = null

    /** Null when there is no key yet, or it can no longer be unwrapped. */
    @Synchronized
    fun load(context: Context): PushCrypto.Key? {
        cached?.let { return it }
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val wrapped = prefs.getString(WRAPPED_KEY, null) ?: return null
        val publicPoint = prefs.getString(PUBLIC_KEY, null) ?: return null
        return try {
            val blob = Base64.decode(wrapped, Base64.NO_WRAP)
            val secret = Cipher.getInstance("AES/GCM/NoPadding").run {
                init(Cipher.DECRYPT_MODE, wrapKey(), GCMParameterSpec(128, blob, 0, IV_LENGTH))
                doFinal(blob, IV_LENGTH, blob.size - IV_LENGTH)
            }
            // PKCS#8 private key followed by the auth secret
            val privateKey = KeyFactory.getInstance("EC").generatePrivate(PKCS8EncodedKeySpec(secret.copyOfRange(0, secret.size - AUTH_LENGTH)))
            PushCrypto.Key(privateKey, Base64.decode(publicPoint, Base64.NO_WRAP), secret.copyOfRange(secret.size - AUTH_LENGTH, secret.size)).also { cached = it }
        } catch (_: AEADBadTagException) {
            // wrapped with a Keystore key that is gone, so it will never open: make room for a new one
            prefs.edit().clear().commit()
            null
        } catch (_: Exception) {
            null
        }
    }

    /** Null when the Keystore is not usable; the app then registers no key and gets notifications the old way. */
    @Synchronized
    fun loadOrCreate(context: Context): PushCrypto.Key? {
        load(context)?.let { return it }
        // a key that did not open just now may open the next time, and the server takes only the first key of a token
        if (context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).contains(WRAPPED_KEY)) return null
        return try {
            val pair = KeyPairGenerator.getInstance("EC").run {
                initialize(ECGenParameterSpec("secp256r1"))
                generateKeyPair()
            }
            val auth = ByteArray(AUTH_LENGTH).also { SecureRandom().nextBytes(it) }
            val point = (pair.public as ECPublicKey).w
            val publicPoint = byteArrayOf(4) + coordinate(point.affineX.toByteArray()) + coordinate(point.affineY.toByteArray())

            val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, wrapKey()) }
            val blob = cipher.iv + cipher.doFinal(pair.private.encoded + auth)
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString(WRAPPED_KEY, Base64.encodeToString(blob, Base64.NO_WRAP))
                .putString(PUBLIC_KEY, Base64.encodeToString(publicPoint, Base64.NO_WRAP))
                .commit()
            // read it back: what GroundControl gets must be what the next push will be decrypted with
            cached = null
            load(context)
        } catch (_: Exception) {
            null
        }
    }

    /** BigInteger gives 31 to 33 bytes for a 256-bit number; the point needs exactly 32. */
    private fun coordinate(bytes: ByteArray): ByteArray =
        if (bytes.size >= 32) bytes.copyOfRange(bytes.size - 32, bytes.size) else ByteArray(32 - bytes.size) + bytes

    private fun wrapKey(): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keyStore.getKey(WRAP_ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(WRAP_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build(),
            )
            generateKey()
        }
    }
}
