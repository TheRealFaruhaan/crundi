package mv.obitech.crundi.screens

import androidx.compose.runtime.Composable
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasText
import mv.obitech.crundi.api.Transport
import mv.obitech.crundi.ui.shell.ShellData

/**
 * Screenshots of live screens: the real routes over the fake server
 * (FakeApi). A route loads on a background dispatcher; shoot() captures as
 * soon as the first frame is idle, which is still the spinner. [shootLive]
 * takes the picture when the screen is at rest (RestingScreenshotTest): every
 * question to the server answered and nothing still opening, so the
 * workbench's panes show their real content and the workbench has every pane
 * the server's answers give it.
 *
 * It used to wait a fixed 2.5 s instead, under a Compose rule of its own. In
 * one full run workbench-pane-notes was drawn a pane short. That was not the
 * wait being too short: under the rule the live state reached the workbench
 * on a worker thread while the panels list reached it on the main thread, and
 * now and then the two together lost the panel's pane for good. The at-rest
 * rule runs the app's effects on the main thread (RestingScreenshotTest), and
 * WorkbenchRestTest draws that screen a few hundred times to see it whole.
 */
abstract class LiveScreenshotTest : RestingScreenshotTest() {
    /**
     * A chat at work on the workbench shows a spinner for as long as it works,
     * so a progress indicator is no sign of loading here. What is: the
     * workbench before the server's first state, and a chat before its
     * history, each of which says so in words (WorkbenchRoute, Chat).
     */
    override val stillLoading: SemanticsMatcher = hasText("Opening the workbench") or hasText("Opening the chat")
    override val stillLoadingInWords = "\"Opening the workbench\" or \"Opening the chat\""

    /** Draw `content` over a fake server showing `shell`, and save it once the screen is at rest. */
    fun shootLive(
        name: String,
        shell: ShellData = FakeServices.shellData,
        transport: Transport = FakeApi.transport(),
        content: @Composable () -> Unit,
    ) {
        val server = CountingTransport(transport)
        shootAtRest(name, FakeServices.default(shell, server), server, content)
    }
}
