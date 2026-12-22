package io.github.eslamhafez1412.teamops

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.view.View
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.test.core.app.ApplicationProvider
import io.github.eslamhafez1412.teamops.data.Agent
import io.github.eslamhafez1412.teamops.data.DirectoryOffice
import io.github.eslamhafez1412.teamops.data.TaskItem
import io.github.eslamhafez1412.teamops.ui.AppState
import io.github.eslamhafez1412.teamops.ui.Avatars
import io.github.eslamhafez1412.teamops.ui.AppShell
import io.github.eslamhafez1412.teamops.ui.AppTheme
import io.github.eslamhafez1412.teamops.ui.Route
import io.github.eslamhafez1412.teamops.ui.ThemeId
import io.github.eslamhafez1412.teamops.ui.vm.AgentsUiState
import io.github.eslamhafez1412.teamops.ui.vm.DirectoryUiState
import io.github.eslamhafez1412.teamops.ui.vm.TasksUiState
import org.json.JSONObject
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream

/**
 * Draws the real shell into a bitmap so the office screen can be looked at without a
 * phone. The data is the office response captured from the live API, not a fixture
 * invented for the test.
 *
 * Photos are the one thing a JVM test cannot fetch: the avatar link needs the office's
 * key, and it is not in this repository. The test therefore puts a stand-in photo in
 * the same cache the app fills from the network, so what it draws is the real card
 * deciding between "photo" and "initial", not a mocked screen. The bytes in production
 * come from the avatar link the office hands out.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [30], qualifiers = "w411dp-h891dp-xhdpi")
class ScreenshotTest {

    private fun office(): DirectoryOffice? {
        val raw = javaClass.classLoader!!.getResourceAsStream("directory-preview.json")
            ?.bufferedReader()?.use { it.readText() } ?: return null
        return DirectoryOffice.from(JSONObject(raw))
    }

    /**
     * Stand-in photos for the members the office says it has a picture for, keyed the
     * same way the app keys them: member id plus the photo version the office sent.
     */
    private fun seedPhotos(office: DirectoryOffice) {
        office.members.forEachIndexed { index, member ->
            val key = Avatars.key(member.id, member.avatarVersion)
            Avatars.seed(key, standInPhoto(index))
        }
    }

    private fun standInPhoto(index: Int): Bitmap {
        val size = 160
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        val palettes = arrayOf(
            intArrayOf(0xFF3E7BFA.toInt(), 0xFF1B2A4A.toInt()),
            intArrayOf(0xFF2FBF71.toInt(), 0xFF123A28.toInt()),
            intArrayOf(0xFFE0A458.toInt(), 0xFF4A2F12.toInt()),
            intArrayOf(0xFFB06AB3.toInt(), 0xFF2A1233.toInt())
        )
        val colors = palettes[index % palettes.size]
        paint.shader = LinearGradient(0f, 0f, size.toFloat(), size.toFloat(), colors[0], colors[1], Shader.TileMode.CLAMP)
        canvas.drawRect(0f, 0f, size.toFloat(), size.toFloat(), paint)
        paint.shader = null
        paint.color = 0x33FFFFFF
        canvas.drawCircle(size * 0.5f, size * 0.38f, size * 0.16f, paint)
        canvas.drawCircle(size * 0.5f, size * 0.86f, size * 0.26f, paint)
        return bitmap
    }

    private fun capture(
        name: String,
        widthPx: Int,
        heightPx: Int,
        route: Route = Route.Directory,
        withAgents: Boolean = false,
        task: TaskItem? = null
    ): Boolean {
        val office = office() ?: return false
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
        val state = AppState(ApplicationProvider.getApplicationContext())
        state.directoryVm.seed(DirectoryUiState(office = office, loaded = true))
        if (withAgents) state.agentsVm.seed(AgentsUiState(agents = sampleAgents(office)))
        if (task != null) state.tasksVm.seed(TasksUiState(tasks = listOf(task)))
        seedPhotos(office)
        state.route = route
        activity.setContent {
            AppTheme(ThemeId.OBSIDIAN) {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                    AppShell(state)
                }
            }
        }
        val decor = activity.window.decorView
        decor.measure(
            View.MeasureSpec.makeMeasureSpec(widthPx, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(heightPx, View.MeasureSpec.EXACTLY)
        )
        decor.layout(0, 0, widthPx, heightPx)
        val bitmap = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
        decor.draw(Canvas(bitmap))
        val out = File("build/screenshots").apply { mkdirs() }
        FileOutputStream(File(out, name)).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        dump(name, bitmap)
        activity.finish()
        return true
    }

    /**
     * The agents the app already holds, paired to office members the same way the
     * screen pairs them: by the agent id the office stores, then by name.
     */
    private fun sampleAgents(office: DirectoryOffice): List<Agent> = office.members
        .filter { it.agentId != null || it.name.isNotBlank() }
        .map { member ->
            Agent(
                id = member.agentId ?: member.name.lowercase(),
                name = member.name,
                provider = member.kind ?: "office",
                role = member.roles.firstOrNull() ?: "member",
                status = if (member.active) "PLANNED" else "DISCONNECTED",
                departmentId = "d1",
                departmentName = member.departments.firstOrNull() ?: "Operations",
                capabilities = emptyList(),
                lastCheckedAt = null
            )
        }

    /** The screen exactly as the phone shows it. */
    @Test
    fun officeOnHisPhone() {
        capture("office-phone.png", 1080, 2200)
    }

    /** The same screen on one tall canvas, so every member and every task is visible. */
    @Test
    @Config(sdk = [30], qualifiers = "w411dp-h2400dp-xhdpi")
    fun officeFullPage() {
        capture("office-full.png", 1080, 6300)
    }

    /** The agents tab, where the same members appear as the team's agents. */
    @Test
    @Config(sdk = [30], qualifiers = "w411dp-h2400dp-xhdpi")
    fun agentsFullPage() {
        capture("agents-full.png", 1080, 4200, route = Route.Agents, withAgents = true)
    }

    /** One task, in review, so the status buttons the workflow allows are visible. */
    @Test
    @Config(sdk = [30], qualifiers = "w411dp-h1600dp-xhdpi")
    fun taskDetailWithStatusControls() {
        capture("task-detail.png", 1080, 3400, route = Route.TaskDetail("t-1"), task = sampleTask())
    }

    private fun sampleTask(): TaskItem = TaskItem(
        id = "t-1",
        title = "نشر التقرير الربع سنوي",
        description = "مهمة من الدليل، مربوطة بالوكيل المسؤول عنها.",
        departmentId = "d1",
        departmentName = "التشغيل",
        assigneeAgentId = "writer",
        assigneeAgentName = "Writer",
        assigneeAgentStatus = "PLANNED",
        assignedUserName = "Sara",
        status = "REVIEW",
        priority = "HIGH",
        dueAt = "2026-12-20T10:00:00.000Z",
        deliverable = "نسخة محدثة من التقرير مع سجل التغييرات.",
        acceptanceCriteria = listOf("التقرير يتبني من غير أخطاء", "السجل يوضح كل تعديل اتعمل"),
        evidence = emptyList(),
        ownerApprovalRequired = false,
        createdAt = "2026-12-17T09:00:00.000Z",
        updatedAt = "2026-12-18T09:00:00.000Z"
    )

    /**
     * The capture also goes to the job log, chunked, so it can be collected from a CI
     * run that has no artifact step of its own.
     */
    private fun dump(name: String, bitmap: Bitmap) {
        val buffer = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, buffer)
        val bytes = buffer.toByteArray()
        val encoded = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
        println("SCREENSHOT_BEGIN " + name + " bytes=" + bytes.size + " chars=" + encoded.length)
        var index = 0
        while (index < encoded.length) {
            val end = minOf(index + 1500, encoded.length)
            println("SHOT:" + encoded.substring(index, end))
            index = end
        }
        println("SCREENSHOT_END " + name)
    }
}
