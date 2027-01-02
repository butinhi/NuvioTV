package com.nuvio.tv.ui.screens.player

import com.nuvio.tv.R
import com.nuvio.tv.core.unlock.VietnamesePass
import com.nuvio.tv.domain.model.Subtitle
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

private const val EMBEDDED_TRANSLATION_ID = "nuvio-embedded-translation"
private const val EMBEDDED_TRANSLATION_URL = "nuvio-embedded://vi"
private val IMAGE_SUBTITLE_CODECS = listOf("PGS", "VOB", "DVB")

internal fun Subtitle.isEmbeddedTranslation(): Boolean = url == EMBEDDED_TRANSLATION_URL

/** Offers "translate the film's own subtitle" in the Vietnamese group, after every ready-made subtitle. */
internal fun PlayerRuntimeController.observeEmbeddedTranslation() {
    scope.launch {
        combine(
            _uiState
                .map { Triple(it.addonSubtitles, it.subtitleTracks, it.isLoadingAddonSubtitles) }
                .distinctUntilChanged(),
            VietnamesePass.state
        ) { subtitles, _ -> subtitles }
            .collect { (subtitles, _, loading) ->
                val offered = subtitles.any { it.isEmbeddedTranslation() }
                val source = if (loading || isUsingMpvEngine() || !VietnamesePass.isUnlocked) null else embeddedTranslationSource()
                when {
                    source != null && !offered -> {
                        val option = embeddedTranslationOption(source)
                        _uiState.update { it.copy(addonSubtitles = it.addonSubtitles + option) }
                        if (pendingRestoredAddonSubtitle?.isEmbeddedTranslation() == true) {
                            autoSubtitleSelected = true
                            selectAddonSubtitle(option)
                        } else {
                            tryAutoSelectPreferredSubtitleFromAvailableTracks()
                        }
                    }
                    source == null && offered && _uiState.value.selectedAddonSubtitle?.isEmbeddedTranslation() != true ->
                        _uiState.update { state ->
                            state.copy(addonSubtitles = state.addonSubtitles.filterNot { it.isEmbeddedTranslation() })
                        }
                }
            }
    }
}

/** Shows the film's own subtitle track, with its lines translated. */
internal fun PlayerRuntimeController.selectEmbeddedTranslation(subtitle: Subtitle) {
    val source = embeddedTranslationSource() ?: return
    selectSubtitleTrack(source.index)
    embeddedSubtitleTranslator.start(source.trackId)
    _uiState.update { it.copy(selectedAddonSubtitle = subtitle, selectedSubtitleTrackIndex = -1) }
}

private fun PlayerRuntimeController.embeddedTranslationOption(source: TrackInfo): Subtitle = Subtitle(
    id = EMBEDDED_TRANSLATION_ID,
    url = EMBEDDED_TRANSLATION_URL,
    lang = "vie",
    addonName = context.getString(R.string.sub_embedded_translation_addon),
    addonLogo = null,
    label = context.getString(
        R.string.sub_embedded_translation_label,
        source.language?.let { Subtitle.languageCodeToName(it) } ?: source.name
    )
)

/** The best text track to translate from; null when the film already has Vietnamese or only image subtitles. */
private fun PlayerRuntimeController.embeddedTranslationSource(): TrackInfo? {
    val tracks = _uiState.value.subtitleTracks
    fun TrackInfo.isLanguage(code: String) = PlayerSubtitleUtils.matchesLanguageCode(language, code)
    if (tracks.any { it.isLanguage("vi") && !it.isForced }) return null
    val usable = tracks.filter { track ->
        val codec = track.codec.orEmpty()
        !track.isForced && !track.trackId.isNullOrBlank() &&
            IMAGE_SUBTITLE_CODECS.none { codec.contains(it, ignoreCase = true) } &&
            // Styled subtitles drawn by libass never pass through the text output.
            !(activePlayerUsesLibass && (codec.contains("SSA", ignoreCase = true) || codec.contains("ASS", ignoreCase = true)))
    }
    val english = usable.filter { it.isLanguage("en") }
    fun TrackInfo.describesSounds() = name.contains("sdh", ignoreCase = true) || Regex("\\bcc\\b", RegexOption.IGNORE_CASE).containsMatchIn(name)
    return english.firstOrNull { !it.describesSounds() } ?: english.firstOrNull() ?: usable.firstOrNull()
}
