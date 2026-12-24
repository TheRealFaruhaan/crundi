package mv.obitech.crundi.ui.ds

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.shape.CornerSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import android.content.res.Configuration
import android.graphics.BlurMaskFilter
import android.os.Build
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import mv.obitech.crundi.ui.components.motionStill
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion

/*
 * What every shared component of the design system does the same way.
 *
 * The components are the web's `ds-` set (docs/design-system.md, Components),
 * drawn for a finger: there is no hover, and pressed is what the document
 * says pressed is (a button and each half of the split button shrink to 98%
 * and keep their fill; everything else takes the --bg3 fill and keeps its
 * colours), never the web's hover look; the focus outline shows for a
 * keyboard or a D-pad only (Compose
 * gives a control focus in touch mode only when it asks for it); a disabled
 * control is at 40% and takes no press. Controls keep their drawn width and
 * are at least their height (they grow with the phone's font size, never
 * clipping a label); the area that takes a touch is at least DsDimens.Touch,
 * set by DsTheme. A border lies outside the padding, as in CSS: a component
 * with a hairline adds it to its padding, so its box is the web's.
 *
 * Each interactive component takes `enabled` and an `interactionSource`, so a
 * screen can watch it and a test can show it pressed or focused.
 */

/** The caller's interaction source, or one of our own. */
@Composable
internal fun dsSource(given: MutableInteractionSource?): MutableInteractionSource = given ?: remember { MutableInteractionSource() }

/**
 * A colour that moves to its new value in 120 ms (pressed, selected). In a
 * preview or screenshot it is there at once.
 */
@Composable
internal fun dsColor(target: Color): Color {
    val c by animateColorAsState(
        targetValue = target,
        animationSpec = if (LocalInspectionMode.current) snap() else tween(DsMotion.Fast, easing = DsMotion.Ease),
        label = "ds-color",
    )
    return c
}

/** A pressed button shrinks to 98%. Not under reduced motion. */
@Composable
internal fun dsPressScale(pressed: Boolean): Modifier {
    if (motionStill()) return Modifier
    val s by animateFloatAsState(
        targetValue = if (pressed) DsDimens.PressScale else 1f,
        animationSpec = tween(DsMotion.Fast, easing = DsMotion.Ease),
        label = "ds-press",
    )
    return Modifier.graphicsLayer { scaleX = s; scaleY = s }
}

/**
 * False inside a container that is disabled as a whole (a disabled composer):
 * every Ds control in it is then disabled too, for a finger, a keyboard and a
 * screen reader alike, whatever its own `enabled` says. The container dims
 * itself; the controls in it do not dim a second time (dsFade).
 */
internal val LocalDsEnabled = compositionLocalOf { true }

/**
 * True inside a container whose controls can be read but not changed now (the factory editor's panels during a dry
 * run): every Ds control in it is disabled and faded each by itself, and a text field keeps its words whole, to read
 * and select, not to edit. What only opens or goes somewhere is given false again.
 */
internal val LocalDsReadOnly = compositionLocalOf { false }

/** A control's `enabled`, and its container's. */
@Composable
internal fun dsEnabled(own: Boolean): Boolean = own && LocalDsEnabled.current && !LocalDsReadOnly.current

/**
 * How strong a control is drawn: 40% when it is disabled, whole otherwise.
 * Inside a container that is disabled as a whole (a disabled composer, a
 * disabled field) it is always whole: the container has faded once, and
 * everything in it with it, so a control that is also told `enabled = false`
 * does not fade a second time.
 */
@Composable
internal fun dsFade(enabled: Boolean): Float = if ((enabled && !LocalDsReadOnly.current) || !LocalDsEnabled.current) 1f else DsDimens.DisabledAlpha

/**
 * A control's handler, or nothing while the control is disabled: a disabled
 * control does nothing however it is reached (a touch and a key are already
 * turned away; this turns away an action sent straight to it).
 */
internal fun dsGuard(able: Boolean, action: () -> Unit): () -> Unit = if (able) action else NoAction

private val NoAction: () -> Unit = {}

/** Is a keyboard with letters attached and open (a tablet's, a phone's over Bluetooth)? A search that opens with a dialog takes the keys then. */
@Composable
internal fun dsHardKeyboard(): Boolean = LocalConfiguration.current.let { it.keyboard == Configuration.KEYBOARD_QWERTY && it.hardKeyboardHidden != Configuration.HARDKEYBOARDHIDDEN_YES }

/** Is the screen a phone's (at most 640 wide, the web's breakpoint)? */
@Composable
internal fun dsPhone(): Boolean = LocalConfiguration.current.screenWidthDp <= DsDimens.PhoneMaxWidth.value

/**
 * The one shadow, under a floating menu: the web's --shadow-float, 0 12px 32px
 * rgba(0,0,0,.45). The surface's own shape (a rectangle with all four
 * corners at `radius`) in that black, 12 down and blurred by 32, drawn behind
 * it and outside its bounds: put it before the fill and before any clip, and
 * leave it room (the blur, and the 12 under). Inside a layer that fades, the
 * layer has to hold that room too.
 *
 * Before Android 9 a blurred shape cannot be drawn this way; there the
 * platform's own shadow stands in, as close as it comes.
 */
internal fun Modifier.dsFloatShadow(radius: Dp): Modifier =
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) shadow(DsDimens.FloatShadowBlur / 2, RoundedCornerShape(radius), ambientColor = Color.Black, spotColor = Color.Black)
    else drawWithCache {
        // Made once for a size, not on every draw. A CSS blur of 32 is a Gaussian with a deviation of 16; the
        // platform's blur radius is that less a half, over 0.57735.
        val sigma = DsDimens.FloatShadowBlur.toPx() / 2
        val paint = Paint().apply { color = DsColors.Shadow }
        paint.asFrameworkPaint().maskFilter = BlurMaskFilter((sigma - .5f) / .57735f, BlurMaskFilter.Blur.NORMAL)
        val r = radius.toPx()
        val down = DsDimens.FloatShadowY.toPx()
        onDrawBehind { drawIntoCanvas { it.drawRoundRect(0f, down, size.width, size.height + down, r, r, paint) } }
    }

/**
 * The focus outline: 2 wide in the accent, 2 away from the control, following
 * its corners. Drawn outside the control's bounds, so put it before any clip.
 *
 * `inside` is for an item of a menu and a row of a sheet, which lie against
 * their neighbours: the same line drawn in the item's own outer 2, its outer
 * edge on the item's edge (the web's outline-offset of -2), so it does not
 * lie over the item above or below and is the edge of the item's fill.
 */
internal fun Modifier.dsFocusRing(show: Boolean, shape: RoundedCornerShape, inside: Boolean = false): Modifier =
    if (!show) this else drawWithContent {
        drawContent()
        val w = DsDimens.FocusWidth.toPx()
        // How far the line's middle is from the control's edge: the offset and half the line outwards,
        // or half the line inwards when inside, which puts the line's outer edge on the control's edge.
        val grow = if (inside) -w / 2 else DsDimens.FocusOffset.toPx() + w / 2
        fun corner(c: CornerSize): CornerRadius {
            val r = c.toPx(size, this)
            return if (r <= 0f) CornerRadius.Zero else CornerRadius((r + grow).coerceAtLeast(0f))
        }
        val ltr = layoutDirection == LayoutDirection.Ltr
        val path = Path().apply {
            addRoundRect(
                RoundRect(
                    left = -grow, top = -grow, right = size.width + grow, bottom = size.height + grow,
                    topLeftCornerRadius = corner(if (ltr) shape.topStart else shape.topEnd),
                    topRightCornerRadius = corner(if (ltr) shape.topEnd else shape.topStart),
                    bottomRightCornerRadius = corner(if (ltr) shape.bottomEnd else shape.bottomStart),
                    bottomLeftCornerRadius = corner(if (ltr) shape.bottomStart else shape.bottomEnd),
                ),
            )
        }
        drawPath(path, DsColors.Accent, style = Stroke(w))
    }
