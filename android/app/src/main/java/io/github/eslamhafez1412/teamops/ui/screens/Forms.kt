package io.github.eslamhafez1412.teamops.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.eslamhafez1412.teamops.ui.AppState
import io.github.eslamhafez1412.teamops.ui.ChipRow
import io.github.eslamhafez1412.teamops.ui.AppButton
import io.github.eslamhafez1412.teamops.ui.AppCard
import io.github.eslamhafez1412.teamops.ui.AppFormError
import io.github.eslamhafez1412.teamops.ui.AppTextField
import io.github.eslamhafez1412.teamops.ui.LocalEgColors

@Composable
fun TaskForm(state: AppState, onClose: () -> Unit) {
    val taskState by state.tasksVm.state.collectAsState()
    val agentState by state.agentsVm.state.collectAsState()
    val c = LocalEgColors.current
    var title by remember { mutableStateOf("") }
    var departmentId by remember { mutableStateOf("") }
    var agentId by remember { mutableStateOf("") }
    var deliverable by remember { mutableStateOf("") }
    var criteria by remember { mutableStateOf("") }
    var approval by remember { mutableStateOf(false) }

    val departments = taskState.departments
    val agents = agentState.agents.filter { departmentId.isNotBlank() && it.departmentId == departmentId }

    AppCard {
        Text("مهمة جديدة", color = c.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        AppTextField("عنوان المهمة", title, { title = it })
        Spacer(Modifier.height(8.dp))

        Text("القسم", color = c.ink2, fontSize = 12.sp, fontWeight = FontWeight.Medium)
        ChipRow(
            departments.map { it.id to it.nameAr },
            departmentId
        ) { picked ->
            departmentId = picked
            agentId = ""
        }
        if (departments.isEmpty()) {
            Text("مفيش أقسام متاحة.", color = c.ink3, fontSize = 11.5.sp)
        }

        Text("الوكيل المسؤول", color = c.ink2, fontSize = 12.sp, fontWeight = FontWeight.Medium)
        ChipRow(agents.map { it.id to it.name }, agentId) { agentId = it }
        if (departmentId.isNotBlank() && agents.isEmpty()) {
            Text("مفيش وكلاء في القسم ده.", color = c.ink3, fontSize = 11.5.sp)
        }

        Spacer(Modifier.height(8.dp))
        AppTextField("المطلوب تسليمه", deliverable, { deliverable = it }, singleLine = false)
        Spacer(Modifier.height(8.dp))
        AppTextField("معايير القبول (سطر لكل معيار)", criteria, { criteria = it }, singleLine = false)
        Spacer(Modifier.height(6.dp))

        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(
                checked = approval,
                onCheckedChange = { approval = it },
                colors = CheckboxDefaults.colors(checkedColor = c.accent, uncheckedColor = c.line2)
            )
            Text("محتاجة موافقة المالك قبل الإغلاق", color = c.ink2, fontSize = 12.sp)
        }

        AppFormError(taskState.formError)
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AppButton(
                if (taskState.formBusy) "بيتم الحفظ…" else "احفظ المهمة",
                primary = true,
                small = true,
                enabled = !taskState.formBusy && title.isNotBlank() && departmentId.isNotBlank() &&
                    agentId.isNotBlank() && deliverable.isNotBlank() && criteria.isNotBlank()
            ) {
                state.addTask(
                    title = title.trim(),
                    departmentId = departmentId,
                    agentId = agentId,
                    deliverable = deliverable.trim(),
                    criteria = criteria.split("\n").map { it.trim() }.filter { it.isNotEmpty() },
                    approvalRequired = approval,
                    onDone = onClose
                )
            }
            AppButton("إلغاء", small = true) {
                state.clearFormError()
                onClose()
            }
        }
    }
}

@Composable
fun DepartmentForm(state: AppState, onClose: () -> Unit) {
    val agentState by state.agentsVm.state.collectAsState()
    val c = LocalEgColors.current
    var name by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    AppCard {
        Text("قسم جديد", color = c.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        AppTextField("اسم القسم", name, { name = it })
        Spacer(Modifier.height(8.dp))
        AppTextField("الوصف", description, { description = it }, singleLine = false)
        AppFormError(agentState.formError)
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AppButton(
                if (agentState.formBusy) "بيتم الحفظ…" else "احفظ القسم",
                primary = true,
                small = true,
                enabled = !agentState.formBusy && name.isNotBlank()
            ) { state.addDepartment(name.trim(), description.trim().ifBlank { null }, onClose) }
            AppButton("إلغاء", small = true) {
                state.clearFormError()
                onClose()
            }
        }
    }
}

@Composable
fun AgentForm(state: AppState, onClose: () -> Unit) {
    val agentState by state.agentsVm.state.collectAsState()
    val c = LocalEgColors.current
    var slug by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var provider by remember { mutableStateOf("") }
    var role by remember { mutableStateOf("") }
    var departmentId by remember { mutableStateOf("") }
    AppCard {
        Text("وكيل جديد", color = c.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        AppTextField("المعرّف (حروف وأرقام وشرطات، اختياري)", slug, { slug = it })
        Spacer(Modifier.height(8.dp))
        AppTextField("الاسم", name, { name = it })
        Spacer(Modifier.height(8.dp))
        AppTextField("المزوّد", provider, { provider = it })
        Spacer(Modifier.height(8.dp))
        AppTextField("الدور", role, { role = it })
        Spacer(Modifier.height(8.dp))
        Text("القسم", color = c.ink2, fontSize = 12.sp, fontWeight = FontWeight.Medium)
        ChipRow(agentState.departments.map { it.id to it.nameAr }, departmentId) { departmentId = it }
        AppFormError(agentState.formError)
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AppButton(
                if (agentState.formBusy) "بيتم الحفظ…" else "احفظ الوكيل",
                primary = true,
                small = true,
                enabled = !agentState.formBusy && name.isNotBlank() && provider.isNotBlank() &&
                    role.isNotBlank() && departmentId.isNotBlank()
            ) { state.addAgent(slug.trim(), name.trim(), provider.trim(), role.trim(), departmentId, onClose) }
            AppButton("إلغاء", small = true) {
                state.clearFormError()
                onClose()
            }
        }
    }
}

@Composable
fun MemberForm(state: AppState, onClose: () -> Unit) {
    val agentState by state.agentsVm.state.collectAsState()
    val c = LocalEgColors.current
    var displayName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var role by remember { mutableStateOf("AGENT") }
    var password by remember { mutableStateOf("") }
    AppCard {
        Text("عضو جديد", color = c.ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(4.dp))
        Text(
            "الصلاحية: منسّق أو وكيل أو مراجع. المالك مش بيضاف من هنا.",
            color = c.ink3,
            fontSize = 11.sp
        )
        Spacer(Modifier.height(8.dp))
        AppTextField("الاسم", displayName, { displayName = it })
        Spacer(Modifier.height(8.dp))
        AppTextField("البريد الإلكتروني", email, { email = it })
        Spacer(Modifier.height(8.dp))
        Text("الصلاحية", color = c.ink2, fontSize = 12.sp, fontWeight = FontWeight.Medium)
        ChipRow(
            listOf("COORDINATOR" to "منسّق", "AGENT" to "وكيل", "REVIEWER" to "مراجع"),
            role
        ) { role = it }
        AppTextField("كلمة سر مبدئية", password, { password = it }, isPassword = true)
        AppFormError(agentState.formError)
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AppButton(
                if (agentState.formBusy) "بيتم الحفظ…" else "احفظ العضو",
                primary = true,
                small = true,
                enabled = !agentState.formBusy && displayName.isNotBlank() && email.isNotBlank() && password.length >= 8
            ) {
                state.addMember(displayName.trim(), email.trim(), role, password, onClose)
            }
            AppButton("إلغاء", small = true) {
                state.clearFormError()
                onClose()
            }
        }
    }
}

/**
 * The approval route requires a non-empty decisionNote, so a decision is a small
 * two-step action: choose approve or reject, then write the reason.
 */
@Composable
fun ApprovalDecision(state: AppState, approvalId: String) {
    val taskState by state.tasksVm.state.collectAsState()
    val c = LocalEgColors.current
    var choice by remember { mutableStateOf<Boolean?>(null) }
    var note by remember { mutableStateOf("") }

    if (choice == null) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AppButton("موافقة", primary = true, small = true, enabled = !taskState.busy) { choice = true }
            AppButton("رفض", small = true, enabled = !taskState.busy) { choice = false }
        }
        return
    }

    Column(Modifier.fillMaxWidth()) {
        Text(
            if (choice == true) "سبب الموافقة (مطلوب)" else "سبب الرفض (مطلوب)",
            color = c.ink2,
            fontSize = 11.5.sp
        )
        Spacer(Modifier.height(4.dp))
        AppTextField("", note, { note = it }, singleLine = false, placeholder = "اكتب السبب هنا")
        Spacer(Modifier.height(6.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AppButton(
                if (taskState.busy) "بيتم…" else "تأكيد",
                primary = true,
                small = true,
                enabled = !taskState.busy && note.isNotBlank()
            ) {
                state.decide(approvalId, choice == true, note.trim())
                choice = null
                note = ""
            }
            AppButton("إلغاء", small = true) {
                choice = null
                note = ""
            }
        }
    }
}
