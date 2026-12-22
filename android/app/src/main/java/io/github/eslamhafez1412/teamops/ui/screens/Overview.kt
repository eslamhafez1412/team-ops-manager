package io.github.eslamhafez1412.teamops.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.eslamhafez1412.teamops.data.Approval
import io.github.eslamhafez1412.teamops.ui.AppState
import io.github.eslamhafez1412.teamops.ui.vm.pendingApprovals
import io.github.eslamhafez1412.teamops.ui.vm.taskById
import io.github.eslamhafez1412.teamops.ui.AppButton
import io.github.eslamhafez1412.teamops.ui.AppCard
import io.github.eslamhafez1412.teamops.ui.EmptyBlock
import io.github.eslamhafez1412.teamops.ui.ErrorBlock
import io.github.eslamhafez1412.teamops.ui.Labels
import io.github.eslamhafez1412.teamops.ui.LoadingBlock
import io.github.eslamhafez1412.teamops.ui.LocalEgColors
import io.github.eslamhafez1412.teamops.ui.Pill
import io.github.eslamhafez1412.teamops.ui.Route
import io.github.eslamhafez1412.teamops.ui.ScreenHead
import io.github.eslamhafez1412.teamops.ui.SectionHead
import io.github.eslamhafez1412.teamops.ui.statusColors
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

@Composable
fun OverviewScreen(state: AppState) {
    val taskState by state.tasksVm.state.collectAsState()
    val c = LocalEgColors.current
    val open = taskState.tasks.filter { it.status != "COMPLETED" }
    val pending = taskState.pendingApprovals()
    val today = remember_today()

    ScreenHead(
        eyebrow = today,
        title = "مساء الخير، يا مدير",
        sub = "عندك ${Labels.tasksCount(open.size)} مفتوحة، و${Labels.requestsCount(pending.size)} بانتظار قرارك."
    )

    if (taskState.loading && taskState.tasks.isEmpty()) {
        LoadingBlock()
        return
    }
    if (taskState.error != null) {
        ErrorBlock(taskState.error ?: "") { state.refresh() }
        return
    }

    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(Brush.verticalGradient(listOf(c.heroTop, c.heroBottom)))
            .padding(16.dp)
    ) {
        Text("بانتظار موافقتك", color = c.heroMuted, fontSize = 12.sp)
        Text("${pending.size}", color = c.heroFg, fontSize = 34.sp, fontWeight = FontWeight.Bold)
        Text("طلبات موقوفة على قرارك", color = c.heroMuted, fontSize = 11.5.sp)
        Spacer(Modifier.height(10.dp))
        AppButton("راجع الطلبات", primary = true, small = true) {
            state.route = Route.Tasks
        }
    }

    Spacer(Modifier.height(10.dp))
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        StatBox("${open.size}", "مفتوحة", Modifier.weight(1f))
        StatBox("${taskState.tasks.count { it.status == "IN_PROGRESS" }}", "قيد التنفيذ", Modifier.weight(1f))
        StatBox("${taskState.tasks.count { it.status == "BLOCKED" }}", "متعثرة", Modifier.weight(1f))
    }

    Spacer(Modifier.height(14.dp))
    SectionHead("محتاج قرارك", "كل المهام") { state.route = Route.Tasks }
    if (pending.isEmpty()) {
        EmptyBlock("مفيش طلبات معلّقة دلوقتي.")
    } else {
        pending.forEach { approval ->
            ApprovalCard(approval, state)
            Spacer(Modifier.height(8.dp))
        }
    }

    Spacer(Modifier.height(10.dp))
    SectionHead("الأقسام", "الكل") { state.route = Route.Departments }
    taskState.departments.chunked(2).forEach { row ->
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            row.forEach { dept ->
                val count = open.count { it.departmentId == dept.id }
                Box(
                    Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(14.dp))
                        .background(c.card)
                        .padding(11.dp)
                ) {
                    Column {
                        Text(dept.nameAr, color = c.ink, fontSize = 12.5.sp, fontWeight = FontWeight.Medium)
                        Spacer(Modifier.height(3.dp))
                        Text(
                            if (count == 0) "خلص كله" else Labels.tasksCount(count),
                            color = c.ink3,
                            fontSize = 11.sp
                        )
                    }
                }
            }
            if (row.size == 1) Spacer(Modifier.weight(1f))
        }
        Spacer(Modifier.height(8.dp))
    }

    Spacer(Modifier.height(10.dp))
    SectionHead("آخر الحركة", "السجل") { state.route = Route.Audit }
    AppCard {
        val feed = taskState.tasks.sortedByDescending { it.updatedAt }.take(3)
        if (feed.isEmpty()) {
            Text("لسه مفيش حركة.", color = c.ink3, fontSize = 12.sp)
        } else {
            feed.forEach { task ->
                Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                    val (fg, bg) = statusColors(task.status)
                    Box(
                        Modifier
                            .width(26.dp)
                            .height(26.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(bg),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(task.title.take(1), color = fg, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                    Spacer(Modifier.width(8.dp))
                    Column(Modifier.weight(1f)) {
                        Text(task.title, color = c.ink, fontSize = 12.5.sp, maxLines = 1)
                        Text(
                            Labels.statusLabel(task.status) + " · " + Labels.stampLabel(task.updatedAt),
                            color = c.ink3,
                            fontSize = 10.5.sp
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun remember_today(): String {
    val formatter = DateTimeFormatter.ofPattern("EEEE d MMMM", Locale("ar"))
    return LocalDate.now().format(formatter)
}

@Composable
fun StatBox(value: String, label: String, modifier: Modifier = Modifier) {
    val c = LocalEgColors.current
    Column(
        modifier
            .clip(RoundedCornerShape(14.dp))
            .background(c.card)
            .padding(12.dp)
    ) {
        Text(value, color = c.ink, fontSize = 19.sp, fontWeight = FontWeight.Bold)
        Text(label, color = c.ink3, fontSize = 11.sp)
    }
}

@Composable
fun ApprovalCard(approval: Approval, state: AppState) {
    val taskState by state.tasksVm.state.collectAsState()
    val c = LocalEgColors.current
    val task = taskState.taskById(approval.taskId)
    AppCard {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Pill("بانتظار موافقتك", c.accent, c.accentWash)
            Text(Labels.timeLabel(approval.createdAt), color = c.ink3, fontSize = 11.sp)
        }
        Spacer(Modifier.height(6.dp))
        Text(task?.title ?: approval.taskTitle, color = c.ink, fontSize = 14.5.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(3.dp))
        Text(
            (task?.assigneeAgentName ?: "") + " · " + (task?.departmentName ?: ""),
            color = c.ink3,
            fontSize = 11.5.sp
        )
        Spacer(Modifier.height(8.dp))
        Text("«${approval.reason}»", color = c.ink2, fontSize = 12.5.sp, lineHeight = 20.sp)
        Spacer(Modifier.height(10.dp))
        ApprovalDecision(state, approval.id)
        Spacer(Modifier.height(8.dp))
        AppButton("التفاصيل", small = true) {
            state.route = Route.TaskDetail(approval.taskId)
        }
    }
}
