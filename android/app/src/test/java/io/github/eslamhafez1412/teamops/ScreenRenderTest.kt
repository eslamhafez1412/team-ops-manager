package io.github.eslamhafez1412.teamops

import android.view.View
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.test.core.app.ApplicationProvider
import io.github.eslamhafez1412.teamops.ui.AppState
import io.github.eslamhafez1412.teamops.ui.AppShell
import io.github.eslamhafez1412.teamops.ui.AppTheme
import io.github.eslamhafez1412.teamops.ui.Route
import io.github.eslamhafez1412.teamops.ui.ThemeId
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Composes every route of the real shell at phone size and forces a measure and layout
 * pass, which is what a device does on the first frame. A nested vertical scroll
 * container throws here instead of on the phone.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [30], qualifiers = "w411dp-h891dp-xhdpi")
class ScreenRenderTest {

    private fun render(route: Route, notice: String? = null) {
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
        val state = AppState(ApplicationProvider.getApplicationContext())
        state.route = route
        if (notice != null) state.showNotice(notice)
        activity.setContent {
            AppTheme(ThemeId.OBSIDIAN) {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                    AppShell(state)
                }
            }
        }
        val decor = activity.window.decorView
        decor.measure(
            View.MeasureSpec.makeMeasureSpec(1080, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(2200, View.MeasureSpec.EXACTLY)
        )
        decor.layout(0, 0, 1080, 2200)
        activity.finish()
    }

    /** His phone is 411dp; a small phone is 360dp, where the filter row is at its limit. */
    @Test
    @Config(sdk = [30], qualifiers = "w360dp-h640dp-xhdpi")
    fun tasksOnASmallPhone() = render(Route.Tasks)

    @Test
    @Config(sdk = [30], qualifiers = "w360dp-h640dp-xhdpi")
    fun overviewOnASmallPhone() = render(Route.Overview)

    /** The banner sits inside the content flow, so it must not change the measured height. */
    @Test
    fun overviewWithABanner() = render(Route.Overview, notice = "البيانات ناقصة أو غلط.")

    @Test
    @Config(sdk = [30], qualifiers = "w360dp-h640dp-xhdpi")
    fun overviewWithABannerOnASmallPhone() = render(Route.Overview, notice = "البيانات ناقصة أو غلط.")

    @Test
    @Config(sdk = [30], qualifiers = "w411dp-h891dp-xhdpi")
    fun tasksOnHisPhone() = render(Route.Tasks)

    @Test
    fun login() = render(Route.Login)

    @Test
    fun overview() = render(Route.Overview)

    @Test
    fun tasks() = render(Route.Tasks)

    @Test
    fun taskDetail() = render(Route.TaskDetail("missing-task"))

    @Test
    fun directory() = render(Route.Directory)

    @Test
    @Config(sdk = [30], qualifiers = "w360dp-h640dp-xhdpi")
    fun directoryOnASmallPhone() = render(Route.Directory)

    @Test
    fun agents() = render(Route.Agents)

    @Test
    fun departments() = render(Route.Departments)

    @Test
    fun audit() = render(Route.Audit)

    @Test
    fun about() = render(Route.About)
}
