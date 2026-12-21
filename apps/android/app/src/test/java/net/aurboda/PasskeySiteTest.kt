package net.aurboda

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PasskeySiteTest {
  private val server = "https://HEALTH.example.org:8443/"
  private fun options(rp: String) = """{"rpId":"$rp","challenge":"abc"}"""

  @Test
  fun acceptsServerAndParentAndPreservesChallenge() {
    for (rp in listOf("health.example.org", "Example.org", "health.example.org.")) {
      assertEquals(options(rp), checkedPasskeyOptions(options(rp), server))
    }
  }

  @Test
  fun rejectsOtherSitesAndInvalidRequests() {
    for (rp in listOf("evil.org", "app.example.org", "login.health.example.org", "org", "", ".example.org")) {
      assertNull(checkedPasskeyOptions(options(rp), server))
    }
    for (request in listOf("{}", "null", "bad", """{"rpId":false}""", """{"rpId":null}""")) {
      assertNull(checkedPasskeyOptions(request, server))
    }
    assertNull(checkedPasskeyOptions(options("example.org"), "https://notexample.org"))
    assertNull(checkedPasskeyOptions(options("example.org"), "not a url"))
    assertNull(checkedPasskeyOptions(options("0.1"), "https://127.0.0.1"))
  }
}
