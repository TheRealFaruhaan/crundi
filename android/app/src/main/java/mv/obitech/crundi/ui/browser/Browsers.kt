package mv.obitech.crundi.ui.browser

import android.graphics.BitmapFactory
import android.widget.Toast
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import mv.obitech.crundi.Downloads
import mv.obitech.crundi.api.DownloadInfo
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.BrowserPlaces
import mv.obitech.crundi.api.model.ServerBrowser
import mv.obitech.crundi.ui.chats.MediaImage
import mv.obitech.crundi.ui.chats.ZoomViewer
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsEdge
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.operations.NotLoaded
import mv.obitech.crundi.ui.operations.SettingsAsk
import mv.obitech.crundi.ui.operations.SettingsField
import mv.obitech.crundi.ui.operations.SettingsForm
import mv.obitech.crundi.ui.operations.SettingsQuestion
import mv.obitech.crundi.ui.operations.question
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workspace.rememberToast
import java.net.URI
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/*
 * The Browsers tab (build spec 7c, 3.10; the web's crundi-browsers.js): the hidden browsers a project has, on this
 * server or on a desktop app, that chats open with browser_open. Open one at a device's size, send it somewhere, take a
 * picture of it, close it. A picture is taken when it is asked for and stays with the time it was taken: no clock and no
 * polling. (The phone's own interactive browser, [LiveBrowser], lives in the workbench Browser pane.)
 */

/** A size a browser can be opened at, the web's list in its order. */
data class DeviceProfile(val name: String, val w: Int, val h: Int) {
    val label get() = "$name $w×$h"
}

val DEVICE_PROFILES = listOf(
    DeviceProfile("Desktop", 1280, 720),
    DeviceProfile("Full HD", 1920, 1080),
    DeviceProfile("iPhone SE", 375, 667),
    DeviceProfile("iPhone X", 375, 812),
    DeviceProfile("iPhone 12 Pro", 390, 844),
    DeviceProfile("iPhone 14 Pro", 393, 852),
    DeviceProfile("iPhone 15 Pro", 393, 852),
    DeviceProfile("iPhone 16 Pro", 393, 852),
    DeviceProfile("iPhone 16 Pro Max", 430, 932),
    DeviceProfile("iPad Air", 820, 1180),
    DeviceProfile("iPad Pro", 1024, 1366),
    DeviceProfile("Pixel 7", 412, 915),
    DeviceProfile("Pixel 9 Pro", 430, 932),
    DeviceProfile("Galaxy S24 Ultra", 412, 915),
    DeviceProfile("Galaxy Z Fold 5", 344, 882),
    DeviceProfile("Surface Pro 9", 1200, 1800),
)
val DEFAULT_PROFILE = DEVICE_PROFILES.indexOfFirst { it.name == "iPhone 16 Pro" }

/** A browser's picture: being taken, taken [at] ("14:02"), or why there is none. [png]: what Save writes. */
class Shot(val image: ImageBitmap? = null, val at: String = "", val busy: Boolean = false, val error: String? = null, val png: ByteArray? = null) {
    fun with(busy: Boolean = false, error: String? = null) = Shot(image, at, busy, error, png)
    val whole get() = image != null && !busy && error == null
}

/** What the bar holds: typed or chosen here, so a refresh keeps it. */
data class NewBrowser(
    val url: String = "http://localhost:3000",
    val device: Int = DEFAULT_PROFILE,
    /** "", "server" or "desktop" (a choice only when both can run one). */
    val on: String = "",
    val busy: Boolean = false,
    /** Open was pressed with nothing to open. */
    val invalid: Boolean = false,
)

/** [browsers] null: not here yet. [error]: why they did not load; what is known stays under it. */
data class ServerBrowsersState(
    val browsers: List<ServerBrowser>? = null,
    val places: BrowserPlaces? = null,
    val error: String? = null,
    val shots: Map<String, Shot> = emptyMap(),
    /** A project's name by its alias. */
    val projects: Map<String, String> = emptyMap(),
)

class BrowsersEvents(
    val onNew: (NewBrowser) -> Unit = {},
    val onOpen: () -> Unit = {},
    val onGoTo: (ServerBrowser) -> Unit = {},
    val onShot: (ServerBrowser) -> Unit = {},
    val onEnlarge: (ServerBrowser) -> Unit = {},
    val onClose: (ServerBrowser) -> Unit = {},
    val onRetry: () -> Unit = {},
)

private val SCHEME = Regex("^([a-z][a-z0-9+.-]*://|(about|data|blob):)", RegexOption.IGNORE_CASE)
private val THIS_MACHINE = Regex("^(localhost|127(\\.\\d{1,3}){3}|0\\.0\\.0\\.0|\\[::1])(:|/|$)", RegexOption.IGNORE_CASE)

/** An address as typed: this machine's gets http://, any other without a scheme https://. Null for nothing typed. */
fun serverTarget(typed: String): String? {
    val v = typed.trim()
    return when {
        v.isEmpty() -> null
        SCHEME.containsMatchIn(v) -> v
        else -> (if (THIS_MACHINE.containsMatchIn(v)) "http://" else "https://") + v
    }
}

/** What a browser is called: its own name, or where it is when nobody gave it one. */
fun browserTitle(b: ServerBrowser): String =
    if (b.name.isEmpty() || b.name == "default" || Regex("^browser-\\d+$").matches(b.name)) runCatching { URI(b.url).authority }.getOrNull() ?: b.url.ifEmpty { "Browser" } else b.name

/** Where it runs, in words. */
fun browserPlace(b: ServerBrowser): String = b.hostName.ifEmpty { when (b.on) { "server" -> "This server"; "desktop" -> "Desktop app"; else -> "" } }

/** Its project, size and console lines. */
fun browserMeta(b: ServerBrowser, project: String?): String = listOfNotNull(
    project ?: b.alias.ifEmpty { null },
    if (b.width > 0) "${b.width}×${b.height}" else null,
    if (b.consoleLogCount > 0) "${b.consoleLogCount} console line" + (if (b.consoleLogCount == 1) "" else "s") else null,
).joinToString(" · ")

/** The tab's own sizes (the web's br-). */
private object BrDims {
    /** From this width the bar is one row. */
    val OneRow = 700.dp
    val OnW = 140.dp
    val DeviceW = 200.dp
    /** A card is at least this wide, three across at most, and the cards together no wider than this. */
    val CardMin = 300.dp
    const val ACROSS = 3
    val GridMax = 1320.dp
    const val PICTURE = 16f / 10f
    const val BUSY = .4f
    val PictureIcon = 20.dp
    val HeadMin = 28.dp
}

@Composable
fun ServerBrowsersScreen(s: ServerBrowsersState, new: NewBrowser = NewBrowser(), ev: BrowsersEvents = BrowsersEvents(), canOpen: Boolean = true) = DsTheme {
    Column(Modifier.fillMaxSize().background(DsColors.Bg0).imePadding()) {
        OpenBar(new, s.places, canOpen, ev)
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            val pad = if (dsPhone()) DsDimens.S3 else DsDimens.S4
            val gap = DsDimens.S4
            val room = minOf(maxWidth - pad * 2, BrDims.GridMax)
            val across = ((room + gap) / (BrDims.CardMin + gap)).toInt().coerceIn(1, BrDims.ACROSS)
            LazyVerticalGrid(
                GridCells.Fixed(across), Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = pad, top = pad, bottom = pad, end = maxOf(pad, maxWidth - pad - room)),
                horizontalArrangement = Arrangement.spacedBy(gap), verticalArrangement = Arrangement.spacedBy(gap),
            ) {
                val list = s.browsers.orEmpty()
                val whole: (String, @Composable () -> Unit) -> Unit = { key, draw -> item(key, span = { GridItemSpan(maxLineSpan) }) { draw() } }
                when {
                    s.error != null && s.browsers == null -> whole("error") { NotLoaded("the browsers", s.error, "globe", ev.onRetry, fill = false) }
                    s.error != null -> whole("error") { DsAlertLine(DsAlertTone.Bad, "Could not refresh the browsers: ${s.error}", Modifier.fillMaxWidth(), actionLabel = "Retry", onAction = ev.onRetry) }
                    s.browsers == null -> whole("loading") { DsLoading(fill = false) }
                    list.isEmpty() -> whole("empty") { DsEmpty("No browsers open", icon = "globe", body = "Open one at a device’s size, or ask Claude to look at a page.", fill = false) }
                }
                items(list, key = { it.key }) { b -> BrowserCard(b, s.projects[b.alias], s.shots[b.key], ev) }
            }
        }
    }
}

/** The address, where it runs, the device and Open: one row, or on a phone and in a narrow panel the address over the rest. */
@Composable
private fun OpenBar(new: NewBrowser, places: BrowserPlaces?, canOpen: Boolean, ev: BrowsersEvents) = BoxWithConstraints(Modifier.fillMaxWidth().dsEdge(top = false)) {
    val phone = dsPhone()
    val h = if (phone) DsDimens.HField else DsDimens.HSm
    val address: @Composable (Modifier) -> Unit = { m -> AddressField(new.url, { ev.onNew(new.copy(url = it, invalid = false)) }, ev.onOpen, m, h, error = if (new.invalid) "" else null) }
    val on: @Composable (Modifier) -> Unit = { m ->
        DsSelect(new.on, listOf(DsOption("", "Runs anywhere"), DsOption("server", "This server", "Reaches its own localhost"), DsOption("desktop", "Desktop app", "Reaches your network")), { ev.onNew(new.copy(on = it)) }, m, label = "Runs on", small = !phone, height = h)
    }
    val device: @Composable (Modifier) -> Unit = { m ->
        DsSelect(new.device.toString(), DEVICE_PROFILES.mapIndexed { i, d -> DsOption("$i", d.label) }, { ev.onNew(new.copy(device = it.toInt())) }, m, label = "Device", small = !phone, height = h)
    }
    val open: @Composable () -> Unit = {
        DsButton("Open", ev.onOpen, if (phone) Modifier.height(h) else Modifier, variant = DsButtonVariant.Primary, small = !phone, icon = "plus", busy = new.busy, enabled = canOpen)
    }
    val two = places?.server == true && places.desktop
    if (maxWidth >= BrDims.OneRow) Row(
        Modifier.fillMaxWidth().heightIn(min = DsDimens.HRow).padding(horizontal = DsDimens.S3), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        address(Modifier.weight(1f))
        if (two) on(Modifier.width(BrDims.OnW))
        device(Modifier.width(BrDims.DeviceW))
        open()
    } else Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        if (phone) Text("Browsers", style = DsType.PhTitlePhone, modifier = Modifier.semantics { heading() })
        address(Modifier.fillMaxWidth())
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            if (two) on(Modifier.weight(1f))
            device(Modifier.weight(1f))
            open()
        }
    }
}

/** An address: mono, the keyboard for one, and Go on it does [onGo]. */
@Composable
internal fun AddressField(value: String, onChange: (String) -> Unit, onGo: () -> Unit, modifier: Modifier = Modifier, height: Dp = dsFieldHeight(), placeholder: String = "https://example.com", error: String? = null) =
    DsSmallField(
        value, onChange, modifier.semantics { contentDescription = "Address" }, placeholder = placeholder, mono = true, error = error, height = height,
        keyboard = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, autoCorrectEnabled = false),
        actions = KeyboardActions(onGo = { onGo() }),
    )

/** A browser: its picture, pressed to take or enlarge it; its name, where it runs and "…"; its address; its project, size and lines. */
@Composable
private fun BrowserCard(b: ServerBrowser, project: String?, shot: Shot?, ev: BrowsersEvents) {
    val title = browserTitle(b)
    val acts = dsActs(
        listOf(DsActItem("Go to", "globe") { ev.onGoTo(b) }, DsActItem("Screenshot", "image") { ev.onShot(b) }),
        listOf(DsActItem("Close", "x", danger = true) { ev.onClose(b) }),
    )
    var more by remember { mutableStateOf(false) }
    var held by remember { mutableStateOf(false) }
    Column(
        Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCard).clip(DsDimens.ShapeCard)
            .pointerInput(Unit) { detectTapGestures(onLongPress = { held = true }) }.semantics { onLongClick("Menu") { held = true; true } },
    ) {
        Picture(shot, title, onPress = { if (shot?.whole == true) ev.onEnlarge(b) else if (shot?.busy != true) ev.onShot(b) }, onHold = { held = true })
        Column(Modifier.fillMaxWidth().padding(start = DsDimens.S3, end = DsDimens.S2, top = DsDimens.S2, bottom = DsDimens.S3)) {
            Row(Modifier.fillMaxWidth().heightIn(min = BrDims.HeadMin), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Text(title, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                val place = browserPlace(b)
                if (place.isNotEmpty()) DsTag(place)
                Box {
                    DsIconButton("more", "More for $title", { more = true }, row = true, open = more)
                    DsActionMenu(more, { more = false }, acts, title = title, alignEnd = true)
                    DsActionMenu(held, { held = false }, acts, title = title)
                }
            }
            if (b.url.isNotEmpty()) Text(b.url, style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis)
            val meta = browserMeta(b, project)
            if (meta.isNotEmpty()) Text(meta, style = DsType.Meta, modifier = Modifier.padding(top = DsDimens.S1))
        }
    }
}

@Composable
private fun Picture(shot: Shot?, title: String, onPress: () -> Unit, onHold: () -> Unit) {
    val image = shot?.image
    val say = if (shot?.whole == true) "Enlarge the picture of $title, taken ${shot.at}" else "Take a picture of $title"
    Box(
        Modifier.fillMaxWidth().aspectRatio(BrDims.PICTURE).background(DsColors.Bg0).dsEdge(top = false)
            .combinedClickable(role = Role.Button, onClickLabel = say, onLongClick = onHold, onClick = onPress).semantics { contentDescription = say },
        contentAlignment = Alignment.Center,
    ) {
        if (image != null) Image(image, null, Modifier.fillMaxSize().alpha(if (shot.busy) BrDims.BUSY else 1f), contentScale = ContentScale.Fit)
        val corner = Modifier.align(Alignment.BottomEnd).padding(DsDimens.S2).background(DsColors.Bg2, DsDimens.ShapeKbd).padding(horizontal = DsDimens.S1)
        when {
            shot?.busy == true -> DsSpinner()
            shot?.error != null -> Text(
                "No picture: ${shot.error}", style = DsType.Meta.copy(color = DsColors.Bad), textAlign = TextAlign.Center,
                modifier = if (image != null) corner else Modifier.padding(horizontal = DsDimens.S4),
            )
            image != null -> Text(shot.at, style = DsType.Meta.merge(DsType.Figures), modifier = corner)
            else -> Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DsIcon("image", size = BrDims.PictureIcon, tint = DsColors.T3)
                Text("Take a picture", style = DsType.Meta)
            }
        }
    }
}

/** "Go to": where this browser goes next. */
@Composable
fun GoToForm(b: ServerBrowser, busy: Boolean, error: String?, onGo: (String) -> Unit, onCancel: () -> Unit) {
    var url by rememberSaveable(b.key) { mutableStateOf(b.url) }
    val target = serverTarget(url)
    SettingsForm("Go to", "Go", { target?.let(onGo) }, onCancel, busy = busy, enabled = target != null) {
        SettingsField("Address", error = error) { AddressField(url, { url = it }, { if (!busy) target?.let(onGo) }, Modifier.fillMaxWidth(), error = error) }
    }
}

private val CLOCK = DateTimeFormatter.ofPattern("HH:mm")

/** The Browsers tab, live. */
@Composable
fun BrowsersRoute() {
    val services = LocalAppServices.current
    val api = services.api.browsers
    val ctx = LocalContext.current
    val toast = rememberToast()
    val scope = rememberCoroutineScope()
    val shell by services.shell.state.collectAsStateWithLifecycle()
    val project = shell.currentProject
    var s by remember(project) { mutableStateOf(ServerBrowsersState()) }
    var new by remember { mutableStateOf(NewBrowser()) }
    var going by remember(project) { mutableStateOf<ServerBrowser?>(null) }
    var goBusy by remember { mutableStateOf(false) }
    var goError by remember { mutableStateOf<String?>(null) }
    var large by remember(project) { mutableStateOf<ServerBrowser?>(null) }
    var question by remember { mutableStateOf<SettingsQuestion?>(null) }
    var tick by remember { mutableIntStateOf(0) }
    LaunchedEffect(project, tick) {
        s = try { api.list(project.orEmpty()).let { s.copy(browsers = it.browsers, places = it.places, error = null) } }
        catch (c: kotlinx.coroutines.CancellationException) { throw c }
        catch (e: Exception) { s.copy(error = errorOrUnsupported(e)) }
    }
    fun shoot(b: ServerBrowser) {
        val had = s.shots[b.key] ?: Shot()
        if (had.busy) return
        s = s.copy(shots = s.shots + (b.key to had.with(busy = true)))
        scope.launch {
            val shot = try {
                val png = api.screenshot(b.key)
                val img = BitmapFactory.decodeByteArray(png, 0, png.size)?.asImageBitmap()
                if (img == null) had.with(error = "it could not be read") else Shot(img, CLOCK.format(Instant.ofEpochMilli(System.currentTimeMillis()).atZone(ZoneId.systemDefault())), png = png)
            } catch (e: Exception) { had.with(error = errorText(e)) }
            s = s.copy(shots = s.shots + (b.key to shot))
        }
    }
    ServerBrowsersScreen(
        s.copy(projects = shell.projects.associate { it.alias to it.name }), new, canOpen = project != null,
        ev = BrowsersEvents(
            onNew = { new = it },
            onOpen = {
                val url = serverTarget(new.url)
                if (url == null) new = new.copy(invalid = true)
                else if (project != null && !new.busy) {
                    val d = DEVICE_PROFILES[new.device]
                    val on = new.on.takeIf { it.isNotEmpty() && s.places?.server == true && s.places?.desktop == true }
                    new = new.copy(busy = true)
                    scope.launch {
                        try { api.open(project, url, name = "browser-" + System.currentTimeMillis(), width = d.w, height = d.h, on = on) } catch (e: Exception) { toast("Could not open it: " + errorText(e)) }
                        new = new.copy(busy = false)
                        tick++
                    }
                }
            },
            onGoTo = { goError = null; going = it },
            onShot = ::shoot,
            onEnlarge = { large = it },
            onClose = { b ->
                question = question("Close this browser?", browserTitle(b) + ". A chat that is using it loses it.", "Close", danger = true, icon = "x") {
                    scope.launch {
                        try { api.close(b.key); s = s.copy(shots = s.shots - b.key) } catch (e: Exception) { toast("Could not close it: " + errorText(e)) }
                        tick++
                    }
                }
            },
            onRetry = { tick++ },
        ),
    )
    DsTheme {
        going?.let { b ->
            GoToForm(b, goBusy, goError, onGo = { url ->
                goBusy = true; goError = null
                scope.launch {
                    try { api.navigate(b.key, url); going = null; tick++; if (s.shots[b.key]?.image != null) shoot(b) } catch (e: Exception) { goError = errorText(e) }
                    goBusy = false
                }
            }, onCancel = { going = null })
        }
        SettingsAsk(question) { question = null }
        large?.let { b ->
            val shot = s.shots[b.key]
            if (shot?.image == null) large = null
            else ZoomViewer(1, 0, picture = { MediaImage(shot.image, false) {} }, caption = { browserTitle(b) }, onClose = { large = null }, onSave = shot.png?.let { png ->
                {
                    scope.launch {
                        val words = try {
                            val to = Downloads.save(ctx, b.name.ifEmpty { "browser" } + ".png", "image/png", png.size.toLong()) { out -> out.write(png); DownloadInfo("", "image/png", png.size.toLong()) }
                            "Saved to ${to.where}"
                        } catch (e: Exception) { "Could not save it: " + errorText(e) }
                        Toast.makeText(ctx.applicationContext, words, Toast.LENGTH_SHORT).show()
                    }
                }
            })
        }
    }
}
