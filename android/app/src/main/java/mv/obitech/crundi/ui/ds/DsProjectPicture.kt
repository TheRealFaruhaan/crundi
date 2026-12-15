package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.api.rememberServerImage
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** The four sizes of a project's picture (the web's ds-pic--16, --24, --36, --64), each with its radius and letter size. */
enum class DsPicSize(val side: Dp, val radius: Dp, val letters: TextUnit) {
    S16(DsDimens.Pic16, DsDimens.RKbd, 8.sp),
    S24(DsDimens.Pic24, DsDimens.RPill, 10.sp),
    S36(DsDimens.Pic36, DsDimens.RRailItem, 11.sp),
    S64(DsDimens.Pic64, DsDimens.RSheet, 20.sp),
}

/**
 * A project's two letters from its display name, the web's projectInitials (one rule on every client, spec 2.4):
 * a name of two or more words (split on spaces, "_", "." and "-") gives the first letters of its first two
 * words, a one-word name its first two letters; ASCII letters and digits only, in upper case, and when that
 * leaves fewer than two, the first two such characters of the whole name; "?" when there are none.
 * "Atlas" is AT, "dhivo-socials" DS. A chat's own mark (ChatMark) keeps its own recipe.
 */
fun dsProjectLetters(name: String): String {
    val parts = name.split(Regex("[\\s_.\\-]+")).filter { it.isNotEmpty() }
    var ini = when {
        parts.size >= 2 -> parts[0].take(1) + parts[1].take(1)
        parts.size == 1 -> parts[0].take(2)
        else -> ""
    }
    val notAlnum = Regex("[^A-Za-z0-9]")
    ini = ini.replace(notAlnum, "")
    if (ini.length < 2) {
        val an = name.replace(notAlnum, "")
        if (an.isNotEmpty()) ini = an.take(2)
    }
    return ini.ifEmpty { "?" }.uppercase()
}

/**
 * One drawing of a project everywhere (the web's ds-pic): its picture
 * (`icon`, the server's /api/project-icon URL, which changes with the picture,
 * so a new one is never a cached old one), or its letters in Geist Mono 500,
 * --t2 on --bg2. Decoration: the name beside it says which project it is.
 */
@Composable
fun DsProjectPicture(icon: String?, letters: String, size: DsPicSize, modifier: Modifier = Modifier) {
    // Through the client's images (LocalAppServices), as MarkTile does: the letters until it has loaded.
    val img = if (!icon.isNullOrEmpty()) rememberServerImage(icon, 128) else null
    DsProjectPicture(img, letters, size, modifier)
}

/** The same with the picture already loaded (or null for the letters). */
@Composable
fun DsProjectPicture(image: ImageBitmap?, letters: String, size: DsPicSize, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(size.radius)
    if (image != null) {
        Image(image, contentDescription = null, contentScale = ContentScale.Crop, modifier = modifier.size(size.side).clip(shape).background(DsColors.Bg2, shape))
        return
    }
    // The letters tile keeps a 1 px --line inner edge on every surface (design system README 25, F232), so it
    // stays a square on --bg2 sheets and menus too. A picture has none; the rail draws its own squares.
    Box(modifier.size(size.side).background(DsColors.Bg2, shape).border(DsDimens.Hairline, DsColors.Line, shape).clearAndSetSemantics { }, contentAlignment = Alignment.Center) {
        Text(letters, style = DsType.MonoSmall.copy(fontSize = size.letters, lineHeight = size.letters, fontWeight = FontWeight.Medium, color = DsColors.T2), maxLines = 1, softWrap = false)
    }
}
