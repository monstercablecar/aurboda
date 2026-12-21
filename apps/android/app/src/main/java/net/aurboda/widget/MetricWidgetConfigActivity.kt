package net.aurboda.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import net.aurboda.CredentialsManager
import net.aurboda.DataResult
import net.aurboda.api.models.SparklineCardConfig
import net.aurboda.fetchCustomMetrics
import net.aurboda.syncHttpClient
import net.aurboda.ui.screens.MetricWidgetConfigScreen
import net.aurboda.ui.screens.MetricWidgetConfigState
import net.aurboda.ui.theme.AurbodaAppTheme

/**
 * Launched by the launcher when a metric widget is placed (and from an
 * unconfigured widget's tap): lists the built-in and custom metrics, stores the
 * pick for this widget id as a `SparklineCardConfig` and kicks off its first
 * render. Cancelling (back) leaves the result as RESULT_CANCELED so the launcher
 * discards the half-added widget.
 */
class MetricWidgetConfigActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setResult(RESULT_CANCELED)
        val appWidgetId =
            intent?.extras?.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
                ?: AppWidgetManager.INVALID_APPWIDGET_ID
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish()
            return
        }

        val session = CredentialsManager.getCredentials(this)
        setContent {
            LaunchedEffect(Unit) {
                CredentialsManager.widgetSession.collect {
                    if (CredentialsManager.getCredentials(applicationContext) != session) finish()
                }
            }
            AurbodaAppTheme {
                Surface(color = MaterialTheme.colorScheme.background) {
                    var state by remember { mutableStateOf<MetricWidgetConfigState>(MetricWidgetConfigState.Loading) }
                    LaunchedEffect(Unit) {
                        val picks = loadMetricPicks(applicationContext, session)
                        if (!CredentialsManager.withWidgetSession(applicationContext, session) { state = picks }) finish()
                    }
                    MetricWidgetConfigScreen(
                        state = state,
                        onPick = { entry ->
                            if (session != null) CredentialsManager.withWidgetSession(this, session) {
                                saveMetricWidgetConfig(
                                    this,
                                    appWidgetId,
                                    SparklineCardConfig(metric = entry.value, title = entry.label),
                                )
                                MetricWidgetWorker.enqueue(this)
                                setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId))
                            }
                            finish()
                        },
                    )
                }
            }
        }
    }
}

/**
 * The pickable metrics: the built-in ones, then the user's custom metrics —
 * fetched, else the last cached list, so the picker still works offline.
 */
suspend fun loadMetricPicks(context: Context, credentials: CredentialsManager.Credentials?): MetricWidgetConfigState {
    if (credentials == null) return MetricWidgetConfigState.SignedOut
    val httpClient = syncHttpClient()
    try {
        val custom =
            when (val fetched = fetchCustomMetrics(httpClient, credentials.apiUrl, credentials.authToken)) {
                is DataResult.Success -> widgetCustomMetrics(context, credentials, fetched.data)
                is DataResult.Error -> widgetCustomMetrics(context, credentials, null)
            }
        return MetricWidgetConfigState.Ready(metricPickEntries(custom))
    } finally {
        httpClient.close()
    }
}
