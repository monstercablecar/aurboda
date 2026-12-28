package net.aurboda

import android.content.Context
import android.content.SharedPreferences
import java.security.MessageDigest

/** Capture once with the credentials used by the request. Never infer ownership from the latest login. */
class SyncAccount(credentials: CredentialsManager.Credentials) {
    internal val id = MessageDigest.getInstance("SHA-256")
        .digest("${credentials.apiUrl.length}:${credentials.apiUrl}${credentials.username}".toByteArray())
        .joinToString("") { "%02x".format(it) }

    fun preferences(context: Context, name: String): SharedPreferences =
        context.getSharedPreferences("$name-$id", Context.MODE_PRIVATE)
}
