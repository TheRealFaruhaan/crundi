//! The one player of this client: Media's sound card (card.rs) and a
//! widget's sounds (operations panels/host/sound.rs) both play through it.
//!
//! A sound is fetched whole and made into samples, and the speaker
//! (`core/src/voiceio.rs`, opened for it and closed after) is given them.
//! How far it is comes from the clock, not from the speaker: `at` answers
//! from memory, a muted sound goes on without a speaker, and the tests hear
//! what a speaker would be given (`Speakers`) without having one.

use crundi_core::{voice, voiceio::{self, Out}};
use gpui::*;
use symphonia::core::{audio::SampleBuffer, errors::Error, formats::FormatOptions, io::MediaSourceStream};
use std::{cell::{Cell, RefCell}, io::Cursor, rc::{Rc, Weak}, sync::{atomic::{AtomicBool, AtomicU64, Ordering::Relaxed}, mpsc, Arc}, time::{Duration, Instant}};

// ─── The speaker ───

pub type Told = Box<dyn Fn(u64) + Send>;
/// Opens a speaker in place of this PC's: the tests'.
pub struct Speakers(pub Rc<dyn Fn(Told) -> mpsc::Sender<Out>>);
impl Global for Speakers {}

/// A speaker, open as long as this is kept.
pub struct Speaker { pub tx: mpsc::Sender<Out>, /** What it was given last, and what it says it is through with. */ n: Cell<u64>, said: Arc<AtomicU64> }

impl Speaker {
    pub fn open(cx: &App) -> Speaker {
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
    pub fn begin(&self, rate: u32) -> u64 { let n = self.n.get() + 1; self.n.set(n); self.tx.send(Out::Begin(n, rate)).ok(); n }
    /// It was through with all of it at once: there is nothing to hear it by.
    pub fn silent(&self) -> bool { self.said.load(Relaxed) == self.n.get() }
}

/// A speaker that takes as long as a real one and makes no sound. It waits
/// for what it is given and wakes on its own only to say the end of it (as
/// `voiceio::speaker` does): nothing at all while nothing plays.
fn unheard(done: Told) -> mpsc::Sender<Out> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let (mut cur, mut end) = (None::<(u64, u32)>, Instant::now());
        let mut all = false;
        loop {
            // Given all of a sound, it wakes at its end; else it waits.
            let next = match cur {
                Some(_) if all => match rx.recv_timeout(end.saturating_duration_since(Instant::now())) {
                    Ok(o) => Some(o),
                    Err(mpsc::RecvTimeoutError::Timeout) => None,
                    Err(mpsc::RecvTimeoutError::Disconnected) => return,
                },
                _ => match rx.recv() { Ok(o) => Some(o), Err(_) => return },
            };
            match next {
                Some(Out::Begin(n, rate)) => (cur, end, all) = (Some((n, rate)), Instant::now(), false),
                Some(Out::Pcm(_, s)) => if let Some((_, rate)) = cur { end += Duration::from_secs_f64(s.len() as f64 / rate.max(1) as f64); },
                Some(Out::End(_)) => all = true,
                _ => {}
            }
            if all && Instant::now() >= end && let Some((n, _)) = cur.take() { done(n); }
        }
    });
    tx
}

/// How soon a speaker that hears nothing is known by it.
pub const SILENT: Duration = Duration::from_millis(150);
/// A speaker is a little behind the clock: kept this long after the end.
pub const TAIL: Duration = Duration::from_millis(400);
pub const NO_DEVICE: &str = "no sound device was found";

// ─── Samples ───

pub struct Pcm { pub rate: u32, pub samples: Vec<i16> }
impl Pcm {
    pub fn of(rate: u32, s: &[f32]) -> Pcm { Pcm { rate: rate.max(1), samples: s.iter().map(|x| (x.clamp(-1., 1.) * i16::MAX as f32) as i16).collect() } }
    pub fn len(&self) -> f64 { self.samples.len() as f64 / self.rate as f64 }
    pub fn from(&self, at: f64, to: f64) -> &[i16] {
        let i = |s: f64| ((s * self.rate as f64) as usize).min(self.samples.len());
        &self.samples[i(at)..i(to).max(i(at))]
    }
    /// Its shape as `n` bars, 0 to 1 (the loudest of each), of its first ten
    /// minutes (the web's `wavePeaks`); None for silence.
    pub fn peaks(&self, n: usize) -> Option<Vec<f32>> {
        let end = self.samples.len().min(SPAN * self.rate as usize);
        if n == 0 || end == 0 { return None; }
        let out: Vec<f32> = (0..n).map(|i| {
            let (a, b) = (i * end / n, ((i + 1) * end / n).max(i * end / n + 1).min(end));
            self.samples[a.min(end)..b].iter().map(|s| s.unsigned_abs()).max().unwrap_or(0) as f32 / i16::MAX as f32
        }).collect();
        let top = out.iter().cloned().fold(0., f32::max);
        (top > 0.001).then(|| out.into_iter().map(|v| v / top).collect())
    }
}

/// What a file says that is no sound this PC can read (the widget's rows and
/// Media's card offer the file itself then).
pub const CANNOT: &str = "This PC cannot play this file";
/// The longest that is played, in seconds: it is all in memory.
const LONGEST: u64 = 3600;
/// The shape is of the first ten minutes (the web's `SND_SPAN`).
const SPAN: usize = 600;

/// A sound file as samples. Not on the frame.
pub fn decode(b: Vec<u8>) -> Result<Pcm, String> {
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

// ─── A sound playing ───

/// What a sound tells whoever plays it.
#[derive(Clone, Debug, PartialEq)]
pub enum Heard { Length(f64), Paused, Ended, Failed(String) }

/// The bytes, read off the window's thread; `off` turns true when nobody wants them any more.
pub type Fetch = Box<dyn FnOnce(&AtomicBool) -> Result<Vec<u8>, String> + Send>;

/// How a sound is played: again and again, at most so long, muted (asked
/// each time it begins), and who hears of it.
pub struct Opts { pub looped: bool, pub most: f64, pub muted: Rc<dyn Fn() -> bool>, pub told: Rc<dyn Fn(Heard, &mut App)> }

pub struct Sound {
    me: Weak<Sound>,
    clock: BackgroundExecutor,
    o: Opts,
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
    /// A sound to play (`on`: as soon as it is here).
    pub fn new(o: Opts, on: bool, cx: &App) -> Rc<Sound> {
        Rc::new_cyclic(|me| Sound { me: me.clone(), clock: cx.background_executor().clone(), o, pcm: RefCell::default(), on: Cell::new(on), from: Cell::new(0.), since: Cell::new(None), speaker: RefCell::default(), next: RefCell::default(), check: RefCell::default(), off: Arc::default() })
    }
    pub fn len(&self) -> f64 { self.pcm.borrow().as_ref().map_or(0., |p| p.len().min(self.o.most)) }
    /// Its samples once they are here (its shape is drawn from them).
    pub fn pcm(&self) -> Option<Rc<Pcm>> { self.pcm.borrow().clone() }
    pub fn here_yet(&self) -> bool { self.pcm.borrow().is_some() }

    /// Fetch it, then play it if it is still to play.
    pub fn fetch(&self, read: Fetch, cx: &mut App) {
        let (me, off) = (self.me.clone(), self.off.clone());
        crundi_shell::run(cx, move || decode(read(&off)?), move |r, cx| {
            let Some(me) = me.upgrade().filter(|m| !m.off.load(Relaxed)) else { return };
            match r { Ok(p) => me.here(p, cx), Err(why) => me.fail(why, cx) }
        });
    }
    /// Its samples (a sound made here, or fetched).
    pub fn here(&self, p: Pcm, cx: &mut App) {
        *self.pcm.borrow_mut() = Some(Rc::new(p));
        let len = self.len();
        self.from.set(self.from.get().min(len));
        (self.o.told)(Heard::Length(len), cx);
        if self.on.get() { self.start(cx); }
    }
    fn fail(&self, why: String, cx: &mut App) {
        self.quit();
        (self.o.told)(Heard::Failed(why), cx);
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
            cx.update(|cx| if me.o.looped { me.start(cx) } else { me.ended(cx) });
        }));
    }
    /// Give the speaker what comes from here on, unless it is muted; one that
    /// begins again and again gets a minute of it at a time, so its joints
    /// are not heard. How long that takes.
    fn hear(&self, cx: &mut App) -> Option<f64> {
        let p = self.pcm.borrow().clone()?;
        let (from, len) = (self.from.get(), self.len());
        let rounds = if self.o.looped && len > 0. { (60. / len).ceil().max(1.) as usize } else { 1 };
        let takes = len * rounds as f64 - from;
        if (self.o.muted)() || takes <= 0. { self.speaker.take(); return Some(if self.o.looped && len <= 0. { 1. } else { takes }); }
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
        (self.o.told)(Heard::Ended, cx);
    }
    /// It stops where it is; closed, its speaker is silent at once.
    pub fn halt(&self) {
        self.from.set(self.at());
        self.since.set(None);
        self.on.set(false);
        self.next.take();
        self.speaker.take();
    }
    /// Another began: this one stops, and is told so.
    pub fn paused_by_another(&self, cx: &mut App) { if self.playing() { self.halt(); (self.o.told)(Heard::Paused, cx); } }
    /// Over, or it cannot play: nothing comes of it any more.
    pub fn quit(&self) { self.halt(); self.off.store(true, Relaxed); }
    /// Muted, or not: the time goes on either way.
    pub fn mute(&self, on: bool, cx: &mut App) {
        if on { self.speaker.take(); } else if self.since.get().is_some() { self.start(cx); }
    }
    pub fn playing(&self) -> bool { self.on.get() }
    pub fn is_over(&self) -> bool { self.off.load(Relaxed) }

    pub fn play(&self, cx: &mut App) {
        if self.off.load(Relaxed) || self.since.get().is_some() { return; }
        // From its end, it begins again.
        if self.here_yet() && !self.o.looped && self.at() >= self.len() { self.from.set(0.); }
        self.on.set(true);
        if self.here_yet() { self.start(cx); }
    }
    pub fn pause(&self) { self.halt(); }
    pub fn seek(&self, seconds: f64, cx: &mut App) {
        let on = self.since.take().is_some();
        self.from.set(seconds.max(0.).min(if self.here_yet() { self.len() } else { f64::MAX }));
        if on { self.start(cx); }
    }
    pub fn at(&self) -> f64 {
        let at = self.from.get() + self.since.get().map_or(0., |s| (self.clock.now() - s).as_secs_f64());
        let len = self.len();
        if !self.here_yet() { at } else if self.o.looped && len > 0. { at % len } else { at.min(len) }
    }
}

/// A shape to show before the real one is known: the same for the same
/// name, a walk with a track's quiet ends (the web's `standInWave`).
pub fn stand_in(seed: &str, n: usize) -> Vec<f32> {
    let mut st: u64 = seed.bytes().fold(0x9e37_79b9_7f4a_7c15u64, |h, b| (h ^ b as u64).wrapping_mul(0x0100_0000_01b3));
    let mut next = || { st = st.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407); (st >> 33) as f32 / (1u64 << 31) as f32 };
    let mut v = 0.5f32;
    (0..n).map(|i| {
        v = (v * 0.6 + next() * 0.4 + (next() - 0.5) * 0.25).clamp(0.15, 1.);
        v * (i as f32 / 6. + 0.35).min((n - 1 - i) as f32 / 6. + 0.35).min(1.)
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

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

    #[test]
    fn its_shape() {
        // Quiet, then loud: the bars rise; the loudest is 1.
        let mut s = vec![0.05f32; 8_000];
        s.extend(vec![0.5f32; 8_000]);
        let p = Pcm::of(8_000, &s).peaks(4).unwrap();
        assert_eq!(p.len(), 4);
        assert!(p[0] < 0.2 && p[3] > 0.99, "{p:?}");
        assert!(Pcm::of(8_000, &[0.; 800]).peaks(4).is_none(), "silence has no shape");
        let a = stand_in("song.mp3", 120);
        assert_eq!(a, stand_in("song.mp3", 120));
        assert_ne!(a, stand_in("other.mp3", 120));
        assert!(a.iter().all(|v| (0. ..=1.).contains(v)) && a[0] < a[60], "quiet at its start");
    }
}
