package net.aurboda

import kotlinx.serialization.Serializable

@Serializable
data class UsageObservation(val timestamp: Long, val kind: Int, val packageName: String = "", val activityClass: String = "")

@Serializable
data class OpenUsageSession(val packageName: String, val start: Long, val instances: Set<String>)

@Serializable
data class NativeUsageSession(val packageName: String, val start: Long, val end: Long, val endReason: Int)

data class UsageParseResult(val sessions: List<NativeUsageSession>, val open: List<OpenUsageSession>)

/** Android event values are kept here so parsing can be tested without Android services. */
object UsageEventKind {
    const val RESUMED = 1
    const val PAUSED = 2
    const val SCREEN_OFF = 16
    const val LOCKED = 17
    const val SHUTDOWN = 26
    const val STARTUP = 27
    const val STOPPED = 23
}

fun parseUsageSessions(events: List<UsageObservation>, initial: List<OpenUsageSession> = emptyList()): UsageParseResult {
    val active = initial.associateBy { it.packageName }.toMutableMap()
    val sessions = mutableListOf<NativeUsageSession>()
    fun close(packageName: String, time: Long, reason: Int) {
        val session = active.remove(packageName) ?: return
        if (time > session.start && time - session.start <= 86400000L) sessions.add(NativeUsageSession(packageName, session.start, time, reason))
    }
    for (event in events.sortedBy { it.timestamp }) {
        when (event.kind) {
            UsageEventKind.RESUMED -> if (event.packageName.isNotBlank()) {
                val old = active[event.packageName]
                active[event.packageName] = if (old == null) OpenUsageSession(event.packageName, event.timestamp, setOf(event.activityClass))
                    else old.copy(instances = old.instances + event.activityClass)
            }
            UsageEventKind.PAUSED -> {
                val old = active[event.packageName] ?: continue
                if (event.timestamp < old.start || event.activityClass !in old.instances) continue
                val remaining = old.instances - event.activityClass
                if (remaining.isEmpty()) close(event.packageName, event.timestamp, event.kind)
                else active[event.packageName] = old.copy(instances = remaining)
            }
            UsageEventKind.SCREEN_OFF, UsageEventKind.LOCKED, UsageEventKind.SHUTDOWN -> active.keys.toList().forEach { close(it, event.timestamp, event.kind) }
            // A reboot with no shutdown event has no defensible session end time.
            UsageEventKind.STARTUP -> active.clear()
        }
    }
    return UsageParseResult(sessions, active.values.toList())
}
