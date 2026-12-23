package mv.obitech.crundi.screens

import mv.obitech.crundi.voice.DeviceVoice
import mv.obitech.crundi.voice.Take
import mv.obitech.crundi.voice.TrainEvents
import mv.obitech.crundi.voice.TrainUi
import mv.obitech.crundi.voice.VoiceSettingsEvents
import mv.obitech.crundi.voice.VoiceSettingsScreen
import mv.obitech.crundi.voice.VoiceSettingsUi
import mv.obitech.crundi.voice.WakeTrainScreen
import mv.obitech.crundi.voice.WakeUi
import org.junit.Test

/** "Hey Cru" is trained before it listens: the training screen, and Settings before and after. */
class VoiceTrainScreens : ScreenshotTest() {
    @Test fun start() { onPhone(); shoot("voice-train-start") { WakeTrainScreen(TrainUi(), { 0f }, TrainEvents()) } }

    @Test fun recording() { onPhone(); shoot("voice-train-recording") {
        WakeTrainScreen(TrainUi(takes = listOf(Take.Good, Take.Good, Take.Empty, Take.Empty, Take.Empty), current = 2, recording = true), { 0.55f }, TrainEvents())
    } }

    @Test fun again() { onPhone(); shoot("voice-train-again") {
        WakeTrainScreen(TrainUi(takes = listOf(Take.Good, Take.Good, Take.Redo, Take.Empty, Take.Empty), current = 2, message = "That was too short. Say the whole of \"Hey Cru\".", messageBad = true), { 0f }, TrainEvents())
    } }

    @Test fun done() { onPhone(); shoot("voice-train-done") {
        WakeTrainScreen(TrainUi(takes = List(5) { Take.Good }, current = -1, doneOn = "6 Nov", tryResult = "Heard you. That would wake Cru.", tryGood = true), { 0f }, TrainEvents())
    } }

    // A tall phone, so the Hey Cru section (below the fold) is in the picture.
    @Test fun settingsUntrained() { onPhone(2300); shoot("voice-settings-heycru-untrained") {
        VoiceSettingsScreen(VoiceSettingsUi(wake = WakeUi()), VoiceSettingsEvents())
    } }

    @Test fun settingsTrained() { onPhone(2300); shoot("voice-settings-heycru-trained") {
        VoiceSettingsScreen(VoiceSettingsUi(wake = WakeUi(trainedOn = "6 Nov", inApp = true)), VoiceSettingsEvents())
    } }

    /** The phone's own Voice settings, the whole page. */
    @Test fun phonePage() { onPhone(2300); shoot("voice-settings-phone") {
        VoiceSettingsScreen(
            VoiceSettingsUi(
                host = "dev.faruhaan.com", isAssistant = true, sharedVoice = "",
                device = listOf(DeviceVoice("en-gb-x-gbd-local", "en-GB", needsNetwork = false, installed = true), DeviceVoice("en-gb-x-rjs-network", "en-GB", needsNetwork = true, installed = true)),
                deviceChosen = "en-gb-x-gbd-local", wake = WakeUi(trainedOn = "6 Nov", inApp = true),
            ),
            VoiceSettingsEvents(),
        )
    } }

    @Test fun phonePageWide() { onWide(1900); shoot("voice-settings-phone-1280") {
        VoiceSettingsScreen(
            VoiceSettingsUi(
                host = "dev.faruhaan.com", sharedVoice = "aura-2-draco-en", device = listOf(DeviceVoice("en-gb-x-gbd-local", "en-GB", needsNetwork = false, installed = true)),
                wake = WakeUi(trainedOn = "6 Nov", inApp = true, background = true, left = "24 min left", ownerOnly = true, fullScreen = false, listening = mv.obitech.crundi.voice.HeyCrundiPlan.Listener.Background),
            ),
            VoiceSettingsEvents(),
        )
    } }
}
