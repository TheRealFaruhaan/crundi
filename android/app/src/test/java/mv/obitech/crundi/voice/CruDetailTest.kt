package mv.obitech.crundi.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The written detail's fold (CruDetail): the web's detailCount and fold rules, the same answers. */
class CruDetailTest {
    @Test fun aListCountsItsItems() {
        val hn = "Hacker News top 10 (points | title):\n- 1513 | Bill C-22's passage is a generational mistake\n- 1408 | Mistral 5 Nano and Flash\n" +
            "- 945 | Goodbye Electron\n- 436 | The Hacker News community in your city\n- 329 | Gmail \"Send as\"\n- 268 | NoModem"
        assertEquals("6 items", CruDetail.count(hn))
        assertEquals("3 items", CruDetail.count("1. One\n2) Two\n3. Three"))
        assertEquals("2 items", CruDetail.count("* a\n• b"))
    }

    @Test fun otherwiseItCountsItsLines() {
        assertEquals("1 line", CruDetail.count("5h: 2%"))
        assertEquals("1 line", CruDetail.count(""))
        // One list line is not a list; blank lines do not count; CRLF reads as LF.
        assertEquals("3 lines", CruDetail.count("Totals:\r\n\r\n- only one\r\nend"))
        assertEquals("2 lines", CruDetail.count("-not a bullet\n12.5 GB free"))
    }

    @Test fun foldedUnderWordsOpenWithout() {
        assertFalse(CruDetail.open("The top three are on screen, Sir.", opened = false))
        assertTrue(CruDetail.open("The top three are on screen, Sir.", opened = true))
        // Nothing said: there is nothing to fold it under, so it shows.
        assertTrue(CruDetail.open("", opened = false))
        assertTrue(CruDetail.open("  ", opened = false))
    }
}
