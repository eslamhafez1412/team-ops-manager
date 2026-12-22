package io.github.eslamhafez1412.teamops.data.local

import android.content.Context
import io.github.eslamhafez1412.teamops.data.Agent
import io.github.eslamhafez1412.teamops.data.Api
import io.github.eslamhafez1412.teamops.data.ApiException
import io.github.eslamhafez1412.teamops.data.DirectoryOffice
import io.github.eslamhafez1412.teamops.data.TaskItem
import kotlinx.coroutines.flow.Flow
import org.json.JSONObject

/**
 * Phase 3.2: the single source of truth for screens. A screen reads the cached copy
 * (a Flow), the repository refreshes it from the server, and a change made without a
 * connection is queued and replayed by SyncWorker.
 */
class OfflineRepository(context: Context) {

    private val dao = ManagerDatabase.get(context).dao()

    fun tasks(): Flow<List<TaskEntity>> = dao.observeTasks()
    fun agents(): Flow<List<AgentEntity>> = dao.observeAgents()
    fun office(): Flow<OfficeSnapshotEntity?> = dao.observeOffice()
    fun pending(): Flow<List<PendingMutationEntity>> = dao.observePending()

    /** Saves a list the screen already fetched, so the cache follows the server. */
    suspend fun cacheTasks(tasks: List<TaskItem>, session: Int = SessionGuard.snapshot()) {
        if (!SessionGuard.stillCurrent(session)) return
        dao.clearTasks()
        dao.upsertTasks(tasks.map { it.toEntity() })
    }

    suspend fun cacheAgents(agents: List<Agent>, session: Int = SessionGuard.snapshot()) {
        if (!SessionGuard.stillCurrent(session)) return
        dao.clearAgents()
        dao.upsertAgents(agents.map { it.toEntity() })
    }

    /**
     * The session is captured before the request and checked again before the write: a
     * refresh that was already running when the user signed out must not put the previous
     * account's tasks back into the cache.
     */
    suspend fun refreshTasks(token: String): Result<List<TaskItem>> {
        val session = SessionGuard.snapshot()
        return try {
            val tasks = Api.tasks(token)
            cacheTasks(tasks, session)
            Result.success(tasks)
        } catch (error: ApiException) {
            Result.failure(error)
        }
    }

    suspend fun refreshAgents(token: String): Result<List<Agent>> {
        val session = SessionGuard.snapshot()
        return try {
            val agents = Api.agents(token)
            cacheAgents(agents, session)
            Result.success(agents)
        } catch (error: ApiException) {
            Result.failure(error)
        }
    }

    suspend fun refreshOffice(token: String): Result<DirectoryOffice> {
        val session = SessionGuard.snapshot()
        return try {
            val office = Api.directory(token)
            if (SessionGuard.stillCurrent(session)) {
                dao.saveOffice(
                    OfficeSnapshotEntity(payload = office.toJson().toString(), fetchedAt = System.currentTimeMillis())
                )
            }
            Result.success(office)
        } catch (error: ApiException) {
            Result.failure(error)
        }
    }

    /** Queues a status change. The version is the one the user was looking at. */
    suspend fun queueStatusChange(task: TaskItem, status: String): Long = dao.enqueue(
        PendingMutationEntity(
            kind = KIND_STATUS,
            entityId = task.id,
            payload = JSONObject().put("status", status).toString(),
            baseVersion = task.version,
            createdAt = System.currentTimeMillis()
        )
    )

    /** Queues an evidence update. */
    suspend fun queueEvidence(task: TaskItem, evidence: List<String>): Long = dao.enqueue(
        PendingMutationEntity(
            kind = KIND_EVIDENCE,
            entityId = task.id,
            payload = JSONObject().put("evidence", evidence).toString(),
            baseVersion = task.version,
            createdAt = System.currentTimeMillis()
        )
    )

    /**
     * Signing out drops the cached copy and the queue with it. Another account can sign
     * in on the same phone, and it must not read the previous account's tasks, nor have
     * the previous account's queued changes replayed as its own.
     */
    suspend fun clearLocalCopy() {
        SessionGuard.invalidate()
        dao.clearTasks()
        dao.clearAgents()
        dao.clearOffice()
        dao.clearMutations()
    }

    suspend fun pendingMutations(): List<PendingMutationEntity> = dao.pending()
    suspend fun deleteMutation(id: Long) = dao.deleteMutation(id)
    suspend fun markFailed(id: Long, error: String) = dao.markFailed(id, error)

    /**
     * A 409 means the row moved on the server. The mutation is not retried and the
     * cache is refreshed, so the user sees the current state instead of an old one.
     */
    suspend fun markConflict(id: Long, error: String) = dao.markConflict(id, error)

    companion object {
        const val KIND_STATUS = "task_status"
        const val KIND_EVIDENCE = "task_evidence"
    }
}

private fun TaskItem.toEntity() = TaskEntity(
    id = id,
    title = title,
    status = status,
    priority = priority,
    departmentId = departmentId,
    assigneeAgentId = assigneeAgentId,
    assignedUserId = null,
    dueAt = dueAt,
    deliverable = deliverable,
    version = version,
    cachedAt = System.currentTimeMillis()
)

private fun Agent.toEntity() = AgentEntity(
    id = id,
    name = name,
    provider = provider,
    role = role,
    status = status,
    departmentId = departmentId,
    departmentName = departmentName,
    cachedAt = System.currentTimeMillis()
)

private fun DirectoryOffice.toJson(): JSONObject = JSONObject()
    .put("rev", rev)
    .put("fetchedAt", fetchedAt ?: JSONObject.NULL)
