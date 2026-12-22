package io.github.eslamhafez1412.teamops.ui.vm

import io.github.eslamhafez1412.teamops.data.Agent
import io.github.eslamhafez1412.teamops.data.Approval
import io.github.eslamhafez1412.teamops.data.AuditEvent
import io.github.eslamhafez1412.teamops.data.Department
import io.github.eslamhafez1412.teamops.data.DirectoryMember
import io.github.eslamhafez1412.teamops.data.DirectoryOffice
import io.github.eslamhafez1412.teamops.data.Member
import io.github.eslamhafez1412.teamops.data.TaskItem
import io.github.eslamhafez1412.teamops.ui.AvatarRef
import io.github.eslamhafez1412.teamops.ui.Avatars
import io.github.eslamhafez1412.teamops.update.Updater

/**
 * Phase 3.1: the screens read immutable state. Nothing in a UiState can be changed in
 * place, so a screen can only redraw what the store published.
 */
data class AuthUiState(
    val member: Member? = null,
    val signedIn: Boolean = false,
    val busy: Boolean = false,
    val error: String? = null,
    /** The change-password form is running. */
    val formBusy: Boolean = false,
    val formError: String? = null,
    val notice: String? = null
)

data class TasksUiState(
    val tasks: List<TaskItem> = emptyList(),
    val approvals: List<Approval> = emptyList(),
    val departments: List<Department> = emptyList(),
    val loading: Boolean = false,
    val busy: Boolean = false,
    val error: String? = null,
    val notice: String? = null,
    /** Why the last status change was refused, in the user's words. */
    val actionError: String? = null,
    /** A task or approval form is running. */
    val formBusy: Boolean = false,
    val formError: String? = null
)

data class AgentsUiState(
    val agents: List<Agent> = emptyList(),
    val departments: List<Department> = emptyList(),
    val loading: Boolean = false,
    val error: String? = null,
    val users: List<Member> = emptyList(),
    val usersLoading: Boolean = false,
    val usersError: String? = null,
    val usersForbidden: Boolean = false,
    val usersLoaded: Boolean = false,
    /** A department, agent or member form is running. */
    val formBusy: Boolean = false,
    val formError: String? = null,
    val notice: String? = null
)

data class AuditUiState(
    val events: List<AuditEvent> = emptyList(),
    val loading: Boolean = false,
    val error: String? = null,
    val forbidden: Boolean = false,
    val loaded: Boolean = false
)

data class DirectoryUiState(
    val office: DirectoryOffice? = null,
    val loading: Boolean = false,
    val error: String? = null,
    val forbidden: Boolean = false,
    val loaded: Boolean = false
)

data class UpdateUiState(
    val status: String? = null,
    val busy: Boolean = false,
    val version: String? = null,
    val progress: Int? = null,
    val diagnostic: Updater.Diagnostic? = null
)

/** The three task reads the screens do, as plain functions of the published state. */
fun TasksUiState.taskById(id: String): TaskItem? = tasks.firstOrNull { it.id == id }

fun TasksUiState.approvalsFor(taskId: String): List<Approval> = approvals.filter { it.taskId == taskId }

fun TasksUiState.pendingApprovals(): List<Approval> = approvals.filter { it.status == "PENDING" }

/**
 * The photo an agent row shows: the office member linked to that agent, or the one
 * carrying the same name. Null when the office has no such member, which keeps the
 * initial instead of inventing a picture.
 */
fun DirectoryUiState.avatarForAgent(agentId: String, agentName: String): AvatarRef? {
    val members = office?.members ?: return null
    val member = members.firstOrNull { member ->
        (!member.agentId.isNullOrBlank() && member.agentId.equals(agentId, ignoreCase = true)) ||
            member.name.equals(agentName, ignoreCase = true)
    } ?: return null
    return avatarRef(member)
}

/** The same lookup for a person: a task's assignee, by display name. */
fun DirectoryUiState.avatarForName(name: String?): AvatarRef? {
    if (name.isNullOrBlank()) return null
    val members = office?.members ?: return null
    val member = members.firstOrNull { it.name.equals(name.trim(), ignoreCase = true) } ?: return null
    return avatarRef(member)
}

private fun avatarRef(member: DirectoryMember): AvatarRef =
    AvatarRef(url = member.avatarUrl, key = Avatars.key(member.id, member.avatarVersion))
