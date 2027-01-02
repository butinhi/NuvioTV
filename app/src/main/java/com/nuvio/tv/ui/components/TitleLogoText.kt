package com.nuvio.tv.ui.components

import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextGeometricTransform
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.em
import com.nuvio.tv.R
import java.util.Locale

private val TitleLogoFamily = FontFamily(Font(R.font.inter_variable, FontWeight.Black))
private val TitleLogoTop = Color.White
private val TitleLogoBottom = Color(0xFFB0C8F0)
private val TitleLogoDepth = Color(0xFF101830)
private const val LINE_HEIGHT = 1.15f
private const val DEPTH = 0.06f

/** A film name drawn like a film logo (heavy, slanted, raised), for films that have no logo image. */
@Composable
internal fun TitleLogoText(
    text: String,
    fontSize: TextUnit,
    modifier: Modifier = Modifier,
    maxLines: Int = 2,
    textAlign: TextAlign = TextAlign.Start
) {
    val density = LocalDensity.current
    val title = remember(text) { text.uppercase(Locale.getDefault()) }
    // Long names get smaller letters so that they still fit the space of a logo.
    val size = fontSize * when {
        title.length <= 16 -> 1f
        title.length <= 28 -> 0.84f
        else -> 0.7f
    }
    val style = remember(size, textAlign, density) {
        val sizePx = with(density) { size.toPx() }
        TextStyle(
            // Repeats on every line, so each one fades from white to blue.
            brush = Brush.verticalGradient(
                colors = listOf(TitleLogoTop, TitleLogoBottom),
                startY = 0f,
                endY = sizePx * LINE_HEIGHT,
                tileMode = TileMode.Repeated
            ),
            fontFamily = TitleLogoFamily,
            fontWeight = FontWeight.Black,
            fontSize = size,
            lineHeight = size * LINE_HEIGHT,
            letterSpacing = (-0.02f).em,
            textAlign = textAlign,
            textGeometricTransform = TextGeometricTransform(skewX = -0.2f),
            shadow = Shadow(
                color = TitleLogoDepth,
                offset = Offset(sizePx * DEPTH, sizePx * DEPTH),
                blurRadius = 1f
            )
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
