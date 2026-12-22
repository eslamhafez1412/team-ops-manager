package io.github.eslamhafez1412.teamops.ui

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

object Labels {

    fun statusLabel(status: String): String = when (status) {
        "NEW" -> "جديدة"
        "IN_PROGRESS" -> "قيد التنفيذ"
        "REVIEW" -> "بانتظار المراجعة"
        "COMPLETED" -> "مكتملة"
        "BLOCKED" -> "متعثرة"
        else -> status
    }

    fun priorityLabel(priority: String): String = when (priority) {
        "LOW" -> "منخفضة"
        "NORMAL" -> "عادية"
        "HIGH" -> "عالية"
        "URGENT" -> "عاجلة"
        else -> priority
    }

    fun connectionLabel(status: String): String = when (status) {
        "CONNECTED" -> "متصل"
        "DISCONNECTED" -> "منقطع"
        "PLANNED" -> "مخطط"
        "DISABLED" -> "موقوف"
        else -> status
    }

    /** Agent role slugs from config/agents.json. Display only; the stored value is untouched. */
    fun agentRoleLabel(slug: String): String? = when (slug) {
        "general_supervisor_and_coordinator" -> "مشرف عام ومنسّق"
        "creative_growth_partner" -> "شريك إبداعي ونمو"
        "content_and_media" -> "محتوى وميديا"
        "operations" -> "مسؤول التشغيل"
        else -> null
    }

    /** Capability slugs shown on the agent cards. */
    fun capabilityLabel(slug: String): String? = when (slug) {
        "task_routing" -> "توزيع المهام"
        "status_followup" -> "متابعة الحالات"
        "coordination" -> "التنسيق"
        "ideation" -> "العصف الذهني"
        "strategy" -> "الاستراتيجية"
        "marketing" -> "التسويق"
        "growth_planning" -> "خطط النمو"
        "research_support" -> "دعم البحث"
        "analysis" -> "التحليل"
        "content_planning" -> "تخطيط المحتوى"
        "content_production" -> "إنتاج المحتوى"
        "media_support" -> "دعم الميديا"
        "process_documentation" -> "توثيق الإجراءات"
        "operational_planning" -> "تخطيط التشغيل"
        else -> null
    }

    /** The Arabic label when we have one, otherwise the raw slug so nothing is invented. */
    fun displayOrRaw(label: String?, raw: String): String = label ?: raw

    fun roleLabel(role: String): String = when (role) {
        "OWNER" -> "المالك"
        "COORDINATOR" -> "منسّق"
        "AGENT" -> "وكيل"
        "REVIEWER" -> "مراجع"
        else -> role
    }

    fun approvalLabel(status: String): String = when (status) {
        "PENDING" -> "بانتظار قرارك"
        "APPROVED" -> "تمت الموافقة"
        "REJECTED" -> "مرفوض"
        else -> status
    }

    fun tasksCount(count: Int): String = when {
        count == 0 -> "مفيش مهام"
        count == 1 -> "مهمة واحدة"
        count == 2 -> "مهمتان"
        count <= 10 -> "$count مهام"
        else -> "$count مهمة"
    }

    fun requestsCount(count: Int): String = when {
        count == 0 -> "مفيش طلبات"
        count == 1 -> "طلب واحد"
        count == 2 -> "طلبين"
        count <= 10 -> "$count طلبات"
        else -> "$count طلب"
    }

    private val dayFormatter = DateTimeFormatter.ofPattern("d MMMM", Locale("ar"))
    private val timeFormatter = DateTimeFormatter.ofPattern("h:mm a", Locale("ar"))

    private fun parse(iso: String?): Instant? = try {
        if (iso.isNullOrBlank()) null else Instant.parse(iso)
    } catch (error: Exception) {
        null
    }

    fun dayLabel(iso: String?): String {
        val instant = parse(iso) ?: return "—"
        return dayFormatter.format(instant.atZone(ZoneId.systemDefault()))
    }

    fun timeLabel(iso: String?): String {
        val instant = parse(iso) ?: return "—"
        return timeFormatter.format(instant.atZone(ZoneId.systemDefault()))
    }

    fun stampLabel(iso: String?): String {
        if (iso.isNullOrBlank()) return "—"
        return dayLabel(iso) + " · " + timeLabel(iso)
    }

    fun dueLabel(iso: String?): String = if (iso.isNullOrBlank()) "بدون موعد" else "تسليم " + dayLabel(iso)
}

@Composable
fun statusColors(status: String): Pair<Color, Color> {
    val c = LocalEgColors.current
    return when (status) {
        "NEW" -> c.blue to c.blueWash
        "IN_PROGRESS" -> c.amber to c.amberWash
        "REVIEW" -> c.accent to c.accentWash
        "COMPLETED" -> c.accent to c.accentWash
        "BLOCKED" -> c.red to c.redWash
        else -> c.ink3 to c.neutralBg
    }
}

@Composable
fun priorityColors(priority: String): Pair<Color, Color> {
    val c = LocalEgColors.current
    return when (priority) {
        "URGENT" -> c.red to c.redWash
        "HIGH" -> c.amber to c.amberWash
        "LOW" -> c.ink3 to c.neutralBg
        else -> c.ink2 to c.neutralBg
    }
}

@Composable
fun connectionColors(status: String): Pair<Color, Color> {
    val c = LocalEgColors.current
    return when (status) {
        "CONNECTED" -> c.accent to c.accentWash
        "DISCONNECTED" -> c.red to c.redWash
        "DISABLED" -> c.ink3 to c.neutralBg
        else -> c.blue to c.blueWash
    }
}
