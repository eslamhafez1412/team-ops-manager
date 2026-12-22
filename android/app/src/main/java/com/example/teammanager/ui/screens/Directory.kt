package com.example.teammanager.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.teammanager.data.DirectoryMember
import com.example.teammanager.data.DirectoryTaskItem
import com.example.teammanager.ui.AppState
import com.example.teammanager.ui.AppButton
import com.example.teammanager.ui.AppCard
import com.example.teammanager.ui.EmptyBlock
import com.example.teammanager.ui.ErrorBlock
import com.example.teammanager.ui.Labels
import com.example.teammanager.ui.LoadingBlock
import com.example.teammanager.ui.LocalEgColors
import com.example.teammanager.ui.MemberAvatar
import com.example.teammanager.ui.Pill
import com.example.teammanager.ui.ScreenHead
import com.example.teammanager.ui.SectionHead
import com.example.teammanager.ui.statusColors

/**
 * The office (Directory) as the Manager sees it: read-only. The office owns every
 * value on this screen; the Manager only mirrors what the last sync brought.
 */
@Composable
fun DirectoryScreen(state: AppState) {
    val directoryState by state.directoryVm.state.collectAsState()
    val c = LocalEgColors.current
    LaunchedEffect(Unit) { state.loadDirectory() }

    ScreenHead(
        title = "الدليل",
        sub = "الأعضاء والمهام زي ما هما في الدليل. الدليل هو المصدر، والتطبيق بيعرضهم للقراءة بس."
    )

    if (directoryState.forbidden) {
        EmptyBlock("بيانات الدليل متاحة للمالك والمنسّق بس.")
        return
    }

    val office = directoryState.office
    if (office == null) {
        if (directoryState.loading) {
            LoadingBlock("بيتم تحميل بيانات الدليل…")
        } else if (directoryState.error != null) {
            ErrorBlock(directoryState.error ?: "") { state.loadDirectory(true) }
        } else {
            EmptyBlock("لسه مفيش بيانات متاحة من الدليل.")
        }
        return
    }

    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        StatBox("${office.members.size}", "عضو في الدليل", Modifier.weight(1f))
        StatBox("${office.tasks.size}", "مهمة من الدليل", Modifier.weight(1f))
        StatBox("${office.tasks.count { it.statusCode == "done" }}", "خلصت", Modifier.weight(1f))
    }
    Spacer(Modifier.height(6.dp))
    Text(
        "آخر مزامنة: " + Labels.stampLabel(office.fetchedAt) + " · rev " + office.rev,
        color = c.ink3,
        fontSize = 11.sp
    )
    Spacer(Modifier.height(6.dp))
    AppButton(
        text = if (directoryState.loading) "بيتم التحديث…" else "حدّث من الدليل",
        small = true,
        enabled = !directoryState.loading
    ) { state.loadDirectory(true) }
    Spacer(Modifier.height(6.dp))
    val error = directoryState.error
    if (error != null) {
        Text(error, color = c.red, fontSize = 12.sp)
        Spacer(Modifier.height(6.dp))
    }

    SectionHead("الأعضاء (${office.members.size})")
    if (office.members.isNotEmpty() && office.members.all { it.title == null }) {
        Text(
            "الدليل لسه بيبعت الاسم والدور بس — الوظيفة والصورة محتاجين تحديث من ناحية الدليل.",
            color = c.ink3,
            fontSize = 11.5.sp,
            lineHeight = 18.sp
        )
        Spacer(Modifier.height(8.dp))
    }
    office.members.forEach { member ->
        MemberCard(member)
        Spacer(Modifier.height(8.dp))
    }

    SectionHead("مهام الدليل (${office.tasks.size})")
    if (office.tasks.isEmpty()) {
        EmptyBlock("الدليل مفيهوش مهام متزامنة دلوقتي.")
    } else {
        office.tasks.forEach { task ->
            DirectoryTaskCard(task)
            Spacer(Modifier.height(8.dp))
        }
    }
}

@Composable
private fun MemberCard(member: DirectoryMember) {
    val c = LocalEgColors.current
    AppCard {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            MemberAvatar(
                name = member.name,
                url = member.avatarUrl,
                cacheKey = com.example.teammanager.ui.Avatars.key(member.id, member.avatarVersion),
                size = 42.dp
            )
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(member.name, color = c.ink, fontSize = 14.5.sp, fontWeight = FontWeight.Bold)
                val title = member.title
                if (title != null) {
                    Spacer(Modifier.height(2.dp))
                    Text(title, color = c.accent, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
                if (member.roles.isNotEmpty()) {
                    Spacer(Modifier.height(3.dp))
                    Text(member.roles.joinToString(" · "), color = c.ink2, fontSize = 11.5.sp)
                }
                if (member.departments.isNotEmpty()) {
                    Text(member.departments.joinToString(" · "), color = c.ink3, fontSize = 10.5.sp)
                }
            }
            Spacer(Modifier.width(8.dp))
            when {
                !member.active -> Pill("موقوف", c.ink3, c.neutralBg)
                member.linkedTo != null -> Pill("مربوط", c.accent, c.accentWash)
                else -> Pill("من غير حساب", c.ink3, c.neutralBg)
            }
        }
    }
}

@Composable
private fun DirectoryTaskCard(task: DirectoryTaskItem) {
    val c = LocalEgColors.current
    val (fg, bg) = statusColors(statusKey(task.statusCode))
    AppCard {
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Pill(task.status, fg, bg)
            Text(Labels.dueLabel(task.dueAt), color = c.ink3, fontSize = 11.sp)
        }
        Spacer(Modifier.height(6.dp))
        Text(task.title, color = c.ink, fontSize = 14.sp, fontWeight = FontWeight.Bold, lineHeight = 21.sp)
        Spacer(Modifier.height(3.dp))
        Text(
            "المسؤول: " + task.assigneeName.ifBlank { "مش محدد" },
            color = c.ink3,
            fontSize = 11.5.sp
        )
        val project = task.project
        if (project != null) {
            Text("المشروع: " + project, color = c.ink3, fontSize = 11.sp)
        }
    }
}

private fun statusKey(code: String): String = when (code.lowercase()) {
    "new" -> "NEW"
    "in_progress", "progress" -> "IN_PROGRESS"
    "review" -> "REVIEW"
    "done", "completed" -> "COMPLETED"
    "blocked" -> "BLOCKED"
    else -> ""
}
