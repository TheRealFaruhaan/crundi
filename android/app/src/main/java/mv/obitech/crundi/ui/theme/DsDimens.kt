package mv.obitech.crundi.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.unit.dp

/**
 * The design system's spacing, control heights, radii and icon sizes
 * (docs/design-system.md; the build spec's sections 2.3, 2.4 and 5.2). Shared
 * components read these and nothing else, so a design answer changes one line.
 */
object DsDimens {
    // Spacing: --s-05 to --s-8.
    val S05 = 2.dp
    val S1 = 4.dp
    /** Between --s-1 and --s-2: the gap inside a small row, a pill or a chip. */
    val S15 = 6.dp
    val S2 = 8.dp
    /** Between --s-2 and --s-3: a small button's and a menu row's inner room. */
    val S25 = 10.dp
    val S3 = 12.dp
    val S4 = 16.dp
    val S5 = 20.dp
    val S6 = 24.dp
    val S8 = 32.dp

    // Control heights: --h-pill, --h-sm, --h-ctl, --h-field, --h-row. Each is the least a control is
    // high: at the phone's normal font size it is exactly this, and a larger font makes it grow.
    val HPill = 24.dp
    val HSm = 28.dp
    val HCtl = 32.dp
    val HField = 40.dp
    val HRow = 48.dp
    /** How far inline code's fill goes past its words. */
    val InlineCodeOut = 2.dp
    /** Smallest touch target. Controls keep their drawn size; DsTheme widens the area that takes a touch to this. */
    val Touch = 44.dp

    // Radii.
    val RKbd = 4.dp
    val RPill = 6.dp
    val RCtl = 8.dp        // --r-ctl
    val RCard = 12.dp      // --r-card
    val RPanel = 12.dp     // --r-panel
    val RSheet = 16.dp     // --r-sheet, on top only

    val ShapeKbd = RoundedCornerShape(RKbd)
    val ShapePill = RoundedCornerShape(RPill)
    val ShapeCtl = RoundedCornerShape(RCtl)
    val ShapeCard = RoundedCornerShape(RCard)
    val ShapeSheet = RoundedCornerShape(topStart = RSheet, topEnd = RSheet)

    // Icons: the one set, at stroke 1.5.
    val IconBtn = 14.dp     // in an icon button
    val Icon = 16.dp        // the default
    val IconRow = 13.dp     // in rows, select pills and card meta
    val IconSheet = 18.dp   // in sheet rows
    val IconSm = 12.dp      // a chevron or a kind at the end of small text
    val IconLg = 20.dp      // over a page's own bar, a problem
    val IconXl = 24.dp      // play over a picture, the alert's bell
    val TickIcon = 10.dp    // the check inside a small round tick
    /** How far a row's icon comes down to stand beside the first line of its words. */
    val IconTop = 3.dp
    const val IconStroke = 1.5f
    /** A drawn line: a small chart's, a pattern's. */
    val Drawn = 1.5.dp

    val Hairline = 1.dp
    /** A picture or a video in a chat, at its widest and highest. */
    val MediaMaxW = 360.dp
    val MediaMaxH = 420.dp

    /** The focus outline: 2 wide, 2 away from the control. */
    val FocusWidth = 2.dp
    val FocusOffset = 2.dp
    /** A disabled control's opacity. */
    const val DisabledAlpha = .4f
    /** A pressed button's scale (not under reduced motion). */
    const val PressScale = .98f
    /** The floating layer's shadow, --shadow-float: 0 12px 32px, black at 45% (DsColors.Shadow). How far down it lies, and its blur. */
    val FloatShadowY = 12.dp
    val FloatShadowBlur = 32.dp

    // ─── Component sizes (the build spec's 5.2; the ones marked Q5 are the owner's to change). ───

    // Button.
    val BtnPadH = 12.dp
    val BtnPadHSm = 10.dp
    val BtnGap = 8.dp
    val BtnIcon = 14.dp
    // Icon button.
    val IbRow = 24.dp
    /** In a phone's screen bar (Git and Files, build spec 7b): 36, with the 18 icon. */
    val IbPhone = 36.dp
    /** 13, the size of every icon in a row (the same as IconRow and as the web's). */
    val IbRowIcon = 13.dp
    val IbCountPadH = 8.dp
    val IbCountGap = 4.dp
    // Split button (Q5: radius 8).
    val RSplit = RCtl
    val SplitMainW = 28.dp
    val SplitMoreW = 22.dp
    val SplitMoreIcon = 12.dp
    /** The terminal input's Send half (the web's .shl-tin .ds-split__main): 32 wide. */
    val TinSendW = HCtl
    // Pill.
    val PillPadH = 8.dp
    val PillGap = 6.dp
    val PillChevron = 12.dp
    // Segmented control.
    val SegPad = 2.dp
    val SegGap = 2.dp
    val SegItemPadH = 10.dp
    // Tab.
    val TabPadH = 10.dp
    val TabGap = 8.dp
    val TabIcon = 15.dp
    val TabsGap = 2.dp
    // Text field (Q5: radius 8) and composer (Q5: radius 12).
    val RField = RCtl
    val RComposer = 12.dp
    val FieldPadH = 12.dp
    val FieldGap = 8.dp
    val FieldIcon = 14.dp
    val ComposerPadTop = 10.dp
    val ComposerPadEnd = 6.dp
    val ComposerPadBottom = 6.dp
    val ComposerPadStart = 12.dp
    val ComposerMinText = 36.dp
    /** The composer's text grows to this share of the screen's height, then scrolls. */
    const val ComposerMaxShare = .4f
    val ComposerBarGap = 6.dp
    // Keycap.
    val KbdPadH = 5.dp
    val KbdPadV = 3.dp
    val KbdBottomEdge = 2.dp
    // Menu and menu item.
    val RMenu = 12.dp
    val MenuPad = 6.dp
    val MenuMinW = 240.dp
    /** The menu stays this far from the screen's edges. */
    val MenuMargin = 8.dp
    /** How far a menu rises as it opens (not under reduced motion). */
    val MenuRise = 4.dp
    val MiPad = 8.dp
    val MiGap = 10.dp
    val MiTick = 16.dp
    /** The chevron at the end of a sheet row that opens something further, 4 after its value. */
    val SheetValueChevron = 14.dp
    /** A keycap at the end of a menu item with a description sits this far down (the web's margin-top). */
    val MiKeycapDown = 1.dp
    /** The chevron after a menu item's value that opens a further choice. */
    val MiValueChevron = 12.dp
    /** Nested radii: inner = outer - padding, never under 4. A menu is 12 with 6 of padding. */
    val RMenuItem = 6.dp
    // Bottom sheet.
    val SheetPad = 8.dp
    val SheetPadBottom = 24.dp
    val SheetGrabW = 36.dp
    val SheetGrabH = 4.dp
    val SheetRowPadH = 12.dp
    /** What a body padded for a dialog or a popover (S2) takes more at each side in a sheet, to start under the title. */
    val SheetFormPadH = SheetRowPadH - S2
    val SheetRowGap = 12.dp
    /** A sheet is 16 with 8 of padding. */
    val RSheetRow = 8.dp
    /** Dragged further down than this, a sheet closes. */
    val SheetDismissDrag = 80.dp
    /** Let go moving faster than this (in a second): down, a sheet closes however far it was dragged; up, it stays open. */
    val SheetFling = 500.dp
    /** The least of the scrim always left above a sheet, to tap it shut, at every size (a bubble's window is small). */
    val SheetScrimTop = 56.dp
    /** The strip in a short window (under [SheetShortWindow] high, a phone on its side): enough to tap, more room for rows (F52). */
    val SheetScrimTopShort = 24.dp
    /** A window shorter than this is short: its sheets keep [SheetScrimTopShort] above them. A 320 x 420 bubble is not. */
    val SheetShortWindow = 360.dp
    // Switch.
    val SwitchW = 36.dp
    val SwitchH = 22.dp
    val SwitchKnob = 16.dp
    val SwitchInset = 3.dp
    // Card.
    val CardPad = 12.dp
    val CardTitleGap = 6.dp
    val CardMetaGap = 12.dp
    const val CardBodyLines = 4
    // Row (Q5: 32 high, 28 small, 48 on the phone).
    val RowH = HCtl
    val RowHSm = HSm
    val RowHPhone = HRow
    /** At most this wide, the screen is a phone: rows are RowHPhone high (the web's 640 px). */
    val PhoneMaxWidth = 640.dp
    /** An empty state's words, at most this wide (DsEmpty). */
    val EmptyMaxW = 320.dp
    /** The icon over them. */
    val EmptyIcon = 20.dp
    val RowPadH = 8.dp
    val RowGap = 8.dp
    // Status dot.
    val Dot = 6.dp
    val DotRail = 8.dp
    val DotRailRing = 2.dp
    val DotParkedBorder = 1.5.dp
    // Count badge.
    val CountH = 16.dp
    val CountPadH = 4.dp
    // Spinner.
    val Spin = 12.dp
    val SpinStroke = 1.5.dp

    val ShapeSplitMain = RoundedCornerShape(topStart = RSplit, bottomStart = RSplit)
    val ShapeSplitMore = RoundedCornerShape(topEnd = RSplit, bottomEnd = RSplit)
    val ShapeField = RoundedCornerShape(RField)
    val ShapeComposer = RoundedCornerShape(RComposer)
    val ShapeMenu = RoundedCornerShape(RMenu)
    val ShapeMenuItem = RoundedCornerShape(RMenuItem)
    val ShapeSheetRow = RoundedCornerShape(RSheetRow)
    val ShapeSwitch = RoundedCornerShape(SwitchH / 2)
    /** Round at both ends at any height: the badge grows with the phone's font size. */
    val ShapeCount = RoundedCornerShape(percent = 50)

    // ─── The shell (phase 2; the build spec's 2.2 and 2.4). ───

    /** The bands of the shell: the web's --shl-top, --shl-rail, --shl-tabs, --shl-ph, --shl-strip, --shl-nav. */
    val TopBar = 44.dp
    val TopBarPhone = 48.dp
    val Rail = 56.dp
    val RailExpanded = 240.dp
    /** Worktrees (next-4.md E): a branch beside a chat's title in its project's workbench, at most this wide (the PC's WT_TAG_MAX). */
    val WtTagMax = 170.dp
    /** A row of the rail's expanded list (3.3): 36. */
    val RailRow = 36.dp
    val Tabs = 40.dp
    val PanelHeader = 40.dp
    val Strip = 44.dp
    val BottomNav = 60.dp
    /** Under this window width the shell is the phone's (the web's (max-width: 640px)): 641 and wider is the desktop shell. */
    val ShellPhoneBelow = 641.dp

    // Pacing meter (ds.css, "Pacing meter").
    val MeterWeekW = 112.dp
    val MeterFiveW = 80.dp
    val MeterCompactW = 72.dp
    val MeterSegH = 6.dp
    val MeterSegHCompact = 5.dp
    val MeterSegR = 2.dp
    val MeterSegGap = 2.dp
    val MeterTickW = 2.dp
    val MeterTickR = 1.dp
    val MeterTickH = 12.dp
    val MeterTickHCompact = 9.dp
    /** Between a meter's label, track, percent, word and reset: 8 (6 in the compact meter). */
    val MeterGap = 8.dp
    val MeterGapCompact = 6.dp
    /** The compact meter's row, its short label's width and its percent's least width (right-aligned). */
    val MeterRowCompact = 16.dp
    val MeterShortW = 16.dp
    val MeterPctCompactW = 24.dp
    /** Between the two meters on the desktop. */
    val MetersGap = 16.dp
    /** The two meters as one target: 28 high on the desktop, 44 on the phone (stacked, 2 apart). */
    val MetersH = 28.dp
    val MetersHPhone = 44.dp
    val MetersPadH = 8.dp
    val MetersPadHPhone = 4.dp
    /** On the phone while stale, room on the right for the dot: 12 instead of 4. */
    val MetersPadEndStale = 12.dp
    val MetersStackGap = 2.dp
    /** The compact meters' "last known" dot: 6, 6 from the top and 2 from the right. */
    val MeterStaleDot = 6.dp
    val MeterStaleTop = 6.dp
    val MeterStaleEnd = 2.dp

    // The meters sheet and its dialog (3.2.3; shell.css .shl-usage, the web's usage chart).
    /** The tablet's dialog: at most 680 wide (the web's max-width), 20 from the window's edges, 20 of padding. */
    val UsageDialogMaxW = 680.dp
    /** Ask on the side's sheet on a wider screen (the compact page's #cp-aside, min(520, …)). */
    val AsideSheetMaxW = 520.dp
    val UsageDialogMargin = S5
    val UsageDialogPad = S5
    /** The chart: drawn 660 by 300 (the web's viewBox) at any width, never under 200 high. Its plot sits 40 in
     *  from the left (the % labels), 56 from the right (the line's tag), 16 from the top, 28 from the bottom. */
    const val UsageChartAspect = 660f / 300f
    val UsageChartMinH = 200.dp
    val UsageChartPadStart = 40.dp
    val UsageChartPadEnd = 56.dp
    val UsageChartPadTop = S4
    val UsageChartPadBottom = 28.dp
    /** The % labels end this far left of the plot; the time labels' baseline is this far above the bottom. */
    val UsageChartLabelGap = S2
    /** The actual line and the dashed target, and the target's dash and gap. */
    val UsageChartLine = 2.5.dp
    val UsageChartTargetLine = 1.5.dp
    val UsageChartDash = 6.dp
    val UsageChartDashGap = 4.dp
    val UsageChartNowDash = S05
    /** The least room between two day ticks (F283): closer than this, they fall every other day. */
    val UsageChartDayTickMin = 48.dp
    /** The chart's message while it has nothing to draw ("Loading…", "No usage recorded…"): 60 above and below. */
    val UsageChartEmptyPadV = 60.dp
    /** The history's two named controls (Window, Range), 16 apart so each name reads with its own control (F162). */
    val UsageControlGap = S4
    /** The legend: 12 under the chart, a group 16 from the next, its parts 4 apart, a swatch 16 by 8, radius 2. */
    val UsageLegendGroupGap = S4
    val UsageLegendGap = S1
    val UsageLegendSwatchW = S4
    val UsageLegendSwatchH = S2
    val UsageLegendSwatchR = 2.dp
    /** The voice spend's bar: 8 high, radius 4, on --bg0. */
    val UsageSpendBarH = S2
    /** The read-out under a finger (design-system.md, Charts, Hover and tap): the menu's surface, padding 6 8,
     *  radius 8, inside the chart's box 8 from its top and 12 right of the crosshair; a point on each line, 3 across. */
    val UsageTipPadH = S2
    val UsageTipPadV = 6.dp
    val UsageTipTop = S2
    val UsageTipGap = S3
    val UsageTipPoint = 3.dp

    // Panel header and frame.
    val PhPadStart = 12.dp
    val PhPadEnd = 4.dp
    val PhGap = 8.dp
    val PhIcon = 15.dp
    val PhToolsGap = 2.dp
    /** Folds by the panel's own width (3.6): every panel. */
    val PhFoldKind = 520.dp
    val PhFoldTools = 360.dp
    /** The chat panel's folds (the design's numbers, Q13). */
    val PhChatFoldMenu = 591.dp
    val PhChatFoldKind = 531.dp
    val PhChatFoldWord = 496.dp
    val PhChatFoldSecrets = 439.dp
    /** The phone's header: 48, the title 15 / 500. */
    val PhPhone = HRow
    /** The compact chat page's factory line under its header (#cp-factory): at least 36 high. */
    val CpFactoryH = 36.dp
    /** A chat's Plan and agent sheets: their list scrolls past this height. */
    val ChatSheetListMaxH = 520.dp
    val SecretsListMaxH = 264.dp    // the secrets to tick in "Secrets for this chat" (3.7.3): about five, then it scrolls
    val RPanelFrame = RPanel

    // Open-panels strip and its chips.
    val StripPadH = 12.dp
    val StripGap = 6.dp
    val ChipH = 32.dp
    val ChipPadH = 12.dp
    val ChipMaxW = 180.dp
    /** A widget chip in the top bar (Q23, the shell's .wg-chip max-width). */
    val TopChipMaxW = 260.dp
    /** A live chip's face in the top bar (wf-chip__face): 24 high, as wide as the widget says from 16 to 238. */
    val ChipFaceH = 24.dp
    val ChipFaceMinW = 16.dp
    val ChipFaceMaxW = 238.dp
    /** A native widget's face in the phone's More sheet row (design system, the chip row): at most 200 wide. */
    val MoreFaceMaxW = 200.dp
    val ChipDotGap = 6.dp
    /** The phone's shown chip with its tools (the web's .ds-chip--tools): at most 260 wide, 4 on its right. */
    val ChipToolsMaxW = 260.dp
    val ChipToolsPadEnd = 4.dp
    /** The "You named this" pencil after a title (header and chip: the web's .ds-chip__mark, 12). */
    val NamedMark = 12.dp
    /** How near the strip's ends a held chip or file scrolls it (the web's SHL_STRIP_EDGE). */
    val StripEdge = 40.dp
    /** A chip lifted to reorder leaves its place at .4 (.ds-chip.dragging); the copy under the finger (makeDraggable's
     *  clone, .drag-clone) is at .92, turned 1.5 degrees, with the float shadow. */
    const val DraggingAlpha = .4f
    const val DragCloneAlpha = .92f
    const val DragCloneTilt = 1.5f
    val RChip = RCtl

    // Bottom bar.
    val NavIcon = 20.dp
    val NavGap = 4.dp
    /** The count: its left edge 6 right of the item's middle, 6 from the item's top. */
    val NavCountX = 6.dp
    val NavCountY = 6.dp

    // Rail.
    val RailPadV = 8.dp
    val RailGap = 4.dp
    /** Where a dragged project will land on the rail: a 2 --t1 line (3.3). */
    val DropLine = 2.dp
    val RailItem = 36.dp
    val RRailItem = 10.dp
    val RailPic = 34.dp
    val RRailPic = 9.dp
    val RailBarW = 2.dp
    val RailBarH = 20.dp
    /** The selected item's bar sits this far left of the item. */
    val RailBarGap = 10.dp
    /** The status dot reaches this far past the item's bottom right corner. */
    val RailDotOut = 2.dp
    val RailAddIcon = 16.dp
    val RailFootIcon = 18.dp
    /** Above the foot's buttons. */
    val RailFootTop = 8.dp
    val RailDash = 3.dp

    // Project picture: 16, 24, 36, 64 with radii 4, 6, 10, 16.
    val Pic16 = 16.dp
    val Pic24 = 24.dp
    val Pic36 = 36.dp
    val Pic64 = 64.dp
    /** The least a project's name keeps in its row: its marks give way before it is cut (next-4.md E). */
    val RowNameKeep = 64.dp

    // Jump list.
    val JumpW = 560.dp
    /** The dialog stays this far from the window's sides (max 100vw - 32). */
    val JumpMargin = 16.dp
    /** It sits this far under the top bar. */
    val JumpTop = 12.dp
    /** The list is at most this share of the window's height, then scrolls. */
    const val JumpListMaxShare = .6f
    val JumpIcon = 13.dp
    /** The box every jump row's leading mark sits in (F288): a project's 16 picture fills it, a 13 icon is centred. */
    val JumpIconBox = 16.dp
    val JumpPad = 8.dp
    /** The phone's Back before the field: 40 square, its arrow 18. */
    val JumpBack = HField
    val JumpBackIcon = 18.dp
    /** At most this many items show in a group until "Show N more". */
    const val JumpPerGroup = 8

    // Key tray.
    val KeyH = 32.dp
    val KeyMinW = 36.dp
    val KeyPadH = 8.dp
    val KeyGap = 6.dp
    val KeyGroupGap = 12.dp
    val KeyTrayPad = 8.dp
    /** The arrows' icon in a key: the size of the key text it stands for. */
    val KeyArrow = 12.dp

    // Hold ring.
    val RingSlot = 48.dp
    val RRingSlot = 12.dp
    val RingOut = 80.dp
    val RingMid = 36.dp
    val RingArrow = 11.dp
    const val RingOnScale = 1.2f
    /** A finger nearer the middle than this share of RingOut picks nothing (30 of 80, as today). */
    const val RingDeadShare = 30f / 80f

    // Crop view.
    val CropStage = 240.dp
    val CropStageMax = 320.dp
    /** The square frame stands this far inside the stage; outside it the scrim. */
    val CropFrameInset = 16.dp
    val RCropStage = RCard
    val CropGap = 12.dp
    val CropBarGap = 8.dp
    val CropBarIcon = 14.dp
    /** The zoom range: 24 high, 44 where it is touched (the phone), its track 4 high. */
    val CropZoomH = Touch
    const val CropZoomMax = 8f
    val CropZoomTrackH = 4.dp
    val CropZoomKnob = 16.dp

    // Connection dot and reconnect line.
    /** The header state's dot and word: 6 apart. */
    val ConnGap = 6.dp
    /** The connection dot and its word: 8 apart (the web's ds-conn gap, --s-2). */
    val ConnDotGap = 8.dp
    val ReconnH = 2.dp
    /** The sweep's lit part while reconnecting. */
    const val ReconnSweepShare = .3f
    const val ReconnSweepMs = 1400
    /** The sweep ends this many of its own widths to the right (the web's translateX(334%)). */
    const val ReconnSweepTo = 3.34f
    const val ReconnBackFadeMs = 1600

    val ShapePanelFrame = RoundedCornerShape(RPanelFrame)
    val ShapeChip = RoundedCornerShape(RChip)
    val ShapeRailItem = RoundedCornerShape(RRailItem)
    val ShapeRailPic = RoundedCornerShape(RRailPic)
    val ShapeRingSlot = RoundedCornerShape(RRingSlot)
    val ShapeJump = RoundedCornerShape(RMenu)

    // ─── The chat panel's shared pieces (phase 3; build spec 3, 1.1). The web's ds.css has the same numbers. ───

    // Two-line row (ds-row--2): 48 high, 56 on the phone, radius 6, padding 0 8, a 12 status slot, a 13 chevron.
    val Row2H = HRow
    val Row2HPhone = 56.dp
    val RRow2 = 6.dp
    val Row2PadH = 8.dp
    val Row2Status = 12.dp
    val Row2Chevron = 13.dp
    // Sheet row with a description and a tick (ds-sheet__row--2): 56 high, a 16 tick column with a 14 check.
    val SheetRow2H = 56.dp
    val SheetTick = 16.dp
    val SheetTickIcon = 14.dp
    /** Above and below a two-line row's text, inside its 56: a description of two lines still fits. */
    val SheetRow2PadV = 6.dp
    /** A sheet's separator (ds-sheet__sep): 1 of --line, 4 above and below. */
    val SheetSepV = S1
    /** A sheet's closing note (ds-sheet__note): 12 above, 4 below. */
    val SheetNoteTop = S3
    val SheetNoteBottom = S1
    // Popover dialog (ds-pop): the menu's surface, 240 to 392 wide.
    val PopMinW = MenuMinW
    val PopMaxW = 392.dp
    val RPop = RMenu
    val PopPad = MenuPad
    // Context meter (ds-ctx): a 40 by 4 bar (48 in a sheet row), radius 2, the auto-compact tick 2 by 10, 6 to the figure.
    val CtxBarW = 40.dp
    val CtxBarWLong = 48.dp
    val CtxBarH = 4.dp
    val RCtxBar = 2.dp
    val CtxTickW = 2.dp
    val CtxTickH = 10.dp
    val CtxGap = 6.dp
    /** Past this many tokens the bar's fill turns --warn (the server's HEAVY_TOKENS, as the resume gauge). */
    const val CtxHeavyTokens = 100_000L
    // Send-key toggle (ds-keys-tg): 28 high, padding 0 8, its keycaps and word 4 apart.
    val KeysTgPadH = 8.dp
    val KeysTgGap = 4.dp
    // Wait line (ds-wait): 28 high, a 6 dot in a 16 ring, 8 to the words.
    val WaitH = HSm
    val WaitRing = 16.dp
    val WaitDot = Dot
    val WaitRingStroke = Hairline
    val WaitGap = 8.dp
    // Alert line (ds-alert): padding 6 8, radius 8, a 14 icon, 8 apart; dragged sideways past 80 it goes.
    val AlertPadH = 8.dp
    val AlertPadV = 6.dp
    val RAlert = RCtl
    val AlertIcon = 14.dp
    val AlertGap = 8.dp
    val AlertSwipe = 80.dp
    // Pull hint (ds-pull): 40 high, a 20 ring (stroke 2) with a 12 icon, 8 to the words; released past 112 it opens (owner, issue 8: drag distance only, the open height is unchanged).
    val PullH = HField
    val PullRing = 20.dp
    val PullRingStroke = 2.dp
    val PullIcon = 12.dp
    val PullGap = 8.dp
    val PullThreshold = 112.dp
    // A pan counts as sideways (never the pull) past this and at least as much across as up (the web's 8 px dead zone).
    val PullSidewaysSlop = 8.dp
    // Recorder (ds-rec): 40 high in the field's place, an 8 dot, five bars 2 wide and 4 to 16 high, 2 apart.
    val RecH = HField
    val RecDot = 8.dp
    val RecBarW = 2.dp
    val RecBarMin = 4.dp
    val RecBarMax = 16.dp
    val RecBarGap = 2.dp
    val RecGap = 8.dp
    const val RecBars = 5
    // Chat icon (ds-chic): 13 in lists and the strip, 15 in a header, 20 in the picker.
    val ChatIconSm = 13.dp
    val ChatIconHead = 15.dp
    val ChatIconLg = 20.dp
    // Widget frames (phase 6, src/design-system/widgets.css): the card's 36 header, the inline card's 460, the chip's
    // popover 440 × 560, the 20 badge, the phone's More row value at most 200, the Widgets tab's 232 list and 40 bar.
    val WidgetHead = 36.dp
    val WidgetInlineMax = 460.dp
    val WidgetPopW = 440.dp
    val WidgetPopH = 560.dp
    val WidgetBadge = 20.dp
    val WidgetRowValueMax = 200.dp
    val WidgetTabList = 232.dp
    val WidgetTabBar = 40.dp
    val WidgetTabBarPhone = 44.dp
    /** The most of a tab title the bar keeps before its buttons fold into "…" (the web's foldTabBar). */
    val WidgetTabTitleMin = 120.dp
    /** A chat this wide (not a phone) has its docked widgets in a column beside the messages, at most this wide (and 42%). */
    val DockSideFrom = 900.dp
    val DockSideMax = 400.dp

    val ShapeRow2 = RoundedCornerShape(RRow2)
    val ShapePop = RoundedCornerShape(RPop)
    val ShapeCtxBar = RoundedCornerShape(RCtxBar)
    val ShapeAlert = RoundedCornerShape(RAlert)
}
