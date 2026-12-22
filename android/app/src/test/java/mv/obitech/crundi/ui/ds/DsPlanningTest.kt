package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.double
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The planning components (build spec 7a, 1.2 and 1.3) held to the sizes the web holds its own to:
 * planning-components.json in test resources (the same file as scripts/fixtures/planning-components.json once the
 * web's lands), first number for number against DsPlanningDimens, then as the components really lay out at a
 * phone's width and a wide screen's. Then what they do: the tree's keys, a folding head, the issues pill's words.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class DsPlanningTest {
    @get:Rule val compose = createComposeRule()

    private val fx: JsonObject by lazy {
        // Read as text with \r\n made \n: a Windows checkout reads the same.
        val text = javaClass.classLoader!!.getResource("planning-components.json")!!.readText().replace("\r\n", "\n")
        Json.parseToJsonElement(text).jsonObject
    }

    private fun n(group: String, key: String): Double = fx[group]!!.jsonObject[key]!!.jsonPrimitive.double
    private fun eq(group: String, key: String, v: Dp) = assertEquals("$group.$key", n(group, key), v.value.toDouble(), 1e-6)
    private fun eq(group: String, key: String, v: TextUnit) = assertEquals("$group.$key", n(group, key), v.value.toDouble(), 1e-6)
    private fun eq(group: String, key: String, v: Number) = assertEquals("$group.$key", n(group, key), v.toDouble(), 1e-6)

    @Test fun theCopyIsTheWebsFixtureWhenThereIsOne() {
        // From android/app (Gradle's working directory for unit tests) to the repository's own fixture.
        val web = File("../../scripts/fixtures/planning-components.json")
        if (!web.exists()) return
        val norm = { s: String -> Json.parseToJsonElement(s.replace("\r\n", "\n")).jsonObject }
        val theirs = norm(web.readText())
        // The whole file, the measured two-line heights (decision 11) included (UAT WS-11, A1-34).
        assertEquals("android/app/src/test/resources/planning-components.json is a copy of scripts/fixtures/planning-components.json", theirs as JsonElement, fx as JsonElement)
    }

    @Test fun theSizesAreTheFixturesNumberForNumber() {
        val d = DsPlanningDimens
        eq("lrow", "lead", d.LrowLead); eq("lrow", "gapX", d.LrowGap); eq("lrow", "padY", d.LrowPadV); eq("lrow", "padX", d.LrowPadH)
        eq("lrow", "minH", d.LrowMin); eq("lrow", "minHPhone", d.LrowMinPhone); eq("lrow", "radius", 8); eq("lrow", "leadIcon", d.LrowLeadIcon)
        eq("lrow", "idGap", d.LrowIdGap); eq("lrow", "selBar", d.LrowSelBar); eq("lrow", "name", d.LrowName); eq("lrow", "namePhone", d.LrowNamePhone)
        eq("lrow", "sub", d.LrowSub); eq("lrow", "subPhone", d.LrowSubPhone); eq("lrow", "rt", d.LrowRt)
        eq("sect", "h", d.SectH); eq("sect", "hPhone", d.SectHPhone); eq("sect", "chev", d.SectChev); eq("sect", "foldTurn", d.SectFoldTurn)
        eq("sect", "foldMs", d.SectFoldMs); eq("sect", "below", d.SectBelow); eq("sect", "text", d.SectText); eq("sect", "textPhone", d.SectTextPhone); eq("sect", "countPhone", d.SectCountPhone)
        eq("bar", "h", d.BarH); eq("bar", "padStart", d.BarPadStart); eq("bar", "padEnd", d.BarPadEnd); eq("bar", "gap", d.BarGap)
        eq("bar", "crumbIcon", d.CrumbIcon); eq("bar", "crumbGap", d.CrumbGap); eq("bar", "crumbText", d.CrumbText); eq("bar", "metaGap", d.BarMetaGap)
        eq("bar", "metaText", d.BarMetaText); eq("bar", "sepW", d.BarSepW); eq("bar", "sepH", d.BarSepH)
        eq("seg", "icon", d.SegIcon); eq("seg", "iconGap", d.SegIconGap); eq("seg", "countGap", d.SegCountGap); eq("seg", "itemHPhone", d.SegItemHPhone); eq("seg", "textPhone", d.SegTextPhone)
        eq("stat", "padY", d.StatPadV); eq("stat", "padX", d.StatPadH); eq("stat", "key", d.StatKey); eq("stat", "value", d.StatValue)
        eq("stat", "valueLg", d.StatValueLg); eq("stat", "of", d.StatOf); eq("stat", "gap", d.StatsGap); eq("stat", "columns", d.StatsColumns)
        eq("tree", "rowMin", d.TreeRowMin); eq("tree", "rowMinPhone", d.TreeRowMinPhone); eq("tree", "padY", d.TreePadV); eq("tree", "padX", d.TreePadH)
        eq("tree", "toggle", d.TreeToggle); eq("tree", "chev", d.TreeChev); eq("tree", "gap", d.TreeGap); eq("tree", "icon", d.TreeIcon)
        eq("tree", "iconGap", d.TreeIconGap); eq("tree", "kindGap", d.TreeKindGap); eq("tree", "name", d.TreeName); eq("tree", "namePhone", d.TreeNamePhone)
        eq("tree", "kind", d.TreeKind); eq("tree", "sub", d.TreeSub); eq("tree", "subPhone", d.TreeSubPhone); eq("tree", "rt", d.TreeRt)
        eq("tree", "indent", d.TreeIndent); eq("tree", "deptTint", d.TreeDeptTint); eq("tree", "idleAlpha", d.TreeIdleAlpha); eq("tree", "focusInset", d.TreeFocusInset)
        val guides = fx["tree"]!!.jsonObject["guides"]!!.jsonArray.map { it.jsonPrimitive.double }
        assertEquals("tree.guides", guides, (1..4).map { (d.TreeGuideFirst + d.TreeIndent * (it - 1)).value.toDouble() })
        eq("listCard", "head", d.LcardHead); eq("listCard", "padX", d.LcardPadH); eq("listCard", "rowMin", d.LcardRowMin); eq("listCard", "rowMinPhone", d.LcardRowMinPhone)
        eq("listCard", "rowIcon", d.LcardRowIcon); eq("listCard", "rowGap", d.LcardRowGap); eq("listCard", "rowPadY", d.LcardRowPadV); eq("listCard", "warnEdge", d.LcardWarnEdge)
        eq("check", "box", d.CheckBox); eq("check", "tick", d.CheckTick); eq("check", "tickStroke", d.CheckTickStroke); eq("check", "labelGap", d.CheckLabelGap); eq("check", "touch", d.CheckTouch)
        eq("tag", "text", d.TagText); eq("tag", "padY", d.TagPadV); eq("tag", "padX", d.TagPadH)
        eq("mline", "h", d.MlineH); eq("mline", "markW", d.MlineMarkW); eq("mline", "markOut", d.MlineMarkOut); eq("mline", "segGap", d.MlineSegGap)
        eq("issues", "h", d.IssuesH); eq("issues", "padX", d.IssuesPadH); eq("issues", "icon", d.IssuesIcon); eq("issues", "groupGap", d.IssuesGroupGap); eq("issues", "partGap", d.IssuesPartGap)
        eq("pill", "icon", d.PillIcon); eq("pill", "iconGap", d.PillIconGap); eq("pill", "dashAlpha", d.PillDashAlpha)
        eq("unread", "dot", d.UnreadDot)
        eq("field", "h32", d.Field32); eq("field", "text32", d.FieldText32); eq("field", "h28", d.Field28); eq("field", "text28", d.FieldText28)
        eq("field", "padStart", d.FieldPadStart); eq("field", "padEnd", d.FieldPadEnd); eq("field", "chev", d.FieldChev); eq("field", "label", d.FieldLabel)
        eq("field", "labelGap", d.FieldLabelGap); eq("field", "areaPad", d.AreaPad); eq("field", "areaText", d.AreaText); eq("field", "areaLine", d.AreaLine); eq("field", "note", d.FieldNote)
        val panel = fx["field"]!!.jsonObject["areaPadPanel"]!!.jsonArray.map { it.jsonPrimitive.double }
        assertEquals("field.areaPadPanel", panel, listOf(d.AreaPadPanelV.value.toDouble(), d.AreaPadPanelH.value.toDouble()))
    }

    // ─── As they lay out ───

    private fun set(content: @Composable () -> Unit) = compose.setContent { DsTheme { content() } }
    private fun h(tag: String): Dp = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot().let { it.bottom - it.top }
    private fun w(tag: String): Dp = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot().let { it.right - it.left }
    private fun near(what: String, want: Dp, got: Dp) = assertEquals(what, want.value, got.value, .6f)

    @Test @Config(qualifiers = "w1280dp-h800dp")
    fun onAWideScreenTheyAreTheirDesktopSizes() {
        set {
            androidx.compose.foundation.layout.Column {
                DsListRow("Redesign", Modifier.testTag("lrow"), id = "r7", onClick = {})
                DsListRow("Redesign", Modifier.testTag("lrow2"), id = "r7", sub = "Running", onClick = {})
                DsSectionHead("Running", Modifier.testTag("sect"), count = "2", onToggle = {})
                DsScreenBar(Modifier.testTag("bar"), crumbs = { DsBreadcrumb(listOf(DsCrumb("Factories", onClick = {}), DsCrumb("r7", mono = true))) })
                DsTreeRow(DsTreeItem("a", "Panel dev"), Modifier.testTag("tn"))
                DsListCardRow("Allow pnpm build", Modifier.testTag("lcrow"), icon = "shield")
                DsIssuesPill(2, 1, {}, Modifier.testTag("issues"))
                DsPill("Shell", Modifier.testTag("pill"), edge = true, icon = "branch")
                DsMeterLine(Modifier.testTag("mline").width(120.dp), value = .4f, mark = .9f)
                DsSelectField("Auto", {}, Modifier.testTag("sel32"))
                DsSelectField("Auto", {}, Modifier.testTag("sel28"), small = true)
                DsSmallField("", {}, Modifier.testTag("f28"), height = DsPlanningDimens.Field28)
                DsCheckbox(true, {}, Modifier.testTag("check"), label = "Keep the worktree")
                DsTag("max 3", Modifier.testTag("tag"))
                DsListCard("Waiting for you", Modifier.testTag("lcard"), count = "2", warn = true) {}
            }
        }
        near("list row of one line", DsPlanningDimens.LrowMin, h("lrow"))
        // Two lines: 6 + 13 at 1.5 + 12 at 1.5 + 6, as the web's.
        near("list row of two lines", DsPlanningDimens.LrowPadV * 2 + 19.5.dp + 18.dp, h("lrow2"))
        near("section head and the 8 under it", DsPlanningDimens.SectH + DsPlanningDimens.SectBelow, h("sect"))
        near("screen bar", DsPlanningDimens.BarH, h("bar"))
        near("tree row", DsPlanningDimens.TreeRowMin, h("tn"))
        near("list card row", DsPlanningDimens.LcardRowMin, h("lcrow"))
        near("issues pill", DsPlanningDimens.IssuesH, h("issues"))
        near("edged pill", 24.dp, h("pill"))
        near("meter line with its mark", DsPlanningDimens.MlineH + DsPlanningDimens.MlineMarkOut * 2, h("mline"))
        near("select 32", DsPlanningDimens.Field32, h("sel32"))
        near("select 28", DsPlanningDimens.Field28, h("sel28"))
        near("field 28", DsPlanningDimens.Field28, h("f28"))
        near("checkbox reach", DsPlanningDimens.CheckTouch, h("check"))
        near("tag: 11 and 2 + 1 each side", 11.dp + (DsPlanningDimens.TagPadV + 1.dp) * 2, h("tag"))
        near("list card head", DsPlanningDimens.LcardHead + 2.dp, h("lcard"))
    }

    @Test @Config(qualifiers = "w390dp-h844dp")
    fun onAPhoneTheyAreTaller() {
        set {
            androidx.compose.foundation.layout.Column {
                DsListRow("Redesign", Modifier.testTag("lrow"), sub = "Running", onClick = {})
                DsSectionHead("Running", Modifier.testTag("sect"), count = "2")
                // One line: the minimum (two lines measure the web's height: twoLineRowsMeasureTheWebsHeightsOnAPhone).
                DsTreeRow(DsTreeItem("a", "Panel dev"), Modifier.testTag("tn"))
                DsListCardRow("Allow pnpm build", Modifier.testTag("lcrow"))
                DsSegmented(listOf("Tree", "Canvas"), 0, {}, Modifier.testTag("seg").width(300.dp), icons = listOf("branch", "kanban"), fill = true)
            }
        }
        near("list row", DsPlanningDimens.LrowMinPhone, h("lrow"))
        near("section head", DsPlanningDimens.SectHPhone, h("sect"))
        near("tree row", DsPlanningDimens.TreeRowMinPhone, h("tn"))
        near("list card row", DsPlanningDimens.LcardRowMinPhone, h("lcrow"))
        // The track's hairline and 2 of padding round a 32 item.
        near("segmented, full width with icons", DsPlanningDimens.SegItemHPhone + 6.dp, h("seg"))
        near("segmented takes the width it is given", 300.dp, w("seg"))
    }

    private fun measured(row: String, at: String): Dp = fx["measured"]!!.jsonObject[row]!!.jsonObject[at]!!.jsonPrimitive.double.dp

    @Composable private fun twoLineRows() = androidx.compose.foundation.layout.Column {
        DsListRow("Redesign", Modifier.testTag("lrow2"), id = "r7", sub = "Running", onClick = {})
        DsListCardRow("Allow pnpm build", Modifier.testTag("lcrow2"), sub = "Panel dev, Web shell", icon = "shield")
        DsTreeRow(DsTreeItem("a", "Panel dev", sub = "Working"), Modifier.testTag("tn2"))
    }

    /** Decision 11: two-line rows measure what the web's do, at desktop width and on the phone. */
    @Test @Config(qualifiers = "w1280dp-h800dp")
    fun twoLineRowsMeasureTheWebsHeightsOnAWideScreen() {
        set { twoLineRows() }
        near("two-line list row", measured("lrow2", "desktop"), h("lrow2"))
        near("two-line card row", measured("listCardRow2", "desktop"), h("lcrow2"))
        near("two-line tree row", measured("treeRow2", "desktop"), h("tn2"))
    }

    @Test @Config(qualifiers = "w390dp-h844dp")
    fun twoLineRowsMeasureTheWebsHeightsOnAPhone() {
        set { twoLineRows() }
        near("two-line list row", measured("lrow2", "phone"), h("lrow2"))
        near("two-line card row", measured("listCardRow2", "phone"), h("lcrow2"))
        near("two-line tree row", measured("treeRow2", "phone"), h("tn2"))
    }

    @Test @Config(qualifiers = "w390dp-h844dp")
    fun aTreeRowIsIndentedSixteenALevel() {
        set {
            androidx.compose.foundation.layout.Column {
                DsTreeRow(DsTreeItem("a", "Director", level = 0), Modifier.testTag("l0"))
                DsTreeRow(DsTreeItem("b", "Shell", level = 2), Modifier.testTag("l2"))
            }
        }
        val name0 = compose.onNodeWithText("Director", useUnmergedTree = true).getUnclippedBoundsInRoot().left
        val name2 = compose.onNodeWithText("Shell", useUnmergedTree = true).getUnclippedBoundsInRoot().left
        near("two levels in", DsPlanningDimens.TreeIndent * 2, name2 - name0)
        near("the name after the toggle column", DsPlanningDimens.TreePadH + DsPlanningDimens.TreeToggle + DsPlanningDimens.TreeGap, name0)
    }

    // ─── What they do ───

    private val tree = listOf(
        DsTreeItem("dir", "Director", 0, children = true, open = true),
        DsTreeItem("web", "Web shell", 1, children = true, open = true, dept = true),
        DsTreeItem("dev", "Panel dev", 2),
        DsTreeItem("rev", "Reviewer", 2),
        DsTreeItem("and", "Android", 1, children = true, open = false),
    )

    @Test fun theTreesKeysMoveFoldAndUnfold() {
        assertEquals(DsTreeMove.Focus(1), dsTreeKey(tree, 0, Key.DirectionDown))
        assertNull("nothing under the last row", dsTreeKey(tree, 4, Key.DirectionDown))
        assertEquals(DsTreeMove.Focus(2), dsTreeKey(tree, 3, Key.DirectionUp))
        assertEquals("Left on an open row folds it", DsTreeMove.Toggle, dsTreeKey(tree, 1, Key.DirectionLeft))
        assertEquals("Left on a leaf goes to its parent", DsTreeMove.Focus(1), dsTreeKey(tree, 3, Key.DirectionLeft))
        assertEquals("Right on a folded row unfolds it", DsTreeMove.Toggle, dsTreeKey(tree, 4, Key.DirectionRight))
        assertEquals("Right on an open row goes into it", DsTreeMove.Focus(2), dsTreeKey(tree, 1, Key.DirectionRight))
        assertNull("Right on a leaf does nothing", dsTreeKey(tree, 2, Key.DirectionRight))
    }

    @Test fun aTreeRowWithChildrenFoldsAndALeafOpens() {
        var opened = ""
        set {
            var open by remember { mutableStateOf(true) }
            DsTree(
                listOf(DsTreeItem("web", "Web shell", children = true, open = open), DsTreeItem("dev", "Panel dev", 1)),
                onToggle = { open = !open },
                onOpen = { opened = it.key },
            )
        }
        val expanded = SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Expanded")
        compose.onNodeWithText("Web shell").assert(expanded).performClick()
        compose.onNodeWithText("Web shell").assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Collapsed"))
        compose.onNodeWithText("Panel dev").performClick()
        assertEquals("dev", opened)
    }

    @Test fun aFoldingHeadSaysWhetherItIsOpen() {
        set {
            var folded by remember { mutableStateOf(false) }
            DsSectionHead("Done", count = "4", folded = folded, onToggle = { folded = !folded })
        }
        compose.onNodeWithText("Done").assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Expanded")).performClick()
        compose.onNodeWithText("Done").assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Collapsed"))
    }

    @Test fun theIssuesPillSaysItsCountsAndHidesWithNone() {
        assertEquals("error", dsIssueWord(1, true)); assertEquals("errors", dsIssueWord(2, true))
        assertEquals("warning", dsIssueWord(1, false)); assertEquals("warnings", dsIssueWord(3, false))
        var shown by mutableStateOf(2 to 0)
        var hits = 0
        set { DsIssuesPill(shown.first, shown.second, { hits++ }, Modifier.testTag("issues")) }
        compose.onNodeWithContentDescription("2 errors").performClick()
        assertEquals(1, hits)
        shown = 0 to 0
        compose.waitForIdle()
        compose.onAllNodesWithTag("issues").assertCountEquals(0)
    }

    @Test fun theCheckboxTurns() {
        set {
            var on by remember { mutableStateOf(false) }
            DsCheckbox(on, { on = it }, Modifier.testTag("c"), label = "Keep the worktree")
        }
        compose.onNodeWithTag("c").assertIsOff().performClick()
        compose.onNodeWithTag("c").assertIsOn()
    }

    @Test fun figuresAreMonoAndTheWordsAreNot() {
        val s = dsFigures("Ran ", "3", " times")
        assertEquals("Ran 3 times", s.text)
        assertEquals(1, s.spanStyles.size)
        assertEquals(4 until 5, s.spanStyles[0].start until s.spanStyles[0].end)
        assertTrue(s.spanStyles[0].item.fontFamily == mv.obitech.crundi.ui.theme.DsType.Mono)
    }
}
