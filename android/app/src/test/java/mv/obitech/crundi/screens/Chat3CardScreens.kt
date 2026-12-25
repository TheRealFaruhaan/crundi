package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.ui.chats.EntryActions
import mv.obitech.crundi.ui.chats.FactoryResultCard
import mv.obitech.crundi.ui.chats.PermissionCard
import mv.obitech.crundi.ui.chats.QuestionCard
import mv.obitech.crundi.ui.chats.QuestionPicks
import mv.obitech.crundi.ui.chats.WorkerJobCard
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The cards in a chat's log (build spec 3, 3.2; 6.2's chat3-question,
 * chat3-question-answered, chat3-permission), each on a phone and, as
 * "-tablet", 820 wide. Drawn on the log's --bg0 with its 16 of padding.
 */
class Chat3CardScreens : ScreenshotTest() {
    private val none = object : EntryActions {}
    private fun obj(s: String): JsonObject = CrundiJson.parseToJsonElement(s).jsonObject

    private fun snap(name: String, content: @Composable () -> Unit) = shoot(name) {
        Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(DsDimens.S4), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) { content() }
    }

    private val question = ChatEntry(
        "q1", "question", status = "pending", input = obj(
            """{"questions":[{"question":"Which should I do first?","header":"Order","multiSelect":false,"options":[
            {"label":"Write the restart test","description":"A chat is closed, Crundi restarts, and the chat comes back with its title"},
            {"label":"Carry the long title to the PC client","description":"It reads the same everywhere"},
            {"label":"Both, the test first","description":""}]}]}""",
        ),
    )
    private val three = ChatEntry(
        "q2", "question", status = "pending", input = obj(
            """{"questions":[{"question":"Which clients?","header":"Clients","multiSelect":true,"options":[
            {"label":"Web","description":"The workbench and the compact chat page"},{"label":"Android","description":""},{"label":"PC client","description":"Phase 8"}]},
            {"question":"When?","header":"When","options":[{"label":"Now"},{"label":"Later"}]},
            {"question":"Who reviews?","header":"Review","options":[{"label":"UAT"},{"label":"The owner"}]}]}""",
        ),
    )
    private fun picked() = QuestionPicks().apply { chosen[0] = listOf("Write the restart test"); noteOpt[0] = "Write the restart test"; note[0] = "for sorting" }
    private fun ticked() = QuestionPicks().apply { chosen[0] = listOf("Web", "Android") }

    private val answered = ChatEntry(
        "q3", "question", status = "allowed", input = question.input,
        answeredInput = obj("""{"answers":{"Which should I do first?":"Write the restart test"},"annotations":{"Which should I do first?":{"notes":"for sorting"}}}"""),
    )
    private val skipped = ChatEntry("q4", "question", status = "denied", input = three.input)

    private val permission = ChatEntry(
        "p1", "permission", status = "pending", toolName = "Bash", displayName = "Bash", title = "Claude wants to run a command",
        description = "Runs the unit tests of the chat panel", hasSuggestions = true,
        input = obj("""{"command":"npm test -- --grep chat","description":"Run the chat tests"}"""),
    )
    private val escalated = permission.copy(id = "p2", escalated = true, title = "Claude wants to edit a file", input = obj("""{"file_path":"src/chat-page.js","old_string":"a","new_string":"b"}"""), raw = obj("""{"approvalId":"ap1"}"""))
    private val allowed = permission.copy(id = "p3", status = "allowed", raw = obj("""{"answeredBy":"cru"}"""))
    private val always = permission.copy(id = "p4", status = "allowed", raw = obj("""{"always":true}"""))
    private val denied = permission.copy(id = "p5", status = "denied")

    private val factory = ChatEntry(
        "f1", "factory-result", raw = obj(
            """{"factory":"Crundi redesign","summary":"Phase 3's cards on Android: permission, question, PC job and factory result.",
            "diff":{"count":3,"added":212,"removed":48,"files":[{"file":"android/app/src/main/java/mv/obitech/crundi/ui/chats/Cards.kt","added":"180","removed":"40"},
            {"file":"android/app/src/main/java/mv/obitech/crundi/ui/theme/DsChatCards.kt","added":"30","removed":"0"},{"file":"README.md","added":"2","removed":"8"}]},
            "parentBranch":"dev","branch":"factory/crundi-redesign-779f53","state":"ask",
            "usage":{"costUsd":4.21,"turns":128,"handoffs":14,"chats":6,"activeMs":5400000},
            "followUps":[{"id":"F2","text":"The note field could follow the keyboard","where":"Cards.kt","blocking":false}]}""",
        ),
    )
    private val diff = """diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -1,4 +1,3 @@
 # Crundi
-An old line
-Another
+A new line
 The end"""

    private val job = ChatEntry(
        "j1", "worker-job", raw = obj(
            """{"id":"j1","kind":"worker-job","job":"j1","worker":"Studio PC","workerId":"w1","project":"crundi",
            "command":"npm run build","branch":"main","commit":"1a2b3c4d5e6f","state":"running","running":true,"phase":"building",
            "copy":{"files":12,"sent":12,"bytes":20480,"removed":0},"notes":[],"error":"","tail":"> crundi@1.0 build\n> node scripts/build.mjs\nbuilding app/vendor…\ndone in 4.2s"}""",
        ),
    )
    private val jobDone = ChatEntry(
        "j2", "worker-job", raw = obj(
            """{"id":"j2","kind":"worker-job","job":"j2","worker":"Studio PC","workerId":"w1","project":"crundi",
            "command":"npm test","branch":"main","commit":"1a2b3c4","state":"failed","running":false,"exitCode":1,"durationMs":125000,
            "artifacts":{"path":"/data/workers/j2","bytes":3145728,"count":2,"expired":false},"notes":[],"error":"2 tests failed.","tail":"not ok 12 chat page\nnot ok 13 ROWS"}""",
        ),
    )

    @Test fun question() = snap("chat3-question") { QuestionCard(question, none, picks = picked()) }
    @Test @Config(qualifiers = TABLET) fun questionTablet() = snap("chat3-question-tablet") { QuestionCard(question, none, picks = picked()) }
    @Test fun questionSeveral() = snap("chat3-question-several") { QuestionCard(three, none, picks = ticked()) }
    @Test @Config(qualifiers = TABLET) fun questionSeveralTablet() = snap("chat3-question-several-tablet") { QuestionCard(three, none, picks = ticked()) }

    @Test fun questionAnswered() = snap("chat3-question-answered") { QuestionCard(answered, none); QuestionCard(skipped, none) }
    @Test @Config(qualifiers = TABLET) fun questionAnsweredTablet() = snap("chat3-question-answered-tablet") { QuestionCard(answered, none); QuestionCard(skipped, none) }

    @Test fun permission() = snap("chat3-permission") { PermissionCard(permission, none); PermissionCard(escalated, none); PermissionCard(allowed, none); PermissionCard(always, none); PermissionCard(denied, none) }
    @Test @Config(qualifiers = TABLET) fun permissionTablet() = snap("chat3-permission-tablet") { PermissionCard(permission, none); PermissionCard(escalated, none); PermissionCard(allowed, none); PermissionCard(always, none); PermissionCard(denied, none) }

    @Test fun factoryResult() = snap("chat3-factory-result") { FactoryResultCard(factory, none, diff = diff, startOpen = true) }
    @Test @Config(qualifiers = TABLET) fun factoryResultTablet() = snap("chat3-factory-result-tablet") { FactoryResultCard(factory, none, diff = diff, startOpen = true) }

    @Test fun pcJob() = snap("chat3-pcjob") { WorkerJobCard(job, none); WorkerJobCard(jobDone, none) }
    @Test @Config(qualifiers = TABLET) fun pcJobTablet() = snap("chat3-pcjob-tablet") { WorkerJobCard(job, none); WorkerJobCard(jobDone, none) }

    companion object {
        /** A tablet, 820 wide: the panel at desktop width. */
        const val TABLET = "w820dp-h1180dp-xhdpi"
    }
}
