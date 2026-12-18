package mv.obitech.crundi.voice

/** Cru's three forms (design system, Cru's three forms): full screen on a phone, floating from the mark, docked as a column. */
enum class CruForm(val wire: String) { Phone("phone"), Float("float"), Dock("dock") }

/**
 * Which form Cru takes, and why it floats when it was asked to dock: [why] is "" (as asked), "narrow" (the
 * workbench would keep under 420 with the drawer closed) or "browser" (the browser drawer is open and Cru cannot
 * dock beside it; the web's only, D15).
 */
data class CruFormChoice(val form: CruForm, val why: String = "") {
    /** The dock button's reason while it is unavailable, in the web's words (D2, D3); "" while it is offered. */
    val dockWhy: String get() = when (why) {
        CruForms.WHY_NARROW -> "Too narrow to dock"
        CruForms.WHY_BROWSER -> "Too narrow to dock beside the browser"
        else -> ""
    }
}

/**
 * The one rule for Cru's form, the same as the web's `CrundiDS.cruForm` (build spec 1.1, the fixture
 * `cru-forms.json` checks both): a phone is the phone form; not docked floats; with the browser drawer open
 * under [BROWSER_FROM] it floats, "browser" (D2); when the workbench would keep under [AREA_MIN] beside the
 * columns it floats, "browser" with the drawer open and "narrow" with it closed (D3, the Director's ruling of
 * 18 Dec); else it docks. Android has no drawer (D15), so [drawerOpen] is false there; it is here so the one
 * fixture serves both clients.
 */
object CruForms {
    /** Under this a window is a phone (the shell's phone rule, DsDimens.ShellPhoneBelow). */
    const val PHONE_BELOW = 641
    /** The docked column: 380, its splitter 320 to 560, and the 6 splitter before it. */
    const val DOCK_W = 380
    const val DOCK_MIN = 320
    const val DOCK_MAX = 560
    const val SPLIT = 6
    /** What the workbench keeps beside the columns (the drawer's MIN_AREA). */
    const val AREA_MIN = 420
    /** The browser drawer's own width (web only). */
    const val BROWSER_W = 480
    /** Under this, with the drawer open, Cru is the one that floats (D2). */
    const val BROWSER_FROM = 1280
    const val WHY_NARROW = "narrow"
    const val WHY_BROWSER = "browser"

    fun of(
        widthDp: Int,
        dock: Boolean,
        rail: Int = 0,
        cruW: Int = DOCK_W,
        drawerOpen: Boolean = false,
        browserW: Int = BROWSER_W,
        phone: Boolean = widthDp < PHONE_BELOW,
    ): CruFormChoice {
        if (phone) return CruFormChoice(CruForm.Phone)
        if (!dock) return CruFormChoice(CruForm.Float)
        if (drawerOpen && widthDp < BROWSER_FROM) return CruFormChoice(CruForm.Float, WHY_BROWSER)
        val left = widthDp - rail - cruW - (if (drawerOpen) browserW + SPLIT else 0) - SPLIT
        if (left < AREA_MIN) return CruFormChoice(CruForm.Float, if (drawerOpen) WHY_BROWSER else WHY_NARROW)
        return CruFormChoice(CruForm.Dock)
    }

    /** The docked width kept in its range, and never so wide the workbench keeps under [AREA_MIN]. */
    fun clampWidth(w: Int, widthDp: Int, rail: Int): Int {
        val most = minOf(DOCK_MAX, widthDp - rail - SPLIT - AREA_MIN).coerceAtLeast(DOCK_MIN)
        return w.coerceIn(DOCK_MIN, most)
    }
}
