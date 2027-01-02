package com.nuvio.tv.ui.screens.player

import android.widget.Toast
import com.nuvio.tv.R
import com.nuvio.tv.core.unlock.VietnamesePass
import com.nuvio.tv.ui.screens.player.narration.SubtitleNarrator
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

private const val NARRATION_FADE_STEPS = 12
private const val NARRATION_FADE_STEP_MS = 50L

internal fun PlayerRuntimeController.observeNarration() {
    val controller = this
    observeNarrationVolume()
    observeNarrationSubtitleVisibility()
    scope.launch {
        combine(
            playerSettingsDataStore.playerSettings
                .map { it.subtitleStyle.narrationEnabled }
                .distinctUntilChanged(),
            _uiState.map { it.isPlaying }.distinctUntilChanged(),
            VietnamesePass.state
        ) { enabled, playing, pass ->
            if (enabled && playing && pass == VietnamesePass.State.LOCKED && !narrationLockShown) {
                narrationLockShown = true
                Toast.makeText(context, R.string.vi_pass_narration_locked, Toast.LENGTH_LONG).show()
            }
            (enabled && pass == VietnamesePass.State.UNLOCKED) to playing
        }
            .distinctUntilChanged()
            .collectLatest { (enabled, playing) ->
                if (!enabled) {
                    releaseNarrator()
                    return@collectLatest
                }
                val narrator = subtitleNarrator ?: SubtitleNarrator(
                    context = context,
                    onSpeakingChanged = { speaking -> if (speaking) controller.narrationVolumeActive.value = true },
                    onUnavailable = {
                        Toast.makeText(context, R.string.sub_narration_no_voice, Toast.LENGTH_LONG).show()
                    }
                ).also { subtitleNarrator = it }
                if (!playing) {
                    narrator.stop()
                    return@collectLatest
                }
                // A new episode or a rebuilt player starts at full volume.
                setNarrationVolumeScale(narrationVolumeScale)
                mpvView?.setSubtitlesHiddenByNarration(_uiState.value.subtitlesHiddenByNarration)
                subtitleCueTracker.state.collect { cue ->
                    // The same cue is still on screen after a pause; do not read it twice.
                    if (cue.visible && cue.version > lastNarratedCueVersion) {
                        lastNarratedCueVersion = cue.version
                        narrator.speak(cue.text)?.let { narrationReadsSubtitle.value = it }
                    }
                }
            }
    }
}

internal fun PlayerRuntimeController.releaseNarrator() {
    subtitleNarrator?.release()
    subtitleNarrator = null
    narrationVolumeActive.value = false
    narrationReadsSubtitle.value = false
}

/** Hides the text only while it is really being read, so a subtitle in another language stays visible. */
private fun PlayerRuntimeController.observeNarrationSubtitleVisibility() {
    scope.launch {
        combine(
            playerSettingsDataStore.playerSettings
                .map { it.subtitleStyle.narrationHideSubtitles }
                .distinctUntilChanged(),
            narrationReadsSubtitle
        ) { hide, reading -> hide && reading }
            .distinctUntilChanged()
            .collect { hidden ->
                _uiState.update { it.copy(subtitlesHiddenByNarration = hidden) }
                mpvView?.setSubtitlesHiddenByNarration(hidden)
            }
    }
}

/**
 * Keeps the film at one steady level from the first spoken line until narration is switched off.
 * Lowering it only during each line makes the sound pump up and down.
 */
private fun PlayerRuntimeController.observeNarrationVolume() {
    scope.launch {
        combine(
            playerSettingsDataStore.playerSettings
                .map { it.subtitleStyle.narrationFilmVolume }
                .distinctUntilChanged(),
            narrationVolumeActive
        ) { percent, active -> if (active) percent / 100f else 1f }
            .distinctUntilChanged()
            .collectLatest { target ->
                val start = narrationVolumeScale
                if (start == target) return@collectLatest
                for (step in 1..NARRATION_FADE_STEPS) {
                    setNarrationVolumeScale(start + (target - start) * step / NARRATION_FADE_STEPS)
                    delay(NARRATION_FADE_STEP_MS)
                }
            }
    }
}

private fun PlayerRuntimeController.setNarrationVolumeScale(scale: Float) {
    narrationVolumeScale = scale
    _exoPlayer?.volume = scale
    mpvView?.setNarrationVolumeScale(scale)
}
