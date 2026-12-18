package mv.obitech.crundi.screens

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import kotlinx.coroutines.flow.MutableStateFlow
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.ui.chats.ChatDrafts
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellScaffold
import mv.obitech.crundi.voice.CruDraft
import mv.obitech.crundi.voice.CruForm
import mv.obitech.crundi.voice.CruHostState
import mv.obitech.crundi.voice.CruShell
import mv.obitech.crundi.voice.Phase
import mv.obitech.crundi.voice.VoiceMore
import mv.obitech.crundi.voice.VoiceScreen
import mv.obitech.crundi.voice.VoiceState
import mv.obitech.crundi.voice.VoiceUi
import org.junit.Rule
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * Phase 5, the two Android halves joined (round 1b, p5-a1b-*): Android 2's Cru screen inside Android 1's real
 * frames on a tablet (floating from the mark, floating grown for Cru's screen, docked beside the workbench), and
 * the phone with a draft restored when Cru opens again (C1: the typing bar comes back with the text).
 */
class P5JoinScreens : ScreenshotTest() {
    @get:Rule val compose = createComposeRule()

    private val shell = FakeServices.shellData.let { it.copy(capabilities = it.capabilities + VoiceApi.CAPABILITY) }
    private val caps = setOf(VoiceApi.HISTORY, VoiceApi.WORKINGS, VoiceApi.ATTACH, "voice-compact")
    private val still = MutableStateFlow(0f)

    private fun ui(phase: Phase, heard: String = "", keyboard: Boolean = false) = VoiceUi(
        state = VoiceState(phase = phase, heard = heard, asked = heard),
        caps = caps, keyboard = keyboard, server = shell.serverHost,
    )

    @Composable
    private fun Cru(form: CruForm, more: VoiceMore = VoiceMore(onAttach = {}), ui: VoiceUi = ui(Phase.Listening, "Is the build on the PC done")) = VoiceScreen(
        ui, mic = still, voice = still, onMic = {}, onClose = {}, shell = shell, usage = shell.usage, form = form,
        onDock = if (form == CruForm.Phone) null else ({}), more = more,
    )

    private fun shot(name: String, content: @Composable () -> Unit) {
        compose.setContent { Frame(FakeServices.default(shell), Host.None, content) }
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("build/outputs/screens/$name.png")
    }

    private fun tablet(name: String, dock: Boolean, screen: Boolean = false) = shot(name) {
        val state = remember { CruHostState(null, open = true, dock = dock).also { it.screen = screen } }
        val cru = CruShell(state, shell.usage) { choice, _, m ->
            androidx.compose.foundation.layout.Box(m) { Cru(choice.form) }
        }
        ShellScaffold(shell, Area.Workbench, true, ShellCallbacks(onVoice = state::toggle), cru = cru) { Text("") }
    }

    @Test @Config(qualifiers = "+w1000dp-h800dp") fun floatTablet() = tablet("p5-a1b-tablet-float", dock = false)
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun floatScreenTablet() = tablet("p5-a1b-tablet-float-screen", dock = false, screen = true)
    @Test @Config(qualifiers = "+w1440dp-h900dp") fun dockTablet() = tablet("p5-a1b-tablet-dock", dock = true)

    /** Typed, closed, opened again: the draft is read back and the typing bar comes back with it. */
    @Test fun phoneDraftRestored() {
        val kv = object : ChatDrafts.Store {
            val m = HashMap<String, String>()
            override fun get(key: String) = m[key]
            override fun put(key: String, value: String) { m[key] = value }
            override fun remove(key: String) { m.remove(key) }
            override fun keys(): Collection<String> = m.keys.toList()
        }
        CruDraft(kv).save("Remind me at six to call the bank about the")
        shot("p5-a1b-phone-draft") {
            val draft = remember { CruDraft(kv) }
            var keyboard by remember { mutableStateOf(false) }
            Cru(
                CruForm.Phone,
                VoiceMore(onAttach = {}, onKeyboard = { keyboard = it }, draft = remember { draft.load() }, onDraft = { if (it.isEmpty()) draft.clear() else draft.save(it) }),
                ui(Phase.Listening, keyboard = keyboard),
            )
        }
    }
}
