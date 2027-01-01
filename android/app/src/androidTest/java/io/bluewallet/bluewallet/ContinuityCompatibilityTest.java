package io.bluewallet.bluewallet;

import android.os.Build;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

@RunWith(AndroidJUnit4.class)
public class ContinuityCompatibilityTest {
    @Test
    public void mainActivityCanBeReflectedAndLoadsTheSupportedImplementation() {
        // CaptureProtection enumerates activity methods; API 37 signatures on
        // MainActivity caused NoClassDefFoundError on older Android releases.
        assertTrue(MainActivity.class.getDeclaredMethods().length > 0);
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity ->
                assertEquals(Build.VERSION.SDK_INT >= 37, activity instanceof ContinuityActivity));
        }
    }
}
