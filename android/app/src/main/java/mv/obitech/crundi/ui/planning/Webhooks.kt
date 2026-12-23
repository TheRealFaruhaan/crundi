package mv.obitech.crundi.ui.planning

import mv.obitech.crundi.ui.ds.DsPlanningDimens
import mv.obitech.crundi.ui.ds.dsFieldHeight
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import mv.obitech.crundi.Versions
import mv.obitech.crundi.api.model.FactoryTrigger
import mv.obitech.crundi.api.model.HookSettings
import mv.obitech.crundi.api.model.Schedule
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCodeBlock
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsNote
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsReadOnlyField
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.shell.ShellData
import mv.obitech.crundi.ui.theme.DsDimens

/**
 * Webhooks, as the web has them since server 1.21.1: a schedule that runs
 * "When called" (src/schedule-hooks.js) and a factory trigger signed with a
 * secret (src/factory-triggers.js). An older server has neither, so what it
 * cannot do stays hidden and the old editors work as they did.
 */
object Webhooks {
    /** The handshake's name for them (src/client-version.js CAPABILITIES). */
    const val CAPABILITY = "webhooks"

    /** The first build that has them. It (and 1.21.1) does not list [CAPABILITY], so the version counts too. */
    const val FIRST_SERVER = "1.21.1-dev.12"

    const val DEFAULT_SIGNATURE_HEADER = "x-crundi-signature"

    /** What a "When called" schedule may run (HOOK_ACTIONS in src/schedule-hooks.js). */
    val ACTIONS = setOf("chat", "service")

    /** The server says it has them, by name or by version. */
    fun supported(serverVersion: String, capabilities: Set<String>): Boolean =
        CAPABILITY in capabilities || Versions.compare(serverVersion, FIRST_SERVER) >= 0

    fun supported(shell: ShellData) = supported(shell.serverVersion, shell.capabilities)

    /** The data shows them: a server that sends webhook settings has them, whatever its handshake said. */
    fun inSchedules(list: List<Schedule>) = list.any { it.webhook != null || it.calledNotTimed }

    fun inTriggers(list: List<FactoryTrigger>) = list.any { it.webhook?.auth != null || it.ifBusy == "manager" }

    /** The settings a new webhook starts with (the web's defaultSchedule().webhook). */
    val DEFAULTS = HookSettings(auth = "key", signatureHeader = DEFAULT_SIGNATURE_HEADER, timestampHeader = "", idempotency = "")

    /** [h] with every field the editor shows filled, keeping the key and secret and whatever the server sent. */
    fun filled(h: HookSettings?) = HookSettings(
        key = h?.key, secret = h?.secret,
        auth = h?.auth ?: DEFAULTS.auth,
        signatureHeader = h?.signatureHeader ?: DEFAULTS.signatureHeader,
        timestampHeader = h?.timestampHeader ?: DEFAULTS.timestampHeader,
        idempotency = h?.idempotency ?: DEFAULTS.idempotency,
    )

    /** The URL to POST to. A key schedule carries its key in it; a signed one does not. */
    fun url(host: String, path: String, h: HookSettings?): String =
        "https://$host$path" + if (h == null || h.signed || h.key.isNullOrEmpty()) "" else "?key=${h.key}"

    fun scheduleUrl(host: String, id: String, h: HookSettings?) = url(host, "/api/schedule-hook/$id", h)
    fun triggerUrl(host: String, id: String, h: HookSettings?) = url(host, "/api/factory-hook/trigger/$id", h)

    /** A credential as dots, keeping its length roughly. */
    fun mask(s: String) = "•".repeat(s.length.coerceIn(8, 24))

    /** [url] with its key hidden. */
    fun maskedUrl(url: String): String = url.substringBefore("?key=").let { base -> if (base == url) url else "$base?key=" + mask(url.substringAfter("?key=")) }

    /** The placeholders a webhook's text may hold (the web's hint, and the server's varsFor). */
    const val PLACEHOLDERS = "{{payload.some.field}} (arrays by index: {{payload.alerts.0.labels.alertname}}), {{headers.name}}, {{query.name}}, {{date}}, {{time}}"

    /** The web's line to try a key trigger with. */
    fun keyCurl(url: String) = "curl -X POST -H 'Content-Type: application/json' -d '{\"messageId\": \"a1\", \"message\": \"test\"}' '$url'"

    /** The web's line to try a signed trigger with (no timestamp header). */
    fun signedCurl(url: String, header: String, secret: String) =
        "body='{\"messageId\": \"a1\", \"message\": \"test\"}'; sig=$(printf '%s' \"\$body\" | openssl dgst -sha256 -hmac '$secret' -hex | sed 's/.* //'); curl -X POST -H 'Content-Type: application/json' -H \"$header: \$sig\" -d \"\$body\" '$url'"
}

/**
 * How calls prove who they are from, and what makes a repeat: Key or Signature (with its headers), and the
 * idempotency key template. [label] draws a field's title in the screen's own style. A factory trigger
 * ([trigger]) words it as the web's trigger dialog: Security as a select, the idempotency key's rule in its label.
 */
@Composable
fun HookAuthFields(h: HookSettings, onChange: (HookSettings) -> Unit, trigger: Boolean = false, label: @Composable (String) -> Unit) {
    // One height for every field here, 40 on the phone as the form's others; each label sits on its own field (UAT 7c).
    val fh = if (trigger) null else dsFieldHeight()
    val group = @Composable { body: @Composable () -> Unit -> Column(Modifier.fillMaxWidth()) { body() } }
    group {
    label("Security")
    if (trigger) DsSelect(
        if (h.signed) "signature" else "key",
        listOf(DsOption("key", "A key in the address (or X-Crundi-Key / Bearer header)"), DsOption("signature", "Signed with a secret (HMAC-SHA256)")),
        { onChange(h.copy(auth = it)) }, Modifier.fillMaxWidth(), label = "Security",
    ) else {
        // The schedule's words, as the web's Schedule tab has them (crundi-schedule.js).
        DsSegmented(listOf("Key in the address", "Signed with a secret"), if (h.signed) 1 else 0, { onChange(h.copy(auth = if (it == 1) "signature" else "key")) }, icons = listOf("key", "lock"))
    }
    }
    if (h.signed) {
        group {
            label("Signature header")
            DsSmallField(h.signatureHeader.orEmpty(), { onChange(h.copy(signatureHeader = it)) }, Modifier.fillMaxWidth(), placeholder = Webhooks.DEFAULT_SIGNATURE_HEADER, mono = true, height = fh)
        }
        group {
            label(if (trigger) "Timestamp header (optional)" else "Timestamp header")
            DsSmallField(h.timestampHeader.orEmpty(), { onChange(h.copy(timestampHeader = it)) }, Modifier.fillMaxWidth(), placeholder = if (trigger) "None (Grafana: X-Grafana-Alerting-Signature-Timestamp)" else "X-Grafana-Alerting-Signature-Timestamp", mono = true, height = fh)
            if (!trigger) DsNote("Optional")
        }
    }
    group {
        label(if (trigger) "Idempotency key: a call with a key already seen is not processed again" else "Idempotency key")
        DsSmallField(h.idempotency.orEmpty(), { onChange(h.copy(idempotency = it)) }, Modifier.fillMaxWidth(), placeholder = "{{payload.messageId}}", mono = true, height = fh)
        if (!trigger) DsNote("A call with a key already seen is not run again.")
    }
}

/**
 * Where to call it and with what: the address (POST, JSON body), and for a signed one its secret, each hidden
 * until shown, with Copy; then New key or New secret ([onRotate] with "key" or "secret"; the caller confirms).
 * [onCopied] says it was copied. A factory trigger ([trigger]) words it as the web's trigger dialog and adds the
 * curl line to try it with.
 */
@Composable
fun HookAddress(url: String, h: HookSettings, label: @Composable (String) -> Unit, onRotate: (String) -> Unit, onCopied: (String) -> Unit = {}, trigger: Boolean = false) {
    val clip = LocalClipboardManager.current
    var shown by remember { mutableStateOf(false) }
    val hasKey = !h.signed && url.contains("?key=")
    val secret = h.secret.orEmpty()
    val fh = if (trigger) DsPlanningDimens.Field32 else dsFieldHeight()
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Column {
        label(if (trigger) "Webhook address (POST, JSON body)" else "Address")
        DsReadOnlyField(if (hasKey && !shown) Webhooks.maskedUrl(url) else url, height = fh) {
            if (hasKey) DsIconButton(if (shown) "eye-off" else "eye", if (shown) "Hide" else "Show", { shown = !shown }, row = true)
            DsIconButton("copy", if (trigger) "Copy" else "Copy the address", { clip.setText(AnnotatedString(url)); onCopied(if (trigger) "Copied" else "Address copied") }, row = true)
        }
        if (!trigger) DsNote("POST, with a JSON body.")
        }
        if (h.signed) {
            Column {
            label(if (trigger) "Secret (sign the raw body with HMAC-SHA256)" else "Secret")
            if (!trigger && secret.isEmpty()) DsNote("Its secret is made when you save.")
            else DsReadOnlyField(if (shown) secret else Webhooks.mask(secret), height = fh) {
                DsIconButton(if (shown) "eye-off" else "eye", if (shown) "Hide" else "Show", { shown = !shown }, row = true)
                DsIconButton("copy", if (trigger) "Copy" else "Copy the secret", { clip.setText(AnnotatedString(secret)); onCopied(if (trigger) "Copied" else "Secret copied") }, row = true, enabled = secret.isNotEmpty())
            }
            }
            val sig = h.signatureHeader.orEmpty().ifEmpty { Webhooks.DEFAULT_SIGNATURE_HEADER }
            val ts = h.timestampHeader.orEmpty()
            if (!trigger) DsNote("HMAC-SHA256 of the raw body" + (if (ts.isNotEmpty()) ", or of time:body with the timestamp header, as Grafana does" else "") + "; hex or sha256=hex.")
            if (trigger) DsNote("Send the signature in $sig as hex (or sha256=<hex>)" + (if (ts.isNotEmpty()) ", and the time in $ts; sign \"<time>:<body>\"" else "") + ". Grafana: in the webhook contact point set HMAC Signature with this secret" + (if (ts.isNotEmpty()) " and this timestamp header" else "") + ".")
            if (trigger && ts.isEmpty()) DsCodeBlock(Webhooks.signedCurl(url, sig, if (shown) secret else "<secret>"))
        } else if (trigger) DsCodeBlock(Webhooks.keyCurl(if (shown || !hasKey) url else url.substringBefore("?key=") + "?key=<key>"))
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            val v = if (trigger) DsButtonVariant.Ghost else DsButtonVariant.Default
            val ic = if (trigger) "refresh" else "rotate-ccw"
            if (h.signed) DsButton("New secret", { onRotate("secret") }, variant = v, small = true, icon = ic)
            else DsButton("New key", { onRotate("key") }, variant = v, small = true, icon = ic)
        }
    }
}

/** The confirm text for replacing a key or secret (the web's words). */
fun rotateQuestion(which: String) = if (which == "secret") "Calls signed with the old secret stop working." else "The old address stops working."
