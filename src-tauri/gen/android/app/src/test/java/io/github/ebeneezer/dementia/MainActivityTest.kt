package io.github.ebeneezer.dementia

import android.view.View
import android.webkit.WebView
import org.junit.Assert.assertEquals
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
    fun noteFieldsAreExcludedFromSystemAutofill() {
        val activity = Robolectric.buildActivity(MainActivity::class.java).get()
        val webView = WebView(activity)
        excludeNoteAutofill(webView)
        assertEquals(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS, webView.importantForAutofill)
        webView.destroy()
    }

    @Test
    fun lockSecretIsNotAnAutofillOrCredentialTarget() {
        val activity = Robolectric.buildActivity(MainActivity::class.java).get()
        activity.setTheme(R.style.Theme_dementia)
        val field = LockField(activity)
        assertEquals(View.AUTOFILL_TYPE_NONE, field.autofillType)
        assertEquals(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS, field.importantForAutofill)
        assertEquals(View.IMPORTANT_FOR_CONTENT_CAPTURE_NO_EXCLUDE_DESCENDANTS, field.importantForContentCapture)
        assertEquals(false, field.isCredential)
        assertEquals(false, field.isSaveEnabled)
    }

    @Test
    fun constructsBeforeAndroidAttachesTheContext() {
        // Stop before onCreate, where Tauri starts the native ARM library.
        // An eager read of cacheDir in the constructor crashed build 3003.
        val activity = Robolectric.buildActivity(MainActivity::class.java).get()
        assertNotNull(activity.cacheDir)
    }
}
