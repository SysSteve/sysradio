package de.syssteve.sysradio.media

import org.json.JSONObject

/** The part of a station the native side needs (see `NativeStation` in `native-media.ts`). */
data class Station(
    val id: String,
    val name: String,
    val url: String,
    val hls: Boolean,
    val artworkUrl: String,
) {
    companion object {
        fun fromJson(o: JSONObject) = Station(
            id = o.getString("id"),
            name = o.getString("name"),
            url = o.getString("url"),
            hls = o.optBoolean("hls", false),
            artworkUrl = o.optString("artworkUrl", ""),
        )
    }
}

/** Playback state reported to the web view (`NativeState`). */
data class RadioState(
    val status: String,
    val stationId: String?,
    val title: String,
    val sleepUntil: Long?,
) {
    /** A station is playing or on its way: the TV must keep its display awake. */
    val holdsScreen get() = holdsScreen(status)

    companion object {
        fun holdsScreen(status: String) = status == RadioEngine.CONNECTING || status == RadioEngine.PLAYING ||
            status == RadioEngine.RECONNECTING
    }

    fun toJson(): JSONObject = JSONObject()
        .put("status", status)
        .put("stationId", stationId ?: JSONObject.NULL)
        .put("title", title)
        .put("sleepUntil", sleepUntil ?: JSONObject.NULL)
}

/** Names and extras keys of the custom session commands between the plugin and the service. */
object Cmd {
    const val PLAY = "sysradio.play"
    const val STOP = "sysradio.stop"
    const val VOLUME = "sysradio.volume"
    const val QUEUE = "sysradio.queue"
    const val SLEEP = "sysradio.sleep"
    const val TITLE = "sysradio.title"
    const val STATE = "sysradio.state"
    const val EQ = "sysradio.eq"
    val ALL = listOf(PLAY, STOP, VOLUME, QUEUE, SLEEP, TITLE, STATE, EQ)

    /** Arguments and results travel as one JSON string. */
    const val JSON = "json"
}
