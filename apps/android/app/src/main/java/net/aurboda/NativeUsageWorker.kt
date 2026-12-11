package net.aurboda

import android.content.Context
import androidx.work.*
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException

class NativeUsageWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        return try {
            if (inputData.getString("scope") != usageAccountScope(applicationContext) || !nativeUsageEnabled(applicationContext)) return Result.success()
            if (inputData.getBoolean("upload", false)) {
                uploadNativeUsage(applicationContext)
                val pending = usageAccountScope(applicationContext)?.let { NativeUsageStore(applicationContext, it).use { db -> db.queuedCount() > 0 } } ?: false
                if (pending) Result.retry() else Result.success()
            } else {
                val pendingHistory = try { collectNativeUsage(applicationContext) }
                    finally { if (nativeUsageEnabled(applicationContext)) enqueueUpload(applicationContext) }
                if (pendingHistory) Result.retry() else Result.success()
            }
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { Result.retry() }
    }
    companion object {
        fun schedule(context: Context) {
            val scope = usageAccountScope(context) ?: return
            WorkManager.getInstance(context).enqueueUniquePeriodicWork("native_usage_collect_$scope", ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<NativeUsageWorker>(15, TimeUnit.MINUTES)
                    .setInputData(workDataOf("scope" to scope)).setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build())
            WorkManager.getInstance(context).enqueueUniqueWork("native_usage_now_$scope", ExistingWorkPolicy.KEEP,
                OneTimeWorkRequestBuilder<NativeUsageWorker>().setInputData(workDataOf("scope" to scope))
                    .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build())
        }
        fun enqueueUpload(context: Context) {
            val scope = usageAccountScope(context) ?: return
            WorkManager.getInstance(context).enqueueUniqueWork("native_usage_upload_$scope", ExistingWorkPolicy.KEEP,
                OneTimeWorkRequestBuilder<NativeUsageWorker>().setInputData(workDataOf("scope" to scope, "upload" to true))
                    .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                    .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build())
        }
        fun cancel(context: Context) {
            val scope = usageAccountScope(context) ?: return
            listOf("collect", "now", "upload").forEach { WorkManager.getInstance(context).cancelUniqueWork("native_usage_${it}_$scope") }
        }
    }
}
