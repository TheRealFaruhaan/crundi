package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import mv.obitech.crundi.PhoneSettingsRoute
import mv.obitech.crundi.api.KidApi
import mv.obitech.crundi.api.KidStatus
import mv.obitech.crundi.api.model.UpdateStatus
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsListPage
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsPageDimens
import mv.obitech.crundi.ui.ds.DsRow
import mv.obitech.crundi.ui.ds.DsTwoPane
import mv.obitech.crundi.ui.ds.dsFocusRing
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.voice.CruSettingsRoute
import mv.obitech.crundi.voice.KidPageRoute
import mv.obitech.crundi.voice.PinPageRoute

/** The list's groups, in order (build spec 7c, 2.1; the web's GROUPS). */
enum class SettingsGroup(val title: String) { Server("Server"), Claude("Claude"), Cru("Cru"), Notifications("Notifications"), Access("Access"), Device("This device") }

/**
 * The pages of Settings, the web's SETTINGS_PAGES with the same ids: each opens by "settings/<id>". One with no [group]
 * is not in the list (O1): Homepool and Workers are tabs of their own, the machine and the logs are Info's; their links stay.
 */
enum class SettingsPage(val id: String, val title: String, val icon: String, val group: SettingsGroup?) {
    Server("server", "Updates", "refresh", SettingsGroup.Server),
    Config("config", "Configuration", "server", SettingsGroup.Server),
    Backup("backup", "Backup and restore", "archive", SettingsGroup.Server),
    Chats("chats", "New chats", "message-square", SettingsGroup.Claude),
    Prompt("prompt", "System prompt", "file-text", SettingsGroup.Claude),
    Skills("skills", "Skills", "book", SettingsGroup.Claude),
    General("general", "Usage and idle panes", "clock", SettingsGroup.Claude),
    Voice("voice", "Voice assistant", "mic", SettingsGroup.Cru),
    Kid("kid", "Kid mode", "smile", SettingsGroup.Cru),
    Notifications("notifications", "Notifications", "bell", SettingsGroup.Notifications),
    SignIn("signin", "Sign-in", "key", SettingsGroup.Access),
    Pin("pin", "PIN and PC lock", "lock", SettingsGroup.Access),
    Sessions("sessions", "Signed-in devices", "monitor", SettingsGroup.Access),
    Phone("phone", "Phone app", "smartphone", SettingsGroup.Access),
    Device("device", "This phone", "smartphone", SettingsGroup.Device),
    Homepool("homepool", "Homepool", "homepool", null),
    Workers("workers", "Workers", "workers", null),
    Machine("machine", "This machine", "hard-drive", null),
    Logs("logs", "Server logs", "file-text", null),
    ;

    val route: String get() = "settings/$id"

    companion object {
        /** The page at [route] ("settings/voice"), or null. */
        fun byRoute(route: String): SettingsPage? = entries.firstOrNull { it.route == route }
        fun byId(id: String?): SettingsPage? = entries.firstOrNull { it.id == id }
    }
}

/** What the list knows: which pages this server and this person have, and the news a row carries. */
data class SettingsKnow(
    val capabilities: Set<String> = emptySet(),
    val collaborator: Boolean = false,
    val update: UpdateStatus? = null,
    val kid: KidStatus? = null,
    /** What's new can be shown again. */
    val whatsNew: Boolean = false,
) {
    /**
     * A collaborator has this phone's own settings and their own sign-ins, to sign out (the rest is the owner's, and the
     * web hides Settings from them); Kid mode and the PIN are there on a server with kid mode.
     */
    fun has(p: SettingsPage): Boolean = when {
        collaborator -> p in COLLABORATOR_PAGES
        else -> ownerHas(p)
    }

    private fun ownerHas(p: SettingsPage): Boolean = when (p) {
        SettingsPage.Kid, SettingsPage.Pin -> KidApi.KID in capabilities
        else -> p.group != null
    }

    val pages: List<SettingsPage> get() = SettingsPage.entries.filter { it.group != null && has(it) }

    /** A row's second line, only where it is news: not what the notice over the list already says (ruling 2). */
    fun news(p: SettingsPage): String? = when (p) {
        SettingsPage.Server -> update?.update?.takeIf { it.available && notice == null }?.let { "${it.current}, ${it.latest} is available" }
        SettingsPage.Kid -> kid?.takeIf { it.on }?.let { "On now" }
        SettingsPage.Pin -> kid?.takeIf { !it.pinSet }?.let { "Not set" }
        else -> null
    }

    /** The notice over the list (not a collaborator's: updates are the owner's). */
    val notice: String? get() = update?.update?.takeIf { !collaborator && it.available && it.blocker.isEmpty() }?.let { "Crundi ${it.latest} is available" }

    companion object {
        /** A collaborator's Settings: This phone, and Signed-in devices (their own, to sign out). */
        val COLLABORATOR_PAGES = setOf(SettingsPage.Sessions, SettingsPage.Device)
    }
}

/** Settings on a wide window: the page a link asked for, and the one last open, while the app is open. */
object SettingsOpen {
    var wanted by mutableStateOf<SettingsPage?>(null)
    var last: SettingsPage? = null

    /** The page the Settings tab shows now (beside its list, or in its place); null when it is not on screen. */
    var shown by mutableStateOf<SettingsPage?>(null)
        internal set

    /** A notice over the tabs stays away while the page that says the same is open: said once. */
    val saysKid: Boolean get() = shown == SettingsPage.Kid
    val saysBackup: Boolean get() = shown == SettingsPage.Backup
}

/** Goes to another page of Settings from inside one. */
@Composable
fun rememberSettingsOpen(): (SettingsPage) -> Unit {
    val pane = LocalSettingsPane.current
    val nav = LocalNavigator.current
    return remember(pane, nav) { { p -> if (pane != null) pane.open(p) else nav.to(p.route) } }
}

@Composable
fun SettingsRoute() {
    val app = LocalAppServices.current
    val nav = LocalNavigator.current
    val shell by app.shell.state.collectAsStateWithLifecycle()
    val update = rememberLoad { app.api.system.update() }
    val hasKid = KidApi.KID in shell.capabilities
    var kid by remember { mutableStateOf<KidStatus?>(null) }
    LaunchedEffect(app, hasKid) {
        if (!hasKid) return@LaunchedEffect
        kid = runCatching { app.api.kid.status() }.getOrNull()
        app.api.events.changes("voice-kid").collect { ev -> kid = KidStatus.of(ev.data) ?: kid }
    }
    val tour = LocalWhatsNew.current
    val scope = rememberCoroutineScope()
    val toast = rememberToast()
    val phone = dsPhone()
    var open by rememberSaveable { mutableStateOf(if (phone) null else SettingsOpen.last?.id) }
    LaunchedEffect(SettingsOpen.wanted) { SettingsOpen.wanted?.let { open = it.id; SettingsOpen.last = it; SettingsOpen.wanted = null } }
    SettingsScreen(
        // Who is signed in as the shell knows it (also before the live state, from who was here last): a collaborator's
        // list never shows, for a moment, the owner's pages.
        SettingsKnow(shell.capabilities, shell.confined, update.value.valueOrNull, kid, whatsNew = tour != null && !shell.confined),
        SettingsPage.byId(open),
        // On the phone a page is a route of its own, over the shell; on a wide window it stands beside the list.
        onPage = { p -> if (phone) nav.to(p.route) else { open = p.id; SettingsOpen.last = p } },
        onBack = { open = null },
        // The latest edition, and nothing marked seen.
        onWhatsNew = { scope.launch { if (tour?.showAgain() == false) toast("Nothing new to show for this version") } },
    ) { SettingsPageContent(it) }
}

/** A page by its own route: on the phone over the shell; on a wide window the Settings tab opens with it beside the list. */
@Composable
fun SettingsPageRoute(page: SettingsPage) {
    val nav = LocalNavigator.current
    val phone = dsPhone()
    // Decided once: turning the phone does not take the page, and what was typed in it, away.
    val alone = rememberSaveable { phone }
    if (alone || page.group == null) { SettingsPageContent(page); return }
    LaunchedEffect(Unit) { SettingsOpen.wanted = page; nav.back(); nav.area(Area.Settings) }
}

/** What each page is. */
@Composable
private fun SettingsPageContent(page: SettingsPage) = when (page) {
    SettingsPage.Server -> ServerPageRoute()
    SettingsPage.Config -> ConfigRoute()
    SettingsPage.Backup -> BackupRoute()
    SettingsPage.Chats -> ChatsRoute()
    SettingsPage.Prompt -> PromptRoute()
    SettingsPage.Skills -> SkillsRoute()
    SettingsPage.General -> GeneralRoute()
    SettingsPage.Voice -> CruSettingsRoute()
    SettingsPage.Kid -> KidPageRoute()
    SettingsPage.Notifications -> NotificationsRoute()
    SettingsPage.SignIn -> SignInRoute()
    SettingsPage.Pin -> PinPageRoute()
    SettingsPage.Sessions -> SessionsRoute()
    SettingsPage.Phone -> PhonePageRoute()
    SettingsPage.Device -> PhoneSettingsRoute()
    SettingsPage.Homepool -> HomepoolRoute()
    SettingsPage.Workers -> WorkersRoute()
    // Parts of Info since spec 7c (3.12); their old links keep working.
    SettingsPage.Machine -> LocalNavigator.current.let { nav -> InfoRoute(onBack = { nav.back() }) }
    SettingsPage.Logs -> LocalNavigator.current.let { nav -> InfoRoute(InfoJump.Log, onBack = { nav.back() }) }
}

/**
 * Settings (build spec 7c, 2.1): the list of its pages and the one that is open, side by side from 760, one at a time
 * under it. With both, something is always beside the list: the first page until one is chosen.
 */
@Composable
fun SettingsScreen(
    know: SettingsKnow, open: SettingsPage? = null, onPage: (SettingsPage) -> Unit = {}, onBack: () -> Unit = {}, onWhatsNew: () -> Unit = {},
    page: @Composable (SettingsPage) -> Unit = {},
) = DsTheme {
    SettingsGuarded { guard ->
        val pages = know.pages
        val shown = open?.takeIf { it in pages }
        val go = remember(guard, onPage) { { p: SettingsPage -> guard.leave { onPage(p) } } }
        val beside = @Composable { p: SettingsPage, both: Boolean ->
            DisposableEffect(p) { SettingsOpen.shown = p; onDispose { if (SettingsOpen.shown == p) SettingsOpen.shown = null } }
            val pane = remember(both, go, onBack) { SettingsPane(if (both) null else onBack, go) }
            CompositionLocalProvider(LocalSettingsPane provides pane) { page(p) }
        }
        DsTwoPane(
            shown, onBack, Modifier.background(DsColors.Bg0), listWidth = DsPageDimens.ListWSettings, none = { beside(pages.first(), true) },
            list = { both -> SettingsList(know, pages, if (both) shown ?: pages.first() else null, both, go, onWhatsNew) },
            detail = { p, both -> beside(p, both) },
        )
    }
}

@Composable
private fun SettingsList(know: SettingsKnow, pages: List<SettingsPage>, current: SettingsPage?, both: Boolean, onPage: (SettingsPage) -> Unit, onWhatsNew: () -> Unit) {
    val phone = dsPhone()
    Column(Modifier.fillMaxSize().background(if (both) DsColors.Bg1 else DsColors.Bg0)) {
        if (phone) DsPageBar("Settings")
        DsListPage(Modifier.weight(1f), inColumns = both) {
            know.notice?.let { text ->
                item("news") {
                    DsAlertLine(
                        DsAlertTone.Info, text, Modifier.padding(horizontal = if (phone) DsDimens.S3 else 0.dp).padding(top = if (phone) DsDimens.S3 else 0.dp, bottom = DsDimens.S2),
                        icon = "download", actionLabel = "Open", onAction = { onPage(SettingsPage.Server) },
                    )
                }
            }
            for (g in SettingsGroup.entries) {
                val inIt = pages.filter { it.group == g }
                if (inIt.isEmpty()) continue
                // A group of one page with the same name would say it twice.
                item("g:" + g.name) { GroupName(if (inIt.size == 1 && inIt[0].title == g.title) "" else g.title) }
                for (p in inIt) item(p.id) { PageRow(p.icon, p.title, know.news(p), p == current, both, first = p == inIt[0]) { onPage(p) } }
            }
            if (know.whatsNew) {
                item("g:last") { GroupName("") }
                item("whatsnew") { PageRow("star", "What’s new", null, false, both, first = true, onWhatsNew) }
            }
        }
    }
}

/** A group's name in the list: 12 --t3 over its rows; without words the space alone. */
@Composable
private fun GroupName(text: String) {
    if (text.isEmpty()) { Spacer(Modifier.height(DsDimens.S3)); return }
    Text(
        text, style = DsType.Meta,
        modifier = Modifier.fillMaxWidth().padding(horizontal = if (dsPhone()) DsDimens.S4 else DsDimens.RowPadH).padding(top = DsDimens.S3, bottom = DsDimens.S1).semantics { heading() },
    )
}

/**
 * A page in the list: a row of 32 beside the page (44 with a second line), or the phone's row of 56 (the web's st-row):
 * its icon 18 at 16 from the edge, a hairline over every row but the group's [first], a chevron.
 */
@Composable
private fun PageRow(icon: String, title: String, news: String?, on: Boolean, both: Boolean, first: Boolean, onClick: () -> Unit) {
    if (both || !dsPhone()) DsRow(
        title, lead = { DsIcon(icon, size = DsPageDimens.NavIcon) }, sub = news, subBelow = !news.isNullOrEmpty(), selected = on, onClick = onClick,
        minHeight = if (news.isNullOrEmpty() || dsPhone()) null else DsDimens.Touch, trailing = if (both) null else { { Chevron(DsPageDimens.SetChevron) } },
    )
    else {
        val src = remember { MutableInteractionSource() }
        val pressed by src.collectIsPressedAsState()
        val focused by src.collectIsFocusedAsState()
        if (!first) Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
        Row(
            Modifier.fillMaxWidth().heightIn(min = DsPageDimens.SetMinPhone).background(if (pressed) DsColors.Bg2 else Color.Transparent)
                .dsFocusRing(focused, SquareRow, inside = true).clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick)
                .padding(horizontal = DsDimens.S4, vertical = DsDimens.S2),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3),
        ) {
            DsIcon(icon, size = DsDimens.IconSheet, tint = DsColors.T2)
            Column(Modifier.weight(1f)) {
                Text(title, style = DsType.SheetRow, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (!news.isNullOrEmpty()) Text(news, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Chevron(DsDimens.Icon)
        }
    }
}

private val SquareRow = RoundedCornerShape(0)

@Composable
private fun Chevron(size: Dp) = DsIcon("chevron-right", size = size, tint = DsColors.T3)
