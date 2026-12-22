package mv.obitech.crundi.ui.planning

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Spec 7a, 7.2: the redesigned planning screens are drawn from the design system only. None of their files imports
 * the old theme (CrundiColors, CrundiType, Dimens) or the old components (ui/components). The files of other phases
 * (Notes, the mind map, Schedules, and PlanningLegacy.kt, which keeps their old pieces) are not held to it yet.
 */
class PlanningSourceTest {
    private val dir = File("src/main/java/mv/obitech/crundi/ui/planning")
    private val redesigned = listOf(
        "Kanban.kt", "Factories.kt", "FactoryPane.kt", "FactoryRun.kt", "FactorySecrets.kt", "Webhooks.kt",
        "FactoryCards.kt", "PlanningCommon.kt", "PlanningPanes.kt", "PlanningGraph.kt",
        // The factory editor: its screens, its model, the canvas and the Dry run.
        "FactoryEditor.kt", "FactoryEdit.kt", "FactoryGraph.kt", "FactoryGraphModel.kt", "FactoryDryRun.kt",
    )
    private val banned = Regex("""^\s*import\s+mv\.obitech\.crundi\.ui\.(theme\.(CrundiColors|CrundiType|Dimens)\b|components\.)""")
    // A use written out in full, not imported, is the same thing.
    private val bannedInline = Regex("""mv\.obitech\.crundi\.ui\.(theme\.(CrundiColors|CrundiType|Dimens)\b|components\.)""")

    @Test fun redesignedFilesUseOnlyTheDesignSystem() {
        assertTrue("run from android/app", dir.isDirectory)
        val bad = mutableListOf<String>()
        for (name in redesigned) {
            val f = File(dir, name)
            if (!f.exists()) continue
            f.readText().replace("\r\n", "\n").lines().forEachIndexed { i, l ->
                if (banned.containsMatchIn(l) || bannedInline.containsMatchIn(l)) bad += "$name:${i + 1}: ${l.trim()}"
            }
        }
        assertTrue("old theme or components in a redesigned planning file:\n" + bad.joinToString("\n"), bad.isEmpty())
    }

    @Test fun everyPlanningFileIsAccountedFor() {
        val others = setOf("Notes.kt", "NoteText.kt", "MindMap.kt", "Schedules.kt", "PlanningLegacy.kt")
        val unknown = dir.listFiles { f -> f.name.endsWith(".kt") }!!.map { it.name }.filter { it !in redesigned && it !in others }
        assertTrue("a new planning file should be in the redesigned list: $unknown", unknown.isEmpty())
    }
}
