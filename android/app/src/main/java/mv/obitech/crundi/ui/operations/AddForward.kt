package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import mv.obitech.crundi.api.model.NewForward
import mv.obitech.crundi.ui.ds.dsFormCancel
import mv.obitech.crundi.ui.ds.DsFormLeave
import mv.obitech.crundi.ui.ds.DsLeave
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskButtons
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsFieldError
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsOptionTile
import mv.obitech.crundi.ui.ds.DsOptionTiles
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.shell.projectName
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.ds.DsPlanningDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The one add-forward form (spec 7c 3.12: Forwards has no screen of its own; Info, Services and Docker add one
 * here): the port, a name, the address (a name of its own or a path), the project it serves, Public (asked
 * first) and Warn me. In a DsDialog, a sheet on the phone. The web's addForward in crundi-info.js, with Android's
 * Warn me and the reason a subdomain cannot be chosen.
 */

/** What the add-forward form starts from, and what it offers. */
@Immutable
data class ForwardForm(
    /** The subdomains' domain ("dev.faruhaan.com"); "" when this server has none. */
    val domain: String = "",
    /** A subdomain can be made (a domain with its certificate). */
    val subdomains: Boolean = false,
    /** Why a subdomain cannot be chosen, in the server's words, when it cannot. */
    val subdomainWhy: String? = null,
    /** The projects a forward can serve (aliases), with their names; empty leaves the Project field out. */
    val projects: List<String> = emptyList(),
    val projectNames: Map<String, String> = emptyMap(),
    /** The project chosen at first ("" for none). */
    val project: String = "",
    val port: Int? = null,
    /** The port is the service's own: shown, not typed. */
    val fixedPort: Boolean = false,
    val name: String = "",
    /** "subdomain" or "path" at first; null takes a subdomain where one can be made. */
    val mode: String? = null,
    val public: Boolean = false,
    /** Offer "Warn me if it goes down" (watch). */
    val watch: Boolean = true,
    /** A name must be given (a service's address); else the server picks one. */
    val nameRequired: Boolean = false,
    val okLabel: String = "Add",
)

/** A forward's name: small letters, digits and hyphens, at most 32, not starting or ending with a hyphen. */
val FORWARD_NAME = Regex("^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$")

/** What is wrong with the port and the name as typed (null where nothing is). */
data class ForwardFormErrors(val port: String? = null, val name: String? = null) {
    val ok: Boolean get() = port == null && name == null
}

fun forwardFormErrors(port: String, name: String, nameRequired: Boolean): ForwardFormErrors {
    val p = port.trim().toIntOrNull()
    val n = name.trim().lowercase()
    return ForwardFormErrors(
        port = if (p == null || p !in 1..65535) "Give the port to forward, 1 to 65535" else null,
        name = when {
            n.isEmpty() -> if (nameRequired) "A name is required" else null
            !FORWARD_NAME.matches(n) -> "Small letters, digits and hyphens, at most 32"
            else -> null
        },
    )
}

/** Where the address will be, in the words of its choice: "myapp.dev.faruhaan.com" or "/tunnel/myapp/". */
fun forwardAddress(mode: String, name: String, domain: String): String {
    val n = name.trim().lowercase().ifEmpty { "myapp" }
    return if (mode == "subdomain") "$n.$domain" else "/tunnel/$n/"
}

/**
 * The form itself (what a picture draws in a panel). [onCreate] gets the forward and whether to watch it; a public
 * one is asked about first. It stays, with every word, until [onCreate] has come back; what that throws is said over the
 * fields, and only a yes closes it ([onDone]).
 */
@Composable
fun AddForwardForm(form: ForwardForm, onCancel: () -> Unit, onCreate: suspend (NewForward, Boolean) -> Unit, modifier: Modifier = Modifier, busy: Boolean = false, send: FormSend = rememberFormSend(), onDone: () -> Unit = onCancel) {
    var port by remember { mutableStateOf(form.port?.toString().orEmpty()) }
    var name by remember { mutableStateOf(form.name) }
    var mode by remember { mutableStateOf(form.mode?.takeIf { it == "path" || form.subdomains } ?: if (form.subdomains) "subdomain" else "path") }
    var project by remember { mutableStateOf(form.project) }
    var public by remember { mutableStateOf(form.public) }
    var watch by remember { mutableStateOf(false) }
    var errors by remember { mutableStateOf(ForwardFormErrors()) }
    var publish by remember { mutableStateOf(false) }
    val start = remember { listOf(port, name, mode, project, public, watch) }
    DsFormLeave(DsLeave.of(busy || send.busy, start.zip(listOf(port, name, mode, project, public, watch)).filterIndexed { i, _ -> (i != 3 || form.projects.isNotEmpty()) && (i != 5 || form.watch) }))
    val cancel = dsFormCancel(onCancel)
    fun made() = NewForward(
        port = port.trim().toInt(), name = name.trim().lowercase().ifEmpty { null }, mode = mode, public = public,
        project = if (form.projects.isEmpty()) form.project.ifEmpty { null } else project,
    )
    fun create() = send.go(onDone) { onCreate(made(), watch) }
    Column(modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        send.error?.let { DsAlertLine(DsAlertTone.Bad, it, icon = "alert-circle") }
        FormField("Port on this machine", error = errors.port) {
            FormInput(port, { port = it; errors = errors.copy(port = null) }, placeholder = "3000", enabled = !form.fixedPort, error = errors.port, digits = 5)
        }
        FormField(if (form.nameRequired) "Name" else "Name (optional)", error = errors.name) {
            FormInput(name, { name = it.take(32); errors = errors.copy(name = null) }, placeholder = "myapp", error = errors.name)
        }
        FormField("Address") {
            AddressTiles(
                listOf(
                    DsOption(
                        "subdomain", "A name of its own",
                        if (form.subdomains) forwardAddress("subdomain", name, form.domain) + ". Anything works there." else form.subdomainWhy ?: "Not set up on this server",
                        enabled = form.subdomains,
                    ),
                    DsOption("path", "A path here", forwardAddress("path", name, form.domain) + ". For APIs and simple servers; a dev server may not load."),
                ),
                mode, { mode = it },
            )
        }
        if (form.projects.isNotEmpty()) FormField("Project", desc = "Its outside collaborators can open it.") {
            DsSelect(
                project, listOf(DsOption("", "None")) + form.projects.map { DsOption(it, form.projectNames[it] ?: projectName(it)) }, { project = it },
                Modifier.fillMaxWidth(), label = "Project", height = dsFieldHeight(),
            )
        }
        Column {
            DsCheckbox(public, { public = it }, label = "Public")
            // Under the label, not under the box: one choice with its words.
            Text(
                "Anyone with the address can open it, without signing in to Crundi.", style = DsType.Meta,
                modifier = Modifier.padding(start = DsPlanningDimens.CheckBox + DsPlanningDimens.CheckLabelGap),
            )
        }
        if (form.watch) DsCheckbox(watch, { watch = it }, label = "Warn me if it goes down")
        DsAskButtons(form.okLabel, {
            errors = forwardFormErrors(port, name, form.nameRequired)
            if (errors.ok) { if (public) publish = true else create() }
        }, cancel, busy = busy || send.busy)
    }
    if (publish) DsAsk(
        DsAskSpec(
            "Publish ${name.trim().lowercase().ifEmpty { "it" }}?",
            "Anyone who knows the address reaches it without signing in to Crundi. Only do this for something that has its own sign-in.",
            confirm = "Publish", danger = true,
        ),
        onOk = { publish = false; create() }, onCancel = { publish = false }, icon = "globe",
    )
}

/** The two kinds of address: side by side, on the phone one under the other, where their words fit. */
@Composable
private fun AddressTiles(options: List<DsOption>, selected: String, onSelect: (String) -> Unit) {
    if (!dsPhone()) return DsOptionTiles(options, selected, onSelect)
    Column(Modifier.fillMaxWidth().selectableGroup(), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        for (o in options) DsOptionTile(o, o.value == selected, { if (o.value != selected) onSelect(o.value) }, Modifier.fillMaxWidth(), enabled = o.enabled)
    }
}

/** What a forward is, under the dialog's title. */
internal const val ADD_FORWARD_WORDS = "A forward reaches a port on this machine by name, through Crundi."

/** The form in the design system's dialog (a sheet on the phone). [onCreate] throws when it was refused; [onDismiss] closes it, after a yes too. */
@Composable
fun AddForwardDialog(
    form: ForwardForm, onDismiss: () -> Unit, onCreate: suspend (NewForward, Boolean) -> Unit,
    title: String = if (form.port != null) "Add a forward to port ${form.port}" else "Add a forward",
) {
    val send = rememberFormSend()
    FormDialog(title, onDismiss, send.busy, description = ADD_FORWARD_WORDS) { leave ->
        AddForwardForm(form, leave, onCreate, send = send, onDone = onDismiss)
    }
}

/** A form's field: its label over it, a line under it when the label does not say enough, and what is wrong. */
@Composable
internal fun FormField(label: String, modifier: Modifier = Modifier, desc: String? = null, error: String? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxWidth()) {
        DsFieldLabel(label)
        content()
        // What is wrong takes the hint's place (UAT 7c, part 1 line 7).
        if (!desc.isNullOrEmpty() && error.isNullOrEmpty()) Text(desc, style = DsType.Meta, modifier = Modifier.padding(top = DsDimens.S1))
        if (!error.isNullOrEmpty()) DsFieldError(error, Modifier.padding(top = DsDimens.S1))
    }
}
