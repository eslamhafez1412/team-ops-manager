package io.github.eslamhafez1412.teamops.update

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import io.github.eslamhafez1412.teamops.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.security.MessageDigest
import java.net.URL

/**
 * Update check driven by a manifest URL baked into the build. When the manifest is not
 * configured the check does nothing at all, so the app never invents an update.
 *
 * Manifest shape:
 * {"versionCode": 4, "versionName": "0.4.0", "apkUrl": "https://…/app.apk", "sha256": "…"}
 *
 * The hash is required. A download that does not match it is deleted and never offered
 * to the installer: an update is the one file that runs with the app's own signature.
 */
object Updater {

    data class Diagnostic(
        val manifestUrl: String,
        val httpStatus: Int,
        val parsedVersionCode: Int,
        val parsedVersionName: String,
        val runningVersionCode: Int,
        val runningVersionName: String,
        val note: String
    )

    /** Runs the same request the real check makes and reports every step of it. */
    suspend fun diagnose(context: Context): Diagnostic = withContext(Dispatchers.IO) {
        val manifestUrl = BuildConfig.UPDATE_MANIFEST_URL
        var status = 0
        var code = 0
        var name = ""
        var note = ""
        try {
            val connection = (URL(manifestUrl).openConnection() as HttpURLConnection)
            connection.connectTimeout = 10_000
            connection.readTimeout = 10_000
            connection.useCaches = false
            connection.setRequestProperty("Cache-Control", "no-cache, no-store")
            connection.setRequestProperty("Pragma", "no-cache")
            connection.setRequestProperty("Accept", "application/json")
            status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val body = stream?.bufferedReader()?.use { it.readText() } ?: ""
            connection.disconnect()
            if (status in 200..299) {
                val json = JSONObject(body)
                code = json.optInt("versionCode", 0)
                name = json.optString("versionName", "")
                note = "parsed ok"
            } else {
                note = "HTTP " + status + ": " + body.take(80)
            }
        } catch (error: Throwable) {
            note = error.javaClass.simpleName + ": " + (error.message ?: "")
        }
        Diagnostic(
            manifestUrl = manifestUrl,
            httpStatus = status,
            parsedVersionCode = code,
            parsedVersionName = name,
            runningVersionCode = BuildConfig.VERSION_CODE,
            runningVersionName = BuildConfig.VERSION_NAME,
            note = note
        )
    }

    suspend fun check(context: Context): Outcome {
        val manifestUrl = BuildConfig.UPDATE_MANIFEST_URL
        if (manifestUrl.isBlank()) return Outcome.Failed
        return withContext(Dispatchers.IO) {
            try {
                val connection = (URL(manifestUrl).openConnection() as HttpURLConnection)
                connection.connectTimeout = 10_000
                connection.readTimeout = 10_000
                // A cached edge copy would report an old version and hide a real update.
                connection.useCaches = false
                connection.setRequestProperty("Cache-Control", "no-cache, no-store")
                connection.setRequestProperty("Pragma", "no-cache")
                connection.setRequestProperty("Accept", "application/json")
                val body = connection.inputStream.bufferedReader().use { it.readText() }
                connection.disconnect()
                val json = JSONObject(body)
                val latestCode = json.optInt("versionCode", 0)
                val apkUrl = json.optString("apkUrl", "")
                val sha256 = json.optString("sha256", "")
                if (latestCode > BuildConfig.VERSION_CODE && apkUrl.isNotBlank() && sha256.isNotBlank()) {
                    Outcome.Available(latestCode, json.optString("versionName", ""), apkUrl, sha256)
                } else {
                    Outcome.UpToDate
                }
            } catch (error: Exception) {
                Outcome.Failed
            }
        }
    }

    suspend fun download(
        context: Context,
        apkUrl: String,
        expectedSha256: String,
        onProgress: (Int) -> Unit = {}
    ): DownloadResult = withContext(Dispatchers.IO) {
        var connection: HttpURLConnection? = null
        try {
            val dir = File(context.cacheDir, "updates").apply { mkdirs() }
            val target = File(dir, "update.apk")
            if (target.exists()) target.delete()
            connection = (URL(apkUrl).openConnection() as HttpURLConnection)
            connection.instanceFollowRedirects = true
            connection.useCaches = false
            connection.connectTimeout = 20_000
            connection.readTimeout = 45_000
            connection.setRequestProperty("Accept", "application/vnd.android.package-archive")
            val code = connection.responseCode
            if (code !in 200..299) return@withContext DownloadResult.Failed("السيرفر رجّع " + code + ".")
            val total = connection.contentLengthLong
            var copied = 0L
            val digest = MessageDigest.getInstance("SHA-256")
            connection.inputStream.use { input ->
                target.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read <= 0) break
                        output.write(buffer, 0, read)
                        digest.update(buffer, 0, read)
                        copied += read
                        if (total > 0) onProgress(((copied * 100) / total).toInt().coerceIn(0, 100))
                    }
                }
            }
            if (copied <= 0) return@withContext DownloadResult.Failed("الملف نزل فاضي.")
            val actual = digest.digest().joinToString("") { byte -> "%02x".format(byte) }
            if (!matchesSha256(expectedSha256, actual)) {
                // A file that is not the published build is deleted, not installed.
                target.delete()
                return@withContext DownloadResult.Failed("بصمة الملف مش مطابقة للمنشور.")
            }
            DownloadResult.Done(target)
        } catch (error: Exception) {
            DownloadResult.Failed(error.javaClass.simpleName + ": " + (error.message ?: "فشل التنزيل"))
        } finally {
            try {
                connection?.disconnect()
            } catch (ignored: Throwable) {
                // nothing to do
            }
        }
    }

    sealed interface DownloadResult {
        data class Done(val file: File) : DownloadResult
        data class Failed(val reason: String) : DownloadResult
    }

    fun installIntent(context: Context, file: File): Intent {
        val uri: Uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", file)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return intent
    }

    fun settingsIntent(context: Context): Intent {
        val intent = Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES)
        intent.data = android.net.Uri.parse("package:" + context.packageName)
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return intent
    }

    /**
     * The per-app "install unknown apps" permission is the only thing that gates an install
     * on the versions this app supports: `canRequestPackageInstalls()` arrived in API 26 and
     * minSdk is 26. The old global `INSTALL_NON_MARKET_APPS` setting was replaced by it in
     * API 26 and is deprecated; reading it could answer true while the per-app permission is
     * off, which sends the install intent to a system refusal instead of the message and the
     * settings shortcut the person needs.
     */
    fun canInstall(context: Context): Boolean = context.packageManager.canRequestPackageInstalls()

    /** Case-insensitive, whitespace-tolerant comparison of two hex digests. */
    fun matchesSha256(expected: String, actual: String): Boolean {
        val a = expected.trim().lowercase()
        val b = actual.trim().lowercase()
        return a.length == 64 && a == b
    }

    /** The hash of a file on disk, for checking a download that is already there. */
    fun hashFile(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read <= 0) break
                digest.update(buffer, 0, read)
            }
        }
        return digest.digest().joinToString("") { byte -> "%02x".format(byte) }
    }

    sealed interface Outcome {
        /** The manifest answered and this build is current. */
        data object UpToDate : Outcome

        /** The manifest answered with a newer build and the hash of the file to install. */
        data class Available(
            val versionCode: Int,
            val versionName: String,
            val apkUrl: String,
            val sha256: String
        ) : Outcome

        /** Network, HTTP or parse problem: nothing is known about the latest version. */
        data object Failed : Outcome
    }
}
