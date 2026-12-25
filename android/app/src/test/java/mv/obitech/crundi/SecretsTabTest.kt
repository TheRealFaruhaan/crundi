package mv.obitech.crundi

import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.text.AnnotatedString
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.time.ZoneId
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.SecretRequest
import mv.obitech.crundi.api.model.ServerState
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.ds.DsHiddenLines
import mv.obitech.crundi.ui.operations.REVEAL_MS
import mv.obitech.crundi.ui.operations.SecretPromptDock
import mv.obitech.crundi.ui.operations.SecretPromptState
import mv.obitech.crundi.ui.operations.SecretPromptUi
import mv.obitech.crundi.ui.operations.SecretPrompts
import mv.obitech.crundi.ui.operations.SecretsRoute
import mv.obitech.crundi.ui.operations.secretAge
import mv.obitech.crundi.ui.shell.AppServices
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.ShellSource
import mv.obitech.crundi.ui.shell.StaticShellSource
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** The Secrets tab (build spec 7c, 3.11): ages, a value shown for 30 seconds, Copy behind the lock, and which request is ready to be answered. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class SecretsTabTest {
    @get:Rule val compose = createComposeRule()

    @Test fun agesAsTheWeb() {
        val utc = ZoneId.of("UTC")
        val now = java.time.Instant.parse("2026-12-23T12:00:00Z").toEpochMilli()
        fun age(iso: String) = secretAge(iso, now, utc)
        assertEquals("today", age("2026-12-23T01:00:00Z"))
        assertEquals("yesterday", age("2026-12-22T23:00:00Z"))
        assertEquals("2 days ago", age("2026-12-21T01:00:00Z"))
        assertEquals("29 days ago", age("2026-11-24T01:00:00Z"))
        assertEquals("Fri 13 Nov", age("2026-11-13T01:00:00Z"))
        assertEquals("", age(""))
    }

    @Test fun aHiddenValueKeepsItsLines() {
        assertEquals("•••\n••", DsHiddenLines.filter(AnnotatedString("abc\nde")).text.text)
    }

    @Test fun whoAsksIsTheChatAndTheProject() {
        val st = ServerState(terminals = listOf(Pane("c1", project = "harbour", longTitle = "Release notes")))
        assertEquals("Release notes, harbour", SecretPrompts.who(SecretRequest("r", sessionId = "c1", project = "harbour"), st))
        assertEquals("harbour", SecretPrompts.who(SecretRequest("r", project = "harbour"), null))
    }

    // ─── The tab, live ───

    private fun open(t: FakeTransport) {
        val services = object : AppServices {
            override val shell: ShellSource = StaticShellSource(FakeServices.shellData.copy(capabilities = setOf("secret-passphrase", "secret-edit", "secret-upgrade")))
            override val api: CrundiClient = CrundiClient(t)
        }
        compose.setContent { CrundiTheme { CompositionLocalProvider(LocalAppServices provides services) { SecretsRoute() } } }
    }

    private fun server() = FakeApi.transport().also { t ->
        t.on("GET /api/secrets", """{"ok":true,"secrets":[{"id":"s1","name":"STRIPE_KEY","lock":"passphrase","createdAt":"2026-12-20T10:00:00Z"}],"requests":[]}""")
        t.on("POST /api/secrets") { r ->
            if (r.json?.jsonObject?.get("pin")?.jsonPrimitive?.content == "right one") ApiResponse(200, """{"ok":true,"value":"sk_test_1"}""") else ApiResponse(200, """{"ok":false,"error":"Incorrect passphrase"}""")
        }
    }

    private fun there(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
    private fun waitFor(done: () -> Boolean) = compose.waitUntil(5000) { done() }

    @Test fun aValueIsShownWithItsLockAndHiddenAfterHalfAMinute() {
        open(server())
        waitFor { there("STRIPE_KEY") }
        compose.onNodeWithContentDescription("Show the value of STRIPE_KEY").performClick()
        compose.onNodeWithText("Enter the passphrase of STRIPE_KEY.").assertExists()
        compose.onNode(hasSetTextAction()).performTextInput("wrong one")
        compose.onNodeWithText("Show").performClick()
        // A wrong one stays, with the server's words.
        waitFor { there("Incorrect passphrase") }
        compose.onNode(hasSetTextAction()).performTextInput("right one")
        compose.onNodeWithText("Show").performClick()
        waitFor { there("sk_test_1") }
        assertTrue("the question has closed", !there("Enter the passphrase of STRIPE_KEY."))
        compose.onNodeWithContentDescription("Hide the value of STRIPE_KEY").assertExists()
        compose.mainClock.advanceTimeBy(REVEAL_MS - 2_000)
        assertTrue("still shown", there("sk_test_1"))
        compose.mainClock.advanceTimeBy(3_000)
        waitFor { !there("sk_test_1") }
        compose.onNodeWithContentDescription("Show the value of STRIPE_KEY").assertExists()
    }

    @Test fun copyAsksForTheLockAndShowsNothing() {
        open(server())
        waitFor { there("STRIPE_KEY") }
        compose.onNodeWithContentDescription("Copy the value of STRIPE_KEY").performClick()
        compose.onNodeWithText("Copy the value").assertExists()
        compose.onNode(hasSetTextAction()).performTextInput("right one")
        compose.onNodeWithText("Copy").performClick()
        val clips = ApplicationProvider.getApplicationContext<Context>().getSystemService(ClipboardManager::class.java)
        waitFor { clips.primaryClip?.getItemAt(0)?.text?.toString() == "sk_test_1" }
        assertTrue("marked, so Android does not show it", clips.primaryClip!!.description.extras.getBoolean(ClipDescription.EXTRA_IS_SENSITIVE))
        assertTrue("not on the page", !there("sk_test_1"))
    }

    @Test fun deletingAsksFirst() {
        val t = server()
        open(t)
        waitFor { there("STRIPE_KEY") }
        compose.onNodeWithContentDescription("More for STRIPE_KEY").performClick()
        compose.onNodeWithText("Delete").performClick()
        compose.onNodeWithText("Delete STRIPE_KEY?").assertExists()
        assertTrue(t.requests.none { it.method == "POST" })
        compose.onNodeWithText("Delete").performClick()
        waitFor { t.requests.any { it.json?.jsonObject?.get("action")?.jsonPrimitive?.content == "delete" } }
    }

    // ─── The request cards ───

    @Test fun theFirstRequestIsReadyAndAllowOnAnotherMovesTheFieldThere() {
        val a = SecretRequest("r1", "s1", "A", kind = "get"); val b = SecretRequest("r2", "s2", "B", kind = "get", lock = "passphrase")
        compose.setContent {
            CrundiTheme {
                var st by remember { mutableStateOf(SecretPromptState()) }
                SecretPromptDock(SecretPromptUi(listOf(a, b), st, onArm = { st = SecretPromptState(armed = it.id, byHand = true) }, onPin = { st = st.copy(pin = it) }))
            }
        }
        compose.onNode(hasSetTextAction() and hasAnyAncestor(hasTestTag("secret-request-r1"))).assertExists()
        compose.onNode(hasText("Allow") and isEnabled() and hasAnyAncestor(hasTestTag("secret-request-r2"))).performClick()
        compose.onNode(hasSetTextAction() and hasAnyAncestor(hasTestTag("secret-request-r2"))).assertIsFocused()
        compose.onNode(hasSetTextAction() and hasAnyAncestor(hasTestTag("secret-request-r1"))).assertDoesNotExist()
    }
}
