@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.nuvio.tv.ui.components

import android.view.KeyEvent
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Border
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.nuvio.tv.R
import com.nuvio.tv.core.unlock.VietnamesePass
import com.nuvio.tv.ui.theme.NuvioTheme
import kotlinx.coroutines.launch

/** Asks once for the owner's code. The text stays readable, because typing blind with a remote is hard. */
@Composable
fun VietnamesePassDialog(onUnlocked: () -> Unit, onDismiss: () -> Unit) {
    var code by remember { mutableStateOf("") }
    var checking by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<Int?>(null) }
    var inputFocused by remember { mutableStateOf(false) }
    val inputFocus = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val shape = RoundedCornerShape(10.dp)

    fun submit() {
        if (checking || code.isBlank()) return
        keyboard?.hide()
        checking = true
        problem = null
        scope.launch {
            val result = VietnamesePass.unlock(code)
            checking = false
            when (result) {
                VietnamesePass.Result.UNLOCKED -> {
                    Toast.makeText(context, R.string.vi_pass_unlocked, Toast.LENGTH_LONG).show()
                    onUnlocked()
                }
                VietnamesePass.Result.WRONG_CODE -> problem = R.string.vi_pass_wrong
                VietnamesePass.Result.TOO_MANY_TRIES -> problem = R.string.vi_pass_too_many
                VietnamesePass.Result.NO_CONNECTION -> problem = R.string.vi_pass_offline
            }
        }
    }

    NuvioDialog(
        onDismiss = onDismiss,
        title = stringResource(R.string.vi_pass_title),
        subtitle = stringResource(R.string.vi_pass_dialog_desc),
        width = 640.dp
    ) {
        Card(
            onClick = { inputFocus.requestFocus(); keyboard?.show() },
            modifier = Modifier.fillMaxWidth().onFocusChanged { inputFocused = it.hasFocus },
            colors = CardDefaults.colors(
                containerColor = NuvioTheme.colors.BackgroundElevated,
                focusedContainerColor = NuvioTheme.colors.BackgroundElevated
            ),
            border = CardDefaults.border(
                border = Border(BorderStroke(NuvioTheme.spacing.hairline, NuvioTheme.colors.Border), shape = shape),
                focusedBorder = Border(NuvioTheme.focusRing.border(NuvioTheme.spacing.xxs), shape = shape)
            ),
            shape = CardDefaults.shape(shape),
            scale = CardDefaults.scale(focusedScale = 1f)
        ) {
            Box(modifier = Modifier.padding(horizontal = 14.dp, vertical = NuvioTheme.spacing.md)) {
                BasicTextField(
                    value = code,
                    onValueChange = { code = it; problem = null },
                    modifier = Modifier
                        .fillMaxWidth()
                        .focusRequester(inputFocus)
                        .onKeyEvent { event ->
                            event.nativeKeyEvent.keyCode == KeyEvent.KEYCODE_DPAD_CENTER &&
                                event.nativeKeyEvent.action == KeyEvent.ACTION_DOWN
                        },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(
                        autoCorrectEnabled = false,
                        keyboardType = KeyboardType.Ascii,
                        imeAction = ImeAction.Done
                    ),
                    keyboardActions = KeyboardActions(onDone = { submit() }),
                    textStyle = MaterialTheme.typography.bodyMedium.copy(color = NuvioTheme.colors.TextPrimary),
                    cursorBrush = SolidColor(if (inputFocused) NuvioTheme.colors.Primary else Color.Transparent),
                    decorationBox = { field ->
                        if (code.isEmpty()) {
                            Text(
                                text = stringResource(R.string.vi_pass_placeholder),
                                style = MaterialTheme.typography.bodyMedium,
                                color = NuvioTheme.colors.TextTertiary
                            )
                        }
                        field()
                    }
                )
            }
        }

        problem?.let {
            Text(
                text = stringResource(it),
                style = MaterialTheme.typography.bodyMedium,
                color = NuvioTheme.colors.TextPrimary
            )
        }

        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            val colors = ButtonDefaults.colors(
                containerColor = NuvioTheme.colors.BackgroundElevated,
                contentColor = NuvioTheme.colors.TextPrimary
            )
            Button(onClick = onDismiss, colors = colors) { Text(stringResource(R.string.action_cancel)) }
            Spacer(modifier = Modifier.width(NuvioTheme.spacing.sm))
            Button(onClick = { submit() }, colors = colors) {
                Text(stringResource(if (checking) R.string.vi_pass_checking else R.string.vi_pass_unlock))
            }
        }
    }
}
