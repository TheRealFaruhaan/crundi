package mv.obitech.crundi.ui.pair

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.operations.SettingsButtons
import mv.obitech.crundi.ui.operations.SettingsCard
import mv.obitech.crundi.ui.operations.SettingsColumn
import mv.obitech.crundi.ui.operations.SettingsPage
import mv.obitech.crundi.ui.operations.SettingsPageFrame
import mv.obitech.crundi.ui.operations.SettingsPart
import mv.obitech.crundi.ui.operations.SettingsWords
import mv.obitech.crundi.ui.theme.DsDimens

/** The pairing screen's state. `againHost`: the server whose sign-in ended, when pairing again. */
data class PairUi(val againHost: String? = null, val link: String = "", val status: String = "", val busy: Boolean = false)

/**
 * Pairing this phone with a server: scan the picture the server shows, or
 * paste its link. Shown before there is any server, and to pair again.
 */
@Composable
fun PairScreen(ui: PairUi, onScan: () -> Unit, onLinkChange: (String) -> Unit, onConnect: () -> Unit) = FrontPage(
    if (ui.againHost == null) "Connect to your Crundi server" else "Pair this phone again",
    listOf(
        if (ui.againHost == null) "On the server, open Settings, Phone app, press Connect, and point this phone at the picture it shows."
        else "${ui.againHost} ended this phone's sign-in. Open Crundi on a computer, or in this phone's browser, then Settings, Phone app, press Connect, and point this phone at the picture it shows.",
    ),
) {
    // What went wrong stands over the ways in, as the web's sign-in; what is happening is the button's.
    if (ui.status.isNotEmpty() && !ui.busy) DsAlertLine(DsAlertTone.Bad, ui.status)
    DsButton("Scan the picture", onScan, Modifier.fillMaxWidth(), variant = DsButtonVariant.Primary, icon = "camera", enabled = !ui.busy, touch = true)
    FrontOr()
    Column(Modifier.fillMaxWidth()) {
        DsFieldLabel("Pairing link")
        DsSmallField(
            ui.link, onLinkChange, Modifier.fillMaxWidth(), placeholder = "https://your-server/pair#…", mono = true, touch = true, enabled = !ui.busy,
            keyboard = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, autoCorrectEnabled = false),
            actions = KeyboardActions(onGo = { onConnect() }),
        )
    }
    DsButton(if (ui.busy) ui.status.ifEmpty { "Connecting…" } else "Connect", onConnect, Modifier.fillMaxWidth(), busy = ui.busy, enabled = ui.busy || ui.link.isNotBlank(), touch = true)
}

/** A row of This phone, or what stands under its card. */
sealed interface SettingItem {
    /** What the phone allows, or does: its [state] in words ([good] false: what is wrong), and a button. [onRemove]: a bin beside it. */
    data class Line(val title: String, val state: String, val good: Boolean? = null, val action: String? = null, val onRemove: (() -> Unit)? = null, val onAction: () -> Unit = {}) : SettingItem
    data class Switch(val title: String, val on: Boolean, val desc: String? = null, val error: String? = null, val onChange: (Boolean) -> Unit = {}) : SettingItem
    data class Choice(val title: String, val value: String, val options: List<DsOption>, val desc: String? = null, val onPick: (String) -> Unit = {}) : SettingItem
    /** Another screen. */
    data class Go(val title: String, val state: String, val good: Boolean? = null, val onOpen: () -> Unit = {}) : SettingItem
    data class Button(val text: String, val primary: Boolean = false, val onClick: () -> Unit = {}) : SettingItem
    data class Log(val lines: List<String>) : SettingItem
}

/** A part of the page: rows in one card, then its buttons and its log. */
data class SettingSection(val title: String, val items: List<SettingItem>, val note: String? = null)

/** This phone (Settings › This device): what belongs to the app here, not to the server. In the app, and over it from a notification. */
@Composable
fun AppSettingsScreen(sections: List<SettingSection>, onBack: () -> Unit) = SettingsPageFrame(SettingsPage.Device, onBack = onBack) {
    SettingsColumn {
        for (s in sections) SettingsPart(s.title, s.note) {
            val rows = s.items.filter { it !is SettingItem.Button && it !is SettingItem.Log }
            if (rows.isNotEmpty()) SettingsCard { for (r in rows) SettingView(r) }
            val buttons = s.items.filterIsInstance<SettingItem.Button>()
            if (buttons.isNotEmpty()) SettingsButtons { for (b in buttons) DsButton(b.text, b.onClick, variant = if (b.primary) DsButtonVariant.Primary else DsButtonVariant.Default) }
            for (l in s.items.filterIsInstance<SettingItem.Log>()) {
                if (l.lines.isEmpty()) SettingsWords("When a notification arrives, or fails to, it is noted here.") else DsOutputBox(l.lines.joinToString("\n"))
            }
        }
    }
}

@Composable
private fun SettingView(item: SettingItem) {
    when (item) {
        is SettingItem.Line -> DsSettingRow(item.title, desc = item.state.takeIf { item.good != false }, error = item.state.takeIf { item.good == false }) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                if (item.action != null) DsButton(item.action, item.onAction, small = true)
                if (item.onRemove != null) DsIconButton("trash", "Remove ${item.title}", item.onRemove, row = true)
            }
        }
        is SettingItem.Switch -> DsSettingSwitch(item.title, item.on, item.onChange, desc = item.desc, error = item.error)
        is SettingItem.Choice -> DsSettingRow(item.title, desc = item.desc) { DsSelect(item.value, item.options, item.onPick, label = item.title) }
        is SettingItem.Go -> DsSettingRow(item.title, desc = item.state.takeIf { item.good != false }, error = item.state.takeIf { item.good == false }, onClick = item.onOpen)
        is SettingItem.Button, is SettingItem.Log -> Unit
    }
}
