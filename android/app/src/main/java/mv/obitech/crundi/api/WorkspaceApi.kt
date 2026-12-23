package mv.obitech.crundi.api

import mv.obitech.crundi.api.model.Folder
import mv.obitech.crundi.api.model.FileSearch
import mv.obitech.crundi.api.model.FileText
import mv.obitech.crundi.api.model.MediaItem
import mv.obitech.crundi.api.model.Project
import mv.obitech.crundi.api.model.ProjectsConfig
import mv.obitech.crundi.api.model.ResolvedFile
import mv.obitech.crundi.api.model.TransferResult
import java.io.InputStream
import java.io.OutputStream

/** Projects: the switcher's list comes live from [CrundiClient.state]; these change it. */
class ProjectsApi internal constructor(private val rpc: Rpc) {
    suspend fun list(): List<Project> = rpc.read(rpc.get("/api/projects"), "projects", emptyList())
    suspend fun config(): ProjectsConfig = rpc.read(rpc.get("/api/projects/config"), null)
    /** Does this folder exist on the server (multi mode's "Add project")? */
    suspend fun pathExists(path: String): Boolean = rpc.post("/api/projects/check-path", mapOf("path" to path)).bool("exists") == true
    /** Add a project. In single mode give only [alias] (and [name]); the server makes its folder. */
    suspend fun add(alias: String, name: String? = null, path: String? = null, create: Boolean? = null) {
        rpc.post("/api/projects", mapOf("alias" to alias, "name" to name, "path" to path, "create" to create))
    }
    /** Remove a registered project (files stay; its chats, terminals and services go). Answers how many services were removed. */
    suspend fun remove(alias: String): Int = rpc.delete("/api/projects/${seg(alias)}").long("servicesRemoved")?.toInt() ?: 0
    suspend fun reorder(order: List<String>) { rpc.post("/api/projects/reorder", mapOf("order" to order)) }
    /** The project's own layer of Claude's system prompt (max 8000 chars; "" clears it). */
    suspend fun setSystemPrompt(project: String, text: String) { rpc.post("/api/projects/system-prompt", mapOf("project" to project, "text" to text)) }
}

/** Files of a project. Paths may be absolute or relative to the project. */
class FilesApi internal constructor(private val rpc: Rpc) {
    /** A folder; [dir] null for the project's own. A folder that is gone falls back to the nearest one above (Folder.fellBack). */
    suspend fun list(project: String, dir: String? = null): Folder = rpc.read(rpc.get("/api/files/list", mapOf("project" to project, "dir" to dir)), null)
    /** Files and folders whose NAME contains [q] (at most 400; .gitignore applied in a repo). */
    suspend fun search(project: String, q: String): FileSearch = rpc.read(rpc.get("/api/files/search", mapOf("project" to project, "q" to q), slow = true), null)
    /** A path as a chat wrote it ("src/a.js:12") made into one that exists. */
    suspend fun resolve(project: String, path: String): ResolvedFile = rpc.read(rpc.get("/api/files/resolve", mapOf("project" to project, "path" to path)), null)
    /** The file as text. Over 1 MB is refused ("File too large"): offer a download instead. */
    suspend fun read(project: String, file: String): FileText = rpc.read(rpc.get("/api/files/read", mapOf("project" to project, "file" to file)), null)
    /**
     * Write the file's text. With [base] (capability `files-guard`) only over the revision named, "none" for a file that
     * is not there: else 409 `stale` or `gone`, and nothing is written. The new revision, "" from an older server.
     */
    suspend fun write(project: String, file: String, content: String, base: String? = null): String =
        rpc.post("/api/files/write", mapOf("project" to project, "file" to file, "content" to content, "base" to base)).str("rev") ?: ""
    /**
     * Upload into [dir] (absolute or relative; created if missing). Overwrites a file of the same name, unless it is
     * to be a [fresh] one (capability `files-guard`): then 409 `exists`.
     */
    suspend fun upload(project: String, dir: String, name: String, size: Long, progress: Progress? = null, fresh: Boolean = false, open: () -> InputStream): Long =
        rpc.call("POST", "/api/files/upload", upload = Uploads.base64Json(mapOf("project" to project, "dir" to dir, "name" to name, "fresh" to true.takeIf { fresh }), size, open), progress = progress).long("size") ?: size
    /** Stream a file into [sink] (any size). */
    suspend fun download(project: String, file: String, sink: OutputStream, progress: Progress? = null): DownloadInfo =
        rpc.transport.download(ApiRequest("GET", "/api/files/download", mapOf("project" to project, "file" to file)), sink, progress)
    /** A link that works without a login for 5 minutes ("/dl/<token>"; add ?inline=1 to view). For handing to another app. */
    suspend fun downloadLink(project: String, file: String): String = rpc.transport.baseUrl + (rpc.post("/api/files/download-link", mapOf("project" to project, "file" to file)).str("url") ?: "")
    /** Move or copy [items] into [to], at most 200 of them. Never overwrites: a clash is renamed. */
    suspend fun transfer(project: String, items: List<String>, to: String, copy: Boolean = false): TransferResult =
        rpc.read(rpc.post("/api/files/transfer", mapOf("project" to project, "op" to if (copy) "copy" else "move", "items" to items, "to" to to)), null)
    /**
     * An empty file [name] in [dir], never over one that is there (409, "... already exists").
     * Its absolute path. An older server has no such route (404 "Not found": routeMissing).
     */
    suspend fun create(project: String, dir: String, name: String): String =
        rpc.post("/api/files/create", mapOf("project" to project, "dir" to dir, "name" to name)).str("path") ?: ""
    /** An empty folder [name] in [dir]: its absolute path. 409 when the name is taken, 400 when it is not a name (capability `files-rename`). */
    suspend fun mkdir(project: String, dir: String, name: String): String =
        rpc.post("/api/files/mkdir", mapOf("project" to project, "dir" to dir, "name" to name)).str("path") ?: ""
    /** Give a file or folder another name in the folder it is in: its new absolute path (capability `files-rename`). */
    suspend fun rename(project: String, file: String, name: String): String =
        rpc.post("/api/files/rename", mapOf("project" to project, "file" to file, "name" to name)).str("path") ?: ""
    /** Delete a file or a whole folder. */
    suspend fun delete(project: String, file: String) { rpc.post("/api/files/delete", mapOf("project" to project, "file" to file)) }
}

// GitApi is in GitApi.kt (build spec 7b, 6.1).

/** The media library. Pictures and files show through [CrundiClient.images] / download with [MediaItem.rawPath]. */
class MediaApi internal constructor(private val rpc: Rpc) {
    /**
     * Items, newest first. [project] with [includeGeneral] also lists the
     * unscoped ones (the desktop's project view). [kind]: kanban, mindmap,
     * unlinked.
     */
    suspend fun list(project: String? = null, includeGeneral: Boolean = true, kind: String? = null): List<MediaItem> =
        rpc.read(rpc.get("/api/media/list", mapOf("project" to project, "includeGeneral" to if (project != null && includeGeneral) "1" else null, "kind" to kind)), "items", emptyList())
    /** Add a file. [link] e.g. mapOf("type" to "task", "taskId" to id) or ("node", nodeId). */
    suspend fun upload(name: String, size: Long, project: String? = null, link: Map<String, String>? = null, progress: Progress? = null, open: () -> InputStream): MediaItem =
        rpc.read(rpc.call("POST", "/api/media/upload", upload = Uploads.base64Json(mapOf("name" to name, "project" to project, "link" to link), size, open), progress = progress), "item")
    suspend fun delete(id: String) { rpc.post("/api/media/delete", mapOf("id" to id)) }
    suspend fun download(item: MediaItem, sink: OutputStream, progress: Progress? = null): DownloadInfo =
        rpc.transport.download(ApiRequest("GET", "/api/media/raw/${item.id}", mapOf("download" to "1")), sink, progress)
}
