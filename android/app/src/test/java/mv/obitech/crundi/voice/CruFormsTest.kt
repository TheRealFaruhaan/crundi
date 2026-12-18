package mv.obitech.crundi.voice

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Cru's form (build spec 1.1): CruForms.of against the fixture both clients read, src/test/resources/cru-forms.json,
 * the copy of the web's scripts/fixtures/cru-forms.json (CrundiDS.cruForm). Then the dock button's words and the
 * docked width's range.
 */
class CruFormsTest {
    @Test
    fun everyCaseOfTheFixture() {
        val text = javaClass.classLoader!!.getResource("cru-forms.json")!!.readText().replace("\r\n", "\n")
        val cases = Json.parseToJsonElement(text).jsonObject.getValue("cases").jsonArray
        assertTrue(cases.size >= 10)
        for (c in cases) {
            val o = c.jsonObject
            val i = o.getValue("in").jsonObject
            val want = o.getValue("out").jsonObject
            fun n(k: String, d: Int) = i[k]?.jsonPrimitive?.int ?: d
            val got = CruForms.of(
                widthDp = n("width", 0),
                dock = i.getValue("dock").jsonPrimitive.boolean,
                rail = n("rail", 0),
                cruW = n("cru", CruForms.DOCK_W),
                drawerOpen = i["drawerOpen"]?.jsonPrimitive?.boolean ?: false,
                browserW = n("browser", CruForms.BROWSER_W),
                phone = i.getValue("phone").jsonPrimitive.boolean,
            )
            val name = o["name"]?.jsonPrimitive?.content.orEmpty()
            assertEquals(name, want.getValue("form").jsonPrimitive.content, got.form.wire)
            assertEquals(name, want["why"]?.jsonPrimitive?.content.orEmpty(), got.why)
        }
    }

    @Test
    fun aPhoneIsUnder641() {
        assertEquals(CruForm.Phone, CruForms.of(640, dock = true).form)
        assertEquals(CruForm.Float, CruForms.of(641, dock = false).form)
    }

    /** The reason is the drawer whenever it is open and Cru cannot dock (the Director's ruling, 18 Dec). */
    @Test
    fun withTheDrawerOpenTheReasonIsTheBrowser() {
        assertEquals(CruFormChoice(CruForm.Float, CruForms.WHY_BROWSER), CruForms.of(1279, dock = true, rail = 56, drawerOpen = true))
        assertEquals(CruFormChoice(CruForm.Float, CruForms.WHY_BROWSER), CruForms.of(1300, dock = true, rail = 56, drawerOpen = true))
        assertEquals(CruFormChoice(CruForm.Dock), CruForms.of(1348, dock = true, rail = 56, drawerOpen = true))
        assertEquals(CruFormChoice(CruForm.Float, CruForms.WHY_NARROW), CruForms.of(861, dock = true, rail = 56))
    }

    @Test
    fun theDockButtonSaysWhyItIsUnavailable() {
        assertEquals("", CruFormChoice(CruForm.Dock).dockWhy)
        assertEquals("Too narrow to dock", CruFormChoice(CruForm.Float, CruForms.WHY_NARROW).dockWhy)
        assertEquals("Too narrow to dock beside the browser", CruFormChoice(CruForm.Float, CruForms.WHY_BROWSER).dockWhy)
    }

    @Test
    fun theDockedWidthStaysInItsRangeAndLeavesTheWorkbench420() {
        assertEquals(320, CruForms.clampWidth(100, 1440, 56))
        assertEquals(560, CruForms.clampWidth(900, 1440, 56))
        assertEquals(1000 - 56 - 6 - 420, CruForms.clampWidth(560, 1000, 56))
        assertEquals(380, CruForms.clampWidth(380, 1440, 56))
    }
}
