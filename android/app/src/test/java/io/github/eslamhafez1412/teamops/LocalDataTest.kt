package io.github.eslamhafez1412.teamops

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import io.github.eslamhafez1412.teamops.data.local.ManagerDatabase
import io.github.eslamhafez1412.teamops.data.local.OfflineRepository
import io.github.eslamhafez1412.teamops.data.local.PendingMutationEntity
import io.github.eslamhafez1412.teamops.data.local.TaskEntity
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Signing out must leave nothing of the previous account on the phone: the cached
 * copy and the queue of changes made offline both go. Otherwise the next person to
 * sign in reads the previous account's tasks, and the previous account's queued
 * changes are replayed as theirs.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class LocalDataTest {

    private val context: Context get() = ApplicationProvider.getApplicationContext()

    @Test
    fun signingOutClearsTheCacheAndTheQueue() = runBlocking {
        val dao = ManagerDatabase.get(context).dao()
        val repository = OfflineRepository(context)

        dao.upsertTasks(
            listOf(
                TaskEntity(
                    id = "task-1",
                    title = "Cached task",
                    status = "NEW",
                    priority = "NORMAL",
                    departmentId = "ops",
                    assigneeAgentId = "writer",
                    assignedUserId = null,
                    dueAt = null,
                    deliverable = "A deliverable",
                    version = 3,
                    cachedAt = 0
                )
            )
        )
        dao.enqueue(
            PendingMutationEntity(
                kind = OfflineRepository.KIND_STATUS,
                entityId = "task-1",
                payload = "{\"status\":\"IN_PROGRESS\"}",
                baseVersion = 3,
                createdAt = 0
            )
        )

        assertEquals(1, repository.pendingMutations().size)

        repository.clearLocalCopy()

        assertEquals("the queue must be empty after sign-out", 0, repository.pendingMutations().size)
        assertEquals("the cached tasks must be gone after sign-out", null, dao.task("task-1"))
    }
}
