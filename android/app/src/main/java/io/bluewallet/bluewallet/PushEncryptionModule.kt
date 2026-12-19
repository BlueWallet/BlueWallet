package io.bluewallet.bluewallet

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import io.bluewallet.bluewallet.push.PushKeyStore

/** Gives JS the public half of the push encryption key, so it can register it with GroundControl. */
@ReactModule(name = PushEncryptionModule.NAME)
class PushEncryptionModule(reactContext: ReactApplicationContext) : NativePushEncryptionSpec(reactContext) {

    companion object {
        const val NAME = "PushEncryption"
    }

    override fun getKey(promise: Promise) {
        val key = PushKeyStore.loadOrCreate(reactApplicationContext)
        if (key == null) {
            promise.resolve(null)
            return
        }
        promise.resolve(
            Arguments.createMap().apply {
                putString("p256dh", key.p256dh)
                putString("auth", key.authSecret)
            },
        )
    }
}
