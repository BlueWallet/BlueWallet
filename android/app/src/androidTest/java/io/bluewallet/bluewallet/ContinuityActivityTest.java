package io.bluewallet.bluewallet;

import android.app.HandoffActivityData;
import android.app.HandoffActivityDataRequestInfo;
import android.os.Build;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Assume;
import org.junit.Test;
import org.junit.runner.RunWith;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

@RunWith(AndroidJUnit4.class)
public class ContinuityActivityTest {
    @Test
    public void activityAdvertisesAndClearsTheCurrentScreen() {
        Assume.assumeTrue(Build.VERSION.SDK_INT >= 37);
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                String url = "bluewallet-handoff://handoff/receive?address=bc1qtest";
                activity.setContinuityActivity("first", url);
                assertTrue(activity.isHandoffEnabled());
                HandoffActivityData data = activity.onHandoffActivityDataRequested(new HandoffActivityDataRequestInfo(true));
                assertNotNull(data);
                assertEquals(url, data.getExtras().getString("io.bluewallet.bluewallet.CONTINUITY_URL"));
                activity.setContinuityActivity("second", url);
                activity.clearContinuityActivity("first");
                assertTrue(activity.isHandoffEnabled());
                activity.clearContinuityActivity("second");
                assertFalse(activity.isHandoffEnabled());
            });
        }
    }
}
