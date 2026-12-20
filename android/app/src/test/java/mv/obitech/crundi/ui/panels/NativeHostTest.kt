package mv.obitech.crundi.ui.panels

import java.time.ZoneId
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.fileUrl
import mv.obitech.crundi.api.model.NativeDoc
import mv.obitech.crundi.api.model.Widget
import mv.obitech.crundi.api.model.WidgetData
import mv.obitech.crundi.api.model.WidgetDoc
import mv.obitech.crundi.api.model.WidgetValue
import mv.obitech.crundi.ui.widgets.native.NativeContext
import mv.obitech.crundi.ui.widgets.native.NativeFixtures
import mv.obitech.crundi.ui.widgets.native.NativeRuntime
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * The Android host of native widgets (build spec 6, 6b's last round): which frame a doc gets (native or the
 * WebView), the file routes' requests (POST /api/widgets/upload, GET and HEAD /api/widgets/file, fileUrl), and
 * the feed that hands the renderer its data and store.
 */
class NativeHostTest {
    private val manifest = NativeFixtures.obj("examples/task-progress.json")["manifest"]!!.jsonObject
    private val native = WidgetDoc(kind = "native", native = NativeDoc.fromManifest(manifest))
    private val caps = setOf("inbox", NATIVE_CAPABILITY)

    // ─── The branch ───

    @Test fun aNativeDocDrawsNativeOnlyFromAServerThatSaysSo() {
        assertTrue(drawsNative(caps, native))
        // An older server (no widgets-native): never, whatever the doc says. Its frames stay exactly as they were.
        assertFalse(drawsNative(setOf("inbox"), native))
        assertFalse(drawsNative(emptySet(), native))
    }

    @Test fun aComplexOrUnknownKindGoesToTheWebView() {
        assertFalse(drawsNative(caps, native.copy(kind = "complex")))
        assertFalse(drawsNative(caps, native.copy(kind = "")))
        // A kind this app does not know: the WebView doc, which the server answers with its "needs a newer Crundi" page.
        assertFalse(drawsNative(caps, native.copy(kind = "native-3d")))
        // Said native but nothing to draw: the WebView, where the server's page says what is wrong.
        assertFalse(drawsNative(caps, native.copy(native = NativeDoc())))
    }

    @Test fun theDocCarriesItsKindVoiceAndView() = runBlocking {
        val view = Json.encodeToString(kotlinx.serialization.json.JsonElement.serializer(), manifest["view"]!!)
        val t = FakeTransport().on("GET /api/widgets/doc", """{"ok":true,"kind":"native","voice":true,"html":"<p>needs a newer Crundi</p>","view":$view,"state":{},"storeDefaults":{"n":1},"density":"compact","widget":{"id":"tp","kind":"native","title":"Task progress"}}""")
        val d = CrundiClient(t).widgets.doc("crundi", "tp")
        assertEquals("native", d.kind)
        assertTrue(d.voice)
        assertTrue(d.native.isNative)
        assertEquals("compact", d.native.density)
        assertEquals(JsonPrimitive(1), d.native.storeDefaults["n"])
        assertTrue(d.widget!!.isNative)
        assertTrue(drawsNative(caps, d))
    }

    @Test fun anOlderServersDocIsComplex() = runBlocking {
        val t = FakeTransport().on("GET /api/widgets/doc", """{"ok":true,"html":"<p>hi</p>","widget":{"id":"tp","title":"Board"}}""")
        val d = CrundiClient(t).widgets.doc("crundi", "tp")
        assertEquals("", d.kind)
        assertFalse(d.voice)
        assertFalse(d.native.isNative)
        assertFalse(d.widget!!.isNative)
        assertFalse(drawsNative(caps, d))
    }

    // ─── Files ───

    @Test fun uploadPostsTheFileAsBase64AndReadsWhatWasKept() = runBlocking {
        val t = FakeTransport().on("POST /api/widgets/upload", """{"ok":true,"file":{"ref":"files/photo.jpg","name":"photo.jpg","size":3,"mime":"image/jpeg","at":1766145600000,"path":"files/photo.jpg"}}""")
        var last = 0f
        val f = CrundiClient(t).widgets.upload("crundi", "tp", "photo.jpg", "image/jpeg", byteArrayOf(1, 2, 3)) { last = it }
        assertEquals("files/photo.jpg", f.ref)
        assertEquals(3L, f.size)
        assertEquals(1f, last, 0f)
        val r = t.requests.single()
        assertEquals("POST", r.method)
        assertEquals("/api/widgets/upload", r.path)
        assertTrue(r.slow)
        val body = Json.parseToJsonElement(String(t.lastUpload!!)).jsonObject
        assertEquals("crundi", body["project"]!!.jsonPrimitive.content)
        assertEquals("tp", body["id"]!!.jsonPrimitive.content)
        assertEquals("photo.jpg", body["name"]!!.jsonPrimitive.content)
        assertEquals("image/jpeg", body["mime"]!!.jsonPrimitive.content)
        assertEquals("AQID", body["data"]!!.jsonPrimitive.content)
    }

    @Test fun anUploadRefusedSaysTheServersWords() = runBlocking {
        val t = FakeTransport().on("POST /api/widgets/upload", """{"ok":false,"error":"This widget keeps no more than 50 MB."}""", status = 413)
        try { CrundiClient(t).widgets.upload("crundi", "tp", "big.bin", "application/octet-stream", ByteArray(4)); fail() } catch (e: ApiException) {
            assertEquals(413, e.status)
            assertTrue(e.message!!.contains("50 MB"))
        }
    }

    @Test fun fileGetsTheWidgetsOwnFile() = runBlocking {
        val png = byteArrayOf(-119, 80, 78, 71)
        val t = FakeTransport().on("GET /api/widgets/file") { ApiResponse(200, "", mapOf("Content-Type" to "image/png"), png) }
        assertArrayEquals(png, CrundiClient(t).widgets.file("crundi", "tp", "./out/chart.png"))
        val r = t.requests.single()
        assertEquals(mapOf("project" to "crundi", "id" to "tp", "path" to "./out/chart.png", "download" to null), r.query)
        assertEquals("*/*", r.headers["Accept"])
    }

    @Test fun aTextFileComesBackAsItsBytes() = runBlocking {
        val t = FakeTransport().on("GET /api/widgets/file") { ApiResponse(200, "a,b\n1,2\n", mapOf("Content-Type" to "text/csv")) }
        assertEquals("a,b\n1,2\n", String(CrundiClient(t).widgets.file("crundi", "tp", "files/rows.csv")))
    }

    @Test fun aRefusedFileFailsInTheServersWords() = runBlocking {
        val t = FakeTransport().on("GET /api/widgets/file", """{"ok":false,"error":"Outside the widget's folder."}""", status = 403)
        try { CrundiClient(t).widgets.file("crundi", "tp", "../../etc/passwd"); fail() } catch (e: ApiException) {
            assertEquals(403, e.status)
            assertEquals("Outside the widget's folder.", e.message)
        }
    }

    @Test fun fileSizeIsAHead() = runBlocking {
        val t = FakeTransport().on("HEAD /api/widgets/file") { ApiResponse(200, "", mapOf("Content-Length" to "48213")) }
        assertEquals(48213L, CrundiClient(t).widgets.fileSize("crundi", "tp", "files/a.mp3"))
        assertEquals("HEAD", t.requests.single().method)
        val none = FakeTransport().on("HEAD /api/widgets/file") { ApiResponse(200, "") }
        assertNull(CrundiClient(none).widgets.fileSize("crundi", "tp", "files/a.mp3"))
    }

    @Test fun fileUrlIsWidgetScopedAndEncoded() {
        assertEquals("/api/widgets/file?project=crundi&id=tp&path=.%2Fout%2Fmy%20chart.png", fileUrl("crundi", "tp", "./out/my chart.png"))
        assertEquals("/api/widgets/file?project=_global&id=tp&path=files%2Fa.csv&download=1", fileUrl("_global", "tp", "files/a.csv", download = true))
    }

    // ─── The feed ───

    private fun runtime() = NativeRuntime(NativeDoc.fromManifest(manifest), NativeContext("dock", true), 0L, ZoneId.of("UTC")) { 0L }

    @Test fun theFeedDeliversEachSourceAndTheStore() {
        val rt = runtime()
        val store = Json.parseToJsonElement("""{"seen":3}""").jsonObject
        NativeFeed.apply(rt, WidgetData(mapOf("task" to WidgetValue(JsonPrimitive(5)), "logs" to WidgetValue(error = "no such file")), store))
        assertEquals(JsonPrimitive(5), rt.source("task"))
        assertEquals("no such file", rt.sourceError("logs"))
        assertEquals(3L, rt.store("seen")!!.jsonPrimitive.long)
        // Values only (a `data` answer): the store stays as it was.
        NativeFeed.apply(rt, WidgetData(mapOf("task" to WidgetValue(JsonPrimitive(6)))))
        assertEquals(JsonPrimitive(6), rt.source("task"))
        assertEquals(3L, rt.store("seen")!!.jsonPrimitive.long)
    }

    @Test fun theFeedFollowsTheServersEvents() = runBlocking {
        NativeDocCache.clear()
        var task = 1
        var seen = 0
        val t = FakeTransport().on("GET /api/widgets/data") { r ->
            if (r.query["storeOnly"] == "1") ApiResponse(200, """{"ok":true,"store":{"seen":$seen}}""")
            else ApiResponse(200, """{"ok":true,"data":{"task":{"value":$task}},"store":{"seen":$seen}}""")
        }
        val api = CrundiClient(t)
        val rt = runtime()
        NativeDocCache.put("crundi", "tp", native)
        val job = launch { NativeFeed.run(rt, api, "crundi", "tp") }
        withTimeout(5_000) { while (rt.source("task") != JsonPrimitive(1)) delay(20) }
        while (t.eventListeners == 0) delay(20)
        // Another widget's change touches nothing.
        task = 9
        t.pushEvent("widget", """{"project":"crundi","id":"other","kind":"data","source":"task"}""")
        task = 2
        t.pushEvent("widget", """{"project":"crundi","id":"tp","kind":"data","source":"task"}""")
        withTimeout(5_000) { while (rt.source("task") != JsonPrimitive(2)) delay(20) }
        seen = 4
        t.pushEvent("widget", """{"project":"crundi","id":"tp","kind":"store"}""")
        withTimeout(5_000) { while (rt.store("seen") != JsonPrimitive(4)) delay(20) }
        // The frame's cache keeps the last of both, for the next time it is drawn.
        val kept = NativeDocCache.get("crundi", "tp")!!.data
        assertEquals(JsonPrimitive(2), kept.data["task"]!!.value)
        assertEquals(JsonPrimitive(4), kept.store!!["seen"])
        job.cancel()
        NativeDocCache.clear()
    }

    // ─── Mute ───

    @Test fun aMuteIsKeptUnderTheWidgetsOwnProject() {
        assertEquals("_global", muteScope(Widget("tp", project = "_global"), "crundi"))
        assertEquals("crundi", muteScope(Widget("tp"), "crundi"))
        WidgetMutes.set(null, "crundi", "tp", true)
        assertTrue(WidgetMutes.muted(null, "crundi", "tp"))
        assertFalse(WidgetMutes.muted(null, "crundi", "other"))
        WidgetMutes.set(null, "crundi", "tp", false)
        assertFalse(WidgetMutes.muted(null, "crundi", "tp"))
    }

    @Test fun theFramesNamesAndPadding() {
        assertEquals("chip", nativeFrameName("chipbar"))
        assertEquals("dock", nativeFrameName("dock"))
    }
}
