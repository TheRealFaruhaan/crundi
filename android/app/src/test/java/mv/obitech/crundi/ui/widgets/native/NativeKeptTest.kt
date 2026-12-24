package mv.obitech.crundi.ui.widgets.native

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.screens.FixedClock
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * What a native widget keeps in its store (docs/design-system.md): a field someone stands in while another device
 * changes it, a tab, a fold and a calendar's day whose save failed, and what a date field and an icon look like.
 * Pictures: build/outputs/screens/native-not-kept.png and native-date-set.png.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w800dp-h1600dp-xhdpi", instrumentedPackages = ["mv.obitech.crundi"])
class NativeKeptTest {
    @get:Rule val compose = createComposeRule()
    @Before fun clock() = FixedClock.set()
    @After fun back() = FixedClock.restore()

    /** The server, as a widget meets it: what it was sent, and whether it can be reached. */
    private class Server(var up: Boolean = true) : NativeHost by NoHost {
        val kept = mutableListOf<String>()
        override suspend fun call(op: String, args: JsonObject): NativeResult {
            kept += args["key"].str() + "=" + args["value"]
            return if (up) NativeResult(true) else NoHost.call(op, args)
        }
    }

    private fun obj(s: String) = Json.parseToJsonElement(s).jsonObject
    private fun JsonElement?.str() = (this as? kotlinx.serialization.json.JsonPrimitive)?.content

    private fun show(view: String, store: String, server: NativeHost): NativeRuntime {
        val rt = NativeFixtures.runtime(obj("""{"now":"2026-12-19T12:00:00Z","manifest":{"title":"Kept","slot":"cell","view":$view},"data":{},"store":$store}"""), phone = true)
        compose.setContent {
            CrundiTheme { Box(Modifier.testTag("shot").background(DsColors.Bg0).padding(DsDimens.S3).width(390.dp)) { NativeWidget(rt, server) } }
        }
        compose.waitForIdle()
        return rt
    }

    private fun sees(words: String) = compose.onAllNodesWithText(words).fetchSemanticsNodes().isNotEmpty()
    private fun field(words: String) = compose.onNode(hasText(words) and hasSetTextAction())

    private val twoFields = """{"type":"stack","children":[
        {"type":"input","label":"Name","bind":"store.name"},
        {"type":"input","label":"Count","kind":"number","bind":"store.count"},
        {"type":"input","label":"Other","bind":"store.other"}]}"""

    @Test fun aFieldLeftWithNothingTypedSendsNothingAndShowsWhatIsKeptNow() {
        val server = Server()
        val rt = show(twoFields, """{"name":"Ada","count":3,"other":"elsewhere"}""", server)
        field("Ada").performClick()
        compose.runOnIdle { rt.storeAll(obj("""{"name":"Grace","count":3,"other":"elsewhere"}""")) }
        // It does not change under the caret.
        field("Ada").assertExists()
        field("elsewhere").performClick()
        field("Grace").assertExists()
        compose.mainClock.advanceTimeBy(SaveTiming.TEXT_IDLE_MS * 2)
        compose.waitForIdle()
        assertEquals(emptyList<String>(), server.kept)
    }

    @Test fun whatIsTypedWinsOverAnotherDevices() {
        val server = Server()
        val rt = show(twoFields, """{"name":"Ada","count":3,"other":"elsewhere"}""", server)
        field("Ada").performClick()
        compose.runOnIdle { rt.storeAll(obj("""{"name":"Grace","count":3,"other":"elsewhere"}""")) }
        field("Ada").performTextReplacement("Ada L")
        field("elsewhere").performClick()
        field("Ada L").assertExists()
        assertEquals(listOf("""name="Ada L""""), server.kept)
    }

    @Test fun aNumberStaysAsItWasWrittenAndIsKeptAsANumber() {
        val server = Server()
        show(twoFields, """{"name":"Ada","count":3,"other":"elsewhere"}""", server)
        field("3").performTextReplacement("1,000")
        field("elsewhere").performClick()
        compose.waitForIdle()
        assertEquals(listOf("count=1000"), server.kept)
        field("1,000").assertExists()
    }

    /** Not kept: the line under it says so, Retry sends the same again, and it goes. */
    private fun notKept(server: Server, wanted: String) {
        val line = NativeWords.notSaved("the server cannot be reached")
        compose.waitUntil(5_000) { sees(line) }
        assertEquals(listOf(wanted), server.kept)
        server.up = true
        compose.onNodeWithText(NativeWords.RETRY).performClick()
        compose.waitUntil(5_000) { !sees(line) }
        assertEquals(listOf(wanted, wanted), server.kept)
    }

    private val tabs = """{"type":"tabs","selected":"store.tab","items":[{"label":"One","view":[{"type":"text","text":"First"}]},{"label":"Two","view":[{"type":"text","text":"Second"}]}]}"""
    private val fold = """{"type":"section","title":"Notes","collapsible":true,"collapsed":"store.closed","children":[{"type":"text","text":"Inside"}]}"""
    private val calendar = """{"type":"calendar","month":"2026-12","select":{"bind":"store.day"}}"""

    @Test fun aTabNotKeptSaysSo() {
        val server = Server(up = false)
        show(tabs, """{"tab":0}""", server)
        compose.onNodeWithText("Two").performClick()
        notKept(server, "tab=1")
        compose.onNodeWithText("Second").assertExists()
    }

    @Test fun aFoldNotKeptSaysSo() {
        val server = Server(up = false)
        show(fold, """{"closed":false}""", server)
        compose.onNodeWithText("Notes").performClick()
        notKept(server, "closed=true")
        compose.onAllNodesWithText("Inside").assertCountEquals(0)
    }

    @Test fun aDayNotKeptSaysSo() {
        val server = Server(up = false)
        show(calendar, """{"day":"2026-12-19"}""", server)
        compose.onNodeWithText("15").performClick()
        notKept(server, """day="2026-12-15"""")
    }

    @Test fun aDayChosenInTheNextMonthStaysInThatMonth() {
        val server = Server()
        show("""{"type":"calendar","select":{"bind":"store.day"}}""", """{"day":"2026-12-19"}""", server)
        compose.onNodeWithText("December 2026").assertExists()
        compose.onNodeWithContentDescription(NativeWords.NEXT_MONTH).performClick()
        compose.onNodeWithText("January 2027").assertExists()
        compose.onAllNodesWithText("15").onFirst().performClick()
        compose.waitForIdle()
        assertEquals(listOf("""day="2027-01-15""""), server.kept)
        compose.onNodeWithText("January 2027").assertExists()
    }

    @Test fun anIconIsItsSizeAtTheStart() {
        val sizes = listOf(13, 14, 15, 18, 20)
        show("""{"type":"stack","children":[${sizes.joinToString(",") { """{"type":"icon","name":"check","size":$it,"label":"i$it"}""" }},{"type":"icon","name":"check","label":"none"}]}""", "{}", NoHost)
        fun drawn(name: String) = compose.onNodeWithContentDescription(name).fetchSemanticsNode().let { n -> n.boundsInRoot to n.layoutInfo.density.density }
        val left = drawn("i13").first.left
        for ((name, size) in sizes.map { "i$it" to it } + ("none" to 14)) {
            val (b, density) = drawn(name)
            assertEquals(name, size * density, b.width, 1f)
            assertEquals(name, size * density, b.height, 1f)
            assertEquals(name, left, b.left, 1f)
        }
    }

    /** A log's own show is how many lines it shows, not a condition. */
    @Test fun aLogShowsItsLastLines() {
        show("""{"type":"log","lines":"store.lines","show":2}""", """{"lines":["alpha","beta","gamma"]}""", NoHost)
        compose.onAllNodesWithText("gamma", substring = true).onFirst().assertExists()
        compose.onAllNodesWithText("alpha", substring = true).assertCountEquals(0)
    }

    @Test fun pictures() {
        show(
            """{"type":"stack","children":[$tabs,$fold,$calendar,
            {"type":"date","label":"Due","bind":"store.due"},{"type":"date","label":"Starts","kind":"datetime","bind":"store.starts"},{"type":"date","label":"At","kind":"time","bind":"store.at"}]}""",
            """{"tab":0,"closed":false,"day":"2026-12-19","starts":"2027-02-01T14:00","at":"09:30"}""", Server(up = false),
        )
        compose.onNodeWithText("Not set").assertExists()
        compose.onNodeWithText("Mon 1 Feb 2027, 14:00").assertExists()
        compose.onNodeWithText("09:30").assertExists()
        compose.onNodeWithText("Two").performClick()
        compose.onNodeWithText("Notes").performClick()
        compose.onNodeWithText("15").performClick()
        compose.waitUntil(5_000) { compose.onAllNodesWithText(NativeWords.RETRY).fetchSemanticsNodes().size == 3 }
        compose.onNodeWithTag("shot").captureRoboImage("build/outputs/screens/native-not-kept.png")
    }
}
