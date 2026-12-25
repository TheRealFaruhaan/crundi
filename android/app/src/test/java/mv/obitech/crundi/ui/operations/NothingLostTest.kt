package mv.obitech.crundi.ui.operations

import android.Manifest
import android.os.Looper
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.test.runTest
import mv.obitech.crundi.PhoneSettings
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.ApiRequest
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.ForwardsApi
import mv.obitech.crundi.api.KidApi
import mv.obitech.crundi.api.Progress
import mv.obitech.crundi.api.SseFrame
import mv.obitech.crundi.api.Transport
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.Forward
import mv.obitech.crundi.api.model.HomepoolOverview
import mv.obitech.crundi.api.model.HpNetwork
import mv.obitech.crundi.api.model.HpRequest
import mv.obitech.crundi.api.model.Service
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.ui.pair.SettingItem
import mv.obitech.crundi.ui.panels.PanelsRoute
import mv.obitech.crundi.ui.shell.AppServices
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.ShellData
import mv.obitech.crundi.ui.shell.StaticShellSource
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.workbench.LocalWorkbench
import mv.obitech.crundi.ui.workbench.WorkbenchController
import mv.obitech.crundi.ui.workbench.WorkbenchRoute
import mv.obitech.crundi.ui.workbench.WorkbenchStore
import mv.obitech.crundi.voice.CruSettingsRoute
import mv.obitech.crundi.voice.KidPageRoute
import mv.obitech.crundi.voice.PinPageRoute
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowToast

/** A server whose answers can be held back, to see what a page does with one that comes late. */
private class LateTransport(val inner: FakeTransport) : Transport by inner {
    val held = ConcurrentHashMap<String, CompletableDeferred<Unit>>()
    fun hold(route: String) = CompletableDeferred<Unit>().also { held[route] = it }
    override suspend fun exchange(request: ApiRequest, progress: Progress?): ApiResponse {
        held["${request.method} ${request.path}"]?.await()
        return inner.exchange(request, progress)
    }
}

/**
 * What UAT of phase 7c found lost or wrong: a prompt wiped by a save, a form closed before its answer, an address gone
 * before the new one was there, a view and a form taken away by a poll, an answer that undid a later one.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h1400dp")
class NothingLostTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val http = FakeTransport()
    private val late = LateTransport(http)
    private lateinit var projects: StaticShellSource

    private fun show(shell: ShellData = ShellData(), content: @Composable () -> Unit) {
        projects = StaticShellSource(shell)
        val app = object : AppServices {
            override val shell = projects
            override val api = CrundiClient(late)
        }
        rule.setContent { CompositionLocalProvider(LocalAppServices provides app) { DsTheme { content() } } }
        rule.waitForIdle()
    }
    private fun asked() = http.requests.map { "${it.method} ${it.path}" }
    private fun count(text: String) = rule.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().size
    private fun wait(text: String) = rule.waitUntil(5_000) { count(text) > 0 }
    private fun field(i: Int = 0) = rule.onAllNodes(hasSetTextAction())[i]

    // ─── F27: a prompt that was not read is not sent back empty ───

    private fun promptServer() = http
        .on("GET /api/settings", """{"ok":true,"systemPrompt":"Small commits.","systemPromptMax":4000}""")
        .on("POST /api/settings", """{"ok":true}""").on("POST /api/projects/system-prompt", """{"ok":true}""")

    @Test fun aProjectsPromptThatCouldNotBeReadIsNotWiped() {
        promptServer().on("GET /api/projects", """{"ok":false,"error":"busy"}""", 500)
        show(ShellData(currentProject = "atlas")) { PromptRoute() }
        wait("Could not load this project’s prompt"); wait("Small commits.")
        field().performTextInput("And tests. ")
        rule.onNodeWithText("Save").performClick()
        rule.waitUntil(5_000) { "POST /api/settings" in asked() }
        rule.waitForIdle()
        assertFalse("the project's own prompt was sent", "POST /api/projects/system-prompt" in asked())
    }

    @Test fun aProjectsPromptIsSentOnlyWhenItWasChanged() {
        promptServer().on("GET /api/projects", """{"ok":true,"projects":[{"alias":"atlas","systemPrompt":"Never push."}]}""")
        show(ShellData(currentProject = "atlas")) { PromptRoute() }
        wait("Never push.")
        field(0).performTextInput("And tests. ")
        rule.onNodeWithText("Save").performClick()
        rule.waitUntil(5_000) { "POST /api/settings" in asked() }
        rule.waitForIdle()
        assertFalse("POST /api/projects/system-prompt" in asked())
        rule.waitUntil(5_000) { count("Never push.") > 0 }
        field(1).performTextReplacement("Never push to main.")
        rule.onNodeWithText("Save").performClick()
        rule.waitUntil(5_000) { "POST /api/projects/system-prompt" in asked() }
        assertTrue(http.requests.last { it.path == "/api/projects/system-prompt" }.json.toString().contains("Never push to main."))
    }

    // ─── F68: what is typed for one project never stands under another ───

    @Test @Config(qualifiers = "+w1280dp-h1400dp") fun aProjectsPromptStaysWithItsProject() {
        var saved = "Never push."
        promptServer().on("GET /api/projects") { ApiResponse(200, """{"ok":true,"projects":[{"alias":"atlas","systemPrompt":"$saved"},{"alias":"harbour","systemPrompt":"Ask first."}]}""") }
            .on("POST /api/projects/system-prompt") { saved = "Atlas only."; ApiResponse(200, """{"ok":true}""") }
        var here by mutableStateOf(true)
        show(ShellData(currentProject = "atlas")) {
            val kept = rememberSaveableStateHolder()
            if (here) kept.SaveableStateProvider("prompt") { PromptRoute() }
        }
        wait("Never push.")
        // Nothing typed: the page is the picked project's.
        projects.selectProject("harbour"); wait("Ask first.")
        assertEquals(1, count("Just harbour")); assertEquals(0, count("Never push."))
        projects.selectProject("atlas"); wait("Never push.")
        // Typed for atlas, and another project picked: beside the page, and while the Workbench is in its place.
        field(1).performTextReplacement("Atlas only.")
        projects.selectProject("harbour"); rule.waitForIdle()
        assertEquals(1, count("Just atlas")); assertEquals(0, count("Just harbour"))
        here = false; rule.waitForIdle(); here = true
        wait("Atlas only.")
        rule.waitForIdle()
        assertEquals(1, count("Just atlas")); assertEquals(0, count("Just harbour"))
        // Leaving asks about them.
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.waitForIdle()
        rule.onNodeWithText("Leave this page?").assertIsDisplayed()
        rule.onNodeWithText("Stay").performClick()
        // Save writes them to atlas, and the page is harbour's then, with harbour's words.
        rule.onNodeWithText("Save").performClick()
        wait("Just harbour"); wait("Ask first.")
        val sent = http.requests.filter { it.path == "/api/projects/system-prompt" }
        assertEquals(1, sent.size)
        assertTrue(sent[0].json.toString(), sent[0].json.toString().let { "\"atlas\"" in it && "Atlas only." in it })
        assertEquals(0, count("Atlas only."))
        projects.selectProject("atlas"); wait("Atlas only.")
    }

    /** F74: a space at the end is no change: not sent, and not asked about. */
    @Test fun aSpaceAtTheEndIsNoChange() {
        promptServer().on("GET /api/projects", """{"ok":true,"projects":[{"alias":"atlas","systemPrompt":"Never push."}]}""")
        show(ShellData(currentProject = "atlas")) { PromptRoute() }
        wait("Never push.")
        field(1).performTextReplacement("Never push. ")
        rule.onNodeWithContentDescription("Back").performClick()
        rule.waitForIdle()
        assertEquals(0, count("Leave this page?"))
        rule.onNodeWithText("Save").performClick()
        rule.waitUntil(5_000) { "POST /api/settings" in asked() }
        rule.waitForIdle()
        assertFalse("POST /api/projects/system-prompt" in asked())
    }

    // ─── F28: a form stays until the server has answered ───

    @Test fun aRefusedFormKeepsItsWordsAndSaysWhy() {
        val gate = CompletableDeferred<Unit>()
        var sent = 0
        show {
            HomepoolScreen(
                HomepoolState(Load.Ready(HomepoolOverview(networks = listOf(HpNetwork("home", "Home")))), supported = true), adding = "node",
                events = HomepoolEvents(onAddNode = { _, _ -> sent++; gate.await(); throw ApiException(400, "That name is taken") }),
            )
        }
        field().performTextInput("Office box")
        rule.onNodeWithText("Make node").performClick()
        rule.onNodeWithText("Make node").performClick()
        rule.waitForIdle()
        // Waiting: still there, and sent once.
        rule.onNodeWithText("Office box").assertExists(); assertEquals(1, sent)
        gate.complete(Unit)
        wait("That name is taken")
        rule.onNodeWithText("Office box").assertExists()
    }

    private val service = Service("harbour:web", "web", "harbour", "npm run dev", status = "running", tunnelPort = 4310)
    private fun said(vararg route: String) = route.toList()

    private val web = Forward("web", 4310, "path", public = true, description = "The site", project = "harbour", watch = true)
    private val made = """{"ok":true,"forward":{"host":"web","port":4310,"mode":"subdomain","watch":true,"url":"https://web.example.com"}}"""
    private val pending = """{"ok":false,"pendingApproval":true,"requestId":"r1","error":"Sent to the owner to approve: public forwards need their OK."}"""
    private fun sent(i: Int) = http.requests[i].json.toString()
    private fun forwards(vararg post: Pair<Int, String>) {
        var n = 0
        http.on("POST /api/forwards") { post[minOf(n++, post.lastIndex)].let { (status, body) -> ApiResponse(status, body) } }
            .on("DELETE /api/forwards/web", """{"ok":true}""").on("DELETE /api/forwards/old", """{"ok":true}""")
            .on("PATCH /api/forwards/web", """{"ok":true,"forward":{"host":"web"}}""").on("PATCH /api/forwards/new", """{"ok":true,"forward":{"host":"new"}}""")
    }

    @Test fun theNewAddressIsThereBeforeTheOldOneGoes() = runTest {
        forwards(200 to """{"ok":true,"forward":{"host":"new","port":4310,"url":"https://new.example.com"}}""")
        assertEquals(Actions.Note("Reachable at https://new.example.com", false), changeReach(CrundiClient(http), service, web.copy(host = "old"), Exposure.Subdomain, "new"))
        // Its watch goes with it, and its words; another name is no replacement.
        assertEquals(said("POST /api/forwards", "DELETE /api/forwards/old", "PATCH /api/forwards/new"), asked())
        assertTrue(sent(0), sent(0).contains("The site") && !sent(0).contains("replace"))
        // The old one that cannot be removed takes nothing from the new one.
        http.requests.clear(); http.on("DELETE /api/forwards/old", """{"ok":false,"error":"Could not save"}""", 400)
        assertEquals(
            Actions.Note("Reachable at https://new.example.com. old could not be removed: Could not save", true),
            changeReach(CrundiClient(http), service, Forward("old", 4310, "path"), Exposure.Subdomain, "new"),
        )
    }

    @Test fun aRefusedAddressLeavesTheOldOne() = runTest {
        http.on("POST /api/forwards", """{"ok":false,"error":"That name is taken"}""", 400).on("POST /api/services/harbour%3Aweb/tunnel", """{"ok":false,"error":"No cloudflared"}""", 400)
        val old = Forward("old", 4310, "path")
        assertEquals("That name is taken", runCatching { changeReach(CrundiClient(http), service, old, Exposure.Subdomain, "new") }.exceptionOrNull()?.message)
        assertTrue(runCatching { changeReach(CrundiClient(http), service, old, Exposure.Tunnel) }.isFailure)
        // The same name, changed in one step: refused, nothing was taken down either.
        assertTrue(runCatching { changeReach(CrundiClient(http), service, web, Exposure.Subdomain, "web") }.isFailure)
        // While the owner is asked, too, whichever the name.
        forwards(202 to pending)
        for ((had, name) in listOf(old to "new", web to "web")) {
            val note = changeReach(CrundiClient(http), service, had, Exposure.Subdomain, name, public = true, collaborator = true)
            assertEquals(Actions.Note(SENT_ADDRESS, false, waits = Awaited.Address(name, "subdomain", 4310)), note)
        }
        assertTrue(asked().toString(), asked().none { it.startsWith("DELETE") })
    }

    @Test fun theSameNameIsChangedInOneStep() = runTest {
        forwards(200 to made)
        assertEquals("Reachable at https://web.example.com", changeReach(CrundiClient(http), service, web, Exposure.Subdomain, "web", public = true).text)
        assertEquals(said("POST /api/forwards"), asked())
        assertTrue(sent(0), sent(0).contains("\"replace\":true") && sent(0).contains("\"subdomain\"") && sent(0).contains("\"public\":true"))
        // Known not to have it, or not known yet (it is asked then: an older server only says that the name is in use).
        assertTrue(ForwardsApi.replaces(emptySet())); assertTrue(ForwardsApi.replaces(setOf("forward-replace"))); assertFalse(ForwardsApi.replaces(setOf("handshake")))
    }

    /** An older server holds one of a name: the old must go first, and is put back when the new one is refused. */
    @Test fun anOlderServersAddressIsPutBackWhenItIsRefused() = runTest {
        forwards(400 to """{"ok":false,"error":"No wildcard record"}""", 200 to """{"ok":true,"forward":{"host":"web"}}""")
        assertEquals("No wildcard record", runCatching { changeReach(CrundiClient(http), service, web, Exposure.Subdomain, "web", replaces = false) }.exceptionOrNull()?.message)
        assertEquals(said("DELETE /api/forwards/web", "POST /api/forwards", "POST /api/forwards", "PATCH /api/forwards/web"), asked())
        assertFalse(sent(1), sent(1).contains("replace"))
        assertTrue(sent(2), sent(2).contains("\"path\"") && sent(2).contains("\"public\":true") && sent(2).contains("harbour") && sent(2).contains("The site"))
        // It cannot be put back: said beside the refusal.
        forwards(400 to """{"ok":false,"error":"Could not save"}""")
        val notes = mutableListOf<Actions.Note>()
        assertTrue(runCatching { changeReach(CrundiClient(http), service, web, Exposure.Subdomain, "web", replaces = false) { notes += it } }.isFailure)
        assertEquals(listOf(Actions.Note("Could not put web back: Could not save", true)), notes)
    }

    @Test fun anOlderServersAddressIsPutBackWhileTheOwnerIsAsked() = runTest {
        forwards(202 to pending, 200 to """{"ok":true,"forward":{"host":"web"}}""")
        val private = web.copy(public = false, watch = false)
        val note = changeReach(CrundiClient(http), service, private, Exposure.Subdomain, "web", public = true, replaces = false, collaborator = true)
        assertEquals("Sent to the owner to approve. web stays as it is; if this server then says the name is in use, ask again with another name.", note.text)
        assertEquals(Awaited.Address("web", "subdomain", 4310), note.waits)
        assertEquals(said("DELETE /api/forwards/web", "POST /api/forwards", "POST /api/forwards"), asked())
        assertTrue(sent(2), sent(2).contains("\"public\":false") && sent(2).contains("\"path\""))
    }

    /** From public to public there, only the owner could put it back: it is not taken down. */
    @Test fun anOlderServerIsNotAskedToTakeACollaboratorsPublicOneDown() = runTest {
        forwards(202 to pending)
        val e = runCatching { changeReach(CrundiClient(http), service, web, Exposure.Subdomain, "web", public = true, replaces = false, collaborator = true) }.exceptionOrNull()
        assertEquals("This server would take web down until the owner answers. Give the new address another name.", errorText(e!!))
        assertEquals(emptyList<String>(), asked())
    }

    /** The old public address of the same name still stands: only the new one, by its way and port too, ends the wait. */
    @Test fun theNoteWaitsForTheNewAddress() {
        val new = web.copy(mode = "subdomain"); val waits = Awaited.Address("web", "subdomain", 4310)
        for (other in listOf(web, new.copy(public = false), new.copy(port = 4311), new.copy(host = "old"))) assertFalse(other.toString(), waits.there(emptyList(), listOf(other)))
        assertTrue(waits.there(emptyList(), listOf(web.copy(host = "old"), new)))
        assertFalse(Awaited.Tunnel("harbour:web").there(listOf(service), emptyList())); assertTrue(Awaited.Tunnel("harbour:web").there(listOf(service.copy(tunnelEnabled = true)), emptyList()))
        assertFalse(Awaited.Registered("web", "other").there(listOf(service), emptyList())); assertTrue(Awaited.Registered("web", "harbour").there(listOf(service), emptyList()))
    }

    /** On the page: the note stays past the few seconds of a done one, and goes when a push finds the new address. */
    @Test fun theNoteStaysUntilTheOwnerHasApproved() {
        fun list(mode: String) = """{"ok":true,"forwards":[{"host":"web","port":4310,"mode":"$mode","public":true,"project":"harbour","url":"https://web.example.com"}],"domain":"example.com"}"""
        fun state(up: String) = """{"role":"collaborator","services":[{"key":"harbour:web","name":"web","alias":"harbour","status":"running","tunnelPort":4310,"mine":true,"uptime":"$up"}]}"""
        forwards(202 to pending)
        http.on("GET /api/services", """{"ok":true,"services":[{"key":"harbour:web","name":"web","alias":"harbour","status":"running","tunnelPort":4310,"mine":true}]}""")
            .on("GET /api/forwards", list("path")).on("GET /api/stats", """{"ok":true}""").on("GET /api/services/harbour%3Aweb/logs", """{"ok":true,"logs":[]}""")
            .on("GET /api/forwards/options", """{"ok":true,"domain":"example.com","choices":[{"id":"subdomain","available":true},{"id":"path","available":true}]}""")
        http.initialEvents += SseFrame("state", state("1m"))
        show(ShellData(currentProject = "harbour", capabilities = setOf(ForwardsApi.REPLACE))) { ServicesRoute() }
        wait("web"); rule.onAllNodesWithText("web")[0].performClick()
        wait("Subdomain"); rule.onNodeWithText("Subdomain").performScrollTo().performClick()
        wait("The address of web"); rule.onNodeWithText("Save").performScrollTo().performClick()
        wait("Publish web?"); rule.onNodeWithText("Publish").performClick()
        wait(SENT_ADDRESS)
        assertTrue(asked().toString(), asked().none { it.startsWith("DELETE") })
        rule.mainClock.advanceTimeBy(6_000); rule.waitForIdle()
        assertEquals("the old public one is not what it waits for", 1, count(SENT_ADDRESS))
        http.on("GET /api/forwards", list("subdomain")); http.pushEvent("state", state("2m"))
        rule.waitUntil(5_000) { count(SENT_ADDRESS) == 0 }
    }

    // ─── F32: what a poll brings moves nobody ───

    @Test fun aRequestThatComesInLeavesTheViewAndTheFormAlone() {
        val ov = HomepoolOverview(networks = listOf(HpNetwork("home", "Home")))
        var state by mutableStateOf(HomepoolState(Load.Ready(ov), supported = true))
        show { HomepoolScreen(state, page = "add") }
        field().performTextInput("scraper")
        state = state.copy(overview = Load.Ready(ov.copy(requests = listOf(HpRequest("r1", kind = "software", name = "other")))))
        rule.waitForIdle()
        rule.onNodeWithText("scraper").assertExists()
        // The form left, the view is the one it was opened from, not Requests.
        rule.onNodeWithContentDescription("Back").performClick()
        rule.onNodeWithText("Leave this page?").assertIsDisplayed()
        rule.onNodeWithText("Leave").performClick()
        rule.waitForIdle()
        rule.onAllNodesWithText("Refuse").assertCountEquals(0)
        rule.onNodeWithText("Home").assertExists()
    }

    // ─── F33: what is typed is saved on leaving, once, or asked about ───

    @Test fun aNumberTypedAndThenBackIsSavedOnce() {
        http.on("GET /api/settings", """{"ok":true,"autoParkMinutes":60,"autoParkMin":5}""").on("POST /api/settings", """{"ok":true}""")
        var here by mutableStateOf(true)
        show { if (here) GeneralRoute() }
        wait("Close idle panes after")
        field().performTextReplacement("90")
        // The answer comes after the page has gone: the save must not go with it.
        val answer = late.hold("POST /api/settings")
        here = false
        rule.waitForIdle()
        answer.complete(Unit)
        // Its answer comes on the main thread, which the test has to let run.
        shadowOf(Looper.getMainLooper()).idle()
        rule.waitForIdle()
        val sent = http.requests.filter { it.method == "POST" }
        assertEquals(1, sent.size); assertTrue(sent[0].json.toString().contains("90"))
    }

    @Test fun aNumberTheServerWouldRefuseIsAskedAbout() {
        http.on("GET /api/settings", """{"ok":true,"autoParkMinutes":60,"autoParkMin":5}""")
        show { GeneralRoute() }
        wait("Close idle panes after")
        field().performTextReplacement("2")
        rule.onNodeWithContentDescription("Back").performClick()
        rule.onNodeWithText("Leave this page?").assertIsDisplayed()
        assertFalse("POST /api/settings" in asked())
    }

    /** F74: refused is not sent, so the same number can be tried again. */
    @Test fun aRefusedNumberCanBeSentAgain() {
        http.on("GET /api/settings", """{"ok":true,"autoParkMinutes":60,"autoParkMin":5}""").on("POST /api/settings", """{"ok":false,"error":"busy"}""", 409)
        show { GeneralRoute() }
        wait("Close idle panes after")
        field().performTextReplacement("90")
        field().performImeAction()
        wait("Idle panes: busy")
        field().performImeAction()
        rule.waitUntil(5_000) { asked().count { it == "POST /api/settings" } == 2 }
        rule.onNode(hasSetTextAction() and hasText("90")).assertExists()
    }

    // ─── F22: Android's own page for this app ───

    @Test fun manageOpensThisAppsPage() {
        val phone = PhoneSettings(rule.activity, {}, {})
        shadowOf(rule.activity.application).grantPermissions(Manifest.permission.CAMERA)
        phone.draw()
        phone.sections.flatMap { it.items }.filterIsInstance<SettingItem.Line>().first { it.title == "Camera" }.onAction()
        val i = shadowOf(rule.activity).nextStartedActivity
        assertEquals(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, i.action)
        assertEquals("package:${rule.activity.packageName}", i.dataString)
    }

    // ─── F23, F24: a late answer keeps what came meanwhile ───

    @Test fun kidModesProgressStaysWhenTheRestArrives() {
        http.on("GET /api/voice/kid", """{"ok":true,"on":false,"pinSet":true}""")
            .on("GET /api/voice/kid/progress", """{"ok":true,"range":"month","areas":[],"notes":["Counts to twelve now."]}""")
            .on("GET /api/voice/kid/games", """{"ok":true,"games":[]}""").on("GET /api/voice/kid/friend", """{"ok":true,"text":"Likes whales."}""")
            .on("GET /api/voice/settings", """{"ok":true,"kidVoice":""}""")
        val friend = late.hold("GET /api/voice/kid/friend")
        show(ShellData(capabilities = setOf(KidApi.KID))) { KidPageRoute() }
        // The progress is here first, and the page still waits for what kid Cru remembers.
        rule.waitUntil(5_000) { "GET /api/voice/kid/progress" in asked() }
        rule.waitForIdle()
        friend.complete(Unit)
        wait("What kid Cru remembers")
        rule.waitForIdle()
        assertEquals("the progress went back to loading", 1, count("Counts to twelve now."))
    }

    @Test fun crusStatsArrivingLastKeepTheNotebook() {
        http.on("GET /api/voice/settings", """{"ok":true,"brain":"claude-code","cliIdleMinutes":10}""")
            .on("GET /api/voice/brain-stats", """{"ok":true,"brain":"claude-code","stats":[{"brain":"claude-code","model":"opus","turns":3}]}""")
            .on("GET /api/voice/memory", """{"ok":true,"files":[{"path":"people.md","text":"Ana"}],"entries":4,"meaning":"ready"}""")
        val stats = late.hold("GET /api/voice/brain-stats")
        show(ShellData(capabilities = setOf(VoiceApi.CAPABILITY, VoiceApi.MEMORY))) { CruSettingsRoute() }
        wait("people.md")
        stats.complete(Unit)
        wait("Claude Code, opus")
        assertEquals("the notebook was lost to the late stats", 1, count("people.md"))
    }

    /** The PIN page (F23): the PC is locked while the page still waits for the PIN. */
    @Test fun aPcLockedWhileThePinLoadsStaysLocked() {
        http.on("GET /api/voice/kid", """{"ok":true,"on":false,"pinSet":true}""").on("GET /api/lock", """{"ok":true,"on":false,"pinSet":true}""")
        val pin = late.hold("GET /api/voice/kid")
        show(ShellData(capabilities = setOf(KidApi.KID, KidApi.LOCK))) { PinPageRoute() }
        rule.waitUntil(5_000) { "GET /api/lock" in asked() && http.eventListeners > 0 }
        rule.waitForIdle()
        http.pushEvent("pc-lock", """{"on":true,"mode":"full","pinSet":true}""")
        shadowOf(Looper.getMainLooper()).idle(); rule.waitForIdle()
        pin.complete(Unit)
        wait("PC lock")
        rule.waitForIdle()
        assertEquals("the lock was lost to the late PIN", 1, count("Unlock"))
        assertEquals(1, count("Locked"))
    }

    // ─── F59: one form of words for what did not load ───

    @Test fun widgetsThatDidNotLoadSaySoAndCanBeTriedAgain() {
        http.on("GET /api/widgets", """{"ok":false,"error":"busy"}""", 409)
        show(ShellData(currentProject = "atlas")) { PanelsRoute() }
        wait("Could not load the widgets: busy")
        http.on("GET /api/widgets", """{"ok":true,"widgets":[]}""")
        rule.onNodeWithText("Retry").performClick()
        wait("No widgets yet")
    }

    @Test fun aServerWithoutWidgetsIsNoFault() {
        http.on("GET /api/widgets", """{"ok":false,"error":"Not found"}""", 404)
        show(ShellData(currentProject = "atlas")) { PanelsRoute() }
        wait("This server does not support widgets"); wait("Update the server to use it.")
        assertEquals(0, count("Retry"))
    }

    @Test fun theWorkbenchSaysWhatDidNotLoad() {
        http.eventsEnabled = false
        val wb = WorkbenchController("atlas", WorkbenchStore.memory(), null, CoroutineScope(Dispatchers.Unconfined), Host.None)
        show(ShellData(currentProject = "atlas")) {
            val api = LocalAppServices.current.api
            LaunchedEffect(Unit) { api.events.changes("state").collect { } }
            CompositionLocalProvider(LocalWorkbench provides wb) { WorkbenchRoute() }
        }
        wait("Could not load the workbench: The server cannot be reached.")
        rule.onNodeWithText("Retry").assertExists()
    }

    // ─── F46: an invitation is made once ───

    @Test fun anInvitationIsSentOnceAndTheFormClosesBeforeThePasscode() {
        FakeApi.transport().routes.forEach { (k, v) -> http.on(k, v) }
        http.initialEvents += SseFrame("state", FakeApi.text("state.json"))
        http.on("GET /api/collaborators", """{"ok":true,"collaborators":[],"sandbox":{"ok":true}}""")
            .on("POST /api/collaborators", """{"ok":true,"passcode":"TQ7M-4KX2-PV9D","collaborators":[{"id":"c1","name":"Sam","project":"crundi"}]}""")
        show(ShellData(currentProject = "crundi")) { InfoRoute() }
        wait("Invite someone")
        rule.waitUntil(5_000) { late.inner.eventListeners > 0 }
        rule.onNodeWithText("Invite someone").performScrollTo().performClick()
        rule.onAllNodes(hasSetTextAction()).onFirst().performTextInput("Sam")
        val gate = late.hold("POST /api/collaborators")
        rule.onAllNodesWithText("Create access").onLast().performScrollTo().performClick()
        rule.onAllNodesWithText("Create access").onLast().performClick()
        rule.waitForIdle()
        rule.onNode(hasSetTextAction() and hasText("Sam")).assertExists()
        gate.complete(Unit)
        wait("TQ7M-4KX2-PV9D")
        rule.onAllNodesWithText("Create access").assertCountEquals(0)
        assertEquals(1, asked().count { it == "POST /api/collaborators" })
    }

    // ─── Skills: a late answer about another skill ───

    @Test fun aSkillOpenedLaterIsTheOneShown() = runTest {
        http.on("GET /api/skills/detail") { r -> ApiResponse(200, """{"ok":true,"path":"/skills/${r.query["name"]}","files":[]}""") }
        val c = SkillsController(CrundiClient(late).skills)
        val first = late.hold("GET /api/skills/detail")
        val a = async { c.open(SkillRef("global", "one")) }
        testScheduler.runCurrent()
        late.held.clear()
        c.open(SkillRef("global", "two"))
        assertEquals("/skills/two", c.ui.detail?.valueOrNull?.path)
        first.complete(Unit); a.await()
        assertEquals("/skills/two", c.ui.detail?.valueOrNull?.path)
    }

    // ─── A refresh that failed: what is shown stays, and the page says so ───

    @Test fun aPageThatCouldNotBeReadAgainKeepsWhatItShowsAndSaysWhy() {
        var works = true
        http.on("GET /api/settings") { if (works) ApiResponse(200, """{"ok":true,"autoParkMinutes":60,"autoParkMin":5}""") else ApiResponse(409, """{"ok":false,"error":"busy"}""") }
        lateinit var load: Loader<Int>
        show {
            val api = LocalAppServices.current.api
            load = rememberLoad(what = "the settings") { api.system.settings(); 60 }
            Text(load.value.valueOrNull?.toString() ?: "nothing")
        }
        wait("60")
        works = false
        load.reload()
        rule.waitUntil(5_000) { shadowOf(Looper.getMainLooper()).idle(); ShadowToast.getTextOfLatestToast() != null }
        assertEquals("Could not refresh the settings: busy", ShadowToast.getTextOfLatestToast())
        rule.onNodeWithText("60").assertIsDisplayed()
    }

    @Test fun homepoolSaysThatWhatItShowsIsFromBefore() {
        show { HomepoolScreen(HomepoolState(Load.Ready(HomepoolOverview(networks = listOf(HpNetwork("n1", "home")))), stale = "the server did not answer")) }
        rule.onNodeWithText("Could not refresh the homepool: the server did not answer").assertIsDisplayed()
        rule.onAllNodesWithText("home").onFirst().assertIsDisplayed()
    }

    @Test fun anUnreadListSaysSoAndNeverAnEmptyPrompt() {
        assertTrue(projectPromptOf(Load.Loading, "atlas") is Load.Loading)
        assertTrue(projectPromptOf(Load.Failed("busy"), "atlas") is Load.Failed)
        assertNull(projectPromptOf(Load.Ready(emptyList()), "atlas").valueOrNull)
    }
}
