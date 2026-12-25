package mv.obitech.crundi

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.robolectric.annotation.Config
import org.junit.runner.RunWith

/** The live card's line for a chat (D14): the server's words for what it waits on, when it sends them. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class LiveCardWordsTest {
    @Test fun theServersWordsWhenItSendsThem() {
        val p = JSONObject("""{"kind":"state","state":"needs-input","chat":{"id":"c1","waitingOn":{"kind":"permission","words":"Waiting for you: allow npm test"}}}""")
        assertEquals("Waiting for you: allow npm test", LiveCards.waitingWords(p))
        assertEquals("  · Waiting for you: allow npm test", LiveCards.cardWords("needs-input", LiveCards.waitingWords(p)))
        // Beside the chat, as well.
        assertEquals("Waiting on Studio PC", LiveCards.waitingWords(JSONObject("""{"waitingOn":{"words":"Waiting on Studio PC"},"chat":{"id":"c1"}}""")))
    }

    @Test fun anOlderServerKeepsTodaysWords() {
        val p = JSONObject("""{"kind":"state","state":"needs-input","chat":{"id":"c1"}}""")
        assertEquals("", LiveCards.waitingWords(p))
        assertEquals("  · needs you", LiveCards.cardWords("needs-input", ""))
        assertEquals("  · waiting", LiveCards.cardWords("waiting", ""))
        assertEquals("", LiveCards.cardWords("working", ""))
        // Working says nothing more, whatever came with it.
        assertEquals("", LiveCards.cardWords("working", "Waiting for you"))
    }

    /** The push (and GET /api/push/mobile/states) carries chat.icon and chat.waitingOn: the card keeps both, and the bubble's line says the words. */
    @Test fun theCardKeepsTheChatsIconAndWhatItWaitsOnForTheBubble() {
        val ctx = androidx.test.core.app.ApplicationProvider.getApplicationContext<android.content.Context>()
        val server = Server("srv-live", "https://example.invalid", "me", "phone", "", "")
        LiveCards.channel(ctx)
        LiveCards.onState(ctx, server, JSONObject("""{"kind":"state","state":"needs-input","since":1,"chat":{"id":"c1","title":"Kotlin client","project":"crundi",
            "icon":{"name":"rocket","color":""},"waitingOn":{"kind":"homepool","words":"Waiting for you: homepool access"}}}"""))
        val ref = LiveCards.active(ctx, "srv-live").single()
        assertEquals("rocket", ref.chatIcon)
        assertEquals("Waiting for you: homepool access", ref.words)
        // Working, the bubble says where it opens, as before.
        LiveCards.onState(ctx, server, JSONObject("""{"kind":"state","state":"working","since":1,"chat":{"id":"c1","title":"Kotlin client","project":"crundi"}}"""))
        assertEquals("", LiveCards.active(ctx, "srv-live").single().words)
        LiveCards.forget(ctx, "srv-live")
    }
}
