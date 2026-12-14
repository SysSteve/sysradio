package de.syssteve.sysradio.media

import org.junit.Assert.assertEquals
import org.junit.Test

class ScreenWakeTest {
    private val applied = ArrayList<Boolean>()
    private val wake = ScreenWake { applied.add(it) }

    @Test
    fun theAppAloneHoldsAndReleasesTheScreen() {
        wake.appWants(true)
        wake.appWants(false)
        assertEquals(listOf(true, false), applied)
    }

    @Test
    fun theTvKeepsTheScreenWhenTheAppLetsGo() {
        wake.tvPlaying(true)
        wake.appWants(true)
        wake.appWants(false)
        assertEquals(true, applied.last())
    }

    @Test
    fun theAppKeepsTheScreenWhenPlaybackEndsOnTv() {
        wake.appWants(true)
        wake.tvPlaying(true)
        wake.tvPlaying(false)
        assertEquals(true, applied.last())
    }

    @Test
    fun releasedOnlyWhenNeitherWantsIt() {
        wake.tvPlaying(true)
        wake.appWants(true)
        wake.tvPlaying(false)
        wake.appWants(false)
        assertEquals(false, applied.last())
        assertEquals(listOf(true, true, true, false), applied)
    }

    @Test
    fun refreshRepeatsTheCurrentWish() {
        wake.appWants(true)
        wake.refresh()
        assertEquals(listOf(true, true), applied)
    }
}
