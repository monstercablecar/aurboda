package net.aurboda.update

import java.io.ByteArrayOutputStream
import org.junit.Assert.*
import org.junit.Test

class PrivateUpdateTest {
    private val release = PrivateRelease(42,"1.0.42",
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", 3)
    @Test fun exactOriginOnly() {
        val manifest = "https://app.example.org$PRIVATE_PATH"
        assertTrue(isPrivateServer("https://app.example.org/", manifest))
        assertFalse(isPrivateServer("https://app.example.org", "https://other.example.org$PRIVATE_PATH"))
        for (bad in listOf("http://app.example.org", "https://a@b", "https://a/x", "https://a?q", "https://a#b")) {
            assertFalse(isPrivateServer(bad, bad + PRIVATE_PATH))
        }
        for (url in listOf("http://app.example.org", "https://app.example.org.example", "https://app.example.org@other", "https://app.example.org/x")) {
            assertFalse(isPrivateServer(url, manifest))
        }
    }
    @Test fun versionsAndLimits() {
        assertTrue(release.eligible(41))
        assertFalse(release.eligible(42))
        assertFalse(release.eligible(43))
        assertFalse(release.copy(versionName="other").eligible(41))
        assertFalse(release.copy(size=Long.MAX_VALUE).eligible(41))
        assertFalse(release.copy(sha256="invalid").eligible(41))
    }
    @Test fun verifiesEveryByte() {
        val out = ByteArrayOutputStream()
        copyVerified("abc".byteInputStream(),out,release)
        assertEquals("abc",out.toString())
        for (text in listOf("ab", "abcd", "abd")) {
            assertTrue(runCatching { copyVerified(text.byteInputStream(),ByteArrayOutputStream(),release) }.isFailure)
        }
    }
}
