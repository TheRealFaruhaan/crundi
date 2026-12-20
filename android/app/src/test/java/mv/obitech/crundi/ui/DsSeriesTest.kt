package mv.obitech.crundi.ui

import androidx.compose.ui.graphics.Color
import java.io.File
import mv.obitech.crundi.ui.theme.DsColors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

/** The series palette (phase 6, O2): DsColors.Series1..8 and DsColors.series are the web's --series-1..8, in order. */
class DsSeriesTest {
    private val want = listOf(0xFF68B2EF, 0xFFE5955D, 0xFF52BFB9, 0xFFE38AB5, 0xFFB699EB, 0xFFC0AA54, 0xFF7DBD7F, 0xFFE39096).map { Color(it) }

    @Test
    fun theEightInTheirOrder() {
        assertEquals(want, DsColors.series)
        assertEquals(listOf(DsColors.Series1, DsColors.Series2, DsColors.Series3, DsColors.Series4, DsColors.Series5, DsColors.Series6, DsColors.Series7, DsColors.Series8), DsColors.series)
    }

    @Test
    fun theyAreTheWebsTokens() {
        val html = File("../../src/webapp-html.js")
        assumeTrue("src/webapp-html.js is not here: the check of the web's tokens runs only inside the repository", html.exists())
        val text = html.readText().replace("\r\n", "\n")
        val found = (1..8).map { n ->
            val m = Regex("--series-$n:\\s*#([0-9a-fA-F]{6})").find(text)
            assertTrue("--series-$n not in the token block", m != null)
            Color(0xFF000000 or m!!.groupValues[1].toLong(16))
        }
        assertEquals(want, found)
    }
}
