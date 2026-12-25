package mv.obitech.crundi.ui.operations

import android.os.Build
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import mv.obitech.crundi.PageLogin
import mv.obitech.crundi.Servers
import mv.obitech.crundi.api.model.LoginSession
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost

/* Access › Signed-in devices, as the web's: this phone with Sign out, then the others with Revoke. */

data class SessionsState(val sessions: Load<List<LoginSession>> = Load.Loading, val busy: String? = null, val note: Actions.Note? = null, val now: Long = System.currentTimeMillis())

@Composable
fun SessionsRoute() {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val actions = rememberActions()
    val list = rememberLoad(what = "the signed-in devices") { api.system.sessions() }
    val host = LocalHost.current
    val ctx = LocalContext.current
    LaunchedEffect(api) { api.events.changes("sessions").collect { list.reload() } }
    SessionsScreen(
        SessionsState(list.value, actions.busy, actions.note),
        onSignOut = {
            // As the web's Sign out: this phone's session and its refresh token are revoked,
            // then the app offers to pair again, as when the server ends a sign-in.
            actions.run("signout") {
                api.system.signOut()
                val server = Servers.current(ctx)
                if (server != null) PageLogin.forget(ctx, server.id)
                host.pairAgain("Signed out of ${server?.host ?: "this server"}. Pair this phone again to use it.")
            }
        },
        onRevoke = { s -> actions.run(s.id, "Signed out ${deviceName(s)}", list::reload) { api.system.revokeSession(s.id) } },
        onRevokeOthers = {
            actions.run("others", after = list::reload) {
                val n = api.system.revokeOtherSessions()
                actions.note = Actions.Note(if (n > 0) "Signed out $n other device${if (n == 1) "" else "s"}" else "Nothing else was signed in", false)
            }
        },
        onRetry = list::reload,
        onCloseNote = actions::clear,
        onBack = { nav.back() },
    )
}

/** "Pixel 7", "Chrome on Windows": what a sign-in is, in words (the web's `agent`). */
fun deviceName(s: LoginSession): String {
    s.device?.name?.takeIf { it.isNotEmpty() }?.let { return it }
    val ua = s.userAgent
    // In this order: Edge and Opera have "Chrome/" in them too, and Chrome has "Safari/".
    val browser = when {
        "Edg/" in ua -> "Edge"
        "OPR/" in ua -> "Opera"
        "Electron/" in ua -> "PC app"
        "Crundi" in ua -> "Crundi app"
        "Chrome/" in ua -> "Chrome"
        "Firefox/" in ua -> "Firefox"
        "Safari/" in ua -> "Safari"
        else -> ""
    }
    val os = when {
        "Android" in ua -> "Android"
        "iPhone" in ua || "iPad" in ua -> "iOS"
        "Windows" in ua -> "Windows"
        "Mac OS" in ua || "Macintosh" in ua -> "macOS"
        "Linux" in ua -> "Linux"
        else -> ""
    }
    return if (browser.isNotEmpty() && os.isNotEmpty()) "$browser on $os" else browser.ifEmpty { os.ifEmpty { "Unknown device" } }
}

/** Where a sign-in came from and when. */
internal fun sessionSaid(s: LoginSession, now: Long): String = listOfNotNull(
    "Crundi app".takeIf { !s.device?.name.isNullOrEmpty() },
    s.ip.takeIf { it.isNotEmpty() },
    if (s.createdAt > 0) "signed in " + SettingsWhen.at(s.createdAt, now) else null,
    if (s.lastSeenAt > 0 && !s.current) "last used " + SettingsWhen.at(s.lastSeenAt, now) else null,
).joinToString(", ")

@Composable
fun SessionsScreen(
    state: SessionsState, onRevoke: (LoginSession) -> Unit = {}, onRevokeOthers: () -> Unit = {}, onRetry: () -> Unit = {}, onCloseNote: () -> Unit = {}, onBack: () -> Unit = {},
    onSignOut: () -> Unit = {},
) {
    var ask by remember { mutableStateOf<SettingsQuestion?>(null) }
    SettingsPageFrame(SettingsPage.Sessions, state.note, onCloseNote, onBack) {
        SettingsLoaded(state.sessions, "the signed-in devices", onRetry, "monitor") { all ->
            SettingsColumn {
                val mine = all.firstOrNull { it.current }
                SettingsPart("This device") {
                    SettingsCard {
                        DsSettingRow(mine?.let(::deviceName) ?: Build.MODEL.orEmpty().ifEmpty { "This phone" }, desc = mine?.let { sessionSaid(it, state.now) }) {
                            DsButton("Sign out", {
                                ask = question("Sign out here?", "Chats, notifications and bubbles from this server stop until you pair this phone again.", "Sign out", danger = true, icon = "log-out", onYes = onSignOut)
                            }, icon = "log-out", busy = state.busy == "signout")
                        }
                    }
                }
                val others = all.filter { !it.current }
                if (others.isNotEmpty()) SettingsPart(
                    "Other devices",
                    end = if (others.size < 2) null else { {
                        DsButton("Sign out the others", {
                            ask = question("Sign out the other ${others.size} devices?", "Each has to sign in again.", "Sign them out", danger = true, icon = "log-out", onYes = onRevokeOthers)
                        }, small = true, busy = state.busy == "others")
                    } },
                ) {
                    SettingsCard {
                        for (s in others) DsSettingRow(deviceName(s), desc = sessionSaid(s, state.now)) {
                            DsButton("Revoke", { ask = question("Sign out ${deviceName(s)}?", "It has to sign in again.", "Sign it out", danger = true, icon = "log-out") { onRevoke(s) } }, small = true, busy = state.busy == s.id)
                        }
                    }
                }
            }
        }
    }
    SettingsAsk(ask) { ask = null }
}
