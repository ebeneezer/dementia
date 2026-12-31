package io.github.ebeneezer.dementia

import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class MainActivityTest {
    @Test
    fun constructsBeforeAndroidAttachesTheContext() {
        // Stop before onCreate, where Tauri starts the native ARM library.
        // An eager read of cacheDir in the constructor crashed build 3003.
        val activity = Robolectric.buildActivity(MainActivity::class.java).get()
        assertNotNull(activity.cacheDir)
    }
}
