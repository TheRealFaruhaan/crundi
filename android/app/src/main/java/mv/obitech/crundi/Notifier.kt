package mv.obitech.crundi

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.graphics.Typeface
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.compose.ui.graphics.toArgb
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.app.RemoteInput
import androidx.core.content.LocusIdCompat
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import mv.obitech.crundi.ui.theme.DsColors
import org.json.JSONObject

/** One chat, as much of it as a notification or a bubble needs. */
class ChatRef(val serverId: String, val id: String, val title: String, val project: String, val initials: String, val color: String, val colorDeep: String, val icon: String = "", val chatIcon: String = "", val words: String = "") {
    /** Android's name for this conversation: the same wherever it is mentioned, or its bubble and its notifications will not find each other. */
    val key: String get() = "chat:$serverId:$id"
    val notificationId: Int get() = key.hashCode()

    companion object {
        /** The chat's own icon's name (3.13: `chat.icon.name`, capability "chat-icons"), one the set draws; "" when none or an older server's. */
        fun chatIconOf(chat: JSONObject): String =
            chat.optJSONObject("icon")?.optString("name")?.takeIf { mv.obitech.crundi.ui.chats.ChatIcons.known(it) }.orEmpty()

        fun from(serverId: String, chat: JSONObject): ChatRef {
            val mark = chat.optJSONObject("mark")
            return ChatRef(
                serverId, chat.optString("id"), chat.optString("title", "Chat").ifEmpty { "Chat" }, chat.optString("project"),
                mark?.optString("initials")?.ifEmpty { null } ?: "C", mark?.optString("color")?.ifEmpty { null } ?: "#6366f1", mark?.optString("colorDeep")?.ifEmpty { null } ?: "#4f46e5",
                mark?.optString("icon").orEmpty(),
                chatIconOf(chat),
            )
        }
    }
}

/**
 * Showing notifications.
 *
 * A notification about a chat is shown the way Android shows a conversation:
 * under that chat's name and picture, with a box to answer in, and able to
 * float as a bubble. To Android a conversation is three things that have to
 * agree: a long-lived shortcut, a notification in the messaging style that
 * names that shortcut, and (for the bubble) what to open when it is tapped.
 * All three are made here, from one ChatRef.
 */
object Notifier {
    // "chats" was the first channel, made without vibration. Android does not
    // let an app change a channel it has already made, so the fix is a new
    // channel and the removal of the old one.
    const val CHATS = "chats.v2"
    private const val CHATS_OLD = "chats"
    const val SERVER = "server"
    // Something is waiting on the person: a secret to release, a permission
    // to grant. These interrupt, and vibrate, where news about a service does
    // not. (A chat that needs you already goes to the Chats channel.)
    const val REQUESTS = "requests"
    private val REQUEST_KINDS = setOf("secretRequest", "collabPermission", "needsInput")
    const val EXTRA_SERVER = "server"
    const val EXTRA_PATH = "path"
    const val EXTRA_CHAT = "chat"
    const val EXTRA_NOTIFICATION = "notification"
    const val KEY_REPLY = "reply"
    const val EXTRA_REQUEST = "request"
    const val EXTRA_BEHAVIOR = "behavior"

    fun channels(ctx: Context) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        runCatching { nm.deleteNotificationChannel(CHATS_OLD) }
        val chats = NotificationChannel(CHATS, "Chats", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Claude finished, or needs you"
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 180, 120, 180)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) setAllowBubbles(true)
        }
        val server = NotificationChannel(SERVER, "Server", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "Services, updates and everything else" }
        val requests = NotificationChannel(REQUESTS, "Requests", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Claude is waiting for your approval"
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 180, 120, 180)
        }
        nm.createNotificationChannels(listOf(chats, requests, server, urgentChannel(ctx, throughDnd = false)))
        urgentDndChannel(ctx)
    }

    // ─── Urgent alerts (alert_user) ───
    // android/URGENT-ALERTS.md has the policy check behind all of this. In
    // short: a loud, insistent, heads-up notification; no full-screen intent,
    // no fake call, no exact alarm; Do Not Disturb only if the person asks.

    private fun alarmTone() = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)

    private fun urgentChannel(ctx: Context, throughDnd: Boolean): NotificationChannel =
        NotificationChannel(
            if (throughDnd) UrgentAlerts.CHANNEL_DND else UrgentAlerts.CHANNEL,
            if (throughDnd) "Urgent, through Do Not Disturb" else "Urgent",
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = if (throughDnd) "Claude needs you now. Rings at alarm volume, even in Do Not Disturb, until you look."
            else "Claude needs you now. Rings until you look."
            // The alarm tone, so it does not sound like everything else. On
            // the plain channel it plays as a notification, not as an alarm:
            // Android lets anything with alarm usage through Do Not Disturb
            // (alarms are allowed there by default) and plays it at alarm
            // volume in silent mode, which would be the bypass the person has
            // not asked for. The opt-in channel is where it is an alarm.
            setSound(
                alarmTone(),
                AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(if (throughDnd) AudioAttributes.USAGE_ALARM else AudioAttributes.USAGE_NOTIFICATION_EVENT)
                    .build(),
            )
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 700, 300, 700, 300, 700)
            enableLights(true)
            lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            // Android keeps this only if the app holds Do Not Disturb access
            // when the channel is made (or remade while the person has not
            // touched it), which is why this channel is made only then.
            if (throughDnd) setBypassDnd(true)
        }

    /** Make the Do Not Disturb channel if the person wants it and Android allows it; take it away if not. */
    fun urgentDndChannel(ctx: Context) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (UrgentAlerts.dndOptIn(ctx) && nm.isNotificationPolicyAccessGranted) runCatching { nm.createNotificationChannel(urgentChannel(ctx, throughDnd = true)) }
        else runCatching { nm.deleteNotificationChannel(UrgentAlerts.CHANNEL_DND) }
    }

    /** An alert from alert_user (kind "alert"): rings until seen, or shown quietly, as [UrgentAlerts.decide] says. */
    fun alert(ctx: Context, server: Server, payload: JSONObject) {
        val urgent = payload.optBoolean("urgent")
        val downgraded = payload.optBoolean("downgraded")
        val level = UrgentAlerts.levelOf(urgent, downgraded)
        // The Do Not Disturb channel may have been removed in Android's
        // settings, or access taken back, since Settings last looked.
        if (urgent && UrgentAlerts.dndOptIn(ctx)) urgentDndChannel(ctx)
        val dndReady = UrgentAlerts.dndGranted(ctx) && UrgentAlerts.dndChannelBypasses(ctx)
        val fullReady = UrgentAlerts.fullScreenOptIn(ctx) && UrgentAlerts.fullScreenGranted(ctx)
        val d = UrgentAlerts.decide(payload, UrgentAlerts.serverOn(ctx, server.id), UrgentAlerts.dndOptIn(ctx), dndReady, SERVER, fullReady)
        // Never the text: server, level and outcome only (PushLog's rule).
        PushLog.add(ctx, "From ${server.host}: an alert ($level), ${d.outcome.log}${if (d.fullScreen) ", full screen" else ""}")
        val title = payload.optString("title", "Crundi").ifEmpty { "Crundi" }
        val body = plain(payload.optString("body")).ifEmpty { title }
        val at = payload.optLong("at", System.currentTimeMillis())
        val chatJson = payload.optJSONObject("chat")?.takeIf { it.optString("id").isNotEmpty() }
        val chatId = chatJson?.optString("id").orEmpty()
        val url = homepoolTarget(payload) ?: if (payload.optBoolean("cruChat")) mv.obitech.crundi.voice.CruUnread.CHAT_PATH else if (chatId.isNotEmpty()) "/chat/$chatId" else inboxPath(payload) ?: payload.optString("url", "/").let { if (it.startsWith("/") && !it.startsWith("//")) it else "/" }
        // Its own notification each time: one that only updated an earlier
        // alert still in the shade would buzz but never open full screen
        // (Android opens that only for a notification that is new).
        val id = UrgentAlerts.alertId(server.id, chatId, at)
        val where = listOfNotNull(chatJson?.optString("title")?.takeIf { it.isNotEmpty() }, server.host).joinToString(" · ")
        // What the server is waiting to hear about (alert_user), and for how
        // long it rings before it counts as unanswered.
        val alertId = payload.optString("alertId")
        val ringMs = UrgentAlerts.ringMs(ctx)
        val postedAt = System.currentTimeMillis()
        // Everything the alert's buttons and screen need to answer it.
        fun Intent.alertExtras(): Intent = putExtra(EXTRA_NOTIFICATION, id).putExtra(EXTRA_SERVER, server.id).putExtra(EXTRA_PATH, url)
            .putExtra(AlertActivity.EXTRA_TITLE, title).putExtra(AlertActivity.EXTRA_BODY, body).putExtra(AlertActivity.EXTRA_WHERE, where)
            .putExtra(AlertAnswers.EXTRA_ALERT, alertId).putExtra(AlertAnswers.EXTRA_POSTED, postedAt).putExtra(AlertAnswers.EXTRA_RING_MS, ringMs)
            .putExtra(AlertAnswers.EXTRA_PAYLOAD, payload.toString())
        val b = NotificationCompat.Builder(ctx, d.channel)
            .setSmallIcon(R.drawable.ic_stat).setColor(ctx.getColor(R.color.accent))
            .setContentTitle(title).setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body)).setSubText(where)
            .setWhen(at).setShowWhen(true).setAutoCancel(true)
            .setContentIntent(
                // Opening it is attending it: MainActivity tells the server.
                PendingIntent.getActivity(
                    ctx, id,
                    Intent(ctx, MainActivity::class.java).setAction("alert-open:$id").putExtra(EXTRA_SERVER, server.id).putExtra(EXTRA_PATH, url).putExtra(AlertAnswers.EXTRA_ALERT, alertId)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
                    flags(false),
                )
            )
            // On the lock screen: that something urgent came, and from where.
            // What it says waits for the phone to be unlocked, as the person's
            // lock screen settings decide.
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(
                NotificationCompat.Builder(ctx, d.channel)
                    .setSmallIcon(R.drawable.ic_stat).setColor(ctx.getColor(R.color.accent))
                    .setContentTitle(if (d.rings) "Urgent alert" else "Alert").setContentText(server.host)
                    .build()
            )
        // No category: CATEGORY_ALARM (and reminder, event, message) are the
        // ones Do Not Disturb lets through by rule, and ringing through it
        // must stay the person's choice (the Do Not Disturb channel). The
        // channel's high importance is what makes it a heads-up.
        if (d.rings) {
            b.setPriority(NotificationCompat.PRIORITY_MAX)
            // It rings for the person's ring time (App settings), then goes,
            // counted as unanswered, leaving a missed-alert notice.
            b.setTimeoutAfter(ringMs)
            // Stop it without opening the app.
            val dismiss = PendingIntent.getBroadcast(
                ctx, id,
                Intent(ctx, AlertDismissReceiver::class.java).setAction("dismiss:$id").alertExtras(),
                flags(false),
            )
            b.addAction(NotificationCompat.Action.Builder(R.drawable.ic_stat, "Dismiss", dismiss).setShowsUserInterface(false).build())
            // Snooze: the alert screen, where the four times are.
            val snooze = PendingIntent.getActivity(
                ctx, id + 1,
                Intent(ctx, AlertActivity::class.java).setAction("snooze:$id").alertExtras().addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                flags(false),
            )
            b.addAction(NotificationCompat.Action.Builder(R.drawable.ic_stat, "Snooze", snooze).build())
            // Swiped away, or the ring time ran out (AlertDismissReceiver tells them apart).
            b.setDeleteIntent(
                PendingIntent.getBroadcast(ctx, id + 2, Intent(ctx, AlertDismissReceiver::class.java).setAction("deleted:$id").alertExtras(), flags(false))
            )
            if (d.fullScreen) {
                // Locked or asleep: the alert screen opens over the lock
                // screen. In use: Android shows the heads-up instead.
                val screen = Intent(ctx, AlertActivity::class.java).setAction("alert:$id").alertExtras()
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION)
                b.setFullScreenIntent(PendingIntent.getActivity(ctx, id, screen, flags(false)), true)
            }
        }
        val n = b.build()
        // The sound and vibration repeat until it is opened, dismissed, or the
        // shade is pulled down over it. Anything not ringing plays once.
        if (d.insistent) n.flags = n.flags or Notification.FLAG_INSISTENT
        post(ctx, id, n)
        // alert_user is waiting: say it is ringing, and for how long.
        if (d.rings && alertId.isNotEmpty()) AlertAnswers.report(ctx, server.id, alertId, "ringing", ringMs = ringMs)
    }

    /**
     * Where a notification about a chat's homepool request goes (the server
     * sends it with the url "/#homepool" and the asking chat): that chat, where
     * the request's card waits at the end of the conversation to be answered
     * (capability "homepool-in-chat"). Without a chat (an older server's), the
     * Settings › Homepool. Null for any other notification.
     */
    fun homepoolTarget(payload: JSONObject): String? {
        if (!payload.optString("url").startsWith("/#homepool")) return null
        val chat = payload.optJSONObject("chat")?.optString("id").orEmpty()
        return if (Regex("^[A-Za-z0-9_-]{1,80}$").matches(chat)) "/chat/$chat" else "/settings/homepool"
    }

    /** The ring time ran out with nobody answering: a quiet notice it was missed, which opens the chat. */
    fun alertMissed(ctx: Context, serverId: String, id: Int, title: String, where: String, url: String) {
        post(
            ctx, id,
            NotificationCompat.Builder(ctx, SERVER)
                .setSmallIcon(R.drawable.ic_stat).setColor(ctx.getColor(R.color.accent))
                .setContentTitle("Missed urgent alert").setContentText(title).setSubText(where)
                .setStyle(NotificationCompat.BigTextStyle().bigText(title))
                .setAutoCancel(true).setSilent(true)
                .setContentIntent(openMain(ctx, serverId, url, id)),
        )
    }

    /** The chat's mark as a picture: its initials on its project's colour. */
    fun markBitmap(ctx: Context, chat: ChatRef, adaptive: Boolean): Bitmap {
        val size = Ui.dp(ctx, 108)
        // The chat's own icon (3.13) where it has one, beside its title in the bubble and the conversation: the flat
        // icon in white on the project's colour. Else the project's own icon where it has one and the phone has it
        // kept; the letters on the project's colour otherwise.
        chatIconBitmap(chat, size, adaptive)?.let { return it }
        Icons.cached(ctx, chat.serverId, chat.icon)?.let { icon -> runCatching { Icons.head(icon, size, adaptive) }.getOrNull()?.let { return it } }
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val a = runCatching { Color.parseColor(chat.color) }.getOrDefault(DsColors.CruListenDeep.toArgb())
        val b = runCatching { Color.parseColor(chat.colorDeep) }.getOrDefault(DsColors.Brand2.toArgb())
        val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = LinearGradient(0f, 0f, size.toFloat(), size.toFloat(), a, b, Shader.TileMode.CLAMP) }
        // An adaptive icon is cut to shape by the launcher and wants the whole
        // square filled; a plain one is drawn already round.
        if (adaptive) c.drawRect(0f, 0f, size.toFloat(), size.toFloat(), fill) else c.drawCircle(size / 2f, size / 2f, size / 2f, fill)
        val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = DsColors.Paper.toArgb()
            typeface = Typeface.DEFAULT_BOLD
            textAlign = Paint.Align.CENTER
            textSize = size * (if (adaptive) 0.26f else 0.36f) * (if (chat.initials.length > 1) 1f else 1.15f)
        }
        c.drawText(chat.initials, size / 2f, size / 2f - (text.descent() + text.ascent()) / 2f, text)
        return bmp
    }

    /** The chat's flat icon (ChatRef.chatIcon, one of IconPaths') drawn white on the project's colour; null without one. */
    internal fun chatIconBitmap(chat: ChatRef, size: Int, adaptive: Boolean): Bitmap? {
        val paths = chat.chatIcon.takeIf { it.isNotEmpty() }?.let { mv.obitech.crundi.ui.icons.IconPaths.all[it] } ?: return null
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val a = runCatching { Color.parseColor(chat.color) }.getOrDefault(DsColors.CruListenDeep.toArgb())
        val b = runCatching { Color.parseColor(chat.colorDeep) }.getOrDefault(DsColors.Brand2.toArgb())
        val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = LinearGradient(0f, 0f, size.toFloat(), size.toFloat(), a, b, Shader.TileMode.CLAMP) }
        if (adaptive) c.drawRect(0f, 0f, size.toFloat(), size.toFloat(), fill) else c.drawCircle(size / 2f, size / 2f, size / 2f, fill)
        // The icon's 24 grid: half the picture (a third in an adaptive one, which the launcher cuts to its middle), centred.
        val glyph = size * (if (adaptive) 0.34f else 0.5f)
        val k = glyph / 24f
        val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = DsColors.Paper.toArgb(); style = Paint.Style.STROKE; strokeWidth = 2f
            strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND
        }
        c.save()
        c.translate((size - glyph) / 2f, (size - glyph) / 2f)
        c.scale(k, k)
        for (d in paths) runCatching { androidx.core.graphics.PathParser.createPathFromPathData(d) }.getOrNull()?.let { c.drawPath(it, stroke) }
        c.restore()
        return bmp
    }

    private fun flags(mutable: Boolean) = PendingIntent.FLAG_UPDATE_CURRENT or
        (if (mutable && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else PendingIntent.FLAG_IMMUTABLE)

    private fun openMain(ctx: Context, serverId: String, path: String, code: Int): PendingIntent =
        PendingIntent.getActivity(
            ctx, code,
            Intent(ctx, MainActivity::class.java).setAction("open:$serverId:$path").putExtra(EXTRA_SERVER, serverId).putExtra(EXTRA_PATH, path)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            flags(false),
        )

    fun chatIntent(ctx: Context, chat: ChatRef): Intent =
        Intent(ctx, ChatActivity::class.java).setAction("chat:${chat.key}")
            .putExtra(EXTRA_SERVER, chat.serverId).putExtra(EXTRA_CHAT, chat.id).putExtra(ChatActivity.EXTRA_TITLE, chat.title)

    /** Tell Android this chat is a conversation. Needed before it can be a bubble, and cheap to repeat. */
    private fun publishShortcut(ctx: Context, chat: ChatRef, person: Person) {
        val shortcut = ShortcutInfoCompat.Builder(ctx, chat.key)
            .setLongLived(true)
            .setShortLabel(chat.title.take(40))
            .setLongLabel(if (chat.project.isNotEmpty()) "${chat.title} (${chat.project})".take(80) else chat.title.take(80))
            .setIcon(IconCompat.createWithAdaptiveBitmap(markBitmap(ctx, chat, adaptive = true)))
            .setPerson(person)
            .setLocusId(LocusIdCompat(chat.key))
            .setIntent(chatIntent(ctx, chat).setAction(Intent.ACTION_VIEW))
            .build()
        runCatching { ShortcutManagerCompat.pushDynamicShortcut(ctx, shortcut) }
    }

    // ─── The chat's suggested next message ───
    // The chat page offers one above the message box ("Suggested, tap to
    // send"). The same one is offered on the chat's notification, as a
    // choice under it. It arrives by itself, a moment after Claude finishes,
    // so it is kept here until the notification is drawn or redrawn.
    private const val SUGGEST_PREFS = "crundi.suggest"
    private const val SUGGEST_FRESH_MS = 30 * 60 * 1000L

    private fun suggestionFor(ctx: Context, chat: ChatRef): String? {
        val raw = ctx.getSharedPreferences(SUGGEST_PREFS, Context.MODE_PRIVATE).getString(chat.key, null) ?: return null
        val at = raw.substringBefore('|').toLongOrNull() ?: return null
        if (System.currentTimeMillis() - at > SUGGEST_FRESH_MS) return null
        return raw.substringAfter('|').takeIf { it.isNotBlank() }
    }

    private fun rememberSuggestion(ctx: Context, chat: ChatRef, text: String) {
        val e = ctx.getSharedPreferences(SUGGEST_PREFS, Context.MODE_PRIVATE).edit()
        if (text.isBlank()) e.remove(chat.key) else e.putString(chat.key, "${System.currentTimeMillis()}|$text")
        e.apply()
    }

    /** A suggestion has arrived, or been withdrawn (empty). Redraw the chat's notification if it is showing. */
    fun suggest(ctx: Context, server: Server, payload: JSONObject) {
        val chatJson = payload.optJSONObject("chat") ?: return
        if (chatJson.optString("id").isEmpty()) return
        val chat = ChatRef.from(server.id, chatJson)
        rememberSuggestion(ctx, chat, payload.optString("suggestion"))
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val showing = nm.activeNotifications.firstOrNull { it.id == chat.notificationId }?.notification ?: return
        // A bubble shows the suggestion itself, above its message box, and
        // has no notification in the shade to put it under. Posting the
        // notification again there changes nothing anyone can see, and it
        // happens at the very moment a message is sent (the suggestion is
        // withdrawn), which is when bubbles were seen to close.
        if (isBubble(ctx, chat, showing)) return
        val style = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(showing) ?: return
        // Quietly: the notification is already there, this only adds to it.
        post(ctx, chat.notificationId, chatBuilder(ctx, chat, style, person(ctx, chat)).setOnlyAlertOnce(true).setSilent(true))
    }

    private fun chatBuilder(ctx: Context, chat: ChatRef, style: NotificationCompat.MessagingStyle, person: Person): NotificationCompat.Builder {
        publishShortcut(ctx, chat, person)
        val suggestion = suggestionFor(ctx, chat)
        val reply = PendingIntent.getBroadcast(
            ctx, chat.notificationId,
            Intent(ctx, ReplyReceiver::class.java).setAction("reply:${chat.key}").putExtra(EXTRA_SERVER, chat.serverId).putExtra(EXTRA_CHAT, chat.id),
            flags(true),
        )
        val b = NotificationCompat.Builder(ctx, CHATS)
            .setSmallIcon(R.drawable.ic_stat)
            .setColor(ctx.getColor(R.color.accent))
            .setStyle(style)
            .setShortcutId(chat.key)
            .setLocusId(LocusIdCompat(chat.key))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .addPerson(person)
            .setAutoCancel(true)
            .setContentIntent(openMain(ctx, chat.serverId, "/chat/${chat.id}", chat.notificationId))
            .addAction(
                NotificationCompat.Action.Builder(R.drawable.ic_stat, "Reply", reply)
                    .addRemoteInput(
                        RemoteInput.Builder(KEY_REPLY).setLabel("Message Claude")
                            .apply { if (suggestion != null) setChoices(arrayOf<CharSequence>(suggestion)) }
                            .build()
                    )
                    .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY)
                    .setShowsUserInterface(false)
                    // Android's own guesses at a reply (a thumbs up, "OK")
                    // are for people. To Claude they are noise at best.
                    .setAllowGeneratedReplies(false)
                    .build()
            )
        // What the bubble opens: this chat by itself, in the compact page.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val target = PendingIntent.getActivity(ctx, chat.notificationId, chatIntent(ctx, chat), flags(true))
            b.setBubbleMetadata(
                NotificationCompat.BubbleMetadata.Builder(target, IconCompat.createWithAdaptiveBitmap(markBitmap(ctx, chat, adaptive = true)))
                    .setDesiredHeight(640)
                    .build()
            )
        }
        return b
    }

    private fun person(ctx: Context, chat: ChatRef): Person =
        Person.Builder().setName(chat.title).setKey(chat.key).setIcon(IconCompat.createWithBitmap(markBitmap(ctx, chat, adaptive = false))).setImportant(true).build()

    private fun me(): Person = Person.Builder().setName("You").build()

    // Markdown shown raw reads as noise in two lines of a notification.
    private fun plain(text: String): String = text.replace(Regex("""(\*\*|__|`{1,3})"""), "").replace(Regex("""(?m)^#{1,6}\s+"""), "").trim()

    private fun post(ctx: Context, id: Int, b: NotificationCompat.Builder) {
        // An urgent alert is ringing: anything else that sounds or buzzes now
        // would stop it (Android plays one sound at a time), so it is shown
        // silently until the alert has been seen or dismissed.
        val n = b.build()
        if (!UrgentAlerts.isUrgentChannel(n.channelId) && urgentRinging(ctx)) {
            PushLog.add(ctx, "Shown silently: an urgent alert is still ringing")
            post(ctx, id, b.setSilent(true).build())
        } else post(ctx, id, n)
    }

    /** Is one of this app's urgent alerts still up and ringing? */
    private fun urgentRinging(ctx: Context): Boolean = runCatching {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val now = System.currentTimeMillis()
        UrgentAlerts.ringing(nm.activeNotifications.map { UrgentAlerts.Showing(it.notification.channelId, it.notification.flags, now - it.postTime) })
    }.getOrDefault(false)

    private fun post(ctx: Context, id: Int, n: Notification) {
        // Refused permission is the person's answer, not an error, but it is
        // worth a line: "nothing appeared" needs a reason somebody can find.
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) { PushLog.add(ctx, "Not shown: notifications are turned off for Crundi"); return }
        runCatching { NotificationManagerCompat.from(ctx).notify(id, n) }
            .onFailure { PushLog.add(ctx, "Android refused to show a notification: ${it.javaClass.simpleName}: ${it.message}") }
    }

    /** A notification made here, on the phone, with no server involved: it proves or disproves the last step by itself. */
    fun localTest(ctx: Context) {
        post(
            ctx, "localtest".hashCode(),
            NotificationCompat.Builder(ctx, SERVER)
                .setSmallIcon(R.drawable.ic_stat).setColor(ctx.getColor(R.color.accent))
                .setContentTitle("Crundi").setContentText("This phone can show Crundi's notifications.")
                .setAutoCancel(true),
        )
        PushLog.add(ctx, "Showed a test notification made on this phone")
    }

    // ─── Taking notifications down once they have been attended to ───

    /**
     * A chat is being looked at, or has moved on: its notification can go.
     * Unless it is a bubble. A bubble IS its notification, and cancelling one
     * takes the bubble off the screen; Android hides a bubble's entry in the
     * shade by itself when the bubble is opened.
     */
    fun clearChat(ctx: Context, serverId: String, chatId: String, evenBubble: Boolean = false, why: String = "") {
        val id = "chat:$serverId:$chatId".hashCode()
        // The chat's own window is open, which is to say its bubble is. What
        // Android reports about the notification is not asked at all here:
        // the window existing is the fact, and nothing takes it down but the
        // main window showing the same chat.
        val windowOpen = ChatActivity.isOpen(serverId, chatId)
        if (windowOpen && !evenBubble) return
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val showing = nm.activeNotifications.firstOrNull { it.id == id }?.notification
        if (showing == null) {
            // Said once per chat, not every three seconds: "the bubble stayed"
            // needs to show whether Android still had a notification for it.
            if (evenBubble) traceOnce(ctx, id, "Nothing to take down for $chatId: Android lists no notification for it (its own window ${if (windowOpen) "is" else "is not"} open)")
            return
        }
        // `evenBubble` is for the main window: a chat open there does not
        // also need its own head floating over it.
        val bubble = (showing.flags and android.app.Notification.FLAG_BUBBLE) != 0
        if (!evenBubble && bubble) return
        nm.cancel(id)
        // A bubble going away is worth a line: "it closed by itself" needs a
        // reason somebody can find.
        if (bubble || windowOpen) PushLog.add(ctx, "Took a chat's bubble down: $why")
        if (evenBubble && nm.activeNotifications.any { it.id == id }) traceOnce(ctx, id, "Asked Android to take $chatId down, and it is still listed")
        else traced.remove(id)
    }

    // The last trace line written per notification, so a line repeated every
    // few seconds is written once.
    private val traced = HashMap<Int, String>()
    fun traceOnce(ctx: Context, id: Int, line: String) = synchronized(traced) {
        if (traced[id] == line) return
        traced[id] = line
        PushLog.add(ctx, line)
    }

    /** Is this chat floating as a bubble, or open in its own window? */
    private fun isBubble(ctx: Context, chat: ChatRef, showing: android.app.Notification?): Boolean =
        ChatActivity.isOpen(chat.serverId, chat.id) || (showing != null && (showing.flags and android.app.Notification.FLAG_BUBBLE) != 0)

    /** Every request of these kinds has been answered somewhere: take those notifications down. */
    fun clearKinds(ctx: Context, server: Server, payload: JSONObject) {
        val kinds = payload.optJSONArray("clear") ?: return
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        for (i in 0 until kinds.length()) nm.cancel("srv:${server.id}:${kinds.optString(i)}".hashCode())
    }

    /** Chats whose own request has been answered: their notifications have nothing left to say. */
    fun clearChats(ctx: Context, server: Server, payload: JSONObject) {
        val chats = payload.optJSONArray("chats") ?: return
        for (i in 0 until chats.length()) chats.optString(i).takeIf { it.isNotEmpty() }?.let { clearChat(ctx, server.id, it, why = "its request was answered") }
    }

    /**
     * A notification that is also in Crundi's inbox (its payload carries
     * `inboxId` and/or `inboxThread`) opens that thread at that item, when
     * it has no chat of its own to open. Null without either: the
     * notification's own url, as before.
     */
    fun inboxPath(payload: JSONObject): String? {
        val id = payload.optString("inboxId").takeIf { Regex("^[A-Za-z0-9_.:-]{1,120}$").matches(it) }
        val thread = payload.optString("inboxThread").takeIf { Regex("^[A-Za-z0-9_.:@-]{1,200}$").matches(it) }
        if (id == null && thread == null) return null
        return "/inbox" + (id?.let { "/$it" } ?: "") + (thread?.let { "?thread=" + java.net.URLEncoder.encode(it, "UTF-8") } ?: "")
    }

    // ─── Inbox threads as conversations of their own ───

    const val EXTRA_THREAD = "inboxThread"
    const val EXTRA_OPEN = "inboxOpen"

    /** Android will show this app's bubbles (Android 11 and newer, not switched off). */
    fun bubblesOn(ctx: Context): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && !BubbleHelp.blocked(ctx)

    /** What an inbox thread's bubble opens: that thread by itself, at item [open]. */
    fun inboxIntent(ctx: Context, ref: InboxRef, open: String? = null): Intent =
        Intent(ctx, InboxBubbleActivity::class.java).setAction("inbox:${ref.key}")
            .putExtra(EXTRA_SERVER, ref.serverId).putExtra(EXTRA_THREAD, ref.thread).putExtra(EXTRA_OPEN, open.orEmpty()).putExtra(ChatActivity.EXTRA_TITLE, ref.title)

    /** The thread's picture: its project's icon (or the project's mark) for a chat or project thread, Crundi's own mark for Cru and Crundi. */
    fun inboxBitmap(ctx: Context, ref: InboxRef, adaptive: Boolean): Bitmap {
        val project = ref.project.ifEmpty { ref.thread.removePrefix("project:").takeIf { ref.thread.startsWith("project:") }.orEmpty() }
        if (project.isNotEmpty() || ref.icon.isNotEmpty()) {
            val mark = mv.obitech.crundi.ui.chats.projectMark(project.ifEmpty { ref.title })
            fun hex(c: androidx.compose.ui.graphics.Color) = "#%06X".format(c.toArgb() and 0xFFFFFF)
            return markBitmap(ctx, ChatRef(ref.serverId, ref.chatId, ref.title, project, mark.initials, hex(mark.color), hex(mark.colorDeep), ref.icon), adaptive)
        }
        val size = Ui.dp(ctx, 108)
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val bg = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = DsColors.Bg2.toArgb() }
        if (adaptive) c.drawRect(0f, 0f, size.toFloat(), size.toFloat(), bg) else c.drawCircle(size / 2f, size / 2f, size / 2f, bg)
        runCatching {
            val d = androidx.core.content.ContextCompat.getDrawable(ctx, R.drawable.ic_logo)!!
            val inset = (size * if (adaptive) 0.3f else 0.2f).toInt()
            d.setBounds(inset, inset, size - inset, size - inset)
            d.draw(c)
        }
        return bmp
    }

    private fun inboxPerson(ctx: Context, ref: InboxRef): Person =
        Person.Builder().setName(ref.title).setKey(ref.key).setIcon(IconCompat.createWithBitmap(inboxBitmap(ctx, ref, adaptive = false))).setImportant(true).build()

    /** The thread is a conversation to Android: needed before it can bubble, and cheap to repeat. */
    private fun publishInboxShortcut(ctx: Context, ref: InboxRef, person: Person) {
        val shortcut = ShortcutInfoCompat.Builder(ctx, ref.key)
            .setLongLived(true)
            .setShortLabel(ref.title.take(40))
            .setLongLabel(if (ref.project.isNotEmpty() && ref.project != ref.title) "${ref.title} (${ref.project})".take(80) else ref.title.take(80))
            .setIcon(IconCompat.createWithAdaptiveBitmap(inboxBitmap(ctx, ref, adaptive = true)))
            .setPerson(person)
            .setLocusId(LocusIdCompat(ref.key))
            .setIntent(inboxIntent(ctx, ref).setAction(Intent.ACTION_VIEW))
            .build()
        runCatching { ShortcutManagerCompat.pushDynamicShortcut(ctx, shortcut) }
    }

    /**
     * Something sent to the owner, shown as its inbox thread's own
     * conversation: under the thread's name and picture, able to float as a
     * bubble of its own (InboxBubbleActivity), apart from the chat's bubble.
     * A tap on the notification opens the thread in the main window.
     */
    private fun showInbox(ctx: Context, server: Server, payload: JSONObject, body: String, at: Long) {
        val thread = InboxNotify.thread(payload) ?: return
        val chat = payload.optJSONObject("chat")?.takeIf { it.optString("id").isNotEmpty() }?.let { ChatRef.from(server.id, it) }
        val ref = InboxRef(server.id, thread, InboxNotify.title(thread, payload), chat?.project ?: payload.optString("project"), chat?.icon.orEmpty())
        // The thread is open in front of the owner (its bubble, or the main window's thread screen).
        if (OnScreen.showing(ref.key)) { PushLog.add(ctx, "Not shown: the inbox thread ${ref.title} is open on screen"); return }
        val who = inboxPerson(ctx, ref)
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val showing = nm.activeNotifications.firstOrNull { it.id == ref.notificationId }?.notification
        val style = showing?.let { NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it) } ?: NotificationCompat.MessagingStyle(me())
        style.setConversationTitle(if (ref.project.isNotEmpty() && ref.project != ref.title) "${ref.title} · ${ref.project}" else ref.title)
        val title = payload.optString("title").takeIf { it.isNotBlank() && it != ref.title && !body.startsWith(it) }
        style.addMessage(if (title != null) "$title\n$body" else body, at, who)
        publishInboxShortcut(ctx, ref, who)
        val path = inboxPath(payload) ?: ("/inbox?thread=" + java.net.URLEncoder.encode(thread, "UTF-8"))
        val b = NotificationCompat.Builder(ctx, CHATS)
            .setSmallIcon(R.drawable.ic_stat).setColor(ctx.getColor(R.color.accent))
            .setStyle(style)
            .setShortcutId(ref.key)
            .setLocusId(LocusIdCompat(ref.key))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .addPerson(who)
            .setAutoCancel(true)
            .setWhen(at)
            .setContentIntent(openMain(ctx, server.id, path, ref.notificationId))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val target = PendingIntent.getActivity(ctx, ref.notificationId, inboxIntent(ctx, ref, InboxNotify.inboxId(payload)), flags(true))
            b.setBubbleMetadata(
                NotificationCompat.BubbleMetadata.Builder(target, IconCompat.createWithAdaptiveBitmap(inboxBitmap(ctx, ref, adaptive = true)))
                    .setDesiredHeight(640)
                    .build()
            )
        }
        if (payload.optBoolean("quiet")) b.setSilent(true)
        post(ctx, ref.notificationId, b)
    }

    /**
     * An inbox thread is being read: its notification can go, unless it is
     * its bubble ([evenBubble]: the main window shows the same thread).
     */
    fun clearInbox(ctx: Context, serverId: String, thread: String, evenBubble: Boolean = false) {
        val id = "inbox:$serverId:$thread".hashCode()
        if (InboxBubbleActivity.isOpen(serverId, thread) && !evenBubble) return
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val showing = nm.activeNotifications.firstOrNull { it.id == id }?.notification ?: return
        if (!evenBubble && (showing.flags and android.app.Notification.FLAG_BUBBLE) != 0) return
        nm.cancel(id)
    }

    /** A notification that has just arrived, opened and parsed. */
    fun show(ctx: Context, server: Server, payload: JSONObject) {
        val body = plain(payload.optString("body"))
        if (body.isEmpty()) return
        val at = payload.optLong("at", System.currentTimeMillis())
        val chatJson = payload.optJSONObject("chat")
        // Cru's news no screen heard: its bubble, opened where Android allows it, and said there.
        if (mv.obitech.crundi.voice.CruBubble.isNews(payload) && mv.obitech.crundi.voice.CruBubble.news(ctx, server.id, plain(payload.optString("speak")).ifEmpty { body }, body, payload.optBoolean("quiet"))) {
            PushLog.add(ctx, "From ${server.host}: Cru's news, into Cru's bubble")
            return
        }
        val route = InboxNotify.route(payload, bubblesOn(ctx))
        // Something sent to the owner, with bubbles allowed: its inbox thread's own conversation and bubble.
        if (route == InboxNotify.Route.InboxBubble) { showInbox(ctx, server, payload, body, at); return }
        if (chatJson == null || chatJson.optString("id").isEmpty()) {
            // Cru's report nobody heard: its chat view, not the inbox.
            val url = if (payload.optBoolean("cruChat")) mv.obitech.crundi.voice.CruUnread.CHAT_PATH
                else inboxPath(payload) ?: payload.optString("url", "/").let { if (it.startsWith("/") && !it.startsWith("//")) it else "/" }
            val kind = payload.optString("kind", "crundi")
            post(
                ctx, "srv:${server.id}:$kind".hashCode(),
                NotificationCompat.Builder(ctx, if (kind in REQUEST_KINDS) REQUESTS else SERVER)
                    .setSmallIcon(R.drawable.ic_stat).setColor(ctx.getColor(R.color.accent))
                    .setContentTitle(payload.optString("title", "Crundi")).setContentText(body)
                    .setStyle(NotificationCompat.BigTextStyle().bigText(body)).setSubText(server.host)
                    .setWhen(at).setAutoCancel(true)
                    .apply { if (payload.optBoolean("quiet")) setSilent(true) }
                    .setContentIntent(openMain(ctx, server.id, url, "srv:${server.id}:$kind".hashCode())),
            )
            return
        }
        val chat = ChatRef.from(server.id, chatJson)
        // The person is reading this very chat (in the main window or its open
        // bubble): a notification, and a bubble spawned by it, would only get
        // in the way of what is already in front of them.
        if (OnScreen.showing(chat.key)) { PushLog.add(ctx, "Not shown: ${chat.title} is open on screen"); return }
        val who = person(ctx, chat)
        // Keep what is already showing for this chat and add to it, so two
        // things said in a row read as a conversation, not as one replacing
        // the other.
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val showing = nm.activeNotifications.firstOrNull { it.id == chat.notificationId }?.notification
        val style = showing?.let { NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it) } ?: NotificationCompat.MessagingStyle(me())
        style.setConversationTitle(if (chat.project.isNotEmpty()) "${chat.title} · ${chat.project}" else chat.title)
        // One permission request waiting: say exactly what it is, then offer
        // yes and no. What is being approved has to be readable right here,
        // because this may be answered without the chat ever being opened.
        val prompt = payload.optJSONObject("prompt")?.takeIf { it.optString("requestId").isNotEmpty() }
        style.addMessage(if (prompt != null) "$body\n${prompt.optString("tool")}: ${prompt.optString("summary")}" else body, at, who)
        val b = chatBuilder(ctx, chat, style, who).setWhen(at)
        // Something the chat SENT the owner (a message, a picture, a file) is
        // in the inbox: tapping it opens that thread at that item. A question
        // or a permission request still opens the chat, where it is answered.
        // (With bubbles allowed it went to its own inbox conversation above.)
        val inbox = inboxPath(payload)
        if (route == InboxNotify.Route.InboxMain && inbox != null) {
            b.setContentIntent(openMain(ctx, server.id, inbox, chat.notificationId + 7))
        }
        // The owner is at Crundi already (the server says so): the bubble
        // and the notification are still wanted, a buzz in the pocket is not.
        if (payload.optBoolean("quiet")) b.setSilent(true)
        if (prompt != null) {
            fun decide(behavior: String, code: Int) = PendingIntent.getBroadcast(
                ctx, chat.notificationId + code,
                Intent(ctx, DecisionReceiver::class.java).setAction("decide:${chat.key}:$behavior")
                    .putExtra(EXTRA_SERVER, chat.serverId).putExtra(EXTRA_CHAT, chat.id).putExtra(EXTRA_REQUEST, prompt.optString("requestId")).putExtra(EXTRA_BEHAVIOR, behavior),
                flags(false),
            )
            b.addAction(
                NotificationCompat.Action.Builder(R.drawable.ic_stat, "Approve", decide("allow", 1))
                    // Letting Claude run something is not for whoever picks
                    // the phone up: the phone must be unlocked first.
                    .setAuthenticationRequired(true).setShowsUserInterface(false).build()
            )
            b.addAction(NotificationCompat.Action.Builder(R.drawable.ic_stat, "Deny", decide("deny", 2)).setShowsUserInterface(false).build())
        }
        post(ctx, chat.notificationId, b)
    }

    /** After Approve or Deny: say what was done, or why it could not be, and take the two buttons away. */
    fun afterDecision(ctx: Context, chat: ChatRef, outcome: String) {
        val who = person(ctx, chat)
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val showing = nm.activeNotifications.firstOrNull { it.id == chat.notificationId }?.notification
        val style = showing?.let { NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it) } ?: NotificationCompat.MessagingStyle(me())
        style.addMessage(outcome, System.currentTimeMillis(), null as Person?)
        post(ctx, chat.notificationId, chatBuilder(ctx, chat, style, who).setOnlyAlertOnce(true).setSilent(true))
    }

    /** After a reply typed into the notification: show it as said, or say why it was not. */
    fun afterReply(ctx: Context, chat: ChatRef, text: String, problem: String?) {
        // Something has been said: the suggestion was for the turn before.
        rememberSuggestion(ctx, chat, "")
        val who = person(ctx, chat)
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val showing = nm.activeNotifications.firstOrNull { it.id == chat.notificationId }?.notification
        val style = showing?.let { NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it) } ?: NotificationCompat.MessagingStyle(me())
        style.addMessage(text, System.currentTimeMillis(), null as Person?)
        if (problem != null) style.addMessage(problem, System.currentTimeMillis(), who)
        // Quietly: this is the person's own action coming back, not news.
        post(ctx, chat.notificationId, chatBuilder(ctx, chat, style, who).setOnlyAlertOnce(true).setSilent(true))
    }

    /**
     * Put a chat up as a bubble because the person asked for it, from the
     * app's menu. Android only allows that while the app is in front, which
     * is exactly when the menu can be pressed.
     * @return null if it was posted, or a sentence saying why it cannot be.
     */
    fun bubble(ctx: Context, chat: ChatRef, expand: Boolean = true): String? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return "Bubbles need Android 11 or newer."
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return "Allow notifications for Crundi first: a bubble is a kind of notification."
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && nm.bubblePreference == NotificationManager.BUBBLE_PREFERENCE_NONE) {
            return "Bubbles are turned off for Crundi. Turn them on in Android's notification settings for this app."
        }
        val who = person(ctx, chat)
        val style = NotificationCompat.MessagingStyle(me()).setConversationTitle(chat.title)
        // What it waits on in the chat's own words (the live card's, `waitingOn`), else where it opens.
        style.addMessage(chat.words.ifEmpty { if (chat.project.isNotEmpty()) "Open in ${chat.project}" else "Open" }, System.currentTimeMillis(), who)
        val b = chatBuilder(ctx, chat, style, who).setOnlyAlertOnce(true).setSilent(true)
        val target = PendingIntent.getActivity(ctx, chat.notificationId, chatIntent(ctx, chat), flags(true))
        b.setBubbleMetadata(
            NotificationCompat.BubbleMetadata.Builder(target, IconCompat.createWithAdaptiveBitmap(markBitmap(ctx, chat, adaptive = true)))
                .setDesiredHeight(640)
                // Open straight away, and without a second copy in the shade:
                // the person asked for the bubble, not for a notification.
                .setAutoExpandBubble(expand)
                .setSuppressNotification(true)
                .build()
        )
        post(ctx, chat.notificationId, b)
        return null
    }
}
