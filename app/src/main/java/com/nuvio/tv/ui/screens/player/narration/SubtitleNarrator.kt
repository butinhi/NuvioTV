package com.nuvio.tv.ui.screens.player.narration

import android.content.Context
import android.media.AudioAttributes
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import java.util.Locale

/**
 * Reads Vietnamese subtitle lines with the device's text-to-speech engine.
 * Every method runs on the main thread.
 */
internal class SubtitleNarrator(
    context: Context,
    private val onSpeakingChanged: (Boolean) -> Unit,
    private val onUnavailable: () -> Unit
) {
    private enum class EngineState { STARTING, READY, FAILED }

    private val handler = Handler(Looper.getMainLooper())
    private val detector = VietnameseDetector()
    private val pending = LinkedHashSet<String>()
    private var nextId = 0L
    private var released = false
    private var speaking = false
    private var engineState = EngineState.STARTING
    private val restoreVolume = Runnable { setSpeaking(false) }

    private val tts: TextToSpeech = TextToSpeech(context.applicationContext) { status ->
        handler.post { onEngineReady(status) }
    }

    private fun onEngineReady(status: Int) {
        if (released) return
        val language = if (status == TextToSpeech.SUCCESS) {
            runCatching { tts.setLanguage(Locale("vi", "VN")) }.getOrDefault(TextToSpeech.ERROR)
        } else {
            TextToSpeech.ERROR
        }
        if (language < TextToSpeech.LANG_AVAILABLE) {
            Log.w(TAG, "No Vietnamese voice (status=$status, language=$language)")
            engineState = EngineState.FAILED
            onUnavailable()
            return
        }
        tts.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
        )
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {
                handler.post {
                    if (utteranceId != null && utteranceId in pending) {
                        handler.removeCallbacks(restoreVolume)
                        setSpeaking(true)
                    }
                }
            }

            override fun onDone(utteranceId: String?) = finish(utteranceId)

            override fun onStop(utteranceId: String?, interrupted: Boolean) = finish(utteranceId)

            @Deprecated("Required by the base class")
            override fun onError(utteranceId: String?) = finish(utteranceId)
        })
        engineState = EngineState.READY
    }

    /** Returns whether this subtitle is being read, or null when the line has nothing to say. */
    fun speak(rawText: String): Boolean? {
        if (released || engineState != EngineState.READY) return false
        val text = NarrationText.clean(rawText)
        if (text.isEmpty()) return null
        if (!detector.accepts(text)) return false
        // Already two lines behind: drop the backlog instead of drifting away from the picture.
        val flush = pending.size >= MAX_PENDING
        if (flush) pending.clear()
        tts.setSpeechRate(NarrationText.speechRate(text.length, pending.size))
        val id = "narration-${nextId++}"
        pending += id
        val mode = if (flush) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
        if (tts.speak(text, mode, null, id) != TextToSpeech.SUCCESS) {
            finish(id)
            return false
        }
        return true
    }

    /** Silences the voice on pause, seek or when narration is switched off. */
    fun stop() {
        pending.clear()
        handler.removeCallbacks(restoreVolume)
        if (engineState == EngineState.READY) runCatching { tts.stop() }
        setSpeaking(false)
    }

    fun release() {
        if (released) return
        stop()
        released = true
        handler.removeCallbacksAndMessages(null)
        runCatching { tts.shutdown() }
    }

    private fun finish(utteranceId: String?) {
        handler.post {
            if (utteranceId != null) pending.remove(utteranceId)
            if (pending.isEmpty() && speaking) {
                handler.removeCallbacks(restoreVolume)
                // Short hold so the film's sound does not pump between consecutive lines.
                handler.postDelayed(restoreVolume, RESTORE_DELAY_MS)
            }
        }
    }

    private fun setSpeaking(value: Boolean) {
        if (speaking == value) return
        speaking = value
        onSpeakingChanged(value)
    }

    private companion object {
        const val TAG = "SubtitleNarrator"
        const val MAX_PENDING = 2
        const val RESTORE_DELAY_MS = 450L
    }
}
