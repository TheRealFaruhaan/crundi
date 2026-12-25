package mv.obitech.crundi.screens

import mv.obitech.crundi.api.model.Collaborators
import mv.obitech.crundi.api.model.SandboxStatus
import mv.obitech.crundi.api.model.Stats
import mv.obitech.crundi.ui.ds.DsAskBody
import mv.obitech.crundi.ui.operations.CollabRequest
import mv.obitech.crundi.ui.operations.InfoAsks
import mv.obitech.crundi.ui.operations.InfoEvents
import mv.obitech.crundi.ui.operations.InfoJump
import mv.obitech.crundi.ui.operations.InfoScreen
import mv.obitech.crundi.ui.operations.InfoState
import mv.obitech.crundi.ui.operations.InviteForm
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.MergePreview
import mv.obitech.crundi.ui.operations.PasscodeCard
import mv.obitech.crundi.ui.operations.PasscodeShown
import mv.obitech.crundi.ui.operations.GitSetup
import mv.obitech.crundi.ui.operations.rememberFormSend
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The Info tab on the design system (spec 7c 3.12): the whole page with a project and with none, on a tall phone
 * and at 1280 (two columns); the collaborators' questions (merge with its preview, revoke, remove, Git set-up), the
 * invite form and the passcode; the reclaim list with a task that cannot run; the log on its own page; failures.
 */
class InfoScreens : ScreenshotTest() {
    private val now = InfoFixture.NOW
    private val st = InfoFixture.info()
    private val aisha = InfoFixture.collab.collaborators.first()

    @Test @Config(qualifiers = "+w412dp-h3400dp") fun infoProject() = shoot("info-project") { InfoScreen(st) }
    @Test @Config(qualifiers = "+w1280dp-h1900dp") fun infoProjectWide() = shoot("info-project-wide") { InfoScreen(st) }
    @Test @Config(qualifiers = "+w412dp-h3200dp") fun infoGlobal() = shoot("info-global") { InfoScreen(InfoFixture.info(p = null)) }
    @Test @Config(qualifiers = "+w1280dp-h1900dp") fun infoGlobalWide() = shoot("info-global-wide") { InfoScreen(InfoFixture.info(p = null)) }
    /** The phone as it opens: the bar with the uptime, Now. */
    @Test fun infoTop() = shoot("info-top") { InfoScreen(st) }

    /** No sandbox: invites are off, with what is missing and Set up. */
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun infoNoSandbox() = shoot("info-no-sandbox") {
        InfoScreen(InfoFixture.info(p = null).copy(
            stats = Load.Ready(Stats()), tasks = Load.Ready(emptyList()),
            collab = Load.Ready(Collaborators(sandbox = SandboxStatus(ok = false, problems = listOf("bubblewrap (bwrap) is not installed", "socat is not installed"), canAutoFix = true))),
            forwards = Load.Ready(emptyList()),
        ))
    }

    @Test fun infoError() = shoot("info-error") {
        val off = "The server cannot be reached. Check the connection and try again."
        InfoScreen(InfoState(project = InfoFixture.project, stats = Load.Failed(off), tasks = Load.Failed(off), collab = Load.Failed(off), tunnel = Load.Failed(off),
            logs = Load.Failed(off), forwards = Load.Failed(off), now = now))
    }

    // ─── The log ───

    @Test fun infoLog() = shoot("info-log") { InfoScreen(st, jump = InfoJump.Log) }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun infoLogWide() = shoot("info-log-wide") { InfoScreen(st, jump = InfoJump.Log) }

    // ─── Collaborators: the questions and forms ───

    private val preview = MergePreview(clean = false, commits = 3, target = "main", branch = "collab/aisha", conflicts = listOf("src/pages/index.astro", "package-lock.json"))

    @Test fun infoMerge() = shoot("info-merge") { MergeAsk() }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun infoMergeWide() = shoot("info-merge-wide") { MergeAsk() }

    @androidx.compose.runtime.Composable
    private fun MergeAsk() {
        val spec = InfoAsks.merge(aisha, "faruhaan.com", preview)
        InfoPanel(spec.title) { DsAskBody(spec, {}, {}, error = InfoAsks.mergeBlocked(preview), icon = "git-merge") }
    }

    @Test fun infoRevoke() = shoot("info-revoke") {
        val spec = InfoAsks.revoke(aisha, "faruhaan.com")
        InfoPanel(spec.title) { DsAskBody(spec, {}, {}, icon = "slash") }
    }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun infoRemoveWide() = shoot("info-remove-wide") {
        val spec = InfoAsks.remove(aisha, "faruhaan.com")
        InfoPanel(spec.title) { DsAskBody(spec, {}, {}, icon = "trash") }
    }

    @Test @Config(qualifiers = "+w1280dp-h900dp") fun infoGitWide() = shoot("info-git-wide") {
        val spec = InfoAsks.git("Dhivo socials", GitSetup(files = 214, bytes = 18_874_368, risky = listOf(".env.local" to "environment file"),
            excluded = listOf("secrets/key.pem" to "private key"), ignoring = listOf("node_modules", "dist"), wouldWriteIgnore = true))
        InfoPanel(spec.title) { DsAskBody(spec, {}, {}, icon = "git-branch") }
    }

    @Test @Config(qualifiers = "+w412dp-h1100dp") fun infoInvite() = shoot("info-invite") {
        InfoPanel("Invite someone") { InviteForm(InfoFixture.server.projects, "crundi", sandboxOk = true, now = now, onCancel = {}, onCreate = {}) }
    }
    /** Refused: still open, with what was typed, and why. */
    @Test @Config(qualifiers = "+w1280dp-h1000dp") fun infoInviteWide() = shoot("info-invite-wide") {
        InfoPanel("Invite someone") {
            InviteForm(InfoFixture.server.projects, "crundi", sandboxOk = true, now = now, onCancel = {}, onCreate = {},
                draft = CollabRequest("Sam", "sam_k", listOf("crundi", "ledger"), 48, 2_000_000), send = rememberFormSend().apply { error = "ledger: Project is not a git repository" })
        }
    }

    @Test fun infoPasscode() = shoot("info-passcode") {
        InfoPanel("Access for Sam") { PasscodeCard(PasscodeShown("Sam", "TQ7M-4KX2-PV9D", listOf("crundi", "ledger"), now + 7 * 86_400_000L), "https://dev.faruhaan.com", InfoEvents()) }
    }
}
