package de.syssteve.sysradio.media

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.pow

/** What the web view asked for: equalizer on or off, ten band gains and the pre-gain in dB. */
class EqRequest(val enabled: Boolean, val gains: DoubleArray, val preGainDb: Double) {
    companion object {
        val OFF = EqRequest(false, DoubleArray(Biquad.BAND_HZ.size), 0.0)
    }
}

/**
 * Ten biquads in series plus a pre-gain on interleaved float samples. Parameter changes
 * glide: gains move towards the target with a 20 ms time constant (like `setTargetAtTime` in
 * the web variant) and the coefficients are recomputed per block of 128 frames, so dragging a
 * slider does not click. With a flat curve (all zero) the audio is not touched at all.
 * The request may come from any thread; everything else runs on the playback thread.
 */
class EqDsp {
    @Volatile
    private var request: EqRequest = EqRequest.OFF
    private var applied: EqRequest? = null

    private var sampleRate = 48000
    private var channels = 2
    private val target = DoubleArray(BANDS)
    private var targetPre = 0.0
    private val gains = DoubleArray(BANDS)
    private var pre = 0.0
    private var preLinear = 1.0
    private val coefs = Array(BANDS) { Biquad.IDENTITY }
    private var active = IntArray(0)
    private var z1 = DoubleArray(BANDS * channels)
    private var z2 = DoubleArray(BANDS * channels)
    private var dirty = true

    fun request(next: EqRequest) {
        request = next
    }

    fun configure(sampleRate: Int, channels: Int) {
        this.sampleRate = sampleRate
        this.channels = channels
        z1 = DoubleArray(BANDS * channels)
        z2 = DoubleArray(BANDS * channels)
        dirty = true // the coefficients depend on the sample rate
    }

    /** Forget the filter memory (seek, new stream). */
    fun flush() {
        z1.fill(0.0)
        z2.fill(0.0)
    }

    /** True while the curve is flat: the samples pass unchanged and nothing needs to be computed. */
    fun isFlat(): Boolean {
        adoptRequest()
        return gains.all { it == 0.0 } && target.all { it == 0.0 } && pre == 0.0 && targetPre == 0.0
    }

    private fun adoptRequest() {
        val wanted = request
        if (wanted !== applied) {
            applied = wanted
            for (i in 0 until BANDS) target[i] = if (wanted.enabled) wanted.gains.getOrElse(i) { 0.0 } else 0.0
            targetPre = if (wanted.enabled) wanted.preGainDb else 0.0
        }
    }

    /** Filters [frames] frames of [buf] (interleaved) in place. */
    fun process(buf: FloatArray, frames: Int) {
        adoptRequest()
        var start = 0
        while (start < frames) {
            val n = minOf(BLOCK, frames - start)
            glide(n)
            if (dirty) update()
            if (active.isNotEmpty() || preLinear != 1.0) filter(buf, start, n)
            start += n
        }
    }

    private fun glide(frames: Int) {
        val step = 1 - exp(-frames / (sampleRate * TIME_CONSTANT_S))
        for (i in 0 until BANDS) {
            val next = move(gains[i], target[i], step)
            if (next != gains[i]) {
                gains[i] = next
                dirty = true
            }
        }
        val nextPre = move(pre, targetPre, step)
        if (nextPre != pre) {
            pre = nextPre
            preLinear = 10.0.pow(pre / 20)
            dirty = true
        }
    }

    private fun move(now: Double, goal: Double, step: Double): Double =
        if (abs(goal - now) < SNAP_DB) goal else now + (goal - now) * step

    private fun update() {
        dirty = false
        val list = ArrayList<Int>(BANDS)
        for (i in 0 until BANDS) {
            coefs[i] = Biquad.design(Biquad.bandType(i), sampleRate.toDouble(), Biquad.BAND_HZ[i], Biquad.Q, gains[i])
            if (gains[i] != 0.0) list.add(i)
        }
        // A band without gain is a unit filter: skipping it keeps its memory out of the way.
        val next = list.toIntArray()
        if (next.size < active.size) flush()
        active = next
        if (active.isEmpty()) flush()
    }

    private fun filter(buf: FloatArray, start: Int, frames: Int) {
        val ch = channels
        for (f in start until start + frames) {
            for (c in 0 until ch) {
                val index = f * ch + c
                var x = buf[index] * preLinear
                for (b in active) {
                    val k = coefs[b]
                    val s = b * ch + c
                    val y = k.b0 * x + z1[s]
                    z1[s] = k.b1 * x - k.a1 * y + z2[s]
                    z2[s] = k.b2 * x - k.a2 * y
                    x = y
                }
                buf[index] = x.toFloat()
            }
        }
    }

    companion object {
        const val BANDS = 10
        const val BLOCK = 128
        private const val TIME_CONSTANT_S = 0.02
        private const val SNAP_DB = 0.005
    }
}
