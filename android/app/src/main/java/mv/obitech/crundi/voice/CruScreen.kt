package mv.obitech.crundi.voice

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import mv.obitech.crundi.ui.shell.UsageGlance

/* CruForm (Phone, Float, Dock) is Android developer 1's, in CruForms.kt (build spec 1.1). */

/** The top bar's usage sample, as the host hands it to Cru for the rings (the shell's UsageGlance). */
typealias UsageSample = UsageGlance

/**
 * Cru in the app (the tablet's floating layer and docked column, CruHost), with its own session: one
 * VoiceController for as long as this is composed, listening while the app is in front.
 *
 * [onDock] is the header's dock button (null: none, the phone form); [dockWhy] why docking is unavailable now
 * ("Too narrow to dock"), or "". [onClose] leaves Cru (close, Esc, the Back arrow and the system Back on a
 * phone; floating and phone also when the session has wound down and stayed asleep for the server's
 * screenCloseSeconds, O6; docked never closes itself). [usage] is the top bar's sample for the rings.
 *
 * [draft] and [onDraft] are the typed text kept on this device (C1, CruDraft); [onScreen] tells the host
 * when Cru's screen (show_in_crundi) shows, so a floating Cru grows to 580 x 760 (O9).
 */
@Composable
fun CruScreen(
    form: CruForm,
    onDock: (() -> Unit)?,
    dockWhy: String,
    onClose: () -> Unit,
    usage: UsageSample?,
    modifier: Modifier = Modifier,
    draft: String? = null,
    onDraft: (String) -> Unit = {},
    onScreen: (Boolean) -> Unit = {},
) {
    val ctx = LocalContext.current
    val close by rememberUpdatedState(onClose)
    val controller = remember { VoiceController(ctx, "Cru", isLocked = { false }, onFinish = {}, onDismiss = { close() }) }
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner, controller) {
        val obs = LifecycleEventObserver { _, e ->
            when (e) {
                Lifecycle.Event.ON_START -> { controller.shown(true); controller.open() }
                Lifecycle.Event.ON_STOP -> { controller.shown(false); controller.close() }
                else -> {}
            }
        }
        owner.lifecycle.addObserver(obs)
        if (owner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) { controller.shown(true); controller.open() }
        onDispose { owner.lifecycle.removeObserver(obs); controller.release() }
    }
    val ui by controller.ui.collectAsStateWithLifecycle()
    val shell = controller.shell?.collectAsStateWithLifecycle()?.value
    // Docked, the conversation always shows: its reports are seen as they come (D5).
    LaunchedEffect(form == CruForm.Dock) { controller.conversationShown(form == CruForm.Dock) }
    // Shared into Cru while the app was in front on a tablet (CruAsks, O2): attached here. An ask while it is
    // already open (Hey Cru, the side key) wakes it when it sleeps.
    if (form != CruForm.Phone) {
        val wakes by CruAsks.wakes.collectAsStateWithLifecycle()
        val first = remember { wakes }
        val phaseNow by rememberUpdatedState(ui.state.phase)
        LaunchedEffect(wakes) { if (wakes != first && phaseNow == Phase.Ended) controller.tapMic() }
        val shared by CruAsks.shared.collectAsStateWithLifecycle()
        LaunchedEffect(shared) {
            for (s in CruAsks.takeShares()) if (s.uris.isNotEmpty()) controller.attach(s.uris) else controller.attachText(s.text)
        }
    }
    val shows = ui.screen?.let { !it.kid && ui.kid?.on != true } == true
    LaunchedEffect(shows) { onScreen(shows) }
    // Wound down (O6): floating and phone close after the server's screenCloseSeconds asleep; docked stays, asleep.
    val asleep = ui.state.phase == Phase.Ended && ui.blocked.isEmpty() && !ui.needsMic
    LaunchedEffect(asleep, form) {
        if (!asleep || form == CruForm.Dock) return@LaunchedEffect
        val secs = ui.spend?.screenCloseSeconds ?: 0
        if (secs <= 0) return@LaunchedEffect
        kotlinx.coroutines.delay(secs * 1000L)
        close()
    }

    val askMic = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { controller.open() }
    val pickMedia = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(10)) { controller.attach(it) }
    val pickFiles = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { controller.attach(it) }
    val photo = remember { arrayOfNulls<android.net.Uri>(1) }
    val takePhoto = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val u = photo[0]; photo[0] = null
        if (u != null) { if (ok) controller.attach(listOf(u), deleteAfter = true) else CruFiles.delete(ctx, u) }
    }
    val startCamera = {
        runCatching { CruFiles.cameraFile(ctx) }.getOrNull()?.let { u ->
            photo[0] = u
            try { takePhoto.launch(u) } catch (e: android.content.ActivityNotFoundException) { photo[0] = null; CruFiles.delete(ctx, u) }
        }
    }
    val askCamera = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) startCamera() }
    val pick: (AttachSource) -> Unit = { src ->
        try {
            when (src) {
                AttachSource.Camera ->
                    if (ctx.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) startCamera()
                    else askCamera.launch(Manifest.permission.CAMERA)
                AttachSource.Media -> pickMedia.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
                AttachSource.Files -> pickFiles.launch(arrayOf("*/*"))
            }
        } catch (e: android.content.ActivityNotFoundException) {
            android.widget.Toast.makeText(ctx, "No app on this device can do that", android.widget.Toast.LENGTH_SHORT).show()
        }
    }
    val activity = remember(ctx) { generateSequence(ctx) { (it as? android.content.ContextWrapper)?.baseContext }.filterIsInstance<android.app.Activity>().firstOrNull() }

    VoiceScreen(
        ui,
        mic = controller.micLevel,
        voice = controller.voiceLevel,
        onMic = { controller.tapMic() },
        onClose = { controller.close(); close() },
        shell = shell,
        onAnswer = { controller.answer(it) },
        onCancel = { controller.cancelWords() },
        onAllowMic = { askMic.launch(Manifest.permission.RECORD_AUDIO) },
        more = VoiceMore(
            onCompact = { controller.compact() },
            onChat = { controller.setChat(it) },
            onMoreHistory = { controller.moreHistory() },
            onKeyboard = { controller.setKeyboard(it) },
            onKeyboardFor = { controller.showKeyboard(it) },
            onSend = { controller.send(it) },
            onTyping = { controller.typing() },
            live = controller.live,
            onAttach = pick,
            onRemoveAttachment = { controller.removeAttachment(it) },
            attachmentThumb = { controller.attachmentThumb(it) },
            onSay = { controller.sayAgain(it) },
            onStopSaying = { controller.stopSaying() },
            onDropLive = { controller.dropLive(it) },
            onResend = { controller.resendLost(it) },
            onVoiceOff = { controller.setVoiceOff(it) },
            services = controller.services,
            // Float Cru as its own bubble (Android 11+), as the Activity offers it.
            onBubble = if (activity != null && android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) ({ CruBubble.request(activity) { close() } }) else null,
            onHoldStart = { controller.holdStart() },
            onHoldSlide = { controller.holdSlide(it) },
            onHoldEnd = { controller.holdEnd(it) },
            onSleep = { controller.sleep() },
            draft = draft,
            onDraft = onDraft,
        ),
        form = form,
        onDock = onDock,
        dockWhy = dockWhy,
        usage = usage,
        modifier = modifier,
    )
}
