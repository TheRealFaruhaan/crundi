package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import mv.obitech.crundi.api.model.HomepoolOverview
import mv.obitech.crundi.api.model.HpKeyInput
import mv.obitech.crundi.api.model.HpNetwork
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAskButtons
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsPage
import mv.obitech.crundi.ui.ds.DsPageWidth
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsWhenField
import mv.obitech.crundi.ui.ds.DsWhenKind
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.shell.projectName
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * Homepool's forms: the access page (Give access, Edit, Approve with changes: more than five fields, so a page with
 * its buttons in a foot that stays in view), and the small ones in a dialog (a sheet on the phone): a name, a node,
 * this device's network, its mobile cap.
 */

/** The kinds the form offers, in the web's order. A PC browser key is made by the desktop app, never here. */
private val KINDS = listOf("software" to "Software", "project" to "Project", "chat" to "Chat")

/**
 * The access form as a page: a row for each choice in one card, as the web's. The kind is fixed once the key is made,
 * and so are its project and chat; a request's chat and project are its own. A port block is for software only. The
 * page stays, with every word, until [onSave] has come back: what that throws is said over its foot. [onChanged]:
 * something in it differs from [initial].
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HpKeyFormPage(
    initial: HpKeyDraft, ov: HomepoolOverview, projects: List<String>, confirm: String,
    onCancel: () -> Unit, onSave: suspend (HpKeyInput) -> Unit, onDone: () -> Unit = onCancel, onChanged: (Boolean) -> Unit = {}, phone: Boolean = dsPhone(),
) {
    val send = rememberFormSend()
    var d by remember { mutableStateOf(initial) }
    var wrong by remember { mutableStateOf(emptyMap<String, String>()) }
    var quick by remember { mutableIntStateOf(if (initial.expires.isEmpty()) HP_QUICK.lastIndex else -1) }
    val today = remember { hpWhenValue(System.currentTimeMillis()).take(10) }
    fun set(key: String, next: HpKeyDraft) { d = next; wrong = wrong - key; onChanged(next != initial) }
    DsPage(
        width = DsPageWidth.Form, phone = phone,
        foot = {
            DsButton("Cancel", onCancel, enabled = !send.busy)
            DsButton(confirm, {
                wrong = d.problems(System.currentTimeMillis(), initial.expires)
                if (wrong.isEmpty()) send.go(onDone) { onSave(d.toInput(ov)) }
            }, variant = DsButtonVariant.Primary, icon = if (d.edit) null else if (d.fromRequest) "check" else "key", busy = send.busy)
        },
        overFoot = send.error?.let { { DsAlertLine(DsAlertTone.Bad, it, icon = "alert-circle") } },
    ) {
        SettingsCard {
            if (d.kindFixed) DsSettingRow("For", desc = "Fixed once made", value = hpKindWord(d.kind))
            else {
                // A request's chat stays its own: Chat only where the request came from one.
                val kinds = KINDS.filter { !d.fromRequest || it.first != "chat" || d.chatId.isNotEmpty() }
                SettingsPickRow("For", d.kind, kinds, { set("kind", d.copy(kind = it)); wrong = emptyMap() }, "Software: a scraper, a script or a container, with a login of its own. Project: every chat of a project. Chat: one chat.")
            }
            val soft = d.kind == "software"
            DsSettingRow("Name", desc = if (soft) null else "Optional", stack = true, error = wrong["name"]) {
                DsSmallField(d.name, { set("name", d.copy(name = it.take(60))) }, Modifier.fillMaxWidth(), placeholder = if (soft) "insta-scraper" else "As the chat or project is called", height = dsFieldHeight())
            }
            if (!soft) {
                if (d.whoFixed) DsSettingRow("Project", value = if (d.project.isEmpty()) "None" else projectName(d.project))
                else SettingsPickRow("Project", d.project, (projects + listOfNotNull(d.project.ifEmpty { null })).distinct().map { it to projectName(it) }, { set("project", d.copy(project = it)) }, error = wrong["project"])
            }
            if (d.kind == "chat") {
                if (d.whoFixed) DsSettingRow("Chat", value = d.chatId)
                else SettingsTextRow("Chat id", d.chatId, { set("chat", d.copy(chatId = it.trim().take(80))) }, "Easier: let the chat ask with homepool_request, then approve it.", "The chat’s id", stack = true, error = wrong["chat"])
            }
            DsSettingRow("Networks it may use", desc = "With more than one, its slots spread over all of them and each slot stays on one exit. A login can pin one with user@network.", stack = true, error = wrong["nets"]) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S4), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    for (n in ov.networks) DsCheckbox(n.id in d.networks, { on -> set("nets", d.copy(networks = if (on) d.networks + n.id else d.networks - n.id)) }, label = n.name)
                }
            }
            DsSettingSwitch("Fall back to the server", d.fallback, { set("fallback", d.copy(fallback = it)) }, desc = "When none of its networks is up. Off: with no exit up, connections are refused rather than quietly leaving from the server.")
            DsSettingRow("Expires", desc = if (d.expires.isEmpty()) "Never: until you revoke it." else null, stack = true, error = wrong["expires"]) {
                val days = @Composable { m: Modifier -> DsSegmented(HP_QUICK.map { it.second }, quick, { i -> quick = i; set("expires", d.copy(expires = hpQuick(HP_QUICK[i].first, System.currentTimeMillis()))) }, m, fill = phone) }
                val exact = @Composable { m: Modifier -> DsWhenField(d.expires, { v -> quick = if (v.isEmpty()) HP_QUICK.lastIndex else -1; set("expires", d.copy(expires = v)) }, DsWhenKind.DateTime, "Expires", m, min = today, optional = true) }
                if (phone) Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) { days(Modifier.fillMaxWidth()); exact(Modifier.fillMaxWidth()) }
                else Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) { days(Modifier); exact(Modifier.weight(1f)) }
            }
            SettingsNumberRow("Data cap per day", d.cap, { set("cap", d.copy(cap = it.take(7))) }, "MB a day", desc = "Empty: no cap")
            SettingsNumberRow("Slots", d.slots, { set("slots", d.copy(slots = it.take(2))) }, "", desc = "Identities that should each keep one exit (one per account), from 0 to 32", error = wrong["slots"])
            if (soft) {
                DsSettingSwitch("Port block", d.block, { set("block", d.copy(block = it)) }, desc = "For software that cannot send a proxy login (Chromium with SOCKS): ports of its own, with no login.")
                if (d.block) SettingsTextRow("Who may use the ports", d.from, { set("from", d.copy(from = it.take(300))) }, "Docker network names, loopback, or address ranges. Nothing else can.", "homepool, loopback, 172.21.0.0/16", stack = true)
            }
        }
    }
}

/** One name (a network's, a node's): the field and the buttons; nothing is saved empty. It stays until [onSave] has come back; [onDone] closes it after a yes. */
@Composable
fun HpNameForm(label: String, initial: String, confirm: String, onCancel: () -> Unit, placeholder: String = "", send: FormSend = rememberFormSend(), onDone: () -> Unit = onCancel, onSave: suspend (String) -> Unit) {
    var name by remember { mutableStateOf(initial) }
    var tried by remember { mutableStateOf(false) }
    SettingsFormBody(confirm, { tried = true; if (name.isNotBlank()) send.go(onDone) { onSave(name.trim()) } }, onCancel, send.busy, send.error) {
        SettingsField(label, error = if (tried && name.isBlank()) "A name is required" else null) {
            FormInput(name, { name = it.take(60) }, placeholder = placeholder, error = if (tried && name.isBlank()) "A name is required" else null)
        }
    }
}

/** [HpNameForm] in its dialog. */
@Composable
fun HpNameDialog(title: String, initial: String, confirm: String, onClose: () -> Unit, placeholder: String = "", description: String? = null, onSave: suspend (String) -> Unit) {
    val send = rememberFormSend()
    FormDialog(title, onClose, send.busy, description) { leave -> HpNameForm("Name", initial, confirm, leave, placeholder, send, onDone = onClose, onSave = onSave) }
}

/** The networks a node can be in: none (it carries nothing), or one of the owner's. */
@Composable
fun HpNetworkSelect(own: List<HpNetwork>, value: String, onPick: (String) -> Unit, modifier: Modifier = Modifier) {
    DsSelect(
        value, listOf(DsOption("", "Not in a network", "Carries nothing until it is in one", icon = "minus")) + own.map { DsOption(it.id, it.name, icon = "network") },
        onPick, modifier.fillMaxWidth(), height = dsFieldHeight(),
    )
}

/** The first of the owner's networks a new node goes in: Home where there is one. */
fun hpFirstNetwork(own: List<HpNetwork>): String = own.firstOrNull { it.id == "home" }?.id ?: own.firstOrNull()?.id.orEmpty()

/** A node for a PC, a friend's line or a box with Docker: its name and network. It stays until [onAdd] has come back. */
@Composable
fun HpNodeForm(own: List<HpNetwork>, onCancel: () -> Unit, send: FormSend = rememberFormSend(), onDone: () -> Unit = onCancel, onAdd: suspend (String, String) -> Unit) {
    var name by remember { mutableStateOf("") }
    var net by remember { mutableStateOf(hpFirstNetwork(own)) }
    var tried by remember { mutableStateOf(false) }
    SettingsFormBody("Make node", { tried = true; if (name.isNotBlank()) send.go(onDone) { onAdd(name.trim(), net) } }, onCancel, send.busy, send.error) {
        SettingsField("Name", error = if (tried && name.isBlank()) "A name is required" else null) {
            FormInput(name, { name = it.take(60) }, placeholder = "Ali's PC, the office box", error = if (tried && name.isBlank()) "A name is required" else null)
        }
        SettingsField("Network", "A friend's line is a network of its own: add one first if it is not there.") { HpNetworkSelect(own, net, { net = it }) }
    }
}

/** This device's network, as it starts to share its connection. It stays until [onShare] has come back. */
@Composable
fun HpShareForm(own: List<HpNetwork>, onCancel: () -> Unit, send: FormSend = rememberFormSend(), onDone: () -> Unit = onCancel, onShare: suspend (String) -> Unit) {
    var net by remember { mutableStateOf(hpFirstNetwork(own)) }
    SettingsFormBody("Share", { send.go(onDone) { onShare(net) } }, onCancel, send.busy, send.error, okIcon = "share") {
        SettingsField("Network") { HpNetworkSelect(own, net, { net = it }) }
    }
}

/** This device's mobile data a day, in MB; empty or 0 for no cap. */
@Composable
fun HpCapForm(current: Int, onCancel: () -> Unit, onSave: (Int) -> Unit) {
    var cap by remember { mutableStateOf(if (current > 0) current.toString() else "") }
    Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        DsFieldLabel("MB a day")
        FormInput(cap, { cap = it }, placeholder = "No cap", digits = 6)
        Text("When it is used up the node pauses on mobile data until tomorrow; Wi-Fi goes on.", style = DsType.Meta.copy(color = DsColors.T3))
        DsAskButtons("Save", { onSave(cap.toIntOrNull() ?: 0) }, onCancel)
    }
}

