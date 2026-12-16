package net.aurboda.update

import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.URL
import java.security.MessageDigest
import javax.net.ssl.HttpsURLConnection
import kotlinx.coroutines.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import net.aurboda.BuildConfig
import net.aurboda.CredentialsManager

internal const val PRIVATE_PATH = "/api/admin/android-updates/version.json"
private const val PRIVATE_MANIFEST = BuildConfig.VERSION_JSON_URL
private val ROOT = PRIVATE_MANIFEST.removeSuffix("version.json")
private const val MAX_BYTES = 200L * 1024 * 1024

internal fun isPrivateServer(url: String, manifest: String): Boolean {
    val origin = url.removeSuffix("/")
    if (manifest != origin + PRIVATE_PATH) return false
    return runCatching {
        val uri = java.net.URI(origin)
        uri.scheme == "https" && !uri.host.isNullOrEmpty() && uri.rawPath.isEmpty() &&
            uri.rawUserInfo == null && uri.rawQuery == null && uri.rawFragment == null &&
            (uri.port == -1 || uri.port in 1..65535)
    }.getOrDefault(false)
}
@Serializable
internal data class PrivateRelease(val versionCode: Int, val versionName: String, val sha256: String, val size: Long) {
    fun eligible(current: Int) = versionCode > current && versionName == "1.0.$versionCode" &&
        size in 1..MAX_BYTES && sha256.matches(Regex("[a-f0-9]{64}"))

    fun info() = VersionInfo(versionCode, versionName, "${ROOT}aurboda.apk")
}

internal fun copyVerified(input: InputStream, output: OutputStream, release: PrivateRelease) {
    require(release.size in 1..MAX_BYTES)
    val hash = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(65536)
    var total = 0L
    while (true) {
        val n = input.read(buffer)
        if (n < 0) break
        total += n
        require(total <= release.size)
        hash.update(buffer, 0, n)
        output.write(buffer, 0, n)
    }
    require(total == release.size && hash.digest().joinToString("") { "%02x".format(it) } == release.sha256)
}

// Never follow redirects or accept a URL from the manifest. Only the pinned origin receives credentials.
private fun <T> fetchPrivate(apk: Boolean, token: String, read: (InputStream) -> T): T {
    val conn = URL(if (apk) "${ROOT}aurboda.apk" else PRIVATE_MANIFEST).openConnection() as HttpsURLConnection
    try {
        conn.instanceFollowRedirects = false
        conn.useCaches = false
        conn.connectTimeout = 15000
        conn.readTimeout = 30000
        conn.setRequestProperty("Authorization", "Bearer $token")
        require(conn.responseCode == 200)
        return conn.inputStream.use(read)
    } finally { conn.disconnect() }
}

@Composable
internal fun PrivateUpdate(credentials: CredentialsManager.Credentials) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val ready = remember { mutableStateOf<Pair<VersionInfo, File>?>(null) }
    val error = remember { mutableStateOf<String?>(null) }
    LaunchedEffect(lifecycle, credentials.authToken) {
        var nextCheck = 0L
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (isActive) {
                delay((nextCheck - android.os.SystemClock.elapsedRealtime()).coerceAtLeast(0L))
                try {
                    val update = withContext(Dispatchers.IO) {
                        val release = fetchPrivate(false, credentials.authToken) {
                            val bytes = it.readNBytes(4097)
                            require(bytes.size <= 4096)
                            Json.decodeFromString<PrivateRelease>(bytes.decodeToString())
                        }
                        if (!release.eligible(BuildConfig.VERSION_CODE_INT)) return@withContext null
                        val dir = File(context.cacheDir, "signed-updates").apply { mkdirs() }
                        val file = File(dir, "${release.sha256}.apk")
                        val temp = File.createTempFile("download-", ".tmp", dir)
                        try {
                            if (file.exists()) {
                                val discard = object : OutputStream() {
                                    override fun write(b: Int) {}
                                    override fun write(b: ByteArray, off: Int, len: Int) {}
                                }
                                val valid = runCatching {
                                    file.inputStream().use { copyVerified(it, discard, release) }
                                }.isSuccess
                                if (!valid) check(file.delete())
                            }
                            if (!file.exists()) {
                                fetchPrivate(true, credentials.authToken) { input ->
                                    temp.outputStream().use { copyVerified(input, it, release) }
                                }
                                check(temp.renameTo(file))
                            }
                            val info = release.info()
                            if (validateDownloadedUpdate(context, file, info) != null) {
                                file.delete()
                                throw IllegalStateException("Invalid update")
                            }
                            dir.listFiles()?.filter { it != file && it.extension == "apk" }?.forEach { it.delete() }
                            info to file
                        } finally { temp.delete() }
                    }
                    ready.value = update
                    nextCheck = android.os.SystemClock.elapsedRealtime() + 6 * 3600000L
                } catch (e: CancellationException) { throw e }
                catch (_: Exception) {
                    ready.value = null
                    nextCheck = android.os.SystemClock.elapsedRealtime() + 30 * 60000L
                }
            }
        }
    }
    ready.value?.let { (info, file) ->
        UpdateReadyToInstallDialog(info, onInstall = {
            ready.value = null
            error.value = installApk(context, file, info)
        }, onDismiss = { ready.value = null })
    }
    error.value?.let { UpdateErrorDialog(it) { error.value = null } }
}
