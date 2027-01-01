package io.github.ebeneezer.dementia

import android.app.Activity
import android.content.Context
import android.os.Build
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.WebView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.material.bottomsheet.BottomSheetBehavior
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.button.MaterialButton
import com.google.android.material.materialswitch.MaterialSwitch
import com.google.android.material.textfield.TextInputEditText
import com.google.android.material.textfield.TextInputLayout
import org.json.JSONObject

// A WebView password field can invoke a browser password manager even when
// Android Autofill is disabled. Local lock secrets have no website origin.
internal class LockField(context: Context) : TextInputEditText(context) {
    init {
        isSingleLine = true
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD or
            InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        isSaveEnabled = false
        if (Build.VERSION.SDK_INT >= 26) {
            importantForAutofill = IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
            imeOptions = imeOptions or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
        }
        if (Build.VERSION.SDK_INT >= 29) importantForContentCapture = IMPORTANT_FOR_CONTENT_CAPTURE_NO_EXCLUDE_DESCENDANTS
        if (Build.VERSION.SDK_INT >= 34) setIsCredential(false)
    }

    override fun getAutofillType() = AUTOFILL_TYPE_NONE
}

internal class LockEntry(private val activity: Activity) {
    private var dialog: BottomSheetDialog? = null
    private var token: String? = null
    private var retry: ((String) -> Unit)? = null

    fun close() { dialog?.dismiss() }

    fun bind(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        WebViewCompat.addWebMessageListener(view, "DementiaLockEntry",
            setOf("https://tauri.localhost", "http://tauri.localhost")) { _, message, _, main, reply ->
            if (!main) return@addWebMessageListener
            val args = runCatching { JSONObject(message.data ?: "") }.getOrNull() ?: return@addWebMessageListener
            val id = args.optString("token")
            if (id.isEmpty()) return@addWebMessageListener
            when (args.optString("op")) {
                "open" -> if (!activity.isFinishing && !activity.isDestroyed) {
                    close()
                    open(args, id) { result ->
                        reply.postMessage(result.put("token", id).toString())
                    }
                }
                "close" -> if (token == id) close()
                "error" -> if (token == id) retry?.invoke(args.optString("problem"))
            }
        }
    }

    private fun open(args: JSONObject, id: String, send: (JSONObject) -> Unit) {
        val sheet = BottomSheetDialog(activity)
        val c = sheet.context
        val keyboard = c.getSystemService(InputMethodManager::class.java)
        val create = args.optBoolean("create")
        val pad = (16 * c.resources.displayMetrics.density).toInt()
        val body = LinearLayout(c).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad, pad, pad)
            if (Build.VERSION.SDK_INT >= 26) importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        }
        val header = LinearLayout(c).apply { gravity = Gravity.CENTER_VERTICAL }
        val cancel = MaterialButton(c, null, com.google.android.material.R.attr.borderlessButtonStyle).apply {
            text = args.optString("cancel")
            setOnClickListener { sheet.cancel() }
        }
        val done = MaterialButton(c).apply { text = args.optString("action") }
        header.addView(cancel)
        header.addView(View(c), LinearLayout.LayoutParams(0, 1, 1f))
        header.addView(done)
        body.addView(header)
        val note = args.optString("note")
        if (note.isNotEmpty()) body.addView(TextView(c).apply {
            text = note
            setPadding(0, 0, 0, pad / 2)
        })
        fun field(hint: String, next: Boolean): LockField {
            val input = LockField(c).apply {
                imeOptions = imeOptions or (if (next) EditorInfo.IME_ACTION_NEXT else EditorInfo.IME_ACTION_DONE)
            }
            val group = TextInputLayout(c).apply {
                this.hint = hint
                endIconMode = TextInputLayout.END_ICON_PASSWORD_TOGGLE
                addView(input, LinearLayout.LayoutParams(-1, -2))
            }
            body.addView(group, LinearLayout.LayoutParams(-1, -2).apply { topMargin = pad / 2 })
            return input
        }
        val first = field(args.optString("hint"), create)
        val repeat = if (create) field(args.optString("repeat"), false) else null
        val enroll = MaterialSwitch(c).apply {
            text = args.optString("method")
            isChecked = args.optBoolean("enabled")
            minHeight = pad * 3
        }
        if (enroll.text.isNotEmpty()) body.addView(enroll, LinearLayout.LayoutParams(-1, -2))
        val error = TextView(c).apply {
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
            visibility = View.GONE
        }
        body.addView(error)
        fun focus() {
            first.requestFocus()
            first.post { if (sheet.isShowing) keyboard.showSoftInput(first, InputMethodManager.SHOW_IMPLICIT) }
        }
        fun submitting(busy: Boolean) {
            done.isEnabled = !busy
            cancel.isEnabled = !busy
            first.isEnabled = !busy
            repeat?.isEnabled = !busy
            enroll.isEnabled = !busy
            sheet.setCancelable(!busy)
            sheet.behavior.isDraggable = !busy
        }
        done.setOnClickListener {
            if (done.isEnabled) {
                val data = JSONObject().put("op", "submit").put("value", first.text.toString())
                    .put("repeat", repeat?.text?.toString()).put("enabled", enroll.isChecked)
                submitting(true)
                send(data)
            }
        }
        (repeat ?: first).setOnEditorActionListener { _, action, _ ->
            if (action == EditorInfo.IME_ACTION_DONE) done.performClick() else false
        }
        sheet.setCanceledOnTouchOutside(true)
        sheet.setContentView(ScrollView(c).apply { addView(body) })
        sheet.window?.apply {
            addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE or
                WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE)
        }
        sheet.setOnCancelListener { send(JSONObject().put("op", "cancel")) }
        sheet.setOnDismissListener {
            first.text?.clear()
            repeat?.text?.clear()
            if (dialog === sheet) { dialog = null; retry = null; token = null }
        }
        sheet.setOnShowListener {
            sheet.behavior.state = BottomSheetBehavior.STATE_EXPANDED
            focus()
        }
        dialog = sheet
        token = id
        retry = {
            submitting(false)
            error.text = it
            error.visibility = View.VISIBLE
            first.selectAll()
            focus()
        }
        sheet.show()
    }
}
