package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.AnnotatedString
import mv.obitech.crundi.api.model.DockerForward
import mv.obitech.crundi.api.model.Forward
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsEdge
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * Forwards (spec 7c 3.12): no screen of their own, as on the web. They are a section of Info, and the old Forwards
 * screen's links open Info at it. Grouped by what is behind each (from Docker: nothing, a stopped container, a
 * running one, another program), with the old screen's help words; each row opens its address, and its "…" copies
 * it, watches it (Warn me), picks its project and removes it (asked first). Add is the shared form (AddForward.kt).
 */

/** The old Forwards screen's route: Info, at its Forwards. It is a tab, so nothing stands beside its name (the web's has no Back). */
@Composable
fun ForwardsRoute() = InfoRoute(jump = InfoJump.Forwards)

/** The group a forward is in, by what is behind it (FwdGroup, as Docker's Forwards view groups them). */
fun forwardGroup(d: DockerForward?): FwdGroup = fwdState(d).let { s -> FwdGroup.entries.firstOrNull { it.state == s } ?: FwdGroup.Unknown }

/** The form as Info offers it: every project to pick, the one open chosen. */
fun infoForwardForm(state: InfoState) = ForwardForm(
    domain = state.domain, subdomains = state.subdomains, subdomainWhy = state.subdomainWhy,
    projects = state.projects.map { it.alias }, projectNames = state.projects.associate { it.alias to it.label },
    project = state.project?.project?.alias.orEmpty(),
)

/** Info's Forwards: the rows by group, and Add. [modifier] marks where it starts (Info opens there from the old links). */
@Composable
fun ForwardsGroup(state: InfoState, events: InfoEvents, modifier: Modifier = Modifier) {
    var adding by remember { mutableStateOf(false) }
    val list = state.forwards.valueOrNull
    InfoSection("Forwards", modifier, count = list?.size?.takeIf { it > 0 }?.toString(), end = {
        DsButton("Add", { adding = true }, variant = DsButtonVariant.Ghost, small = true)
    }) {
        when (val l = state.forwards) {
            Load.Loading -> DsLoading(fill = false)
            is Load.Failed -> InfoNotLoaded("the forwards", l.message, events.onRetryForwards)
            is Load.Ready -> if (l.value.isEmpty()) InfoEmpty(
                "No forwards", "share", "A forward reaches a port on this machine by name, through Crundi: for a container, or for anything else listening here.",
                action = "Add a forward", onAction = { adding = true },
            ) else {
                val grouped = l.value.groupBy { forwardGroup(state.behind[it.host]) }
                for (g in FwdGroup.entries) {
                    val rows = grouped[g] ?: continue
                    Column {
                        // Without Docker's word there is one plain list, with no heads.
                        if (g != FwdGroup.Unknown || grouped.size > 1) {
                            DsSectionHead(g.title, count = "${rows.size}")
                            if (g.help != null) Text(g.help, style = DsType.Desc, modifier = Modifier.padding(bottom = DsDimens.S2))
                        }
                        DsListCard(null) { for (f in rows) ForwardRow(f, state.behind[f.host], state, events) }
                    }
                }
            }
        }
    }
    if (adding) AddForwardDialog(infoForwardForm(state), onDismiss = { adding = false }, onCreate = events.onAddForward)
}

/** A forward: its dot (what is behind it), name, port and project; its address and container as links; the "…". */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ForwardRow(f: Forward, d: DockerForward?, state: InfoState, events: InfoEvents) {
    var menu by remember { mutableStateOf(false) }
    var pick by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf(false) }
    val busy = state.busy == f.host
    val wait = if (busy) "Working on it…" else null
    val ill = d?.container?.health == "unhealthy"
    val kind = when (fwdState(d)) { "container" -> if (ill) DsDotKind.Warn else DsDotKind.Ok; "stopped" -> DsDotKind.Bad; "orphaned" -> DsDotKind.Warn; else -> DsDotKind.Idle }
    DsListRow(
        f.host, Modifier.dsEdge(top = true),
        sub = listOfNotNull("port ${f.port}", if (f.mode == "path") "path" else "subdomain", f.project.ifEmpty { null }?.let(state::projectName), f.description.ifEmpty { null }).joinToString(" · "),
        lead = { DsStatusDot(kind, label = forwardGroup(d).title) },
        rt = listOfNotNull(if (f.watch) AnnotatedString("watched") else null),
        onClick = if (f.url.isNotEmpty()) ({ events.onOpenUrl(f.url) }) else null, onLongClick = { menu = true }, onClickLabel = "Open ${f.url}",
        more = {
            FlowRow(Modifier.padding(top = DsDimens.S1), horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                if (f.public) DsTag("public", mono = false)
                if (f.url.isNotEmpty()) DkTag(f.url.removePrefix("https://").removePrefix("http://"), { events.onOpenUrl(f.url) }, "Open ${f.url}", color = DsColors.Accent)
                d?.container?.let { c -> DkTag(c.name + if (ill) " · unhealthy" else if (c.running) "" else " · stopped", color = if (c.running && !ill) DsColors.T1 else DsColors.Bad) }
            }
        },
        trailing = {
            Box {
                DsIconButton("more", "What to do with ${f.host}", { menu = true }, row = true, open = menu)
                DsActionMenu(menu, { menu = false }, title = f.host, alignEnd = true, items = dsActs(
                    listOf(
                        DsActItem("Open", icon = "external-link", why = if (f.url.isEmpty()) "It has no address yet" else null) { events.onOpenUrl(f.url) },
                        DsActItem("Copy the address", icon = "copy", why = if (f.url.isEmpty()) "It has no address yet" else null) { events.onCopy(f.url) },
                        DsActItem(if (f.watch) "Stop warning" else "Warn me if it goes down", icon = "bell", why = wait) { events.onWatch(f, !f.watch) },
                        DsActItem("Project", icon = "folder", value = f.project.ifEmpty { null }?.let(state::projectName) ?: "None", why = wait) { pick = true },
                    ),
                    listOf(DsActItem("Remove", icon = "trash", danger = true, why = wait) { ask = true }),
                ))
                DsActionMenu(pick, { pick = false }, title = "Which project does ${f.host} serve?", alignEnd = true, items = dsActs(
                    listOf(DsActItem("None", icon = "minus", ticked = f.project.isEmpty()) { events.onForwardProject(f, "") }),
                    state.projects.map { p -> DsActItem(p.label, icon = "folder", ticked = p.alias == f.project, description = "Its outside collaborators can open it") { events.onForwardProject(f, p.alias) } },
                ))
            }
        },
    )
    if (ask) DsAsk(InfoAsks.removeForward(f), onOk = { ask = false; events.onRemoveForward(f) }, onCancel = { ask = false }, icon = "trash")
}
