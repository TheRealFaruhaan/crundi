package mv.obitech.crundi.ui.pair

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/** What the scanner is doing, for the words under the frame. */
enum class ScanState(val text: String) {
    Looking("Point at the picture on your server"),
    Found("Got it"),
    NoCamera("The camera could not be opened. Go back and paste the pairing link instead."),
    Denied("Crundi needs the camera to read the picture. Go back and paste the pairing link instead."),
}

/**
 * The scanning screen: the camera full screen, a rounded frame to aim with
 * (green once a code is read), what is happening, and Cancel. `camera` is the
 * live preview; screenshot tests pass a plain dark box.
 */
@Composable
fun ScanScreen(state: ScanState, onCancel: () -> Unit, camera: @Composable () -> Unit) = DsTheme {
    Box(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        camera()
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val side = minOf(maxWidth * 0.74f, 320.dp)
            val shade = DsColors.Scrim
            // Darken everything outside the frame; with no camera there is nothing to aim.
            val aim = state == ScanState.Looking || state == ScanState.Found
            if (aim) Box(
                Modifier.fillMaxSize().drawWithContent {
                    val s = side.toPx(); val r = DsDimens.RSheet.toPx()
                    val tl = Offset((size.width - s) / 2, (size.height - s) / 2 - 40.dp.toPx())
                    val hole = Path().apply { addRoundRect(androidx.compose.ui.geometry.RoundRect(tl.x, tl.y, tl.x + s, tl.y + s, CornerRadius(r))) }
                    clipPath(hole, ClipOp.Difference) { drawRect(shade) }
                },
            )
            // The frame sits 40dp above the middle; the shade's hole above is cut at the same place.
            if (aim) Box(
                Modifier.align(Alignment.Center).offset(y = (-40).dp).size(side).border(
                    DsDimens.FocusWidth,
                    if (state == ScanState.Found) DsColors.Ok else DsColors.T1,
                    RoundedCornerShape(DsDimens.RSheet),
                ),
            )
            Text(
                state.text,
                style = DsType.PhTitlePhone,
                textAlign = TextAlign.Center,
                modifier = (if (aim) Modifier.align(Alignment.TopCenter).padding(top = maxHeight / 2 - AimUp + side / 2 + DsDimens.S5) else Modifier.align(Alignment.Center)).padding(horizontal = DsDimens.S6).widthIn(max = WordsMaxW),
            )
            DsButton("Cancel", onCancel, touch = true, modifier = Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = DsDimens.S6))
        }
    }
}

// ─── Its own sizes ───

/** The frame stands this much over the middle. */
private val AimUp = 40.dp
private val WordsMaxW = 300.dp
