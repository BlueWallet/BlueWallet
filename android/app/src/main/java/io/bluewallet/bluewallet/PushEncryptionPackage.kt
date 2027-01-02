package io.bluewallet.bluewallet

import com.facebook.react.TurboReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager

class PushEncryptionPackage : TurboReactPackage() {
    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
        when (name) {
            PushEncryptionModule.NAME -> PushEncryptionModule(reactContext)
            UnifiedPushModule.NAME -> UnifiedPushModule(reactContext)
            else -> null
        }

    override fun getReactModuleInfoProvider(): ReactModuleInfoProvider = ReactModuleInfoProvider {
        listOf(PushEncryptionModule.NAME, UnifiedPushModule.NAME).associateWith { name ->
            ReactModuleInfo(
                name,
                name,
                false, // canOverrideExistingModule
                false, // needsEagerInit
                false, // hasConstants
                false, // isCxxModule
                true, // isTurboModule
            )
        }
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
