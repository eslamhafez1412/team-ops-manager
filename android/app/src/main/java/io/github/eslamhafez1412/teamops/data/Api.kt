package io.github.eslamhafez1412.teamops.data

import io.github.eslamhafez1412.teamops.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL

class ApiException(val statusCode: Int, val arabicMessage: String, val serverMessage: String) :
    Exception(serverMessage)

object Api {

    private const val TIMEOUT_MS = 20_000

    /**
     * Phase 1.1: the access token now lives 15-30 minutes, so a 401 is not the end of
     * the session. The interceptor renews it once with the refresh token and repeats
     * the call, so the user is never thrown out mid-work.
     */
    @Volatile
    var refreshToken: String? = null

    /** Told about a rotated pair so the caller can persist it in the encrypted store. */
    @Volatile
    var onSessionRotated: ((String, String) -> Unit)? = null

    private val refreshLock = Mutex()

    private suspend fun request(
        method: String,
        path: String,
        token: String? = null,
        body: JSONObject? = null
    ): JSONObject = withContext(Dispatchers.IO) {
        val connection = (URL(BuildConfig.API_BASE_URL + path).openConnection() as HttpURLConnection)
        try {
            connection.requestMethod = method
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS
            connection.setRequestProperty("Accept", "application/json")
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else (connection.errorStream ?: connection.inputStream)
            val raw = stream?.use { input ->
                BufferedReader(InputStreamReader(input, Charsets.UTF_8)).readText()
            } ?: ""
            val trimmed = raw.trim()
            val json = when {
                trimmed.isEmpty() -> JSONObject()
                trimmed.startsWith("[") -> JSONObject().put("data", JSONArray(trimmed))
                else -> JSONObject(trimmed)
            }
            if (code !in 200..299) {
                val server = json.optString("error", "")
                throw ApiException(code, arabicFor(code, server), server)
            }
            json
        } catch (error: ApiException) {
            throw error
        } catch (error: Exception) {
            throw ApiException(0, "مفيش اتصال بالسيرفر. اتأكد من النت وحاول تاني.", error.message ?: "")
        } finally {
            connection.disconnect()
        }
    }

    private suspend fun call(
        method: String,
        path: String,
        token: String? = null,
        body: JSONObject? = null
    ): JSONObject {
        try {
            return request(method, path, token, body)
        } catch (error: ApiException) {
            if (error.statusCode != 401 || token == null || path.startsWith("/api/v1/auth/")) throw error
            val renewed = renewAccessToken() ?: throw error
            return request(method, path, renewed, body)
        }
    }

    private suspend fun renewAccessToken(): String? = refreshLock.withLock {
        val current = refreshToken ?: return@withLock null
        val root = try {
            request("POST", "/api/v1/auth/refresh", null, JSONObject().put("refreshToken", current))
        } catch (error: ApiException) {
            refreshToken = null
            return@withLock null
        }
        val access = root.text("token")
        val next = root.text("refreshToken")
        if (access.isBlank()) {
            refreshToken = null
            return@withLock null
        }
        refreshToken = next.ifBlank { current }
        onSessionRotated?.invoke(access, refreshToken ?: "")
        access
    }

    /** Revokes the refresh token on the server. Signing out never blocks on the network. */
    suspend fun logout(refresh: String?) {
        if (refresh.isNullOrBlank()) return
        try {
            request("POST", "/api/v1/auth/logout", null, JSONObject().put("refreshToken", refresh))
        } catch (error: Throwable) {
            // the local session is cleared regardless
        }
    }

    private fun arabicFor(code: Int, server: String): String = when {
        code == 401 && server.contains("Invalid email or password") -> "الإيميل أو الباسورد غلط."
        code == 401 -> "الجلسة انتهت. سجّل الدخول تاني."
        code == 403 -> "الحساب ده مش مسموح له بالخطوة دي."
        code == 429 -> "محاولات كتير. استنى شوية وحاول تاني."
        code == 400 -> "البيانات ناقصة أو غلط."
        code >= 500 -> "السيرفر وقع وهو بينفذ الطلب. جرّب تاني بعد شوية."
        else -> "الطلب ما نجحش."
    }

    suspend fun login(email: String, password: String): Session {
        val body = JSONObject().put("email", email).put("password", password)
        return Session.from(call("POST", "/api/v1/auth/login", body = body))
    }

    suspend fun changePassword(token: String, currentPassword: String, newPassword: String): Session {
        val body = JSONObject()
            .put("currentPassword", currentPassword)
            .put("newPassword", newPassword)
        val root = call("POST", "/api/v1/auth/change-password", token, body)
        return Session(
            token = root.text("token"),
            expiresAt = root.text("expiresAt"),
            member = Member("", "", "", "", true)
        )
    }

    suspend fun me(token: String): Member =
        Member.from(call("GET", "/api/v1/me", token).optJSONObject("user") ?: JSONObject())

    suspend fun departments(token: String): List<Department> =
        list(call("GET", "/api/v1/departments", token), "departments").map { Department.from(it) }

    suspend fun agents(token: String): List<Agent> =
        list(call("GET", "/api/v1/agents", token), "agents").map { Agent.from(it) }

    suspend fun tasks(token: String): List<TaskItem> {
        val items = list(call("GET", "/api/v1/tasks", token), "tasks")
        val out = ArrayList<TaskItem>(items.size)
        for (item in items) {
            // One malformed row must never blank the whole list.
            try {
                out.add(TaskItem.from(item))
            } catch (error: Throwable) {
                // skip it
            }
        }
        return out
    }

    suspend fun createTask(token: String, body: JSONObject): TaskItem =
        TaskItem.from(call("POST", "/api/v1/tasks", token, body).optJSONObject("task") ?: JSONObject())

    suspend fun archiveTask(token: String, taskId: String) {
        call("DELETE", "/api/v1/tasks?id=" + taskId, token)
    }

    suspend fun createDepartment(token: String, nameAr: String, description: String?): Department {
        val body = JSONObject().put("nameAr", nameAr)
        if (!description.isNullOrBlank()) body.put("description", description)
        return Department.from(
            call("POST", "/api/v1/departments", token, body).optJSONObject("department") ?: JSONObject()
        )
    }

    suspend fun createAgent(
        token: String,
        id: String?,
        name: String,
        provider: String,
        role: String,
        departmentId: String
    ): Agent {
        val body = JSONObject()
            .put("name", name)
            .put("provider", provider)
            .put("role", role)
            .put("departmentId", departmentId)
        if (!id.isNullOrBlank()) body.put("id", id)
        return Agent.from(call("POST", "/api/v1/agents", token, body).optJSONObject("agent") ?: JSONObject())
    }

    suspend fun createMember(
        token: String,
        displayName: String,
        email: String,
        role: String,
        password: String
    ): Member {
        val body = JSONObject()
            .put("displayName", displayName)
            .put("email", email)
            .put("role", role)
            .put("password", password)
        return Member.from(call("POST", "/api/v1/users", token, body).optJSONObject("user") ?: JSONObject())
    }

    suspend fun approvals(token: String): List<Approval> =
        list(call("GET", "/api/v1/approvals", token), "approvals").map { Approval.from(it) }

    suspend fun updateTaskStatus(token: String, taskId: String, status: String): TaskItem {
        // The server changes a status on POST with the task id in the body. PATCH is
        // listed in Allow but has no handler, so the old call could never work.
        val body = JSONObject().put("id", taskId).put("status", status)
        return TaskItem.from(call("POST", "/api/v1/tasks", token, body).optJSONObject("task") ?: JSONObject())
    }

    suspend fun recordEvidence(token: String, taskId: String, evidence: List<String>): TaskItem {
        val body = JSONObject().put("evidence", JSONArray(evidence))
        return TaskItem.from(call("PATCH", "/api/v1/tasks?id=$taskId", token, body).optJSONObject("task") ?: JSONObject())
    }

    suspend fun requestApproval(token: String, taskId: String, reason: String): Approval {
        val body = JSONObject().put("taskId", taskId).put("reason", reason)
        return Approval.from(call("POST", "/api/v1/approvals", token, body).optJSONObject("approval") ?: JSONObject())
    }

    suspend fun decideApproval(token: String, approvalId: String, approved: Boolean, note: String): Approval {
        // The route requires approved (boolean) AND a non-empty decisionNote.
        val body = JSONObject()
            .put("approved", approved)
            .put("decisionNote", note)
        return Approval.from(call("PATCH", "/api/v1/approvals?id=$approvalId", token, body).optJSONObject("approval") ?: JSONObject())
    }

    suspend fun users(token: String): List<Member> {
        val root = call("GET", "/api/v1/users", token)
        val array = root.optJSONArray("users")
            ?: root.optJSONArray("data")
            ?: root.optJSONArray("members")
            ?: return emptyList()
        val out = ArrayList<Member>(array.length())
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            try {
                out.add(Member.from(item))
            } catch (error: Throwable) {
                // skip a malformed row rather than losing the list
            }
        }
        return out
    }

    suspend fun deleteUser(token: String, id: String) {
        call("DELETE", "/api/v1/users?id=" + id, token)
    }

    suspend fun updateUser(token: String, id: String, role: String?, active: Boolean?): Member {
        val body = JSONObject()
        if (role != null) body.put("role", role)
        if (active != null) body.put("active", active)
        return Member.from(
            call("PATCH", "/api/v1/users?id=" + id, token, body).optJSONObject("user") ?: JSONObject()
        )
    }

    suspend fun audit(token: String, limit: Int = 100): List<AuditEvent> {
        val root = call("GET", "/api/v1/audit?limit=" + limit, token)
        val array = root.optJSONArray("events")
            ?: root.optJSONArray("audit")
            ?: root.optJSONArray("items")
            ?: root.optJSONArray("data")
            ?: return emptyList()
        val out = ArrayList<AuditEvent>(array.length())
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            out.add(AuditEvent.from(item))
        }
        return out
    }

    /** The office mirror. Read-only on purpose: nothing here writes back to the office. */
    suspend fun directory(token: String): DirectoryOffice =
        DirectoryOffice.from(call("GET", "/api/v1/integration/directory?mode=preview", token))

    /**
     * Pulls the office snapshot into the mirror. It is the only Directory call that writes,
     * and the only thing that can bring a new photo version down: the preview reads the
     * mirror, it does not refresh it.
     */
    suspend fun directorySync(token: String): JSONObject =
        call("POST", "/api/v1/integration/directory?mode=sync", token, JSONObject())

    private fun list(root: JSONObject, key: String): List<JSONObject> {
        val array = root.optJSONArray(key) ?: return emptyList()
        val out = ArrayList<JSONObject>(array.length())
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            out.add(item)
        }
        return out
    }
}
