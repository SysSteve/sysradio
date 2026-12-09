package de.syssteve.sysradio.media

import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * The radio logic behind the notification, the lock screen and the web view: one live
 * station, reconnects with backoff, queue, sleep timer. Lives in the service so it keeps
 * running without the web view. "Stop" always disconnects; "play" always starts live.
 * All calls on the main thread. Never logs URLs (they carry the proxy token).
 */
class RadioEngine(
    private val exo: ExoPlayer,
    private val config: () -> Pair<String, String>?,
    private val onChange: (RadioState) -> Unit,
    private val now: () -> Long = System::currentTimeMillis,
    /** Loads a logo from its address; runs on a worker thread. */
    private val loadArtwork: (String) -> ByteArray? = ArtworkLoader::load,
) {
    private val handler = Handler(Looper.getMainLooper())

    var station: Station? = null
        private set
    private var queue: List<Station> = emptyList()
    private var session = 0
    private var attempt = 0
    private var status = IDLE
    private var title = ""
    private var sleepUntil: Long? = null
    private var retry: Runnable? = null
    private var sleepStop: Runnable? = null
    private var volume = 0.8f
    private var muted = false
    private val artworkWorker: ExecutorService = Executors.newSingleThreadExecutor()
    private var artworkFor = ""
    private var artwork: ByteArray? = null
    private var artworkLoad = 0

    private val listener = object : Player.Listener {
        override fun onPlaybackStateChanged(playbackState: Int) {
            when (playbackState) {
                Player.STATE_READY -> if (isActive && exo.playWhenReady) {
                    attempt = 0
                    setStatus(PLAYING)
                }
                Player.STATE_ENDED -> dropped()
                else -> {}
            }
        }

        override fun onPlayerError(error: PlaybackException) = dropped()

        // Audio focus lost or headphones pulled: "stop means disconnect". Our own stops set
        // playWhenReady with USER_REQUEST and are ignored here.
        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            if (!playWhenReady && reason != Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST && isActive) {
                disconnect()
            }
        }
    }

    init {
        exo.addListener(listener)
    }

    val isActive get() = status == CONNECTING || status == PLAYING || status == RECONNECTING

    fun state() = RadioState(status, station?.id, title, sleepUntil)

    fun play(next: Station) {
        station = next
        title = ""
        attempt = 0
        loadArtworkOf(next)
        connect(CONNECTING)
    }

    /** From the lock screen or a Bluetooth key: starts the last station live again. */
    fun resume() {
        if (isActive) return
        station?.let { play(it) }
    }

    fun playNeighbour(delta: Int) {
        val id = Neighbour.id(queue.map { it.id }, station?.id, delta) ?: return
        queue.firstOrNull { it.id == id }?.let { play(it) }
    }

    fun disconnect() {
        cancelRetry()
        session++ // titles of the old connection are stale from now on
        title = ""
        attempt = 0
        exo.playWhenReady = false
        exo.stop()
        exo.clearMediaItems()
        setStatus(IDLE)
    }

    fun setQueue(stations: List<Station>) {
        queue = stations
    }

    fun setVolume(value: Double, mute: Boolean) {
        volume = value.coerceIn(0.0, 1.0).toFloat()
        muted = mute
        exo.volume = if (muted) 0f else volume
    }

    fun setSleepTimer(untilMs: Long?) {
        sleepStop?.let(handler::removeCallbacks)
        sleepStop = null
        sleepUntil = untilMs
        if (untilMs != null) {
            val wait = untilMs - now()
            val stop = Runnable {
                sleepStop = null
                sleepUntil = null
                if (isActive) disconnect() else publish()
            }
            if (wait <= 0) stop.run() else {
                sleepStop = stop
                handler.postDelayed(stop, wait)
            }
        }
        publish()
    }

    /** "Now playing" from the proxy; titles of older connections are ignored. */
    fun onTitle(forSession: String, text: String) {
        if (!isActive || forSession != session.toString() || text == title) return
        title = text
        // Same stream, new metadata: the player updates the item without a reconnect.
        val current = exo.currentMediaItem
        val st = station
        if (current != null && st != null) {
            exo.replaceMediaItem(0, current.buildUpon().setMediaMetadata(metadata(st, title, artwork)).build())
        }
        publish()
    }

    fun release() {
        cancelRetry()
        sleepStop?.let(handler::removeCallbacks)
        exo.removeListener(listener)
        artworkLoad++
        artworkWorker.shutdownNow()
    }

    /** Fetches the logo in the background; the picture goes into the metadata when it is there. */
    private fun loadArtworkOf(st: Station) {
        if (st.artworkUrl == artworkFor) return
        artworkFor = st.artworkUrl
        artwork = null
        if (st.artworkUrl.isEmpty()) return
        val mine = ++artworkLoad
        val url = st.artworkUrl
        try {
            artworkWorker.execute {
                val bytes = loadArtwork(url)
                handler.post {
                    if (bytes != null) artworkLoaded(mine, bytes)
                    else if (mine == artworkLoad) artworkFor = "" // try again at the next start
                }
            }
        } catch (_: java.util.concurrent.RejectedExecutionException) {
            // Released meanwhile.
        }
    }

    private fun artworkLoaded(load: Int, bytes: ByteArray) {
        if (load != artworkLoad) return
        artwork = bytes
        val current = exo.currentMediaItem
        val st = station
        if (current != null && st != null) {
            exo.replaceMediaItem(0, current.buildUpon().setMediaMetadata(metadata(st, title, bytes)).build())
        }
    }

    private fun connect(next: String) {
        cancelRetry()
        val st = station ?: return
        val (base, token) = config() ?: run {
            giveUp()
            return
        }
        session++
        val uri = if (st.hls) ProxyUrls.hls(base, token, st.url) else ProxyUrls.stream(base, token, st.url, session)
        val item = MediaItem.Builder()
            .setMediaId(st.id)
            .setUri(uri)
            .apply { if (st.hls) setMimeType(MimeTypes.APPLICATION_M3U8) }
            .setMediaMetadata(metadata(st, title, artwork))
            .build()
        exo.volume = if (muted) 0f else volume
        exo.setMediaItem(item)
        exo.prepare()
        exo.playWhenReady = true
        setStatus(next)
    }

    private fun dropped() {
        if (!isActive) return
        // The error of a connection we already replaced.
        if (status == RECONNECTING && retry != null) return
        if (attempt >= Retry.DELAYS_MS.size) {
            giveUp()
            return
        }
        val wait = Retry.DELAYS_MS[attempt++]
        setStatus(RECONNECTING)
        val again = Runnable {
            retry = null
            connect(RECONNECTING)
        }
        retry = again
        handler.postDelayed(again, wait)
    }

    private fun giveUp() {
        cancelRetry()
        title = ""
        exo.playWhenReady = false
        exo.stop()
        exo.clearMediaItems()
        setStatus(ERROR)
    }

    private fun cancelRetry() {
        retry?.let(handler::removeCallbacks)
        retry = null
    }

    private fun setStatus(next: String) {
        status = next
        publish()
    }

    private fun publish() = onChange(state())

    companion object {
        /**
         * The metadata other apps can read. The logo goes in as picture data, never as an
         * address: the address carries the proxy token.
         */
        internal fun metadata(st: Station, text: String, artwork: ByteArray?): MediaMetadata {
            val builder = MediaMetadata.Builder()
                .setTitle(text.ifEmpty { st.name })
                .setArtist(if (text.isEmpty()) APP_NAME else st.name)
                .setMediaType(MediaMetadata.MEDIA_TYPE_RADIO_STATION)
                .setIsPlayable(true)
            if (artwork != null) builder.setArtworkData(artwork, MediaMetadata.PICTURE_TYPE_FRONT_COVER)
            return builder.build()
        }

        const val IDLE = "idle"
        const val CONNECTING = "connecting"
        const val PLAYING = "playing"
        const val RECONNECTING = "reconnecting"
        const val ERROR = "error"
        private const val APP_NAME = "SysRadio"
    }
}
