package io.github.eslamhafez1412.teamops.data.local

/**
 * Sign-out bumps the generation. Work that started before the bump belongs to a session
 * that no longer exists, so a request that finishes afterwards must not write its result
 * back into the cache the sign-out just cleared.
 */
object SessionGuard {

    @Volatile
    private var generation = 0

    fun snapshot(): Int = generation

    fun invalidate(): Int {
        generation += 1
        return generation
    }

    fun stillCurrent(snapshot: Int): Boolean = snapshot == generation
}
