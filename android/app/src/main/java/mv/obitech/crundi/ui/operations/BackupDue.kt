package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import kotlinx.serialization.json.decodeFromJsonElement
import mv.obitech.crundi.api.BackupStatus
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.dsFloatShadow
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/**
 * "A backup is due" over any tab (the web's backupNotice), for the owner: a scheduled backup waits while Crundi is in
 * use. It goes when the backup runs, is skipped, or is closed for this once. It also says how one that ran ended.
 */
@Composable
fun BackupDueRoute(visible: Boolean = true) {
    if (LocalInspectionMode.current) return
    val api = LocalAppServices.current.api
    val role by api.events.state.collectAsStateWithLifecycle(initialValue = api.events.lastState)
    val owner = role?.role == "owner"
    var st by remember { mutableStateOf<BackupStatus?>(null) }
    var closed by rememberSaveable { mutableLongStateOf(0) }
    val scope = rememberCoroutineScope()
    val toast = rememberToast()
    LaunchedEffect(api, owner) {
        if (!owner) { st = null; return@LaunchedEffect }
        st = runCatching { api.backup.status() }.getOrNull()
        api.events.changes("backup").collect { ev ->
            val next = runCatching { CrundiJson.decodeFromJsonElement<BackupStatus>(ev.data) }.getOrNull() ?: return@collect
            backupSaid(st, next)?.let(toast)
            st = next
        }
    }
    val slot = st?.waiting?.slot ?: return
    if (!visible || slot == closed) return
    fun act(said: String?, call: suspend () -> Unit) { scope.launch { try { call(); said?.let(toast) } catch (e: Exception) { toast(errorText(e)) } } }
    BackupDueCard(
        onRun = { act(null) { api.backup.run() } },
        onSkip = { act("Skipped. The next one runs on schedule.") { api.backup.skip() } },
        onClose = { closed = slot },
    )
}

/** What a change of the backup's status is worth saying over any tab, or null. */
internal fun backupSaid(was: BackupStatus?, now: BackupStatus): String? {
    val ran = was?.running ?: return null
    if (now.running != null) return null
    if (ran.reason == "restore") return now.restoreAttempt?.takeIf { !it.ok }?.let { "Restore failed: " + it.error }
    return now.last?.let { if (it.ok) "Backup uploaded" else "Backup failed: " + it.error }
}

/** At the foot of the page, on the phone as wide as it is, else at its right. */
@Composable
fun BackupDueCard(onRun: () -> Unit = {}, onSkip: () -> Unit = {}, onClose: () -> Unit = {}) = DsTheme {
    val phone = dsPhone()
    Box(Modifier.fillMaxSize().padding(if (phone) DsDimens.S3 else DsDimens.S4), contentAlignment = Alignment.BottomEnd) {
        Column(
            (if (phone) Modifier.fillMaxWidth() else Modifier.width(DueW)).dsFloatShadow(DsDimens.RCard)
                .background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard).padding(DsDimens.S3)
                .semantics { liveRegion = LiveRegionMode.Polite },
            verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Text("A backup is due", style = DsType.Label, modifier = Modifier.weight(1f))
                DsIconButton("x", "Close", onClose, row = true)
            }
            Text("It starts once you have left Crundi, so it does not slow your work.", style = DsType.Desc)
            SettingsButtons { DsButton("Run now", onRun, small = true); DsButton("Skip", onSkip, small = true) }
        }
    }
}

private val DueW = 320.dp
