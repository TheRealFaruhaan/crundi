package mv.obitech.crundi.ui.operations

import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import mv.obitech.crundi.ui.panels.PanelsRoute
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.voice.CruSettingsRoute

/**
 * Owned by the operations developer: Services, Forwards, Docker, Secrets,
 * Settings. Usage has no screen: a link to it opens the meters sheet (Navigator,
 * F342). Detail routes are prefixed with the area key
 * (docker/container/{id}, settings/server, ...).
 */
fun NavGraphBuilder.operationsGraph() {
    composable(Area.Services.key) { ServicesRoute() }
    composable(Area.Forwards.key) { ForwardsRoute() }
    composable(Area.Docker.key) { DockerRoute() }
    dockerRoutes()
    composable(Area.Secrets.key) { SecretsRoute() }
    composable(Area.Settings.key) { SettingsRoute() }
    composable(Area.Info.key) { InfoRoute() }
    composable(Area.Panels.key) { PanelsRoute() }
    composable(SettingsPage.Server.route) { ServerPageRoute() }
    composable(SettingsPage.Notifications.route) { NotificationsRoute() }
    composable(SettingsPage.Prompt.route) { PromptRoute() }
    composable(SettingsPage.Skills.route) { SkillsRoute() }
    composable(SettingsPage.General.route) { GeneralRoute() }
    composable(SettingsPage.Config.route) { ConfigRoute() }
    composable(SettingsPage.Machine.route) { MachineRoute() }
    composable(SettingsPage.Logs.route) { LogsRoute() }
    composable(SettingsPage.Sessions.route) { SessionsRoute() }
    composable(SettingsPage.SignIn.route) { SignInRoute() }
    composable(SettingsPage.Backup.route) { BackupRoute() }
    composable(SettingsPage.Homepool.route) { HomepoolRoute() }
    composable(SettingsPage.Workers.route) { WorkersRoute() }
    workerRoutes()
    composable(SettingsPage.Voice.route) { CruSettingsRoute() }
}
