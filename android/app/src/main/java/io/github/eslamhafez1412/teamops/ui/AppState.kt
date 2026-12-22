package io.github.eslamhafez1412.teamops.ui

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.github.eslamhafez1412.teamops.data.Member
import io.github.eslamhafez1412.teamops.data.TokenStore
import io.github.eslamhafez1412.teamops.sync.SyncWorker
import io.github.eslamhafez1412.teamops.ui.vm.AgentsViewModel
import io.github.eslamhafez1412.teamops.ui.vm.AuditViewModel
import io.github.eslamhafez1412.teamops.ui.vm.AuthViewModel
import io.github.eslamhafez1412.teamops.ui.vm.DirectoryViewModel
import io.github.eslamhafez1412.teamops.ui.vm.TasksViewModel
import io.github.eslamhafez1412.teamops.ui.vm.UpdateViewModel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch

sealed interface Route {
    data object Login : Route
    data object Overview : Route
    data object Tasks : Route
    data class TaskDetail(val taskId: String) : Route
    data object Directory : Route
    data object Agents : Route
    data object Departments : Route
    data object Audit : Route
    data object About : Route
}

/**
 * Phase 3.1: AppState is now only the composition root. It owns the route and the theme,
 * builds the feature stores once, and forwards the calls the screens make. The state
 * itself lives in the stores: a screen reads it from `tasksVm.state`, `agentsVm.state`,
 * `auditVm.state`, `directoryVm.state` and `authVm.state` with collectAsState().
 */
class AppState(context: Context) {

    private val appContext = context.applicationContext
    private val storeHolder = lazy { TokenStore(appContext) }
    private val store: TokenStore get() = storeHolder.value

    val authVm = AuthViewModel(appContext)
    val tasksVm = TasksViewModel(appContext) { token }
    val agentsVm = AgentsViewModel(appContext) { token }
    val auditVm = AuditViewModel { token }
    val directoryVm = DirectoryViewModel(appContext) { token }
    val updateVm = UpdateViewModel(appContext)

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    var theme by mutableStateOf(ThemeId.OBSIDIAN)
        private set

    var route by mutableStateOf<Route>(Route.Login)

    private val token: String?
        get() = try {
            store.token
        } catch (error: Throwable) {
            null
        }

    init {
        // Nothing on the launch path may throw: a failure here leaves the app on the
        // sign-in screen instead of closing it.
        try {
            Avatars.init(appContext)
            theme = ThemeId.fromKey(store.theme)
            followAuth()
            authVm.restore()
            if (token != null) {
                // Anything queued while offline is replayed as soon as there is a network.
                SyncWorker.schedule(appContext)
                loadAll()
            }
        } catch (error: Throwable) {
            route = Route.Login
        }
    }

    /** The route follows the session: in on a sign-in, out on a sign-out or an expiry. */
    private fun followAuth() {
        scope.launch {
            var wasSignedIn = false
            authVm.state.collect { auth ->
                if (auth.signedIn) {
                    if (route == Route.Login) route = Route.Overview
                    wasSignedIn = true
                } else if (wasSignedIn) {
                    route = Route.Login
                    wasSignedIn = false
                }
            }
        }
    }

    fun chooseTheme(id: ThemeId) {
        theme = id
        try {
            store.theme = id.key
        } catch (error: Throwable) {
            // a theme that cannot be persisted is not worth failing over
        }
    }

    /** The one banner the shell shows; the stores each publish their own notice. */
    fun showNotice(text: String?) {
        if (text == null) {
            tasksVm.setNotice(null)
            agentsVm.setNotice(null)
            authVm.setNotice(null)
        } else {
            tasksVm.setNotice(text)
        }
    }

    fun signIn(email: String, password: String) {
        authVm.signIn(email, password) { refresh() }
    }

    fun signOut() {
        authVm.signOut()
        tasksVm.reset()
        agentsVm.reset()
        auditVm.reset()
        directoryVm.reset()
        updateVm.reset()
        route = Route.Login
    }

    /** Re-reads the member and every list the signed-in screens show. */
    fun refresh() {
        if (token == null) {
            route = Route.Login
            return
        }
        authVm.refreshMember()
        loadAll()
    }

    private fun loadAll() {
        tasksVm.load()
        agentsVm.load()
        directoryVm.load()
    }

    fun changePassword(currentPassword: String, newPassword: String, confirmPassword: String) {
        authVm.changePassword(currentPassword, newPassword, confirmPassword)
    }

    /** The form error is per store; clearing means clearing whichever one was showing. */
    fun clearFormError() {
        authVm.clearFormError()
        tasksVm.clearFormError()
        agentsVm.clearFormError()
    }

    fun addTask(
        title: String,
        departmentId: String,
        agentId: String,
        deliverable: String,
        criteria: List<String>,
        approvalRequired: Boolean,
        onDone: () -> Unit
    ) {
        tasksVm.addTask(title, departmentId, agentId, deliverable, criteria, approvalRequired, onDone)
    }

    fun archiveTask(taskId: String) {
        tasksVm.archiveTask(taskId)
    }

    fun addDepartment(nameAr: String, description: String?, onDone: () -> Unit) {
        // A new department also shows up in the task lists, so both stores reload.
        agentsVm.addDepartment(nameAr, description) {
            tasksVm.load()
            onDone()
        }
    }

    fun addAgent(
        slug: String,
        name: String,
        provider: String,
        role: String,
        departmentId: String,
        onDone: () -> Unit
    ) {
        agentsVm.addAgent(slug, name, provider, role, departmentId) {
            tasksVm.load()
            onDone()
        }
    }

    fun addMember(
        displayName: String,
        email: String,
        role: String,
        password: String,
        onDone: () -> Unit
    ) {
        agentsVm.addMember(displayName, email, role, password, onDone)
    }

    fun decide(approvalId: String, approved: Boolean, note: String) {
        tasksVm.decide(approvalId, approved, note)
    }

    fun moveTask(taskId: String, status: String) {
        // Phase 3.1 + 3.2: TasksViewModel owns the call, the offline queue and the
        // refusal message; the screen keeps reading the store's actionError.
        tasksVm.move(taskId, status)
    }

    fun loadUsers(force: Boolean = false) {
        agentsVm.loadUsers(force)
    }

    fun setUserRole(member: Member, role: String) {
        agentsVm.setUserRole(member, role)
    }

    fun setUserActive(member: Member, active: Boolean) {
        agentsVm.setUserActive(member, active)
    }

    fun deleteUser(member: Member) {
        agentsVm.deleteUser(member)
    }

    /** The office mirror is read-only and only the owner or the coordinator may read it. */
    fun loadDirectory(force: Boolean = false) {
        directoryVm.load(force)
    }

    fun loadAudit(force: Boolean = false) {
        if (!force && auditVm.state.value.loaded) return
        auditVm.load()
    }

    fun checkForUpdate(manual: Boolean) {
        updateVm.check(manual)
    }

    fun downloadUpdate() {
        updateVm.download()
    }

    fun open(id: String) {
        route = when (id) {
            "office" -> Route.Overview
            "tasks" -> Route.Tasks
            "directory" -> Route.Directory
            "agents" -> Route.Agents
            "departments" -> Route.Departments
            "audit" -> Route.Audit
            else -> Route.Overview
        }
    }

    fun tabId(): String = when (route) {
        Route.Tasks, is Route.TaskDetail -> "tasks"
        Route.Directory -> "directory"
        Route.Agents -> "agents"
        Route.Departments -> "departments"
        Route.Audit -> "audit"
        else -> "office"
    }
}
