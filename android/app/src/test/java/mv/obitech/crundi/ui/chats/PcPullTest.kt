package mv.obitech.crundi.ui.chats

import mv.obitech.crundi.api.model.PcPullRun
import mv.obitech.crundi.api.model.PullCommits
import mv.obitech.crundi.api.model.PullDestination
import mv.obitech.crundi.api.model.PullMore
import mv.obitech.crundi.api.model.PullPreview
import mv.obitech.crundi.api.model.PullResult
import mv.obitech.crundi.api.model.PullRow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * "Bring changes back" (PcPull.kt): the ticks and their totals, what Start
 * sends, and the sheet's states, from the look first to how it ended,
 * through a dropped request, a late answer and a server that restarted.
 */
class PcPullTest {
    private val branch = PullDestination(kind = "branch", branch = "pc/studio-pc/d11dcb57", path = "/srv/wt/d11dcb57", project = "demo")
    private val rows = listOf(
        PullRow("RELEASE.md", 16, "added"),
        PullRow("installers/setup-1.4.0.deb", 104857600, "added", large = true),
        PullRow("src/app.js", 72, "changed"),
        PullRow("old.txt", 0, "removed"),
        PullRow("web/node_modules/", 140, "added", dir = true, files = 7, cache = true, ticked = false),
        PullRow("docs/", 340, "added", dir = true, files = 34),
    )
    private val preview = PullPreview(pc = "Studio PC", source = "git", commits = PullCommits(1, 329), rows = rows, destination = branch)
    private fun shown(pv: PullPreview = preview) = PcPulls.previewed(PcPullUi(pc = "Studio PC"), pv)
    private fun PcPullUi.preview() = screen as PullScreen.Preview
    private fun run(state: String, id: String = "u1", received: Long = 0, total: Long = 0, files: Int = -1, canCancel: Boolean = state == "running", result: PullResult? = null) =
        PcPullRun(id = id, chat = "c1", pc = "Studio PC", state = state, receivedBytes = received, totalBytes = total, files = files, canCancel = canCancel, result = result)
    private val done = PullResult(ok = true, text = "Brought back 1 commit, 3 files, 3.9 MB, to branch pc/studio-pc/d11dcb57.", leftText = "Left on Studio PC: 8 files, 100 MB.", destination = branch)

    @Test fun words() {
        assertEquals("0 B", PcPulls.size(0))
        assertEquals("140 B", PcPulls.size(140))
        assertEquals("512 KB", PcPulls.size(524288))
        assertEquals("4.9 KB", PcPulls.size(5000))
        assertEquals("3.0 MB", PcPulls.size(3145728))
        assertEquals("100 MB", PcPulls.size(104857600))
        assertEquals("1.5 GB", PcPulls.size(1610612736))
        assertEquals("1 file", PcPulls.files(1))
        assertEquals("1,204 files", PcPulls.files(1204))
        assertEquals("1 commit", PcPulls.commits(PullCommits(1)))
        assertEquals("3 commits", PcPulls.commits(PullCommits(3)))
        assertEquals("Bring changes back from Studio PC", PcPulls.title("Studio PC"))
        assertEquals("Bring changes back", PcPulls.title(""))
        assertEquals("To branch pc/studio-pc/d11dcb57 on the server.", PcPulls.whereText(branch))
        assertEquals("To .crundi/pc-changes/c1/ beside the project (it has no git).", PcPulls.whereText(PullDestination(kind = "folder", rel = ".crundi/pc-changes/c1/", path = "/p/.crundi/pc-changes/c1")))
        assertEquals("", PcPulls.whereText(null))
        assertEquals("new", PcPulls.rowNote(rows[0], "Studio PC"))
        assertEquals("", PcPulls.rowNote(rows[2], "Studio PC"))
        assertEquals("removed on Studio PC", PcPulls.rowNote(rows[3], "Studio PC"))
        assertEquals("7 files", PcPulls.rowNote(rows[4], "Studio PC"))
    }

    @Test fun theTicksStartAsTheServerRemembersThem() {
        val p = shown().preview()
        assertTrue("a large file is ticked", PcPulls.ticked(p, rows[1]))
        assertFalse("a cache starts unticked", PcPulls.ticked(p, rows[4]))
        // Left behind last time: the server sends it unticked.
        val again = shown(preview.copy(rows = rows.map { if (it.path == "installers/setup-1.4.0.deb") it.copy(ticked = false) else it })).preview()
        assertFalse(PcPulls.ticked(again, again.preview.rows[1]))
    }

    @Test fun theTotalOfWhatIsTicked() {
        var ui = shown()
        var t = PcPulls.totals(ui.preview())
        // Everything but the cache: 3 files, the removal, the folder of 34.
        assertEquals(38, t.bringFiles)
        assertEquals(16L + 104857600 + 72 + 340, t.bringBytes)
        assertEquals(7, t.stayFiles)
        assertEquals(140L, t.stayBytes)
        assertEquals("1 commit, 38 files, 100 MB", t.bring)
        assertEquals("7 files, 140 B", t.stay)
        assertTrue(t.any)

        ui = PcPulls.tick(ui, "installers/setup-1.4.0.deb", false)
        t = PcPulls.totals(ui.preview())
        assertEquals("1 commit, 37 files, 757 B", t.bring)
        assertEquals("8 files, 100 MB", t.stay)

        // Only a removal left behind: files, and no size to speak of.
        val small = shown(PullPreview(pc = "Studio PC", rows = listOf(PullRow("notes.txt", 26, "changed"), PullRow("old.txt", 0, "removed"))))
        val st = PcPulls.totals(PcPulls.tick(small, "old.txt", false).preview())
        assertEquals("1 file, 26 B", st.bring)
        assertEquals("1 file", st.stay)

        // What did not fit the list always comes.
        val long = shown(PullPreview(pc = "Studio PC", rows = listOf(PullRow("a.txt", 10, "added", ticked = false)), more = PullMore(1200, 5000)))
        val lt = PcPulls.totals(long.preview())
        assertEquals(1200, lt.bringFiles)
        assertEquals("1,200 files, 4.9 KB", lt.bring)
        assertEquals(1, lt.stayFiles)

        // Everything unticked and no commits: nothing would come, Bring back is off.
        var none = shown(PullPreview(pc = "Studio PC", rows = listOf(PullRow("a.txt", 10, "added"), PullRow("node_modules/", 5, dir = true, files = 2, cache = true, ticked = false))))
        assertTrue(PcPulls.totals(none.preview()).any)
        none = PcPulls.tick(none, "a.txt", false)
        assertFalse(PcPulls.totals(none.preview()).any)
        // Commits always come, whatever is unticked.
        val onlyCommits = PcPulls.tick(shown(PullPreview(commits = PullCommits(2, null), rows = listOf(PullRow("a.txt", 10)))), "a.txt", false)
        assertTrue(PcPulls.totals(onlyCommits.preview()).any)
    }

    @Test fun whatStartSends_filesAndFolders() {
        var ui = shown()
        // Nothing touched: nothing is left by name (the cache stays by not being taken).
        assertEquals(emptyList<String>() to emptyList<String>(), PcPulls.choice(ui.preview()))
        // A file unticked, a folder row unticked, the cache folder ticked.
        ui = PcPulls.tick(ui, "installers/setup-1.4.0.deb", false)
        ui = PcPulls.tick(ui, "docs/", false)
        ui = PcPulls.tick(ui, "web/node_modules/", true)
        ui = PcPulls.tick(ui, "old.txt", false)
        val (leave, take) = PcPulls.choice(ui.preview())
        assertEquals(listOf("installers/setup-1.4.0.deb", "old.txt", "docs/"), leave)
        assertEquals("a folder is its path with the slash: everything under it", listOf("web/node_modules/"), take)
        // Ticked again: back to coming; the cache unticked again: back to staying.
        ui = PcPulls.tick(PcPulls.tick(ui, "docs/", true), "web/node_modules/", false)
        assertEquals(listOf("installers/setup-1.4.0.deb", "old.txt") to emptyList<String>(), PcPulls.choice(ui.preview()))
        // A cache folder never goes into "leave", an ordinary row never into "take".
        assertTrue(PcPulls.choice(ui.preview()).first.none { it.endsWith("node_modules/") })
        // A tick on another screen changes nothing.
        val going = PcPulls.starting(ui)
        assertSame(going, PcPulls.tick(going, "docs/", true))
    }

    @Test fun whatThePreviewTurnsInto() {
        assertTrue(shown().screen is PullScreen.Preview)
        assertEquals(PullScreen.Nothing, shown(PullPreview(pc = "Studio PC", nothing = true)).screen)
        assertEquals("an empty answer is nothing to bring back too", PullScreen.Nothing, shown(PullPreview()).screen)
        assertTrue("commits alone are something", shown(PullPreview(commits = PullCommits(1))).screen is PullScreen.Preview)
        // An older worker: the server's reason, or the same in the app's words.
        val old = PcPulls.previewed(PcPullUi(pc = "Old Laptop"), PullPreview(supported = false, pc = "Old Laptop", reason = "The PC app on Old Laptop needs an update to show what would come back and let you choose. You can still bring everything back.", destination = branch)).screen as PullScreen.OldWorker
        assertTrue(old.reason.startsWith("The PC app on Old Laptop needs an update"))
        assertEquals(branch, old.destination)
        val bare = PcPulls.previewed(PcPullUi(pc = "Old Laptop"), PullPreview(supported = false)).screen as PullScreen.OldWorker
        assertTrue(bare.reason.contains("Old Laptop") && bare.reason.contains("bring everything back"))
        // The server names the PC; the sheet's title follows.
        assertEquals("Studio PC", PcPulls.previewed(PcPullUi(), preview).pc)
    }

    @Test fun fromTheLookToTheResult() {
        var ui = PcPulls.opened(PcPullUi(pc = "Studio PC"), run("idle", id = ""))
        assertEquals(PullScreen.Asking, ui.screen)
        ui = PcPulls.previewed(ui, preview)
        // Pressed: the bar at once, before any answer.
        ui = PcPulls.starting(ui)
        var g = ui.screen as PullScreen.Going
        assertTrue(g.starting)
        assertEquals("Starting…", PcPulls.progressLine(g))
        assertFalse("nothing to cancel yet", PcPulls.canCancel(g))
        // Start answered with the run.
        ui = PcPulls.heard(ui, run("running", total = 0))
        g = ui.screen as PullScreen.Going
        assertFalse(g.starting)
        assertTrue(PcPulls.canCancel(g))
        // Events as it arrives.
        ui = PcPulls.event(ui, run("running", received = 524288, total = 4054726, files = 3))
        g = ui.screen as PullScreen.Going
        assertEquals("512 KB of 3.9 MB", PcPulls.progressLine(g))
        assertEquals(524288f / 4054726f, PcPulls.fraction(g)!!, 0.0001f)
        assertEquals("3 files · It carries on if you close this.", PcPulls.progressNote(g, ui.pc, ui.waiting))
        // All here: put in place, and Cancel is no longer offered.
        ui = PcPulls.event(ui, run("applying", received = 4054726, total = 4054726, files = 3, canCancel = false))
        g = ui.screen as PullScreen.Going
        assertEquals("It has all arrived. Putting it in place…", PcPulls.progressLine(g))
        assertEquals(1f, PcPulls.fraction(g)!!, 0f)
        assertFalse(PcPulls.canCancel(g))
        // Done.
        ui = PcPulls.event(ui, run("done", canCancel = false, result = done))
        val d = ui.screen as PullScreen.Done
        assertEquals("Brought back 1 commit, 3 files, 3.9 MB, to branch pc/studio-pc/d11dcb57.", d.result.text)
        assertEquals("Left on Studio PC: 8 files, 100 MB.", d.result.leftText)
        assertEquals("/srv/wt/d11dcb57", d.result.destination!!.path)
        // A status that was asked a moment before the end and answers late does not bring the bar back.
        assertSame(ui, PcPulls.heard(ui, run("running", received = 3000000, total = 4054726)))
        assertSame(ui, PcPulls.status(ui, run("running", received = 3000000, total = 4054726)))
        assertSame(ui, PcPulls.event(ui, run("applying")))
    }

    @Test fun cancelledAndFailed() {
        var ui = PcPulls.heard(PcPulls.starting(shown()), run("running", received = 100, total = 1000))
        ui = PcPulls.cancelling(ui)
        var g = ui.screen as PullScreen.Going
        assertTrue(g.cancelling)
        assertFalse("not pressed twice", PcPulls.canCancel(g))
        // A piece that was already on its way: still cancelling.
        ui = PcPulls.event(ui, run("running", received = 200, total = 1000))
        g = ui.screen as PullScreen.Going
        assertTrue(g.cancelling)
        ui = PcPulls.heard(ui, run("cancelled", canCancel = false, result = PullResult(cancelled = true, text = "Cancelled. Nothing was changed on the server; the work is still on Studio PC.")))
        assertEquals(PullScreen.Cancelled("Nothing was changed on the server; the work is still on Studio PC."), ui.screen)
        // The live "cancelled" came first and the answer to Cancel (still "running") after: it stays cancelled.
        assertSame(ui, PcPulls.heard(ui, run("running", received = 200, total = 1000)))
        // No result with it: the words are still there.
        assertEquals(PullScreen.Cancelled("Nothing was changed on the server."), PcPulls.heard(PcPulls.starting(shown()), run("cancelled", canCancel = false)).screen)

        val failed = PcPulls.heard(PcPulls.starting(shown()), run("failed", canCancel = false, result = PullResult(error = "Studio PC disconnected while sending the work, 3 times in a row.", text = "Studio PC disconnected while sending the work, 3 times in a row.")))
        assertEquals(PullScreen.Failed("Studio PC disconnected while sending the work, 3 times in a row."), failed.screen)
        assertTrue("with Try again", (failed.screen as PullScreen.Failed).again)
        assertEquals(PullScreen.Failed(PcPulls.FAILED), PcPulls.heard(PcPulls.starting(shown()), run("failed", canCancel = false)).screen)
    }

    @Test fun anOlderWorker_progressWithoutATotal() {
        var ui = PcPulls.previewed(PcPullUi(pc = "Old Laptop"), PullPreview(supported = false, pc = "Old Laptop", reason = "needs an update"))
        ui = PcPulls.starting(ui)
        ui = PcPulls.heard(ui, PcPullRun(id = "o1", pc = "Old Laptop", state = "running", receivedBytes = 524288, canCancel = true))
        val g = ui.screen as PullScreen.Going
        assertEquals("512 KB received", PcPulls.progressLine(g))
        assertNull("no total: the bar does not pretend", PcPulls.fraction(g))
        assertEquals("The PC app on Old Laptop does not say how much is coming. · It carries on if you close this.", PcPulls.progressNote(g, ui.pc, false))
        ui = PcPulls.event(ui, PcPullRun(id = "o1", pc = "Old Laptop", state = "done", result = PullResult(ok = true, text = "Brought back 2.6 MB, to branch pc/old-laptop/67ef19ca.")))
        assertEquals("Brought back 2.6 MB, to branch pc/old-laptop/67ef19ca.", (ui.screen as PullScreen.Done).result.text)
    }

    @Test fun openedWhileOneIsRunning_theBarAtOnce() {
        // Somebody (this phone earlier, the web) started it: the sheet joins it.
        val ui = PcPulls.opened(PcPullUi(pc = "Studio PC"), run("running", received = 2097152, total = 4054726, files = 37))
        val g = ui.screen as PullScreen.Going
        assertEquals("2.0 MB of 3.9 MB", PcPulls.progressLine(g))
        assertTrue(PcPulls.canCancel(g))
        // No answer to the first status: the preview is asked for as usual.
        assertEquals(PullScreen.Asking, PcPulls.opened(PcPullUi(pc = "Studio PC"), null).screen)
        // Still asking for the preview when an event says one is going after all: the bar.
        assertTrue(PcPulls.event(PcPullUi(pc = "Studio PC"), run("running", received = 1, total = 2)).screen is PullScreen.Going)
        // On the list, an event about some pull changes nothing (the automatic one says nothing; another screen's is theirs).
        val list = shown()
        assertSame(list, PcPulls.event(list, run("done", result = done)))
        assertSame(list, PcPulls.event(list, run("running")))
    }

    @Test fun aDroppedRequestIsAskedAbout_neverCalledAFailure() {
        // Start went out and no answer came back. The status then says it is running: carry on from there.
        val pressed = PcPulls.starting(PcPulls.opened(shown(), run("done", id = "old", result = done)).let { PcPulls.previewed(it, preview) })
        assertEquals("old", pressed.before)
        var ui = PcPulls.status(pressed, run("running", id = "new", received = 1048576, total = 4054726, files = 3))
        assertEquals("1.0 MB of 3.9 MB", PcPulls.progressLine(ui.screen as PullScreen.Going))
        // ...or that it has already ended: the result.
        ui = PcPulls.status(pressed, run("done", id = "new", result = done))
        assertTrue(ui.screen is PullScreen.Done)
        // The server never got it: it knows of no pull, or only of the one it had before.
        assertEquals(PullScreen.Failed(PcPulls.NOT_RECEIVED), PcPulls.status(pressed, run("idle", id = "")).screen)
        assertEquals("the run from before is not taken for this one", PullScreen.Failed(PcPulls.NOT_RECEIVED), PcPulls.status(pressed, run("done", id = "old", result = done)).screen)

        // Mid-pull the connection goes: no answer is not a failure. The bar stays and says it waits.
        val mid = PcPulls.heard(pressed, run("running", id = "new", received = 100, total = 1000))
        val waiting = PcPulls.unanswered(mid)
        assertTrue(waiting.screen is PullScreen.Going && waiting.waiting)
        assertEquals("Waiting for the server: it carries on there.", PcPulls.progressNote(waiting.screen as PullScreen.Going, waiting.pc, waiting.waiting))
        // Back: the status picks the progress up, or shows how it ended meanwhile.
        val back = PcPulls.status(waiting, run("running", id = "new", received = 900, total = 1000))
        assertFalse(back.waiting)
        assertEquals("900 B of 1000 B", PcPulls.progressLine(back.screen as PullScreen.Going))
        assertTrue(PcPulls.status(waiting, run("done", id = "new", result = done)).screen is PullScreen.Done)
        // No answer while not showing a pull changes nothing.
        val list = shown()
        assertSame(list, PcPulls.unanswered(list))
    }

    @Test fun whileStartIsOnItsWay_theStatusIsNotAsked() {
        // Pressed, no answer yet: a status now could say "no pull" a moment before the request arrives.
        val pressed = PcPulls.starting(shown())
        assertFalse(PcPulls.mayAskStatus(pressed))
        // The server answered for it: from then on the quiet stream and coming back to the front ask.
        val going = PcPulls.heard(pressed, run("running", received = 1, total = 2))
        assertTrue(PcPulls.mayAskStatus(going))
        assertTrue(PcPulls.mayAskStatus(PcPulls.event(going, run("applying", canCancel = false))))
        // Nothing to ask about on the list, while asking, or once it has ended.
        assertFalse(PcPulls.mayAskStatus(shown()))
        assertFalse(PcPulls.mayAskStatus(PcPullUi()))
        assertFalse(PcPulls.mayAskStatus(PcPulls.heard(going, run("done", result = done))))
    }

    @Test fun startAndThenTheStatusGetNoAnswer_itIsAskedAgainUntilTheServerSays() {
        // The sheet opened on a server that had an earlier, ended run.
        val pressed = PcPulls.starting(PcPulls.previewed(PcPulls.opened(PcPullUi(pc = "Studio PC"), run("done", id = "old", result = done)), preview))
        assertFalse("Start is still on its way: nobody asks", PcPulls.mayAskStatus(pressed))
        // Start ended without an answer (no signal): it is no longer on its way.
        val sent = PcPulls.startUnanswered(pressed)
        val g = sent.screen as PullScreen.Going
        assertTrue(g.starting && g.unanswered)
        assertTrue("so the status may be asked", PcPulls.mayAskStatus(sent))
        assertEquals("Starting…", PcPulls.progressLine(g))
        assertEquals("No answer from the server yet. Asking it whether this started.", PcPulls.progressNote(g, sent.pc, sent.waiting))
        // The status gets no answer either (the same outage): the bar stays, and it may be asked AGAIN.
        val quiet = PcPulls.unanswered(sent)
        assertTrue(quiet.screen is PullScreen.Going && quiet.waiting)
        assertTrue("the watch and coming back to the front keep asking", PcPulls.mayAskStatus(quiet))
        assertTrue(PcPulls.mayAskStatus(PcPulls.unanswered(quiet)))
        // The connection is back. The server never got it: in words, with Try again.
        val never = PcPulls.status(quiet, run("idle", id = ""))
        assertEquals(PullScreen.Failed(PcPulls.NOT_RECEIVED), never.screen)
        assertTrue((never.screen as PullScreen.Failed).again)
        assertFalse(never.waiting)
        // ...or it knows only the run it had before: the same.
        assertEquals(PullScreen.Failed(PcPulls.NOT_RECEIVED), PcPulls.status(quiet, run("done", id = "old", result = done)).screen)
        // ...or it did get it and the pull is running: the bar, with Cancel.
        val running = PcPulls.status(quiet, run("running", id = "new", received = 1048576, total = 4054726, files = 3))
        val rg = running.screen as PullScreen.Going
        assertFalse(rg.starting || rg.unanswered || running.waiting)
        assertEquals("1.0 MB of 3.9 MB", PcPulls.progressLine(rg))
        assertTrue(PcPulls.canCancel(rg))
        assertEquals("3 files · It carries on if you close this.", PcPulls.progressNote(rg, running.pc, running.waiting))
        // ...or it ran and ended while the phone was away: the result.
        assertTrue(PcPulls.status(quiet, run("done", id = "new", result = done)).screen is PullScreen.Done)
        // An event that got through first (the bar is a real pull by then): the late "no answer" changes nothing.
        val heard = PcPulls.event(pressed, run("running", id = "new", received = 5, total = 10))
        assertSame(heard, PcPulls.startUnanswered(heard))
        // Not on a bar at all: nothing to mark.
        assertSame(never, PcPulls.startUnanswered(never))
    }

    @Test fun aRunThatEndedOnThisSheetIsNotTakenForTheNextAttempt() {
        // The sheet opened with no earlier run; a pull was started here and failed.
        var ui = PcPulls.previewed(PcPulls.opened(PcPullUi(pc = "Studio PC"), run("idle", id = "")), preview)
        assertEquals("", ui.before)
        ui = PcPulls.heard(PcPulls.starting(ui), run("running", id = "r1", received = 1, total = 2))
        assertEquals("a pull that is going is not an earlier run", "", ui.before)
        val failure = PullResult(error = "Studio PC disconnected while sending the work, 3 times in a row.")
        ui = PcPulls.event(ui, run("failed", id = "r1", canCancel = false, result = failure))
        assertTrue((ui.screen as PullScreen.Failed).again)
        assertEquals("r1", ui.before)
        // Try again (the list is asked for once more), then Bring back; that Start never reaches the server.
        ui = PcPulls.previewArrived(ui.copy(screen = PullScreen.Asking, last = null), preview)
        ui = PcPulls.startUnanswered(PcPulls.starting(ui))
        assertEquals("r1", ui.before)
        // The server knows only the run that failed a moment ago: not this attempt's ending.
        assertEquals(PullScreen.Failed(PcPulls.NOT_RECEIVED), PcPulls.status(ui, run("failed", id = "r1", canCancel = false, result = failure)).screen)
        // A new run is this attempt, going or already ended.
        assertEquals("r2", (PcPulls.status(ui, run("running", id = "r2", received = 3, total = 4)).screen as PullScreen.Going).pull.id)
        val ended = PcPulls.status(ui, run("done", id = "r2", result = done))
        assertTrue(ended.screen is PullScreen.Done)
        assertEquals("and it is the earlier run for the one after", "r2", ended.before)

        // The same after a Cancel on this sheet.
        var c = PcPulls.heard(PcPulls.starting(shown()), run("running", id = "c1", received = 1, total = 2))
        c = PcPulls.heard(PcPulls.cancelling(c), run("cancelled", id = "c1", canCancel = false, result = PullResult(cancelled = true, text = "Cancelled. Nothing was changed on the server.")))
        assertEquals("c1", c.before)
        c = PcPulls.startUnanswered(PcPulls.starting(PcPulls.previewArrived(c.copy(screen = PullScreen.Asking, last = null), preview)))
        assertEquals(PullScreen.Failed(PcPulls.NOT_RECEIVED), PcPulls.status(c, run("cancelled", id = "c1", canCancel = false)).screen)
        // The run the sheet opened on is still remembered until another one ends here.
        val opened = PcPulls.opened(PcPullUi(pc = "Studio PC"), run("done", id = "old", result = done))
        assertEquals("old", PcPulls.heard(PcPulls.starting(PcPulls.previewed(opened, preview)), run("running", id = "n1")).before)
    }

    @Test fun aLatePreviewDoesNotReplaceTheBar() {
        // The sheet asked for the preview; meanwhile a pull started elsewhere and the event put the bar up.
        val asking = PcPullUi(pc = "Studio PC")
        val bar = PcPulls.event(asking, run("running", received = 10, total = 20))
        assertTrue(bar.screen is PullScreen.Going)
        assertSame("the list that arrives late is not shown over the bar", bar, PcPulls.previewArrived(bar, preview))
        assertSame("nor is a late failure of the preview", bar, PcPulls.previewFailed(bar, "Studio PC did not answer within 2 minutes."))
        // Still asking: the answer is the list, or the failure in words.
        assertTrue(PcPulls.previewArrived(asking, preview).screen is PullScreen.Preview)
        assertEquals(PullScreen.Failed("Studio PC is offline."), PcPulls.previewFailed(asking, "Studio PC is offline.").screen)
        // After Try again the sheet is asking again, and takes the new answer.
        val again = PcPulls.failed(asking, "x").copy(screen = PullScreen.Asking)
        assertTrue(PcPulls.previewArrived(again, preview).screen is PullScreen.Preview)
    }

    @Test fun aPullDoesNotOutliveTheServer() {
        val mid = PcPulls.heard(PcPulls.starting(shown()), run("running", id = "u1", received = 3145728, total = 4054726))
        // The server restarted: it knows of no pull. In words, with Try again; never a bar that does not move.
        val lost = PcPulls.status(mid, run("idle", id = ""))
        assertEquals(PullScreen.Failed("The server restarted before this finished. Nothing was put in place; the work is still on Studio PC."), lost.screen)
        assertTrue((lost.screen as PullScreen.Failed).again)
        assertNull(lost.last)
        // It was being put in place: say that instead.
        val applying = PcPulls.event(mid, run("applying", id = "u1", canCancel = false))
        assertEquals(
            PullScreen.Failed("The server restarted while the work was being put in place. It is still on Studio PC: bring it back again to be sure all of it is here."),
            PcPulls.status(applying, run("idle", id = "")).screen,
        )
        // The server knows only of another pull, which has ended: ours is gone with the old server.
        assertEquals(PullScreen.Failed(PcPulls.lost("Studio PC", false)), PcPulls.status(mid, run("done", id = "other", result = done)).screen)
        // Another one is RUNNING now: that is what is happening, so that is shown.
        val other = PcPulls.status(mid, run("running", id = "other", received = 10, total = 20))
        assertEquals("other", (other.screen as PullScreen.Going).pull.id)
        // The chat itself is gone from the server: its words, and nothing to try again.
        val gone = PcPulls.gone(mid, "That chat does not run on a PC.")
        assertEquals(PullScreen.Failed("That chat does not run on a PC.", again = false), gone.screen)
        // After Try again a new run is not held back by the old one.
        val again = PcPulls.heard(PcPulls.starting(PcPulls.previewed(lost, preview)), run("running", id = "u2", received = 1, total = 2))
        assertEquals("u2", (again.screen as PullScreen.Going).pull.id)
        // An older pull's late "done" does not replace the one running now.
        assertSame(again, PcPulls.heard(again, run("done", id = "u1", result = done)))
        assertEquals("the PC", PcPulls.lost("", false).substringAfterLast("on ").trimEnd('.'))
    }

    @Test fun withTheSheetShut_theEndIsSaid() {
        // Nothing followed: an end is nobody's news here (the automatic pull, another chat's screen).
        assertEquals("" to null, PcPulls.follow("", run("done", result = done)))
        // A pull seen going is followed...
        assertEquals("u1" to null, PcPulls.follow("", run("running", id = "u1")))
        assertEquals("u1" to null, PcPulls.follow("u1", run("applying", id = "u1")))
        // ...and its end is said: what came and what stayed.
        assertEquals("" to ("Brought back 1 commit, 3 files, 3.9 MB, to branch pc/studio-pc/d11dcb57. Left on Studio PC: 8 files, 100 MB." to false), PcPulls.follow("u1", run("done", id = "u1", result = done)))
        assertEquals("" to ("Studio PC went away." to true), PcPulls.follow("u1", run("failed", id = "u1", result = PullResult(error = "Studio PC went away."))))
        // Cancelled: the person did that; nothing to add.
        assertEquals("" to null, PcPulls.follow("u1", run("cancelled", id = "u1")))
        // Another pull's end is not this one's.
        assertEquals("u1" to null, PcPulls.follow("u1", run("done", id = "u0", result = done)))

        // Back in front: the server is asked. Still going, ended meanwhile, or gone with a restart.
        assertEquals("u1" to null, PcPulls.followStatus("u1", run("running", id = "u1"), "Studio PC"))
        assertEquals(false, PcPulls.followStatus("u1", run("done", id = "u1", result = done), "Studio PC").second!!.second)
        assertEquals("" to (PcPulls.lost("Studio PC", false) to true), PcPulls.followStatus("u1", run("idle", id = ""), "Studio PC"))
        assertEquals("" to null, PcPulls.followStatus("", run("idle", id = ""), "Studio PC"))
    }
}
