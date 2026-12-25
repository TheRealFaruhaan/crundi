package mv.obitech.crundi.ui.workspace

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavType
import androidx.navigation.navArgument
import androidx.navigation.compose.composable
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.workspace.files.FileViewRoute
import mv.obitech.crundi.ui.workspace.files.FilesRoute
import mv.obitech.crundi.ui.workspace.git.GitRoute
import mv.obitech.crundi.ui.workspace.media.MediaRoute
import mv.obitech.crundi.ui.workspace.media.MediaViewRoute
import mv.obitech.crundi.ui.workspace.terminal.TerminalRoute

/**
 * Owned by the workspace developer: Git, Files, Media, Browsers, and one
 * terminal full screen (from a notification; in the Workbench a terminal is
 * a pane). Detail routes are in [WorkspaceRoutes], each prefixed with its
 * area key.
 */
fun NavGraphBuilder.workspaceGraph() {
    // Git's diffs, commits and conflicts open inside the tab (its own pages, Back closes the innermost).
    composable(Area.Git.key) { GitRoute() }

    composable(Area.Files.key) { FilesRoute() }
    composable(WorkspaceRoutes.FILE, arguments = listOf(str("path"))) { e -> FileViewRoute(e.arguments?.getString("path").orEmpty()) }

    composable(Area.Media.key) { MediaRoute() }
    composable(Area.Browsers.key) { mv.obitech.crundi.ui.browser.BrowsersRoute() }
    composable(WorkspaceRoutes.MEDIA_ITEM) { e -> MediaViewRoute(e.arguments?.getString("id").orEmpty()) }

    composable(WorkspaceRoutes.TERMINAL) { e -> TerminalRoute(e.arguments?.getString("id").orEmpty()) }
}

private fun str(name: String) = navArgument(name) { type = NavType.StringType; defaultValue = "" }
