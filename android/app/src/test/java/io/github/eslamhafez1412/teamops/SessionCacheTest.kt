package io.github.eslamhafez1412.teamops

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import io.github.eslamhafez1412.teamops.data.TaskItem
import io.github.eslamhafez1412.teamops.data.local.ManagerDatabase
import io.github.eslamhafez1412.teamops.data.local.OfflineRepository
import io.github.eslamhafez1412.teamops.data.local.SessionGuard
import io.github.eslamhafez1412.teamops.data.local.TaskEntity
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Issue #2: a refresh that was already running when the user signed out must not write its
 * result back into the cache the sign-out just cleared. The guard is the session generation:
 * the request captures it when it starts, and the cache checks it again before writing.
 *
 * Unlike the guard-only test in GuardsTest, these tests go through the repository and a real
 * Room database, so deleting the `stillCurrent` check in `cacheTasks` fails them.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class SessionCacheTest {

    private val context: Context get() = ApplicationProvider.getApplicationContext()

    private fun task(id: String, title: String) = TaskItem(
        id = id,
        title = title,
        description = null,
        departmentId = "ops",
        departmentName = "التشغيل",
        assigneeAgentId = "writer",
        assigneeAgentName = "Writer",
        assigneeAgentStatus = "PLANNED",
        assignedUserName = null,
        status = "NEW",
        priority = "NORMAL",
        dueAt = null,
        deliverable = "A deliverable",
        acceptanceCriteria = listOf("A criterion"),
        evidence = emptyList(),
        ownerApprovalRequired = false,
        createdAt = "2026-12-23T00:00:00.000Z",
        updatedAt = "2026-12-23T00:00:00.000Z"
    )

    private fun cachedTask(id: String, title: String) = TaskEntity(
        id = id,
        title = title,
        status = "NEW",
        priority = "NORMAL",
        departmentId = "ops",
        assigneeAgentId = "writer",
        assignedUserId = null,
        dueAt = null,
        deliverable = "A deliverable",
        version = 1,
        cachedAt = 0
    )

    @Test
    fun aRefreshThatStartedBeforeSignOutDoesNotWriteTheCacheBack() = runBlocking {
        val dao = ManagerDatabase.get(context).dao()
        val repository = OfflineRepository(context)
        dao.clearTasks()

        // The account that is signed in has its tasks cached.
        dao.upsertTasks(listOf(cachedTask("task-old", "Previous account's task")))

        // A refresh starts while that account is still signed in...
        val session = SessionGuard.snapshot()
        // ...and the user signs out before the response arrives.
        repository.clearLocalCopy()
        assertEquals(null, dao.task("task-old"))

        // The response finally arrives and is handed to the cache.
        repository.cacheTasks(listOf(task("task-new", "Late result from the old session")), session)

        // Nothing from the finished session may come back.
        assertEquals(null, dao.task("task-new"))
    }

    @Test
    fun aRefreshFromTheCurrentSessionStillWritesTheCache() = runBlocking {
        val dao = ManagerDatabase.get(context).dao()
        val repository = OfflineRepository(context)
        dao.clearTasks()

        repository.cacheTasks(listOf(task("task-live", "Current session result")), SessionGuard.snapshot())

        assertEquals("Current session result", dao.task("task-live")?.title)
    }
}
