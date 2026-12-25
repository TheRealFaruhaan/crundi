package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import mv.obitech.crundi.api.model.ChatMedia
import mv.obitech.crundi.ui.chats.AudioCard
import mv.obitech.crundi.ui.theme.DsDimens
import org.junit.Test

/** The sounds a chat shows (AudioCard), at rest with their made-up shapes: the twin of scripts/test-chat-sound.mjs. */
class ChatSoundScreens : ScreenshotTest() {
    private fun sound(name: String, caption: String = "", seconds: Double = 0.0) =
        ChatMedia("audio", path = "/api/chat-media?session=s&name=$name", filename = name, caption = caption, size = 192_044, durationSec = seconds)

    @Composable
    private fun Sounds() = Column(Modifier.padding(DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        AudioCard(sound("harbour-voice-over.wav", "Voice-over for the harbour film, take 2", 12.0)) {}
        AudioCard(sound("interview.wav", seconds = 8.0)) {}
        AudioCard(sound("broken.mp3")) {}
    }

    @Test fun phone() { onPhone(); shoot("chat-sound") { Sounds() } }
    @Test fun wide() { onWide(); shoot("chat-sound-wide") { Sounds() } }
}
