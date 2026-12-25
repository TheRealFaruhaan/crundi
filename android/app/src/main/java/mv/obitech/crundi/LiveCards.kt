package mv.obitech.crundi

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * The live card: what is showing while Claude works.
 *
 * One card per project, for as long as that project has a chat that is
 * working or waiting on the person. In the status bar it is a chip (how long
 * one chat has been at it, how many are, or that one needs you); opened, it
 * is a line per chat with the time it started, the ones that need action
 * first and marked. It opens the chat and does nothing else: there is no
 * Stop on it.
 *
 * Android calls this a Live Update, and is strict about it: an ongoing
 * notification with a title, in one of the system's own styles, that asks to
 * be promoted. No custom layout is allowed, so the card says what the
 * owner's sketch says in the shape Android gives it. On a phone older than
 * Android 16, or with promotion switched off, the same card is an ordinary
 * ongoing notification without the chip.
 *
 * The server sends a silent message each time a chat's state changes (see
 * tellPhonesState in webapp.js). What is known is kept on disk, because each
 * message says one chat's state and the card needs all of them.
 */
object LiveCards {
    const val CHANNEL = "live"
    private const val PREFS = "crundi.live"
    private const val KEY = "chats"
    // A chat that stopped reporting (the server restarted, the chat was
    // closed) must not sit in the status bar for ever.
    private const val STALE_MS = 6 * 60 * 60 * 1000L
    private const val DONE_SHOWN_MS = 6000L

    fun channel(ctx: Context) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        // Default importance, silenced: a card must not be MIN to be promoted,
        // and must never make a sound, since it changes many times a minute.
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Live card", NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = "While Claude is working"
            setSound(null, null)
            enableVibration(false)
            setShowBadge(false)
        })
    }

    private class Entry(val serverId: String, val chatId: String, val title: String, val project: String, val initials: String, val color: String, val colorDeep: String, val state: String, val since: Long, val at: Long, val icon: String = "", val words: String = "", val chatIcon: String = "") {
        val active get() = state == "working" || state == "waiting" || state == "needs-input"
        val needs get() = state == "needs-input"
        fun json() = JSONObject().put("serverId", serverId).put("chatId", chatId).put("title", title).put("project", project).put("initials", initials).put("color", color).put("colorDeep", colorDeep).put("state", state).put("since", since).put("at", at).put("icon", icon).put("words", words).put("chatIcon", chatIcon)
    }

    private fun load(ctx: Context): MutableMap<String, Entry> {
        val out = mutableMapOf<String, Entry>()
        val raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return out
        runCatching {
            val o = JSONObject(raw)
            for (k in o.keys()) {
                val e = o.getJSONObject(k)
                out[k] = Entry(e.getString("serverId"), e.getString("chatId"), e.optString("title", "Chat"), e.optString("project"), e.optString("initials", "C"), e.optString("color", "#6366f1"), e.optString("colorDeep", "#4f46e5"), e.optString("state"), e.optLong("since"), e.optLong("at"), e.optString("icon"), e.optString("words"), e.optString("chatIcon"))
            }
        }
        return out
    }

    private fun save(ctx: Context, map: Map<String, Entry>) {
        val o = JSONObject()
        for ((k, e) in map) o.put(k, e.json())
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, o.toString()).apply()
        // While a card shows a chat at work, the app stays running and online
        // (Link), so tapping the card shows the chat without reconnecting.
        val now = System.currentTimeMillis()
        Link.hold(ctx, "live", map.values.any { it.active && now - it.at <= STALE_MS })
    }

    private fun cardId(serverId: String, project: String) = "live:$serverId:$project".hashCode()

    /**
     * What a chat waits on, in the words the chat itself shows (D14, the
     * server's `waitingOn`), when the message carries them: on the chat
     * (`chat.waitingOn`) or beside it. An older server sends none.
     */
    internal fun waitingWords(payload: JSONObject): String {
        val w = payload.optJSONObject("chat")?.optJSONObject("waitingOn") ?: payload.optJSONObject("waitingOn")
        return w?.optString("words").orEmpty().trim()
    }

    /** A card line's ending: the server's words for what it waits on, else today's "needs you" / "waiting". */
    internal fun cardWords(state: String, words: String): String = when {
        state != "working" && words.isNotEmpty() -> "  · " + words
        state == "needs-input" -> "  · needs you"
        state == "waiting" -> "  · waiting"
        else -> ""
    }

    /** A silent message from the server: one chat's state has changed. */
    @Synchronized
    fun onState(ctx: Context, server: Server, payload: JSONObject) {
        val chat = payload.optJSONObject("chat") ?: return
        val id = chat.optString("id")
        if (id.isEmpty()) return
        val ref = ChatRef.from(server.id, chat)
        val map = load(ctx)
        val now = System.currentTimeMillis()
        map.entries.removeAll { now - it.value.at > STALE_MS }
        val state = payload.optString("state")
        val entry = Entry(server.id, id, ref.title, ref.project, ref.initials, ref.color, ref.colorDeep, state, payload.optLong("since", now).takeIf { it > 0 } ?: now, now, ref.icon, waitingWords(payload), ref.chatIcon)
        val wasActive = map[ref.key]?.active == true
        if (entry.active) map[ref.key] = entry else map.remove(ref.key)
        save(ctx, map)
        render(ctx, server.id, ref.project, map, justFinished = if (!entry.active && wasActive) entry else null)
    }

    /**
     * Catch up with a server: what it says is on the cards right now.
     *
     * A change of state is sent once, as it happens. A phone that was not
     * there to hear it (paired a moment later, switched off, the message
     * lost) knew nothing of that chat until its state changed again. So the
     * app asks, when it is opened and when it is paired, and what comes back
     * is taken as the whole truth for that server: each chat listed is drawn,
     * and a chat this phone still showed that is not listed has stopped
     * without our hearing of it, and is taken down quietly.
     */
    fun sync(ctx: Context, server: Server, states: org.json.JSONArray) {
        val listed = HashSet<String>()
        for (i in 0 until states.length()) {
            val one = states.optJSONObject(i) ?: continue
            val id = one.optJSONObject("chat")?.optString("id").orEmpty()
            if (id.isEmpty()) continue
            listed.add(id)
            // Already shown as it is (its state, what it waits on, its icon):
            // drawing it again would only make the card blink each time the app is opened.
            val known = synchronized(this) { load(ctx).values.firstOrNull { it.serverId == server.id && it.chatId == id } }
            val chat = one.optJSONObject("chat")
            if (known != null && known.state == one.optString("state") && known.words == waitingWords(one) && known.chatIcon == (chat?.let(ChatRef::chatIconOf) ?: "")) continue
            one.optJSONObject("chat")?.optJSONObject("mark")?.optString("icon")?.takeIf { it.isNotEmpty() }?.let { runCatching { Icons.ensure(ctx, server.id, it) } }
            onState(ctx, server, one)
        }
        synchronized(this) {
            val map = load(ctx)
            val gone = map.entries.filter { it.value.serverId == server.id && it.value.chatId !in listed }
            if (gone.isEmpty()) return
            val projects = gone.map { it.value.project }.toSet()
            for (g in gone) map.remove(g.key)
            save(ctx, map)
            for (p in projects) render(ctx, server.id, p, map, justFinished = null)
        }
    }

    /** Ask the server what is on the cards and catch up with it. Blocking: call it from Bg. */
    fun catchUp(ctx: Context, serverId: String) {
        val server = Servers.byId(ctx, serverId) ?: return
        val reply = Api.authed(ctx, serverId, "GET", "/api/push/mobile/states")
        // A server from before this existed answers 404, and one that cannot
        // be reached answers nothing: either way, leave the cards as they are.
        val states = reply.json?.takeIf { reply.ok }?.optJSONArray("states") ?: return
        sync(ctx, server, states)
        PushLog.add(ctx, "Caught up with ${server.host}: ${states.length()} chat(s) at work")
    }

    /** The chats of a server that are working, waiting, or waiting on the person, as last heard. */
    @Synchronized
    fun active(ctx: Context, serverId: String): List<ChatRef> {
        val now = System.currentTimeMillis()
        return load(ctx).values.filter { it.serverId == serverId && it.active && now - it.at <= STALE_MS }
            .map { ChatRef(it.serverId, it.chatId, it.title, it.project, it.initials, it.color, it.colorDeep, it.icon, it.chatIcon, if (it.state != "working") it.words else "") }
    }

    /** Forget everything about a server: it was removed from this phone. */
    @Synchronized
    fun forget(ctx: Context, serverId: String) {
        val map = load(ctx)
        val projects = map.values.filter { it.serverId == serverId }.map { it.project }.toSet()
        map.entries.removeAll { it.value.serverId == serverId }
        save(ctx, map)
        val nm = NotificationManagerCompat.from(ctx)
        for (p in projects) nm.cancel(cardId(serverId, p))
    }

    private fun clock(ms: Long) = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(ms))

    private fun render(ctx: Context, serverId: String, project: String, map: Map<String, Entry>, justFinished: Entry?) {
        val id = cardId(serverId, project)
        val nm = NotificationManagerCompat.from(ctx)
        val mine = map.values.filter { it.serverId == serverId && it.project == project }
        val needs = mine.filter { it.needs }.sortedBy { it.since }
        val working = mine.filter { !it.needs }.sortedBy { it.since }
        val ordered = needs + working

        if (ordered.isEmpty()) {
            if (justFinished == null) { nm.cancel(id); return }
            // The last chat of this project has finished. Say so for a moment,
            // then go: a card that vanished without a word would leave the
            // person wondering whether it finished or failed.
            val done = base(ctx, justFinished, project)
                .setContentTitle("Claude finished")
                .setContentText(justFinished.title)
                .setOngoing(false).setAutoCancel(true)
                .setTimeoutAfter(DONE_SHOWN_MS)
                .setShortCriticalText("Done")
                .setContentIntent(open(ctx, justFinished, id))
            runCatching { nm.notify(id, done.build()) }.onFailure { PushLog.add(ctx, "Android refused to show the live card: ${it.javaClass.simpleName}: ${it.message}") }
            return
        }

        val first = ordered.first()
        val title = when {
            needs.size == 1 -> "Claude needs you"
            needs.size > 1 -> "${needs.size} chats need you"
            working.size == 1 -> "Claude is working"
            else -> "${working.size} chats working"
        }
        val lines = ordered.joinToString("\n") { e ->
            (if (e.needs) "!  " else "") + clock(e.since) + "   " + e.title + cardWords(e.state, e.words)
        }
        val b = base(ctx, first, project)
            // Some phones set the timer straight after the title, with no gap.
            .setContentTitle(if (needs.isEmpty() && working.size == 1) title + "\u00A0\u00A0" else title)
            .setContentText(if (ordered.size == 1) first.title else lines.lineSequence().first())
            .setStyle(NotificationCompat.BigTextStyle().bigText(lines))
            .setOngoing(true)
            .setRequestPromotedOngoing(true)
            .setTimeoutAfter(STALE_MS)
            .setContentIntent(open(ctx, first, id))
            .addAction(0, if (needs.isNotEmpty()) "Open" else "Open chat", open(ctx, first, id))
        // The same chat as a bubble, for carrying on with something else.
        // Android draws a notification's buttons as words on most phones,
        // whatever icon they are given, so it has both.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) b.addAction(R.drawable.ic_bubble, "Bubble", bubble(ctx, first, id))
        // The chip. Seven characters or fewer is all Android promises to show.
        when {
            needs.isNotEmpty() -> b.setShortCriticalText("Action")
            working.size == 1 -> b.setUsesChronometer(true).setWhen(first.since).setShowWhen(true)
            else -> b.setShortCriticalText("${working.size} chats")
        }
        // No Stop here. A notification is too easy to touch by accident for
        // something that throws away a turn of work; stopping is done in the
        // chat, where it is deliberate.
        // Posting a card again replays whatever entrance the phone gives a
        // live card, so it is posted only when what it says has changed.
        val says = "${first.icon}|$title|$lines|${needs.size}|${working.size}|${first.since}|${working.firstOrNull { it.state == "working" } != null}"
        if (lastSaid[id] == says && (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).activeNotifications.any { it.id == id }) return
        lastSaid[id] = says
        val built = b.build()
        runCatching { nm.notify(id, built) }.onFailure { PushLog.add(ctx, "Android refused to show the live card: ${it.javaClass.simpleName}: ${it.message}") }
        noteChip(ctx, id, built)
    }

    private val lastSaid = HashMap<Int, String>()

    // Whether the phone gave the card its chip, said once per change, so that
    // "it is in the panel but not in the status bar" has an answer.
    private var lastChipNote = ""
    private fun noteChip(ctx: Context, id: Int, built: android.app.Notification) {
        val note = when {
            Build.VERSION.SDK_INT < 36 -> "Live card shown without a status bar chip: this phone runs Android ${Build.VERSION.RELEASE}, and the chip needs Android 16"
            else -> {
                val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                val allowed = runCatching { nm.canPostPromotedNotifications() }.getOrDefault(false)
                val fits = runCatching { built.hasPromotableCharacteristics() }.getOrDefault(false)
                val promoted = nm.activeNotifications.firstOrNull { it.id == id }?.notification?.let { (it.flags and 0x00040000) != 0 }
                "Live card: chip allowed for Crundi = $allowed, card meets Android's rules = $fits, Android promoted it = ${promoted ?: "unknown"}"
            }
        }
        if (note != lastChipNote) { lastChipNote = note; PushLog.add(ctx, note) }
    }

    private fun base(ctx: Context, e: Entry, project: String): NotificationCompat.Builder {
        return NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat)
            // No large picture. That is a SECOND picture, on the right of the
            // card, and what was asked for is the one on the left to change.
            // The one on the left is not the app's to set: a phone draws it
            // from the app's own icon (Samsung) or the small icon (others).
            .setSubText(project.ifEmpty { "Crundi" })
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            // Nothing of Samsung's own here. One UI keeps its Now Bar to apps on
            // its list, and to any app once the person turns on Developer
            // options, Live notifications for all apps. The undocumented extra android.ongoingActivityNoti.automation
            // also lets a card in, but that is One UI's lane for Gemini acting
            // in an app: the card is headed "Gemini Intelligence", with its
            // logo and glow, whatever automationPackage says. Do not add it back.
    }

    private fun open(ctx: Context, e: Entry, code: Int): PendingIntent = PendingIntent.getActivity(
        ctx, code,
        Intent(ctx, MainActivity::class.java).setAction("open:${e.serverId}:/chat/${e.chatId}").putExtra(Notifier.EXTRA_SERVER, e.serverId).putExtra(Notifier.EXTRA_PATH, "/chat/${e.chatId}")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    private fun bubble(ctx: Context, e: Entry, code: Int): PendingIntent = PendingIntent.getActivity(
        ctx, code,
        Intent(ctx, BubbleActivity::class.java).setAction("bubble:${e.serverId}:${e.chatId}").putExtra(Notifier.EXTRA_SERVER, e.serverId).putExtra(Notifier.EXTRA_CHAT, e.chatId)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION or Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    /** Whether the phone will show the chip at all. Null when the phone is too old to have one. */
    fun chipAllowed(ctx: Context): Boolean? {
        if (Build.VERSION.SDK_INT < 36) return null
        return runCatching { (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).canPostPromotedNotifications() }.getOrNull()
    }
}
