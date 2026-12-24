package mv.obitech.crundi.ui.planning

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.model.NoteBlock
import mv.obitech.crundi.api.model.NotePage
import mv.obitech.crundi.api.model.NoteSave
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** F29, F30, F45 (UAT 7c, A8 and A9): a page's saves, one at a time, and a newer version only over nothing unsaved. */
class NoteSaverTest {
    private fun page(v: Int, title: String = "Plan") = NotePage("p1", title, listOf(NoteBlock(id = "b1", type = "p", text = "hello")), version = v)

    /** A server that keeps versions as the real one: a save on an old version is a conflict. */
    private class Server(var version: Int) {
        val saves = mutableListOf<Int>()
        val copies = mutableListOf<String>()
        var hold: CompletableDeferred<Unit>? = null
        var refuse: ApiException? = null
        suspend fun save(base: Int): NoteSave {
            saves += base
            hold?.await()
            refuse?.let { throw it }
            if (base != version) return NoteSave(version, conflict = NotePage("p1", "Theirs", version = version))
            version++
            return NoteSave(version)
        }
    }

    @Test fun leavingDuringAnAutosaveWaitsForItAndMakesNoCopy() = runTest {
        val server = Server(3)
        val saver = NoteSaver({ _, _, v -> server.save(v) }, { t, _ -> server.copies += t })
        val ed = NoteEditor(page(3))
        ed.touched()
        server.hold = CompletableDeferred()
        val autosave = launch { saver.save(ed) }
        runCurrent()
        // Leaving while it is on its way: a second save is asked for, with more typed meanwhile.
        ed.touched()
        val leaving = async { saver.save(ed) }
        runCurrent()
        assertEquals("the second waits for the first", listOf(3), server.saves)
        server.hold!!.complete(Unit)
        autosave.join()
        assertNull(leaving.await())
        assertEquals("the second goes on the version the first brought back", listOf(3, 4), server.saves)
        assertTrue("no '(your copy)' page", server.copies.isEmpty())
        assertFalse(ed.dirty)
        assertEquals(5, ed.version)
    }

    @Test fun aSecondSaveWithNothingLeftSendsNothing() = runTest {
        val server = Server(1)
        val saver = NoteSaver({ _, _, v -> server.save(v) }, { t, _ -> server.copies += t })
        val ed = NoteEditor(page(1))
        ed.touched()
        server.hold = CompletableDeferred()
        val first = launch { saver.save(ed) }
        runCurrent()
        val second = async { saver.save(ed) }
        runCurrent()
        server.hold!!.complete(Unit)
        first.join(); second.await()
        assertEquals(listOf(1), server.saves)
    }

    @Test fun wordsTypedWhileANewerVersionIsFetchedStay() = runTest {
        val saver = NoteSaver({ _, _, _ -> error("no save") }, { _, _ -> })
        val ed = NoteEditor(page(2))
        val fetched = CompletableDeferred<NotePage>()
        val taking = async { saver.takeNewer(ed, 3) { fetched.await() } }
        runCurrent()
        ed.title = "Mine"; ed.touched()
        fetched.complete(page(3, "Theirs"))
        assertFalse("not taken over unsaved words", taking.await())
        assertEquals("Mine", ed.title)
        assertEquals(2, ed.version)
    }

    @Test fun aNewerVersionIsTakenOverNothingUnsaved() = runTest {
        val saver = NoteSaver({ _, _, _ -> error("no save") }, { _, _ -> })
        val ed = NoteEditor(page(2))
        assertTrue(saver.takeNewer(ed, 3) { page(3, "Theirs") })
        assertEquals("Theirs", ed.title)
        assertEquals(3, ed.version)
    }

    @Test fun aRefusedSaveKeepsTheWordsAndSaysWhy() = runTest {
        val server = Server(1).apply { refuse = ApiException(403, "Not allowed") }
        val saver = NoteSaver({ _, _, v -> server.save(v) }, { _, _ -> })
        val ed = NoteEditor(page(1))
        ed.title = "Kept"; ed.touched()
        val thrown = runCatching { saver.save(ed) }.exceptionOrNull()
        assertTrue(thrown is ApiException)
        assertEquals(SaveStatus.Failed, ed.status)
        assertEquals("Kept", ed.title)
        assertTrue(ed.dirty)
        assertTrue(ed.error.orEmpty().isNotEmpty())
        // Retry sends them again.
        server.refuse = null
        saver.save(ed)
        assertFalse(ed.dirty)
        assertEquals(SaveStatus.Saved, ed.status)
    }

    /** The page deleted for good elsewhere: no save lands there any more, so the words become a page of their own, once. */
    @Test fun wordsOfAPageDeletedForGoodAreSavedAsAPageOfTheirOwn() = runTest {
        val made = mutableListOf<String>()
        val saver = NoteSaver(
            { _, _, v -> if (made.isEmpty()) throw ApiException(404, "Page not found") else NoteSave(v + 1) }, { _, _ -> error("no copy") },
            { t, b -> made += t; NotePage("p2", t, b, version = 1) },
        )
        val ed = NoteEditor(page(3))
        ed.touched()
        assertEquals("This page was deleted elsewhere. What you wrote is a page again: “Plan”.", saver.save(ed))
        assertEquals("p2", saver.moved)
        assertEquals("p2", ed.id); assertEquals(1, ed.version)
        assertFalse("nothing is left unsaved", ed.dirty)
        // What is typed next goes to the new page.
        ed.touched()
        assertNull(saver.save(ed))
        assertEquals(listOf("Plan"), made)
        assertEquals(2, ed.version)
    }
}
