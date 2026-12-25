package mv.obitech.crundi.ui

import android.content.Context
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.api.FixtureText
import mv.obitech.crundi.api.LiveShellSource
import mv.obitech.crundi.api.model.ServerState
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.operations.SettingsKnow
import mv.obitech.crundi.ui.operations.SettingsPage
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellData
import mv.obitech.crundi.ui.shell.ShellScaffold
import mv.obitech.crundi.ui.shell.ShellTabs
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.WbCell
import mv.obitech.crundi.ui.workbench.WorkbenchController
import mv.obitech.crundi.ui.workbench.WorkbenchStore
import mv.obitech.crundi.ui.shell.Host
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * F52: Android offers a collaborator what the web does (COLLAB_HIDDEN_TABS, COLLAB_HIDDEN_WB, applyRoleToUi), and the
 * owner exactly what they had. One test per point of the round.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w1280dp-h800dp")
class CollabOffersTest {
    @get:Rule val compose = createComposeRule()

    /** 1. The tabs (rail, tabs, More and the jump all read shown()), and Settings with this phone's own pages. */
    @Test fun theirTabsAndSettings() {
        val theirs = listOf("workbench", "git", "files", "kanban", "mindmap", "media", "services", "browsers", "settings")
        assertEquals(theirs, ShellTabs.shown(true, collaborator = true).map { it.key })
        assertEquals(theirs - setOf("workbench", "git", "kanban"), ShellTabs.more(true, collaborator = true).map { it.key })
        // The owner: every tab, as before.
        assertEquals(ShellTabs.all, ShellTabs.shown(true))
        assertEquals(listOf(SettingsPage.Sessions, SettingsPage.Device), SettingsKnow(collaborator = true).pages)
        assertTrue(SettingsKnow().pages.size > 10)
        // Settings' update dot is the owner's.
        val badged = FakeServices.shellData.copy(tabBadges = mapOf("settings" to -1))
        val settings = ShellTabs.all.first { it.key == "settings" }
        assertEquals(-1, ShellTabs.mark(settings, badged))
        assertEquals(0, ShellTabs.mark(settings, badged.copy(collaborator = true)))
    }

    /** 2. The three add menus (all read PaneKind.addable), and a Factory or Notes panel kept from before goes. */
    @Test fun theirWorkbench() {
        assertEquals(PaneKind.addable - setOf(PaneKind.Factory, PaneKind.Notes), PaneKind.addable(true))
        assertTrue(PaneKind.Panel in PaneKind.addable(true))
        assertEquals(PaneKind.addable, PaneKind.addable(false))
        val store = WorkbenchStore.memory()
        val kept = listOf(WbCell("f", PaneKind.Factory), WbCell("n", PaneKind.Notes), WbCell("g", PaneKind.Git))
        store.setCells("crundi", kept)
        val owner = WorkbenchController("crundi", store, null, CoroutineScope(Dispatchers.Unconfined), Host.None).apply { sync(ServerState()) }
        assertEquals(kept, owner.cells)
        assertFalse(owner.ui().collaborator)
        val wb = WorkbenchController("crundi", store, null, CoroutineScope(Dispatchers.Unconfined), Host.None).apply { sync(ServerState(role = "collaborator")) }
        assertEquals(listOf("g"), wb.cells.map { it.id })
        assertTrue(wb.ui().collaborator)
        wb.add(PaneKind.Factory)
        assertEquals(listOf("g"), wb.cells.map { it.id })
    }

    /** 3. The mark is the logo alone for them, and Approvals are not shown; the owner's mark opens Cru. */
    @Test fun theirMarkAndApprovals() {
        val owner = FakeServices.shellData.copy(approvals = 2, capabilities = FakeServices.shellData.capabilities + mv.obitech.crundi.api.VoiceApi.CAPABILITY)
        assertTrue(owner.cruOffered)
        assertFalse(owner.copy(collaborator = true).cruOffered)
        assertFalse("before it is known who is signed in", owner.copy(roleKnown = false).cruOffered)
        val data = owner.copy(collaborator = true)
        compose.setContent {
            CompositionLocalProvider(LocalAppServices provides FakeServices.default(data)) {
                ShellScaffold(data, Area.Workbench, true, ShellCallbacks(onVoice = if (data.cruOffered) ({}) else null)) { Text("content") }
            }
        }
        compose.onNodeWithContentDescription("Crundi").assertExists()
        compose.onNodeWithContentDescription("Things waiting on you").assertDoesNotExist()
        compose.onNodeWithContentDescription("Add project").assertDoesNotExist()
        // The inbox is the owner's too.
        assertTrue(owner.copy(capabilities = setOf("inbox")).hasInbox)
        assertFalse(data.copy(capabilities = setOf("inbox")).hasInbox)
    }

    /** 2. A new terminal pane: only Chat, as the server refuses them the rest. */
    @Test fun theirLauncherIsAChat() {
        compose.setContent { mv.obitech.crundi.ui.workbench.TerminalLauncher({}, startsIn = null, collaborator = true) }
        compose.onNodeWithText("Chat").assertExists()
        compose.onNodeWithText("Terminal").assertDoesNotExist()
        compose.onNodeWithText("Empty shell").assertDoesNotExist()
    }

    @Test fun theOwnersMarkAndApprovals() {
        val data = FakeServices.shellData.copy(approvals = 2, capabilities = FakeServices.shellData.capabilities + mv.obitech.crundi.api.VoiceApi.CAPABILITY)
        compose.setContent {
            CompositionLocalProvider(LocalAppServices provides FakeServices.default(data)) {
                ShellScaffold(data, Area.Workbench, true, ShellCallbacks(onVoice = if (data.cruOffered) ({}) else null)) { Text("content") }
            }
        }
        compose.onNodeWithContentDescription("Crundi").assertDoesNotExist()
        assertTrue(compose.onAllNodesWithContentDescription("Things waiting on you").fetchSemanticsNodes().isNotEmpty())
        assertTrue(compose.onAllNodesWithContentDescription("Add project").fetchSemanticsNodes().isNotEmpty())
    }

    /** 4. On a tab that goes away they land on the Workbench; an owner's page of Settings, their Settings list. */
    @Test fun whereTheyLand() {
        assertEquals(Area.Workbench, ShellTabs.collabLanding(true, "secrets"))
        assertEquals(Area.Workbench, ShellTabs.collabLanding(true, "settings/homepool"))
        assertEquals(Area.Settings, ShellTabs.collabLanding(true, "settings/server"))
        assertNull(ShellTabs.collabLanding(true, "settings/sessions"))
        assertNull(ShellTabs.collabLanding(true, "kanban"))
        assertNull("the owner stays", ShellTabs.collabLanding(false, "secrets"))
    }

    /** 4. While it is not known who is signed in: who was here last, or (never seen) only what both have. */
    @Test fun beforeTheRoleIsKnown() = runBlocking {
        val prefs = ApplicationProvider.getApplicationContext<Context>().getSharedPreferences("collab-offers", Context.MODE_PRIVATE)
        prefs.edit().clear().commit()
        val t = FakeApi.transport()
        val first = LiveShellSource(CrundiClient(t), "dev.faruhaan.com", "faruhaan", prefs, "project.x")
        assertFalse(first.state.value.roleKnown)
        assertTrue("never seen: only what both have", first.state.value.confined)
        val job = launch { first.state.collect {} }
        val theirs = kotlinx.serialization.json.JsonObject(mv.obitech.crundi.api.CrundiJson.parseToJsonElement(FixtureText.state).let { it as kotlinx.serialization.json.JsonObject } + ("role" to kotlinx.serialization.json.JsonPrimitive("collaborator"))).toString()
        val seen = withTimeout(20_000) {
            var got: ShellData? = null
            while (got == null) { t.pushEvent("state", theirs); got = withTimeoutOrNull(300) { first.state.first { it.collaborator } } }
            got
        }
        assertTrue(seen.collaborator && seen.roleKnown && seen.confined)
        job.cancel()
        // The next start: a collaborator from the first frame, so nothing of the owner's is drawn and then taken away.
        val next = LiveShellSource(CrundiClient(FakeApi.transport()), "dev.faruhaan.com", "faruhaan", prefs, "project.x")
        assertTrue(next.state.value.roleKnown && next.state.value.collaborator)
        assertTrue(next.signedInCollaborator())
        // An owner remembered: what they always had, from the first frame.
        prefs.edit().putBoolean("project.x.collab", false).commit()
        val owner = LiveShellSource(CrundiClient(FakeApi.transport()), "dev.faruhaan.com", "faruhaan", prefs, "project.x")
        assertTrue(owner.state.value.roleKnown && !owner.state.value.confined)
    }

    /** 5. The owner: every tab, every panel, the mark opens Cru, Approvals and every page of Settings (as above). */
    @Test fun theOwnerAsBefore() {
        val d = ShellData()
        assertTrue(d.roleKnown && !d.confined)
        assertEquals(ShellTabs.all.filter { it.global }, ShellTabs.shown(false, d.confined))
        assertEquals(SettingsKnow().pages, SettingsKnow(collaborator = d.collaborator).pages)
    }
}
