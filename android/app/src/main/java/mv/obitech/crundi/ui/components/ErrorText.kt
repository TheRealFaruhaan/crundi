package mv.obitech.crundi.ui.components

import mv.obitech.crundi.api.LiveStatus

/*
 * The failure words live in mv.obitech.crundi.api (ErrorText.kt), so the design-system screens read them without
 * the old components; these names stay for the screens that import them from here.
 */

object ErrorWords {
    const val OFFLINE = mv.obitech.crundi.api.ErrorWords.OFFLINE
    const val SIGNED_OUT = mv.obitech.crundi.api.ErrorWords.SIGNED_OUT
    const val UNKNOWN = mv.obitech.crundi.api.ErrorWords.UNKNOWN
    const val NOT_SUPPORTED = mv.obitech.crundi.api.ErrorWords.NOT_SUPPORTED
}

fun routeMissing(t: Throwable): Boolean = mv.obitech.crundi.api.routeMissing(t)
fun errorOrUnsupported(t: Throwable): String = mv.obitech.crundi.api.errorOrUnsupported(t)
fun errorText(t: Throwable): String = mv.obitech.crundi.api.errorText(t)
fun liveErrorText(status: LiveStatus, failure: Throwable? = null): String? = mv.obitech.crundi.api.liveErrorText(status, failure)
