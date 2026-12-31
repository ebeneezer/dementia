package io.github.ebeneezer.dementia

import android.content.Intent
import android.webkit.WebView
import android.os.Bundle
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

internal fun excludeNoteAutofill(webView: WebView) {
  // The local WebView hosts notes, not a website login. Keep its virtual
  // form fields and internal origin out of Android's autofill service.
  if (android.os.Build.VERSION.SDK_INT >= 26) {
    webView.importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
  }
}

class MainActivity : TauriActivity() {
  private lateinit var shared: SharedFiles
  private val lockEntry by lazy { LockEntry(this) }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    excludeNoteAutofill(webView)
    shared.bind(webView)
    lockEntry.bind(webView)
    if (android.os.Build.VERSION.SDK_INT >= 30) Biometry(this).bind(webView)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    shared.receive(intent)
  }

  override fun onDestroy() {
    lockEntry.close()
    shared.close()
    super.onDestroy()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    // cacheDir needs the attached activity context. Tauri may already call
    // onWebViewCreate from super.onCreate, so bind the helper first.
    shared = SharedFiles(this)
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    shared.receive(intent)

    // Wry puts the WebView in this frame. Size it to the unobstructed area
    // once, including the keyboard's suggestion strip and navigation bar.
    val content = findViewById<View>(android.R.id.content)
    val edges = WindowInsetsCompat.Type.systemBars() or
      WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val safe = insets.getInsets(edges)
      view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(content)
  }
}
