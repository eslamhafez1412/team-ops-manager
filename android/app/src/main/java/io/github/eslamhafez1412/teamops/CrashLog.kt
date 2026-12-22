package io.github.eslamhafez1412.teamops

import android.content.Context
import android.os.Build
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/**
 * Records the last fatal error so the next launch can show it on screen.
 * A phone is the only place this app runs, so the screen is the log.
 */
object CrashLog {

    private const val FILE_NAME = "last_crash.txt"

    @Volatile
    private var installed = false

    @Synchronized
    fun install(context: Context) {
        if (installed) return
        installed = true
        val app = context.applicationContext
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            try {
                val buffer = StringWriter()
                error.printStackTrace(PrintWriter(buffer))
                val header = buildString {
                    append("device: ").append(Build.MANUFACTURER).append(' ').append(Build.MODEL)
                    append(" · Android ").append(Build.VERSION.RELEASE).append(" (API ").append(Build.VERSION.SDK_INT).append(")\n")
                    append("app: ").append(BuildConfig.VERSION_NAME).append(" (").append(BuildConfig.VERSION_CODE).append(")\n")
                    append("thread: ").append(thread.name).append("\n\n")
                }
                val report = (header + buffer.toString()).take(12_000)
                File(app.filesDir, FILE_NAME).writeText(report)
                // Phase 2.3: the same report goes to the crash service when a DSN is
                // configured, so a crash is visible without the user reading the screen.
                SentryReporter.send(report, error)
            } catch (ignored: Throwable) {
                // the crash report must never become a second crash
            }
            previous?.uncaughtException(thread, error)
        }
    }

    fun read(context: Context): String? = try {
        val file = File(context.filesDir, FILE_NAME)
        if (file.exists()) file.readText() else null
    } catch (error: Throwable) {
        null
    }

    fun clear(context: Context) {
        try {
            File(context.filesDir, FILE_NAME).delete()
        } catch (error: Throwable) {
            // ignore
        }
    }
}

/**
 * Phase 2.3: a minimal Sentry client. It speaks the store endpoint directly, so the
 * app carries no extra dependency and no extra APK weight. An empty DSN turns it off.
 */
private object SentryReporter {

    fun send(report: String, error: Throwable) {
        val dsn = BuildConfig.SENTRY_DSN
        if (dsn.isBlank()) return
        Thread {
            try {
                val uri = URL(dsn)
                val publicKey = uri.userInfo ?: return@Thread
                val projectId = uri.path.trim('/').substringAfterLast('/')
                if (projectId.isBlank()) return@Thread
                val endpoint = URL("${uri.protocol}://${uri.host}/api/$projectId/store/")
                val body = JSONObject()
                    .put("message", error.message ?: error.javaClass.name)
                    .put("level", "fatal")
                    .put("platform", "java")
                    .put("logger", "io.github.eslamhafez1412.teamops")
                    .put("extra", JSONObject().put("report", report))
                    .put("tags", JSONObject().put("version", BuildConfig.VERSION_NAME))
                val connection = endpoint.openConnection() as HttpURLConnection
                connection.requestMethod = "POST"
                connection.connectTimeout = 5_000
                connection.readTimeout = 5_000
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.setRequestProperty(
                    "X-Sentry-Auth",
                    "Sentry sentry_version=7, sentry_client=app/1.0, sentry_key=$publicKey"
                )
                connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
                connection.responseCode
                connection.disconnect()
            } catch (ignored: Throwable) {
                // reporting a crash must never become a second crash
            }
        }.start()
    }
}
