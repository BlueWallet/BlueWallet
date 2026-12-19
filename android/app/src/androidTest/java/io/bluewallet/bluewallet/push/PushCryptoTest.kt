package io.bluewallet.bluewallet.push

import android.content.Context
import android.os.Bundle
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.SecureRandom
import java.security.interfaces.ECPrivateKey
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPrivateKeySpec
import java.security.spec.ECPublicKeySpec
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

@RunWith(AndroidJUnit4::class)
class PushCryptoTest {
    private val context: Context get() = InstrumentationRegistry.getInstrumentation().targetContext
    private val curve: ECParameterSpec =
        AlgorithmParameters.getInstance("EC").apply { init(ECGenParameterSpec("secp256r1")) }.getParameterSpec(ECParameterSpec::class.java)

    // device keys from the example in RFC 8291, Appendix A
    private val key = PushCrypto.Key(
        KeyFactory.getInstance("EC").generatePrivate(ECPrivateKeySpec(BigInteger(1, PushCrypto.decode("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94")), curve)),
        PushCrypto.decode("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4")!!,
        PushCrypto.decode("BTBZMqHH6r4Tts7J_aSIgg")!!,
    )

    // Produced by GroundControl (`prepareEncryptedPush`) for this key, with `ts` in the year 2100:
    // { type: 2, sat: 1500, address: "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh", txid: "abab…" }
    private val fromGroundControl = "S9h75zKZ_JExs7N0Eam8nAAAEABBBEPCfxEkXOaQFLsoUGSX0aOWzG5TcNN4oGpZpZAirZLwdjr08Mtb8X_6oem8CqHcgSCCl97xNVXBPC38XJoIvXLtmmKf0mRH17pk0aFRC4KOEPZco2m8F3RebGpJRs7cvcfBCFEIXhES2Ragj6na-ekl3vbO7ZMtXVctJbPQCfGwQlWkKDACpbX68pnYDnjeqlIKzX0O5tQHOGQjJwAPYA4rSadMTme_TOU50NcMEEaxFWCith4JIPlc8SS12OqH-LdrfZ10EQDAjULaCbudFIj_CFfNfc69Wxmpx0YWxjpIUtd4YYq853ssLMRIrz0c9dHvAMkiWrsCuhy2_LlXGIdIdZnOOxaPDbRUc1l0WLjul3TXMcq-VPuCGlNlvEXUJ60R46GEMHhV0brrf-JAGpot4oMz3UlrbJJtaq_blYX7RlsXEB4usLvC_yZb9S6r7XYLq_zR9JstC-zGrt5FiZ1EojNZZ9ESaIqnqqXwu0Fj0-oBoO74F-jiVujR4vM7Zelz-8S55BfzGygH47mWJuGizSxwU-WDWRIJlehH4A12D2AFrnW4n1GjP3xgaxjUtxJoE33Jt5SVDhov9DNaEw4B-FSEFsrpaBxl9Z5MAUitpbk7G5JlEn68QxE5USv_knrQ58gRrnL-XigzaW0Ir-QgvWUBOSq-u8eBLfu1hpT-O1Oggk-DllgAQ4YlwPrYRej90LhOt_U6LnY_tMTcMZBuZcmwOWxdrdu_PzktNvOc3A-xrP8WRz3oTfs1WHMQZq8zz2ok4AiXKvtyxnXFvz0"

    // { type: 1, sat: 21, hash: "cdcd…", memo: "кофе ☕" }
    private val lightningFromGroundControl = "tq4SFl4BFv_THMBjuukaTQAAEABBBBopnFdo8hyaRJsA8r-f5kJ1ISaxDx0C4p9iMS85ZVccEXbywdXJggBUIK36d7aKNTCwnWDEcsOYCU1H2VHoLBpc7t0RIOWiaISCS9UJXqRKz74CpdT3fWdU69HIfhLOd4BAzLo0dOYqDyG7TCT_ic8ZojprIXH8a-T7OrgM1dgeAc_Pyjk1CaJTmjtaYA0XI70tsSPuFLKvgrp_TNDveUdGucIYPikaUghyewBEyoERgziQd1zSk5arrQghcb9IwPAuw-WgPjVYzTt7JXdAOoYdU0_daNSqwlokF3-8AGKXrcQmb62qOJMJ--dEkcxSkAdIl1IckpQ5XSqmqyjYBsJDQ8lvZCOWDf0N8LBdnWXRnNa0xCFjoPsdNMKd2AYaOPzQB7DrMJoJ69nThSxn0d1kC01Yn0H0GBv1B_DNEs12UT8XufVFnTyJXZyIWk2R8WaQeF2F_d1ETWK3VVgGxA2rWnD8YHQ8ZMIvUF4dyS665QjjCZyFhXBl8UR8u2c6-LoBrq0wwPL07M2ZXxbJTnCO6a0tWbDDefl5W6SWKLauu2PiQWU4FltntabQlJMDJK90sSLo1a86Bgym_P7qPjYhJH7k3G0g5M4sf1ehrCU76PnYzuWBC5PSvumu1RkzIIPTsq-WHx9v3NXjRUtrsA1R_rVtp0kdaQsHqVrCWmYuly_kAd08Gs_9ihKg2_YawYGOH7xLa-cAggn3oeh0QsnoIXCvUXPszS46ZPAwoOrcotKLOh0otthrbHfBB5xRQ_rR7ViUKAXCJrdChPAIFZw"
    private val sentAt = 4_102_444_800L

    private val templates = JSONObject(
        mapOf(
            "generic" to "You have a new notification",
            "amount_title" to "+{sat} sats",
            "invoice_paid" to "Paid: {memo}",
            "invoice_paid_no_memo" to "Paid: your invoice",
            "received_on" to "Received on {address}",
            "pending_title" to "New transaction - pending",
            "pending_body" to "Received transaction on {address}",
            "confirmed_title" to "Transaction confirmed",
            "confirmed_body" to "Your transaction {txid} has been confirmed",
            "message_title" to "Message",
        ),
    )
    private val generic = Pair("", "You have a new notification")

    private fun text(envelope: String?, redacted: Boolean = false) = PushCrypto.content(envelope?.let { JSONObject(it) }, templates, redacted)

    @Test
    fun decryptsRFC8291Example() {
        val body = PushCrypto.decode("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN")!!
        assertEquals("When I grow up, I want to be a watermelon", PushCrypto.decrypt(body, key)?.let { String(it) })
    }

    @Test
    fun decryptsWhatGroundControlEncrypted() {
        val envelope = PushCrypto.envelope(fromGroundControl, key, sentAt)!!
        assertEquals(2, envelope.getInt("type"))
        assertEquals("bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh", envelope.getString("address"))
        assertEquals(Pair("+1500 sats", "Received on bc1qx....0wlh"), PushCrypto.content(envelope, templates, false))

        val lightning = PushCrypto.envelope(lightningFromGroundControl, key, sentAt)
        assertEquals(Pair("+21 sats", "Paid: кофе ☕"), PushCrypto.content(lightning, templates, false))
    }

    @Test
    fun staleNotificationLosesItsDetails() {
        assertNotNull(PushCrypto.envelope(fromGroundControl, key, sentAt + 47 * 3600))
        assertNull(PushCrypto.envelope(fromGroundControl, key, sentAt + 49 * 3600))
    }

    @Test
    fun rejectsWhatIsNotAMessageForThisKey() {
        val tampered = PushCrypto.decode(fromGroundControl)!!.also { it[300] = (it[300].toInt() xor 1).toByte() }
        assertNull(PushCrypto.decrypt(tampered, key))
        assertNull(PushCrypto.decrypt(ByteArray(614), key))
        assertNull(PushCrypto.envelope("AAAA", key, sentAt))
        assertNull(PushCrypto.envelope("not base64 at all", key, sentAt))

        val other = KeyPairGenerator.getInstance("EC").apply { initialize(curve) }.generateKeyPair()
        assertNull(PushCrypto.envelope(fromGroundControl, PushCrypto.Key(other.private, point(other.public as ECPublicKey), key.auth), sentAt))
        assertNull(PushCrypto.envelope(fromGroundControl, PushCrypto.Key(key.privateKey, key.publicPoint, ByteArray(16)), sentAt))
    }

    @Test
    fun buildsTextForEveryNotificationType() {
        assertEquals(Pair("+21 sats", "Paid: coffee {sat}"), text("""{"type":1,"sat":21,"memo":"coffee {sat}"}"""))
        assertEquals(Pair("+21 sats", "Paid: your invoice"), text("""{"type":1,"sat":21}"""))
        assertEquals(Pair("New transaction - pending", "Received transaction on short"), text("""{"type":3,"address":"short"}"""))
        assertEquals(Pair("Transaction confirmed", "Your transaction ababa....abab has been confirmed"), text("""{"type":4,"txid":"${"ab".repeat(32)}"}"""))
        assertEquals(Pair("Message", "hello"), text("""{"type":5,"text":"hello"}"""))
    }

    @Test
    fun fallsBackToGenericText() {
        assertEquals(generic, text(null))
        assertEquals(generic, text("""{"type":2,"sat":1,"address":"a"}""", redacted = true))
        assertEquals(generic, text("""{"type":5}"""))
        assertEquals(generic, text("""{"type":9}"""))
        assertEquals("New notification", PushCrypto.content(JSONObject("""{"type":2,"sat":1,"address":"a"}"""), JSONObject(), false).second)
    }

    @Test
    fun keepsOneKeyThatMatchesWhatGroundControlGets() {
        val first = PushKeyStore.loadOrCreate(context)!!
        val second = PushKeyStore.loadOrCreate(context)!!
        assertEquals(first.p256dh, second.p256dh)
        assertEquals(first.authSecret, second.authSecret)
        assertEquals(87, first.p256dh.length)
        assertEquals(22, first.authSecret.length)

        // the stored private key is the one whose public half was handed out
        val other = KeyPairGenerator.getInstance("EC").apply { initialize(curve) }.generateKeyPair()
        assertArrayEquals(agree(other.private as ECPrivateKey, first.publicPoint), agree(first.privateKey as ECPrivateKey, point(other.public as ECPublicKey)))
    }

    @Test
    fun turnsCiphertextForThisDeviceIntoTheNotification() {
        val prefs = context.getSharedPreferences(PushCrypto.GROUP, Context.MODE_PRIVATE)
        val before = Pair(prefs.getString(PushCrypto.TEMPLATES_KEY, null), prefs.getString(PushCrypto.REDACTED_KEY, null))
        try {
            prefs.edit().putString(PushCrypto.TEMPLATES_KEY, templates.toString()).putString(PushCrypto.REDACTED_KEY, "0").commit()
            val deviceKey = PushKeyStore.loadOrCreate(context)!!
            val envelope = """{"v":1,"type":2,"ts":${System.currentTimeMillis() / 1000},"sat":1500,"address":"bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh","txid":"${"ab".repeat(32)}"}"""
            val push = Bundle().apply {
                putString("enc", PushCrypto.encode(encryptFor(deviceKey, envelope.toByteArray())))
                putString("google.message_id", "0:1")
            }

            val shown = EncryptedPushNotification.decrypted(context, push)
            assertEquals("+1500 sats", shown.getString("title"))
            assertEquals("Received on bc1qx....0wlh", shown.getString("body"))
            assertEquals("channel_01", shown.getString("android_channel_id"))
            assertFalse(shown.containsKey("enc"))
            // JS opens the wallet by these when the notification is tapped
            assertEquals("bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh", shown.getString("address"))
            assertEquals("2", shown.getString("type"))
            assertEquals("0:1", shown.getString("google.message_id"))

            prefs.edit().putString(PushCrypto.REDACTED_KEY, "1").commit()
            val hidden = EncryptedPushNotification.decrypted(context, push)
            assertNull(hidden.getString("title"))
            assertEquals("You have a new notification", hidden.getString("body"))

            prefs.edit().putString(PushCrypto.REDACTED_KEY, "0").commit()
            val unreadable = EncryptedPushNotification.decrypted(context, Bundle().apply { putString("enc", fromGroundControl) })
            assertNull(unreadable.getString("title"))
            assertEquals("You have a new notification", unreadable.getString("body"))
            assertFalse(unreadable.containsKey("address"))
        } finally {
            prefs.edit().apply {
                if (before.first == null) remove(PushCrypto.TEMPLATES_KEY) else putString(PushCrypto.TEMPLATES_KEY, before.first)
                if (before.second == null) remove(PushCrypto.REDACTED_KEY) else putString(PushCrypto.REDACTED_KEY, before.second)
            }.commit()
        }
    }

    // --- what GroundControl does, in short: RFC 8291 encryption of one record ---

    private fun encryptFor(receiver: PushCrypto.Key, plaintext: ByteArray): ByteArray {
        val ephemeral = KeyPairGenerator.getInstance("EC").apply { initialize(curve) }.generateKeyPair()
        val ephemeralPoint = point(ephemeral.public as ECPublicKey)
        val salt = ByteArray(16).also { SecureRandom().nextBytes(it) }

        val ikm = hkdf(receiver.auth, agree(ephemeral.private as ECPrivateKey, receiver.publicPoint), "WebPush: info\u0000".toByteArray() + receiver.publicPoint + ephemeralPoint, 32)
        val contentKey = hkdf(salt, ikm, "Content-Encoding: aes128gcm\u0000".toByteArray(), 16)
        val nonce = hkdf(salt, ikm, "Content-Encoding: nonce\u0000".toByteArray(), 12)
        val sealed = Cipher.getInstance("AES/GCM/NoPadding").run {
            init(Cipher.ENCRYPT_MODE, SecretKeySpec(contentKey, "AES"), GCMParameterSpec(128, nonce))
            doFinal(plaintext + 2 + ByteArray(512 - plaintext.size - 1))
        }
        return salt + byteArrayOf(0, 0, 16, 0, 65) + ephemeralPoint + sealed
    }

    private fun agree(privateKey: ECPrivateKey, publicPoint: ByteArray): ByteArray {
        val public = KeyFactory.getInstance("EC").generatePublic(
            ECPublicKeySpec(ECPoint(BigInteger(1, publicPoint.copyOfRange(1, 33)), BigInteger(1, publicPoint.copyOfRange(33, 65))), curve),
        )
        return KeyAgreement.getInstance("ECDH").run {
            init(privateKey)
            doPhase(public, true)
            generateSecret()
        }
    }

    private fun point(key: ECPublicKey): ByteArray {
        fun coordinate(value: BigInteger) = value.toByteArray().let { if (it.size >= 32) it.copyOfRange(it.size - 32, it.size) else ByteArray(32 - it.size) + it }
        return byteArrayOf(4) + coordinate(key.w.affineX) + coordinate(key.w.affineY)
    }

    private fun hkdf(salt: ByteArray, ikm: ByteArray, info: ByteArray, length: Int): ByteArray {
        fun hmac(key: ByteArray, data: ByteArray) = Mac.getInstance("HmacSHA256").run {
            init(SecretKeySpec(key, "HmacSHA256"))
            doFinal(data)
        }
        return hmac(hmac(salt, ikm), info + 1).copyOf(length)
    }
}
