package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import mv.obitech.crundi.api.model.MediaItem
import mv.obitech.crundi.api.model.MediaLink
import mv.obitech.crundi.ui.ds.DsActionRows
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.ds.DsSearch
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.workspace.media.MediaCallbacks
import mv.obitech.crundi.ui.workspace.media.MediaMode
import mv.obitech.crundi.ui.workspace.media.MediaScreen
import mv.obitech.crundi.ui.workspace.media.MediaShow
import mv.obitech.crundi.ui.workspace.media.MediaState
import mv.obitech.crundi.ui.workspace.media.MediaType
import mv.obitech.crundi.ui.workspace.media.MediaUpload
import mv.obitech.crundi.ui.workspace.media.MediaViewerScreen
import mv.obitech.crundi.ui.workspace.media.PictureViewerScreen
import mv.obitech.crundi.ui.workspace.media.ViewerFrame
import mv.obitech.crundi.ui.workspace.media.ZoomPicture
import mv.obitech.crundi.ui.workspace.media.tileActs
import org.junit.Test

/**
 * The Media tab on the design system (spec 7c, 3.3), at 390 and 1280: the kinds, the scope, the search, Upload with
 * its words, the tiles three across on the phone, a tile's menu, one card's or idea's media alone, the shared viewer
 * (a picture, a recording, a file with no preview) and a widget's check pictures in it.
 */
class MediaScreens : ScreenshotTest() {
    private val items = listOf(
        MediaItem("a1", "login-sketch.png", "image/png", ".png", 182_000, "image", "crundi", "Crundi", MediaLink("node", nodeId = "mm1"), "alive", "Login flow", "2026-12-22T08:00:00.000Z", "/m/a1.png"),
        MediaItem("a2", "safari-cookies.pdf", "application/pdf", ".pdf", 1_240_000, "pdf", "crundi", "Crundi", MediaLink("task", taskId = "t1"), "alive", "Fix login redirect", "2026-12-21T08:00:00.000Z", "/m/a2.pdf"),
        MediaItem("a3", "standup-2026-12-20.m4a", "audio/mp4", ".m4a", 1_920_331, "audio", "crundi", "Crundi", null, "none", null, "2026-12-20T08:00:00.000Z", "/m/a3.m4a"),
        MediaItem("a4", "pairing-flow.mp4", "video/mp4", ".mp4", 8_302_114, "video", "crundi", "Crundi", MediaLink("node", nodeId = "mm6"), "alive", "Android app", "2026-12-19T11:00:00.000Z", "/m/a4.mp4"),
        MediaItem("a5", "backup-2026-09.tar.gz", "application/gzip", ".gz", 48_022_114, "other", null, null, MediaLink("task", taskId = "t9"), "deleted", "Old backup task", "2026-09-30T23:00:00.000Z", "/m/a5.gz"),
        MediaItem("a6", "brand-colours.png", "image/png", ".png", 64_000, "image", "dhivo-socials", "Dhivo socials", null, "none", null, "2026-12-18T08:00:00.000Z", "/m/a6.png"),
        MediaItem("a7", "receipt-december.pdf", "application/pdf", ".pdf", 98_000, "pdf", "ledger", "Ledger", null, "none", null, "2026-12-17T08:00:00.000Z", "/m/a7.pdf"),
    )
    private val base = MediaState("crundi", items, projectName = "Crundi")

    @Composable private fun searched(q: String) = remember { DsSearch(q, open = true) }

    // ─── 390 ───
    @Test fun grid() { onPhone(); shoot("media-grid") { MediaScreen(base) } }
    @Test fun pictures() { onPhone(); shoot("media-pictures") { MediaScreen(base.copy(type = MediaType.Pictures)) } }
    @Test fun all() { onPhone(); shoot("media-all") { MediaScreen(base.copy(thisProject = false)) } }
    @Test fun onIdeas() { onPhone(); shoot("media-on-ideas") { MediaScreen(base.copy(show = MediaShow.OnIdeas, items = items.filter { it.link?.type == "node" })) } }
    @Test fun uploading() { onPhone(); shoot("media-uploading") { MediaScreen(base.copy(uploading = MediaUpload(2, 5, " to Crundi, the open project"))) } }
    @Test fun uploadFailed() { onPhone(); shoot("media-upload-failed") { MediaScreen(base.copy(uploadFailed = "2 files were not sent: the server said the disk is full")) } }
    @Test fun noMatch() { onPhone(); shoot("media-no-match") { MediaScreen(base, search = searched("invoice-2025")) } }
    @Test fun empty() { onPhone(); shoot("media-empty") { MediaScreen(base.copy(items = emptyList())) } }
    @Test fun failed() { onPhone(); shoot("media-failed") { MediaScreen(MediaState("crundi", null, error = mv.obitech.crundi.api.ErrorWords.OFFLINE)) } }
    @Test fun menu() {
        onPhone()
        shoot("media-menu") {
            MediaScreen(base)
            Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.BottomCenter) {
                DsSheetSurface(Modifier.fillMaxWidth(), title = items[0].originalName) { DsActionRows(tileActs(items[0], MediaCallbacks(onGo = {}), {}), {}) }
            }
        }
    }
    @Test fun one() { onPhone(); shoot("media-one") { Sheet("Media · Login flow") { MediaScreen(base.copy(items = items.take(1) + items[1].copy(link = MediaLink("node", nodeId = "mm1"))), mode = MediaMode.One) } } }
    @Test fun viewPicture() { onPhone(); shoot("media-viewer") { MediaViewerScreen(items, 0, {}, {}, onGo = {}) } }
    @Test fun viewAudio() { onPhone(); shoot("media-viewer-audio") { MediaViewerScreen(items, 2, {}, {}, onGo = {}) } }
    @Test fun viewOther() { onPhone(); shoot("media-viewer-other") { MediaViewerScreen(items, 4, {}, {}, onGo = {}) } }
    @Test fun checks() { onPhone(); shoot("media-checks") { PictureViewerScreen(3, 1, {}, { null }, { listOf("cell", "dock · empty", "pane")[it] }, {}, onDownload = {}) } }

    // ─── 1280 ───
    @Test fun gridWide() { onWide(); shoot("media-grid-wide") { MediaScreen(base) } }
    @Test fun allWide() { onWide(); shoot("media-all-wide") { MediaScreen(base.copy(thisProject = false)) } }
    @Test fun uploadingWide() { onWide(); shoot("media-uploading-wide") { MediaScreen(base.copy(uploading = MediaUpload(2, 5, " to Crundi, the open project"))) } }
    @Test fun noMatchWide() { onWide(); shoot("media-no-match-wide") { MediaScreen(base, search = searched("invoice-2025")) } }
    @Test fun emptyWide() { onWide(); shoot("media-empty-wide") { MediaScreen(base.copy(items = emptyList())) } }
    @Test fun someWide() { onWide(); shoot("media-some-wide") { Over("Media · Mindmap") { MediaScreen(base.copy(items = items.filter { it.link?.type == "node" }), mode = MediaMode.Some) } } }
    @Test fun oneWide() { onWide(); shoot("media-one-wide") { Over("Media · Login flow") { MediaScreen(base.copy(items = items.take(1)), mode = MediaMode.One) } } }
    @Test fun viewPictureWide() { onWide(); shoot("media-viewer-wide") { MediaViewerScreen(items, 0, {}, {}, onGo = {}) } }
    @Test fun viewOtherWide() { onWide(); shoot("media-viewer-other-wide") { MediaViewerScreen(items, 4, {}, {}, onGo = {}) } }
    @Test fun checksWide() { onWide(); shoot("media-checks-wide") { PictureViewerScreen(3, 1, {}, { null }, { listOf("cell", "dock · empty", "pane")[it] }, {}, onDownload = {}) } }

    // A picture in the viewer with its zoom bar (− 57% +, as the web's), at 390 and 1280.
    @Test fun viewZoom() { onPhone(); shoot("media-viewer-zoom") { ZoomShot(phone = true) } }
    @Test fun viewZoomWide() { onWide(); shoot("media-viewer-zoom-wide") { ZoomShot(phone = false) } }

    @Composable
    private fun ZoomShot(phone: Boolean) {
        val img = remember {
            androidx.compose.ui.graphics.ImageBitmap(960, 640).also {
                androidx.compose.ui.graphics.Canvas(it).drawRect(androidx.compose.ui.geometry.Rect(0f, 0f, 960f, 640f), androidx.compose.ui.graphics.Paint().apply { color = DsColors.Series1 })
            }
        }
        ViewerFrame(7, 0, {}, {}, phone, "login-sketch.png", "177.7 KB", null, {}) { swipe -> ZoomPicture(img, "login-sketch.png", swipe, phone) }
    }

    @Composable
    private fun Sheet(title: String, content: @Composable () -> Unit) {
        MediaScreen(base)
        Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.BottomCenter) {
            DsSheetSurface(Modifier.fillMaxWidth(), title = title, form = true, dialog = true) { Box(Modifier.fillMaxWidth().fillMaxSize(0.64f)) { content() } }
        }
    }

    @Composable
    private fun Over(title: String, content: @Composable () -> Unit) {
        MediaScreen(base)
        Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.Center) {
            DsDialogPanel(title, {}, closeButton = false) { Box(Modifier.fillMaxWidth().fillMaxSize(0.6f)) { content() } }
        }
    }
}
