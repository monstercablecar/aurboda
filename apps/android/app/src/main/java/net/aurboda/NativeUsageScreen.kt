package net.aurboda

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import net.aurboda.ui.screens.EmbeddedWebScreen
import net.aurboda.ui.screens.embeddedPageUrl

@Composable
fun NativeUsageScreen(credentials: CredentialsManager.Credentials, modifier: Modifier = Modifier) {
    key(credentials.apiUrl, credentials.username) { NativeUsageAccountScreen(credentials, modifier) }
}

@Composable
private fun NativeUsageAccountScreen(credentials: CredentialsManager.Credentials, modifier: Modifier) {
    val context = LocalContext.current
    val coroutineScope = rememberCoroutineScope()
    var page by remember { mutableStateOf("Setup") }
    var enabled by remember { mutableStateOf(nativeUsageEnabled(context)) }
    var access by remember { mutableStateOf(hasNativeUsageAccess(context)) }
    var running by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var lastAttempt by remember { mutableStateOf<String?>(null) }
    var lastSuccess by remember { mutableStateOf<String?>(null) }
    var collected by remember { mutableStateOf<String?>(null) }
    var pending by remember { mutableIntStateOf(0) }
    LaunchedEffect(credentials.apiUrl, credentials.username) {
        while (true) {
            access = hasNativeUsageAccess(context)
            val snapshot = withContext(Dispatchers.IO) {
                usageAccountScope(context)?.let { account -> NativeUsageStore(context, account).use { store ->
                    mapOf("enabled" to store.enabled().toString(), "last_attempt" to store.get("last_attempt"),
                        "last_success" to store.get("last_success"), "collected" to store.get("collected_through"),
                        "pending" to store.queuedCount().toString(), "error" to store.get("error"))
                } }
            }
            enabled = snapshot?.get("enabled") == "true"
            lastAttempt = snapshot?.get("last_attempt")
            lastSuccess = snapshot?.get("last_success")
            collected = snapshot?.get("collected")?.toLongOrNull()?.let { java.time.Instant.ofEpochMilli(it).toString() }
            pending = snapshot?.get("pending")?.toIntOrNull() ?: 0
            if (!running) error = snapshot?.get("error")?.takeIf { it.isNotBlank() }
            delay(2000)
        }
    }
    Column(modifier.fillMaxSize()) {
        ScrollableTabRow(selectedTabIndex = listOf("Setup", "Graphs", "Timeline", "ActivityWatch").indexOf(if (page == "Manual ActivityWatch data") "ActivityWatch" else page)) {
            listOf("Setup", "Graphs", "Timeline", "ActivityWatch").forEach { label ->
                Tab(selected = page == label, onClick = { page = label }, text = { Text(label) })
            }
        }
        if (page == "Graphs" || page == "Timeline" || page == "Manual ActivityWatch data") {
            EmbeddedWebScreen(url = embeddedPageUrl(credentials.serverUrl, when (page) { "Graphs" -> "/usage"; "Timeline" -> "/timeline"; else -> "/data-sources/activitywatch-android#manual-import" }),
                baseUrl = credentials.serverUrl, username = credentials.username, authToken = credentials.authToken, modifier = Modifier.weight(1f))
        } else Column(Modifier.padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (page == "ActivityWatch") {
                var awEnabled by remember { mutableStateOf(isActivityWatchSyncEnabled(context)) }
                ActivityWatchSection(context, awEnabled) { awEnabled = it; setActivityWatchSyncEnabled(context, it) }
                Button(onClick = { page = "Manual ActivityWatch data" }) { Text("Manual ActivityWatch data") }
            } else {
                Text("Phone usage", style = MaterialTheme.typography.headlineSmall)
                Text("Aurboda reads foreground app names and session times directly from Android. Enable sync to send them to your signed-in Aurboda server. ActivityWatch is not required.")
                Text(if (access) "Usage Access granted" else "Usage Access not granted")
                Button(onClick = {
                    val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.parse("package:${context.packageName}"))
                    runCatching { context.startActivity(intent) }.onFailure { context.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)) }
                }) { Text(if (access) "Manage Usage Access" else "Grant Usage Access") }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Switch(checked = enabled, enabled = (access || enabled) && !running, onCheckedChange = { setNativeUsageEnabled(context, it); enabled = it })
                    Text("Collect and sync phone usage")
                }
                Text("Android only retains detailed usage history for a limited time. Initial sync imports what is still available; it cannot reconstruct older sessions. Open sessions appear after they end.")
                Button(enabled = enabled && access && !running, onClick = {
                    running = true; error = null
                    coroutineScope.launch {
                        try { val more = try { collectNativeUsage(context) } finally { uploadNativeUsage(context) }; if (more) NativeUsageWorker.schedule(context) }
                        catch (e: CancellationException) { throw e }
                        catch (e: Exception) { error = e.message ?: "Sync failed. Retry when connected." }
                        finally { running = false }
                    }
                }) { Text(if (running) "Synchronizing…" else "Sync Now / Retry") }
                Text("Last attempt: ${lastAttempt ?: "Never"}")
                Text("Last successful upload: ${lastSuccess ?: "No sessions uploaded yet"}")
                Text("History scanned through: ${collected ?: "Not scanned"}")
                Text("Sessions queued: $pending")
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                Text("Offline sessions remain queued on this phone. Revoking access or signing out stops sync; existing server history remains.")
            }
        }
    }
}
