package io.github.ebeneezer.dementia

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

// Only the app's main frame can request a user-selected destination or
// consume streams delivered by the Android Sharesheet. No filesystem paths.
class SharedFiles(private val activity: MainActivity) {
    private val worker = Executors.newSingleThreadExecutor()
    private val incoming = ArrayDeque<Uri>()
    private var client: JavaScriptReplyProxy? = null
    private var output: OutputStream? = null
    private var input: InputStream? = null
    private var saving = false
    private var receiving = false

    @Suppress("DEPRECATION")
    fun receive(intent: Intent) {
        val uris = when (intent.action) {
            Intent.ACTION_SEND -> listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
            Intent.ACTION_SEND_MULTIPLE -> intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
            else -> return
        }
        incoming.addAll(uris.filter { it.scheme == "content" && it.authority != activity.packageName + ".fileprovider" })
        intent.removeExtra(Intent.EXTRA_STREAM)
        offer()
    }

    private fun offer() {
        if (!receiving && incoming.isNotEmpty()) client?.postMessage(JSONObject().put("offer", incoming.size).toString())
    }

    private fun send(key: String, data: String) {
        activity.runOnUiThread { client?.postMessage(JSONObject().put(key, data).toString()) }
    }

    private fun read() {
        if (!receiving) return
        val uri = incoming.firstOrNull()
        if (uri == null) {
            receiving = false
            send("incoming", "done")
            return
        }
        worker.execute {
            try {
                val resolver = activity.contentResolver
                if (input == null) {
                    val column = OpenableColumns.DISPLAY_NAME
                    val name = resolver.query(uri, arrayOf(column), null, null, null)?.use {
                        if (it.moveToFirst()) it.getString(0) else null
                    } ?: "File"
                    input = requireNotNull(resolver.openInputStream(uri))
                    send("metadata", JSONObject().put("name", name).put("mime", resolver.getType(uri) ?: "").toString())
                }
                val bytes = ByteArray(393216)
                val n = input!!.read(bytes)
                if (n > 0) send("chunk", Base64.encodeToString(bytes, 0, n, Base64.NO_WRAP))
                else {
                    input?.close()
                    input = null
                    activity.runOnUiThread {
                        incoming.removeFirstOrNull()
                        send("incoming", "file")
                    }
                }
            } catch (_: Exception) {
                runCatching { input?.close() }
                input = null
                activity.runOnUiThread {
                    receiving = false
                    incoming.clear()
                    send("incoming", "error")
                }
            }
        }
    }

    private fun finish(result: String) {
        val closed = runCatching { output?.close() }
        output = null
        activity.runOnUiThread {
            saving = false
            send("export", if (closed.isSuccess) result else "error")
        }
    }

    private fun save(request: JSONObject) {
        if (saving) return
        saving = true
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = request.getString("mime").substringBefore(';').ifEmpty { "application/octet-stream" }
            putExtra(Intent.EXTRA_TITLE, request.getString("name"))
        }
        try {
            activity.launchActivityForResult(intent) { result ->
                val uri = result?.data?.data
                if (result?.resultCode != Activity.RESULT_OK || uri == null) finish("cancel")
                else worker.execute {
                    try {
                        output = requireNotNull(activity.contentResolver.openOutputStream(uri, "wt"))
                        send("export", "next")
                    } catch (_: Exception) { finish("error") }
                }
            }
        } catch (_: Exception) { finish("error") }
    }

    fun bind(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        WebViewCompat.addWebMessageListener(view, "DementiaFiles", setOf("https://tauri.localhost", "http://tauri.localhost")) {
                _, message, _, main, reply ->
            if (main) {
                val request = JSONObject(message.data ?: "{}")
                when (request.optString("op")) {
                    "locale" -> {
                        val locales = activity.resources.configuration.locales
                        val tags = JSONArray()
                        for (i in 0 until locales.size()) tags.put(locales[i].toLanguageTag())
                        reply.postMessage(JSONObject().put("languages", tags).toString())
                    }
                    "ready" -> { client = reply; offer() }
                    "accept" -> { receiving = true; read() }
                    "skip" -> incoming.clear()
                    "more" -> read()
                    "save" -> save(request)
                    "abort" -> worker.execute { finish("error") }
                    "write" -> worker.execute {
                        try {
                            val data = request.getString("data")
                            if (data.isEmpty()) finish("done")
                            else {
                                requireNotNull(output).write(Base64.decode(data, Base64.NO_WRAP))
                                send("export", "next")
                            }
                        } catch (_: Exception) { finish("error") }
                    }
                }
            }
        }
    }

    fun close() {
        client = null
        worker.execute {
            runCatching { input?.close() }
            runCatching { output?.close() }
        }
        worker.shutdown()
    }
}
