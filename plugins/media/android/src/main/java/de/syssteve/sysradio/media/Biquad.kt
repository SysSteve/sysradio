package de.syssteve.sysradio.media

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Biquad filter coefficients as the Web Audio specification defines them (the Audio EQ
 * Cookbook), including the edge cases of the reference implementation at the Nyquist
 * frequency, so the native equalizer sounds like the desktop one (`src/lib/eq.ts`).
 * Normalised: a0 is 1, the output is `b0*x + b1*x1 + b2*x2 - a1*y1 - a2*y2`.
 */
data class Biquad(
    val b0: Double,
    val b1: Double,
    val b2: Double,
    val a1: Double,
    val a2: Double,
) {
    /** Gain of the filter at [hz] (magnitude of the transfer function). */
    fun magnitude(hz: Double, sampleRate: Double): Double {
        val w = 2 * PI * hz / sampleRate
        val c1 = cos(w)
        val s1 = sin(w)
        val c2 = cos(2 * w)
        val s2 = sin(2 * w)
        // H(z) = (b0 + b1 z^-1 + b2 z^-2) / (1 + a1 z^-1 + a2 z^-2) on the unit circle.
        val nr = b0 + b1 * c1 + b2 * c2
        val ni = -(b1 * s1 + b2 * s2)
        val dr = 1 + a1 * c1 + a2 * c2
        val di = -(a1 * s1 + a2 * s2)
        return hypot(nr, ni) / hypot(dr, di)
    }

    companion object {
        enum class Type { LOWSHELF, PEAKING, HIGHSHELF }

        /** Centre frequencies of the ten bands (`EQ_BANDS` in `eq.ts`). */
        val BAND_HZ = doubleArrayOf(32.0, 64.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0)

        /** Q of all bands (only used by the peaking filters; shelves ignore it). */
        const val Q = 1.1

        val IDENTITY = Biquad(1.0, 0.0, 0.0, 0.0, 0.0)

        /** Filter type per band: shelves at both ends, peaks in between (`bandType` in `eq.ts`). */
        fun bandType(index: Int) = when (index) {
            0 -> Type.LOWSHELF
            BAND_HZ.size - 1 -> Type.HIGHSHELF
            else -> Type.PEAKING
        }

        fun design(type: Type, sampleRate: Double, hz: Double, q: Double, gainDb: Double): Biquad {
            val freq = hz / (sampleRate / 2) // normalised to Nyquist, like the reference
            val a = 10.0.pow(gainDb / 40)
            return when (type) {
                Type.LOWSHELF -> when {
                    freq >= 1 -> constant(a * a)
                    freq > 0 -> {
                        val w0 = PI * freq
                        val alpha = sin(w0) / sqrt(2.0) // shelf slope S = 1
                        val k = cos(w0)
                        val k2 = 2 * sqrt(a) * alpha
                        normalise(
                            a * ((a + 1) - (a - 1) * k + k2),
                            2 * a * ((a - 1) - (a + 1) * k),
                            a * ((a + 1) - (a - 1) * k - k2),
                            (a + 1) + (a - 1) * k + k2,
                            -2 * ((a - 1) + (a + 1) * k),
                            (a + 1) + (a - 1) * k - k2,
                        )
                    }
                    else -> IDENTITY
                }
                Type.HIGHSHELF -> when {
                    freq >= 1 -> IDENTITY
                    freq > 0 -> {
                        val w0 = PI * freq
                        val alpha = sin(w0) / sqrt(2.0)
                        val k = cos(w0)
                        val k2 = 2 * sqrt(a) * alpha
                        normalise(
                            a * ((a + 1) + (a - 1) * k + k2),
                            -2 * a * ((a - 1) + (a + 1) * k),
                            a * ((a + 1) + (a - 1) * k - k2),
                            (a + 1) - (a - 1) * k + k2,
                            2 * ((a - 1) - (a + 1) * k),
                            (a + 1) - (a - 1) * k - k2,
                        )
                    }
                    else -> constant(a * a)
                }
                Type.PEAKING -> when {
                    freq <= 0 || freq >= 1 -> IDENTITY
                    q > 0 -> {
                        val w0 = PI * freq
                        val alpha = sin(w0) / (2 * q)
                        val k = cos(w0)
                        normalise(1 + alpha * a, -2 * k, 1 - alpha * a, 1 + alpha / a, -2 * k, 1 - alpha / a)
                    }
                    else -> constant(a * a)
                }
            }
        }

        private fun constant(gain: Double) = Biquad(gain, 0.0, 0.0, 0.0, 0.0)

        private fun normalise(b0: Double, b1: Double, b2: Double, a0: Double, a1: Double, a2: Double) =
            Biquad(b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0)
    }
}
