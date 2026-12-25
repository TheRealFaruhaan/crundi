package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalInspectionMode
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.BackupItem
import mv.obitech.crundi.api.BackupLast
import mv.obitech.crundi.api.BackupRunning
import mv.obitech.crundi.api.BackupSchedule
import mv.obitech.crundi.api.BackupStatus
import mv.obitech.crundi.api.BackupStorageForm
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeyValue
import mv.obitech.crundi.ui.ds.DsMeterLine
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsSecretField
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.ds.DsWhenField
import mv.obitech.crundi.ui.ds.DsWhenKind
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * Server › Backup and restore, as the web's page (crundi-settings-store.js): what is happening now, the storage, the
 * passphrase, the schedule, and the backups in storage with Restore and Delete. Restore and Delete ask first. Progress
 * comes live ("backup" events). A server without backups (404) says so.
 */

/** The words and rules the page shows, kept apart so they can be tested. */
object BackupRules {
    val DAYS = listOf("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")

    /** What a run is doing. The web's words (CrundiSettings.backupPhase). */
    fun phase(r: BackupRunning): String {
        val pct = if (r.total > 0) ", " + Math.round(100 * r.done / r.total) + "%" else ""
        return when (r.phase) {
            "collecting" -> "gathering files"
            "packing" -> "packing and encrypting$pct"
            "uploading" -> "uploading$pct"
            "tidying" -> "removing old backups"
            "downloading" -> "downloading$pct"
            "unpacking" -> "decrypting and unpacking"
            else -> "working"
        }
    }

    /** How far along, 0 to 1, or null while it cannot be told. */
    fun progress(r: BackupRunning): Float? =
        if (r.total > 0 && r.phase !in setOf("unpacking", "collecting", "tidying")) (r.done / r.total).toFloat().coerceIn(0f, 1f) else null

    /** How the last one went. */
    fun last(l: BackupLast?, now: Long): String = when {
        l == null -> "None yet"
        l.ok -> SettingsWhen.at(l.at, now) + ", " + Fmt.bytes(l.size) + ", ${l.files} files, " + how(l.reason)
        else -> "Failed " + SettingsWhen.at(l.at, now) + ": " + l.error
    }

    fun next(d: BackupStatus, now: Long): String =
        d.nextAt?.takeIf { it > 0 }?.let { SettingsWhen.at(it, now) + if (d.timezone.isNotEmpty()) ", ${d.timezone} time" else "" } ?: if (d.configured) "Off" else "Set up the storage and a passphrase below"

    fun restored(d: BackupStatus, now: Long): String? = d.restored?.takeIf { now - it.at < 7 * 86_400_000L }?.let { r ->
        SettingsWhen.at(r.at, now) + " from the backup of " + SettingsWhen.at(Fmt.iso(r.backupCreatedAt), now) + (if (r.fromHost.isNotEmpty()) " on ${r.fromHost}" else "") + ". What it replaced is in ${r.safetyCopy}."
    }

    fun how(reason: String) = if (reason == "scheduled") "by schedule" else "by hand"

    /** What is wrong before it is sent, by field. The server checks the rest. */
    fun errors(pass1: String, pass2: String, hours: String?, keep: String): Map<String, String> = buildMap {
        if (pass1 != pass2) put("again", "The two are not the same")
        if (hours != null && hours.toIntOrNull()?.let { it in 1..168 } != true) put("hours", "1 to 168")
        if (keep.toIntOrNull()?.let { it in 0..1000 } != true) put("keep", "0 to 1000")
    }
}

data class BackupState(
    /** Ready(null): the server has no backups (older). */
    val status: Load<BackupStatus?> = Load.Loading,
    /** The bucket's listing, once asked for; [listError] when it could not be read. */
    val items: List<BackupItem>? = null,
    val listError: String = "",
    val listing: Boolean = false,
    val testing: Boolean = false,
    /** What the connection's test found, and whether it is well. */
    val testResult: Pair<String, Boolean>? = null,
    val now: Long = System.currentTimeMillis(),
    val busy: String? = null,
    val note: Actions.Note? = null,
)

class BackupEvents(
    val onRun: () -> Unit = {},
    val onSkip: () -> Unit = {},
    val onRestart: () -> Unit = {},
    val onCancelRestore: () -> Unit = {},
    val onTest: (BackupStorageForm) -> Unit = {},
    /** These two throw when they are refused: what was typed stays until the server has it. */
    val onSave: suspend (BackupStorageForm, String, BackupSchedule, Int) -> Unit = { _, _, _, _ -> },
    val onList: () -> Unit = {},
    val onRestore: suspend (String, String) -> Unit = { _, _ -> },
    val onDelete: (String) -> Unit = {},
    val onCloseNote: () -> Unit = {},
    val onRetry: () -> Unit = {},
    val onBack: () -> Unit = {},
)

@Composable
fun BackupRoute() {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val actions = rememberActions()
    val scope = rememberCoroutineScope()
    val status = rememberLoad(what = "the backups") { api.backup.status() }
    var items by remember { mutableStateOf<List<BackupItem>?>(null) }
    var listError by remember { mutableStateOf("") }
    var listing by remember { mutableStateOf(false) }
    var testing by remember { mutableStateOf(false) }
    var test by remember { mutableStateOf<Pair<String, Boolean>?>(null) }
    val inspecting = LocalInspectionMode.current
    fun loadItems() {
        listing = true
        scope.launch {
            try { items = api.backup.list(); listError = "" } catch (e: ApiException) { listError = errorText(e) }
            listing = false
        }
    }
    // Progress, a finished backup, a staged restore: as they happen.
    LaunchedEffect(Unit) {
        if (inspecting) return@LaunchedEffect
        var wasRunning = false
        api.events.changes("backup").collect { ev ->
            val running = ev.data["running"].let { it != null && it !is kotlinx.serialization.json.JsonNull }
            status.reload()
            if (wasRunning && !running && items != null) loadItems()
            wasRunning = running
        }
    }
    BackupScreen(
        BackupState(status.value, items, listError, listing, testing, test, busy = actions.busy, note = actions.note),
        BackupEvents(
            onRun = { actions.run("run", null, status::reload) { api.backup.run() } },
            onSkip = { actions.run("skip", "Skipped. The next one runs on schedule.", status::reload) { api.backup.skip() } },
            onRestart = { actions.run("restart", "Restarting to finish the restore") { api.backup.restart() } },
            onCancelRestore = { actions.run("cancel", null, status::reload) { api.backup.cancelRestore() } },
            onTest = { form ->
                test = null; testing = true
                scope.launch { test = try { api.backup.test(form); "Connected: the bucket can be listed" to true } catch (e: ApiException) { errorText(e) to false }; testing = false }
            },
            onSave = { form, pass, sch, keep ->
                try { api.backup.save(form, pass, sch, keep) } catch (e: ApiException) { actions.note = Actions.Note(errorText(e), true); throw e }
                actions.note = Actions.Note("Saved", false)
                status.reload()
            },
            onList = { loadItems() },
            onRestore = { key, pass -> api.backup.restore(key, pass); actions.note = Actions.Note("Restoring. Crundi restarts when it is unpacked.", false); status.reload() },
            onDelete = { key -> actions.run("delete", null, ::loadItems) { api.backup.delete(key) } },
            onCloseNote = actions::clear,
            onRetry = status::reload,
            onBack = { nav.back() },
        ),
    )
}

/** [restoring]: the backup whose restore is asked about at first, for pictures. */
@Composable
fun BackupScreen(state: BackupState, events: BackupEvents = BackupEvents(), restoring: BackupItem? = null) {
    SettingsPageFrame(SettingsPage.Backup, state.note, events.onCloseNote, events.onBack) {
        SettingsLoaded(state.status, "the backups", events.onRetry, "archive") { d ->
            if (d == null) DsEmpty("This server does not support backups yet", icon = "archive", body = "Update the server to use them.") else BackupBody(d, state, events, restoring)
        }
    }
}

@Composable
private fun BackupBody(d: BackupStatus, state: BackupState, events: BackupEvents, restoringAt: BackupItem?) {
    val st = d.storage
    val sch = d.schedule
    // The form, kept while the page is open; filled again when the server's settings change.
    var form by remember(st) { mutableStateOf(BackupStorageForm.of(st)) }
    var pass1 by remember(d.hasPassphrase) { mutableStateOf("") }
    var pass2 by remember(d.hasPassphrase) { mutableStateOf("") }
    var plan by remember(sch) { mutableStateOf(sch) }
    var hours by remember(sch) { mutableStateOf(sch.everyHours.toString()) }
    var keep by remember(d.keep) { mutableStateOf(d.keep.toString()) }
    var wrong by remember { mutableStateOf(emptyMap<String, String>()) }
    var restore by remember { mutableStateOf(restoringAt) }
    var ask by remember { mutableStateOf<SettingsQuestion?>(null) }
    val send = rememberFormSend()

    SettingsUnsaved(form != BackupStorageForm.of(st) || pass1.isNotEmpty() || pass2.isNotEmpty() || plan != sch || hours != sch.everyHours.toString() || keep != d.keep.toString())
    SettingsColumn(foot = {
        DsButton("Save", {
            wrong = BackupRules.errors(pass1, pass2, hours.takeIf { plan.frequency == "hours" }, keep)
            if (wrong.isEmpty()) send.go({ form = form.copy(secretAccessKey = ""); pass1 = ""; pass2 = "" }) { events.onSave(form, pass1, plan.copy(everyHours = hours.toIntOrNull() ?: 6), keep.toInt()) }
        }, variant = DsButtonVariant.Primary, busy = send.busy)
    }) {
        News(d, state, events)
        SettingsPart("Backups", end = { DsButton("Back up now", events.onRun, icon = "upload", enabled = d.configured && d.running == null && d.waiting == null, busy = state.busy == "run") }) {
            SettingsCard {
                DsKeyValue("Last", BackupRules.last(d.last, state.now), mono = false)
                DsKeyValue("Next", BackupRules.next(d, state.now), mono = false)
                BackupRules.restored(d, state.now)?.let { DsKeyValue("Restored", it, mono = false) }
            }
        }
        SettingsPart("Storage") {
            SettingsCard {
                SettingsTextRow("Endpoint", form.endpoint, { form = form.copy(endpoint = it) }, "Any S3-compatible storage: Cloudflare R2, AWS S3, Backblaze B2, MinIO, Wasabi.", "https://ACCOUNT.r2.cloudflarestorage.com", stack = true)
                SettingsTextRow("Bucket", form.bucket, { form = form.copy(bucket = it) })
                SettingsTextRow("Region", form.region, { form = form.copy(region = it) }, "R2 uses auto. AWS needs the bucket’s.", "auto")
                SettingsTextRow("Folder", form.prefix, { form = form.copy(prefix = it) }, placeholder = "crundi/")
                DsSettingRow("Addresses") { DsSegmented(listOf("Path", "Virtual-hosted"), if (form.pathStyle) 0 else 1, { form = form.copy(pathStyle = it == 0) }) }
                SettingsTextRow("Access key ID", form.accessKeyId, { form = form.copy(accessKeyId = it) }, stack = true)
                SettingsTextRow("Secret access key", form.secretAccessKey, { form = form.copy(secretAccessKey = it) }, placeholder = if (st.hasSecret) KEEP else "", stack = true, secret = true)
                val t = state.testResult
                DsSettingRow("Test the connection", desc = t?.takeIf { it.second }?.first, error = t?.takeIf { !it.second }?.first) { DsButton("Test", { events.onTest(form) }, busy = state.testing) }
            }
        }
        SettingsPart("Passphrase", "A backup holds your sign-in and settings, so it is encrypted with this. Without it a backup cannot be opened: keep it somewhere other than this server.") {
            SettingsCard {
                SettingsTextRow(if (d.hasPassphrase) "New passphrase" else "Passphrase", pass1, { pass1 = it }, placeholder = if (d.hasPassphrase) "Set. Leave empty to keep it" else "At least 8 characters", stack = true, secret = true)
                SettingsTextRow("Again", pass2, { pass2 = it; wrong = wrong - "again" }, stack = true, secret = true, error = wrong["again"])
            }
        }
        SettingsPart("Schedule") {
            SettingsCard {
                DsSettingSwitch("Back up by itself", plan.enabled, { plan = plan.copy(enabled = it) }, desc = "If you are using Crundi when one is due, it waits until you have left.")
                if (plan.enabled) {
                    DsSettingRow("How often") {
                        DsSelect(plan.frequency, listOf(DsOption("daily", "Daily"), DsOption("weekly", "Weekly"), DsOption("hours", "By hours")), { plan = plan.copy(frequency = it) }, label = "How often", height = dsFieldHeight())
                    }
                    if (plan.frequency == "weekly") DsSettingRow("On") {
                        DsSelect(plan.weekday.toString(), BackupRules.DAYS.mapIndexed { i, n -> DsOption("$i", n) }, { plan = plan.copy(weekday = it.toInt()) }, label = "On", height = dsFieldHeight())
                    }
                    if (plan.frequency == "hours") SettingsNumberRow("Every", hours, { hours = it; wrong = wrong - "hours" }, "hours", error = wrong["hours"])
                    DsSettingRow(if (plan.frequency == "hours") "Counted from" else "At", desc = if (d.timezone.isNotEmpty()) "${d.timezone} time" else null) {
                        DsWhenField(plan.time, { plan = plan.copy(time = it) }, DsWhenKind.Time, "At")
                    }
                }
                SettingsNumberRow(
                    "Keep the last", keep, { keep = it; wrong = wrong - "keep" }, "backups",
                    "Older scheduled ones are deleted after each new one. 0 keeps them all. Those made by hand stay until you delete them.", wrong["keep"],
                )
            }
        }
        // Asked for: listing a bucket costs a request to it.
        SettingsPart("In storage", end = { DsButton(if (state.items == null) "Show" else "Refresh", events.onList, small = true, enabled = d.configured, busy = state.listing) }) {
            val list = state.items
            when {
                state.listError.isNotEmpty() -> DsFailed(notLoaded("the list of backups", state.listError), events.onList)
                list != null && list.isEmpty() -> DsEmpty("No backups in this folder yet", icon = "archive", fill = false)
                list != null -> SettingsCard {
                    for (it in list) DsSettingRow(SettingsWhen.at(it.at, state.now), desc = listOf(Fmt.bytes(it.size), BackupRules.how(it.reason), it.host).filter { w -> w.isNotEmpty() }.joinToString(", ")) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                            DsButton("Restore", { restore = it }, small = true, enabled = d.running == null && state.busy != "restore")
                            DsIconButton("trash", "Delete this backup", {
                                ask = question("Delete the backup of ${SettingsWhen.at(it.at, state.now)}?", "It is deleted from the storage. This cannot be undone.", "Delete", danger = true, icon = "trash") { events.onDelete(it.key) }
                            }, row = true)
                        }
                    }
                }
            }
        }
    }
    SettingsAsk(ask) { ask = null }
    restore?.let { it -> RestoreForm(it, d.hasPassphrase, state.now, { pass -> events.onRestore(it.key, pass) }) { restore = null } }
}

@Composable
private fun RestoreForm(b: BackupItem, saved: Boolean, now: Long, onRestore: suspend (String) -> Unit, onCancel: () -> Unit) {
    val send = rememberFormSend()
    var pass by remember { mutableStateOf("") }
    SettingsForm(
        "Restore the backup of ${SettingsWhen.at(b.at, now)}?", "Restore and restart", { send.go(onCancel) { onRestore(pass) } }, onCancel, send.busy, send.error, enabled = saved || pass.isNotEmpty(),
        intro = "Settings, sign-in, projects, layouts, Kanban, notes, mindmap, media, schedules and services here are replaced with the backup’s. Its Claude transcripts and global skills are added where they are missing. What is replaced is kept in a pre-restore folder. Crundi restarts to finish.",
    ) {
        SettingsField("Passphrase") { DsSecretField(pass, { pass = it }, Modifier.fillMaxWidth(), passphrase = true, eye = true, placeholder = if (saved) "Empty: the saved one" else "") }
    }
}

/** What is happening now, over the page's parts: a run with its bar, one that waits, a restore ready to finish, one that failed. */
@Composable
private fun News(d: BackupStatus, state: BackupState, events: BackupEvents) {
    val failed = d.restoreAttempt?.takeIf { !it.ok }?.error
    val r = d.running
    if (r != null) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            val p = BackupRules.progress(r)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                if (p == null) DsSpinner()
                Text((if (r.reason == "restore") "Restoring: " else "Backing up: ") + BackupRules.phase(r), style = DsType.Desc)
            }
            if (p != null) DsMeterLine(Modifier.fillMaxWidth(), value = p, label = "Progress")
        }
        return
    }
    if (d.waiting != null) Stack {
        DsAlertLine(DsAlertTone.Info, "A backup is due. It starts once you have left Crundi.", icon = "clock")
        SettingsButtons { DsButton("Run now", events.onRun, busy = state.busy == "run"); DsButton("Skip", events.onSkip, busy = state.busy == "skip") }
    }
    if (d.staged) Stack {
        DsAlertLine(DsAlertTone.Warn, "A restore is ready. It finishes when Crundi restarts" + if (d.restartMode.isNotEmpty()) "." else ": restart it the way you started it.")
        SettingsButtons {
            if (d.restartMode.isNotEmpty()) DsButton("Restart now", events.onRestart, busy = state.busy == "restart")
            DsButton("Cancel the restore", events.onCancelRestore, busy = state.busy == "cancel")
        }
    }
    if (failed != null) DsAlertLine(DsAlertTone.Bad, "The restore failed: $failed", icon = "alert-circle")
}
