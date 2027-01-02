package com.nuvio.tv.ui.components

import android.content.Context
import androidx.annotation.FontRes
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit
import androidx.core.content.res.ResourcesCompat
import com.nuvio.tv.R
import java.text.Normalizer
import java.util.Locale

private val CombiningMarks = Regex("\\p{Mn}")

/**
 * Cinemeta's logo images (metahub) are in English. Next to a Vietnamese film name they only hide that name,
 * and the watch history keeps them for good, so drop them and let the name be drawn instead.
 */
internal fun usableTitleLogo(logo: String?, title: String?): String? {
    if (logo.isNullOrBlank()) return null
    if (title.isNullOrBlank() || !logo.contains("metahub.space/", ignoreCase = true)) return logo
    val vietnamese = title.contains('đ', ignoreCase = true) ||
        CombiningMarks.containsMatchIn(Normalizer.normalize(title, Normalizer.Form.NFD))
    return if (vietnamese) null else logo
}

/** One look for a film name. [scale] evens out the different letter widths of the fonts. */
private class TitleLogoStyle(
    @FontRes val font: Int,
    val scale: Float,
    val lineHeight: Float,
    val top: Color,
    val bottom: Color,
    val shadow: Color,
    val uppercase: Boolean = true,
    /** A soft light around the letters instead of a raised edge. */
    val glow: Boolean = false,
    val weight: FontWeight = FontWeight.Normal
) {
    val family = FontFamily(Font(font, weight, FontStyle.Normal))
}

// Free fonts (SIL Open Font License, see assets/licenses/title-fonts) that cover every Vietnamese letter.
private val TitleLogoStyles by lazy {
    listOf(
        TitleLogoStyle(R.font.title_anton, 1.15f, 1.22f, Color.White, Color(0xFFC9D3DE), Color.Black),
        TitleLogoStyle(R.font.title_kanit, 0.95f, 1.15f, Color.White, Color(0xFFA9C6F5), Color(0xFF101830)),
        TitleLogoStyle(R.font.title_bangers, 1.15f, 1.15f, Color(0xFFFFF27A), Color(0xFFFF8A1E), Color(0xFF5A1200)),
        TitleLogoStyle(R.font.title_lobster, 1.15f, 1.15f, Color.White, Color(0xFFFFD9E2), Color(0xFF7A1235), uppercase = false),
        TitleLogoStyle(R.font.title_yeseva, 0.92f, 1.2f, Color(0xFFFFF3C4), Color(0xFFD9A441), Color(0xFF1E1200)),
        TitleLogoStyle(
            R.font.title_grenze, 1.25f, 1.1f, Color(0xFFF5F5F5), Color(0xFFA9AEB8), Color(0xFFB00020),
            uppercase = false, glow = true, weight = FontWeight.Black
        ),
        TitleLogoStyle(R.font.title_revolution, 1.15f, 1.15f, Color.White, Color(0xFFFF6B5E), Color(0xFF300000), glow = true),
        TitleLogoStyle(R.font.title_saira, 1f, 1.15f, Color(0xFFF4EBD0), Color(0xFFC2B280), Color(0xFF1C1A10)),
        TitleLogoStyle(R.font.title_bungee, 0.82f, 1.2f, Color(0xFF7DF9FF), Color(0xFFB388FF), Color(0xFF1A0B3D)),
        TitleLogoStyle(
            R.font.title_phudu, 1.08f, 1.15f, Color.White, Color(0xFF8BE8C0), Color(0xFF06382A),
            weight = FontWeight.Black
        ),
        TitleLogoStyle(R.font.title_bevan, 0.84f, 1.25f, Color.White, Color(0xFFFFB199), Color(0xFF6E1010)),
        TitleLogoStyle(
            R.font.title_pacifico, 0.95f, 1.35f, Color.White, Color(0xFFD6F0FF), Color(0xFF0A5C8C),
            uppercase = false, glow = true
        )
    )
}

/** Reads the fonts ahead of time, so the first film names do not make scrolling stutter. Call off the main thread. */
internal fun preloadTitleFonts(context: Context) {
    TitleLogoStyles.forEach { runCatching { ResourcesCompat.getFont(context, it.font) } }
}

private const val DEPTH = 0.06f
private const val GLOW = 0.22f

/**
 * A film name drawn like a film logo, for films that have no logo image.
 * The look is picked from the name itself, so films differ but one film looks the same on every screen.
 */
@Composable
internal fun TitleLogoText(
    text: String,
    fontSize: TextUnit,
    modifier: Modifier = Modifier,
    maxLines: Int = 2,
    textAlign: TextAlign = TextAlign.Start
) {
    val density = LocalDensity.current
    val look = remember(text) {
        TitleLogoStyles[Math.floorMod(text.trim().lowercase(Locale.ROOT).hashCode(), TitleLogoStyles.size)]
    }
    val title = remember(text, look) { if (look.uppercase) text.uppercase(Locale.getDefault()) else text }
    // Long names get smaller letters so that they still fit the space of a logo.
    val size = fontSize * look.scale * when {
        title.length <= 16 -> 1f
        title.length <= 28 -> 0.84f
        else -> 0.7f
    }
    val style = remember(look, size, textAlign, density) {
        val sizePx = with(density) { size.toPx() }
        TextStyle(
            brush = Brush.verticalGradient(listOf(look.top, look.bottom)),
            fontFamily = look.family,
            fontWeight = look.weight,
            fontSize = size,
            lineHeight = size * look.lineHeight,
            textAlign = textAlign,
            shadow = if (look.glow) {
                Shadow(color = look.shadow, offset = Offset.Zero, blurRadius = sizePx * GLOW)
            } else {
                Shadow(color = look.shadow, offset = Offset(sizePx * DEPTH, sizePx * DEPTH), blurRadius = 1f)
            }
        )
    }
    BasicText(
        text = title,
        modifier = modifier,
        style = style,
        maxLines = maxLines,
        overflow = TextOverflow.Ellipsis
    )
}
