package de.syssteve.sysradio.media

import androidx.media3.common.MediaMetadata
import java.io.ByteArrayInputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class ArtworkTest {
    private val station = Station("a", "Radio A", "http://example.org/live", false, "http://127.0.0.1:5000/logo?t=secret&u=x")

    @Test
    fun metadataNeverCarriesAnAddressWithTheToken() {
        val picture = byteArrayOf(1, 2, 3)
        for (art in listOf(null, picture)) {
            val meta = RadioEngine.metadata(station, "Song", art)
            assertNull(meta.artworkUri)
            assertFalse(meta.toString().contains("secret"))
        }
        val withArt = RadioEngine.metadata(station, "", picture)
        assertArrayEquals(picture, withArt.artworkData)
        assertEquals(MediaMetadata.PICTURE_TYPE_FRONT_COVER, withArt.artworkDataType)
        assertNull(RadioEngine.metadata(station, "", null).artworkData)
    }

    @Test
    fun readLimitedStopsAtTheLimit() {
        assertArrayEquals(ByteArray(10) { 7 }, ArtworkLoader.readLimited(ByteArrayInputStream(ByteArray(10) { 7 }), 10))
        assertNull(ArtworkLoader.readLimited(ByteArrayInputStream(ByteArray(11)), 10))
    }

    @Test
    fun sampleSizeKeepsAtLeastTheTargetSide() {
        assertEquals(1, ArtworkLoader.sampleSize(512, 300))
        assertEquals(1, ArtworkLoader.sampleSize(900, 900))
        assertEquals(2, ArtworkLoader.sampleSize(1024, 1024))
        assertEquals(4, ArtworkLoader.sampleSize(2500, 100))
    }
}
