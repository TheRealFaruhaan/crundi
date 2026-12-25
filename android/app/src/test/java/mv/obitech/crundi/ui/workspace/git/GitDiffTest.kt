package mv.obitech.crundi.ui.workspace.git

import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.GitFileDiff
import mv.obitech.crundi.ui.ds.DiffChange
import mv.obitech.crundi.ui.ds.DiffHeadRow
import mv.obitech.crundi.ui.ds.DiffLineRef
import mv.obitech.crundi.ui.ds.DiffLineRow
import mv.obitech.crundi.ui.ds.DiffNoteRow
import mv.obitech.crundi.ui.ds.DiffPick
import mv.obitech.crundi.ui.ds.DiffSelection
import mv.obitech.crundi.ui.ds.DiffSplitRow
import mv.obitech.crundi.ui.ds.DsDiffModel
import mv.obitech.crundi.ui.ds.diffText
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The diff view's pure part (3.4, G5): rows, side by side pairing, changes, choosing lines, changed words. */
class GitDiffTest {
    private val d: GitFileDiff = CrundiJson.decodeFromString(GitFx.git("diff-words"))

    @Test fun unifiedRowsAreHeadsLinesAndNotes() {
        val rows = DsDiffModel.unified(d)
        // The server's sample: a head and 11 lines, a head and 6 lines, then its "No newline at end of file" note.
        assertEquals(2 + 11 + 6 + 1, rows.size)
        assertTrue(rows[0] is DiffHeadRow)
        assertTrue(rows[12] is DiffHeadRow)
        assertTrue(rows.last() is DiffNoteRow)
        assertEquals(rows.size, rows.map { it.key }.toSet().size)
    }

    @Test fun sideBySidePairsTheNthRemovedWithTheNthAdded() {
        val rows = DsDiffModel.split(d).filterIsInstance<DiffSplitRow>().filter { it.hunk == 0 }
        // 3 context, then the run (2 removed, 3 added) as 3 pairs, then 3 context.
        assertEquals(9, rows.size)
        assertEquals(0 to 0, rows[0].left to rows[0].right)
        assertEquals(3 to 5, rows[3].left to rows[3].right)
        assertEquals(4 to 6, rows[4].left to rows[4].right)
        assertEquals(null to 7, rows[5].left to rows[5].right)
        assertEquals(8 to 8, rows[6].left to rows[6].right)
        val all = DsDiffModel.split(d)
        assertEquals(all.size, all.map { it.key }.toSet().size)
        assertTrue(all.last() is DiffNoteRow)
    }

    @Test fun changesAreRunsOfChangedLines() {
        val cs = DsDiffModel.changes(d)
        assertEquals(listOf(DiffChange(0, 3, 7), DiffChange(1, 3, 3)), cs)
        val rows = DsDiffModel.unified(d)
        // The first change of a hunk shows its head, so its actions are in view.
        assertEquals(0, DsDiffModel.rowOf(rows, cs[0]))
        assertEquals(12, DsDiffModel.rowOf(rows, cs[1]))
        // A later change of the same hunk starts on its own first line.
        val two = d.copy(hunks = listOf(d.hunks[0].copy(lines = d.hunks[0].lines + d.hunks[0].lines)))
        val twoRows = DsDiffModel.unified(two)
        assertEquals(15, DsDiffModel.rowOf(twoRows, DsDiffModel.changes(two)[1]))
        assertEquals(0, DsDiffModel.changeAt(rows, cs, 0))
        assertEquals(0, DsDiffModel.changeAt(rows, cs, 8))
        assertEquals(1, DsDiffModel.changeAt(rows, cs, 9))
        assertEquals(1, DsDiffModel.changeAt(rows, cs, rows.lastIndex))
    }

    @Test fun aWholeFileHunkIsStillOneChangePerRun() {
        val whole = d.copy(hunks = listOf(d.hunks[0].copy(lines = d.hunks[0].lines + d.hunks[0].lines.map { it.copy() })))
        // Two runs in one hunk: the arrows step between them; staging still names the hunk.
        assertEquals(listOf(DiffChange(0, 3, 7), DiffChange(0, 14, 18)), DsDiffModel.changes(whole))
    }

    @Test fun linesAreChosenByTapAndByHoldAndDrag() {
        var sel = DiffSelection()
        sel = sel.toggle(DiffLineRef(0, 3)).toggle(DiffLineRef(0, 6))
        assertEquals("2 lines", sel.words)
        sel = sel.toggle(DiffLineRef(0, 6))
        assertEquals("1 line", sel.words)
        // A drag from the last changed line of hunk 0 into hunk 1's context after its line chooses every changed line
        // between, never context.
        val drag = DsDiffModel.range(d, DiffLineRef(0, 7), DiffLineRef(1, 4))
        assertEquals(setOf(DiffLineRef(0, 7), DiffLineRef(1, 3)), drag.lines)
        // Either way round (here from context to context), added to what was chosen before.
        val back = DsDiffModel.range(d, DiffLineRef(0, 5), DiffLineRef(0, 1), sel)
        assertEquals(setOf(DiffLineRef(0, 3), DiffLineRef(0, 4), DiffLineRef(0, 5)), back.lines)
        assertEquals(listOf(DiffPick(0, listOf(3, 4, 5))), back.picks())
        assertEquals(listOf(DiffPick(0, listOf(7)), DiffPick(1, listOf(3))), drag.picks())
        assertEquals(mapOf("id" to 0, "lines" to listOf(7)), drag.picks()[0].toArg())
        assertEquals(mapOf("id" to 3), DiffPick(3).toArg())
        assertEquals(DsDiffModel.choosable(d).size, 6)
    }

    @Test fun changedWordsFollowTheTabs() {
        val (text, ranges) = DsDiffModel.expandTabs("\tlet a = 1;", listOf(listOf(9, 10)))
        assertEquals("    let a = 1;", text)
        assertEquals(listOf(12 until 13), ranges)
        assertEquals("1", text.substring(12, 13))
        // Out of range parts are clamped; an empty one is dropped.
        assertEquals(listOf(2 until 3), DsDiffModel.expandTabs("abc", listOf(listOf(2, 99), listOf(1, 1))).second)
        val styled = diffText(d.hunks[0].lines[5])
        assertEquals(1, styled.spanStyles.size)
        assertEquals("2", styled.text.substring(styled.spanStyles[0].start, styled.spanStyles[0].end))
        // A context line carries no marks.
        assertEquals(0, diffText(d.hunks[0].lines[0]).spanStyles.size)
    }

    @Test fun widthsComeFromTheLongestLineAndLargestNumber() {
        assertEquals("export const version = '1.22';".length, DsDiffModel.widest(d))
        // The last line drawn is new 42 (37 + 6 - 1), not one past it.
        assertEquals(42, DsDiffModel.largest(d))
        assertEquals(99, DsDiffModel.largest(d.copy(hunks = listOf(d.hunks[0].copy(oldStart = 95, oldLines = 5, newStart = 90, newLines = 3)))))
        assertEquals("@@ -7,8 +7,9 @@", DsDiffModel.place(d.hunks[0]))
    }

    @Test fun theDiffsFormComesFromItsOwnWidth() {
        // Under 641: one column of numbers, wrapped, no switch.
        assertTrue(DsDiffModel.compact(390f)); assertFalse(DsDiffModel.canSplit(640f)); assertFalse(DsDiffModel.split(640f, true))
        // From 641 the switch shows; until the person chooses, side by side from 900.
        assertTrue(DsDiffModel.canSplit(641f)); assertFalse(DsDiffModel.compact(641f))
        assertFalse(DsDiffModel.split(899f, null)); assertTrue(DsDiffModel.split(900f, null))
        // Their choice wins at any width the switch shows.
        assertTrue(DsDiffModel.split(700f, true)); assertFalse(DsDiffModel.split(1400f, false))
    }

    @Test fun everyStateReads() {
        val bin: GitFileDiff = CrundiJson.decodeFromString(GitFx.git("diff-binary"))
        assertTrue(bin.binary && bin.hunks.isEmpty())
        val sub: GitFileDiff = CrundiJson.decodeFromString(GitFx.git("diff-submodule"))
        assertTrue(sub.submodule); assertTrue(sub.note, Regex("Its commit moved from [0-9a-f]{7} to [0-9a-f]{7}").matches(sub.note))
        val crlf: GitFileDiff = CrundiJson.decodeFromString(GitFx.git("diff-crlf"))
        // Only the endings changed: the note says so and the hunks are kept.
        assertEquals("crlf", crlf.eol); assertTrue(crlf.note.isNotEmpty()); assertTrue(crlf.hunks.isNotEmpty())
        val renamed: GitFileDiff = CrundiJson.decodeFromString(GitFx.git("diff-renamed"))
        assertEquals("docs/old name.md", renamed.from); assertTrue(renamed.hunks.isEmpty() && renamed.note.isNotEmpty())
        val cut: GitFileDiff = CrundiJson.decodeFromString(GitFx.git("diff-truncated"))
        assertTrue(cut.truncated)
        assertEquals(60, DsDiffModel.unified(cut).count { it is DiffLineRow })
    }

    @Test fun anOlderServersPatchReadsIntoParts() {
        val patch = "diff --git a/src/a.js b/src/a.js\r\nindex 1..2 100644\r\n--- a/src/a.js\r\n+++ b/src/a.js\r\n@@ -10,3 +10,3 @@ function load()\r\n ctx\r\n-old\r\n+new\r\n\\ No newline at end of file\r\n"
        val p = GitTabStore.legacyDiff("src/a.js", patch)
        assertEquals("src/a.js", p.file)
        assertEquals(1, p.add); assertEquals(1, p.del)
        val h = p.hunks.single()
        assertEquals(10, h.oldStart); assertEquals(3, h.newLines); assertEquals("function load()", h.head)
        assertEquals(listOf(" ", "-", "+", "\\"), h.lines.map { it.k })
        assertEquals(11, h.lines[1].o); assertEquals(11, h.lines[2].n)
        assertEquals("No newline at end of file", h.lines[3].t)
        assertEquals(listOf(DiffChange(0, 1, 2)), DsDiffModel.changes(p))
    }
}
