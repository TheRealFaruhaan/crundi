package mv.obitech.crundi.screens

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.operations.SheetTitle
import mv.obitech.crundi.ui.shell.IconBusy
import mv.obitech.crundi.ui.shell.IconPick
import mv.obitech.crundi.ui.shell.ProjectIconActions
import mv.obitech.crundi.ui.shell.ProjectIconBody
import mv.obitech.crundi.ui.shell.ProjectIconDialog
import mv.obitech.crundi.ui.shell.ProjectIconModel
import mv.obitech.crundi.ui.shell.ProjectSummary
import mv.obitech.crundi.ui.shell.iconSheetTitle
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The project's Icon… sheet (build spec 3.10): the picture and its source
 * (your own, found, letters), the crop with Save and Cancel, the server's
 * words, and a server without your own icons. The phone's sheet at the
 * bottom over the scrim; on a tablet (1000 wide) the dialog of the same
 * content, 400 wide, in the middle.
 */
class Shell2IconScreens : ScreenshotTest() {
    private val atlasOwn = ProjectSummary("atlas", "Atlas", "/home/crundi/projects/atlas", icon = "/api/project-icon?project=atlas&v=omx3k2a-4f1-0123abcd", iconSource = "own")
    private val atlasFound = atlasOwn.copy(icon = "/api/project-icon?project=atlas&v=lx3k2a-1f4", iconSource = "found", iconFoundAt = "assets/icon_512x512.png")
    private val atlasLetters = atlasOwn.copy(icon = null, iconSource = null)

    @Test fun own() = sheet("shell2-icon-sheet", atlasOwn)
    @Test fun found() = sheet("shell2-icon-sheet-found", atlasFound)
    @Test fun letters() = sheet("shell2-icon-sheet-letters", atlasLetters)
    @Test fun crop() = sheet("shell2-icon-crop", atlasFound, cropping = true)
    @Test fun saving() = sheet("shell2-icon-crop-saving", atlasFound, cropping = true, busy = IconBusy.Saving)
    /** Refused before it went: the words under the buttons in --bad. */
    @Test fun tooBig() = sheet("shell2-icon-error", atlasOwn, error = "The picture is over 2 MB")
    /** The server's own words after Save, the crop as it was placed. */
    @Test fun serverWords() = sheet("shell2-icon-crop-error", atlasFound, cropping = true, error = "This SVG has scripts in it. Export it without them, or use a PNG")
    @Test fun notSupported() = sheet("shell2-icon-not-supported", atlasFound, supported = false)

    @Test @Config(qualifiers = "+w1000dp-h800dp") fun ownTablet() = sheet("shell2-icon-sheet-tablet", atlasOwn, tablet = true)
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun foundTablet() = sheet("shell2-icon-sheet-found-tablet", atlasFound, tablet = true)
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun lettersTablet() = sheet("shell2-icon-sheet-letters-tablet", atlasLetters, tablet = true)
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun cropTablet() = sheet("shell2-icon-crop-tablet", atlasFound, cropping = true, tablet = true)
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun notSupportedTablet() = sheet("shell2-icon-not-supported-tablet", atlasFound, supported = false, tablet = true)

    private fun sheet(
        name: String,
        p: ProjectSummary,
        supported: Boolean = true,
        cropping: Boolean = false,
        busy: IconBusy? = null,
        error: String? = null,
        tablet: Boolean = false,
    ) = shoot(name) {
        val picture = remember { if (p.icon != null) picture(128, 128) else null }
        val model = remember { ProjectIconModel(pick = if (cropping) IconPick(ByteArray(0), "image/png", bitmap(480, 320)) else null, busy = busy, error = error) }
        DsTheme {
            Box(Modifier.fillMaxSize().background(DsColors.Bg0)) {
                Box(Modifier.fillMaxSize().background(DsColors.Scrim))
                val body: @Composable () -> Unit = { ProjectIconBody(p, supported, model, picture, ProjectIconActions(), phone = !tablet) }
                if (tablet) {
                    Box(Modifier.fillMaxSize().padding(DsDimens.S4), contentAlignment = Alignment.Center) { ProjectIconDialog(iconSheetTitle(p)) { body() } }
                } else {
                    DsSheetSurface(Modifier.align(Alignment.BottomCenter)) { SheetTitle(iconSheetTitle(p)); body() }
                }
            }
        }
    }

    /** A project's picture: a rounded tile with a mark, as an app icon is. */
    private fun picture(w: Int, h: Int): ImageBitmap {
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(b)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.color = 0xFF4F46E5.toInt()
        c.drawRoundRect(0f, 0f, w.toFloat(), h.toFloat(), w / 5f, h / 5f, p)
        p.color = 0xFFFBBF24.toInt()
        c.drawCircle(w / 2f, h / 2f, minOf(w, h) / 4f, p)
        return b.asImageBitmap()
    }

    /** A picture to crop: stripes and a disc, so where the crop stands can be seen. */
    private fun bitmap(w: Int, h: Int): Bitmap {
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(b)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        c.drawColor(0xFF1E3A5F.toInt())
        p.color = 0xFF2F5D8A.toInt()
        var x = 0
        while (x < w) { c.drawRect(x.toFloat(), 0f, (x + w / 16).toFloat(), h.toFloat(), p); x += w / 8 }
        p.color = 0xFFFBBF24.toInt()
        c.drawCircle(w / 2f, h / 2f, minOf(w, h) / 4f, p)
        p.color = 0xFF818CF8.toInt()
        c.drawCircle(w / 2f, h / 2f, minOf(w, h) / 8f, p)
        return b
    }
}
