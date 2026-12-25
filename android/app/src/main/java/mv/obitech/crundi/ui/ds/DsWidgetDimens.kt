package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.theme.DsDimens

/*
 * The sizes of a widget's native components (build spec 6, 4.5 and 4.6), number for number with
 * docs/design-system.md ("Native widgets: the components") and the web's src/design-system/widget-native.css,
 * built on DsDimens. Shared, so any screen drawing a widget's piece takes the same numbers; a size used by one
 * component only is still here, so a design answer changes one line.
 */

object DsWidgetDimens {
    // Layout.
    const val StackGap = 12
    const val RowGap = 8
    const val GridGap = 8
    const val GridMin = 140.0
    const val SplitStackBelow = 600.0
    const val SidebarWidth = 240
    val SectionHead = DsDimens.HSm               // 28
    val SectionBodyGap = DsDimens.S2             // 8 under the head
    val TabsBodyGap = DsDimens.S3                // 12 under the tabs
    val AccordionRow = 40.dp
    val AccordionRowPhone = DsDimens.HRow        // 48
    val CardPad = DsDimens.CardPad               // 12
    val CardFooterGap = DsDimens.S3
    val FormGap = 12

    // Density: regular rows 32, compact 28.
    val RowRegular = DsDimens.HCtl
    val RowCompact = DsDimens.HSm
    val RowTwoLines = 44.dp

    // Content.
    val KvRow = DsDimens.HSm                     // 28
    val TableRow = DsDimens.HCtl                 // 32
    val TableChevron = 12.dp
    val Badge = 20.dp
    val BadgePadH = DsDimens.S2
    val BarH = DsDimens.S1                       // 4
    val BarHLg = 6.dp
    val BarR = 2.dp
    val SegH = 6.dp
    val SegGap = 2.dp
    val Ring = 40.dp
    val RingSm = 24.dp
    val RingLg = 64.dp
    val RingStroke = 4.dp
    val GaugeStroke = 6.dp
    val GaugeW = 96.dp
    val GaugeTickW = 2.dp
    val GaugeTickH = 12.dp
    val StepMark = 16.dp
    val StepGap = DsDimens.S2
    val CheckBox = 16.dp
    val CheckR = 4.dp
    val CheckRow = DsDimens.HCtl
    val TimelineDot = DsDimens.Dot
    val TimelineGap = DsDimens.S3
    val CalCell = DsDimens.HCtl                  // 32
    val CalCellCompact = DsDimens.HSm            // 28
    val CalMark = 4.dp
    val HeatCell = 12.dp
    val HeatCellCompact = 10.dp
    val HeatGap = 2.dp
    val HeatR = 2.dp
    val LogPadH = DsDimens.S3
    val LogPadV = DsDimens.S2
    val CopyBtn = DsDimens.IbRow                 // 24
    val ImageR = DsDimens.RCtl
    val EmptyIcon = 20.dp
    val AudioBtn = DsDimens.HSm                  // 28
    val AudioBarMin = 24.dp                      // the bar never goes under this; the title gives way first (wv-audio__bar)
    val TrackH = DsDimens.S1                     // 4
    val Knob = 16.dp
    const val KnobPressed = 1.15f
    val SliderTickW = 2.dp
    val SliderTickH = 6.dp
    val Star = 18.dp
    val StarGap = DsDimens.S1
    val Swatch = DsDimens.HPill                  // 24
    val SwatchRing = 2.dp
    val DrawMaxW = 480.dp
    val Shutter = 56.dp
    val Field = DsDimens.HCtl                    // 32, the small field
    val FieldTouch = DsDimens.Touch              // 44 on the phone
    val FieldLabelGap = DsDimens.S1
    const val MultilineLines = 6
    val ErrorIcon = 13.dp
    val UploadBar = DsDimens.S1
    val Thumb = 28.dp                            // a kept picture in its row
    val ThumbR = 6.dp

    // Charts.
    val Swatch8 = DsDimens.S2
    val SwatchR = 2.dp
    val LegendGap = DsDimens.S3
    val BarMax = 24.dp
    val BarGroupGap = 2.dp
    val BarRound = 4.dp
    val HBarRow = DsDimens.HSm                   // 28
    val HBarH = DsDimens.S2                      // 8
    val LineW = 2.dp
    val Marker = DsDimens.S2                     // 8
    val MarkerRing = 2.dp
    val RefLine = 1.5.dp
    val RefDash = 6.dp
    val RefGap = 4.dp
    const val AreaAlpha = .12f
    const val PieHole = .6f
    val PieGap = 2.dp
    val Point = 6.dp
    val PointHover = 8.dp
    val SparkChip = 44.dp
    val SparkChipH = 14.dp
    val SparkMetricH = 24.dp
    val AxisW = 36.dp
    val AxisH = 18.dp
    val TipPadH = DsDimens.S2
    val TipPadV = 6.dp

    // Diagrams.
    val NodeR = DsDimens.RCtl
    val EdgeW = 1.5.dp
    val Arrow = 6.dp

    // The chip face (4.1): one line, 24 high, 11.5 text; a bar 34 × 5.
    val ChipFaceH = DsDimens.HPill
    val ChipBarW = 34.dp
    val ChipBarH = 5.dp

    val ShapeBadge = RoundedCornerShape(DsDimens.RPill)
    val ShapeCtl = DsDimens.ShapeCtl
    val ShapeCard = DsDimens.ShapeCard
    val ShapeBar = RoundedCornerShape(BarR)
    val ShapeCheck = RoundedCornerShape(CheckR)
    val ShapeSwatch = RoundedCornerShape(DsDimens.RPill)
}
