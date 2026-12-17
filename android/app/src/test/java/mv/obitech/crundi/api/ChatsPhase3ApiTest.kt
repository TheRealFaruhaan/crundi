package mv.obitech.crundi.api

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.Pane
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
 * The chat panel's data (build spec 3, section 2; 6.2's ChatsApiTest): every
 * new route as the server answers it, the new fields of the history, meta and
 * state events and of the chats list, and an older server that has none of
 * them (a missing route says "not supported", missing fields change nothing).
 */
class ChatsPhase3ApiTest {
    private val id = "a1b2c3d4e5f60718"
    private fun obj(s: String) = CrundiJson.parseToJsonElement(s).jsonObject
    private fun body(r: ApiRequest) = r.json!!.jsonObject

    // ─── Routes ───

    @Test fun effortUltracodeAutocompactAndModelSendWhatTheServerAsksFor() = runBlocking {
        val t = FakeTransport()
            .on("POST /api/ui-sessions/$id/effort", """{"ok":true,"effort":"xhigh","nextTurn":true}""")
            .on("POST /api/ui-sessions/$id/ultracode", """{"ok":true,"ultracode":true}""")
            .on("POST /api/ui-sessions/$id/autocompact", """{"ok":true,"autocompact":400000,"from":"next-start"}""")
            .on("POST /api/ui-sessions/$id/model", """{"ok":true,"model":"fable","nextTurn":true}""")
        val c = CrundiClient(t).chats
        val e = c.setEffort(id, "xhigh")
        assertEquals("xhigh", e.value); assertTrue(e.nextTurn)
        assertEquals("xhigh", body(t.requests.last())["effort"]!!.jsonPrimitive.content)
        val u = c.setUltracode(id, true)
        assertEquals("true", u.value); assertFalse(u.nextTurn)
        assertEquals("true", body(t.requests.last())["on"]!!.jsonPrimitive.content)
        val a = c.setAutocompact(id, "400000")
        assertEquals("400000", a.value); assertEquals("next-start", a.from)
        // A size goes as a number, "auto" as a word.
        assertTrue(!body(t.requests.last())["window"]!!.jsonPrimitive.isString)
        t.on("POST /api/ui-sessions/$id/autocompact", """{"ok":true,"autocompact":"auto","from":"next-start"}""")
        assertEquals("auto", c.setAutocompact(id, "auto").value)
        assertEquals("auto", body(t.requests.last())["window"]!!.jsonPrimitive.content)
        val m = c.changeModel(id, "fable")
        assertEquals("fable", m.value); assertTrue(m.nextTurn)
    }

    @Test fun modelsDefaultsAndIconsAreReadAndSent() = runBlocking {
        val t = FakeTransport()
            .on("GET /api/chat-models", """{"ok":true,"source":"claude","models":[
                {"id":"opus","full":"claude-opus-5-5","name":"Opus 5.5","description":"For complex work and everyday tasks","efforts":["low","medium","high","xhigh","max"],"window":1000000},
                {"id":"fable","full":"claude-fable-5-2","name":"Fable 5.2","description":"For your toughest challenges","efforts":["low","medium","high","xhigh","max"],"window":1000000}]}""")
            .on("GET /api/chat-defaults", """{"ok":true,"permissionMode":"plan","autocompact":400000}""")
            .on("POST /api/chat-defaults", """{"ok":true,"permissionMode":"bypassPermissions","autocompact":"auto"}""")
            .on("POST /api/ui-sessions/$id/icon", """{"ok":true}""")
            .on("POST /api/terminals/t1/icon", """{"ok":true}""")
        val c = CrundiClient(t)
        val ms = c.chats.models()
        assertEquals("claude", ms.source)
        assertEquals(listOf("Opus 5.5", "Fable 5.2"), ms.models.map { it.name })
        assertEquals("claude-fable-5-2", ms.models[1].full)
        assertEquals(1_000_000L, ms.models[0].window)
        val d = c.chats.defaults()
        assertEquals("plan", d.permissionMode); assertEquals("400000", d.autocompact)
        val d2 = c.chats.setDefaults(permissionMode = "bypassPermissions")
        assertEquals("bypassPermissions", d2.permissionMode); assertEquals("auto", d2.autocompact)
        // Only what changes is sent.
        assertEquals(setOf("permissionMode"), body(t.requests.last()).keys)
        c.chats.setIcon(id, "bug")
        assertEquals("bug", body(t.requests.last())["name"]!!.jsonPrimitive.content)
        c.terminals.setIcon("t1", "")
        assertEquals("/api/terminals/t1/icon", t.requests.last().path)
    }

    @Test fun anOlderServerWithoutTheRoutesSaysItDoesNotSupportThem() = runBlocking {
        val c = CrundiClient(FakeTransport()).chats
        val calls: List<suspend () -> Unit> = listOf(
            { c.setEffort(id, "low") }, { c.setUltracode(id, true) }, { c.setAutocompact(id, "auto") },
            { c.models() }, { c.defaults() }, { c.setDefaults(permissionMode = "plan") }, { c.setIcon(id, "bug") },
        )
        for (call in calls) {
            try { call(); fail("a missing route must throw") } catch (e: ApiException) {
                assertTrue(routeMissing(e))
                assertEquals(ErrorWords.NOT_SUPPORTED, errorOrUnsupported(e))
            }
        }
        // A 405 is a missing route too.
        val t = FakeTransport().on("POST /api/ui-sessions/$id/effort", """{"ok":false,"error":"Not found"}""", status = 405)
        try { CrundiClient(t).chats.setEffort(id, "low"); fail() } catch (e: ApiException) { assertTrue(routeMissing(e)) }
    }

    @Test fun ultracodeOnAModelWithoutItIsRefusedInTheServersWords() = runBlocking {
        val t = FakeTransport().on("POST /api/ui-sessions/$id/ultracode", """{"ok":false,"error":"Not available on this model"}""", status = 409)
        try { CrundiClient(t).chats.setUltracode(id, true); fail() } catch (e: ApiException) {
            assertFalse(routeMissing(e))
            assertEquals("Not available on this model", e.message)
        }
    }

    @Test fun aHomepoolRequestDecidedFromTheChatSendsOnlyItsLimits() = runBlocking {
        val t = FakeTransport().on("POST /api/homepool", javaClass.classLoader!!.getResource("api/homepool.json")!!.readText())
        val hp = CrundiClient(t).homepool
        hp.decideFromChat("r1", approve = true, networks = listOf("home"), expiresAt = 1_800_000_000_000, dailyCapMb = 500, fallbackToServer = true)
        val b = body(t.requests.last())
        assertEquals("request-decide", b["action"]!!.jsonPrimitive.content)
        val ch = b["changes"]!!.jsonObject
        assertEquals(setOf("networks", "expiresAt", "dailyCapMb", "fallbackToServer"), ch.keys)
        assertEquals("500", ch["dailyCapMb"]!!.jsonPrimitive.content)
        hp.decideFromChat("r2", approve = false)
        assertEquals(JsonObject(emptyMap()), body(t.requests.last())["changes"])
        hp.decideFromChat("r3", approve = true, scope = "project")
        assertEquals("project", body(t.requests.last())["changes"]!!.jsonObject["scope"]!!.jsonPrimitive.content)
    }

    // ─── Fields ───

    private val history = obj("""{"id":"$id","project":"crundi","status":"running","state":"working","model":"opus","permissionMode":"default",
        "bypass":{"ok":false,"why":"Claude Code refuses it while Crundi runs as root"},"modelId":"claude-opus-5-5","effort":"high","perTurnEffort":true,
        "ultracode":false,"ultracodeAvailable":true,"autocompact":400000,"context":{"tokens":136000,"window":1000000,"compactAt":400000},
        "workingSince":1765890000000,"waitingOn":{"kind":"permission","words":"Waiting for you: allow `npm test`","target":{"entryId":"p1"},"more":2},
        "icon":{"name":"bug","color":""},
        "messages":[{"id":"u1","kind":"user","text":"go","seq":1,"at":1765889990000},
          {"id":"h1","kind":"homepool","at":1765889995000,"requestId":"r1","req":{"kind":"software","name":"scraper","networks":["home"],"reason":"Needs a home address","project":"crundi"},
           "networks":[{"id":"home","name":"Home Wi-Fi"},{"id":"server","name":"Server"}],"status":"pending"}],"agents":[]}""")

    @Test fun theHistoryCarriesEveryNewField() {
        val s = ChatReducer.history(id, history)
        assertEquals(false, s.bypass!!.ok)
        assertEquals("Claude Code refuses it while Crundi runs as root", s.bypass!!.why)
        assertEquals("claude-opus-5-5", s.modelId)
        assertEquals("high", s.effort)
        assertEquals(true, s.perTurnEffort)
        assertEquals(true, s.ultracodeAvailable)
        assertEquals("400000", s.autocompact)
        assertEquals(136_000L, s.context!!.tokens); assertEquals(400_000L, s.context!!.compactAt)
        assertEquals(1765890000000, s.workingSince)
        val w = s.waitingOn!!
        assertEquals("permission", w.kind); assertEquals("p1", w.entryId)
        assertEquals("Waiting for you: allow `npm test` and 2 more", w.line)
        assertEquals("bug", s.icon!!.name)
        assertEquals(1765889990000, s.messages[0].at)
        val hp = s.messages[1].homepool!!
        assertEquals("r1", hp.requestId); assertEquals("scraper", hp.name); assertTrue(hp.pending)
        assertEquals(listOf("home" to "Home Wi-Fi", "server" to "Server"), hp.choices)
        assertNull(s.messages[0].homepool)
    }

    @Test fun anOlderServersHistoryHasNoneOfThemAndNothingBreaks() {
        val s = ChatReducer.history(id, obj("""{"id":"$id","status":"running","state":"idle","messages":[{"id":"u1","kind":"user","text":"go"}]}"""))
        assertNull(s.bypass); assertNull(s.context); assertNull(s.waitingOn); assertNull(s.icon); assertNull(s.perTurnEffort)
        assertEquals("", s.modelId); assertEquals("", s.effort); assertEquals("", s.autocompact)
        assertEquals(0L, s.workingSince); assertEquals(0L, s.messages[0].at)
    }

    @Test fun metaChangesOnlyWhatItNamesAndStateCarriesTheStart() {
        var s = ChatReducer.history(id, history)
        s = ChatReducer.event(s, obj("""{"type":"meta","effort":"low"}"""))
        assertEquals("low", s.effort)
        assertEquals("claude-opus-5-5", s.modelId)
        assertEquals(136_000L, s.context!!.tokens)
        s = ChatReducer.event(s, obj("""{"type":"meta","context":{"tokens":200000,"window":1000000,"compactAt":400000},"waitingOn":null,"perTurnEffort":false}"""))
        assertEquals(200_000L, s.context!!.tokens)
        assertNull(s.waitingOn)
        assertEquals(false, s.perTurnEffort)
        assertEquals("bug", s.icon!!.name)
        s = ChatReducer.event(s, obj("""{"type":"meta","icon":null,"bypass":{"ok":true}}"""))
        assertNull(s.icon); assertTrue(s.bypass!!.ok)

        s = ChatReducer.event(s, obj("""{"type":"state","state":"idle","since":null}"""))
        assertEquals(AgentState.Idle, s.state); assertEquals(0L, s.workingSince)
        s = ChatReducer.event(s, obj("""{"type":"state","state":"working","since":1765890100000}"""))
        assertEquals(1765890100000, s.workingSince)
        // An older server's state event has no start: a chat still working keeps the one it had, one that stops has none.
        s = ChatReducer.event(s, obj("""{"type":"state","state":"working"}"""))
        assertEquals(1765890100000, s.workingSince)
        s = ChatReducer.event(s, obj("""{"type":"exit","code":1}"""))
        assertEquals(0L, s.workingSince)
    }

    @Test fun theCostFollowsEachTurnsResult() {
        var s = ChatState(id, loaded = true, totalCostUsd = 0.1)
        s = ChatReducer.event(s, obj("""{"type":"entry","entry":{"id":"r1","kind":"result","costUsd":0.4210,"durationMs":12400,"at":1765890200000}}"""))
        assertEquals(0.421, s.totalCostUsd, 1e-9)
        // A result without a cost leaves the total as it was.
        s = ChatReducer.event(s, obj("""{"type":"entry","entry":{"id":"r2","kind":"result","costUsd":0}}"""))
        assertEquals(0.421, s.totalCostUsd, 1e-9)
        // A homepool card patched when it is decided.
        s = ChatReducer.event(s, obj("""{"type":"entry","entry":{"id":"h1","kind":"homepool","requestId":"r1","req":{"kind":"chat"},"status":"pending"}}"""))
        s = ChatReducer.event(s, obj("""{"type":"patch","id":"h1","patch":{"status":"approved","decided":{"by":"approvals","key":{"networks":["home"],"expiresAt":1765900000000,"dailyCapMb":100,"fallbackToServer":true}}}}"""))
        val hp = s.messages.last().homepool!!
        assertEquals("approved", hp.status); assertEquals("approvals", hp.by)
        assertEquals(listOf("home"), hp.keyNetworks); assertEquals(100, hp.dailyCapMb); assertTrue(hp.fallbackToServer)
    }

    @Test fun theChatsListCarriesTheStartTheWaitAndTheIcon() {
        val p = CrundiJson.decodeFromString(Pane.serializer(), """{"id":"$id","kind":"ui","agentState":"working","workingSince":1765890000000,
            "waitingOn":{"kind":"limit","words":"Waiting for the usage limit: resumes at `14:00`","target":{"resetsAt":1765893600000},"more":0},"icon":{"name":"rocket","color":"sky"},"somethingNew":1}""")
        assertEquals(1765890000000, p.workingSince)
        assertEquals(1765893600000, p.waitingOn!!.resetsAt)
        assertEquals("Waiting for the usage limit: resumes at `14:00`", p.waitingOn!!.line)
        assertEquals("rocket", p.icon!!.name); assertEquals("sky", p.icon!!.color)
        val old = CrundiJson.decodeFromString(Pane.serializer(), """{"id":"$id","kind":"ui"}""")
        assertNull(old.waitingOn); assertNull(old.icon); assertEquals(0L, old.workingSince)
    }

    @Test fun theCapabilitiesAreTheServersNames() {
        assertEquals(
            listOf("chat-launch-bypass", "chat-defaults", "chat-models", "chat-effort", "chat-ultracode", "chat-autocompact", "chat-context", "chat-working-since", "chat-waiting-on", "chat-times", "chat-icons", "homepool-in-chat"),
            with(ChatsApi.Caps) { listOf(LAUNCH_BYPASS, DEFAULTS, MODELS, EFFORT, ULTRACODE, AUTOCOMPACT, CONTEXT, WORKING_SINCE, WAITING_ON, TIMES, ICONS, HOMEPOOL_IN_CHAT) },
        )
    }
}
