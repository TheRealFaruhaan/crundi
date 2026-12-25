package mv.obitech.crundi.ui.panels

import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import mv.obitech.crundi.api.model.Widget
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PanelsLogicTest {
    private fun w(id: String, slot: String = "cell", state: String = "open", chat: String = "c1", at: Long = 0) =
        Widget(id, slot = slot, state = state, chat = chat, updatedAt = JsonPrimitive(at))

    @Test fun placement() {
        assertEquals("none", placeOf(w("a", state = "closed")))
        assertEquals("cell", placeOf(w("a", slot = "dock", chat = "")))
        assertEquals("dock", placeOf(w("a", slot = "dock"), setOf("c1")))
        assertEquals("none", placeOf(w("a", slot = "dock"), setOf("c2")))
        assertEquals("none", placeOf(w("a", slot = "tab")))
        assertEquals("chip", placeOf(w("a", slot = "chip")))
    }

    @Test fun tabOrderIsOpenThenNewest() {
        val s = sortForTab(listOf(w("old", at = 1), w("closed", state = "closed", at = 9), w("new", at = 5)))
        assertEquals(listOf("new", "old", "closed"), s.map { it.id })
    }

    @Test fun words() {
        assertEquals("closed", statusWord(w("a", state = "closed")))
        assertEquals("pane", statusWord(w("a")))
        assertEquals("top bar", statusWord(w("a", slot = "chip")))
        assertEquals("docked", statusWord(w("a", slot = "dock")))
        assertEquals("tab", statusWord(w("a", slot = "tab")))
        assertEquals("inline", statusWord(w("a", slot = "inline")))
        assertEquals("already open", pickerWord(w("a")))
        assertEquals("in the Widgets tab", pickerWord(w("a", slot = "tab")))
        assertEquals("in the top bar", pickerWord(w("a", slot = "chip")))
        assertEquals("docked to a chat", pickerWord(w("a", slot = "dock"), setOf("c1")))
        assertEquals("Widgets tab only", Widget.SLOT_LABELS["tab"])
        assertEquals("Inline in chat", Widget.SLOT_LABELS["inline"])
        // R3: no word a person reads calls a widget a panel.
        for (label in Widget.SLOT_LABELS.values) assertFalse(label, label.contains("panel", ignoreCase = true))
        assertEquals("Moved to: Widgets tab only", movedWords("tab"))
    }

    @Test fun dockIsOfferedOnlyWithAChat() {
        assertTrue(movableSlots(w("a")).any { it.first == "dock" })
        assertFalse(movableSlots(w("a", chat = "")).any { it.first == "dock" })
    }

    /** Move to, as the web's MOVABLE: inline is never offered, but an inline widget sees where it is, first. */
    @Test fun moveToRows() {
        assertEquals(listOf("dock", "cell", "tab", "chip"), movableSlots(w("a")).map { it.first })
        assertEquals(listOf("inline", "dock", "cell", "tab", "chip"), movableSlots(w("a", slot = "inline")).map { it.first })
        assertEquals(listOf("Docked to chat", "Workbench pane", "Widgets tab only", "Top bar chip"), movableSlots(w("a")).map { it.second })
    }

    /** O5: the widget's own pin is Keep (stored as lifecycle "pinned"); "Pin" is the workbench's. */
    @Test fun keep() {
        val kept = w("a").copy(lifecycle = "pinned")
        assertTrue(kept.kept)
        assertFalse(w("a").kept)
        assertEquals("Kept", keepLabel(kept))
        assertEquals("Keep", keepLabel(w("a")))
        assertEquals("Keep this widget after the task is done", keepHint(w("a")))
        assertEquals("Kept after the task. Tap to let it go with the task.", keepHint(kept))
        // In a "…" menu and the phone sheet: one row with a switch, as the web's keepRow.
        assertEquals("Keep" to "Keep after the task", KEEP_TITLE to KEEP_DESC)
    }

    /** O6: the tab's list groups the top bar's chips first, then the rest, each in the tab's order. */
    @Test fun tabGroups() {
        val list = listOf(w("cell1", at = 3), w("chip-old", slot = "chip", at = 1), w("closed-chip", slot = "chip", state = "closed", at = 9), w("chip-new", slot = "chip", at = 5))
        val g = tabGroups(list)
        assertEquals(listOf("In the top bar", "Widgets"), g.map { it.title })
        assertEquals(listOf("chip-new", "chip-old"), g[0].widgets.map { it.id })
        // A closed chip is not in the top bar: it goes with the rest, after the open ones.
        assertEquals(listOf("cell1", "closed-chip"), g[1].widgets.map { it.id })
        assertEquals(listOf("chip-new", "chip-old", "cell1", "closed-chip"), tabOrder(list).map { it.id })
        // No top bar group: one list, with no heading (as the web's).
        assertEquals(listOf(""), tabGroups(listOf(w("x"))).map { it.title })
        assertTrue(tabGroups(emptyList()).isEmpty())
    }

    /** The list's dot and its word or badge on the right (3.8). */
    @Test fun tabRowsSayWhatTheWebSays() {
        assertEquals(WidgetTone.Ok, tabDot(w("a")))
        assertEquals(WidgetTone.Closed, tabDot(w("a", state = "closed")))
        assertEquals(WidgetTone.Warn, tabDot(w("a").copy(needsGrant = true)))
        assertEquals(WidgetTone.Bad, tabDot(w("a").copy(faults = 2)))
        assertEquals("approve" to WidgetTone.Warn, tabBadge(w("a").copy(needsGrant = true, global = true)))
        assertEquals("error" to WidgetTone.Bad, tabBadge(w("a").copy(faults = 1)))
        assertEquals("global" to WidgetTone.Neutral, tabBadge(w("a").copy(global = true)))
        assertEquals("pane" to null, tabBadge(w("a")))
    }

    @Test fun chipValueFollowsTheDottedPath() {
        val v = buildJsonObject { putJsonObject("tests") { put("passed", 412) }; putJsonArray("runs") { add(JsonPrimitive("first")) }; put("long", "x".repeat(90)) }
        assertEquals("412", chipText(v, "tests.passed"))
        assertEquals("first", chipText(v, "runs.0"))
        assertEquals("", chipText(v, "tests.missing"))
        assertEquals(60, chipText(v, "long").length)
        assertEquals("{\"passed\":412}", chipText(v, "tests"))
    }

    /** O9: the meta beside the title, a template or { source, path, format }, from the data the client has. */
    @Test fun metaFromTheData() {
        val task = buildJsonObject { putJsonObject("progress") { put("done", 3); put("total", 4); put("pct", 75.4) } }
        val data = mapOf("task" to task)
        assertEquals("3 of 4", metaText(JsonPrimitive("{{task.progress.done}} of {{task.progress.total}}"), data))
        assertEquals("75%", metaText(JsonPrimitive("{{task.progress.pct|pct}}"), data))
        // As the web's metaFrom: a missing value says nothing, and a template with none of its values says nothing at all.
        assertEquals("of 4", metaText(JsonPrimitive("{{task.nope}} of {{task.progress.total}}"), data))
        assertEquals("", metaText(JsonPrimitive("{{tests.passed}} passed"), data))
        assertEquals("3 done", metaText(JsonPrimitive("  {{task.progress.done}}\n  done "), data))
        assertEquals("75%", metaText(buildJsonObject { put("source", "task"); put("path", "progress.pct"); put("format", "pct") }, data))
        assertEquals("", metaText(buildJsonObject { put("source", "task"); put("path", "missing") }, data))
        assertEquals("", metaText(null, data))
        assertEquals("1.31.0-dev.33", metaText(JsonPrimitive("1.31.0-dev.33"), emptyMap()))
        assertEquals(80, metaText(JsonPrimitive("x".repeat(200)), emptyMap()).length)
        assertEquals(setOf("task", "ci"), metaSources(JsonPrimitive("{{task.done}} {{ci.state}} {{store.x}}")))
        assertEquals(setOf("stats"), metaSources(buildJsonObject { put("source", "stats") }))
        // A complex widget's own crundi.meta wins while it has one.
        val wm = w("a").copy(meta = JsonPrimitive("{{task.progress.done}} of {{task.progress.total}}"))
        assertEquals("said", shownMeta(wm, data, "said"))
        assertEquals("3 of 4", shownMeta(wm, data, ""))
        assertEquals("ok", metaSaid(buildJsonObject { put("t", "meta"); put("text", "  ok ") }))
        assertEquals(80, metaSaid(buildJsonObject { put("t", "meta"); put("text", "y".repeat(99)) }).length)
    }

    /** An older server sends no meta and no chip tone: the model reads without them. */
    @Test fun anOlderServersWidgetHasNoMeta() {
        val old = mv.obitech.crundi.api.CrundiJson.decodeFromString(Widget.serializer(), """{"id":"a","slot":"chip","chip":{"source":"s","path":"p","label":"L"}}""")
        assertEquals(null, old.meta)
        assertEquals(null, old.chip?.tone)
        assertEquals("", metaText(old.meta, emptyMap()))
    }

    /** A labelled chip's dot (3.4): its tone from the data, by a path in its source or from the source's name. */
    @Test fun chipTones() {
        val v = buildJsonObject { put("state", "failed"); put("n", 3) }
        val tone = buildJsonObject { put("path", "state"); putJsonObject("map") { put("passed", "ok"); put("failed", "bad") }; put("else", "warn") }
        assertEquals(WidgetTone.Bad, chipTone(tone, "ci", v))
        val full = buildJsonObject { put("path", "ci.state"); putJsonObject("map") { put("failed", "bad") } }
        assertEquals(WidgetTone.Bad, chipTone(full, "ci", v))
        assertEquals(WidgetTone.Warn, chipTone(tone, "ci", buildJsonObject { put("state", "running") }))
        assertEquals(null, chipTone(null, "ci", v))
        assertEquals("Tests: 412, waiting for your approval", chipSaid("Tests", "412", true))
        assertEquals("Tests", chipSaid("Tests", "", false))
    }

    /** What the transcript shows under a widget call (the web's widgetToolExtra). */
    @Test fun toolExtras() {
        fun e(name: String, slot: String? = null, status: String = "done", err: Boolean = false) = mv.obitech.crundi.api.model.ChatEntry(
            "e1", "tool", name = name, status = status, isError = err,
            input = buildJsonObject { put("id", "Build-Board"); if (slot != null) put("slot", slot) },
        )
        assertEquals("inline" to "build-board", widgetToolExtra(e("mcp__crundi__widget_open", "inline")))
        assertEquals("shots" to "build-board", widgetToolExtra(e("mcp__crundi__widget_render")))
        assertEquals(null, widgetToolExtra(e("mcp__crundi__widget_open", "dock")))
        assertEquals(null, widgetToolExtra(e("mcp__crundi__widget_open", "inline", status = "running")))
        assertEquals(null, widgetToolExtra(e("mcp__crundi__widget_open", "inline", err = true)))
    }

    /** The formats are the server's (src/widget-native.js), case for case with scripts/fixtures/native-widgets/formats.json. */
    @Test fun formatsMatchTheSharedFixture() {
        val f = java.io.File("../../scripts/fixtures/native-widgets/formats.json")
        org.junit.Assume.assumeTrue("scripts/fixtures/native-widgets/formats.json is not here: the shared fixture runs only inside the repository", f.exists())
        val root = mv.obitech.crundi.api.CrundiJson.parseToJsonElement(f.readText().replace("\r\n", "\n")) as kotlinx.serialization.json.JsonObject
        val now = java.time.Instant.parse((root["now"] as JsonPrimitive).content).toEpochMilli()
        val zone = java.time.ZoneId.of((root["zone"] as JsonPrimitive).content)
        val cases = root["cases"] as kotlinx.serialization.json.JsonArray
        assertTrue(cases.size > 50)
        val wrong = cases.mapNotNull { c ->
            val o = c as kotlinx.serialization.json.JsonObject
            val fmt = (o["format"] as JsonPrimitive).content
            val want = (o["expect"] as JsonPrimitive).content
            val got = WidgetFormat.format(o["value"], fmt, now, zone)
            if (got == want) null else "${o["value"]} |$fmt: want \"$want\", got \"$got\""
        }
        assertEquals(wrong.joinToString("\n"), 0, wrong.size)
    }

    @Test fun callsAreLimitedTo40In10Seconds() {
        val l = CallLimiter()
        repeat(40) { assertTrue(l.allow(1000L + it)) }
        assertFalse(l.allow(2000))
        assertTrue(l.allow(11_001))
    }

    @Test fun onlyWebLinksOpen() {
        assertTrue(safeLink("https://dev.faruhaan.com/x"))
        assertTrue(safeLink("HTTP://a.b"))
        assertFalse(safeLink("javascript:alert(1)"))
        assertFalse(safeLink("intent://scan#Intent;end"))
        assertFalse(safeLink("data:text/html,hi"))
    }

    @Test fun eventKeysMatchTheServer() {
        assertEquals("crundi", panelKey("crundi"))
        assertEquals("my_app", panelKey("My App"))
        assertEquals("_global", panelKey(""))
    }

    @Test fun resultMessages() {
        assertEquals("""{"t":"result","seq":3,"ok":false,"error":"Too many requests; slow down."}""", result(JsonPrimitive(3), false, error = "Too many requests; slow down.").toString())
        assertEquals("""{"t":"result","seq":1,"ok":true,"value":true}""", result(JsonPrimitive(1), true, JsonPrimitive(true)).toString())
    }

    @Test fun shotsParse() {
        val r = buildJsonObject { put("at", 77); putJsonArray("shots") { add(buildJsonObject { put("frame", "cell"); put("state", "live") }); add(buildJsonObject { put("frame", "dock"); put("state", "empty") }) } }
        val (shots, at) = parseShots(r)
        assertEquals(77L, at)
        assertEquals(listOf("cell--live", "dock--empty"), shots.map { it.name })
        assertEquals("dock · empty", shots[1].label)
    }

    /** F79: the Widgets tab's project hop switches once, to a project the app knows, and never locks switching. */
    @Test fun anAskForAnUnknownProjectIsTakenHere() {
        val known = listOf("crundi", "dhivo-socials")
        // Deleted or mistyped: never switched to (never saved as the chosen project), taken in the project shown.
        assertEquals(AskStep.Here, widgetAskStep("gone", "crundi", known, tried = false))
        // After the person moves elsewhere, the same ask still does not pull them back.
        assertEquals(AskStep.Here, widgetAskStep("gone", "dhivo-socials", known, tried = false))
    }

    @Test fun anAskInAnotherCaseIsTheSameProject() {
        val known = listOf("Crundi", "dhivo-socials")
        assertEquals(AskStep.Here, widgetAskStep("crundi", "Crundi", known, tried = false))
        // From another project, the switch goes to the alias as the app knows it, not the ask's spelling.
        assertEquals(AskStep.Switch("Crundi"), widgetAskStep("crundi", "dhivo-socials", known, tried = false))
    }

    @Test fun anAskSwitchesOnceThenIsTaken() {
        val known = listOf("crundi", "dhivo-socials")
        assertEquals(AskStep.Switch("dhivo-socials"), widgetAskStep("dhivo-socials", "crundi", known, tried = false))
        // The switch did not land (the shell kept another project): taken where it is, no second pull.
        assertEquals(AskStep.Here, widgetAskStep("dhivo-socials", "crundi", known, tried = true))
        assertEquals(AskStep.Here, widgetAskStep(null, "crundi", known, tried = false))
        // Projects not known yet: the ask waits for them.
        assertEquals(AskStep.Wait, widgetAskStep("dhivo-socials", "crundi", emptyList(), tried = false))
    }

    @Test fun theBusRemembersItsSwitchUntilTaken() {
        val a = WidgetAsk("board", "dhivo-socials")
        WidgetsTabBus.open(a.id, a.project)
        val asked = WidgetsTabBus.asked.value!!
        assertFalse(WidgetsTabBus.hasSwitched(asked))
        WidgetsTabBus.switchedFor(asked)
        assertTrue(WidgetsTabBus.hasSwitched(asked))
        WidgetsTabBus.taken(asked)
        assertEquals(null, WidgetsTabBus.asked.value)
        assertFalse(WidgetsTabBus.hasSwitched(asked))
    }

    /** An inline card is a pane's placeholder only for its own project's open widget placed as a pane (F24, the web's inPane). */
    @Test fun inlineCardInAPane() {
        assertTrue(inlineInPane(w("a"), "crundi", "crundi"))
        assertTrue(inlineInPane(w("a"), "Crundi", "crundi"))
        assertFalse(inlineInPane(w("a"), "crundi", "dhivo"))
        assertFalse(inlineInPane(w("a", state = "closed"), "crundi", "crundi"))
        assertFalse(inlineInPane(w("a", slot = "inline"), "crundi", "crundi"))
        assertFalse(inlineInPane(null, "crundi", "crundi"))
        assertEquals("In a pane", IN_A_PANE)
    }

    /** The top bar's group says "top bar" once, in its head: its rows end in a badge or nothing (F13). */
    @Test fun topBarGroupRowsSayNoPlace() {
        val chip = w("c", slot = "chip")
        assertEquals(TOP_BAR_GROUP, tabGroups(listOf(chip, w("p"))).first().title)
        assertEquals(null, tabRowEnd(chip, topBarGroup = true))
        assertEquals("approve" to WidgetTone.Warn, tabRowEnd(chip.copy(needsGrant = true), topBarGroup = true))
        assertEquals("global" to WidgetTone.Neutral, tabRowEnd(chip.copy(global = true), topBarGroup = true))
        assertEquals("top bar" to null, tabRowEnd(chip, topBarGroup = false))
        assertEquals("pane" to null, tabRowEnd(w("p"), topBarGroup = false))
    }

    /** A widget's title until the list gives it is "Widget", never its id (F55, F57). */
    @Test fun fallbackTitleIsWidget() {
        assertEquals("Widget", w("build-board").shownTitle)
        assertEquals("Build board", w("build-board").copy(title = "Build board").shownTitle)
    }

    /** The dot's words for a screen reader (F45: DsStatusDot carries them). */
    @Test fun dotWords() {
        assertEquals("Waiting for your approval", tabDotWord(w("a").copy(needsGrant = true)))
        assertEquals("It reported an error", tabDotWord(w("a").copy(faults = 1)))
        assertEquals("Open", tabDotWord(w("a")))
        assertEquals("Closed", tabDotWord(w("a", state = "closed")))
    }

    /** A chip's tones as the web's: ok, warn, bad, info a coloured dot; default and muted the plain one; else none. */
    @Test fun chipTonesAsTheWebs() {
        val v = buildJsonObject { put("state", "x") }
        fun t(name: String) = chipTone(buildJsonObject { put("path", "state"); putJsonObject("map") { put("x", name) } }, "ci", v)
        assertEquals(WidgetTone.Info, t("info"))
        assertEquals(WidgetTone.Neutral, t("default"))
        assertEquals(WidgetTone.Neutral, t("muted"))
        assertEquals(null, t("loud"))
        assertEquals(mv.obitech.crundi.ui.ds.DsDotKind.Info, WidgetTone.Info.dot())
    }

    /** A view in the tab that could not be loaded makes its row say so: the --bad dot and "error" (the web's onFail). */
    @Test fun aFailedViewSaysError() {
        assertEquals(WidgetTone.Bad, tabDot(w("a"), failed = true))
        assertEquals("error" to WidgetTone.Bad, tabBadge(w("a"), failed = true))
        assertEquals("It could not be loaded", tabDotWord(w("a"), failed = true))
        assertEquals("approve" to WidgetTone.Warn, tabBadge(w("a").copy(needsGrant = true), failed = true))
    }

    /** Spec 7c, 3.4: after Make global, how many of the project's files it still reads, as the web's toast says. */
    @Test fun scopeWordsSayWhatItStillReads() {
        assertEquals("Now global: shown in every project", scopeWords(true))
        assertEquals("Now global: shown in every project. It still reads 1 file from this project", scopeWords(true, 1))
        assertEquals("Now global: shown in every project. It still reads 3 files from this project", scopeWords(true, 3))
        assertEquals("Back in this project only", scopeWords(false, 2))
    }
}
