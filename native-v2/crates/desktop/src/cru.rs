//! Cru on the PC (app/vendor/crundi-voice.js; spec
//! specs/desktop/passwords-homepool-cru.md C): the voice assistant's screen,
//! a dropdown under the top bar's Cru mark. It listens (the chat voice's
//! microphone and socket, src/voiceio.rs), asks the server's Cru brain
//! (/api/voice/turn), says the answer (/api/voice/speak, streamed), and
//! listens again; asleep after 30 s of silence. Keyboard mode types instead.
//! The chat view keeps the conversation (/api/voice/history).
//!
//! Ported from the Slint client's src/desktop/cru.rs; the screen is
//! cru_ui.rs (the web's screen, part by part), drawn from this state over
//! the window; its field and mic are cru_field.rs and w::liquid_mic.

use crate::ctx as kit;
use crate::{cru_mic, cru_news};
#[path = "cru_link.rs"]
pub mod cru_link;
use crundi_core::{voice, voiceio};
use crundi_webview::later;
use serde_json::{json, Value};
use std::{cell::RefCell, time::{Duration, Instant}};

pub const SILENCE_MS: u64 = 30_000;
/// A turn that got no answer (C13): said in its place, with Resend (the web's LOST).
pub const LOST: &str = "Could not reach the server";
/// A turn lost on the way is asked for again after each of these (the web's NET_TRIES_MS); one timer, never a loop.
pub const NET_TRIES_MS: [u64; 3] = [2000, 5000, 10000];

/// The turn being waited on, or the last one lost (C13): the same request
/// again gets the same answer (voice/turns.js), never a second run.
#[derive(Clone)]
pub struct Req { pub body: Value, pub typed: bool, pub turn: u64, tries: usize, again: bool, done: bool,
    /// The `update` lines of this turn already taken (each once), and whether any was put in the conversation.
    had: Vec<String>, shown: bool,
    /// The turn's steps as they come (voice-step; C10): {tool, what, running, ok, ms} by their number.
    pub steps: Vec<Value> }

/// An answer waits for him to finish speaking (or a line of the turn to be said), but never longer than this (the web's HELD_MAX_MS).
pub const HELD_MAX: Duration = Duration::from_millis(8000);
/// The projects' services are read again this often while Cru is open (the field's cells).
const SERVICES_EVERY: Duration = Duration::from_secs(15);

/// A file for Cru's next turn (the web's S.att): uploading, uploaded (its
/// id and kind), or failed (why).
#[derive(Clone, Default, Debug, PartialEq)]
pub struct Att { pub name: String, pub id: String, pub kind: String, pub up: bool, pub bad: String, pub r#ref: String,
    /// A picture's thumbnail on its chip (previewOf: png, jpeg, webp, gif).
    pub thumb: Option<std::sync::Arc<gpui::Image>> }

/// A picture's own bytes as an image for its chip (previewOf's types only).
fn thumb_of(bytes: &[u8]) -> Option<std::sync::Arc<gpui::Image>> {
    use gpui::ImageFormat as F;
    let f = if bytes.starts_with(&[0x89, b'P', b'N', b'G']) { F::Png } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) { F::Jpeg }
        else if bytes.starts_with(b"GIF8") { F::Gif } else if bytes.len() > 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" { F::Webp } else { return None };
    Some(std::sync::Arc::new(gpui::Image::from_bytes(f, bytes.to_vec())))
}

/// Her socket's state (the web's `S.lk`): tries since it was lost, the one
/// timer that runs (`run`: a newer one, or the socket up, ends the older),
/// lost, news maybe missed, Offline said, when it came up, when the try began
/// and when it last brought anything.
#[derive(Default, Clone, Debug)]
pub struct Link {
    pub n: u32, pub run: u64, pub timer: u64, pub down: bool, pub miss: bool, pub said: bool,
    pub up_at: Option<Instant>, pub try_at: Option<Instant>, pub heard_at: Option<Instant>,
    /// When it was lost, and when she opened (ms): news since then is shown on her return.
    pub lost_ms: f64, pub opened_ms: f64,
    /// Opened while the server could not be reached: started again as a lost socket is tried.
    pub start_lost: bool,
    /// The conversation being read again (and once more after it), and news just read that may still come on the socket.
    pub catching: bool, pub catch_more: bool, pub caught: Option<(Instant, Vec<String>)>,
    /// How many times the conversation was read again (the driver's).
    pub reads: u32,
}

#[derive(Default)]
pub struct Cru {
    pub open: bool,
    /// Her socket's way back (cru_link.rs), and the server known gone (the client's own connection down).
    pub link: Link,
    pub server_gone: bool,
    /// The usage dialog her rings opened is open over her (cru_field.rs).
    pub usage_over: bool,
    /// Her messages, one at a time; opened only for them, she closes after (cru_news.rs).
    pub news: cru_news::News,
    /// His last message was typed (a message is then shown, not said).
    pub last_typed: bool,
    /// He began speaking (the socket's `speech`, his words): a message waits for him (talking).
    pub speech_at: Option<Instant>,
    /// The turn waited on (or lost): its request, for asking again.
    pub req: Option<Req>,
    /// The last turn got no answer: Resend (the web's S.lost).
    pub lost: bool,
    /// Lines of the turn waiting to be said while one is (the web's updQ), the one being said, and the turn it belongs to.
    pub upd_q: Vec<(String, String)>,
    pub upd_id: String,
    pub mid_turn: u64,
    /// The answer held for him (he is speaking, or a line of the turn is being said), and since when.
    pub held: Option<(Value, bool)>,
    pub held_at: Option<Instant>,
    /// The last acks of lines (id, how), for the test driver.
    pub upd_acks: Vec<(String, &'static str)>,
    /// The wake worker's microphone, taken at "Hey Cru" (cru_mic::take_from_wake), until her socket takes it.
    pub given: Option<voiceio::Given>,
    /// This opening's road, timed (5.4): when it began, how, and each step's time once.
    pub road: Option<(Instant, &'static str, Vec<(&'static str, u64)>)>,
    /// The last roads, for the test driver (newest last).
    pub roads: Vec<Value>,
    /// What opening asks for besides the socket and `warm` (seen, history, services, screen): after `ready` or this.
    pub rest_at: Option<Instant>,
    /// waking, listen, think, speak, ended (asleep), offline, problem
    pub phase: String,
    pub heard: String,
    pub interim: String,
    pub reply: String,
    pub detail: String,
    pub notice: String,
    pub question: String,
    pub keyboard: bool,
    pub voice_off: bool,
    pub chat_view: bool,
    pub turns: Vec<Value>,
    pub more: bool,
    pub settings: Value,
    pub unavailable: String,
    /// The one voice socket: the microphone's, or keyboard mode's (cru_mic.rs).
    pub listen: Option<cru_mic::VoiceSocket>,
    pub speaker: Option<std::sync::mpsc::Sender<voiceio::Out>>,
    pub say_id: u64,
    pub last_voice: Option<Instant>,
    pub level: f32,
    /// show_in_crundi's last answer to the server (the driver reads it).
    pub last_ack: Value,
    /// The microphone's loudest moment of late, and when (recentMicPeak).
    pub peak: f32,
    pub peak_at: Option<Instant>,
    pub epoch: u64,
    pub unread: i64,
    pub menu: bool,
    /// Compact asks first (the web's .cv-confirm under the top row).
    pub confirm: bool,
    /// How the screen was opened (the web's S.how): "click", "hover", "ptt".
    pub how: String,
    /// Push to talk held.
    pub ptt: bool,
    /// A hover-opened screen closes then, unless Cru is busy (maybeLeave).
    pub leave_at: Option<Instant>,
    /// Push to talk let go: what was heard goes then (pttRelease).
    pub ptt_send_at: Option<Instant>,
    /// Voice can work here (a Deepgram key, its limit not reached).
    pub voice_usable: bool,
    /// The services (GET /api/services), for the field's cells, and when read.
    pub services: Vec<Value>,
    pub services_at: Option<Instant>,
    /// Files for the next turn.
    pub att: Vec<Att>,
    /// The reply being said now (the chat view's speaking head).
    pub saying: String,
    /// Words said or typed while Cru answers (the web's S.pending): queued,
    /// asked as soon as the answer is in; typed or not.
    pub pending: String,
    pub pending_typed: bool,
    /// Numbers each question: an answer to a cancelled one is dropped.
    pub turn: u64,
    /// The server takes words back (voice-cancel); off once it says it can't.
    pub no_cancel: bool,
    /// What the screen drew last (for the test driver): its place and size, its parts.
    pub ui: Value,
    /// The chat view's jump to the newest (T17): shown, its dot, how far from the end.
    pub jump: Value,
    /// The mic held (C8): "" not held, "held" listening while held, "cancel" slid away (the hint's words).
    pub hold: &'static str,
    /// The written detail under the reply opened (a new one starts folded), and the detail it was for.
    pub detail_open: bool,
    pub detail_was: String,
    /// He spoke, typed or tapped (touched), or she opened: the screen's quiet counts from here and from his voice.
    pub quiet_since: Option<Instant>,
    /// The Workings rows opened (a turn's key) and the steps whose result is shown ("key:i").
    pub open_w: std::collections::HashSet<String>,
    pub open_step: std::collections::HashSet<String>,
    /// The chat view's Details rows opened (S.openD), by "d<turn key>".
    pub open_d: std::collections::HashSet<String>,
    /// Her form of the moment and why she floats when docking was asked (cru_dock.rs: found again on every change).
    pub form: crundi_core::cru_forms::Form,
    pub why: crundi_core::cru_forms::Why,
    /// The choice to dock and the docked width, this device's (crundi_cru_dock, crundi_cru_w): None for 380.
    pub dock: bool,
    pub dock_w: Option<f64>,
    /// Older turns asked for by the chat's top (one ask at a time).
    pub older_busy: bool,
}

thread_local! { static C: RefCell<Cru> = RefCell::new(Cru { chat_view: true, phase: "ended".into(), voice_usable: true, ..Default::default() }); }
pub fn with<R>(f: impl FnOnce(&mut Cru) -> R) -> R { C.with(|c| f(&mut c.borrow_mut())) }

fn prefs() -> Value { std::fs::read(crundi_core::store::config_dir().join("cru.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(json!({})) }
fn save_prefs() {
    // Docking and its width under the web's names (crundi_cru_dock "1" or "0"; crundi_cru_w gone while 380).
    let v = with(|c| json!({ "keyboard": c.keyboard, "voiceOff": c.voice_off, "chatView": c.chat_view, "crundi_cru_dock": if c.dock { "1" } else { "0" }, "crundi_cru_w": c.dock_w.filter(|w| *w != crundi_core::cru_forms::DOCK_W).map(|w| w.to_string()) }));
    let mut v = v;
    if let Some(o) = v.as_object_mut() { o.retain(|_, x| !x.is_null()); }
    let _ = std::fs::write(crundi_core::store::config_dir().join("cru.json"), v.to_string());
}

/// The dock choice and width as stored (the web's cruDocked, cruWidth: a width outside 320 to 560 is none).
pub fn load_dock_prefs() {
    let p = prefs();
    let dock = p.get("crundi_cru_dock").and_then(|x| x.as_str()) == Some("1");
    let w = p.get("crundi_cru_w").and_then(|x| x.as_str().and_then(|s| s.trim().parse::<f64>().ok()).or_else(|| x.as_f64()))
        .map(f64::trunc).filter(|w| (crundi_core::cru_forms::DOCK_MIN..=crundi_core::cru_forms::DOCK_MAX).contains(w));
    with(|c| { c.dock = dock; c.dock_w = w; });
}
/// The dock button: the choice, kept on this device.
pub fn set_dock(on: bool) { with(|c| c.dock = on); save_prefs(); }
/// The splitter let go (a drag, a double-click, a key): the docked width, kept.
pub fn keep_dock_w(w: f64) {
    let w = (w != crundi_core::cru_forms::DOCK_W).then_some(w);
    if with(|c| std::mem::replace(&mut c.dock_w, w) != w) { save_prefs(); }
}
/// Docked at the moment (cru_dock::refit set it).
fn is_dock(c: &Cru) -> bool { c.open && c.form == crundi_core::cru_forms::Form::Dock }
/// The chat shows: chosen, or docked (docked is always a chat; chatOn).
pub fn chat_on(c: &Cru) -> bool { c.chat_view || is_dock(c) }

/// The state as the web names its colours (micTone, then the phase):
/// problem (unavailable, or a problem), offline (the stream lost), start
/// (waking), listen, think, speak, ended.
pub fn tone(phase: &str, unavailable: bool) -> &'static str {
    if unavailable || phase == "problem" { return "problem"; }
    match phase { "offline" => "offline", "waking" => "start", "listen" => "listen", "think" => "think", "speak" => "speak", _ => "ended" }
}

/// The phase as drawn: Offline while her socket is lost and that was said
/// (linkSay; the kid screen says its own line instead).
pub fn shown_phase(c: &Cru) -> String { if c.link.said && c.unavailable.is_empty() { "offline".into() } else { c.phase.clone() } }

/// The word at the bottom right, only when the blob does not make it plain
/// (render: Unavailable, Offline, Waking, Asleep).
pub fn status_word(phase: &str, unavailable: bool) -> &'static str {
    match tone(phase, unavailable) { "problem" => "Unavailable", "offline" => "Offline", "start" => "Waking", "ended" => "Asleep", _ => "" }
}

/// "web (<host>), <ui>" (at most 200 characters): where the owner is.
pub fn where_text(host: &str, project: &str, tab: &str) -> String {
    let ui = if project.is_empty() { format!("{tab} tab") } else { format!("project {project}, {tab} tab") };
    let s = format!("web ({host}), {ui}");
    s.chars().take(200).collect()
}

pub fn available() -> bool { kit::get().api.is_some() }

/// Escape from the page (the shell's esc_anywhere, the web's escAnywhere):
/// floating Cru closes, its open menu first. The kid screen keeps it.
pub fn esc_anywhere() -> bool {
    if !with(|c| c.open && !is_dock(c)) || crate::cru_kid::on() { return false; }
    if with(|c| c.menu) { with(|c| c.menu = false); render(); return true; }
    close();
    true
}
pub fn toggle() { if with(|c| c.open) { close() } else { open(false) } }

/// The top-bar mark's click: a hover-opened screen stays; else it toggles.
pub fn click() {
    if with(|c| c.open) {
        if with(|c| c.how == "hover") { with(|c| { c.how = "click".into(); c.leave_at = None; }); } else { close() }
    } else { road_start("mark"); with(|c| c.given = crate::cru_mic::take_from_wake(false)); open(false); with(|c| c.how = "click".into()); }
}

/// Resting on the mark: open (hover), unless a chat's voice holds the mic.
pub fn hover(mic_taken: bool) {
    if with(|c| c.open) { with(|c| c.leave_at = None); return; }
    if mic_taken { return; }
    road_start("mark");
    with(|c| c.given = crate::cru_mic::take_from_wake(false));
    open(false);
    with(|c| c.how = "hover".into());
}

/// The pointer left the mark: a hover-opened screen closes in a moment.
pub fn leave() { with(|c| if c.open && c.how == "hover" && !is_dock(c) { c.leave_at = Some(Instant::now() + Duration::from_millis(700)); }); }

/// The pointer on Cru's screen (mouseenter / mouseleave): staying keeps it open.
pub fn panel_hover(on: bool) { if on { with(|c| c.leave_at = None); } else { leave(); } }

/// A press on Cru's screen: a hover-opened one stays (pointerdown).
pub fn panel_pressed() { with(|c| if c.how == "hover" { c.how = "click".into(); c.leave_at = None; }); }

/// Push to talk pressed: open listening, or stop Cru talking (barge in).
pub fn ptt_down() {
    if !with(|c| c.open) { road_start("ptt"); with(|c| c.given = crate::cru_mic::take_from_wake(false)); open(false); with(|c| c.how = "ptt".into()); }
    with(|c| c.ptt = true);
    if with(|c| c.phase == "speak") { stop_saying(); with(|c| c.phase = "listen".into()); render(); }
    render();
}

/// Push to talk let go: what was heard goes without waiting for a pause.
pub fn ptt_up() {
    with(|c| if c.ptt { c.ptt = false; c.how = "click".into(); c.ptt_send_at = Some(Instant::now() + Duration::from_millis(700)); });
    render();
}

/// The mic held past 350 ms (holdStart): listening while held, as push to talk. She stops talking; an asleep mic
/// wakes.
pub fn hold_start() {
    touched();
    with(|c| { c.how = "click".into(); c.leave_at = None; });
    if with(|c| c.phase == "speak") { stop_saying(); with(|c| c.phase = "listen".into()); }
    if with(|c| matches!(c.phase.as_str(), "ended" | "offline") && c.unavailable.is_empty()) { with(|c| { c.keyboard = false; c.notice.clear(); }); listen(); }
    with(|c| { c.ptt = true; c.hold = "held"; });
    render();
}

/// The pointer moved while held: further than 80 px from where it was pressed cancels on letting go (holdWords).
pub fn hold_words(off: bool) {
    let k = if off { "cancel" } else { "held" };
    if with(|c| c.hold != k && !c.hold.is_empty()) { with(|c| c.hold = k); render(); }
}

/// Let go (holdEnd): what was heard goes now; slid away (or Esc, or the window lost), it is dropped.
pub fn hold_end(cancelled: bool) {
    if with(|c| c.hold.is_empty()) { return; }
    with(|c| c.hold = "");
    if cancelled {
        with(|c| c.ptt = false);
        if with(|c| !c.interim.is_empty() && c.phase == "listen") {
            with(|c| if let Some(l) = &c.listen { l.send(voiceio::Ctl::Discard); });
            with(|c| c.interim.clear());
        }
        render();
        return;
    }
    ptt_up();
}

/// Stop listening (the bar, stopListening): the mic sleeps until Hey Cru or a tap on it.
pub fn stop_listening() {
    if with(|c| c.keyboard || c.phase == "ended" || !c.unavailable.is_empty() || crate::cru_kid::on()) { return; }
    touched();
    if with(|c| c.phase == "speak") { stop_saying(); }
    with(|c| { c.phase = "ended".into(); c.heard.clear(); c.interim.clear(); c.listen = None; });
    keep_socket();
    render();
}

/// The detail under the reply, folded or open (its Details row).
pub fn detail_toggle() { with(|c| c.detail_open = !c.detail_open); render(); }

/// An opening's road begins (5.4): "hey-cru", "mark", "ptt", "message".
fn road_start(way: &'static str) {
    with(|c| c.road = Some((Instant::now(), way, vec![])));
    mark_time("trigger");
}

/// One step of the road, once per opening, in the client's log (and the
/// driver's `roads`): trigger, drawn, mic, ready, heard, answer.
pub fn mark_time(step: &'static str) {
    let line = with(|c| {
        let (t0, way, seen) = c.road.as_mut()?;
        if seen.iter().any(|(s, _)| *s == step) { return None; }
        let ms = t0.elapsed().as_millis() as u64;
        seen.push((step, ms));
        let way = *way;
        let v = json!({ "way": way, "steps": seen.iter().map(|(s, m)| json!([s, m])).collect::<Vec<_>>() });
        if step == "trigger" { c.roads.push(v); if c.roads.len() > 60 { c.roads.remove(0); } } else if let Some(l) = c.roads.last_mut() { *l = v; }
        Some(format!("[cru] wake ({way}): {step} at {ms} ms"))
    });
    if let Some(l) = line { eprintln!("{l}"); }
}

/// When `tick` has work next with nothing waking the pump (lib.rs
/// `next_due`): a hover-opened screen's leave, push to talk's send, and,
/// while the screen is open, the services read again. Each is cleared or
/// moved on when `tick` handles it, so a past time is never given twice.
pub fn next_due() -> Option<Instant> { with(|c| due(c)) }

fn due(c: &Cru) -> Option<Instant> {
    let services = c.open.then(|| c.services_at.map(|t| t + SERVICES_EVERY).unwrap_or_else(Instant::now));
    // A message waiting while he speaks: looked at again when his pause would be over.
    let quiet = (c.news.waiting() > 0).then(|| c.speech_at.map(|t| t + talking_for(c))).flatten();
    // An answer held for him: when his pause would be over, or the hold's cap (never while a line is said).
    let held = (c.held.is_some() && c.phase != "speak").then(|| {
        let pause = c.speech_at.map(|t| t + talking_for(c));
        let cap = c.held_at.map(|t| t + HELD_MAX);
        [pause, cap].into_iter().flatten().min().unwrap_or_else(Instant::now)
    });
    [c.leave_at, c.ptt_send_at, services, c.news.due(), quiet, c.rest_at, held, closes_at(c)].into_iter().flatten().min()
}

/// After his quiet (Settings, screenCloseSeconds, a minute by default) her screen closes itself (C16, the web's tick):
/// while she listens or sleeps, nothing queued, no live screen up, and not the kid screen. When, or None.
fn closes_at(c: &Cru) -> Option<Instant> {
    // Docked never closes by itself (her column stays).
    if !c.open || is_dock(c) || !matches!(c.phase.as_str(), "ended" | "listen") || !c.pending.is_empty() || crate::cru_kid::on() || crate::cru_screen::with(|s| s.screen.is_some()) { return None; }
    let secs = c.settings.get("screenCloseSeconds").and_then(|x| x.as_f64()).filter(|x| *x > 0.).unwrap_or(60.);
    let since = [c.quiet_since, c.last_voice].into_iter().flatten().max()?;
    Some(since + Duration::from_secs_f64(secs))
}

/// The timers above, from the main pump.
pub fn tick() {
    let now = Instant::now();
    if with(|c| c.leave_at.is_some_and(|t| now >= t)) {
        let busy = with(|c| { c.leave_at = None; c.how != "hover" || c.phase == "think" || c.phase == "speak" || !c.interim.is_empty() });
        if !busy { close(); }
    }
    if with(|c| c.ptt_send_at.is_some_and(|t| now >= t)) {
        // What is being heard (the web's S.heard: the words so far).
        let heard = with(|c| { c.ptt_send_at = None; if c.open && c.phase == "listen" { c.interim.clone() } else { String::new() } });
        if !heard.trim().is_empty() { with(|c| c.interim.clear()); utter(&heard, false); }
    }
    if with(|c| c.open && c.services_at.is_none_or(|t| t.elapsed() >= SERVICES_EVERY)) { load_services(); }
    if with(|c| c.rest_at.is_some_and(|t| now >= t)) { open_rest(); }
    when_quiet();
    if with(|c| closes_at(c).is_some_and(|t| now >= t)) { close(); return; }
    // Opened only for a message, nobody answered: she closes 8 s after her last word (O5).
    let s = news_now();
    if with(|c| c.news.close_now(now, &s)) { close(); return; }
    with(|c| c.news.not_yet(now));
    if with(|c| c.speech_at.is_some_and(|t| now >= t + talking_for(c))) { with(|c| c.speech_at = None); }
    tell_next();
}

/// How long a sign of his speech holds a message (talkingMs: his pause, 1 to 5 s, and 0.7 s).
fn talking_for(c: &Cru) -> Duration {
    let pause = c.settings.get("pauseMs").and_then(|p| p.as_f64()).filter(|p| *p > 0.).unwrap_or(2000.).clamp(1000., 5000.);
    Duration::from_millis(pause as u64 + 700)
}

/// The screen as a message sees it (cru_news::Now).
fn news_now() -> cru_news::Now {
    let kid = crate::cru_kid::on();
    let video = crate::cru_screen::video_playing();
    with(|c| cru_news::Now {
        open: c.open, phase: c.phase.clone(), pending: !c.pending.trim().is_empty(), heard: !c.interim.trim().is_empty(),
        talking: !kid && c.speech_at.is_some_and(|t| t.elapsed() < talking_for(c)), held: false, video,
        voice_off: c.voice_off, last_typed: c.last_typed, keyboard: c.keyboard, kid,
    })
}

/// She may be quiet now: the next message, if one waits and she can tell it.
fn tell_next() {
    let s = news_now();
    if let Some(o) = with(|c| c.news.next(&s)) { act(o); }
}

/// What the queue said to do.
fn act(o: cru_news::Out) {
    match o {
        // In her own form, the window as it is; to the front only for one that needs him.
        // Drawn first, raised beside it (5.4 step 3).
        cru_news::Out::Open { front } => { road_start("message"); open(true); if front { kit::raise(); } }
        cru_news::Out::Tell { item, say: aloud } => {
            with(|c| {
                c.reply = item.say.clone(); c.detail = item.show.clone(); c.heard.clear(); c.notice.clear(); c.question.clear();
            });
            if !caught_already(&item) { with(|c| c.turns.push(json!({ "speak": item.say, "show": item.show, "media": item.media, "at": crundi_webview::engine::now_ms(), "live": true }))); }
            if aloud { say(&item.say, false); return; }
            render();
            with(|c| c.news.said(Instant::now()));
            tell_next();
        }
    }
}

/// He did something in her (spoke, typed, pressed): an ordinary opening (she stays).
fn touched() { with(|c| { c.news.touched(); c.quiet_since = Some(Instant::now()); }); }

/// The microphone's socket is the one open (not keyboard mode's).
fn mic_on(c: &Cru) -> bool { c.listen.as_ref().is_some_and(|l| l.mic()) }

/// What her socket is for now (linkKind): "" none (closed, asleep, the
/// voice unavailable), "start" (never reached yet), "kb" (typing, or the kid
/// screen muted) or "mic". The kid screen's break keeps its socket here (its
/// microphone stops, the socket stays: cru_kid.rs `paused`).
fn link_kind(c: &Cru) -> &'static str {
    if !c.open { return ""; }
    if c.link.start_lost { return "start"; }
    if !c.unavailable.is_empty() { return ""; }
    if c.keyboard || (crate::cru_kid::on() && crate::cru_kid::with(|k| k.muted)) { return "kb"; }
    if c.phase == "ended" { return ""; }
    "mic"
}

/// A try: the socket for what she is now (openLink).
fn open_link() {
    match with(|c| link_kind(c)) {
        "start" => start(),
        "kb" => keep_socket(),
        "mic" => listen_as(false),
        _ => {}
    }
}

/// The link's one timer (the web's clearTimeout, then setTimeout): the one
/// before it is cancelled, so a moot one never wakes the pump (F155); it
/// runs only while she is open and no newer one was set.
fn link_timer(after: Duration, f: impl FnOnce() + 'static) {
    let run = link_clear();
    let id = crundi_webview::later_id(after, move || if with(|c| c.open && c.link.run == run) { f() });
    with(|c| c.link.timer = id);
}

/// No timer of the link's runs any more.
fn link_clear() -> u64 {
    with(|c| { if c.link.timer != 0 { crundi_webview::cancel(std::mem::take(&mut c.link.timer)); } c.link.run += 1; c.link.run })
}

/// A socket was just opened (every opening comes here): not up within
/// `cru_link::OPEN`, it is given up as a failed try; while lost, a try that
/// takes longer than a blip says Offline.
fn link_opened() {
    let down = with(|c| { c.link.try_at = Some(Instant::now()); c.link.up_at = None; c.link.down });
    if down { link_timer(cru_link::BLIP, || { link_say(); link_timer(cru_link::OPEN - cru_link::BLIP, link_lost); }); }
    else { link_timer(cru_link::OPEN, link_lost); }
}

/// The socket is lost, or a try failed (linkLost): the next try by one timer
/// (`cru_link::wait`), none while she is closed or asleep or the server is known
/// gone (then at once when it is back: `link`). The first try goes at once
/// and says nothing; only when that fails too is it Offline. Nothing is
/// drawn while it waits.
fn link_lost() {
    link_clear();
    // Asleep (or closed): no tries and not Offline; what comes meanwhile is read on waking (sleepMic).
    if with(|c| { let none = link_kind(c).is_empty(); if none { c.listen = None; c.link.miss = true; c.link.up_at = None; } none }) { return; }
    let say = with(|c| {
        c.listen = None;
        if c.link.up_at.is_some_and(|t| t.elapsed() >= cru_link::STEADY) { c.link.n = 0; }
        c.link.up_at = None;
        if !c.link.down { c.link.lost_ms = crundi_webview::engine::now_ms() as f64; }
        c.link.down = true; c.link.miss = true;
        c.open.then_some(c.link.n > 0)
    });
    let Some(say) = say else { return };
    if say { link_say(); }
    let Some(n) = with(|c| (!c.server_gone).then(|| { c.link.n += 1; c.link.n - 1 })) else { return };
    // (Not tried if the client learnt meanwhile that the server is gone: its return tries.)
    link_timer(cru_link::wait(n, cru_link::chance()), || if !with(|c| c.server_gone) { open_link() });
}

/// Lost, said (linkSay): the word Offline and its colour, no notice line;
/// the kid screen a friendly line, never a bare error.
fn link_say() {
    let kid = crate::cru_kid::on();
    let changed = with(|c| if kid { c.notice != cru_link::KID_LOST && { c.notice = cru_link::KID_LOST.into(); true } } else { !std::mem::replace(&mut c.link.said, true) });
    if changed { render(); }
}

/// Up (the server is ready): the timer ends, Offline goes, the answer
/// waited on is asked for again, and what came meanwhile is read once.
fn link_up() {
    if with(|c| c.link.up_at.is_some()) { return; }
    link_clear();
    let r = with(|c| {
        let now = Instant::now();
        c.link.up_at = Some(now); c.link.heard_at = Some(now);
        let (was, miss) = (std::mem::take(&mut c.link.down), std::mem::take(&mut c.link.miss));
        let kid = c.notice == cru_link::KID_LOST;
        if kid { c.notice.clear(); }
        let said = std::mem::take(&mut c.link.said) || kid;
        // Words half heard when it was lost have no end to come: a new stream begins.
        if was && c.phase == "listen" && !c.keyboard { c.interim.clear(); }
        (was, miss, said)
    });
    let (was, miss, said) = r;
    if said { render(); }
    if was { resend_waiting(); }
    if miss { catch_up(0); }
}

/// The client's own connection to the server (the session's `online`):
/// gone, no tries; back, her socket is tried at once (relinkNow), and one
/// that still looks open but brought nothing since is dead without knowing
/// it and made again.
pub fn link(online: bool) {
    let back = with(|c| { let was = c.server_gone; c.server_gone = !online; was && online });
    if !back { return; }
    let go = with(|c| {
        if link_kind(c).is_empty() { return false; }
        let l = &mut c.link;
        if l.down {
            if c.listen.is_some() && l.try_at.is_some_and(|t| t.elapsed() < Duration::from_secs(1)) { return false; }
        } else if !(c.listen.is_some() && l.up_at.is_some() && l.heard_at.is_none_or(|t| t.elapsed() > cru_link::SILENT)) { return false; }
        else { l.down = true; l.miss = true; l.lost_ms = crundi_webview::engine::now_ms() as f64; }
        c.listen = None; l.up_at = None; l.n = 1;
        true
    });
    if go { link_clear(); open_link(); }
}

/// Something came on her socket: it is alive.
fn link_heard() { with(|c| c.link.heard_at = Some(Instant::now())); }

/// The socket is back (or news came while she could not take it): the
/// conversation, the live screen and the settings are read once more
/// (catchUp). News not seen yet is shown, never said: its moment is gone.
/// Read again if the reading itself fails. The kid screen reads its screen
/// and kid mode's state.
fn catch_up(n: u32) {
    if !with(|c| c.open) { return; }
    if crate::cru_kid::on() { reload_screen(); crate::cru_kid::load(); return; }
    if with(|c| std::mem::replace(&mut c.link.catching, true)) { with(|c| c.link.catch_more = true); return; }
    with(|c| c.link.reads += 1);
    let since = with(|c| c.link.opened_ms.max((if c.link.lost_ms > 0. { c.link.lost_ms } else { crundi_webview::engine::now_ms() as f64 }) - 120_000.));
    if n == 0 { reload_screen(); reload_settings(); }
    kit::call(|api| api.get("/api/voice/history?limit=40"), move |r| {
        if !with(|c| c.open) { with(|c| c.link.catching = false); return; }
        let raw = match r { Ok(v) if v.get("ok").and_then(|o| o.as_bool()) != Some(false) => Some(v), _ => None };
        let Some(v) = raw else {
            with(|c| { c.link.catching = false; c.link.catch_more = false; });
            // The line went again: its return asks. Else a little later, a few times.
            if n < 3 && with(|c| c.listen.is_some() && !c.link.down) { later(Duration::from_secs(2), move || if with(|c| c.open && !c.link.down) { catch_up(n + 1); }); }
            else { with(|c| c.link.miss = true); }
            return;
        };
        let first = with(|c| c.turns.is_empty());
        let got = take_turns(v.get("turns").and_then(|t| t.as_array()).cloned().unwrap_or_default());
        let drawn = !got.added.is_empty() || got.filled > 0;
        if first { with(|c| c.more = kit::truthy(&v["more"])); }
        // The voice view shows the newest of it, as when it is told.
        let news: Vec<Value> = got.added.into_iter().filter(|m| kit::s(m, "said").is_empty() && (!kit::s(m, "speak").is_empty() || !kit::s(m, "show").is_empty()) && kit::n(m, "at") >= since).collect();
        let tell = cru_news::can_tell(&news_now());
        with(|c| {
            c.link.caught = Some((Instant::now(), news.iter().map(cru_link::same_key).collect()));
            if let Some(last) = news.last().filter(|_| tell) { c.reply = kit::s(last, "speak"); c.detail = kit::s(last, "show"); c.notice.clear(); c.question.clear(); c.quiet_since = Some(Instant::now()); }
        });
        if drawn { render(); }
        if with(|c| chat_on(c)) && !kit::hidden() { mark_seen(); }
        let more = with(|c| { c.link.catching = false; std::mem::take(&mut c.link.catch_more) });
        if more { catch_up(1); }
    });
}

/// The server's last turns into the conversation, each message once
/// (cru_link::merge); a lost turn whose answer came is lost no more.
fn take_turns(raw: Vec<Value>) -> cru_link::Merged {
    let waiting = with(|c| c.news.items().iter().map(|i| json!({ "speak": i.say, "show": i.show, "media": i.media })).collect::<Vec<_>>());
    with(|c| {
        let key = c.req.as_ref().filter(|r| !r.done).map(|r| kit::s(&r.body, "requestId"));
        let mine = key.and_then(|k| c.turns.iter().rposition(|t| kit::s(t, "key") == k));
        let mut m = cru_link::merge(std::mem::take(&mut c.turns), raw, mine, &waiting);
        c.turns = std::mem::take(&mut m.msgs);
        if c.lost {
            let key = c.req.as_ref().map(|r| kit::s(&r.body, "requestId")).unwrap_or_default();
            if c.turns.iter().any(|t| kit::s(t, "key") == key && !kit::truthy(t.get("lost").unwrap_or(&Value::Null)) && !kit::s(t, "speak").is_empty()) {
                c.lost = false;
                if c.notice == LOST { c.notice.clear(); }
            }
        }
        m
    })
}

/// News that was read just now and comes on the socket too (caughtAlready): it is in the conversation already.
fn caught_already(item: &cru_news::Item) -> bool {
    let k = cru_link::same_key(&json!({ "speak": item.say, "show": item.show, "media": item.media }));
    with(|c| match &mut c.link.caught {
        Some((at, keys)) if at.elapsed() < Duration::from_secs(10) => keys.iter().position(|x| *x == k).map(|i| { keys.remove(i); }).is_some(),
        _ => false,
    })
}

/// Keyboard mode, or the microphone asleep, while she is open: the socket
/// stays without the microphone, for what it carries (3.1).
fn keep_socket() {
    if !with(|c| c.open && !c.listen.as_ref().is_some_and(|l| !l.mic())) { return; }
    let epoch = with(|c| { c.epoch += 1; c.epoch });
    let s = cru_mic::listen(cru_mic::Listen::Keyboard, None, move |ev| kit::main_thread(move || on_listen(epoch, ev)), |e| kit::main_thread(move || on_event(e)), |_| {});
    let opened = s.is_some();
    with(|c| c.listen = s);
    if opened { link_opened(); }
}

/// For the test driver: a message as her socket brings it.
pub fn test_event(text: &str) { if let Some(e) = voice::parse_event(text) { on_event(e); } }

/// Cru's own messages on her socket (main thread).
fn on_event(e: voice::Event) {
    link_heard();
    match e {
        voice::Event::Report(v) => report(&v),
        voice::Event::Update(v) => update_line(&v),
        voice::Event::Screen(v) | voice::Event::GameCommand(v) | voice::Event::Kid(v) => crate::cru_screen::event(&v),
        voice::Event::Say(t) => crate::cru_screen::event(&json!({ "type": "say", "text": t })),
        voice::Event::Speech => { with(|c| if c.phase == "listen" || c.phase == "think" { c.speech_at = Some(Instant::now()); }); }
        voice::Event::Settings => reload_settings(),
        voice::Event::Speaker(_) => {}
    }
}

/// A line said during a turn (say_now: `update`): its own message in the
/// conversation, shown, and the server told so (sayUpdate's shown path), so
/// the turn goes on.
fn update_line(v: &Value) {
    let (id, text, rid) = (kit::s(v, "id"), kit::s(v, "speak").trim().to_string(), kit::s(v, "requestId"));
    let typed = with(|c| {
        let turn = c.turn;
        let r = c.req.as_mut().filter(|r| !id.is_empty() && kit::s(&r.body, "requestId") == rid && r.turn == turn && !r.had.contains(&id))?;
        r.had.push(id.clone());
        Some(r.typed)
    });
    let Some(typed) = typed else { return };
    if text.is_empty() { ack_update(&id, "shown"); return; }
    with(|c| { if let Some(r) = &mut c.req { r.shown = true; } c.turns.push(json!({ "speak": text, "at": crundi_webview::engine::now_ms(), "live": true })); });
    let (think, mid) = with(|c| (c.phase == "think", c.phase == "speak" && c.mid_turn == c.turn));
    if !think && !mid { ack_update(&id, "shown"); render(); return; }
    // He typed, she is muted, or he is speaking: only shown.
    if !speaks_reply(typed) || with(talking_now) {
        if !mid { with(|c| { c.reply = text.clone(); c.detail.clear(); }); }
        ack_update(&id, "shown");
        render();
        return;
    }
    // One being said: the next waits for it.
    if mid { with(|c| c.upd_q.push((id, text))); return; }
    say_line(id, text);
}

/// The server is told a line was said or shown, so Cru's next step lines up with it (ackUpdate).
fn ack_update(id: &str, how: &'static str) {
    if id.is_empty() { return; }
    let id = id.to_string();
    with(|c| { c.upd_acks.push((id.clone(), how)); if c.upd_acks.len() > 20 { c.upd_acks.remove(0); } });
    kit::call(move |api| api.post("/api/voice/update/ack", &json!({ "id": id, "how": how })), |_| {});
}

/// Is a reply said aloud (speaks(…, 'reply', typed)): kid mode always; typed or muted, never.
fn speaks_reply(typed: bool) -> bool { crate::cru_kid::on() || (!typed && !with(|c| c.voice_off)) }

/// He has begun speaking and not finished (the web's talking): kid mode never.
fn talking_now(c: &mut Cru) -> bool { !crate::cru_kid::on() && c.speech_at.is_some_and(|t| t.elapsed() < talking_for(c)) }

/// Say a line of the turn (sayLine): she speaks, the turn goes on.
fn say_line(id: String, text: String) {
    with(|c| { c.mid_turn = c.turn; c.upd_id = id; c.reply = text.clone(); c.detail.clear(); c.notice.clear(); });
    say(&text, false);
}

/// Lines still waiting: only shown now (the answer is here, or he cut in).
fn drop_upd_q() { for (id, _) in with(|c| std::mem::take(&mut c.upd_q)) { ack_update(&id, "shown"); } }

/// A line of the turn has been said (afterLine): back to thinking, then
/// the next line, or the answer held for it.
fn after_line() {
    let id = with(|c| {
        c.mid_turn = 0; c.saying.clear(); c.phase = "think".into(); c.heard = c.pending.clone(); c.last_voice = Some(Instant::now());
        if let Some(l) = &c.listen { l.send(voiceio::Ctl::Said); l.send(voiceio::Ctl::Resume); }
        std::mem::take(&mut c.upd_id)
    });
    ack_update(&id, "said");
    if with(|c| c.held.is_some()) {
        with(|c| if c.held_at.is_none() { c.held_at = Some(Instant::now()); });
        drop_upd_q();
        when_quiet();
        render();
        return;
    }
    let next = with(|c| (!c.upd_q.is_empty()).then(|| c.upd_q.remove(0)));
    if let Some((i, t)) = next {
        if !with(talking_now) { say_line(i, t); return; }
        ack_update(&i, "shown");
        drop_upd_q();
    }
    render();
}

/// A step of the turn being waited on (the event stream's voice-step, capability cru-workings): its words when it
/// begins, its end (ok, ms) when it ends (stepEvent). Any other request's steps are not hers to show.
pub fn step_event(v: &Value) {
    let rid = kit::s(v, "requestId");
    let i = v.get("i").and_then(|x| x.as_u64()).unwrap_or(0) as usize;
    if i > 200 { return; }
    let took = with(|c| {
        let Some(r) = c.req.as_mut().filter(|r| !r.done && kit::s(&r.body, "requestId") == rid && !rid.is_empty()) else { return false };
        if r.steps.len() <= i { r.steps.resize(i + 1, Value::Null); }
        if let Some(w) = v.get("what").and_then(|w| w.as_str()) { r.steps[i] = json!({ "tool": kit::s(v, "tool"), "what": w, "running": true }); }
        else if r.steps[i].is_object() { let s = &mut r.steps[i]; s["running"] = json!(false); s["ok"] = json!(v.get("ok") != Some(&json!(false))); s["ms"] = json!(kit::n(v, "ms")); }
        else { return false; }
        true
    });
    if took { render(); }
}

/// The turn's steps are over (settleWorkings): his turn keeps them, from the answer's workings, else the steps seen,
/// none left running.
fn settle_workings(v: &Value) {
    with(|c| {
        let Some(r) = c.req.as_ref() else { return };
        let key = kit::s(&r.body, "requestId");
        let w: Vec<Value> = match v.get("workings").and_then(|w| w.as_array()).filter(|w| !w.is_empty()) {
            Some(w) => w.clone(),
            None => r.steps.iter().filter(|s| s.is_object()).map(|s| json!({ "tool": s["tool"], "what": s["what"], "ok": s["running"] == json!(true) || s["ok"] != json!(false), "ms": kit::n(s, "ms") })).collect(),
        };
        if w.is_empty() { return; }
        if let Some(t) = c.turns.iter_mut().rev().find(|t| kit::s(t, "key") == key) { t["workings"] = Value::Array(w); }
    });
}

/// A Workings row, or a step's result, opened or folded (the conversation stays where it is).
pub fn toggle_workings(key: &str) { with(|c| if !c.open_w.remove(key) { c.open_w.insert(key.to_string()); }); render(); }
pub fn toggle_detail(key: &str) { with(|c| if !c.open_d.remove(key) { c.open_d.insert(key.to_string()); }); render(); }
pub fn toggle_step(key: &str) { with(|c| if !c.open_step.remove(key) { c.open_step.insert(key.to_string()); }); render(); }

/// The steps of the turn under way: its key and steps, while she thinks.
pub fn running_steps(c: &Cru) -> Option<(String, Vec<Value>)> {
    c.req.as_ref().filter(|r| !r.done && c.phase == "think" && r.turn == c.turn).map(|r| (kit::s(&r.body, "requestId"), r.steps.clone()))
}

/// The turn's answer came (`turn`): held while a line of it is said or he
/// speaks (at most HELD_MAX), lines it brings that never came on the socket
/// join the conversation first, then it is said or shown.
fn answer_came(v: Value, typed: bool, turn: u64) {
    settle_workings(&v);
    if with(|c| c.phase == "speak" && c.mid_turn == turn) { with(|c| c.held = Some((v, typed))); return; }
    drop_upd_q();
    if let Some(us) = v.get("updates").and_then(|x| x.as_array()) {
        with(|c| for u in us {
            let (id, sp) = (kit::s(u, "id"), kit::s(u, "speak").trim().to_string());
            let Some(r) = c.req.as_mut() else { break };
            if id.is_empty() || sp.is_empty() || r.had.contains(&id) { continue; }
            r.had.push(id); r.shown = true;
            c.turns.push(json!({ "speak": sp, "at": crundi_webview::engine::now_ms(), "live": true }));
        });
    }
    if with(talking_now) {
        with(|c| { c.held = Some((v, typed)); if c.held_at.is_none() { c.held_at = Some(Instant::now()); } });
        render();
        return;
    }
    answered(&v, typed);
}

/// He has stopped (or the hold is over HELD_MAX): the answer held for him goes (whenQuiet).
fn when_quiet() {
    if with(|c| c.held.is_none() || c.phase == "speak") { return; }
    let long = with(|c| c.held_at.is_some_and(|t| t.elapsed() >= HELD_MAX));
    if with(talking_now) && !long { return; }
    let Some((v, typed)) = with(|c| { c.held_at = None; c.held.take() }) else { return };
    if with(|c| c.phase != "think") { return; }
    answered(&v, typed);
}

/// The voice settings changed (`settings`): asked again, applied as they come.
/// The settings as they are now (readSettings), drawn only when they changed.
fn reload_settings() {
    kit::call(|api| api.get("/api/voice/settings"), |r| if let Ok(v) = r { if v.get("ok").and_then(|o| o.as_bool()) != Some(false) && with(|c| c.settings != v) { with(|c| { c.voice_usable = kit::truthy(&v["deepgramKeySet"]) && !kit::truthy(&v["deepgramLimitReached"]); c.settings = v; }); if with(|c| c.open) { render(); } } });
}

/// Her live screen read again (loadScreen), shown only when it changed.
fn reload_screen() {
    kit::call(|api| api.get("/api/voice/screen"), |r| if let Ok(v) = r {
        if v.get("ok").and_then(|o| o.as_bool()) == Some(false) || v.get("screen").is_none() || !with(|c| c.open) { return; }
        let now = v.get("screen").cloned().filter(|x| !x.is_null());
        if crate::cru_screen::with(|s| s.screen != now) { crate::cru_screen::show(now); }
    });
}

/// The unread count (`voice-unread` on the event stream; C15): read only once shown.
pub fn set_unread(n: i64) {
    with(|c| c.unread = n.max(0));
    // (Kept unread: no socket of hers took it, asleep or lost, so it is read before it is marked seen.)
    if with(|c| c.open && chat_on(c) && c.unread > 0 && !kit::hidden()) { if with(|c| !c.turns.is_empty()) { catch_up(1); } mark_seen(); }
    render();
}

/// The chat view is on show: what it shows is read (markSeen). Never by opening her in voice.
fn mark_seen() {
    if !with(|c| std::mem::replace(&mut c.unread, 0) > 0) { return; }
    kit::call(|api| api.post("/api/voice/seen", &json!({})), |_| {});
}

/// The top bar's mark: Cru live (the screen open, Cru listening, thinking
/// or talking), and the unread reports.
pub fn mark() -> (bool, i64) { with(|c| (c.open && c.phase != "ended", c.unread)) }

/// Open the screen: warm the brain, its settings, the history, the mic
/// (the web's open and start).
pub fn open(report_only: bool) {
    load_dock_prefs();
    let p = prefs();
    with(|c| {
        c.open = true; c.notice.clear(); c.menu = false; c.confirm = false; c.unavailable.clear(); c.quiet_since = Some(Instant::now());
        if !report_only { c.news.touched(); }
        c.keyboard = p.get("keyboard").and_then(|x| x.as_bool()).unwrap_or(false);
        c.voice_off = p.get("voiceOff").and_then(|x| x.as_bool()).unwrap_or(false);
        c.chat_view = p.get("chatView").and_then(|x| x.as_bool()).unwrap_or(true);
        c.phase = if c.keyboard { "listen".into() } else { "waking".into() };
        // (the services are read with the rest, below)
        c.services_at = Some(Instant::now());
        c.epoch += 1;
        // Only the socket and `warm` first; the rest after `ready`, or in 1 s (5.4 step 7).
        c.rest_at = Some(Instant::now() + Duration::from_secs(1));
        if c.keyboard { c.given = None; }
    });
    link_clear();
    with(|c| c.link = Link { opened_ms: crundi_webview::engine::now_ms() as f64, ..Link::default() });
    kit::call(|api| api.post("/api/voice/warm", &json!({})), |_| {});
    // The speaker, opened at the trigger and kept while she is open (5.4 step 8).
    let _ = speaker();
    // With the settings last known, listening starts now; the answer below applies a change (5.4 step 4).
    let early = with(|c| !c.keyboard && settings_let_listen(&c.settings) == Some(true));
    if early { listen(); }
    start();
    // Keyboard mode: its socket at once (the settings may make it the microphone's).
    if with(|c| c.keyboard) { keep_socket(); }
    render();
}

/// Her settings asked for, and what they allow started (the web's start):
/// listening, keyboard mode or the reason she is unavailable. The server
/// not reached: tried again as a lost socket is, and she starts then.
fn start() {
    kit::call(|api| api.get("/api/voice/settings"), move |r| {
        if !with(|c| c.open) { return; }
        if let Err(e) = &r {
            if lost_on_way(e) {
                with(|c| { c.link.start_lost = true; c.listen = None; });
                link_lost();
                return;
            }
        }
        if with(|c| std::mem::take(&mut c.link.start_lost)) { link_clear(); with(|c| { c.link.down = false; c.link.said = false; }); }
        match r {
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()) != Some(false) => {
                let usable = kit::truthy(&v["deepgramKeySet"]) && !kit::truthy(&v["deepgramLimitReached"]);
                // The Claude Code brain needs no key: it runs on the subscription.
                let blocked = !kit::truthy(&v["anthropicKeySet"]) && kit::s(&v, "brain") != "claude-code";
                with(|c| { c.settings = v; c.voice_usable = usable; });
                if blocked {
                    with(|c| { c.unavailable = "There is no Claude API key on the server yet. Add one in Settings, Voice assistant.".into(); c.phase = "ended".into(); c.listen = None; c.given = None; });
                } else if !usable || with(|c| c.keyboard) {
                    // Keyboard mode when voice can't work here, or when the owner chose it last time on this device.
                    let had = with(|c| c.listen.as_ref().is_some_and(|l| !l.mic()));
                    with(|c| { c.keyboard = true; if c.listen.as_ref().is_some_and(|l| l.mic()) { c.listen = None; } c.given = None; c.phase = "listen".into(); });
                    if !had { keep_socket(); }
                    tell_next();
                } else if !with(|c| mic_on(c)) { listen(); }
            }
            Ok(v) => with(|c| { c.unavailable = Some(kit::s(&v, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| "The voice assistant is not available on this server.".into()); c.phase = "ended".into(); c.listen = None; c.given = None; }),
            Err(e) => with(|c| { c.unavailable = if e.contains("Not supported") { "The voice assistant is not available on this server.".into() } else if e.is_empty() { "Could not reach the server".into() } else { e }; c.phase = "ended".into(); c.listen = None; c.given = None; }),
        }
        render();
    });
}

/// What the settings say about listening by microphone: None when not
/// known yet (none kept since sign-in), else whether it can (a Deepgram
/// key under its limit, and a brain that can answer).
fn settings_let_listen(v: &Value) -> Option<bool> {
    if v.as_object().is_none_or(|o| o.is_empty()) || v.get("ok").and_then(|o| o.as_bool()) == Some(false) { return None; }
    let usable = kit::truthy(&v["deepgramKeySet"]) && !kit::truthy(&v["deepgramLimitReached"]);
    let blocked = !kit::truthy(&v["anthropicKeySet"]) && kit::s(v, "brain") != "claude-code";
    Some(usable && !blocked)
}

/// The rest of an opening, once she listens (or after 1 s): what the chat
/// view shows read, its history, the services, the live screen (5.4 step 7).
fn open_rest() {
    if !with(|c| c.open && c.rest_at.take().is_some()) { return; }
    if with(|c| chat_on(c)) { mark_seen(); history(None); }
    load_services();
    crate::cru_screen::opened();
}

/// The settings kept from sign-in (and from `voice-settings`), so an
/// opening never waits for them (5.4 step 4).
pub fn keep_settings() { reload_settings(); }

/// The services, for the field's cells (a project's service running or not).
fn load_services() {
    with(|c| c.services_at = Some(Instant::now()));
    kit::call(|api| api.get("/api/services"), |r| if let Ok(v) = r {
        with(|c| c.services = v.get("services").and_then(|s| s.as_array()).cloned().unwrap_or_default());
        render();
    });
}

/// The microphone and Cru's voice stop (kid mode's mute, a break).
pub fn stop() {
    with(|c| { c.listen = None; c.phase = "ended".into(); c.interim.clear(); });
    stop_saying();
    keep_socket();
    render();
}

pub fn close() {
    // The kid screen is left only with the PIN (cru_kid::exit).
    if crate::cru_kid::on() { return; }
    crate::cru_screen::closed();
    link_clear();
    with(|c| c.link = Link::default());
    with(|c| { c.open = false; c.form = Default::default(); c.why = Default::default(); c.how.clear(); c.ptt = false; c.leave_at = None; c.ptt_send_at = None; c.listen = None; c.phase = "ended".into(); c.heard.clear(); c.interim.clear(); c.menu = false; c.confirm = false; c.saying.clear(); c.pending.clear(); c.epoch += 1; c.news.closed(); c.speech_at = None; c.given = None; c.rest_at = None; c.road = None; c.upd_q.clear(); c.upd_id.clear(); c.mid_turn = 0; c.held = None; c.held_at = None; });
    stop_saying();
    // An idle client holds no audio device: the speaker closes (5.4 step 8), the wake worker listens again.
    with(|c| c.speaker = None);
    crate::cru_mic::give_back();
    render();
}

fn stop_saying() {
    let s = with(|c| c.speaker.clone());
    if let Some(s) = s { let _ = s.send(voiceio::Out::Stop); }
}

/// The microphone and its socket (the chat voice's), until asleep.
pub fn listen() { listen_as(true) }

/// The same, `waking` (Waking until it is ready) or brought back after its
/// socket was lost (the phase as it was: a blip shows nothing).
fn listen_as(waking: bool) {
    if kit::get().api.is_none() { return; }
    let epoch = with(|c| { c.epoch += 1; if waking || c.phase == "ended" { c.phase = "waking".into(); } c.last_voice = Some(Instant::now()); c.epoch });
    let given = with(|c| c.given.take());
    // Her tone comes once the socket is ready: the speaker is opened now (it closes 2 s after the last sound).
    let _ = speaker().send(voiceio::Out::Warm);
    let l = cru_mic::listen(cru_mic::Listen::Mic, given, move |ev| kit::main_thread(move || on_listen(epoch, ev)), |e| kit::main_thread(move || on_event(e)), move |by| kit::main_thread(move || mic_lost(epoch, by)));
    let opened = l.is_some();
    with(|c| c.listen = l);
    if opened { link_opened(); }
    if waking { render(); }
    silence_tick(epoch);
}

/// A chat's recorder or a widget's mic field took the microphone: she stops
/// listening, as asleep (the socket stays, without it), and says so; words
/// still being heard are not sent, and she says that too.
fn mic_lost(epoch: u64, by: voiceio::mic::Who) {
    if with(|c| c.epoch != epoch || !c.open || !mic_on(c)) { return; }
    with(|c| {
        let cut = !c.interim.trim().is_empty() || (c.ptt && !c.heard.is_empty());
        c.listen = None; c.phase = "ended".into(); c.interim.clear(); c.heard.clear(); c.ptt = false;
        c.notice = format!("The microphone went to {}, so Cru stopped listening{}. Tap the mic to talk again.", by.name(), if cut { "; what you were saying was not sent" } else { "" });
    });
    keep_socket();
    render();
}

fn silence_tick(epoch: u64) {
    later(Duration::from_secs(2), move || {
        let (alive, asleep) = with(|c| (c.epoch == epoch && c.open && mic_on(c), c.phase == "listen" && c.last_voice.is_some_and(|t| t.elapsed() > Duration::from_millis(SILENCE_MS))));
        if !alive { return; }
        if asleep { with(|c| { c.listen = None; c.phase = "ended".into(); }); keep_socket(); render(); return; }
        silence_tick(epoch);
    });
}

fn on_listen(epoch: u64, ev: voiceio::Ev) {
    if with(|c| c.epoch != epoch) { return; }
    if matches!(ev, voiceio::Ev::Msg(_)) { link_heard(); }
    // Keyboard mode's socket: no microphone, so no tone, and its end is no fault on screen.
    let mic = with(|c| c.listen.as_ref().is_none_or(|l| l.mic()));
    match ev {
        voiceio::Ev::Msg(voice::Msg::Ready) if !mic => { link_up(); open_rest(); tell_next(); return; }
        // (Nothing on screen changes: no redraw, while it is brought back.)
        voiceio::Ev::Closed => { link_lost(); return; }
        voiceio::Ev::Msg(voice::Msg::Ready) => {
            link_up();
            with(|c| { if c.phase == "waking" { c.phase = "listen".into(); } c.last_voice = Some(Instant::now()); });
            mark_time("ready");
            tone_out(false);
            open_rest();
            tell_next();
        }
        // A video playing: what the microphone hears is the video; only "Hey
        // Cru" alone, said loudly over it, gets Cru back (the video pauses).
        voiceio::Ev::Msg(voice::Msg::Interim(_)) if crate::cru_screen::video_playing() => return,
        voiceio::Ev::Msg(voice::Msg::Utterance(t)) if crate::cru_screen::video_playing() => {
            if is_calling(&t) && with(|c| c.peak_at.is_some_and(|a| a.elapsed() < Duration::from_millis(2500)) && c.peak >= 0.55) { crate::cru_screen::talk_over_video(); }
            return;
        }
        voiceio::Ev::Msg(voice::Msg::Interim(t)) => { mark_time("heard"); with(|c| { c.interim = t; c.last_voice = Some(Instant::now()); c.speech_at = Some(Instant::now()); }) }
        voiceio::Ev::Msg(voice::Msg::Utterance(t)) => {
            mark_time("heard");
            with(|c| c.interim.clear());
            // Push to talk held: the words wait for the key to be let go.
            if with(|c| c.ptt) { with(|c| c.interim = t); } else if !t.trim().is_empty() { utter(&t, false); }
        }
        voiceio::Ev::Msg(voice::Msg::Discard) => with(|c| c.interim.clear()),
        voiceio::Ev::Msg(voice::Msg::Error(e)) => with(|c| { c.notice = e; c.phase = "problem".into(); }),
        voiceio::Ev::Msg(_) => {}
        // The level moves only the field and the mic, which are animating while it is heard
        // (cru_ui takes it each frame): no redraw of its own.
        voiceio::Ev::Level(l) => { mark_time("mic"); with(|c| {
            c.level = l;
            if l > 0.08 { c.last_voice = Some(Instant::now()); }
            if l >= c.peak || c.peak_at.is_none_or(|a| a.elapsed() > Duration::from_millis(2500)) { c.peak = l; c.peak_at = Some(Instant::now()); }
        }); return; }
        voiceio::Ev::NoMic => { with(|c| { c.listen = None; c.keyboard = true; c.phase = "listen".into(); c.notice = "The microphone is not allowed here, so it is keyboard mode. Allow the microphone for this site to talk.".into(); }); keep_socket(); tell_next(); }
    }
    render();
}

/// "Hey Cru" (or the name) alone (isCalling).
pub fn is_calling(t: &str) -> bool {
    let lower = t.to_lowercase();
    let mut w: Vec<&str> = lower.split(|ch: char| !(ch.is_alphanumeric() || ch == '\'')).filter(|x| !x.is_empty()).collect();
    while w.first().is_some_and(|x| matches!(*x, "hey" | "hi" | "hello" | "ok" | "okay" | "oi" | "yo")) { w.remove(0); }
    !w.is_empty() && w.len() <= 2 && w.iter().all(|x| matches!(*x, "cru" | "crew" | "kru" | "krew" | "crue" | "crews"))
}

/// A video started playing: the microphone's socket pauses, and what was
/// being heard goes (videoMessage 'mute').
pub fn video_mute() {
    with(|c| { if let Some(l) = &c.listen { l.send(voiceio::Ctl::Pause); } c.heard.clear(); c.interim.clear(); });
}

/// The video stopped (or "Talk to Cru"): listening again ('resume').
pub fn video_resume() {
    let had = with(|c| { let had = mic_on(c); if let Some(l) = &c.listen { l.send(voiceio::Ctl::Resume); } if had { c.phase = "listen".into(); c.heard.clear(); c.last_voice = Some(Instant::now()); } had });
    if had { tone_out(false); }
}

fn speaker() -> std::sync::mpsc::Sender<voiceio::Out> {
    if let Some(s) = with(|c| c.speaker.clone()) { return s; }
    let s = voiceio::speaker(|id| kit::main_thread(move || said(id)));
    with(|c| c.speaker = Some(s.clone()));
    s
}

fn tone_out(sent: bool) { let _ = speaker().send(voiceio::Out::Tone(sent)); }

/// After a reply, or with nothing to say: listening (the mic, or the keyboard), or asleep.
fn after_phase(c: &Cru) -> String { if mic_on(c) || c.keyboard { "listen".into() } else { "ended".into() } }

/// Words from the owner (the web's utter): while Cru thinks they are queued
/// and asked next; typed over Cru speaking, it stops and asks; said over it,
/// they wait for it to finish; otherwise asked now.
pub fn utter(text: &str, typed: bool) {
    let t = text.trim().to_string();
    if !t.is_empty() { touched(); with(|c| { c.last_typed = typed; c.speech_at = None; }); }
    if t.is_empty() && with(|c| c.att.iter().all(|a| a.id.is_empty() && a.r#ref.is_empty())) { return; }
    let phase = with(|c| c.phase.clone());
    if phase == "speak" && typed { stop_saying(); let id = with(|c| c.say_id); said(id); }
    let phase = with(|c| c.phase.clone());
    if (phase == "think" || phase == "speak") && !t.is_empty() {
        with(|c| { c.pending_typed = (c.pending.is_empty() || c.pending_typed) && typed; c.pending = format!("{} {t}", c.pending).trim().to_string(); c.interim.clear(); });
        render();
        return;
    }
    ask(&t, typed);
}

/// What waits to be asked next, while Cru answers (queuedOf).
pub fn queued(c: &Cru) -> String { if c.phase == "think" || c.phase == "speak" { c.pending.trim().to_string() } else { String::new() } }

/// The words still coming in (hearingOf): listening, what is heard; thinking,
/// what is heard beyond what was asked and what is queued.
pub fn hearing(c: &Cru) -> String {
    let h = c.interim.trim();
    if h.is_empty() || !(c.phase == "listen" || c.phase == "think") { return String::new(); }
    if c.phase == "listen" { return h.to_string(); }
    if h == c.heard.trim() || h == c.pending.trim() { String::new() } else { h.to_string() }
}

/// The × by his words (canCancel): there are words to take back, listening or thinking.
pub fn can_cancel(c: &Cru) -> bool {
    !c.no_cancel && match c.phase.as_str() { "listen" => !c.interim.trim().is_empty(), "think" => !c.heard.trim().is_empty() || !c.pending.trim().is_empty(), _ => false }
}

/// What a cancelled turn says (cancelledNotice): what it had already done.
pub fn cancelled_notice(acted: &Value) -> String {
    let a: Vec<String> = acted.as_array().map(|l| l.iter().map(|x| x.as_str().map(str::to_string).unwrap_or_else(|| kit::s(x, "what"))).filter(|x| !x.is_empty()).collect()).unwrap_or_default();
    if a.is_empty() { "Cancelled.".into() } else { format!("Cancelled. Already done: {}.", a.join("; ")) }
}

/// Take back what he said (takeBack): listening, the words go (the stream
/// is told); thinking, the turn is cancelled on the server with what was
/// queued, and its answer is neither said nor shown.
pub fn cancel_words() {
    if !with(|c| can_cancel(c)) { return; }
    with(|c| if let Some(l) = &c.listen { l.send(voiceio::Ctl::Discard); });
    if with(|c| c.phase == "listen") { with(|c| c.interim.clear()); render(); return; }
    with(|c| {
        c.turn += 1; c.phase = after_phase(c); c.heard.clear(); c.interim.clear(); c.pending.clear(); c.pending_typed = false; c.notice = "Cancelled.".into();
        if c.turns.last().is_some_and(|t| !kit::s(t, "said").is_empty() && kit::s(t, "speak").is_empty() && kit::s(t, "show").is_empty()) { c.turns.pop(); }
    });
    render();
    let turn = with(|c| c.turn);
    kit::call(|api| api.post("/api/voice/cancel", &json!({})), move |r| {
        match r {
            Err(e) if e.contains("404") || e.contains("Not supported") => with(|c| c.no_cancel = true),
            Ok(v) if v.get("acted").and_then(|a| a.as_array()).is_some_and(|a| !a.is_empty()) => with(|c| if c.turn == turn && c.phase == "listen" && c.interim.is_empty() { c.notice = cancelled_notice(&v["acted"]); }),
            _ => {}
        }
        render();
    });
}

/// The × on a faded bubble (dropLive): only that phrase goes. "queued": it
/// is never asked; "hearing": the stream drops it. The answer is untouched.
pub fn drop_live(which: &str) {
    let stream = with(|c| {
        if which == "queued" {
            if queued(c).is_empty() { return None; }
            c.pending.clear(); c.pending_typed = false;
            return Some(false);
        }
        if hearing(c).is_empty() { return None; }
        c.interim.clear();
        Some(true)
    });
    if stream == Some(true) { with(|c| if let Some(l) = &c.listen { l.send(voiceio::Ctl::Discard); }); }
    if stream.is_some() { render(); }
}

/// Cru is free again: what was queued meanwhile is asked now (afterSpeech).
fn ask_pending() {
    let p = with(|c| if c.phase == "listen" && !c.pending.trim().is_empty() { let p = (std::mem::take(&mut c.pending), c.pending_typed); c.pending_typed = false; Some(p) } else { None });
    if let Some((p, typed)) = p { ask(&p, typed); }
}

/// A turn: what was said (or typed) to Cru's brain, with the files attached.
pub fn ask(text: &str, typed: bool) {
    let text = text.trim().to_string();
    // The uploaded files and the dropped references (takeAtt); the tray keeps what is still uploading.
    let ready: Vec<Att> = with(|c| c.att.iter().filter(|a| !a.id.is_empty() || !a.r#ref.is_empty()).cloned().collect());
    if text.is_empty() && ready.is_empty() { return; }
    with(|c| c.att.retain(|a| a.up));
    let label = ready.iter().map(|a| if a.r#ref.is_empty() { format!("[The owner attached: \"{}\" ({}), id {}.]", a.name, if a.kind.is_empty() { "file" } else { &a.kind }, a.id) } else { format!("[The owner dropped in: {}]", a.r#ref) }).collect::<Vec<_>>().join("\n");
    let asked = if label.is_empty() { text.clone() } else if text.is_empty() { label } else { format!("{label}\n{text}") };
    let host = gethostname::gethostname().to_string_lossy().to_string();
    let wh = where_text(&host, &kit::project(), &kit::get().tab);
    let rid = format!("w{}", crundi_webview::engine::now_ms());
    let turn = with(|c| { c.turn += 1; c.turn });
    with(|c| { c.heard = asked.clone(); c.interim.clear(); c.phase = "think".into(); c.reply.clear(); c.detail.clear(); c.question.clear(); c.notice.clear(); c.lost = false; c.upd_q.clear(); c.upd_id.clear(); c.mid_turn = 0; c.held = None; c.held_at = None; c.turns.push(json!({ "said": asked, "at": crundi_webview::engine::now_ms(), "live": true, "key": rid })); });
    if !typed { tone_out(true); }
    render();
    let ids: Vec<String> = ready.iter().filter(|a| !a.id.is_empty()).map(|a| a.id.clone()).collect();
    let refs: Vec<String> = ready.iter().filter(|a| !a.r#ref.is_empty()).map(|a| a.r#ref.clone()).collect();
    let body = json!({ "text": text, "where": wh, "page": "", "locked": crate::pclock::on(), "typed": typed, "attachments": ids, "refs": refs, "requestId": rid, "sayNow": true });
    let mut body = body;
    body["page"] = json!(page_id());
    with(|c| c.req = Some(Req { body, typed, turn, tries: 0, again: false, done: false, had: vec![], shown: false, steps: vec![] }));
    send_turn(turn);
}

/// A request that never reached an answer: the network, not the server (a gateway's 502 to 504 too).
pub fn lost_on_way(e: &str) -> bool {
    e == crundi_core::reach::CANNOT_REACH || ["502", "503", "504"].iter().any(|n| e == format!("HTTP {n}") || e == format!("The server answered {n}"))
}

/// Send the turn waited on (`turn`); lost on the way, asked again over
/// NET_TRIES_MS, then said so in its place with Resend.
fn send_turn(turn: u64) {
    let Some(rq) = with(|c| c.req.clone().filter(|r| r.turn == turn && !r.done)) else { return };
    with(|c| if let Some(r) = &mut c.req { r.again = true; });
    let (body, typed) = (rq.body.clone(), rq.typed);
    kit::call(move |api| api.post("/api/voice/turn", &body), move |r| {
        with(|c| if let Some(r) = c.req.as_mut().filter(|r| r.turn == turn) { r.again = false; });
        // Taken back meanwhile (or a newer question): not this answer's place.
        if with(|c| c.turn != turn || !(c.phase == "think" || (c.phase == "speak" && c.mid_turn == turn)) || c.req.as_ref().is_none_or(|r| r.done || r.turn != turn)) { return; }
        let failed = match r {
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()).unwrap_or(true) && v.get("error").is_none() => { with(|c| if let Some(r) = &mut c.req { r.done = true; }); answer_came(v, typed, turn); return; }
            Ok(v) => Some(kit::s(&v, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| "Something went wrong".into()),
            Err(e) => if e.is_empty() { "Something went wrong".into() } else { e },
        };
        if lost_on_way(&failed) {
            let n = with(|c| c.req.as_ref().map_or(usize::MAX, |r| r.tries));
            if n < NET_TRIES_MS.len() {
                with(|c| if let Some(r) = &mut c.req { r.tries = n + 1; });
                later(Duration::from_millis(NET_TRIES_MS[n]), move || send_turn(turn));
                return;
            }
        }
        let lost = lost_on_way(&failed) && !crate::cru_kid::on();
        with(|c| {
            if let Some(r) = &mut c.req { r.done = true; }
            c.notice = if lost_on_way(&failed) { LOST.into() } else { failed };
            c.lost = lost;
            if lost { let key = c.req.as_ref().map(|r| kit::s(&r.body, "requestId")).unwrap_or_default(); if let Some(t) = c.turns.iter_mut().rev().find(|t| kit::s(t, "key") == key) { t["lost"] = json!(true); } }
            c.phase = after_phase(c);
        });
        render(); ask_pending(); tell_next();
    });
}

/// Resend, on a turn that was lost: the same request, its answer in its
/// place. Not while another turn is being answered, nor in kid mode.
pub fn resend() {
    if !with(|c| c.lost && c.req.as_ref().is_some_and(|r| r.done) && c.phase != "think") || crate::cru_kid::on() { return; }
    if with(|c| c.phase == "speak") { stop_saying(); }
    touched();
    let turn = with(|c| {
        c.turn += 1;
        let key = c.req.as_ref().map(|r| kit::s(&r.body, "requestId")).unwrap_or_default();
        let said = c.turns.iter_mut().rev().find(|t| kit::s(t, "key") == key).map(|t| { if let Some(o) = t.as_object_mut() { o.remove("lost"); } kit::s(t, "said") }).unwrap_or_default();
        if let Some(r) = &mut c.req { r.turn = c.turn; r.tries = 0; r.done = false; r.again = false; }
        c.lost = false; c.phase = "think".into(); c.heard = said; c.reply.clear(); c.detail.clear(); c.question.clear(); c.notice.clear();
        c.turn
    });
    render();
    send_turn(turn);
}

/// The line back (the event stream connected again): the answer waited on
/// is asked for again, in case its response was lost (the web's resendTurn).
pub fn resend_waiting() {
    let turn = with(|c| c.req.as_ref().filter(|r| !r.done && !r.again && c.phase == "think" && c.turn == r.turn).map(|r| r.turn));
    if let Some(t) = turn { send_turn(t); }
}

fn answered(v: &Value, typed: bool) {
    let speak = kit::s(v, "speak");
    with(|c| {
        c.reply = speak.clone();
        c.detail = kit::s(v, "show");
        c.question = v.get("pending").and_then(|p| p.as_array()).and_then(|p| p.first()).map(|q| kit::s(q, "question")).unwrap_or_default();
        if v.pointer("/speaker/unrecognised").and_then(|x| x.as_bool()).unwrap_or(false) { c.notice = "Cru could not recognise who was speaking, so nothing was changed.".into(); }
        // After lines said during the turn, the answer is a message of its own (below them), not under his words.
        if c.req.as_ref().is_some_and(|r| r.shown) { c.turns.push(json!({ "speak": speak, "show": v["show"].clone(), "media": media_of(v.get("media")), "at": crundi_webview::engine::now_ms(), "live": true })); }
        else if let Some(t) = c.turns.last_mut() { t["speak"] = json!(speak); t["show"] = v["show"].clone(); t["media"] = Value::Array(media_of(v.get("media"))); }
    });
    let close_after = kit::truthy(v.get("close").unwrap_or(&Value::Null));
    // Typed turns are read, not said; "voice off" is never said; kid mode always talks.
    if !speaks_reply(typed) || speak.is_empty() {
        with(|c| c.phase = after_phase(c));
        render();
        if close_after { close(); return; }
        ask_pending();
        tell_next();
        return;
    }
    say(&speak, close_after);
}

/// Say a reply: the server's voice, streamed (the mic paused meanwhile).
pub fn say(text: &str, close_after: bool) {
    let id = with(|c| { c.say_id += 1; c.phase = "speak".into(); c.saying = text.to_string(); if let Some(l) = &c.listen { l.send(voiceio::Ctl::Saying(text.to_string())); l.send(voiceio::Ctl::Pause); } c.say_id });
    if close_after { with(|c| c.notice = "closing".into()); }
    render();
    if kit::get().api.is_none() { return said(id); }
    let out = speaker();
    let text = text.to_string();
    let _ = out.send(voiceio::Out::Begin(id, 24_000));
    kit::bg(move |api| {
        let mut carry: Vec<u8> = vec![];
        let r = api.post_stream("/api/voice/speak?stream=1", &json!({ "text": text }), "audio/L16", &mut |ct, xr| {
            kit::main_thread(|| mark_time("answer"));
            let _ = out.send(voiceio::Out::Begin(id, voice::speak_rate(xr, ct)));
        }, &mut |b| {
            carry.extend_from_slice(b);
            let n = carry.len() / 2 * 2;
            let s: Vec<i16> = carry[..n].chunks_exact(2).map(|c| i16::from_le_bytes([c[0], c[1]])).collect();
            carry.drain(..n);
            out.send(voiceio::Out::Pcm(id, s)).is_ok()
        });
        let _ = out.send(voiceio::Out::End(id));
        r.is_ok()
    }, move |ok| {
        if !ok { said(id); }
        if close_after { later(Duration::from_millis(600), move || if with(|c| c.say_id == id) { close() }); }
    });
}

fn said(id: u64) {
    if with(|c| c.say_id == id && c.phase == "speak" && !c.upd_id.is_empty()) { return after_line(); }
    let done = with(|c| {
        if c.say_id != id || c.phase != "speak" { return false; }
        if let Some(l) = &c.listen { l.send(voiceio::Ctl::Said); l.send(voiceio::Ctl::Resume); }
        c.phase = after_phase(c);
        c.saying.clear();
        c.last_voice = Some(Instant::now());
        // Opened only for messages and none waiting: she closes 8 s from now (tick), unless he does anything.
        c.news.said(Instant::now());
        true
    });
    render();
    if !done { return; }
    // What he said meanwhile goes first; else the next message (afterSpeech).
    ask_pending();
    tell_next();
}

/// The conversation so far (newest last), or the page before [before].
/// Docked with no chat loaded yet (setForm): it is loaded and shown read.
pub fn load_chat() { mark_seen(); history(None); }

pub fn history(before: Option<u64>) {
    let path = format!("/api/voice/history?limit=40{}", before.map(|b| format!("&before={b}")).unwrap_or_default());
    kit::call(move |api| api.get(&path), move |r| {
        with(|c| c.older_busy = false);
        match r {
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()) != Some(false) => {
                let raw = v.get("turns").and_then(|t| t.as_array()).cloned().unwrap_or_default();
                with(|c| c.more = kit::truthy(&v["more"]));
                // The page before: in front. The last turns: put in, each message once (cru_link::merge).
                if before.is_some() { let turns = expand_turns(raw); with(|c| { let mut t = turns; t.extend(std::mem::take(&mut c.turns)); c.turns = t; }); } else { take_turns(raw); }
                render();
            }
            // Its socket back reads it again (catch_up).
            _ => if before.is_none() { with(|c| c.link.miss = true); },
        }
    });
}

/// A turn with lines said during it (say_now): his words, each line, then
/// the answer, each its own message (the web's expandTurns).
pub fn expand_turns(list: Vec<Value>) -> Vec<Value> {
    let mut out = vec![];
    for t in list {
        let ups: Vec<String> = t.get("updates").and_then(|u| u.as_array()).map(|u| u.iter().map(|x| x.as_str().map(str::to_string).unwrap_or_else(|| kit::s(x, "speak"))).filter(|s| !s.trim().is_empty()).collect()).unwrap_or_default();
        if ups.is_empty() { out.push(t); continue; }
        let at = t.get("at").cloned().unwrap_or(Value::Null);
        if !kit::s(&t, "said").is_empty() { out.push(json!({ "at": at, "said": kit::s(&t, "said"), "workings": t.get("workings").cloned().unwrap_or(Value::Null), "key": t.get("key").cloned().unwrap_or(Value::Null) })); }
        for u in ups { out.push(json!({ "at": at, "speak": u.trim() })); }
        out.push(json!({ "at": at, "speak": kit::s(&t, "speak"), "show": kit::s(&t, "show") }));
    }
    out
}

/// The mic (tapMic): stop Cru speaking (barge in), or wake it.
pub fn mic() {
    touched();
    if with(|c| !c.unavailable.is_empty()) { return; }
    let phase = with(|c| c.phase.clone());
    match phase.as_str() {
        "speak" => { stop_saying(); let id = with(|c| c.say_id); said(id); }
        "ended" | "offline" | "problem" => { with(|c| { c.keyboard = false; c.notice.clear(); }); save_prefs(); listen(); }
        _ => {}
    }
}

/// A message for him: /ws `voice-report` while she is closed, her socket's
/// `report` while open (5.2). Closed, she opens for it; it is told once she
/// listens and he is not speaking, one at a time, said or shown (cru_news.rs).
pub fn report(v: &Value) {
    let mut item = cru_news::Item::from(v);
    item.media = media_of(v.get("media"));
    if item.say.is_empty() && item.show.is_empty() && item.media.is_empty() { return; }
    // Open and asleep (her microphone let go, not typing): not told now, nor said later. It is read and shown
    // when she wakes (catch_up), and at once where the conversation shows (docked, the chat view), as on the web.
    if with(|c| c.open && link_kind(c).is_empty() && !c.link.start_lost && c.unavailable.is_empty()) && !crate::cru_kid::on() {
        with(|c| c.link.miss = true);
        if with(|c| chat_on(c)) && !kit::hidden() { catch_up(1); mark_seen(); }
        return;
    }
    let s = news_now();
    let outs = with(|c| c.news.arrive(item, &s));
    for o in outs { act(o); }
}

/// A reply's media as it came (a turn, a report, the history): only objects
/// with a kind, 24 at most (mediaOf).
pub fn media_of(list: Option<&Value>) -> Vec<Value> {
    list.and_then(|l| l.as_array()).map(|l| l.iter().filter(|x| x.get("kind").is_some_and(|k| k.is_string())).take(24).cloned().collect()).unwrap_or_default()
}

/// The ⋯ menu (its open state), and its items: the chat or voice view,
/// Cru's voice muted, compact (asks first, under the top row).
pub fn menu_toggle() { with(|c| c.menu = !c.menu); render(); }

pub fn menu_pick(id: &str) {
    with(|c| c.menu = false);
    touched();
    match id {
        "chat-view" => { with(|c| c.chat_view = !c.chat_view); save_prefs(); if with(|c| c.chat_view) { history(None); mark_seen(); } }
        "voice-view" => { with(|c| c.chat_view = false); save_prefs(); }
        "voice-off" => { with(|c| c.voice_off = !c.voice_off); save_prefs(); if with(|c| c.voice_off && c.phase == "speak") { stop_saying(); let id = with(|c| c.say_id); said(id); } }
        "compact" => with(|c| c.confirm = !c.confirm),
        "compact-no" => with(|c| c.confirm = false),
        "compact-yes" => {
            with(|c| { c.confirm = false; c.notice = "Compacting the conversation…".into(); });
            kit::call(|api| api.post("/api/voice/compact", &json!({})), |r| {
                with(|c| c.notice = match r {
                    Ok(v) if kit::truthy(v.get("ok").unwrap_or(&Value::Null)) => "Compacted: Cru carries on from a summary, its notebook kept.".into(),
                    Ok(v) => { let why = Some(kit::s(&v, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| kit::s(&v, "skipped")); if why.is_empty() { "Not compacted".into() } else { format!("Not compacted: {why}") } }
                    Err(_) => "Not compacted".into(),
                });
                render();
            });
        }
        _ => {}
    }
    render();
}

/// Keyboard mode on or off (the web's keyboard(on, chosen)): off needs a
/// usable voice; on lets the microphone go and listens to the keys.
/// The kid screen's keyboard button: typing to Cru, no microphone (and the
/// mute let go quietly), or back to the voice; not remembered for the
/// grown-ups' screen (kidMute(false, true), keyboard(!S.kb, false)).
pub fn kid_keyboard(on: bool) {
    // Back to the voice needs a usable voice, as for the grown-ups (keyboard(false)).
    if !on && !with(|c| c.voice_usable) { voice_refused(); return; }
    crate::cru_kid::with(|k| k.muted = false);
    with(|c| { c.keyboard = on; c.listen = None; if c.unavailable.is_empty() { c.phase = "listen".into(); } c.interim.clear(); });
    if !on && with(|c| c.open && c.unavailable.is_empty()) { listen(); } else { keep_socket(); }
    render();
}

/// Why the voice can't be used, in the notice; keyboard mode stays.
fn voice_refused() {
    with(|c| c.notice = if kit::truthy(&c.settings["deepgramLimitReached"]) { "Voice is off: this month's Deepgram limit is reached.".into() } else { "Voice needs a Deepgram key: add one in Settings, Voice assistant.".into() });
    render();
}

/// Woken by "Hey Cru" (the owner, V7): always voice mode, whatever was
/// used last. Opening, keyboard mode is let go first (and remembered, as a
/// choice of voice); already open in keyboard mode, it goes to the voice.
pub fn open_by_voice() {
    if with(|c| c.open) {
        if with(|c| c.keyboard) { set_keyboard(false); }
        return;
    }
    with(|c| c.keyboard = false);
    save_prefs();
    road_start("hey-cru");
    // The wake worker's device, still running, with what was said right after (5.4 step 2).
    with(|c| c.given = crate::cru_mic::take_from_wake(true));
    open(false);
}

pub fn set_keyboard(on: bool) {
    if !on && !with(|c| c.voice_usable) { voice_refused(); return; }
    touched();
    with(|c| { c.keyboard = on; c.listen = None; if on { if c.unavailable.is_empty() { c.phase = "listen".into(); } c.interim.clear(); } });
    save_prefs();
    if !on && with(|c| c.open && c.unavailable.is_empty()) { listen(); } else { keep_socket(); tell_next(); }
    render();
}

/// The attach button: the system's file picker (the driver may answer it),
/// each file uploaded for Cru (/api/voice/attach), shown as a chip until the
/// next turn takes it.
pub fn attach() {
    if crate::pclock::on() { return; }
    kit::bg(|_| crundi_core::driver::take_pick().map(|p| vec![p]).or_else(|| rfd::FileDialog::new().pick_files()).unwrap_or_default(), attach_paths);
}

/// Files for Cru from a drop anywhere on its screen (and the attach button):
/// ten at most, none in kid mode (attachFiles).
pub fn attach_paths(paths: Vec<std::path::PathBuf>) {
    if crate::cru_kid::on() || crate::pclock::on() { return; }
    for p in paths.into_iter().take(10) {
        let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "file".into());
        upload(name, Box::new(move || std::fs::read(&p).map_err(|e| e.to_string())));
    }
}

/// A picture pasted into the typing box (the paste's files).
pub fn attach_bytes(name: String, bytes: Vec<u8>) {
    if crate::cru_kid::on() || crate::pclock::on() { return; }
    upload(name, Box::new(move || Ok(bytes)));
}

/// A kanban card, a file row, a mindmap idea… dragged from Crundi onto Cru:
/// its reference ("[Kanban Task ID: …]"), sent with the next turn (addRef).
pub fn add_ref(t: &str) {
    if crate::cru_kid::on() || crate::pclock::on() { return; }
    let t: String = t.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(400).collect();
    if t.is_empty() { return; }
    with(|c| c.att.push(Att { name: t.clone(), r#ref: t, ..Default::default() }));
    render();
}

type Read = Box<dyn FnOnce() -> Result<Vec<u8>, String> + Send>;

fn upload(name: String, read: Read) {
    use base64::Engine;
    let i = with(|c| { c.att.push(Att { name: name.clone(), up: true, ..Default::default() }); c.att.len() - 1 });
    render();
    let n2 = name.clone();
    kit::bg(move |api| {
        let bytes = read().map_err(|e| (e, None))?;
        if bytes.len() > 50 * 1024 * 1024 { return Err(("Too large (50 MB at most)".to_string(), None)); }
        let thumb = thumb_of(&bytes);
        let data = base64::engine::general_purpose::STANDARD.encode(&bytes);
        api.post("/api/voice/attach", &json!({ "name": n2, "type": "", "data": data, "from": "web" })).map(|v| (v, thumb.clone())).map_err(|e| (e.to_string(), thumb))
    }, move |r| {
        let (r, thumb) = match r { Ok((v, t)) => (Ok(v), t), Err((e, t)) => (Err(e), t) };
        with(|c| if let Some(a) = c.att.get_mut(i).filter(|a| a.name == name) {
            a.up = false;
            a.thumb = thumb;
            match r {
                Ok(v) if kit::truthy(v.get("ok").unwrap_or(&Value::Null)) => { a.id = kit::s(&v, "id"); a.kind = kit::s(&v, "kind"); let n = kit::s(&v, "name"); if !n.is_empty() { a.name = n; } }
                Ok(v) => a.bad = Some(kit::s(&v, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| "Could not attach".into()),
                Err(e) => a.bad = if e.contains("404") || e.contains("Not supported") { "This server does not take files for Cru yet: update it".into() } else { e },
            }
        });
        render();
    });
}

pub fn unattach(i: usize) { with(|c| if i < c.att.len() { c.att.remove(i); }); render(); }

/// The unread dot's count.
pub fn load_unread() {
    kit::call(|api| api.get("/api/voice/unread"), |r| if let Ok(v) = r { with(|c| c.unread = kit::n(&v, "count") as i64); render(); });
}

/// The screen draws again (cru_ui.rs reads the state).
pub fn render() { kit::dirty(); }

/// The words under the field (render): what is being heard (listening),
/// what was asked; the invitation when listening with no reply yet.
pub fn words() -> String {
    with(|c| {
        let h = if c.phase == "listen" { c.interim.clone() } else { c.heard.clone() };
        // (Offline is the mic's state on the web, its phase still listening: the invitation stays.)
        if !h.is_empty() { format!("“{h}”") } else if matches!(c.phase.as_str(), "listen" | "offline") && c.reply.is_empty() { "Ask me anything, Sir.".into() } else { String::new() }
    })
}

/// What she cost this month, the menu's first line (spendLine): "Claude $1.20 of $50 · Deepgram $0.40 of $200";
/// Claude's only while she answers through the API (its spend means nothing through Claude Code); "" without numbers.
pub fn spend_line() -> String {
    with(|c| {
        let s = &c.settings;
        let Some(sp) = s.get("spend").filter(|x| x.is_object()) else { return String::new() };
        let mut parts = vec![];
        let brain = Some(kit::s(s, "brain")).filter(|b| !b.is_empty()).unwrap_or_else(|| "api".into());
        if brain == "api" { parts.push(format!("Claude ${:.2}{}", kit::n(sp, "claudeUsd"), cap(s.get("monthlyLimitUsd")))); }
        let dg = s.get("deepgramLimitUsd").filter(|x| x.as_f64().is_some_and(|v| v != 0.0)).cloned().unwrap_or(json!(200));
        parts.push(format!("Deepgram ${:.2}{}", kit::n(sp, "deepgramUsd"), cap(Some(&dg))));
        parts.join(" · ")
    })
}

/// " of $50" after what is used (whole dollars from 100 or when whole, else cents); the most the server takes for a
/// limit is what Settings saves for none.
fn cap(v: Option<&Value>) -> String {
    let n = v.and_then(|x| x.as_f64()).unwrap_or(0.);
    // (As toFixed: a half rounds up.)
    if n >= 100_000. { ", no limit".into() } else if n >= 100. || n.fract() == 0. { format!(" of ${}", n.round() as i64) } else { format!(" of ${:.2}", (n * 100.).round() / 100.) }
}

/// One project as a cell (the web's voiceOpts cells): its name, its kind
/// (needs, working, waiting, running, idle) and its service (running or
/// not; None without one). At most twelve.
#[derive(Clone, Debug, PartialEq)]
pub struct Cell { pub name: String, pub kind: &'static str, pub service: Option<bool> }

pub fn cells() -> Vec<Cell> {
    let k = kit::get();
    let services = with(|c| c.services.clone());
    k.projects.iter().take(12).map(|p| {
        let alias = kit::s(p, "alias");
        let name = Some(kit::s(p, "name")).filter(|n| !n.is_empty()).unwrap_or_else(|| alias.clone());
        let svc: Vec<&Value> = services.iter().filter(|s| kit::s(s, "alias") == alias).collect();
        let svc_up = svc.iter().any(|s| kit::s(s, "status") == "running");
        let kind = match crundi_core::head::project_dot(&k.terminals, &alias) {
            "needs-input" => "needs", "working" => "working", "waiting" => "waiting", "running" => "running",
            _ if svc_up => "running", _ => "idle",
        };
        Cell { name, kind, service: if svc.is_empty() { None } else { Some(svc_up) } }
    }).collect()
}

/// The chat view's messages, oldest first: (mine, text, show, at ms, media).
/// A reply with only media is a message too (its media under no bubble).
/// `lost`: his message got no answer (Resend under it).
pub fn turns() -> Vec<(bool, String, String, f64, Vec<Value>, bool, String, Vec<Value>)> {
    with(|c| c.turns.iter().enumerate().flat_map(|(i, t)| {
        let mut v = vec![];
        let at = kit::n(t, "at");
        // His turn's key (its Workings row's), and its workings.
        let key = Some(kit::s(t, "key")).filter(|k| !k.is_empty()).unwrap_or_else(|| format!("t{at}:{i}"));
        let wk = t.get("workings").and_then(|w| w.as_array()).cloned().unwrap_or_default();
        if !kit::s(t, "said").is_empty() { v.push((true, kit::s(t, "said"), String::new(), at, vec![], kit::truthy(t.get("lost").unwrap_or(&Value::Null)), key.clone(), wk)); }
        let (sp, sh, mm) = (kit::s(t, "speak"), kit::s(t, "show"), media_of(t.get("media")));
        if !sp.is_empty() || !sh.is_empty() || !mm.is_empty() { v.push((false, sp, sh, at, mm, false, key, vec![])); }
        v
    }).collect())
}

/// A message's time as the web shows it (clock: "14:02", local).
pub fn when(at_ms: f64) -> String {
    use chrono::{TimeZone, Timelike};
    chrono::Local.timestamp_millis_opt(at_ms as i64).single().map(|d| format!("{:02}:{:02}", d.hour(), d.minute())).unwrap_or_default()
}

/// Earlier messages (the chat view's top).
pub fn older() { let at = with(|c| c.turns.first().map(|t| if t.get("srv").is_some_and(|x| x.is_number()) { kit::n(t, "srv") } else { kit::n(t, "at") } as u64)); history(at); }
/// The chat's top reached (C11): older ones asked for, once at a time (history's answer frees it), while there are more.
pub fn older_on_top() {
    if with(|c| !c.open || !c.more || std::mem::replace(&mut c.older_busy, true)) { return; }
    older();
}

/// The test driver's stand-in for the microphone: words being heard.
pub fn test_state(phase: &str) {
    with(|c| { c.unavailable.clear(); c.notice.clear(); c.phase = phase.to_string(); });
    render();
}

/// For the test driver: the conversation as the history would give it.
/// For the test driver (the picture pairs): what one state left behind gone before the next (the web takes each
/// on a page of its own): the turn, the question, the reply and its detail, the files, the folds.
pub fn test_reset() {
    with(|c| {
        c.req = None; c.lost = false; c.heard.clear(); c.interim.clear(); c.reply.clear(); c.detail.clear(); c.notice.clear(); c.question.clear();
        c.att.clear(); c.pending.clear(); c.detail_open = false; c.open_w.clear(); c.open_step.clear(); c.open_d.clear(); c.hold = "";
    });
    render();
}

pub fn test_turns(list: &str) {
    let list = serde_json::from_str::<Vec<Value>>(list).unwrap_or_default();
    with(|c| c.turns = expand_turns(list));
    render();
}

pub fn test_hear(text: &str) {
    with(|c| { c.phase = "listen".into(); c.interim = text.to_string(); c.last_voice = Some(Instant::now()); });
    render();
}

pub fn props() -> Value {
    let un = with(|c| !c.unavailable.is_empty());
    let spend = spend_line();
    with(|c| json!({
        "open": c.open, "phase": c.phase, "heard": c.heard, "interim": c.interim, "reply": c.reply, "notice": c.notice, "keyboard": c.keyboard, "turns": c.turns.len(),
        "unavailable": c.unavailable, "listening": mic_on(c), "micHolder": voiceio::mic::holder().map(|w| format!("{w:?}").to_lowercase()), "speakersOpen": voiceio::speakers_open(), "lost": c.lost, "requestId": c.req.as_ref().filter(|r| !r.done).map(|r| kit::s(&r.body, "requestId")), "updAcks": c.upd_acks.iter().map(|(i, h)| json!([i, h])).collect::<Vec<_>>(), "held": c.held.is_some(), "roads": c.roads, "socket": c.listen.as_ref().map(|l| if l.mic() { "mic" } else { "keyboard" }), "link": { "tries": c.link.n, "down": c.link.down, "said": c.link.said, "miss": c.link.miss, "up": c.link.up_at.is_some(), "startLost": c.link.start_lost, "reads": c.link.reads }, "serverGone": c.server_gone, "newsWaiting": c.news.waiting(), "reportOnly": c.news.report_only(), "chatView": c.chat_view, "menu": c.menu, "confirm": c.confirm, "voiceOff": c.voice_off,
        "how": c.how, "ptt": c.ptt, "tone": tone(&c.phase, un), "word": status_word(&c.phase, un), "spend": spend, "attachments": c.att.len(), "refs": c.att.iter().filter(|a| !a.r#ref.is_empty()).map(|a| a.r#ref.clone()).collect::<Vec<_>>(), "page": page_id(), "ui": c.ui, "lastAck": c.last_ack, "pending": c.pending, "queued": queued(c), "hearing": hearing(c), "canCancel": can_cancel(c),
    }))
}


// ─── Cru shows the owner things in Crundi (show_in_crundi, voice/ui-nav.js) ───

/// This window's own id, sent with each turn: Cru moves only the page the
/// owner talked from (crundiPageId).
pub fn page_id() -> &'static str {
    static ID: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    ID.get_or_init(|| {
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        let r = std::collections::hash_map::RandomState::new();
        let n = { use std::hash::{BuildHasher, Hasher}; let mut h = r.build_hasher(); h.write_u128(t); h.finish() };
        format!("pg{}{}", radix36(t as u64), &radix36(n)[..6.min(radix36(n).len())])
    })
}

fn radix36(mut n: u64) -> String {
    const D: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    if n == 0 { return "0".into(); }
    let mut v = vec![];
    while n > 0 { v.push(D[(n % 36) as usize]); n /= 36; }
    v.reverse();
    String::from_utf8(v).unwrap_or_default()
}

/// A tab as the server names it (the web's ids), as the shell names it.
/// The door between the server's tab names (the web's, `UI_TABS` in
/// src/voice/ui-nav.js) and this app's, both ways in one place (C18): its
/// "widgets" is the "panels" tab here (whose id stays). `inward`: from the
/// server's name to this app's; else back.
fn door_tab(tab: &str, inward: bool) -> String {
    match (tab, inward) { ("widgets", true) => "panels".into(), ("panels", false) => "widgets".into(), (t, _) => t.into() }
}
fn native_tab(tab: String) -> String { door_tab(&tab, true) }
/// A tab this app has (the project bar's, or the inbox), by this app's name.
fn has_tab(tab: &str) -> bool { tab == "inbox" || crundi_shell::TABS.iter().any(|t| t.0 == tab) }

/// What the window shows, for Cru's "looking at" (cruUiWhere).
pub fn ui_where() -> String {
    let c = kit::get();
    let name = c.projects.iter().find(|p| kit::s(p, "alias") == c.project).map(|p| { let n = kit::s(p, "name"); if n.is_empty() { kit::s(p, "alias") } else { n } });
    let mut bits = vec![name.map(|n| format!("project {n}")).unwrap_or_else(|| "no project open".into()), format!("{} tab", door_tab(&c.tab, false))];
    // A panel window of ours in front (windows spec 3.10): what it shows, and its project when not the open one.
    if let Some((p, key, title)) = &c.front {
        let what = if key.starts_with("live:") { format!("chat \"{}\"", title.chars().take(60).collect::<String>()) } else { title.chars().take(60).collect() };
        let of = if *p == c.project { String::new() } else { format!(" of project {}", c.projects.iter().find(|x| kit::s(x, "alias") == *p).map(|x| kit::s(x, "name")).filter(|n| !n.is_empty()).unwrap_or_else(|| p.clone())) };
        bits.push(format!("{what}{of} in its own window"));
        return bits.join(", ");
    }
    if c.tab == "workbench" && !c.focused.is_empty() {
        if let Some(t) = c.terminals.iter().find(|t| kit::s(t, "id") == c.focused && kit::s(t, "kind") == "ui") {
            bits.push(format!("chat \"{}\"", kit::s(t, "title").chars().take(60).collect::<String>()));
        }
    }
    bits.join(", ")
}

/// One move from Cru (the `cru-ui` event, for this window only): the
/// project, the tab, the chat (placed, focused and flashed), then a card
/// (flashed, its Edit dialog when asked to open it), an idea (flashed, its
/// details when asked), a file (its window) or a panel (selected in Panels);
/// then what to ring (cruUiGo, src/webapp-html.js:6876-6933): the words of
/// a highlight found on screen (`w::find`), else the target, with Cru's note
/// beside the ring; the note is a toast only when nothing is targeted or a
/// dialog was opened. Answers the server (/api/voice/ui/ack).
pub fn ui_go(d: &Value) {
    if kit::s(d, "page") != page_id() { return; }
    let id = kit::s(d, "id");
    let ack = move |mut r: Value| {
        r["id"] = json!(id.clone());
        with(|c| c.last_ack = r.clone());
        // Where the window is once the move has landed (the next pump).
        kit::on_app(move |_, _| { r["where"] = json!(ui_where()); let body = r.clone(); kit::call(move |api| api.post("/api/voice/ui/ack", &body), |_| {}); });
    };
    let c = kit::get();
    let project = kit::s(d, "project");
    if !project.is_empty() && project != c.project {
        if !c.projects.iter().any(|p| kit::s(p, "alias") == project) { return ack(json!({ "ok": false, "error": "That project is not on this page" })); }
        kit::select_project(&project);
    }
    let has_project = !project.is_empty() || !c.project.is_empty();
    // The server names tabs as the web does: its "widgets" is the Panels tab here.
    let tab = native_tab(kit::s(d, "tab"));
    if !tab.is_empty() && !has_tab(&tab) { return ack(json!({ "ok": false, "error": "That tab is not in this app" })); }
    if !tab.is_empty() {
        // The tabs that need no project: the shell's one list (GLOBAL_TABS).
        if !has_project && !crundi_shell::nav::GLOBAL_TABS.contains(&tab.as_str()) && tab != "inbox" { return ack(json!({ "ok": false, "error": "No project is open on the page: say which project" })); }
        if tab != c.tab { kit::show_tab(&tab); }
    }
    let note = kit::s(d, "note");
    let open = kit::truthy(d.get("open").unwrap_or(&Value::Null));
    let highlight = kit::s(d, "highlight");
    let ack: Box<dyn FnOnce(Value)> = Box::new(ack);
    let chat = kit::s(d, "chat");
    let mut target: Option<Target> = None;
    if !chat.is_empty() {
        let key = format!("live:{chat}");
        let k2 = key.clone();
        kit::on_app(move |_, cx| {
            // In a panel window of its own: that window is raised and flashed there (windows spec 3.10).
            if let Some((id, _)) = crundi_workbench::window::all(cx).into_iter().find(|(id, _)| id.key == k2) { crundi_workbench::window::raise(cx, &id.project, &id.key); return; }
            if let Some(wb) = crundi_workbench::workbench(cx) { wb.update(cx, |w, cx| { w.place(&k2, cx); w.focus_key(&k2, cx); }); }
        });
        // Flashed once it is laid out (flashEl), unless words are to be rung.
        if highlight.is_empty() {
            let t = Target::Chat(key.clone());
            poll(2500, move |w, cx| crate::cru_spot::flash(t.clone(), w, cx).then_some(()), |_| {});
        }
        target = Some(Target::Chat(key));
    }
    let (card, node, file, widget) = (kit::s(d, "card"), kit::s(d, "node"), kit::s(d, "file"), kit::s(d, "widget"));
    if !widget.is_empty() { kit::on_app(move |_, cx| crundi_operations::panels::show(&widget, cx)); }
    if !file.is_empty() {
        let project = if project.is_empty() { c.project.clone() } else { project.clone() };
        if project.is_empty() { return ack(json!({ "ok": false, "error": "No project is open on the page" })); }
        kit::on_app(move |_, cx| crundi_workspace::wins::open_file(&project, &file, cx));
    }
    if !card.is_empty() {
        if c.tab != "kanban" && tab != "kanban" { kit::show_tab("kanban"); }
        // The board loaded again first (loadKanban), then the card looked for.
        let after = std::rc::Rc::new(std::cell::Cell::new(None::<u64>));
        let t = Target::Card(card.clone());
        return poll(2500, move |w, cx| {
            let want = match after.get() { Some(g) => g, None => { let g = crundi_planning::kanban::load_now(cx); after.set(Some(g)); g } };
            crundi_planning::kanban::show_card(&card, open, want, w, cx)
        }, move |r| match r {
            Some(true) => finish(ack, Some(t), note, highlight, open),
            _ => ack(json!({ "ok": false, "error": "No such card on this project's board" })),
        });
    }
    if !node.is_empty() {
        if c.tab != "mindmap" && tab != "mindmap" { kit::show_tab("mindmap"); }
        return poll(2500, move |_, cx| crundi_planning::mindmap::has_node(&node, cx).map(|has| (has, node.clone())), move |r| match r {
            Some((true, node)) => {
                let n2 = node.clone();
                kit::on_app(move |w, cx| crundi_planning::mindmap::flash_node(&n2, open, w, cx));
                finish(ack, Some(Target::Idea(node)), note, highlight, open)
            }
            _ => ack(json!({ "ok": false, "error": "No such idea on this project's mindmap" })),
        });
    }
    finish(ack, target, note, highlight, open)
}

use crate::cru_spot::Target;

/// The end of a move (cruUiGo's last part): the highlight's words looked
/// for (up to 2.5 s, as the tab's content comes) and rung, with the note;
/// not found, the target rung instead and found: false. With no highlight,
/// the note in a ring around the target, or a toast when nothing is
/// targeted or a dialog was opened over it (`open`).
fn finish(ack: Box<dyn FnOnce(Value)>, target: Option<Target>, note: String, highlight: String, open: bool) {
    if !highlight.is_empty() {
        let words = Target::Words(highlight);
        let n2 = note.clone();
        return poll(2500, move |w, cx| crate::cru_spot::spotlight(words.clone(), &n2, w, cx).then_some(()), move |r| {
            if r.is_some() { return ack(json!({ "ok": true, "found": true })); }
            if let Some(t) = target { ring(t, note); }
            ack(json!({ "ok": true, "found": false }))
        });
    }
    match target {
        Some(t) if !note.is_empty() && !open => ring(t, note),
        _ => if !note.is_empty() { kit::toast(&format!("Cru: {note}")); },
    }
    ack(json!({ "ok": true }))
}

/// The ring around `t` once it is on screen (up to 1.5 s: a card or an idea
/// is laid out after the switch); never on screen, the note as a toast.
fn ring(t: Target, note: String) {
    let n2 = note.clone();
    poll(1500, move |w, cx| crate::cru_spot::spotlight(t.clone(), &n2, w, cx).then_some(()), move |r| {
        if r.is_none() && !note.is_empty() { kit::toast(&format!("Cru: {note}")); }
    });
}

/// `f` with the window until it gives something, every 150 ms for up to
/// `ms` (a tab's content loads after the switch: cruWaitFor); then `done`.
fn poll<R: 'static>(ms: u64, f: impl Fn(&mut gpui::Window, &mut gpui::App) -> Option<R> + 'static, done: impl FnOnce(Option<R>) + 'static) {
    let end = Instant::now() + Duration::from_millis(ms);
    fn step<R: 'static>(end: Instant, f: std::rc::Rc<dyn Fn(&mut gpui::Window, &mut gpui::App) -> Option<R>>, done: Box<dyn FnOnce(Option<R>)>) {
        kit::on_app(move |w, cx| {
            if let Some(r) = f(w, cx) { return done(Some(r)); }
            if Instant::now() >= end { return done(None); }
            later(Duration::from_millis(150), move || step(end, f, done));
        });
    }
    step(end, std::rc::Rc::new(f), Box::new(done));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_webs_widgets_tab_is_the_panels_tab_and_needs_no_project() {
        assert_eq!(native_tab("widgets".into()), "panels");
        assert_eq!(native_tab("git".into()), "git");
        assert!(crundi_shell::nav::GLOBAL_TABS.contains(&native_tab("widgets".into()).as_str()));
        assert!(!crundi_shell::nav::GLOBAL_TABS.contains(&"git"));
        // Back out the same door: Cru hears the server's name.
        assert_eq!(door_tab("panels", false), "widgets");
        assert_eq!(door_tab("git", false), "git");
    }

    /// Every tab the server may name (its UI_TABS) is a tab here, through
    /// the door, or is answered "not in this app".
    #[test]
    fn every_tab_the_server_names_is_here() {
        let src = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../src/voice/ui-nav.js")).unwrap().replace("\r\n", "\n");
        let line = src.lines().find(|l| l.starts_with("export const UI_TABS")).expect("UI_TABS");
        let list: Vec<&str> = line.split('\'').skip(1).step_by(2).collect();
        assert!(list.len() >= 10 && list.contains(&"widgets"), "{list:?}");
        for t in list { assert!(has_tab(&native_tab(t.into())), "the server's tab {t} is not in this app"); }
        assert!(!has_tab("nope"));
    }

    #[test]
    fn calling_over_a_video() {
        assert!(is_calling("Hey Cru") && is_calling("cru crew") && is_calling("OK, Krew!"));
        assert!(!is_calling("hey") && !is_calling("hey cru what is that") && !is_calling("crew cru cru"));
    }

    #[test]
    fn words() {
        assert_eq!(status_word("offline", false), "Offline");
        assert_eq!(status_word("listen", true), "Unavailable");
        assert_eq!(status_word("listen", false), "");
        assert_eq!(status_word("waking", false), "Waking");
        assert_eq!(status_word("ended", false), "Asleep");
        assert_eq!(status_word("think", false), "");
        assert_eq!(tone("waking", false), "start");
        assert_eq!(tone("speak", true), "problem");
        assert_eq!(where_text("pc1", "demo", "kanban"), "web (pc1), project demo, kanban tab");
        assert_eq!(where_text("pc1", "", "inbox"), "web (pc1), inbox tab");
        assert!(where_text(&"x".repeat(300), "", "a").chars().count() <= 200);
        assert_eq!((cap(Some(&json!(50))), cap(Some(&json!(12.5))), cap(Some(&json!(150.5))), cap(Some(&json!(100000)))), (" of $50".into(), " of $12.50".into(), " of $151".into(), ", no limit".into()));
    }

    /// Offline (her link closed while she listened) keeps the invitation, as the web's (its phase stays listen there).
    #[test]
    fn the_invitation_stays_offline() {
        with(|c| *c = Cru { phase: "offline".into(), ..Default::default() });
        assert_eq!(super::words(), "Ask me anything, Sir.");
        with(|c| c.reply = "The last boat leaves at half past six.".into());
        assert_eq!(super::words(), "");
        with(|c| *c = Cru::default());
    }

    /// C16: her screen closes after his quiet (screenCloseSeconds, a minute by default), never while she thinks or
    /// speaks, with something queued, or closed.
    #[test]
    fn closes_after_his_quiet() {
        let now = Instant::now();
        let mut c = Cru { open: true, phase: "listen".into(), quiet_since: Some(now), ..Default::default() };
        assert_eq!(closes_at(&c), Some(now + Duration::from_secs(60)));
        c.last_voice = Some(now + Duration::from_secs(5));
        assert_eq!(closes_at(&c), Some(now + Duration::from_secs(65)));
        c.settings = json!({ "screenCloseSeconds": 20 });
        assert_eq!(closes_at(&c), Some(now + Duration::from_secs(25)));
        c.phase = "ended".into();
        assert!(closes_at(&c).is_some());
        for p in ["think", "speak", "waking"] { c.phase = p.into(); assert_eq!(closes_at(&c), None, "{p}"); }
        c.phase = "listen".into();
        c.pending = "and then".into();
        assert_eq!(closes_at(&c), None);
        c.pending.clear();
        c.open = false;
        assert_eq!(closes_at(&c), None);
    }

    /// The pump's deadlines: none while closed with nothing pending; a leave or a push-to-talk
    /// send when set; open, the services' next read. A deadline handled is never given again.
    #[test]
    fn deadlines() {
        let now = Instant::now();
        let mut c = Cru::default();
        assert_eq!(due(&c), None);
        c.open = true;
        c.services_at = Some(now);
        assert_eq!(due(&c), Some(now + SERVICES_EVERY));
        c.leave_at = Some(now + Duration::from_millis(700));
        assert_eq!(due(&c), Some(now + Duration::from_millis(700)));
        c.ptt_send_at = Some(now + Duration::from_millis(300));
        assert_eq!(due(&c), Some(now + Duration::from_millis(300)));
        // Opened and never read: due now (the pump reads them at once).
        let c2 = Cru { open: true, ..Default::default() };
        assert!(due(&c2).is_some_and(|t| t <= Instant::now()));

        // A hover-opened screen whose leave fell due while Cru thinks: it stays open, and the
        // deadline is gone (no spin on a past time).
        with(|c| { *c = Cru { open: true, how: "hover".into(), phase: "think".into(), services_at: Some(Instant::now()), leave_at: Some(Instant::now() - Duration::from_millis(5)), ..Default::default() }; });
        assert!(next_due().is_some_and(|t| t <= Instant::now()));
        tick();
        assert!(with(|c| c.open && c.leave_at.is_none()));
        assert!(next_due().is_some_and(|t| t > Instant::now() + Duration::from_secs(10)));
        // Push to talk let go with nothing heard: handled once, then gone.
        with(|c| c.ptt_send_at = Some(Instant::now() - Duration::from_millis(1)));
        tick();
        assert!(with(|c| c.ptt_send_at.is_none()));
        assert!(next_due().is_some_and(|t| t > Instant::now()));
    }

    /// Hover, leave, click and push to talk as the web's attach() and pttPress / pttRelease.
    #[test]
    fn hover_leave_ptt() {
        with(|c| { *c = Cru { open: true, how: "hover".into(), phase: "listen".into(), services_at: Some(Instant::now()), ..Default::default() }; });
        leave();
        assert!(with(|c| c.leave_at.is_some()));
        panel_hover(true);
        assert!(with(|c| c.leave_at.is_none()));
        leave();
        panel_pressed();
        assert!(with(|c| c.how == "click" && c.leave_at.is_none()));
        leave();
        assert!(with(|c| c.leave_at.is_none()), "a clicked-open screen does not close on leave");
        ptt_down();
        assert!(with(|c| c.ptt));
        ptt_up();
        assert!(with(|c| !c.ptt && c.ptt_send_at.is_some()));
        assert_eq!(mark(), (true, 0));
    }

    #[test]
    fn turns_with_updates() {
        let t = expand_turns(vec![json!({ "at": 5, "said": "hi", "speak": "done", "updates": ["one moment", ""] }), json!({ "at": 6, "said": "x", "speak": "y" })]);
        assert_eq!(t.len(), 4);
        assert_eq!(t[1]["speak"], "one moment");
        assert_eq!(t[2]["speak"], "done");
    }

    /// Closed, asleep, or with the server known gone she makes no tries; the
    /// first loss says nothing, a failed try says Offline; the count starts
    /// again only after 10 s up.
    #[test]
    fn the_socket_comes_back_by_itself() {
        let tries = || with(|c| c.link.n);
        with(|c| *c = Cru::default());
        link_lost();
        assert_eq!(tries(), 0, "closed: nothing");
        with(|c| { c.open = true; c.phase = "ended".into(); });
        link_lost();
        assert!(with(|c| !c.link.down && c.link.miss && !c.link.said) && tries() == 0, "asleep: no try, not Offline, read on waking");
        with(|c| { c.keyboard = true; c.server_gone = true; });
        link_lost();
        assert_eq!(tries(), 0, "the server gone: no try");
        with(|c| { c.server_gone = false; c.link = Link::default(); });
        link_lost();
        assert!(tries() == 1 && !with(|c| c.link.said), "the first try is at once, and says nothing");
        assert!(with(|c| c.link.timer != 0), "one timer");
        link_lost();
        assert!(tries() == 2 && with(|c| c.link.said), "it failed: Offline");
        // Up only a moment: the next loss goes on from where it was.
        with(|c| c.link.up_at = Some(Instant::now()));
        link_lost();
        assert_eq!(tries(), 3);
        with(|c| c.link.up_at = Instant::now().checked_sub(Duration::from_secs(11)));
        link_lost();
        assert_eq!(tries(), 1, "up 10 s: the first step again");
        link_clear();
        with(|c| *c = Cru::default());
    }

}
