package mv.obitech.crundi.ui.pair

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.shell.CrundiRobot
import mv.obitech.crundi.ui.shell.CrundiWord
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/** The sizes of the page before the app (the web's around.css, ar-in). */
internal object FrontDimens {
    val Column = 360.dp
    val Mark = 72.dp
    val StartMark = 88.dp
    val Gap = DsDimens.S8
    val Word = 24.dp
    val Title = DsType.PageTitle
    val Text = DsType.PageText
}

/**
 * The page before the app: the mark over one column of 360, in the middle of the screen. Pairing, and what the app says
 * when a server cannot be opened.
 */
@Composable
fun FrontPage(title: String, words: List<String>, content: @Composable ColumnScope.() -> Unit) = DsTheme {
    BoxWithConstraints(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        val high = maxHeight
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).heightIn(min = high).padding(horizontal = DsDimens.S4, vertical = DsDimens.S6),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(FrontDimens.Gap, Alignment.CenterVertically),
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                CrundiRobot(FrontDimens.Mark)
                CrundiWord(FrontDimens.Word)
            }
            Column(Modifier.widthIn(max = FrontDimens.Column).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                Text(title, style = FrontDimens.Title, modifier = Modifier.semantics { heading() })
                for (w in words) Text(w, style = FrontDimens.Text)
                content()
            }
        }
    }
}

/** "or", between two ways of doing it. */
@Composable
internal fun FrontOr() = Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
    Box(Modifier.weight(1f).height(DsDimens.Hairline).background(DsColors.Line))
    Text("or", style = DsType.Meta)
    Box(Modifier.weight(1f).height(DsDimens.Hairline).background(DsColors.Line))
}

/** Start-up, while the server is asked: the mark, and which server. */
@Composable
fun FrontStart(note: String?) = DsTheme {
    Column(
        Modifier.fillMaxSize().background(DsColors.Bg0).padding(DsDimens.S4),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S4, Alignment.CenterVertically),
    ) {
        CrundiRobot(FrontDimens.StartMark)
        CrundiWord(FrontDimens.Word)
        Text(note.orEmpty(), style = DsType.Hint, textAlign = TextAlign.Center, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
    }
}

/** What a notice offers when asking the server again may be enough. */
const val TRY_AGAIN = "Try again"

/**
 * A plain statement over the whole screen (no answer, an update needed), with at most one thing to do, and a way to
 * another server. The first paragraph of [text] is its title.
 */
@Composable
fun NoticeScreen(text: String, action: String?, onAction: (() -> Unit)?, onOtherServer: () -> Unit) {
    val parts = text.split("\n\n")
    FrontPage(parts.first().removeSuffix("."), parts.drop(1)) {
        if (action != null && onAction != null) {
            DsButton(action, onAction, Modifier.fillMaxWidth(), variant = DsButtonVariant.Primary, touch = true)
            DsButton("Connect to another server", onOtherServer, Modifier.fillMaxWidth(), touch = true)
        }
    }
}
