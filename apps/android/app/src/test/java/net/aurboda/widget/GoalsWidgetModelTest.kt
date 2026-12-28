package net.aurboda.widget

import org.junit.Assert.*
import org.junit.Test

class GoalsWidgetModelTest {
    @Test
    fun `a max goal at zero is kept with no minimum or a minimum of zero`() {
        assertTrue(isGoalKeptAtZero(min = null, max = 2.0, current = 0.0))
        assertTrue(isGoalKeptAtZero(min = 0.0, max = 2.0, current = 0.0))
    }

    @Test
    fun `a value above zero or a minimum above zero or no maximum is not`() {
        assertFalse(isGoalKeptAtZero(min = null, max = 2.0, current = 1.0))
        assertFalse(isGoalKeptAtZero(min = 1.0, max = 2.0, current = 0.0))
        assertFalse(isGoalKeptAtZero(min = 1.0, max = null, current = 0.0))
    }

    @Test
    fun `below the minimum the bar goes from orange to yellow`() {
        assertEquals(0xFFF97316.toInt(), goalProgressColor(min = 200.0, max = null, current = 0.0))
        assertEquals(0xFFF2930F.toInt(), goalProgressColor(min = 200.0, max = null, current = 100.0))
        assertEquals(0xFFEAB308.toInt(), goalProgressColor(min = 200.0, max = null, current = 199.9))
    }

    @Test
    fun `closeness is measured against the minimum also when there is a maximum`() {
        assertEquals(0xFFF2930F.toInt(), goalProgressColor(min = 200.0, max = 400.0, current = 100.0))
    }

    @Test
    fun `a negative value is as far away as nothing done`() {
        assertEquals(COLOR_BELOW_MIN_FAR, goalProgressColor(min = 200.0, max = null, current = -5.0))
    }

    @Test
    fun `a goal at or above its minimum is green`() {
        assertEquals(COLOR_MET, goalProgressColor(min = 200.0, max = null, current = 200.0))
        assertEquals(COLOR_MET, goalProgressColor(min = 200.0, max = null, current = 500.0))
        assertEquals(COLOR_MET, goalProgressColor(min = 200.0, max = 400.0, current = 200.0))
        assertEquals(COLOR_MET, goalProgressColor(min = 200.0, max = 400.0, current = 400.0))
        assertEquals(COLOR_MET, goalProgressColor(min = 0.0, max = null, current = 0.0))
    }

    @Test
    fun `a goal below a minimum of zero or less is below, in the middle`() {
        assertEquals(0xFFF2930F.toInt(), goalProgressColor(min = -1.0, max = null, current = -2.0))
        assertEquals(0xFFF2930F.toInt(), goalProgressColor(min = 0.0, max = null, current = -1.0))
    }

    @Test
    fun `a max-only goal is green until it is passed`() {
        assertEquals(COLOR_MET, goalProgressColor(min = null, max = 2.0, current = 1.0))
        assertEquals(COLOR_OVER_MAX, goalProgressColor(min = null, max = 2.0, current = 3.0))
    }

    @Test
    fun `a goal over its maximum is red`() {
        assertEquals(COLOR_OVER_MAX, goalProgressColor(min = 200.0, max = 400.0, current = 401.0))
    }

    @Test
    fun `no colour below the minimum is the met green or the over-max red`() {
        for (current in 0..199) {
            val color = goalProgressColor(min = 200.0, max = null, current = current.toDouble())
            assertNotEquals(COLOR_MET, color)
            assertNotEquals(COLOR_OVER_MAX, color)
        }
    }
}
