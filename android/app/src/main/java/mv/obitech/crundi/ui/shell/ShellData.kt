package mv.obitech.crundi.ui.shell

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.InboxApi

/** The live connection to the server, as the desktop's status badge says it. */
enum class Connection(val label: String) {
    Connected("connected"),
    Reconnecting("reconnecting"),
    Offline("offline"),
    Disconnected("disconnected"),
}

/** What a project is doing, by its most telling chat; the shell and Cru's field draw it (Shell.kt, VoiceField.kt). */
enum class DotState { Idle, Running, Working, Waiting, NeedsInput, Error }

/** One project in the switcher (from GET /api/projects; `alias` is its key everywhere). */
data class ProjectSummary(
    val alias: String,
    val name: String = alias,
    val path: String = "",
    val state: DotState = DotState.Idle,
    /** Server path of its icon (/api/project-icon?...), or null. */
    val icon: String? = null,
    /** A service of this project is running: the heartbeat mark in --ok (still: it never moves). */
    val liveService: Boolean = false,
    /** It has a service, running or not: the heartbeat, still. */
    val hasService: Boolean = false,
    /** It has an enabled schedule: the sidebar's clock. */
    val scheduled: Boolean = false,
    /** Its factory run: null, running (green) or waiting on the person (yellow). */
    val factory: FactoryMark? = null,
    /** Its services: how many there are and how many run ("2 of 3 services running"). */
    val servicesRunning: Int = 0,
    val servicesTotal: Int = 0,
    /** Where its picture comes from: "own", "found", or null for the letters (Icon…). */
    val iconSource: String? = null,
    /** A found icon's path inside the project ("assets/icon.png"). */
    val iconFoundAt: String? = null,
    /** Registered (it can be removed); an auto-discovered project cannot. */
    val registered: Boolean = true,
    /** Has only parked chats and nothing live: its rail dot is hollow (Q4). */
    val parkedOnly: Boolean = false,
    /** Its linked worktrees (capability "worktrees"; 0 from an older server, for a collaborator): over 0, the arrow. */
    val worktrees: Int = 0,
) {
    /** The two letters of the collapsed sidebar's round tile. */
    val initials: String get() = name.split(Regex("[^A-Za-z0-9]+")).filter { it.isNotEmpty() }.let { w ->
        if (w.size >= 2) "${w[0][0]}${w[1][0]}" else name.take(2)
    }.uppercase()
}

enum class FactoryMark { Running, Needs }

/**
 * The top bar's usage glance: the desktop draws two thin rows behind its top
 * bar, weekly and 5-hour, each a usage bar over a time-to-reset bar. Values
 * are 0..1; null when the server has no usage to show.
 */
data class UsageGlance(
    val weekUsed: Float,
    val weekElapsed: Float,
    val fiveHourUsed: Float,
    val fiveHourElapsed: Float,
    /** When each window resets (epoch ms, 0 = unknown): the time labels ("2h 1m"). */
    val weekResetsAt: Long = 0,
    val fiveHourResetsAt: Long = 0,
    /** When the server last read usage (epoch ms, 0 = unknown): "Updated 2 minutes ago" in the sentence and the sheet. */
    val fetchedAt: Long = 0,
    /** When this sample reached the phone (epoch ms): the meters' pace is worked out at this instant, never on a clock (rule 2). */
    val arrivedAt: Long = 0,
    /** The last refresh failed and this is the last known sample (Q7): "last known", and why in [error]. */
    val stale: Boolean = false,
    val error: String = "",
    /** Which windows the server sent: a missing one is drawn empty, "unknown" (never 0%). */
    val hasWeek: Boolean = true,
    val hasFiveHour: Boolean = true,
)

/** The Telegram bot as /api/status says it (Q8): shown only while [configured]; "Telegram offline" while not [connected]. */
data class TelegramState(val configured: Boolean, val connected: Boolean, val username: String = "")

/** Everything the shell (top bar, tabs, project drawer) shows. */
data class ShellData(
    val serverHost: String = "",
    val username: String = "",
    val connection: Connection = Connection.Disconnected,
    val projects: List<ProjectSummary> = emptyList(),
    val currentProject: String? = null,
    /**
     * A worktree of [currentProject] is open (its alias, from the server; never taken apart): its own workbench, Files,
     * Git, services and terminals; the project's tabs stay [currentProject]'s (next-4.md E).
     */
    val currentWorktree: String? = null,
    /** Each worktree's dot from its own chats, by its alias (only those with one): the rows under a project. */
    val folderDots: Map<String, DotState> = emptyMap(),
    /** Things waiting on the person (permission requests, questions, factory waits): the top bar's counter. */
    val approvals: Int = 0,
    val usage: UsageGlance? = null,
    /** Counts on tabs, by area key: factories waiting on the person, secret requests; -1 is a dot (settings: an update). */
    val tabBadges: Map<String, Int> = emptyMap(),
    /** The widget chips themselves, in the server's order (Q23): the top bar shows them, More lists them. */
    val chips: List<ShellChip> = emptyList(),
    /** What the server said of itself in its handshake ("" and empty until known): for hiding what an older server cannot do. */
    val serverVersion: String = "",
    val capabilities: Set<String> = emptySet(),
    /** Unread items in Crundi's inbox: the bottom bar's and the rail's Inbox count. */
    val inboxUnread: Int = 0,
    /** The newest inbox message's first line, once one has come while the app is open: the name's flash says it. */
    val inboxLatest: String? = null,
    /** The Telegram bot, null until known or for a collaborator. */
    val telegram: TelegramState? = null,
    /** The projects are registered by hand (multi mode): Remove project is offered (the web's canRemove). */
    val multiProject: Boolean = true,
    /** Signed in as an outside collaborator, not the owner. */
    val collaborator: Boolean = false,
    /**
     * Who is signed in is known (the first live state has come, or who was signed in here last). Until then the shell offers only what both have
     * ([confined]): the projects come with that same state, so an owner's tabs change then anyway, and a
     * collaborator is never shown, for a moment, a tab that then goes.
     */
    val roleKnown: Boolean = true,
    /** A collaborator's own access, in place of [usage]; null for the owner and on a server that does not say. */
    val access: AccessGlance? = null,
) {
    val project: ProjectSummary? get() = projects.firstOrNull { it.alias == currentProject }
    /** The folder on show: the open worktree's alias, else the project's. Files, Git, Terminals, Services and the workbench read it. */
    val currentFolder: String? get() = currentWorktree ?: currentProject
    /** Worktrees are shown at all: the server has them and the owner is signed in. An older server: nothing extra. */
    val hasWorktrees: Boolean get() = !confined && mv.obitech.crundi.api.model.Worktrees.CAP in capabilities
    /** Offered only what a collaborator is: one is signed in, or who is signed in is not known yet. */
    val confined: Boolean get() = collaborator || !roleKnown
    /**
     * The mark opens Cru: the server has the voice assistant (or its capabilities are not known yet), and the owner is
     * signed in. Cru is the owner's: for a collaborator, or before it is known who is signed in, the mark is the logo.
     */
    val cruOffered: Boolean get() = !confined && (capabilities.isEmpty() || mv.obitech.crundi.api.VoiceApi.CAPABILITY in capabilities)
    /** The server has an inbox (capability "inbox"): the drawer shows its envelope. It is the owner's. */
    val hasInbox: Boolean get() = !confined && InboxApi.supported(capabilities)
}

/**
 * Where the shell's data comes from. The API engineer implements this over
 * the API client; tests and previews use [StaticShellSource].
 */
interface ShellSource {
    val state: StateFlow<ShellData>
    /** Pick the current project (remembered per server). */
    fun selectProject(alias: String)
    /** Open a worktree of [project] by its alias (null: the project itself), remembered per server. */
    fun selectWorktree(alias: String?, project: String) { selectProject(project) }
    /** Fetch again (pull to refresh, coming back to the app). */
    fun refresh() {}
    /** Signed in as a collaborator, as far as is known now (also with no screen watching [state]): Cru is not theirs. */
    fun signedInCollaborator(): Boolean = state.value.collaborator
}

/** Fixed data: for screenshot tests, previews, and until a server is connected. */
class StaticShellSource(initial: ShellData) : ShellSource {
    private val flow = MutableStateFlow(initial)
    override val state: StateFlow<ShellData> = flow
    override fun selectProject(alias: String) { flow.value = flow.value.copy(currentProject = alias, currentWorktree = null) }
    override fun selectWorktree(alias: String?, project: String) { flow.value = flow.value.copy(currentProject = project, currentWorktree = alias) }
}

/**
 * The app's services, handed down the tree. One object per paired server
 * session, built by AppGraph; screens get what they need with
 * `LocalAppServices.current`: the shell's data, and [api], the one client
 * for the server (see shared/api.md). Tests build one over a FakeTransport.
 */
interface AppServices {
    val shell: ShellSource
    val api: CrundiClient
    /** The worktrees under each project (next-4.md); null where there are none (tests, previews). */
    val worktrees: WorktreesStore? get() = null
}

val LocalAppServices = staticCompositionLocalOf<AppServices> { error("CrundiTheme content needs LocalAppServices (see AppGraph)") }

/** Opens what waits for the owner (the approvals list); null where there is none. */
val LocalOpenApprovals = staticCompositionLocalOf<(() -> Unit)?> { null }

/** The projects' names by their aliases, for a screen that has only the alias of one ([projectName]). */
val LocalProjectNames = androidx.compose.runtime.compositionLocalOf<Map<String, String>> { emptyMap() }

fun List<ProjectSummary>.names(): Map<String, String> = associate { it.alias to it.name.ifEmpty { it.alias } }

/** A project is called by its name, never its alias (owner, 24 Dec); one that is no longer here by the alias kept of it. */
fun Map<String, String>.nameOf(alias: String): String = this[alias] ?: entries.firstOrNull { it.key.equals(alias, ignoreCase = true) }?.value ?: alias

@androidx.compose.runtime.Composable
fun projectName(alias: String): String = LocalProjectNames.current.nameOf(alias)

/**
 * A widget chip in the top bar (Q23; phase 6's wf-chip): the widget's [title] (its name in More and to a screen
 * reader), the chip's own [label] and its live [value] (mono), its dot's [tone] when the widget names one, and
 * [approve] while the widget waits for the person's approval.
 */
@Immutable
data class ShellChip(
    val id: String,
    val title: String,
    val label: String = title,
    val value: String = "",
    val approve: Boolean = false,
    val tone: mv.obitech.crundi.ui.panels.WidgetTone? = null,
    /** The widget draws its own face in the top bar (chipLive, not waiting for approval): a tablet shows it there. */
    val live: Boolean = false,
    /** Its face is a native widget's chip.view (widgets-native): the phone's More row shows it in place of the value. */
    val native: Boolean = false,
)
