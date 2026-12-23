package mv.obitech.crundi.ui.chats

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.staticCompositionLocalOf
import mv.obitech.crundi.ui.operations.SecretPromptStrip
import mv.obitech.crundi.ui.operations.rememberSecretPrompts
import mv.obitech.crundi.ui.panels.LocalWidgetLists
import mv.obitech.crundi.ui.panels.WidgetListStore
import mv.obitech.crundi.ui.shell.LocalAppServices

/** What stands between a chat's head and its messages (a bubble: what waits for an answer); null elsewhere. */
val LocalUnderChatHead = staticCompositionLocalOf<(@Composable () -> Unit)?> { null }

/**
 * What a bubble (ChatActivity) shows: the chat, and between its head and its
 * messages Claude asking for a secret from that chat, answered right there.
 *
 * The main window draws the secret prompt from its shell (CrundiApp), which a
 * bubble does not have, so a request from a chat open in a bubble was never
 * shown in it, whether it was already waiting when the bubble opened (from
 * the request's own notification) or came while it was open. [promptFor] is
 * the chat's id now (a chat woken from sleep can come back under another).
 * The page has one WidgetListStore, as the main window has.
 */
@Composable
fun BubbleChat(chatId: String, promptFor: String = chatId) {
    // One widget list per project for the whole page, as CrundiApp's: every inline card and the dock read it.
    val api = LocalAppServices.current.api
    val scope = rememberCoroutineScope()
    val lists = remember(api) { WidgetListStore(api, scope) }
    CompositionLocalProvider(LocalWidgetLists provides lists) {
        CompositionLocalProvider(LocalUnderChatHead provides { SecretPromptStrip(rememberSecretPrompts(promptFor)) }) { ChatRoute(chatId) }
    }
}
