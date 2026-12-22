package io.github.eslamhafez1412.teamops.sync

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import io.github.eslamhafez1412.teamops.data.Api
import io.github.eslamhafez1412.teamops.data.ApiException
import io.github.eslamhafez1412.teamops.data.TokenStore
import io.github.eslamhafez1412.teamops.data.local.OfflineRepository
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Phase 3.2: replays the changes made while offline, in the order they were made.
 * A refused change (409) is not retried: the row moved on the server, so the cache is
 * refreshed and the mutation is marked as a conflict for the screen to explain.
 *
 * The worker runs with the app closed, so nothing has loaded the refresh token for it.
 * It loads the session itself and renews it, and a session it cannot renew leaves the
 * queue untouched instead of calling the work refused.
 */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val store = TokenStore(applicationContext)
        adoptStoredSession(store)
        val token = store.token
        if (token.isNullOrBlank()) return Result.success()

        val repository = OfflineRepository(applicationContext)
        val pending = repository.pendingMutations()
        if (pending.isEmpty()) {
            repository.refreshTasks(token)
            return Result.success()
        }

        var retry = false
        var sessionExpired = false
        for (mutation in pending) {
            if (sessionExpired) break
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
                when (syncActionFor(error.statusCode)) {
                    SyncAction.SESSION_EXPIRED -> {
                        // The session died and could not be renewed. The change was never
                        // refused, it was unauthenticated: leave it queued and stop, so
                        // signing in again replays it instead of losing it as a conflict.
                        sessionExpired = true
                    }
                    SyncAction.CONFLICT ->
                        repository.markConflict(mutation.id, error.serverMessage.ifBlank { "conflict" })
                    SyncAction.REFUSED ->
                        repository.markConflict(mutation.id, error.serverMessage.ifBlank { "refused" })
                    SyncAction.RETRY -> {
                        repository.markFailed(mutation.id, error.serverMessage.ifBlank { "offline" })
                        retry = true
                    }
                    SyncAction.DONE -> repository.deleteMutation(mutation.id)
                }
            }
        }

        if (sessionExpired) return Result.success()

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

        /** Signing out must not leave a queued sync behind for the next account. */
        fun cancel(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(NAME)
        }
    }
}

/** What a failed call means for the queued change that produced it. */
enum class SyncAction {
    DONE,
    CONFLICT,
    REFUSED,
    RETRY,
    SESSION_EXPIRED
}

fun syncActionFor(statusCode: Int): SyncAction = when {
    statusCode == 401 -> SyncAction.SESSION_EXPIRED
    statusCode == 409 -> SyncAction.CONFLICT
    statusCode in 400..499 -> SyncAction.REFUSED
    else -> SyncAction.RETRY
}

/**
 * Gives the worker the same session the UI would have: the refresh token from the
 * encrypted store, and a callback that writes a rotated pair back.
 */
fun adoptStoredSession(store: TokenStore) {
    Api.refreshToken = store.refreshToken
    Api.onSessionRotated = { access, refresh ->
        try {
            store.token = access
            if (refresh.isNotBlank()) store.refreshToken = refresh
        } catch (error: Throwable) {
            // the in-memory session keeps working
        }
    }
}
