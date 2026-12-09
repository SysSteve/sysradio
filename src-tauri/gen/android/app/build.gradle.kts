import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

// Release signing: CI passes ANDROID_KEY_PATH (keystore file), ANDROID_KEY_ALIAS and ANDROID_KEY_PASSWORD;
// locally the same values come from a keystore.properties file (storeFile, keyAlias, storePassword,
// keyPassword) named by SYSRADIO_KEYSTORE_PROPERTIES, or next to the Gradle project (ignored by git).
// With neither, the release APK stays unsigned, so normal development needs no key.
val releaseSigning: Map<String, String>? = run {
    val env = System.getenv()
    val path = env["ANDROID_KEY_PATH"]
    val alias = env["ANDROID_KEY_ALIAS"]
    val password = env["ANDROID_KEY_PASSWORD"]
    if (!path.isNullOrEmpty() && !alias.isNullOrEmpty() && !password.isNullOrEmpty()) {
        return@run mapOf("storeFile" to path, "keyAlias" to alias, "storePassword" to password, "keyPassword" to password)
    }
    val named = env["SYSRADIO_KEYSTORE_PROPERTIES"]
    val propFile = if (!named.isNullOrEmpty()) {
        File(named).takeIf { it.isFile } ?: error("SYSRADIO_KEYSTORE_PROPERTIES names no file: $named")
    } else {
        file("../keystore.properties").takeIf { it.isFile } ?: return@run null
    }
    val props = Properties().apply { propFile.inputStream().use { load(it) } }
    val keys = listOf("storeFile", "keyAlias", "storePassword", "keyPassword")
    if (keys.any { props.getProperty(it).isNullOrEmpty() }) {
        error("${propFile.name} is incomplete: it needs ${keys.joinToString()}")
    }
    keys.associateWith { props.getProperty(it) }
}

android {
    compileSdk = 37
    namespace = "de.syssteve.sysradio"
    defaultConfig {
        applicationId = "de.syssteve.sysradio"
        minSdk = 24
        targetSdk = 37
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    signingConfigs {
        releaseSigning?.let { cfg ->
            create("release") {
                storeFile = file(cfg.getValue("storeFile"))
                keyAlias = cfg.getValue("keyAlias")
                storePassword = cfg.getValue("storePassword")
                keyPassword = cfg.getValue("keyPassword")
            }
        }
    }
    buildTypes {
        getByName("debug") {
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            isDebuggable = false
            signingConfigs.findByName("release")?.let { signingConfig = it }
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

// rustls-platform-verifier (HTTPS certificate checks on Android) needs a small Kotlin component.
// Its version must equal the Rust crate's, so it is read from Cargo.lock. The repository is a
// mutable GitHub branch, so ../gradle/verification-metadata.xml pins the files by SHA-256: after
// updating the crate, enter the new checksums there (the file says where they come from) and run
// `node scripts/android-nsc.mjs` for the CRL hosts.
repositories {
    maven {
        url = uri("https://github.com/rustls/rustls-platform-verifier/raw/maven-archive/android-release-support/maven/")
        content { includeGroup("org.rustls") }
    }
}

abstract class RustlsVersion : ValueSource<String, RustlsVersion.Params> {
    interface Params : ValueSourceParameters {
        val lockFile: RegularFileProperty
    }

    companion object {
        const val CRATE_NAME = "rustls-platform-verifier-android"
    }

    override fun obtain(): String {
        val version = parameters.lockFile.get().asFile.readLines().let { lines ->
            val nameIdx = lines.indexOfFirst { it.trim() == "name = \"$CRATE_NAME\"" }
            if (nameIdx < 0) {
                null
            } else {
                lines.drop(nameIdx + 1)
                    .firstOrNull { it.trimStart().startsWith("version = ") }
                    ?.substringAfter('"', "")
                    ?.substringBefore('"', "")
                    ?.takeIf { it.isNotEmpty() }
            }
        }
        return version ?: error("$CRATE_NAME not found in Cargo.lock")
    }
}

val rustlsPlatformVerifierVersion = providers.of(RustlsVersion::class.java) {
    parameters.lockFile.set(layout.projectDirectory.file("../../../Cargo.lock"))
}

configurations.configureEach {
    resolutionStrategy.eachDependency {
        if (requested.group == "org.rustls" && requested.name == "rustls-platform-verifier") {
            useVersion(rustlsPlatformVerifierVersion.get())
            because("native component version must be identical to version of ${RustlsVersion.CRATE_NAME}")
        }
    }
}

dependencies {
    // Version-less on purpose: resolved from Cargo.lock above.
    implementation("org.rustls:rustls-platform-verifier")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = file("tauri.build.gradle.kts"))
