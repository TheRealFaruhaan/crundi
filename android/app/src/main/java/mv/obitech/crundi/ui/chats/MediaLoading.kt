package mv.obitech.crundi.ui.chats

import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import mv.obitech.crundi.api.ApiRequest
import mv.obitech.crundi.api.ServerImages
import mv.obitech.crundi.ui.shell.LocalAppServices

/*
 * The one loading treatment for media in the chat (build spec 3, 3.1): the
 * still --bg2 frame a picture, poster or waveform will fill, and the design
 * system's spinner (DsSpinner) for frames and players, which turns only while
 * it is drawn, so only while something loads. No sweep and no ring loop: a
 * frame that waits draws nothing new (rule 2). A failed load says so and
 * offers a retry, instead of a static icon that looked the same as "still
 * loading" and never changed.
 */

/** What a box that loads wears: nothing that moves. Kept as a name for the places that mark a loading box. */
@Suppress("UnusedReceiverParameter")
fun Modifier.shimmer(): Modifier = this

/** Something loads in this box: the design system's spinner, centred where it is put. */
@Composable
fun LoadingRing(size: Dp = 34.dp, modifier: Modifier = Modifier) {
    Box(modifier.size(size), contentAlignment = Alignment.Center) { DsSpinner() }
}

/** "Could not load", tap to try again: filling whatever box the media had. */
@Composable
fun LoadFailed(onRetry: () -> Unit, modifier: Modifier = Modifier, compact: Boolean = false) {
    Column(
        modifier.fillMaxSize().clickable(onClickLabel = "Try again", onClick = onRetry).padding(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
    ) {
        DsIcon("refresh", size = if (compact) DsDimens.IconSheet else DsDimens.S6, tint = DsColors.T2)
        Text("Could not load", style = DsType.Meta.copy(color = DsColors.T2), textAlign = TextAlign.Center)
        if (!compact) Text("Tap to try again", style = DsType.Meta, textAlign = TextAlign.Center)
    }
}

/** A server picture and where its load stands. */
class MediaImage(val image: ImageBitmap?, val failed: Boolean, val retry: () -> Unit) {
    val loading get() = image == null && !failed
}

/**
 * [mv.obitech.crundi.api.rememberServerImage] that also tells loading from
 * failed, with a retry. The shared cache holds a failure back for a while; a
 * retry the person asks for fetches again straight away rather than waiting
 * that out.
 */
@Composable
fun rememberMediaImage(path: String?, maxPx: Int): MediaImage {
    val api = LocalAppServices.current.api
    val images = api.images
    var img by remember(path, maxPx) { mutableStateOf(path?.let { images.cached(it, maxPx) }) }
    var failed by remember(path, maxPx) { mutableStateOf(false) }
    var attempt by remember(path, maxPx) { mutableIntStateOf(0) }
    LaunchedEffect(path, maxPx, attempt) {
        if (path == null || img != null) return@LaunchedEffect
        failed = false
        img = if (attempt == 0) images.load(path, maxPx) else fetchFresh(api.transport, path, maxPx)
        if (img == null) failed = true
    }
    return MediaImage(img, failed = failed || path == null) { if (failed) attempt++ }
}

private suspend fun fetchFresh(transport: mv.obitech.crundi.api.Transport, path: String, maxPx: Int): ImageBitmap? = runCatching {
    val r = transport.exchange(ApiRequest("GET", path.substringBefore('?'), queryOf(path), headers = mapOf("Accept" to "image/*,*/*")))
    val bytes = r.bytes ?: r.text.takeIf { it.isNotEmpty() }?.toByteArray()
    if (r.status !in 200..299 || bytes == null) null
    else withContext(Dispatchers.Default) { ServerImages.decode(bytes, r.headers.entries.firstOrNull { it.key.equals("content-type", true) }?.value.orEmpty(), maxPx) }
}.getOrNull()

/** A placeholder box's fill while loading: the still --bg2 frame. */
fun Modifier.loadingFill(): Modifier = this.background(DsColors.Bg2)
