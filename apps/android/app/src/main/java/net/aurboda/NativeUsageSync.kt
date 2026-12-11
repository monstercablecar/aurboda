package net.aurboda

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.os.Process
import android.os.UserManager
import io.ktor.client.HttpClient
import io.ktor.client.request.*
import io.ktor.client.statement.bodyAsText
import io.ktor.http.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import java.time.Instant
import java.util.UUID

const val USAGE_DAY_MS = 86400000L
private val nativeUsageMutex = Mutex()
typealias UsageUploadSession = net.aurboda.api.models.AndroidUsageSession
typealias UsageUploadBatch = net.aurboda.api.models.SyncAndroidUsageBody
typealias UsageUploadAck = net.aurboda.api.models.AndroidUsageSyncResponse

@Suppress("DEPRECATION")
fun hasNativeUsageAccess(context: Context): Boolean {
    val ops = context.getSystemService(AppOpsManager::class.java)
    return ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName) == AppOpsManager.MODE_ALLOWED
}

fun readNativeUsage(context: Context, start: Long, end: Long): List<UsageObservation> {
    check(hasNativeUsageAccess(context)) { "Grant Usage Access to Aurboda in Android Settings." }
    check(context.getSystemService(UserManager::class.java).isUserUnlocked) { "Unlock your phone to collect usage." }
    val query = context.getSystemService(UsageStatsManager::class.java).queryEvents(start, end)
        ?: error("Android usage history is temporarily unavailable. Unlock your phone and retry.")
    val event = UsageEvents.Event()
    return buildList {
        while(query.hasNextEvent()) {
            query.getNextEvent(event)
            check(size < 100000) { "Too many usage events in one day. Collection paused without advancing history." }
            if (event.timeStamp >= start && event.timeStamp < end && event.eventType in setOf(1, 2, 16, 17, 23, 26, 27)) {
                add(UsageObservation(event.timeStamp, event.eventType, event.packageName.orEmpty(), event.className.orEmpty()))
            }
        }
    }
}

suspend fun collectNativeUsage(context: Context, now: Long = System.currentTimeMillis(), read: (Long, Long) -> List<UsageObservation> = { start, end -> readNativeUsage(context, start, end) }) = withContext(Dispatchers.IO) {
    nativeUsageMutex.withLock {
        val scope = usageAccountScope(context) ?: return@withLock false
        NativeUsageStore(context, scope).use { store ->
            if (!store.enabled()) return@withLock false
            val token = CredentialsManager.getCredentials(context)?.authToken
            val generation = store.generation()
            fun guard() {
                if (usageAccountScope(context) != scope || CredentialsManager.getCredentials(context)?.authToken != token || !store.enabled() || store.generation() != generation) throw CancellationException("Usage account or consent changed")
                check(hasNativeUsageAccess(context)) { "Usage Access is off. Grant it in Android Settings and enable usage sync again." }
            }
            try {
                guard()
                store.put("last_attempt", Instant.now().toString())
                check(context.getSystemService(UserManager::class.java).isUserUnlocked) { "Unlock your phone to collect usage." }
                val today = now / USAGE_DAY_MS * USAGE_DAY_MS
                val floor = today - 30 * USAGE_DAY_MS
                val next = store.get("next_day")?.toLongOrNull() ?: floor
                // Re-read the preceding completed day using its original parser state, so delayed events can be corrected.
                var day = maxOf(floor, next - if (store.dayState(next - USAGE_DAY_MS) != null) USAGE_DAY_MS else 0)
                var state = store.dayState(day) ?: emptyList()
                if (next < floor) store.put("gap", "Android may have expired history while collection was paused.")
                var days = 0
                while(day <= today && days < 8) {
                    guard()
                    check(store.queuedCount() < 50000) { "Usage upload queue is full. Connect to your server and sync before collecting more history." }
                    val end = minOf(day + USAGE_DAY_MS, now - 60000)
                    if (end <= day) break
                    val events = read(day, end)
                    guard()
                    val parsed = parseUsageSessions(events, state)
                    check(store.queuedCount() + parsed.sessions.size <= 100000) { "Usage queue capacity reached. Sync queued data before continuing history." }
                    store.transaction {
                        guard()
                        store.saveDay(day, state)
                        store.reconcile(day, end, events, parsed.sessions)
                        parsed.sessions.forEach { session ->
                            val label = runCatching { context.packageManager.getApplicationLabel(context.packageManager.getApplicationInfo(session.packageName, 0)).toString().take(255) }.getOrNull()
                            store.queue(UsageUploadSession(session.packageName, Instant.ofEpochMilli(session.start).toString(), Instant.ofEpochMilli(session.end).toString(), session.endReason, net.aurboda.api.models.AndroidUsageSession.ParserVersion._1, appLabel = label))
                        }
                        if (end == day + USAGE_DAY_MS) {
                            store.saveDay(end, parsed.open)
                            store.put("next_day", end.toString())
                        }
                        store.put("collected_through", end.toString())
                        store.put("error", "")
                        guard()
                    }
                    state = parsed.open
                    day += USAGE_DAY_MS
                    days++
                }
                store.prune(floor - USAGE_DAY_MS)
                day <= today
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                if (usageAccountScope(context) == scope && store.generation() == generation) {
                    store.put("error", e.message ?: "Usage collection failed. Retry after unlocking your phone.")
                    if (!hasNativeUsageAccess(context)) store.invalidate(disable = true)
                }
                throw e
            }
        }
    }
}

suspend fun uploadNativeUsage(context: Context, suppliedClient: HttpClient? = null) = withContext(Dispatchers.IO) {
    nativeUsageMutex.withLock {
        val scope = usageAccountScope(context) ?: return@withLock
        val credentials = CredentialsManager.getCredentials(context) ?: return@withLock
        NativeUsageStore(context, scope).use { store ->
            if (!store.enabled()) return@withLock
            val generation = store.generation()
            fun guard() {
                if (usageAccountScope(context) != scope || CredentialsManager.getCredentials(context)?.authToken != credentials.authToken || !store.enabled() || store.generation() != generation) throw CancellationException("Usage account or consent changed")
                check(hasNativeUsageAccess(context)) { "Usage Access is off. Enable it before uploading." }
            }
            val base = suppliedClient ?: syncHttpClient(onTokenRefused = { forgetRefusedToken(context, it) })
            val client = base.config { followRedirects = false }
            try {
                guard()
                store.put("last_attempt", Instant.now().toString())
                repeat(20) {
                    guard()
                    val batch = store.pending()
                    if (batch.isEmpty()) return@repeat
                    val id = UUID.randomUUID().toString()
                    val body = UsageUploadBatch(store.get("device")!!, id, batch.map { appJson.decodeFromString<UsageUploadSession>(it.second) })
                    val response = client.post("${credentials.apiUrl.trimEnd('/')}/sync/android-usage") {
                        header(HttpHeaders.Authorization, "Bearer ${credentials.authToken}")
                        contentType(ContentType.Application.Json)
                        setBody(body)
                    }
                    check(response.status == HttpStatusCode.OK) { "Aurboda returned HTTP ${response.status.value}. Check your connection and sign-in, then retry. Queued usage is retained." }
                    val ack = appJson.decodeFromString<UsageUploadAck>(response.bodyAsText())
                    check(ack.success && ack.batchId == id && ack.recordsStored == batch.size) { "Aurboda did not confirm this complete batch. Queued usage is retained." }
                    guard()
                    store.transaction {
                        guard()
                        store.acknowledge(batch)
                        store.put("last_success", Instant.now().toString())
                        store.put("error", "")
                    }
                }
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                if (usageAccountScope(context) == scope && store.generation() == generation) store.put("error", e.message ?: "Upload failed. Queued usage is retained.")
                throw e
            } finally { client.close(); if (suppliedClient == null) base.close() }
        }
    }
}
