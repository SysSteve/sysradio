package de.syssteve.sysradio.media

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import androidx.media3.common.audio.AudioProcessor.UnhandledAudioFormatException
import androidx.media3.common.audio.BaseAudioProcessor
import java.nio.ByteBuffer

/**
 * The last step of the player's audio chain: ten-band equalizer ([EqDsp]) and, if switched on
 * in [SpectrumHub], the spectrum tap ([SpectrumAnalyzer]) behind it, like the analyser behind the
 * filters in the web variant. Always part of the chain (the sink only asks for activity when it
 * is configured), but a flat curve without spectrum copies the bytes untouched.
 * 16 bit and float PCM, one to eight channels.
 */
class EqProcessor(
    private val dsp: EqDsp = EqDsp(),
    private val hub: SpectrumLink = SpectrumHub,
) : BaseAudioProcessor() {
    private val analyzer = SpectrumAnalyzer()
    private var scratch = FloatArray(0)
    private var framesSinceSpectrum = 0
    private var wasTapping = false
    private val bins = IntArray(SpectrumAnalyzer.BINS)

    fun request(next: EqRequest) = dsp.request(next)

    @Throws(UnhandledAudioFormatException::class)
    override fun onConfigure(inputAudioFormat: AudioFormat): AudioFormat {
        val encoding = inputAudioFormat.encoding
        if (encoding != C.ENCODING_PCM_16BIT && encoding != C.ENCODING_PCM_FLOAT) {
            throw UnhandledAudioFormatException(inputAudioFormat)
        }
        if (inputAudioFormat.channelCount !in 1..MAX_CHANNELS) throw UnhandledAudioFormatException(inputAudioFormat)
        dsp.configure(inputAudioFormat.sampleRate, inputAudioFormat.channelCount)
        analyzer.reset()
        framesSinceSpectrum = 0
        return inputAudioFormat
    }

    override fun onFlush(streamMetadata: AudioProcessor.StreamMetadata) {
        dsp.flush()
        analyzer.reset()
        framesSinceSpectrum = 0
    }

    override fun queueInput(inputBuffer: ByteBuffer) {
        val remaining = inputBuffer.remaining()
        if (remaining == 0) return
        val tapping = hub.enabled
        if (tapping != wasTapping) {
            wasTapping = tapping
            analyzer.reset()
            framesSinceSpectrum = 0
        }
        if (!tapping && dsp.isFlat()) {
            // Nothing to do: hand the bytes through.
            replaceOutputBuffer(remaining).put(inputBuffer).flip()
            return
        }
        val format = inputAudioFormat
        val channels = format.channelCount
        val float = format.encoding == C.ENCODING_PCM_FLOAT
        val samples = remaining / (if (float) 4 else 2)
        val frames = samples / channels
        val used = frames * channels
        if (scratch.size < samples) scratch = FloatArray(samples)
        if (float) {
            for (i in 0 until used) scratch[i] = inputBuffer.getFloat()
        } else {
            for (i in 0 until used) scratch[i] = inputBuffer.getShort() / 32768f
        }
        dsp.process(scratch, frames)
        if (tapping) tap(frames, channels, format.sampleRate)
        inputBuffer.position(inputBuffer.limit()) // buffers hold whole frames; drop a torn rest
        val out = replaceOutputBuffer(used * (if (float) 4 else 2))
        if (float) {
            for (i in 0 until used) out.putFloat(scratch[i])
        } else {
            for (i in 0 until used) {
                out.putShort(Math.round(scratch[i] * 32768f).coerceIn(-32768, 32767).toShort())
            }
        }
        out.flip()
    }

    /** Feeds the analyser and queues a spectrum for every 1/20 s of audio. */
    private fun tap(frames: Int, channels: Int, sampleRate: Int) {
        val interval = sampleRate / UPDATES_PER_SECOND
        var index = 0
        for (f in 0 until frames) {
            var sum = 0f
            for (c in 0 until channels) sum += scratch[index++]
            analyzer.push(sum / channels)
            if (++framesSinceSpectrum >= interval) {
                framesSinceSpectrum = 0
                analyzer.analyze(SpectrumAnalyzer.smoothingFor(1000.0 / UPDATES_PER_SECOND), bins)
                hub.offer(bins.copyOf(), sampleRate)
            }
        }
    }

    companion object {
        const val UPDATES_PER_SECOND = 20
        private const val MAX_CHANNELS = 8
    }
}
