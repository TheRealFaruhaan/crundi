package mv.obitech.crundi.ui.theme

import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextMotion
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.R

/**
 * The design system's type: Geist and Geist Mono, bundled with the app in
 * res/font (no download, no font provider). Which release the files are, the
 * zip's SHA-256 and each file's own are in assets/licenses/Geist-README.txt,
 * beside the licence; the web's copy is described in app/vendor/fonts/README.md.
 * Sizes are the web's px as sp; the body is the phone's 14 / 1.6. Each style
 * is a CSS line box: as high as its line height on every line.
 *
 * No uppercase, no italic. 600 is bundled and used by no shared component.
 */
object DsType {
    /** Geist at 400, 500 and 600. */
    val Sans = FontFamily(
        Font(R.font.geist_regular, FontWeight.Normal),
        Font(R.font.geist_medium, FontWeight.Medium),
        Font(R.font.geist_semibold, FontWeight.SemiBold),
    )

    /** Geist Mono at 400 and 500. */
    val Mono = FontFamily(
        Font(R.font.geist_mono_regular, FontWeight.Normal),
        Font(R.font.geist_mono_medium, FontWeight.Medium),
    )

    /** Tabular figures, so numbers that change do not move the text beside them. */
    const val Tabular = "tnum"

    /**
     * A line of text is a box as high as its line height, with the letters in
     * its middle, as in CSS: a 13 / 19.5 title is 19.5 high whether it is one
     * line or five. Left to itself Compose trims the first line's top and the
     * last line's bottom to the font's own height. Every style here has these two.
     */
    private val LineBox = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None)
    private val NoFontPadding = PlatformTextStyle(includeFontPadding = false)

    /**
     * Letters are set by the font's own advances, unhinted and placed between
     * pixels, as a browser sets them. The platform's default hints each glyph
     * to whole pixels, and Geist at 400 then sets 1 to 2% narrower than the
     * same words on the web ("Running text reads like this on the phone." at
     * 14: 259.4 against the font's 264.4; with this, 264.8). Every style here
     * has it.
     */
    private val Linear = TextMotion.Animated

    /** Running text: 14 / 22.4 (1.6) on the phone. */
    val Body = TextStyle(fontFamily = Sans, fontSize = 14.sp, lineHeight = 22.4.sp, fontWeight = FontWeight.Normal, color = DsColors.T1, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** Names and buttons: 13 / 19.5, 500. */
    val Label = TextStyle(fontFamily = Sans, fontSize = 13.sp, lineHeight = 19.5.sp, fontWeight = FontWeight.Medium, color = DsColors.T1, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** A small button's label: 12 / 18, 500. */
    val LabelSm = TextStyle(fontFamily = Sans, fontSize = 12.sp, lineHeight = 18.sp, fontWeight = FontWeight.Medium, color = DsColors.T1, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** Descriptions and card text: 12.5 / 19.375 (1.55). */
    val Desc = TextStyle(fontFamily = Sans, fontSize = 12.5.sp, lineHeight = 19.375.sp, fontWeight = FontWeight.Normal, color = DsColors.T2, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** Meta, counts and hints: 12 / 18. */
    val Meta = TextStyle(fontFamily = Sans, fontSize = 12.sp, lineHeight = 18.sp, fontWeight = FontWeight.Normal, color = DsColors.T3, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /**
     * Small meta and keycaps: Geist Mono 11 / 11, 500. The platform never sets
     * a line lower than the font's own height (14.9 at 11), so a text in this
     * style is 14.9 high by itself; DsKeycap gives its key's name the 11 box.
     */
    val MonoSmall = TextStyle(fontFamily = Mono, fontSize = 11.sp, lineHeight = 11.sp, fontWeight = FontWeight.Medium, color = DsColors.T3, fontFeatureSettings = Tabular, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /**
     * Figures, paths and timers: Geist Mono with tabular figures. It sets no
     * size and no colour: merge it over the style of the text it sits in
     * (`DsType.Meta.merge(DsType.Figures)`).
     */
    val Figures = TextStyle(fontFamily = Mono, fontFeatureSettings = Tabular)
    /** A panel's title on the phone (its header and the compact chat page's): 15 / 22.5, 500. */
    val PhTitlePhone = Label.copy(fontSize = 15.sp, lineHeight = 22.5.sp)
    /** The title of a full-screen page (an alert, a training): 17 / 23.8. */
    val PageTitle = Label.copy(fontSize = 17.sp, lineHeight = 23.8.sp)
    /** A full-screen page's words: 15 / 22.5 in --t2. */
    val PageText = Body.copy(fontSize = 15.sp, lineHeight = 22.5.sp, color = DsColors.T2)
    /** A row of a bottom sheet: 15 / 24. */
    val SheetRow = TextStyle(fontFamily = Sans, fontSize = 15.sp, lineHeight = 24.sp, fontWeight = FontWeight.Normal, color = DsColors.T1, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)

    // ─── What the shared components write with (the build spec's 5.2). ───

    /** A tab's label and a row's name: 13, 400. */
    val Control = TextStyle(fontFamily = Sans, fontSize = 13.sp, lineHeight = 19.5.sp, fontWeight = FontWeight.Normal, color = DsColors.T1, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** A pill's and a segmented item's label: 12, 400. */
    val Pill = TextStyle(fontFamily = Sans, fontSize = 12.sp, lineHeight = 18.sp, fontWeight = FontWeight.Normal, color = DsColors.T2, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** A menu item's description: 12 / 1.45. */
    val MenuDesc = TextStyle(fontFamily = Sans, fontSize = 12.sp, lineHeight = 17.4.sp, fontWeight = FontWeight.Normal, color = DsColors.T2, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** A card's title: 13 / 1.45, 500. */
    val CardTitle = TextStyle(fontFamily = Sans, fontSize = 13.sp, lineHeight = 18.85.sp, fontWeight = FontWeight.Medium, color = DsColors.T1, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** The count badge: Geist Mono 10 / 16, 500, on the --t1 fill. */
    val Count = TextStyle(fontFamily = Mono, fontSize = 10.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium, color = DsColors.Bg0, fontFeatureSettings = Tabular, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** A dialog's heading (the usage dialog's "Usage"): 15 / 1.4, 500. */
    val DialogTitle = TextStyle(fontFamily = Sans, fontSize = 15.sp, lineHeight = 21.sp, fontWeight = FontWeight.Medium, color = DsColors.T1, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** A question's or form's title in its phone sheet (the web's .ds-dlg__t): 14 / 1.6, 500, in --t1; it wraps. */
    val DialogHead = TextStyle(fontFamily = Sans, fontSize = 14.sp, lineHeight = 22.4.sp, fontWeight = FontWeight.Medium, color = DsColors.T1, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** A chart's axis labels: 10, in the chart's axis colour. */
    val ChartAxis = TextStyle(fontFamily = Sans, fontSize = 10.sp, lineHeight = 10.sp, fontWeight = FontWeight.Normal, color = DsColors.UsageChartAxis, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** The "now" mark's word over a chart: 9. */
    val ChartNow = TextStyle(fontFamily = Sans, fontSize = 9.sp, lineHeight = 9.sp, fontWeight = FontWeight.Normal, color = DsColors.UsageChartNowText, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** The tag at a chart line's end ("Wk", "5h"): 11, 600, in the line's colour. */
    val ChartTag = TextStyle(fontFamily = Sans, fontSize = 11.sp, lineHeight = 11.sp, fontWeight = FontWeight.SemiBold, color = DsColors.T1, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)

    // ─── The chat panel's shared pieces (phase 3). ───

    /** The wait line's words: 14 / 21, 500, in --warn. */
    val Wait = TextStyle(fontFamily = Sans, fontSize = 14.sp, lineHeight = 21.sp, fontWeight = FontWeight.Medium, color = DsColors.Warn, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** A two-line sheet row's title: 14 / 21, 500. */
    val SheetRow2 = TextStyle(fontFamily = Sans, fontSize = 14.sp, lineHeight = 21.sp, fontWeight = FontWeight.Medium, color = DsColors.T1, lineHeightStyle = LineBox, platformStyle = NoFontPadding, textMotion = Linear)
    /** The pull hint's words and what the recorder heard: 13 / 19.5 in --t2. */
    val Hint = Control.copy(color = DsColors.T2)
}
