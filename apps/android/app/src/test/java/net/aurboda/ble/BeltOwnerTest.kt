package net.aurboda.ble

import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Test

class BeltOwnerTest {
  @Test fun sharedTreadmillKeepsBothPreferences() {
    val a = SavedDevice("AA", null, SensorType.TREADMILL, "a")
    val b = a.copy(ownerId = "b")
    val both = listOf(a).withoutPreference("AA", "b") + b
    assertTrue(both.filter { it.allowedFor("b") } == listOf(b))
    assertTrue(both.filter { it.allowedFor("a") } == listOf(a))
    assertTrue(both.withoutPreference("AA", "b") == listOf(a))
    assertTrue(both.withoutPreference("AA", "a") == listOf(b))
  }

  @Test fun staleConnectionsNeverResume() {
    val belt = SavedDevice("AA", null, SensorType.TREADMILL, "a")
    assertTrue(beltAuthorized("a", 0, 0, true, belt))
    assertFalse(beltAuthorized("b", 1, 1, true, belt))
    assertFalse(beltAuthorized("a", 0, 2, false, null))
    assertFalse(beltAuthorized(null, 1, 1, false, null))
    assertFalse(beltAuthorized("a", 0, 0, true, belt.copy(ownerId = null)))
    assertTrue(belt.copy(type = SensorType.HEART_RATE).allowedFor("b"))
    assertFalse(beltAuthorized("a", 0, 0, true, belt.copy(type = SensorType.HEART_RATE)))
  }
}
