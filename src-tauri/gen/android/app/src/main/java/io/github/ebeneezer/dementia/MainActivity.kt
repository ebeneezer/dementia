package io.github.ebeneezer.dementia

import android.content.Intent
import android.webkit.WebView
import android.os.Bundle
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  private val shared = SharedFiles(this)

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    shared.bind(webView)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    shared.receive(intent)
  }

  override fun onDestroy() {
    shared.close()
    super.onDestroy()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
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
