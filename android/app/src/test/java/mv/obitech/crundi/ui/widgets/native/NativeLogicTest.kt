package mv.obitech.crundi.ui.widgets.native

import java.io.File
import java.time.ZoneId
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.model.NativeDoc
import mv.obitech.crundi.ui.icons.IconPaths
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume
import org.junit.Test

/**
 * The renderer's pure parts against the shared fixtures, case for case with the server's src/widget-native.js
 * and the web's renderer: formats, binding, layout and the graph's layout; then the store's saving states (O11),
 * the table's CSV, the inputs' checks, the components the schema allows and the copies of the fixtures.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class NativeLogicTest {
    private fun j(v: JsonElement?) = v ?: JsonNull

    private fun same(expect: JsonElement?, got: JsonElement?): Boolean = NativeBind.same(j(expect), j(got))

    // ─── formats.json ───

    @Test fun formatsMatchTheFixture() {
        val f = NativeFixtures.obj("formats.json")
        val now = NativeFixtures.epoch(f["now"]!!.jsonPrimitive.content)
        val ctx = JsonCtx(now = now, zone = ZoneId.of(f["zone"]!!.jsonPrimitive.content))
        val wrong = f["cases"]!!.jsonArray.map { it.jsonObject }.mapNotNull { c ->
            val got = NativeBind.format(c["value"]?.takeIf { it != JsonNull }, c["format"]!!.jsonPrimitive.content, ctx)
            val want = c["expect"]!!.jsonPrimitive.content
            if (got == want) null else "${c["value"]} | ${c["format"]}: want \"$want\", got \"$got\""
        }
        assertTrue(wrong.joinToString("\n"), wrong.isEmpty())
    }

    // ─── bind.json ───

    private fun bindCtx(): BindCtx {
        val b = NativeFixtures.obj("bind.json")
        val c = b["context"]!!.jsonObject
        val data = c["data"]!!.jsonObject
        return JsonCtx(
            data = data.mapValues { (_, v) -> v.jsonObject["value"] },
            errors = data.mapNotNull { (k, v) -> (v.jsonObject["error"] as? JsonPrimitive)?.content?.let { k to it } }.toMap(),
            storeObj = c["store"]!!.jsonObject,
            storeDefaults = c["storeDefaults"]!!.jsonObject,
            stateObj = c["state"]!!.jsonObject,
            now = NativeFixtures.epoch(b["now"]!!.jsonPrimitive.content),
            zone = ZoneId.of(b["zone"]!!.jsonPrimitive.content),
            row = c["row"],
            index = c["index"]!!.jsonPrimitive.int,
        )
    }

    private fun cases(name: String) = NativeFixtures.obj("bind.json")[name]!!.jsonArray.map { it.jsonObject }

    @Test fun pathsMatchTheFixture() {
        val ctx = bindCtx()
        for (c in cases("paths")) {
            val got = NativeBind.readPath(c["path"]!!.jsonPrimitive.content, ctx)
            if (c["missing"]?.jsonPrimitive?.content == "true") assertTrue("${c["path"]} reads nothing, got $got", got == null || got == JsonNull)
            else assertTrue("${c["path"]}: want ${c["expect"]}, got $got", same(c["expect"], got))
        }
    }

    @Test fun templatesMatchTheFixture() {
        val ctx = bindCtx()
        for (c in cases("templates")) assertEquals(c["template"].toString(), c["expect"]!!.jsonPrimitive.content, NativeBind.renderTemplate(c["template"]!!.jsonPrimitive.content, ctx))
    }

    @Test fun valuesMatchTheFixture() {
        val ctx = bindCtx()
        for (c in cases("values")) {
            if (c["asText"]?.jsonPrimitive?.content == "true") assertEquals(c["value"].toString(), c["expect"]!!.jsonPrimitive.content, NativeBind.evalText(c["value"], ctx))
            else { val got = NativeBind.evalValue(c["value"], ctx); assertTrue("${c["value"]}: want ${c["expect"]}, got $got", same(c["expect"], got)) }
        }
    }

    @Test fun conditionsMatchTheFixture() {
        val ctx = bindCtx()
        for (c in cases("conds")) assertEquals(c["cond"].toString(), c["expect"]!!.jsonPrimitive.content == "true", NativeBind.evalCond(c["cond"], ctx))
    }

    @Test fun tonesMatchTheFixture() {
        val ctx = bindCtx()
        for (c in cases("tones")) assertEquals(c["tone"].toString(), c["expect"]!!.jsonPrimitive.content, NativeBind.resolveTone(c["tone"], ctx, "default"))
    }

    @Test fun literalsMatchTheFixture() {
        val ctx = bindCtx()
        for (c in cases("literals")) { val got = NativeBind.evalLiteral(c["literal"], ctx); assertTrue("${c["literal"]}: got $got", same(c["expect"], got)) }
    }

    /** A prompt's, a command's or a line's words: a missing value is "" ("–" is for display only, F217). */
    @Test fun payloadTextsMatchTheFixture() {
        val ctx = bindCtx()
        for (c in cases("payloadTexts")) assertEquals(c["text"].toString(), c["expect"]!!.jsonPrimitive.content, NativeBind.evalPayloadText(c["text"], ctx))
    }

    // ─── layout.json ───

    private fun layout(name: String) = NativeFixtures.obj("layout.json")[name]!!.jsonArray.map { it.jsonObject }
    private fun JsonObject.f(k: String) = this[k]!!.jsonPrimitive.content.toFloat()

    @Test fun widthClassesMatchTheFixture() {
        for (c in layout("widthClass")) assertEquals(c.toString(), c["expect"]!!.jsonPrimitive.content, NativeLayout.widthClass(c.f("width")).name.lowercase())
    }

    @Test fun responsiveValuesMatchTheFixture() {
        for (c in layout("resolve")) {
            val cls = WidthClass.entries.first { it.name.equals(c["class"]!!.jsonPrimitive.content, ignoreCase = true) }
            assertTrue(c.toString(), same(c["expect"], NativeLayout.resolve(c["value"], cls)))
        }
    }

    @Test fun gridColumnsMatchTheFixture() {
        for (c in layout("gridColumns")) {
            val got = NativeLayout.gridColumns(c.f("width"), c["columns"], c["min"]?.jsonPrimitive?.content?.toDouble() ?: 140.0, c["gap"], c["count"]?.jsonPrimitive?.int)
            assertEquals(c.toString(), c["expect"]!!.jsonPrimitive.int, got)
        }
    }

    @Test fun splitsTablesChartsAndMetricsMatchTheFixture() {
        for (c in layout("splitStacked")) assertEquals(c.toString(), c["expect"]!!.jsonPrimitive.content == "true", NativeLayout.splitStacked(c.f("width"), c["stackBelow"]?.jsonPrimitive?.content?.toDouble() ?: 600.0))
        for (c in layout("tableAsList")) assertEquals(c.toString(), c["expect"]!!.jsonPrimitive.content == "true", NativeLayout.tableAsList(c.f("width"), c["columnsShown"]!!.jsonPrimitive.int, c["narrowAs"]?.jsonPrimitive?.content ?: "list"))
        for (c in layout("chartHeight")) assertEquals(c.toString(), c["expect"]!!.jsonPrimitive.int, NativeLayout.chartHeight(c.f("width"), c["height"]))
        for (c in layout("metricSize")) assertEquals(c.toString(), c["expect"]!!.jsonPrimitive.content, NativeLayout.metricSize(c["size"], c.f("width"), c["inGrid"]?.jsonPrimitive?.content == "true"))
    }

    // ─── graph-layout.json ───

    @Test fun graphLayoutsMatchTheFixtureExactly() {
        for (g in NativeFixtures.obj("graph-layout.json")["graphs"]!!.jsonArray.map { it.jsonObject }) {
            val nodes = g["nodes"]!!.jsonArray.map { it.jsonObject }.map { n -> GraphNodeIn(n.s("id")!!, n.s("title").orEmpty(), n.s("sub").orEmpty(), n.s("tone")?.takeIf { it != "default" }) }
            val edges = g["edges"]!!.jsonArray.map { it.jsonObject }.map { e -> GraphEdgeIn(e.s("from")!!, e.s("to")!!, e.s("label")) }
            val got = NativeGraphLayout.layout(nodes, edges, g.s("direction") ?: "lr")
            val want = g["expect"]!!.jsonObject
            val name = g.s("name")
            assertEquals("$name width", want["width"]!!.jsonPrimitive.int, got.width)
            assertEquals("$name height", want["height"]!!.jsonPrimitive.int, got.height)
            val wn = want["nodes"]!!.jsonArray.map { it.jsonObject }.map { n -> GraphNodeOut(n.s("id")!!, n["x"]!!.jsonPrimitive.int, n["y"]!!.jsonPrimitive.int, n["w"]!!.jsonPrimitive.int, n["h"]!!.jsonPrimitive.int, n["layer"]!!.jsonPrimitive.int) }
            assertEquals("$name nodes", wn, got.nodes)
            val we = want["edges"]!!.jsonArray.map { it.jsonObject }.map { e ->
                GraphEdgeOut(e.s("from")!!, e.s("to")!!, e.s("label"), e["points"]!!.jsonArray.map { p -> p.jsonArray[0].jsonPrimitive.content.toDouble() to p.jsonArray[1].jsonPrimitive.content.toDouble() })
            }
            assertEquals("$name edges", we, got.edges)
        }
    }

    // ─── saving (O11) ───

    @Test fun aQuickSaveShowsNothing() {
        val scope = TestScope(StandardTestDispatcher())
        val s = FieldSave(scope) { scope.testScheduler.currentTime }
        s.save { delay(100); null }
        scope.advanceTimeBy(399); scope.runCurrent()
        assertEquals(SaveStatus.Idle, s.status.value)
        scope.advanceTimeBy(5000); scope.runCurrent()
        assertEquals(SaveStatus.Idle, s.status.value)
    }

    @Test fun aSlowSaveShowsSavingThenSavedForThreeSeconds() {
        val scope = TestScope(StandardTestDispatcher())
        val s = FieldSave(scope) { scope.testScheduler.currentTime }
        s.save { delay(900); null }
        scope.advanceTimeBy(399); scope.runCurrent()
        assertEquals(SaveStatus.Idle, s.status.value)
        scope.advanceTimeBy(2); scope.runCurrent()
        assertEquals(SaveStatus.Saving, s.status.value)
        assertEquals("Saving…", saveWords(s.status.value))
        scope.advanceTimeBy(600); scope.runCurrent()
        assertEquals(SaveStatus.Saved, s.status.value)
        assertEquals("Saved", saveWords(s.status.value))
        // Saved at 900 ms: it stays until 3900.
        scope.advanceTimeBy(2800); scope.runCurrent()
        assertEquals(SaveStatus.Saved, s.status.value)
        scope.advanceTimeBy(200); scope.runCurrent()
        assertEquals(SaveStatus.Idle, s.status.value)
    }

    @Test fun anEditEndsSavedAndAFailureKeepsItsReasonForRetry() {
        val scope = TestScope(StandardTestDispatcher())
        val s = FieldSave(scope) { scope.testScheduler.currentTime }
        s.save { delay(500); null }
        scope.advanceTimeBy(600); scope.runCurrent()
        assertEquals(SaveStatus.Saved, s.status.value)
        s.edited()
        assertEquals(SaveStatus.Idle, s.status.value)
        var tries = 0
        s.save { tries++; "the server cannot be reached" }
        scope.runCurrent()
        assertEquals(SaveStatus.Failed("the server cannot be reached"), s.status.value)
        assertEquals("Not saved: the server cannot be reached", saveFailedWords("the server cannot be reached"))
        s.edited()
        assertTrue("a failure stays until the next save", s.status.value is SaveStatus.Failed)
        s.retry(); scope.runCurrent()
        assertEquals(2, tries)
    }

    @Test fun theLastWriteWins() {
        val scope = TestScope(StandardTestDispatcher())
        val s = FieldSave(scope) { scope.testScheduler.currentTime }
        val written = mutableListOf<String>()
        s.save { delay(300); written += "a"; null }
        scope.advanceTimeBy(100); scope.runCurrent()
        s.save { delay(300); written += "b"; null }
        scope.advanceTimeBy(1000); scope.runCurrent()
        assertEquals(listOf("b"), written)
    }

    @Test fun aFocusedEditedFieldKeepsItsOwnText() {
        assertEquals("mine", shownText("theirs", "mine", focused = true, dirty = true))
        assertEquals("theirs", shownText("theirs", "mine", focused = true, dirty = false))
        assertEquals("theirs", shownText("theirs", "mine", focused = false, dirty = true))
        // Only standing in it: another device's value waits until it is left.
        assertEquals("mine", shownText("theirs", "mine", focused = true, dirty = false, standing = true))
        assertEquals("theirs", shownText("theirs", "mine", focused = false, dirty = false, standing = true))
        assertEquals("1,000", shownText("1000", "1,000", focused = false, dirty = false, same = true))
    }

    @Test fun aCallThatNeverGotThereSaysSoAndNeverAnExceptionsText() {
        val offline = "the server cannot be reached"
        assertEquals(offline, NativeWords.why(mv.obitech.crundi.api.ApiException(0, "Failed to connect to /10.0.0.1:443")))
        assertEquals(offline, NativeWords.why(java.net.UnknownHostException("Unable to resolve host")))
        assertEquals(offline, NativeWords.why(java.net.SocketTimeoutException("timeout")))
        assertEquals("The key is too long", NativeWords.why(mv.obitech.crundi.api.ApiException(400, "The key is too long.")))
    }

    @Test fun storePathsSplitAndSetInPlace() {
        assertEquals(Triple("store", "form", listOf("name")), splitBind("store.form.name"))
        val next = setIn(JsonObject(mapOf("name" to JsonPrimitive("Ada"), "qty" to JsonPrimitive(3))), listOf("name"), JsonPrimitive("Bo"))
        assertEquals("""{"name":"Bo","qty":3}""", next.toString())
    }

    @Test fun aStoreWriteSendsTheTopKeyAndASameValueIsNotSentAgain() {
        val doc = NativeDoc.fromManifest(JsonObject(mapOf("view" to JsonObject(mapOf("type" to JsonPrimitive("text"), "text" to JsonPrimitive("x"))))))
        val rt = NativeRuntime(doc, NativeContext(), 0, ZoneId.of("UTC")) { 0 }
        val calls = mutableListOf<JsonObject>()
        rt.host = object : NativeHost by NoHost {
            override suspend fun call(op: String, args: JsonObject): NativeResult { calls += args; return NativeResult(true) }
        }
        kotlinx.coroutines.runBlocking { rt.setBind("store.form.name", JsonPrimitive("Ada")) }
        assertEquals("""{"key":"form","value":{"name":"Ada"}}""", calls.single().toString())
        assertEquals(JsonPrimitive("Ada"), NativeBind.readPath("store.form.name", rt))
    }

    // ─── a failure after earlier steps did their part (F215, the web's stepsDone/stepWords) ───

    private fun stepsRun(actions: String, done: List<String> = emptyList(), failOn: Set<String> = setOf("prompt")): NativeRuntime.StepFailure? {
        val doc = NativeDoc.fromManifest(JsonObject(mapOf("view" to JsonObject(mapOf("type" to JsonPrimitive("text"), "text" to JsonPrimitive("x"))))))
        val rt = NativeRuntime(doc, NativeContext(), 0, ZoneId.of("UTC")) { 0 }
        rt.host = object : NativeHost by NoHost {
            override suspend fun call(op: String, args: JsonObject) =
                if (op in failOn) NativeResult(false, "no chat to tell") else NativeResult(true)
        }
        return kotlinx.coroutines.runBlocking { rt.runSteps(kotlinx.serialization.json.Json.parseToJsonElement(actions), rt, null, done) }
    }

    @Test fun aSaveThenAFailedPromptSaysWhatWasDone() {
        val f = stepsRun("""[{"kind":"set","key":"store.note","value":"hi"},{"kind":"prompt","text":"x"}]""")!!
        assertEquals("no chat to tell", f.error)
        assertEquals("Saved, but could not tell the chat: no chat to tell", f.line)
        // The web's own example: each done step once, joined "A, B and C", the first letter a capital.
        assertEquals("Saved, told Claude and ran note, but could not tell the chat: no chat to tell", stepsRun(
            """[{"kind":"set","key":"store.a","value":1},{"kind":"set","key":"store.b","value":2},{"kind":"emit","name":"x"},
               {"kind":"run","name":"note"},{"kind":"prompt","text":"x"}]""")!!.line)
        // A form's own save counts as "saved".
        assertEquals("Saved and told Claude, but could not tell the chat: no chat to tell",
            stepsRun("""[{"kind":"emit","name":"x"},{"kind":"prompt","text":"x"}]""", done = listOf("saved"))!!.line)
        // A repeat is said once wherever it comes (F232): a form's save, a run, then a set is "Saved and ran note".
        assertEquals("Saved and ran note, but could not tell the chat: no chat to tell", stepsRun(
            """[{"kind":"run","name":"note"},{"kind":"set","key":"store.a","value":1},{"kind":"prompt","text":"x"}]""", done = listOf("saved"))!!.line)
    }

    @Test fun aFailureWithNothingDoneFirstKeepsTheOldLine() {
        val f = stepsRun("""{"kind":"prompt","text":"x"}""")!!
        assertNull(f.line)
        assertEquals("Could not do that: no chat to tell", f.line ?: NativeWords.failed(f.error))
        assertEquals("Could not send the order: no chat to tell", NativeWords.formFailed("Send the order", f.error))
        // A step that keeps or sends nothing (a sort) is not "done".
        assertNull(stepsRun("""[{"kind":"sort","table":"t","by":"name"},{"kind":"prompt","text":"x"}]""")!!.line)
        assertNull(stepsRun("""[{"kind":"set","key":"store.a","value":1},{"kind":"emit","name":"x"}]"""))
    }

    @Test fun aRunNamesItsAction() {
        assertEquals("Saved, but could not run build: no chat to tell",
            stepsRun("""[{"kind":"set","key":"store.a","value":1},{"kind":"run","name":"build"}]""", failOn = setOf("action"))!!.line)
        assertEquals("Ran the action, but could not tell the chat: no chat to tell", stepsRun("""[{"kind":"run"},{"kind":"prompt","text":"x"}]""")!!.line)
        assertEquals("ran note" to "run note", NativeWords.stepWords("run", "note"))
        assertEquals("downloaded it" to "download it", NativeWords.stepWords("download", null))
        assertEquals("" to "copy it", NativeWords.stepWords("copy", null))
        assertEquals("" to "open the link", NativeWords.stepWords("link", null))
        assertEquals("Saved, ran a and told Claude", NativeWords.stepsDone(listOf("saved", "ran a", "told Claude")))
    }

    @Test fun aCsvCellAFormulaWouldRunStartsWithAQuote() {
        assertEquals("'=SUM(A1:A2)", TableExport.safe("=SUM(A1:A2)"))
        assertEquals("'@cmd", TableExport.safe("@cmd"))
        assertEquals("'+cmd|' /C calc'!A0", TableExport.safe("+cmd|' /C calc'!A0"))
        assertEquals("'-2+3", TableExport.safe("-2+3"))
        assertEquals("'\tx", TableExport.safe("\tx"))
        assertEquals("'\rx", TableExport.safe("\rx"))
        // Figures stay figures.
        for (v in listOf("-4", "+12%", "-\$1,250.00", "-3.5", "+1.2k", "-12 MB", "-€40", "-0.4 B")) assertEquals(v, TableExport.safe(v))
        assertEquals("plain", TableExport.safe("plain"))
        assertEquals("a=b", TableExport.safe("a=b"))
        // Quoting comes after the guard, header row included.
        assertEquals("'=x,\"'-a,b\"\r\n-4,ok\r\n", TableExport(listOf("=x", "-a,b"), listOf(listOf("-4", "ok"))).csv())
    }

    // ─── downloads ───

    /** One safe-name rule for a download and a capture (F253), row for row with the shared safe-names.json. */
    @Test fun aFileNameIsTheSharedSafeName() {
        val rows = NativeFixtures.obj("safe-names.json")["names"]!!.jsonArray.map { it.jsonObject }
        assertTrue(rows.size >= 10)
        val wrong = rows.mapNotNull { r ->
            val inp = r["in"]!!.jsonPrimitive.content; val out = r["out"]!!.jsonPrimitive.content
            val d = NativeDownload.fileName(inp); val c = Capture.safeName(inp)
            if (d == out && c == out) null else "\"$inp\": want \"$out\", download \"$d\", capture \"$c\""
        }
        assertTrue(wrong.joinToString("\n"), wrong.isEmpty())
        // Beyond the fixture: a path never climbs, and a long name with no extension is cut to 80.
        assertEquals("_.._etc_passwd", Capture.safeName("/../etc/passwd"))
        assertEquals(80, NativeDownload.fileName("z".repeat(200)).length)
    }

    @Test fun shareFoldersGoOnlyOnceAnHourOld() {
        val root = java.nio.file.Files.createTempDirectory("cru").toFile()
        try {
            val now = System.currentTimeMillis()
            val old = File(root, "w1").apply { mkdirs(); File(this, "a.csv").writeText("x"); setLastModified(now - NativeDownload.SHARE_KEEP_MS - 60_000) }
            val fresh = File(root, "w2").apply { mkdirs(); File(this, "b.csv").writeText("y"); setLastModified(now - 60_000) }
            val other = File(root, "clip").apply { mkdirs(); setLastModified(now - NativeDownload.SHARE_KEEP_MS * 3) }
            NativeDownload.dropOldShares(root, now)
            assertFalse(old.exists()); assertTrue(fresh.exists()); assertTrue(other.exists())
        } finally { root.deleteRecursively() }
    }

    @Test fun aDonutsHoleShowsTheSumOnlyWhenAskedAndNeverOfPercentages() {
        fun pie(extra: String) = NChartData.model(kotlinx.serialization.json.Json.parseToJsonElement(
            """{"kind":"pie","slices":[{"label":"a","value":2},{"label":"b","value":3}]$extra}""").jsonObject, JsonCtx())
        assertFalse(NChartData.holeShowsTotal(pie("")))
        assertTrue(NChartData.holeShowsTotal(pie(""","total":true""")))
        assertFalse(NChartData.holeShowsTotal(pie(""","total":true,"format":"pct"""")))
        assertFalse(NChartData.holeShowsTotal(pie(""","total":true,"format":"pct1"""")))
    }

    @Test fun aTableIsCsvWithRfc4180QuotingAndCrlf() {
        val t = TableExport(listOf("Name", "Note"), listOf(listOf("web-1", "a, b"), listOf("web-\"2\"", null), listOf("x", "two\nlines")))
        assertEquals("Name,Note\r\nweb-1,\"a, b\"\r\n\"web-\"\"2\"\"\",\r\nx,\"two\nlines\"\r\n", t.csv())
        assertFalse("no BOM", t.csv().startsWith("﻿"))
        val json = kotlinx.serialization.json.Json.parseToJsonElement(t.json()).jsonArray
        assertEquals(JsonNull, json[1].jsonObject["Note"])
        assertEquals("a, b", json[0].jsonObject["Note"]!!.jsonPrimitive.content)
    }

    @Test fun downloadNamesComeFromWhereTheFileIs() {
        val ctx = JsonCtx(data = mapOf("demo" to JsonObject(emptyMap())))
        fun name(from: String, n: String? = null) = NativeDownload.nameOf(kotlinx.serialization.json.Json.parseToJsonElement("""{"from":$from${if (n != null) ""","name":"$n"""" else ""}}""").jsonObject, ctx)
        assertEquals("build.log", name("""{"path":"./logs/build.log"}"""))
        assertEquals("orders.csv", name("""{"table":"orders"}"""))
        assertEquals("spark.png", name("""{"chart":"spark","as":"png"}"""))
        assertEquals("rows.json", name("""{"data":"demo.rows"}""", "rows.json"))
        assertEquals("demo.json", name("""{"data":"demo.rows"}"""))
        assertEquals("text/csv", NativeDownload.mimeOf("orders.csv"))
    }

    // ─── inputs ───

    private fun input(vararg kv: Pair<String, Any>) = JsonObject(kv.associate { (k, v) -> k to (if (v is Number) JsonPrimitive(v) else if (v is Boolean) JsonPrimitive(v) else JsonPrimitive(v.toString())) })

    @Test fun inputChecksUseTheSharedWords() {
        assertEquals("Fill this in first", checkInput(input("required" to true), JsonPrimitive("")))
        assertNull("spaces are not blank, as on the web", checkInput(input("required" to true), JsonPrimitive("  ")))
        assertNull(checkInput(input("required" to false), JsonNull))
        assertEquals("Enter a number", checkInput(input("kind" to "number"), JsonPrimitive("abc")))
        assertEquals("Enter a number from 1 to 10", checkInput(input("kind" to "number", "min" to 1, "max" to 10), JsonPrimitive("11")))
        assertEquals("At least 3 characters", checkInput(input("minLength" to 3), JsonPrimitive("ab")))
        assertEquals("Enter an email address", checkInput(input("kind" to "email"), JsonPrimitive("ada")))
        assertEquals("Enter a web address (https://…)", checkInput(input("kind" to "url"), JsonPrimitive("ftp://x")))
        assertEquals("Your words", checkInput(input("required" to true, "error" to "Your words"), JsonPrimitive("")))
        assertNull(checkInput(input("kind" to "email"), JsonPrimitive("ada@example.com")))
        assertEquals("This is not in the right form", checkInput(input("pattern" to "[a-z]+"), JsonPrimitive("abc1")))
        assertNull("a pattern matches the whole value", checkInput(input("pattern" to "[a-z]+"), JsonPrimitive("abc")))
        assertEquals("At most 2 characters", checkInput(input("maxLength" to 2), JsonPrimitive("\uD835\uDC00\uD835\uDC00\uD835\uDC00")))
        assertNull("characters, not UTF-16 units", checkInput(input("maxLength" to 2), JsonPrimitive("\uD835\uDC00\uD835\uDC00")))
        assertEquals("Enter a number of at least 0.5", checkInput(input("kind" to "number", "min" to 0.5), JsonPrimitive("0")))
        assertEquals("Enter a number of at most 9", checkInput(input("kind" to "number", "max" to 9), JsonPrimitive("10")))
        // The other kinds' blank words, as the web's checkValue.
        for (k in listOf("choice", "rating", "color", "date", "switch")) assertEquals(k, "Choose one first", checkValue(input("required" to true), k, null))
        for (k in listOf("file", "draw", "camera", "mic")) assertEquals(k, "Add one first", checkValue(input("required" to true), k, null))
        assertEquals("Fill this in first", checkValue(input("required" to true), "stepper", null))
        assertEquals("Choose one first", checkValue(input("required" to true), "switch", JsonPrimitive(false)))
        assertEquals("Choose one first", checkValue(input("required" to true), "rating", JsonPrimitive(0)))
        assertEquals("Enter a number from 1 to 5", checkValue(input("min" to 1, "max" to 5), "stepper", JsonPrimitive(7)))
    }

    @Test fun dateFieldsSayWhatIsChosenAsTheWebDoes() {
        for (kind in listOf("date", "time", "datetime")) assertEquals("Not set", dateWords(kind, "").text)
        assertEquals("Wed 9 Sep 2026", dateWords("date", "2026-09-09").text)
        assertEquals("14:05", dateWords("time", "14:05").text)
        assertEquals("Sat 19 Dec 2026, 14:05", dateWords("datetime", "2026-12-19T14:05").text)
        assertEquals("next week", dateWords("date", "next week").text)
    }

    /** Copies of one widget hear the same change: the shared fixture says how often a rule has played after each step. */
    @Test fun aWhenRuleSpeaksOnceForAllCopies() {
        fun doc(cond: String) = NativeDoc.fromManifest(JsonObject((NativeFixtures.obj("components/text.json")["manifest"] as JsonObject) +
            mapOf("when" to kotlinx.serialization.json.Json.parseToJsonElement("""[{"if":"$cond","do":{"kind":"speak","text":"Now"}}]"""))))
        val wrong = mutableListOf<String>()
        for (case in NativeFixtures.obj("when.json")["cases"]!!.jsonArray.map { it.jsonObject }) {
            val name = case["name"]!!.jsonPrimitive.content
            var said = 0
            val host = object : NativeHost by NoHost { override suspend fun speak(text: String): Boolean { said++; return true } }
            val copies = HashMap<String, NativeRuntime>()
            fun give(rt: NativeRuntime, source: String, v: JsonObject) = rt.data(source, v["value"], rev = v["rev"]?.jsonPrimitive?.int ?: 0)
            case["steps"]!!.jsonArray.map { it.jsonObject }.forEachIndexed { i, s ->
                val copy = s["copy"]!!.jsonPrimitive.content
                s["open"]?.jsonObject?.let { o ->
                    val rt = NativeRuntime(doc(case["if"]!!.jsonPrimitive.content), NativeContext(), 0, ZoneId.of("UTC"), "p/$name") { 0 }
                    rt.host = host; rt.scope = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Unconfined)
                    for ((k, v) in o["data"]!!.jsonObject) give(rt, k, v.jsonObject)
                    rt.storeAll(o["store"]?.jsonObject); rt.primed()
                    copies[copy] = rt
                }
                val rt = copies[copy]!!
                s["data"]?.jsonObject?.let { give(rt, it["name"]!!.jsonPrimitive.content, it) }
                s["store"]?.jsonObject?.let { rt.storeAll(it) }
                if (s.containsKey("close")) rt.closed()
                val want = s["plays"]!!.jsonPrimitive.int
                if (said != want) wrong += "$name, step ${i + 1}: played $said, not $want"
            }
            for (rt in copies.values) if (!rt.closed) rt.closed()
        }
        assertTrue(wrong.joinToString("\n"), wrong.isEmpty())
    }

    /** What a file field takes, by the shared rules. */
    @Test fun aFileFieldTakesWhatTheSharedRulesSay() {
        val f = NativeFixtures.obj("file-rules.json")
        for (k in f["kinds"]!!.jsonArray.map { it.jsonArray }) {
            val (accept, name, type) = k.take(3).map { it.jsonPrimitive.content }
            assertEquals(k.toString(), k[3].jsonPrimitive.content == "true", Capture.accepts(accept, name, type))
        }
        for (z in f["sizes"]!!.jsonArray.map { it.jsonArray })
            assertEquals(z.toString(), z[3].jsonPrimitive.contentOrNull, Capture.tooLarge(Capture.kindOf("", z[1].jsonPrimitive.content), z[0].jsonPrimitive.contentOrNull?.toLong(), z[2].jsonPrimitive.content.toLong()))
        val no = f["refused"]!!.jsonObject
        assertEquals(no["kind"]!!.jsonPrimitive.content, NativeWords.NOT_A_KIND); assertEquals(no["unread"]!!.jsonPrimitive.content, NativeWords.UNREAD)
    }

    @Test fun busyButtonsSayTheirVerb() {
        assertEquals("Sending…", busyLabel("Send"))
        assertEquals("Saving…", busyLabel("Save changes"))
        assertEquals("Running…", busyLabel("Run tests"))
        assertEquals("Playing…", busyLabel("Play the chime"))
        assertEquals("Copying…", busyLabel("Copy"))
    }

    /** The shared button sample's labels are verbs, so its Busy state reads as a verb on both clients (F72). */
    @Test fun theButtonSampleBusyWordsAreVerbs() {
        val labels = mutableListOf<String>()
        fun walk(e: JsonElement?) {
            when (e) {
                is JsonObject -> { if (e["type"]?.jsonPrimitive?.content == "button") e["label"]?.jsonPrimitive?.content?.let(labels::add); e.values.forEach(::walk) }
                is JsonArray -> e.forEach(::walk)
                else -> {}
            }
        }
        walk(NativeFixtures.obj("components/button.json")["manifest"])
        assertEquals(listOf("Saving…", "Copying…", "Opening…", "Deleting…", "Toggling…", "Listing…", "Sending…", "Switching…"), labels.map(::busyLabel))
    }

    /** A kept recording's row reads its length before its size, joined by " · " (the web's rowOf). */
    @Test fun aKeptRecordingReadsItsLengthThenItsSize() {
        assertEquals("0:12 · " + Capture.bytesText(49152), Capture.recordingText(12.4, 49152))
        assertEquals("1:05", Capture.recordingText(65.0, null))
        assertEquals(Capture.bytesText(10), Capture.recordingText(null, 10))
        assertEquals("", Capture.recordingText(Double.NaN, null))
    }

    /** Retry is the small default button with the refresh icon on every alert line and field (F10, F71). */
    @Test fun retryCarriesTheRefreshIcon() {
        assertEquals("refresh", mv.obitech.crundi.ui.ds.retryIcon("Retry"))
        assertNull(mv.obitech.crundi.ui.ds.retryIcon("Open"))
    }

    @Test fun capturesCheckTheirKinds() {
        assertTrue(Capture.accepts(".pdf,.txt,image/*", "notes.txt", "text/plain"))
        assertTrue(Capture.accepts(".pdf,.txt,image/*", "a.png", "image/png"))
        assertFalse(Capture.accepts(".pdf,.txt,image/*", "a.mp3", "audio/mpeg"))
        assertEquals("photo__1_.jpg", Capture.safeName("photo (1).jpg"))
    }

    // ─── what may be drawn ───

    @Test fun everySchemaComponentIsDrawnAndNothingElse() {
        val schema = NativeFixtures.obj("native-schema.json")["components"]!!.jsonObject.keys
        assertEquals(schema.toSortedSet(), NATIVE_COMPONENTS.toSortedSet())
        assertEquals(47, NATIVE_COMPONENTS.size)
    }

    @Test fun theFixturesUseOnlyTheseComponentsAndTogetherUseThemAll() {
        val used = sortedSetOf<String>()
        for (n in NativeFixtures.components.map { "components/$it.json" } + NativeFixtures.examples.map { "examples/$it.json" }) {
            val m = NativeFixtures.obj(n)["manifest"]!!.jsonObject
            val doc = NativeDoc.fromManifest(m)
            assertTrue("$n is native", doc.isNative)
            assertNull("$n draws", doc.failure)
            val types = NativeFixtures.typesIn(m["view"]) + NativeFixtures.typesIn(m["chip"])
            assertTrue("$n: ${types - NATIVE_COMPONENTS.toSet()}", NATIVE_COMPONENTS.containsAll(types))
            used += types
        }
        assertEquals(NATIVE_COMPONENTS.toSortedSet(), used)
        assertEquals(47, NativeFixtures.components.size)
        assertEquals(4, NativeFixtures.examples.size)
    }

    @Test fun everyIconTheRendererNamesIsInTheOneSet() {
        val mine = listOf("alert-triangle", "calendar", "camera", "check", "chevron-down", "chevron-left", "chevron-right", "circle", "copy", "download", "file", "globe",
            "image", "info", "mic", "minus", "music", "paperclip", "pause", "pen-tool", "play", "plus", "share", "rotate-ccw", "trash", "film", "clock", "x")
        assertTrue((mine - IconPaths.all.keys).toString(), IconPaths.all.keys.containsAll(mine))
        val lint = File("../../scripts/fixtures/native-widgets/lint.json")
        Assume.assumeTrue("SKIPPED: ${lint.absolutePath} is not here (tests run outside the repository), so the lint's icons are not checked", lint.exists())
        val icons = kotlinx.serialization.json.Json.parseToJsonElement(lint.readText())
            .jsonObject["icons"]!!.jsonArray.map { it.jsonPrimitive.content }
        assertTrue((icons - IconPaths.all.keys).toString(), IconPaths.all.keys.containsAll(icons))
    }

    @Test fun theLimitedSvgIsReadIntoItsShapes() {
        val svg = NativeFixtures.obj("components/svg.json")["manifest"]!!.jsonObject["view"]!!.jsonObject.s("svg")!!
        val doc = assertNotNullAnd(NativeSvg.parse(svg))
        assertEquals(320f, doc.vbW); assertEquals(120f, doc.vbH)
        assertEquals(listOf("rect", "rect", "line", "circle", "text", "text"), doc.root.children.map { it.name })
        assertEquals("Client", doc.root.children[4].text)
        assertNotNull(NativeSvg.paint("series-1"))
        assertNull("not a token: not drawn", NativeSvg.paint("#ff0000"))
        assertNull(NativeSvg.parse("<div>no</div>"))
    }

    private fun <T> assertNotNullAnd(v: T?): T { assertNotNull(v); return v!! }

    /** The copies under test/resources are the shared fixtures, byte for byte (line ends aside). */
    @Test fun theCopiedFixturesAreTheSharedOnes() {
        val root = File("../../scripts/fixtures/native-widgets")
        Assume.assumeTrue("SKIPPED: ${root.absolutePath} is not here (tests run outside the repository), so the copies are not compared", root.isDirectory)
        val files = listOf("formats.json", "bind.json", "layout.json", "graph-layout.json", "chart-ticks.json", "safe-names.json", "when.json", "file-rules.json") +
            File(root, "components").list().orEmpty().map { "components/$it" } + File(root, "examples").list().orEmpty().map { "examples/$it" }
        for (f in files) assertEquals(f, File(root, f).readText().replace("\r\n", "\n"), NativeFixtures.text(f))
        assertEquals(File(root, "components").list()!!.size, NativeFixtures.components.size)
        val schema = File("../../src/widget-runtime/native-schema.json")
        Assume.assumeTrue("SKIPPED: ${schema.absolutePath} is not here, so the schema's copy is not compared", schema.exists())
        assertEquals(schema.readText().replace("\r\n", "\n"), NativeFixtures.text("native-schema.json"))
    }

    /** No fixture here that the shared folder lacks (the schema's copy aside, from src/widget-runtime). */
    @Test fun noCopiedFixtureIsLeftOver() {
        val root = File("../../scripts/fixtures/native-widgets")
        Assume.assumeTrue("SKIPPED: ${root.absolutePath} is not here (tests run outside the repository)", root.isDirectory)
        val mine = File(NativeFixtures::class.java.getResource("/native-widgets")!!.toURI())
        val extra = mine.walkTopDown().filter { it.isFile }.map { it.relativeTo(mine).invariantSeparatorsPath }
            .filter { it != "native-schema.json" && !File(root, it).exists() }.toList()
        assertTrue("copies with no shared fixture: $extra", extra.isEmpty())
    }

    @Test fun nineSeriesFoldIntoOther() {
        val items = JsonArray((0 until 3).map { i -> JsonObject((1..9).associate { k -> "s$k" to JsonPrimitive(i * k) } + ("x" to JsonPrimitive("d$i"))) })
        val c = JsonObject(mapOf("kind" to JsonPrimitive("line"), "items" to JsonPrimitive("demo"), "x" to JsonPrimitive("x"),
            "series" to JsonArray((1..9).map { k -> JsonObject(mapOf("name" to JsonPrimitive("s$k"), "y" to JsonPrimitive("s$k"))) })))
        val m = NChartData.model(c, JsonCtx(data = mapOf("demo" to items)))
        assertEquals(8, m.series.size)
        assertEquals("Other", m.series.last().name)
    }

    // ─── One chart look: the tick rule (chart-ticks.json, the shared fixture) ───

    /** The fixture's copy in this module (theCopiedFixturesAreTheSharedOnes holds it to the shared one). */
    private fun chartTicks(): JsonObject = NativeFixtures.obj("chart-ticks.json")

    @Test fun yTicksMatchTheSharedFixture() {
        val wrong = chartTicks()["yTicks"]!!.jsonArray.map { it.jsonObject }.mapNotNull { c ->
            val got = NChartData.niceScale(c["lo"]!!.jsonPrimitive.content.toDouble(), c["hi"]!!.jsonPrimitive.content.toDouble(), c["zero"]!!.jsonPrimitive.content == "true").ticks
            val want = c["expect"]!!.jsonArray.map { it.jsonPrimitive.content.toDouble() }
            if (got.size == want.size && got.zip(want).all { (g, w) -> kotlin.math.abs(g - w) < 1e-9 }) null else "$c: got $got"
        }
        assertTrue(wrong.joinToString("\n"), wrong.isEmpty())
    }

    @Test fun xLabelsMatchTheSharedFixture() {
        val wrong = chartTicks()["xLabels"]!!.jsonArray.map { it.jsonObject }.mapNotNull { c ->
            val got = NChartData.xLabelIndices(c["n"]!!.jsonPrimitive.int, c["fit"]!!.jsonPrimitive.int, c["category"]!!.jsonPrimitive.content == "true")
            val want = c["expect"]!!.jsonArray.map { it.jsonPrimitive.int }
            if (got == want) null else "$c: got $got"
        }
        assertTrue(wrong.joinToString("\n"), wrong.isEmpty())
    }

    /** The label fit (the fixture's note): the plot's width over the longest label's characters × 6.6 + 12. */
    @Test fun labelsFitTheSharedRule() {
        assertEquals(6, NChartData.labelsFit(330f, 6))
        assertEquals(5, NChartData.labelsFit(300f, 6))
    }

    @Test fun aWeekHeatmapNamesEachMonthOverItsFirstWeek() {
        val weeks = listOf("2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14")
        assertEquals(listOf("Nov", "", "", "Dec", ""), weeks.indices.map { NChartData.heatMonthLabel(weeks, it) })
    }

    // ─── payloads: "–" is for display only (F217) ───

    @Test fun aMissingValueInAPayloadIsNullAndInTextEmpty() {
        val ctx = JsonCtx(data = mapOf("task" to kotlinx.serialization.json.Json.parseToJsonElement("""{"progress":{"done":2,"pct":50},"tags":["eu"]}""")))
        fun lit(s: String) = NativeBind.evalLiteral(kotlinx.serialization.json.Json.parseToJsonElement(s), ctx)
        assertEquals(JsonPrimitive(2), lit("\"{{task.progress.done}}\""))
        assertEquals(JsonNull, lit("\"{{task.nope}}\""))
        assertEquals(JsonPrimitive("50%"), lit("\"{{ task.progress.pct | pct }}\""))
        assertEquals(JsonNull, lit("\"{{task.nope|pct}}\""))
        assertEquals(JsonPrimitive("done 2 of "), lit("\"done {{task.progress.done}} of {{task.nope}}\""))
        assertEquals(kotlinx.serialization.json.Json.parseToJsonElement("""{"a":null,"b":[null,1],"t":["eu"]}"""), lit("""{"a":"{{store.nope}}","b":["{{task.nope}}",1],"t":"{{task.tags}}"}"""))
        assertEquals("Note: ", NativeBind.evalPayloadText(JsonPrimitive("Note: {{task.nope}}"), ctx))
        assertEquals("2 done", NativeBind.evalPayloadText(JsonPrimitive("{{task.progress.done}} done"), ctx))
        assertEquals("", NativeBind.evalPayloadText(JsonPrimitive("{{task.nope}}"), ctx))
        assertEquals("plain", NativeBind.evalPayloadText(JsonPrimitive("plain"), ctx))
        // Only a value's own keys are read.
        assertNull(NativeBind.readPath("task.constructor", ctx))
    }

    /** The format edge rows Web chat adds to formats.json this round (F153): no minus on a zero shown, a huge number as text. */
    @Test fun formatEdgeCasesMatchTheWeb() {
        val ctx = JsonCtx()
        fun f(v: JsonPrimitive, fmt: String) = NativeBind.format(v, fmt, ctx)
        assertEquals("$0.00", f(JsonPrimitive(-0.001), "money"))
        assertEquals("-$0.01", f(JsonPrimitive(-0.005), "money"))
        assertEquals("0 B", f(JsonPrimitive(-0.4), "bytes"))
        assertEquals("-2 KB", f(JsonPrimitive(-2048), "bytes"))
        assertEquals("0:00", f(JsonPrimitive(-500), "clock"))
        assertEquals("-1:01", f(JsonPrimitive(-61000), "clock"))
        assertEquals("<1s", f(JsonPrimitive(-400), "duration"))
        assertEquals("1e400", f(JsonPrimitive("1e400"), "num"))
        assertEquals("-1e400", f(JsonPrimitive("-1e400"), "int"))
    }

    // ─── busy words, faces, files ───

    @Test fun busyWordsDoubleTheWebsVerbs() {
        assertEquals(listOf("Submitting…", "Committing…", "Beginning…", "Running…", "Stopping…", "Saving…", "Opening…", "Deleting…"),
            listOf("Submit", "Commit", "Begin", "Run", "Stop", "Save", "Open", "Delete").map(::busyLabel))
    }

    @Test fun picturesAreSampledDownByPowersOfTwo() {
        assertEquals(1, Capture.sampleSize(100, 112))
        assertEquals(32, Capture.sampleSize(4032, 112))
        assertEquals(16, Capture.sampleSize(4032, 200))
        assertEquals(1, Capture.sampleSize(2048, 2048))
        assertEquals(2, Capture.sampleSize(4096, 2048))
    }

    /** Two numbers the same but for a calculation's last digits are one number: round ticks round it, not ten of nothing. */
    @Test fun nearlyEqualNumbersHaveTheTicksOfOne() {
        val a = 0.1 + 0.2
        assertEquals(NChartData.niceScale(0.3, 0.3, false), NChartData.niceScale(0.3, a, false))
        assertTrue(NChartData.niceScale(0.3, a, false).ticks.let { it.size >= 3 && it.last() - it.first() > 0.01 })
    }
}
