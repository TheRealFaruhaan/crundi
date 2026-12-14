package mv.obitech.crundi.ui

import androidx.compose.animation.core.AnimationVector1D
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.VectorConverter
import androidx.compose.foundation.shape.CornerSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextMotion
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.ui.ds.dsLivePulse
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.theme.dsScheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The design system's values on Android are the web's: every one against the
 * table in the build spec (docs/build/redesign-1.md, sections 2.2 and 2.4),
 * which is a frozen copy here. A change to a token changes this test with it,
 * on purpose.
 */
class DsThemeTest {
    private fun same(name: String, want: Color, got: Color) = assertEquals(name, want, got)
    private fun argb(v: Long) = Color(v)
    private fun rgba(rgb: Long, alpha: Float) = Color(0xFF000000 or rgb).copy(alpha = alpha)

    @Test
    fun coloursAreTheTokens() {
        same("Bg0", argb(0xFF0E0F11), DsColors.Bg0)
        same("Bg1", argb(0xFF141518), DsColors.Bg1)
        same("Bg2", argb(0xFF1A1B1F), DsColors.Bg2)
        same("Bg3", argb(0xFF212226), DsColors.Bg3)
        same("Line", rgba(0xE6E8EE, .07f), DsColors.Line)
        same("Line2", rgba(0xE6E8EE, .12f), DsColors.Line2)
        same("T1", argb(0xFFE7E8EB), DsColors.T1)
        same("T2", argb(0xFFA2A4AC), DsColors.T2)
        same("T3", argb(0xFF6B6E77), DsColors.T3)
        same("Accent", argb(0xFF8B8EF5), DsColors.Accent)
        same("Ok", argb(0xFF5FB98A), DsColors.Ok)
        same("Warn", argb(0xFFD6A24A), DsColors.Warn)
        same("Bad", argb(0xFFD0736C), DsColors.Bad)
        same("OkDim", rgba(0x5FB98A, .14f), DsColors.OkDim)
        same("WarnDim", rgba(0xD6A24A, .14f), DsColors.WarnDim)
        same("BadDim", rgba(0xD0736C, .14f), DsColors.BadDim)
        same("Brand1", argb(0xFF818CF8), DsColors.Brand1)
        same("Brand2", argb(0xFF4F46E5), DsColors.Brand2)
        same("BrandWarm", argb(0xFFFBBF24), DsColors.BrandWarm)
        same("CruListen", argb(0xFF38BDF8), DsColors.CruListen)
        same("CruThink", argb(0xFFC084FC), DsColors.CruThink)
        same("CruSpeak", argb(0xFF10B981), DsColors.CruSpeak)
        same("Scrim", Color.Black.copy(alpha = .55f), DsColors.Scrim)
        same("PrimaryHover", argb(0xFFFFFFFF), DsColors.PrimaryHover)
    }

    /** The answers the owner may still change (the spec's Q5), each one value. */
    @Test
    fun componentColoursFollowTheSpec() {
        same("pressed is the --bg3 fill", DsColors.Bg3, DsColors.Pressed)
        same("selected is the --bg3 fill", DsColors.Bg3, DsColors.Selected)
        same("a static pill's fill", DsColors.Bg3, DsColors.PillFill)
        same("a switch's track when off", DsColors.Bg3, DsColors.SwitchOff)
        same("its edge when off", DsColors.Line2, DsColors.SwitchOffEdge)
        same("its knob when off", DsColors.T3, DsColors.SwitchOffKnob)
        same("a switch's track when on", DsColors.T1, DsColors.SwitchOn)
        same("its knob when on", DsColors.Bg0, DsColors.SwitchOnKnob)
        same("a danger button's label is --bad, never a red fill", DsColors.Bad, DsColors.DangerLabel)
        same("a sheet's destructive row is --bad", DsColors.Bad, DsColors.SheetDanger)
        same("the split button's divider", Color.Black.copy(alpha = .15f), DsColors.SplitDivider)
        same("the selected tab's top light", Color.White.copy(alpha = .04f), DsColors.TabHighlight)
        same("the spinner's ring in a primary button", Color.Black.copy(alpha = .2f), DsColors.SpinTrackOnPrimary)
        assertNotEquals("the accent is not today's", Color(0xFF6366F1), DsColors.Accent)
    }

    /**
     * Each of those answers is one value: no component names a surface colour
     * for pressed, selected, a pill or a switch itself. (Bg2, a control's fill
     * at rest, and Bg0, the page, are surfaces and are read as such.)
     */
    @Test
    fun componentsReadTheAnswersNotTheSurface() {
        val files = File("src/main/java/mv/obitech/crundi/ui/ds").listFiles().orEmpty().filter { it.extension == "kt" }
        assertTrue("run from android/app", files.size >= 11)
        for (f in files) assertTrue("${f.name} reads DsColors.Bg3 itself: use Pressed, Selected, PillFill or SwitchOff", !f.readText().contains("DsColors.Bg3"))
    }

    /** DsTheme's Material scheme: every role is one of ours, none is left at Material's own. */
    @Test
    fun noMaterialRoleIsLeftAtItsDefault() {
        val roles: List<Pair<String, (ColorScheme) -> Color>> = listOf(
            "primary" to { it.primary }, "onPrimary" to { it.onPrimary }, "primaryContainer" to { it.primaryContainer }, "onPrimaryContainer" to { it.onPrimaryContainer },
            "inversePrimary" to { it.inversePrimary }, "secondary" to { it.secondary }, "onSecondary" to { it.onSecondary }, "secondaryContainer" to { it.secondaryContainer },
            "onSecondaryContainer" to { it.onSecondaryContainer }, "tertiary" to { it.tertiary }, "onTertiary" to { it.onTertiary }, "tertiaryContainer" to { it.tertiaryContainer },
            "onTertiaryContainer" to { it.onTertiaryContainer }, "background" to { it.background }, "onBackground" to { it.onBackground }, "surface" to { it.surface },
            "onSurface" to { it.onSurface }, "surfaceVariant" to { it.surfaceVariant }, "onSurfaceVariant" to { it.onSurfaceVariant }, "surfaceTint" to { it.surfaceTint },
            "inverseSurface" to { it.inverseSurface }, "inverseOnSurface" to { it.inverseOnSurface }, "error" to { it.error }, "onError" to { it.onError },
            "errorContainer" to { it.errorContainer }, "onErrorContainer" to { it.onErrorContainer }, "outline" to { it.outline }, "outlineVariant" to { it.outlineVariant },
            "scrim" to { it.scrim }, "surfaceBright" to { it.surfaceBright }, "surfaceDim" to { it.surfaceDim }, "surfaceContainer" to { it.surfaceContainer },
            "surfaceContainerHigh" to { it.surfaceContainerHigh }, "surfaceContainerHighest" to { it.surfaceContainerHighest }, "surfaceContainerLow" to { it.surfaceContainerLow },
            "surfaceContainerLowest" to { it.surfaceContainerLowest },
        )
        val ours = setOf(
            DsColors.Bg0, DsColors.Bg1, DsColors.Bg2, DsColors.Bg3, DsColors.Line, DsColors.Line2, DsColors.T1, DsColors.T2, DsColors.T3,
            DsColors.Bad, DsColors.BadDim, DsColors.Scrim,
        )
        val material = darkColorScheme()
        for ((name, role) in roles) {
            assertNotEquals("$name is Material's own", role(material), role(dsScheme))
            assertTrue("$name is not a DsColors value", role(dsScheme) in ours)
        }
        // Material's scheme has these 36 roles; a new one in a later version must be added here and mapped.
        assertEquals(36, roles.size)
        // The ones the build spec names (8.1).
        assertEquals(DsColors.Bg0, dsScheme.background); assertEquals(DsColors.Bg1, dsScheme.surface); assertEquals(DsColors.Bg2, dsScheme.surfaceVariant)
        assertEquals(DsColors.Bg3, dsScheme.surfaceContainerHighest); assertEquals(DsColors.T1, dsScheme.primary); assertEquals(DsColors.Bg0, dsScheme.onPrimary)
        assertEquals(DsColors.Line2, dsScheme.outline); assertEquals(DsColors.Line, dsScheme.outlineVariant); assertEquals(DsColors.Bad, dsScheme.error)
        assertEquals(DsColors.Scrim, dsScheme.scrim); assertEquals(DsColors.T1, dsScheme.onSurface); assertEquals(DsColors.T2, dsScheme.onSurfaceVariant)
    }

    private fun dim(name: String, want: Dp, got: Dp) = assertEquals(name, want, got)

    @Test
    fun spacingHeightsRadiiAndIcons() {
        dim("S05", 2.dp, DsDimens.S05); dim("S1", 4.dp, DsDimens.S1); dim("S2", 8.dp, DsDimens.S2); dim("S3", 12.dp, DsDimens.S3)
        dim("S4", 16.dp, DsDimens.S4); dim("S5", 20.dp, DsDimens.S5); dim("S6", 24.dp, DsDimens.S6); dim("S8", 32.dp, DsDimens.S8)
        dim("HPill", 24.dp, DsDimens.HPill); dim("HSm", 28.dp, DsDimens.HSm); dim("HCtl", 32.dp, DsDimens.HCtl)
        dim("HField", 40.dp, DsDimens.HField); dim("HRow", 48.dp, DsDimens.HRow); dim("Touch", 44.dp, DsDimens.Touch)
        dim("RKbd", 4.dp, DsDimens.RKbd); dim("RPill", 6.dp, DsDimens.RPill); dim("RCtl", 8.dp, DsDimens.RCtl)
        dim("RCard", 12.dp, DsDimens.RCard); dim("RPanel", 12.dp, DsDimens.RPanel); dim("RSheet", 16.dp, DsDimens.RSheet)
        dim("IconBtn", 14.dp, DsDimens.IconBtn); dim("Icon", 16.dp, DsDimens.Icon); dim("IconRow", 13.dp, DsDimens.IconRow); dim("IconSheet", 18.dp, DsDimens.IconSheet)
        assertEquals("IconStroke", 1.5f, DsDimens.IconStroke, 0f)
        dim("Hairline", 1.dp, DsDimens.Hairline)
    }

    @Test
    fun shapesAreRoundedByTheirRadii() {
        fun all(name: String, r: Dp, s: RoundedCornerShape) {
            for (c in listOf(s.topStart, s.topEnd, s.bottomEnd, s.bottomStart)) assertEquals(name, CornerSize(r), c)
        }
        all("ShapeKbd", 4.dp, DsDimens.ShapeKbd)
        all("ShapePill", 6.dp, DsDimens.ShapePill)
        all("ShapeCtl", 8.dp, DsDimens.ShapeCtl)
        all("ShapeCard", 12.dp, DsDimens.ShapeCard)
        // The sheet rounds its top two corners only.
        assertEquals(CornerSize(16.dp), DsDimens.ShapeSheet.topStart)
        assertEquals(CornerSize(16.dp), DsDimens.ShapeSheet.topEnd)
        assertEquals(CornerSize(0.dp), DsDimens.ShapeSheet.bottomStart)
        assertEquals(CornerSize(0.dp), DsDimens.ShapeSheet.bottomEnd)
    }

    /** The component sizes of the spec's 5.2 that a screen will lean on. */
    @Test
    fun componentSizes() {
        dim("button padding", 12.dp, DsDimens.BtnPadH); dim("small button padding", 10.dp, DsDimens.BtnPadHSm); dim("button gap", 8.dp, DsDimens.BtnGap); dim("button icon", 14.dp, DsDimens.BtnIcon)
        dim("icon button in a row", 24.dp, DsDimens.IbRow); dim("its icon, 13 as every icon in a row", 13.dp, DsDimens.IbRowIcon)
        dim("split radius (Q5)", 8.dp, DsDimens.RSplit); dim("split main", 28.dp, DsDimens.SplitMainW); dim("split more", 22.dp, DsDimens.SplitMoreW); dim("split chevron", 12.dp, DsDimens.SplitMoreIcon)
        dim("pill padding", 8.dp, DsDimens.PillPadH); dim("pill gap", 6.dp, DsDimens.PillGap); dim("pill chevron", 12.dp, DsDimens.PillChevron)
        dim("segmented track padding", 2.dp, DsDimens.SegPad); dim("segmented gap", 2.dp, DsDimens.SegGap); dim("segmented item padding", 10.dp, DsDimens.SegItemPadH)
        dim("tab padding", 10.dp, DsDimens.TabPadH); dim("tab gap", 8.dp, DsDimens.TabGap); dim("tab icon", 15.dp, DsDimens.TabIcon); dim("tabs apart", 2.dp, DsDimens.TabsGap)
        dim("field radius (Q5)", 8.dp, DsDimens.RField); dim("composer radius (Q5)", 12.dp, DsDimens.RComposer); dim("field padding", 12.dp, DsDimens.FieldPadH); dim("field gap", 8.dp, DsDimens.FieldGap)
        dim("composer top", 10.dp, DsDimens.ComposerPadTop); dim("composer end", 6.dp, DsDimens.ComposerPadEnd); dim("composer bottom", 6.dp, DsDimens.ComposerPadBottom); dim("composer start", 12.dp, DsDimens.ComposerPadStart)
        dim("composer text starts at", 36.dp, DsDimens.ComposerMinText); assertEquals(.4f, DsDimens.ComposerMaxShare, 0f); dim("composer bar gap", 6.dp, DsDimens.ComposerBarGap)
        dim("keycap padding across", 5.dp, DsDimens.KbdPadH); dim("keycap padding down", 3.dp, DsDimens.KbdPadV); dim("keycap bottom edge", 2.dp, DsDimens.KbdBottomEdge)
        dim("menu radius", 12.dp, DsDimens.RMenu); dim("menu padding", 6.dp, DsDimens.MenuPad); dim("menu at least", 240.dp, DsDimens.MenuMinW); dim("menu from the edges", 8.dp, DsDimens.MenuMargin); dim("menu rise", 4.dp, DsDimens.MenuRise)
        dim("menu item padding", 8.dp, DsDimens.MiPad); dim("menu item gap", 10.dp, DsDimens.MiGap); dim("tick column", 16.dp, DsDimens.MiTick); dim("menu item radius: the menu's 12 less its padding of 6", 6.dp, DsDimens.RMenuItem)
        dim("sheet padding", 8.dp, DsDimens.SheetPad); dim("sheet bottom", 24.dp, DsDimens.SheetPadBottom); dim("grab wide", 36.dp, DsDimens.SheetGrabW); dim("grab high", 4.dp, DsDimens.SheetGrabH)
        dim("a sheet closes when dragged past", 80.dp, DsDimens.SheetDismissDrag); dim("a sheet's throw, in a second", 500.dp, DsDimens.SheetFling)
        dim("sheet row padding", 12.dp, DsDimens.SheetRowPadH); dim("sheet row gap", 12.dp, DsDimens.SheetRowGap); dim("sheet row radius: the sheet's 16 less its padding of 8", 8.dp, DsDimens.RSheetRow)
        dim("switch wide", 36.dp, DsDimens.SwitchW); dim("switch high", 22.dp, DsDimens.SwitchH); dim("knob", 16.dp, DsDimens.SwitchKnob); dim("knob from the edge", 3.dp, DsDimens.SwitchInset)
        dim("the knob slides 14", 14.dp, DsDimens.SwitchW - DsDimens.SwitchKnob - DsDimens.SwitchInset * 2)
        dim("card padding", 12.dp, DsDimens.CardPad); dim("under a card's title", 6.dp, DsDimens.CardTitleGap); dim("card meta", 12.dp, DsDimens.CardMetaGap); assertEquals(4, DsDimens.CardBodyLines)
        dim("row (Q5)", 32.dp, DsDimens.RowH); dim("small row", 28.dp, DsDimens.RowHSm); dim("row on the phone", 48.dp, DsDimens.RowHPhone); dim("phone up to", 640.dp, DsDimens.PhoneMaxWidth)
        dim("row padding", 8.dp, DsDimens.RowPadH); dim("row gap", 8.dp, DsDimens.RowGap)
        dim("dot", 6.dp, DsDimens.Dot); dim("rail dot", 8.dp, DsDimens.DotRail); dim("rail ring", 2.dp, DsDimens.DotRailRing); dim("parked border", 1.5.dp, DsDimens.DotParkedBorder)
        dim("count high", 16.dp, DsDimens.CountH); dim("count padding", 4.dp, DsDimens.CountPadH)
        dim("spinner", 12.dp, DsDimens.Spin); dim("spinner ring", 1.5.dp, DsDimens.SpinStroke)
        dim("focus outline wide", 2.dp, DsDimens.FocusWidth); dim("focus outline away", 2.dp, DsDimens.FocusOffset)
        assertEquals("disabled", .4f, DsDimens.DisabledAlpha, 0f); assertEquals("pressed", .98f, DsDimens.PressScale, 0f)
        // --shadow-float: 0 12px 32px rgba(0,0,0,.45).
        dim("floating shadow, how far down", 12.dp, DsDimens.FloatShadowY); dim("floating shadow, blur", 32.dp, DsDimens.FloatShadowBlur)
        same("floating shadow", Color.Black.copy(alpha = .45f), DsColors.Shadow)
        dim("a keycap beside a menu item's description, down", 1.dp, DsDimens.MiKeycapDown); dim("a menu value's chevron", 12.dp, DsDimens.MiValueChevron); dim("a sheet row value's chevron", 14.dp, DsDimens.SheetValueChevron)
    }

    private fun type(name: String, s: TextStyle, size: Float, line: Float, weight: FontWeight, colour: Color, mono: Boolean = false) {
        assertEquals("$name size", size.sp, s.fontSize)
        assertEquals("$name line", line.sp, s.lineHeight)
        assertEquals("$name weight", weight, s.fontWeight)
        assertEquals("$name colour", colour, s.color)
        assertEquals("$name family", if (mono) DsType.Mono else DsType.Sans, s.fontFamily)
        // A CSS line box: as high as the line height on every line, the letters in its middle, no font padding.
        assertEquals("$name line box", LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None), s.lineHeightStyle)
        assertEquals("$name font padding", false, s.platformStyle?.paragraphStyle?.includeFontPadding)
        // Set by the font's own advances, unhinted, as a browser sets it.
        assertEquals("$name metrics", TextMotion.Animated, s.textMotion)
    }

    @Test
    fun typeIsTheTable() {
        type("Body", DsType.Body, 14f, 22.4f, FontWeight.Normal, DsColors.T1)
        type("Label", DsType.Label, 13f, 19.5f, FontWeight.Medium, DsColors.T1)
        type("LabelSm", DsType.LabelSm, 12f, 18f, FontWeight.Medium, DsColors.T1)
        type("Desc", DsType.Desc, 12.5f, 19.375f, FontWeight.Normal, DsColors.T2)
        type("Meta", DsType.Meta, 12f, 18f, FontWeight.Normal, DsColors.T3)
        type("MonoSmall", DsType.MonoSmall, 11f, 11f, FontWeight.Medium, DsColors.T3, mono = true)
        type("SheetRow", DsType.SheetRow, 15f, 24f, FontWeight.Normal, DsColors.T1)
        // Figures sets the family and tabular figures and nothing else: it takes the size and colour of the text it sits in.
        assertEquals(DsType.Mono, DsType.Figures.fontFamily)
        assertEquals("tnum", DsType.Figures.fontFeatureSettings)
        assertTrue(DsType.Figures.fontSize.value.isNaN() && DsType.Figures.color == Color.Unspecified)
        val over = DsType.Meta.merge(DsType.Figures)
        assertEquals(12.sp, over.fontSize); assertEquals(DsColors.T3, over.color); assertEquals(DsType.Mono, over.fontFamily)
        // What the components write with.
        type("Control", DsType.Control, 13f, 19.5f, FontWeight.Normal, DsColors.T1)
        type("Pill", DsType.Pill, 12f, 18f, FontWeight.Normal, DsColors.T2)
        type("MenuDesc", DsType.MenuDesc, 12f, 17.4f, FontWeight.Normal, DsColors.T2)
        type("CardTitle", DsType.CardTitle, 13f, 18.85f, FontWeight.Medium, DsColors.T1)
        type("Count", DsType.Count, 10f, 16f, FontWeight.Medium, DsColors.Bg0, mono = true)
        assertEquals("tnum", DsType.MonoSmall.fontFeatureSettings)
        assertNotEquals("Geist, not the phone's sans", FontFamily.Default, DsType.Sans)
        assertNotEquals("Geist Mono, not the phone's mono", FontFamily.Monospace, DsType.Mono)
    }

    @Test
    fun motion() {
        // cubic-bezier(.2, .7, .2, 1): the ends are fixed, and it is ahead of linear all the way.
        assertEquals(CubicBezierEasing(.2f, .7f, .2f, 1f), DsMotion.Ease)
        assertEquals(0f, DsMotion.Ease.transform(0f), 0.0001f)
        assertEquals(1f, DsMotion.Ease.transform(1f), 0.0001f)
        assertTrue(DsMotion.Ease.transform(.5f) > .5f)
        assertEquals(120, DsMotion.Fast)
        assertEquals(180, DsMotion.Enter)
        assertEquals(1600, DsMotion.LivePulse)
        assertEquals(.35f, DsMotion.LiveLow, 0f)
        assertEquals(900, DsMotion.Spin)
    }

    /** The live dot's pulse is the web's keyframes: 1, .35 at half, 1, and each half is eased forward (fast first), not the first half played backwards. */
    @Test
    fun theLiveDotEasesEachHalfForward() {
        val pulse = dsLivePulse().vectorize(Float.VectorConverter)
        fun at(ms: Int) = pulse.getValueFromNanos(ms * 1_000_000L, AnimationVector1D(1f), AnimationVector1D(1f), AnimationVector1D(0f)).value
        assertEquals(1f, at(0), 0.001f)
        assertEquals(.35f, at(800), 0.001f)
        assertEquals(1f, at(1600), 0.001f)
        // A quarter of the way into each half, how much of that half is done: the same both ways, and more than a quarter.
        val down = (1f - at(200)) / (1f - .35f)
        val up = (at(1000) - .35f) / (1f - .35f)
        assertEquals("the way back is eased as the way down is", down, up, 0.01f)
        assertEquals("and it is the system's easing", DsMotion.Ease.transform(.25f), down, 0.01f)
        assertTrue("fast first ($down)", down > .5f)
    }
}
