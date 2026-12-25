package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonArray
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.ProjectsConfig
import mv.obitech.crundi.ui.components.MarkdownText
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.shell.AddProjectForm
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsTextLook
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.voice.CruReplyMedia
import org.junit.Test

/** A message's own text in each of its looks: in a chat, on a page (a note, a brief), in Cru's bubble. And Cru's cards. */
class MessageTextScreens : ScreenshotTest() {
    private val text = """
        ## What changed

        The upload now **resumes** where it stopped. `src/upload.js` keeps the offset, and [the notes](https://example.com) say why.

        1. The client asks how much is there
           - it sends `HEAD` first
           - an older server answers 404
        2. It sends the rest
        3. It checks the size

        > A file that changed in between starts again.

        | Client | Before | Now |
        |---|---:|---|
        | Web | 41 s | 6 s |
        | Android, on mobile data | 3 min 20 s | 38 s |

        ```js
        // the offset the server has
        const at = Number(res.headers.get('x-offset')) || 0;
        return file.slice(at);
        ```

        ---

        ### Still open

        Two uploads of one file at once.
    """.trimIndent()

    @Composable private fun Page(look: DsTextLook) = DsTheme {
        Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(16.dp)) { MarkdownText(text, Modifier.widthIn(max = 820.dp), look) }
    }

    @Test fun chatPhone() { onPhone(1100); shoot("message-text-chat-390") { Page(DsTextLook.chat(dsPhone())) } }
    @Test fun chatWide() { onWide(900); shoot("message-text-chat-1280") { Page(DsTextLook.chat(dsPhone())) } }
    @Test fun pagePhone() { onPhone(1100); shoot("message-text-page-390") { Page(DsTextLook.page(dsPhone())) } }
    @Test fun pageWide() { onWide(900); shoot("message-text-page-1280") { Page(DsTextLook.page(dsPhone())) } }
    @Test fun cruPhone() { onPhone(1100); shoot("message-text-cru-390") { Page(DsTextLook.Cru) } }

    private val cards = CrundiJson.parseToJsonElement(
        """[
          {"kind":"card","title":"Services","blocks":[
            {"type":"table","headers":["Name","State"],"rows":[["api","Running"],["worker","Stopped"]]},
            {"type":"progress","label":"Disk","value":62},
            {"type":"chips","items":[{"text":"2 up","tone":"ok"},{"text":"1 slow","tone":"warn"},{"text":"1 down","tone":"bad"},{"text":"dev"}]}]},
          {"kind":"card","title":"Before the release","blocks":[
            {"type":"heading","text":"Today"},
            {"type":"checklist","items":[{"text":"Run the tests","done":true},{"text":"Write the notes","done":false}]},
            {"type":"list","items":["Tag the top commit","Wait for the build"],"ordered":true},
            {"type":"text","text":"Nothing else is open."}]}
        ]""",
    ) as JsonArray

    @Composable private fun Cards() = DsTheme { Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { CruReplyMedia(cards, null) } }
    @Test fun cardsPhone() { onPhone(); shoot("cru-reply-cards-390") { Cards() } }
    @Test fun cardsWide() { onWide(); shoot("cru-reply-cards-1280") { Cards() } }

    // ─── Add project ───

    @Test fun addProject() { onPhone(); shoot("add-project-390") { AddProjectForm(ProjectsConfig("multi"), false, null, {}, {}) } }
    @Test fun addProjectOneFolder() { onPhone(); shoot("add-project-one-folder-390") { AddProjectForm(ProjectsConfig("single", "/home/crundi/projects"), false, "A project with this name is already there.", {}, {}) } }
}
