package net.aurboda.update

import android.app.Application
import android.content.Context
import android.content.SharedPreferences
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.content.pm.SigningInfo
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import java.io.File
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class UpdateValidationTest {
    private val manifest = "https://github.com/monstercablecar/aurboda/releases/latest/download/version.json"
    private val version = VersionInfo(1000001, "1.0.1000001", "https://github.com/monstercablecar/aurboda/releases/download/fork-android-v1.0.1000001/aurboda.apk")
    private lateinit var directory: File
    private lateinit var file: File
    private lateinit var context: Context
    private lateinit var installed: PackageInfo
    private var candidate: PackageInfo? = null
    private fun signer(value: Byte) = mockk<SigningInfo> {
        every { apkContentsSigners } returns arrayOf(Signature(byteArrayOf(value)))
    }
    @Before fun setup() {
        directory = java.nio.file.Files.createTempDirectory("apk-validation").toFile()
        file = File(directory, "aurboda-${version.versionName}.apk").apply { writeText("synthetic") }
        installed = PackageInfo().apply { packageName = "net.aurboda"; setLongVersionCode(1000000); signingInfo = signer(1) }
        candidate = PackageInfo().apply { packageName = "net.aurboda"; setLongVersionCode(1000001); versionName = version.versionName; signingInfo = signer(1) }
        val manager = mockk<PackageManager>()
        every { manager.getPackageInfo("net.aurboda", any<PackageManager.PackageInfoFlags>()) } returns installed
        every { manager.getPackageArchiveInfo(any<String>(), any<PackageManager.PackageInfoFlags>()) } answers { candidate }
        val preferences = mockk<SharedPreferences>(relaxed = true)
        context = mockk<Context>(relaxed = true)
        every { context.packageName } returns "net.aurboda"
        every { context.packageManager } returns manager
        every { context.getExternalFilesDir(any()) } returns directory
        every { context.getSharedPreferences(any(), any()) } returns preferences
    }
    @After fun cleanup() { directory.deleteRecursively() }
    @Test fun `same repository immutable release and safe version accepted`() {
        assertNull(validateVersionInfo(version, manifest))
        assertNull(validateVersionInfo(version.copy(downloadUrl = "https://github.com/monstercablecar/aurboda/releases/latest/download/aurboda.apk"), manifest))
    }
    @Test fun `foreign and malformed update URLs rejected`() {
        for (url in listOf("http://github.com/monstercablecar/aurboda/releases/download/v1/aurboda.apk",
            "https://github.com/other/aurboda/releases/download/v1/aurboda.apk",
            "https://evil.test/monstercablecar/aurboda/releases/download/v1/aurboda.apk",
            "https://github.com/monstercablecar/aurboda/releases/download/../aurboda.apk",
            "https://github.com/monstercablecar/aurboda/releases/download/v1/other.apk",
            version.downloadUrl + "?other=1", version.downloadUrl + "#fragment",
            version.downloadUrl.replace("github.com", "user@github.com"),
            version.downloadUrl.replace("v1.0.1000001", "%2e%2e"))) {
            assertNotNull(url, validateVersionInfo(version.copy(downloadUrl = url), manifest))
        }
    }
    @Test fun `unsafe filename and invalid version rejected`() {
        for (name in listOf("../file", "", "v/1", "a".repeat(65))) assertNotNull(validateVersionInfo(version.copy(versionName = name), manifest))
        assertNotNull(validateVersionInfo(version.copy(versionCode = 0), manifest))
    }
    @Test fun `same package higher version and installed signing certificate accepted`() {
        assertNull(validateDownloadedUpdate(context, file, version))
    }
    @Test fun `different package cannot be offered as an update`() {
        candidate!!.packageName = "net.other"
        assertNotNull(validateDownloadedUpdate(context, file, version))
    }
    @Test fun `different or absent signer rejected`() {
        candidate!!.signingInfo = signer(2)
        assertNotNull(validateDownloadedUpdate(context, file, version))
        candidate!!.signingInfo = null
        assertNotNull(validateDownloadedUpdate(context, file, version))
    }
    @Test fun `APK version must match manifest and exceed installed version`() {
        candidate!!.setLongVersionCode(1000002)
        assertNotNull(validateDownloadedUpdate(context, file, version))
        candidate!!.setLongVersionCode(1000001)
        candidate!!.versionName = "wrong"
        assertNotNull(validateDownloadedUpdate(context, file, version))
        candidate!!.versionName = version.versionName
        installed.setLongVersionCode(1000001)
        assertNotNull(validateDownloadedUpdate(context, file, version))
    }
    @Test fun `missing unparseable and empty APKs rejected`() {
        candidate = null
        assertNotNull(validateDownloadedUpdate(context, file, version))
        file.writeText("")
        assertNotNull(validateDownloadedUpdate(context, file, version))
        file.delete()
        assertNotNull(validateDownloadedUpdate(context, file, version))
    }
    @Test fun `cached download is verified before install prompt`() {
        assertTrue(getExistingDownloadState(context, version) is DownloadState.Downloaded)
        candidate!!.signingInfo = signer(2)
        assertTrue(getExistingDownloadState(context, version) is DownloadState.Invalid)
    }
    @Test fun `installer refuses changed cached file before launching Android`() {
        candidate!!.packageName = "net.other"
        assertNotNull(installApk(context, file, version))
        verify(exactly = 0) { context.startActivity(any()) }
    }
}
