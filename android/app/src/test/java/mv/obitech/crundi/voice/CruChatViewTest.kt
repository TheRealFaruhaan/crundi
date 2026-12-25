package mv.obitech.crundi.voice

import androidx.compose.ui.test.assertHeightIsEqualTo
import androidx.compose.ui.test.assertWidthIsEqualTo
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.unit.dp
import androidx.compose.ui.Modifier
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.ui.platform.testTag
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.flow.MutableStateFlow
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.ui.shell.UsageGlance
import mv.obitech.crundi.ui.theme.DsColors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Cru's chat view (owner, 18 Dec; docs/design-system.md "Cru's chat view"): no field; the usage as two bars in the
 * header, the rings straightened, on the phone's forms only; a glow behind the header in the state's colour. The voice view is unchanged.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class CruChatViewTest {
    @get:Rule val compose = createComposeRule()
    private val still = MutableStateFlow(0f)
    private val now = 1_797_600_000_000L
    private val usage = UsageGlance(
        weekUsed = .61f, weekElapsed = .5f, fiveHourUsed = .39f, fiveHourElapsed = .3f,
        weekResetsAt = now + 3 * 86_400_000L, fiveHourResetsAt = now + 3 * 3_600_000L, arrivedAt = now,
    )

    private fun draw(chat: Boolean, form: CruForm = CruForm.Phone, usage: UsageGlance? = this.usage) = compose.setContent {
        VoiceScreen(
            VoiceUi(state = VoiceState(phase = Phase.Listening), caps = setOf(VoiceApi.HISTORY), chat = chat, historyLoaded = true),
            mic = still, voice = still, onMic = {}, onClose = {}, usage = usage, form = form,
        )
    }

    /** The field's own words: "Listening. Week: …" (the header's are "Cru: Listening", the bars' "Usage. …"). */
    private fun fieldCount() = compose.onAllNodes(hasContentDescription("Listening. Week", substring = true)).fetchSemanticsNodes().size

    private fun noBars() = assertEquals(0, compose.onAllNodes(hasContentDescription("Usage. ", substring = true)).fetchSemanticsNodes().size)

    @Test
    fun theChatViewHasNoField() {
        draw(chat = true)
        assertEquals(0, fieldCount())
        compose.onNodeWithTag("cru-usage-bars").assertExists()
    }

    @Test
    fun theVoiceViewKeepsItsFieldAndNoBars() {
        draw(chat = false)
        assertEquals(1, fieldCount())
        noBars()
    }

    @Test
    fun docked_noFieldAndNoBars() {
        draw(chat = false, form = CruForm.Dock)
        assertEquals(0, fieldCount())
        noBars()
    }

    /** Beside the workbench the top bar has the meters: no bars (owner, 22 Dec). */
    @Test
    fun floating_noBarsEither() {
        draw(chat = true, form = CruForm.Float)
        assertEquals(0, fieldCount())
        noBars()
    }

    @Test
    fun theBarsAre56Wide() {
        draw(chat = true)
        // Two bars 3 high, 3 apart, with the 7-high ticks' 2 over each side: 13.
        compose.onNodeWithTag("cru-usage-bars").assertWidthIsEqualTo(56.dp).assertHeightIsEqualTo(13.dp)
        assertEquals(13f, CruHeadUsage.DrawH.value, 0.001f)
    }

    @Test
    fun noUsageNoBars() {
        draw(chat = true, usage = null)
        noBars()
    }

    @Test
    fun theBarsAreTheRingsStraightened() {
        val m = CruRings.of(usage)
        for (r in listOf(m.week, m.five)) {
            val p = CruHeadUsage.pieces(r)
            val arcs = r.arcs.filter { it.a1 > it.a0 }
            assertEquals(arcs.size, p.size)
            for ((a, q) in arcs.zip(p)) {
                assertEquals(a.a0 / 360.0, q.x0.toDouble(), 1e-6)
                assertEquals(a.a1 / 360.0, q.x1.toDouble(), 1e-6)
                assertEquals(CruRings.color(a), q.color)
            }
            assertEquals(r.tick!! / 360.0, CruHeadUsage.tick(r)!!.toDouble(), 1e-6)
        }
        // The week's seven segments and the five hours' five, the same gaps: the first track starts 3 degrees in.
        assertEquals(7, m.week.arcs.count { it.kind == CruRings.Kind.Track })
        assertEquals(5, m.five.arcs.count { it.kind == CruRings.Kind.Track })
        assertEquals(3.0 / 360.0, CruHeadUsage.pieces(m.week).first().x0.toDouble(), 1e-6)
        // No sample: tracks only, no tick.
        assertNull(CruHeadUsage.tick(CruRings.of(null).week))
    }

    @Test
    fun aTapOnTheBarsOpensTheUsage() {
        var opened = 0
        compose.setContent { CruUsageBars(CruRings.of(usage), onClick = { opened++ }) }
        compose.onNodeWithContentDescription("Usage. ", substring = true).performClick()
        assertEquals(1, opened)
    }

    /** The web's ellipse 50% 96px at 50% 0: 96 deep from the header's top, past a 48 header, and nothing below. */
    @Test
    @org.robolectric.annotation.GraphicsMode(org.robolectric.annotation.GraphicsMode.Mode.NATIVE)
    fun theGlowFades96DeepPastTheHeader() {
        var px = 1f
        compose.setContent {
            px = androidx.compose.ui.platform.LocalDensity.current.density
            androidx.compose.foundation.layout.Box(
                Modifier.size(300.dp, 200.dp).background(androidx.compose.ui.graphics.Color.Black).testTag("glow-box"),
            ) {
                androidx.compose.foundation.layout.Box(Modifier.fillMaxWidth().height(48.dp).cruGlow(CruTone.Listening, still = true))
            }
        }
        compose.waitForIdle()
        val node = compose.onNodeWithTag("glow-box").fetchSemanticsNode()
        val view = (node.root as androidx.compose.ui.platform.ViewRootForTest).view
        val box = node.boundsInRoot
        val img = compose.runOnUiThread<android.graphics.Bitmap> {
            android.graphics.Bitmap.createBitmap(view.width, view.height, android.graphics.Bitmap.Config.ARGB_8888).also { view.draw(android.graphics.Canvas(it)) }
        }
        val mid = (box.left + box.width / 2).toInt()
        fun lit(yDp: Int, x: Int = mid): Boolean {
            val c = img.getPixel(x, (box.top + yDp * px).toInt())
            return android.graphics.Color.red(c) + android.graphics.Color.green(c) + android.graphics.Color.blue(c) > 2
        }
        assertTrue("under the header", lit(10))
        assertTrue("past the header's bottom (48), over the conversation", lit(70))
        assertTrue("nothing at 96 and below", !lit(100))
        // Narrower at the sides than in the middle: an ellipse half the panel wide either way.
        assertTrue("not at the side, that deep", !lit(70, x = (box.left + 2).toInt()))
    }

    @Test
    fun theGlowIsTheStatesColourAt22() {
        assertEquals(DsColors.CruListen.copy(alpha = .22f), CruHeadUsage.glow(CruTone.Listening))
        assertEquals(DsColors.CruListen.copy(alpha = .22f), CruHeadUsage.glow(CruTone.Ready))
        assertEquals(DsColors.CruThink.copy(alpha = .22f), CruHeadUsage.glow(CruTone.Thinking))
        assertEquals(DsColors.CruSpeak.copy(alpha = .22f), CruHeadUsage.glow(CruTone.Speaking))
        assertEquals(DsColors.Bad.copy(alpha = .22f), CruHeadUsage.glow(CruTone.Problem))
        for (t in CruTone.entries) assertEquals(t.dot, CruHeadUsage.glow(t).copy(alpha = 1f))
        assertTrue(CruHeadUsage.GlowH.value == 96f && CruHeadUsage.GLOW_FADE_MS == 240)
    }
}
