package com.example.teammanager.sync

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.example.teammanager.data.Api
import com.example.teammanager.data.ApiException
import com.example.teammanager.data.TokenStore
import com.example.teammanager.data.local.OfflineRepository
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Phase 3.2: replays the changes made while offline, in the order they were made.
 * A refused change (409) is not retried: the row moved on the server, so the cache is
 * refreshed and the mutation is marked as a conflict for the screen to explain.
 */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val token = TokenStore(applicationContext).token
        if (token.isNullOrBlank()) return Result.success()

        val repository = OfflineRepository(applicationContext)
        val pending = repository.pendingMutations()
        if (pending.isEmpty()) {
            repository.refreshTasks(token)
            return Result.success()
        }

        var retry = false
        for (mutation in pending) {
            try {
                when (mutation.kind) {
                    OfflineRepository.KIND_STATUS -> {
                        val status = JSONObject(mutation.payload).optString("status", "")
                        if (status.isBlank()) {
                            repository.deleteMutation(mutation.id)
                        } else {
                            Api.updateTaskStatus(token, mutation.entityId, status)
                            repository.deleteMutation(mutation.id)
                        }
                    }
                    OfflineRepository.KIND_EVIDENCE -> {
                        val array = JSONObject(mutation.payload).optJSONArray("evidence") ?: JSONArray()
                        val evidence = ArrayList<String>(array.length())
                        for (index in 0 until array.length()) evidence.add(array.optString(index))
                        Api.recordEvidence(token, mutation.entityId, evidence)
                        repository.deleteMutation(mutation.id)
                    }
                    else -> repository.deleteMutation(mutation.id)
                }
            } catch (error: ApiException) {
                when {
                    error.statusCode == 409 -> repository.markConflict(mutation.id, error.serverMessage.ifBlank { "conflict" })
                    error.statusCode in 400..499 -> repository.markConflict(mutation.id, error.serverMessage.ifBlank { "refused" })
                    else -> {
                        repository.markFailed(mutation.id, error.serverMessage.ifBlank { "offline" })
                        retry = true
                    }
                }
            }
        }

        // Whatever happened, the screen should show the server's current state.
        repository.refreshTasks(token)
        return if (retry) Result.retry() else Result.success()
    }

    companion object {
        private const val NAME = "app-sync"

        fun schedule(context: Context) {
            val request = OneTimeWorkRequestBuilder<SyncWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context)
                .enqueueUniqueWork(NAME, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
        }
    }
}
