package io.github.eslamhafez1412.teamops.data

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Stores the access token encrypted with an AndroidKeyStore key, on top of ordinary
 * preferences that hold only ciphertext.
 *
 * Nothing here is allowed to throw at construction time: if the keystore or the
 * preferences are unavailable the store degrades to memory for this launch, so the
 * app still opens and the user can sign in.
 */
class TokenStore(context: Context) {

    private val appContext = context.applicationContext
    private val memory = HashMap<String, String>()

    private val prefs: SharedPreferences? = try {
        appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    } catch (error: Throwable) {
        null
    }

    private val crypto: Crypto? = try {
        Crypto()
    } catch (error: Throwable) {
        null
    }

    var token: String?
        get() = read(KEY_TOKEN)
        set(value) = write(KEY_TOKEN, value)

    var expiresAt: String?
        get() = read(KEY_EXPIRES)
        set(value) = write(KEY_EXPIRES, value)

    var refreshToken: String?
        get() = read(KEY_REFRESH)
        set(value) = write(KEY_REFRESH, value)

    var theme: String?
        get() = read(KEY_THEME)
        set(value) = write(KEY_THEME, value)

    fun clearSession() {
        write(KEY_TOKEN, null)
        write(KEY_REFRESH, null)
        write(KEY_EXPIRES, null)
    }

    private fun read(key: String): String? {
        val stored = try {
            prefs?.getString(key, null)
        } catch (error: Throwable) {
            null
        } ?: return memory[key]
        // Phase 1.1: an older build could store the token as plain text. Rewrite it
        // encrypted the first time it is read, so no plaintext token stays on the
        // device, and the user is not signed out by the upgrade.
        if (stored.startsWith(PLAIN)) {
            val legacy = stored.removePrefix(PLAIN)
            write(key, legacy)
            return legacy
        }
        val cipher = crypto ?: return null
        return try {
            cipher.decrypt(stored)
        } catch (error: Throwable) {
            null
        }
    }

    private fun write(key: String, value: String?) {
        if (value == null) {
            memory.remove(key)
            try {
                prefs?.edit()?.remove(key)?.apply()
            } catch (error: Throwable) {
                /* nothing else to do */
            }
            return
        }
        val cipher = crypto
        if (cipher == null || prefs == null) {
            memory[key] = value
            return
        }
        try {
            prefs.edit().putString(key, cipher.encrypt(value)).apply()
        } catch (error: Throwable) {
            memory[key] = value
        }
    }

    private class Crypto {
        private val keyStore: KeyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

        private val secretKey: SecretKey = run {
            val existing = keyStore.getEntry(ALIAS, null)
            if (existing is KeyStore.SecretKeyEntry) {
                existing.secretKey
            } else {
                val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
                generator.init(
                    KeyGenParameterSpec.Builder(
                        ALIAS,
                        KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
                    )
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .setKeySize(256)
                        .build()
                )
                generator.generateKey()
            }
        }

        fun encrypt(plain: String): String {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, secretKey)
            val payload = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
            return Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + ":" +
                Base64.encodeToString(payload, Base64.NO_WRAP)
        }

        fun decrypt(stored: String): String {
            val parts = stored.split(":")
            if (parts.size != 2) throw IllegalArgumentException("Malformed stored value.")
            val iv = Base64.decode(parts[0], Base64.NO_WRAP)
            val payload = Base64.decode(parts[1], Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, secretKey, GCMParameterSpec(128, iv))
            return String(cipher.doFinal(payload), Charsets.UTF_8)
        }

        private companion object {
            const val ALIAS = "app_store_key"
        }
    }

    private companion object {
        const val PREFS = "app_store"
        const val KEY_TOKEN = "access_token"
        const val KEY_EXPIRES = "access_expires_at"
        const val KEY_REFRESH = "refresh_token"
        const val KEY_THEME = "theme"
        const val PLAIN = "plain:"
    }
}
