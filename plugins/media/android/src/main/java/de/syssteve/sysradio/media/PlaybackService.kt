package de.syssteve.sysradio.media

import android.app.PendingIntent
import android.content.Intent
import android.os.Bundle
import android.os.PowerManager
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import android.content.Context
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import org.json.JSONArray
import org.json.JSONObject

/**
 * Foreground service (type mediaPlayback) that plays the radio. It keeps the process alive
 * while a station plays, also with the screen off and the app in the background. The plugin
 * in the app and the system controllers talk to the same `MediaSession`.
 */
class PlaybackService : MediaSessionService() {
    private var engine: RadioEngine? = null
    private var session: MediaSession? = null
    private var exo: ExoPlayer? = null
    private var screenLock: PowerManager.WakeLock? = null

    /** The equalizer and spectrum stage; lives as long as the service, so its settings survive station changes. */
    private val eq = EqProcessor()

    override fun onCreate() {
        super.onCreate()
        val player = ExoPlayer.Builder(this, EqRenderersFactory(this, eq))
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA)
                    .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                    .build(),
                /* handleAudioFocus = */ true,
            )
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        exo = player
        val radio = RadioEngine(player, RadioConfig::get, ::publish)
        engine = radio
        val open = PendingIntent.getActivity(
            this,
            0,
            packageManager.getLaunchIntentForPackage(packageName),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        session = MediaSession.Builder(this, RadioPlayer(player, radio))
            .setCallback(Callback())
            .setSessionActivity(open)
            // A live radio has no position; the 3 s position broadcast only re-sends the same state.
            .setPeriodicPositionUpdateEnabled(false)
            .build()
        // Status bar and notification show the app's mark instead of Media3's generic play icon.
        setMediaNotificationProvider(
            DefaultMediaNotificationProvider.Builder(this).build().apply { setSmallIcon(R.drawable.ic_stat_sysradio) },
        )
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo) = session

    /** Swiping the app away from the overview stops the radio (by design). */
    override fun onTaskRemoved(rootIntent: Intent?) {
        engine?.disconnect()
        pauseAllPlayersAndStopSelf()
    }

    override fun onDestroy() {
        keepScreen(false)
        session?.run {
            release()
        }
        session = null
        engine?.release()
        engine = null
        exo?.release()
        exo = null
        super.onDestroy()
    }

    /**
     * On TV sticks the display carries the audio over HDMI: when it goes to sleep, playback
     * stops. Hold a screen lock while a station plays or connects (TV only), release it at once
     * otherwise so the TV can sleep again.
     */
    @Suppress("DEPRECATION") // SCREEN_DIM_WAKE_LOCK still keeps the display on; no replacement outside an activity
    private fun keepScreen(on: Boolean) {
        if (on) {
            if (screenLock?.isHeld == true || !isTelevision(this)) return
            val power = getSystemService(Context.POWER_SERVICE) as PowerManager
            screenLock = power.newWakeLock(PowerManager.SCREEN_DIM_WAKE_LOCK, "sysradio:tv-playback")
                .apply {
                    setReferenceCounted(false)
                    acquire()
                }
        } else {
            screenLock?.takeIf { it.isHeld }?.release()
            screenLock = null
        }
    }

    private fun publish(state: RadioState) {
        keepScreen(state.holdsScreen)
        val extras = Bundle().apply { putString(Cmd.JSON, state.toJson().toString()) }
        session?.setSessionExtras(extras)
    }

    private inner class Callback : MediaSession.Callback {
        override fun onConnect(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
        ): MediaSession.ConnectionResult {
            val own = controller.packageName == packageName
            // Only this app, its notification controller and trusted system controllers (system UI,
            // Bluetooth, media keys). Other apps get nothing.
            if (!own && !session.isMediaNotificationController(controller) && !controller.isTrusted) {
                return MediaSession.ConnectionResult.reject()
            }
            // Custom commands only for this app; everyone else gets the standard transport controls.
            val commands = MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS.buildUpon()
            if (own) Cmd.ALL.forEach { commands.add(SessionCommand(it, Bundle.EMPTY)) }
            return MediaSession.ConnectionResult.accept(
                commands.build(),
                MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS,
            )
        }

        override fun onCustomCommand(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
            customCommand: SessionCommand,
            args: Bundle,
        ): ListenableFuture<SessionResult> {
            val radio = engine
            if (radio == null || controller.packageName != packageName) {
                return Futures.immediateFuture(SessionResult(SessionResult.RESULT_ERROR_PERMISSION_DENIED))
            }
            val json = args.getString(Cmd.JSON)?.let { JSONObject(it) } ?: JSONObject()
            when (customCommand.customAction) {
                Cmd.PLAY -> radio.play(Station.fromJson(json.getJSONObject("station")))
                Cmd.STOP -> radio.disconnect()
                Cmd.VOLUME -> radio.setVolume(json.optDouble("volume", 0.8), json.optBoolean("muted", false))
                Cmd.QUEUE -> radio.setQueue(stations(json.optJSONArray("stations")))
                Cmd.SLEEP -> radio.setSleepTimer(if (json.isNull("untilMs")) null else json.getLong("untilMs"))
                Cmd.TITLE -> radio.onTitle(json.optString("session"), json.optString("title"))
                Cmd.EQ -> eq.request(eqRequest(json))
                Cmd.STATE -> {}
                else -> return Futures.immediateFuture(SessionResult(SessionResult.RESULT_ERROR_NOT_SUPPORTED))
            }
            val result = Bundle().apply { putString(Cmd.JSON, radio.state().toJson().toString()) }
            return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS, result))
        }
    }

    private fun eqRequest(json: JSONObject): EqRequest {
        val list = json.optJSONArray("gains")
        val gains = DoubleArray(EqDsp.BANDS) { list?.optDouble(it, 0.0) ?: 0.0 }
        return EqRequest(json.optBoolean("enabled", false), gains, json.optDouble("preGainDb", 0.0))
    }

    private fun stations(array: JSONArray?): List<Station> =
        (0 until (array?.length() ?: 0)).map { Station.fromJson(array!!.getJSONObject(it)) }
}

/** The default renderers with the equalizer stage in the audio sink. */
private class EqRenderersFactory(context: Context, private val eq: EqProcessor) : DefaultRenderersFactory(context) {
    override fun buildAudioSink(
        context: Context,
        enableFloatOutput: Boolean,
        enableAudioTrackPlaybackParams: Boolean,
    ): AudioSink = DefaultAudioSink.Builder(context)
        .setEnableFloatOutput(enableFloatOutput)
        .setEnableAudioOutputPlaybackParameters(enableAudioTrackPlaybackParams)
        .setAudioProcessors(arrayOf(eq))
        .build()
}
