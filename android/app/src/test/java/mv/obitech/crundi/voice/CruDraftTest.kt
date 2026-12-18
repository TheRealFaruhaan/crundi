package mv.obitech.crundi.voice

import mv.obitech.crundi.ui.chats.ChatDrafts
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Cru's draft (C1, D4): saved on every change, restored, cleared on send, per server, pruned with the chats' after 30 days. */
class CruDraftTest {
    private class Mem : ChatDrafts.Store {
        val m = linkedMapOf<String, String>()
        override fun get(key: String) = m[key]
        override fun put(key: String, value: String) { m[key] = value }
        override fun remove(key: String) { m.remove(key) }
        override fun keys(): Collection<String> = m.keys.toList()
    }

    private val day = 24L * 60 * 60 * 1000

    @Test
    fun savedRestoredAndClearedOnSend() {
        val kv = Mem()
        val d = CruDraft(kv) { 1_000L }
        assertEquals("", d.load())
        d.save("Remind me to")
        assertEquals("""{"v":"Remind me to","t":1000}""", kv.m["crundi_cru_draft"])
        // Closed and opened again: a new reader of the same file finds it.
        assertEquals("Remind me to", CruDraft(kv).load())
        d.clear()
        assertNull(kv.m["crundi_cru_draft"])
        assertEquals("", d.load())
    }

    @Test
    fun emptyTextRemovesTheRecord() {
        val kv = Mem()
        val d = CruDraft(kv)
        d.save("a"); d.save("")
        assertTrue(kv.m.isEmpty())
    }

    @Test
    fun aBareStringIsReadAsTheText() {
        val kv = Mem()
        kv.put(CruDraft.KEY, "old text")
        assertEquals("old text", CruDraft(kv).load())
    }

    @Test
    fun eachServerKeepsItsOwn() {
        val a = Mem(); val b = Mem()
        CruDraft(a).save("for one")
        CruDraft(b).save("for two")
        assertEquals("for one", CruDraft(a).load())
        assertEquals("for two", CruDraft(b).load())
    }

    @Test
    fun prunedWithTheChatsDraftsAfter30Days() {
        val kv = Mem()
        CruDraft(kv) { day }.save("a month old")
        ChatDrafts(kv, now = { 30 * day }).prune()
        assertEquals("a month old", CruDraft(kv).load())
        ChatDrafts(kv, now = { 32 * day }).prune()
        assertEquals("", CruDraft(kv).load())
    }

    @Test
    fun theKeyIsTheWebs() = assertEquals("crundi_cru_draft", CruDraft.KEY)
}
