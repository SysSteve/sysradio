package de.syssteve.sysradio.media

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * Loads a station logo through the proxy (the address carries the proxy token) and hands out the
 * picture itself, so that no address with a token ends up in the media metadata, which other apps
 * can read (system media controls, Bluetooth, Android Auto). Blocking: call from a worker thread.
 */
object ArtworkLoader {
    const val MAX_DOWNLOAD_BYTES = 512 * 1024
    const val MAX_SIDE_PX = 512
    private const val TIMEOUT_MS = 8000

    /** Returns PNG bytes of at most [MAX_SIDE_PX] pixels per side, or null if anything fails. */
    fun load(url: String): ByteArray? = try {
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = TIMEOUT_MS
            conn.readTimeout = TIMEOUT_MS
            conn.instanceFollowRedirects = false
            if (conn.responseCode != 200) null
            else conn.inputStream.use { readLimited(it, MAX_DOWNLOAD_BYTES) }?.let(::shrink)
        } finally {
            conn.disconnect()
        }
    } catch (_: Exception) {
        null
    }

    /** All bytes of [input], or null if there are more than [max] (a logo is small). */
    fun readLimited(input: InputStream, max: Int): ByteArray? {
        val out = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            if (out.size() + n > max) return null
            out.write(buffer, 0, n)
        }
        return out.toByteArray()
    }

    /** Power of two by which to decode so that the longer side is still at least [target]. */
    fun sampleSize(width: Int, height: Int, target: Int = MAX_SIDE_PX): Int {
        var sample = 1
        var longest = maxOf(width, height)
        while (longest / 2 >= target) {
            longest /= 2
            sample *= 2
        }
        return sample
    }

    private fun shrink(bytes: ByteArray): ByteArray? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        val options = BitmapFactory.Options().apply { inSampleSize = sampleSize(bounds.outWidth, bounds.outHeight) }
        var bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return null
        val longest = maxOf(bitmap.width, bitmap.height)
        if (longest > MAX_SIDE_PX) {
            val scale = MAX_SIDE_PX.toFloat() / longest
            val scaled = Bitmap.createScaledBitmap(
                bitmap,
                maxOf(1, (bitmap.width * scale).toInt()),
                maxOf(1, (bitmap.height * scale).toInt()),
                true,
            )
            if (scaled !== bitmap) bitmap.recycle()
            bitmap = scaled
        }
        return ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
    }
}
