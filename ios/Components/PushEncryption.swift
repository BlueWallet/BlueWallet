import Foundation
import React

/// Gives JS the public half of the push encryption key, so it can register it with GroundControl.
@objc(PushEncryptionModule)
class PushEncryptionModule: NSObject, NativePushEncryptionSpec {
    static func moduleName() -> String! { "PushEncryption" }
    static func requiresMainQueueSetup() -> Bool { false }

    @objc
    func getKey(_ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        #if targetEnvironment(macCatalyst)
        // no notification service extension on Mac yet: without a key pushes keep coming unencrypted
        resolve(nil)
        #else
        guard let key = PushCrypto.loadOrCreateKey() else {
            resolve(nil)
            return
        }
        resolve(["p256dh": key.p256dh, "auth": key.authSecret])
        #endif
    }
}
