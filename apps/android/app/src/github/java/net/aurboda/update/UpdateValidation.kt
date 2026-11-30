package net.aurboda.update

import android.content.Context
import android.content.pm.PackageManager
import java.io.File
import java.net.URI

fun validateVersionInfo(info: VersionInfo, manifestUrl: String): String? {
    if (info.versionCode <= 0 || !info.versionName.matches(Regex("[A-Za-z0-9][A-Za-z0-9._-]{0,63}"))) {
        return "Invalid update version."
    }
    return try {
        val manifest = URI(manifestUrl)
        val apk = URI(info.downloadUrl)
        val parts = manifest.rawPath.split('/').filter { it.isNotEmpty() }
        val repository = parts.take(2).joinToString("/")
        val prefix = "/$repository/releases/"
        val suffix = apk.rawPath.removePrefix(prefix)
        val validPath = apk.rawPath.startsWith(prefix) &&
            (suffix == "latest/download/aurboda.apk" || suffix.matches(Regex("download/[A-Za-z0-9][A-Za-z0-9._-]*/aurboda\\.apk")))
        if (manifest.scheme != "https" || manifest.host != "github.com" || parts.size < 4 ||
            manifest.userInfo != null || manifest.port != -1 || manifest.query != null || manifest.fragment != null ||
            parts[2] != "releases" || apk.scheme != "https" || apk.host != "github.com" ||
            apk.userInfo != null || apk.port != -1 || apk.query != null || apk.fragment != null || !validPath) {
            "Update download must come from this app's GitHub release repository."
        } else null
    } catch (_: Exception) { "Invalid update download URL." }
}

fun validateDownloadedUpdate(context: Context, file: File, expected: VersionInfo): String? = try {
    if (!file.isFile || file.length() == 0L) {
        "The update file is missing or empty. Download it again."
    } else {
        val flags = PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES.toLong())
        val installed = context.packageManager.getPackageInfo(context.packageName, flags)
        val candidate = context.packageManager.getPackageArchiveInfo(file.absolutePath, flags)
        val installedSigners = installed.signingInfo?.apkContentsSigners?.map { it.toCharsString() }?.toSet()
        val candidateSigners = candidate?.signingInfo?.apkContentsSigners?.map { it.toCharsString() }?.toSet()
        when {
            candidate == null || candidate.packageName != context.packageName -> "This APK is not an update for Aurboda."
            candidate.longVersionCode != expected.versionCode.toLong() || candidate.versionName != expected.versionName -> "The APK version does not match the announced update. Download it again."
            candidate.longVersionCode <= installed.longVersionCode -> "This APK is not newer than the installed app."
            installedSigners.isNullOrEmpty() || candidateSigners != installedSigners -> "This APK has a different signing certificate and cannot update this installation."
            else -> null
        }
    }
} catch (_: Exception) { "Could not verify this APK. Download it again before installing." }
