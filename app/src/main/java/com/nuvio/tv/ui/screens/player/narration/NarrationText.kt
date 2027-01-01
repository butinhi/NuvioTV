package com.nuvio.tv.ui.screens.player.narration

/** Pure text rules for reading Vietnamese subtitles aloud. */
internal object NarrationText {
    private val tag = Regex("<[^>]*>|\\{[^}]*\\}")
    private val soundDescription = Regex("\\[[^\\]]*\\]|\\([^)]*\\)")
    private val musicNotes = Regex("[♪♫♬♩#*_]+")
    private val leadingDash = Regex("(?m)^\\s*[-–—]\\s*")
    private val whitespace = Regex("\\s+")

    // Letters that no other common subtitle language uses, so French or Portuguese is not matched.
    private val vietnameseOnly = Regex("[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]", RegexOption.IGNORE_CASE)

    fun clean(raw: String): String {
        val text = raw
            .replace(tag, " ")
            .replace(soundDescription, " ")
            .replace(musicNotes, " ")
            .replace(leadingDash, "")
            .replace(whitespace, " ")
            .trim()
        return if (text.any(Char::isLetterOrDigit)) text else ""
    }

    fun looksVietnamese(text: String): Boolean = vietnameseOnly.containsMatchIn(text)

    /** Long lines and a growing queue are read faster so the voice keeps up with the picture. */
    fun speechRate(textLength: Int, pendingLines: Int): Float {
        val base = when {
            textLength > 90 -> 1.45f
            textLength > 60 -> 1.3f
            textLength > 35 -> 1.2f
            else -> 1.1f
        }
        return (base + 0.2f * pendingLines.coerceAtLeast(0)).coerceAtMost(1.9f)
    }
}

/** Short lines such as "Anh." carry no Vietnamese-only letter, so remember the recent ones. */
internal class VietnameseDetector(private val window: Int = 12) {
    private var linesSinceMatch = Int.MAX_VALUE

    fun accepts(text: String): Boolean {
        if (NarrationText.looksVietnamese(text)) {
            linesSinceMatch = 0
            return true
        }
        if (linesSinceMatch >= window) return false
        linesSinceMatch++
        return true
    }

    fun reset() {
        linesSinceMatch = Int.MAX_VALUE
    }
}
