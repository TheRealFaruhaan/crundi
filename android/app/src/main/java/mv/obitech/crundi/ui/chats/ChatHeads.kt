package mv.obitech.crundi.ui.chats

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.mutableStateMapOf
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import mv.obitech.crundi.api.model.ChatAgent
import mv.obitech.crundi.api.model.ChatContext

/**
 * What an open chat knows that a header drawn outside it needs (build spec 3,
 * 1.4's onAgents and view.context(), for a workbench pane's frame): its
 * agents and background commands, its context, its session id and cost,
 * how many messages it has waiting, and whether Enter sends. The chat
 * writes it (only when something in it changed); the pane's header and
 * sheet read it. Gone with the chat.
 */
@Immutable
data class ChatHeadFacts(
    val agents: Map<String, ChatAgent> = emptyMap(),
    val context: ChatContext? = null,
    val sessionId: String = "",
    val cost: Double = 0.0,
    val scheduled: Int = 0,
    val enterSends: Boolean = true,
)

object ChatHeads {
    private val facts = mutableStateMapOf<String, ChatHeadFacts>()

    /** The open chat [id]'s facts, null while it is not open. Read in composition, it redraws when they change. */
    fun of(id: String?): ChatHeadFacts? = id?.let { facts[it] }

    internal fun put(id: String, f: ChatHeadFacts) { if (facts[id] != f) facts[id] = f }

    internal fun drop(id: String) { facts.remove(id) }
}

/**
 * Opens one of a chat's sheets from outside it (a workbench pane's header
 * or sheet): the chat with that id shows [ChatSheet] as if its own header
 * had asked, as [ChatSecretsBus], [ChatAsideBus] and [ChatPlanBus] do for theirs.
 */
object ChatSheetBus {
    private val flow = MutableSharedFlow<Pair<String, ChatSheet>>(extraBufferCapacity = 8)
    val opens: SharedFlow<Pair<String, ChatSheet>> get() = flow
    fun open(chatId: String, sheet: ChatSheet) { flow.tryEmit(chatId to sheet) }
}

/** Something a pane's sheet asks an open chat to do that is not a sheet: its Scheduled messages, Enter sends, Copy session id. */
enum class ChatAsk { Schedule, ToggleEnter, CopySession }

/** Asks an open chat to do one [ChatAsk] (a workbench pane's sheet rows, which the chat's own sheet has as rows too). */
object ChatAskBus {
    private val flow = MutableSharedFlow<Pair<String, ChatAsk>>(extraBufferCapacity = 8)
    val asks: SharedFlow<Pair<String, ChatAsk>> get() = flow
    fun ask(chatId: String, what: ChatAsk) { flow.tryEmit(chatId to what) }
}
