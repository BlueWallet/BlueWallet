package io.bluewallet.bluewallet

import android.content.Intent
import android.net.Uri
import android.os.Process

object ContinuityIntent {
    const val EXTRA_URL = "io.bluewallet.bluewallet.CONTINUITY_URL"

    @JvmStatic
    fun prepare(intent: Intent, callerUid: Int?) {
        val url = intent.getStringExtra(EXTRA_URL)
        intent.removeExtra(EXTRA_URL)
        // MainActivity is exported; neither an Intent extra nor a custom scheme
        // authenticates the sender. The private receiver forwards with this app’s UID.
        if (intent.data?.scheme.equals("bluewallet-handoff", ignoreCase = true)) {
            intent.data = null
        }
        if ((callerUid != Process.SYSTEM_UID && callerUid != Process.myUid()) || url == null) return
        val uri = Uri.parse(url)
        if (uri.scheme == "bluewallet-handoff" && uri.host == "handoff" &&
            uri.path in listOf("/receive", "/transaction", "/address")) {
            intent.action = Intent.ACTION_VIEW
            intent.data = uri
        }
    }
}
