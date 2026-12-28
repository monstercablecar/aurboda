package net.aurboda.widget

import kotlin.math.roundToInt

internal const val COLOR_BELOW_MIN_FAR = 0xFFF97316.toInt()
internal const val COLOR_BELOW_MIN_NEAR = 0xFFEAB308.toInt()
internal const val COLOR_MET = 0xFF4CAF50.toInt()
internal const val COLOR_OVER_MAX = 0xFFF44336.toInt()

private fun blendColors(from: Int, to: Int, ratio: Double): Int =
    listOf(24, 16, 8, 0).fold(0) { color, shift ->
        val start = (from ushr shift) and 0xFF
        val end = (to ushr shift) and 0xFF
        color or ((start + (end - start) * ratio).roundToInt() shl shift)
    }

fun goalProgressColor(min: Double?, max: Double?, current: Double): Int =
    when {
        max != null && current > max -> COLOR_OVER_MAX
        min != null && current < min ->
            blendColors(
                COLOR_BELOW_MIN_FAR,
                COLOR_BELOW_MIN_NEAR,
                if (min > 0) (current / min).coerceIn(0.0, 1.0) else 0.5,
            )
        else -> COLOR_MET
    }

/** A max goal (no minimum above 0) whose value is still 0: kept, though its bar is empty. */
fun isGoalKeptAtZero(min: Double?, max: Double?, current: Double): Boolean =
    max != null && (min == null || min == 0.0) && current == 0.0
