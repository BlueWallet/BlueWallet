package io.bluewallet.bluewallet

import android.app.Activity
import android.content.Intent
import android.os.Build
import androidx.core.app.CoreComponentFactory

class BlueWalletAppComponentFactory : CoreComponentFactory() {
    override fun instantiateActivity(classLoader: ClassLoader, className: String, intent: Intent?): Activity {
        val activityClass = if (Build.VERSION.SDK_INT >= 37 && className == "io.bluewallet.bluewallet.MainActivity") {
            "io.bluewallet.bluewallet.ContinuityMainActivity"
        } else {
            className
        }
        return super.instantiateActivity(classLoader, activityClass, intent)
    }
}
