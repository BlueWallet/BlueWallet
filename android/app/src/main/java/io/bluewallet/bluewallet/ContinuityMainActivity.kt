package io.bluewallet.bluewallet

import android.app.HandoffActivityData
import android.app.HandoffActivityDataRequestInfo
import android.content.ComponentName
import android.os.PersistableBundle
import androidx.annotation.RequiresApi

// Loaded only on API 37+. Keeping these types off MainActivity prevents ART
// from resolving unavailable framework classes when starting on older Android.
@RequiresApi(37)
class ContinuityMainActivity : MainActivity(), ContinuityActivity {
    private var continuityId: String? = null
    private var continuityData: HandoffActivityData? = null

    override fun setContinuityActivity(id: String, url: String) {
        val extras = PersistableBundle().apply { putString(ContinuityIntent.EXTRA_URL, url) }
        continuityData = HandoffActivityData.Builder(ComponentName(this, ContinuityReceiverActivity::class.java)).setExtras(extras).build()
        continuityId = id
        setHandoffEnabled(true, null)
    }

    override fun clearContinuityActivity(id: String) {
        if (continuityId != id) return
        continuityId = null
        continuityData = null
        setHandoffEnabled(false, null)
    }

    override fun onHandoffActivityDataRequested(request: HandoffActivityDataRequestInfo): HandoffActivityData? = continuityData
}
