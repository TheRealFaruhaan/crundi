package mv.obitech.crundi.screens

import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import mv.obitech.crundi.api.model.NoteBlock
import mv.obitech.crundi.ui.ds.DsTwoPane
import mv.obitech.crundi.ui.planning.Load
import mv.obitech.crundi.ui.planning.NoPageOpen
import mv.obitech.crundi.ui.planning.NoteEditor
import mv.obitech.crundi.ui.planning.NotePageScreen
import mv.obitech.crundi.ui.planning.NotesListScreen
import mv.obitech.crundi.ui.planning.NtDimens
import org.junit.Test
import org.robolectric.annotation.Config

/** The Notes tab on the design system (spec 7c, 3.1): both columns from 760, the selection, the slash menu, marks while editing, the text size. */
class NotesScreens : ScreenshotTest() {
    private val notes = PlanningFakes.notes
    private val page = PlanningFakes.page

    @Test @Config(qualifiers = "+w1280dp-h900dp") fun wide() = shoot("notes-wide") {
        DsTwoPane(
            open = "n1", onBack = {}, listWidth = NtDimens.ListW,
            list = { both -> NotesListScreen(Load.Ready(notes), false, {}, selected = "n1", both = both) },
            detail = { _, both -> NotePageScreen(Load.Ready(NoteEditor(page)), both = both) },
        )
    }

    @Test @Config(qualifiers = "+w1280dp-h900dp") fun wideNone() = shoot("notes-wide-none") {
        DsTwoPane<String>(
            open = null, onBack = {}, listWidth = NtDimens.ListW,
            none = { NoPageOpen(Load.Ready(notes)) {} },
            list = { both -> NotesListScreen(Load.Ready(notes), false, {}, both = both) },
            detail = { _, _ -> },
        )
    }

    /** A project with no pages: said once, in the page's place. */
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun wideEmpty() = shoot("notes-wide-empty") {
        DsTwoPane<String>(
            open = null, onBack = {}, listWidth = NtDimens.ListW,
            none = { NoPageOpen(Load.Ready(emptyList())) {} },
            list = { both -> NotesListScreen(Load.Ready(emptyList()), false, {}, both = both) },
            detail = { _, _ -> },
        )
    }

    @Test fun selecting() = shoot("notes-selecting") {
        val ed = NoteEditor(page).apply { toggleSelect("b3"); toggleSelect("b4") }
        NotePageScreen(Load.Ready(ed))
    }

    @Test fun slash() = shoot("notes-slash") {
        val ed = NoteEditor(page.copy(blocks = page.blocks + NoteBlock("bz", "p", ""))).apply {
            focus("bz")
            edit("bz", TextFieldValue("/", TextRange(1)))
            edit("bz", TextFieldValue("/h", TextRange(2)))
        }
        NotePageScreen(Load.Ready(ed))
    }

    @Test fun marks() = shoot("notes-marks") {
        val ed = NoteEditor(page).apply { focus("b1") }
        NotePageScreen(Load.Ready(ed))
    }

    @Test fun largeText() = shoot("notes-large-text") { NotePageScreen(Load.Ready(NoteEditor(page)), font = 19) }
}
