package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.ChatsApi
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatContext
import mv.obitech.crundi.api.model.ChatDefaults
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.ui.chats.Composer
import mv.obitech.crundi.ui.chats.ComposerActions
import mv.obitech.crundi.ui.chats.ComposerInfo
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.workbench.PaneActions
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PaneMenuBody
import mv.obitech.crundi.ui.workbench.PaneSheetRows
import mv.obitech.crundi.ui.workbench.PaneView
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * Phase 4, fix round (Android 1): the owner's early look. OWNER-1, a chat
 * pane's "…" ends with Stop Claude (while it works) and Put away, as the
 * web's panel "…"; OWNER-2, the composer's Send is one off-white fill with
 * nothing written.
 */
class Round2Android1Screens : ScreenshotTest() {
    private val working = PaneView(
        "t:c1", PaneKind.Chat, "Phase 4 test", AgentState.Working,
        pane = Pane("c1", "crundi", "Phase 4 test", agentState = "working", status = "running"),
    )

    /** The phone's sheet (also the strip chip's): … Ask on the side, Stop Claude, Put away, Close chat. */
    @Test fun paneSheet() = shoot("p4r2-pane-sheet-put-away") {
        Box(Modifier.fillMaxSize().background(DsColors.Scrim)) {
            DsTheme { DsSheetSurface(Modifier.align(Alignment.BottomCenter).fillMaxWidth(), title = working.title) { PaneSheetRows(working, PaneActions.None) } }
        }
    }

    /** The tablet's "…" menu of a working chat. */
    @Test @Config(qualifiers = "+w1000dp-h800dp")
    fun paneMenuTablet() = shoot("p4r2-pane-menu-put-away-tablet") {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0)) {
            Box(Modifier.align(Alignment.TopStart).offset(x = 40.dp, y = 40.dp)) { PaneMenuBody(working, PaneActions.None, width = 1000.dp) }
        }
    }

    /** F73: a typed /autocompact sent while working, held for the turn's end, at a phone's width. */
    @Test fun heldTypedAutocompact() = shoot("p4r3-held-autocompact") {
        val info = ComposerInfo(
            mode = "default", caps = setOf(ChatsApi.Caps.MODELS, ChatsApi.Caps.CONTEXT), defaults = ChatDefaults(),
            model = "opus", modelId = "claude-opus-5-5", models = RealFixtures.models, context = ChatContext(212_000, 1_000_000, 367_000),
            pendingAutocompact = "500000",
        )
        DsTheme {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
                Box(Modifier.fillMaxWidth().padding(DsDimens.S2)) { Composer("", object : ComposerActions {}, info = info, busy = true, held = "/autocompact 500k") }
            }
        }
    }

    /** Send with nothing written: one off-white fill, the chevron's too (the web's). */
    @Test fun sendEmpty() = shoot("p4r2-send-empty") {
        val info = ComposerInfo(
            mode = "default", caps = setOf(ChatsApi.Caps.MODELS, ChatsApi.Caps.CONTEXT), defaults = ChatDefaults(),
            model = "opus", modelId = "claude-opus-5-5", models = RealFixtures.models, context = ChatContext(12_000, 1_000_000, 367_000),
        )
        DsTheme {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
                Box(Modifier.fillMaxWidth().padding(DsDimens.S2)) { Composer("", object : ComposerActions {}, info = info) }
            }
        }
    }
}
