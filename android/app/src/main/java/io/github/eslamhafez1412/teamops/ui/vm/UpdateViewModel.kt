package io.github.eslamhafez1412.teamops.ui.vm

import android.content.Context
import io.github.eslamhafez1412.teamops.BuildConfig
import io.github.eslamhafez1412.teamops.update.Updater
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

/**
 * Phase 3.1: the in-app update check and download as a store. A newer build is reported,
 * never downloaded behind the user's back: the download is a separate, visible action
 * with progress. Updater stays the low-level HTTP client; this class owns the state.
 */
class UpdateViewModel(context: Context) {

    private val appContext = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val _state = MutableStateFlow(UpdateUiState())
    val state: StateFlow<UpdateUiState> = _state.asStateFlow()

    private var apkUrl: String? = null
    private var apkSha256: String? = null
    private var lastCheckAt = 0L

    fun check(manual: Boolean) {
        if (_state.value.busy) return
        val now = System.currentTimeMillis()
        if (!manual && now - lastCheckAt < MIN_CHECK_GAP_MS) return
        lastCheckAt = now
        _state.value = _state.value.copy(busy = true)
        if (manual) _state.value = _state.value.copy(status = "بيتم الفحص…")
        scope.launch {
            try {
                val diagnostic = Updater.diagnose(appContext)
                when (val outcome = Updater.check(appContext)) {
                    Updater.Outcome.UpToDate -> {
                        apkUrl = null
                        apkSha256 = null
                        _state.value = _state.value.copy(
                            diagnostic = diagnostic,
                            version = null,
                            status = if (manual) "أنت على آخر نسخة (" + BuildConfig.VERSION_NAME + ")." else null
                        )
                    }

                    Updater.Outcome.Failed -> {
                        _state.value = _state.value.copy(
                            diagnostic = diagnostic,
                            status = if (manual) "مقدرتش أوصل لسيرفر التحديث. جرّب تاني." else null
                        )
                    }

                    is Updater.Outcome.Available -> {
                        apkUrl = outcome.apkUrl
                        apkSha256 = outcome.sha256
                        _state.value = _state.value.copy(
                            diagnostic = diagnostic,
                            version = outcome.versionName,
                            status = "فيه نسخة جديدة " + outcome.versionName + " (انت على " +
                                BuildConfig.VERSION_NAME + ")."
                        )
                    }
                }
            } catch (error: Throwable) {
                _state.value = _state.value.copy(
                    status = if (manual) "حصلت مشكلة في فحص التحديث." else null
                )
            } finally {
                _state.value = _state.value.copy(busy = false)
            }
        }
    }

    fun download() {
        val url = apkUrl ?: return
        val sha256 = apkSha256 ?: return
        if (_state.value.busy) return
        _state.value = _state.value.copy(busy = true, progress = 0, status = "بيتم التنزيل… 0%")
        scope.launch {
            try {
                val result = withTimeout(240_000L) {
                    Updater.download(appContext, url, sha256) { percent ->
                        _state.value = _state.value.copy(progress = percent, status = "بيتم التنزيل… " + percent + "%")
                    }
                }
                when (result) {
                    is Updater.DownloadResult.Done -> {
                        _state.value = _state.value.copy(status = "خلص التنزيل. جاري فتح شاشة التثبيت…")
                        if (!Updater.canInstall(appContext)) {
                            _state.value = _state.value.copy(
                                status = "الملف نزل، بس محتاج تسمح للتطبيق إنه يثبّت تطبيقات: " +
                                    "افتح الإعدادات وفعّل «تثبيت تطبيقات غير معروفة» لـTeam Ops، وبعدها دوس تاني."
                            )
                            try {
                                appContext.startActivity(Updater.settingsIntent(appContext))
                            } catch (error: Throwable) {
                                // the message above already says what to do
                            }
                        } else {
                            try {
                                appContext.startActivity(Updater.installIntent(appContext, result.file))
                            } catch (error: Throwable) {
                                _state.value = _state.value.copy(
                                    status = "الملف نزل بس شاشة التثبيت مفتحتش (" +
                                        error.javaClass.simpleName + "). جرّب تاني."
                                )
                            }
                        }
                    }

                    is Updater.DownloadResult.Failed -> {
                        _state.value = _state.value.copy(status = "التنزيل فشل: " + result.reason + " جرّب تاني.")
                    }
                }
            } catch (error: Throwable) {
                _state.value = _state.value.copy(
                    status = "التنزيل وقف بعد 4 دقايق من غير ما يخلص. جرّب تاني أو نزّل الـAPK من اللينك."
                )
            } finally {
                _state.value = _state.value.copy(busy = false, progress = null)
            }
        }
    }

    fun reset() {
        apkUrl = null
        _state.value = UpdateUiState()
    }

    private companion object {
        const val MIN_CHECK_GAP_MS = 30_000L
    }
}
