package mv.obitech.crundi.ui.shell

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.RectF
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import java.io.ByteArrayOutputStream
import java.io.InputStream
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mv.obitech.crundi.Pickers
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.IconResult
import mv.obitech.crundi.api.ProjectIconsUnsupported
import mv.obitech.crundi.api.rememberServerImage
import mv.obitech.crundi.ui.components.errorText
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCropState
import mv.obitech.crundi.ui.ds.DsCropView
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsPicSize
import mv.obitech.crundi.ui.ds.DsProjectPicture
import mv.obitech.crundi.ui.ds.dsCropBitmap
import mv.obitech.crundi.ui.ds.dsFloatShadow
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.ds.dsProjectLetters
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/**
 * The project's Icon… sheet (build spec 3.10), from the project menu. On the
 * phone a bottom sheet titled "Icon for <name>"; on a tablet a dialog of the
 * same content, 400 wide.
 *
 * The picture at 64 and where it comes from ("Your own", "Found in
 * assets/icon.png", "Letters"); Upload an image (Replace once one is yours)
 * opens the system's picker for a PNG, JPEG, WebP, SVG or ICO; a file over
 * 2 MB is refused before it goes. Then the crop in the picture's place, with
 * Save and Cancel: an untouched square goes up as it is (an SVG stays an
 * SVG), anything else as a PNG of the crop (Q17). Remove yours shows what is
 * found, or the letters. The server's words for what is wrong show under the
 * buttons as they are.
 *
 * After a save or a removal the state broadcast brings the project's new
 * address (it changes with the picture), so nothing is cached here; until it
 * arrives the sheet shows what the server answered.
 *
 * [supported]: the server lists "project-icon-own". Without it the sheet says
 * the server does not support your own icons and offers nothing to change.
 */
@Composable
fun ProjectIconSheet(project: ProjectSummary, supported: Boolean, onDismiss: () -> Unit) {
    val api = LocalAppServices.current.api
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val model = remember(project.alias) { ProjectIconModel() }
    val now by rememberUpdatedState(project)
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        Pickers.active = false
        if (uri != null) scope.launch {
            model.error = null
            when (val got = withContext(Dispatchers.IO) { readPicked(ctx, uri) }) {
                is Picked.Ok -> model.pick = got.pick
                Picked.TooBig -> model.error = TOO_BIG
                Picked.Unreadable -> model.error = UNREADABLE
            }
        }
    }
    val close by rememberUpdatedState(onDismiss)
    val actions = remember(model, api, picker) {
        ProjectIconActions(
            pick = { if (model.busy == null) { Pickers.active = true; picker.launch(ICON_TYPES) } },
            save = save@{
                val p = model.pick ?: return@save
                if (model.busy != null) return@save
                model.busy = IconBusy.Saving
                model.error = null
                scope.launch {
                    val before = now.icon
                    model.attempt {
                        // Only a square picture, left as it is, goes up as it is: the server refuses anything else as "Not a square picture".
                        val (bytes, type) = if (p.square && p.crop.untouched()) p.bytes to p.type
                            else withContext(Dispatchers.Default) { pngOf(dsCropBitmap(p.bitmap, p.crop.rect(), p.crop.outputSide())) } to "image/png"
                        val r = api.projectIcons.upload(now.alias, bytes, type)
                        model.answered = IconAnswer(before, r)
                        model.pick = null
                    }
                }
            },
            cancel = { if (model.busy == null) { model.pick = null; model.error = null } },
            remove = remove@{
                if (model.busy != null) return@remove
                model.busy = IconBusy.Removing
                model.error = null
                scope.launch {
                    val before = now.icon
                    model.attempt { model.answered = IconAnswer(before, api.projectIcons.remove(now.alias)) }
                }
            },
            done = { close() },
        )
    }
    val shown = model.shown(project)
    val picture = rememberServerImage(shown.icon, 256)
    val title = iconSheetTitle(project)
    DsTheme {
        if (dsPhone()) {
            DsBottomSheet(onDismiss, title = title) { ProjectIconBody(project, supported, model, picture, actions, phone = true) }
        } else {
            Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
                DsTheme {
                    Box(Modifier.padding(DsDimens.S4)) {
                        ProjectIconDialog(title) { ProjectIconBody(project, supported, model, picture, actions, phone = false) }
                    }
                }
            }
        }
    }
}

/** "Icon for Atlas". */
internal fun iconSheetTitle(project: ProjectSummary): String = "Icon for " + project.name.ifEmpty { project.alias }

/** Where a project's picture comes from, as the sheet says it (the web's shlIconSource). */
internal fun iconSourceWords(source: String?, foundAt: String?, icon: String?): String = when {
    source == "own" -> "Your own"
    source == "found" || (source == null && !icon.isNullOrEmpty()) -> if (!foundAt.isNullOrEmpty()) "Found in $foundAt" else "Found in the project folder"
    else -> "Letters"
}

/**
 * The source line with the path in mono (F159: paths are mono; the words stay in the sans face): "Found in" and
 * then [foundAt] as a figure.
 */
internal fun iconSourceLine(source: String?, foundAt: String?, icon: String?): AnnotatedString {
    val words = iconSourceWords(source, foundAt, icon)
    val path = foundAt?.takeIf { it.isNotEmpty() && words == "Found in $it" }
    return buildAnnotatedString {
        if (path == null) append(words)
        else {
            append("Found in ")
            // The path in mono, in the line's own --t2 (F286).
            pushStyle(DsType.Figures.toSpanStyle().copy(color = DsColors.T2)); append(path); pop()
        }
    }
}

/**
 * An SVG's own width over height (F189), read from its root element: the viewBox's width and height, else its
 * width and height attributes when both are plain lengths in the same unit. Null when it gives neither (a
 * percentage, no size at all): then it is not known to be square.
 */
internal fun svgAspect(svg: String): Float? {
    val root = Regex("<svg\\b[^>]*>", RegexOption.IGNORE_CASE).find(svg)?.value ?: return null
    fun attr(name: String) = Regex("(?<![\\w:-])" + name + "\\s*=\\s*([\"'])(.*?)\\1", RegexOption.DOT_MATCHES_ALL).find(root)?.groupValues?.get(2)?.trim()
    attr("viewBox")?.split(Regex("[\\s,]+"))?.mapNotNull { it.toFloatOrNull() }?.takeIf { it.size == 4 }?.let { (_, _, w, h) ->
        if (w > 0f && h > 0f) return w / h
    }
    val length = Regex("([0-9]*\\.?[0-9]+(?:[eE][-+]?[0-9]+)?)\\s*(px|pt|pc|mm|cm|in|em|ex)?")
    val w = attr("width")?.let { length.matchEntire(it) } ?: return null
    val h = attr("height")?.let { length.matchEntire(it) } ?: return null
    if (w.groupValues[2] != h.groupValues[2]) return null
    val wv = w.groupValues[1].toFloat(); val hv = h.groupValues[1].toFloat()
    return if (wv > 0f && hv > 0f) wv / hv else null
}

/** Whether an aspect is square, within a rounding's width. */
internal fun squareAspect(aspect: Float?): Boolean = aspect != null && kotlin.math.abs(aspect - 1f) < 0.001f

/** What the picker offers (3.10's accept list). */
internal val ICON_TYPES = arrayOf("image/png", "image/jpeg", "image/webp", "image/svg+xml", "image/x-icon", "image/vnd.microsoft.icon")
internal const val ICON_MAX_BYTES = 2 * 1024 * 1024
internal const val TOO_BIG = "The picture is over 2 MB"
internal const val UNREADABLE = "That picture could not be read"

/** Which button is busy. */
internal enum class IconBusy { Saving, Removing }

/** A save's or removal's answer, and the address the project had when it was asked: shown until the broadcast changes that address. */
@Immutable
internal data class IconAnswer(val before: String?, val result: IconResult)

/** The picture as the sheet shows it now. */
@Immutable
internal data class IconShown(val icon: String?, val source: String?, val foundAt: String?) {
    val words: String get() = iconSourceWords(source, foundAt, icon)
    /** The same with the path in mono. */
    val line: AnnotatedString get() = iconSourceLine(source, foundAt, icon)
}

/**
 * A picture chosen for the crop: its bytes and type as chosen (they go up as they are when the picture is [square]
 * and the crop untouched), and what was drawn of it. An SVG is square only when its own viewBox or size says so
 * (svgAspect); it is drawn in its own shape, 512 on its longer side.
 */
@Stable
internal class IconPick(val bytes: ByteArray, val type: String, val bitmap: Bitmap, val square: Boolean = bitmap.width == bitmap.height) {
    val image: ImageBitmap = bitmap.asImageBitmap()
    val crop = DsCropState(bitmap.width, bitmap.height)
}

/** The sheet's own state: the crop, which button is busy, the server's words, and whether the server turned out not to have the routes. */
@Stable
internal class ProjectIconModel(
    pick: IconPick? = null,
    busy: IconBusy? = null,
    error: String? = null,
    unsupported: Boolean = false,
    answered: IconAnswer? = null,
) {
    var pick by mutableStateOf(pick)
    var busy by mutableStateOf(busy)
    var error by mutableStateOf(error)
    var unsupported by mutableStateOf(unsupported)
    var answered by mutableStateOf(answered)

    /** The project's own fields, or the last answer while the broadcast has not yet brought it. */
    fun shown(p: ProjectSummary): IconShown {
        val a = answered
        if (a != null && p.icon == a.before) return IconShown(a.result.icon, a.result.iconSource, null)
        return IconShown(p.icon, p.iconSource, p.iconFoundAt)
    }

    /** Run a call: the server's words on failure, "not supported" for an older server, the busy button freed either way. */
    suspend fun attempt(call: suspend () -> Unit) {
        try { call() }
        catch (e: CancellationException) { throw e }
        catch (e: ProjectIconsUnsupported) { unsupported = true; pick = null }
        catch (e: Exception) { error = iconErrorWords(e) }
        finally { busy = null }
    }
}

/** What went wrong, in the server's own words where it gave a reason; the house's words for no network or a lost sign-in. */
internal fun iconErrorWords(e: Throwable): String =
    if (e is ApiException && e.status in 400..599 && e.status != 401 && e.message.isNotBlank()) e.message.trim() else errorText(e)

/** What the sheet's buttons do. */
@Immutable
internal class ProjectIconActions(
    val pick: () -> Unit = {},
    val save: () -> Unit = {},
    val cancel: () -> Unit = {},
    val remove: () -> Unit = {},
    val done: () -> Unit = {},
)

/**
 * The tablet's dialog of the sheet (the web's shl-sheet--dialog): 400 wide (less on a narrow window), --bg2, a
 * --line-2 hairline, radius 12, the floating shadow; the title as a sheet's, then the content.
 */
@Composable
internal fun ProjectIconDialog(title: String, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val shape = RoundedCornerShape(DsDimens.RPanel)
    Column(
        modifier
            .widthIn(max = IconDialogW)
            .fillMaxWidth()
            .dsFloatShadow(DsDimens.RPanel)
            .background(DsColors.Bg2, shape)
            .border(DsDimens.Hairline, DsColors.Line2, shape)
            .semantics { paneTitle = title }
            .padding(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.S2, bottom = DsDimens.S4),
    ) {
        Text(
            title,
            style = DsType.Control.copy(color = DsColors.T2),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(start = DsDimens.SheetRowPadH, end = DsDimens.SheetRowPadH, top = DsDimens.S1, bottom = DsDimens.S2).semantics { heading() },
        )
        content()
    }
}

private val IconDialogW = 400.dp

/**
 * The sheet's content, the same in the phone's sheet and the tablet's dialog: the picture and its source, or the
 * crop; the buttons; the server's words in --bad under them.
 */
@Composable
internal fun ProjectIconBody(
    project: ProjectSummary,
    supported: Boolean,
    model: ProjectIconModel,
    picture: ImageBitmap?,
    actions: ProjectIconActions,
    phone: Boolean,
) {
    val shown = model.shown(project)
    val letters = dsProjectLetters(project.name.ifEmpty { project.alias })
    val pick = model.pick
    Column(Modifier.fillMaxWidth()) {
        if (!supported || model.unsupported) {
            Now(picture.takeIf { !shown.icon.isNullOrEmpty() }, letters, shown.line)
            Text(
                ProjectIconsUnsupported.WORDS,
                style = DsType.Control.copy(color = DsColors.T2),
                modifier = Modifier.padding(start = DsDimens.S3, end = DsDimens.S3, top = DsDimens.S1, bottom = DsDimens.S2),
            )
            Foot(actions.done)
            return@Column
        }
        if (pick != null) {
            // The crop step's title, with the set's crop icon (F198).
            Row(
                Modifier.fillMaxWidth().padding(start = DsDimens.S3, end = DsDimens.S3, top = DsDimens.S1).semantics(mergeDescendants = true) { heading() },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                // The web's shl-icon__step: the words in --t2, the icon in --t3.
                DsIcon("crop", tint = DsColors.T3)
                Text(CROP_TITLE, style = DsType.Control.copy(color = DsColors.T2), maxLines = 1)
            }
            Box(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), contentAlignment = Alignment.Center) {
                DsCropView(pick.image, pick.crop, Modifier.fillMaxWidth(), phone = phone)
            }
            Buttons(centred = true) {
                val saving = model.busy == IconBusy.Saving
                DsButton(if (saving) "Saving…" else "Save", actions.save, variant = DsButtonVariant.Primary, icon = "check", busy = saving)
                DsButton("Cancel", actions.cancel, enabled = model.busy == null)
            }
        } else {
            Now(picture.takeIf { !shown.icon.isNullOrEmpty() }, letters, shown.line)
            val own = shown.source == "own"
            Buttons {
                DsButton(if (own) "Replace" else "Upload an image", actions.pick, icon = "upload", enabled = model.busy == null)
                if (own) DsButton("Remove yours", actions.remove, variant = DsButtonVariant.Danger, icon = "trash", busy = model.busy == IconBusy.Removing)
            }
        }
        model.error?.let { words ->
            Text(
                words,
                style = DsType.Meta.copy(color = DsColors.Bad),
                modifier = Modifier.padding(start = DsDimens.S3, end = DsDimens.S3, bottom = DsDimens.S2).semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
        if (pick == null) Foot(actions.done)
    }
}

/** Done at the foot, on the right (the web's shl-icon__foot, F281): a way out that can be seen, on the phone and the tablet. */
@Composable
private fun Foot(done: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(start = DsDimens.S3, end = DsDimens.S3, top = DsDimens.S2), horizontalArrangement = Arrangement.End) {
        DsButton("Done", done, variant = DsButtonVariant.Ghost)
    }
}

/** The crop step's title (beside the set's `crop` icon). */
internal const val CROP_TITLE = "Crop to a square"

/** The picture now, at 64, and where it comes from in 12 --t2, a path in mono (the web's shl-icon__now). */
@Composable
private fun Now(picture: ImageBitmap?, letters: String, words: AnnotatedString) {
    Row(
        Modifier.fillMaxWidth().padding(start = DsDimens.S3, end = DsDimens.S3, top = DsDimens.S2, bottom = DsDimens.S3),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S3),
    ) {
        if (picture != null) DsProjectPicture(picture, letters, DsPicSize.S64)
        else {
            // The letters on --bg3 here, as the web's .shl-icon__now > .ds-pic: --bg2 would vanish on the sheet's own --bg2.
            val s = DsPicSize.S64
            Box(Modifier.size(s.side).background(DsColors.Bg3, RoundedCornerShape(s.radius)).clearAndSetSemantics { }, contentAlignment = Alignment.Center) {
                Text(letters, style = DsType.MonoSmall.copy(fontSize = s.letters, lineHeight = s.letters, fontWeight = FontWeight.Medium, color = DsColors.T2), maxLines = 1, softWrap = false)
            }
        }
        Text(words, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
    }
}

/**
 * The buttons' row (the web's shl-icon__acts): 8 apart, 12 in from the sides; [centred] under the crop's stage
 * (shl-icon__acts--crop, F281).
 */
@Composable
private fun Buttons(centred: Boolean = false, content: @Composable () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(start = DsDimens.S3, end = DsDimens.S3, bottom = DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = if (centred) Arrangement.spacedBy(DsDimens.S2, Alignment.CenterHorizontally) else Arrangement.spacedBy(DsDimens.S2),
    ) { content() }
}

// ─── Reading the chosen picture ───

private sealed interface Picked {
    class Ok(val pick: IconPick) : Picked
    data object TooBig : Picked
    data object Unreadable : Picked
}

/** The chosen file: refused over 2 MB before anything goes, drawn for the crop (an SVG at 512 a side). Off the main thread. */
private fun readPicked(ctx: Context, uri: Uri): Picked {
    val bytes = runCatching { ctx.contentResolver.openInputStream(uri)?.use { readUpTo(it, ICON_MAX_BYTES + 1) } }.getOrNull() ?: return Picked.Unreadable
    if (bytes.size > ICON_MAX_BYTES) return Picked.TooBig
    val type = iconContentType(runCatching { ctx.contentResolver.getType(uri) }.getOrNull(), bytes)
    val bmp = decodeForCrop(bytes, type) ?: return Picked.Unreadable
    val square = if (type == "image/svg+xml") squareAspect(svgAspect(String(bytes, Charsets.UTF_8))) else bmp.width == bmp.height
    return Picked.Ok(IconPick(bytes, type, bmp, square))
}

/** At most [max] bytes of [input] (one more than the limit is enough to know it is over). */
private fun readUpTo(input: InputStream, max: Int): ByteArray {
    val out = ByteArrayOutputStream()
    val buf = ByteArray(16 * 1024)
    while (out.size() < max) {
        val n = input.read(buf, 0, minOf(buf.size, max - out.size()))
        if (n < 0) break
        out.write(buf, 0, n)
    }
    return out.toByteArray()
}

/** The picture's type from its first bytes (what the server reads too), else what the phone said, else PNG. */
internal fun iconContentType(declared: String?, bytes: ByteArray): String {
    fun at(i: Int) = if (i < bytes.size) bytes[i].toInt() and 0xFF else -1
    fun ascii(from: Int, s: String) = s.indices.all { at(from + it) == s[it].code }
    return when {
        at(0) == 0x89 && ascii(1, "PNG") -> "image/png"
        at(0) == 0xFF && at(1) == 0xD8 && at(2) == 0xFF -> "image/jpeg"
        ascii(0, "RIFF") && ascii(8, "WEBP") -> "image/webp"
        at(0) == 0 && at(1) == 0 && at(2) == 1 && at(3) == 0 -> "image/x-icon"
        String(bytes, 0, minOf(bytes.size, 1024), Charsets.UTF_8).contains("<svg") -> "image/svg+xml"
        declared == "image/vnd.microsoft.icon" -> "image/x-icon"
        !declared.isNullOrEmpty() && declared.startsWith("image/") -> declared
        else -> "image/png"
    }
}

/**
 * The picture for the crop, at most 2048 on its longer side; an SVG drawn in its own shape, 512 on its longer side
 * (square when its shape is not known). Null when the phone cannot draw it.
 */
private fun decodeForCrop(bytes: ByteArray, type: String): Bitmap? = runCatching {
    if (type == "image/svg+xml") {
        val svg = com.caverock.androidsvg.SVG.getFromInputStream(bytes.inputStream())
        if (svg.documentViewBox == null && svg.documentWidth > 0 && svg.documentHeight > 0) svg.setDocumentViewBox(0f, 0f, svg.documentWidth, svg.documentHeight)
        val aspect = svgAspect(String(bytes, Charsets.UTF_8)) ?: svg.documentViewBox?.takeIf { it.width() > 0f && it.height() > 0f }?.let { it.width() / it.height() } ?: 1f
        svg.setDocumentWidth("100%"); svg.setDocumentHeight("100%")
        val long = 512
        val w = (if (aspect >= 1f) long else Math.round(long * aspect)).coerceAtLeast(1)
        val h = (if (aspect >= 1f) Math.round(long / aspect) else long).coerceAtLeast(1)
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        svg.renderToCanvas(Canvas(bmp), RectF(0f, 0f, w.toFloat(), h.toFloat()))
        return@runCatching bmp
    }
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@runCatching null
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= 2048) sample *= 2
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
}.getOrNull()

/** A bitmap as PNG bytes. */
private fun pngOf(bmp: Bitmap): ByteArray = ByteArrayOutputStream().also { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()

