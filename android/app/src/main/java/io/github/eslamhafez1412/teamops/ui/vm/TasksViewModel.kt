package io.github.eslamhafez1412.teamops.ui.vm

import android.content.Context
import io.github.eslamhafez1412.teamops.data.Api
import io.github.eslamhafez1412.teamops.data.ApiException
import io.github.eslamhafez1412.teamops.data.local.OfflineRepository
import io.github.eslamhafez1412.teamops.sync.SyncWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/**
 * Phase 3.1 + 3.2: tasks, approvals and the offline queue in one store. Every call the
 * task screens make lives here; a change made with no connection is queued and the
 * screen says so, instead of failing silently.
 */
class TasksViewModel(context: Context, private val tokenProvider: () -> String?) {

    private val appContext = context.applicationContext
    private val offline = OfflineRepository(appContext)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val _state = MutableStateFlow(TasksUiState())
    val state: StateFlow<TasksUiState> = _state.asStateFlow()

    fun load() {
        val token = tokenProvider() ?: return
        if (_state.value.loading) return
        _state.value = _state.value.copy(loading = true, error = null)
        scope.launch {
            try {
                val tasks = Api.tasks(token)
                val approvals = Api.approvals(token)
                val departments = Api.departments(token)
                try {
                    offline.cacheTasks(tasks)
                } catch (error: Throwable) {
                    // the cache is best effort
                }
                _state.value = _state.value.copy(
                    tasks = tasks,
                    approvals = approvals,
                    departments = departments,
                    loading = false,
                    error = null
                )
            } catch (error: ApiException) {
                _state.value = _state.value.copy(loading = false, error = error.arabicMessage)
            } catch (error: Throwable) {
                _state.value = _state.value.copy(loading = false, error = "المهام ما جتش.")
            }
        }
    }

    fun move(taskId: String, status: String) {
        val token = tokenProvider() ?: return
        if (_state.value.busy) return
        _state.value = _state.value.copy(busy = true, error = null, notice = null, actionError = null)
        scope.launch {
            try {
                Api.updateTaskStatus(token, taskId, status)
                _state.value = _state.value.copy(busy = false, notice = "اتحدثت حالة المهمة.")
                load()
            } catch (error: ApiException) {
                if (error.statusCode == 0) {
                    val task = _state.value.tasks.firstOrNull { it.id == taskId }
                    if (task != null) {
                        offline.queueStatusChange(task, status)
                        SyncWorker.schedule(appContext)
                        _state.value = _state.value.copy(
                            busy = false,
                            notice = "مفيش نت. الحالة اتحفظت وهتتبعت أول ما الشبكة ترجع."
                        )
                        return@launch
                    }
                }
                _state.value = _state.value.copy(busy = false, actionError = transitionMessage(error))
            } catch (error: Throwable) {
                _state.value = _state.value.copy(busy = false, actionError = "التحديث ما تمش. جرّب تاني.")
            }
        }
    }

    /** The new-task form: one call, one error slot, one notice. */
    fun addTask(
        title: String,
        departmentId: String,
        agentId: String,
        deliverable: String,
        criteria: List<String>,
        approvalRequired: Boolean,
        onDone: () -> Unit
    ) {
        val token = tokenProvider() ?: return
        if (_state.value.formBusy) return
        _state.value = _state.value.copy(formBusy = true, formError = null)
        scope.launch {
            try {
                val body = JSONObject()
                    .put("title", title)
                    .put("departmentId", departmentId)
                    .put("assigneeAgentId", agentId)
                    .put("deliverable", deliverable)
                    .put("acceptanceCriteria", JSONArray(criteria))
                // The API only counts the literal true.
                if (approvalRequired) body.put("ownerApprovalRequired", true)
                Api.createTask(token, body)
                _state.value = _state.value.copy(formBusy = false, notice = "اتضافت المهمة.")
                load()
                onDone()
            } catch (error: ApiException) {
                _state.value = _state.value.copy(formBusy = false, formError = message(error))
            } catch (error: Throwable) {
                _state.value = _state.value.copy(formBusy = false, formError = "المهمة ما اتضافتش.")
            }
        }
    }

    fun archiveTask(taskId: String) {
        val token = tokenProvider() ?: return
        if (_state.value.formBusy) return
        _state.value = _state.value.copy(formBusy = true, formError = null)
        scope.launch {
            try {
                Api.archiveTask(token, taskId)
                _state.value = _state.value.copy(
                    formBusy = false,
                    tasks = _state.value.tasks.filter { it.id != taskId },
                    notice = "اتأرشفت المهمة وشيلناها من القائمة."
                )
            } catch (error: ApiException) {
                _state.value = _state.value.copy(
                    formBusy = false,
                    formError = when (error.statusCode) {
                        404 -> "أرشفة المهام لسه مش متاحة على السيرفر."
                        405 -> "أرشفة المهام لسه مش متاحة على السيرفر."
                        else -> message(error)
                    }
                )
            } catch (error: Throwable) {
                _state.value = _state.value.copy(formBusy = false, formError = "الأرشفة ما تمتش.")
            }
        }
    }

    fun decide(approvalId: String, approved: Boolean, note: String) {
        val token = tokenProvider() ?: return
        if (_state.value.busy) return
        _state.value = _state.value.copy(busy = true, actionError = null)
        scope.launch {
            try {
                Api.decideApproval(token, approvalId, approved, note)
                _state.value = _state.value.copy(
                    busy = false,
                    notice = if (approved) "اتسجلت الموافقة." else "اتسجل الرفض."
                )
                load()
            } catch (error: ApiException) {
                _state.value = _state.value.copy(busy = false, notice = error.arabicMessage)
            } catch (error: Throwable) {
                _state.value = _state.value.copy(busy = false, notice = "القرار ما اتسجلش.")
            }
        }
    }

    fun setNotice(text: String?) {
        _state.value = _state.value.copy(notice = text)
    }

    /** A refusal the screen worked out itself, before any call was made. */
    fun setActionError(text: String?) {
        _state.value = _state.value.copy(actionError = text)
    }

    fun clearFormError() {
        _state.value = _state.value.copy(formError = null)
    }

    fun reset() {
        _state.value = TasksUiState()
    }

    /** Lets the screenshot test render a known state without a network. */
    fun seed(state: TasksUiState) {
        _state.value = state
    }

    /** The server's own reason for refusing a status change, in Arabic. */
    private fun transitionMessage(error: ApiException): String {
        val server = error.serverMessage
        return when {
            server.contains("not permitted", ignoreCase = true) ->
                "الانتقال ده مش مسموح من الحالة الحالية."
            server.contains("acceptance evidence", ignoreCase = true) ->
                "الإكمال محتاج دليل مقبول ومعيار قبول مسجّل على المهمة."
            server.contains("approval", ignoreCase = true) ->
                "المهمة دي محتاجة موافقة المالك قبل الإكمال."
            server.contains("status is invalid", ignoreCase = true) ->
                "الحالة دي مش معروفة للسيرفر."
            server.contains("VERSION_CONFLICT", ignoreCase = true) || error.statusCode == 409 ->
                "حد تاني عدّل المهمة قبل كده. اعمل تحديث وشوف الحالة الحالية."
            server.isNotBlank() -> server
            else -> error.arabicMessage
        }
    }

    private fun message(error: ApiException): String =
        if (error.serverMessage.isNotBlank()) error.serverMessage else error.arabicMessage
}
