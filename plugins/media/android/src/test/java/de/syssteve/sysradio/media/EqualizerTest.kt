package de.syssteve.sysradio.media

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class EqualizerTest {
    /** The Gradle test task runs in the module directory (plugins/media/android). */
    private fun fixture() = JSONObject(File("../fixtures/biquad.json").readText())

    @Test
    fun coefficientsMatchTheChromiumReference() {
        val root = fixture()
        val freqs = root.getJSONArray("frequencies").let { a -> DoubleArray(a.length()) { a.getDouble(it) } }
        val cases = root.getJSONArray("cases")
        assertTrue(cases.length() >= 100)
        var compared = 0
        for (i in 0 until cases.length()) {
            val case = cases.getJSONObject(i)
            val type = Biquad.Companion.Type.valueOf(case.getString("type").uppercase())
            val rate = case.getDouble("sampleRate")
            val filter = Biquad.design(type, rate, case.getDouble("hz"), case.getDouble("q"), case.getDouble("gainDb"))
            val expected = case.getJSONArray("magnitude")
            for (k in freqs.indices) {
                if (expected.isNull(k)) continue
                val want = expected.getDouble(k)
                val got = filter.magnitude(freqs[k], rate)
                // The reference is a Float32 (about 1e-7); 1e-4 relative is far below anything audible.
                assertEquals("$case at ${freqs[k]} Hz", want, got, 1e-4 * want)
                compared++
            }
        }
        assertTrue(compared > 2000)
    }

    @Test
    fun zeroDecibelIsAUnitFilterEverywhere() {
        for (rate in doubleArrayOf(22050.0, 44100.0, 48000.0)) {
            for (band in Biquad.BAND_HZ.indices) {
                val filter = Biquad.design(Biquad.bandType(band), rate, Biquad.BAND_HZ[band], Biquad.Q, 0.0)
                for (hz in doubleArrayOf(20.0, 100.0, 500.0, 1000.0, 5000.0, 10000.0)) {
                    assertEquals(1.0, filter.magnitude(hz, rate), 1e-9)
                }
            }
        }
    }

    @Test
    fun bandsAndTypesAreTheOnesOfTheWebEqualizer() {
        // EQ_BANDS and bandType in src/lib/eq.ts
        assertArrayEquals(doubleArrayOf(32.0, 64.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0), Biquad.BAND_HZ, 0.0)
        assertEquals(Biquad.Companion.Type.LOWSHELF, Biquad.bandType(0))
        assertEquals(Biquad.Companion.Type.PEAKING, Biquad.bandType(5))
        assertEquals(Biquad.Companion.Type.HIGHSHELF, Biquad.bandType(9))
    }

    private fun sine(hz: Double, rate: Int, frames: Int, channels: Int = 1, level: Double = 0.25) =
        FloatArray(frames * channels) { i -> (level * sin(2 * PI * hz * (i / channels) / rate)).toFloat() }

    private fun rms(buf: FloatArray, from: Int): Double {
        var sum = 0.0
        for (i in from until buf.size) sum += buf[i] * buf[i].toDouble()
        return sqrt(sum / (buf.size - from))
    }

    @Test
    fun flatCurveLeavesTheSamplesUntouched() {
        val dsp = EqDsp()
        dsp.configure(48000, 2)
        dsp.request(EqRequest(true, DoubleArray(10), 0.0))
        assertTrue(dsp.isFlat())
        val buf = sine(440.0, 48000, 4800, 2)
        val copy = buf.copyOf()
        dsp.process(buf, 4800)
        assertArrayEquals(copy, buf, 0f)
    }

    @Test
    fun boostAndCutAtTheBandCentreReachTheRequestedLevel() {
        for ((gain, pre) in listOf(12.0 to 0.0, -12.0 to 0.0, 6.0 to -3.0)) {
            val dsp = EqDsp()
            dsp.configure(48000, 1)
            val gains = DoubleArray(10).also { it[4] = gain } // 500 Hz
            dsp.request(EqRequest(true, gains, pre))
            val buf = sine(500.0, 48000, 48000)
            val before = rms(buf, 24000)
            dsp.process(buf, buf.size)
            val db = 20 * log10(rms(buf, 24000) / before)
            assertEquals("gain $gain, pre $pre", gain + pre, db, 0.15)
            assertTrue(!dsp.isFlat())
        }
    }

    @Test
    fun switchingOffGlidesBackToTheOriginal() {
        val dsp = EqDsp()
        dsp.configure(44100, 2)
        dsp.request(EqRequest(true, DoubleArray(10) { 6.0 }, -3.0))
        val warm = sine(300.0, 44100, 22050, 2)
        dsp.process(warm, 22050)
        dsp.request(EqRequest.OFF)
        val buf = sine(300.0, 44100, 44100, 2)
        val copy = buf.copyOf()
        dsp.process(buf, 44100)
        // After the glide (20 ms constant) the tail is the input again; it ends flat.
        for (i in buf.size - 2000 until buf.size) assertEquals(copy[i].toDouble(), buf[i].toDouble(), 1e-3)
        assertTrue(dsp.isFlat())
    }

    @Test
    fun aJumpOfTheSliderDoesNotClick() {
        val dsp = EqDsp()
        dsp.configure(48000, 1)
        val gains = DoubleArray(10)
        dsp.request(EqRequest(true, gains, 0.0))
        val a = sine(500.0, 48000, 9600)
        dsp.process(a, a.size)
        gains[4] = 12.0
        dsp.request(EqRequest(true, gains, -6.0))
        val b = sine(500.0, 48000, 9600).also { dsp.process(it, it.size) }
        // The largest step between neighbouring samples stays near what the (boosted) sine itself needs.
        var maxStep = 0f
        for (i in 1 until b.size) maxStep = maxOf(maxStep, abs(b[i] - b[i - 1]))
        assertTrue("step $maxStep", maxStep < 0.25f * 2 * PI.toFloat() * 500 / 48000 * 4)
    }

    private fun peakBin(bins: IntArray) = bins.indices.maxByOrNull { bins[it] }!!

    @Test
    fun sineOfOneKilohertzLandsInTheExpectedBin() {
        for (rate in intArrayOf(48000, 44100, 22050)) {
            val analyzer = SpectrumAnalyzer()
            sine(1000.0, rate, 4000).forEach(analyzer::push)
            val bins = IntArray(SpectrumAnalyzer.BINS)
            analyzer.analyze(0.0, bins)
            val expected = 1000.0 / (rate / 2.0) * SpectrumAnalyzer.BINS // 5.33 at 48 kHz
            assertTrue("rate $rate: peak ${peakBin(bins)}", abs(peakBin(bins) - expected) <= 1.0)
            // 0.25 amplitude is -12 dBFS: a clearly visible bar, far above the floor.
            assertTrue(bins[peakBin(bins)] in 150..255)
            assertTrue("away from the peak it is quiet", bins[60] < 60)
        }
    }

    @Test
    fun silenceIsZeroAndFftMatchesTheDefinition() {
        val analyzer = SpectrumAnalyzer()
        val bins = IntArray(SpectrumAnalyzer.BINS) { 99 }
        analyzer.analyze(0.0, bins)
        assertTrue(bins.all { it == 0 })

        val n = SpectrumAnalyzer.SIZE
        val re = DoubleArray(n) { sin(it * 0.37) + 0.5 * sin(it * 1.9) }
        val im = DoubleArray(n)
        val dre = DoubleArray(n)
        val dim = DoubleArray(n)
        for (k in 0 until n) for (t in 0 until n) {
            dre[k] += re[t] * kotlin.math.cos(2 * PI * k * t / n)
            dim[k] -= re[t] * sin(2 * PI * k * t / n)
        }
        SpectrumAnalyzer.fft(re, im)
        for (k in 0 until n) {
            assertEquals(dre[k], re[k], 1e-9)
            assertEquals(dim[k], im[k], 1e-9)
        }
    }

    @Test
    fun smoothingKeepsTheWebFallSpeedAtTwentyUpdatesPerSecond() {
        // 0.72 per 1/60 s, so per 50 ms: 0.72^3
        assertEquals(0.72.pow(3), SpectrumAnalyzer.smoothingFor(50.0), 1e-9)
        assertEquals(0.72, SpectrumAnalyzer.smoothingFor(1000.0 / 60), 1e-9)
    }

    private fun pcm16(samples: FloatArray): ByteBuffer {
        val buf = ByteBuffer.allocate(samples.size * 2).order(ByteOrder.nativeOrder())
        samples.forEach { buf.putShort(Math.round(it * 32768f).toShort()) }
        return buf.flip() as ByteBuffer
    }

    private fun drain(p: EqProcessor): ByteBuffer = p.output.let { out ->
        ByteBuffer.allocate(out.remaining()).order(ByteOrder.nativeOrder()).put(out).flip() as ByteBuffer
    }

    /** Feeds [input] in chunks of 50 ms (what a sink delivers). */
    private fun feed(processor: EqProcessor, input: FloatArray, channels: Int, rate: Int) {
        val chunk = rate / 20 * channels
        for (from in input.indices step chunk) {
            processor.queueInput(pcm16(input.copyOfRange(from, minOf(input.size, from + chunk))))
            drain(processor)
        }
    }

    @Test
    fun processorPassesBytesThroughWhenFlatAndDeliversTheSpectrumWhenAsked() {
        val link = SpectrumLink()
        val frames = ArrayList<Pair<IntArray, Int>>()
        link.listener = { bins, rate -> frames.add(bins to rate) }
        val processor = EqProcessor(hub = link)
        processor.configure(AudioFormat(48000, 2, C.ENCODING_PCM_16BIT))
        processor.flush(androidx.media3.common.audio.AudioProcessor.StreamMetadata.DEFAULT)
        val input = sine(1000.0, 48000, 48000, 2)

        // Spectrum off: bit-exact copy, nothing delivered.
        processor.queueInput(pcm16(input))
        val flat = drain(processor)
        assertArrayEquals(pcm16(input).let { b -> ByteArray(b.remaining()).also { b.get(it) } }, ByteArray(flat.remaining()).also { flat.get(it) })
        assertTrue(frames.isEmpty())

        // Spectrum on: one frame per 50 ms of audio, peak at 1 kHz, audio still unchanged.
        link.enabled = true
        feed(processor, input, 2, 48000)
        assertEquals(20, frames.size)
        assertEquals(48000, frames.last().second)
        assertEquals(128, frames.last().first.size)
        assertTrue(abs(peakBin(frames.last().first) - 5.33) <= 1.0)
    }

    @Test
    fun spectrumFollowsTheAudioNotTheSizeOfTheBuffers() {
        val link = SpectrumLink()
        var count = 0
        link.listener = { _, _ -> count++ }
        val processor = EqProcessor(hub = link)
        processor.configure(AudioFormat(48000, 1, C.ENCODING_PCM_16BIT))
        processor.flush(androidx.media3.common.audio.AudioProcessor.StreamMetadata.DEFAULT)
        link.enabled = true
        // One second of audio in one lump (a burst of the sink) is still 20 spectra.
        processor.queueInput(pcm16(sine(1000.0, 48000, 48000)))
        assertEquals(20, count)
    }

    @Test
    fun processorEqualisesFloatAndSixteenBit() {
        for (encoding in intArrayOf(C.ENCODING_PCM_16BIT, C.ENCODING_PCM_FLOAT)) {
            val processor = EqProcessor()
            processor.configure(AudioFormat(44100, 2, encoding))
            processor.flush(androidx.media3.common.audio.AudioProcessor.StreamMetadata.DEFAULT)
            processor.request(EqRequest(true, DoubleArray(10).also { it[4] = -12.0 }, 0.0))
            val input = sine(500.0, 44100, 44100, 2, 0.5)
            val bytes = if (encoding == C.ENCODING_PCM_16BIT) pcm16(input) else
                ByteBuffer.allocate(input.size * 4).order(ByteOrder.nativeOrder()).also { b -> input.forEach { b.putFloat(it) } }.flip() as ByteBuffer
            processor.queueInput(bytes)
            val out = drain(processor)
            val samples = FloatArray(input.size) { if (encoding == C.ENCODING_PCM_16BIT) out.getShort() / 32768f else out.getFloat() }
            val db = 20 * log10(rms(samples, 30000) / rms(input, 30000))
            assertEquals("encoding $encoding", -12.0, db, 0.3)
        }
    }

    @Test(expected = androidx.media3.common.audio.AudioProcessor.UnhandledAudioFormatException::class)
    fun processorRefusesOtherEncodings() {
        EqProcessor().configure(AudioFormat(44100, 2, C.ENCODING_PCM_24BIT))
    }
}
