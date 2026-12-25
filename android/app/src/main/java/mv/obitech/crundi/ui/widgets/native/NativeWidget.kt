package mv.obitech.crundi.ui.widgets.native

import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsWidgetDimens
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import java.time.ZoneId
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import mv.obitech.crundi.api.model.NativeDoc
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens

/*
 * The Android renderer of native widgets (build spec 6, 4.12): a widget's view, described in JSON from Crundi's
 * own components, drawn in Compose from ui/ds and the design system's tokens, matching the web's CrundiNative
 * component for component. The host (ui/panels/NativeFrame.kt) makes one runtime per copy of one widget, feeds
 * it the sources' data and the store (NativeFeed), and draws NativeWidget in the frame's body.
 *
 * Nothing draws while idle (4.13): no appear or value animation, no timer except a running countdown or
 * recording while shown, and every value read through derivedStateOf, so new data recomposes only its readers.
 */

/**
 * The runtime of one copy of one widget ([widget]: its project and id, so a slot that shows another widget with an
 * equal doc never keeps the first one's values or feed); made again when the widget, its doc or its frame changes.
 */
@Composable
fun rememberNativeRuntime(doc: NativeDoc, context: NativeContext, widget: Any? = null, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault()): NativeRuntime =
    remember(widget, doc, context) { NativeRuntime(doc, context, now, zone, widget = widget?.toString().orEmpty()) }

/** The floor a frame gives a native widget's body: --bg2 in a dock, inline card, popover or chip; --bg1 in a cell; --bg0 in the tab. */
fun nativeSurface(frame: String): Color = when (frame) {
    "cell" -> DsColors.Bg1
    "tab" -> DsColors.Bg0
    else -> DsColors.Bg2
}

internal val LocalNativeRt = staticCompositionLocalOf<NativeRuntime?> { null }

/** A native widget's body. [host] is what it calls; the frame around it is the host's. */
@Composable
fun NativeWidget(rt: NativeRuntime, host: NativeHost, modifier: Modifier = Modifier) {
    rt.host = host
    rt.scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current
    rt.copy = { clipboard.setText(AnnotatedString(it)) }
    rt.sound.context = LocalContext.current
    DisposableEffect(rt) { rt.opened(); onDispose { rt.sound.release(); rt.closed() } }
    NativeDownloads(rt)
    CompositionLocalProvider(
        LocalNativeRt provides rt,
        LocalNativeSurface provides nativeSurface(rt.context.frame),
        LocalNativeCompact provides (rt.doc.density == "compact"),
        LocalNativePhone provides (rt.context.phone || dsPhone()),
    ) {
        val failure = rt.doc.failure
        val view = rt.doc.view
        if (failure != null || view == null) DsAlertLine(DsAlertTone.Bad, failure ?: NativeWords.NOTHING_TO_DRAW, modifier.fillMaxWidth())
        else NativeMeasured(modifier.fillMaxWidth()) { NComp(view, rt) }
    }
}

/**
 * A native chip face (4.1, chip.view): text, icon, badge, a spark and a bar, on one line 24 high in 11.5 text,
 * at most [maxWidth] wide (260 in the top bar, 200 in the phone's More rows).
 */
@Composable
fun NativeChipFace(rt: NativeRuntime, host: NativeHost, modifier: Modifier = Modifier, maxWidth: androidx.compose.ui.unit.Dp = DsDimens.TopChipMaxW) {
    rt.host = host
    rt.scope = rememberCoroutineScope()
    DisposableEffect(rt) { onDispose { rt.sound.release() } }
    val items: JsonArray = rt.doc.chipView ?: return
    CompositionLocalProvider(LocalNativeRt provides rt, LocalNativeChip provides true) {
        Row(modifier.heightIn(min = DsWidgetDimens.ChipFaceH).widthIn(max = maxWidth), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.ChipDotGap)) {
            for (c in items) NComp(c, rt)
        }
    }
}

/** On the phone: rows that do something are 48 and fields 44 (the design system's touch sizes). */
internal val LocalNativePhone = staticCompositionLocalOf { true }

/** Inside a chip face: the five chip types at their chip sizes. */
internal val LocalNativeChip = staticCompositionLocalOf { false }

/** The runtime of the widget being drawn. */
@Composable
internal fun rt(): NativeRuntime = LocalNativeRt.current ?: error("A native component outside NativeWidget")

/** A value worked out from bound data, recomputed (and its reader recomposed) only when what it reads changes. */
@Composable
internal fun <T> bound(k1: Any?, k2: Any?, calc: () -> T): T {
    val s: State<T> = remember(k1, k2) { derivedStateOf(calc) }
    return s.value
}

@Composable
internal fun boundText(v: JsonElement?, ctx: BindCtx): String = bound(v, ctx) { NativeBind.evalText(v, ctx) }

@Composable
internal fun boundCond(v: JsonElement?, ctx: BindCtx): Boolean = bound(v, ctx) { NativeBind.evalCond(v, ctx) }

@Composable
internal fun boundTone(v: JsonElement?, ctx: BindCtx, fallback: String = "default"): String = bound(v, ctx) { NativeBind.resolveTone(v, ctx, fallback) }

@Composable
internal fun boundValue(v: JsonElement?, ctx: BindCtx): JsonElement? = bound(v, ctx) { NativeBind.evalValue(v, ctx) }

@Composable
internal fun boundItems(v: JsonElement?, ctx: BindCtx): List<JsonElement> = bound(v, ctx) { NativeBind.items(v, ctx) }

/** A component's fields as an object (a bad entry draws nothing). */
internal fun JsonElement?.comp(): JsonObject? = this as? JsonObject
