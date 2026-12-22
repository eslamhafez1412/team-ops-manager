# Team Ops Manager — Android

Native Android client: Kotlin + Jetpack Compose, Arabic RTL, Room for the local
database and WorkManager for the sync queue.

## Build

- JDK 17 and Android SDK 35.
- `gradle :app:assembleDebug` (or open `android/` in Android Studio).
- `gradle :app:testDebugUnitTest` runs the JVM tests: startup path, screen render and
  the screenshot test that draws the real shell into a bitmap.

The API base URL and the update manifest URL are `buildConfigField`s in
`app/build.gradle.kts`. Point them at your own deployment; release signing reads a
keystore path from the environment, so nothing is signed by accident in CI.

## How it talks to the server

`data/Api.kt` is the only place that knows HTTP. Access tokens live in
`data/TokenStore.kt` (encrypted preferences), and a `401` triggers one refresh attempt
before the user sees a login screen.

## Offline behaviour

Every read comes from Room, and every write goes to Room first with a pending marker.
`sync/SyncWorker.kt` drains the queue when the device has network, and a version clash
from the server is kept for review instead of being dropped.

Room is a cache with a queue, not a source of authority: permissions are checked on the
server for every request.

## Screens

Overview, Tasks (board and detail), Directory (read-only mirror of the external office),
Agents, Departments, Audit, Forms and Login. The tab row, theme and Arabic labels live in
`ui/Components.kt`, `ui/Theme.kt` and `ui/Labels.kt`.
