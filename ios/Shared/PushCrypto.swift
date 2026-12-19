import CryptoKit
import Foundation
import Security

/// End-to-end encryption of push notifications (RFC 8291).
/// The app creates the key and gives its public half to GroundControl; the notification service extension
/// decrypts what Apple delivers and builds the text of the notification. JS takes no part: it is not running then.
enum PushCrypto {
    static let group = "group.io.bluewallet.bluewallet"
    static let templatesKey = "pushTemplates"
    static let redactedKey = "pushRedacted"
    /// A notification older than this says something that is no longer news; it is shown without details.
    static let maxAge: TimeInterval = 48 * 3600

    struct Key {
        let privateKey: P256.KeyAgreement.PrivateKey
        let auth: Data

        var p256dh: String { PushCrypto.base64url(privateKey.publicKey.x963Representation) }
        var authSecret: String { PushCrypto.base64url(auth) }
    }

    // MARK: - Key storage

    /// One Keychain item holds the private key (32 bytes) followed by the auth secret (16 bytes).
    /// It lives in the app group, which is the only access group the app and the extension share
    /// without touching the app's own entitlements, and never leaves the device, backups included.
    private static var keychainQuery: [CFString: Any] {
        [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: "io.bluewallet.push",
            kSecAttrAccount: "key",
            kSecAttrAccessGroup: group,
            kSecUseDataProtectionKeychain: true,
        ]
    }

    static func loadKey() -> Key? {
        var query = keychainQuery
        query[kSecReturnData] = true
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data, data.count == 48 else { return nil }
        guard let privateKey = try? P256.KeyAgreement.PrivateKey(rawRepresentation: data.prefix(32)) else { return nil }
        return Key(privateKey: privateKey, auth: data.suffix(16))
    }

    /// Nil when the Keychain is not usable; the app then registers no key and gets notifications the old way.
    static func loadOrCreateKey() -> Key? {
        if let key = loadKey() { return key }

        var auth = Data(count: 16)
        guard auth.withUnsafeMutableBytes({ SecRandomCopyBytes(kSecRandomDefault, 16, $0.baseAddress!) }) == errSecSuccess else { return nil }
        let key = Key(privateKey: P256.KeyAgreement.PrivateKey(), auth: auth)

        var attributes = keychainQuery
        attributes[kSecValueData] = key.privateKey.rawRepresentation + auth
        // the extension has to read it while the phone is locked
        attributes[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(attributes as CFDictionary, nil)
        if status == errSecDuplicateItem { return loadKey() }
        // read it back: what GroundControl gets must be what the extension will find
        return status == errSecSuccess ? loadKey() : nil
    }

    // MARK: - Decryption

    /// Decrypts one `aes128gcm` record and strips the padding. Nil for anything that is not a message for this key.
    static func decrypt(_ body: Data, key: Key) -> Data? {
        let body = Data(body) // indices from zero
        guard body.count > 86 + 16, body[20] == 65 else { return nil }
        let salt = body.subdata(in: 0..<16)
        let senderPublic = body.subdata(in: 21..<86)

        guard let sender = try? P256.KeyAgreement.PublicKey(x963Representation: senderPublic),
              let secret = try? key.privateKey.sharedSecretFromKeyAgreement(with: sender) else { return nil }

        let info = Data("WebPush: info\0".utf8) + key.privateKey.publicKey.x963Representation + senderPublic
        let ikm = secret.hkdfDerivedSymmetricKey(using: SHA256.self, salt: key.auth, sharedInfo: info, outputByteCount: 32)
        let contentKey = HKDF<SHA256>.deriveKey(inputKeyMaterial: ikm, salt: salt, info: Data("Content-Encoding: aes128gcm\0".utf8), outputByteCount: 16)
        let nonce = HKDF<SHA256>.deriveKey(inputKeyMaterial: ikm, salt: salt, info: Data("Content-Encoding: nonce\0".utf8), outputByteCount: 12)

        guard let gcmNonce = try? AES.GCM.Nonce(data: nonce.withUnsafeBytes { Data($0) }),
              let box = try? AES.GCM.SealedBox(nonce: gcmNonce, ciphertext: body.subdata(in: 86..<body.count - 16), tag: body.suffix(16)),
              let record = try? AES.GCM.open(box, using: contentKey) else { return nil }

        // plaintext || 0x02 || zeros
        guard let delimiter = record.lastIndex(where: { $0 != 0 }), record[delimiter] == 2 else { return nil }
        return record.prefix(upTo: delimiter)
    }

    /// The notification as GroundControl described it, or nil if it cannot be trusted or is stale.
    static func envelope(enc: String, key: Key, now: Date = Date()) -> [String: Any]? {
        guard let body = data(base64url: enc),
              let plaintext = decrypt(body, key: key),
              let envelope = (try? JSONSerialization.jsonObject(with: plaintext)) as? [String: Any],
              envelope["v"] as? Int == 1,
              let ts = envelope["ts"] as? Double,
              now.timeIntervalSince1970 - ts <= maxAge else { return nil }
        return envelope
    }

    // MARK: - Text

    /// Title and body in the app's language. `templates` come from JS (see blue_modules/push-templates.ts).
    /// Without details (nothing decrypted, the user hides them, an unknown type) the text is the generic one.
    static func content(for envelope: [String: Any]?, templates: [String: String], redacted: Bool) -> (title: String, body: String) {
        let generic = (title: "", body: templates["generic"] ?? "New notification")
        guard let envelope = envelope, !redacted else { return generic }

        func text(_ key: String, _ values: [String: String] = [:]) -> String? {
            guard var result = templates[key] else { return nil }
            for (name, value) in values { result = result.replacingOccurrences(of: "{\(name)}", with: value) }
            return result
        }
        let sat = (envelope["sat"] as? NSNumber)?.stringValue ?? ""
        let address = shorten(envelope["address"] as? String ?? "")
        let txid = shorten(envelope["txid"] as? String ?? "")
        let memo = envelope["memo"] as? String ?? ""

        let title: String?
        let body: String?
        switch envelope["type"] as? Int {
        case 1:
            title = text("amount_title", ["sat": sat])
            body = memo.isEmpty ? text("invoice_paid_no_memo") : text("invoice_paid", ["memo": memo])
        case 2:
            title = text("amount_title", ["sat": sat])
            body = text("received_on", ["address": address])
        case 3:
            title = text("pending_title")
            body = text("pending_body", ["address": address])
        case 4:
            title = text("confirmed_title")
            body = text("confirmed_body", ["txid": txid])
        case 5:
            title = text("message_title")
            body = envelope["text"] as? String
        default:
            return generic
        }
        guard let title = title, let body = body, !body.isEmpty else { return generic }
        return (title, body)
    }

    /// What the app group storage holds for the two settings above.
    static func storedTemplates(_ defaults: UserDefaults?) -> [String: String] {
        guard let json = defaults?.string(forKey: templatesKey)?.data(using: .utf8) else { return [:] }
        return ((try? JSONSerialization.jsonObject(with: json)) as? [String: String]) ?? [:]
    }

    static func storedRedacted(_ defaults: UserDefaults?) -> Bool {
        defaults?.string(forKey: redactedKey) == "1"
    }

    // MARK: - Helpers

    /// Same shape as the server used to send: first 5 characters, four dots, last 4.
    static func shorten(_ value: String) -> String {
        value.count < 10 ? value : "\(value.prefix(5))....\(value.suffix(4))"
    }

    static func base64url(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    static func data(base64url: String) -> Data? {
        var base64 = base64url.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
        return Data(base64Encoded: base64)
    }
}
