package net.aurboda

import android.content.Context
import net.aurboda.ui.screens.restorablePageUrl
import net.aurboda.widget.challengeWidgetUrls
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import io.ktor.client.HttpClient
import io.ktor.client.request.post
import io.ktor.client.request.bearerAuth
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

enum class AppScreen {
    Login,
    Main
}

enum class MainTab {
    Home,
    Add,
    Feed,
    Sync,
    More,
    Usage
}

/**
 * Where a widget or notification tap asks the app to go: a tab, and for the More
 * tab optionally the web page to push (a site path like "/goals", or the absolute
 * URL of a challenge on another instance that the user configured a widget for).
 */
data class DeepLink(val tab: MainTab, val morePath: String? = null)

/**
 * Decode the [MainActivity.EXTRA_OPEN_TAB] / [MainActivity.EXTRA_MORE_PATH] extras; null when there is no link.
 *
 * The activity is exported, so any app can send these. A More path is kept only when it is a site path or an
 * http(s) URL in [allowedAbsoluteUrls]; anything else opens the More hub instead.
 */
fun deepLinkFrom(openTab: String?, morePath: String?, allowedAbsoluteUrls: Set<String> = emptySet()): DeepLink? {
    val tab =
        when (openTab) {
            MainActivity.TAB_ADD -> MainTab.Add
            MainActivity.TAB_FEED -> MainTab.Feed
            MainActivity.TAB_MORE -> MainTab.More
            else -> return null
        }
    val path = morePath?.takeIf { tab == MainTab.More && isAllowedMorePath(it, allowedAbsoluteUrls) }
    return DeepLink(tab, path)
}

private fun isAllowedMorePath(path: String, allowedAbsoluteUrls: Set<String>): Boolean {
    if (path.startsWith("/")) return !path.startsWith("//")
    if (!path.startsWith("http://") && !path.startsWith("https://")) return false
    val normalized = path.trimEnd('/')
    return allowedAbsoluteUrls.any { it.trimEnd('/') == normalized }
}

class AppState(
    private val context: Context,
    initialScreen: AppScreen,
    initialTab: MainTab = MainTab.Home,
    initialMoreDestination: MoreDestination? = null,
    private val logoutScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
    private val logoutClient: () -> HttpClient = ::syncHttpClient,
    initialOwner: String? = null
) {
    internal var navigationOwner = initialOwner
        private set

    var currentScreen by mutableStateOf(initialScreen)
        private set

    var currentTab by mutableStateOf(initialTab)
        private set

    /** The sub-page pushed inside the More tab, or null while its hub is showing. */
    var moreDestination by mutableStateOf(initialMoreDestination)
        private set

    /** Bumped when the current tab is tapped again; embedded tabs key on it to restart at their root page. */
    var tabReselections by mutableIntStateOf(0)
        private set

    /**
     * Bumped by every deep link that names a More page; the embedded page keys on it,
     * so a link reloads a page already showing.
     */
    var morePageLinks by mutableIntStateOf(0)
        private set

    var pendingServerUrl by mutableStateOf<String?>(null)
        private set

    /** Shown on the login screen to say why the user was logged out, e.g. [SESSION_REFUSED_MESSAGE]. */
    var loginNotice by mutableStateOf<String?>(null)
        private set

    /** Unread in-app notifications, shown as a badge on More and on its Notifications row. */
    var unreadNotifications by mutableIntStateOf(0)
        private set

    val credentials: CredentialsManager.Credentials?
        get() = CredentialsManager.getCredentials(context)

    fun onLoginSuccess() {
        navigationOwner = credentials?.let { SyncAccount(it).id }
        logoutGeneration++
        pendingServerUrl = null
        loginNotice = null
        currentScreen = AppScreen.Main
    }

    private var logoutGeneration = 0

    fun logout(notice: String? = null) {
        navigationOwner = null
        val previous = credentials
        val generation = ++logoutGeneration
        CredentialsManager.clearCredentials(context)
        if (previous != null) logoutScope.launch {
            val client = logoutClient()
            val revoked = try {
                val response = client.post("${previous.apiUrl}/auth/logout") { bearerAuth(previous.authToken) }
                response.status.value in 200..299
            } catch (_: Exception) { false } finally { client.close() }
            if (!revoked) withContext(Dispatchers.Main) {
                if (generation == logoutGeneration && credentials == null && pendingServerUrl == null) {
                    loginNotice = "Signed out on this device. Server revocation failed; sign in and reset your password to end retained access."
                }
            }
        }
        loginNotice = notice
        currentTab = MainTab.Home
        moreDestination = null
        currentScreen = AppScreen.Login
    }

    fun changeServerUrl(newUrl: String) {
        pendingServerUrl = newUrl
        logout()
    }

    fun selectTab(tab: MainTab) {
        // Tapping a tab returns it to its root: More always shows its hub (also
        // when More is already current on a sub-page), and tapping the current
        // tab again counts a reselection so embedded tabs reload their root page.
        // Otherwise those would be unreachable except by the back gesture.
        if (tab == MainTab.More) moreDestination = null
        if (tab == currentTab) tabReselections++
        currentTab = tab
    }

    fun openMoreDestination(destination: MoreDestination) {
        moreDestination = destination
    }

    /** Follow a deep link that arrived while the app was already running. */
    fun open(link: DeepLink) {
        // Not selectTab: a link to the tab already showing must not count as a
        // reselection, which would reload it and drop e.g. an unsaved article draft.
        if (link.tab == MainTab.More) moreDestination = null
        currentTab = link.tab
        link.morePath?.let {
            moreDestination = MoreDestination.Web(it)
            morePageLinks++
        }
    }

    fun closeMoreDestination() {
        moreDestination = null
    }

    /** A null [count] (the server could not say) leaves the badge as it is. */
    fun setUnreadNotificationCount(count: Int?) {
        if (count != null) unreadNotifications = count
    }

    suspend fun refreshUnreadNotifications(httpClient: HttpClient) {
        val creds = credentials ?: return
        setUnreadNotificationCount(fetchUnreadNotificationCount(httpClient, creds.apiUrl, creds.authToken))
    }
}

fun savedNavigation(tab: MainTab, more: MoreDestination?): List<String> = listOf(tab.name, more?.toSaved() ?: "")

/** The inverse of [savedNavigation]; a tab this version does not know gives Home. */
fun restoredNavigation(saved: List<String>): Pair<MainTab, MoreDestination?> {
    val tab = MainTab.entries.firstOrNull { it.name == saved.getOrNull(0) } ?: MainTab.Home
    val more = saved.getOrNull(1)?.takeIf { tab == MainTab.More }?.let(::moreDestinationFromSaved)
    return tab to more
}

private fun newAppState(context: Context, tab: MainTab, more: MoreDestination?): AppState =
    AppState(
        context = context,
        initialScreen = if (CredentialsManager.hasCredentials(context)) AppScreen.Main else AppScreen.Login,
        initialTab = tab,
        initialMoreDestination = more,
        initialOwner = CredentialsManager.getCredentials(context)?.let { SyncAccount(it).id }
    )

internal fun checkedNavigation(
    saved: List<String>, account: CredentialsManager.Credentials?, allowed: Set<String>
): Pair<MainTab, MoreDestination?> {
    if (account == null || saved.firstOrNull() != SyncAccount(account).id) return MainTab.Home to null
    val (tab, more) = restoredNavigation(saved.drop(1))
    if (more !is MoreDestination.Web) return tab to more
    val path = more.path
    if (!isAllowedMorePath(path, allowed)) return tab to null
    val absolute = if (path.startsWith("/")) account.serverUrl.trimEnd('/') + path else path
    val base = if (path.startsWith("/")) account.serverUrl else absolute
    return tab to more.takeIf { restorablePageUrl(absolute, base) != null }
}

private fun appStateSaver(context: Context): Saver<AppState, Any> =
    listSaver(
        save = { state ->
            val owner = state.navigationOwner.orEmpty()
            val raw = listOf(owner) + savedNavigation(state.currentTab, state.moreDestination)
            val (tab, more) = checkedNavigation(raw, state.credentials, challengeWidgetUrls(context))
            listOf(owner) + savedNavigation(tab, more)
        },
        restore = { saved ->
            val (tab, more) = checkedNavigation(saved, CredentialsManager.getCredentials(context), challengeWidgetUrls(context))
            newAppState(context, tab, more)
        }
    )

/** The initial tab and More path are for a fresh start only: a restored place wins over them. */
@Composable
fun rememberAppState(initialTab: MainTab? = null, initialMorePath: String? = null): AppState {
    val context = LocalContext.current
    return rememberSaveable(saver = appStateSaver(context)) {
        newAppState(context, initialTab ?: MainTab.Home, initialMorePath?.let { MoreDestination.Web(it) })
    }
}
