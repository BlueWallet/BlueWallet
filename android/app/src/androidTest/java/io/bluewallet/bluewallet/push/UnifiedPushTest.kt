package io.bluewallet.bluewallet.push

import android.content.Context
import android.content.Intent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** What the distributor tells us, fed to the receiver the way the system would. Our own package plays the distributor. */
@RunWith(AndroidJUnit4::class)
class UnifiedPushTest {
    private val context: Context = InstrumentationRegistry.getInstrumentation().targetContext
    private val prefs = context.getSharedPreferences("unifiedpush", Context.MODE_PRIVATE)
    private val endpoint = "https://ntfy.sh/upAbCdEf?up=1"
    private lateinit var saved: Map<String, *>

    @Before
    fun register() {
        saved = prefs.all
        prefs.edit().clear().commit()
        UnifiedPush.register(context, context.packageName, "VAPID")
    }

    @After
    fun restore() {
        val editor = prefs.edit().clear()
        saved.forEach { (name, value) -> editor.putString(name, value as String) }
        editor.commit()
    }

    private fun token() = prefs.getString("token", null)

    private fun receive(action: String, token: String?, extras: Intent.() -> Unit = {}) =
        UnifiedPush.Receiver().onReceive(context, Intent("org.unifiedpush.android.connector.$action").putExtra("token", token).apply(extras))

    /** `endpoint()` hides an endpoint of a distributor that is not installed, and ours is not a real one. */
    private fun storedEndpoint() = prefs.getString("endpoint", null)

    @Test
    fun keepsTheEndpointTheDistributorGave() {
        receive("NEW_ENDPOINT", token()) { putExtra("endpoint", endpoint) }
        assertEquals(endpoint, storedEndpoint())

        // asking the same distributor again keeps the registration, so the endpoint stays the same
        val token = token()
        UnifiedPush.register(context, context.packageName, "VAPID")
        assertEquals(token, token())
        assertEquals(endpoint, storedEndpoint())
    }

    @Test
    fun ignoresBroadcastsWithoutOurToken() {
        receive("NEW_ENDPOINT", "somebody-else") { putExtra("endpoint", "https://evil.example/steal") }
        receive("NEW_ENDPOINT", null) { putExtra("endpoint", "https://evil.example/steal") }
        assertNull(storedEndpoint())

        receive("NEW_ENDPOINT", token()) { putExtra("endpoint", endpoint) }
        receive("UNREGISTERED", "somebody-else")
        assertEquals(endpoint, storedEndpoint())
    }

    @Test
    fun reportsARefusedRegistrationAndDropsItsToken() {
        val refused = token()
        receive("REGISTRATION_FAILED", refused) { putExtra("reason", "ACTION_REQUIRED") }
        assertEquals("ACTION_REQUIRED", assertThrows(IllegalStateException::class.java) { UnifiedPush.endpoint(context) }.message)

        // the next attempt starts clean, with a token the distributor has not refused
        UnifiedPush.register(context, context.packageName, "VAPID")
        assertNull(UnifiedPush.endpoint(context))
        assert(token() != null && token() != refused)
    }

    @Test
    fun forgetsTheEndpointWhenTheDistributorUnregistersUs() {
        receive("NEW_ENDPOINT", token()) { putExtra("endpoint", endpoint) }
        receive("UNREGISTERED", token())
        assertNull(storedEndpoint())
        assertNull(token())
    }

    @Test
    fun anotherDistributorStartsANewRegistration() {
        val first = token()
        receive("NEW_ENDPOINT", first) { putExtra("endpoint", endpoint) }

        UnifiedPush.register(context, "org.example.other", null)

        assertNull(storedEndpoint())
        assert(token() != first)
        // the first distributor no longer knows a secret of ours
        receive("NEW_ENDPOINT", first) { putExtra("endpoint", endpoint) }
        assertNull(storedEndpoint())
    }
}
