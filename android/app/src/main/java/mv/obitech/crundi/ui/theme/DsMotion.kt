package mv.obitech.crundi.ui.theme

import androidx.compose.animation.core.CubicBezierEasing

/**
 * The design system's motion: one easing, 120 ms for feedback, 180 ms for
 * something entering. Colour, opacity and transform only. The two loops (the
 * live dot, the spinner) stand still under reduced motion and in screenshots;
 * so do the menu's rise, the sheet's rise, its slide off when it is dragged
 * shut (and its scrim's fade with that), and the press scale.
 */
object DsMotion {
    /** --ease: cubic-bezier(.2, .7, .2, 1). */
    val Ease = CubicBezierEasing(.2f, .7f, .2f, 1f)
    /** --t-fast, in ms: pressed, selected, a switch's knob, a sheet settling back, or sliding off with its scrim fading. */
    const val Fast = 120
    /** --t-enter, in ms: a menu or a sheet arriving. */
    const val Enter = 180
    /** The live dot's pulse, in ms: opacity down to LiveLow at half, and back. */
    const val LivePulse = 1600
    const val LiveLow = .35f
    /** One turn of the spinner, in ms, at a steady speed. */
    const val Spin = 900
}
