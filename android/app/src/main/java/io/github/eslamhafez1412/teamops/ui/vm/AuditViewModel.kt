package io.github.eslamhafez1412.teamops.ui.vm

import io.github.eslamhafez1412.teamops.data.Api
import io.github.eslamhafez1412.teamops.data.ApiException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** Phase 3.1: the audit log as immutable state, with "not allowed" as a state not an error. */
class AuditViewModel(private val tokenProvider: () -> String?) {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val _state = MutableStateFlow(AuditUiState())
    val state: StateFlow<AuditUiState> = _state.asStateFlow()

    fun load(limit: Int = 100) {
        val token = tokenProvider() ?: return
        if (_state.value.loading) return
        _state.value = _state.value.copy(loading = true, error = null)
        scope.launch {
            try {
                val events = Api.audit(token, limit)
                _state.value = AuditUiState(events = events, loading = false, loaded = true)
            } catch (error: ApiException) {
                _state.value = _state.value.copy(
                    loading = false,
                    forbidden = error.statusCode == 403,
                    error = if (error.statusCode == 403) null else error.arabicMessage
                )
            } catch (error: Throwable) {
                _state.value = _state.value.copy(loading = false, error = "السجل ما جاش.")
            }
        }
    }

    fun reset() {
        _state.value = AuditUiState()
    }

    /** Lets the screenshot test render a known state without a network. */
    fun seed(state: AuditUiState) {
        _state.value = state
    }
}
