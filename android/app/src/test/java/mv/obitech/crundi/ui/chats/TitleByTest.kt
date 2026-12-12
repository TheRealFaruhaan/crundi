package mv.obitech.crundi.ui.chats

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.model.AutoTitle
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.ServerState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Who named a chat or a terminal (TitleBy.kt, server capability "title-by"):
 * what the server's lists say, the mark, when "Let Claude name it" is
 * offered, and what a rename and that option send.
 */
class TitleByTest {
    private fun pane(by: String?, kind: String = "ui", shell: Boolean = false) =
        CrundiJson.decodeFromString<Pane>("""{"id":"c1","project":"demo","kind":"$kind","title":"My release notes"${if (by != null) ""","titleBy":"$by"""" else ""}${if (shell) ""","shellOnly":true""" else ""}}""")

    @Test fun thePaneSaysWhoNamedIt() {
        assertEquals("person", pane("person").titleBy)
        assertEquals("auto", pane("auto").titleBy)
        assertEquals("unknown", pane("unknown").titleBy)
        // An older server says nothing: nobody's, so no mark and no offer.
        assertEquals("", pane(null).titleBy)
        // In the state push too, for a chat, a terminal and a parked pane; fields this app does not know are passed over.
        val st = CrundiJson.decodeFromString<ServerState>(
            """{"terminals":[
                {"id":"c1","kind":"ui","title":"Mine","titleBy":"person","longTitle":"","someNewField":1},
                {"id":"t1","kind":"terminal","title":"Deploy box","titleBy":"unknown","shellOnly":false},
                {"id":"p1","kind":"parked","paneKind":"ui","title":"Asleep","titleBy":"person"},
                {"id":"a1","kind":"ui","title":"Release notes","titleBy":"auto","longTitle":"Write the release notes"}
            ]}""",
        )
        assertEquals(listOf("person", "unknown", "person", "auto"), st.terminals.map { it.titleBy })
        assertEquals("a typed title has no long form: what they typed is the label", "Mine", st.terminals[0].label)
        assertEquals("Write the release notes", st.terminals[3].label)
    }

    @Test fun theMarkIsForATitleThePersonTyped() {
        assertTrue(TitleBy.marked(pane("person")))
        assertFalse("held, but nobody knows who typed it: no mark", TitleBy.marked(pane("unknown")))
        assertFalse(TitleBy.marked(pane("auto")))
        assertFalse(TitleBy.marked(pane("")))
        assertFalse("an older server", TitleBy.marked(pane(null)))
        assertFalse(TitleBy.marked(null))
        assertTrue(TitleBy.held(pane("person")) && TitleBy.held(pane("unknown")))
        assertFalse(TitleBy.held(pane("auto")) || TitleBy.held(pane("")) || TitleBy.held(null))
    }

    @Test fun letClaudeNameItIsOfferedForATitleThatIsHeld() {
        assertTrue(TitleBy.offered(pane("person")))
        assertTrue("an old save's title can be given back too", TitleBy.offered(pane("unknown")))
        assertFalse("Claude's own title: nothing to give back", TitleBy.offered(pane("auto")))
        assertFalse(TitleBy.offered(pane("")))
        assertFalse("an older server: the option is not shown", TitleBy.offered(pane(null)))
        assertTrue(TitleBy.offered(pane("person", kind = "terminal")))
        assertFalse("a plain shell has no Claude to name it", TitleBy.offered(pane("person", kind = "terminal", shell = true)))
        assertFalse("asleep: there is no Claude running to name it", TitleBy.offered(pane("person", kind = "parked")))
        val collab = CrundiJson.decodeFromString<Pane>("""{"id":"c2","kind":"ui","title":"Their name","titleBy":"person","collaborator":{"id":"k1","name":"Sam"}}""")
        assertTrue("their title is theirs, and marked", TitleBy.marked(collab))
        assertFalse("a collaborator's chat is not named by Claude: nothing to give back to", TitleBy.offered(collab))
        assertFalse(TitleBy.offered(null))
    }

    @Test fun aRenameIsSentOnlyWhenTheTitleChanged() {
        assertEquals("My notes", TitleBy.toSend("Release notes", "  My notes  "))
        // Pressing Rename without changing anything is not a rename: Claude's title stays Claude's.
        assertNull(TitleBy.toSend("Release notes", "Release notes"))
        assertNull(TitleBy.toSend("Release notes", " Release notes "))
        assertNull(TitleBy.toSend("Release notes", "   "))
        assertNull(TitleBy.toSend("Release notes", ""))
        assertEquals(80, TitleBy.toSend("x", "y".repeat(120))!!.length)
    }

    @Test fun whatThePersonIsToldAfterwards() {
        assertEquals("Claude named it: Write the release notes for version two", TitleBy.words(AutoTitle(at = "now", title = "Release notes", long = "Write the release notes for version two"), chat = true))
        assertEquals("Claude named it: Release notes", TitleBy.words(AutoTitle(at = "now", title = "Release notes"), chat = true))
        assertEquals("Claude will name it when its next turn ends", TitleBy.words(AutoTitle(at = "next-turn", title = "Mine"), chat = true))
        assertEquals("Claude will name it when Claude Code next shows a title", TitleBy.words(AutoTitle(at = "next-turn", title = "Mine"), chat = false))
        // An answer this app does not know the "when" of is read as "later", never as a new name.
        assertEquals("Claude will name it when its next turn ends", TitleBy.words(AutoTitle(), chat = true))
    }

    @Test fun whatIsSentToTheServer() = runBlocking {
        val t = FakeTransport()
            .on("POST /api/ui-sessions/c1/rename", """{"ok":true,"title":"My notes","titleBy":"person"}""")
            .on("POST /api/ui-sessions/c1/auto-title", """{"ok":true,"when":"now","title":"Release notes","long":"Write the release notes","titleBy":"auto","later":true}""")
            .on("POST /api/terminals/t1/rename", """{"ok":true,"title":"Deploy box","titleBy":"person"}""")
            .on("POST /api/terminals/t1/auto-title", """{"ok":true,"when":"next-turn","title":"Deploy box","titleBy":"auto"}""")
        val api = CrundiClient(t)
        // A rename is the person's: the title and nothing that would mark it as automatic.
        assertEquals("My notes", api.chats.rename("c1", "My notes"))
        val sent = t.requests.last().json!!.jsonObject
        assertEquals(setOf("title"), sent.keys)
        assertEquals("Deploy box", api.terminals.rename("t1", "Deploy box"))
        assertEquals(setOf("title"), t.requests.last().json!!.jsonObject.keys)
        // "Let Claude name it": its own route (an older server has none, and answers 404: nothing is renamed by mistake).
        val a = api.chats.autoTitle("c1")
        assertEquals("/api/ui-sessions/c1/auto-title", t.requests.last().path)
        assertEquals(AutoTitle(at = "now", title = "Release notes", long = "Write the release notes", titleBy = "auto"), a)
        val b = api.terminals.autoTitle("t1")
        assertEquals("/api/terminals/t1/auto-title", t.requests.last().path)
        assertEquals("next-turn", b.at)
        // An older server: the route is not there. Said as such, never a crash.
        try {
            CrundiClient(FakeTransport()).chats.autoTitle("c1")
            org.junit.Assert.fail("an older server")
        } catch (e: mv.obitech.crundi.api.ApiException) {
            assertEquals(mv.obitech.crundi.ui.components.ErrorWords.NOT_SUPPORTED, mv.obitech.crundi.ui.components.errorOrUnsupported(e))
        }
        assertEquals("title-by", TitleBy.CAPABILITY)
    }
}
