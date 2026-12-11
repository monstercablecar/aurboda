package net.aurboda

import android.content.Context
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkObject
import io.mockk.unmockkObject
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.job
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.Assert.*
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AppStateLogoutTest {
    @Test
    fun successfulLogoutRevokesCapturedCredential() = checkLogout(HttpStatusCode.OK, false)

    @Test
    fun failedRevocationIsReportedForCurrentLogout() = checkLogout(HttpStatusCode.ServiceUnavailable, false)

    @Test
    fun delayedFailureCannotAffectNewAccountOrServer() = checkLogout(HttpStatusCode.ServiceUnavailable, true)

    private fun checkLogout(status: HttpStatusCode, switchAccount: Boolean) = runBlocking {
        val dispatcher = UnconfinedTestDispatcher()
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        Dispatchers.setMain(dispatcher)
        mockkObject(CredentialsManager)
        try {
            val context = mockk<Context>()
            val original = CredentialsManager.Credentials("https://old.example", "alice", "old-token")
            var stored: CredentialsManager.Credentials? = original
            every { CredentialsManager.getCredentials(context) } answers { stored }
            every { CredentialsManager.clearCredentials(context) } answers { stored = null }
            val sent = CompletableDeferred<HttpRequestData>()
            val release = CompletableDeferred<HttpStatusCode>()
            val client = HttpClient(MockEngine) {
                engine {
                    addHandler { request ->
                        sent.complete(request)
                        respond("{}", release.await(), headersOf(HttpHeaders.ContentType, "application/json"))
                    }
                }
            }
            val state = AppState(context, AppScreen.Main, logoutScope = scope,
                logoutClient = { client })
            state.logout()
            assertNull(stored)
            if (switchAccount) {
                stored = CredentialsManager.Credentials("https://new.example", "bob", "new-token")
                state.onLoginSuccess()
            }
            val request = withTimeout(5000) { sent.await() }
            assertEquals("https://old.example/api/auth/logout", request.url.toString())
            assertEquals("Bearer old-token", request.headers[HttpHeaders.Authorization])
            release.complete(status)
            withTimeout(5000) { scope.coroutineContext.job.children.forEach { it.join() } }
            if (switchAccount) {
                assertEquals("new-token", stored?.authToken)
                assertEquals(AppScreen.Main, state.currentScreen)
                assertNull(state.loginNotice)
            } else if (status == HttpStatusCode.OK) {
                assertNull(state.loginNotice)
            } else {
                assertTrue(state.loginNotice?.contains("Server revocation failed") == true)
            }
        } finally {
            scope.cancel()
            unmockkObject(CredentialsManager)
            Dispatchers.resetMain()
        }
    }
}
