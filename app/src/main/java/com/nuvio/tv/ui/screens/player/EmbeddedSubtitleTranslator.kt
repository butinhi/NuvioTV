package com.nuvio.tv.ui.screens.player

import com.nuvio.tv.core.unlock.VietnamesePass
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.text.TextOutput
import com.nuvio.tv.core.player.EmbeddedSubtitleTap
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * Translates the text subtitles stored inside the film into Vietnamese while it plays.
 * Lines are sent in small groups as the film buffers, so most are ready before they are shown.
 */
@OptIn(UnstableApi::class)
internal class EmbeddedSubtitleTranslator(
    private val scope: CoroutineScope,
    private val filmName: () -> String
) {
    private companion object {
        const val TAG = "EmbeddedTranslator"
        const val ENDPOINT = "https://nuviotv.18120.workers.dev/dich-cau"
        const val LINES_AT_START = 60
        const val FIRST_BATCH = 12
        const val BATCH = 40
        const val FULL_ENOUGH = 20
        // Keeps the number of requests within Gemini's free allowance per minute.
        const val SMALL_BATCH_GAP_MS = 10_000L
        const val RETRY_MS = 5_000L
        const val CONTEXT_LINES = 4
    }

    private val client by lazy { OkHttpClient.Builder().callTimeout(25, TimeUnit.SECONDS).build() }
    private val mainHandler = Handler(Looper.getMainLooper())
    private val translations = ConcurrentHashMap<String, String>()
    private val pending = LinkedHashSet<String>()
    private val asked = HashSet<String>()
    private var job: Job? = null

    @Volatile
    private var urgent = false

    @Volatile
    private var activeTrack: String? = null

    /** The output that redraws the line on screen once its translation arrives. */
    @Volatile
    var output: TranslatingTextOutput? = null

    val isActive: Boolean get() = activeTrack != null

    fun start(trackId: String?) {
        val key = EmbeddedSubtitleTap.trackKey(trackId)
        if (key.isEmpty() || activeTrack == key) return
        stop()
        activeTrack = key
        EmbeddedSubtitleTap.listener = { track, text -> if (track == activeTrack) request(text, first = false) }
        EmbeddedSubtitleTap.recentLines(key, LINES_AT_START).forEach { request(it, first = false) }
        urgent = true
        job = scope.launch { run() }
    }

    fun stop() {
        if (activeTrack == null) return
        activeTrack = null
        EmbeddedSubtitleTap.listener = null
        job?.cancel()
        job = null
        synchronized(pending) {
            pending.clear()
            // Lines still waiting must be asked for again next time.
            asked.retainAll(translations.keys)
        }
        refreshOutput()
    }

    fun clear() {
        stop()
        synchronized(pending) { asked.clear() }
        translations.clear()
        EmbeddedSubtitleTap.clear()
    }

    fun translate(cues: List<Cue>): List<Cue> {
        if (!isActive) return cues
        return cues.map { cue ->
            val text = cue.text?.toString()?.takeIf(String::isNotBlank) ?: return@map cue
            val translated = translations[text]
            if (translated == null) {
                request(text, first = true)
                cue
            } else {
                cue.buildUpon().setText(translated).build()
            }
        }
    }

    private fun request(text: String, first: Boolean) {
        synchronized(pending) {
            if (!asked.add(text)) return
            if (first) {
                val rest = pending.toList()
                pending.clear()
                pending.add(text)
                pending.addAll(rest)
                urgent = true
            } else {
                pending.add(text)
            }
        }
    }

    private suspend fun run() {
        var lastSentAt = 0L
        var firstBatch = true
        val context = ArrayDeque<String>()
        while (scope.isActive && isActive && VietnamesePass.isUnlocked) {
            val waiting = synchronized(pending) { pending.size }
            val soon = urgent || waiting >= FULL_ENOUGH || System.currentTimeMillis() - lastSentAt >= SMALL_BATCH_GAP_MS
            if (waiting == 0 || !soon) {
                delay(300)
                continue
            }
            val batch = synchronized(pending) {
                urgent = false
                pending.take(if (firstBatch) FIRST_BATCH else BATCH).also { pending.removeAll(it.toSet()) }
            }
            lastSentAt = System.currentTimeMillis()
            try {
                val answer = withContext(Dispatchers.IO) { send(batch, context.toList()) }
                var missing = 0
                batch.forEachIndexed { index, line ->
                    val translated = answer.optString(index).takeIf { it.isNotBlank() && !answer.isNull(index) }
                    if (translated != null) translations[line] = translated else missing++
                }
                if (missing > 0) Log.w(TAG, "$missing of ${batch.size} lines came back untranslated")
                firstBatch = false
                context.addAll(batch)
                while (context.size > CONTEXT_LINES) context.removeFirst()
                refreshOutput()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "Translation failed, trying again", e)
                synchronized(pending) {
                    val rest = pending.toList()
                    pending.clear()
                    pending.addAll(batch)
                    pending.addAll(rest)
                }
                delay(RETRY_MS)
            }
        }
    }

    private fun send(lines: List<String>, context: List<String>): JSONArray {
        val body = JSONObject()
            .put("name", filmName())
            .put("context", JSONArray(context))
            .put("lines", JSONArray(lines))
            .toString()
            .toRequestBody("application/json".toMediaType())
        val pass = VietnamesePass.pass
        val request = Request.Builder().url(ENDPOINT).post(body)
            .apply { pass?.let { header(VietnamesePass.HEADER, it) } }
            .build()
        client.newCall(request).execute().use { response ->
            if (response.code == 401) VietnamesePass.rejected(pass)
            if (!response.isSuccessful) throw IOException("HTTP ${response.code}")
            return JSONObject(response.body?.string().orEmpty()).getJSONArray("lines")
        }
    }

    private fun refreshOutput() {
        mainHandler.post { output?.refresh() }
    }
}

/** Swaps the film's own subtitle lines for their translation just before they are drawn. */
@OptIn(UnstableApi::class)
internal class TranslatingTextOutput(
    private val delegate: TextOutput,
    private val translator: EmbeddedSubtitleTranslator
) : TextOutput {
    private var last: CueGroup? = null

    init {
        translator.output = this
    }

    override fun onCues(cueGroup: CueGroup) {
        last = cueGroup
        delegate.onCues(translated(cueGroup))
    }

    @Deprecated("Uses the deprecated Media3 callback for text outputs.")
    override fun onCues(cues: List<Cue>) {
        @Suppress("DEPRECATION")
        delegate.onCues(translator.translate(cues))
    }

    fun refresh() {
        val group = last?.takeIf { it.cues.isNotEmpty() } ?: return
        val shown = translated(group)
        @Suppress("DEPRECATION")
        delegate.onCues(shown.cues)
        delegate.onCues(shown)
    }

    private fun translated(group: CueGroup): CueGroup =
        if (translator.isActive) CueGroup(translator.translate(group.cues), group.presentationTimeUs) else group
}
