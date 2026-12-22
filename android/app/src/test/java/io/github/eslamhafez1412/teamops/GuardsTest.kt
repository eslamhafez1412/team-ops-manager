package io.github.eslamhafez1412.teamops

import io.github.eslamhafez1412.teamops.data.local.SessionGuard
import io.github.eslamhafez1412.teamops.update.Updater
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Two rules that are easy to lose and expensive to lose:
 *
 * - a refresh that was already running when the user signed out must not write its
 *   result back into the cache the sign-out just cleared (SessionGuard);
 * - an update is only installed when the download matches the published SHA-256.
 */
class GuardsTest {

    @Test
    fun workThatStartedBeforeSignOutIsNoLongerCurrent() {
        val started = SessionGuard.snapshot()
        assertTrue(SessionGuard.stillCurrent(started))

        SessionGuard.invalidate()

        assertFalse("a request from the old session must not write", SessionGuard.stillCurrent(started))
        assertTrue(SessionGuard.stillCurrent(SessionGuard.snapshot()))
    }

    @Test
    fun theFileHashIsTheSha256OfItsBytes() {
        val file = File.createTempFile("update", ".apk")
        try {
            file.writeText("abc")
            assertEquals(
                "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
                Updater.hashFile(file)
            )
        } finally {
            file.delete()
        }
    }

    @Test
    fun aDownloadThatDoesNotMatchIsRefused() {
        val expected = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        assertTrue(Updater.matchesSha256(expected, expected.uppercase()))
        assertTrue(Updater.matchesSha256("  $expected  ", expected))
        assertFalse(Updater.matchesSha256(expected, "0000000000000000000000000000000000000000000000000000000000000000"))
        assertFalse("an empty expectation never matches", Updater.matchesSha256("", expected))
        assertFalse("a short string is not a digest", Updater.matchesSha256("abc", "abc"))
    }
}
