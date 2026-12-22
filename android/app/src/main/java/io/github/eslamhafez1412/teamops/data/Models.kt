package io.github.eslamhafez1412.teamops.data

import org.json.JSONObject

internal fun JSONObject.text(key: String): String = if (isNull(key)) "" else optString(key, "")

internal fun JSONObject.textOrNull(key: String): String? {
    if (isNull(key)) return null
    val value = optString(key, "")
    return if (value.isBlank()) null else value
}

internal fun JSONObject.textList(key: String): List<String> {
    val array = optJSONArray(key) ?: return emptyList()
    val out = ArrayList<String>(array.length())
    for (index in 0 until array.length()) {
        val value = array.optString(index, "")
        if (value.isNotBlank()) out.add(value)
    }
    return out
}

data class Member(
    val id: String,
    val displayName: String,
    val email: String,
    val role: String,
    val active: Boolean
) {
    companion object {
        fun from(json: JSONObject): Member = Member(
            id = json.text("id"),
            displayName = json.text("displayName"),
            email = json.text("email"),
            role = json.text("role"),
            active = json.optBoolean("active", true)
        )
    }
}

data class Session(
    val token: String,
    val expiresAt: String,
    val member: Member,
    /** Phase 1.1: long-lived rotating token, exchanged for a new access token on 401. */
    val refreshToken: String = ""
) {
    companion object {
        fun from(json: JSONObject): Session = Session(
            token = json.text("token"),
            expiresAt = json.text("expiresAt"),
            member = Member.from(json.optJSONObject("user") ?: JSONObject()),
            refreshToken = json.text("refreshToken")
        )
    }
}

data class AgentRef(
    val id: String,
    val name: String,
    val provider: String,
    val role: String,
    val status: String
) {
    companion object {
        fun from(json: JSONObject): AgentRef = AgentRef(
            id = json.text("id"),
            name = json.text("name"),
            provider = json.text("provider"),
            role = json.text("role"),
            status = json.text("status")
        )
    }
}

data class Agent(
    val id: String,
    val name: String,
    val provider: String,
    val role: String,
    val status: String,
    val departmentId: String,
    val departmentName: String,
    val capabilities: List<String>,
    val lastCheckedAt: String?
) {
    companion object {
        fun from(json: JSONObject): Agent = Agent(
            id = json.text("id"),
            name = json.text("name"),
            provider = json.text("provider"),
            role = json.text("role"),
            status = json.text("status"),
            departmentId = json.text("departmentId"),
            departmentName = (json.optJSONObject("department") ?: JSONObject()).text("nameAr"),
            capabilities = json.textList("capabilities"),
            lastCheckedAt = json.textOrNull("lastCheckedAt")
        )
    }
}

data class Department(
    val id: String,
    val nameAr: String,
    val description: String?,
    val agents: List<AgentRef>
) {
    companion object {
        fun from(json: JSONObject): Department {
            val agentsJson = json.optJSONArray("agents")
            val agents = ArrayList<AgentRef>()
            if (agentsJson != null) {
                for (index in 0 until agentsJson.length()) {
                    val item = agentsJson.optJSONObject(index) ?: continue
                    agents.add(AgentRef.from(item))
                }
            }
            return Department(
                id = json.text("id"),
                nameAr = json.text("nameAr"),
                description = json.textOrNull("description"),
                agents = agents
            )
        }
    }
}

data class TaskItem(
    val id: String,
    val title: String,
    val description: String?,
    val departmentId: String,
    val departmentName: String,
    val assigneeAgentId: String,
    val assigneeAgentName: String,
    val assigneeAgentStatus: String,
    val assignedUserName: String?,
    val status: String,
    val priority: String,
    val dueAt: String?,
    val deliverable: String,
    val acceptanceCriteria: List<String>,
    val evidence: List<String>,
    val ownerApprovalRequired: Boolean,
    val createdAt: String,
    val updatedAt: String,
    /** Phase 1.3/3.2: the server's optimistic-lock counter, kept for offline edits. */
    val version: Int = 0
) {
    companion object {
        fun from(json: JSONObject): TaskItem = TaskItem(
            id = json.text("id"),
            title = json.text("title"),
            description = json.textOrNull("description"),
            departmentId = json.text("departmentId"),
            departmentName = (json.optJSONObject("department") ?: JSONObject()).text("nameAr"),
            assigneeAgentId = json.text("assigneeAgentId"),
            assigneeAgentName = (json.optJSONObject("assigneeAgent") ?: JSONObject()).text("name"),
            assigneeAgentStatus = (json.optJSONObject("assigneeAgent") ?: JSONObject()).text("status"),
            assignedUserName = json.optJSONObject("assignedUser")?.textOrNull("displayName"),
            status = json.text("status"),
            priority = json.text("priority"),
            dueAt = json.textOrNull("dueAt"),
            deliverable = json.text("deliverable"),
            acceptanceCriteria = json.textList("acceptanceCriteria"),
            evidence = json.textList("evidence"),
            ownerApprovalRequired = json.optBoolean("ownerApprovalRequired", false),
            createdAt = json.text("createdAt"),
            updatedAt = json.text("updatedAt"),
            version = json.optInt("version", 0)
        )
    }
}

data class Approval(
    val id: String,
    val taskId: String,
    val taskTitle: String,
    val taskStatus: String,
    val requestedBy: String,
    val reason: String,
    val status: String,
    val createdAt: String,
    val decidedAt: String?,
    val decisionNote: String?
) {
    companion object {
        fun from(json: JSONObject): Approval {
            val task = json.optJSONObject("task") ?: JSONObject()
            return Approval(
                id = json.text("id"),
                taskId = json.text("taskId"),
                taskTitle = task.text("title"),
                taskStatus = task.text("status"),
                requestedBy = json.text("requestedBy"),
                reason = json.text("reason"),
                status = json.text("status"),
                createdAt = json.text("createdAt"),
                decidedAt = json.textOrNull("decidedAt"),
                decisionNote = json.textOrNull("decisionNote")
            )
        }
    }
}

data class AuditEvent(
    val id: String,
    val action: String,
    val entityType: String,
    val entityId: String,
    val taskId: String?,
    val approvalId: String?,
    val occurredAt: String,
    val actorName: String,
    val actorRole: String,
    val detail: String?
) {
    companion object {
        fun from(json: JSONObject): AuditEvent {
            val actor = json.optJSONObject("actor") ?: JSONObject()
            val details = json.optJSONObject("details")
            return AuditEvent(
                id = json.text("id"),
                action = json.text("action"),
                entityType = json.text("entityType"),
                entityId = json.text("entityId"),
                taskId = json.textOrNull("taskId"),
                approvalId = json.textOrNull("approvalId"),
                occurredAt = (json.textOrNull("occurredAt") ?: json.textOrNull("createdAt") ?: ""),
                actorName = (actor.textOrNull("displayName") ?: json.textOrNull("actorName") ?: ""),
                actorRole = (actor.textOrNull("role") ?: json.textOrNull("actorRole") ?: ""),
                detail = details?.let { describe(it) }
            )
        }

        private fun describe(details: JSONObject): String? {
            val after = details.optJSONObject("after")
            val before = details.optJSONObject("before")
            val source = after ?: before ?: return null
            val title = source.textOrNull("title")
                ?: source.textOrNull("nameAr")
                ?: source.textOrNull("name")
            val status = source.textOrNull("status")
            return when {
                title != null && status != null -> title + " · " + status
                title != null -> title
                status != null -> status
                else -> null
            }
        }
    }
}

/** One member of the office, exactly as the last sync brought it. */
data class DirectoryMember(
    val id: String,
    val name: String,
    val title: String?,
    val roles: List<String>,
    val departments: List<String>,
    val kind: String?,
    val availability: String?,
    val avatarUrl: String?,
    val avatarVersion: String?,
    val agentId: String?,
    val linkedTo: String?,
    val active: Boolean
) {
    companion object {
        fun from(json: JSONObject): DirectoryMember = DirectoryMember(
            id = json.text("directory_id"),
            name = json.text("name"),
            title = json.textOrNull("title"),
            // The office sends role codes under "roles" now; older snapshots used "role_codes".
            roles = json.textList("roles").ifEmpty { json.textList("role_codes") },
            departments = json.textList("dept_codes"),
            kind = json.textOrNull("kind"),
            availability = json.textOrNull("availability"),
            avatarUrl = json.textOrNull("avatar_url"),
            avatarVersion = json.textOrNull("avatar_version"),
            agentId = json.textOrNull("manager_agent_id"),
            linkedTo = json.textOrNull("linked_to"),
            active = json.optBoolean("active", true)
        )
    }
}

/** One office task, with the office's own Arabic status text. */
data class DirectoryTaskItem(
    val id: String,
    val title: String,
    val status: String,
    val statusCode: String,
    val assigneeName: String,
    val project: String?,
    val dueAt: String?
) {
    companion object {
        fun from(json: JSONObject): DirectoryTaskItem = DirectoryTaskItem(
            id = json.text("directory_id"),
            title = json.text("title"),
            status = json.text("status"),
            statusCode = json.text("status_code"),
            assigneeName = json.text("assignee_name"),
            project = json.textOrNull("project"),
            dueAt = json.textOrNull("due_at")
        )
    }
}

/** The whole read-only office picture: one sync revision. */
data class DirectoryOffice(
    val rev: Int,
    val fetchedAt: String?,
    val members: List<DirectoryMember>,
    val tasks: List<DirectoryTaskItem>
) {
    companion object {
        fun from(root: JSONObject): DirectoryOffice {
            val snapshot = root.optJSONObject("snapshot") ?: JSONObject()
            val members = ArrayList<DirectoryMember>()
            val membersJson = root.optJSONArray("members")
            if (membersJson != null) {
                for (index in 0 until membersJson.length()) {
                    val item = membersJson.optJSONObject(index) ?: continue
                    try {
                        members.add(DirectoryMember.from(item))
                    } catch (error: Throwable) {
                        // one malformed row must not blank the office
                    }
                }
            }
            val tasks = ArrayList<DirectoryTaskItem>()
            val tasksJson = root.optJSONArray("tasks")
            if (tasksJson != null) {
                for (index in 0 until tasksJson.length()) {
                    val item = tasksJson.optJSONObject(index) ?: continue
                    try {
                        tasks.add(DirectoryTaskItem.from(item))
                    } catch (error: Throwable) {
                        // same here
                    }
                }
            }
            return DirectoryOffice(
                rev = snapshot.optInt("rev", 0),
                fetchedAt = snapshot.textOrNull("fetched_at"),
                members = members,
                tasks = tasks
            )
        }
    }
}
