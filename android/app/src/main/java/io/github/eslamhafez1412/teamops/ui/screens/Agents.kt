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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.runtime.LaunchedEffect
import io.github.eslamhafez1412.teamops.ui.AppFormError
import io.github.eslamhafez1412.teamops.ui.ChipRow
import io.github.eslamhafez1412.teamops.ui.AppState
import io.github.eslamhafez1412.teamops.ui.vm.avatarForAgent
import io.github.eslamhafez1412.teamops.ui.AppButton
import io.github.eslamhafez1412.teamops.ui.AppCard
import io.github.eslamhafez1412.teamops.ui.EmptyBlock
import io.github.eslamhafez1412.teamops.ui.ErrorBlock
import io.github.eslamhafez1412.teamops.ui.Labels
import io.github.eslamhafez1412.teamops.ui.LoadingBlock
import io.github.eslamhafez1412.teamops.ui.LocalEgColors
import io.github.eslamhafez1412.teamops.ui.MemberAvatar
import io.github.eslamhafez1412.teamops.ui.Pill
import io.github.eslamhafez1412.teamops.ui.ScreenHead
import io.github.eslamhafez1412.teamops.ui.connectionColors

@Composable
fun AgentsScreen(state: AppState) {
    val agentState by state.agentsVm.state.collectAsState()
    val authState by state.authVm.state.collectAsState()
    val directoryState by state.directoryVm.state.collectAsState()
    val c = LocalEgColors.current
    val connected = agentState.agents.count { it.status == "CONNECTED" }
    ScreenHead(
        title = "الوكلاء",
        sub = "${agentState.agents.size} وكلاء، $connected منهم متصلين دلوقتي. الحالة بتتحدث من آخر فحص."
    )

    if (agentState.loading && agentState.agents.isEmpty()) {
        LoadingBlock()
        return
    }
    if (agentState.error != null) {
        ErrorBlock(agentState.error ?: "") { state.refresh() }
        return
    }
    if (agentState.agents.isEmpty()) {
        EmptyBlock("مفيش وكلاء مسجلين على السيرفر لحد دلوقتي.")
        return
    }

    val canManage = authState.member?.role == "OWNER" || authState.member?.role == "COORDINATOR"
    if (canManage) {
        var addingAgent by remember { mutableStateOf(false) }
        var addingMember by remember { mutableStateOf(false) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AppButton(if (addingAgent) "إغلاق" else "＋ وكيل", small = true) {
                state.clearFormError()
                addingMember = false
                addingAgent = !addingAgent
            }
            AppButton(if (addingMember) "إغلاق" else "＋ عضو", small = true) {
                state.clearFormError()
                addingAgent = false
                addingMember = !addingMember
            }
        }
        Spacer(Modifier.height(8.dp))
        if (addingAgent) {
            AgentForm(state) { addingAgent = false }
            Spacer(Modifier.height(10.dp))
        }
        if (addingMember) {
            MemberForm(state) { addingMember = false }
            Spacer(Modifier.height(10.dp))
        }
    }

    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        StatBox("$connected", "متصل", Modifier.weight(1f))
        StatBox("${agentState.agents.count { it.status == "DISCONNECTED" }}", "منقطع", Modifier.weight(1f))
        StatBox("${agentState.agents.count { it.status == "PLANNED" }}", "مخطط", Modifier.weight(1f))
    }
    Spacer(Modifier.height(12.dp))

    MembersSection(state)

    agentState.agents.forEach { agent ->
        val (fg, bg) = connectionColors(agent.status)
        AppCard {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                val avatar = directoryState.avatarForAgent(agent.id, agent.name)
                MemberAvatar(
                    name = agent.name,
                    url = avatar?.url,
                    cacheKey = avatar?.key,
                    size = 36.dp,
                    shape = RoundedCornerShape(11.dp)
                )
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(agent.name, color = c.ink, fontSize = 14.5.sp, fontWeight = FontWeight.Bold)
                    Text(
                        Labels.displayOrRaw(Labels.agentRoleLabel(agent.role), agent.role) +
                            " · " + agent.departmentName,
                        color = c.ink3,
                        fontSize = 11.5.sp
                    )
                    // Keep the stored slug visible so the mapping never hides the real value.
                    Text(agent.role, color = c.ink3, fontSize = 9.sp, maxLines = 1)
                }
                Pill(Labels.connectionLabel(agent.status), fg, bg)
            }
            Spacer(Modifier.height(8.dp))
            Text(
                agent.provider + " · آخر فحص: " + (agent.lastCheckedAt?.let { Labels.stampLabel(it) } ?: "لسه"),
                color = c.ink3,
                fontSize = 11.sp
            )
            if (agent.capabilities.isNotEmpty()) {
                Spacer(Modifier.height(7.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    agent.capabilities.take(3).forEach { cap ->
                        Box(
                            Modifier
                                .clip(RoundedCornerShape(50))
                                .background(c.neutralBg)
                                .padding(horizontal = 8.dp, vertical = 3.dp)
                        ) {
                            Text(
                                Labels.displayOrRaw(Labels.capabilityLabel(cap), cap),
                                color = c.ink2,
                                fontSize = 10.5.sp
                            )
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(8.dp))
    }
}

@Composable
fun DepartmentsScreen(state: AppState) {
    val agentState by state.agentsVm.state.collectAsState()
    val authState by state.authVm.state.collectAsState()
    val taskState by state.tasksVm.state.collectAsState()
    val c = LocalEgColors.current
    ScreenHead(
        title = "الأقسام",
        sub = "${agentState.departments.size} أقسام نشطة، وكل قسم له وكلاء ومهام مسجّلة عليه."
    )
    if (agentState.loading && agentState.departments.isEmpty()) {
        LoadingBlock()
        return
    }
    if (agentState.error != null) {
        ErrorBlock(agentState.error ?: "") { state.refresh() }
        return
    }
    if (agentState.departments.isEmpty()) {
        EmptyBlock("مفيش أقسام مسجلة على السيرفر.")
        return
    }
    if (authState.member?.role == "OWNER") {
        var adding by remember { mutableStateOf(false) }
        AppButton(if (adding) "إغلاق الفورم" else "＋ قسم جديد", small = true) {
            state.clearFormError()
            adding = !adding
        }
        Spacer(Modifier.height(8.dp))
        if (adding) {
            DepartmentForm(state) { adding = false }
            Spacer(Modifier.height(10.dp))
        }
    }

    agentState.departments.forEach { dept ->
        val deptTasks = taskState.tasks.filter { it.departmentId == dept.id }
        val done = deptTasks.count { it.status == "COMPLETED" }
        val active = deptTasks.count { it.status == "IN_PROGRESS" || it.status == "REVIEW" }
        AppCard {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(34.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(c.accentWash),
                    contentAlignment = Alignment.Center
                ) { Text(dept.nameAr.take(1), color = c.accent, fontSize = 14.sp, fontWeight = FontWeight.Bold) }
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(dept.nameAr, color = c.ink, fontSize = 14.5.sp, fontWeight = FontWeight.Bold)
                    Text(dept.description ?: "—", color = c.ink3, fontSize = 11.5.sp)
                }
                Text(Labels.tasksCount(deptTasks.size), color = c.ink3, fontSize = 11.sp)
            }
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                dept.agents.take(4).forEach { agent ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            Modifier.size(20.dp).clip(CircleShape).background(c.card2),
                            contentAlignment = Alignment.Center
                        ) { Text(agent.name.take(1), color = c.ink2, fontSize = 9.sp) }
                        Spacer(Modifier.width(4.dp))
                        Text(agent.name, color = c.ink2, fontSize = 10.5.sp)
                        Spacer(Modifier.width(6.dp))
                    }
                }
                if (dept.agents.isEmpty()) Text("مفيش وكلاء", color = c.ink3, fontSize = 11.sp)
            }
            Spacer(Modifier.height(8.dp))
            Text(
                when {
                    deptTasks.isEmpty() -> "لسه مفيش مهام على القسم"
                    done == deptTasks.size -> "كل المهام مكتملة"
                    done == 0 && active > 0 -> "${Labels.tasksCount(active)} قيد التنفيذ · لسه ما فيش مهام مكتملة"
                    done == 0 -> "لسه ما فيش مهام مكتملة"
                    else -> "اكتملت $done من ${deptTasks.size}" + if (active > 0) " · ${Labels.tasksCount(active)} قيد التنفيذ" else ""
                },
                color = c.ink3,
                fontSize = 11.sp
            )
        }
        Spacer(Modifier.height(8.dp))
    }
}

@Composable
private fun MembersSection(state: AppState) {
    val agentState by state.agentsVm.state.collectAsState()
    val authState by state.authVm.state.collectAsState()
    val c = LocalEgColors.current
    LaunchedEffect(Unit) { state.loadUsers() }

    var showInactive by remember { mutableStateOf(false) }
    var confirmingDelete by remember { mutableStateOf<String?>(null) }
    val inactiveCount = agentState.users.count { !it.active }

    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text("الفريق", color = c.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
        if (inactiveCount > 0) {
            AppButton(
                if (showInactive) "إخفاء الموقوفين" else "إظهار الموقوفين (" + inactiveCount + ")",
                small = true
            ) { showInactive = !showInactive }
        }
    }
    Spacer(Modifier.height(6.dp))

    when {
        agentState.usersLoading && agentState.users.isEmpty() -> LoadingBlock("بيتم تحميل الأعضاء…")
        agentState.usersError != null -> {
            ErrorBlock(agentState.usersError ?: "") { state.loadUsers(force = true) }
            if (agentState.usersForbidden) {
                Spacer(Modifier.height(6.dp))
                Text(
                    "لو انت داخل بحساب وكيل أو مراجع، القائمة مش هتتعرض. جرّب بحساب المالك أو المنسّق.",
                    color = c.ink3,
                    fontSize = 11.sp,
                    lineHeight = 17.sp
                )
            }
        }
        agentState.users.isEmpty() -> EmptyBlock("مفيش أعضاء في القائمة.")
        else -> {
            val visible = agentState.users.filter { showInactive || it.active }
            if (visible.isEmpty()) {
                EmptyBlock("مفيش أعضاء نشطين. فيه " + inactiveCount + " عضو موقوف — اضغط «إظهار الموقوفين».")
            }
            visible.forEach { member ->
                val owner = member.role == "OWNER"
                AppCard {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(member.displayName.ifBlank { member.email }, color = c.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                            Text(
                                member.email + " · " + Labels.roleLabel(member.role) +
                                    (if (member.active) "" else " · موقوف"),
                                color = if (member.active) c.ink3 else c.red,
                                fontSize = 11.sp,
                                maxLines = 1
                            )
                        }
                        if (authState.member?.role == "OWNER" && !owner) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                AppButton(if (member.active) "إيقاف" else "تفعيل", small = true, enabled = !agentState.formBusy) {
                                    state.setUserActive(member, !member.active)
                                }
                                AppButton("حذف", small = true, enabled = !agentState.formBusy) {
                                    state.clearFormError()
                                    confirmingDelete = member.id
                                }
                            }
                        }
                    }
                    if (confirmingDelete == member.id) {
                        Spacer(Modifier.height(8.dp))
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(c.redWash)
                                .padding(10.dp)
                        ) {
                            Column {
                                Text(
                                    "حذف حساب " + member.displayName + " نهائيًا؟",
                                    color = c.red,
                                    fontSize = 12.5.sp,
                                    fontWeight = FontWeight.Bold
                                )
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    "الحساب مش هينفع يتستخدم تاني، واسمه هيتشال من القائمة ويبقى «حساب محذوف». " +
                                        "الشغل اللي عمله بيفضل في السجل باسم «حساب محذوف».",
                                    color = c.ink2,
                                    fontSize = 11.5.sp,
                                    lineHeight = 18.sp
                                )
                                Spacer(Modifier.height(8.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    AppButton("احذف نهائيًا", small = true, enabled = !agentState.formBusy) {
                                        confirmingDelete = null
                                        state.deleteUser(member)
                                    }
                                    AppButton("إلغاء", small = true) { confirmingDelete = null }
                                }
                            }
                        }
                    }
                    if (authState.member?.role == "OWNER" && !owner) {
                        Spacer(Modifier.height(6.dp))
                        Text("الصلاحية", color = c.ink3, fontSize = 10.5.sp)
                        ChipRow(
                            listOf(
                                "COORDINATOR" to "منسّق",
                                "AGENT" to "وكيل",
                                "REVIEWER" to "مراجع"
                            ),
                            member.role
                        ) { picked ->
                            if (picked != member.role) state.setUserRole(member, picked)
                        }
                    }
                }
                Spacer(Modifier.height(8.dp))
            }
            AppFormError(agentState.formError)
            AppButton("حدّث القائمة", small = true, enabled = !agentState.usersLoading) {
                state.loadUsers(force = true)
            }
            Spacer(Modifier.height(10.dp))
        }
    }
    Spacer(Modifier.height(6.dp))
    Text("الوكلاء", color = c.ink, fontSize = 16.sp, fontWeight = FontWeight.Bold)
    Spacer(Modifier.height(6.dp))
}
