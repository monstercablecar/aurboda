package net.aurboda

import android.app.Application
import android.app.AppOpsManager
import android.content.Context
import android.os.Process
import androidx.test.core.app.ApplicationProvider
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.*
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.http.*
import io.ktor.http.content.TextContent
import io.ktor.serialization.kotlinx.json.json
import io.mockk.*
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.decodeFromString
import org.junit.*
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class NativeUsageSyncTest {
    private lateinit var context: Context
    private var account = CredentialsManager.Credentials("https://example.test", "alice", "test-token")
    @Before fun setup() {
        context = ApplicationProvider.getApplicationContext()
        context.noBackupFilesDir.listFiles()?.filter { it.name.startsWith("usage-") }?.forEach { it.delete() }
        mockkObject(CredentialsManager)
        every { CredentialsManager.getCredentials(any()) } answers { account }
        shadowOf(context.getSystemService(AppOpsManager::class.java)).setMode(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName, AppOpsManager.MODE_ALLOWED)
        NativeUsageStore(context, usageAccountScope(context)!!).use { it.put("enabled", "true") }
    }
    @After fun cleanup() { unmockkAll() }
    private fun seed(count: Int = 1) = NativeUsageStore(context, usageAccountScope(context)!!).use { store ->
        repeat(count) { i -> store.queue(UsageUploadSession("test.app", java.time.Instant.ofEpochMilli(1000L+i*10000).toString(), java.time.Instant.ofEpochMilli(2000L+i*10000).toString(), 2, net.aurboda.api.models.AndroidUsageSession.ParserVersion._1)) }
    }
    private fun count() = NativeUsageStore(context, usageAccountScope(context)!!).use { it.queuedCount() }
    @Test fun `offline collection queues closed sessions and a repeated day does not duplicate`() = runTest {
        val day = 40 * USAGE_DAY_MS
        NativeUsageStore(context, usageAccountScope(context)!!).use { it.put("next_day", day.toString()) }
        val read = { _: Long, _: Long -> listOf(UsageObservation(day+1000, 1, "test.app", "Main"), UsageObservation(day+2000, 2, "test.app", "Main")) }
        collectNativeUsage(context, day+100000, read)
        assertEquals(1, count())
        collectNativeUsage(context, day+100000, read)
        assertEquals(1, count())
    }
    @Test fun `partial upload retains unacknowledged batches and resumes without duplicating accepted sessions`() = runTest {
        seed(501)
        var fail = true
        val stored = mutableSetOf<String>()
        val client = HttpClient(MockEngine { request ->
            val batch = appJson.decodeFromString<UsageUploadBatch>((request.body as TextContent).text)
            if (batch.sessions.size == 1 && fail) respond("{}", HttpStatusCode.ServiceUnavailable)
            else {
                batch.sessions.forEach { stored.add(it.start) }
                respond("""{"success":true,"batch_id":"${batch.batchId}","records_stored":${batch.sessions.size}}""", headers = headersOf(HttpHeaders.ContentType, "application/json"))
            }
        }) { install(ContentNegotiation) { json(appJson) } }
        try { uploadNativeUsage(context, client); fail("must fail") } catch (_: IllegalStateException) {}
        assertEquals(1, count()); assertEquals(500, stored.size)
        fail = false
        uploadNativeUsage(context, client)
        assertEquals(0, count()); assertEquals(501, stored.size)
        client.close()
    }
    @Test fun `wrong batch acknowledgement cannot clear queue`() = runTest {
        seed()
        val client = HttpClient(MockEngine { respond("""{"success":true,"batch_id":"wrong","records_stored":1}""", headers = headersOf(HttpHeaders.ContentType, "application/json")) }) { install(ContentNegotiation) { json(appJson) } }
        try { uploadNativeUsage(context, client); fail("must reject") } catch (_: IllegalStateException) {}
        assertEquals(1, count()); client.close()
    }
    @Test fun `account switch during request cannot acknowledge old account queue or upload it as new account`() = runTest {
        seed()
        val oldScope = usageAccountScope(context)!!
        val client = HttpClient(MockEngine { request ->
            val batch = appJson.decodeFromString<UsageUploadBatch>((request.body as TextContent).text)
            assertEquals("Bearer test-token", request.headers[HttpHeaders.Authorization])
            account = account.copy(username = "bob", authToken = "bob-token")
            respond("""{"success":true,"batch_id":"${batch.batchId}","records_stored":1}""", headers = headersOf(HttpHeaders.ContentType, "application/json"))
        }) { install(ContentNegotiation) { json(appJson) } }
        try { uploadNativeUsage(context, client); fail("must cancel") } catch (_: CancellationException) {}
        NativeUsageStore(context, oldScope).use { assertEquals(1, it.queuedCount()) }
        assertFalse(nativeUsageEnabled(context)); client.close()
    }
    @Test fun `permission loss prevents collection and upload`() = runTest {
        seed()
        shadowOf(context.getSystemService(AppOpsManager::class.java)).setMode(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName, AppOpsManager.MODE_IGNORED)
        var reads = 0
        try { collectNativeUsage(context, 40*USAGE_DAY_MS) { _, _ -> reads++; emptyList() }; fail("must reject") } catch (_: IllegalStateException) {}
        assertEquals(0, reads); assertEquals(1, count()); assertFalse(nativeUsageEnabled(context))
    }
    @Test fun `account switch during collection cannot commit parser state`() = runTest {
        val oldScope = usageAccountScope(context)!!
        try { collectNativeUsage(context, 40*USAGE_DAY_MS) { _, _ -> account = account.copy(username = "bob"); emptyList() }; fail("must cancel") } catch (_: CancellationException) {}
        NativeUsageStore(context, oldScope).use { assertNull(it.get("collected_through")) }
    }
    @Test fun `delayed startup retracts queued and acknowledged sessions but empty history does not`() = runTest {
        val day = 40 * USAGE_DAY_MS
        NativeUsageStore(context, usageAccountScope(context)!!).use { it.put("next_day", day.toString()) }
        val initial = listOf(UsageObservation(day+10, 1, "test.app", "Main"), UsageObservation(day+20, 2, "test.app", "Main"))
        collectNativeUsage(context, day+100000) { _, _ -> initial }
        NativeUsageStore(context, usageAccountScope(context)!!).use { store -> store.acknowledge(store.pending()) }
        collectNativeUsage(context, day+100000) { _, _ -> emptyList() }
        assertEquals(0, count())
        collectNativeUsage(context, day+100000) { _, _ -> initial + UsageObservation(day+15, 27) }
        NativeUsageStore(context, usageAccountScope(context)!!).use { store ->
            val retract = appJson.decodeFromString<UsageUploadSession>(store.pending().single().second)
            assertEquals(true, retract.retracted)
            assertEquals(java.time.Instant.ofEpochMilli(day+10).toString(), retract.start)
        }
    }
    @Test fun `earlier resume merges session identities without leaving the old derived session active`() = runTest {
        val day = 40 * USAGE_DAY_MS
        NativeUsageStore(context, usageAccountScope(context)!!).use { it.put("next_day", day.toString()) }
        val initial = listOf(UsageObservation(day+30, 1, "test.app", "Main"), UsageObservation(day+50, 2, "test.app", "Main"))
        collectNativeUsage(context, day+100000) { _, _ -> initial }
        collectNativeUsage(context, day+100000) { _, _ -> initial + UsageObservation(day+10, 1, "test.app", "Main") }
        NativeUsageStore(context, usageAccountScope(context)!!).use { store ->
            val rows = store.pending().map { appJson.decodeFromString<UsageUploadSession>(it.second) }
            assertEquals(2, rows.size)
            assertEquals(1, rows.count { it.retracted == true })
            assertEquals(java.time.Instant.ofEpochMilli(day+10).toString(), rows.single { it.retracted != true }.start)
        }
    }
    private suspend fun crossMidnightStartup(acknowledged: Boolean) {
        val day = 40 * USAGE_DAY_MS
        val start = day + USAGE_DAY_MS - 600000
        val end = day + USAGE_DAY_MS + 600000
        NativeUsageStore(context, usageAccountScope(context)!!).use { it.put("next_day", day.toString()) }
        var observations = listOf(UsageObservation(start, 1, "test.app", "Main"), UsageObservation(end, 2, "test.app", "Main"))
        val now = end + 120000
        val read = { from: Long, until: Long -> observations.filter { it.timestamp >= from && it.timestamp < until } }
        collectNativeUsage(context, now, read)
        NativeUsageStore(context, usageAccountScope(context)!!).use { store ->
            assertEquals(1, store.pending().size)
            if (acknowledged) store.acknowledge(store.pending())
        }
        collectNativeUsage(context, now) { _, _ -> emptyList() }
        assertEquals(if (acknowledged) 0 else 1, count())
        observations = observations + UsageObservation(start + 300000, UsageEventKind.STARTUP)
        collectNativeUsage(context, now, read)
        NativeUsageStore(context, usageAccountScope(context)!!).use { store ->
            val retraction = appJson.decodeFromString<UsageUploadSession>(store.pending().single().second)
            assertEquals(true, retraction.retracted)
            assertEquals(java.time.Instant.ofEpochMilli(start).toString(), retraction.start)
            assertEquals(java.time.Instant.ofEpochMilli(end).toString(), retraction.end)
            store.acknowledge(store.pending())
        }
        collectNativeUsage(context, now, read)
        assertEquals(0, count())
    }
    @Test fun `late startup retracts acknowledged cross midnight usage`() = runTest { crossMidnightStartup(true) }
    @Test fun `late startup retracts queued cross midnight usage`() = runTest { crossMidnightStartup(false) }

}
