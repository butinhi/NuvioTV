package com.nuvio.tv.ui.screens.player.narration

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NarrationTextTest {
    @Test
    fun `removes markup, sound descriptions and speaker dashes`() {
        assertEquals(
            "Anh đi đâu đấy? Về nhà.",
            NarrationText.clean("<i>- Anh đi đâu đấy?</i>\n- Về nhà. [tiếng cửa]")
        )
        assertEquals("", NarrationText.clean("♪ ♪"))
        assertEquals("", NarrationText.clean("(nhạc nền)"))
    }

    @Test
    fun `reads Vietnamese but not other languages`() {
        val detector = VietnameseDetector(window = 2)
        assertFalse(detector.accepts("Where are you going?"))
        assertFalse(detector.accepts("Où êtes-vous allé ?"))
        assertTrue(detector.accepts("Được rồi."))
        assertTrue(detector.accepts("Anh."))
        assertTrue(detector.accepts("Em."))
        assertFalse(detector.accepts("Hello."))
    }

    @Test
    fun `speaks faster when behind and never above the limit`() {
        assertTrue(NarrationText.speechRate(20, 1) > NarrationText.speechRate(20, 0))
        assertTrue(NarrationText.speechRate(100, 0) > NarrationText.speechRate(20, 0))
        assertEquals(1.9f, NarrationText.speechRate(200, 9), 0.001f)
    }
}
