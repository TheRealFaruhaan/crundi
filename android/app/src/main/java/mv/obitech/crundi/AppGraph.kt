package mv.obitech.crundi

import android.content.Context
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.LiveShellSource
import mv.obitech.crundi.api.NetworkChange
import mv.obitech.crundi.ui.shell.AppServices
import mv.obitech.crundi.ui.shell.ShellSource
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.model.Worktrees
import mv.obitech.crundi.api.str
import mv.obitech.crundi.ui.shell.WorktreesStore
import mv.obitech.crundi.ui.workspace.git.SharedGitPrefs

/**
 * Builds the services the native UI runs on, one set per paired server,
 * kept for as long as the process lives so the main window and every bubble
 * share one connection and one cache.
 */
object AppGraph {
    private val made = HashMap<String, AppServices>()

    fun forServer(ctx: Context, server: Server): AppServices = synchronized(made) {
        watchNetwork(ctx.applicationContext)
        made.getOrPut(server.id) { create(ctx.applicationContext, server) }
    }

    private var watching = false
    private val network = NetworkChange { synchronized(made) { made.values.toList() }.forEach { it.api.networkChanged() } }

    /**
     * Connections made again when the phone's network changes (Wi-Fi to
     * mobile data and back): the old ones are dead without knowing it, and a
     * chat on one stopped mid-reply and stayed "working" until a ping noticed.
     */
    private fun watchNetwork(app: Context) {
        if (watching) return
        watching = true
        runCatching { app.getSystemService(android.net.ConnectivityManager::class.java).registerDefaultNetworkCallback(network.callback) }
    }

    /** The server was removed or paired again: drop what was built for it. */
    fun forget(serverId: String) = synchronized(made) { made.remove(serverId) }

    private fun create(app: Context, server: Server): AppServices {
        val client = CrundiClient.forServer(app, server)
        // The handshake's word is read each time, not kept: it is made again
        // on every open, and the server may have been updated since.
        val shell = LiveShellSource(client, server.host, server.username, app.getSharedPreferences("crundi", Context.MODE_PRIVATE), "project.${server.id}",
            about = { ServerCaps.version(app, server.id) to ServerCaps.get(app, server.id) })
        // Worktrees: asked only while rows are on screen, on a `worktrees` event for one shown, and when the app comes back.
        val scope = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.Default)
        val worktrees = WorktreesStore(client.worktrees, scope, SharedGitPrefs(app), enabled = { shell.state.value.hasWorktrees && !shell.state.value.collaborator })
        // { project, rev, worktree?, count? }: `count` is its worktrees now (the arrow, even for one never read: nothing read).
        scope.launch { client.events.changes(Worktrees.EVENT).collect { e ->
            val p = e.project.orEmpty()
            e.data.str("count")?.toIntOrNull()?.let { n -> shell.worktreeCount(p, n, e.seq) }
            worktrees.event(p, e.data.str("rev").orEmpty(), e.data.str("worktree"))
        } }
        return object : AppServices {
            override val shell: ShellSource = shell
            override val api: CrundiClient = client
            override val worktrees: WorktreesStore = worktrees
        }
    }
}
