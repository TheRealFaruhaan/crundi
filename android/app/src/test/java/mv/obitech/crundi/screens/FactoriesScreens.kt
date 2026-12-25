package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.api.model.RunFigures
import mv.obitech.crundi.api.model.RunPrecheck
import mv.obitech.crundi.api.model.RunView
import mv.obitech.crundi.api.model.Secret
import mv.obitech.crundi.api.model.TriggerPreview
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.ds.DsMenuPanel
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.planning.CleanupBody
import mv.obitech.crundi.ui.planning.FactoriesData
import mv.obitech.crundi.ui.planning.FactoriesScreen
import mv.obitech.crundi.ui.planning.FactoriesTab
import mv.obitech.crundi.ui.planning.Load
import mv.obitech.crundi.ui.planning.NewFactoryFields
import mv.obitech.crundi.ui.planning.NewFactoryForm
import mv.obitech.crundi.ui.planning.NewFactoryMenuItems
import mv.obitech.crundi.ui.planning.SecretPinCard
import mv.obitech.crundi.ui.planning.StartCallbacks
import mv.obitech.crundi.ui.planning.StartFile
import mv.obitech.crundi.ui.planning.StartForm
import mv.obitech.crundi.ui.planning.StartFormBody
import mv.obitech.crundi.ui.planning.StartRunScreen
import mv.obitech.crundi.ui.planning.StartUi
import mv.obitech.crundi.ui.planning.TriggerEditScreen
import mv.obitech.crundi.ui.planning.TriggerPreviewState
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The Factories screens of build spec 7a, 3.2 and 3.8, at the phone's 390 and the desktop's 1280: the list with a
 * factory open, New factory, All runs, Cleanup, the start form with attachments and a secret's PIN, a webhook
 * trigger with its preview, and the empty list. The web's pictures of the same screens are WS's
 * factories-*-390.png and -1920.png.
 */
class FactoriesScreens : ScreenshotTest() {
    private object F {
        val summaries = PlanningFakes.summaries.let { s ->
            listOf(
                s[0].copy(departments = listOf("Design system", "Web shell", "Android", "UAT"), people = listOf("Lead", "Android dev 1", "Android dev 2"), autoRecover = true),
                s[1].copy(departments = emptyList(), people = listOf("Engineer", "Reviewer"), autoRecover = false),
                s[2].copy(departments = emptyList(), autoRecover = false),
            )
        }
        private fun ts(minutes: Long) = JsonPrimitive(PlanningFakes.now.minusSeconds(minutes * 60).toEpochMilli())
        private val since = PlanningFakes.now.minusSeconds(112 * 60).toEpochMilli()
        val runs = listOf(
            PlanningFakes.runs[0].copy(short = "r7", createdAt = ts(112), view = RunView(line = "2 waiting on you, Web shell out", lineTone = "warn", figures = RunFigures(costUsd = 18.40, since = since))),
            PlanningFakes.runs[1].copy(short = "r21", factoryId = "fac_fix", status = "failed", waitingOn = "", createdAt = ts(60 * 5), updatedAt = ts(60 * 5 - 10),
                view = RunView(line = "Failed at Test: vite 7 breaks the worker build", lineTone = "bad", figures = RunFigures(elapsedMs = 644_000, costUsd = 1.10))),
            PlanningFakes.runs[2].copy(short = "r14", factoryId = "fac_fix", createdAt = ts(60 * 50), updatedAt = ts(60 * 50 - 10)),
            PlanningFakes.runs[3].copy(short = "r9", factoryId = "fac_draft", createdAt = ts(60 * 98)),
        )
        val data = FactoriesData(Load.Ready(summaries), PlanningFakes.templates, Load.Ready(runs), Load.Ready(PlanningFakes.triggers), Load.Ready(PlanningFakes.cleanup))
        val empty = FactoriesData(Load.Ready(emptyList()), emptyList(), Load.Ready(emptyList()), Load.Ready(emptyList()), Load.Ready(PlanningFakes.cleanup.copy(items = emptyList())))
        val files = listOf(StartFile("settings-mockup.png", 412_000, true), StartFile("spec-usage-chart.md", 9_200, false), StartFile("crash-log-2026-12-20.txt", 61_000, false))
        val precheck = RunPrecheck(branch = "dev", commit = "7c74f58", dirty = true)
        fun form() = StartForm("fac_android", "crundi").apply {
            title = "Usage chart per project"; sections["goal"] = "Weekly bars per project on the Usage tab."; files.addAll(F.files)
        }
        val cb = StartCallbacks(onAutoRecover = {})
        val secret = Secret("s1", "GitHub deploy key", lock = "pin")
        val preview = TriggerPreview(
            "Alert: HighCPU", mapOf("goal" to "CPU above 90% on web-1"), missing = listOf("payload.commonLabels.service"), idem = "a1",
        )
        val sample = "{\"groupKey\": \"a1\", \"message\": \"CPU above 90% on web-1\", \"commonLabels\": {\"alertname\": \"HighCPU\"}}"
    }

    /** A scrim over [under], and [over] where a dialog or sheet stands. */
    @Composable
    private fun Over(under: @Composable () -> Unit, align: Alignment, over: @Composable BoxScope.() -> Unit) {
        Box(Modifier.fillMaxSize()) {
            under()
            Box(Modifier.fillMaxSize().background(DsColors.Scrim))
            Box(Modifier.fillMaxSize().then(if (align == Alignment.BottomCenter) Modifier else Modifier.padding(DsDimens.S4)), contentAlignment = align) { over() }
        }
    }

    @Composable private fun List(sel: String? = "fac_android") = FactoriesScreen(F.data, FactoriesTab.Library, {}, "crundi", selected = sel)

    // ─── The list, a factory open ───
    @Test @Config(qualifiers = "w390dp-h844dp") fun list390() = shoot("factories-list-390") { List(null) }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun list1280() = shoot("factories-list-1280") { List() }
    // On arrival the first factory is selected, as the web and the mockup (UAT F12).
    @Test @Config(qualifiers = "w1280dp-h800dp") fun listArrival1280() = shoot("factories-list-arrival-1280") { List(null) }
    @Test @Config(qualifiers = "w900dp-h800dp") fun list900() = shoot("factories-list-900") { List() }
    @Test @Config(qualifiers = "w960dp-h700dp") fun list960() = shoot("factories-list-960") { List() }
    @Test @Config(qualifiers = "w960dp-h700dp") fun allRuns960() = shoot("factories-allruns-960") { FactoriesScreen(F.data, FactoriesTab.Runs, {}, "crundi") }
    @Test @Config(qualifiers = "w390dp-h844dp") fun triggers390() = shoot("factories-triggers-390") { FactoriesScreen(F.data, FactoriesTab.Triggers, {}, "crundi") }

    // ─── New factory ───
    @Test @Config(qualifiers = "w390dp-h844dp") fun newFactory390() = shoot("factories-newfactory-390") {
        Over({ List(null) }, Alignment.BottomCenter) {
            DsSheetSurface(Modifier.fillMaxWidth(), title = "New factory") { NewFactoryFields(NewFactoryForm(), PlanningFakes.templates, F.summaries) {} }
        }
    }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun newFactory1280() = shoot("factories-newfactory-1280") {
        Box(Modifier.fillMaxSize()) {
            List()
            Box(Modifier.align(Alignment.TopEnd).padding(top = DsDimens.HRow, end = DsDimens.S2)) {
                val f = NewFactoryForm()
                DsMenuPanel(title = "New factory") { NewFactoryMenuItems(f, PlanningFakes.templates, F.summaries, {}) {} }
            }
        }
    }
    @Test @Config(qualifiers = "w390dp-h844dp") fun newFactoryBlank390() = shoot("factories-newfactory-blank-390") {
        Over({ List(null) }, Alignment.BottomCenter) {
            DsSheetSurface(Modifier.fillMaxWidth(), title = "New factory") { NewFactoryFields(NewFactoryForm().apply { level = "blank" }, PlanningFakes.templates, F.summaries) {} }
        }
    }

    // ─── All runs ───
    @Test @Config(qualifiers = "w390dp-h844dp") fun allRuns390() = shoot("factories-allruns-390") { FactoriesScreen(F.data, FactoriesTab.Runs, {}, "crundi") }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun allRuns1280() = shoot("factories-allruns-1280") { FactoriesScreen(F.data, FactoriesTab.Runs, {}, "crundi") }

    // ─── Cleanup ───
    @Test @Config(qualifiers = "w390dp-h844dp") fun cleanup390() = shoot("factories-cleanup-390") {
        Over({ List(null) }, Alignment.BottomCenter) { DsSheetSurface(Modifier.fillMaxWidth(), title = "Cleanup", form = true) { CleanupBody(Load.Ready(PlanningFakes.cleanup)) } }
    }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun cleanup1280() = shoot("factories-cleanup-1280") {
        Over({ List(null) }, Alignment.Center) { DsDialogPanel("Cleanup", {}) { CleanupBody(Load.Ready(PlanningFakes.cleanup)) } }
    }

    // ─── The start form: attachments, the precheck, and a secret's PIN ───
    @Test @Config(qualifiers = "w390dp-h844dp") fun start390() = shoot("factories-start-390") {
        StartRunScreen(F.form(), Load.Ready(F.summaries), listOf("crundi", "dhivo-socials"), F.precheck, callbacks = F.cb)
    }
    @Test @Config(qualifiers = "w390dp-h844dp") fun startPin390() = shoot("factories-start-pin-390") {
        Over({ StartRunScreen(F.form(), Load.Ready(F.summaries), listOf("crundi"), F.precheck, callbacks = F.cb) }, Alignment.BottomCenter) {
            DsSheetSurface(Modifier.fillMaxWidth(), title = F.secret.name, form = true) { SecretPinCard(F.secret, 0, 2, "123", {}, null, false, {}, {}) {} }
        }
    }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun start1280() = shoot("factories-start-1280") {
        Over({
            FactoriesScreen(F.data, FactoriesTab.Library, {}, "crundi", startPanel = {
                val form = F.form().apply { missingSkills = listOf("release-notes") }
                StartFormBody(form, StartUi(F.summaries, listOf("crundi"), F.precheck, false, F.cb), inline = true)
            })
        }, Alignment.Center) { DsDialogPanel(F.secret.name, {}, closeButton = false) { SecretPinCard(F.secret, 1, 2, "", {}, "Wrong PIN", false, {}, {}) {} } }
    }
    @Test @Config(qualifiers = "w390dp-h2000dp") fun startTall390() = shoot("factories-start-tall-390") {
        val form = F.form().apply { missingSkills = listOf("release-notes", "changelog") }
        StartRunScreen(form, Load.Ready(F.summaries), listOf("crundi", "dhivo-socials"), F.precheck.copy(active = null), callbacks = F.cb)
    }

    // ─── A webhook trigger with the preview of a sample payload ───
    @Composable private fun Trigger() = TriggerEditScreen(
        Load.Ready(PlanningFakes.triggers[3] to F.summaries), "dev.faruhaan.com", hooks = true, needsCards = true,
        preview = TriggerPreviewState(F.sample, open = true, result = F.preview), onPreview = {},
    )
    @Test @Config(qualifiers = "w390dp-h844dp") fun trigger390() = shoot("factories-trigger-390") { Trigger() }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun trigger1280() = shoot("factories-trigger-1280") { Trigger() }
    @Test @Config(qualifiers = "w390dp-h3000dp") fun triggerTall390() = shoot("factories-trigger-tall-390") { Trigger() }

    // The read view (O1) is the editor's (A2's FactoryEditorScreens): a factory row opens it (UAT A1-9).

    // ─── Empty ───
    @Test @Config(qualifiers = "w390dp-h844dp") fun empty390() = shoot("factories-empty-390") {
        FactoriesScreen(F.empty, FactoriesTab.Triggers, {}, "crundi")
    }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun empty1280() = shoot("factories-empty-1280") { FactoriesScreen(F.empty, FactoriesTab.Library, {}, "crundi") }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun allRunsEmpty1280() = shoot("factories-allruns-empty-1280") { FactoriesScreen(F.empty, FactoriesTab.Runs, {}, "crundi") }
}
