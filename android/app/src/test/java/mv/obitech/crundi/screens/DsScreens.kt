package mv.obitech.crundi.screens

import android.content.res.Configuration
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.FocusInteraction
import androidx.compose.foundation.interaction.Interaction
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.FlowRowScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.github.takahirom.roborazzi.captureRoboImage
import kotlin.math.roundToInt
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsOptionTiles
import mv.obitech.crundi.ui.ds.DsBarMeta
import mv.obitech.crundi.ui.ds.DsBarSep
import mv.obitech.crundi.ui.ds.DsBreadcrumb
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsCrumb
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsIssuesPill
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsListCardRow
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsMeterLine
import mv.obitech.crundi.ui.ds.DsPlanningDimens
import mv.obitech.crundi.ui.ds.DsScreenBar
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSelectField
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsStat
import mv.obitech.crundi.ui.ds.DsStatTiles
import mv.obitech.crundi.ui.ds.DsSubTone
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.ds.DsTree
import mv.obitech.crundi.ui.ds.DsTreeItem
import mv.obitech.crundi.ui.ds.DsUnread
import mv.obitech.crundi.ui.ds.dsFigures
import androidx.compose.ui.text.AnnotatedString
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCard
import mv.obitech.crundi.ui.ds.DsCardBody
import mv.obitech.crundi.ui.ds.DsCardMeta
import mv.obitech.crundi.ui.ds.DsCardTitle
import mv.obitech.crundi.ui.ds.DsComposerField
import mv.obitech.crundi.ui.ds.DsCountBadge
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeycap
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMenuPanel
import mv.obitech.crundi.ui.ds.DsMenuSeparator
import mv.obitech.crundi.ui.ds.DsMenuValue
import mv.obitech.crundi.ui.ds.DsPill
import mv.obitech.crundi.ui.ds.DsRow
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSelectPill
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.ds.DsSplitButton
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsSwitch
import mv.obitech.crundi.ui.ds.DsTab
import mv.obitech.crundi.ui.ds.DsTabs
import mv.obitech.crundi.ui.ds.DsTextField
import mv.obitech.crundi.ui.ds.dsFloatShadow
import mv.obitech.crundi.ui.icons.CrundiIcon
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The design system on the phone: every token and every shared component, in
 * each of its states, with its name under it, and once more at the phone's
 * largest font size. These are the Android half of
 * the web's style page (/dev/style on a dev Crundi), and are filed under ds/.
 *
 * States are shown the way a screen can cause them: `enabled`, the
 * component's own flags (busy, on, open, selected), and an interaction source
 * that is already pressed or focused. There is no hover on a phone.
 */
@OptIn(ExperimentalLayoutApi::class)
class DsScreens : ScreenshotTest() {

    /**
     * Draw `content` in the design system's theme on its page colour, and save
     * it. Inspection mode is on, as in every screenshot: the live dot and the
     * spinner stand still under it.
     */
    private fun shootDs(name: String, title: String, about: String, fill: Boolean = false, content: @Composable ColumnScope.() -> Unit) {
        require(Regex("^ds(-[a-z0-9]+)+$").matches(name)) { "Design system pictures are named ds-<what>: $name" }
        var page = 0
        var drawn = 0
        captureRoboImage(filePath = "build/outputs/screens/$name.png") {
            DsTheme {
                CompositionLocalProvider(LocalInspectionMode provides true) {
                    Box(Modifier.fillMaxSize().background(DsColors.Bg0).onSizeChanged { page = it.height }) {
                        Column(
                            // `fill` gives the content the page's own height (a sheet standing on the bottom edge). Otherwise
                            // the content is as tall as it needs, measured, and checked against the page below.
                            (if (fill) Modifier.fillMaxSize() else Modifier.fillMaxWidth().wrapContentHeight(Alignment.Top, unbounded = true))
                                .onSizeChanged { drawn = it.height }
                                .padding(DsDimens.S4),
                            verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
                        ) {
                            Column {
                                Text(title, style = DsType.Label)
                                Text(about, style = DsType.Meta)
                            }
                            content()
                        }
                    }
                }
            }
        }
        // A sample that does not fit the page would be cut off without a word: say so instead.
        assertTrue("$name is $drawn px tall and the page is $page: move some of it to a picture of its own", drawn in 1..page)
    }

    // ─── Colour ───

    @Test
    fun colors() = shootDs("ds-colors", "Colour", "DsColors, one for one with the web's tokens") {
        Group("Surfaces") {
            Swatch("Bg0", DsColors.Bg0); Swatch("Bg1", DsColors.Bg1); Swatch("Bg2", DsColors.Bg2); Swatch("Bg3", DsColors.Bg3)
        }
        Group("Hairlines (on Bg1), accent, scrim (over text)") {
            Swatch("Line", DsColors.Line, on = DsColors.Bg1, line = true); Swatch("Line2", DsColors.Line2, on = DsColors.Bg1, line = true)
            Swatch("Accent", DsColors.Accent); Swatch("Scrim", DsColors.Scrim, on = DsColors.Bg1, over = true)
        }
        Group("Text, and the fill of the split button's half whose menu is open") {
            Swatch("T1", DsColors.T1); Swatch("T2", DsColors.T2); Swatch("T3", DsColors.T3); Swatch("PrimaryHover", DsColors.PrimaryHover)
        }
        Group("Status, and its dim backgrounds (on Bg1)") {
            Swatch("Ok", DsColors.Ok); Swatch("Warn", DsColors.Warn); Swatch("Bad", DsColors.Bad)
            Swatch("OkDim", DsColors.OkDim, on = DsColors.Bg1); Swatch("WarnDim", DsColors.WarnDim, on = DsColors.Bg1); Swatch("BadDim", DsColors.BadDim, on = DsColors.Bg1)
        }
        Group("Brand: the mark only") {
            Swatch("Brand1", DsColors.Brand1); Swatch("Brand2", DsColors.Brand2); Swatch("BrandWarm", DsColors.BrandWarm)
        }
        Group("Cru: Cru's field only") {
            Swatch("CruListen", DsColors.CruListen); Swatch("CruThink", DsColors.CruThink); Swatch("CruSpeak", DsColors.CruSpeak)
        }
        Group("Contrast pairs: the text on its surface") {
            Contrast("T1 on Bg0", DsColors.T1, DsColors.Bg0); Contrast("T2 on Bg1", DsColors.T2, DsColors.Bg1); Contrast("Accent on Bg1", DsColors.Accent, DsColors.Bg1)
            Contrast("Warn on Bg2", DsColors.Warn, DsColors.Bg2); Contrast("T3 on Bg1", DsColors.T3, DsColors.Bg1)
        }
    }

    /** One colour: its patch, its name, its value as the picture really holds it. */
    @Composable
    private fun Swatch(name: String, colour: Color, on: Color? = null, line: Boolean = false, over: Boolean = false) {
        Column(Modifier.width(SwatchW), verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
            Box(
                Modifier.fillMaxWidth().height(DsDimens.HSm)
                    .background(on ?: colour, DsDimens.ShapePill)
                    .then(if (line) Modifier.border(DsDimens.Hairline, colour, DsDimens.ShapePill) else Modifier.border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapePill)),
                contentAlignment = Alignment.Center,
            ) {
                if (over) Text("Text", style = DsType.Label)
                if (line) Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(colour))
                else if (on != null) Box(Modifier.matchParentSize().background(colour, DsDimens.ShapePill))
            }
            Text(name, style = DsType.LabelSm, maxLines = 1)
            Text(hex(colour), style = DsType.MonoSmall, maxLines = 1)
        }
    }

    @Composable
    private fun Contrast(name: String, text: Color, surface: Color) {
        Cell(name) {
            Box(Modifier.background(surface, DsDimens.ShapePill).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapePill).padding(horizontal = DsDimens.S2, vertical = DsDimens.S1)) {
                Text("Reads well", style = DsType.Label.copy(color = text))
            }
        }
    }

    // ─── Type ───

    @Test
    fun type() = shootDs("ds-type", "Type", "DsType: Geist and Geist Mono, bundled with the app") {
        Group("Roles") {
            Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                // The sample lines are /dev/style's (src/style-page.js, TYPE_ROLES), word for word, so the two read side by side.
                Specimen("Body", DsType.Body, "A chat's title lives with its session, and comes back after a restart.")
                Specimen("Label", DsType.Label, "Crundi wrap, wake")
                Specimen("LabelSm", DsType.LabelSm, "Add a trigger")
                Specimen("Desc", DsType.Desc, "Edits and deletes project files without asking")
                Specimen("Meta", DsType.Meta, "started 20d ago")
                Specimen("MonoSmall", DsType.MonoSmall, "Today")
                // On the web's page the figures line takes the page's body (14, --t1): over Body here.
                Specimen("Figures over Body", DsType.Body.merge(DsType.Figures), "src/sessions/titles.js 0:42 123.9k")
                Specimen("SheetRow", DsType.SheetRow, "Pin to the workbench")
            }
        }
        Group("What the components write with") {
            Specimen("Control", DsType.Control, "A tab, a row's name")
            Specimen("Pill", DsType.Pill, "A pill's label")
            Specimen("MenuDesc", DsType.MenuDesc, "A menu item's description")
            Specimen("CardTitle", DsType.CardTitle, "A card's title")
        }
    }

    @Test
    fun typeWeights() = shootDs("ds-type-weights", "Type: weights, figures, the bundled fonts", "DsType.Sans and DsType.Mono") {
        Group("Weights") {
            // The web's two samples: "Steady, exact" in Geist, "node --test" in Geist Mono.
            Weight("Geist 400", DsType.Sans, FontWeight.Normal, SansSample); Weight("Geist 500", DsType.Sans, FontWeight.Medium, SansSample); Weight("Geist 600", DsType.Sans, FontWeight.SemiBold, SansSample)
            Weight("Geist Mono 400", DsType.Mono, FontWeight.Normal, MonoSample); Weight("Geist Mono 500", DsType.Mono, FontWeight.Medium, MonoSample)
        }
        Group("Tabular figures: the columns line up") {
            Column {
                // The web's two lines; between the columns a space, a no-break space and a space, as there.
                // Set as the web's .dsp-figs: Geist Mono 13 / 1.6 (20.8) in --t2.
                val figs = DsType.Body.merge(DsType.Figures).copy(fontSize = 13.sp, lineHeight = 20.8.sp, color = DsColors.T2)
                Text("1,111.10 \u00A0 0:42 \u00A0 272.2k", style = figs)
                Text("8,888.80 \u00A0 9:08 \u00A0 123.9k", style = figs)
            }
        }
        // The one place on these sheets that draws the phone's own fonts, on purpose: beside them, the bundled ones are seen to be different.
        Group("Bundled, not the phone's own: Geist beside the system's sans and mono") {
            Weight("Geist", DsType.Sans, FontWeight.Normal, "Rag 0123 il1 Qty"); Weight("System sans", FontFamily.Default, FontWeight.Normal, "Rag 0123 il1 Qty")
            Weight("Geist Mono", DsType.Mono, FontWeight.Normal, "Rag 0123 il1"); Weight("System mono", FontFamily.Monospace, FontWeight.Normal, "Rag 0123 il1")
        }
        Group("The captions on these sheets are DsType.MonoSmall: Geist Mono 500 at 11") {
            Cell("as every caption") { Text("rest pressed focus 0123", style = DsType.MonoSmall) }
            Cell("the system's mono, same size") { Text("rest pressed focus 0123", style = DsType.MonoSmall.copy(fontFamily = FontFamily.Monospace)) }
        }
    }

    @Composable
    private fun Specimen(name: String, style: TextStyle, sample: String) {
        Column {
            // No one-line limit: the body's sample is longer than the page is wide and wraps, as on the web's page at this width.
            Text(sample, style = style)
            Text("$name  ${describe(style)}", style = DsType.MonoSmall, maxLines = 1)
        }
    }

    @Composable
    private fun Weight(name: String, family: FontFamily, weight: FontWeight, sample: String) {
        // Set as the web's .dsp-weights: 20 / 1.4 (28) in --t1. Over Body, so the line is a box of its line height and the type is as wide as the font's own advances.
        Cell(name) { Text(sample, style = DsType.Body.copy(fontFamily = family, fontWeight = weight, fontSize = 20.sp, lineHeight = 28.sp), maxLines = 1) }
    }

    // ─── Buttons ───
    //
    // The samples below are the web's /dev/style samples, word for word (src/style-page.js), so the two
    // pages can be laid side by side: the same buttons, pills, tabs, placeholders, menus and sheet rows.

    /** One kind of button in each state: rest, pressed, focus, disabled, and busy with what it is doing. */
    @Composable
    private fun ButtonStates(name: String, text: String, busyText: String, variant: DsButtonVariant = DsButtonVariant.Default, small: Boolean = false, icon: String? = null) {
        Group(name) {
            Cell("rest") { DsButton(text, {}, variant = variant, small = small, icon = icon) }
            Cell("pressed") { DsButton(text, {}, variant = variant, small = small, icon = icon, interactionSource = held(Press)) }
            Cell("focus") { DsButton(text, {}, variant = variant, small = small, icon = icon, interactionSource = held(Focus)) }
            Cell("disabled") { DsButton(text, {}, variant = variant, small = small, icon = icon, enabled = false) }
            Cell("busy") { DsButton(busyText, {}, variant = variant, small = small, busy = true) }
        }
    }

    @Test
    fun buttons() = shootDs("ds-buttons", "Button", "DsButton: 32 high. Pressed keeps its fill and shrinks to 98%, which a still picture cannot show") {
        ButtonStates("Default", "Resume", "Resuming…", icon = "play")
        ButtonStates("Primary", "Compact and resume", "Compacting…", DsButtonVariant.Primary)
        ButtonStates("Ghost", "New session", "Starting…", DsButtonVariant.Ghost)
        ButtonStates("Danger", "Delete the run", "Deleting…", DsButtonVariant.Danger, icon = "trash")
    }

    @Test
    fun buttonsSmall() = shootDs("ds-buttons-small", "Small button", "DsButton with small: 28 high") {
        ButtonStates("Small", "Add a trigger", "Adding…", small = true, icon = "plus")
        ButtonStates("Small primary", "Add task", "Adding…", DsButtonVariant.Primary, small = true, icon = "plus")
        ButtonStates("Small ghost", "Peek", "Opening…", DsButtonVariant.Ghost, small = true, icon = "eye")
        ButtonStates("Small danger", "Delete", "Deleting…", DsButtonVariant.Danger, small = true, icon = "trash")
    }

    // ─── Pills, tabs ───

    @Test
    fun pillsTabs() = shootDs("ds-pills-tabs", "Pill, tab", "DsPill, DsSelectPill, DsTabs and DsTab") {
        Group("Pill (static: it does nothing when touched)") {
            Cell("text") { DsPill("Server") }
            Cell("mono") { DsPill("12.4k", mono = true) }
            Cell("long") { DsPill("Closed while idle") }
        }
        Group("Select pill") {
            Cell("rest") { DsSelectPill("Manual", {}, icon = "shield") }
            Cell("pressed") { DsSelectPill("Manual", {}, icon = "shield", interactionSource = held(Press)) }
            Cell("focus") { DsSelectPill("Manual", {}, icon = "shield", interactionSource = held(Focus)) }
            Cell("open") { DsSelectPill("Manual", {}, icon = "shield", open = true) }
            Cell("disabled") { DsSelectPill("Manual", {}, icon = "shield", enabled = false) }
        }
        Group("Select pill, no icon") {
            Cell("rest") { DsSelectPill("Opus 5.5", {}) }
            Cell("pressed") { DsSelectPill("Opus 5.5", {}, interactionSource = held(Press)) }
            Cell("focus") { DsSelectPill("Opus 5.5", {}, interactionSource = held(Focus)) }
            Cell("open") { DsSelectPill("Opus 5.5", {}, open = true) }
            Cell("disabled") { DsSelectPill("Opus 5.5", {}, enabled = false) }
        }
        Group("Tab, words only. Pressed takes the fill and keeps its colours") {
            Cell("rest") { DsTab("Kanban", false, {}) }
            Cell("on") { DsTab("Kanban", true, {}) }
            Cell("focus") { DsTab("Kanban", false, {}, interactionSource = held(Focus)) }
            Cell("pressed") { DsTab("Kanban", false, {}, interactionSource = held(Press)) }
            Cell("disabled") { DsTab("Kanban", false, {}, enabled = false) }
        }
        Group("Tab with an icon") {
            Cell("rest") { DsTab("Kanban", false, {}, icon = "kanban") }
            Cell("on") { DsTab("Kanban", true, {}, icon = "kanban") }
            Cell("focus") { DsTab("Kanban", false, {}, icon = "kanban", interactionSource = held(Focus)) }
            Cell("pressed") { DsTab("Kanban", false, {}, icon = "kanban", interactionSource = held(Press)) }
            Cell("disabled") { DsTab("Kanban", false, {}, icon = "kanban", enabled = false) }
        }
        Group("Tabs: the first is the current one") {
            Cell("a row of tabs") {
                DsTabs {
                    DsTab("Workbench", true, {}, icon = "terminal")
                    DsTab("Git", false, {}, icon = "git-branch")
                    DsTab("Files", false, {}, icon = "folder")
                    DsTab("Kanban", false, {}, icon = "kanban")
                }
            }
        }
    }

    // ─── Segmented control ───

    /** A segmented control in each state. `touched` is the item that is in focus or pressed. */
    @Composable
    private fun SegmentedStates(name: String, options: List<String>, on: Int, focus: Int, press: Int) {
        Group(name) {
            Cell("rest") { DsSegmented(options, on, {}) }
            Cell("focus") { val s = held(Focus); DsSegmented(options, on, {}, itemSource = { if (it == focus) s else null }) }
            Cell("pressed") { val s = held(Press); DsSegmented(options, on, {}, itemSource = { if (it == press) s else null }) }
            Cell("disabled") { DsSegmented(options, on, {}, enabled = false) }
        }
    }

    @Test
    fun segmented() = shootDs("ds-segmented", "Segmented control", "DsSegmented: two to four choices. A pressed item takes the fill and keeps its text's colour") {
        SegmentedStates("Two: List in focus, then pressed", listOf("Board", "List"), on = 0, focus = 1, press = 1)
        SegmentedStates("Three: Week, the one that is on, in focus; Day pressed", listOf("Day", "Week", "Month"), on = 1, focus = 1, press = 0)
        SegmentedStates("Four: Open in focus, then pressed", listOf("All", "Open", "Done", "Mine"), on = 3, focus = 1, press = 1)
    }

    // ─── Spacing, heights, radii, elevation, icons, motion ───

    @Test
    fun spacingRadii() = shootDs("ds-spacing-radii", "Spacing, radii, elevation, icons, motion", "DsDimens and DsMotion") {
        Group("Spacing") {
            for ((n, v) in listOf("S05" to DsDimens.S05, "S1" to DsDimens.S1, "S2" to DsDimens.S2, "S3" to DsDimens.S3, "S4" to DsDimens.S4, "S5" to DsDimens.S5, "S6" to DsDimens.S6, "S8" to DsDimens.S8)) {
                Cell("$n ${dp(v)}") { Box(Modifier.size(v, DsDimens.S3).background(DsColors.T2)) }
            }
        }
        Group("Control heights, and the smallest touch target") {
            for ((n, v) in listOf("HPill" to DsDimens.HPill, "HSm" to DsDimens.HSm, "HCtl" to DsDimens.HCtl, "HField" to DsDimens.HField, "Touch" to DsDimens.Touch, "HRow" to DsDimens.HRow)) {
                Cell("$n ${dp(v)}") { Box(Modifier.size(DsDimens.S6, v).background(DsColors.Bg3, DsDimens.ShapeKbd).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeKbd)) }
            }
        }
        Group("Radii") {
            Radius("RKbd ${dp(DsDimens.RKbd)}", DsDimens.ShapeKbd); Radius("RPill ${dp(DsDimens.RPill)}", DsDimens.ShapePill); Radius("RCtl ${dp(DsDimens.RCtl)}", DsDimens.ShapeCtl)
            Radius("RCard ${dp(DsDimens.RCard)}", DsDimens.ShapeCard); Radius("RPanel ${dp(DsDimens.RPanel)}", RoundedCornerShape(DsDimens.RPanel)); Radius("RSheet ${dp(DsDimens.RSheet)}, top", DsDimens.ShapeSheet)
        }
        Group("Elevation: surfaces with hairlines; the one floating shadow; the scrim") {
            Layer("Bg0, Line", DsColors.Bg0, DsColors.Line); Layer("Bg1, Line", DsColors.Bg1, DsColors.Line); Layer("Bg2, Line", DsColors.Bg2, DsColors.Line); Layer("Bg3, Line2", DsColors.Bg3, DsColors.Line2)
            Cell("floating") {
                Box(Modifier.padding(horizontal = DsDimens.S6, vertical = DsDimens.S5).dsFloatShadow(DsDimens.RCard).size(LayerW, DsDimens.HRow).background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard))
            }
            Cell("scrim") {
                Box(Modifier.size(LayerW, DsDimens.HRow).background(DsColors.Bg1, DsDimens.ShapeCtl), contentAlignment = Alignment.Center) {
                    Text("Behind", style = DsType.Label)
                    Box(Modifier.matchParentSize().background(DsColors.Scrim, DsDimens.ShapeCtl))
                }
            }
        }
        Group("Icons: the one set at stroke ${DsDimens.IconStroke}") {
            for ((n, v) in listOf("IconRow" to DsDimens.IconRow, "IconBtn" to DsDimens.IconBtn, "TabIcon" to DsDimens.TabIcon, "Icon" to DsDimens.Icon, "IconSheet" to DsDimens.IconSheet)) {
                Cell("$n ${dp(v)}") { DsIcon("folder", size = v); Box(Modifier.width(DsDimens.S1)); DsIcon("settings", size = v); Box(Modifier.width(DsDimens.S1)); DsIcon("message-square", size = v) }
            }
        }
        Group("The same icons at 24: the design system's stroke, and today's") {
            Cell("DsIcon, 1.5") { DsIcon("folder", size = DsDimens.S6); Box(Modifier.width(DsDimens.S2)); DsIcon("settings", size = DsDimens.S6); Box(Modifier.width(DsDimens.S2)); DsIcon("git-branch", size = DsDimens.S6) }
            Cell("CrundiIcon, 2") { CrundiIcon("folder", size = DsDimens.S6, tint = DsColors.T1); Box(Modifier.width(DsDimens.S2)); CrundiIcon("settings", size = DsDimens.S6, tint = DsColors.T1); Box(Modifier.width(DsDimens.S2)); CrundiIcon("git-branch", size = DsDimens.S6, tint = DsColors.T1) }
        }
    }

    @Test
    fun motion() = shootDs("ds-motion", "Motion", "DsMotion: one easing, two lengths, two loops") {
        Group("Motion") {
            Column {
                Text("Ease  cubic-bezier(.2, .7, .2, 1)", style = DsType.Meta.merge(DsType.Figures))
                Text("Fast  ${DsMotion.Fast} ms: pressed, selected, a switch's knob", style = DsType.Meta.merge(DsType.Figures))
                Text("Enter  ${DsMotion.Enter} ms: a menu or a sheet arriving", style = DsType.Meta.merge(DsType.Figures))
                Text("Loops: live dot ${DsMotion.LivePulse} ms, spinner ${DsMotion.Spin} ms. Still under reduced motion, and here.", style = DsType.Meta.merge(DsType.Figures))
            }
        }
    }

    @Composable
    private fun Radius(name: String, shape: Shape) {
        Cell(name) { Box(Modifier.size(DsDimens.HRow, DsDimens.HField).background(DsColors.Bg2, shape).border(DsDimens.Hairline, DsColors.Line2, shape)) }
    }

    @Composable
    private fun Layer(name: String, fill: Color, line: Color) {
        Cell(name) { Box(Modifier.size(LayerW, DsDimens.HRow).background(fill, DsDimens.ShapeCtl).border(DsDimens.Hairline, line, DsDimens.ShapeCtl)) }
    }

    // ─── Icon buttons and the split button ───

    @Test
    fun iconButtons() = shootDs("ds-icon-buttons", "Icon button, split button", "DsIconButton (28, 24 in rows, with a count) and DsSplitButton, with its plain half") {
        Group("Icon button. Pressed takes the fill; the icon keeps its colour") {
            Cell("rest") { DsIconButton("pin", "Pin", {}) }
            Cell("pressed") { DsIconButton("pin", "Pin", {}, interactionSource = held(Press)) }
            Cell("focus") { DsIconButton("pin", "Pin", {}, interactionSource = held(Focus)) }
            Cell("on") { DsIconButton("pin", "Pinned", {}, on = true) }
            Cell("open") { DsIconButton("more", "More", {}, open = true) }
            Cell("disabled") { DsIconButton("pin", "Pin", {}, enabled = false) }
        }
        Group("Icon button in a row (24)") {
            Cell("rest") { DsIconButton("x", "Remove", {}, row = true) }
            Cell("pressed") { DsIconButton("x", "Remove", {}, row = true, interactionSource = held(Press)) }
            Cell("focus") { DsIconButton("x", "Remove", {}, row = true, interactionSource = held(Focus)) }
            Cell("on") { DsIconButton("x", "Remove", {}, row = true, on = true) }
            Cell("open") { DsIconButton("x", "Remove", {}, row = true, open = true) }
            Cell("disabled") { DsIconButton("x", "Remove", {}, row = true, enabled = false) }
        }
        Group("Icon button with a count") {
            Cell("rest") { DsIconButton("key", "Secrets, 2", {}, count = 2) }
            Cell("pressed") { DsIconButton("key", "Secrets, 2", {}, count = 2, interactionSource = held(Press)) }
            Cell("focus") { DsIconButton("key", "Secrets, 2", {}, count = 2, interactionSource = held(Focus)) }
            Cell("on") { DsIconButton("key", "Secrets, 2", {}, count = 2, on = true) }
            Cell("open") { DsIconButton("key", "Secrets, 2", {}, count = 2, open = true) }
            Cell("disabled") { DsIconButton("key", "Secrets, 2", {}, count = 2, enabled = false) }
            Cell("two figures") { DsIconButton("key", "Secrets, 12", {}, count = 12) }
        }
        Group("Split button: each half on its own. Pressed keeps the fill and shrinks to 98%") {
            Cell("rest") { DsSplitButton("arrow-up", "Send", {}, "Send later", {}) }
            Cell("main pressed") { DsSplitButton("arrow-up", "Send", {}, "Send later", {}, interactionSource = held(Press)) }
            Cell("more pressed") { DsSplitButton("arrow-up", "Send", {}, "Send later", {}, moreInteractionSource = held(Press)) }
            Cell("main in focus") { DsSplitButton("arrow-up", "Send", {}, "Send later", {}, interactionSource = held(Focus)) }
            Cell("more in focus") { DsSplitButton("arrow-up", "Send", {}, "Send later", {}, moreInteractionSource = held(Focus)) }
            Cell("open") { DsSplitButton("arrow-up", "Send", {}, "Send later", {}, open = true) }
        }
        Group("Split button: disabled") {
            Cell("the whole") { DsSplitButton("arrow-up", "Send", {}, "Send later", {}, enabled = false) }
            Cell("main only") { DsSplitButton("arrow-up", "Send", {}, "Send later", {}, mainEnabled = false) }
            Cell("more only") { DsSplitButton("arrow-up", "Send", {}, "Send later", {}, moreEnabled = false) }
        }
        Group("The plain half: Send by itself, where there is nothing to choose") {
            Cell("rest") { DsSplitButton("arrow-up", "Send", {}) }
            Cell("pressed") { DsSplitButton("arrow-up", "Send", {}, interactionSource = held(Press)) }
            Cell("focus") { DsSplitButton("arrow-up", "Send", {}, interactionSource = held(Focus)) }
            Cell("disabled") { DsSplitButton("arrow-up", "Send", {}, enabled = false) }
        }
    }

    // ─── Fields ───

    @Test
    fun fields() = shootDs("ds-fields", "Text field", "DsTextField: 40 high. The placeholder says what happens") {
        Group("Plain") {
            Half("rest") { DsTextField("", {}, placeholder = "Search cards by title") }
            Half("filled") { DsTextField("restart", {}) }
            Half("focus") { DsTextField("restart", {}, interactionSource = held(Focus)) }
            Half("not valid") { DsTextField("two words", {}, isError = true) }
            Half("disabled") { DsTextField("", {}, placeholder = "Search cards by title", enabled = false) }
        }
        Group("With an icon") {
            Half("rest") { DsTextField("", {}, placeholder = "Name the secret", leadingIcon = "key") }
            Half("filled") { DsTextField("GITHUB_TOKEN", {}, leadingIcon = "key") }
            Half("focus") { DsTextField("GITHUB_TOKEN", {}, leadingIcon = "key", interactionSource = held(Focus)) }
            Half("not valid") { DsTextField("github token", {}, leadingIcon = "key", isError = true) }
            Half("disabled") { DsTextField("", {}, placeholder = "Name the secret", leadingIcon = "key", enabled = false) }
        }
        Group("With a tool at its end: clear what was typed") {
            Half("rest") { DsTextField("", {}, placeholder = "Search cards by title") { DsIconButton("x", "Clear", {}, row = true) } }
            Half("filled") { DsTextField("restart", {}) { DsIconButton("x", "Clear", {}, row = true) } }
            Half("focus") { DsTextField("restart", {}, interactionSource = held(Focus)) { DsIconButton("x", "Clear", {}, row = true) } }
            Half("not valid") { DsTextField("two words", {}, isError = true) { DsIconButton("x", "Clear", {}, row = true) } }
            // The field disables its tool: the tool is not told.
            Half("disabled") { DsTextField("", {}, placeholder = "Search cards by title", enabled = false) { DsIconButton("x", "Clear", {}, row = true) } }
        }
        Group("With a keycap at its end: the shortcut that brings focus here") {
            Half("rest") { DsTextField("", {}, placeholder = "Jump to", leadingIcon = "search", trailing = { DsKeycap("Ctrl K") }) }
            Half("focus") { DsTextField("", {}, placeholder = "Jump to", leadingIcon = "search", interactionSource = held(Focus), trailing = { DsKeycap("Ctrl K") }) }
        }
    }

    @Test
    fun composer() = shootDs("ds-composer", "Composer field", "DsComposerField: grows from 36 with what is typed, up to 40% of the screen") {
        Group("Chat") {
            Wide("rest") { DsComposerField("", {}, Modifier.fillMaxWidth(), placeholder = "Message Claude") { ComposerBar() } }
            Wide("focus") { DsComposerField("", {}, Modifier.fillMaxWidth(), placeholder = "Message Claude", interactionSource = held(Focus)) { ComposerBar() } }
            Wide("disabled: the whole box at 40% once, its tools with it") { DsComposerField("", {}, Modifier.fillMaxWidth(), placeholder = "Message Claude", enabled = false) { ComposerBar() } }
            Wide("with text, in focus: it grows with what is typed") {
                DsComposerField("Move the font route above the vendor route, and add a test that the licence is not served.\nThen run the checks.", {}, Modifier.fillMaxWidth(), interactionSource = held(Focus)) { ComposerBar() }
            }
        }
    }

    @Composable
    private fun RowScope.ComposerBar() {
        DsIconButton("paperclip", "Attach", {})
        DsSelectPill("Manual", {}, icon = "shield")
        DsSelectPill("Opus 5.5", {})
        Box(Modifier.weight(1f))
        DsIconButton("mic", "Voice input", {})
        DsSplitButton("arrow-up", "Send", {}, "Send later", {})
    }

    // ─── Keycaps, switch ───

    @Test
    fun keycapsSwitch() = shootDs("ds-keycaps-switch", "Keycap, switch", "DsKeycap and DsSwitch") {
        Group("Keycap: a key's name") {
            Cell("a chord") { DsKeycap("Ctrl K") }
            Cell("one key") { DsKeycap("1") }
        }
        Group("Keycap as a button") {
            Cell("rest") { DsKeycap("Enter", onClick = {}) }
            Cell("pressed") { DsKeycap("Enter", onClick = {}, interactionSource = held(Press)) }
            Cell("focus") { DsKeycap("Enter", onClick = {}, interactionSource = held(Focus)) }
            Cell("disabled") { DsKeycap("Enter", onClick = {}, enabled = false) }
        }
        Group("Keycaps in their place") {
            Cell("keys of a terminal") { DsKeycap("Esc", onClick = {}); Box(Modifier.width(DsDimens.S2)); DsKeycap("Tab", onClick = {}); Box(Modifier.width(DsDimens.S2)); DsKeycap("Ctrl C", onClick = {}) }
            Cell("in a sentence") { Text("Say ", style = DsType.Meta); DsKeycap("Hey Cru"); Text(" or hold the mic to talk", style = DsType.Meta) }
            Cell("after words") { Text("Enter sends", style = DsType.Meta); Box(Modifier.width(DsDimens.S2)); DsKeycap("Enter", onClick = {}) }
        }
        for ((name, surface) in listOf("Switch, on Bg1" to DsColors.Bg1, "Switch, on Bg2" to DsColors.Bg2)) {
            Group(name) {
                for ((label, on, focus, able) in listOf(
                    Sw("off", false, false, true), Sw("on", true, false, true), Sw("focus, off", false, true, true),
                    Sw("focus, on", true, true, true), Sw("disabled, off", false, false, false), Sw("disabled, on", true, false, false),
                )) {
                    Cell(label) {
                        Box(Modifier.background(surface, DsDimens.ShapeCtl).padding(DsDimens.S2)) {
                            DsSwitch(on, {}, "Pin to the workbench", enabled = able, interactionSource = if (focus) held(Focus) else null)
                        }
                    }
                }
            }
        }
        Group("Switch, on Bg3") {
            Cell("off") { Box(Modifier.background(DsColors.Bg3, DsDimens.ShapeCtl).padding(DsDimens.S2)) { DsSwitch(false, {}, "Pin to the workbench") } }
            Cell("on") { Box(Modifier.background(DsColors.Bg3, DsDimens.ShapeCtl).padding(DsDimens.S2)) { DsSwitch(true, {}, "Pin to the workbench") } }
        }
    }

    private data class Sw(val label: String, val on: Boolean, val focus: Boolean, val able: Boolean)

    // ─── Menu ───

    /** The six permission modes: Claude Code's five in its order and words, and Don't ask, which today's app has. Bypass checks is set apart. */
    @Composable
    private fun PermissionItems() {
        DsMenuItem("Manual", {}, description = "Asks before edits and most commands", selected = true, keycap = "1")
        DsMenuItem("Accept edits", {}, description = "Edits and deletes project files without asking", selected = false, keycap = "2")
        DsMenuItem("Plan", {}, description = "Explores and presents a plan before editing", selected = false, keycap = "3")
        DsMenuItem("Auto", {}, description = "Runs what it judges lower-risk, blocks the rest, rarely asks", selected = false, keycap = "4")
        DsMenuItem("Don't ask", {}, description = "Never asks. Anything not already allowed is refused.", selected = false, keycap = "5")
        DsMenuSeparator()
        DsMenuItem("Bypass checks", {}, description = "Claude never pauses, even for unsafe actions", selected = false, keycap = "6")
    }

    @Test
    fun menu() = shootDs("ds-menu", "Menu", "DsMenuPanel as DsMenu floats it, with DsMenuItem and DsMenuSeparator: permission mode, Send later") {
        Group("Permission mode: a choice of one, with a title and what it is for") {
            Box(Modifier.padding(bottom = DsDimens.S2).heightIn(max = MenuMaxH)) {
                DsMenuPanel(title = "Permission mode", description = "What Claude may do without asking") { PermissionItems() }
            }
        }
        Group("Send later: none of its items can be ticked, so none has the tick's space") {
            Box(Modifier.padding(bottom = DsDimens.S2).heightIn(max = MenuMaxH)) {
                DsMenuPanel(title = "Send later", description = "The message waits above the field until then") {
                    DsMenuItem("In 1 hour", {}, tick = false) { DsMenuValue("16:42", mono = true) }
                    DsMenuItem("Tonight", {}, tick = false) { DsMenuValue("22:00", mono = true) }
                    DsMenuItem("Tomorrow morning", {}, tick = false) { DsMenuValue("09:00", mono = true) }
                    DsMenuSeparator()
                    DsMenuItem("Pick a date and time", {}, tick = false)
                }
            }
        }
    }

    @Test
    fun menuModel() = shootDs("ds-menu-model", "Menu: the model menu", "A value with a chevron, an item that ends in a switch, and the closing note") {
        Group("Model: the plan's models, then Effort with its level, then Ultracode with a switch, then what a change costs") {
            Box(Modifier.padding(bottom = DsDimens.S2).heightIn(max = MenuMaxH)) {
                DsMenuPanel(title = "Model", note = buildAnnotatedString { append("Changing the model re-reads the whole conversation once ("); withStyle(DsType.Figures.toSpanStyle()) { append("272.2k") }; append(" tokens)") }) {
                    DsMenuItem("Opus 5.5", {}, description = "For complex work and everyday tasks", selected = true)
                    DsMenuItem("Fable 5.2", {}, description = "For your toughest challenges", selected = false)
                    DsMenuItem("Sonnet 5.5", {}, description = "Most efficient for simpler tasks", selected = false)
                    DsMenuItem("Haiku 5.5", {}, description = "Fastest for quick answers", selected = false)
                    DsMenuSeparator()
                    DsMenuItem("Effort", {}) { DsMenuValue("High", chevron = true) }
                    DsMenuItem("Ultracode", {}, description = "For big tasks. Not available on older models.", checked = false)
                    DsMenuSeparator()
                }
            }
        }
        Group("With a tick") {
            Half("selected") { DsMenuItem("Opus 5.5", {}, description = "For complex work and everyday tasks", selected = true) }
        }
    }

    @Test
    fun menuItems() = shootDs("ds-menu-items", "Menu item", "DsMenuItem in each state: at least 44 high, an item of one line in the middle of that") {
        Group("With a keycap") {
            Half("rest") { DsMenuItem("Accept edits", {}, description = "Edits and deletes project files without asking", selected = false, keycap = "2") }
            Half("focus") { DsMenuItem("Accept edits", {}, description = "Edits and deletes project files without asking", selected = false, interactionSource = held(Focus), keycap = "2") }
            Half("pressed") { DsMenuItem("Accept edits", {}, description = "Edits and deletes project files without asking", selected = false, interactionSource = held(Press), keycap = "2") }
            Half("selected") { DsMenuItem("Accept edits", {}, description = "Edits and deletes project files without asking", selected = true, keycap = "2") }
            Half("unavailable") { DsMenuItem("Bypass checks", {}, description = "This server cannot switch to it in a running chat", selected = false, unavailable = true, keycap = "6") }
            Half("unavailable, focus") { DsMenuItem("Bypass checks", {}, description = "This server cannot switch to it in a running chat", selected = false, unavailable = true, interactionSource = held(Focus), keycap = "6") }
        }
        Group("With a value: one line, 44 high") {
            Half("rest") { DsMenuItem("Tonight", {}, tick = false) { DsMenuValue("22:00", mono = true) } }
            Half("focus") { DsMenuItem("Tonight", {}, tick = false, interactionSource = held(Focus)) { DsMenuValue("22:00", mono = true) } }
            Half("pressed") { DsMenuItem("Tonight", {}, tick = false, interactionSource = held(Press)) { DsMenuValue("22:00", mono = true) } }
            Half("unavailable") { DsMenuItem("Tonight", {}, description = "It is past 22:00", tick = false, unavailable = true) { DsMenuValue("22:00", mono = true) } }
        }
        Group("With a value that opens a further choice") {
            Half("rest") { DsMenuItem("Effort", {}) { DsMenuValue("High", chevron = true) } }
        }
    }

    @Test
    fun menuItemsDanger() = shootDs("ds-menu-items-danger", "Menu item: destructive and armed", "DsMenuItem with danger (--bad) and armed (--bad on --bad-dim, waiting for its second press)") {
        Group("Destructive, and armed (waiting for the second press)") {
            Half("destructive") { DsMenuItem("Close chat", {}, tick = false, danger = true) }
            Half("destructive, pressed") { DsMenuItem("Close chat", {}, tick = false, danger = true, interactionSource = held(Press)) }
            Half("armed") { DsMenuItem("Click again to close the chat", {}, tick = false, armed = true) }
            Half("armed, focus") { DsMenuItem("Click again to close the chat", {}, tick = false, armed = true, interactionSource = held(Focus)) }
        }
    }

    @Test
    fun menuSwitch() = shootDs("ds-menu-switch", "Menu item that ends in a switch", "DsMenuItem with checked: the item is the switch. No tick, no selected fill") {
        Group("With a switch, off") {
            Half("rest") { DsMenuItem("Ultracode", {}, description = "For big tasks", checked = false) }
            Half("focus") { DsMenuItem("Ultracode", {}, description = "For big tasks", checked = false, interactionSource = held(Focus)) }
            Half("pressed") { DsMenuItem("Ultracode", {}, description = "For big tasks", checked = false, interactionSource = held(Press)) }
            Half("unavailable") { DsMenuItem("Ultracode", {}, description = "Not available on older models", checked = false, unavailable = true) }
        }
        Group("With a switch, on") {
            Half("rest") { DsMenuItem("Ultracode", {}, description = "For big tasks", checked = true) }
            Half("focus") { DsMenuItem("Ultracode", {}, description = "For big tasks", checked = true, interactionSource = held(Focus)) }
            Half("pressed") { DsMenuItem("Ultracode", {}, description = "For big tasks", checked = true, interactionSource = held(Press)) }
        }
    }

    // ─── Bottom sheet ───

    @Test
    fun sheet() = shootDs("ds-sheet", "Bottom sheet", "DsSheetSurface as DsBottomSheet floats it over its scrim, with DsSheetRow", fill = true) {
        Box(
            Modifier.fillMaxWidth().weight(1f).clip(DsDimens.ShapeCard).background(DsColors.Bg1).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCard),
        ) {
            // What the sheet opened over, behind the scrim.
            Column(Modifier.padding(DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                Text("The panel behind the sheet. Its tools live in this sheet on a phone: every control on desktop has a home here.", style = DsType.Meta)
            }
            Box(Modifier.matchParentSize().background(DsColors.Scrim))
            DsSheetSurface(Modifier.align(Alignment.BottomCenter), title = "Crundi wrap, wake") {
                DsSheetRow("key", "Secrets for this chat", {}, value = "2", mono = true, chevron = true)
                DsSheetRow("pin", "Pin to the workbench", {}, checked = true)
                DsSheetRow("maximize", "Full screen", {})
                DsSheetRow("clock", "Scheduled messages", {}, value = "1", mono = true, chevron = true)
                DsSheetRow("x", "Close panel", {}, danger = true)
            }
        }
    }

    /** A sheet row in each state, on the sheet's own surface. */
    @Composable
    private fun SheetRowStates(name: String, row: @Composable (enabled: Boolean, source: MutableInteractionSource?) -> Unit) {
        Group(name) {
            Half("rest") { OnSheet { row(true, null) } }
            Half("pressed") { OnSheet { row(true, held(Press)) } }
            Half("focus") { OnSheet { row(true, held(Focus)) } }
            Half("disabled") { OnSheet { row(false, null) } }
        }
    }

    @Composable
    private fun OnSheet(content: @Composable () -> Unit) {
        Box(Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeSheetRow)) { content() }
    }

    @Test
    fun sheetRows() = shootDs("ds-sheet-rows", "Sheet row", "DsSheetRow in each state: 48 high. A value's chevron is 14, 4 after it") {
        SheetRowStates("Row") { able, src -> DsSheetRow("maximize", "Full screen", {}, enabled = able, interactionSource = src) }
        SheetRowStates("With a value") { able, src -> DsSheetRow("clock", "Scheduled", {}, value = "1", mono = true, chevron = true, enabled = able, interactionSource = src) }
        SheetRowStates("Destructive") { able, src -> DsSheetRow("x", "Close panel", {}, danger = true, enabled = able, interactionSource = src) }
        SheetRowStates("Armed: waiting for the second tap") { able, src -> DsSheetRow("x", "Tap again to close the chat", {}, danger = true, armed = true, enabled = able, interactionSource = src) }
    }

    @Test
    fun sheetSwitchRows() = shootDs("ds-sheet-switch-rows", "Sheet row that ends in a switch", "DsSheetRow with checked: the row is the switch, the whole of it flips it") {
        SheetRowStates("Switch, off") { able, src -> DsSheetRow("pin", "Pin", {}, checked = false, enabled = able, interactionSource = src) }
        SheetRowStates("Switch, on") { able, src -> DsSheetRow("pin", "Pin", {}, checked = true, enabled = able, interactionSource = src) }
    }

    // ─── Cards ───

    @Composable
    private fun SampleCard(modifier: Modifier = Modifier, onClick: (() -> Unit)? = null, source: MutableInteractionSource? = null) {
        DsCard(modifier, onClick = onClick, interactionSource = source) {
            DsCardTitle("Native browser: lower drawing lag")
            DsCardBody("Browsing feels smooth but laggy, like a stream. Every frame takes a copy through the CPU, so the picture arrives a moment after the pointer moved, and fast scrolling tears.")
            DsCardMeta {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) { DsIcon("check", size = DsDimens.IconRow); Text("0/3", style = DsType.Meta.merge(DsType.Figures)) }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) { DsIcon("paperclip", size = DsDimens.IconRow); Text("2", style = DsType.Meta.merge(DsType.Figures)) }
            }
        }
    }

    @Test
    fun cards() = shootDs("ds-cards", "Card", "DsCard with its title, body and meta. The body stops at four lines") {
        Group("Static, 280 wide as on the web's page") {
            Cell("a card") { SampleCard(Modifier.width(CardW)) }
        }
        Group("Card that is touched") {
            Half("rest") { SampleCard(Modifier.fillMaxWidth(), onClick = {}) }
            Half("focus") { SampleCard(Modifier.fillMaxWidth(), onClick = {}, source = held(Focus)) }
            Half("pressed") { SampleCard(Modifier.fillMaxWidth(), onClick = {}, source = held(Press)) }
        }
        Group("A title and a meta line, no body: 12 between them") {
            Third("rest") { DsCard(Modifier.fillMaxWidth(), onClick = {}) { DsCardTitle("Tokens"); DsCardMeta { Text(TwoOfTwo) } } }
            Third("pressed") { DsCard(Modifier.fillMaxWidth(), onClick = {}, interactionSource = held(Press)) { DsCardTitle("Tokens"); DsCardMeta { Text(TwoOfTwo) } } }
            Third("focus") { DsCard(Modifier.fillMaxWidth(), onClick = {}, interactionSource = held(Focus)) { DsCardTitle("Tokens"); DsCardMeta { Text(TwoOfTwo) } } }
        }
    }

    // ─── Rows ───

    /** A row in each state: rest, pressed, focus, selected. Each 220 wide, as the web's page draws them. */
    @Composable
    private fun RowStates(name: String, row: @Composable (selected: Boolean, source: MutableInteractionSource?) -> Unit) {
        Group(name) {
            RowSample("rest") { row(false, null) }
            RowSample("pressed") { row(false, held(Press)) }
            RowSample("focus") { row(false, held(Focus)) }
            RowSample("selected") { row(true, null) }
        }
    }

    /**
     * A row sample 220 wide (the web's `dsp-w220`), its name beside it: two of
     * them do not fit side by side on a phone, so each has a line of its own.
     */
    @Composable
    private fun RowSample(label: String, content: @Composable () -> Unit) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S3), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.width(RowW)) { content() }
            Text(label, style = DsType.MonoSmall, maxLines = 1)
        }
    }

    @Test
    fun rows() = shootDs("ds-rows", "Row", "DsRow: 48 on the phone, 28 small. Runs, triggers, secrets, tool calls") {
        RowStates("Default") { on, src -> DsRow("Homepool access keys", lead = { DsStatusDot(DsDotKind.Ok, label = "Passed") }, value = "19 Nov", onClick = {}, selected = on, interactionSource = src) }
        RowStates("Small") { on, src -> DsRow("GITHUB_TOKEN", lead = { DsIcon("key", size = DsDimens.IconRow) }, value = "github", onClick = {}, selected = on, small = true, interactionSource = src) }
        RowStates("With a sub line") { on, src -> DsRow("Replace Electron", lead = { DsStatusDot(DsDotKind.Bad, label = "Failed") }, sub = "stopped at Build", value = "22 Nov", onClick = {}, selected = on, interactionSource = src) }
    }

    // The three groups above are a page's worth at 220 wide, one sample to a line: the static row and the narrow ones have this picture.
    @Test
    fun rowsStatic() = shootDs("ds-rows-static", "Row: static, and too narrow", "DsRow without onClick, and what gives way when the row is too narrow") {
        Group("Static") {
            RowSample("not a button") { DsRow("Homepool access keys", lead = { DsStatusDot(DsDotKind.Ok, label = "Passed") }, value = "19 Nov") }
        }
        Group("What gives way when a row is too narrow") {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                DsRow("Replace the font route", lead = { DsStatusDot(DsDotKind.Warn) }, sub = "too long: what comes after the name gives way first, and ends in an ellipsis", value = "+18 -4", onClick = {})
                DsRow("A name too long for its row is cut only when nothing after it is left to give way", lead = { DsStatusDot(DsDotKind.Idle) }, sub = "gone", value = "02:00", onClick = {})
                val wide = Configuration(LocalConfiguration.current).apply { screenWidthDp = 900 }
                CompositionLocalProvider(LocalConfiguration provides wide) {
                    DsRow("Run 41", lead = { DsStatusDot(DsDotKind.Bad) }, sub = "on a screen wider than 640: 32", value = "failed")
                }
            }
        }
    }

    // ─── Status ───

    @Test
    fun status() = shootDs("ds-status", "Status dot, count badge, spinner", "DsStatusDot, DsCountBadge, DsSpinner. The loops stand still here, as under reduced motion") {
        Group("Status dot (6), beside the words that say the same") {
            for (k in DsDotKind.entries) Cell(k.name.lowercase()) { DsStatusDot(k); Box(Modifier.width(DsDimens.S2)); Text(dotWords(k), style = DsType.Control) }
            Cell("live") { DsStatusDot(DsDotKind.Ok, live = true); Box(Modifier.width(DsDimens.S2)); Text("Working, live", style = DsType.Control) }
        }
        Group("On the rail (8, with a ring of the page colour), over a project's square") {
            for ((k, mark) in listOf(DsDotKind.Ok to "AT", DsDotKind.Warn to "DH", DsDotKind.Bad to "BA", DsDotKind.Idle to "DS", DsDotKind.Parked to "HO")) Cell(k.name.lowercase()) { OnRail(mark) { DsStatusDot(k, it, rail = true, label = dotWords(k)) } }
            Cell("live, on the rail") { OnRail("CR") { DsStatusDot(DsDotKind.Ok, it, rail = true, live = true, label = "Working") } }
        }
        Group("Count badge (the inbox only)") {
            Cell("3") { DsCountBadge(3) }
            Cell("13") { DsCountBadge(13) }
            Cell("128") { DsCountBadge(128) }
            Cell("beside an icon") { DsIcon("bell", size = DsDimens.IconSheet, tint = DsColors.T2); Box(Modifier.width(DsDimens.S2)); DsCountBadge(3) }
        }
        Group("Spinner (12)") {
            Cell("running") { DsSpinner(); Box(Modifier.width(DsDimens.S2)); Text("Running", style = DsType.Control) }
            Cell("in a primary button") { DsButton("Resuming…", {}, variant = DsButtonVariant.Primary, busy = true) }
        }
    }

    /** A project's square on the rail, with a dot on its corner. */
    @Composable
    private fun OnRail(mark: String, dot: @Composable (Modifier) -> Unit) {
        Box(Modifier.size(DsDimens.HCtl + DsDimens.S1)) {
            Box(Modifier.size(DsDimens.HCtl).background(DsColors.Bg3, DsDimens.ShapeCtl), contentAlignment = Alignment.Center) { Text(mark, style = DsType.Label) }
            Box(Modifier.align(Alignment.BottomEnd)) { dot(Modifier) }
        }
    }

    // ─── A larger font ───

    /**
     * The phone's largest font size (scale 2): a control is at least its
     * height and grows with its label, so nothing is cut. A chat's own text
     * size multiplies the same scale.
     */
    @Test
    fun largeText() = shootDs("ds-large-text", "At the phone's largest font size", "Font scale 2 on the samples (not on these captions): controls grow with their labels, nothing is cut") {
        Group("Button, small button") {
            Cell("default, with an icon") { Big { DsButton("Resume", {}, icon = "play") } }
            Cell("primary") { Big { DsButton("Add task", {}, variant = DsButtonVariant.Primary) } }
            Cell("small") { Big { DsButton("Peek", {}, small = true) } }
        }
        Group("Icon button with a count, count badge, keycap") {
            Cell("count") { Big { DsIconButton("key", "Secrets, 12", {}, count = 12) } }
            Cell("badge") { Big { DsCountBadge(3) }; Box(Modifier.width(DsDimens.S2)); Big { DsCountBadge(128) } }
            Cell("keycap") { Big { DsKeycap("Ctrl K") } }
        }
        Group("Pill, select pill") {
            Cell("pill") { Big { DsPill("Server") } }
            Cell("mono") { Big { DsPill("12.4k", mono = true) } }
            Cell("select") { Big { DsSelectPill("Opus 5.5", {}) } }
        }
        Group("Segmented control, tabs") {
            Cell("segmented") { Big { DsSegmented(listOf("Day", "Week"), 0, {}) } }
            Cell("tabs") {
                Big {
                    DsTabs {
                        DsTab("Git", true, {})
                        DsTab("Kanban", false, {})
                    }
                }
            }
        }
        Group("Text field, row, small row, sheet row") {
            Wide("field") { Big { DsTextField("restart", {}, leadingIcon = "search") } }
            Wide("row, selected so its edges show") { Big { DsRow("Replace Electron", lead = { DsStatusDot(DsDotKind.Bad) }, sub = "stopped", value = "22 Nov", onClick = {}, selected = true) } }
            Wide("small row") { Big { DsRow("GITHUB_TOKEN", lead = { DsIcon("key", size = DsDimens.IconRow) }, value = "github", small = true, selected = true) } }
            Wide("sheet row that is a switch") {
                Column(Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCard).padding(DsDimens.S2)) {
                    Big { DsSheetRow("pin", "Pin to the workbench", {}, checked = true) }
                }
            }
        }
    }

    /** `content` as it is at the phone's largest font size. */
    @Composable
    private fun Big(content: @Composable () -> Unit) {
        val now = LocalDensity.current
        CompositionLocalProvider(LocalDensity provides Density(now.density, fontScale = 2f), content = content)
    }

    private fun dotWords(k: DsDotKind) = when (k) {
        DsDotKind.Ok -> "Running, passed"
        DsDotKind.Warn -> "Waiting"
        DsDotKind.Bad -> "Failed"
        DsDotKind.Idle -> "Idle"
        DsDotKind.Parked -> "Parked"
        DsDotKind.Info -> "Info"
        DsDotKind.Unread -> "Unread"
    }

    // ─── Planning (build spec 7a, 1.3): the Kanban's and the Factory screens' components ───

    @Test
    fun planningRows() = shootDs("ds-planning-rows", "List row and section head", "DsListRow (two lines; 56 on the phone, a hairline under) and DsSectionHead (48 on the phone)") {
        DsSectionHead("Running", count = "2", onToggle = {}, end = { DsIconButton("more", "More", {}, row = true) })
        DsListRow("Crundi redesign", id = "r7", sub = "Android 1 is building the Kanban", lead = { DsStatusDot(DsDotKind.Ok, label = "Running") }, rt = listOf(dsFigures("", "1:52", " of 8:00"), dsFigures("", "$18.40")), onClick = {}, divider = true)
        DsListRow("Crundi redesign", id = "r6", sub = "Waiting for you: allow pnpm build", subTone = DsSubTone.Warn, lead = { DsStatusDot(DsDotKind.Warn, label = "Waiting") }, rt = listOf(dsFigures("", "34", " handoffs")), onClick = {}, divider = true, interactionSource = held(Press))
        DsListRow("Release notes", id = "r5", sub = "Failed at Build: tests did not pass", subTone = DsSubTone.Bad, lead = { DsStatusDot(DsDotKind.Bad, label = "Failed") }, rt = listOf(AnnotatedString("2 days ago")), onClick = {}, divider = true)
        DsSectionHead("Factories", count = "3", folded = false, onToggle = {})
        DsListRow("Crundi redesign (Director)", sub = "Director, 2 departments, 9 people", lead = { DsIcon("factory", size = DsPlanningDimens.LrowLeadIcon) }, selected = true, onClick = {}) {
            Text("The redesign, phase by phase: spec, build, UAT.", style = DsType.Desc, modifier = Modifier.padding(top = DsDimens.S1, bottom = DsDimens.S2))
            Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) { DsPill("Web shell", dashed = true, icon = "crown"); DsPill("Android", dashed = true, icon = "crown") }
        }
        DsListRow("Nightly games", sub = "Nothing to run: no Director", lead = { DsIcon("factory", size = DsPlanningDimens.LrowLeadIcon) }, off = true, onClick = {}, interactionSource = held(Focus))
        DsSectionHead("Done", count = "14", folded = true, onToggle = {})
        DsListRow("A row not to touch", sub = "quiet sub", quiet = true, lead = { DsStatusDot(DsDotKind.Idle) }, rt = listOf(AnnotatedString("2 Dec")))
    }

    @Test
    fun planningTree() = shootDs("ds-planning-tree", "Tree", "DsTree and DsTreeRow: 48 on the phone, 16 a level, one guide a level; a department in the accent, its rows on it at 4%; not started at 55%") {
        DsTree(
            listOf(
                DsTreeItem("dir", "Director", 0, icon = "crown", iconTint = DsColors.Warn, sub = "Waiting for Web shell and Android", children = true, open = true),
                DsTreeItem("web", "Web shell", 1, icon = "crown", kind = "department", sub = "Round 2, Shell loop 2 of 3", dept = true, children = true, open = true),
                DsTreeItem("dev", "Panel dev", 2, icon = "user", sub = "Waiting for you: allow pnpm build", subWarn = true, inFrame = true),
                DsTreeItem("rev", "Reviewer", 2, icon = "user", sub = "Read the panel's diff", inFrame = true),
                DsTreeItem("and", "Android", 1, icon = "crown", kind = "department", sub = "Finished: 4 screens", dept = true, children = true, open = false),
                DsTreeItem("uat", "UAT", 1, icon = "flask", sub = "Not started", idle = true),
            ),
        ) { item ->
            when (item.key) {
                "dir" -> DsStatusDot(DsDotKind.Warn, label = "Waiting")
                "web" -> DsTag("2 / 3")
                "dev" -> { DsStatusDot(DsDotKind.Warn); Text("0:42", style = DsType.Desc.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T2, fontSize = DsPlanningDimens.TreeRt)) }
                "rev" -> { DsStatusDot(DsDotKind.Ok, live = true); Text("3:10", style = DsType.Desc.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T2, fontSize = DsPlanningDimens.TreeRt)) }
                "and" -> DsUnread()
                else -> DsTag("max 3")
            }
        }
    }

    @Test
    fun planningBar() = shootDs("ds-planning-bar", "Screen bar, breadcrumb, segmented with icons", "DsScreenBar with DsBreadcrumb and DsBarMeta; DsSegmented with icons, counts and the full width; the boxless danger button") {
        DsScreenBar(
            crumbs = { DsBreadcrumb(listOf(DsCrumb("Factories", onClick = {}), DsCrumb("r7", mono = true)), icon = "factory") },
            actions = { DsButton("Stop", {}, small = true, icon = "stop", variant = DsButtonVariant.GhostDanger) },
        )
        DsScreenBar(
            crumbs = { DsBreadcrumb(listOf(DsCrumb("Factories", onClick = {}), DsCrumb("Crundi redesign"))) },
            meta = { DsBarMeta { Text(dsFigures("Time ", "1:52", " of 8:00", figure = DsColors.T1)); DsBarSep(); Text(dsFigures("", "$18.40", figure = DsColors.T1)) } },
        )
        Group("Segmented: icons, counts, the full width (32 on the phone)") {
            DsSegmented(listOf("Tree", "Canvas"), 0, {}, icons = listOf("branch", "kanban"))
            DsSegmented(listOf("Editor", "Runs"), 1, {}, counts = listOf(null, "7"))
            DsSegmented(listOf("Open all", "Close all"), 0, {}, icons = listOf("max", "min"))
        }
        Wide("fill: Live and Detail share the width") { DsSegmented(listOf("Live", "Detail"), 0, {}, Modifier.fillMaxWidth(), fill = true) }
        Group("Danger with no box: rest, pressed, focus, disabled") {
            Cell("rest") { DsButton("Stop", {}, variant = DsButtonVariant.GhostDanger, icon = "stop") }
            Cell("pressed") { DsButton("Stop", {}, variant = DsButtonVariant.GhostDanger, icon = "stop", interactionSource = held(Press)) }
            Cell("focus") { DsButton("Stop", {}, variant = DsButtonVariant.GhostDanger, icon = "stop", interactionSource = held(Focus)) }
            Cell("disabled") { DsButton("Stop", {}, variant = DsButtonVariant.GhostDanger, icon = "stop", enabled = false) }
        }
        Group("Issues pill: both, errors only, warnings only, pressed") {
            Cell("both") { DsIssuesPill(2, 2, {}) }
            Cell("errors") { DsIssuesPill(1, 0, {}) }
            Cell("warnings") { DsIssuesPill(0, 3, {}) }
            Cell("pressed") { DsIssuesPill(2, 1, {}, interactionSource = held(Press)) }
        }
    }

    @Test
    fun planningCards() = shootDs("ds-planning-cards", "Card with a head and rows, stat tiles, meter lines", "DsListCard and DsListCardRow (52 on the phone); DsStatTile(s), large and bare; DsMeterLine with a mark and in segments") {
        DsListCard("Waiting for you", count = "2", warn = true) {
            DsListCardRow("Panel dev wants to run a command", sub = "pnpm build, in Web shell", icon = "shield", iconTint = DsColors.Warn, action = { DsButton("Allow once", {}, small = true) })
            DsListCardRow("Android 1 asks", sub = "Keep the old Kanban toolbar on the phone?", icon = "ask", iconTint = DsColors.Warn, action = { DsButton("Answer", {}, small = true) })
        }
        DsListCard("Out now", count = "3", headEnd = { DsButton("Open", {}, small = true, variant = DsButtonVariant.Ghost) }) {
            DsListCardRow("Web shell", sub = "Round 2, since 0:42", lead = { DsStatusDot(DsDotKind.Ok) }, onClick = {}, interactionSource = held(Press))
        }
        DsListCard("Panel dev, in Web shell, wants to run a command", edge2 = true) {
            DsListCardRow("pnpm build", sub = "Bash", icon = "terminal")
        }
        DsStatTiles(listOf(DsStat("Time", "1:52", "of 8:00"), DsStat("Handoffs", "34", "of 200"), DsStat("Cost", "$18.40")))
        DsStatTiles(listOf(DsStat("Steps", "41"), DsStat("Returns", "6"), DsStat("Cost", "$18.40")), large = true, bare = true)
        Wide("Time 23%; a pause mark at 90 on 70%") {
            Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DsMeterLine(value = .23f)
                DsMeterLine(value = .7f, mark = .9f, label = "Week usage 70%, pause at 90")
            }
        }
        Wide("Segments: round 2 of 3, round 1 of 2") {
            Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DsMeterLine(segments = 3, done = 2, current = 1)
                DsMeterLine(segments = 2, done = 1, current = 0)
            }
        }
    }

    @Test
    fun planningControls() = shootDs("ds-planning-controls", "Checkbox, tag, edged pills, unread dot, fields", "DsCheckbox (16), DsTag, DsPill edge / branch / off / dashed, DsDotKind.Unread, DsSelectField, DsSmallField 32 and 28, DsFieldLabel, DsTextArea") {
        Group("Checkbox: off, on, focus, disabled") {
            Cell("off") { DsCheckbox(false, {}, label = "Keep the worktree") }
            Cell("on") { DsCheckbox(true, {}, label = "Keep the worktree") }
            Cell("focus") { DsCheckbox(true, {}, interactionSource = held(Focus)) }
            Cell("disabled") { DsCheckbox(false, {}, label = "Off", enabled = false) }
        }
        Group("Tag, unread") {
            Cell("tag") { DsTag("max 3") }
            Cell("tag") { DsTag("2 / 3") }
            Cell("unread dot") { DsStatusDot(DsDotKind.Unread, label = "Unread") }
            Cell("unread state") { DsUnread() }
        }
        Group("Still pills with an edge") {
            Cell("edge") { DsPill("Director", edge = true, icon = "crown") }
            Cell("branch") { DsPill("Shell", edge = true, branch = true, icon = "branch") }
            Cell("off") { DsPill("Not taken", off = true) }
            Cell("dashed") { DsPill("Web shell", dashed = true, icon = "crown") }
        }
        Half("select 32") { DsFieldLabel("Auto-compact"); DsSelectField("Auto", {}, Modifier.fillMaxWidth()) }
        Half("select 28, open") { DsFieldLabel("Model"); DsSelectField("Sonnet", {}, Modifier.fillMaxWidth(), small = true, note = "1M", open = true) }
        Half("field 32") { DsSmallField("Crundi redesign", {}, Modifier.fillMaxWidth(), height = DsPlanningDimens.Field32) }
        Half("field 28, empty") { DsSmallField("", {}, Modifier.fillMaxWidth(), placeholder = "Filter", leading = "search", height = DsPlanningDimens.Field28) }
        Wide("text area, in a side panel") { DsTextArea("You bring each phase to the native Android app: the theme, then the screens the phase changes.", {}, Modifier.fillMaxWidth(), panel = true, minLines = 2) }
    }

    @Test
    fun planningChoices() = shootDs("ds-planning-choices", "Option tiles, stacked stats, a row's note", "DsOptionTiles (ds-opts / ds-opt: 56, radius 8, the chosen --bg3 with an --accent edge), DsStatTiles(stack) (ds-stat--stack), DsListRow note and subRich, the warn DsListCard head's dot") {
        Wide("option tiles: the run's permission modes") {
            DsOptionTiles(
                listOf(DsOption("normal", "Normal", "Requests go up to the Director, then to you"), DsOption("bypass", "Bypass", "Everything is allowed without asking")),
                "normal", {},
            )
        }
        Wide("option tiles, disabled") { DsOptionTiles(listOf(DsOption("ask", "Ask"), DsOption("bypass", "Bypass")), "bypass", {}, enabled = false) }
        Wide("stacked stats (the phone's three)") {
            DsStatTiles(listOf(DsStat("Time", "1:52:10", "of 8:00:00"), DsStat("Handoffs", "34", "of 200"), DsStat("Cost", "$18.40")), stack = true)
        }
        Wide("a run row with its change request and a toned run word") {
            DsListRow(
                "Crundi redesign", id = "r7", note = "Redesign phase 7a: Kanban and Factory",
                subRich = androidx.compose.ui.text.buildAnnotatedString {
                    append("3 todos · ")
                    withStyle(androidx.compose.ui.text.SpanStyle(color = mv.obitech.crundi.ui.theme.DsColors.Warn)) { append("r7 waiting on you") }
                },
                lead = { DsStatusDot(DsDotKind.Warn) }, onClick = {},
            )
        }
        Wide("a warn list card") {
            DsListCard("Waiting for you", count = "2", warn = true) {
                DsListCardRow(androidx.compose.ui.text.buildAnnotatedString { append("Allow "); withStyle(androidx.compose.ui.text.SpanStyle(fontFamily = mv.obitech.crundi.ui.theme.DsType.Mono)) { append("pnpm build") } }, sub = "Panel dev, Web shell", icon = "shield", iconTint = mv.obitech.crundi.ui.theme.DsColors.Warn)
            }
        }
    }

    @Test
    @org.robolectric.annotation.Config(qualifiers = "w1280dp-h800dp")
    fun planningWide() = shootDs("ds-planning-wide", "On a wide screen (1280)", "The desktop sizes: list row 44, section head 32 with 8 under, tree rows 44, list card rows 48") {
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S4)) {
            Column(Modifier.width(400.dp)) {
                DsSectionHead("Running", count = "2", onToggle = {})
                DsListRow("Crundi redesign", id = "r7", sub = "Android 1 is building the Kanban", lead = { DsStatusDot(DsDotKind.Ok, label = "Running") }, rt = listOf(dsFigures("", "1:52", " of 8:00"), dsFigures("", "$18.40")), onClick = {}, selected = true)
                DsListRow("Release notes", id = "r5", sub = "Failed at Build", subTone = DsSubTone.Bad, lead = { DsStatusDot(DsDotKind.Bad, label = "Failed") }, rt = listOf(AnnotatedString("2 days ago")), onClick = {})
                DsScreenBar(crumbs = { DsBreadcrumb(listOf(DsCrumb("Factories", onClick = {}), DsCrumb("r7", mono = true)), icon = "factory") }, actions = { DsIssuesPill(2, 2, {}) })
            }
            Column(Modifier.width(420.dp), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                DsTree(
                    listOf(
                        DsTreeItem("dir", "Director", 0, icon = "crown", iconTint = DsColors.Warn, children = true, open = true),
                        DsTreeItem("web", "Web shell", 1, icon = "crown", kind = "department", dept = true, children = true, open = true),
                        DsTreeItem("dev", "Panel dev", 2, icon = "user", sub = "Waiting for you", subWarn = true, inFrame = true),
                    ),
                ) { if (it.key == "dev") DsStatusDot(DsDotKind.Warn) }
                DsListCard("Waiting for you", count = "1", warn = true) {
                    DsListCardRow("Panel dev wants to run a command", sub = "pnpm build", icon = "shield", iconTint = DsColors.Warn, action = { DsButton("Allow once", {}, small = true) })
                }
                DsStatTiles(listOf(DsStat("Time", "1:52", "of 8:00"), DsStat("Handoffs", "34", "of 200"), DsStat("Cost", "$18.40")))
            }
        }
    }

    // ─── The page's own pieces ───

    /** A headed group: its cells flow side by side and wrap. */
    @Composable
    private fun Group(name: String, content: @Composable FlowRowScope.() -> Unit) {
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
            Text(name, style = DsType.Meta)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(DsDimens.S3),
                verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
                // Captions of one line of cells sit on one line, whatever the heights above them.
                itemVerticalAlignment = Alignment.Bottom,
                content = content,
            )
        }
    }

    /** One variant or state, with its name under it. */
    @Composable
    private fun Cell(label: String, content: @Composable () -> Unit) {
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
            Row(verticalAlignment = Alignment.CenterVertically) { content() }
            Text(label, style = DsType.MonoSmall, maxLines = 1)
        }
    }

    /** A cell half the page wide (two across), for things that fill their width. */
    @Composable
    private fun Half(label: String, content: @Composable () -> Unit) {
        Column(Modifier.width(HalfW), verticalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
            content()
            Text(label, style = DsType.MonoSmall, maxLines = 1)
        }
    }

    /** A cell a third of the page wide (three across). */
    @Composable
    private fun Third(label: String, content: @Composable () -> Unit) {
        Column(Modifier.width(ThirdW), verticalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
            content()
            Text(label, style = DsType.MonoSmall, maxLines = 1)
        }
    }

    /** A cell as wide as the page. */
    @Composable
    private fun Wide(label: String, content: @Composable () -> Unit) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
            content()
            Text(label, style = DsType.MonoSmall, maxLines = 1)
        }
    }

    /**
     * An interaction source that is already in a state and stays in it: how a
     * picture shows pressed or focused. Remembered, so a component watches one
     * source for as long as it is on the page.
     */
    @Composable
    private fun held(now: Interaction): MutableInteractionSource = remember(now) {
        object : MutableInteractionSource {
            override val interactions: Flow<Interaction> = flowOf(now)
            override suspend fun emit(interaction: Interaction) {}
            override fun tryEmit(interaction: Interaction): Boolean = true
        }
    }

    private companion object {
        /** Four swatches across a Pixel 7 (412 wide) inside the page's padding. */
        val SwatchW: Dp = 83.dp
        /** Two, and three, across the same width, 12 apart. */
        val HalfW: Dp = 183.dp
        val ThirdW: Dp = 118.dp
        val LayerW: Dp = 52.dp
        /** "2 of 2" with its two numbers as figures. */
        val TwoOfTwo = buildAnnotatedString { withStyle(DsType.Figures.toSpanStyle()) { append("2") }; append(" of "); withStyle(DsType.Figures.toSpanStyle()) { append("2") } }
        /** A menu scrolls when it is taller than its room, so it must be given a room: more than any sample needs. */
        val MenuMaxH: Dp = 2000.dp
        /** The web page's card specimen is 280 wide. */
        val CardW: Dp = 280.dp
        /** The web page's row samples are 220 wide. */
        val RowW: Dp = 220.dp
        /** The web page's samples of the weights. */
        const val SansSample = "Steady, exact"
        const val MonoSample = "node --test"

        /** "16 dp". */
        fun dp(v: Dp): String = (if (v.value == v.value.roundToInt().toFloat()) v.value.roundToInt().toString() else v.value.toString())

        val Press: Interaction = PressInteraction.Press(Offset.Zero)
        val Focus: Interaction = FocusInteraction.Focus()

        /** "#8B8EF5", or "#E6E8EE 7%" for a colour that is partly see-through. */
        fun hex(c: Color): String {
            fun part(v: Float) = (v * 255).roundToInt().toString(16).uppercase().padStart(2, '0')
            val rgb = "#" + part(c.red) + part(c.green) + part(c.blue)
            return if (c.alpha >= 0.999f) rgb else "$rgb ${(c.alpha * 100).roundToInt()}%"
        }

        /** "14 / 22  400": a style's size, line and weight, read from the style itself. */
        fun describe(s: TextStyle): String {
            fun n(v: Float) = if (v == v.roundToInt().toFloat()) v.roundToInt().toString() else v.toString()
            return "${n(s.fontSize.value)} / ${n(s.lineHeight.value)}  ${s.fontWeight?.weight ?: 400}"
        }
    }
}
