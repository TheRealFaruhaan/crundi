package mv.obitech.crundi.ui.chats

/**
 * The chat icons the picker offers (build spec 3, 1.2; I1, I3): names of the
 * one icon set, in the picker's groups and order. The list lives once on the
 * web (app/vendor/crundi-chat-icons.js, CHAT_ICONS) and once here; a test
 * holds the two equal. The server accepts only these names (2.5).
 */
object ChatIcons {
    data class Group(val name: String, val icons: List<String>)

    val WORK = Group("Work", listOf(
        "code", "bug", "rocket", "flask", "book", "pen-tool", "database", "server",
        "tag", "shield", "git-branch", "terminal", "cpu", "cloud", "package", "tool",
    ))
    val TOPICS = Group("Topics", listOf(
        "message-square", "lightbulb", "music", "film", "image", "dollar-sign", "shopping-bag", "home",
        "send", "heart", "smile", "gamepad", "globe", "calendar", "users", "mail",
    ))
    val STATUS = Group("Status", listOf("star", "flag", "pin", "alert-triangle", "check", "clock", "eye", "zap"))

    val GROUPS = listOf(WORK, TOPICS, STATUS)

    /** Every name, in the picker's order. */
    val ALL: List<String> = GROUPS.flatMap { it.icons }

    /** Whether [name] is one of them ("" is no icon, and is not). */
    fun known(name: String): Boolean = name in ALL

    /** A panel without an icon of its own shows the chat's kind (3.13). */
    const val DEFAULT = "message-square"
}
