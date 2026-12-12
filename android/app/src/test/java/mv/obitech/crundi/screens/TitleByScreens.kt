package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatSheet
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.chats.RenameCard
import mv.obitech.crundi.ui.chats.SheetOverlay
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * Who named a chat (capability "title-by"): the small pencil after a title
 * the person typed, and "Let Claude name it" in the rename dialog.
 */
class TitleByScreens : ScreenshotTest() {
    private val noChat = object : ChatActions {}
    private val pane = FakeApi.state.chats("crundi").first()
    private val mine = pane.copy(title = "My release notes", longTitle = "", titleBy = "person")

    /** The chat's head: the title the person typed, with its mark. */
    @Test fun markOnTheChat() = shoot("chats-title-mine") {
        ChatScreen(ChatUi(FakeApi.chat(0), pane = mine, titleMine = true, titleOffer = true), noChat)
    }

    /** Claude's own title: no mark. */
    @Test fun noMarkOnClaudesTitle() = shoot("chats-title-auto") {
        ChatScreen(ChatUi(FakeApi.chat(0), pane = pane.copy(titleBy = "auto")), noChat)
    }

    /** The rename dialog of a held title offers "Let Claude name it". */
    @Test fun renameWithLetClaudeNameIt() = shoot("chats-title-rename-let-claude") {
        ChatScreen(ChatUi(FakeApi.chat(0), pane = mine, titleMine = true, titleOffer = true, sheet = ChatSheet.Rename("My release notes")), noChat)
    }

    /** 360 dp wide: the option and the buttons fit. */
    @Config(qualifiers = "w360dp-h640dp-xhdpi")
    @Test fun renameNarrow() = shoot("chats-title-rename-let-claude-360") {
        Box(Modifier.fillMaxSize()) {
            ChatScreen(ChatUi(FakeApi.chat(0), pane = mine.copy(title = "A rather long title the person typed for this chat"), titleMine = true, titleOffer = true), noChat)
            SheetOverlay({}) { RenameCard("chat", "A rather long title the person typed for this chat", {}, onSave = {}, onDismiss = {}, onLetClaude = {}) }
        }
    }

    /** A workbench pane's head: the mark after the title the person typed. */
    @Test fun markOnAWorkbenchPane() = shoot("workbench-pane-title-mine") {
        val v = mv.obitech.crundi.ui.workbench.PaneView.ofPane(mine)
        mv.obitech.crundi.ui.workbench.PaneFrame(v, mv.obitech.crundi.ui.workbench.PaneActions.None, Modifier.fillMaxSize(), focused = true) {
            ChatScreen(ChatUi(FakeApi.chat(0), pane = mine, inPane = true, titleMine = true, titleOffer = true), noChat)
        }
    }

    /** Claude's own title: the rename dialog as it always was. */
    @Test fun renameOfClaudesTitle() = shoot("chats-title-rename-plain") {
        Box(Modifier.fillMaxSize().padding(16.dp), contentAlignment = Alignment.Center) {
            RenameCard("chat", "Release notes", {}, onSave = {}, onDismiss = {})
        }
    }
}
