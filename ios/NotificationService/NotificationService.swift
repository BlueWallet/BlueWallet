import UserNotifications

/// iOS runs this before it shows a push that has `mutable-content`, also when the app is not running.
/// GroundControl sends such pushes to devices that registered an encryption key: a generic alert plus the ciphertext
/// in `enc`. Here it becomes the real notification. If anything fails, the generic alert is shown as it came.
class NotificationService: UNNotificationServiceExtension {
    private var contentHandler: ((UNNotificationContent) -> Void)?
    private var bestAttempt: UNMutableNotificationContent?

    // tests replace these two: they have neither the Keychain item nor the app group
    var loadKey: () -> PushCrypto.Key? = { PushCrypto.loadKey() }
    var defaults = UserDefaults(suiteName: PushCrypto.group)

    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        self.contentHandler = contentHandler
        // a push without a ciphertext is not one of these: it is shown as it came
        guard let content = request.content.mutableCopy() as? UNMutableNotificationContent, let enc = content.userInfo["enc"] as? String else {
            contentHandler(request.content)
            return
        }
        bestAttempt = content

        let envelope = loadKey().flatMap { PushCrypto.envelope(enc: enc, key: $0) }

        let text = PushCrypto.content(for: envelope, templates: PushCrypto.storedTemplates(defaults), redacted: PushCrypto.storedRedacted(defaults))
        content.title = text.title
        content.body = text.body
        content.badge = 1

        var userInfo = content.userInfo
        userInfo.removeValue(forKey: "enc")
        if let envelope = envelope {
            // the app looks for address, txid, hash and type here, same as in a push that came unencrypted
            userInfo["data"] = envelope
        }
        content.userInfo = userInfo

        contentHandler(content)
    }

    override func serviceExtensionTimeWillExpire() {
        if let contentHandler = contentHandler, let bestAttempt = bestAttempt {
            contentHandler(bestAttempt)
        }
    }
}
