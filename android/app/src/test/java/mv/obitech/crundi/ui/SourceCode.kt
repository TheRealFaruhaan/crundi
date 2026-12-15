package mv.obitech.crundi.ui

/**
 * The source checks' matcher (the at-rest tests read the code): [code] as a pattern that does not care how the
 * code is laid out. Words, numbers and each mark are kept in their order, and any space or line break, or none,
 * may stand between them, so reformatting a line (wrapping it, moving a brace) does not fail a check, while a
 * change of what the code does still does.
 */
internal fun loose(code: String): Regex {
    val parts = Regex("[A-Za-z0-9_]+|\\S").findAll(code).map { Regex.escape(it.value) }.toList()
    return Regex(parts.joinToString("\\s*"))
}

/** Whether this holds [code], however it is laid out ([loose]). */
internal fun String.hasCode(code: String): Boolean = loose(code).containsMatchIn(this)

/** How many times this holds [code], however it is laid out. */
internal fun String.countCode(code: String): Int = loose(code).findAll(this).count()
