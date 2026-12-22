# Readable crash reports: keep the source file name and line numbers, and the
# annotation/signature metadata Compose and Kotlin rely on.
-keepattributes SourceFile,LineNumberTable,Annotation,Signature,InnerClasses,EnclosingMethod
-renamesourcefileattribute SourceFile

# The launcher entry points are referenced only from the manifest.
-keep class io.github.eslamhafez1412.teamops.AppApplication { *; }
-keep class io.github.eslamhafez1412.teamops.MainActivity { *; }

# Keep the JSON-facing data classes' names out of the obfuscator's way when they
# appear in a stack trace; their fields are read directly, never by reflection.
-keepnames class io.github.eslamhafez1412.teamops.data.**

# Compose, Material 3, AndroidX and Kotlin ship their own consumer rules; these
# silence the warnings R8 emits for optional references those libraries carry.
-dontwarn org.jetbrains.annotations.**
-dontwarn kotlinx.coroutines.**
