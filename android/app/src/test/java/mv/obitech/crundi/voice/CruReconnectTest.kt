package mv.obitech.crundi.voice

import android.Manifest
import android.content.Context
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.speech.SpeechRecognizer
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.launch
import mv.obitech.crundi.Server
import mv.obitech.crundi.ServerCaps
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.DataSocket
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.SocketListener
import mv.obitech.crundi.api.SseFrame
import mv.obitech.crundi.api.Transport
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.shell.AppServices
import mv.obitech.crundi.ui.shell.ShellSource
import mv.obitech.crundi.ui.shell.StaticShellSource
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAudioRecord
import org.robolectric.shadows.ShadowSpeechRecognizer
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * Cru's socket to the server is brought back whenever it is lost (CruLink), as the web's (scripts/test-cru-link.mjs):
 * the real VoiceController, its machine, its turns and the phone's recogniser standing in, on a clock the test moves
 * ([go]; Robolectric's main looper) and a server in memory whose sockets it cuts and mends.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class CruReconnectTest {
    private val ctx = ApplicationProvider.getApplicationContext<Context>()
    private val main = Handler(Looper.getMainLooper())
    private val server = Server("s1", "https://dev.example.com", "me", "phone", "", "")
    private fun now() = START + SystemClock.uptimeMillis()

    // ─── the server ───

    /** One of Cru's sockets as the server sees it. */
    private inner class Sock(val query: Map<String, String?>, val listener: SocketListener) : DataSocket {
        /** 0 opening, 1 open, 3 gone. */
        var state = 0
        val got = java.util.concurrent.CopyOnWriteArrayList<String>()
        @Volatile var bytes = 0
        val mic get() = query["encoding"] == "linear16"
        override fun send(text: String): Boolean { got += text; return true }
        override fun send(bytes: ByteArray, length: Int): Boolean { this.bytes += length; return true }
        override fun close() { state = 3 }
        override fun cancel() { state = 3 }
        fun say(json: String) { if (state == 1) listener.onMessage(json) }
    }

    private var up = true
    private var hang = false
    /** The server ends each microphone stream with this (no key, its limit). */
    private var refuse = ""
    private val socks = ArrayList<Sock>()
    private val tries = ArrayList<Long>()
    private val line = MutableStateFlow(true)
    private var turns = emptyList<String>()
    private val fake = FakeTransport().apply {
        on("GET /api/voice/settings") { far() ?: ApiResponse(200, """{"ok":true,"anthropicKeySet":true,"deepgramKeySet":true,"ttsVoice":""}""") }
        on("GET /api/voice/history") { far() ?: ApiResponse(200, """{"ok":true,"turns":[${turns.joinToString(",")}],"more":false}""") }
        on("GET /api/voice/unread", """{"ok":true,"count":0}""")
        on("POST /api/voice/seen", """{"ok":true}""")
        on("POST /api/voice/warm", """{"ok":true}""")
    }
    private fun far(): ApiResponse? { if (!up) throw mv.obitech.crundi.api.ApiException(0, "Could not reach the server"); return null }

    private val transport = object : Transport by fake {
        /** The app's own events line: [line] false drops it, true lets it back in. */
        override fun events(path: String): Flow<SseFrame> = flow {
            if (!line.value) throw java.io.IOException("refused")
            emit(SseFrame("hello", "{}"))
            line.first { !it }
            throw java.io.IOException("dropped")
        }
        override fun openSocket(path: String, query: Map<String, String?>, listener: SocketListener): DataSocket {
            val s = Sock(query, listener)
            socks += s; tries += now()
            if (!hang) main.postDelayed({
                if (s.state != 0) return@postDelayed
                if (!up) { s.state = 3; listener.onClosed(0, "refused"); return@postDelayed }
                s.state = 1
                listener.onOpen()
                if (s.mic && refuse.isNotEmpty()) { s.say("""{"type":"error","error":"$refuse"}"""); s.state = 3; listener.onClosed(0, ""); return@postDelayed }
                s.say(if (s.mic) """{"type":"ready","echoFilter":true}""" else """{"type":"ready","keyboard":true}""")
            }, 5)
            return s
        }
    }
    private fun cut() { up = false; for (s in socks.filter { it.state == 1 }) { s.state = 3; s.listener.onClosed(0, "gone") } }
    private fun live() = socks.filter { it.state == 1 }

    // ─── Cru ───

    private lateinit var client: CrundiClient
    private lateinit var cru: VoiceController
    /** Everything the screen was told to draw. */
    private var drawn = 0

    /** What the microphone hears, 100 ms at a time; nothing: it waits. */
    private val room = LinkedBlockingQueue<ShortArray>()

    @Before fun before() {
        shadowOf(ctx as android.app.Application).grantPermissions(Manifest.permission.RECORD_AUDIO)
        ShadowSpeechRecognizer.setIsOnDeviceRecognitionAvailable(true)
        ShadowAudioRecord.setSource(object : ShadowAudioRecord.AudioRecordSource {
            override fun readInShortArray(audioData: ShortArray, offsetInShorts: Int, sizeInShorts: Int, isBlocking: Boolean): Int {
                val a = room.poll(5, TimeUnit.MILLISECONDS) ?: return 0
                a.copyInto(audioData, offsetInShorts, 0, minOf(a.size, sizeInShorts))
                return minOf(a.size, sizeInShorts)
            }
        })
        ServerCaps.set(ctx, server.id, setOf("handshake", VoiceApi.CAPABILITY, VoiceApi.KEYBOARD, VoiceApi.HISTORY, VoiceApi.UNREAD, VoiceApi.TURN_ID))
        // Never asleep by itself, and nothing said aloud: news is only shown.
        VoicePrefs.setSilenceSeconds(ctx, 100_000)
        VoicePrefs.setVoiceOff(ctx, true)
        CruUnread.set(0)
    }

    @After fun after() { if (::cru.isInitialized) cru.release(); CruUnread.set(0); ShadowAudioRecord.clearSource() }

    private fun open(typing: Boolean, chat: Boolean = true) {
        VoicePrefs.setKeyboard(ctx, typing)
        VoicePrefs.setChatView(ctx, chat)
        client = CrundiClient(transport, CoroutineScope(Dispatchers.Main))
        val app = object : AppServices {
            override val shell: ShellSource = StaticShellSource(FakeServices.shellData)
            override val api: CrundiClient = client
        }
        cru = VoiceController(ctx, "test", { false }, onFinish = {}, world = CruWorld({ server }, { _, _ -> app }, ::now, Dispatchers.Main.immediate))
        CoroutineScope(Dispatchers.Main.immediate).launch { cru.ui.collect { drawn++ } }
        cru.shown(true)
        cru.open()
        go(50)
    }

    /** The clock moved on by [ms], with everything that falls due in it. */
    private fun go(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(ms, TimeUnit.MILLISECONDS)
    private val ui get() = cru.ui.value
    private fun word() = CruTone.of(ui, ui.state.phase).word
    private fun texts() = ui.history.flatMap { m -> listOfNotNull(m.said.takeIf { it.isNotEmpty() }?.let { "me: $it" }, m.speak.takeIf { it.isNotEmpty() }?.let { "cru: $it" }) }
    private fun asked(path: String) = fake.requests.count { it.path == path }
    private fun turn(id: Int, at: Long, said: String, speak: String, more: String = "") = """{"id":$id,"at":$at,"said":"$said","speak":"$speak","show":""$more}"""
    private fun news(id: Int, at: Long, speak: String) = turn(id, at, "", speak, ""","report":true""")
    private fun near(got: Long, want: Long) = got >= want * 0.9 - 10 && got <= want * 1.1 + 10

    // ─── typing ───

    @Test fun lostWhileTypingItIsTriedInStepsAndDrawsNothingWhileItWaits() {
        turns = listOf(turn(1, now(), "Good morning", "Good morning, Sir."))
        open(typing = true)
        assertEquals(1, tries.size); assertEquals("Ready", word())
        go(20_000)
        line.value = false; go(10)
        val n = tries.size; val at = now()
        cut()
        assertEquals("a blip says nothing", "Ready", word())
        go(100)
        assertEquals("the first try goes at once, and only its failing is said", "Offline", word())
        val d = drawn; val asks = fake.requests.size
        go(62_000)
        val gaps = (listOf(at) + tries.drop(n)).zipWithNext { a, b -> b - a }
        assertTrue("$gaps", gaps[0] <= 10 && listOf(1_000L, 2_000, 4_000, 8_000, 15_000, 15_000).withIndex().all { (i, w) -> near(gaps[i + 1], w) })
        assertEquals("nothing is drawn while it waits", d, drawn)
        assertEquals("nor asked", asks, fake.requests.size)

        // Meanwhile: two pieces of news and a turn from another device.
        turns = turns + news(2, at + 5_000, "The build passed.") + turn(3, at + 9_000, "What is next?", "The release, Sir.") + news(4, at + 12_000, "The deploy is done.")
        up = true
        val back = tries.size
        client.networkChanged(); go(50)
        assertEquals("the phone's network back: at once", back + 1, tries.size)
        assertEquals("Ready", word())
        val want = listOf("me: Good morning", "cru: Good morning, Sir.", "cru: The build passed.", "me: What is next?", "cru: The release, Sir.", "cru: The deploy is done.")
        assertEquals(want, texts())
        assertEquals("read once", 1, fake.requests.drop(asks).count { it.path == "/api/voice/history" })
        assertEquals("shown, never said", Phase.Listening, ui.state.phase)
        // The last of it comes down the new socket as well; then real news.
        live().single().say("""{"type":"report","speak":"The deploy is done.","show":""}"""); go(50)
        assertEquals(want, texts())
        live().single().say("""{"type":"report","speak":"All quiet.","show":""}"""); go(50)
        assertEquals(want + "cru: All quiet.", texts())
        // Lost once more: what was shown live is in the history now, and is not shown again.
        turns = turns + news(5, now() - 20, "All quiet.")
        go(15_000); cut(); up = true; go(100)
        assertEquals("Ready", word()); assertEquals(want + "cru: All quiet.", texts())
        // Lost again within seconds: the waits go on, no try at once.
        val k = tries.size
        cut(); go(500); assertEquals(k, tries.size)
        go(3_000); assertTrue(tries.size > k)
        cru.close(); val z = tries.size
        client.networkChanged(); line.value = true; go(60_000)
        assertEquals("closed: no more tries", z, tries.size)
    }

    @Test fun offScreenNothingIsTriedAndShownAgainItIsAtOnce() {
        open(typing = true); go(20_000)
        cru.shown(false)
        val n = tries.size
        cut(); go(120_000); client.networkChanged(); go(100)
        assertEquals(n, tries.size)
        up = true; cru.shown(true); go(50)
        assertEquals(n + 1, tries.size); assertEquals(1, live().size); assertEquals("Ready", word())
        // Off screen while it waits: the wait stops.
        go(15_000); cut(); go(1_500); cru.shown(false)
        val m = tries.size
        go(60_000); assertEquals(m, tries.size)
        // A try that hangs is one try, said Offline, and is given up after 15 s.
        hang = true; cru.shown(true); go(14_000)
        assertEquals(m + 1, tries.size); assertEquals("Offline", word())
        hang = false; up = true; go(4_000)
        assertEquals("Ready", word()); assertEquals(1, live().size)
    }

    @Test fun theAppsOwnConnectionBackBringsItBack() {
        open(typing = true); go(20_000)
        line.value = false; go(10); cut(); go(8_500)
        // The next try of its own would be some seconds away.
        val n = tries.size
        up = true; line.value = true
        while (client.events.status.value != mv.obitech.crundi.api.LiveStatus.Connected) go(100)
        go(50)
        assertEquals("Ready", word()); assertTrue(tries.size > n); assertEquals(1, live().size)
        // The network changed under an open socket: made anew, one open.
        go(20_000); val q = tries.size
        client.networkChanged(); go(50)
        assertEquals(q + 1, tries.size); assertEquals("Ready", word())
        assertEquals(1, live().size)
        // The app only back in front, nothing lost: left as it is.
        go(20_000); client.reconnect(); go(200)
        assertEquals(q + 1, tries.size)
    }

    @Test fun openedWhileTheServerIsAwayItStartsWhenItIsThere() {
        up = false
        open(typing = true); go(1_500)
        assertEquals("Offline", word()); assertEquals("", ui.blocked); assertFalse(ui.historyLoaded)
        turns = listOf(turn(1, now() - 60_000, "Good morning", "Good morning, Sir."))
        up = true; go(5_000)
        assertEquals("Ready", word())
        assertEquals(listOf("me: Good morning", "cru: Good morning, Sir."), texts())
        assertTrue("the settings, missed at opening", ui.spend != null)
        assertEquals("", ui.historyError)
    }

    // ─── the microphone ───

    private fun recogniser() = shadowOf(ShadowSpeechRecognizer.getLatestSpeechRecognizer())
    private fun words(t: String) = Bundle().apply { putStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION, arrayListOf(t)) }
    /** 100 ms of sound in the room; the microphone is a thread of its own, so what comes of it is waited for ([gets]). */
    private fun sound() { room.offer(ShortArray(1600) { 900 }) }
    private fun gets(s: Sock, bytes: Int): Boolean {
        val until = System.nanoTime() + 20_000_000_000L
        while (s.bytes < bytes && System.nanoTime() < until) Thread.sleep(5)
        return s.bytes >= bytes
    }
    private fun hears(s: Sock): Boolean { val was = s.bytes; sound(); return gets(s, was + 3_200) }

    @Test fun thePhonesRecogniserStandsInAndHandsBackBetweenTwoSentences() {
        open(typing = false)
        assertEquals("Listening", word()); assertTrue(live().single().mic); assertTrue(hears(live().single()))
        go(12_000)
        live().single().say("""{"type":"interim","text":"turn the"}"""); go(10)
        assertEquals("turn the", ui.state.heard)
        cut(); go(1_000)
        assertEquals("Offline", word()); assertEquals("half heard words have no end to come", "", ui.state.heard)
        recogniser().triggerOnReadyForSpeech(Bundle()); recogniser().triggerOnPartialResults(words("what time")); go(10)
        assertEquals("what time", ui.state.heard)
        // The server is back in the middle of his sentence: Offline goes, the stand-in keeps the sentence.
        up = true; go(4_000)
        val s = live().single()
        assertEquals("Listening", word()); assertEquals("what time", ui.state.heard)
        sound(); Thread.sleep(200)
        assertEquals("not in the middle of a sentence: the phone has the microphone", 1, room.size); assertEquals(0, s.bytes)
        room.clear()
        recogniser().triggerOnResults(words("what time is it")); go(10)
        assertEquals("the sentence is asked whole", "what time is it", ui.state.asked)
        assertTrue("after it, the server hears him again", hears(s))
        assertEquals(1, live().size)
    }

    @Test fun aBlipKeepsTheMicrophoneAndSaysNothing() {
        open(typing = false); go(12_000)
        val was = drawn
        cut(); up = true
        sound(); go(100)
        assertEquals("Listening", word()); assertTrue(live().single().mic)
        sound()
        assertTrue("what was said meanwhile goes too", gets(live().single(), 6_400))
        assertTrue("$was to $drawn", drawn - was <= 2)
    }

    @Test fun typingAndBackToVoiceTheMicrophoneIsHeard() {
        open(typing = false); go(12_000)
        cru.setKeyboard(true); go(50)
        assertFalse(live().single().mic); assertEquals("Ready", word())
        cru.setKeyboard(false); go(50)
        assertTrue(live().single().mic); assertEquals("Listening", word())
        assertTrue("without Cru having to speak first", hears(live().single()))
    }

    @Test fun switchedWhileLostItComesBackForWhatIsUsedNow() {
        open(typing = false); go(12_000)
        cut(); go(500); cru.setKeyboard(true); go(100)
        assertEquals("Offline", word())
        up = true; go(16_500)
        assertEquals("Ready", word()); assertFalse(live().single().mic)
    }

    @Test fun aServerThatCannotListenIsTriedLikeALostOne() {
        refuse = "No Deepgram key is set."
        open(typing = false); go(2_000)
        assertEquals("Offline", word()); assertEquals("", ui.blocked)
        recogniser().triggerOnResults(words("what time is it")); go(10)
        assertEquals("the phone hears him", "what time is it", ui.state.asked)
        assertTrue("not hammered: ${tries.size}", tries.size <= 4)
        refuse = ""; go(16_500)
        assertEquals(1, live().size); assertTrue(hears(live().single()))
    }

    // ─── asleep ───

    @Test fun newsWhileSheSleepsIsShownBeforeItIsSeen() {
        turns = listOf(turn(1, now(), "Good morning", "Good morning, Sir."))
        open(typing = false); go(12_000)
        val seen = asked("/api/voice/seen")
        cru.sleep(); go(50)
        assertEquals("Asleep", word()); assertEquals(0, live().size)
        val n = tries.size
        go(60_000); client.networkChanged(); go(50)
        assertEquals("asleep: no tries", n, tries.size)
        // Off screen as well: nothing is read, and the news stays unread.
        cru.shown(false)
        turns = turns + news(2, now(), "The night run is done.")
        CruUnread.set(1); go(50)
        assertEquals(1, CruUnread.count.value); assertEquals(2, texts().size); assertEquals(seen, asked("/api/voice/seen"))
        cru.shown(true); cru.open(); go(100)
        assertEquals(listOf("me: Good morning", "cru: Good morning, Sir.", "cru: The night run is done."), texts())
        assertEquals("seen once it is there", 0, CruUnread.count.value); assertEquals(seen + 1, asked("/api/voice/seen"))
        // Asleep with the conversation in view: shown as it comes, and once.
        cru.sleep(); go(50)
        turns = turns + news(3, now(), "All quiet.")
        CruUnread.set(1); go(50)
        assertEquals("cru: All quiet.", texts().last()); assertEquals("Asleep", word())
        cru.tapMic(); go(100)
        assertEquals("Listening", word()); assertEquals(4, texts().size)
    }

    @Test fun inTheVoiceViewWakingShowsTheNewestNewsUnseenAndUnsaid() {
        open(typing = false, chat = false); go(12_000)
        cru.sleep(); go(5_000)
        turns = listOf(news(1, now(), "The build passed."), news(2, now() + 1, "The deploy is done."))
        CruUnread.set(2); go(50)
        assertEquals("the dot stays: the conversation is not in view", 2, CruUnread.count.value)
        cru.tapMic(); go(100)
        assertEquals("The deploy is done.", ui.state.reply); assertEquals(Phase.Listening, ui.state.phase)
        cru.setChat(true); go(50)
        assertEquals(listOf("cru: The build passed.", "cru: The deploy is done."), texts()); assertEquals(0, CruUnread.count.value)
    }

    // ─── a turn on its way ───

    @Test fun anAnswerLostWithTheLineShowsOnce() {
        open(typing = true); go(12_000)
        var reached = false
        fake.on("POST /api/voice/turn") { reached = true; throw mv.obitech.crundi.api.ApiException(0, "gone") }
        cru.send("How far is it?"); go(50)
        assertTrue(reached); assertTrue(ui.history.last().lost)
        // It had arrived after all: the answer comes in under his words, no Resend.
        cut(); go(400)
        turns = listOf(turn(1, now() - 200, "How far is it?", "Two hours, Sir."))
        up = true; go(2_000)
        assertEquals(listOf("me: How far is it?", "cru: Two hours, Sir."), texts())
        assertFalse(ui.history.last().lost); assertEquals("", ui.lost); assertEquals("", ui.state.notice)
    }

    @Test fun kidModeSaysItsFriendlyLineInstead() {
        fake.on("GET /api/voice/kid", """{"ok":true,"on":true,"pinSet":true}""")
        ServerCaps.set(ctx, server.id, ServerCaps.get(ctx, server.id) + mv.obitech.crundi.api.KidApi.KID)
        open(typing = true); go(12_000)
        assertTrue(ui.kid?.on == true)
        cut(); go(200)
        assertEquals("Ready", word()); assertEquals(VoiceMachine.KID_LOST, ui.state.notice)
        up = true; go(2_000)
        assertEquals("", ui.state.notice)
    }

    companion object {
        /** 25 Dec 2026, 09:00 UTC. */
        private const val START = 1_798_189_200_000L
    }
}
