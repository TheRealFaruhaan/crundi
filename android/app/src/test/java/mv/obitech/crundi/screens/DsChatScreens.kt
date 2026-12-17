package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import mv.obitech.crundi.api.model.ChatIcon
import mv.obitech.crundi.ui.chats.ChatIcons
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsChatIcon
import mv.obitech.crundi.ui.ds.DsContextMeter
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsPopoverPanel
import mv.obitech.crundi.ui.ds.DsPullHint
import mv.obitech.crundi.ui.ds.DsRecorder
import mv.obitech.crundi.ui.ds.DsRow2
import mv.obitech.crundi.ui.ds.DsSendKeyToggle
import mv.obitech.crundi.ui.ds.DsSheetNote
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSheetSeparator
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsWaitLine
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The chat panel's shared pieces (build spec 3, 1.1), in each of their
 * states, with their names: the Android half of the web's /dev/style for
 * phase 3. Filed under ds/ as the other design system pictures.
 */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
class DsChatScreens : ScreenshotTest() {
    private fun shootDs(name: String, title: String, about: String, content: @Composable ColumnScope.() -> Unit) {
        require(Regex("^ds-chat(-[a-z0-9]+)+$").matches(name)) { "These pictures are named ds-chat-<what>: $name" }
        var page = 0
        var drawn = 0
        captureRoboImage(filePath = "build/outputs/screens/$name.png") {
            DsTheme {
                CompositionLocalProvider(LocalInspectionMode provides true) {
                    Box(Modifier.fillMaxSize().background(DsColors.Bg0).onSizeChanged { page = it.height }) {
                        Column(
                            Modifier.fillMaxWidth().wrapContentHeight(Alignment.Top, unbounded = true).onSizeChanged { drawn = it.height }.padding(DsDimens.S4),
                            verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
                        ) {
                            Column {
                                Text(title, style = DsType.Label)
                                Text(about, style = DsType.Meta)
                            }
                            content()
                        }
                    }
                }
            }
        }
        assertTrue("$name is $drawn px tall and the page is $page: move some of it to a picture of its own", drawn in 1..page)
    }

    @Composable
    private fun Label(text: String) = Text(text, style = DsType.Meta, modifier = Modifier.padding(top = DsDimens.S2))

    @Test fun rows() = shootDs("ds-chat-rows", "Two-line row, sheet choices", "DsRow2; DsSheetRow(ticked, description); DsSheetSeparator; DsSheetNote") {
        Label("DsRow2: running, finished, failed; Dismiss beside it")
        DsRow2("Explore the chat panel", {}, sub = "Explore · Reading claude-chat.js", time = "1:12", status = { DsStatusDot(DsDotKind.Ok) })
        DsRow2("npm run build", {}, sub = "Finished · exit 0", time = "0:42", status = { DsStatusDot(DsDotKind.Idle) }, action = { DsIconButton("x", "Dismiss", {}, row = true) })
        DsRow2("Run the tests", {}, sub = "Failed · 12.4k tokens", time = "3:05", status = { DsStatusDot(DsDotKind.Bad) }, action = { DsIconButton("x", "Dismiss", {}, row = true) })
        Label("In a sheet: the tick column, a separator, an unavailable row, the closing note")
        // A sheet scrolls when it is taller than its room, so it must be given one (the page here is unbounded).
        DsSheetSurface(Modifier.heightIn(max = 2000.dp), title = "Permission mode", grab = true) {
            DsSheetRow(null, "Manual", {}, description = "Asks before edits and most commands", ticked = true)
            DsSheetRow(null, "Accept edits", {}, description = "Edits and deletes project files without asking", ticked = false)
            DsSheetRow(null, "Plan", {}, description = "Explores and presents a plan before editing", ticked = false)
            DsSheetSeparator()
            DsSheetRow(null, "Bypass checks", {}, description = "Claude Code refuses it while Crundi runs as root", ticked = false, unavailable = true)
            DsSheetSeparator()
            DsSheetRow(null, "Use as default for new chats", {}, description = "New chats start in Manual", ticked = false)
            DsSheetNote("Changing the model re-reads the whole conversation once (272.2k tokens)")
        }
    }

    @Test fun popover() = shootDs("ds-chat-popover", "Popover", "DsPopoverPanel (a DsBottomSheet on a phone): title, head action, rows, note") {
        DsPopoverPanel(
            "Agents",
            // A popover scrolls when it is taller than its room, so it must be given one (the page here is unbounded).
            modifier = Modifier.heightIn(max = 2000.dp),
            description = "2 running, 1 finished",
            note = "A finished agent leaves this list after 5 minutes. Its transcript stays on its Agent row in the chat.",
            headAction = { DsButton("Dismiss all", {}, variant = DsButtonVariant.Ghost, small = true) },
        ) {
            DsRow2("Explore", {}, sub = "Explore · Reading README.md", time = "0:42", status = { DsStatusDot(DsDotKind.Ok) })
            DsRow2("Plan the change", {}, sub = "Plan · Searching for ICON_PATHS", time = "1:03", status = { DsStatusDot(DsDotKind.Ok) })
            DsRow2("Check the tests", {}, sub = "Finished · 18.2k tokens", time = "2:11", status = { DsStatusDot(DsDotKind.Idle) }, action = { DsIconButton("x", "Dismiss", {}, row = true) })
        }
    }

    @Test fun meterKeysWait() = shootDs("ds-chat-meter", "Context meter, send key, wait line", "DsContextMeter; DsSendKeyToggle; DsWaitLine") {
        Label("Context: light, past 100k (--warn), in a sheet row, no window known")
        DsContextMeter(42_000, 1_000_000, 400_000)
        DsContextMeter(136_000, 1_000_000, 400_000)
        DsContextMeter(136_000, 1_000_000, 400_000, long = true)
        DsContextMeter(136_000, 0, 0)
        Label("Send key: Enter sends, Ctrl Enter sends")
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsSendKeyToggle(true, {})
            DsSendKeyToggle(false, {})
        }
        Label("Wait line: a command in mono; a long one ends in an ellipsis")
        DsWaitLine("Waiting for you: allow `npm test`", {})
        DsWaitLine("Waiting for your answer: Which should I do first, the web or the Android app? and 2 more", {})
        DsWaitLine("Waiting for the usage limit: resumes at `14:00`", {})
    }

    @Test fun alertPullRecorder() = shootDs("ds-chat-alert", "Alert line, pull hint, recorder", "DsAlertLine; DsPullHint; DsRecorder") {
        Label("Alert line: with Retry, and on its own")
        DsAlertLine("Could not upload Screenshot.jpg: the server had a problem (520). Try again", {}, actionLabel = "Retry", onAction = {})
        DsAlertLine("The message did not go: the server cannot be reached", {})
        Label("Pull hint at 0, half and full")
        DsPullHint(0f)
        DsPullHint(.5f)
        DsPullHint(1f)
        Label("Recorder: words heard, and silence")
        DsRecorder(7, listOf(.1f, .6f, 1f, .4f, .2f), "so what I want is the chat panel on the design system, every feature kept", {}, {})
        DsRecorder(0, emptyList(), "", {}, {})
    }

    @Test fun chatIcons() = shootDs("ds-chat-icons", "Chat icons", "DsChatIcon at 13, 15 and 20; the picker's groups (ChatIcons)") {
        Label("Beside a title, at 13, 15 and 20")
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3), verticalAlignment = Alignment.CenterVertically) {
            DsChatIcon(ChatIcon("terminal"), size = DsDimens.ChatIconSm, tint = DsColors.T1)
            DsChatIcon(ChatIcon("terminal"), size = DsDimens.ChatIconHead, tint = DsColors.T1)
            DsChatIcon(ChatIcon("terminal"), size = DsDimens.ChatIconLg, tint = DsColors.T1)
            Text("Browser panel", style = DsType.Label)
        }
        for (g in ChatIcons.GROUPS) {
            Label(g.name + " (" + g.icons.size + "; a name the set lacks draws nothing until IconPaths.kt is made again)")
            androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                for (n in g.icons) Box(Modifier.size(32.dp).background(DsColors.Bg2, DsDimens.ShapeCtl).padding(6.dp), contentAlignment = Alignment.Center) {
                    DsChatIcon(ChatIcon(n), size = DsDimens.ChatIconLg, tint = DsColors.T1)
                }
            }
        }
    }
}
