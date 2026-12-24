package mv.obitech.crundi.ui.operations

import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.test.runTest
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.DeepgramVoice
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.KidApi
import mv.obitech.crundi.api.KidStatus
import mv.obitech.crundi.api.SseFrame
import mv.obitech.crundi.api.VoiceSettings
import mv.obitech.crundi.api.model.ServerSettings
import mv.obitech.crundi.api.model.UpdateStatus
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.ui.nav.DeepLinks
import mv.obitech.crundi.ui.shell.AppServices
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.ShellData
import mv.obitech.crundi.ui.shell.StaticShellSource
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.voice.CruLimits
import mv.obitech.crundi.voice.CruSettingsEvents
import mv.obitech.crundi.voice.CruSettingsScreen
import mv.obitech.crundi.voice.CruSettingsUi
import mv.obitech.crundi.voice.CruWords
import mv.obitech.crundi.voice.KidPageRoute
import mv.obitech.crundi.voice.PinPageRoute
import mv.obitech.crundi.voice.lockLine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** Settings' list and links (build spec 7c, 2.1), the PIN's page of its own (2.3), and the pages' calls. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp")
class SettingsPagesTest {
    @get:Rule val rule = createComposeRule()

    // ─── The list and its links ───

    private val all = SettingsKnow(setOf(KidApi.KID, KidApi.LOCK))

    @Test fun everyPageHasItsLinkAndTheOldOnesAreKept() {
        for (id in listOf("server", "config", "backup", "chats", "prompt", "skills", "general", "voice", "kid", "notifications", "signin", "pin", "sessions", "phone", "device", "homepool", "workers", "machine", "logs"))
            assertEquals("settings/$id", DeepLinks.route("/settings/$id"))
        assertEquals(SettingsPage.entries.size, SettingsPage.entries.map { it.id }.toSet().size)
        for (p in SettingsPage.entries) assertEquals(p, SettingsPage.byRoute(p.route))
    }

    @Test fun theListLeavesOutWhatHasATabOfItsOwn() {
        val ids = all.pages.map { it.id }
        assertEquals(listOf("server", "config", "backup", "chats", "prompt", "skills", "general", "voice", "kid", "notifications", "signin", "pin", "sessions", "phone", "device"), ids)
        // An older server has no kid mode, and so no PIN; a collaborator has this phone's own pages and their sign-ins (F52).
        assertFalse(SettingsKnow().has(SettingsPage.Pin)); assertFalse(SettingsKnow().has(SettingsPage.Kid))
        val theirs = all.copy(collaborator = true)
        assertFalse(theirs.has(SettingsPage.Chats)); assertFalse(theirs.has(SettingsPage.Phone)); assertFalse(theirs.has(SettingsPage.Server))
        assertEquals(listOf("sessions", "device"), theirs.pages.map { it.id })
    }

    @Test fun aRowCarriesOnlyNews() {
        for (p in SettingsPage.entries) assertNull(p.id, all.copy(kid = KidStatus(pinSet = true)).news(p))
        val k = all.copy(kid = KidStatus(on = true, pinSet = false), update = FakeApi.model<UpdateStatus>("update"))
        assertEquals("On now", k.news(SettingsPage.Kid)); assertEquals("Not set", k.news(SettingsPage.Pin))
        // The notice over the list says it: the row does not again. Without the notice (it cannot be installed yet) the row does.
        assertTrue(k.notice!!.endsWith(" is available")); assertNull(k.news(SettingsPage.Server))
        val held = k.copy(update = k.update!!.let { it.copy(update = it.update!!.copy(blocker = "Not here")) })
        assertNull(held.notice); assertTrue(held.news(SettingsPage.Server)!!.endsWith(" is available"))
    }

    /** On Cru's screen too, what kid Cru asks opens where it is answered (ruling 4). */
    @Test fun theKidNoteOpensWhatIsAsked() {
        var opened = 0
        rule.setContent { mv.obitech.crundi.voice.KidOnNote(KidStatus(on = true, asks = listOf(mv.obitech.crundi.api.KidAsk("a1", "game", "May I start a new game?"))), {}, { opened++ }) }
        rule.onNodeWithText("Open").performClick()
        rule.runOnIdle { assertEquals(1, opened) }
    }

    @Test fun theListShowsAPageWhenItIsPressed() {
        var open: SettingsPage? = null
        rule.setContent { SettingsScreen(all, onPage = { open = it }) }
        rule.onAllNodesWithText("Homepool").assertCountEquals(0); rule.onAllNodesWithText("Server logs").assertCountEquals(0)
        rule.onNodeWithText("Backup and restore").performClick()
        rule.runOnIdle { assertEquals(SettingsPage.Backup, open) }
    }

    /** The kid mode and backup cards that float over the tabs stay away while the page that says the same is open. */
    @Test fun aFloatingCardStaysAwayFromItsOwnPage() {
        var page by androidx.compose.runtime.mutableStateOf<SettingsPage?>(SettingsPage.Backup)
        rule.setContent { page?.let { SettingsScreen(all, it) } }
        rule.runOnIdle { assertTrue(SettingsOpen.saysBackup); assertFalse(SettingsOpen.saysKid); page = SettingsPage.Kid }
        rule.runOnIdle { assertFalse(SettingsOpen.saysBackup); assertTrue(SettingsOpen.saysKid); page = SettingsPage.Pin }
        rule.runOnIdle { assertFalse(SettingsOpen.saysKid); page = null }
        rule.runOnIdle { assertEquals(null, SettingsOpen.shown) }
    }

    /** A prompt pasted too long is there whole and said so; Save refuses it until it fits. */
    @Test fun aPromptTooLongIsSaidAndNotCut() {
        val saved = mutableListOf<Pair<String, String?>>()
        rule.setContent { PromptScreen(PromptState(Load.Ready(ServerSettings(systemPromptMax = 8000)), "crundi", Load.Ready("")), onSave = { a, m -> saved += a to m }) }
        val mine = rule.onAllNodes(hasSetTextAction()).onLast()
        mine.performTextReplacement("x".repeat(8003))
        rule.onNodeWithText("8003 of 8000, 3 too long").assertExists()
        rule.onNodeWithText("Save").performClick()
        rule.runOnIdle { assertEquals("Not saved: a prompt has at most 8000 characters", org.robolectric.shadows.ShadowToast.getTextOfLatestToast()); assertTrue(saved.isEmpty()) }
        mine.performTextReplacement("x".repeat(8000))
        rule.onNodeWithText("8000 of 8000").assertExists()
        rule.onNodeWithText("Save").performClick()
        rule.runOnIdle { assertEquals(listOf("" to "x".repeat(8000)), saved) }
    }

    /** What is typed and not saved is not lost to a press of Back: the page asks first. */
    @Test fun leavingWithSomethingNotSavedAsks() {
        var left = 0
        rule.setContent { PromptScreen(PromptState(Load.Ready(ServerSettings(systemPromptMax = 4000))), onBack = { left++ }) }
        rule.onNodeWithContentDescription("Back").performClick()
        rule.runOnIdle { assertEquals(1, left) }
        rule.onAllNodes(hasSetTextAction()).onFirst().performTextInput("Small commits.")
        rule.onNodeWithContentDescription("Back").performClick()
        rule.onNodeWithText("Leave this page?").assertIsDisplayed()
        rule.onNodeWithText("Stay").performClick()
        rule.runOnIdle { assertEquals(1, left) }
        rule.onNodeWithContentDescription("Back").performClick()
        rule.onNodeWithText("Leave").performClick()
        rule.runOnIdle { assertEquals(2, left) }
    }

    // ─── Access › PIN and PC lock ───

    private val http = FakeTransport()
        .on("GET /api/voice/kid", """{"ok":true,"on":false,"pinSet":false}""")
        .on("GET /api/lock", """{"ok":true,"on":false,"mode":"full","since":0,"by":"","pinSet":false,"auto":{"on":false,"minutes":10,"mode":"full"},"autoMinutes":[1,5,60]}""")
        .on("POST /api/voice/kid/pin", """{"ok":true}""")
        .on("POST /api/lock/start", """{"ok":true,"on":true,"mode":"visible","since":5,"by":"phone","pinSet":true}""")
        .on("POST /api/lock/end", """{"ok":true,"on":false,"mode":"visible","since":0,"by":"","pinSet":true}""")
        .on("POST /api/lock/auto", """{"ok":true,"on":false,"mode":"full","since":0,"by":"","pinSet":true,"auto":{"on":true,"minutes":10,"mode":"full"},"autoMinutes":[1,5,60]}""")

    private fun show(caps: Set<String> = setOf(KidApi.KID, KidApi.LOCK), still: Boolean = true, content: @Composable () -> Unit) {
        http.initialEvents += SseFrame("state", """{"role":"owner"}""")
        val app = object : AppServices {
            override val shell = StaticShellSource(ShellData(capabilities = caps))
            override val api = CrundiClient(http)
        }
        rule.setContent { CompositionLocalProvider(LocalAppServices provides app, LocalInspectionMode provides still) { DsTheme { content() } } }
        rule.waitForIdle()
    }
    private fun asked() = http.requests.map { "${it.method} ${it.path}" }

    /** The page asks and sends only the endpoints of 2.3, in every one of its actions. */
    @Test fun thePinPageUsesOnlyItsOwnEndpoints() {
        // Its form and its menu in their windows, as on a phone.
        show(still = false) { PinPageRoute() }
        rule.waitUntil(5_000) { rule.onAllNodesWithText("Not set").fetchSemanticsNodes().isNotEmpty() }
        rule.onAllNodesWithText("Set").onFirst().performClick()
        rule.onNode(hasSetTextAction()).performTextInput("12a345678999")
        // The form's own Set, over the page's.
        rule.onAllNodesWithText("Set").onLast().performClick()
        rule.waitUntil(5_000) { "POST /api/voice/kid/pin" in asked() }
        assertTrue(http.requests.last { it.path == "/api/voice/kid/pin" }.json.toString(), http.requests.last { it.path == "/api/voice/kid/pin" }.json.toString().contains("\"12345678\""))
        rule.waitUntil(5_000) { rule.onAllNodesWithText("Change").fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithText("Lock now").performClick()
        rule.onNodeWithText("Screen visible").performClick()
        rule.waitUntil(5_000) { "POST /api/lock/start" in asked() }
        rule.waitUntil(5_000) { rule.onAllNodesWithText("Unlock").fetchSemanticsNodes().isNotEmpty() }
        rule.onNode(hasText("Locked since ", substring = true) and hasText(", screen visible", substring = true)).assertIsDisplayed()
        rule.onNodeWithText("Unlock").performClick()
        rule.waitUntil(5_000) { "POST /api/lock/end" in asked() }
        rule.onNodeWithText("Auto lock").performClick()
        rule.waitUntil(5_000) { "POST /api/lock/auto" in asked() }
        assertEquals(
            setOf("GET /api/voice/kid", "GET /api/lock", "POST /api/voice/kid/pin", "POST /api/lock/start", "POST /api/lock/end", "POST /api/lock/auto"),
            // The usage limits are the shell's, not the page's.
            asked().toSet() - "GET /api/usage/latest",
        )
    }

    @Test fun aServerWithoutTheLockHasThePinAlone() {
        show(setOf(KidApi.KID)) { PinPageRoute() }
        rule.waitUntil(5_000) { rule.onAllNodesWithText("Not set").fetchSemanticsNodes().isNotEmpty() }
        rule.onAllNodesWithText("PC lock").assertCountEquals(0)
        assertFalse("GET /api/lock" in asked())
    }

    /** Kid mode points at the PIN's page and never asks for it, nor for the lock. */
    @Test fun kidModeOnlyPointsAtThePin() {
        show { KidPageRoute() }
        rule.waitUntil(5_000) { rule.onAllNodesWithText("Uses your PIN").fetchSemanticsNodes().isNotEmpty() }
        assertTrue(asked().none { it.contains("/api/lock") || it.contains("/kid/pin") })
    }

    @Test fun theLockInWords() {
        val l = mv.obitech.crundi.api.PcLock()
        assertEquals("Set a PIN first", lockLine(l, false)); assertEquals("Unlocked", lockLine(l, true))
        assertEquals("Locked", lockLine(l.copy(on = true), true)); assertEquals("Locked, screen visible", lockLine(l.copy(on = true, mode = "visible"), true))
        // Since when, where the server says so (24 Dec).
        val utc = java.time.ZoneId.of("UTC"); val now = java.time.Instant.parse("2026-12-24T15:00:00Z").toEpochMilli()
        val since = java.time.Instant.parse("2026-12-24T14:02:00Z").toEpochMilli()
        assertEquals("Locked since 14:02, screen visible", lockLine(l.copy(on = true, mode = "visible", since = since), true, now, utc))
        assertEquals("Locked since 14:02", lockLine(l.copy(on = true, since = since), true, now, utc))
    }

    // ─── Access › Phone app ───

    @Test fun thePhonePagesCalls() = runTest {
        val t = FakeTransport()
            .on("POST /api/pair/start", """{"ok":true,"code":"ABCD","link":"crundi://pair?c=ABCD","expiresIn":300}""")
            .on("POST /api/pair/status", """{"ok":true,"state":"paired","device":{"name":"Pixel 7"}}""")
            .on("POST /api/pair/cancel", """{"ok":true}""")
            .on("GET /api/push/mobile", """{"ok":true,"hasKey":true,"keyHint":"x7Qa","relayUrl":"https://push.example.com","customRelay":false,"contact":{"telegram":"crundi"},"devices":[{"id":"d1","name":"Pixel 7"}],"lastError":""}""")
            .on("POST /api/push/mobile/key", """{"ok":true,"accepted":false,"error":"Not a key"}""")
            .on("DELETE /api/push/mobile/key", """{"ok":true}""")
            .on("POST /api/push/mobile/test", """{"ok":true,"sent":false,"note":"No phones"}""")
            .on("POST /api/push/mobile/relay", """{"ok":true,"reachable":false,"error":"No answer"}""")
        val api = CrundiClient(t).phone
        assertEquals("ABCD", api.pairStart().code); assertEquals("Pixel 7", api.pairStatus("ABCD").device!!.name); api.pairCancel("ABCD")
        val p = api.push(); assertTrue(p.hasKey); assertEquals("x7Qa", p.keyHint); assertEquals(1, p.devices.size)
        assertFalse(api.setKey("k").accepted); api.removeKey(); assertEquals("No phones", api.test().note); assertFalse(api.setRelay("").reachable)
        assertTrue(t.requests.first().json.toString().contains("\"origin\":\"https://dev.example.com\""))
        assertTrue(t.requests.last().json.toString().contains("\"relayUrl\":\"\""))
    }

    // ─── Cru › Voice assistant ───

    @Test fun severalKeysAreSavedInOneCall() = runTest {
        val t = FakeTransport().on("POST /api/voice/settings", """{"ok":true}""")
        CrundiClient(t).voice.saveKeys(mapOf("anthropicKey" to "a", "deepgramKey" to "d"))
        val sent = t.requests.single().json.toString()
        assertTrue(sent, sent.contains("\"anthropicKey\":\"a\"") && sent.contains("\"deepgramKey\":\"d\""))
        assertTrue(runCatching { CrundiClient(t).voice.saveKeys(mapOf("other" to "x")) }.isFailure)
    }

    @Test fun crusWordsAreTheWebs() {
        assertEquals("2.5 seconds", CruWords.seconds(2500)); assertEquals("2 seconds", CruWords.seconds(2000))
        assertEquals("45 seconds", CruWords.silence(45)); assertEquals("1 minute", CruWords.silence(60)); assertEquals("5 minutes", CruWords.silence(300)); assertEquals("1 min 30 s", CruWords.silence(90))
        assertEquals("Normal", CruWords.speed(1.0)); assertEquals("1.15x", CruWords.speed(1.15)); assertEquals("0.85x", CruWords.speed(0.85))
        assertEquals("$3.21", CruWords.money(3.21)); assertEquals("12.5", CruWords.number(12.5)); assertEquals("50", CruWords.number(50.0))
        assertEquals("Extra high", CruWords.effort("xhigh"))
        val voices = listOf(DeepgramVoice("a", "A", "British", "masculine"), DeepgramVoice("b", "B", "British", "feminine"), DeepgramVoice("c", "C", "American", "masculine"), DeepgramVoice("d", "D"))
        assertEquals(listOf("a", "d"), CruWords.voices(voices, british = true, male = true).map { v -> v.model })
        assertEquals(4, CruWords.voices(voices, british = false, male = false).size)
    }

    // ─── Cru's spending limits ───

    @Test fun anEmptyLimitIsNoLimit() {
        assertEquals("", CruWords.limitField(100_000.0)); assertEquals("0", CruWords.limitField(0.0)); assertEquals("12.5", CruWords.limitField(12.5))
        assertEquals(100_000.0, CruWords.limitOf("")!!, 0.0); assertEquals(0.0, CruWords.limitOf("0")!!, 0.0); assertNull(CruWords.limitOf("."))
        val sent = mutableListOf<CruLimits>()
        val server = VoiceSettings(monthlyLimitUsd = 100_000.0, deepgramLimitUsd = 200.0, billingDay = 20, periodStart = "2026-11-20", deepgramBillingDay = 1, deepgramNextReset = "2027-01-01")
        rule.setContent { DsTheme { CruSettingsScreen(CruSettingsUi(server = server), ev = CruSettingsEvents(onLimits = { l, _ -> sent += l })) } }
        // Saved as none: an empty box that says so. The other is emptied; saved, both are none.
        rule.onNodeWithText("No limit").performScrollTo().assertIsDisplayed()
        rule.onNode(hasText("200") and hasSetTextAction()).performScrollTo().performTextReplacement("")
        rule.onAllNodesWithText("No limit").assertCountEquals(2)
        rule.onNodeWithText("Save limits").performScrollTo().performClick()
        rule.runOnIdle { assertEquals(listOf(CruLimits(100_000.0, 20, 100_000.0, 1)), sent); sent.clear() }
        // An empty billing day is still refused.
        rule.onNode(hasText("20") and hasSetTextAction()).performScrollTo().performTextReplacement("")
        rule.onNodeWithText("Save limits").performScrollTo().performClick()
        rule.onNodeWithText("1 to 31").performScrollTo().assertIsDisplayed()
        rule.runOnIdle { assertTrue(sent.isEmpty()) }
    }
}
