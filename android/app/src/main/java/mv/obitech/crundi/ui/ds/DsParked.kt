package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.longTokensOf
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The parked card (build spec 4, section 1.2; the web's CrundiDS.parkedCard
 * and ds-pk): what a parked chat or terminal shows in its composer's place.
 * Why and when it closed, Peek, what Resume does, the token gauge, the note of
 * a long conversation, then Resume, Compact and resume and New session, the
 * one that fits the conversation primary. Its words come from
 * ParkedCardModel.of, held equal to the web's parkedModel by
 * scripts/fixtures/parked-card.json. Nothing in it moves but a pressed
 * button's spinner while the answer is awaited.
 */

/** The three ways back, as /api/panes/<id>/resume names them. */
object ParkedMode {
    const val RESUME = "resume"
    const val COMPACT = "compact"
    const val NEW = "new"

    /** The button's own words. */
    fun label(mode: String): String = when (mode) {
        COMPACT -> "Compact and resume"
        NEW -> "New session"
        else -> "Resume"
    }

    /** What the pressed button says while its answer is awaited (and the chat screen's header, O5). */
    fun echo(mode: String): String = when (mode) {
        COMPACT -> "Compacting…"
        NEW -> "Starting…"
        else -> "Resuming…"
    }
}

/** The card's words and choices for one parked row (the web's CrundiDS.parkedModel). */
data class ParkedCardModel(
    /** "chat", "terminal" or "shell". */
    val kind: String,
    /** "Closed while idle", "Closed", "Closed when Crundi restarted". */
    val why: String,
    /** "3 hours ago", "yesterday", "14 Dec"; "" when not known. Worked out when drawn, never ticking. */
    val whenWords: String,
    /** "Resume picks up this conversation" and its kin. */
    val what: String,
    /** The gauge's numbers; null for a shell or with no conversation. An older server's row: its tokens alone, no window. */
    val gauge: Gauge?,
    /** "tokens" when long (by size only, O2), else "". */
    val long: String,
    /** The note's first words, drawn in --warn ("A long conversation"); "" when not long. */
    val lead: String,
    /** The rest of the note, after [lead] (". Resuming reloads…"); "" when not long. */
    val note: String,
    /** "resume" or "compact". */
    val primary: String,
    /** In the card's order: resume, then compact, then new. */
    val actions: List<String>,
    /** Peek is offered (a chat with a conversation). */
    val peek: Boolean,
    /** The peek strip's words: "Closed while idle · 3 hours ago", the why alone with no when. */
    val strip: String,
) {
    data class Gauge(val tokens: Long, val window: Long, val compactAt: Long, val model: String)

    /** What a screen reader hears for the why: "Closed when Crundi restarted, 5 minutes ago" (the why alone with no when), shown or dropped. */
    val whyLabel: String get() = why + if (whenWords.isNotEmpty()) ", $whenWords" else ""

    companion object {
        /** The note's first words, drawn in --warn; alone in a short pane. */
        const val NOTE_LEAD = "A long conversation"
        /** The rest of a chat's note. */
        const val NOTE_CHAT = ". Resuming reloads all of it on every turn. Compacting summarises it once, so later turns stay small."
        /** A Claude terminal cannot compact on resume: its note stops before compacting. */
        const val NOTE_TERMINAL = ". Resuming reloads all of it on every turn."
        /** Long from more than this many tokens (HEAVY_TOKENS), when the row does not say. */
        const val LONG_TOKENS = 100_000L

        /** Why it closed (the pane header's kind, PaneFrame's parkedWhy, the web's parkedWhy). */
        fun why(reason: String?): String = when (reason) {
            "idle" -> "Closed while idle"
            "manual" -> "Closed"
            else -> "Closed when Crundi restarted"
        }

        /**
         * When it closed, in words (the web's agoWords): just now under a minute, then minutes, then hours while
         * under a day; then by local calendar days: yesterday, 2 to 6 days ago, else 14 Dec (14 Dec 2025 another year).
         */
        fun whenWords(at: Long, now: Long, zone: ZoneId = ZoneId.systemDefault()): String {
            if (at <= 0) return ""
            val ms = now - at
            fun n(v: Long, one: String) = "$v $one" + (if (v == 1L) "" else "s") + " ago"
            if (ms < 60_000) return "just now"
            if (ms < 3_600_000) return n(ms / 60_000, "minute")
            if (ms < 86_400_000) return n(ms / 3_600_000, "hour")
            val d = Instant.ofEpochMilli(at).atZone(zone).toLocalDate()
            val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
            val days = ChronoUnit.DAYS.between(d, today)
            return when {
                days <= 1 -> "yesterday"
                days < 7 -> "$days days ago"
                else -> dayMonth(d, today)
            }
        }

        /** "14 Dec", or "14 Dec 2025" in another year than [today]'s. */
        fun dayMonth(d: LocalDate, today: LocalDate): String =
            d.dayOfMonth.toString() + " " + MONTHS[d.monthValue - 1] + (if (d.year != today.year) " ${d.year}" else "")

        private val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

        /** The card for [p], a parked row, at [now]. */
        fun of(p: Pane, now: Long, zone: ZoneId = ZoneId.systemDefault()): ParkedCardModel {
            val kind = when {
                p.paneKind == "ui" -> "chat"
                p.shellOnly -> "shell"
                else -> "terminal"
            }
            val chat = kind == "chat"
            val has = kind != "shell" && p.hasSession
            val what = when (kind) {
                "chat" -> if (has) "Resume picks up this conversation" else "Resume starts a new conversation"
                "shell" -> "Resume opens a new shell in the same folder"
                else -> if (has) "Resume picks up this conversation in the terminal" else "Resume starts a new Claude session"
            }
            val gauge = when {
                !has -> null
                p.gauge != null -> p.gauge.let { Gauge(it.tokens.coerceAtLeast(0), it.window.coerceAtLeast(0), it.compactAt.coerceAtLeast(0), it.modelName) }
                // An older server sends no gauge: its tokens alone, against no window.
                p.tokens > 0 -> Gauge(p.tokens, 0, 0, "")
                else -> null
            }
            val long = has && (longTokensOf(p.long) ?: (p.heavy || (gauge?.tokens ?: 0) > LONG_TOKENS))
            val actions = when {
                chat && has -> listOf(ParkedMode.RESUME, ParkedMode.COMPACT, ParkedMode.NEW)
                has -> listOf(ParkedMode.RESUME, ParkedMode.NEW)
                else -> listOf(ParkedMode.RESUME)
            }
            val why = why(p.reason)
            val whenWords = whenWords(p.parkedAt, now, zone)
            return ParkedCardModel(
                kind = kind,
                why = why,
                whenWords = whenWords,
                what = what,
                gauge = gauge,
                long = if (long) "tokens" else "",
                lead = if (long) NOTE_LEAD else "",
                note = if (!long) "" else if (chat) NOTE_CHAT else NOTE_TERMINAL,
                primary = if (long && chat) ParkedMode.COMPACT else ParkedMode.RESUME,
                actions = actions,
                peek = chat && has,
                strip = why + if (whenWords.isNotEmpty()) " · $whenWords" else "",
            )
        }
    }
}

/** How much of the card a pane's height leaves room for (D11): all of it, short (under 330), tiny (under 210). */
enum class DsParkedFold {
    Full, Short, Tiny;

    companion object {
        fun of(height: Dp): DsParkedFold = when {
            height < 210.dp -> Tiny
            height < 330.dp -> Short
            else -> Full
        }
    }
}

/** The card's own gaps (ds-pk in ds.css). */
private object PkDimens {
    /** Head to what Resume does. */
    val WhatGap = 6.dp
    /** To the gauge, and to the buttons. */
    val BlockGap = 12.dp
    /** Gauge to the note. */
    val NoteGap = 8.dp
    /** The why and the when. */
    val WhenGap = 6.dp
    val Note = DsType.Desc.copy(lineHeight = (12.5 * 1.45).sp, color = DsColors.T2)
}

/**
 * The parked card (ds-pk): a DsCard in the composer's place. [busy] is the mode whose answer is awaited (its
 * button spins and echoes, the others are dead); [error] the server's words when it failed, in the alert line
 * under the buttons. [fold] by the pane's height (D11). [hook] gives Mini its marks ("pk-resume", "pk-compact",
 * D9). The card scrolls if it is still taller than its room.
 */
@Composable
fun DsParkedCard(
    m: ParkedCardModel,
    onResume: (String) -> Unit,
    onPeek: () -> Unit,
    modifier: Modifier = Modifier,
    busy: String? = null,
    error: String? = null,
    onDismissError: () -> Unit = {},
    fold: DsParkedFold = DsParkedFold.Full,
    hook: (String) -> Modifier = { Modifier },
) {
    Box(modifier.verticalScroll(rememberScrollState())) {
        DsCard(Modifier.fillMaxWidth()) {
            Column(Modifier.fillMaxWidth()) {
                Row(Modifier.fillMaxWidth().heightIn(min = DsDimens.HSm), verticalAlignment = Alignment.CenterVertically) {
                    DsStatusDot(DsDotKind.Parked)
                    Spacer(Modifier.width(DsDimens.S2))
                    // Why and when share what Peek leaves; Peek stands at the end. The why keeps its words (up to
                    // 70% of the line); the when, short of room, is left out whole, never cut.
                    DsDropLast(
                        // The why tells the when too ("Closed when Crundi restarted, 5 minutes ago"), so it stays heard when
                        // the when is left out; the when itself is then not read twice (the web's why tooltip).
                        { Text(m.why, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { contentDescription = m.whyLabel }) },
                        if (m.whenWords.isEmpty()) null else ({ Text(m.whenWords, style = DsType.Meta, maxLines = 1, softWrap = false, modifier = Modifier.semantics { hideFromAccessibility() }) }),
                        Modifier.weight(1f), gap = PkDimens.WhenGap, firstShare = 0.7f,
                    )
                    if (m.peek) DsButton("Peek", onPeek, variant = DsButtonVariant.Ghost, small = true, icon = "eye", enabled = busy == null, hint = PEEK_HINT)
                }
                if (fold == DsParkedFold.Full) Text(m.what, style = DsType.Desc, modifier = Modifier.padding(top = PkDimens.WhatGap))
                m.gauge?.let { g ->
                    DsTokenGauge(g.tokens, g.window, g.compactAt, g.model, Modifier.padding(top = if (fold == DsParkedFold.Tiny) DsDimens.S2 else PkDimens.BlockGap), compact = fold == DsParkedFold.Tiny)
                }
                if (m.lead.isNotEmpty() && fold != DsParkedFold.Tiny) {
                    DsLongNote(Modifier.padding(top = if (m.gauge != null) PkDimens.NoteGap else PkDimens.BlockGap), short = fold == DsParkedFold.Short, rest = m.note)
                }
                val tiny = fold == DsParkedFold.Tiny
                DsButtonFlow(
                    Modifier.padding(top = if (tiny) DsDimens.S2 else PkDimens.BlockGap),
                    ghosts = m.actions.map { it == ParkedMode.NEW }, wrap = !tiny,
                ) {
                    for (a in m.actions) {
                        val on = busy == a
                        val label = if (on) ParkedMode.echo(a) else ParkedMode.label(a)
                        when (a) {
                            // Under 210 high it is the plus alone, so all three keep one line.
                            ParkedMode.NEW -> DsButton(
                                label, { onResume(a) }, variant = DsButtonVariant.Ghost, small = true, icon = "plus", busy = on,
                                enabled = busy == null || on, hint = NEW_HINT, iconOnly = tiny,
                            )
                            else -> DsButton(
                                label, { onResume(a) },
                                hook(if (a == ParkedMode.COMPACT) "pk-compact" else "pk-resume"),
                                variant = if (m.primary == a) DsButtonVariant.Primary else DsButtonVariant.Default,
                                small = true, icon = if (a == ParkedMode.RESUME) "play" else null, busy = on, enabled = busy == null || on,
                            )
                        }
                    }
                }
                if (error != null) DsAlertLine(error, onDismissError, Modifier.padding(top = PkDimens.NoteGap))
            }
        }
    }
}

/** Peek's title on the web: what it does. */
const val PEEK_HINT = "Read the conversation without resuming it"
/** Hide's title on the web. */
const val HIDE_HINT = "Back to the parked card"
/** New session's title on the web. */
const val NEW_HINT = "Start a fresh conversation in this pane. The old one stays and can be resumed from the session list"

/**
 * Two pieces on one line (the parked card's why and when, the peek strip's words and hint): [first] up to
 * [firstShare] of the line, cut with an ellipsis when longer; [last] after it [gap] apart, only when it fits
 * whole, else left out (never cut). Measured each layout, so nothing redraws while it sits still.
 */
@Composable
fun DsDropLast(first: @Composable () -> Unit, last: (@Composable () -> Unit)?, modifier: Modifier = Modifier, gap: Dp = DsDimens.S2, firstShare: Float = 1f) {
    Layout({ first(); last?.invoke() }, modifier) { ms, c ->
        val max = if (c.hasBoundedWidth) c.maxWidth else Int.MAX_VALUE
        val cap = if (max == Int.MAX_VALUE) max else (max * firstShare).toInt()
        val a = ms[0].measure(c.copy(minWidth = 0, maxWidth = cap, minHeight = 0))
        val g = gap.roundToPx()
        val b = ms.getOrNull(1)?.measure(c.copy(minWidth = 0, maxWidth = Constraints.Infinity, minHeight = 0))?.takeIf { a.width + g + it.width <= max }
        val w = (if (b != null) a.width + g + b.width else a.width).coerceIn(c.minWidth, max)
        val h = maxOf(a.height, b?.height ?: 0).coerceAtLeast(c.minHeight)
        layout(w, h) {
            a.placeRelative(0, (h - a.height) / 2)
            b?.placeRelative(a.width + g, (h - b.height) / 2)
        }
    }
}

/**
 * The note of a long conversation (ds-pk__note, O2's one wording): 12.5 / 1.45 in --t2, "A long conversation"
 * in --warn, then [rest]; [short] the lead alone, one line (a short pane, D11). The parked card and the chooser's
 * long step.
 */
@Composable
fun DsLongNote(modifier: Modifier = Modifier, short: Boolean = false, rest: String = ParkedCardModel.NOTE_CHAT) {
    val text = buildAnnotatedString {
        withStyle(SpanStyle(color = DsColors.Warn)) { append(ParkedCardModel.NOTE_LEAD) }
        if (!short) append(rest)
    }
    Text(text, style = PkDimens.Note, maxLines = if (short) 1 else Int.MAX_VALUE, modifier = modifier)
}

/** The peek strip's height (ds-pk-strip, O7). */
val DsPeekStripH = 32.dp

/**
 * While peeking (O7): one 32-high strip over the composer, in the card's column (8 in from the edges, at most
 * 820). The hollow dot, [words] ("Closed while idle · yesterday") at 12.5 in --t2, "Sending resumes it" in
 * --t3, which is left out whole first when short of room, and Hide (ghost, small, eye-off) back to the card.
 */
@Composable
fun DsPeekStrip(words: String, onHide: () -> Unit, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), contentAlignment = Alignment.TopCenter) {
        Row(
            Modifier.widthIn(max = DsPeekStripMaxW).fillMaxWidth().height(DsPeekStripH).padding(start = DsDimens.S3, end = DsDimens.S1),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            DsStatusDot(DsDotKind.Parked)
            DsDropLast(
                { Text(words, style = DsType.Desc, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                { Text(PEEK_STRIP_HINT, style = DsType.Meta, maxLines = 1, softWrap = false) },
                Modifier.weight(1f),
            )
            DsButton("Hide", onHide, variant = DsButtonVariant.Ghost, small = true, icon = "eye-off", hint = HIDE_HINT)
        }
    }
}

/** The peek strip's hint. */
const val PEEK_STRIP_HINT = "Sending resumes it"

/** The card's column: at most this wide (ds-pk's max-width). */
val DsPeekStripMaxW = 820.dp
