package net.aurboda

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

object CredentialsManager {
    private const val TAG = "CredentialsManager"
    private const val PREFS_NAME = "AurbodaSecurePrefs"
    private const val KEY_SERVER_URL = "serverUrl"
    private const val KEY_USERNAME = "username"
    private const val KEY_AUTH_TOKEN = "authToken"

    private fun getEncryptedPrefs(context: Context): SharedPreferences {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()

        return EncryptedSharedPreferences.create(
            context,
            PREFS_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    data class Credentials(
        val serverUrl: String,
        val username: String,
        val authToken: String
    ) {
        val apiUrl: String get() = "${serverUrl.trimEnd('/')}/api"
    }

    @Synchronized
    fun saveCredentials(context: Context, serverUrl: String, username: String, token: String) {
        val previous = getCredentials(context)
        if (previous != null && (previous.serverUrl.trimEnd('/') != serverUrl.trimEnd('/') || previous.username != username)) invalidateNativeUsage(context)
        synchronized(widgetLock) {
            if (previous?.apiUrl != "${serverUrl.trimEnd('/')}/api" || previous.username != username) {
                accountEpoch.value++
                net.aurboda.widget.resetHealthWidgets(context)
            }
            Log.d(TAG, "Saving credentials for user: $username, server: $serverUrl")
            getEncryptedPrefs(context).edit().apply {
                putString(KEY_SERVER_URL, serverUrl)
                putString(KEY_USERNAME, username)
                putString(KEY_AUTH_TOKEN, token)
                apply()
            }
            widgetSession.value++
        }
    }

    fun getCredentials(context: Context): Credentials? = synchronized(widgetLock) {
        val prefs = getEncryptedPrefs(context)
        val serverUrl = prefs.getString(KEY_SERVER_URL, null)
        val username = prefs.getString(KEY_USERNAME, null)
        val token = prefs.getString(KEY_AUTH_TOKEN, null)

        if (serverUrl != null && username != null && token != null) {
            Log.d(TAG, "Loaded credentials for user: $username")
            Credentials(serverUrl, username, token)
        } else {
            Log.d(TAG, "No credentials found")
            null
        }
    }

    @Synchronized
    fun clearCredentials(context: Context) {
        invalidateNativeUsage(context)
        Log.d(TAG, "Clearing credentials")
        synchronized(widgetLock) {
            accountEpoch.value++
            getEncryptedPrefs(context).edit().clear().apply()
            net.aurboda.widget.resetHealthWidgets(context)
            widgetSession.value++
        }
    }

    private val widgetLock = Any()
    internal val accountEpoch = kotlinx.coroutines.flow.MutableStateFlow(0L)
    internal val widgetSession = kotlinx.coroutines.flow.MutableStateFlow(0L)

    // Network calls run outside the lock. Check and publish together with respect to login/logout.
    internal fun withWidgetSession(context: Context, expected: Credentials?, action: () -> Unit): Boolean =
        synchronized(widgetLock) { publishIfCurrent(expected, getCredentials(context), action) }

    internal fun publishIfCurrent(expected: Credentials?, current: Credentials?, action: () -> Unit): Boolean {
        if (expected != current) return false
        action()
        return true
    }

    fun hasCredentials(context: Context): Boolean {
        return getCredentials(context) != null
    }
}
