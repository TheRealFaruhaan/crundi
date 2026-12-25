package mv.obitech.crundi.ui.shell

import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Icon… sheet's pure parts: an SVG's own shape (F189), the source line's mono path (F159), the crop's title (F198). */
class ProjectIconSheetTest {
    @Test fun anSvgsShapeIsReadFromItsViewBoxThenItsSize() {
        assertEquals(1f, svgAspect("""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0"/></svg>""")!!, 0f)
        assertEquals(2f, svgAspect("""<?xml version="1.0"?><svg viewBox="0,0,200,100" width="50" height="50"></svg>""")!!, 0f)
        // No viewBox: width and height, in px or plain, the same unit.
        assertEquals(0.5f, svgAspect("""<svg width="32px" height="64px">""")!!, 0f)
        assertEquals(1.5f, svgAspect("<svg\n  width='300'\n  height='200'>")!!, 0f)
        // A stroke-width is not the width.
        assertEquals(2f, svgAspect("""<svg stroke-width="9" width="20" height="10">""")!!, 0f)
        // Not known: a percentage, mixed units, nothing at all, not an SVG.
        assertNull(svgAspect("""<svg width="100%" height="100%">"""))
        assertNull(svgAspect("""<svg width="10mm" height="10px">"""))
        assertNull(svgAspect("""<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>"""))
        assertNull(svgAspect("not a picture"))
    }

    @Test fun onlyAKnownSquareGoesUpAsItIs() {
        assertTrue(squareAspect(svgAspect("""<svg viewBox="0 0 512 512">""")))
        assertFalse(squareAspect(svgAspect("""<svg viewBox="0 0 512 256">""")))
        // An SVG whose shape is not known is cropped to a PNG, which the server always takes.
        assertFalse(squareAspect(svgAspect("<svg>")))
    }

    @Test fun theFoundPathIsInMonoAndTheWordsAreNot() {
        val line = iconSourceLine("found", "assets/icon.png", "/api/project-icon?project=a")
        assertEquals("Found in assets/icon.png", line.text)
        val mono = line.spanStyles.filter { it.item.fontFamily == DsType.Mono }.map { line.text.substring(it.start, it.end) }
        assertEquals(listOf("assets/icon.png"), mono)
        // The path is in the line's own --t2, as 'Found in' (F286).
        assertTrue(line.spanStyles.filter { it.item.fontFamily == DsType.Mono }.all { it.item.color == DsColors.T2 })
        // No path: all words.
        assertTrue(iconSourceLine("found", null, "/x").spanStyles.isEmpty())
        assertEquals("Your own", iconSourceLine("own", null, "/x").text)
    }

    @Test fun theCropStepHasItsTitle() {
        assertEquals("Crop to a square", CROP_TITLE)
    }
}
