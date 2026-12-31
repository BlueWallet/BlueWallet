package io.bluewallet.bluewallet;

import android.app.HandoffActivityData;
import android.app.HandoffActivityDataRequestInfo;
import android.content.Intent;
import android.net.Uri;
import android.os.Process;
import android.os.Build;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.atomic.AtomicReference;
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
                assertEquals(ContinuityReceiverActivity.class.getName(), data.getComponentName().getClassName());
                try {
                    assertFalse(activity.getPackageManager().getActivityInfo(data.getComponentName(), 0).exported);
                } catch (android.content.pm.PackageManager.NameNotFoundException e) {
                    throw new AssertionError(e);
                }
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
    public void privateReceiverForwardsToMainActivityThroughAndroidLifecycle() throws Exception {
        Assume.assumeTrue(Build.VERSION.SDK_INT >= 37);
        String url = "bluewallet-handoff://handoff/receive?address=bc1qtest";
        ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class);
        scenario.onActivity(activity -> {
            Intent continuation = new Intent(activity, ContinuityReceiverActivity.class);
            continuation.putExtra(ContinuityIntent.EXTRA_URL, url);
            activity.startActivity(continuation);
        });
        AtomicReference<String> received = new AtomicReference<>();
        for (int i = 0; i < 30 && !url.equals(received.get()); i++) {
            InstrumentationRegistry.getInstrumentation().waitForIdleSync();
            scenario.onActivity(activity -> received.set(activity.getIntent().getDataString()));
            if (!url.equals(received.get())) Thread.sleep(100);
        }
        assertEquals(url, received.get());
        // Native-stack transitions can leave ActivityScenario waiting for DESTROYED
        // even after finish; remove the task explicitly instead of blocking close().
        scenario.onActivity(android.app.Activity::finishAndRemoveTask);
    }

    @Test
    public void rejectsForgedIntentsAndAcceptsSystemActivities() {
        Intent forged = new Intent(Intent.ACTION_VIEW, Uri.parse("bluewallet-handoff://handoff/receive?address=attacker"));
        forged.putExtra(ContinuityIntent.EXTRA_URL, "bluewallet-handoff://handoff/receive?address=attacker");
        ContinuityIntent.prepare(forged, 12345);
        assertNull(forged.getData());
        assertNull(forged.getStringExtra(ContinuityIntent.EXTRA_URL));

        Intent hidden = new Intent();
        hidden.putExtra(ContinuityIntent.EXTRA_URL, "bluewallet-handoff://handoff/receive?address=attacker");
        ContinuityIntent.prepare(hidden, Process.INVALID_UID);
        assertNull(hidden.getData());
        assertNull(hidden.getStringExtra(ContinuityIntent.EXTRA_URL));

        Intent system = new Intent();
        system.putExtra(ContinuityIntent.EXTRA_URL, "bluewallet-handoff://handoff/receive?address=bc1qtest");
        ContinuityIntent.prepare(system, Process.SYSTEM_UID);
        assertEquals("bluewallet-handoff://handoff/receive?address=bc1qtest", system.getDataString());
        assertEquals(Intent.ACTION_VIEW, system.getAction());

        Intent forwarded = new Intent();
        forwarded.putExtra(ContinuityIntent.EXTRA_URL, "bluewallet-handoff://handoff/receive?address=bc1qtest");
        ContinuityIntent.prepare(forwarded, Process.myUid());
        assertEquals("bluewallet-handoff://handoff/receive?address=bc1qtest", forwarded.getDataString());

        Intent removed = new Intent();
        removed.putExtra(ContinuityIntent.EXTRA_URL, "bluewallet-handoff://handoff/address?address=bc1qtest");
        ContinuityIntent.prepare(removed, Process.myUid());
        assertNull(removed.getData());
    }
}
