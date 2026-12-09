package de.syssteve.sysradio.media

/** Waits before the reconnect attempts; after the last one the player gives up (as `RETRY_DELAYS_MS` in the web player). */
object Retry {
    val DELAYS_MS = longArrayOf(1000, 2000, 4000, 8000, 15000)
}
