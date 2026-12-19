import CryptoKit
import UserNotifications
import XCTest

final class PushCryptoTests: XCTestCase {
    // device keys from the example in RFC 8291, Appendix A
    private let key = PushCrypto.Key(
        privateKey: try! P256.KeyAgreement.PrivateKey(rawRepresentation: PushCrypto.data(base64url: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94")!),
        auth: PushCrypto.data(base64url: "BTBZMqHH6r4Tts7J_aSIgg")!
    )

    /// Produced by GroundControl (`prepareEncryptedPush`) for this key, with `ts` in the year 2100:
    /// { type: 2, sat: 1500, address: "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh", txid: "abab…" }
    private let fromGroundControl = "S9h75zKZ_JExs7N0Eam8nAAAEABBBEPCfxEkXOaQFLsoUGSX0aOWzG5TcNN4oGpZpZAirZLwdjr08Mtb8X_6oem8CqHcgSCCl97xNVXBPC38XJoIvXLtmmKf0mRH17pk0aFRC4KOEPZco2m8F3RebGpJRs7cvcfBCFEIXhES2Ragj6na-ekl3vbO7ZMtXVctJbPQCfGwQlWkKDACpbX68pnYDnjeqlIKzX0O5tQHOGQjJwAPYA4rSadMTme_TOU50NcMEEaxFWCith4JIPlc8SS12OqH-LdrfZ10EQDAjULaCbudFIj_CFfNfc69Wxmpx0YWxjpIUtd4YYq853ssLMRIrz0c9dHvAMkiWrsCuhy2_LlXGIdIdZnOOxaPDbRUc1l0WLjul3TXMcq-VPuCGlNlvEXUJ60R46GEMHhV0brrf-JAGpot4oMz3UlrbJJtaq_blYX7RlsXEB4usLvC_yZb9S6r7XYLq_zR9JstC-zGrt5FiZ1EojNZZ9ESaIqnqqXwu0Fj0-oBoO74F-jiVujR4vM7Zelz-8S55BfzGygH47mWJuGizSxwU-WDWRIJlehH4A12D2AFrnW4n1GjP3xgaxjUtxJoE33Jt5SVDhov9DNaEw4B-FSEFsrpaBxl9Z5MAUitpbk7G5JlEn68QxE5USv_knrQ58gRrnL-XigzaW0Ir-QgvWUBOSq-u8eBLfu1hpT-O1Oggk-DllgAQ4YlwPrYRej90LhOt_U6LnY_tMTcMZBuZcmwOWxdrdu_PzktNvOc3A-xrP8WRz3oTfs1WHMQZq8zz2ok4AiXKvtyxnXFvz0"
    /// { type: 1, sat: 21, hash: "cdcd…", memo: "кофе ☕" }
    private let lightningFromGroundControl = "tq4SFl4BFv_THMBjuukaTQAAEABBBBopnFdo8hyaRJsA8r-f5kJ1ISaxDx0C4p9iMS85ZVccEXbywdXJggBUIK36d7aKNTCwnWDEcsOYCU1H2VHoLBpc7t0RIOWiaISCS9UJXqRKz74CpdT3fWdU69HIfhLOd4BAzLo0dOYqDyG7TCT_ic8ZojprIXH8a-T7OrgM1dgeAc_Pyjk1CaJTmjtaYA0XI70tsSPuFLKvgrp_TNDveUdGucIYPikaUghyewBEyoERgziQd1zSk5arrQghcb9IwPAuw-WgPjVYzTt7JXdAOoYdU0_daNSqwlokF3-8AGKXrcQmb62qOJMJ--dEkcxSkAdIl1IckpQ5XSqmqyjYBsJDQ8lvZCOWDf0N8LBdnWXRnNa0xCFjoPsdNMKd2AYaOPzQB7DrMJoJ69nThSxn0d1kC01Yn0H0GBv1B_DNEs12UT8XufVFnTyJXZyIWk2R8WaQeF2F_d1ETWK3VVgGxA2rWnD8YHQ8ZMIvUF4dyS665QjjCZyFhXBl8UR8u2c6-LoBrq0wwPL07M2ZXxbJTnCO6a0tWbDDefl5W6SWKLauu2PiQWU4FltntabQlJMDJK90sSLo1a86Bgym_P7qPjYhJH7k3G0g5M4sf1ehrCU76PnYzuWBC5PSvumu1RkzIIPTsq-WHx9v3NXjRUtrsA1R_rVtp0kdaQsHqVrCWmYuly_kAd08Gs_9ihKg2_YawYGOH7xLa-cAggn3oeh0QsnoIXCvUXPszS46ZPAwoOrcotKLOh0otthrbHfBB5xRQ_rR7ViUKAXCJrdChPAIFZw"
    private let sentAt = Date(timeIntervalSince1970: 4_102_444_800)

    private let templates = [
        "generic": "You have a new notification",
        "amount_title": "+{sat} sats",
        "invoice_paid": "Paid: {memo}",
        "invoice_paid_no_memo": "Paid: your invoice",
        "received_on": "Received on {address}",
        "pending_title": "New transaction - pending",
        "pending_body": "Received transaction on {address}",
        "confirmed_title": "Transaction confirmed",
        "confirmed_body": "Your transaction {txid} has been confirmed",
        "message_title": "Message",
    ]

    private func text(_ envelope: [String: Any]?, redacted: Bool = false) -> [String] {
        let content = PushCrypto.content(for: envelope, templates: templates, redacted: redacted)
        return [content.title, content.body]
    }

    func testPublicKeyIsWhatGroundControlGets() {
        XCTAssertEqual(key.p256dh, "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4")
        XCTAssertEqual(key.authSecret, "BTBZMqHH6r4Tts7J_aSIgg")
    }

    func testDecryptsRFC8291Example() {
        let body = PushCrypto.data(base64url: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN")!
        XCTAssertEqual(PushCrypto.decrypt(body, key: key).map { String(decoding: $0, as: UTF8.self) }, "When I grow up, I want to be a watermelon")
    }

    func testDecryptsWhatGroundControlEncrypted() {
        let envelope = PushCrypto.envelope(enc: fromGroundControl, key: key, now: sentAt)
        XCTAssertEqual(envelope?["type"] as? Int, 2)
        XCTAssertEqual(envelope?["sat"] as? Int, 1500)
        XCTAssertEqual(envelope?["address"] as? String, "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh")
        XCTAssertEqual(text(envelope), ["+1500 sats", "Received on bc1qx....0wlh"])
    }

    func testStaleNotificationLosesItsDetails() {
        XCTAssertNotNil(PushCrypto.envelope(enc: fromGroundControl, key: key, now: sentAt.addingTimeInterval(47 * 3600)))
        XCTAssertNil(PushCrypto.envelope(enc: fromGroundControl, key: key, now: sentAt.addingTimeInterval(49 * 3600)))
    }

    func testRejectsWhatIsNotAMessageForThisKey() {
        var tampered = PushCrypto.data(base64url: fromGroundControl)!
        tampered[300] ^= 1
        XCTAssertNil(PushCrypto.decrypt(tampered, key: key))
        XCTAssertNil(PushCrypto.decrypt(Data(count: 614), key: key))
        XCTAssertNil(PushCrypto.envelope(enc: "AAAA", key: key, now: sentAt))
        XCTAssertNil(PushCrypto.envelope(enc: "not base64 at all", key: key, now: sentAt))

        let otherKey = PushCrypto.Key(privateKey: P256.KeyAgreement.PrivateKey(), auth: key.auth)
        XCTAssertNil(PushCrypto.envelope(enc: fromGroundControl, key: otherKey, now: sentAt))
        let otherAuth = PushCrypto.Key(privateKey: key.privateKey, auth: Data(count: 16))
        XCTAssertNil(PushCrypto.envelope(enc: fromGroundControl, key: otherAuth, now: sentAt))
    }

    func testBuildsTextForEveryNotificationType() {
        XCTAssertEqual(text(["type": 1, "sat": 21, "memo": "coffee {sat}"]), ["+21 sats", "Paid: coffee {sat}"])
        XCTAssertEqual(text(["type": 1, "sat": 21]), ["+21 sats", "Paid: your invoice"])
        XCTAssertEqual(text(["type": 3, "address": "short"]), ["New transaction - pending", "Received transaction on short"])
        XCTAssertEqual(text(["type": 4, "txid": String(repeating: "ab", count: 32)]), ["Transaction confirmed", "Your transaction ababa....abab has been confirmed"])
        XCTAssertEqual(text(["type": 5, "text": "hello"]), ["Message", "hello"])
    }

    func testFallsBackToGenericText() {
        let generic = ["", "You have a new notification"]
        XCTAssertEqual(text(nil), generic)
        XCTAssertEqual(text(["type": 2, "sat": 1, "address": "a"], redacted: true), generic)
        XCTAssertEqual(text(["type": 5]), generic)
        XCTAssertEqual(text(["type": 9]), generic)

        let withoutTemplates = PushCrypto.content(for: ["type": 2, "sat": 1, "address": "a"], templates: [:], redacted: false)
        XCTAssertEqual(withoutTemplates.body, "New notification")
    }

    // MARK: - The extension itself

    private func deliver(_ userInfo: [AnyHashable: Any], key: PushCrypto.Key?, redacted: Bool = false, templates: [String: String]? = nil) -> UNNotificationContent {
        // registered defaults live in memory only, nothing is written to disk
        let defaults = UserDefaults(suiteName: "PushCryptoTests.\(UUID().uuidString)")!
        let json = try! JSONSerialization.data(withJSONObject: templates ?? self.templates)
        defaults.register(defaults: [PushCrypto.templatesKey: String(decoding: json, as: UTF8.self), PushCrypto.redactedKey: redacted ? "1" : "0"])

        let service = NotificationService()
        service.loadKey = { key }
        service.defaults = defaults

        // what GroundControl sends: a generic alert plus the ciphertext
        let content = UNMutableNotificationContent()
        content.body = "New notification"
        content.userInfo = userInfo
        var delivered: UNNotificationContent?
        service.didReceive(UNNotificationRequest(identifier: "test", content: content, trigger: nil)) { delivered = $0 }
        return delivered!
    }

    func testExtensionTurnsCiphertextIntoTheNotification() {
        let content = deliver(["enc": fromGroundControl, "data": [String: Any]()], key: key)
        XCTAssertEqual(content.title, "+1500 sats")
        XCTAssertEqual(content.body, "Received on bc1qx....0wlh")
        XCTAssertEqual(content.badge, 1)
        XCTAssertNil(content.userInfo["enc"])
        // the app opens the wallet by these when the notification is tapped
        let data = content.userInfo["data"] as? [String: Any]
        XCTAssertEqual(data?["address"] as? String, "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh")
        XCTAssertEqual(data?["txid"] as? String, String(repeating: "ab", count: 32))
        XCTAssertEqual(data?["type"] as? Int, 2)

        let lightning = deliver(["enc": lightningFromGroundControl], key: key)
        XCTAssertEqual(lightning.title, "+21 sats")
        XCTAssertEqual(lightning.body, "Paid: кофе ☕")
        XCTAssertEqual((lightning.userInfo["data"] as? [String: Any])?["hash"] as? String, String(repeating: "cd", count: 32))
    }

    func testExtensionShowsGenericTextWhenItCannotOrMustNotShowDetails() {
        let otherKey = PushCrypto.Key(privateKey: P256.KeyAgreement.PrivateKey(), auth: key.auth)
        for content in [
            deliver(["enc": fromGroundControl], key: nil),
            deliver(["enc": fromGroundControl], key: otherKey),
            deliver(["enc": "garbage"], key: key),
            deliver(["enc": fromGroundControl], key: key, redacted: true),
        ] {
            XCTAssertEqual(content.title, "")
            XCTAssertEqual(content.body, "You have a new notification")
            XCTAssertNil(content.userInfo["enc"])
        }
        // hiding is about the text on the screen; a tap still opens the right wallet
        XCTAssertNotNil(deliver(["enc": fromGroundControl], key: key, redacted: true).userInfo["data"])
        // the app never ran in this language yet
        XCTAssertEqual(deliver(["enc": fromGroundControl], key: key, templates: [:]).body, "New notification")
    }

    func testExtensionLeavesAloneAPushThatIsNotACiphertext() {
        let content = deliver(["data": ["type": 2]], key: key)
        XCTAssertEqual(content.body, "New notification")
        XCTAssertNil(content.badge)
    }
}
