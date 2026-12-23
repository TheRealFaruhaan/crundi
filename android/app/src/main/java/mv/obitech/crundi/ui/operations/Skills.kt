package mv.obitech.crundi.ui.operations

import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import mv.obitech.crundi.Downloads
import mv.obitech.crundi.Pickers
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.SkillsApi
import mv.obitech.crundi.api.model.Skill
import mv.obitech.crundi.api.model.SkillDetail
import mv.obitech.crundi.api.model.SkillLinkFound
import mv.obitech.crundi.api.model.SkillList
import mv.obitech.crundi.api.model.SkillScope
import mv.obitech.crundi.api.str
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.api.routeMissing
import mv.obitech.crundi.ui.ds.DsLeave
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeyValue
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsOptionTile
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsPageDimens
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsSettingOpen
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.workspace.PickedFile
import mv.obitech.crundi.ui.workspace.pickedFile

// ─── Skills ───
//
// Claude › Skills, as the web's page (crundi-settings-store.js), on /api/skills:
// the list, one skill (its files and actions), and one file in the editor,
// each a step further in. The words and the rules are the web's: the
// kinds that are not the user's own (shipped with Crundi, synced from the
// Claude account, a link) are read-only, and only the user's own and links
// can be deleted.

/** Which skill: its scope ("global", "project:<alias>", "synced") and name. */
data class SkillRef(val scope: String, val name: String)

/** The inline form that is open (the web's skForm). */
enum class SkillForm { None, Upload, New, Link, Rename, Copy, Move, NewFile }

/** A file in the editor. [draft] is what is in the box; [saved] what the server has. */
data class SkillEdit(
    val path: String,
    val saved: String = "",
    val draft: String = saved,
    val binary: Boolean = false,
    val tooLarge: Boolean = false,
    val readOnly: Boolean = false,
    val size: Long = 0,
) {
    val dirty: Boolean get() = !binary && !readOnly && draft != saved
}

/**
 * Something waiting on an answer (the web's skPending): the upload needs a
 * name, or what it would put somewhere is already there and replacing it
 * removes every file in it first. From a link ([link] set): which of its
 * [choices] to install, or whether to replace.
 */
data class SkillPending(
    val upload: Boolean,
    val scope: String,
    val existing: List<String> = emptyList(),
    val needsName: Boolean = false,
    val file: PickedFile? = null,
    val name: String = "",
    val from: SkillRef? = null,
    val asName: String = "",
    val move: Boolean = false,
    val link: String = "",
    val skill: String = "",
    val all: Boolean = false,
    val choices: List<SkillLinkFound> = emptyList(),
    val message: String = "",
)

data class SkillsUi(
    val data: Load<SkillList> = Load.Loading,
    /** The server has no /api/skills: it is older than this app. */
    val unsupported: Boolean = false,
    /** Where Upload and New put a skill. */
    val target: String = "global",
    val showSynced: Boolean = false,
    /** Said on the list in red (what an upload left out, why it failed). */
    val error: String = "",
    val form: SkillForm = SkillForm.None,
    val pending: SkillPending? = null,
    val open: SkillRef? = null,
    /** The open skill's files; null while they come. */
    val detail: Load<SkillDetail>? = null,
    val file: SkillEdit? = null,
    /** A file picked for Upload file whose name the skill already has: waiting on "Replace?". */
    val replaceAsset: PickedFile? = null,
    val busy: String? = null,
    val note: Actions.Note? = null,
    /** The server installs from a link (SkillLinks.supported, and no 404 since). */
    val linkSupported: Boolean = true,
    /** What is in the Install from link field. */
    val link: String = "",
) {
    val list: SkillList? get() = data.valueOrNull
    val openSkill: Skill? get() = open?.let { o -> list?.skills?.firstOrNull { it.scope == o.scope && it.name == o.name } }

    /** The web's skScopeLabel. */
    fun scopeLabel(id: String): String = if (id == "synced") "your Claude account" else list?.scopes?.firstOrNull { it.id == id }?.label ?: if (id == "global") "All projects" else id

    /** Where Copy or move points first: elsewhere than where the skill is (the web's drawSkills). */
    fun transferDefault(): String {
        val o = open ?: return "global"
        val other = list?.scopes?.firstOrNull { it.id != o.scope }
        return if (o.scope == "global" || o.scope == "synced") other?.id ?: "global" else "global"
    }
}

object Skills {
    const val INTRO = "A skill tells Claude how to do one kind of task. A chat loads its skills when it starts: one already running keeps those it has."
    fun uploadHint(limit: Long) = "A .zip or .skill archive with one or more skills, or a single SKILL.md. Up to ${size(limit)}."

    /** "50 MB". */
    fun size(limit: Long) = Fmt.bytes(limit).replace(".0 ", " ")

    /** A skill's row: what it is if it is not the user's own, else how many files (the web's rowOf). */
    fun value(s: Skill): String = listOfNotNull(
        when (s.origin) { "bundled" -> "included with Crundi"; "linked" -> "a link"; else -> null },
        if (s.source != null) "from GitHub" else null,
    ).joinToString(", ").ifEmpty { if (s.more) "over ${s.files} files" else "${s.files} ${if (s.files == 1) "file" else "files"}" }

    fun desc(s: Skill): String = listOf(if (s.problem.isNotEmpty()) s.problem + "." else "", s.description).filter { it.isNotEmpty() }.joinToString(" ").ifEmpty { "No description" }

    /** Only the user's own skills and links can be deleted (a link loses the link, never what it points at). */
    fun deletable(s: Skill) = s.origin == "user" || s.origin == "linked"
}

/**
 * Install from a GitHub link (the web's skLinkHtml and skLinkInstall; the
 * server's src/skills-github.js). The server does the fetching and reads the
 * link itself; [parse] is only here to say early that a link is not GitHub's,
 * and to show which repository is being fetched.
 */
object SkillLinks {
    /** The handshake's name for it (src/client-version.js CAPABILITIES). */
    const val CAPABILITY = "skills-install-link"
    const val HINT = "A GitHub link, or an npx skills add line. Only the skill’s files are copied: nothing from the repository is run."
    const val PLACEHOLDER = "https://github.com/owner/repo --skill name"
    const val NOT_GITHUB = "Only GitHub links are supported (github.com/owner/repo)"

    /**
     * Whether to offer it. A handshake that lists capabilities and not this
     * one means an older server; no capabilities at all means not known yet,
     * so it is offered and a 404 turns it off.
     */
    fun supported(capabilities: Set<String>): Boolean = capabilities.isEmpty() || CAPABILITY in capabilities

    data class Parsed(val owner: String, val repo: String, val skill: String = "") {
        val full: String get() = "$owner/$repo"
    }

    private val seg = Regex("^[A-Za-z0-9_.-]+$")
    private val runner = Regex("^(npx|pnpx|bunx|npm|pnpm|yarn|exec|dlx|skills(@\\S*)?|add|install|i)$", RegexOption.IGNORE_CASE)

    /** The repository and skill a pasted link or npx line names (as parseSource in skills-github.js), or null. */
    fun parse(text: String): Parsed? {
        val tokens = text.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        var skill = ""
        var target = ""
        var i = 0
        while (i < tokens.size) {
            val t = tokens[i]
            when {
                t == "--skill" || t == "-s" -> { skill = tokens.getOrElse(i + 1) { "" }; i++ }
                t.startsWith("--skill=") -> skill = t.removePrefix("--skill=")
                t.startsWith("-s=") -> skill = t.removePrefix("-s=")
                t.startsWith("-") -> {}
                target.isEmpty() && runner.matches(t) -> {}
                target.isEmpty() -> target = t
            }
            i++
        }
        if (target.isEmpty()) return null
        val rest = when {
            Regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$").matches(target) && !Regex("\\.(com|org|net|io)/", RegexOption.IGNORE_CASE).containsMatchIn("$target/") -> target
            target.startsWith("git@github.com:", ignoreCase = true) -> target.substring("git@github.com:".length)
            else -> {
                val m = Regex("^(?:https?://)?(?:www\\.)?([^/\\s]+)(/.*)?$", RegexOption.IGNORE_CASE).find(target) ?: return null
                if (!m.groupValues[1].equals("github.com", ignoreCase = true)) return null
                m.groupValues[2].trimStart('/')
            }
        }
        val parts = rest.substringBefore('?').substringBefore('#').split('/').filter { it.isNotEmpty() }
        val owner = parts.getOrElse(0) { "" }
        val repo = parts.getOrElse(1) { "" }.removeSuffix(".git")
        if (!seg.matches(owner) || !seg.matches(repo) || owner == ".." || repo == "..") return null
        return Parsed(owner, repo, skill.trim('"', '\''))
    }
}

/**
 * The section's state and what it does, as the web's sk* functions. Every
 * action is a suspend function so a test can run it against a fake server;
 * the screen launches them.
 */
class SkillsController(private val api: SkillsApi, linkSupported: Boolean = true) {
    var ui by mutableStateOf(SkillsUi(linkSupported = linkSupported))

    private fun said(text: String, error: Boolean = false) { ui = ui.copy(note = Actions.Note(text, error)) }
    private fun failed(e: Throwable) = said(errorOrUnsupported(e), true)

    private suspend fun busy(key: String, block: suspend () -> Unit) {
        ui = ui.copy(busy = key)
        try { block() } catch (e: ApiException) { failed(e) } finally { if (ui.busy == key) ui = ui.copy(busy = null) }
    }

    fun clearNote() { ui = ui.copy(note = null, error = "") }
    fun setTarget(id: String) { ui = ui.copy(target = id) }
    fun toggleSynced() { ui = ui.copy(showSynced = !ui.showSynced) }
    /** A form opens clean: what an earlier action was refused for is not its error. */
    fun form(f: SkillForm) { ui = ui.copy(form = f, pending = null, error = "", note = null) }
    fun closeForm() { ui = ui.copy(form = SkillForm.None, error = "") }
    fun cancelPending() { ui = ui.copy(pending = null) }
    fun setDraft(text: String) { ui.file?.let { ui = ui.copy(file = it.copy(draft = text)) } }
    fun closeFile() { ui = ui.copy(file = null) }
    fun closeSkill() { ui = ui.copy(open = null, detail = null, file = null, form = SkillForm.None) }
    fun setLink(text: String) { ui = ui.copy(link = text) }
    fun setLinkSupported(yes: Boolean) { ui = ui.copy(linkSupported = yes) }

    /** The web's skLoad: the list, and the open skill's files again. */
    suspend fun load() {
        try {
            ui = ui.copy(data = Load.Ready(api.list()), unsupported = false, error = "")
        } catch (e: ApiException) {
            if (routeMissing(e)) { ui = ui.copy(unsupported = true, data = Load.Failed(ErrorWords.NOT_SUPPORTED)); return }
            ui = if (ui.data is Load.Ready) ui.copy(note = Actions.Note("Could not refresh the skills: " + errorOrUnsupported(e), true)) else ui.copy(data = Load.Failed(errorOrUnsupported(e)))
        }
        val d = ui.list ?: return
        if (d.scopes.none { it.id == ui.target }) ui = ui.copy(target = "global")
        val o = ui.open
        if (o != null && d.skills.none { it.scope == o.scope && it.name == o.name }) closeSkill()
        if (ui.open != null) loadDetail()
    }

    suspend fun loadDetail() {
        val o = ui.open ?: return
        val d = try { Load.Ready(api.detail(o.scope, o.name)) } catch (e: ApiException) { Load.Failed(errorOrUnsupported(e).ifEmpty { "Could not open this skill" }) }
        // Another skill was opened, or this one left, meanwhile: this answer is not about what is shown.
        if (ui.open != o) return
        val f = ui.file
        ui = ui.copy(detail = d, file = if (f != null && d is Load.Ready && d.value.files.none { it.path == f.path }) null else f)
    }

    suspend fun open(ref: SkillRef) {
        ui = ui.copy(open = ref, detail = null, file = null, form = SkillForm.None)
        loadDetail()
    }

    /** The web's skUpload: one upload, possibly asked twice (again with a name, or again to replace). */
    suspend fun upload(file: PickedFile, scope: String = ui.target, name: String = "", overwrite: Boolean = false) {
        val limit = ui.list?.limits?.upload
        if (limit != null && file.size > limit) { ui = ui.copy(error = "That file is too large (the limit is ${Skills.size(limit)})"); return }
        ui = ui.copy(form = SkillForm.None, error = "", busy = "upload")
        try {
            val r = api.upload(scope, file.name, file.size, name, overwrite, open = file.open)
            val n = r.installed.map { it.name }
            said("Installed " + (if (n.size == 1) n[0] else "${n.size} skills") + ". New chats have " + (if (n.size == 1) "it." else "them."))
            val keep = if (r.dropped.isNotEmpty()) "Left out: " + r.dropped.joinToString(", ") else ""
            ui = ui.copy(pending = null)
            if (n.size == 1) ui = ui.copy(open = SkillRef(r.installed[0].scope, n[0]), detail = null, file = null)
            load()
            if (keep.isNotEmpty()) ui = ui.copy(error = keep)
        } catch (e: ApiException) {
            val body = e.body
            ui = when {
                body?.get("conflict").let { (it as? JsonPrimitive)?.booleanOrNull == true } ->
                    ui.copy(pending = SkillPending(upload = true, scope = scope, existing = existing(body), file = file, name = name), error = "")
                body?.get("needsName").let { (it as? JsonPrimitive)?.booleanOrNull == true } ->
                    ui.copy(pending = SkillPending(upload = true, scope = scope, needsName = true, file = file), error = "")
                else -> ui.copy(pending = null, error = errorOrUnsupported(e).ifEmpty { "Could not install that" })
            }
        } finally { if (ui.busy == "upload") ui = ui.copy(busy = null) }
    }

    private fun existing(body: kotlinx.serialization.json.JsonObject?): List<String> =
        (body?.get("existing") as? JsonArray)?.mapNotNull { it.str() }.orEmpty()

    /** The web's skTransfer: copy, or move, to another scope. */
    suspend fun transfer(from: SkillRef, to: String, asName: String, move: Boolean, overwrite: Boolean = false) {
        ui = ui.copy(busy = "transfer")
        try {
            val s = api.transfer(from.scope, from.name, to, asName, move, overwrite)
            ui = ui.copy(pending = null, form = SkillForm.None, file = null, open = SkillRef(s.scope, s.name), detail = null)
            said((if (move) "Moved to " else "Copied to ") + ui.scopeLabel(s.scope))
            load()
        } catch (e: ApiException) {
            val body = e.body
            if ((body?.get("conflict") as? JsonPrimitive)?.booleanOrNull == true) {
                ui = ui.copy(pending = SkillPending(upload = false, scope = to, existing = existing(body), from = from, asName = asName, move = move))
            } else {
                ui = ui.copy(pending = null); failed(e)
            }
        } finally { if (ui.busy == "transfer") ui = ui.copy(busy = null) }
    }

    /**
     * The web's skLinkInstall: from a GitHub link, possibly asked again (which
     * skill, or to replace). The server fetches the repository and only copies
     * files.
     */
    suspend fun installFromLink(link: String = ui.link, scope: String = ui.target, skill: String = "", all: Boolean = false, overwrite: Boolean = false) {
        val text = link.trim()
        if (text.isEmpty()) return
        if (!ui.linkSupported) { ui = ui.copy(error = ErrorWords.NOT_SUPPORTED); return }
        if (SkillLinks.parse(text) == null) { ui = ui.copy(error = SkillLinks.NOT_GITHUB, pending = null); return }
        ui = ui.copy(form = SkillForm.None, error = "", busy = "link")
        try {
            val r = api.installFromLink(scope, text, skill, all, overwrite)
            val n = r.installed.map { it.name }
            said("Installed " + (if (n.size == 1) n[0] else "${n.size} skills") + ". New chats have " + (if (n.size == 1) "it." else "them."))
            ui = ui.copy(pending = null, link = "")
            if (n.size == 1) ui = ui.copy(open = SkillRef(r.installed[0].scope, n[0]), detail = null, file = null)
            load()
        } catch (e: ApiException) {
            val body = e.body
            val flag = { k: String -> (body?.get(k) as? JsonPrimitive)?.booleanOrNull == true }
            ui = when {
                routeMissing(e) -> ui.copy(linkSupported = false, pending = null, error = ErrorWords.NOT_SUPPORTED)
                flag("choose") -> ui.copy(error = "", pending = SkillPending(upload = false, scope = scope, link = text, message = e.message,
                    choices = body?.get("skills")?.let { runCatching { mv.obitech.crundi.api.CrundiJson.decodeFromJsonElement<List<SkillLinkFound>>(it) }.getOrNull() }.orEmpty()))
                flag("conflict") -> ui.copy(error = "", pending = SkillPending(upload = false, scope = scope, existing = existing(body), link = text, skill = skill, all = all))
                else -> ui.copy(pending = null, error = errorOrUnsupported(e).ifEmpty { "Could not install that" })
            }
        } finally { if (ui.busy == "link") ui = ui.copy(busy = null) }
    }

    /** One of the skills a link holds, or all of them. */
    suspend fun pickFromLink(name: String?) {
        val p = ui.pending?.takeIf { it.link.isNotEmpty() } ?: return
        installFromLink(p.link, p.scope, skill = name.orEmpty(), all = name == null)
    }

    /** The web's skUpdate: install the open skill again from its source, replacing it. */
    suspend fun update() {
        val o = ui.open ?: return
        ui = ui.copy(busy = "update")
        try {
            val r = api.updateFromSource(o.scope, o.name)
            if (r.upToDate) { said("${o.name} is up to date"); return }
            said("Updated ${o.name}" + (r.source?.commit?.takeIf { it.isNotEmpty() }?.let { " to ${it.take(7)}" } ?: "") + ". New chats have it.")
            ui = ui.copy(file = null)
            load()
        } catch (e: ApiException) {
            if (routeMissing(e)) ui = ui.copy(linkSupported = false)
            failed(e)
        } finally { if (ui.busy == "update") ui = ui.copy(busy = null) }
    }

    /** Replace: the waiting upload, link install or copy again, with overwrite. */
    suspend fun replacePending() {
        val p = ui.pending ?: return
        if (p.link.isNotEmpty()) installFromLink(p.link, p.scope, p.skill, p.all, overwrite = true)
        else if (p.upload) p.file?.let { upload(it, p.scope, p.name, overwrite = true) }
        else p.from?.let { transfer(it, p.scope, p.asName, p.move, overwrite = true) }
    }

    /** The upload again, with the name the person gave it. */
    suspend fun namePending(name: String) {
        val p = ui.pending ?: return
        p.file?.let { upload(it, p.scope, name.trim()) }
    }

    suspend fun create(name: String, description: String) = busy("create") {
        val s = api.create(ui.target, name.trim(), description.trim())
        ui = ui.copy(form = SkillForm.None, open = SkillRef(s.scope, s.name), detail = null, file = null)
        load()
        openFile("SKILL.md")
    }

    suspend fun delete() {
        val o = ui.open ?: return
        busy("delete") {
            api.delete(o.scope, o.name)
            said("Deleted ${o.name}")
            closeSkill()
            load()
        }
    }

    suspend fun rename(to: String) {
        val o = ui.open ?: return
        busy("rename") {
            val s = api.rename(o.scope, o.name, to.trim())
            ui = ui.copy(form = SkillForm.None, file = null, open = SkillRef(s.scope, s.name))
            load()
        }
    }

    /** The web's skOpenFile. */
    suspend fun openFile(path: String) {
        val o = ui.open ?: return
        busy("file") {
            val f = api.file(o.scope, o.name, path)
            ui = ui.copy(file = SkillEdit(f.path, f.text, f.text, f.binary, f.tooLarge, f.readOnly, f.size))
        }
    }

    suspend fun save() {
        val o = ui.open ?: return
        val f = ui.file ?: return
        val text = f.draft
        busy("save") {
            val r = api.write(o.scope, o.name, f.path, text)
            ui.file?.takeIf { it.path == f.path }?.let { ui = ui.copy(file = it.copy(saved = text, size = r.size)) }
            said("Saved ${f.path}")
            load()
        }
    }

    suspend fun newFile(path: String) {
        val o = ui.open ?: return
        val p = path.trim()
        if (p.isEmpty()) return
        if (ui.detail?.valueOrNull?.files?.any { it.path == p } == true) { said("That file already exists", true); return }
        busy("newfile") {
            val r = api.write(o.scope, o.name, p, "")
            ui = ui.copy(form = SkillForm.None)
            load()
            openFile(r.path.ifEmpty { p })
        }
    }

    suspend fun deleteFile(path: String) {
        val o = ui.open ?: return
        busy("file-delete") {
            api.deleteFile(o.scope, o.name, path)
            if (ui.file?.path == path) ui = ui.copy(file = null)
            load()
        }
    }

    /**
     * A file picked for Upload file. One the skill already has asks first, as
     * the web's confirm('Replace <name> in this skill?'); anything else goes up.
     */
    suspend fun pickAsset(file: PickedFile) {
        if (ui.detail?.valueOrNull?.files?.any { it.path == file.name } == true) ui = ui.copy(replaceAsset = file)
        else uploadAsset(file)
    }

    /** Replace was confirmed: upload the waiting file over the one there. */
    suspend fun confirmAsset() {
        val f = ui.replaceAsset ?: return
        ui = ui.copy(replaceAsset = null)
        uploadAsset(f)
    }

    fun cancelAsset() { ui = ui.copy(replaceAsset = null) }

    /** Add a file from the phone to the open skill, under its own name (the web's Upload file). */
    suspend fun uploadAsset(file: PickedFile) {
        val o = ui.open ?: return
        busy("asset") {
            api.uploadFile(o.scope, o.name, file.name, file.size, open = file.open)
            said("Added ${file.name}")
            load()
        }
    }

    /** Says how a download went (the screen does the saving: it needs the phone). */
    fun downloaded(what: String?, error: Throwable?) {
        if (error != null) said(errorOrUnsupported(error).let { if (it == ErrorWords.NOT_SUPPORTED) it else "Could not download: $it" }, true)
        else if (what != null) said(what)
    }
}

// ─── The route ───

@Composable
fun SkillsRoute() {
    val app = LocalAppServices.current
    val nav = LocalNavigator.current
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val shell by app.shell.state.collectAsStateWithLifecycle()
    val c = remember { SkillsController(app.api.skills, SkillLinks.supported(shell.capabilities)) }
    LaunchedEffect(Unit) { c.load() }
    LaunchedEffect(shell.capabilities) { if (!SkillLinks.supported(shell.capabilities)) c.setLinkSupported(false) }
    val ui = c.ui
    var pickFor by remember { mutableStateOf("") }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        Pickers.active = false
        val what = pickFor
        if (uri != null) {
            val f = pickedFile(ctx, uri)
            scope.launch { if (what == "asset") c.pickAsset(f) else c.upload(f) }
        }
    }
    val pick = { what: String -> pickFor = what; Pickers.active = true; picker.launch("*/*") }
    fun save(name: String, fetch: suspend (java.io.OutputStream) -> mv.obitech.crundi.api.DownloadInfo) {
        scope.launch {
            try { val s = Downloads.save(ctx, name) { sink -> fetch(sink) }; c.downloaded("Saved ${s.name} to ${s.where}", null) }
            catch (e: ApiException) { c.downloaded(null, e) }
            catch (e: java.io.IOException) { c.downloaded(null, e) }
        }
    }
    val back: () -> Unit = { when { ui.file != null -> c.closeFile(); ui.open != null -> c.closeSkill(); else -> { nav.back() } } }
    BackHandler(enabled = ui.open != null && (ui.file == null || !ui.file.dirty)) { back() }
    SkillsScreen(
        ui,
        SkillsEvents(
            onBack = back,
            onCloseNote = c::clearNote,
            onRetry = { scope.launch { c.load() } },
            onTarget = c::setTarget,
            onUpload = { pick("skill") },
            onForm = c::form,
            onCloseForm = c::closeForm,
            onCreate = { n, d -> scope.launch { c.create(n, d) } },
            onReplace = { scope.launch { c.replacePending() } },
            onPendingName = { n -> scope.launch { c.namePending(n) } },
            onCancelPending = c::cancelPending,
            onToggleSynced = c::toggleSynced,
            onOpen = { r -> scope.launch { c.open(r) } },
            onRename = { to -> scope.launch { c.rename(to) } },
            onTransfer = { to, asName, move -> ui.open?.let { o -> scope.launch { c.transfer(o, to, asName, move) } } },
            onDownload = { ui.open?.let { o -> save("${o.name}.zip") { sink -> app.api.skills.download(o.scope, o.name, sink) } } },
            onDelete = { scope.launch { c.delete() } },
            onOpenFile = { p -> scope.launch { c.openFile(p) } },
            onDeleteFile = { p -> scope.launch { c.deleteFile(p) } },
            onNewFile = { p -> scope.launch { c.newFile(p) } },
            onUploadFile = { pick("asset") },
            onReplaceAsset = { scope.launch { c.confirmAsset() } },
            onCancelAsset = c::cancelAsset,
            onDraft = c::setDraft,
            onSave = { scope.launch { c.save() } },
            onDownloadFile = { val o = ui.open; val f = ui.file; if (o != null && f != null) save(f.path.substringAfterLast('/')) { sink -> app.api.skills.downloadFile(o.scope, o.name, f.path, sink) } },
            onCloseFile = c::closeFile,
            onLink = c::setLink,
            onInstallLink = { scope.launch { c.installFromLink() } },
            onPickLink = { n -> scope.launch { c.pickFromLink(n) } },
            onUpdate = { scope.launch { c.update() } },
        ),
    )
}

class SkillsEvents(
    val onBack: () -> Unit = {},
    val onCloseNote: () -> Unit = {},
    val onRetry: () -> Unit = {},
    val onTarget: (String) -> Unit = {},
    val onUpload: () -> Unit = {},
    val onForm: (SkillForm) -> Unit = {},
    val onCloseForm: () -> Unit = {},
    val onCreate: (String, String) -> Unit = { _, _ -> },
    val onReplace: () -> Unit = {},
    val onPendingName: (String) -> Unit = {},
    val onCancelPending: () -> Unit = {},
    val onToggleSynced: () -> Unit = {},
    val onOpen: (SkillRef) -> Unit = {},
    val onRename: (String) -> Unit = {},
    val onTransfer: (to: String, asName: String, move: Boolean) -> Unit = { _, _, _ -> },
    val onDownload: () -> Unit = {},
    val onDelete: () -> Unit = {},
    val onOpenFile: (String) -> Unit = {},
    val onDeleteFile: (String) -> Unit = {},
    val onNewFile: (String) -> Unit = {},
    val onUploadFile: () -> Unit = {},
    val onReplaceAsset: () -> Unit = {},
    val onCancelAsset: () -> Unit = {},
    val onDraft: (String) -> Unit = {},
    val onSave: () -> Unit = {},
    val onDownloadFile: () -> Unit = {},
    val onCloseFile: () -> Unit = {},
    val onLink: (String) -> Unit = {},
    val onInstallLink: () -> Unit = {},
    /** One skill of a link by name, or null for all of them. */
    val onPickLink: (String?) -> Unit = {},
    val onUpdate: () -> Unit = {},
)

/** The list, one skill, or one file: each a step further in (the web's Claude › Skills, crundi-settings-store.js). */
@Composable
fun SkillsScreen(ui: SkillsUi, events: SkillsEvents = SkillsEvents()) {
    when {
        ui.open != null && ui.file != null -> SkillFileView(ui, events)
        ui.open != null -> SkillDetailView(ui, events)
        else -> SkillListView(ui, events)
    }
    Waiting(ui, events)
}

/** What failed, unless a form shows it itself. */
private val SkillsUi.says: Actions.Note? get() = note ?: error.takeIf { it.isNotEmpty() && form == SkillForm.None }?.let { Actions.Note(it, true) }

// ─── The list ───

@Composable
private fun SkillListView(ui: SkillsUi, events: SkillsEvents) {
    val list = ui.list
    SettingsPageFrame(SettingsPage.Skills, ui.says, events.onCloseNote, events.onBack, actions = if (list == null) null else { { AddSkill(ui, events) } }) {
        SettingsLoaded(ui.data, "the skills", events.onRetry, "book") { d ->
            SettingsColumn {
                for ((i, sc) in d.scopes.withIndex()) {
                    val here = d.skills.filter { it.scope == sc.id }
                    if (i > 0 && here.isEmpty()) continue
                    SettingsPart(if (i == 0) "All projects" else sc.label) { if (here.isEmpty()) DsEmpty("No skills yet", icon = "book", fill = false) else SkillRows(here, events) }
                }
                val synced = d.skills.filter { it.scope == "synced" }
                if (synced.isNotEmpty()) Column {
                    DsSectionHead("From your Claude account", count = synced.size.toString(), folded = !ui.showSynced, onToggle = events.onToggleSynced)
                    if (ui.showSynced) SkillRows(synced, events)
                }
                SettingsWords(Skills.INTRO)
            }
        }
    }
    val d = list ?: return
    when (ui.form) {
        SkillForm.Upload -> SettingsForm("Upload a skill", "Choose a file", { events.onCloseForm(); events.onUpload() }, events.onCloseForm, intro = Skills.uploadHint(d.limits.upload)) { AddTo(d.scopes, ui.target, events.onTarget) }
        SkillForm.New -> NewSkillForm(ui, d.scopes, events)
        SkillForm.Link -> SettingsForm("Install from a link", "Install", events.onInstallLink, events.onCloseForm, enabled = ui.link.isNotBlank(), error = ui.error.ifEmpty { null }, intro = SkillLinks.HINT) {
            SettingsField("Link") { DsSmallField(ui.link, events.onLink, Modifier.fillMaxWidth(), placeholder = SkillLinks.PLACEHOLDER, mono = true, height = dsFieldHeight(), keyboard = PlainKeys.copy(keyboardType = KeyboardType.Uri)) }
            AddTo(d.scopes, ui.target, events.onTarget)
        }
        else -> Unit
    }
}

@Composable
private fun AddSkill(ui: SkillsUi, events: SkillsEvents) = Box {
    var open by remember { mutableStateOf(false) }
    DsButton("Add", { open = true }, variant = DsButtonVariant.Primary, icon = "plus", small = true, busy = ui.busy == "upload" || ui.busy == "link")
    DsActionMenu(open, { open = false }, listOf(
        DsActItem("Upload", "upload") { events.onForm(SkillForm.Upload) },
        DsActItem("New", "plus") { events.onForm(SkillForm.New) },
        DsActItem("Install from a link", "git-branch", why = if (ui.linkSupported) null else "This server does not support it yet") { events.onForm(SkillForm.Link) },
    ), title = "Add a skill", alignEnd = true)
}

@Composable
private fun SkillRows(items: List<Skill>, events: SkillsEvents) = SettingsCard {
    for (s in items) DsSettingOpen(s.name, Skills.desc(s), Skills.value(s), { events.onOpen(SkillRef(s.scope, s.name)) })
}

/** A scope, picked from the server's list. */
@Composable
private fun AddTo(scopes: List<SkillScope>, selected: String, onPick: (String) -> Unit, label: String = "Add to") =
    SettingsField(label) { DsSelect(selected, scopes.map { DsOption(it.id, it.label) }, onPick, Modifier.fillMaxWidth(), label = label, height = dsFieldHeight()) }

@Composable
private fun SkillName(value: String, onChange: (String) -> Unit, label: String = "Name") = SettingsField(label, "Lowercase letters, digits and hyphens.") {
    DsSmallField(value, { onChange(it.take(64)) }, Modifier.fillMaxWidth(), placeholder = "skill-name", mono = true, height = dsFieldHeight(), keyboard = PlainKeys)
}

@Composable
private fun NewSkillForm(ui: SkillsUi, scopes: List<SkillScope>, events: SkillsEvents) {
    var name by remember { mutableStateOf("") }
    var desc by remember { mutableStateOf("") }
    val start = remember { ui.target }
    SettingsForm("New skill", "Create", { events.onCreate(name, desc) }, events.onCloseForm, busy = ui.busy == "create", error = ui.note?.takeIf { it.error }?.text, enabled = name.isNotBlank(),
        changes = DsLeave.of(ui.busy == "create", "" to name, "" to desc, start to ui.target)) {
        SkillName(name, { name = it })
        SettingsField("What it does and when to use it", "Claude decides by this when to use it.") { DsTextArea(desc, { desc = it.take(1024) }, Modifier.fillMaxWidth(), minLines = 3) }
        AddTo(scopes, ui.target, events.onTarget)
    }
}

/** What an upload, a link or a copy waits on: a name, which one of several, or whether to replace what is there. */
@Composable
private fun Waiting(ui: SkillsUi, events: SkillsEvents) {
    ui.replaceAsset?.let { f ->
        SettingsAsk(question("Replace ${f.name}?", "The skill has a file with this name.", "Replace", danger = true, onYes = events.onReplaceAsset)) { events.onCancelAsset() }
    }
    val p = ui.pending ?: return
    when {
        p.choices.isNotEmpty() -> {
            var pick by remember(p) { mutableStateOf("") }
            SettingsForm("Which skill?", "Install", { events.onPickLink(pick.ifEmpty { null }) }, events.onCancelPending, busy = ui.busy == "link", intro = p.message.ifEmpty { null }) {
                for (o in listOf(DsOption("", "All ${p.choices.size} of them")) + p.choices.map { DsOption(it.name, it.name, it.description.ifEmpty { null }) }) DsOptionTile(o, o.value == pick, { pick = o.value }, Modifier.fillMaxWidth(), brief = true)
            }
        }
        p.needsName -> {
            var name by remember(p) { mutableStateOf("") }
            SettingsForm("Name the skill", "Install", { events.onPendingName(name) }, events.onCancelPending, busy = ui.busy == "upload", enabled = name.isNotBlank(), intro = "The upload does not say what it is called.") { SkillName(name, { name = it }) }
        }
        ui.busy == null -> {
            val many = p.existing.size > 1
            val it = if (many) "them" else "it"
            DsAsk(
                DsAskSpec(
                    if (many) "Replace ${p.existing.size} skills?" else "Replace ${p.existing.firstOrNull().orEmpty()}?",
                    (if (many) p.existing.joinToString(", ") + " are" else "It is") + " already in ${ui.scopeLabel(p.scope)}. Every file in $it is removed first.", confirm = "Replace", danger = true,
                ),
                events.onReplace, events.onCancelPending,
            )
        }
    }
}

// ─── One skill ───

@Composable
private fun SkillDetailView(ui: SkillsUi, events: SkillsEvents) {
    val o = ui.open ?: return
    // The list's entry, or the detail's own when the list has not caught up (or failed to load).
    val sk = ui.openSkill ?: ui.detail?.valueOrNull?.skill
    var ask by remember { mutableStateOf<SettingsQuestion?>(null) }
    SettingsPageFrame(SettingsPage.Skills, ui.says, events.onCloseNote, events.onBack, actions = if (sk == null) null else { { SkillActs(ui, sk, events) { ask = it } } }, title = o.name, up = true) {
        val d = ui.detail
        when {
            d is Load.Ready && sk == null -> SettingsFailed(notLoaded("the skill", "it is not in the list"), events.onRetry)
            else -> SettingsLoaded(d ?: Load.Loading, "the skill", events.onRetry, "book") { SkillDetailBody(ui, sk!!, it, events) }
        }
    }
    SettingsAsk(ask) { ask = null }
    if (sk == null) return
    val error = ui.note?.takeIf { it.error }?.text
    when (ui.form) {
        SkillForm.Rename -> {
            var to by remember(sk.name) { mutableStateOf(sk.name) }
            SettingsForm("Rename ${sk.name}", "Rename", { events.onRename(to) }, events.onCloseForm, busy = ui.busy == "rename", error = error, enabled = to.isNotBlank() && to != sk.name) { SkillName(to, { to = it }, "New name") }
        }
        SkillForm.Copy, SkillForm.Move -> {
            val move = ui.form == SkillForm.Move
            var to by remember(ui.open) { mutableStateOf(ui.transferDefault()) }
            var asName by remember(sk.name) { mutableStateOf(sk.name) }
            if (ui.pending == null) SettingsForm((if (move) "Move " else "Copy ") + sk.name, if (move) "Move" else "Copy", { events.onTransfer(to, asName, move) }, events.onCloseForm, busy = ui.busy == "transfer", error = error, enabled = asName.isNotBlank()) {
                AddTo(ui.list?.scopes.orEmpty(), to, { to = it }, "To")
                SkillName(asName, { asName = it }, "Under the name")
            }
        }
        SkillForm.NewFile -> {
            var path by remember { mutableStateOf("") }
            val taken = ui.detail?.valueOrNull?.files?.any { it.path == path.trim() } == true
            SettingsForm("New file", "Create", { events.onNewFile(path) }, events.onCloseForm, busy = ui.busy == "newfile", error = error, enabled = path.isNotBlank() && !taken) {
                SettingsField("Path in the skill") {
                    DsSmallField(path, { path = it }, Modifier.fillMaxWidth(), placeholder = "reference/notes.md", mono = true, height = dsFieldHeight(), keyboard = PlainKeys, error = if (taken) "There is one with this name" else null)
                }
            }
        }
        else -> Unit
    }
}

/** The bar's end: Update where it came from a link, and the rest under "…". */
@Composable
private fun SkillActs(ui: SkillsUi, sk: Skill, events: SkillsEvents, onAsk: (SettingsQuestion) -> Unit) = Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
    val ro = sk.readOnly
    var open by remember { mutableStateOf(false) }
    if (!ro && sk.source != null && ui.linkSupported) DsButton("Update", {
        onAsk(question("Update ${sk.name}?", "It is installed again from where it came from. Its files are replaced, with any change made here.", "Update", icon = "refresh", onYes = events.onUpdate))
    }, small = true, icon = "refresh", busy = ui.busy == "update")
    Box {
        DsIconButton("more", "More for ${sk.name}", { open = true }, open = open)
        DsActionMenu(open, { open = false }, dsActs(
            listOfNotNull(
                DsActItem("Copy to…", "copy") { events.onForm(SkillForm.Copy) },
                if (ro) null else DsActItem("Move to…", "swap") { events.onForm(SkillForm.Move) },
                if (ro) null else DsActItem("Rename…", "pencil") { events.onForm(SkillForm.Rename) },
                DsActItem("Download", "download") { events.onDownload() },
            ),
            if (Skills.deletable(sk)) listOf(DsActItem("Delete", "trash", danger = true) {
                onAsk(question("Delete ${sk.name}?", "The skill and all its files are deleted. This cannot be undone.", "Delete", danger = true, icon = "trash", onYes = events.onDelete))
            }) else emptyList(),
        ), title = sk.name, alignEnd = true)
    }
}

@Composable
private fun SkillDetailBody(ui: SkillsUi, sk: Skill, d: SkillDetail, events: SkillsEvents) = SettingsColumn {
    if (sk.problem.isNotEmpty() || d.readOnlyReason.isNotEmpty() || sk.description.isNotEmpty()) Stack {
        if (sk.problem.isNotEmpty()) DsAlertLine(DsAlertTone.Warn, sk.problem)
        if (d.readOnlyReason.isNotEmpty()) DsAlertLine(DsAlertTone.Info, d.readOnlyReason, icon = "lock")
        if (sk.description.isNotEmpty()) SettingsWords(sk.description)
    }
    sk.source?.let { src ->
        SettingsCard {
            DsKeyValue("From", src.repo + if (src.path.isNotEmpty()) "/${src.path}" else "", copy = true)
            if (src.ref.isNotEmpty()) DsKeyValue("Branch or tag", src.ref)
            if (src.commit.isNotEmpty()) DsKeyValue("Commit", src.commit.take(7), copy = true, copyText = src.commit)
            Fmt.iso(src.installedAt).takeIf { it > 0 }?.let { DsKeyValue("Installed", SettingsWhen.day(it), mono = false) }
        }
    }
    val note = (if (d.more) "Only the first ${d.files.size} are listed. " else "") + if (d.skippedLinks > 0) "${d.skippedLinks}" + (if (d.skippedLinks == 1) " link in this folder is" else " links in this folder are") + " not shown." else ""
    SettingsPart("Files", note.trim(), end = if (sk.readOnly) null else { {
        DsButton("New", { events.onForm(SkillForm.NewFile) }, small = true, icon = "plus")
        DsButton("Upload", events.onUploadFile, small = true, icon = "upload", busy = ui.busy == "asset")
    } }) {
        SettingsCard { for (f in d.files) DsSettingRow(f.path, value = Fmt.bytes(f.size), onClick = { events.onOpenFile(f.path) }) }
    }
}

// ─── One file ───

@Composable
private fun SkillFileView(ui: SkillsUi, events: SkillsEvents) {
    val o = ui.open ?: return
    val f = ui.file ?: return
    var ask by remember { mutableStateOf<SettingsQuestion?>(null) }
    val close = { if (f.dirty) ask = question("Leave ${f.path}?", "What you changed in it is not saved.", "Leave", danger = true, onYes = events.onCloseFile) else events.onCloseFile() }
    BackHandler(enabled = f.dirty) { close() }
    val edit = !f.binary && !f.readOnly
    SettingsPageFrame(SettingsPage.Skills, ui.says, events.onCloseNote, close, title = "${o.name}/${f.path}", up = true, actions = {
        DsIconButton("download", "Download", events.onDownloadFile)
        if (!f.readOnly && f.path != "SKILL.md") DsIconButton("trash", "Delete this file", {
            ask = question("Delete ${f.path}?", "It is removed from the skill.", "Delete", danger = true, icon = "trash") { events.onDeleteFile(f.path) }
        })
    }) {
        SettingsColumn(foot = if (!edit) null else { { DsButton("Save", events.onSave, variant = DsButtonVariant.Primary, busy = ui.busy == "save") } }) {
            when {
                f.binary -> DsEmpty(if (f.tooLarge) "Too large to open here" else "Not a text file", icon = "file", body = "Download it to look at it.")
                edit -> DsTextArea(f.draft, events.onDraft, Modifier.fillMaxWidth(), mono = true, minLines = 18, maxLines = Int.MAX_VALUE)
                else -> DsOutputBox(f.draft, maxHeight = DsPageDimens.OutMaxH * 2, follow = false)
            }
        }
    }
    SettingsAsk(ask) { ask = null }
}
