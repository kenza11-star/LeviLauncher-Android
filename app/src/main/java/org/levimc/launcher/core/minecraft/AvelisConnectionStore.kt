package org.levimc.launcher.core.minecraft

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.net.URI
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal object AvelisConnectionPolicy {
    const val DEFAULT_ORIGIN = "https://avelismc.kennkouu1.workers.dev"

    fun origin(raw: String): String? {
        val uri = runCatching { URI(raw.trim().trimEnd('/')) }.getOrNull() ?: return null
        if (uri.scheme != "https" || uri.host.isNullOrEmpty() || uri.userInfo != null ||
            uri.query != null || uri.fragment != null || uri.port !in -1..65535 ||
            uri.rawPath !in setOf("", "/mcp", "/device/poll")) return null
        return "https://${uri.rawAuthority}"
    }

    fun tokenFor(origin: String, entered: String, savedOrigin: String?, savedToken: String?): String? {
        val candidate = entered.trim().ifEmpty { if (origin == savedOrigin) savedToken.orEmpty() else "" }
        return candidate.takeIf { it.length in 32..512 && it.all { c -> c.code in 33..126 } }
    }

    fun retryDelay(previous: Long, authError: Boolean): Long =
        if (authError) 8000L else (previous.coerceIn(350L, 1200L) * 2).coerceAtMost(2000L)
}

internal data class AvelisConnectionConfig(val origin: String, val token: String, val autoConnect: Boolean)

/** Encrypted, app-private, excluded from Android backup. Never store consent or gameplay data here. */
internal class AvelisConnectionStore(context: Context) {
    private val file = AtomicFile(File(context.noBackupFilesDir, "avelismc-connection-v1"))
    private val alias = "avelismc.connection.v1"
    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build())
        }.generateKey()
    }
    fun load(): AvelisConnectionConfig? = runCatching {
        val wrapper = JSONObject(String(file.readFully(), Charsets.UTF_8))
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(wrapper.getString("iv"), Base64.NO_WRAP)))
        val payload = JSONObject(String(cipher.doFinal(Base64.decode(wrapper.getString("data"), Base64.NO_WRAP)), Charsets.UTF_8))
        val origin = AvelisConnectionPolicy.origin(payload.getString("origin")) ?: return null
        val token = AvelisConnectionPolicy.tokenFor(origin, payload.getString("token"), null, null) ?: return null
        AvelisConnectionConfig(origin, token, payload.optBoolean("autoConnect", true))
    }.getOrNull()

    fun save(config: AvelisConnectionConfig) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        val payload = JSONObject().put("origin", config.origin).put("token", config.token).put("autoConnect", config.autoConnect)
        val wrapper = JSONObject().put("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            .put("data", Base64.encodeToString(cipher.doFinal(payload.toString().toByteArray(Charsets.UTF_8)), Base64.NO_WRAP))
        val output = file.startWrite()
        try { output.write(wrapper.toString().toByteArray(Charsets.UTF_8)); file.finishWrite(output) }
        catch (error: Exception) { file.failWrite(output); throw error }
    }
    fun clear() = file.delete()
}
