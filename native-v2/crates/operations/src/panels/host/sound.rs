//! A widget's sounds (docs/build/redesign-8-3.md 9.7 and 9.14): the player
//! behind `Host::play`, the built-in sounds and files of `Do::Sound`, and
//! Crundi's voice for `Do::Speak`. One at a time in a widget.
//!
//! A sound is fetched whole and made into samples, and the speaker
//! (`core/src/voiceio.rs`, opened for it and closed after) is given them.
//! How far it is comes from the clock, not from the speaker: `at` answers
//! from memory, a muted sound goes on without a speaker, and the tests hear
//! what a speaker would be given (`Speakers`) without having one.

use super::files;
use super::widget::Live;
use crundi_core::{voice, voiceio::{self, Out}};
use crundi_native_widgets::{Play, Played, Player, Track};
use gpui::*;
use serde_json::{json, Value};
use symphonia::core::{audio::SampleBuffer, errors::Error, formats::FormatOptions, io::MediaSourceStream};
use std::{cell::{Cell, RefCell}, io::Cursor, rc::{Rc, Weak}, sync::{atomic::{AtomicBool, AtomicU64, Ordering::Relaxed}, mpsc, Arc}, time::{Duration, Instant}};

// ─── The speaker ───

type Told = Box<dyn Fn(u64) + Send>;
/// Opens a speaker in place of this PC's: the tests'.
pub struct Speakers(pub Rc<dyn Fn(Told) -> mpsc::Sender<Out>>);
impl Global for Speakers {}

/// A speaker, open as long as this is kept.
struct Speaker { tx: mpsc::Sender<Out>, /** What it was given last, and what it says it is through with. */ n: Cell<u64>, said: Arc<AtomicU64> }

impl Speaker {
    fn open(cx: &App) -> Speaker {
        let said = Arc::new(AtomicU64::new(0));
        let to = said.clone();
        let done: Told = Box::new(move |n| to.store(n, Relaxed));
        let tx = match cx.try_global::<Speakers>() {
            Some(s) => (s.0)(done),
            // Under the test driver nothing is heard, unless the speaker itself
            // is what is tried (CRUNDI_TEST_SOUND=1).
            None if crundi_core::driver::port().is_some() && std::env::var_os("CRUNDI_TEST_SOUND").is_none() => unheard(done),
            None => voiceio::speaker(done),
        };
        Speaker { tx, n: Cell::new(0), said }
    }
    fn begin(&self, rate: u32) -> u64 { let n = self.n.get() + 1; self.n.set(n); self.tx.send(Out::Begin(n, rate)).ok(); n }
    /// It was through with all of it at once: there is nothing to hear it by.
    fn silent(&self) -> bool { self.said.load(Relaxed) == self.n.get() }
}

/// A speaker that takes as long as a real one and makes no sound.
fn unheard(done: Told) -> mpsc::Sender<Out> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let (mut cur, mut end) = (None::<(u64, u32)>, Instant::now());
        let mut all = false;
        loop {
            match rx.recv_timeout(Duration::from_millis(50)) {
                Ok(Out::Begin(n, rate)) => (cur, end, all) = (Some((n, rate)), Instant::now(), false),
                Ok(Out::Pcm(_, s)) => if let Some((_, rate)) = cur { end += Duration::from_secs_f64(s.len() as f64 / rate.max(1) as f64); },
                Ok(Out::End(_)) => all = true,
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
                _ => {}
            }
            if all && Instant::now() >= end && let Some((n, _)) = cur.take() { done(n); }
        }
    });
    tx
}

/// How soon a speaker that hears nothing is known by it.
const SILENT: Duration = Duration::from_millis(150);
/// A speaker is a little behind the clock: kept this long after the end.
const TAIL: Duration = Duration::from_millis(400);
pub const NO_DEVICE: &str = "no sound device was found";

/// A sound the person pressed for and did not hear, in a toast's words.
fn said(why: &str) -> String {
    match why {
        CANNOT => CANNOT.into(),
        NO_DEVICE => "No sound was played: this PC has no sound device".into(),
        "" => "The sound could not be fetched".into(),
        why => format!("The sound could not be played: {why}"),
    }
}

// ─── Samples ───

pub struct Pcm { rate: u32, samples: Vec<i16> }
impl Pcm {
    fn of(rate: u32, s: &[f32]) -> Pcm { Pcm { rate: rate.max(1), samples: s.iter().map(|x| (x.clamp(-1., 1.) * i16::MAX as f32) as i16).collect() } }
    fn len(&self) -> f64 { self.samples.len() as f64 / self.rate as f64 }
    fn from(&self, at: f64, to: f64) -> &[i16] {
        let i = |s: f64| ((s * self.rate as f64) as usize).min(self.samples.len());
        &self.samples[i(at)..i(to).max(i(at))]
    }
}

/// What a file says that is no sound this PC can read; the rows offer the
/// file itself then (`cannot` in crundi-native-widgets' player.rs).
pub const CANNOT: &str = "This PC cannot play this file";
/// The longest that is played, in seconds: it is all in memory.
const LONGEST: u64 = 3600;

/// A sound file as samples. Not on the frame.
fn decode(b: Vec<u8>) -> Result<Pcm, String> {
    if let Some((rate, s)) = voice::wav(&b) && !s.is_empty() { return Ok(Pcm::of(rate, &s)); }
    let what = kind(&b);
    // A decoder that trips over a broken file is a file that cannot be played.
    let read = std::panic::catch_unwind(move || {
        let from = MediaSourceStream::new(Box::new(Cursor::new(b)), Default::default());
        let mut file = symphonia::default::get_probe().format(&Default::default(), from, &FormatOptions { enable_gapless: true, ..Default::default() }, &Default::default()).ok()?.format;
        let codecs = symphonia::default::get_codecs();
        // A cover is a track too: the first that is a sound.
        let (track, mut codec) = file.tracks().iter().find_map(|t| Some((t.id, codecs.make(&t.codec_params, &Default::default()).ok()?)))?;
        let (mut rate, mut out) = (0, vec![]);
        // Its end, or where it is broken off: what there is of it plays.
        while let Ok(p) = file.next_packet() {
            if p.track_id() != track { continue; }
            let part = match codec.decode(&p) { Ok(d) => d, Err(Error::DecodeError(_)) => continue, Err(_) => break };
            let spec = *part.spec();
            if rate == 0 { rate = spec.rate; }
            if spec.rate != rate { break; }
            let mut all = SampleBuffer::<f32>::new(part.capacity() as u64, spec);
            all.copy_interleaved_ref(part);
            let ch = spec.channels.count().max(1);
            out.extend(all.samples().chunks_exact(ch).map(|s| (s.iter().sum::<f32>() / ch as f32).clamp(-1., 1.) * i16::MAX as f32).map(|s| s as i16));
            if out.len() as u64 > LONGEST * rate as u64 { return None; }
        }
        (rate > 0 && !out.is_empty()).then_some(Pcm { rate, samples: out })
    });
    read.ok().flatten().ok_or_else(|| { log::info!("a sound that cannot be played ({what})"); CANNOT.to_string() })
}
/// What it is, for the log.
fn kind(b: &[u8]) -> &'static str {
    match b {
        [b'I', b'D', b'3', ..] => "MP3",
        [0xff, x, ..] if x & 0xf6 == 0xf0 => "AAC",
        [0xff, x, ..] if x & 0xe0 == 0xe0 => "MP3",
        [b'O', b'g', b'g', b'S', ..] => "Ogg",
        [b'f', b'L', b'a', b'C', ..] => "FLAC",
        [0x1a, 0x45, 0xdf, 0xa3, ..] => "WebM",
        [_, _, _, _, b'f', b't', b'y', b'p', ..] => "MP4",
        [b'R', b'I', b'F', b'F', ..] => "this kind of WAV",
        _ => "no sound",
    }
}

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

// ─── A sound ───

/// One that plays, is paused, or is still on its way.
pub struct Sound {
    me: Weak<Sound>,
    live: Weak<Live>,
    clock: BackgroundExecutor,
    told: Rc<dyn Fn(Played, &mut App)>,
    looped: bool,
    /// At most so many seconds of it.
    most: f64,
    pcm: RefCell<Option<Rc<Pcm>>>,
    /// It is to play, whether it is here yet or not.
    on: Cell<bool>,
    /// Where it stood when it began last, and since when it goes on from there.
    from: Cell<f64>,
    since: Cell<Option<Instant>>,
    speaker: RefCell<Option<Speaker>>,
    next: RefCell<Option<Task<()>>>,
    check: RefCell<Option<Task<()>>>,
    off: Arc<AtomicBool>,
}

impl Drop for Sound { fn drop(&mut self) { self.off.store(true, Relaxed); } }

impl Sound {
    fn new(live: &Live, looped: bool, most: f64, told: Rc<dyn Fn(Played, &mut App)>, cx: &App) -> Rc<Sound> {
        Rc::new_cyclic(|me| Sound { me: me.clone(), live: live.me(), clock: cx.background_executor().clone(), told, looped, most, pcm: RefCell::default(), on: Cell::new(true), from: Cell::new(0.), since: Cell::new(None), speaker: RefCell::default(), next: RefCell::default(), check: RefCell::default(), off: Arc::default() })
    }
    fn len(&self) -> f64 { self.pcm.borrow().as_ref().map_or(0., |p| p.len().min(self.most)) }

    /// Fetch it, then play it if it is still to play.
    fn fetch(&self, track: Track, cx: &mut App) {
        let (Some(live), Some(api)) = (self.live.upgrade(), crundi_shell::api(cx)) else { return };
        let (me, off) = (self.me.clone(), self.off.clone());
        let url = match &track { Track::File(f) => live.file_url(f, false), Track::Web(u) => u.clone() };
        crundi_shell::run(cx, move || decode(match track { Track::File(_) => files::read(&api, &url, &off)?, Track::Web(_) => files::read_web(&url, &off)? }), move |r, cx| {
            let Some(me) = me.upgrade().filter(|m| !m.off.load(Relaxed)) else { return };
            match r { Ok(p) => me.here(p, cx), Err(why) => me.fail(why, cx) }
        });
    }
    fn here(&self, p: Pcm, cx: &mut App) {
        *self.pcm.borrow_mut() = Some(Rc::new(p));
        let len = self.len();
        self.from.set(self.from.get().min(len));
        (self.told)(Played::Length(len), cx);
        if self.on.get() { self.start(cx); }
    }
    fn fail(&self, why: String, cx: &mut App) {
        self.quit();
        (self.told)(Played::Failed(why), cx);
    }

    /// From where it stands, to its end.
    fn start(&self, cx: &mut App) {
        let len = self.len();
        self.from.set(self.at());
        self.on.set(true);
        self.since.set(Some(self.clock.now()));
        let round = self.hear(cx).unwrap_or(len - self.from.get());
        let me = self.me.clone();
        *self.next.borrow_mut() = Some(cx.spawn(async move |cx| {
            cx.background_executor().timer(Duration::from_secs_f64(round.max(0.))).await;
            let Some(me) = me.upgrade() else { return };
            cx.update(|cx| if me.looped { me.start(cx) } else { me.ended(cx) });
        }));
    }
    /// Give the speaker what comes from here on, unless the widget is muted;
    /// one that begins again and again gets a minute of it at a time, so its
    /// joints are not heard. How long that takes.
    fn hear(&self, cx: &mut App) -> Option<f64> {
        let p = self.pcm.borrow().clone()?;
        let (from, len) = (self.from.get(), self.len());
        let rounds = if self.looped && len > 0. { (60. / len).ceil().max(1.) as usize } else { 1 };
        let takes = len * rounds as f64 - from;
        if self.live.upgrade().is_none_or(|l| l.muted()) || takes <= 0. { self.speaker.take(); return Some(if self.looped && len <= 0. { 1. } else { takes }); }
        let mut slot = self.speaker.borrow_mut();
        let s = slot.get_or_insert_with(|| Speaker::open(cx));
        let n = s.begin(p.rate);
        for i in 0..rounds { s.tx.send(Out::Pcm(n, p.from(if i == 0 { from } else { 0. }, len).to_vec())).ok(); }
        s.tx.send(Out::End(n)).ok();
        if takes > SILENT.as_secs_f64() + 0.05 {
            let me = self.me.clone();
            *self.check.borrow_mut() = Some(cx.spawn(async move |cx| {
                cx.background_executor().timer(SILENT).await;
                let Some(me) = me.upgrade().filter(|m| m.since.get().is_some() && m.speaker.borrow().as_ref().is_some_and(Speaker::silent)) else { return };
                cx.update(|cx| me.fail(NO_DEVICE.into(), cx));
            }));
        }
        Some(takes)
    }
    fn ended(&self, cx: &mut App) {
        self.from.set(self.len());
        self.since.set(None);
        self.on.set(false);
        if let Some(s) = self.speaker.take() { cx.spawn(async move |cx: &mut AsyncApp| { cx.background_executor().timer(TAIL).await; drop(s); }).detach(); }
        (self.told)(Played::Ended, cx);
    }
    fn halt(&self) {
        self.from.set(self.at());
        self.since.set(None);
        self.on.set(false);
        self.next.take();
        // Closed, it is silent at once.
        self.speaker.take();
    }
    /// The widget is over, or this cannot play: nothing comes of it any more.
    pub fn quit(&self) { self.halt(); self.off.store(true, Relaxed); }
    /// The widget was muted, or is no more: the time goes on either way.
    pub fn mute(&self, on: bool, cx: &mut App) {
        if on { self.speaker.take(); } else if self.since.get().is_some() { self.start(cx); }
    }
    pub fn playing(&self) -> bool { self.on.get() }
}

impl Player for Sound {
    fn play(&self, cx: &mut App) {
        if self.off.load(Relaxed) || self.since.get().is_some() { return; }
        if let (Some(l), Some(me)) = (self.live.upgrade(), self.me.upgrade()) { l.turn(Playing::Player(Rc::downgrade(&me)), cx); }
        self.on.set(true);
        if self.pcm.borrow().is_some() { self.start(cx); }
    }
    fn pause(&self, _: &mut App) { self.halt(); }
    fn seek(&self, seconds: f64, cx: &mut App) {
        let on = self.since.take().is_some();
        self.from.set(seconds.max(0.).min(if self.pcm.borrow().is_some() { self.len() } else { f64::MAX }));
        if on { self.start(cx); }
    }
    fn at(&self) -> f64 {
        let at = self.from.get() + self.since.get().map_or(0., |s| (self.clock.now() - s).as_secs_f64());
        let len = self.len();
        if self.pcm.borrow().is_none() { at } else if self.looped && len > 0. { at % len } else { at.min(len) }
    }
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
        if let Some(Playing::Player(p)) = was && let Some(p) = p.upgrade().filter(|p| p.playing()) { p.halt(); (p.told)(Played::Paused, cx); }
    }
    /// It is over by itself.
    fn through(&self, is: impl Fn(&Playing) -> bool) { let mine = self.playing().borrow().as_ref().is_some_and(is); if mine { self.playing().take(); } }

    pub fn play_track(&self, p: Play, cx: &mut App) -> Rc<dyn Player> {
        let s = Sound::new(self, p.looped, f64::MAX, p.told, cx);
        self.turn(Playing::Player(Rc::downgrade(&s)), cx);
        s.fetch(p.track, cx);
        s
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
        let s = Sound::new(self, false, seconds, told, cx);
        *slot.borrow_mut() = Rc::downgrade(&s);
        self.turn(Playing::Once(s.clone()), cx);
        match made { Some(p) => s.here(p, cx), None => s.fetch(if file.starts_with("https://") { Track::Web(file) } else { Track::File(file) }, cx) }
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

/// "<project>/<id>", as the web's `muteKey`.
pub fn is_muted(key: &str) -> bool { crundi_shell::local::client_raw()[KEY].as_array().is_some_and(|a| a.iter().any(|k| k == key)) }
/// False: it could not be written.
pub fn keep_muted(key: &str, on: bool) -> bool {
    let mut v = crundi_shell::local::client_raw();
    let mut all = v[KEY].as_array().cloned().unwrap_or_default();
    all.retain(|k| k != key);
    if on { all.push(key.into()); }
    if all.is_empty() { if let Some(o) = v.as_object_mut() { o.remove(KEY); } } else { v[KEY] = all.into(); }
    let f = crundi_core::store::config_dir().join("client.json");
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

    #[test]
    fn what_can_be_played() {
        let wav = crundi_core::capture::wav16(&vec![0.25; 48_000]);
        assert_eq!(decode(wav).unwrap().len(), 1.);
        // A second of 440 Hz each, made with ffmpeg; the Ogg in stereo.
        let tones: [(&str, &[u8]); 4] = [("mp3", include_bytes!("tones/tone.mp3")), ("ogg", include_bytes!("tones/tone.ogg")), ("m4a", include_bytes!("tones/tone.m4a")), ("flac", include_bytes!("tones/tone.flac"))];
        for (name, b) in tones {
            let p = decode(b.to_vec()).unwrap_or_else(|e| panic!("{name}: {e}"));
            assert!((p.len() - 1.).abs() < 0.08, "{name} is {} s long", p.len());
            // The tone itself, away from its ends.
            let mid = p.from(0.25, 0.75);
            let ups = mid.windows(2).filter(|w| w[0] < 0 && w[1] >= 0).count();
            assert!((218..=222).contains(&ups), "{name}: {ups} waves in half a second");
            assert!(mid.iter().any(|s| s.unsigned_abs() > 2000), "{name} is silent");
            // Half of it, or one broken inside, is no crash.
            decode(b[..b.len() / 2].to_vec()).ok();
            let mut bad = b.to_vec();
            for i in (40..bad.len()).step_by(7) { bad[i] ^= 0x5a; }
            decode(bad).ok();
        }
        let why = |b: &[u8]| decode(b.to_vec()).err().unwrap();
        for b in [include_bytes!("tones/tone.webm").as_slice(), b"ID3\x04", b"<html>", b"", b"RIFF\x04\0\0\0WAVE"] { assert_eq!(why(b), CANNOT); }
    }
}
