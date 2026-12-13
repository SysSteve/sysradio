package de.syssteve.sysradio.media

import org.junit.Assert.assertEquals
import org.junit.Test

class DistributionTest {
    private val own = Distribution.OWN_CERT_SHA256

    @Test
    fun ownCertificateIsGithub() {
        assertEquals("github", Distribution.of(listOf(own), false))
    }

    @Test
    fun foreignCertificateIsStore() {
        assertEquals("store", Distribution.of(listOf("aa:bb"), false))
    }

    @Test
    fun debugBuildIsGithub() {
        assertEquals("github", Distribution.of(listOf("aa:bb"), true))
    }

    @Test
    fun caseAndColonsDoNotMatter() {
        assertEquals("github", Distribution.of(listOf(own.lowercase().replace(":", "")), false))
    }

    @Test
    fun noCertificateIsStore() {
        assertEquals("store", Distribution.of(emptyList(), false))
    }

    @Test
    fun `unreadable signature counts as github`() {
        assertEquals("github", Distribution.of(null, false))
    }
}
