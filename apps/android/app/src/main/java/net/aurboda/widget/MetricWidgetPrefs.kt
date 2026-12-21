package net.aurboda.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import net.aurboda.CredentialsManager
import net.aurboda.CustomMetricDefinition
import android.util.Log
import kotlinx.serialization.SerializationException
import net.aurboda.api.models.SparklineCardConfig
import net.aurboda.appJson

private const val PREFS_NAME = "metric_widget"
private const val TAG = "MetricWidgetPrefs"

/**
 * Which metric one widget instance shows, stored as the Sparkline card's own
 * settings (`SparklineCardConfig`), so the widget and the card share one schema.
 */
fun saveMetricWidgetConfig(context: Context, appWidgetId: Int, config: SparklineCardConfig) {
    context
        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        .edit()
        .putString("config_$appWidgetId", appJson.encodeToString(SparklineCardConfig.serializer(), config))
        .apply()
}

fun loadMetricWidgetConfig(context: Context, appWidgetId: Int): SparklineCardConfig? {
    val json =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).getString("config_$appWidgetId", null)
            ?: return null
    return try {
        appJson.decodeFromString(SparklineCardConfig.serializer(), json)
    } catch (e: SerializationException) {
        Log.w(TAG, "Unreadable config for widget $appWidgetId", e)
        null
    }
}

fun clearMetricWidgetConfig(context: Context, appWidgetIds: IntArray) {
    val editor = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
    for (id in appWidgetIds) editor.remove("config_$id")
    editor.apply()
}

// This store is invalidated on logout or a change of server/user. Never use a shared app cache.
internal fun resetHealthWidgets(context: Context) {
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().clear().apply()
    val manager = AppWidgetManager.getInstance(context) ?: return
    for (provider in listOf(MetricWidgetProvider::class.java, LastSleepWidgetProvider::class.java)) {
        for (id in manager.getAppWidgetIds(ComponentName(context, provider))) {
            try {
                val views = if (provider == MetricWidgetProvider::class.java) {
                    unconfiguredMetricViews(context, id)
                } else {
                    lastSleepStatusViews(context, id, "Waiting for sleep data")
                }
                manager.updateAppWidget(id, views)
            } catch (e: RuntimeException) {
                Log.w(TAG, "Could not reset widget $id", e)
            }
        }
    }
}

internal fun widgetCustomMetrics(
    context: Context,
    credentials: CredentialsManager.Credentials,
    fetched: List<CustomMetricDefinition>?,
): List<CustomMetricDefinition> {
    var result = emptyList<CustomMetricDefinition>()
    CredentialsManager.withWidgetSession(context, credentials) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (fetched != null) {
            prefs.edit().putString("custom", appJson.encodeToString(fetched)).apply()
            result = fetched
        } else {
            val json = prefs.getString("custom", null) ?: return@withWidgetSession
            result = try {
                appJson.decodeFromString<List<CustomMetricDefinition>>(json)
            } catch (_: SerializationException) {
                emptyList()
            }
        }
    }
    return result
}
