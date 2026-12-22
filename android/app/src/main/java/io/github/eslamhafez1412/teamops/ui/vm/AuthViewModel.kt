package io.github.eslamhafez1412.teamops.ui.vm

import android.content.Context
import io.github.eslamhafez1412.teamops.data.Api
import io.github.eslamhafez1412.teamops.data.ApiException
import io.github.eslamhafez1412.teamops.data.Session
import io.github.eslamhafez1412.teamops.data.TokenStore
import io.github.eslamhafez1412.teamops.data.local.OfflineRepository
import io.github.eslamhafez1412.teamops.sync.SyncWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Phase 3.1: sign-in, sign-out and the password change as one feature store with one
 * immutable state. The screens read `state` instead of AppState's scattered properties.
 */
class AuthViewModel(context: Context) {

    private val appContext = context.applicationContext
    private val store = TokenStore(appContext)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val _state = MutableStateFlow(AuthUiState())
    val state: StateFlow<AuthUiState> = _state.asStateFlow()

    val token: String? get() = store.token

    fun restore() {
        val saved = store.token
        if (!saved.isNullOrBlank()) {
            Api.refreshToken = store.refreshToken
            Api.onSessionRotated = { access, refresh ->
                try {
                    store.token = access
                    store.refreshToken = refresh
                } catch (error: Throwable) {
                    // the in-memory session keeps working
                }
            }
            _state.value = _state.value.copy(signedIn = true, busy = true)
            scope.launch {
                try {
                    _state.value = _state.value.copy(member = Api.me(saved), busy = false, error = null)
                } catch (error: ApiException) {
                    if (error.statusCode == 401) expire("الجلسة انتهت. سجّل الدخول تاني.")
                    else _state.value = _state.value.copy(busy = false, error = error.arabicMessage)
                } catch (error: Throwable) {
                    _state.value = _state.value.copy(signedIn = false, busy = false)
                }
            }
        }
    }

    /** Re-reads the signed-in member without touching the tokens. */
    fun refreshMember() {
        val saved = store.token ?: return
        scope.launch {
            try {
                _state.value = _state.value.copy(member = Api.me(saved))
            } catch (error: ApiException) {
                if (error.statusCode == 401) expire("الجلسة انتهت. سجّل الدخول تاني.")
                else _state.value = _state.value.copy(error = error.arabicMessage)
            } catch (error: Throwable) {
                // the screens keep the member they already have
            }
        }
    }

    fun signIn(email: String, password: String, onSignedIn: (Session) -> Unit = {}) {
        if (_state.value.busy) return
        _state.value = _state.value.copy(busy = true, error = null)
        scope.launch {
            try {
                val session = Api.login(email.trim(), password)
                store.token = session.token
                store.refreshToken = session.refreshToken
                store.expiresAt = session.expiresAt
                Api.refreshToken = session.refreshToken
                _state.value = AuthUiState(member = session.member, signedIn = true, busy = false)
                onSignedIn(session)
            } catch (error: ApiException) {
                _state.value = _state.value.copy(busy = false, error = error.arabicMessage)
            } catch (error: Throwable) {
                _state.value = _state.value.copy(busy = false, error = "الدخول ما تمش. حاول تاني.")
            }
        }
    }

    fun signOut() {
        val refresh = try {
            store.refreshToken
        } catch (error: Throwable) {
            null
        }
        scope.launch { Api.logout(refresh) }
        Api.refreshToken = null
        try {
            store.clearSession()
        } catch (error: Throwable) {
            // ignore
        }
        // Signing out also drops the cached copy and the pending queue: another account
        // may sign in on this phone, and a queued change must not be replayed as theirs.
        try {
            SyncWorker.cancel(appContext)
        } catch (error: Throwable) {
            // the queue is cleared below regardless
        }
        scope.launch(Dispatchers.IO) {
            try {
                OfflineRepository(appContext).clearLocalCopy()
            } catch (error: Throwable) {
                // the session is already gone; a cache that survives is still not a session
            }
        }
        _state.value = AuthUiState()
    }

    /**
     * Changing the password retires every existing token, including the one on this
     * phone, so the new token from the response has to be stored immediately.
     */
    fun changePassword(currentPassword: String, newPassword: String, confirmPassword: String) {
        val current = store.token ?: return
        _state.value = _state.value.copy(formError = null)
        if (newPassword.length < 10) {
            _state.value = _state.value.copy(formError = "كلمة السر الجديدة لازم تكون 10 حروف على الأقل.")
            return
        }
        if (!newPassword.any { it.isLetter() }) {
            _state.value = _state.value.copy(formError = "كلمة السر الجديدة لازم فيها حرف واحد على الأقل.")
            return
        }
        if (!newPassword.any { it.isDigit() }) {
            _state.value = _state.value.copy(formError = "كلمة السر الجديدة لازم فيها رقم واحد على الأقل.")
            return
        }
        if (newPassword != confirmPassword) {
            _state.value = _state.value.copy(formError = "التأكيد مش مطابق لكلمة السر الجديدة.")
            return
        }
        if (newPassword == currentPassword) {
            _state.value = _state.value.copy(formError = "كلمة السر الجديدة لازم تختلف عن الحالية.")
            return
        }
        if (_state.value.formBusy) return
        _state.value = _state.value.copy(formBusy = true, formError = null)
        scope.launch {
            try {
                val session = Api.changePassword(current, currentPassword, newPassword)
                if (session.token.isBlank()) {
                    _state.value = _state.value.copy(
                        formBusy = false,
                        formError = "السيرفر قبل التغيير بس مرجّعش توكن جديد. سجّل الدخول تاني."
                    )
                } else {
                    try {
                        store.token = session.token
                        store.refreshToken = session.refreshToken
                        Api.refreshToken = session.refreshToken
                        store.expiresAt = session.expiresAt
                    } catch (error: Throwable) {
                        // even if the store fails, the session in memory keeps working
                    }
                    _state.value = _state.value.copy(
                        formBusy = false,
                        notice = "اتغيرت كلمة السر. كل الجلسات القديمة اتقفلت، وانت داخل بالجلسة الجديدة."
                    )
                }
            } catch (error: ApiException) {
                _state.value = _state.value.copy(formBusy = false, formError = message(error))
            } catch (error: Throwable) {
                _state.value = _state.value.copy(formBusy = false, formError = "تغيير كلمة السر ما تمش.")
            }
        }
    }

    fun clearFormError() {
        _state.value = _state.value.copy(formError = null)
    }

    fun setNotice(text: String?) {
        _state.value = _state.value.copy(notice = text)
    }

    /** The session is gone: drop the tokens and the member, and say why once. */
    private fun expire(message: String) {
        try {
            store.clearSession()
        } catch (error: Throwable) {
            // ignore
        }
        Api.refreshToken = null
        _state.value = AuthUiState(error = message)
    }

    private fun message(error: ApiException): String =
        if (error.serverMessage.isNotBlank()) error.serverMessage else error.arabicMessage
}
