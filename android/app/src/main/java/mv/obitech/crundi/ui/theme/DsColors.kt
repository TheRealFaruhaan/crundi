package mv.obitech.crundi.ui.theme

import androidx.compose.ui.graphics.Color

/**
 * The design system's colours (docs/design-system.md, Foundations), one for
 * one with the CSS tokens in src/design-system/ds.css. The app has no others.
 *
 * Never a raw colour in a screen or a component: if one is missing, it is
 * added here, so a design answer changes one line.
 */
object DsColors {
    // Surfaces, from the page up to the raised and pressed layer.
    val Bg0 = Color(0xFF0E0F11)        // --bg0: the page
    val Bg1 = Color(0xFF141518)        // --bg1: panels
    val Bg2 = Color(0xFF1A1B1F)        // --bg2: cards, controls, menus, sheets
    val Bg3 = Color(0xFF212226)        // --bg3: pressed, selected, static pills

    // Hairlines.
    val Line = Color(0xFFE6E8EE).copy(alpha = .07f)    // --line
    val Line2 = Color(0xFFE6E8EE).copy(alpha = .12f)   // --line-2: control borders

    // Text.
    val T1 = Color(0xFFE7E8EB)         // --t1: text, and the primary fill
    val T2 = Color(0xFFA2A4AC)         // --t2: descriptions
    val T3 = Color(0xFF6B6E77)         // --t3: meta, counts, idle icons, placeholders

    /** --accent inside the design system: the focus ring and text selection only. */
    val Accent = Color(0xFF8B8EF5)

    // Status.
    val Ok = Color(0xFF5FB98A)         // --ok
    val Warn = Color(0xFFD6A24A)       // --warn
    val Bad = Color(0xFFD0736C)        // --bad
    val OkDim = Ok.copy(alpha = .14f)      // --ok-dim
    val WarnDim = Warn.copy(alpha = .14f)  // --warn-dim
    val BadDim = Bad.copy(alpha = .14f)    // --bad-dim

    // The mark only.
    val Brand1 = Color(0xFF818CF8)     // --brand-1
    val Brand2 = Color(0xFF4F46E5)     // --brand-2
    val BrandWarm = Color(0xFFFBBF24)  // --brand-warm

    // Cru's field only (and CruListen as the plan pill's planning dot, the old --sky's successor: PlanPlanning).
    val CruListen = Color(0xFF38BDF8)  // --cru-listen
    val CruThink = Color(0xFFC084FC)   // --cru-think
    val CruSpeak = Color(0xFF10B981)   // --cru-speak

    /** --cru-listen's deeper end: what the mic runs to while it listens, and the mark of a chat with no colour of its own. */
    val CruListenDeep = Color(0xFF6366F1)

    /** Opaque black: behind a picture or a video at full size, a QR code's squares, a mask's solid part. */
    val Ink = Color.Black
    /** Opaque white: a document's paper, a QR code's ground, what stands on a picture or on Cru's mic. */
    val Paper = Color.White
    /** Cru's floating window: rgba(0,0,0,.6), deeper than --shadow-float. */
    val ShadowDeep = Color.Black.copy(alpha = .6f)
    /** What an app icon with clear parts stands on in a notification: a dark ground for a light one, and the other way. */
    val IconGroundDark = Color(0xFF15151C)
    val IconGroundLight = Color(0xFFF4F4F7)

    // The series palette (phase 6, O2): --series-1 to --series-8, for charts and pie slices only, in this
    // fixed order, never cycled (a ninth folds into "Other" in --t3). Never on chrome, never for a status.
    val Series1 = Color(0xFF68B2EF)    // --series-1 blue
    val Series2 = Color(0xFFE5955D)    // --series-2 orange
    val Series3 = Color(0xFF52BFB9)    // --series-3 teal
    val Series4 = Color(0xFFE38AB5)    // --series-4 magenta
    val Series5 = Color(0xFFB699EB)    // --series-5 violet
    val Series6 = Color(0xFFC0AA54)    // --series-6 yellow
    val Series7 = Color(0xFF7DBD7F)    // --series-7 green
    val Series8 = Color(0xFFE39096)    // --series-8 rose
    /** The eight in order: series n is series[n - 1]. */
    val series: List<Color> = listOf(Series1, Series2, Series3, Series4, Series5, Series6, Series7, Series8)

    /** --scrim: behind a bottom sheet. */
    val Scrim = Color.Black.copy(alpha = .55f)

    // ─── Component answers (the build spec's Q5). Each is one line to change. ───

    /**
     * The --bg3 fill of a control while it is pressed, and while the menu or sheet it opened is open. Not for a
     * button or a half of the split button: those keep their fill when pressed and only shrink.
     */
    val Pressed = Bg3
    /** The chosen one: a selected tab, segment, row or menu item. */
    val Selected = Bg3
    /** A pacing meter's segment, under its fill: --bg3. */
    val MeterTrack = Bg3
    /**
     * The plan pill's dot, by the plan's state (the web's ds-pill--plan.is-*): waiting on you --warn, carried out
     * --ok, sent back --t3, being worked out --cru-listen (the successor of today's --sky).
     */
    val PlanProposed = Warn
    val PlanExecuting = Ok
    val PlanRejected = T3
    val PlanPlanning = CruListen
    /** A range's track (the crop's zoom): --bg3. */
    val RangeTrack = Bg3
    /** A static pill's fill. */
    val PillFill = Bg3
    /** A switch's track while it is off, with a hairline edge so it shows on --bg2; its knob then. */
    val SwitchOff = Bg3
    val SwitchOffEdge = Line2
    val SwitchOffKnob = T3
    /** A switch's track while it is on, and its knob then. */
    val SwitchOn = T1
    val SwitchOnKnob = Bg0
    /** The split button's second half while its menu is open: #fff. (It is the web's hover fill of a primary; nothing takes it when pressed.) */
    val PrimaryHover = Color(0xFFFFFFFF)
    /** A danger button's label and icon: the default button with this colour, never a red fill. */
    val DangerLabel = Bad
    /** A sheet's destructive row: label and icon. */
    val SheetDanger = Bad
    /** The split button's divider between its halves: rgba(0,0,0,.15). */
    val SplitDivider = Color.Black.copy(alpha = .15f)
    /** The selected tab's inner top highlight: rgba(255,255,255,.04). */
    val TabHighlight = Color.White.copy(alpha = .04f)
    /** The spinner's ring inside a primary button: rgba(0,0,0,.2). */
    val SpinTrackOnPrimary = Color.Black.copy(alpha = .2f)
    /** Text selection behind the selected characters. */
    val Selection = Accent.copy(alpha = .3f)
    /** The floating shadow's colour: --shadow-float is rgba(0,0,0,.45). */
    val Shadow = Color.Black.copy(alpha = .45f)

    // ─── The usage history chart (the web's UC_PAL; meters sheet, 3.2.3). Each metric its own colours, so the
    // two never mix: over the target is warm, under it cool. The band's fill runs from the first colour at the
    // top to the second at the bottom; the legend's swatch is the third. ───
    val UsageWeekLine = Color(0xFF6366F1)
    val UsageWeekTarget = Color(0xFF818CF8).copy(alpha = .8f)
    val UsageWeekUnderTop = Color(0xFF10B981).copy(alpha = .46f)
    val UsageWeekUnderBottom = Color(0xFF10B981).copy(alpha = .06f)
    val UsageWeekUnder = Color(0xFF10B981).copy(alpha = .4f)
    val UsageFiveLine = Color(0xFFA78BFA)
    val UsageFiveTarget = Color(0xFFC4B5FD).copy(alpha = .8f)
    val UsageFiveUnderTop = Color(0xFF38BDF8).copy(alpha = .46f)
    val UsageFiveUnderBottom = Color(0xFF38BDF8).copy(alpha = .06f)
    val UsageFiveUnder = Color(0xFF38BDF8).copy(alpha = .42f)
    /**
     * Over the target, both metrics take the over-pace ramp (F162), never a saturated red: each stretch of the
     * band in Pacing.overColor of how far over it is (#f59e0b just over, --bad at 25 points and past), fading from
     * this alpha at the top to the next at the bottom. The legend's over swatch is the ramp itself.
     */
    const val UsageOverTopAlpha = .5f
    const val UsageOverBottomAlpha = .08f
    val UsageOverFrom = Color(0xFFF59E0B)
    val UsageOverTo = Bad
    /** The chart's grid (rgba(255,255,255,.08)), its axis text (.4), the "now" line (.32) and its word (.5). */
    val UsageChartGrid = Color.White.copy(alpha = .08f)
    val UsageChartAxis = Color.White.copy(alpha = .4f)
    val UsageChartNow = Color.White.copy(alpha = .32f)
    val UsageChartNowText = Color.White.copy(alpha = .5f)

    // ─── The chat panel's shared pieces (phase 3; build spec 3, 1.1). ───

    /** The context meter: its track --bg3, its fill --t2 (--warn past CtxHeavyTokens), the auto-compact tick --t2, the figure --t3. */
    val CtxTrack = Bg3
    val CtxFill = T2
    val CtxHeavy = Warn
    val CtxTick = T2
    /** The wait line: a --warn dot in a ring of --warn at 40%, the words in --warn. */
    val WaitRing = Warn.copy(alpha = .4f)
    /** The pull hint's ring: drawn in --accent over a --line-2 track. */
    val PullRing = Accent
    val PullTrack = Line2
    /**
     * A chat icon's tints (build spec 3, O8), only if the owner takes them; with none chosen the icon is in the
     * text's own colour. None of these is a status colour.
     */
    val ChatTints: Map<String, Color> = mapOf(
        "indigo" to Color(0xFF8B8EF5),
        "sky" to Color(0xFF38BDF8),
        "violet" to Color(0xFFC084FC),
        "teal" to Color(0xFF2DD4BF),
        "rose" to Color(0xFFF472B6),
        "slate" to Color(0xFFA2A4AC),
    )
}
