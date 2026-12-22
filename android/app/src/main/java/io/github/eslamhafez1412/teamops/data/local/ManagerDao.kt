package io.github.eslamhafez1412.teamops.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

/** Phase 3.2: the only place the app reads or writes its local copy. */
@Dao
interface ManagerDao {

    @Query("SELECT * FROM tasks ORDER BY status, priority DESC, title")
    fun observeTasks(): Flow<List<TaskEntity>>

    @Query("SELECT * FROM tasks WHERE id = :id")
    suspend fun task(id: String): TaskEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertTasks(tasks: List<TaskEntity>)

    @Query("DELETE FROM tasks")
    suspend fun clearTasks()

    @Query("DELETE FROM office_snapshot")
    suspend fun clearOffice()

    @Query("DELETE FROM pending_mutations")
    suspend fun clearMutations()

    @Query("SELECT * FROM agents ORDER BY name")
    fun observeAgents(): Flow<List<AgentEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAgents(agents: List<AgentEntity>)

    @Query("DELETE FROM agents")
    suspend fun clearAgents()

    @Query("SELECT * FROM office_snapshot WHERE id = 'office'")
    fun observeOffice(): Flow<OfficeSnapshotEntity?>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun saveOffice(snapshot: OfficeSnapshotEntity)

    @Insert
    suspend fun enqueue(mutation: PendingMutationEntity): Long

    @Query("SELECT * FROM pending_mutations WHERE conflict = 0 ORDER BY createdAt ASC")
    suspend fun pending(): List<PendingMutationEntity>

    @Query("SELECT * FROM pending_mutations ORDER BY createdAt ASC")
    fun observePending(): Flow<List<PendingMutationEntity>>

    @Query("DELETE FROM pending_mutations WHERE id = :id")
    suspend fun deleteMutation(id: Long)

    @Query("UPDATE pending_mutations SET attempts = attempts + 1, lastError = :error WHERE id = :id")
    suspend fun markFailed(id: Long, error: String)

    @Query("UPDATE pending_mutations SET conflict = 1, lastError = :error WHERE id = :id")
    suspend fun markConflict(id: Long, error: String)
}
