package de.syssteve.sysradio.media

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.WindowInsetsCompat
import androidx.media3.session.MediaController
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import androidx.media3.session.SessionToken
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.common.util.concurrent.ListenableFuture
import org.json.JSONArray
import org.json.JSONObject
import java.util.Collections
import java.util.Locale
import java.util.WeakHashMap
import java.util.concurrent.atomic.AtomicInteger

@InvokeArg
class StationArg {
    lateinit var id: String
    lateinit var name: String
    lateinit var url: String
    var hls: Boolean = false
    var artworkUrl: String = ""
}

@InvokeArg
class PlayArgs {
    lateinit var station: StationArg
}

@InvokeArg
class VolumeArgs {
    var volume: Double = 0.8
    var muted: Boolean = false
}

@InvokeArg
class QueueArgs {
    var stations: List<StationArg> = emptyList()
}

@InvokeArg
class SleepArgs {
    var untilMs: Long? = null
}

@InvokeArg
class EqArgs {
    var enabled: Boolean = false
    var gains: List<Double> = emptyList()
    var preGainDb: Double = 0.0
}

@InvokeArg
class SpectrumArgs {
    var enabled: Boolean = false
}

@InvokeArg
class OnArgs {
    var on: Boolean = false
}

@InvokeArg
class ConfigureArgs {
    lateinit var base: String
    lateinit var token: String
}

@InvokeArg
class TitleArgs {
    lateinit var session: String
    lateinit var title: String
}

/**
 * The web view's door to the native player. Commands go to the [PlaybackService] as custom
 * session commands; its state comes back as session extras and leaves as the `state` event.
 * Never logs URLs (they carry the proxy token).
 */
@TauriPlugin
class MediaPlugin(private val activity: Activity) : Plugin(activity) {
    private val main = Handler(Looper.getMainLooper())
    private var controller: MediaController? = null
    private var connecting: ListenableFuture<MediaController>? = null
    private val waiting = ArrayList<Pair<Invoke, (MediaController) -> Unit>>()
    private var webView: WebView? = null
    private var insets: IntArray? = null
    private var spectrumWanted = false
    private var foreground = true
    /** The resumed activity: its window carries the keep-screen-on flag and the immersive mode. */
    private var current: Activity = activity
    private var immersive = false
    private val wake = ScreenWake { on -> keepScreenOn(on) }
    private val spectrumPending = AtomicInteger()
    /** Activities that carry the back callback already (each gets it once). */
    private val backHandled = Collections.newSetFromMap(WeakHashMap<Activity, Boolean>())

    private val listener = object : MediaController.Listener {
        override fun onExtrasChanged(controller: MediaController, extras: Bundle) {
            emit(extras)
        }

        override fun onDisconnected(controller: MediaController) {
            this@MediaPlugin.controller = null
            connecting = null
        }
    }

    override fun load(webView: WebView) {
        this.webView = webView
        SpectrumHub.listener = sendSpectrum
        main.post {
            connect()
            watchInsets(webView)
            handleBack(activity)
        }
    }

    override fun onPause(activity: AppCompatActivity) {
        foreground = false
        applySpectrum()
    }

    /**
     * A new activity (e.g. after the display size or density changed) brings a new web view,
     * but Tauri loads a plugin only once: follow the web view and send the insets again. The
     * spectrum listener, dropped when the previous activity was destroyed, comes back as well
     * (activities are destroyed before their successor resumes).
     */
    override fun onResume(activity: AppCompatActivity) {
        foreground = true
        current = activity
        SpectrumHub.listener = sendSpectrum
        applySpectrum()
        // A new activity starts without the window flag and the hidden bars.
        wake.refresh()
        applyImmersive()
        main.post {
            refreshInsets(activity)
            handleBack(activity)
        }
    }

    /**
     * The hardware back button reaches the page as the event `back`, in every activity of the
     * process. Tauri's own back button event cannot do that: Tauri builds its plugins once per
     * process and registers the app plugin's callback on the first activity only, so an activity
     * Android builds anew never delivers it. Callbacks added later go first, so this one also
     * comes before the app plugin's in the first activity; the dispatcher calls only one.
     * Without a listener (the page is not loaded yet) the next callback decides (MainActivity: to
     * the background).
     */
    private fun handleBack(activity: Activity) {
        val owner = activity as? AppCompatActivity ?: return
        if (owner.isDestroyed || !backHandled.add(owner)) return
        owner.onBackPressedDispatcher.addCallback(owner, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (hasListener(BACK_EVENT)) {
                    trigger(BACK_EVENT, JSObject())
                    return
                }
                isEnabled = false
                owner.onBackPressedDispatcher.onBackPressed()
                isEnabled = true
            }
        })
    }

    private fun applySpectrum() {
        SpectrumHub.enabled = spectrumWanted && foreground
    }

    /**
     * Runs on the playback thread, about 20 times per second. The web view gets each spectrum on the
     * main thread; if that is busy, what piles up beyond [SPECTRUM_BACKLOG] is dropped.
     */
    private val sendSpectrum: (IntArray, Int) -> Unit = { bins, sampleRate ->
        if (spectrumPending.incrementAndGet() > SPECTRUM_BACKLOG) {
            spectrumPending.decrementAndGet()
        } else {
            main.post {
                spectrumPending.decrementAndGet()
                val event = JSObject()
                event.put("bins", JSONArray(bins))
                event.put("sampleRate", sampleRate)
                trigger("spectrum", event)
            }
        }
    }

    override fun onDestroy(activity: AppCompatActivity) {
        // The page dies with its activity and starts over with the stage closed.
        immersive = false
        wake.appWants(false)
        spectrumWanted = false
        applySpectrum()
        SpectrumHub.listener = null
        controller?.release()
        controller = null
        connecting = null
    }

    // --- Commands from the web view ----------------------------------------------------------

    @Command
    fun play(invoke: Invoke) {
        val station = invoke.parseArgs(PlayArgs::class.java).station
        send(invoke, Cmd.PLAY, JSONObject().put("station", station.toJson()))
    }

    @Command
    fun stop(invoke: Invoke) = send(invoke, Cmd.STOP, JSONObject())

    @Command
    fun setVolume(invoke: Invoke) {
        val args = invoke.parseArgs(VolumeArgs::class.java)
        send(invoke, Cmd.VOLUME, JSONObject().put("volume", args.volume).put("muted", args.muted))
    }

    @Command
    fun setQueue(invoke: Invoke) {
        val args = invoke.parseArgs(QueueArgs::class.java)
        val list = JSONArray()
        args.stations.forEach { list.put(it.toJson()) }
        send(invoke, Cmd.QUEUE, JSONObject().put("stations", list))
    }

    @Command
    fun setSleepTimer(invoke: Invoke) {
        val args = invoke.parseArgs(SleepArgs::class.java)
        send(invoke, Cmd.SLEEP, JSONObject().put("untilMs", args.untilMs ?: JSONObject.NULL))
    }

    /** The equalizer lives in the service (audio processor); it keeps its settings across stations. */
    @Command
    fun setEq(invoke: Invoke) {
        val args = invoke.parseArgs(EqArgs::class.java)
        send(
            invoke,
            Cmd.EQ,
            JSONObject()
                .put("enabled", args.enabled)
                .put("gains", JSONArray(args.gains))
                .put("preGainDb", args.preGainDb),
        )
    }

    /** The spectrum comes from the same audio stage through [SpectrumHub]; only while the app is in front. */
    @Command
    fun setSpectrum(invoke: Invoke) {
        spectrumWanted = invoke.parseArgs(SpectrumArgs::class.java).enabled
        applySpectrum()
        invoke.resolve()
    }

    /** The stage is open and plays: the display stays on (phone and tablet; TV has its own reason). */
    @Command
    fun setKeepAwake(invoke: Invoke) {
        wake.appWants(invoke.parseArgs(OnArgs::class.java).on)
        invoke.resolve()
    }

    /** The stage hides the system bars; a swipe from the edge shows them briefly. */
    @Command
    fun setImmersive(invoke: Invoke) {
        immersive = invoke.parseArgs(OnArgs::class.java).on
        applyImmersive()
        invoke.resolve()
    }

    @Command
    fun getState(invoke: Invoke) {
        whenConnected(invoke) { c ->
            call(c, Cmd.STATE, JSONObject(), invoke) { result ->
                val json = result.extras.getString(Cmd.JSON)
                if (json == null) invoke.reject("no state") else invoke.resolve(JSObject(json))
            }
        }
    }

    @Command
    fun deviceInfo(invoke: Invoke) {
        // The page is loaded when it asks: a good moment to hand over the insets again, to the
        // web view of the activity that asks (a new one after the activity was recreated).
        val origin = invoke.activity
        main.post { refreshInsets(origin) }
        val result = JSObject()
        result.put("tv", isTv())
        result.put("distribution", Distribution.detect(activity))
        invoke.resolve(result)
    }

    /**
     * Android: back to the home screen without closing the app, so the radio and the process live
     * on. Moves the activity of the page that asks: the one this plugin was built with may have
     * been destroyed since (a new activity in the same process), and moving that one does nothing.
     */
    @Command
    fun moveToBack(invoke: Invoke) {
        val origin = invoke.activity
        main.post {
            val current = origin?.takeUnless { it.isFinishing || it.isDestroyed } ?: activity
            current.moveTaskToBack(true)
            invoke.resolve()
        }
    }

    /**
     * Android (TV has no recent-apps swipe): ends the app. The page flushes its store first.
     * Here, on the main thread: stop playback, release the controller (like [onDestroy]) and stop
     * the playback service, so it runs its own `onDestroy` (session, player, notification). Then
     * the task is finished and removed. The result is sent before the process is killed, one
     * second later ([QUIT_KILL_DELAY_MS]), so the memory is free again.
     */
    @Command
    fun quit(invoke: Invoke) {
        val origin = invoke.activity
        main.post {
            val current = origin?.takeUnless { it.isFinishing || it.isDestroyed } ?: activity
            controller?.stop()
            controller?.release()
            controller = null
            connecting = null
            current.applicationContext.stopService(Intent(current, PlaybackService::class.java))
            current.finishAndRemoveTask()
            invoke.resolve()
            main.postDelayed({ Process.killProcess(Process.myPid()) }, QUIT_KILL_DELAY_MS)
        }
    }

    // --- From the Rust shell (not callable by the web view) ----------------------------------

    @Command
    fun configure(invoke: Invoke) {
        val args = invoke.parseArgs(ConfigureArgs::class.java)
        RadioConfig.base = args.base
        RadioConfig.token = args.token
        invoke.resolve()
    }

    @Command
    fun title(invoke: Invoke) {
        val args = invoke.parseArgs(TitleArgs::class.java)
        send(invoke, Cmd.TITLE, JSONObject().put("session", args.session).put("title", args.title))
    }

    // --- Connection to the service -----------------------------------------------------------

    private fun connect() {
        if (controller != null || connecting != null) return
        val context = activity.applicationContext
        val token = SessionToken(context, ComponentName(context, PlaybackService::class.java))
        val future = MediaController.Builder(context, token)
            .setListener(listener)
            .setApplicationLooper(Looper.getMainLooper())
            .buildAsync()
        connecting = future
        future.addListener({
            try {
                val c = future.get()
                controller = c
                // The process may have outlived the web view: hand over the current state.
                emit(c.sessionExtras)
                waiting.toList().also { waiting.clear() }.forEach { (_, action) -> action(c) }
            } catch (e: Exception) {
                connecting = null
                Log.w(TAG, "could not connect to the playback service: ${e.javaClass.simpleName}")
                // Nobody may wait forever for a service that is not there.
                waiting.toList().also { waiting.clear() }.forEach { (invoke, _) -> invoke.reject("player not available") }
            }
        }, ContextCompat.getMainExecutor(context))
    }

    private fun whenConnected(invoke: Invoke, action: (MediaController) -> Unit) {
        main.post {
            val c = controller
            if (c != null) action(c) else {
                waiting.add(invoke to action)
                connect()
            }
        }
    }

    private fun send(invoke: Invoke, action: String, args: JSONObject) {
        whenConnected(invoke) { c -> call(c, action, args, invoke) { invoke.resolve() } }
    }

    private fun call(
        c: MediaController,
        action: String,
        args: JSONObject,
        invoke: Invoke,
        done: (SessionResult) -> Unit,
    ) {
        val extras = Bundle().apply { putString(Cmd.JSON, args.toString()) }
        val future = c.sendCustomCommand(SessionCommand(action, Bundle.EMPTY), extras)
        future.addListener({
            try {
                val result = future.get()
                if (result.resultCode == SessionResult.RESULT_SUCCESS) done(result)
                else invoke.reject("command failed (${result.resultCode})")
            } catch (e: Exception) {
                invoke.reject("command failed")
            }
        }, ContextCompat.getMainExecutor(activity))
    }

    private fun emit(extras: Bundle) {
        val json = extras.getString(Cmd.JSON) ?: return
        val state = JSObject(json)
        if (isTv()) wake.tvPlaying(state.optString("status").let(RadioState::holdsScreen))
        trigger("state", state)
    }

    // --- Device and window -------------------------------------------------------------------

    private fun isTv(): Boolean = isTelevision(activity)

    /** Sets or clears the keep-screen-on flag; [wake] decides, because the TV and the stage both want it. */
    private fun keepScreenOn(on: Boolean) {
        val target = current
        target.runOnUiThread {
            val flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            if (on) target.window.addFlags(flag) else target.window.clearFlags(flag)
        }
    }

    private fun applyImmersive() {
        val target = current.takeUnless { it.isFinishing || it.isDestroyed } ?: return
        target.runOnUiThread {
            val controller = WindowCompat.getInsetsController(target.window, target.window.decorView)
            if (immersive) {
                controller.systemBarsBehavior =
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                controller.hide(WindowInsetsCompat.Type.systemBars())
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars())
            }
        }
    }

    /**
     * The WebView does not report the system bars as safe-area insets under edge-to-edge, so the
     * page gets them as `--sys-inset-*` (CSS pixels); the UI takes the larger of both. They are
     * sent whenever the insets change, whenever an activity resumes and whenever the page asks
     * for the device info (it has just loaded).
     */
    private fun watchInsets(view: WebView) {
        webView = view
        ViewCompat.setOnApplyWindowInsetsListener(view) { v, windowInsets ->
            insets = barsOf(windowInsets)
            applyInsets(v as WebView)
            windowInsets
        }
        ViewCompat.requestApplyInsets(view)
    }

    /** Finds the current web view of [origin], follows it if it is new, and sends the insets. */
    private fun refreshInsets(origin: Activity?) {
        val found = origin?.takeUnless { it.isFinishing || it.isDestroyed }
            ?.window?.decorView?.let { findWebView(it) }
        val view = found ?: webView ?: return
        if (view !== webView) watchInsets(view)
        // Read them fresh: the stored ones may come from the old window or density.
        ViewCompat.getRootWindowInsets(view)?.let { insets = barsOf(it) }
        applyInsets(view)
    }

    private fun barsOf(windowInsets: WindowInsetsCompat): IntArray {
        val bars = windowInsets.getInsets(
            WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
        )
        return intArrayOf(bars.top, bars.right, bars.bottom, bars.left)
    }

    private fun findWebView(view: View): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) {
            for (i in 0 until view.childCount) findWebView(view.getChildAt(i))?.let { return it }
        }
        return null
    }

    private fun applyInsets(view: WebView) {
        val px = insets ?: return
        val density = view.resources.displayMetrics.density
        fun css(value: Int) = String.format(Locale.ROOT, "%.2fpx", value / density)
        view.evaluateJavascript(
            "(function(){var e=document.documentElement;if(!e)return;var s=e.style;" +
                "s.setProperty('--sys-inset-top','${css(px[0])}');" +
                "s.setProperty('--sys-inset-right','${css(px[1])}');" +
                "s.setProperty('--sys-inset-bottom','${css(px[2])}');" +
                "s.setProperty('--sys-inset-left','${css(px[3])}');})()",
            null,
        )
    }

    private fun StationArg.toJson() = JSONObject()
        .put("id", id)
        .put("name", name)
        .put("url", url)
        .put("hls", hls)
        .put("artworkUrl", artworkUrl)

    companion object {
        private const val TAG = "SysRadioMedia"
        private const val SPECTRUM_BACKLOG = 10
        private const val BACK_EVENT = "back"
        private const val QUIT_KILL_DELAY_MS = 1000L
    }
}
