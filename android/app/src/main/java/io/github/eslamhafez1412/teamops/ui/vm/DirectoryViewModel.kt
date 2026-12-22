package io.github.eslamhafez1412.teamops.ui.vm

import android.content.Context
import io.github.eslamhafez1412.teamops.data.Api
import io.github.eslamhafez1412.teamops.data.ApiException
import io.github.eslamhafez1412.teamops.data.local.OfflineRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Phase 3.1 + 3.2: the office mirror, cached locally for when the network is gone.
 * "Refresh from the office" pulls the snapshot first, because the preview only reads
 * the mirror; without the sync the button could never bring a new photo down.
 */
class DirectoryViewModel(context: Context, private val tokenProvider: () -> String?) {

    private val appContext = context.applicationContext
    private val offline = OfflineRepository(appContext)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val _state = MutableStateFlow(DirectoryUiState())
    val state: StateFlow<DirectoryUiState> = _state.asStateFlow()

    fun load(force: Boolean = false) {
        val token = tokenProvider() ?: return
        val current = _state.value
        if (current.loading) return
        if (current.loaded && !force) return
        _state.value = current.copy(loading = true, error = null, forbidden = false)
        scope.launch {
            var syncFailed = false
            if (force) {
                try {
                    Api.directorySync(token)
                } catch (error: ApiException) {
                    syncFailed = true
                    if (error.statusCode == 403) {
                        _state.value = _state.value.copy(
                            loading = false,
                            forbidden = true,
                            error = "بيانات الدليل متاحة للمالك والمنسّق بس."
                        )
                        return@launch
                    }
                } catch (error: Throwable) {
                    syncFailed = true
                }
            }
            try {
                val office = Api.directory(token)
                try {
                    offline.refreshOffice(token)
                } catch (error: Throwable) {
                    // the cache is best effort
                }
                _state.value = DirectoryUiState(
                    office = office,
                    loading = false,
                    loaded = true,
                    error = if (syncFailed) "المزامنة فشلت — جرّب تاني." else null
                )
            } catch (error: ApiException) {
                val message = when (error.statusCode) {
                    403 -> "بيانات الدليل متاحة للمالك والمنسّق بس."
                    404 -> "مسار الدليل لسه مش متاح على السيرفر."
                    else -> error.arabicMessage
                }
                _state.value = _state.value.copy(
                    loading = false,
                    forbidden = error.statusCode == 403,
                    error = message
                )
            } catch (error: Throwable) {
                _state.value = _state.value.copy(loading = false, error = "حصلت مشكلة في تحميل بيانات الدليل.")
            }
        }
    }

    fun reset() {
        _state.value = DirectoryUiState()
    }

    /** Lets the screenshot test render a known state without a network. */
    fun seed(state: DirectoryUiState) {
        _state.value = state
    }
}
