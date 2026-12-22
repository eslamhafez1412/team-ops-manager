package io.github.eslamhafez1412.teamops

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import io.github.eslamhafez1412.teamops.data.Api
import io.github.eslamhafez1412.teamops.data.TokenStore
import io.github.eslamhafez1412.teamops.sync.SyncAction
import io.github.eslamhafez1412.teamops.sync.adoptStoredSession
import io.github.eslamhafez1412.teamops.sync.syncActionFor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The worker runs with the app closed, so the session it needs is not in memory yet.
 * It must load the refresh token itself; otherwise every expired access token ends in
 * a 401 it cannot renew, and a queued change would be marked as refused.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class SyncSessionTest {

    private val context: Context get() = ApplicationProvider.getApplicationContext()

    @Test
    fun theWorkerAdoptsTheStoredRefreshToken() {
        val store = TokenStore(context)
        store.token = "access-1"
        store.refreshToken = "refresh-1"
        Api.refreshToken = null

        adoptStoredSession(store)

        assertEquals("refresh-1", Api.refreshToken)
        store.clearSession()
        Api.refreshToken = null
    }

    @Test
    fun anUnauthenticatedCallIsNotARefusal() {
        assertEquals(SyncAction.SESSION_EXPIRED, syncActionFor(401))
        assertNotEquals(SyncAction.CONFLICT, syncActionFor(401))
        assertNotEquals(SyncAction.REFUSED, syncActionFor(401))
    }

    @Test
    fun theRestOfTheStatusCodesKeepTheirMeaning() {
        assertEquals(SyncAction.CONFLICT, syncActionFor(409))
        assertEquals(SyncAction.REFUSED, syncActionFor(400))
        assertEquals(SyncAction.REFUSED, syncActionFor(403))
        assertEquals(SyncAction.REFUSED, syncActionFor(404))
        assertEquals(SyncAction.RETRY, syncActionFor(0))
        assertEquals(SyncAction.RETRY, syncActionFor(500))
        assertEquals(SyncAction.RETRY, syncActionFor(503))
    }
}
