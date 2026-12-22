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
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.LaunchedEffect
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
import io.github.eslamhafez1412.teamops.BuildConfig
import io.github.eslamhafez1412.teamops.data.AuditEvent
import io.github.eslamhafez1412.teamops.ui.AppState
import io.github.eslamhafez1412.teamops.ui.vm.taskById
import io.github.eslamhafez1412.teamops.ui.ChipRow
import io.github.eslamhafez1412.teamops.ui.AppButton
import io.github.eslamhafez1412.teamops.ui.AppTextField
import io.github.eslamhafez1412.teamops.ui.AppCard
import io.github.eslamhafez1412.teamops.ui.AppFormError
import io.github.eslamhafez1412.teamops.ui.EmptyBlock
import io.github.eslamhafez1412.teamops.ui.ErrorBlock
import io.github.eslamhafez1412.teamops.ui.Labels
import io.github.eslamhafez1412.teamops.ui.LoadingBlock
import io.github.eslamhafez1412.teamops.ui.LocalEgColors
import io.github.eslamhafez1412.teamops.ui.ScreenHead

private fun actionLabel(action: String): String = when (action) {
    "auth.login" -> "دخل للنظام"
    "task.created" -> "أنشأ مهمة"
    "task.updated" -> "حدّث مهمة"
    "approval.requested" -> "طلب موافقة"
    "approval.approved" -> "وافق على طلب"
    "approval.rejected" -> "رفض طلب"
    "approval.decided" -> "قرر في طلب موافقة"
    "agent.created" -> "أضاف وكيل"
    "agent.updated" -> "حدّث وكيل"
    "agent.disabled" -> "وقّف وكيل"
    "department.created" -> "أضاف قسم"
    "department.updated" -> "حدّث قسم"
    "department.archived" -> "أرشف قسم"
    else -> action
}

private fun entityLabel(entityType: String): String = when (entityType) {
    "task" -> "مهمة"
    "approval" -> "موافقة"
    "agent" -> "وكيل"
    "department" -> "قسم"
    "user" -> "حساب"
    else -> entityType
}

@Composable
fun AuditScreen(state: AppState) {
    val auditState by state.auditVm.state.collectAsState()
    val c = LocalEgColors.current
    var kind by remember { mutableStateOf("all") }

    LaunchedEffect(Unit) { state.loadAudit() }

    ScreenHead(
        title = "سجل التدقيق",
        sub = "كل تغيير في مهمة أو موافقة أو وكيل بيتسجل هنا بفاعله ووقته."
    )

    ChipRow(
        listOf(
            "all" to "الكل",
            "task" to "المهام",
            "approval" to "الموافقات",
            "agent" to "الوكلاء",
            "department" to "الأقسام"
        ),
        kind
    ) { kind = it }

    when {
        auditState.loading && auditState.events.isEmpty() -> LoadingBlock("بيتم تحميل السجل…")
        auditState.error != null -> {
            ErrorBlock(auditState.error ?: "") { state.loadAudit(force = true) }
            if (auditState.forbidden) {
                Spacer(Modifier.height(8.dp))
                Text(
                    "لو انت داخل بحساب وكيل أو مراجع، السجل مش هيتعرض. جرّب بحساب المالك أو المنسّق.",
                    color = c.ink3,
                    fontSize = 11.sp,
                    lineHeight = 17.sp
                )
            }
        }
        auditState.events.isEmpty() -> EmptyBlock("مفيش حركة مسجلة لسه.")
        else -> {
            val filtered = auditState.events.filter { kind == "all" || it.entityType == kind }
            if (filtered.isEmpty()) {
                EmptyBlock("مفيش حركة بالفلتر ده.")
            } else {
                AppCard {
                    filtered.forEach { event ->
                        AuditRow(event, state)
                    }
                }
                Spacer(Modifier.height(10.dp))
                AppButton("حدّث السجل", small = true, enabled = !auditState.loading) {
                    state.loadAudit(force = true)
                }
            }
        }
    }
}

@Composable
private fun AuditRow(event: AuditEvent, state: AppState) {
    val taskState by state.tasksVm.state.collectAsState()
    val c = LocalEgColors.current
    val target = when {
        event.taskId != null -> taskState.taskById(event.taskId)?.title
        event.entityType == "task" -> taskState.taskById(event.entityId)?.title
        else -> null
    } ?: event.detail ?: (entityLabel(event.entityType) + " · " + event.entityId.takeLast(6))

    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(26.dp).clip(CircleShape).background(c.accentWash),
            contentAlignment = Alignment.Center
        ) {
            Text(
                event.actorName.take(1).ifBlank { "ن" },
                color = c.accent,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold
            )
        }
        Spacer(Modifier.width(9.dp))
        Column(Modifier.weight(1f)) {
            Text(
                (event.actorName.ifBlank { "النظام" }) + " · " + actionLabel(event.action),
                color = c.ink,
                fontSize = 12.5.sp
            )
            Text(target, color = c.ink3, fontSize = 11.sp, maxLines = 1)
        }
        Spacer(Modifier.width(6.dp))
        Column(horizontalAlignment = Alignment.End) {
            Text(Labels.timeLabel(event.occurredAt), color = c.ink3, fontSize = 10.5.sp)
            Text(Labels.dayLabel(event.occurredAt), color = c.ink3, fontSize = 9.5.sp)
        }
    }
}

@Composable
fun AboutScreen(state: AppState) {
    val authState by state.authVm.state.collectAsState()
    val updateState by state.updateVm.state.collectAsState()
    val c = LocalEgColors.current
    ScreenHead(title = "عن التطبيق", sub = "Team Ops Manager — مدير الشركة بالوكلاء.")
    AppCard {
        AboutRow("الحساب", (authState.member?.displayName ?: "—") + " · " + Labels.roleLabel(authState.member?.role ?: ""))
        AboutRow("السيرفر", "api.example.com")
        AboutRow("النسخة", BuildConfig.VERSION_NAME + " (" + BuildConfig.VERSION_CODE + ")")
        AboutRow("الثيم", state.theme.label)
    }
    Spacer(Modifier.height(10.dp))
    AppCard {
        Text("تحديث التطبيق", color = c.ink, fontSize = 13.5.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(4.dp))
        Text(
            "التطبيق بيفحص التحديث لوحده كل مرة يرجع للمقدمة. لو عايز تتأكد بنفسك، دوس الزرار.",
            color = c.ink2,
            fontSize = 11.5.sp,
            lineHeight = 18.sp
        )
        val status = updateState.status
        if (status != null) {
            Spacer(Modifier.height(6.dp))
            Text(status, color = c.ink, fontSize = 12.sp, lineHeight = 18.sp)
        }
        Spacer(Modifier.height(8.dp))
        val diag = updateState.diagnostic
        if (diag != null) {
            Spacer(Modifier.height(8.dp))
            Text("تشخيص الفحص", color = c.ink3, fontSize = 10.5.sp)
            Text(
                "الرابط: " + diag.manifestUrl + "\n" +
                    "HTTP: " + diag.httpStatus + "\n" +
                    "النسخة في المانيفست: " + diag.parsedVersionCode + " (" + diag.parsedVersionName + ")\n" +
                    "النسخة الشغالة: " + diag.runningVersionCode + " (" + diag.runningVersionName + ")\n" +
                    "ملاحظة: " + diag.note,
                color = c.ink2,
                fontSize = 10.sp,
                lineHeight = 15.sp
            )
        }
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (updateState.version != null) {
                AppButton(
                    if (updateState.busy) "بيتم…" else "نزّل وثبّت " + (updateState.version ?: ""),
                    primary = true,
                    small = true,
                    enabled = !updateState.busy
                ) { state.downloadUpdate() }
            }
            AppButton(
                if (updateState.busy) "بيتم الفحص…" else "تحقق من التحديث",
                small = true,
                enabled = !updateState.busy
            ) { state.checkForUpdate(manual = true) }
        }
    }
    Spacer(Modifier.height(10.dp))
    AppCard {
        Text(
            "التطبيق بيقرأ ويكتب على سيرفر الشركة مباشرة. مفيش بيانات تجريبية جوّه التطبيق.",
            color = c.ink2,
            fontSize = 12.sp,
            lineHeight = 20.sp
        )
    }
    Spacer(Modifier.height(10.dp))
    PasswordCard(state)

    Spacer(Modifier.height(10.dp))
    AppCard {
        Text("الحساب", color = c.ink, fontSize = 13.5.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(4.dp))
        Text(
            "تسجيل الخروج بيمسح التوكن من الجهاز ويرجّعك لشاشة الدخول، ومش بيسيب أي حاجة من الجلسة.",
            color = c.ink2,
            fontSize = 11.5.sp,
            lineHeight = 18.sp
        )
        Spacer(Modifier.height(8.dp))
        AppButton("تسجيل الخروج", small = true) { state.signOut() }
    }
}

@Composable
private fun AboutRow(label: String, value: String) {
    val c = LocalEgColors.current
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
        Text(label, color = c.ink3, fontSize = 12.sp, modifier = Modifier.width(80.dp))
        Text(value, color = c.ink, fontSize = 12.sp)
    }
}

@Composable
private fun PasswordCard(state: AppState) {
    val authState by state.authVm.state.collectAsState()
    val c = LocalEgColors.current
    var open by remember { mutableStateOf(false) }
    var currentPassword by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }

    AppCard {
        Text("كلمة السر", color = c.ink, fontSize = 13.5.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(4.dp))
        Text(
            if (open) "10 حروف على الأقل، وفيها حرف ورقم. التغيير بيقفل أي جلسة تانية مفتوحة."
            else "تقدر تغيّر كلمة سر حسابك من هنا.",
            color = c.ink2,
            fontSize = 11.5.sp,
            lineHeight = 18.sp
        )
        if (!open) {
            Spacer(Modifier.height(8.dp))
            AppButton("تغيير كلمة السر", small = true) {
                state.clearFormError()
                open = true
            }
            return@AppCard
        }
        Spacer(Modifier.height(8.dp))
        AppTextField("كلمة السر الحالية", currentPassword, { currentPassword = it }, isPassword = true)
        Spacer(Modifier.height(8.dp))
        AppTextField("كلمة السر الجديدة", newPassword, { newPassword = it }, isPassword = true)
        Spacer(Modifier.height(8.dp))
        AppTextField("تأكيد كلمة السر الجديدة", confirmPassword, { confirmPassword = it }, isPassword = true)
        AppFormError(authState.formError)
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AppButton(
                if (authState.formBusy) "بيتم التغيير…" else "غيّر كلمة السر",
                primary = true,
                small = true,
                enabled = !authState.formBusy && currentPassword.isNotBlank() &&
                    newPassword.isNotBlank() && confirmPassword.isNotBlank()
            ) {
                state.changePassword(currentPassword, newPassword, confirmPassword)
                if (authState.formError == null) {
                    currentPassword = ""
                    newPassword = ""
                    confirmPassword = ""
                    open = false
                }
            }
            AppButton("إلغاء", small = true) {
                state.clearFormError()
                currentPassword = ""
                newPassword = ""
                confirmPassword = ""
                open = false
            }
        }
    }
}
