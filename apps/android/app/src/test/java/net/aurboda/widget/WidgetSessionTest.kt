package net.aurboda.widget

import net.aurboda.CredentialsManager
import net.aurboda.CredentialsManager.Credentials
import org.junit.Assert.assertEquals
import org.junit.Test

class WidgetSessionTest {
    @Test
    fun staleRefreshAndPickerCannotPublishAfterSessionChanges() {
        val original = Credentials("https://first.example", "alice", "old")
        val published = mutableListOf<String>()
        for (current in listOf(null, original.copy(serverUrl = "https://second.example"),
            original.copy(username = "bob"), original.copy(authToken = "new"))) {
            CredentialsManager.publishIfCurrent(original, current) { published.add("stale") }
        }
        CredentialsManager.publishIfCurrent(null, original) { published.add("signed out") }
        CredentialsManager.publishIfCurrent(original, original.copy()) { published.add("current") }
        assertEquals(listOf("current"), published)
    }
}
