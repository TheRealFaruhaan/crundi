package mv.obitech.crundi.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.unit.dp

/**
 * The design system's spacing, control heights, radii and icon sizes
 * (docs/design-system.md; the build spec's sections 2.3, 2.4 and 5.2). They
 * sit beside Dimens until phase 7. Shared components read these and nothing
 * else, so a design answer changes one line.
 */
object DsDimens {
    // Spacing: --s-05 to --s-8.
    val S05 = 2.dp
    val S1 = 4.dp
    val S2 = 8.dp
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
    const val IconStroke = 1.5f

    val Hairline = 1.dp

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
    /** 13, the size of every icon in a row (the same as IconRow and as the web's). */
    val IbRowIcon = 13.dp
    val IbCountPadH = 8.dp
    val IbCountGap = 4.dp
    // Split button (Q5: radius 8).
    val RSplit = RCtl
    val SplitMainW = 28.dp
    val SplitMoreW = 22.dp
    val SplitMoreIcon = 12.dp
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
    val SheetRowGap = 12.dp
    /** A sheet is 16 with 8 of padding. */
    val RSheetRow = 8.dp
    /** Dragged further down than this, a sheet closes. */
    val SheetDismissDrag = 80.dp
    /** Let go moving faster than this (in a second): down, a sheet closes however far it was dragged; up, it stays open. */
    val SheetFling = 500.dp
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
}
