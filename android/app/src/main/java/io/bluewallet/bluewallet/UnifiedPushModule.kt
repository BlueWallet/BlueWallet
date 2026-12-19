package io.bluewallet.bluewallet

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import io.bluewallet.bluewallet.push.UnifiedPush

/** Lets JS choose a UnifiedPush distributor and learn the endpoint it gave. Messages never go through JS. */
@ReactModule(name = UnifiedPushModule.NAME)
class UnifiedPushModule(reactContext: ReactApplicationContext) : NativeUnifiedPushSpec(reactContext) {

    companion object {
        const val NAME = "UnifiedPush"
    }

    override fun getDistributors(promise: Promise) {
        val packages = reactApplicationContext.packageManager
        val distributors = Arguments.createArray()
        UnifiedPush.distributors(reactApplicationContext).forEach { id ->
            val distributor = Arguments.createMap()
            distributor.putString("id", id)
            distributor.putString("name", packages.getApplicationLabel(packages.getApplicationInfo(id, 0)).toString())
            distributors.pushMap(distributor)
        }
        promise.resolve(distributors)
    }

    override fun register(distributor: String, vapid: String?, promise: Promise) {
        UnifiedPush.register(reactApplicationContext, distributor, vapid)
        promise.resolve(null)
    }

    override fun unregister(promise: Promise) {
        UnifiedPush.unregister(reactApplicationContext)
        promise.resolve(null)
    }

    override fun getEndpoint(promise: Promise) {
        try {
            promise.resolve(UnifiedPush.endpoint(reactApplicationContext))
        } catch (e: IllegalStateException) {
            promise.reject("unifiedpush_registration_failed", e.message)
        }
    }
}
