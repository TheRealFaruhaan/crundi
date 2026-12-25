package mv.obitech.crundi.ui.planning

import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.model.NoteBlock
import mv.obitech.crundi.api.model.NotePage
import mv.obitech.crundi.api.model.NoteSave
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * F70: words a page could not save outlive the page (docs/design-system.md, Notes, Saving: nothing is lost). Left
 * offline they are tried every 4 s; left refused they wait, said once; the page has them when it opens again; and a
 * newer version on the server is never written over. The line is the route's own (NoteLines), and its saver the one
 * the open page saves with (F29, F30, F75).
 */
class NoteLineTest {
    private fun page(v: Int) = NotePage("p1", "Plan", listOf(NoteBlock(id = "b1", type = "p", text = "hello")), version = v)

    private class Server(var version: Int) {
        var offline = false
        var refuse: String? = null
        val saves = mutableListOf<Int>()
        val copies = mutableListOf<String>()
        suspend fun save(base: Int): NoteSave {
            if (offline) throw ApiException(0, "Could not reach the server")
            saves += base
            refuse?.let { throw ApiException(400, it) }
            if (base != version) return NoteSave(version, conflict = NotePage("p1", "Theirs", version = version))
            version++
            return NoteSave(version)
        }
    }

    private lateinit var server: Server
    private lateinit var line: NoteLine
    private val said = mutableListOf<String>()

    @Before fun setUp() {
        NoteLines.clear()
        server = Server(3)
        line = NoteLines.of("crundi", "p1")
        line.bind({ _, _, v -> server.save(v) }, { t, _ -> server.copies += t })
    }

    private fun typed(): NoteEditor = NoteEditor(page(3)).also { line.join(it); it.title = "Plan B"; it.touched() }

    @Test fun leftOfflineTheWordsAreKeptAndThePageHasThemAgain() = runTest {
        server.offline = true
        val ed = typed()
        line.leave(ed, this, { said += it })
        runCurrent()
        assertEquals(SaveStatus.Offline, ed.status)
        // Opened again: the same words, still to be saved, not the server's page.
        val back = line.opened()
        assertSame(ed, back)
        assertEquals("Plan B", back!!.title)
        assertTrue(back.dirty)
        line.join(back)
        // The page tries them itself now: the closed visit's tries stop.
        advanceTimeBy(4_001)
        runCurrent()
        assertTrue(said.isEmpty())
        assertTrue(server.saves.isEmpty())
    }

    @Test fun leftRefusedTheWordsAreKeptSaidOnceAndThePageHasThemAgain() = runTest {
        server.refuse = "Too long"
        val ed = typed()
        line.leave(ed, this, { said += it })
        runCurrent()
        advanceTimeBy(60_000)
        assertEquals("tried once, not again and again", listOf(3), server.saves)
        assertEquals(1, said.size)
        assertTrue(said[0], said[0].startsWith("Could not save “Plan B”: ") && said[0].endsWith("What you wrote is kept: open the page to try again"))
        val back = line.opened()
        assertSame(ed, back)
        assertEquals(SaveStatus.Failed, back!!.status)
        // Opened again, the page tries them; accepted now, they are saved and the line keeps nothing.
        line.join(back)
        server.refuse = null
        assertNull(line.saver.save(back))
        assertFalse(back.dirty)
        assertEquals(listOf(3, 3), server.saves)
        line.leave(back, this, { said += it })
        assertNull(line.opened())
    }

    @Test fun leftOfflineTheyAreSavedLaterAndThePageIsReadAgain() = runTest {
        server.offline = true
        val ed = typed()
        line.leave(ed, this, { said += it })
        runCurrent()
        assertSame(ed, line.kept)
        server.offline = false
        advanceTimeBy(4_001)
        runCurrent()
        assertEquals(listOf(3), server.saves)
        assertFalse(ed.dirty)
        assertEquals(4, ed.version)
        assertNull("nothing kept: the page is read from the server", line.opened())
        assertTrue(said.isEmpty())
    }

    @Test fun aNewerVersionOnTheServerIsNeverWrittenOver() = runTest {
        server.offline = true
        val ed = typed()
        line.leave(ed, this, { said += it })
        runCurrent()
        // Someone else saves the page meanwhile.
        server.version = 5
        server.offline = false
        advanceTimeBy(4_001)
        runCurrent()
        assertEquals("theirs stays the newest", 5, server.version)
        assertEquals(listOf("Plan B (your copy)"), server.copies)
        assertEquals(1, said.size)
        assertTrue(said[0], said[0].contains("Your version was saved as “Plan B (your copy)”"))
        assertNull(line.opened())
    }

    /** Words kept for a page deleted for good since: nobody can open it, so the notes read next make them a page again. */
    @Test fun wordsOfAPageThatIsGoneBecomeAPageWhenTheNotesAreRead() = runTest {
        val made = mutableListOf<String>()
        var full = true
        line.bind({ _, _, _ -> throw ApiException(404, "Page not found") }, { _, _ -> error("no copy") }, { t, b ->
            if (full) throw ApiException(500, "The disk is full")
            made += t; NotePage("p2", t, b, version = 1)
        })
        val ed = typed()
        line.leave(ed, this, { said += it })
        runCurrent()
        assertTrue(said.single(), said.single().contains("it was deleted elsewhere") && said.single().endsWith("it is tried again when the notes are read next"))
        full = false
        NoteLines.rescue("crundi", setOf("p1"), this) { said += it }
        runCurrent()
        assertTrue("still in the list: it waits for its page", made.isEmpty())
        NoteLines.rescue("crundi", setOf("p9"), this) { said += it }
        runCurrent()
        assertEquals(listOf("Plan B"), made)
        assertEquals("This page was deleted elsewhere. What you wrote is a page again: “Plan B”.", said.last())
        assertNull(line.kept)
    }
}
