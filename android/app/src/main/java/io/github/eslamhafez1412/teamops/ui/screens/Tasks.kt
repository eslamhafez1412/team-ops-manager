package io.github.eslamhafez1412.teamops.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.eslamhafez1412.teamops.data.Approval
import io.github.eslamhafez1412.teamops.data.TaskItem
import io.github.eslamhafez1412.teamops.ui.AppState
import io.github.eslamhafez1412.teamops.ui.vm.taskById
import io.github.eslamhafez1412.teamops.ui.vm.approvalsFor
import io.github.eslamhafez1412.teamops.ui.vm.avatarForName
import io.github.eslamhafez1412.teamops.ui.ChipRow
import io.github.eslamhafez1412.teamops.ui.AppButton
import io.github.eslamhafez1412.teamops.ui.AppCard
import io.github.eslamhafez1412.teamops.ui.AppFormError
import io.github.eslamhafez1412.teamops.ui.EmptyBlock
import io.github.eslamhafez1412.teamops.ui.ErrorBlock
import io.github.eslamhafez1412.teamops.ui.Labels
import io.github.eslamhafez1412.teamops.ui.LoadingBlock
import io.github.eslamhafez1412.teamops.ui.LocalEgColors
import io.github.eslamhafez1412.teamops.ui.MemberAvatar
import io.github.eslamhafez1412.teamops.ui.Pill
import io.github.eslamhafez1412.teamops.ui.Route
import io.github.eslamhafez1412.teamops.ui.ScreenHead
import io.github.eslamhafez1412.teamops.ui.priorityColors
import io.github.eslamhafez1412.teamops.ui.statusColors

private val FILTERS = listOf(
    "ALL" to "الكل",
    "NEW" to "جديدة",
    "IN_PROGRESS" to "قيد التنفيذ",
    "REVIEW" to "بانتظار المراجعة",
    "BLOCKED" to "متعثرة",
    "COMPLETED" to "مكتملة"
)

@Composable
fun TasksScreen(state: AppState) {
    val taskState by state.tasksVm.state.collectAsState()
    val authState by state.authVm.state.collectAsState()
    val c = LocalEgColors.current
    var filter by remember { mutableStateOf("ALL") }
    var query by remember { mutableStateOf("") }
    var adding by remember { mutableStateOf(false) }
    val canManage = authState.member?.role == "OWNER" || authState.member?.role == "COORDINATOR" 

    ScreenHead(
        title = "المهام",
        sub = "${taskState.tasks.size} مهمة في ${taskState.departments.size} أقسام، كل مهمة لها وكيل واحد ومسؤول واحد."
    )

    if (canManage) {
        AppButton(if (adding) "إغلاق الفورم" else "＋ مهمة جديدة", small = true) {
            state.clearFormError()
            adding = !adding
        }
        Spacer(Modifier.height(8.dp))
        if (adding) {
            TaskForm(state) { adding = false }
            Spacer(Modifier.height(10.dp))
        }
    }

    OutlinedTextField(
        value = query,
        onValueChange = { query = it },
        singleLine = true,
        placeholder = { Text("دوّر على مهمة أو وكيل", color = c.ink3, fontSize = 12.5.sp) },
        keyboardOptions = KeyboardOptions.Default,
        shape = RoundedCornerShape(12.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedTextColor = c.ink,
            unfocusedTextColor = c.ink,
            focusedContainerColor = c.card,
            unfocusedContainerColor = c.card,
            focusedBorderColor = c.accent,
            unfocusedBorderColor = c.line2,
            cursorColor = c.accent
        ),
        modifier = Modifier.fillMaxWidth()
    )

    ChipRow(FILTERS, filter) { filter = it }

    if (taskState.loading && taskState.tasks.isEmpty()) {
        LoadingBlock()
        return
    }
    if (taskState.error != null) {
        ErrorBlock(taskState.error ?: "") { state.refresh() }
        return
    }

    val needle = query.trim()
    val list = taskState.tasks.filter { task ->
        val matchesFilter = filter == "ALL" || task.status == filter
        val matchesQuery = needle.isEmpty() ||
            task.title.contains(needle, true) ||
            task.assigneeAgentName.contains(needle, true) ||
            task.departmentName.contains(needle, true)
        matchesFilter && matchesQuery
    }

    if (list.isEmpty()) {
        EmptyBlock(
            if (taskState.tasks.isEmpty()) "السيرفر رجّع " + taskState.tasks.size + " مهمة لحسابك."
            else "مفيش مهام بالفلتر ده."
        )
        AppButton("رجّع كل المهام", small = true) {
            filter = "ALL"
            query = ""
        }
        return
    }

    list.forEach { task ->
        TaskCard(task, state) { state.route = Route.TaskDetail(task.id) }
        Spacer(Modifier.height(8.dp))
    }
}

@Composable
fun TaskCard(task: TaskItem, state: AppState, onClick: () -> Unit) {
    val taskState by state.tasksVm.state.collectAsState()
    val authState by state.authVm.state.collectAsState()
    val directoryState by state.directoryVm.state.collectAsState()
    val c = LocalEgColors.current
    var confirming by remember { mutableStateOf(false) }
    val (statusFg, statusBg) = statusColors(task.status)
    val (priorityFg, priorityBg) = priorityColors(task.priority)
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(c.card)
            .clickable { onClick() }
            .padding(14.dp)
    ) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Pill(Labels.statusLabel(task.status), statusFg, statusBg)
            Pill(Labels.priorityLabel(task.priority), priorityFg, priorityBg)
        }
        Spacer(Modifier.height(7.dp))
        Text(task.title, color = c.ink, fontSize = 14.5.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(3.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            val avatar = directoryState.avatarForName(task.assigneeAgentName)
            if (avatar != null) {
                MemberAvatar(
                    name = task.assigneeAgentName,
                    url = avatar.url,
                    cacheKey = avatar.key,
                    size = 22.dp
                )
                Spacer(Modifier.width(6.dp))
            }
            Text(
                task.departmentName + " · " + task.assigneeAgentName +
                    (task.assignedUserName?.let { " · مسؤول: " + it } ?: ""),
                color = c.ink3,
                fontSize = 11.5.sp,
                maxLines = 2
            )
        }
        Spacer(Modifier.height(8.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text(Labels.dueLabel(task.dueAt), color = c.ink3, fontSize = 11.sp)
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (task.ownerApprovalRequired) {
                    Text("موافقة المالك", color = c.amber, fontSize = 11.sp)
                    Spacer(Modifier.width(8.dp))
                }
                if (authState.member?.role == "OWNER") {
                    AppButton("أرشفة", small = true, enabled = !taskState.formBusy) {
                        state.clearFormError()
                        confirming = true
                    }
                }
            }
        }
        if (confirming) {
            Spacer(Modifier.height(8.dp))
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(c.redWash)
                    .padding(10.dp)
            ) {
                Text(
                    "أرشفة المهمة دي؟",
                    color = c.red,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Bold
                )
                Spacer(Modifier.height(3.dp))
                Text(
                    "هتتشال من القائمة، وبتفضل في السجل. لو فيه طلب موافقة معلّق، السيرفر هيرفض.",
                    color = c.ink2,
                    fontSize = 11.5.sp,
                    lineHeight = 17.sp
                )
                Spacer(Modifier.height(7.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    AppButton("أرشفة", small = true, enabled = !taskState.formBusy) {
                        confirming = false
                        state.archiveTask(task.id)
                    }
                    AppButton("إلغاء", small = true) { confirming = false }
                }
            }
        }
        AppFormError(if (confirming) null else taskState.formError)
    }
}

@Composable
fun TaskDetailScreen(state: AppState, taskId: String) {
    val taskState by state.tasksVm.state.collectAsState()
    val authState by state.authVm.state.collectAsState()
    val c = LocalEgColors.current
    val task = taskState.taskById(taskId)
    if (task == null) {
        EmptyBlock("المهمة مش موجودة في القائمة الحالية.")
        AppButton("رجّع للمهام", small = true) { state.route = Route.Tasks }
        return
    }
    val (statusFg, statusBg) = statusColors(task.status)
    val (priorityFg, priorityBg) = priorityColors(task.priority)

    Text(
        "‹ المهام",
        color = c.accent,
        fontSize = 12.5.sp,
        modifier = Modifier.clickable { state.route = Route.Tasks }.padding(vertical = 6.dp)
    )

    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        Pill(Labels.statusLabel(task.status), statusFg, statusBg)
        Pill(Labels.priorityLabel(task.priority), priorityFg, priorityBg)
        if (task.ownerApprovalRequired) Pill("موافقة المالك", c.ink2, c.neutralBg)
    }
    Spacer(Modifier.height(8.dp))
    Text(task.title, color = c.ink, fontSize = 20.sp, fontWeight = FontWeight.Bold, lineHeight = 28.sp)

    Spacer(Modifier.height(12.dp))
    AppCard {
        Row(Modifier.fillMaxWidth()) {
            Fact("القسم", task.departmentName, Modifier.weight(1f))
            Fact(
                "الوكيل",
                task.assigneeAgentName + (task.assignedUserName?.let { " · " + it } ?: ""),
                Modifier.weight(1f)
            )
        }
        Spacer(Modifier.height(10.dp))
        Row(Modifier.fillMaxWidth()) {
            Fact("الاستحقاق", Labels.dayLabel(task.dueAt), Modifier.weight(1f))
            Fact("الأولوية", Labels.priorityLabel(task.priority), Modifier.weight(1f))
        }
    }

    StatusControls(task, state)

    Spacer(Modifier.height(14.dp))
    Text("المطلوب تسليمه", color = c.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
    Spacer(Modifier.height(5.dp))
    Text(task.deliverable, color = c.ink2, fontSize = 12.5.sp, lineHeight = 21.sp)
    if (task.description != null) {
        Spacer(Modifier.height(5.dp))
        Text(task.description, color = c.ink3, fontSize = 12.sp, lineHeight = 20.sp)
    }

    Spacer(Modifier.height(14.dp))
    Text("معايير القبول", color = c.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
    Spacer(Modifier.height(6.dp))
    task.acceptanceCriteria.forEach { item ->
        Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.Top) {
            Box(
                Modifier.size(16.dp).clip(CircleShape).background(c.accentWash),
                contentAlignment = Alignment.Center
            ) { Text("✓", color = c.accent, fontSize = 9.sp) }
            Spacer(Modifier.width(8.dp))
            Text(item, color = c.ink2, fontSize = 12.5.sp, lineHeight = 20.sp)
        }
    }

    Spacer(Modifier.height(14.dp))
    Text("الدليل المرفوع", color = c.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
    Spacer(Modifier.height(6.dp))
    if (task.evidence.isEmpty()) {
        Text("لسه مفيش دليل مرفوع على المهمة دي.", color = c.ink3, fontSize = 12.sp)
    } else {
        task.evidence.forEach { item ->
            Box(
                Modifier
                    .fillMaxWidth()
                    .padding(vertical = 3.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(c.card2)
                    .padding(10.dp)
            ) { Text(item, color = c.ink2, fontSize = 12.sp) }
        }
    }

    val approvals = taskState.approvalsFor(task.id)
    if (approvals.isNotEmpty()) {
        Spacer(Modifier.height(14.dp))
        Text("طلب الموافقة", color = c.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(6.dp))
        approvals.forEach { approval ->
            ApprovalDetail(approval, state)
            Spacer(Modifier.height(8.dp))
        }
    }

    if (authState.member?.role == "OWNER") {
        Spacer(Modifier.height(16.dp))
        var confirming by remember { mutableStateOf(false) }
        if (confirming) {
            AppCard {
                Text("أرشفة المهمة؟ هتتشال من القائمة وبتفضل في السجل.", color = c.ink2, fontSize = 12.sp)
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    AppButton(
                        if (taskState.formBusy) "بيتم…" else "أرشفة",
                        small = true,
                        enabled = !taskState.formBusy
                    ) {
                        state.archiveTask(task.id)
                        state.route = Route.Tasks
                    }
                    AppButton("إلغاء", small = true) { confirming = false }
                }
            }
        } else {
            AppButton("أرشفة المهمة", small = true) { confirming = true }
        }
        AppFormError(taskState.formError)
    }

    Spacer(Modifier.height(14.dp))
    Text("السجل", color = c.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
    Spacer(Modifier.height(6.dp))
    AppCard {
        HistoryRow("أنشأ المهمة", Labels.stampLabel(task.createdAt))
        HistoryRow("آخر تحديث", Labels.stampLabel(task.updatedAt))
        approvals.forEach { approval ->
            HistoryRow(
                "طلب موافقة: " + Labels.approvalLabel(approval.status),
                Labels.stampLabel(approval.decidedAt ?: approval.createdAt)
            )
        }
    }
    Spacer(Modifier.height(12.dp))
}

@Composable
private fun Fact(label: String, value: String, modifier: Modifier = Modifier) {
    val c = LocalEgColors.current
    Column(modifier) {
        Text(label, color = c.ink3, fontSize = 11.sp)
        Text(value.ifBlank { "—" }, color = c.ink, fontSize = 12.5.sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
private fun HistoryRow(what: String, whenText: String) {
    val c = LocalEgColors.current
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(7.dp).clip(CircleShape).background(c.accent))
        Spacer(Modifier.width(9.dp))
        Text(what, color = c.ink2, fontSize = 12.sp, modifier = Modifier.weight(1f))
        Text(whenText, color = c.ink3, fontSize = 10.5.sp)
    }
}

@Composable
private fun ApprovalDetail(approval: Approval, state: AppState) {
    val c = LocalEgColors.current
    AppCard {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("طلب موافقة · " + Labels.stampLabel(approval.createdAt), color = c.ink3, fontSize = 11.sp)
            val pending = approval.status == "PENDING"
            Pill(
                Labels.approvalLabel(approval.status),
                if (pending) c.accent else if (approval.status == "APPROVED") c.accent else c.red,
                if (pending) c.accentWash else if (approval.status == "APPROVED") c.accentWash else c.redWash
            )
        }
        Spacer(Modifier.height(7.dp))
        Text("«${approval.reason}»", color = c.ink2, fontSize = 12.5.sp, lineHeight = 20.sp)
        if (approval.decisionNote != null) {
            Spacer(Modifier.height(5.dp))
            Text("ملاحظة القرار: " + approval.decisionNote, color = c.ink3, fontSize = 11.5.sp)
        }
        if (approval.status == "PENDING") {
            Spacer(Modifier.height(10.dp))
            ApprovalDecision(state, approval.id)
        }
    }
}

/**
 * The status buttons for one task. Only the transitions the server's workflow allows
 * from the current status are offered, so a tap is never a guaranteed refusal; the
 * two conditions the workflow adds on top of the graph (evidence for completion, and
 * the owner's approval when the task asks for it) are checked before the call and
 * explained on screen instead of being sent to be refused.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StatusControls(task: TaskItem, state: AppState) {
    val taskState by state.tasksVm.state.collectAsState()
    val c = LocalEgColors.current
    val transitions = statusTransitions(task.status)
    val error = taskState.actionError
    if (transitions.isEmpty()) {
        Spacer(Modifier.height(10.dp))
        Text(
            "المهمة مقفولة كمكتملة — مفيش انتقال تاني منها.",
            color = c.ink3,
            fontSize = 11.5.sp
        )
        return
    }
    Spacer(Modifier.height(12.dp))
    Text("تغيير الحالة", color = c.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
    Spacer(Modifier.height(6.dp))
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        transitions.forEach { (code, label) ->
            AppButton(label, small = true, enabled = !taskState.busy) {
                val blocked = completionBlocker(task, code, taskState.approvals)
                if (blocked != null) {
                    state.tasksVm.setActionError(blocked)
                } else {
                    state.moveTask(task.id, code)
                }
            }
        }
    }
    if (error != null) {
        Spacer(Modifier.height(6.dp))
        Text(error, color = c.red, fontSize = 12.sp, lineHeight = 19.sp)
    }
}

/** What the workflow requires before a status change is worth sending. */
private fun completionBlocker(task: TaskItem, next: String, approvals: List<Approval>): String? {
    if (next != "COMPLETED") return null
    if (task.evidence.isEmpty() || task.acceptanceCriteria.isEmpty()) {
        return "الإكمال محتاج دليل مقبول ومعيار قبول مسجّل على المهمة."
    }
    if (task.ownerApprovalRequired &&
        approvals.none { it.status == "APPROVED" }
    ) {
        return "المهمة دي محتاجة موافقة المالك قبل الإكمال."
    }
    return null
}

/** The transitions src/core/task-workflow.ts allows, with the labels the app uses. */
private fun statusTransitions(status: String): List<Pair<String, String>> = when (status) {
    "NEW" -> listOf("IN_PROGRESS" to "قيد التنفيذ", "BLOCKED" to "متوقفة")
    "IN_PROGRESS" -> listOf("REVIEW" to "بانتظار المراجعة", "BLOCKED" to "متوقفة")
    "REVIEW" -> listOf(
        "COMPLETED" to "مكتملة",
        "IN_PROGRESS" to "قيد التنفيذ",
        "BLOCKED" to "متوقفة"
    )
    "BLOCKED" -> listOf("NEW" to "جديدة", "IN_PROGRESS" to "قيد التنفيذ")
    else -> emptyList()
}
