package net.aurboda

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString

fun usageAccountScope(context: Context): String? = CredentialsManager.getCredentials(context)?.let {
    MessageDigest.getInstance("SHA-256").digest("${it.apiUrl.trimEnd('/')}|${it.username}".toByteArray()).joinToString("") { b -> "%02x".format(b) }
}

class NativeUsageStore(context: Context, val scope: String) : AutoCloseable {
    private val db = SQLiteDatabase.openOrCreateDatabase(File(context.noBackupFilesDir, "usage-$scope.db"), null)
    init {
        db.execSQL("CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL)")
        db.execSQL("CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,body TEXT NOT NULL,sent INTEGER NOT NULL DEFAULT 0,start INTEGER NOT NULL,end INTEGER NOT NULL)")
        db.execSQL("CREATE TABLE IF NOT EXISTS days(day INTEGER PRIMARY KEY,initial TEXT NOT NULL)")
        db.execSQL("CREATE INDEX IF NOT EXISTS sessions_pending ON sessions(sent,start,id)")
        if (get("device") == null) put("device", UUID.randomUUID().toString())
    }
    fun get(key: String): String? = db.rawQuery("SELECT value FROM meta WHERE key=?", arrayOf(key)).use { if (it.moveToFirst()) it.getString(0) else null }
    fun put(key: String, value: String) { db.execSQL("INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)", arrayOf(key, value)) }
    fun enabled() = get("enabled") == "true"
    fun generation() = get("generation")?.toLongOrNull() ?: 0L
    fun invalidate(disable: Boolean = false) {
        transaction {
            put("generation", (generation() + 1).toString())
            if (disable) put("enabled", "false")
        }
    }
    fun transaction(block: () -> Unit) {
        db.beginTransaction()
        try { block(); db.setTransactionSuccessful() } finally { db.endTransaction() }
    }
    fun dayState(day: Long): List<OpenUsageSession>? = db.rawQuery("SELECT initial FROM days WHERE day=?", arrayOf(day.toString())).use {
        if (it.moveToFirst()) appJson.decodeFromString<List<OpenUsageSession>>(it.getString(0)) else null
    }
    fun saveDay(day: Long, state: List<OpenUsageSession>) {
        db.execSQL("INSERT OR REPLACE INTO days(day,initial) VALUES(?,?)", arrayOf<Any>(day, appJson.encodeToString(state)))
    }
    fun queue(session: UsageUploadSession) {
        val id = "${session.packageName}|${session.start}"
        val body = appJson.encodeToString(session)
        db.execSQL("INSERT INTO sessions(id,body,start,end) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body,end=excluded.end,sent=0 WHERE sessions.body<>excluded.body", arrayOf<Any>(id, body, java.time.Instant.parse(session.start).toEpochMilli(), java.time.Instant.parse(session.end).toEpochMilli()))
    }
    fun reconcile(day: Long, end: Long, events: List<UsageObservation>, parsed: List<NativeUsageSession>) {
        val existing = db.rawQuery("SELECT body FROM sessions WHERE end>=? AND start<?", arrayOf(day.toString(), end.toString())).use {
            buildList { while (it.moveToNext()) add(appJson.decodeFromString<UsageUploadSession>(it.getString(0))) }
        }
        for (old in existing) {
            if (old.retracted == true) continue
            val oldStart = java.time.Instant.parse(old.start).toEpochMilli()
            val oldEnd = java.time.Instant.parse(old.end).toEpochMilli()
            if (parsed.any { it.packageName == old.packageName && it.start == oldStart }) continue
            val resetInside = events.any { it.kind == UsageEventKind.STARTUP && it.timestamp in (oldStart + 1)..oldEnd }
            val replaced = parsed.any { it.packageName == old.packageName && it.start < oldStart && it.end >= oldEnd }
            // Absence alone is not evidence: Android may simply have expired earlier events.
            if (resetInside || replaced) queue(old.copy(retracted = true))
        }
    }
    fun pending(): List<Pair<String, String>> = db.rawQuery("SELECT id,body FROM sessions WHERE sent=0 ORDER BY start,id LIMIT 500", null).use {
        buildList { while(it.moveToNext()) add(it.getString(0) to it.getString(1)) }
    }
    fun queuedCount(): Int = db.rawQuery("SELECT COUNT(*) FROM sessions WHERE sent=0", null).use { it.moveToFirst(); it.getInt(0) }
    fun acknowledge(batch: List<Pair<String, String>>) {
        batch.forEach { (id, body) -> db.execSQL("UPDATE sessions SET sent=1 WHERE id=? AND body=?", arrayOf(id, body)) }
    }
    fun prune(before: Long) {
        db.execSQL("DELETE FROM sessions WHERE sent=1 AND start<?", arrayOf(before))
        db.execSQL("DELETE FROM days WHERE day<?", arrayOf(before))
    }
    override fun close() = db.close()
}

fun nativeUsageEnabled(context: Context): Boolean = usageAccountScope(context)?.let { scope -> NativeUsageStore(context, scope).use { it.enabled() } } ?: false

fun invalidateNativeUsage(context: Context) {
    val scope = usageAccountScope(context) ?: return
    val wasEnabled = NativeUsageStore(context, scope).use { store ->
        val enabled = store.enabled()
        store.invalidate(disable = true)
        enabled
    }
    if (wasEnabled) NativeUsageWorker.cancel(context)
}

fun setNativeUsageEnabled(context: Context, enabled: Boolean) {
    val scope = usageAccountScope(context) ?: return
    NativeUsageStore(context, scope).use { store ->
        store.transaction {
            store.put("generation", (store.generation()+1).toString())
            store.put("enabled", enabled.toString())
        }
    }
    if (enabled) NativeUsageWorker.schedule(context) else NativeUsageWorker.cancel(context)
}
