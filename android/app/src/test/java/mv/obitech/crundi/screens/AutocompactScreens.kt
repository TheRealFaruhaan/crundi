package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import mv.obitech.crundi.api.ChatsApi
import mv.obitech.crundi.api.model.ChatContext
import mv.obitech.crundi.api.model.ChatDefaults
import mv.obitech.crundi.ui.chats.ComposerInfo
import mv.obitech.crundi.ui.chats.ComposerMenu
import mv.obitech.crundi.ui.chats.ComposerMenuPanel
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import org.junit.Test

/**
 * Phase 4, auto-compact on Android (docs/build/redesign-4.md 3.3, 3.5, O6):
 * the model menu's live Auto-compact row and its sizes, and Settings ›
 * Chats' per-model list, at phone width.
 */
class AutocompactScreens : ScreenshotTest() {
    private val caps = setOf(
        ChatsApi.Caps.DEFAULTS, ChatsApi.Caps.MODELS, ChatsApi.Caps.EFFORT, ChatsApi.Caps.ULTRACODE,
        ChatsApi.Caps.AUTOCOMPACT, ChatsApi.Caps.CONTEXT, ChatsApi.Caps.AUTOCOMPACT_LIVE,
    )
    private val info = ComposerInfo(
        mode = "acceptEdits", caps = caps, defaults = ChatDefaults("acceptEdits", ""),
        model = "opus", modelId = "claude-opus-5-5", models = RealFixtures.models, effort = "high", perTurnEffort = false,
        ultracode = false, ultracodeAvailable = true,
        context = ChatContext(236_400, 1_000_000, 267_000, max = 300_000, source = "settings"),
    )

    @Composable
    private fun Menu(menu: ComposerMenu, i: ComposerInfo = info, busy: Boolean = false) = DsTheme {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
            Box(Modifier.fillMaxWidth().padding(DsDimens.S2)) { ComposerMenuPanel(menu, i, true, "", busy) }
        }
    }

    @Composable
    private fun Labelled(vararg rows: Pair<String, @Composable () -> Unit>) = DsTheme {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(vertical = DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            for ((label, row) in rows) {
                Text(label, style = DsType.Meta.copy(color = DsColors.T3), modifier = Modifier.padding(horizontal = DsDimens.S3))
                row()
            }
        }
    }

    /** The model sheet: the Auto-compact row with the window Claude Code runs the chat with. */
    @Test fun model() = shoot("p4-model-autocompact") { Menu(ComposerMenu.Model) }

    /** While the chat works: "From the end of this turn". */
    @Test fun modelWorking() = shoot("p4-model-autocompact-working") { Menu(ComposerMenu.Model, busy = true) }

    /** The sizes: Auto, D13's sizes, the ones under the conversation say so, the closing line. */
    @Test fun sizes() = shoot("p4-model-autocompact-sizes") { Menu(ComposerMenu.Autocompact) }

    /** Auto (the model's default) with a size of its own put in place: Claude Code raised it from 200k. */
    @Test fun sizesAuto() = shoot("p4-model-autocompact-sizes-auto") {
        Menu(ComposerMenu.Autocompact, info.copy(context = ChatContext(40_000, 1_000_000, 967_000, max = 1_000_000, source = "model-default", raisedFrom = 200_000)))
    }

    /** The row unavailable (F29): the whole sheet with Auto-compact greyed and its reason, one picture a state. */
    @Test fun modelCollaborator() = shoot("p4-model-autocompact-collaborator") { Menu(ComposerMenu.Model, info.copy(owner = false)) }

    @Test fun modelEnv() = shoot("p4-model-autocompact-env") { Menu(ComposerMenu.Model, info.copy(context = info.context!!.copy(source = "env"))) }

    @Test fun modelEnded() = shoot("p4-model-autocompact-ended") { Menu(ComposerMenu.Model, info.copy(ended = true)) }

    @Test fun modelOlderServer() = shoot("p4-model-autocompact-older") {
        Menu(ComposerMenu.Model, info.copy(caps = caps - ChatsApi.Caps.AUTOCOMPACT_LIVE, autocompact = "400000"))
    }
}
