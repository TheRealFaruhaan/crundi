package mv.obitech.crundi.api

import android.content.SharedPreferences
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onStart
import kotlinx.coroutines.flow.shareIn
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.Approvals
import mv.obitech.crundi.api.model.CollabInfo
import mv.obitech.crundi.api.model.ServerState
import mv.obitech.crundi.api.model.Usage
import mv.obitech.crundi.api.model.Widget
import mv.obitech.crundi.api.model.WidgetChip
import mv.obitech.crundi.ui.shell.AccessGlance
import mv.obitech.crundi.ui.shell.DotState
import mv.obitech.crundi.ui.panels.chipText
import mv.obitech.crundi.ui.panels.chipTone
import mv.obitech.crundi.ui.shell.Connection
import mv.obitech.crundi.ui.shell.FactoryMark
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.ProjectSummary
import mv.obitech.crundi.ui.shell.ShellChip
import mv.obitech.crundi.ui.shell.ShellData
import mv.obitech.crundi.ui.shell.ShellSource
import mv.obitech.crundi.ui.shell.TelegramState
import mv.obitech.crundi.ui.shell.UsageGlance

/**
 * The shell's data from the live stream: the project list (state.projects,
 * with each project's dot), the connection badge, the approvals count and
 * the usage backdrop, the Panels count (top-bar chips) and the tab badges
 * (factories waiting, secret requests, settings = -1 for an update). The current project is remembered per server in
 * [prefs] under [key].
 */
@OptIn(ExperimentalCoroutinesApi::class)
class LiveShellSource(
    private val client: CrundiClient,
    private val serverHost: String,
    private val username: String,
    private val prefs: SharedPreferences?,
    private val key: String,
    /** The server's version and capabilities from its handshake (ShellData.serverVersion, capabilities). */
    private val about: () -> Pair<String, Set<String>> = { "" to emptySet() },
    scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default),
) : ShellSource {
    private val chosen = MutableStateFlow(prefs?.getString(key, null))
    /** The worktree open in the chosen project: (its alias, its project), kept with it. */
    private val wtKey = "$key.wt"
    private val chosenWt = MutableStateFlow(prefs?.getString(wtKey, null)?.split('\n')?.takeIf { it.size == 2 }?.let { it[0] to it[1] })
    /**
     * Worktree counts the `worktrees` event gave (`count`): the arrow of a project never read too, nothing read.
     * Each with the [LiveEvents.stateSeq] it came after: the newest of it and the state wins, so a later state
     * (or a new connection, a sign-out) overtakes it; another server is another source.
     */
    private val counts = MutableStateFlow<Map<String, Pair<Int, Int>>>(emptyMap())
    private val picked = combine(chosen, chosenWt, counts, client.events.stateSeq) { p, w, c, seq ->
        Triple(p, w, c.mapNotNull { (k, v) -> v.first.takeIf { v.second == seq }?.let { k to it } }.toMap())
    }

    /** Who was signed in here last, kept with the project: null when never seen. */
    private val roleKey = "$key.collab"
    private fun remembered(): Boolean? = prefs?.takeIf { it.contains(roleKey) }?.getBoolean(roleKey, false)

    override fun signedInCollaborator(): Boolean = client.events.lastState?.let { it.role == "collaborator" } ?: (remembered() == true)

    private val base = combine(
        combine(client.events.state, client.events.approvals, client.events.usage, client.status, picked) { st, ap, us, status, pick -> build(st, ap, us, status, pick.first, pick.second, pick.third) },
        client.events.secretRequests,
    ) { d, secrets -> if (secrets.isEmpty()) d else d.copy(tabBadges = d.tabBadges + ("secrets" to secrets.size)) }
        .shareIn(scope, SharingStarted.WhileSubscribed(5_000), replay = 1)

    /**
     * The top bar's widget chips: open panels placed as top-bar chips in the
     * current project (and global ones), each with its live value. Fetched
     * again when the widget list or a widget's document changes (`widget` events
     * of kind list or doc), and a chip's value when its data changes (kind data).
     */
    private val panels: Flow<List<ShellChip>> = base.map { it.currentProject ?: "" }.distinctUntilChanged().flatMapLatest { p ->
        channelFlow {
            // The chips and what each reads its value from, as the last list said.
            var specs = chipSpecs(p)
            var now = chips(p, specs)
            send(now)
            client.events.changes("widget").collect { e ->
                when (e.data.str("kind")) {
                    "list", "doc" -> { specs = chipSpecs(p); now = chips(p, specs); send(now) }
                    // One chip's data changed: fetch that chip's value alone (a widget may push often).
                    "data" -> now.indexOfFirst { it.id == e.id }.takeIf { it >= 0 }?.let { i ->
                        val src = e.data.str("source")
                        val spec = specs.firstOrNull { it.id == e.id }?.chip
                        if (spec == null || spec.source.isEmpty() || (src != null && src != spec.source)) return@let
                        val raw = chipSource(p, now[i].id, spec) ?: return@let
                        val next = now[i].copy(value = chipText(raw, spec.path), tone = chipTone(spec.tone, spec.source, raw))
                        if (next != now[i]) { now = now.toMutableList().also { it[i] = next }; send(now) }
                    }
                }
            }
        }
    }.distinctUntilChanged().onStart { emit(emptyList()) }

    /** A Crundi update is available: the Settings tab's dot. Asked on start and every 30 minutes (owner only; anyone else gets false). */
    private val updateAvailable: Flow<Boolean> = flow {
        while (true) {
            emit(runCatching { client.system.update().update.available }.getOrDefault(false))
            delay(UPDATE_EVERY_MS)
        }
    }.onStart { emit(false) }

    /**
     * The inbox's unread count (capability "inbox"): asked whenever the event
     * stream (re)connects, which coming back to the app does, then followed
     * from its `inbox` events. 0 from a server without an inbox.
     */
    private val inboxUnread: Flow<Pair<Int, String?>> = base.map { InboxApi.supported(it.capabilities) }.distinctUntilChanged().flatMapLatest { has ->
        if (!has) flowOf<Pair<Int, String?>>(0 to null) else channelFlow<Pair<Int, String?>> {
            // With each event, the newest message's first line: the project name's flash says it (3.1).
            var latest: String? = null
            launch { client.events.changes(InboxEvent.NAME).collect { e -> InboxEvent.parse(e.data)?.let { ev -> ev.item?.let { latest = it.headline }; send(ev.unread to latest) } } }
            client.events.status.collect { st -> if (st == LiveStatus.Connected) runCatching { client.inbox.unread() }.getOrNull()?.let { send(it to latest) } }
        }
    }.onStart { emit(0 to (null as String?)) }

    /**
     * The Telegram bot (Q8): GET /api/status now and every 15 s while the shell is shown, as the web's
     * updateTgBadge. A poll, not a redraw: the value only changes the screen when the answer changes
     * (distinctUntilChanged). A collaborator, or a failed call, leaves it unknown (null).
     */
    private val telegram: Flow<TelegramState?> = flow<TelegramState?> {
        while (true) {
            runCatching { client.system.status() }.getOrNull()?.let { s ->
                emit(TelegramState(s.telegramConfigured, s.botConnected, s.botUsername))
            }
            delay(TELEGRAM_EVERY_MS)
        }
    }.distinctUntilChanged().onStart { emit(null) }

    /** The projects' mode (GET /api/projects/config), asked once: Remove project is offered in multi mode only. */
    private val multi: Flow<Boolean> = flow { emit(runCatching { client.projects.config().mode != "single" }.getOrDefault(true)) }.onStart { emit(true) }

    override val state: StateFlow<ShellData> = combine(
        combine(base, panels, updateAvailable, inboxUnread) { d, n, upd, inbox ->
            d.copy(chips = n, tabBadges = if (upd) d.tabBadges + ("settings" to -1) else d.tabBadges, inboxUnread = inbox.first, inboxLatest = inbox.second)
        },
        telegram, multi,
    ) { d, tg, m -> d.copy(telegram = tg, multiProject = m) }.stateIn(scope, SharingStarted.WhileSubscribed(5_000), ShellData(serverHost = serverHost, username = username, connection = Connection.Reconnecting, collaborator = remembered() == true, roleKnown = remembered() != null))

    /** The open panels of [project] placed as top-bar chips. */
    private suspend fun chipSpecs(project: String): List<Widget> =
        runCatching { client.widgets.list(project).filter { it.isChip } }.getOrDefault(emptyList())

    /** One chip's source value, null when it names none or it cannot be read now. */
    private suspend fun chipSource(project: String, id: String, c: WidgetChip?): kotlinx.serialization.json.JsonElement? =
        if (c == null || c.source.isEmpty()) null else runCatching { client.widgets.data(project, id, c.source).data[c.source]?.value }.getOrNull()

    /** The chips, each with its value as the chip shows it ("" while it has none) and its dot's tone when it names one. */
    private suspend fun chips(project: String, specs: List<Widget>): List<ShellChip> = specs.map { w ->
        val c = w.chip
        val v = chipSource(project, w.id, c)
        ShellChip(
            w.id, w.title, c?.label?.ifEmpty { null } ?: w.title,
            if (c == null || c.source.isEmpty()) "" else chipText(v, c.path), w.needsGrant,
            tone = c?.let { chipTone(it.tone, it.source, v) },
            live = w.chipLive && !w.needsGrant,
            native = w.isNative && w.chipLive && !w.needsGrant,
        )
    }

    override fun selectProject(alias: String) = selectWorktree(null, alias)

    override fun selectWorktree(alias: String?, project: String) {
        chosen.value = project
        chosenWt.value = alias?.let { it to project }
        prefs?.edit()?.putString(key, project)?.apply { if (alias == null) remove(wtKey) else putString(wtKey, "$alias\n$project") }?.apply()
    }

    override fun refresh() = client.reconnect()

    /**
     * The `worktrees` event's `count` for [project] (step 3): its arrow drawn from it, nothing read, until a
     * newer state ([seq], the event's [ServerEvent.seq], is overtaken). Counts of older states are dropped.
     */
    fun worktreeCount(project: String, n: Int, seq: Int = client.events.stateSeq.value) {
        counts.update { m -> m.filterValues { it.second >= seq } + (project to (n to seq)) }
    }

    private fun build(st: ServerState?, ap: Approvals, us: Usage?, status: LiveStatus, pick: String?, wt: Pair<String, String>? = null, told: Map<String, Int> = emptyMap()): ShellData {
        val projects = st?.projects.orEmpty().map { p ->
            val svcs = st?.servicesOf(p.alias).orEmpty()
            val runs = st?.factoryRuns.orEmpty().filter { it.project.equals(p.alias, true) }
            val mine = st?.terminals.orEmpty().filter { it.project.equals(p.alias, true) }
            ProjectSummary(
                p.alias, p.label, p.path, dotOf(st?.projectState(p.alias)), p.icon.ifEmpty { null },
                liveService = svcs.any { it.running }, hasService = svcs.isNotEmpty(),
                servicesRunning = svcs.count { it.running }, servicesTotal = svcs.size,
                iconSource = p.iconSource, iconFoundAt = p.iconFoundAt, registered = p.registered,
                parkedOnly = mine.isNotEmpty() && mine.all { it.isParked } && svcs.none { it.running },
                worktrees = if (st?.role == "collaborator") 0 else told[p.alias] ?: p.worktrees,
                scheduled = st?.scheduled.orEmpty().any { it.equals(p.alias, true) },
                factory = when {
                    runs.any { needsYou(it.status, it.waitingOn) } -> FactoryMark.Needs
                    runs.isNotEmpty() -> FactoryMark.Running
                    else -> null
                },
            )
        }
        val server = runCatching(about).getOrDefault("" to emptySet())
        val waiting = st?.factoryRuns.orEmpty().count { needsYou(it.status, it.waitingOn) }
        // Until the live state says who is signed in, the one who was last (so an owner sees what they always have, and
        // a collaborator is not shown, for a moment, what then goes); never seen, the shell offers only what both have.
        val collab = if (st != null) st.role == "collaborator" else remembered()
        if (st != null && remembered() != collab) prefs?.edit()?.putBoolean(roleKey, collab == true)?.apply()
        val current = pick?.takeIf { a -> projects.isEmpty() || projects.any { it.alias == a } } ?: projects.firstOrNull()?.alias
        return ShellData(
            serverHost = serverHost, username = username, connection = connectionOf(status),
            projects = projects, currentProject = current, currentWorktree = worktreeKept(wt, current, server.second, collab),
            folderDots = st?.terminals.orEmpty().mapNotNull { it.worktree?.alias }.distinct().associateWith { dotOf(st?.projectState(it)) }.filterValues { it != DotState.Idle }, approvals = ap.count, usage = glanceOnce(us),
            tabBadges = if (waiting > 0) mapOf("factories" to waiting) else emptyMap(),
            serverVersion = server.first, capabilities = server.second, collaborator = collab == true, roleKnown = collab != null, access = st?.collab?.takeIf { st.role == "collaborator" }?.let(::accessOf),
        )
    }

    /**
     * The usage glance, with the instant this sample arrived. The state is built again on every push, but
     * the meters' pace is worked out at the sample's arrival, so an unrelated push never moves the tick (rule 2).
     */
    private var lastUsage: Usage? = null
    private var lastUsageAt = 0L
    private fun glanceOnce(u: Usage?): UsageGlance? {
        if (u !== lastUsage) { lastUsage = u; lastUsageAt = System.currentTimeMillis() }
        return glance(u, lastUsageAt)
    }

    companion object {
        private const val TELEGRAM_EVERY_MS = 15_000L

        /** A factory run waiting on the person (the Factories tab's badge, the sidebar's yellow mark). */
        fun needsYou(status: String, waitingOn: String) = status == "waiting" || status == "finishing" || waitingOn == "ask" || waitingOn == "manager"

        fun dotOf(s: AgentState?): DotState = when (s) {
            AgentState.NeedsInput -> DotState.NeedsInput
            AgentState.Working -> DotState.Working
            AgentState.Waiting -> DotState.Waiting
            AgentState.Idle -> DotState.Running
            else -> DotState.Idle
        }

        fun connectionOf(s: LiveStatus): Connection = when (s) {
            LiveStatus.Connected -> Connection.Connected
            LiveStatus.Connecting, LiveStatus.Reconnecting -> Connection.Reconnecting
            LiveStatus.Offline -> Connection.Offline
            LiveStatus.Idle, LiveStatus.SignedOut -> Connection.Disconnected
        }

        private const val UPDATE_EVERY_MS = 30 * 60_000L
        private const val WEEK_MS = 7 * 24 * 3600_000L
        private const val FIVE_H_MS = 5 * 3600_000L

        /**
         * The worktree kept open in [current] (F28): only from a server that has worktrees, and for its owner, so an older
         * server is never sent an @ alias. One that is no longer there closes when its list is read (CrundiApp).
         */
        internal fun worktreeKept(wt: Pair<String, String>?, current: String?, caps: Set<String>, collab: Boolean?): String? =
            wt?.takeIf { it.second == current && collab == false && mv.obitech.crundi.api.model.Worktrees.CAP in caps }?.first

        /** A collaborator's access as the web reads it: the invitation that ends soonest counts. */
        fun accessOf(c: CollabInfo): AccessGlance {
            val first = c.invitations.minByOrNull { it.expiresAt ?: 0 }
            return AccessGlance(first?.expiresAt?.takeIf { it > 0 } ?: c.expiresAt, first?.createdAt ?: 0, c.usage?.used ?: 0, c.usage?.limit ?: 0)
        }

        /** The top bar's two rows: how much is used, and how much of each window has gone by. */
        fun glance(u: Usage?, now: Long = System.currentTimeMillis()): UsageGlance? {
            if (u == null || (u.week == null && u.fiveHour == null)) return null
            fun elapsed(resetsAt: Long, window: Long) = if (resetsAt <= 0) 0f else (1f - (resetsAt - now).toFloat() / window).coerceIn(0f, 1f)
            return UsageGlance(
                weekUsed = (u.week?.utilization ?: 0) / 100f, weekElapsed = elapsed(u.week?.resetsAtMs ?: 0, WEEK_MS),
                fiveHourUsed = (u.fiveHour?.utilization ?: 0) / 100f, fiveHourElapsed = elapsed(u.fiveHour?.resetsAtMs ?: 0, FIVE_H_MS),
                weekResetsAt = u.week?.resetsAtMs ?: 0, fiveHourResetsAt = u.fiveHour?.resetsAtMs ?: 0,
                fetchedAt = runCatching { Instant.parse(u.fetchedAt).toEpochMilli() }.getOrDefault(0L),
                arrivedAt = now,
                stale = !u.ok, error = u.error,
                hasWeek = u.week != null, hasFiveHour = u.fiveHour != null,
            )
        }
    }
}

/**
 * The main window's ties to the live client: presence while the app is in
 * front (the server holds back phone notifications for what is on screen),
 * reconnecting when it comes back, and asking to pair again when the
 * server has ended this phone's sign-in.
 */
@Composable
fun LiveClientEffects(client: CrundiClient, project: String?, host: Host) {
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner, client, project) {
        val obs = LifecycleEventObserver { _, e ->
            when (e) {
                Lifecycle.Event.ON_RESUME -> { client.setPresence(true, project); client.reconnect() }
                Lifecycle.Event.ON_PAUSE -> client.setPresence(false, project)
                else -> {}
            }
        }
        owner.lifecycle.addObserver(obs)
        if (owner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) client.setPresence(true, project)
        onDispose { owner.lifecycle.removeObserver(obs) }
    }
    val signedOut by client.signedOut.collectAsState()
    LaunchedEffect(signedOut) { if (signedOut) host.pairAgain("The server ended this phone's sign-in.") }
}
