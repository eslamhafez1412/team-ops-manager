package io.github.eslamhafez1412.teamops.ui.vm

import android.content.Context
import io.github.eslamhafez1412.teamops.data.Api
import io.github.eslamhafez1412.teamops.data.ApiException
import io.github.eslamhafez1412.teamops.data.Member
import io.github.eslamhafez1412.teamops.data.local.OfflineRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Phase 3.1: agents, departments and the people list as one immutable state, with the
 * department / agent / member forms and the role changes living here instead of in the
 * screens or in AppState.
 */
class AgentsViewModel(context: Context, private val tokenProvider: () -> String?) {

    private val appContext = context.applicationContext
    private val offline = OfflineRepository(appContext)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val _state = MutableStateFlow(AgentsUiState())
    val state: StateFlow<AgentsUiState> = _state.asStateFlow()

    fun load() {
        val token = tokenProvider() ?: return
        if (_state.value.loading) return
        _state.value = _state.value.copy(loading = true, error = null)
        scope.launch {
            try {
                val agents = Api.agents(token)
                val departments = Api.departments(token)
                try {
                    offline.cacheAgents(agents)
                } catch (error: Throwable) {
                    // best effort
                }
                _state.value = _state.value.copy(
                    agents = agents,
                    departments = departments,
                    loading = false,
                    error = null
                )
            } catch (error: ApiException) {
                _state.value = _state.value.copy(loading = false, error = error.arabicMessage)
            } catch (error: Throwable) {
                _state.value = _state.value.copy(loading = false, error = "الوكلاء ما جتوش.")
            }
        }
    }

    fun addDepartment(nameAr: String, description: String?, onDone: () -> Unit) {
        val token = tokenProvider() ?: return
        if (_state.value.formBusy) return
        _state.value = _state.value.copy(formBusy = true, formError = null)
        scope.launch {
            try {
                Api.createDepartment(token, nameAr, description)
                _state.value = _state.value.copy(formBusy = false, notice = "اتضاف القسم.")
                load()
                onDone()
            } catch (error: ApiException) {
                _state.value = _state.value.copy(formBusy = false, formError = message(error))
            } catch (error: Throwable) {
                _state.value = _state.value.copy(formBusy = false, formError = "القسم ما اتضافش.")
            }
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
        val token = tokenProvider() ?: return
        if (_state.value.formBusy) return
        _state.value = _state.value.copy(formBusy = true, formError = null)
        scope.launch {
            try {
                Api.createAgent(token, slug.ifBlank { null }, name, provider, role, departmentId)
                _state.value = _state.value.copy(formBusy = false, notice = "اتضاف الوكيل.")
                load()
                onDone()
            } catch (error: ApiException) {
                _state.value = _state.value.copy(formBusy = false, formError = message(error))
            } catch (error: Throwable) {
                _state.value = _state.value.copy(formBusy = false, formError = "الوكيل ما اتضافش.")
            }
        }
    }

    fun addMember(
        displayName: String,
        email: String,
        role: String,
        password: String,
        onDone: () -> Unit
    ) {
        val token = tokenProvider() ?: return
        if (_state.value.formBusy) return
        _state.value = _state.value.copy(formBusy = true, formError = null)
        scope.launch {
            try {
                Api.createMember(token, displayName, email, role, password)
                _state.value = _state.value.copy(formBusy = false, notice = "اتضاف العضو.")
                loadUsers(force = true)
                onDone()
            } catch (error: ApiException) {
                _state.value = _state.value.copy(
                    formBusy = false,
                    formError = when (error.statusCode) {
                        404 -> "إضافة الأعضاء لسه مش متاحة على السيرفر (الـroute لسه ما اتنشرش)."
                        405 -> "إضافة الأعضاء لسه مش متاحة على السيرفر."
                        else -> message(error)
                    }
                )
            } catch (error: Throwable) {
                _state.value = _state.value.copy(formBusy = false, formError = "العضو ما اتضافش.")
            }
        }
    }

    fun loadUsers(force: Boolean = false) {
        val token = tokenProvider() ?: return
        val current = _state.value
        if (current.usersLoading) return
        if (current.usersLoaded && !force) return
        _state.value = current.copy(usersLoading = true, usersError = null, usersForbidden = false)
        scope.launch {
            try {
                val users = Api.users(token)
                _state.value = _state.value.copy(users = users, usersLoaded = true, usersLoading = false)
            } catch (error: ApiException) {
                _state.value = _state.value.copy(
                    usersLoading = false,
                    usersForbidden = error.statusCode == 403,
                    usersError = when (error.statusCode) {
                        403 -> "الحساب ده مش مسموح له يشوف قائمة الأعضاء. القائمة للمالك والمنسّق بس."
                        404 -> "قائمة الأعضاء لسه مش متاحة على السيرفر (الـendpoint لسه ما اتنشرش)."
                        else -> error.arabicMessage
                    }
                )
            } catch (error: Throwable) {
                _state.value = _state.value.copy(
                    usersLoading = false,
                    usersError = "حصلت مشكلة في تحميل الأعضاء."
                )
            }
        }
    }

    fun setUserRole(member: Member, role: String) {
        val token = tokenProvider() ?: return
        if (_state.value.formBusy) return
        _state.value = _state.value.copy(formBusy = true, formError = null)
        scope.launch {
            try {
                val updated = Api.updateUser(token, member.id, role, null)
                _state.value = _state.value.copy(
                    formBusy = false,
                    users = _state.value.users.map { if (it.id == member.id) updated else it },
                    notice = "اتغيّرت صلاحية " + member.displayName + "."
                )
            } catch (error: ApiException) {
                _state.value = _state.value.copy(formBusy = false, formError = message(error))
            } catch (error: Throwable) {
                _state.value = _state.value.copy(formBusy = false, formError = "الصلاحية ما اتغيرتش.")
            }
        }
    }

    fun setUserActive(member: Member, active: Boolean) {
        val token = tokenProvider() ?: return
        if (_state.value.formBusy) return
        _state.value = _state.value.copy(formBusy = true, formError = null)
        scope.launch {
            try {
                val updated = Api.updateUser(token, member.id, null, active)
                _state.value = _state.value.copy(
                    formBusy = false,
                    users = _state.value.users.map { if (it.id == member.id) updated else it },
                    notice = if (active) "اتفعّل " + member.displayName + "." else "اتوقّف " + member.displayName + "."
                )
            } catch (error: ApiException) {
                _state.value = _state.value.copy(formBusy = false, formError = message(error))
            } catch (error: Throwable) {
                _state.value = _state.value.copy(formBusy = false, formError = "التغيير ما تمش.")
            }
        }
    }

    fun deleteUser(member: Member) {
        val token = tokenProvider() ?: return
        if (_state.value.formBusy) return
        _state.value = _state.value.copy(formBusy = true, formError = null)
        scope.launch {
            try {
                Api.deleteUser(token, member.id)
                _state.value = _state.value.copy(
                    formBusy = false,
                    users = _state.value.users.filter { it.id != member.id },
                    notice = "اتحذف حساب " + member.displayName + ". الاسم بقى «حساب محذوف» في السجل."
                )
            } catch (error: ApiException) {
                _state.value = _state.value.copy(formBusy = false, formError = message(error))
            } catch (error: Throwable) {
                _state.value = _state.value.copy(formBusy = false, formError = "الحذف ما تمش.")
            }
        }
    }

    fun setNotice(text: String?) {
        _state.value = _state.value.copy(notice = text)
    }

    fun clearFormError() {
        _state.value = _state.value.copy(formError = null)
    }

    fun reset() {
        _state.value = AgentsUiState()
    }

    /** Lets the screenshot test render a known state without a network. */
    fun seed(state: AgentsUiState) {
        _state.value = state
    }

    private fun message(error: ApiException): String =
        if (error.serverMessage.isNotBlank()) error.serverMessage else error.arabicMessage
}
