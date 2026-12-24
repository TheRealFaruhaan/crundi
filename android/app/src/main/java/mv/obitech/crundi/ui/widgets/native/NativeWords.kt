package mv.obitech.crundi.ui.widgets.native

/*
 * Every word the renderer shows or says, word for word with the web's renderer (app/vendor/crundi-native-widgets.js):
 * its CHECK table for the checks and saving, and the rest as it writes them. NativeWordsTest holds this file to the
 * web's: the CHECK table entry by entry, and every other word found in the web file as it is written there. A few
 * words exist only here because only Android has the thing they name (the system's save dialog and Share, the
 * permission settings); they are in [ANDROID_ONLY], each with its reason.
 */
internal object NativeWords {
    // ─── The web's CHECK table ───
    const val FILL = "Fill this in first"
    const val CHOOSE = "Choose one first"
    const val ADD = "Add one first"
    const val NUMBER = "Enter a number"
    fun range(a: String, b: String) = "Enter a number from $a to $b"
    fun least(a: String) = "Enter a number of at least $a"
    fun most(b: String) = "Enter a number of at most $b"
    fun min(n: Int) = "At least $n characters"
    fun max(n: Int) = "At most $n characters"
    const val EMAIL = "Enter an email address"
    const val URL = "Enter a web address (https://…)"
    const val PATTERN = "This is not in the right form"
    const val SAVING = "Saving…"
    const val SAVED = "Saved"
    fun notSaved(reason: String) = "Not saved: $reason"
    /** A failed upload, as the shell says it (the web's CHECK.upload is CrundiDS.uploadError, here UploadWords): the
     *  reason said once; no words at all is the connection's. */
    fun upload(name: String, reason: String) =
        if (reason.isBlank()) mv.obitech.crundi.ui.chats.UploadWords.line(name, 0, "") else mv.obitech.crundi.ui.chats.UploadWords.line(name, -1, reason)

    // ─── A view that cannot be drawn ───
    const val NOTHING_TO_DRAW = "This widget has nothing to draw"
    fun notDrawn(reason: String) = "This widget could not be drawn: $reason"

    fun notAComponent(type: String) = "\"$type\" is not a native component"

    // ─── Actions ───
    /** Under what was pressed when its action failed (the web's showFailure). */
    fun failed(reason: String) = "Could not do that: $reason"
    /** Under a form whose submit failed: its button's label, lower case ("Could not save: …"). */
    fun formFailed(label: String, reason: String) = "Could not ${label.ifEmpty { "send" }.lowercase()}: $reason"
    const val DID_NOT_WORK = "it did not work"
    /** An action's words (F215, the web's stepWords): what it did ("" when it keeps or sends nothing) and what it
     *  could not do. */
    fun stepWords(kind: String?, name: String?): Pair<String, String> = when (kind) {
        "save", "set", "toggle" -> "saved" to "save"
        "run" -> if (name.isNullOrEmpty()) "ran the action" to "run the action" else "ran $name" to "run $name"
        "emit" -> "told Claude" to "tell Claude"
        "prompt" -> "told the chat" to "tell the chat"
        "download" -> "downloaded it" to "download it"
        "copy" -> "" to "copy it"
        "link" -> "" to "open the link"
        else -> "" to "do that"
    }
    /** "Saved", "Saved and ran note", "Saved, ran note and told Claude" (the web's stepsDone). */
    fun stepsDone(done: List<String>): String {
        val s = if (done.size > 1) done.dropLast(1).joinToString(", ") + " and " + done.last() else done.firstOrNull().orEmpty()
        return s.replaceFirstChar { it.uppercaseChar() }
    }
    /** The failure line once earlier steps did their part: "Saved and told Claude, but could not tell the chat: …". */
    fun stepFailed(done: List<String>, couldNot: String, reason: String) = "${stepsDone(done)}, but could not $couldNot: $reason"
    const val ONLY_WEB_LINKS = "only http and https addresses open"
    const val NOT_A_KEY = "not a store or state key"
    fun unknownAction(kind: String?) = "this action is not known here: ${kind ?: "undefined"}"
    const val OPEN = "Open"
    const val COPIED = "Copied"
    const val RETRY = "Retry"
    const val SAVE = "Save"
    const val UNREACHABLE = "the server cannot be reached"
    /** Why something failed, to stand after "Not saved: " and the like (the web's words()): a call that never got there says so, never an exception's own text. */
    fun why(e: Throwable, fallback: String = DID_NOT_WORK): String = when {
        e is mv.obitech.crundi.api.ApiException && e.offline || e is java.net.UnknownHostException || e is java.net.SocketException || e is java.net.SocketTimeoutException -> UNREACHABLE
        else -> e.message?.trim()?.trimEnd('.')?.ifEmpty { null } ?: fallback
    }

    // ─── Content ───
    const val NOTHING = "Nothing to show"
    fun showAll(n: Int) = "Show all $n"
    fun andMore(n: Int) = "and $n more"
    const val COPY = "Copy"
    const val ENDED = "Ended "
    const val PREVIOUS_MONTH = "Previous month"
    const val NEXT_MONTH = "Next month"
    const val LESS = "Less"
    const val MORE = "More"
    const val PLAY = "Play"
    const val PAUSE = "Pause"
    const val POSITION = "Position"
    const val OTHER = "Other"
    /** A week heatmap's day labels, every other day. */
    val WEEKDAYS = listOf("Mon", "", "Wed", "", "Fri", "", "Sun")
    /** A week heatmap's month labels (the web's MONTHS). */
    val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
    /** An empty log (design system, Native components). */
    const val NO_LINES = "No lines yet"

    // ─── Inputs ───
    const val CHOOSE_MENU = "Choose"
    fun chosen(n: Int) = "$n chosen"
    const val NOT_SET = "Not set"
    const val CHOOSE_A_DATE = "Choose a date"
    const val CHOOSE_A_TIME = "Choose a time"
    const val TIME = "Time"
    const val TIME_RANGE = "Enter a time from 00:00 to 23:59"
    const val HOURS = "Hours"
    const val MINUTES = "Minutes"
    const val DONE = "Done"
    const val CLEAR = "Clear"
    const val CANCEL = "Cancel"
    const val COLOUR_HEX = "Colour as #rrggbb"
    fun remove(name: String) = "Remove $name"
    const val FILE = "file"

    // ─── Captures ───
    const val CHOOSE_A_FILE = "Choose a file"
    const val DRAWING_PAD = "Drawing pad"
    const val PEN = "Pen"
    const val THIN = "Thin"
    const val THICK = "Thick"
    const val COLOUR = "Colour"
    const val UNDO = "Undo"
    const val TAKE_A_PHOTO = "Take a photo"
    const val RECORD_A_VIDEO = "Record a video"
    const val THE_PHOTO = "The photo just taken"
    const val TAKE_THE_PHOTO = "Take the photo"
    const val RECORD = "Record"
    const val STOP = "Stop"
    const val RETAKE = "Retake"
    const val USE = "Use"
    const val NO_CAMERA = "No camera was found."
    const val NO_MICROPHONE = "No microphone was found."
    fun tooLarge(mb: Long) = "it is larger than $mb MB"
    fun largerThan(size: String) = "it is larger than $size"
    const val NOT_A_KIND = "it is not a kind this takes"
    const val UNREAD = "it could not be read"
    /** Why a camera or microphone cannot be used (the web's mediaRefusal). */
    fun cannotStart(camera: Boolean, reason: String) = "${if (camera) "The camera" else "The microphone"} could not start: $reason"
    /** Access refused on Android (build spec 4.7), with Settings (the app's details) as its action. */
    fun blocked(camera: Boolean) = "${if (camera) "Camera access" else "Microphone access"} is blocked. Allow it in Settings."
    const val SETTINGS = "Settings"

    // ─── Downloads ───
    const val PREPARING = "Preparing…"
    const val TOO_LARGE_TO_MAKE = "Too large to make here (over 20 MB)"
    fun downloadFailed(name: String, reason: String) = "Could not download $name: $reason"
    const val NOTHING_TO_DOWNLOAD = "nothing to download"
    const val NOTHING_SAVED_YET = "there is nothing saved yet"
    fun noTable(id: String) = "no table \"$id\""
    fun noChart(id: String) = "no chart \"$id\""
    const val NO_PICTURE = "the picture could not be made"
    const val GONE = "the file is no longer there"
    const val NOT_FETCHED = "it could not be fetched"

    /** Words only Android shows, and why the web has none. */
    /** An audio file that cannot play: the web's player says nothing then (a gap there, flagged). */
    fun couldNotPlay(title: String, reason: String) = "Could not play ${title.ifEmpty { "the sound" }}: $reason"

    val ANDROID_ONLY: Map<String, String> = mapOf(
        "saving is not available here" to "a picture or preview has no save dialog",
        "Save…" to "the system's save dialog (design system, Downloads: on Android it opens, with Share beside it)",
        "Share" to "the system's share sheet beside Save… (design system, Downloads)",
        "Saved to Downloads" to "said when the save dialog cannot open and the file goes to Downloads",
        "the place chosen cannot be written" to "the save dialog's place refused the file",
        " is blocked. Allow it in Settings." to "Android's refusal (build spec 4.7), with the Settings action: the web's says \"Allow it in the browser's site settings, then try again\"",
    )
}
