package io.bluewallet.bluewallet

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Only Android's privileged components or this app can launch this unexported
 * activity. MainActivity is exported, so it must not trust arbitrary extras.
 */
class ContinuityReceiverActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val url = intent.getStringExtra(ContinuityIntent.EXTRA_URL)
        if (url != null) {
            val target = Intent(this, MainActivity::class.java).apply {
                putExtra(ContinuityIntent.EXTRA_URL, url)
                addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
            startActivity(target)
        }
        finish()
    }
}
