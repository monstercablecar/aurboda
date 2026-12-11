package net.aurboda

import org.junit.Assert.*
import org.junit.Test

class UsageSessionParserTest {
    private fun event(time: Long, kind: Int, app: String = "app.one", instance: Int = 1) = UsageObservation(time, kind, app, instance.toString())
    @Test fun `closed sessions preserve milliseconds and ignore orphan pause`() {
        val result = parseUsageSessions(listOf(event(1, 2), event(1001, 1), event(2502, 2)))
        assertEquals(listOf(NativeUsageSession("app.one", 1001, 2502, 2)), result.sessions)
        assertTrue(result.open.isEmpty())
    }
    @Test fun `multiwindow retains observations for both apps without ending on another resume`() {
        val result = parseUsageSessions(listOf(event(10, 1), event(20, 1, "app.two"), event(30, 2), event(40, 2, "app.two")))
        assertEquals(listOf(10L to 30L, 20L to 40L), result.sessions.map { it.start to it.end })
    }
    @Test fun `duplicate resume and multiple activities do not duplicate package time`() {
        val result = parseUsageSessions(listOf(event(10, 1), event(10, 1), event(20, 1, instance = 2), event(30, 2), event(40, 2, instance = 2)))
        assertEquals(listOf(NativeUsageSession("app.one", 10, 40, 2)), result.sessions)
    }
    @Test fun `screen off closes sessions and later pause cannot extend them`() {
        val result = parseUsageSessions(listOf(event(10, 1), event(20, 16), event(100, 2)))
        assertEquals(20L, result.sessions.single().end)
    }
    @Test fun `session crossing query boundary is resumed from state without invented end`() {
        val first = parseUsageSessions(listOf(event(10, 1)))
        assertTrue(first.sessions.isEmpty())
        val next = parseUsageSessions(listOf(event(100, 2)), first.open)
        assertEquals(NativeUsageSession("app.one", 10, 100, 2), next.sessions.single())
    }
    @Test fun `startup discards unknown end instead of counting powered off time`() {
        val result = parseUsageSessions(listOf(event(10, 1), event(90, 27), event(100, 2)))
        assertTrue(result.sessions.isEmpty())
        assertTrue(result.open.isEmpty())
    }
    @Test fun `shutdown closes active session while ambiguous stopped events do not`() {
        assertEquals(26, parseUsageSessions(listOf(event(10, 1), event(20, 26))).sessions.single().endReason)
        assertTrue(parseUsageSessions(listOf(event(10, 1), event(20, 23))).sessions.isEmpty())
    }
    @Test fun `empty query never invents usage or closes open session`() {
        val open = listOf(OpenUsageSession("app.one", 10, setOf("1")))
        val result = parseUsageSessions(emptyList(), open)
        assertEquals(open, result.open)
        assertTrue(result.sessions.isEmpty())
    }
    @Test fun `keyguard closes usage and a stale open session never becomes days of activity`() {
        assertEquals(17, parseUsageSessions(listOf(event(10, 1), event(20, 17))).sessions.single().endReason)
        assertTrue(parseUsageSessions(listOf(event(10, 1), event(172800000, 2))).sessions.isEmpty())
    }
    @Test fun `midnight and equal timestamp activity handoff preserve exact duration`() {
        val first = parseUsageSessions(listOf(event(86399999, 1)))
        val next = parseUsageSessions(listOf(event(86400001, 1, instance = 2), event(86400001, 2), event(86400005, 2, instance = 2)), first.open)
        assertEquals(NativeUsageSession("app.one", 86399999, 86400005, 2), next.sessions.single())
    }
    @Test fun `stale stopped from a paused instance cannot close the new same-class session`() {
        val result = parseUsageSessions(listOf(event(10, 1), event(20, 2), event(30, 1), event(35, 23), event(50, 2)))
        assertEquals(listOf(10L to 20L, 30L to 50L), result.sessions.map { it.start to it.end })
        val before = parseUsageSessions(listOf(event(86399980, 1), event(86399990, 2), event(86399995, 1)))
        val after = parseUsageSessions(listOf(event(86400001, 23), event(86400010, 2)), before.open)
        assertEquals(86400010L, after.sessions.single().end)
    }
}
