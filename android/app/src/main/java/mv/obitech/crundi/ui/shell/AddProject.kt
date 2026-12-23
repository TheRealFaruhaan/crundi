package mv.obitech.crundi.ui.shell

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.model.ProjectsConfig
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsLeave
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.operations.PlainKeys
import mv.obitech.crundi.ui.operations.SettingsAsk
import mv.obitech.crundi.ui.operations.SettingsField
import mv.obitech.crundi.ui.operations.SettingsForm
import mv.obitech.crundi.ui.operations.SettingsQuestion
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.operations.question

/** What was typed in Add project. A server with one folder of projects needs a name alone. */
data class NewProject(val alias: String = "", val folder: String = "", val name: String = "") {
    /** The name made an alias, as the web's slug(). */
    fun slug(): String = name.trim().lowercase().replace(Regex("[^a-z0-9_-]"), "-").replace(Regex("-+"), "-").removePrefix("-").removeSuffix("-")
    fun plainAlias(): String = alias.trim().lowercase().replace(Regex("[^a-z0-9_-]"), "")
}

/**
 * "Add project", from the rail or the project sheet (the web's showAddModal): a name when the server keeps its projects
 * in one folder, or an alias and the folder, made if it is not there. [onDone]: the new project's alias, or null.
 */
@Composable
fun AddProjectDialog(services: AppServices, onDone: (String?) -> Unit) {
    var config by remember { mutableStateOf<ProjectsConfig?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf<SettingsQuestion?>(null) }
    val scope = rememberCoroutineScope()
    val api = services.api.projects
    LaunchedEffect(Unit) { config = try { api.config() } catch (e: CancellationException) { throw e } catch (_: Exception) { ProjectsConfig() } }
    val single = config?.mode == "single"
    /** Add it; [make] is null until the folder has been looked for, and then says whether to make it. */
    fun add(p: NewProject, make: Boolean?) {
        busy = true; error = null
        scope.launch {
            try {
                val folder = p.folder.trim()
                // A server that cannot say whether the folder is there says so when it adds the project.
                val there = single || make != null || try { api.pathExists(folder) } catch (e: CancellationException) { throw e } catch (_: Exception) { true }
                when {
                    single -> { api.add(p.slug(), name = p.name.trim(), create = true); onDone(p.slug()) }
                    there -> { api.add(p.plainAlias(), p.name.trim().ifEmpty { p.plainAlias() }, folder, make == true); onDone(p.plainAlias()) }
                    else -> asking = question("Make this folder?", "$folder is not there yet.", "Make it") { add(p, true) }
                }
            } catch (e: CancellationException) { throw e } catch (e: Exception) { error = errorText(e) }
            busy = false
        }
    }
    val c = config
    if (c == null) DsDialog({ onDone(null) }, "Add project", closeButton = false) { DsLoading(fill = false) }
    else AddProjectForm(c, busy, error, { add(it, null) }) { onDone(null) }
    SettingsAsk(asking) { asking = null }
}

/** The form alone, for the screenshots. */
@Composable
fun AddProjectForm(config: ProjectsConfig, busy: Boolean, error: String?, onAdd: (NewProject) -> Unit, onCancel: () -> Unit) {
    var p by remember { mutableStateOf(NewProject()) }
    var wrong by remember { mutableStateOf<String?>(null) }
    val single = config.mode == "single"
    SettingsForm("Add project", "Add", {
        wrong = if (single) "A name needs a letter or a number".takeIf { p.slug().isEmpty() } else "An alias needs a letter or a number".takeIf { p.plainAlias().isEmpty() }
        if (wrong == null) onAdd(p)
    }, onCancel, busy = busy, error = error, enabled = if (single) p.name.isNotBlank() else p.alias.isNotBlank() && p.folder.isNotBlank(),
        changes = DsLeave.of(busy, if (single) listOf("" to p.name) else listOf("" to p.alias, "" to p.folder, "" to p.name))) {
        val field = @Composable { v: String, hint: String, mono: Boolean, bad: String?, set: (String) -> Unit ->
            DsSmallField(v, set, Modifier.fillMaxWidth(), placeholder = hint, mono = mono, height = dsFieldHeight(), keyboard = PlainKeys, error = bad)
        }
        if (single) SettingsField("Name", desc = "Its folder is made in " + config.projectsDir + if ('/' in config.projectsDir) "/" else "\\", error = wrong) {
            field(p.name, "my-project", false, wrong) { p = p.copy(name = it); wrong = null }
        } else {
            SettingsField("Alias", desc = "Letters, numbers, _ and -", error = wrong) { field(p.alias, "my-project", true, wrong) { p = p.copy(alias = it); wrong = null } }
            SettingsField("Folder") { field(p.folder, "/home/me/my-project", true, null) { p = p.copy(folder = it) } }
            SettingsField("Name", desc = "What it is called on screen. Empty: the alias.") { field(p.name, "My project", false, null) { p = p.copy(name = it) } }
        }
    }
}
