package mv.obitech.crundi.ui.widgets.native

import android.graphics.BitmapFactory
import android.os.Looper
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.api.model.NativeFile
import mv.obitech.crundi.screens.FixedClock
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A native widget's files and drawings while they are on their way: what is cleared, undone or reset does not come
 * back, a drawing goes over the one kept before, and a form or a press waits for what it needs.
 * Picture: build/outputs/screens/native-draw-over-kept.png.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w800dp-h1600dp-xhdpi", instrumentedPackages = ["mv.obitech.crundi"])
class NativeFilesTest {
    @get:Rule val compose = createComposeRule()
    @Before fun clock() = FixedClock.set()
    @After fun back() = FixedClock.restore()

    /** The server: each upload waits until the test answers it. */
    private class Server : NativeHost by NoHost {
        class Up(val name: String, val bytes: ByteArray) { val answer = CompletableDeferred<Boolean>() }
        val ups = mutableListOf<Up>()
        val calls = mutableListOf<String>()
        val files = HashMap<String, ByteArray>()
        var store: JsonObject? = null
        var hold: CompletableDeferred<Unit>? = null
        override suspend fun storeNow() = store
        override suspend fun call(op: String, args: JsonObject): NativeResult { calls += "$op $args"; hold?.await(); return NativeResult(true) }
        override suspend fun fetch(path: String): ByteArray = files[path] ?: NoHost.fetch(path)
        override suspend fun upload(name: String, mime: String, bytes: ByteArray, progress: (Float) -> Unit): NativeFile {
            val n = ups.size + 1
            val up = Up(name, bytes)
            ups += up
            if (!up.answer.await()) throw IllegalStateException("no room left")
            files["files/$n"] = bytes
            return NativeFile("files/$n", name, bytes.size.toLong(), mime)
        }
    }

    private val server = Server()
    private var shown by mutableStateOf(true)
    private fun obj(s: String) = Json.parseToJsonElement(s).jsonObject

    private fun show(view: String, store: String = "{}", high: Int = 0): NativeRuntime {
        val rt = NativeFixtures.runtime(obj("""{"now":"2026-12-19T12:00:00Z","manifest":{"title":"Files","slot":"cell","view":$view},"data":{},"store":$store}"""), phone = true)
        compose.setContent {
            CrundiTheme { Box(Modifier.testTag("shot").background(DsColors.Bg0).padding(DsDimens.S3).width(390.dp).then(if (high > 0) Modifier.height(high.dp).verticalScroll(rememberScrollState()) else Modifier)) { if (shown) NativeWidget(rt, server) } }
        }
        compose.waitForIdle()
        return rt
    }

    private fun stroke(y: Float) {
        compose.onNodeWithContentDescription(NativeWords.DRAWING_PAD).performTouchInput {
            down(Offset(width * 0.2f, height * y)); moveTo(Offset(width * 0.5f, height * y)); moveTo(Offset(width * 0.8f, height * y)); up()
        }
        compose.waitForIdle()
    }
    private fun later() { compose.mainClock.advanceTimeBy(SaveTiming.TEXT_IDLE_MS + 100); compose.waitForIdle() }
    /** A file to the store is carried on the main thread's own queue, not the test's clock: that is let run too. */
    private fun until(done: () -> Boolean) = compose.waitUntil(10_000) { shadowOf(Looper.getMainLooper()).idle(); done() }
    /** Until the [n]th upload has begun. */
    private fun upload(n: Int): Server.Up { later(); until { server.ups.size >= n }; return server.ups[n - 1] }
    private fun answer(up: Server.Up, ok: Boolean = true) { compose.runOnIdle { up.answer.complete(ok) }; compose.waitForIdle() }
    private fun press(words: String) { compose.onNodeWithText(words).performClick(); compose.waitForIdle() }
    private fun ref(rt: NativeRuntime, path: String): String? = compose.runOnIdle { (NativeBind.readPath(path, rt) as? JsonObject)?.s("ref") }
    private fun NativeRuntime.files(id: String) = fields[id]!!.field!!.files!!
    private fun choose(rt: NativeRuntime, id: String, name: String) { compose.runOnIdle { rt.files(id).give(PendingUpload(name, "text/plain", ByteArray(3)), rt) }; compose.waitForIdle() }
    /** The colour of a picture at this part of it. */
    private fun at(png: ByteArray, x: Float, y: Float): Int = BitmapFactory.decodeByteArray(png, 0, png.size).let { it.getPixel((x * it.width).toInt(), (y * it.height).toInt()) }

    private val draw = """{"type":"draw","id":"sketch","label":"Sketch"}"""

    @Test fun aClearedDrawingDoesNotComeBack() {
        val rt = show(draw)
        stroke(0.3f)
        val up = upload(1)
        press(NativeWords.CLEAR)
        answer(up)
        assertNull(ref(rt, "store.sketch"))
        assertEquals(emptyList<String>(), server.calls)
        // Before it was even made.
        stroke(0.3f)
        press(NativeWords.CLEAR)
        later()
        assertEquals(1, server.ups.size)
        // A new drawing takes the place of one on its way.
        stroke(0.3f)
        val old = upload(2)
        stroke(0.7f)
        val new = upload(3)
        answer(new); answer(old)
        assertEquals("files/3", ref(rt, "store.sketch"))
    }

    @Test fun undoingTheLastStrokeEmptiesTheKeptDrawing() {
        val rt = show(draw)
        stroke(0.3f); stroke(0.7f)
        answer(upload(1))
        assertEquals("files/1", ref(rt, "store.sketch"))
        press(NativeWords.UNDO)
        val one = upload(2)
        assertNotEquals("the first stroke is left", at(one.bytes, 0.01f, 0.01f), at(one.bytes, 0.5f, 0.3f))
        assertEquals("the second is not", at(one.bytes, 0.01f, 0.01f), at(one.bytes, 0.5f, 0.7f))
        // Undone while that one is on its way: neither stays.
        press(NativeWords.UNDO)
        answer(one)
        assertNull(ref(rt, "store.sketch"))
        assertTrue(server.calls.last(), server.calls.last().contains("\"value\":null"))
        compose.onNodeWithText(NativeWords.UNDO).assertIsNotEnabled()
    }

    @Test fun aStrokeBeginsWhereItIsTouchedAndATapIsADot() {
        show(draw)
        stroke(0.3f)
        compose.onNodeWithContentDescription(NativeWords.DRAWING_PAD).performTouchInput { down(Offset(width * 0.5f, height * 0.7f)); up() }
        compose.waitForIdle()
        val png = upload(1).bytes
        val ground = at(png, 0.01f, 0.01f)
        assertNotEquals("its start", ground, at(png, 0.25f, 0.3f))
        assertNotEquals("the dot", ground, at(png, 0.5f, 0.7f))
        assertEquals("only a dot", ground, at(png, 0.25f, 0.7f))
    }

    @Test fun aDrawingGoesOverTheOneKeptBefore() {
        val red = androidx.compose.ui.graphics.Color.Red
        server.files["files/old"] = padPng(emptyList(), androidx.compose.ui.unit.IntSize(400, 300), red, androidx.compose.ui.unit.Density(1f))
        val rt = show(draw, """{"sketch":{"ref":"files/old","name":"old.png","mime":"image/png","size":9}}""")
        val pad = { compose.runOnIdle { rt.files("sketch").pad!! } }
        until { pad().picture != null }
        stroke(0.5f)
        val both = upload(1)
        assertEquals("it lies under the strokes", android.graphics.Color.RED, at(both.bytes, 0.5f, 0.1f))
        assertNotEquals(android.graphics.Color.RED, at(both.bytes, 0.5f, 0.5f))
        answer(both)
        compose.onNodeWithTag("shot").captureRoboImage("build/outputs/screens/native-draw-over-kept.png")
        // Undone, the older one is what is kept.
        press(NativeWords.UNDO)
        val under = upload(2)
        assertEquals(android.graphics.Color.RED, at(under.bytes, 0.5f, 0.5f))
        answer(under)
        assertEquals("files/2", ref(rt, "store.sketch"))
        // One saved on another device is what the pad shows, whatever was on it.
        stroke(0.5f)
        answer(upload(3))
        compose.runOnIdle { rt.storeAll(obj("""{"sketch":{"ref":"files/old","name":"old.png","mime":"image/png","size":9}}""")) }
        compose.waitForIdle()
        assertEquals("files/old" to 0, pad().let { it.base to it.strokes.size })
    }

    private val form = """{"type":"form","id":"f","reset":true,"submit":{"label":"Send","action":{"kind":"emit","name":"go","payload":{"doc":"{{store.f.doc.name}}"}}},"children":[
        {"type":"file","id":"doc","label":"Document","required":true},{"type":"draw","id":"sign","label":"Signature"}]}"""

    @Test fun aFormWaitsForItsFileAndItsDrawing() {
        val rt = show(form)
        choose(rt, "doc", "a.txt")
        stroke(0.5f)
        // Sent at once: the drawing does not wait for its moment.
        press("Send")
        until { server.ups.size == 2 }
        compose.onNodeWithText("Sending…").assertExists()
        assertEquals(emptyList<String>(), server.calls)
        answer(server.ups[0])
        compose.onNodeWithText("Sending…").assertExists()
        answer(server.ups[1])
        assertEquals(server.calls.toString(), 2, server.calls.size)
        assertTrue(server.calls[0], server.calls[0].contains("files/1") && server.calls[0].contains("files/2"))
        assertTrue(server.calls[1], server.calls[1].contains("a.txt"))
        // Reset, nothing of it is left.
        compose.onNodeWithText("Send").assertExists()
        assertEquals(0, compose.onAllNodesWithText("a.txt").fetchSemanticsNodes().size)
        compose.runOnIdle { assertEquals(0, rt.files("sign").pad!!.strokes.size); assertEquals(JsonNull, rt.forms["f"]!!.drafts["sign"]) }
        compose.onNodeWithText(NativeWords.UNDO).assertIsNotEnabled()
    }

    @Test fun aFormWhoseFileDoesNotGetThereIsNotSentAndSaysWhy() {
        // On a small screen: the field is above it when Send is pressed.
        val rt = show(form, high = 200)
        choose(rt, "doc", "a.txt")
        compose.onNodeWithText("Send").performScrollTo()
        compose.onNodeWithText("Document").assertIsNotDisplayed()
        press("Send")
        answer(server.ups[0], ok = false)
        compose.onNodeWithText("Could not upload a.txt: no room left").assertExists()
        compose.onNodeWithText("Send").assertExists()
        compose.onNodeWithText("Document").assertIsDisplayed()
        assertEquals(emptyList<String>(), server.calls)
        // Retry sends it again, and then the form goes.
        press(NativeWords.RETRY)
        compose.onNodeWithText("Send").performScrollTo()
        press("Send")
        answer(server.ups[1])
        assertEquals(2, server.calls.size)
    }

    @Test fun aResetEmptiesAFieldFilledBeforeAndAFailedFile() {
        val rt = show(form.replace("\"required\":true", "\"required\":false"), """{"f":{"doc":{"ref":"files/9","name":"before.txt","mime":"text/plain","size":3}}}""")
        compose.onNodeWithText("before.txt").assertExists()
        choose(rt, "sign", "drawing.png")
        answer(server.ups[0], ok = false)
        press("Send")
        assertEquals(0, compose.onAllNodesWithText("before.txt").fetchSemanticsNodes().size)
        assertEquals(0, compose.onAllNodesWithText("drawing.png").fetchSemanticsNodes().size)
    }

    /** On its way to the store, a file gets there though the widget is closed; one of a form is let go. */
    @Test fun aFileOnItsWayIsKeptThoughTheWidgetCloses() {
        val view = """{"type":"stack","children":[{"type":"file","id":"many","label":"Files","multiple":true},$draw,{"type":"form","id":"f","children":[{"type":"file","id":"doc","label":"Document"}]}]}"""
        val rt = show(view, """{"many":[]}""")
        choose(rt, "many", "a.txt"); choose(rt, "doc", "b.txt")
        // Its strokes are not even a picture yet.
        stroke(0.5f)
        // Another device added one meanwhile, which this copy no longer hears.
        server.store = obj("""{"many":[{"ref":"files/0","name":"z.txt","size":1,"mime":"text/plain","at":0}]}""")
        compose.runOnIdle { shown = false }
        until { server.ups.size == 3 }
        for (u in server.ups.toList()) answer(u)
        until { server.calls.size == 2 }
        assertTrue(server.calls.toString(), server.calls.any { it.contains("\"key\":\"many\"") && it.contains("files/0") && it.contains("files/1") })
        assertTrue(server.calls.toString(), server.calls.any { it.contains("\"key\":\"sketch\"") && it.contains("files/3") })
    }

    @Test fun whatIsTypedWhileAFormGoesStays() {
        val hold = CompletableDeferred<Unit>()
        server.hold = hold
        val rt = show("""{"type":"form","id":"f","reset":true,"submit":{"label":"Send"},"children":[{"type":"input","id":"a","label":"A"},{"type":"input","id":"b","label":"B"}]}""", """{"f":{"a":"one","b":"two"}}""")
        press("Send")
        compose.runOnIdle { rt.fields["b"]!!.field!!.set(kotlinx.serialization.json.JsonPrimitive("three")) }
        compose.runOnIdle { hold.complete(Unit) }
        compose.waitForIdle()
        compose.onNodeWithText("three").assertExists()
        assertEquals(0, compose.onAllNodesWithText("one").fetchSemanticsNodes().size)
    }

    @Test fun aPromptTakesAlongAFileStillOnItsWay() {
        val rt = show("""{"type":"stack","children":[{"type":"file","id":"pic","label":"Picture"},{"type":"button","label":"Tell","action":{"kind":"prompt","text":"Look","attach":["store.pic"]}}]}""")
        choose(rt, "pic", "a.txt")
        press("Tell")
        assertEquals(emptyList<String>(), server.calls)
        answer(server.ups[0])
        assertTrue(server.calls.toString(), server.calls.any { it.startsWith("prompt") && it.contains("files/1") })
    }
}
