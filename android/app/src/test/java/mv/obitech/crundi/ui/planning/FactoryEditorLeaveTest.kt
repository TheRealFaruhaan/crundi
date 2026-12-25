package mv.obitech.crundi.ui.planning

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.nav.Navigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** The factory editor keeps what was typed: Back waits for the save, a refused one asks first with why, and a box never fights the typing. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w1280dp-h1600dp")
class FactoryEditorLeaveTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val transport = FakeTransport().on("GET /api/factories/get", """{"ok":true,"factory":${FakeApi.json("factory-finish-onward")},"validation":{"ok":true}}""")
        .on("POST /api/factories", """{"ok":false,"error":"The disk is full"}""", 400)

    private fun sees(words: String) = compose.onAllNodes(hasText(words, substring = true)).fetchSemanticsNodes().isNotEmpty()

    private var nav: Navigator? = null

    private fun open(name: String) {
        val services = FakeServices.default(FakeServices.shellData, transport)
        compose.setContent {
            CrundiTheme {
                val host = rememberNavController()
                val to = remember(host) { Navigator(host) }
                nav = to
                CompositionLocalProvider(LocalAppServices provides services, LocalNavigator provides to) {
                    NavHost(host, "list") {
                        composable("run/{id}") { androidx.compose.material3.Text("Run " + it.arguments?.getString("id")) }
                        composable("list") { androidx.compose.material3.Button({ host.navigate("edit") }) { androidx.compose.material3.Text("The list") } }
                        composable("edit") { FactoryEditRoute("f1") }
                    }
                }
            }
        }
        compose.onNodeWithText("The list").performClick()
        compose.waitUntil(10_000) { sees(name) }
    }

    private val name = mv.obitech.crundi.api.CrundiJson.parseToJsonElement(FakeApi.json("factory-finish-onward").toString()).let { (it as kotlinx.serialization.json.JsonObject)["name"]!! as kotlinx.serialization.json.JsonPrimitive }.content

    /** The editor with a new name that the server refuses to keep. */
    private fun openUnsaved() {
        open(name)
        compose.onAllNodes(hasText(name) and hasSetTextAction()).onFirst().performTextReplacement("Renamed")
    }

    /** A notification, the jump list or a card opens something else over the editor. */
    @Test fun whatIsOpenedFromElsewhereAsksFirst() {
        openUnsaved()
        fun open(id: String) = compose.runOnUiThread { nav!!.to("run/$id") }
        open("one")
        compose.waitUntil(10_000) { sees("Leave without saving?") }
        compose.onNodeWithText("Stay").performClick()
        compose.waitForIdle()
        assertEquals("still in the editor", true, sees("Renamed"))
        assertEquals(false, sees("Run one"))
        open("two")
        compose.waitUntil(10_000) { sees("Leave without saving?") }
        // Another one meanwhile: the last asked for is the one that opens.
        open("three")
        compose.onNodeWithText("Leave without saving").performClick()
        compose.waitUntil(10_000) { sees("Run three") }
        // Out of the editor, nothing asks any more.
        open("four")
        compose.waitUntil(10_000) { sees("Run four") }
    }

    @Test fun startCopyAndExportSaveFirstAndSayWhyNot() {
        openUnsaved()
        compose.onNodeWithText("Start a factory").performClick()
        compose.waitUntil(10_000) { sees("Not started: your last changes are not saved.") }
        for ((item, words) in listOf("Duplicate" to "Not copied", "Export" to "Not exported")) {
            compose.onNodeWithContentDescription("More").performClick()
            compose.onNodeWithText(item).performClick()
            compose.waitUntil(10_000) { sees("$words: your last changes are not saved.") }
        }
        assertEquals(emptyList<String>(), transport.requests.map { it.path }.filter { it.endsWith("/duplicate") || it.endsWith("/export") })
        assertEquals("still in the editor", true, sees("Renamed"))
    }

    @Test fun aRefusedSaveAsksBeforeLeaving() {
        openUnsaved()
        fun leave() { compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }; compose.waitUntil(10_000) { sees("Leave without saving?") } }
        leave()
        compose.onNodeWithText("Your last changes to “Renamed” are not saved. The disk is full.").assertExists()
        compose.onNodeWithText("Stay").performClick()
        compose.waitForIdle()
        assertEquals("the words are still there", true, sees("Renamed"))
        leave()
        compose.onNodeWithText("Leave without saving").performClick()
        compose.waitUntil(10_000) { sees("The list") }
    }

    @Test fun aBoxShowsWhatIsTypedAndItsValueOnceLeft() {
        var n by mutableIntStateOf(80)
        var lines by mutableStateOf(listOf("npm test"))
        compose.setContent {
            CrundiTheme {
                Column {
                    NumField("n", n, 50, 100, none = 100) { n = it }
                    LinesField("l", lines) { lines = it }
                    DsTextArea("other", {})
                }
            }
        }
        compose.onNode(hasText("80") and hasSetTextAction()).performTextReplacement("7")
        assertEquals(50, n)
        compose.onNode(hasText("7") and hasSetTextAction()).assertExists()
        compose.onNode(hasText("npm test") and hasSetTextAction()).performTextReplacement("npm test\n\n  npm run build")
        compose.onNode(hasText("50") and hasSetTextAction()).assertTextEquals("50")
        assertEquals(listOf("npm test", "npm run build"), lines)
        compose.onNodeWithText("other").performClick()
        compose.onNode(hasText("npm test\nnpm run build") and hasSetTextAction()).assertExists()
    }
}
