package io.bluewallet.bluewallet;

import android.app.HandoffActivityData;
import android.app.HandoffActivityDataRequestInfo;
import android.content.Intent;
import android.net.Uri;
import android.os.Process;
import android.os.Build;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

@RunWith(AndroidJUnit4.class)
public class ContinuityActivityTest {
    @Test
    public void activityAdvertisesAndClearsTheCurrentScreen() {
        Assume.assumeTrue(Build.VERSION.SDK_INT >= 37);
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                assertTrue(activity instanceof ContinuityMainActivity);
                ContinuityMainActivity handoffActivity = (ContinuityMainActivity) activity;
                String url = "bluewallet-handoff://handoff/receive?address=bc1qtest";
                handoffActivity.setContinuityActivity("first", url);
                assertTrue(handoffActivity.isHandoffEnabled());
                HandoffActivityData data = handoffActivity.onHandoffActivityDataRequested(new HandoffActivityDataRequestInfo(true));
                assertNotNull(data);
                assertEquals(url, data.getExtras().getString("io.bluewallet.bluewallet.CONTINUITY_URL"));
                handoffActivity.setContinuityActivity("second", url);
                handoffActivity.clearContinuityActivity("first");
                assertTrue(handoffActivity.isHandoffEnabled());
                handoffActivity.clearContinuityActivity("second");
                assertFalse(handoffActivity.isHandoffEnabled());
            });
        }
    }
    @Test
    public void rejectsForgedIntentsAndAcceptsSystemActivities() {
        Intent forged = new Intent(Intent.ACTION_VIEW, Uri.parse("bluewallet-handoff://handoff/receive?address=attacker"));
        forged.putExtra(ContinuityIntent.EXTRA_URL, "bluewallet-handoff://handoff/receive?address=attacker");
        ContinuityIntent.prepare(forged, Process.myUid());
        assertNull(forged.getData());
        assertNull(forged.getStringExtra(ContinuityIntent.EXTRA_URL));

        Intent system = new Intent();
        system.putExtra(ContinuityIntent.EXTRA_URL, "bluewallet-handoff://handoff/receive?address=bc1qtest");
        ContinuityIntent.prepare(system, Process.SYSTEM_UID);
        assertEquals("bluewallet-handoff://handoff/receive?address=bc1qtest", system.getDataString());
        assertEquals(Intent.ACTION_VIEW, system.getAction());
    }
}
