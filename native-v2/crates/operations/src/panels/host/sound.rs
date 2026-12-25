//! A widget's sounds (docs/build/redesign-8-3.md 9.7 and 9.14): the player
//! behind `Host::play`, the built-in sounds and files of `Do::Sound`, and
//! Crundi's voice for `Do::Speak`. One at a time in a widget.
//!
//! They play through the client's one player (workspace media/player.rs),
//! which Media's sound card plays through too; here is what is the widget's:
//! one at a time, its mute, what Claude is told, and the built-in sounds.

use super::files;
use super::widget::Live;
use crundi_core::{voice, voiceio::Out};
use crundi_native_widgets::{Play, Played, Player, Track};
use crundi_workspace::media::player::{Fetch, Heard, Opts, Sound, Speaker, SILENT, TAIL};
pub use crundi_workspace::media::player::{Pcm, CANNOT, NO_DEVICE};
#[cfg(test)]
pub use crundi_workspace::media::player::Speakers;
use gpui::*;
use serde_json::{json, Value};
use std::{cell::{Cell, RefCell}, rc::{Rc, Weak}, sync::{atomic::{AtomicBool, Ordering::Relaxed}, Arc}, time::{Duration, Instant}};

// ─── What was not heard ───

/// A sound the person pressed for and did not hear, in a toast's words.
fn said(why: &str) -> String {
    match why {
        CANNOT => CANNOT.into(),
        NO_DEVICE => "No sound was played: this PC has no sound device".into(),
        "" => "The sound could not be fetched".into(),
        why => format!("The sound could not be played: {why}"),
    }
}

// ─── The built-in sounds ───

#[derive(Clone, Copy)]
enum Wave { Sine, Triangle, Square }
/// The built-in sounds: [hertz, start, length, wave], the web's `SOUNDS`.
fn notes(name: &str) -> Option<&'static [(f32, f32, f32, Wave)]> {
    use Wave::*;
    Some(match name {
        "chime" => &[(880., 0., 0.35, Sine), (1320., 0.12, 0.5, Sine)],
        "success" => &[(660., 0., 0.16, Sine), (990., 0.14, 0.32, Sine)],
        "warning" => &[(440., 0., 0.18, Triangle), (440., 0.26, 0.18, Triangle)],
        "error" => &[(330., 0., 0.22, Triangle), (220., 0.2, 0.36, Triangle)],
        "tick" => &[(2000., 0., 0.03, Square)],
        _ => return None,
    })
}
/// Each note rises from nothing in 10 ms and falls to nothing at its end, both evenly to the ear.
fn made(name: &str) -> Option<Pcm> {
    const RATE: u32 = 48_000;
    let all = notes(name)?;
    let end = all.iter().map(|n| n.1 + n.2).fold(0.25, f32::max);
    let mut out = vec![0f32; (end * RATE as f32) as usize];
    for (hz, start, len, wave) in all {
        let s0 = (start * RATE as f32) as usize;
        for k in 0..(len * RATE as f32) as usize {
            let t = k as f32 / RATE as f32;
            let gain = if t < 0.01 { 0.0001 * 2500f32.powf(t / 0.01) } else { 0.25 * 0.0004f32.powf((t - 0.01) / (len - 0.01)) };
            let p = (hz * t).fract();
            let v = match wave { Wave::Sine => (p * std::f32::consts::TAU).sin(), Wave::Square => if p < 0.5 { 1. } else { -1. }, Wave::Triangle => 1. - 4. * ((p + 0.75).fract() - 0.5).abs() };
            if let Some(o) = out.get_mut(s0 + k) { *o += gain * v; }
        }
    }
    Some(Pcm::of(RATE, &out))
}

// ─── A widget's sound, in the player ───

/// The player's words in the widget's.
fn played(h: Heard) -> Played { match h { Heard::Length(s) => Played::Length(s), Heard::Paused => Played::Paused, Heard::Ended => Played::Ended, Heard::Failed(w) => Played::Failed(w) } }

/// A sound of this widget: muted with it, its news told as the widget's.
fn sound_of(live: &Live, looped: bool, most: f64, told: Rc<dyn Fn(Played, &mut App)>, cx: &App) -> Rc<Sound> {
    let l = live.me();
    let o = Opts { looped, most, muted: Rc::new(move || l.upgrade().is_none_or(|l| l.muted())), told: Rc::new(move |h, cx| told(played(h), cx)) };
    Sound::new(o, true, cx)
}

/// How a track's bytes are read: the widget's file with the sign-in, or one from the web.
fn read_of(live: &Live, track: Track, cx: &App) -> Option<Fetch> {
    let api = crundi_shell::api(cx)?;
    Some(match track {
        Track::File(f) => { let url = live.file_url(&f, false); Box::new(move |off: &AtomicBool| files::read(&api, &url, off)) }
        Track::Web(u) => Box::new(move |off: &AtomicBool| files::read_web(&u, off)),
    })
}

/// The person's track, as the rows hold it.
struct Track1 { s: Rc<Sound>, live: Weak<Live> }

impl Player for Track1 {
    fn play(&self, cx: &mut App) {
        if self.s.is_over() { return; }
        if let Some(l) = self.live.upgrade() { l.turn(Playing::Player(Rc::downgrade(&self.s)), cx); }
        self.s.play(cx);
    }
    fn pause(&self, _: &mut App) { self.s.pause(); }
    fn seek(&self, seconds: f64, cx: &mut App) { self.s.seek(seconds, cx); }
    fn at(&self) -> f64 { self.s.at() }
}

// ─── Speech ───

/// Crundi's voice saying something, as it comes.
pub struct Speech { off: Arc<AtomicBool>, speaker: RefCell<Option<Speaker>>, _end: RefCell<Option<Task<()>>> }
impl Drop for Speech { fn drop(&mut self) { self.off.store(true, Relaxed); } }

// ─── One at a time ───

pub enum Playing { /** The person's, held by its row. */ Player(Weak<Sound>), Once(Rc<Sound>), Speech(Rc<Speech>) }

impl Playing {
    pub fn on(&self) -> bool { match self { Playing::Player(p) => p.upgrade().is_some_and(|p| p.playing()), _ => true } }
}

impl Live {
    /// Something begins to play: what did before is paused, and told so.
    pub fn turn(&self, new: Playing, cx: &mut App) {
        let same = match (&new, self.playing().borrow().as_ref()) { (Playing::Player(a), Some(Playing::Player(b))) => a.ptr_eq(b), _ => false };
        if same { return; }
        let was = self.playing().replace(Some(new));
        if let Some(Playing::Player(p)) = was && let Some(p) = p.upgrade() { p.paused_by_another(cx); }
    }
    /// It is over by itself.
    fn through(&self, is: impl Fn(&Playing) -> bool) { let mine = self.playing().borrow().as_ref().is_some_and(is); if mine { self.playing().take(); } }

    pub fn play_track(&self, p: Play, cx: &mut App) -> Rc<dyn Player> {
        let s = sound_of(self, p.looped, f64::MAX, p.told, cx);
        self.turn(Playing::Player(Rc::downgrade(&s)), cx);
        if let Some(read) = read_of(self, p.track, cx) { s.fetch(read, cx); }
        Rc::new(Track1 { s, live: self.me() })
    }

    /// `Do::Sound`: one of the built-in ones, or a file. Muted, nothing.
    pub fn sound(&self, name: Option<String>, file: String, seconds: f64, press: bool, cx: &mut App) {
        if self.muted() { return; }
        let made = name.as_deref().and_then(made);
        if made.is_none() && file.is_empty() { return; }
        let slot: Rc<RefCell<Weak<Sound>>> = Rc::default();
        let (live, mine, own) = (self.me(), slot.clone(), made.is_some());
        let told = Rc::new(move |p: Played, cx: &mut App| {
            let Some(live) = live.upgrade() else { return };
            if matches!(p, Played::Ended | Played::Failed(_)) { live.through(|x| matches!(x, Playing::Once(s) if Rc::downgrade(s).ptr_eq(&mine.borrow()))); }
            let Played::Failed(why) = p else { return };
            // A button has no row to say it in: what the person pressed for and
            // did not hear is said (`said`). Claude hears why there was no sound.
            if press { super::super::toast_error(cx, said(&why)); }
            if own || !press || why == NO_DEVICE { live.skipped(if why.is_empty() { "the sound could not be fetched".into() } else { why }, cx); }
        });
        let s = sound_of(self, false, seconds, told, cx);
        *slot.borrow_mut() = Rc::downgrade(&s);
        self.turn(Playing::Once(s.clone()), cx);
        match made {
            Some(p) => s.here(p, cx),
            None => if let Some(read) = read_of(self, if file.starts_with("https://") { Track::Web(file) } else { Track::File(file) }, cx) { s.fetch(read, cx); },
        }
    }

    /// `Do::Speak`: Crundi's voice, when the server has one.
    pub fn speak(&self, text: String, cx: &mut App) {
        if text.trim().is_empty() || self.muted() { return; }
        if !self.voiced() { return self.skipped("Crundi's voice is not set up on the server".into(), cx); }
        let Some(api) = crundi_shell::api(cx) else { return };
        let speaker = Speaker::open(cx);
        let n = speaker.begin(24_000);
        let (tx, off, body) = (speaker.tx.clone(), Arc::<AtomicBool>::default(), json!({ "text": text }));
        let s = Rc::new(Speech { off: off.clone(), speaker: RefCell::new(Some(speaker)), _end: RefCell::default() });
        self.turn(Playing::Speech(s.clone()), cx);
        let (live, me) = (self.me(), Rc::downgrade(&s));
        crundi_shell::run(cx, move || {
            let (rate, mut given, mut began, mut carry) = (Cell::new(24_000), 0usize, None::<Instant>, vec![]);
            let r = api.post_stream("/api/voice/speak?stream=1", &body, "audio/L16", &mut |ct, x| { rate.set(voice::speak_rate(x, ct).max(1)); tx.send(Out::Begin(n, rate.get())).ok(); }, &mut |b| {
                carry.extend_from_slice(b);
                let whole = carry.len() / 2 * 2;
                let s: Vec<i16> = carry.drain(..whole).collect::<Vec<u8>>().chunks_exact(2).map(|c| i16::from_le_bytes([c[0], c[1]])).collect();
                given += s.len();
                began.get_or_insert_with(Instant::now);
                !off.load(Relaxed) && tx.send(Out::Pcm(n, s)).is_ok()
            });
            tx.send(Out::End(n)).ok();
            let left = given as f64 / rate.get() as f64 - began.map_or(0., |b| b.elapsed().as_secs_f64());
            match r {
                Ok((200 | 499, _)) => Ok(left.max(0.)),
                Ok((_, text)) => Err(serde_json::from_str::<Value>(&text).map(|v| super::super::s(&v, "error")).unwrap_or_default()),
                Err(e) => Err(crundi_core::reach::reason(&e)),
            }
        }, move |r, cx| {
            let (Some(live), Some(s)) = (live.upgrade(), me.upgrade()) else { return };
            let mine = { let me = me.clone(); move |x: &Playing| matches!(x, Playing::Speech(s) if Rc::downgrade(s).ptr_eq(&me)) };
            let left = match r {
                Ok(left) => left,
                Err(why) => { live.through(mine); return live.skipped(if why.is_empty() { "the voice did not answer".into() } else { why }, cx); }
            };
            // Said to its end; or, with nothing to hear it by, at once.
            let wait = Duration::from_secs_f64(left) + TAIL;
            let end = cx.spawn(async move |cx| {
                cx.background_executor().timer(SILENT.min(wait)).await;
                let none = left > SILENT.as_secs_f64() * 2. && me.upgrade().is_some_and(|s| s.speaker.borrow().as_ref().is_some_and(Speaker::silent));
                if !none { cx.background_executor().timer(wait.saturating_sub(SILENT)).await; }
                cx.update(|cx| { live.through(mine); if none { live.skipped(NO_DEVICE.into(), cx); } });
            });
            *s._end.borrow_mut() = Some(end);
        });
    }

    /// A sound that was not heard: Claude is told, as the web tells it.
    fn skipped(&self, why: String, cx: &mut App) { self.emit("$sound-skipped", json!({ "reason": why }), cx); }

    /// The widget's sounds off, or on again.
    pub fn mute(&self, on: bool, cx: &mut App) {
        if self.muted() == on { return; }
        self.set_muted(on);
        // What nobody asked for by hand is over; the player's time goes on unheard.
        let once = on && matches!(&*self.playing().borrow(), Some(Playing::Once(_) | Playing::Speech(_)));
        if once { self.playing().take(); }
        let p = match &*self.playing().borrow() { Some(Playing::Player(p)) => p.upgrade(), _ => None };
        if let Some(p) = p { p.mute(on, cx); }
    }
    /// The widget is over: so is its sound, and nothing is told of it.
    pub fn quiet(&self) { if let Some(Playing::Player(p)) = self.playing().take() && let Some(p) = p.upgrade() { p.quit(); } }
}

// ─── Mute, kept on this PC ───

/// In client.json, beside the other settings of this PC.
const KEY: &str = "widgetsMuted";

/// client.json, where the mute is kept.
#[cfg(not(test))]
fn kept() -> Option<std::path::PathBuf> { Some(crundi_core::store::config_dir().join("client.json")) }
/// A test's own client.json; none, nothing is muted and nothing is kept.
/// (Not CRUNDI_CONFIG_DIR: the tests run side by side in one process, and a
/// widget another test made meanwhile began muted: macOS CI, run 51743692245.)
#[cfg(test)]
fn kept() -> Option<std::path::PathBuf> { KEPT.with(|k| k.borrow().clone()) }
#[cfg(test)]
thread_local! { pub static KEPT: RefCell<Option<std::path::PathBuf>> = const { RefCell::new(None) }; }
fn client() -> Value {
    kept().and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice::<Value>(&b).ok()).filter(Value::is_object).unwrap_or_else(|| json!({}))
}

/// "<project>/<id>", as the web's `muteKey`.
pub fn is_muted(key: &str) -> bool { client()[KEY].as_array().is_some_and(|a| a.iter().any(|k| k == key)) }
/// False: it could not be written.
pub fn keep_muted(key: &str, on: bool) -> bool {
    let Some(f) = kept() else { return false };
    let mut v = client();
    let mut all = v[KEY].as_array().cloned().unwrap_or_default();
    all.retain(|k| k != key);
    if on { all.push(key.into()); }
    if all.is_empty() { if let Some(o) = v.as_object_mut() { o.remove(KEY); } } else { v[KEY] = all.into(); }
    if let Some(d) = f.parent() { std::fs::create_dir_all(d).ok(); }
    std::fs::write(f, serde_json::to_string_pretty(&v).unwrap_or_default()).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn the_built_in_sounds_are_the_webs() {
        for (name, len) in [("chime", 0.62), ("success", 0.46), ("warning", 0.44), ("error", 0.56), ("tick", 0.25)] {
            let p = made(name).unwrap();
            assert!((p.len() - len).abs() < 0.001, "{name}: {}", p.len());
            let top = p.samples.iter().map(|s| s.unsigned_abs()).max().unwrap() as f32 / i16::MAX as f32;
            assert!((0.1..=0.5).contains(&top), "{name}: {top}");
            assert!(p.samples[0].abs() < 20 && p.samples.last().unwrap().abs() < 40, "{name} begins and ends in nothing");
        }
        assert!(made("gong").is_none());
    }
}
