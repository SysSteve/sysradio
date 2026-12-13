package de.syssteve.sysradio.media

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MediaLogicTest {
    /** The Gradle test task runs in the module directory (plugins/media/android). */
    private fun fixture(): JSONObject =
        JSONObject(File("../fixtures/neighbour.json").readText())

    @Test
    fun neighbourFollowsTheSharedFixture() {
        val cases = fixture().getJSONArray("cases")
        assertTrue(cases.length() >= 10)
        for (i in 0 until cases.length()) {
            val case = cases.getJSONObject(i)
            val queue = case.getJSONArray("queue").let { a -> (0 until a.length()).map { a.getString(it) } }
            val current = if (case.isNull("current")) null else case.getString("current")
            val expect = if (case.isNull("expect")) null else case.getString("expect")
            assertEquals(case.getString("name"), expect, Neighbour.id(queue, current, case.getInt("delta")))
        }
    }

    @Test
    fun retryWaitsAsTheWebPlayerDoes() {
        // RETRY_DELAYS_MS in src/lib/player.svelte.ts
        assertArrayEquals(longArrayOf(1000, 2000, 4000, 8000, 15000), Retry.DELAYS_MS)
    }

    @Test
    fun streamUrlHasTokenUrlAndSessionInThisOrder() {
        assertEquals(
            "http://127.0.0.1:5000/stream?t=abc&u=http%3A%2F%2Fexample.org%2Flive%3Fa%3D1%26b%3D2&s=7",
            ProxyUrls.stream("http://127.0.0.1:5000", "abc", "http://example.org/live?a=1&b=2", 7),
        )
    }

    @Test
    fun hlsUrlHasNoSession() {
        assertEquals(
            "http://127.0.0.1:5000/hls?t=abc&u=https%3A%2F%2Fexample.org%2Fa.m3u8",
            ProxyUrls.hls("http://127.0.0.1:5000", "abc", "https://example.org/a.m3u8"),
        )
    }

    @Test
    fun stateJsonUsesNullForNothing() {
        val json = RadioState("idle", null, "", null).toJson()
        assertTrue(json.isNull("stationId"))
        assertTrue(json.isNull("sleepUntil"))
        assertEquals("idle", json.getString("status"))
        val full = RadioState("playing", "s1", "Song", 1700000000000).toJson()
        assertEquals("s1", full.getString("stationId"))
        assertEquals(1700000000000, full.getLong("sleepUntil"))
    }

    @Test
    fun stationReadsOptionalFields() {
        val station = Station.fromJson(JSONObject("""{"id":"x","name":"X","url":"http://x"}"""))
        assertEquals(false, station.hls)
        assertEquals("", station.artworkUrl)
    }

    @Test
    fun screenIsHeldOnlyWhileAStationPlaysOrConnects() {
        val held = listOf(RadioEngine.CONNECTING, RadioEngine.PLAYING, RadioEngine.RECONNECTING)
        for (status in held) assertTrue(status, RadioState(status, "s1", "", null).holdsScreen)
        for (status in listOf(RadioEngine.IDLE, RadioEngine.ERROR)) {
            assertEquals(status, false, RadioState(status, "s1", "", null).holdsScreen)
        }
    }
}
