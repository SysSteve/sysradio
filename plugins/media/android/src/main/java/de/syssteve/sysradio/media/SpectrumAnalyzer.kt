package de.syssteve.sysradio.media

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.sin

/**
 * The spectrum as the web variant's `AnalyserNode` (`audio-graph.ts`) delivers it: the last 256
 * samples (channels averaged), Blackman window (alpha 0.16), FFT, magnitude divided by the size,
 * smoothed over time, converted to dB and mapped from [MIN_DB, MAX_DB] to 0..255. 128 bins from
 * 0 Hz to Nyquist, so the UI's `toLevels` works unchanged.
 */
class SpectrumAnalyzer {
    private val ring = FloatArray(SIZE)
    private var pos = 0
    private val re = DoubleArray(SIZE)
    private val im = DoubleArray(SIZE)
    private val smoothed = DoubleArray(BINS)

    fun push(sample: Float) {
        ring[pos] = sample
        pos = (pos + 1) and (SIZE - 1)
    }

    fun reset() {
        ring.fill(0f)
        smoothed.fill(0.0)
    }

    /** Fills [out] (128 values, 0..255). [smoothing] is the weight of the previous spectrum. */
    fun analyze(smoothing: Double, out: IntArray) {
        // Oldest sample first.
        for (n in 0 until SIZE) {
            re[n] = ring[(pos + n) and (SIZE - 1)] * WINDOW[n]
            im[n] = 0.0
        }
        fft(re, im)
        for (k in 0 until BINS) {
            val magnitude = hypot(re[k], im[k]) / SIZE
            smoothed[k] = smoothing * smoothed[k] + (1 - smoothing) * magnitude
            val db = if (smoothed[k] > 0) 20 * log10(smoothed[k]) else Double.NEGATIVE_INFINITY
            val byte = 255.0 / (MAX_DB - MIN_DB) * (db - MIN_DB)
            out[k] = if (byte.isNaN()) 0 else byte.coerceIn(0.0, 255.0).toInt()
        }
    }

    companion object {
        const val SIZE = 256
        const val BINS = SIZE / 2
        const val MIN_DB = -100.0
        const val MAX_DB = -30.0

        /** `smoothingTimeConstant` of the web analyser, which is applied once per animation frame. */
        const val WEB_SMOOTHING = 0.72
        private const val WEB_FRAME_MS = 1000.0 / 60

        /** The web weight carried over to another update interval, so bars fall at the same speed. */
        fun smoothingFor(intervalMs: Double) = WEB_SMOOTHING.pow(intervalMs / WEB_FRAME_MS)

        private val WINDOW = DoubleArray(SIZE) { n ->
            val alpha = 0.16
            0.5 * (1 - alpha) - 0.5 * cos(2 * PI * n / SIZE) + 0.5 * alpha * cos(4 * PI * n / SIZE)
        }

        private val COS = DoubleArray(SIZE / 2) { cos(2 * PI * it / SIZE) }
        private val SIN = DoubleArray(SIZE / 2) { -sin(2 * PI * it / SIZE) }

        /** In-place radix-2 FFT of size [SIZE]. */
        fun fft(re: DoubleArray, im: DoubleArray) {
            var j = 0
            for (i in 1 until SIZE) {
                var bit = SIZE shr 1
                while (j and bit != 0) {
                    j = j xor bit
                    bit = bit shr 1
                }
                j = j xor bit
                if (i < j) {
                    val tr = re[i]; re[i] = re[j]; re[j] = tr
                    val ti = im[i]; im[i] = im[j]; im[j] = ti
                }
            }
            var len = 2
            while (len <= SIZE) {
                val step = SIZE / len
                for (start in 0 until SIZE step len) {
                    for (k in 0 until len / 2) {
                        val wr = COS[k * step]
                        val wi = SIN[k * step]
                        val a = start + k
                        val b = a + len / 2
                        val xr = re[b] * wr - im[b] * wi
                        val xi = re[b] * wi + im[b] * wr
                        re[b] = re[a] - xr
                        im[b] = im[a] - xi
                        re[a] += xr
                        im[a] += xi
                    }
                }
                len = len shl 1
            }
        }
    }
}

/**
 * The hand-over of the spectrum from the playback thread to the plugin. Plugin and service live in
 * the same process, so a plain object is enough; nothing is computed while [enabled] is false.
 * The processor [offer]s one spectrum per 50 ms of audio; the listener (set by the plugin) decides
 * what to do with it.
 */
open class SpectrumLink {
    @Volatile
    var enabled = false

    @Volatile
    var listener: ((bins: IntArray, sampleRate: Int) -> Unit)? = null

    fun offer(bins: IntArray, sampleRate: Int) {
        listener?.invoke(bins, sampleRate)
    }
}

object SpectrumHub : SpectrumLink()
