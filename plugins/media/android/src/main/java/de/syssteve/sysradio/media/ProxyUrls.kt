package de.syssteve.sysradio.media

import java.net.URLEncoder

/** URLs of the local stream proxy; same shape and parameter order as `proxied()` in `platform.ts`. */
object ProxyUrls {
    private fun enc(value: String) = URLEncoder.encode(value, "UTF-8")

    fun stream(base: String, token: String, url: String, session: Int) =
        "$base/stream?t=${enc(token)}&u=${enc(url)}&s=$session"

    fun hls(base: String, token: String, url: String) =
        "$base/hls?t=${enc(token)}&u=${enc(url)}"
}

/** Where the Rust shell says the proxy listens; set by `configure`, read by the service. */
object RadioConfig {
    @Volatile var base: String? = null
    @Volatile var token: String? = null

    fun get(): Pair<String, String>? {
        val b = base
        val t = token
        return if (b != null && t != null) b to t else null
    }
}
