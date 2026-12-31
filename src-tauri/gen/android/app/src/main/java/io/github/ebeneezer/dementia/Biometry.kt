package io.github.ebeneezer.dementia

import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.CancellationSignal
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.webkit.WebView
import androidx.annotation.RequiresApi
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

// API 30 exposes a capability check for strong biometrics and per-operation
// authentication. Older Android versions keep password-only access.
@RequiresApi(30)
class Biometry(private val activity: MainActivity) {
    private var active: CancellationSignal? = null
    private val prefs = activity.getSharedPreferences("lock-keys", 0)

    fun bind(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        WebViewCompat.addWebMessageListener(view, "DementiaBiometry",
            setOf("https://tauri.localhost", "http://tauri.localhost")) { _, message, _, main, reply ->
            if (main) {
                val request = JSONObject(message.data ?: "{}")
                fun finish(value: String) {
                    reply.postMessage(JSONObject().put("token", request.optString("token"))
                        .put("result", value).toString())
                }
                try { perform(request, ::finish) } catch (_: Exception) { finish("") }
            }
        }
    }

    private fun perform(request: JSONObject, finish: (String) -> Unit) {
        val salt = request.getString("salt")
        require(salt.matches(Regex("[a-f0-9-]{36}")))
        val alias = "dementia.protection.$salt"
        val action = request.getString("action")
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        if (action == "delete") {
            store.deleteEntry(alias)
            prefs.edit().remove(alias).apply()
            return finish("ok")
        }
        val strong = BiometricManager.Authenticators.BIOMETRIC_STRONG
        val hardware = activity.getSystemService(BiometricManager::class.java)
        if (hardware.canAuthenticate(strong) != BiometricManager.BIOMETRIC_SUCCESS) return finish("")
        val stored = prefs.getString(alias, null)
        if (action == "status") {
            return finish(if (stored != null && store.containsAlias(alias)) "saved" else "available")
        }
        require(active == null)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        val input: ByteArray
        if (action == "save") {
            input = Base64.decode(request.getString("data"), Base64.NO_WRAP)
            require(input.size == 32)
            val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
            generator.init(KeyGenParameterSpec.Builder(alias,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).setUserAuthenticationRequired(true)
                .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
                .setInvalidatedByBiometricEnrollment(true).build())
            cipher.init(Cipher.ENCRYPT_MODE, generator.generateKey())
        } else {
            require(action == "read")
            val bytes = Base64.decode(requireNotNull(stored), Base64.NO_WRAP)
            require(bytes.size == 60)
            input = bytes.copyOfRange(12, bytes.size)
            cipher.init(Cipher.DECRYPT_MODE, store.getKey(alias, null) as SecretKey,
                GCMParameterSpec(128, bytes, 0, 12))
        }
        val executor = activity.mainExecutor
        val signal = CancellationSignal()
        val prompt = BiometricPrompt.Builder(activity).setTitle(request.getString("reason"))
            .setAllowedAuthenticators(strong)
            .setNegativeButton(request.optString("fallback", activity.getString(android.R.string.cancel)), executor) { _, _ ->
                active = null
                input.fill(0)
                finish("")
            }.build()
        active = signal
        try {
            prompt.authenticate(BiometricPrompt.CryptoObject(cipher), signal, executor,
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationError(code: Int, message: CharSequence) {
                        active = null
                        input.fill(0)
                        finish("")
                    }
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        active = null
                        try {
                            val authenticated = requireNotNull(result.cryptoObject?.cipher)
                            val output = authenticated.doFinal(input)
                            if (action == "save") {
                                val blob = Base64.encodeToString(authenticated.iv + output, Base64.NO_WRAP)
                                finish(if (prefs.edit().putString(alias, blob).commit()) "ok" else "")
                            } else {
                                finish(Base64.encodeToString(output, Base64.NO_WRAP))
                                output.fill(0)
                            }
                        } catch (_: Exception) { finish("") } finally { input.fill(0) }
                    }
                })
        } catch (_: Exception) { active = null; input.fill(0); finish("") }
    }
}
