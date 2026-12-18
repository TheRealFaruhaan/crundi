package mv.obitech.crundi.api

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.ui.components.ErrorWords
import mv.obitech.crundi.ui.components.errorOrUnsupported
import mv.obitech.crundi.ui.components.routeMissing
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * Auto-compact on Android, the data (build spec 4, 2.1, 2.4, 2.5, D4, D5;
 * 6.2's ChatsApiTest): the live pick, Claude Code's saved window per model,
 * the context's new fields, the pick held for the end of the turn, and an
 * older server that has none of them.
 */
class ChatsAutocompactApiTest {
    private val id = "a1b2c3d4e5f60718"
    private fun obj(s: String) = CrundiJson.parseToJsonElement(s).jsonObject
    private fun body(r: ApiRequest) = r.json!!.jsonObject

    /** A typed /autocompact (2.4): the server runs it itself and answers with the command; nothing waits in the drawer. */
    @Test fun aTypedAutocompactNeedsNoDrawer() = runBlocking {
        val t = FakeTransport().on("POST /api/ui-sessions/$id/send", """{"ok":true,"injected":false,"uuid":"u1","command":"autocompact","from":"turn-end"}""")
        val c = CrundiClient(t).chats
        val typed = c.send(id, "/autocompact 400000")
        assertEquals("autocompact", typed.command)
        // Even mid-turn (where a message waits as "Sending"), and whatever injected says.
        assertFalse(typed.waits(wasBusy = true))
        assertFalse(typed.copy(injected = true).waits(wasBusy = true))
        assertFalse(typed.waits(wasBusy = false))
        // A message keeps today's drawer: mid-turn or injected waits, idle does not; an older server's answer has no command.
        t.on("POST /api/ui-sessions/$id/send", """{"ok":true,"injected":true,"uuid":"u2"}""")
        val msg = c.send(id, "hello")
        assertEquals("", msg.command)
        assertTrue(msg.waits(wasBusy = false))
        assertTrue(msg.copy(injected = false).waits(wasBusy = true))
        assertFalse(msg.copy(injected = false).waits(wasBusy = false))
    }

    @Test fun theCapabilitiesHaveTheServersNames() {
        assertEquals("chat-autocompact-live", ChatsApi.Caps.AUTOCOMPACT_LIVE)
        assertEquals("claude-autocompact-settings", ChatsApi.Caps.CLAUDE_AUTOCOMPACT)
    }

    @Test fun aLivePickSaysLiveAndReadsClaudeCodesReply() = runBlocking {
        val t = FakeTransport().on("POST /api/ui-sessions/$id/autocompact",
            """{"ok":true,"autocompact":300000,"from":"now","said":"Auto-compact window for Opus 5.5 set to 300k tokens","context":{"tokens":1000,"window":1000000,"compactAt":267000,"max":300000,"source":"settings"}}""")
        val c = CrundiClient(t).chats
        val r = c.setAutocompact(id, "300000", live = true)
        assertEquals("300000", r.value); assertEquals("now", r.from)
        assertEquals("Auto-compact window for Opus 5.5 set to 300k tokens", r.said)
        val b = body(t.requests.last())
        assertEquals("true", b["live"]!!.jsonPrimitive.content)
        assertFalse(b["window"]!!.jsonPrimitive.isString)

        t.on("POST /api/ui-sessions/$id/autocompact", """{"ok":true,"autocompact":"auto","from":"turn-end"}""")
        val held = c.setAutocompact(id, "auto", live = true)
        assertEquals("auto", held.value); assertEquals("turn-end", held.from); assertEquals("", held.said)
        assertEquals("auto", body(t.requests.last())["window"]!!.jsonPrimitive.content)
    }

    @Test fun withoutLiveTheBodyHasNoLiveField() = runBlocking {
        val t = FakeTransport().on("POST /api/ui-sessions/$id/autocompact", """{"ok":true,"autocompact":400000,"from":"next-start"}""")
        val r = CrundiClient(t).chats.setAutocompact(id, "400000")
        assertEquals("next-start", r.from)
        assertFalse(body(t.requests.last()).containsKey("live"))
    }

    @Test fun refusalsKeepTheServersWords() = runBlocking {
        val t = FakeTransport().on("POST /api/ui-sessions/$id/autocompact", """{"ok":false,"error":"Only the owner can change this"}""", status = 403)
        try { CrundiClient(t).chats.setAutocompact(id, "auto", live = true); fail() } catch (e: ApiException) {
            assertFalse(routeMissing(e)); assertEquals("Only the owner can change this", errorOrUnsupported(e))
        }
        val t2 = FakeTransport().on("POST /api/ui-sessions/$id/autocompact",
            """{"ok":false,"error":"CLAUDE_CODE_AUTO_COMPACT_WINDOW is set and takes precedence. Unset it to change this setting."}""", status = 409)
        try { CrundiClient(t2).chats.setAutocompact(id, "300000", live = true); fail() } catch (e: ApiException) {
            assertEquals("CLAUDE_CODE_AUTO_COMPACT_WINDOW is set and takes precedence. Unset it to change this setting.", errorOrUnsupported(e))
        }
    }

    private val claudeList = """{"ok":true,"models":[
        {"id":"fable","full":"claude-fable-5-2","name":"Fable 5.2","window":1000000,"value":"auto","from":"none"},
        {"id":"opus","full":"claude-opus-5-5","name":"Opus 5.5","window":1000000,"value":400000,"from":"model"},
        {"id":"sonnet","full":"claude-sonnet-5-5","name":"Sonnet 5.5","window":1000000,"value":300000,"from":"all"},
        {"id":"haiku","full":"claude-haiku-5-5","name":"Haiku 5.5","window":200000,"value":"auto","from":"model"}
      ],"env":null,"sizes":[200000,300000,400000,600000,800000,1000000]}"""

    @Test fun claudesSavedWindowsAreReadPerModel() = runBlocking {
        val t = FakeTransport().on("GET /api/claude-autocompact", claudeList)
        val l = CrundiClient(t).chats.claudeAutocompact()
        assertEquals(listOf("Fable 5.2", "Opus 5.5", "Sonnet 5.5", "Haiku 5.5"), l.models.map { it.name })
        assertEquals(listOf("auto", "400000", "300000", "auto"), l.models.map { it.value })
        assertEquals(listOf("none", "model", "all", "model"), l.models.map { it.from })
        assertTrue(l.models[0].auto); assertFalse(l.models[1].auto)
        assertEquals(200_000L, l.models[3].window)
        assertNull(l.env)
        assertEquals(6, l.sizes.size)
    }

    @Test fun aChangeSendsTheModelAndTheValueAndAnswersTheList() = runBlocking {
        val t = FakeTransport().on("POST /api/claude-autocompact", claudeList)
        val c = CrundiClient(t).chats
        val l = c.setClaudeAutocompact("claude-opus-5-5", "400000")
        val b = body(t.requests.last())
        assertEquals("claude-opus-5-5", b["model"]!!.jsonPrimitive.content)
        assertFalse(b["value"]!!.jsonPrimitive.isString)
        assertEquals("400000", l.models[1].value)
        c.setClaudeAutocompact("claude-opus-5-5", "auto")
        assertEquals("auto", body(t.requests.last())["value"]!!.jsonPrimitive.content)
    }

    @Test fun theEnvironmentVariableIsRead() = runBlocking {
        val t = FakeTransport().on("GET /api/claude-autocompact", """{"ok":true,"models":[],"env":200000,"sizes":[]}""")
        assertEquals(200_000L, CrundiClient(t).chats.claudeAutocompact().env)
    }

    @Test fun anOlderServerWithoutTheRoutesSaysItDoesNotSupportThem() = runBlocking {
        val c = CrundiClient(FakeTransport()).chats
        val calls: List<suspend () -> Unit> = listOf({ c.claudeAutocompact() }, { c.setClaudeAutocompact("claude-opus-5-5", "auto") })
        for (call in calls) {
            try { call(); fail("a missing route must throw") } catch (e: ApiException) {
                assertTrue(routeMissing(e)); assertEquals(ErrorWords.NOT_SUPPORTED, errorOrUnsupported(e))
            }
        }
    }

    // ─── The reducer ───

    @Test fun theContextCarriesTheLiveWindowWhereTheServerSendsIt() {
        var s = ChatReducer.history(id, obj("""{"id":"$id","status":"running","state":"idle","messages":[],
            "context":{"tokens":136000,"window":1000000,"compactAt":367000,"max":400000,"source":"settings","raisedFrom":200000}}"""))
        assertEquals(400_000L, s.context!!.max); assertEquals("settings", s.context!!.source); assertEquals(200_000L, s.context!!.raisedFrom)
        s = ChatReducer.event(s, obj("""{"type":"meta","context":{"tokens":136000,"window":1000000,"compactAt":967000,"max":1000000,"source":"model-default","raisedFrom":null}}"""))
        assertEquals("model-default", s.context!!.source); assertEquals(0L, s.context!!.raisedFrom)
        // An older server: none of them, and nothing breaks.
        s = ChatReducer.event(s, obj("""{"type":"meta","context":{"tokens":1,"window":1000000,"compactAt":400000}}"""))
        assertEquals(0L, s.context!!.max); assertEquals("", s.context!!.source)
    }

    @Test fun aPickTheServerHoldsIsReadAndGoesWhenItApplies() {
        var s = ChatReducer.history(id, obj("""{"id":"$id","status":"running","state":"working","messages":[],"pendingAutocompact":300000}"""))
        assertEquals("300000", s.pendingAutocompact)
        s = ChatReducer.event(s, obj("""{"type":"meta","effort":"low"}"""))
        assertEquals("300000", s.pendingAutocompact)
        s = ChatReducer.event(s, obj("""{"type":"meta","pendingAutocompact":"auto"}"""))
        assertEquals("auto", s.pendingAutocompact)
        s = ChatReducer.event(s, obj("""{"type":"state","state":"idle"}"""))
        s = ChatReducer.event(s, obj("""{"type":"meta","autocompact":"auto","context":{"tokens":1,"window":1000000,"compactAt":967000,"max":1000000,"source":"model-default"}}"""))
        assertEquals("", s.pendingAutocompact)
        // A history without it has none.
        assertEquals("", ChatReducer.history(id, obj("""{"id":"$id","status":"running","state":"idle","messages":[]}""")).pendingAutocompact)
    }

    @Test fun theSeqMovesOnlyOnTheCommandsOwnMetaOrTheChatsExit() {
        var s = ChatReducer.history(id, obj("""{"id":"$id","status":"running","state":"working","messages":[]}"""))
        val start = s.autocompactSeq
        s = ChatReducer.event(s, obj("""{"type":"meta","context":{"tokens":5,"window":1000000,"compactAt":400000}}"""))
        assertEquals("a context reading leaves it", start, s.autocompactSeq)
        s = ChatReducer.event(s, obj("""{"type":"state","state":"idle"}"""))
        // F25: the turn's own context reading, just before the held /autocompact goes, leaves it too.
        s = ChatReducer.event(s, obj("""{"type":"meta","context":{"tokens":6,"window":1000000,"compactAt":400000}}"""))
        assertEquals(start, s.autocompactSeq)
        s = ChatReducer.event(s, obj("""{"type":"meta","autocompact":300000}"""))
        assertEquals("the window alone (an older client's stored pick) leaves it", start, s.autocompactSeq)
        s = ChatReducer.event(s, obj("""{"type":"meta","autocompact":300000,"context":{"tokens":5,"window":1000000,"compactAt":267000,"max":300000,"source":"settings"}}"""))
        assertEquals(start + 1, s.autocompactSeq)
        s = ChatReducer.event(s, obj("""{"type":"exit","code":0}"""))
        assertEquals(start + 2, s.autocompactSeq)
        assertEquals("", s.pendingAutocompact)
    }

    @Test fun claudeCodesReplyIsOneNoticeRow() {
        // D5: the server sends no user bubble and no result line for the internal command, one notice with Claude Code's words.
        var s = ChatReducer.history(id, obj("""{"id":"$id","status":"running","state":"idle","messages":[]}"""))
        s = ChatReducer.event(s, obj("""{"type":"entry","entry":{"id":"n1","kind":"notice","text":"Auto-compact window for Opus 5.5 set to 300k tokens"}}"""))
        assertEquals(1, s.messages.size)
        assertEquals("notice", s.messages[0].kind)
        assertEquals("Auto-compact window for Opus 5.5 set to 300k tokens", s.messages[0].text)
    }
}
