package mv.obitech.crundi.ui.workspace.media

import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.MediaItem
import mv.obitech.crundi.api.rememberServerImage
import mv.obitech.crundi.ui.ds.DsFoot
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workspace.rememberFilePicker
import mv.obitech.crundi.ui.workspace.rememberToast

/*
 * The media parts other tabs use (docs/design-system.md, Patterns, Media): an idea's strip (CrundiMedia.strip), one
 * card's or idea's media in a dialog (CrundiMedia.dialog), and the viewer (MediaViewer.kt).
 */

/**
 * An idea's strip (the Mindmap's details): squares of 56 that wrap, 8 apart, the picture or the kind's icon over its
 * extension, then Attach. [onOpen] is given the index of the one touched; no [onAttach], no Attach.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MediaStrip(items: List<MediaItem>, onOpen: (Int) -> Unit, onAttach: (() -> Unit)?, modifier: Modifier = Modifier) {
    FlowRow(
        modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
        itemVerticalAlignment = Alignment.CenterVertically,
    ) {
        items.forEachIndexed { i, m ->
            val name = m.originalName.ifBlank { "Untitled" }
            Box(
                Modifier.size(MdDimens.StripTile).clip(DsDimens.ShapeCtl).background(DsColors.Bg0).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl)
                    .clickable(role = Role.Button, onClickLabel = "Open $name") { onOpen(i) },
                contentAlignment = Alignment.Center,
            ) {
                val img = if (m.kind == "image") rememberServerImage(m.rawPath, maxPx = 200) else null
                if (img != null) Image(img, contentDescription = name, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                else MediaFace(m, MdDimens.StripIcon, DsType.MonoSmall)
            }
        }
        if (onAttach != null) DsButton("Attach", onAttach, small = true, icon = "paperclip", hint = "Attach files")
    }
}

/**
 * One card's or idea's media alone (the web's CrundiMedia.dialog with a linkFilter): a dialog, a sheet on the phone,
 * with the search, the tiles and Upload, which attaches there; its own viewer. [link]: type node with nodeId, task
 * with taskId, todo with taskId and todoId. A link with no id is the map's or the board's own media ("Media ·
 * Mindmap"): the kinds show too, and Upload sends to the project unlinked, as the web's. [onGo]: Go to the card or
 * the idea (by default the board or the map opens on it).
 */
@Composable
fun MediaDialog(title: String, project: String?, link: Map<String, String>, onClose: () -> Unit, onGo: ((MediaItem) -> Unit)? = null) {
    val api = LocalAppServices.current.api
    val ctx = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val toast = rememberToast()
    val scope = rememberCoroutineScope()
    val one = mediaLinkIsOne(link)
    val goDefault = rememberMediaGo()
    val go: (MediaItem) -> Unit = onGo ?: goDefault
    var state by remember(project, link) { mutableStateOf(MediaState(project = project)) }
    var reload by remember { mutableIntStateOf(0) }
    var viewing by remember { mutableStateOf<Pair<List<MediaItem>, Int>?>(null) }
    LaunchedEffect(project, link, reload) {
        runCatching { api.media.list(project, includeGeneral = false, kind = mediaLinkKind(link)).filter { mediaMatchesLink(it, link) } }
            .onSuccess { state = state.copy(items = it, error = null) }
            // Left before it came: nothing failed, so nothing is said (F37, nit 7).
            .onFailure { if (it is kotlinx.coroutines.CancellationException) throw it; state = state.copy(error = errorText(it)) }
    }
    LaunchedEffect(api) { api.events.changes("media").collect { reload++ } }
    val sender = remember(project, link) {
        MediaSender(upload = { f, p -> api.media.upload(f.name, f.size, project = p, link = if (one) link else null, open = f.open) }, toast = toast, after = { reload++ })
    }
    DisposableEffect(sender) { sender.onScreen = true; onDispose { sender.onScreen = false } }
    val pick = rememberFilePicker { files -> mediaSend { sender.send(files, project, "") } }
    val cb = MediaCallbacks(
        onType = { state = state.copy(type = it) },
        onUpload = { if (sender.uploading == null) pick() },
        onRetryUploadOf = { f -> mediaSend { sender.retry(f) } },
        onOpen = { list, i -> viewing = list to i },
        onDownload = { m -> scope.launch { saveMedia(ctx, m, api, toast) } },
        onCopyPath = { clipboard.setText(AnnotatedString(it.path)); toast("Path copied") },
        onGo = { m -> viewing = null; onClose(); go(m) },
        onDelete = { m -> scope.launch { runCatching { api.media.delete(m.id) }.onSuccess { toast("Deleted"); reload++ }.onFailure { toast("Could not delete it: " + errorText(it)) } } },
        onRetry = { reload++ },
    )
    MediaDialogFrame(title, onClose) { MediaScreen(state.copy(uploading = sender.uploading, uploadFails = sender.fails), cb = cb, mode = if (one) MediaMode.One else MediaMode.Some) }
    viewing?.let { (list, i) -> MediaViewer(list, i, onClose = { viewing = null }, onGo = cb.onGo) }
}

/** The dialog round the media (a sheet on the phone): the title, the media at a fixed height, Close at the foot. */
@Composable
fun MediaDialogFrame(title: String, onClose: () -> Unit, phone: Boolean = dsPhone(), body: @Composable () -> Unit) {
    val h = LocalConfiguration.current.screenHeightDp.dp
    // The web's md-dlg__b: min(560, the window less 200); on the phone 64% of it.
    val bodyH = if (phone) h * 0.64f else minOf(560.dp, h * 0.7f - 120.dp)
    DsDialog(onClose, title, phone = phone, closeButton = false) {
        Column {
            Box(Modifier.fillMaxWidth().height(bodyH).padding(top = DsDimens.S2)) { body() }
            DsFoot(phone, Modifier.padding(horizontal = DsDimens.S2).padding(top = DsDimens.S1)) { DsButton("Close", onClose, it) }
        }
    }
}
