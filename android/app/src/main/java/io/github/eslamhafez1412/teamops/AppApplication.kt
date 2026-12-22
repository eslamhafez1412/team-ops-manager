package io.github.eslamhafez1412.teamops

import android.app.Application

/**
 * Installs the crash recorder before any activity or class of the UI is touched,
 * so even a failure while loading the first screen leaves a readable report.
 */
class AppApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        CrashLog.install(this)
    }
}
