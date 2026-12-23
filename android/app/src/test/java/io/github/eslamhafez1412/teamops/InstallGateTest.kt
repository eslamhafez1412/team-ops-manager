package io.github.eslamhafez1412.teamops

import android.content.Context
import android.provider.Settings
import androidx.test.core.app.ApplicationProvider
import io.github.eslamhafez1412.teamops.update.Updater
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * The update flow asks one question before it starts an install, and it has to be the
 * per-app "install unknown apps" permission.
 *
 * The setting below is the global "unknown sources" toggle that API 26 replaced. The app
 * used to read it as a fallback, which meant it could answer "yes" while the per-app
 * permission was off: the flow then fired the install intent into a system refusal instead
 * of sending the person to the switch that unblocks them. The test sets that toggle to the
 * value that used to open the gate and proves it no longer decides anything.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class InstallGateTest {

    private val context: Context get() = ApplicationProvider.getApplicationContext()

    @Suppress("DEPRECATION")
    @Test
    fun thePerAppPermissionAloneDecidesAnInstall() {
        Settings.Secure.putInt(context.contentResolver, Settings.Secure.INSTALL_NON_MARKET_APPS, 1)

        shadowOf(context.packageManager).setCanRequestPackageInstalls(false)
        assertFalse(
            "the per-app permission is off, so the flow must send the person to the settings screen",
            Updater.canInstall(context)
        )

        shadowOf(context.packageManager).setCanRequestPackageInstalls(true)
        assertTrue(
            "the per-app permission is on, so the install may start",
            Updater.canInstall(context)
        )
    }
}
