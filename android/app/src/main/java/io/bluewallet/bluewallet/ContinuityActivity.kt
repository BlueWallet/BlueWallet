package io.bluewallet.bluewallet

// Kept free of Android 17 classes so older devices can load the settings module.
interface ContinuityActivity {
    fun setContinuityActivity(id: String, url: String)
    fun clearContinuityActivity(id: String)
}
