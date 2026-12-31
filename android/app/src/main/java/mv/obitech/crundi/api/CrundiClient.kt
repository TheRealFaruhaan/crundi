package mv.obitech.crundi.api

import android.content.Context
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.flow.mapNotNull
import kotlinx.coroutines.flow.runningFold
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import mv.obitech.crundi.Api
import mv.obitech.crundi.Server
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.ServerLog

/**
 * The one client for one Crundi server: every HTTP call, the live event
 * stream, the WebSocket (chats, terminals, docker, logs), and the server's
 * pictures. One per paired server, kept for the life of the process
 * (AppGraph), shared by the main window and every bubble.
 *
 * Screens never use OkHttp or URLs directly: they call the area APIs here
 * (suspend functions that throw [ApiException] with words fit to show) and
 * collect the live flows.
 */
class CrundiClient(val transport: Transport, scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)) {
    private val _signedOut = MutableStateFlow(false)
    /** The server has refused this phone's sign-in: offer to pair again (Host.pairAgain). */
    val signedOut: StateFlow<Boolean> = _signedOut

    private val rpc = Rpc(transport) { _signedOut.value = true }

    /** The live event stream: [LiveEvents.state], usage, approvals, secret requests, change events. */
    val events = LiveEvents(transport, scope) { _signedOut.value = true }
    /** The WebSocket shared by chats, terminals, docker and logs. */
    val socket = LiveSocket(transport, scope) { _signedOut.value = true }
    val images = ServerImages(transport)

    val projects = ProjectsApi(rpc)
    val chats = ChatsApi(rpc)
    val terminals = TerminalsApi(rpc)
    val files = FilesApi(rpc)
    val git = GitApi(rpc)
    /** Worktrees under each project (capability "worktrees", owner only). */
    val worktrees = WorktreesApi(rpc)
    val media = MediaApi(rpc)
    val kanban = KanbanApi(rpc)
    /** [NotesApi.clientId] names this app in `notes` events, so a screen can skip its own saves. */
    val notes = NotesApi(rpc, "android-" + UUID.randomUUID().toString().take(8))
    val mindmap = MindMapApi(rpc)
    val schedules = SchedulesApi(rpc)
    val factories = FactoriesApi(rpc)
    val services = ServicesApi(rpc)
    val forwards = ForwardsApi(rpc)
    val docker = DockerApi(rpc)
    val secrets = SecretsApi(rpc)
    val approvals = ApprovalsApi(rpc)
    val usage = UsageApi(rpc)
    val system = SystemApi(rpc)
    /** How the owner signs in: Telegram, password, Google, GitHub (Settings > Sign-in). */
    val auth = AuthApi(rpc)
    /** Backups to S3-compatible storage, and restoring them (Settings > Backup and restore). */
    val backup = BackupApi(rpc)
    /** The Claude skills on the server (Settings > Skills). */
    val skills = SkillsApi(rpc)
    /** Widgets: their list, frame documents, data, and the calls their frames make (/api/widgets). */
    val widgets = WidgetsApi(rpc)
    /** The server's own browsers (Browsers tab list). */
    val browsers = BrowsersApi(rpc)
    /** Outside collaborators (Info tab). */
    val collaborators = CollaboratorsApi(rpc)
    /** The owner's voice assistant (capability "voice-assistant"). */
    val voice = VoiceApi(rpc, transport)
    /** Cru's live screen (capability "voice-screen") and kid mode's parent side (capability "voice-kid"). */
    val kid = KidApi(rpc, transport)
    /** Crundi's own inbox (capability "inbox"): what the server sent the owner. */
    val inbox = InboxApi(rpc)
    /** Homepool, the shared exit (capability "homepool"): Settings > Homepool. Owner only. */
    val homepool = HomepoolApi(rpc)
    /** The owner's worker PCs (capability "workers"): Settings > Workers. Owner only. */
    val workers = WorkersApi(rpc)
    /** Pairing another phone, and the push key and relay (Settings > Phone app). Owner only. */
    val phone = PhoneApi(rpc, transport.baseUrl)
    /** A project's own icon (capability "project-icon-own"): upload, replace, remove. Owner only. */
    val projectIcons = ProjectIconApi(rpc)

    /**
     * A chat, live: its whole conversation, then every change, as
     * [ChatState]. Starts with an unloaded state ([ChatState.loaded] false)
     * until the history arrives; after a reconnect the history comes again
     * and replaces it.
     */
    fun chat(id: String): Flow<ChatState> =
        socket.messages("ui:$id", msg("type" to "subscribe-ui", "id" to id), msg("type" to "unsubscribe-ui", "id" to id)) {
            (it.type() == "ui-history" || it.type() == "ui-event") && (it["id"] as? JsonPrimitive)?.contentOrNull == id
        }.runningFold(ChatState(id)) { s, m -> ChatReducer.message(s, m) }

    /**
     * Catch a chat up with the server: its history again, which replaces
     * what [chat] has (entries by id, in the server's order, the state as
     * the server has it). What a reconnect does by itself; asked for when a
     * bubble opens again, the app comes back to the front, or the stream
     * goes quiet mid-turn (ChatWatchdog). False when nothing shows the chat.
     */
    fun resyncChat(id: String): Boolean = socket.resync("ui:$id") {
        // Its answer is the chat's history; none in time: the socket is dead, made again.
        it.type() == "ui-history" && (it["id"] as? JsonPrimitive)?.contentOrNull == id
    }

    /** A terminal's output and input. */
    fun terminal(id: String) = TerminalStream(socket, id)

    /** A container's live logs (the last [tail] lines first). */
    fun dockerLogs(containerId: String, tail: Int = 500): Flow<DockerLogEvent> = dockerLogs(socket, containerId, tail)

    /** A shell in a container: collect [DockerShell.events] to open it. */
    fun dockerShell(containerId: String, cols: Int = 80, rows: Int = 24) = DockerShell(socket, containerId, cols, rows)

    /** A shell on a worker PC: collect [WorkerTerminal.events] to open it. */
    fun workerTerminal(workerId: String, cols: Int = 80, rows: Int = 24) = WorkerTerminal(socket, workerId, cols, rows)

    /** Something about the workers changed (the UI websocket's `workers` push, or the same event on the event stream). */
    fun workerChanges(): Flow<Unit> = merge(workerChanges(socket), events.changes("workers").map { })

    /**
     * A PC's storage changed (a report came, a cleanup moved on): its id and the whole status. From the UI
     * websocket and the event stream both; the same status may come twice, and the screen keeps it once.
     */
    fun workerStorage(): Flow<Pair<String, mv.obitech.crundi.api.model.WorkerStorage>> =
        merge(workerStorage(socket), events.changes("worker-storage").map { it.data })
            .mapNotNull { m -> workerStorageOf(m) }

    /** Live server log lines. */
    fun serverLogs(): Flow<ServerLog> = serverLogs(socket)

    /**
     * The app is (or is no longer) in front of the person, looking at
     * [project]. The server uses it to decide whether to notify the phone.
     * Sent again every minute while active, as the desktop does.
     */
    fun setPresence(active: Boolean, project: String?) = presence.set(active, project)
    private val presence = Presence(socket, scope)

    /** The worst of the two live connections: what the top bar's badge shows. */
    val status: Flow<LiveStatus> = combine(events.status, socket.status) { a, b ->
        when {
            a == LiveStatus.SignedOut || b == LiveStatus.SignedOut -> LiveStatus.SignedOut
            a == LiveStatus.Idle -> b
            b == LiveStatus.Idle -> a
            else -> maxOf(a, b, compareBy { it.ordinal })
        }
    }

    /** Try both connections again now (the app back in front, a retry). An open socket is kept. */
    fun reconnect() { _signedOut.value = false; events.reconnect(); socket.retryNow() }

    /**
     * The phone's network changed (Wi-Fi to mobile data and back): both
     * connections were made on the old one and are dead without knowing it,
     * so both are made again now rather than when a ping notices, up to a
     * minute later. Each chat then gets its history again, which brings the
     * end of a reply and the turn's end it would otherwise have missed.
     */
    fun networkChanged() { _networks.value++; events.reconnect(); socket.reconnect() }

    /** Rises each time the phone's network changes ([networkChanged]): for a socket of its own (Cru's, voice/CruLink). */
    val networks: kotlinx.coroutines.flow.StateFlow<Int> get() = _networks
    private val _networks = kotlinx.coroutines.flow.MutableStateFlow(0)

    companion object {
        /** The client for a paired server, signed in with the phone's page login. */
        fun forServer(app: Context, server: Server): CrundiClient = CrundiClient(
            OkHttpTransport(server.baseUrl.trimEnd('/'), PageLoginCredentials(app.applicationContext, server.id), Api.CLIENT_TAG, "Crundi ${Api.UA_SUFFIX}"),
        )
    }
}

/** Presence over the socket: held while active, refreshed every minute. */
private class Presence(private val socket: LiveSocket, private val scope: CoroutineScope) {
    private var release: (() -> Unit)? = null
    private var timer: Job? = null

    @Synchronized
    fun set(active: Boolean, project: String?) {
        timer?.cancel(); timer = null
        if (active) {
            val m = msg("type" to "presence", "active" to true, "engaged" to true, "project" to project)
            release?.invoke()
            release = socket.hold("presence", m, null) {}
            timer = scope.launchEvery(60_000) { socket.send(m) }
        } else {
            socket.send(msg("type" to "presence", "active" to false, "engaged" to false))
            release?.invoke(); release = null
        }
    }
}

private fun CoroutineScope.launchEvery(ms: Long, block: () -> Unit) = launch {
    while (true) { delay(ms); block() }
}
