package mv.obitech.crundi.ui.workspace.media

import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.model.MediaItem
import mv.obitech.crundi.ui.theme.DsDimens

/*
 * The Media tab's model (docs/design-system.md, Patterns, Media; app/vendor/crundi-media.js): the kinds, what it
 * shows, the words for where an item is linked and for an upload. No Compose in here but the hand-offs to other tabs.
 */

/** The desktop's KIND_ICON. */
fun mediaIcon(kind: String) = when (kind) {
    "image" -> "image"; "video" -> "film"; "audio" -> "music"; "pdf" -> "file-text"; else -> "file"
}

/** The kinds of the bar's segment (the web's TYPES): Files is a PDF and the rest. Chosen here, on the phone. */
enum class MediaType(val key: String, val label: String, val word: String, val icon: String) {
    All("all", "All", "media", "images"), Pictures("image", "Pictures", "pictures", "image"), Videos("video", "Videos", "videos", "film"),
    Audio("audio", "Audio", "audio", "music"), Files("files", "Files", "files", "file");

    fun has(m: MediaItem): Boolean = this == All || mediaTypeOf(m) == this
}

/** An item's kind in the segment's terms. */
fun mediaTypeOf(m: MediaItem): MediaType = when (m.kind) { "image" -> MediaType.Pictures; "video" -> MediaType.Videos; "audio" -> MediaType.Audio; else -> MediaType.Files }

/**
 * What the tab shows by where an item is linked (the web's LINKS, in "…"): the server's own filter ([key] is its
 * `kind`), kept from Android's chips of before.
 */
enum class MediaShow(val key: String?, val label: String, val words: String) {
    Everything(null, "Everything", " here"), OnCards("kanban", "On cards", " on cards"), OnIdeas("mindmap", "On ideas", " on ideas"), NotLinked("unlinked", "Not linked", " that is not linked")
}

/** Where an item is linked, as the web's linkOf: "Card: Ship 1.23", "Idea: Offline mode", or "Its card was deleted". */
data class MediaWhere(val what: String, val gone: Boolean, val icon: String, val go: String, val text: String)

fun mediaWhere(m: MediaItem): MediaWhere? {
    val l = m.link ?: return null
    if (l.type.isEmpty()) return null
    val what = when (l.type) { "node" -> "idea"; "todo" -> "subtask"; else -> "card" }
    val gone = m.linkStatus == "deleted"
    val head = what.replaceFirstChar { it.uppercase() }
    return MediaWhere(
        what, gone, if (what == "idea") "mindmap" else "kanban", if (what == "idea") "Go to the idea" else "Go to the card",
        if (gone) "Its $what was deleted" else "$head: ${m.linkLabel?.ifBlank { null } ?: "untitled"}",
    )
}

/** The search over names, links, projects and file types (the web's matches). */
fun mediaMatches(m: MediaItem, q: String): Boolean {
    val s = q.trim().lowercase()
    if (s.isEmpty()) return true
    return listOf(m.originalName, m.linkLabel.orEmpty(), m.projectName.orEmpty(), m.ext, m.kind).any { it.lowercase().contains(s) }
}

/**
 * Whether [m] is one of a card's, a subtask's or an idea's ([link]: type node with nodeId, task with taskId, todo with
 * taskId and todoId). A link of a type with no id is any item linked that way: the map's own media (type node) or the
 * board's (task).
 */
fun mediaMatchesLink(m: MediaItem, link: Map<String, String>): Boolean {
    val l = m.link ?: return false
    val type = link["type"].orEmpty()
    val node = link["nodeId"].orEmpty()
    val task = link["taskId"].orEmpty()
    val todo = link["todoId"].orEmpty()
    return when (type) {
        "node" -> l.type == "node" && (node.isEmpty() || l.nodeId == node)
        // One card's: its own (the server's linkType=task); none named: the board's, its subtasks' too.
        "task" -> if (task.isEmpty()) l.type == "task" || l.type == "todo" else l.type == "task" && l.taskId == task
        "todo" -> l.type == "todo" && (task.isEmpty() || l.taskId == task) && (todo.isEmpty() || l.todoId == todo)
        else -> false
    }
}

/** A link with an id names one card's or idea's media; without one it is the map's or the board's (a filter only). */
fun mediaLinkIsOne(link: Map<String, String>): Boolean = listOf("nodeId", "taskId", "todoId").any { !link[it].isNullOrEmpty() }

/** The server's `kind` for a link: a filter of the map's or the board's media. */
fun mediaLinkKind(link: Map<String, String>): String? = when (link["type"]) { "node" -> "mindmap"; "task", "todo" -> "kanban"; else -> null }

/** "Uploading 2 of 5 to Harbour, the open project": [where] is [mediaUploadWhere]. */
fun mediaUploadWords(i: Int, n: Int, where: String): String = "Uploading $i of $n$where"

/** The words after "Upload" (where it would go): said only while All is shown, as the web's destWords. */
fun mediaDestWords(allShown: Boolean, projectName: String?): String = when {
    !allShown -> ""
    projectName != null -> " to $projectName, the open project"
    else -> ", in no project"
}

/**
 * The words after "Uploading 2 of 5": where those files go ([to], a project by its alias; null: none), now that [open] is
 * the project open. Said while All is shown, and when another project was opened since they were picked.
 */
fun mediaUploadWhere(to: String?, open: String?, allShown: Boolean, name: (String) -> String): String {
    val here = to.orEmpty() == open.orEmpty()
    return when {
        here && !allShown -> ""
        to.isNullOrEmpty() -> ", in no project"
        else -> " to " + name(to) + if (here) ", the open project" else ""
    }
}

/** "Could not upload x.png: too big", or "Could not upload 3 files: x.png, too big". */
fun mediaFailWords(failed: List<Pair<String, String>>): String {
    val (name, why) = failed.first()
    return if (failed.size == 1) "Could not upload $name: $why" else "Could not upload ${failed.size} files: $name, $why"
}

/** "Uploaded 3 files". */
fun mediaPlural(n: Int, one: String) = "$n $one" + if (n == 1) "" else "s"

/** The empty state's words (the web's): with a search, for a kind or a filter, or none at all. */
fun mediaEmptyTitle(query: String, type: MediaType, show: MediaShow, allShown: Boolean, anyAtAll: Boolean, one: Boolean): String = when {
    query.isNotBlank() -> "Nothing matches “${query.trim()}”"
    !anyAtAll && one -> "Nothing attached here yet"
    !anyAtAll -> if (allShown) "No media yet" else "No media in this project yet"
    else -> "No " + type.word + show.words
}

/** The tab's sizes (media.css): tiles 160 and more across, three across under 560, the viewer's and the strip's. */
internal object MdDimens {
    val TileMin = 160.dp
    /** Under this width of the tab the kinds are a menu and the tiles three across, 8 apart. */
    val Narrow = 560.dp
    /** Under this width This project and All go into "…". */
    val ScopeFold = 760.dp
    /** Under this width Upload is its icon alone. */
    val UploadIcon = 400.dp
    val GapRow = DsDimens.S4
    val GapCol = DsDimens.S3
    val GapNarrow = DsDimens.S2
    val FaceIcon = 20.dp
    val StripTile = 56.dp
    val StripIcon = 16.dp
    /** The viewer's picture is padded 24 (12 on the phone) inside the stage. */
    val StagePad = DsDimens.S6
    val StagePadPhone = DsDimens.S3
    /** A drag across this far goes to the next or the previous one. */
    val SwipeMin = 64.dp
    /** The sound player is no wider than this. */
    val AudioMaxW = 480.dp
    val PctW = 56.dp
    /** The kinds' select under 560 (md-ksel). */
    val KindSelW = 132.dp
    val CountW = 52.dp
    /** A check's picture (wf-shot): 150 high, 180 on the phone. */
    val ShotH = 150.dp
    val ShotHPhone = 180.dp
    /** A check picture's shape before it has loaded, and the narrowest and widest it is drawn. */
    const val ShotRatio = 1.5f
    const val ShotRatioMin = 0.4f
    const val ShotRatioMax = 3f
    /** A picture's zoom (the web's CrundiDS.zoom): 1 is fitted; at most 8 (or 8 times its own size); the buttons by 1.5; a double tap to 2 or its own size. */
    const val ZoomMax = 8f
    const val ZoomStep = 1.5f
    const val ZoomDouble = 2f
}
