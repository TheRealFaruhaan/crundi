package mv.obitech.crundi.ui.operations

import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import mv.obitech.crundi.ui.panels.PanelsRoute
import mv.obitech.crundi.ui.shell.Area

/**
 * Owned by the operations developer: Services, Forwards, Docker, Secrets,
 * Settings. Usage has no screen: a link to it opens the meters sheet (Navigator,
 * F342). Detail routes are prefixed with the area key
 * (docker/container/{id}, settings/server, ...).
 */
fun NavGraphBuilder.operationsGraph() {
    composable(Area.Services.key) { ServicesRoute() }
    // Forwards have no screen of their own (spec 7c 3.12): their old links open Info at its Forwards.
    composable(Area.Forwards.key) { ForwardsRoute() }
    composable(Area.Docker.key) { DockerRoute() }
    dockerRoutes()
    composable(Area.Secrets.key) { SecretsRoute() }
    composable(Area.Settings.key) { SettingsRoute() }
    composable(Area.Info.key) { InfoRoute() }
    composable(Area.Panels.key) { PanelsRoute() }
    // Every page of Settings, also the ones its list no longer has (O1): their links stay.
    for (p in SettingsPage.entries) composable(p.route) { SettingsPageRoute(p) }
    workerRoutes()
}
