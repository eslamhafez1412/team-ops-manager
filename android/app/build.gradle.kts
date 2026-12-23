import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.ksp)
}

// Both URLs are overridable from the command line, so a local run needs no edit:
//   gradle :app:assembleDebug -Papp.apiBaseUrl=http://192.168.1.10:3000
val apiBaseUrl = (project.findProperty("app.apiBaseUrl") as String?)
    ?: "https://api.example.com"
val updateManifestUrl = (project.findProperty("app.updateManifestUrl") as String?)
    ?: "https://example.com/app-update.json"
val sentryDsn = (project.findProperty("app.sentryDsn") as String?) ?: ""
val keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")

android {
    namespace = "io.github.eslamhafez1412.teamops"
    compileSdk = 35
    defaultConfig {
        applicationId = "io.github.eslamhafez1412.teamops"
        minSdk = 26
        targetSdk = 35
        versionCode = 3
        versionName = "1.0.3"
        buildConfigField("String", "API_BASE_URL", "\"$apiBaseUrl\"")
        buildConfigField("String", "UPDATE_MANIFEST_URL", "\"$updateManifestUrl\"")
        buildConfigField("String", "SENTRY_DSN", "\"$sentryDsn\"")
    }
    signingConfigs {
        if (keystorePath != null) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    // A build that will be published must be signed. Debug builds and pull requests do
    // not need a key, so they keep working; a release build without one stops here with
    // the reason, instead of producing an unsigned APK that looks ready to ship.
    gradle.taskGraph.whenReady {
        val publishing = allTasks.any {
            it.name == "assembleRelease" || it.name == "bundleRelease" || it.name == "packageRelease"
        }
        if (publishing && keystorePath == null) {
            throw GradleException(
                "A release build needs a signing key. Set ANDROID_KEYSTORE_PATH, " +
                    "ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS and ANDROID_KEY_PASSWORD " +
                    "in the environment. The key never lives in this repository."
            )
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = if (keystorePath != null) signingConfigs.getByName("release") else null
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    packaging { resources.excludes += "/META-INF/{AL2.0,LGPL2.1}" }
    testOptions { unitTests.isIncludeAndroidResources = true }
}

// Kotlin 2.x wants the compiler options in their own DSL; `kotlinOptions` inside
// `android {}` is an error from Kotlin 2.5 on. Migrated here, while Kotlin is still
// 2.0.21, so the Kotlin upgrade in the next batch is a version bump and nothing else.
kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.activity.compose)
    implementation(libs.core.ktx)
    implementation(libs.compose.ui)
    implementation(libs.compose.preview)
    implementation(libs.compose.material3)
    implementation(libs.coroutines.android)
    // Phase 3.2: offline copy + pending sync queue
    implementation(libs.room.runtime)
    implementation(libs.room.ktx)
    ksp(libs.room.compiler)
    implementation(libs.work.runtime)
    debugImplementation(libs.compose.tooling)
    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
}
