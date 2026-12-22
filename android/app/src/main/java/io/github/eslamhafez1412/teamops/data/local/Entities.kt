package io.github.eslamhafez1412.teamops.data.local

import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * Phase 3.2: the local copy of what the server holds. Every row keeps the server's
 * `version`, so a change made offline can be sent with the version it was based on
 * and the server can refuse it with 409 instead of overwriting someone else.
 */
@Entity(tableName = "tasks")
data class TaskEntity(
    @PrimaryKey val id: String,
    val title: String,
    val status: String,
    val priority: String,
    val departmentId: String,
    val assigneeAgentId: String,
    val assignedUserId: String?,
    val dueAt: String?,
    val deliverable: String,
    val version: Int,
    val cachedAt: Long
)

@Entity(tableName = "agents")
data class AgentEntity(
    @PrimaryKey val id: String,
    val name: String,
    val provider: String,
    val role: String,
    val status: String,
    val departmentId: String,
    val departmentName: String,
    val cachedAt: Long
)

@Entity(tableName = "office_snapshot")
data class OfficeSnapshotEntity(
    @PrimaryKey val id: String = "office",
    val payload: String,
    val fetchedAt: Long
)

/**
 * A change made while offline. It is applied on the server by SyncWorker, in the
 * order it was made, with the version the user was looking at.
 */
@Entity(tableName = "pending_mutations")
data class PendingMutationEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val kind: String,
    val entityId: String,
    val payload: String,
    val baseVersion: Int,
    val createdAt: Long,
    val attempts: Int = 0,
    val lastError: String? = null,
    val conflict: Boolean = false
)
