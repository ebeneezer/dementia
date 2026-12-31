package io.github.ebeneezer.dementia

import android.app.Activity
import android.content.ClipData
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.WebView
import android.webkit.MimeTypeMap
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia
import androidx.core.content.FileProvider
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.File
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
    private var gallery: ArrayDeque<Uri>? = null
    private var client: JavaScriptReplyProxy? = null
    private var output: OutputStream? = null
    private var input: InputStream? = null
    private var saving = false
    private var receiving = false
    private val exports = File(activity.cacheDir, "outgoing")
    private data class Share(val file: File, val name: String, val mime: String, val size: Long)
    private var outgoing: Share? = null

    // Only an explicit external share needs a readable copy. Keep its actual
    // filename random, and resume cleanup after Android kills the process.
    private companion object {
        fun expire(file: File) {
            val remaining = file.lastModified() + 15 * 60_000L - System.currentTimeMillis()
            if (remaining <= 0) file.delete()
            else Handler(Looper.getMainLooper()).postDelayed({ file.delete() }, remaining.coerceAtMost(15 * 60_000L))
        }
    }

    init {
        worker.execute { exports.listFiles()?.forEach { expire(it) } }
    }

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

    // Resolve picker URIs here, while Android's grant is active. The WebView
    // can expose a File for a provider even when File.slice() is unreadable.
    private fun pickMedia() {
        if (receiving || incoming.isNotEmpty() || saving) {
            send("incoming", "pickError")
            return
        }
        receiving = true
        gallery = ArrayDeque()
        try {
            val picker = PickMultipleVisualMedia()
            activity.launchActivityForResult(picker.createIntent(activity, PickVisualMediaRequest())) { result ->
                val selected = picker.parseResult(result?.resultCode ?: Activity.RESULT_CANCELED, result?.data)
                gallery?.addAll(selected.filter { it.scheme == "content" && it.authority != activity.packageName + ".fileprovider" })
                read()
            }
        } catch (_: Exception) { completeRead(false) }
    }

    private fun completeRead(ok: Boolean) {
        val picked = gallery != null
        gallery = null
        receiving = false
        if (!ok && !picked) incoming.clear()
        send("incoming", when {
            picked -> if (ok) "picked" else "pickError"
            ok -> "done"
            else -> "error"
        })
        if (picked) offer()
    }

    private fun read() {
        if (!receiving) return
        val queue = gallery ?: incoming
        val uri = queue.firstOrNull()
        if (uri == null) {
            completeRead(true)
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
                        queue.removeFirstOrNull()
                        send("incoming", "file")
                    }
                }
            } catch (_: Exception) {
                runCatching { input?.close() }
                input = null
                activity.runOnUiThread { completeRead(false) }
            }
        }
    }

    private fun finish(result: String) {
        val closed = runCatching { output?.close() }
        output = null
        val share = outgoing
        outgoing = null
        activity.runOnUiThread {
            saving = false
            var status = if (closed.isSuccess) result else "error"
            if (share != null) {
                if (status == "done") {
                    try {
                        check(share.file.length() == share.size && !activity.isDestroyed)
                        val uri = FileProvider.getUriForFile(activity, activity.packageName + ".fileprovider", share.file, share.name)
                        val sendFile = Intent(Intent.ACTION_SEND).apply {
                            type = share.mime
                            putExtra(Intent.EXTRA_STREAM, uri)
                            clipData = ClipData.newRawUri(share.name, uri)
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        }
                        val chooser = Intent.createChooser(sendFile, null).apply {
                            putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(ComponentName(activity, MainActivity::class.java)))
                        }
                        activity.startActivity(chooser)
                        expire(share.file)
                    } catch (_: Exception) { status = "error" }
                }
                if (status != "done") share.file.delete()
            }
            send("export", status)
        }
    }

    private fun share(request: JSONObject) {
        if (saving) return
        saving = true
        worker.execute {
            try {
                val name = request.getString("name")
                val size = request.getLong("size")
                val mime = request.getString("mime").substringBefore(';').ifEmpty { "application/octet-stream" }
                val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) ?: "bin"
                check(exports.isDirectory || exports.mkdirs())
                val file = File.createTempFile("share-", ".$extension", exports)
                outgoing = Share(file, name, mime, size)
                output = file.outputStream()
                send("export", "next")
            } catch (_: Exception) { finish("error") }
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
                    "pickMedia" -> pickMedia()
                    "accept" -> { receiving = true; read() }
                    "skip" -> incoming.clear()
                    "more" -> read()
                    "save" -> save(request)
                    "share" -> share(request)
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
            outgoing?.file?.delete()
        }
        worker.shutdown()
    }
}
