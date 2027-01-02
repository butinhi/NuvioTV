package com.nuvio.tv.core.player

import androidx.annotation.OptIn
import androidx.media3.common.Format
import androidx.media3.common.util.Consumer
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.text.CuesWithTiming
import androidx.media3.extractor.text.SubtitleParser

/**
 * Lines of the text subtitles inside the film, seen while the file is being buffered, so well before they are shown.
 * Kept per track, because the viewer may pick a track after its first lines were already read.
 */
@OptIn(UnstableApi::class)
internal object EmbeddedSubtitleTap {
    private const val KEPT_LINES = 400

    private val lines = HashMap<String, ArrayDeque<String>>()

    @Volatile
    var listener: ((trackKey: String, text: String) -> Unit)? = null

    /** The player prefixes track ids with the index of the merged source ("1:3"); the file's own id comes last. */
    fun trackKey(formatId: String?): String = formatId.orEmpty().substringAfterLast(':')

    fun recentLines(trackKey: String, count: Int): List<String> = synchronized(lines) {
        lines[trackKey]?.takeLast(count).orEmpty()
    }

    fun clear() = synchronized(lines) { lines.clear() }

    fun wrap(format: Format, parser: SubtitleParser): SubtitleParser {
        val key = trackKey(format.id)
        if (key.isEmpty()) return parser
        return object : SubtitleParser by parser {
            override fun parse(
                data: ByteArray,
                offset: Int,
                length: Int,
                outputOptions: SubtitleParser.OutputOptions,
                output: Consumer<CuesWithTiming>
            ) {
                parser.parse(data, offset, length, outputOptions) { cues ->
                    cues.cues.forEach { cue -> cue.text?.toString()?.let { record(key, it) } }
                    output.accept(cues)
                }
            }
        }
    }

    private fun record(key: String, text: String) {
        if (text.isBlank()) return
        synchronized(lines) {
            val kept = lines.getOrPut(key) { ArrayDeque() }
            kept.addLast(text)
            if (kept.size > KEPT_LINES) kept.removeFirst()
        }
        listener?.invoke(key, text)
    }
}
