package de.syssteve.sysradio.media

import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import java.security.MessageDigest

/**
 * Where this build comes from. The APK of GitHub is signed with our own key; the Amazon Appstore
 * re-signs every app with its own, so a foreign certificate means the store build. The store
 * build leaves updating to the store (no GitHub update checks).
 */
object Distribution {
    /** SHA-256 fingerprint of the release certificate (public). */
    const val OWN_CERT_SHA256 =
        "59:94:AF:06:82:68:2B:3F:B0:0E:7B:C9:95:96:74:40:35:BB:75:5F:33:C1:23:72:3C:57:AB:B9:47:BE:37:1F"

    private const val TAG = "SysRadioMedia"

    /**
     * `"github"` for a debug build, a build signed with our key, or when the signature could not
     * be read (`null`; a store build can always read it, and a GitHub APK must never lose its
     * update hints); else `"store"`.
     */
    fun of(certSha256s: List<String>?, debuggable: Boolean): String {
        if (debuggable || certSha256s == null) return "github"
        val own = normalize(OWN_CERT_SHA256)
        return if (certSha256s.any { normalize(it) == own }) "github" else "store"
    }

    /** Reads the signing certificates of this app; a failure counts as unknown (`null`). */
    fun detect(context: Context): String {
        val debuggable = (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        return of(certificates(context), debuggable)
    }

    private fun normalize(hex: String) = hex.replace(":", "").lowercase()

    @Suppress("DEPRECATION")
    @SuppressLint("PackageManagerGetSignatures")
    private fun certificates(context: Context): List<String>? =
        try {
            val manager = context.packageManager
            val signatures =
                if (Build.VERSION.SDK_INT >= 28) {
                    val info =
                        manager.getPackageInfo(
                            context.packageName,
                            PackageManager.GET_SIGNING_CERTIFICATES,
                        )
                    val signing = info.signingInfo
                    when {
                        signing == null -> emptyArray()
                        signing.hasMultipleSigners() -> signing.apkContentsSigners
                        else -> signing.signingCertificateHistory
                    }
                } else {
                    manager
                        .getPackageInfo(context.packageName, PackageManager.GET_SIGNATURES)
                        .signatures
                }
            (signatures ?: emptyArray()).map { sha256(it.toByteArray()) }
        } catch (e: Exception) {
            Log.w(TAG, "could not read the signing certificate", e)
            null
        }

    private fun sha256(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(":") { "%02X".format(it) }
}
