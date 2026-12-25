//! Voice input's audio (2.24, specs/voice-input.md §5 and §8): the
//! microphone (cpal, or a WAV file for tests: CRUNDI_TEST_MIC_WAV), its
//! audio sent to /api/voice/listen as 16 kHz Int16 LE frames with the
//! socket's messages coming back, and the speaker (rodio) for the tones and
//! Claude's streamed voice. Threads only: what they hear goes to the UI
//! thread through the callbacks.

use crate::voice::{self, Msg};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::thread;
use std::time::{Duration, Instant};
use tungstenite::{stream::MaybeTlsStream, Message};

/// What a listen session tells the app.
#[derive(Debug, Clone)]
pub enum Ev {
    Msg(Msg),
    /// The level of what the microphone hears now (0..1).
    Level(f32),
    /// The socket closed (not asked for, or after a Stop).
    Closed,
    /// The microphone could not be opened.
    NoMic,
}

/// What the app tells a listen session.
#[derive(Debug, Clone)]
pub enum Ctl {
    /// Let go: flush the last words, then close.
    Stop,
    Discard,
    Pause,
    Resume,
    Saying(String),
    Said,
}

/// A microphone already running, handed over (the wake worker's, at
/// "Hey Cru"; redesign-8-3.md 5.4): the sound it kept, then its blocks, at
/// `rate`. Its sender stops when this is dropped (the receiver gone).
pub struct Given { pub rate: u32, pub kept: Vec<f32>, pub rx: mpsc::Receiver<Vec<f32>> }

/// Where a listen session's sound comes from.
enum Source { None, Device, Given(Given) }

/// One recording: the microphone and its socket, until dropped.
pub struct Listen {
    tx: mpsc::Sender<Ctl>,
    stop: Arc<AtomicBool>,
}

impl Listen {
    /// `url` is worked out on the socket's thread (a fresh token may need
    /// the network); None: the socket "closed".
    pub fn start(url: impl FnOnce() -> Option<String> + Send + 'static, on: impl Fn(Ev) + Send + Sync + 'static) -> Listen {
        Listen::start_with(url, true, on, |_| {})
    }

    /// `start`, with or without the microphone (`mic`: Cru's keyboard mode
    /// holds the socket for what it carries, `?keyboard=1` in `url`), and
    /// Cru's own messages to `events` (voice::Event): one socket for all of
    /// them (redesign-8-3.md 3.1). A kind nobody knows is logged once.
    pub fn start_with(url: impl FnOnce() -> Option<String> + Send + 'static, mic: bool, on: impl Fn(Ev) + Send + Sync + 'static, events: impl Fn(voice::Event) + Send + 'static) -> Listen {
        Listen::begin(url, if mic { Source::Device } else { Source::None }, on, events)
    }

    /// `start_with`, the sound from a microphone already running (`given`):
    /// what it kept goes first, so words said right after the trigger are
    /// not lost, and no second capture of the device is opened.
    pub fn start_given(url: impl FnOnce() -> Option<String> + Send + 'static, given: Given, on: impl Fn(Ev) + Send + Sync + 'static, events: impl Fn(voice::Event) + Send + 'static) -> Listen {
        Listen::begin(url, Source::Given(given), on, events)
    }

    fn begin(url: impl FnOnce() -> Option<String> + Send + 'static, src: Source, on: impl Fn(Ev) + Send + Sync + 'static, events: impl Fn(voice::Event) + Send + 'static) -> Listen {
        let (tx, rx) = mpsc::channel::<Ctl>();
        let stop = Arc::new(AtomicBool::new(false));
        let (atx, arx) = mpsc::channel::<(u32, Vec<f32>)>();
        let on = Arc::new(on);
        match src {
            Source::None => {}
            Source::Device => { let (s1, on1) = (stop.clone(), on.clone()); thread::spawn(move || capture(atx, s1, move |e| on1(e))); }
            Source::Given(g) => { let s1 = stop.clone(); thread::spawn(move || relay(g, atx, s1)); }
        }
        let s2 = stop.clone();
        thread::spawn(move || match url() {
            Some(u) => socket(u, rx, arx, s2, move |e| on(e), events),
            None => { if !s2.load(Ordering::Relaxed) { on(Ev::Closed); } }
        });
        Listen { tx, stop }
    }
    pub fn send(&self, c: Ctl) { let _ = self.tx.send(c); }
}

impl Drop for Listen {
    fn drop(&mut self) { self.stop.store(true, Ordering::Relaxed); }
}

/// A handed-over microphone's sound into the session: what it kept (in
/// blocks of about 85 ms), then each block, until the session stops or the
/// microphone ends.
fn relay(g: Given, out: mpsc::Sender<(u32, Vec<f32>)>, stop: Arc<AtomicBool>) {
    let block = (g.rate as usize / 1000 * 85).max(1);
    for c in g.kept.chunks(block) { if out.send((g.rate, c.to_vec())).is_err() { return; } }
    while !stop.load(Ordering::Relaxed) {
        match g.rx.recv_timeout(Duration::from_millis(50)) {
            Ok(b) => { if out.send((g.rate, b)).is_err() { return; } }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(_) => return,
        }
    }
}

/// The microphone: blocks of mono samples at the device's rate.
fn capture(out: mpsc::Sender<(u32, Vec<f32>)>, stop: Arc<AtomicBool>, on: impl Fn(Ev)) {
    // The test hook: a WAV file, played in real time, then silence.
    if let Some(path) = std::env::var_os("CRUNDI_TEST_MIC_WAV") {
        let Some((rate, s)) = std::fs::read(&path).ok().and_then(|b| voice::wav(&b)) else { return on(Ev::NoMic) };
        let block = (rate as usize / 1000) * 85;
        let mut i = 0;
        while !stop.load(Ordering::Relaxed) {
            let chunk: Vec<f32> = if i < s.len() { s[i..(i + block).min(s.len())].to_vec() } else { vec![0.0; block] };
            i += block;
            if out.send((rate, chunk)).is_err() { return; }
            thread::sleep(Duration::from_millis(85));
        }
        return;
    }
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    let host = cpal::default_host();
    let Some(dev) = host.default_input_device() else { return on(Ev::NoMic) };
    let Ok(cfg) = dev.default_input_config() else { return on(Ev::NoMic) };
    let (rate, ch) = (cfg.sample_rate().0, cfg.channels() as usize);
    // Cleaned as Chromium cleans it for the web (capture.rs): what the server's voice check knows.
    let err = |e| eprintln!("[native] microphone: {e}");
    let stream = match cfg.sample_format() {
        cpal::SampleFormat::F32 => { let o = out.clone(); let mut c = crate::capture::Clean::new(rate); dev.build_input_stream(&cfg.into(), move |d: &[f32], _| { let b = c.push(&voice::mono(d, ch)); if !b.is_empty() { let _ = o.send((crate::capture::OUT_RATE, b)); } }, err, None) }
        cpal::SampleFormat::I16 => { let o = out.clone(); let mut c = crate::capture::Clean::new(rate); dev.build_input_stream(&cfg.into(), move |d: &[i16], _| { let f: Vec<f32> = d.iter().map(|x| *x as f32 / 32768.0).collect(); let b = c.push(&voice::mono(&f, ch)); if !b.is_empty() { let _ = o.send((crate::capture::OUT_RATE, b)); } }, err, None) }
        cpal::SampleFormat::U16 => { let o = out.clone(); let mut c = crate::capture::Clean::new(rate); dev.build_input_stream(&cfg.into(), move |d: &[u16], _| { let f: Vec<f32> = d.iter().map(|x| (*x as f32 - 32768.0) / 32768.0).collect(); let b = c.push(&voice::mono(&f, ch)); if !b.is_empty() { let _ = o.send((crate::capture::OUT_RATE, b)); } }, err, None) }
        _ => return on(Ev::NoMic),
    };
    let Ok(stream) = stream else { return on(Ev::NoMic) };
    if stream.play().is_err() { return on(Ev::NoMic); }
    while !stop.load(Ordering::Relaxed) { thread::sleep(Duration::from_millis(50)); }
    drop(stream);
}

/// The socket: frames out (kept while it opens), messages in.
fn socket(url: String, rx: mpsc::Receiver<Ctl>, audio: mpsc::Receiver<(u32, Vec<f32>)>, stop: Arc<AtomicBool>, on: impl Fn(Ev), events: impl Fn(voice::Event)) {
    let mut down: Option<(u32, voice::Down)> = None;
    let mut frame: Vec<u8> = Vec::new();
    let mut kept: Vec<Vec<u8>> = Vec::new();
    let mut paused = false;
    let mut last_level = Instant::now();
    // Turn what the microphone gave into frames (about 85 ms each).
    let mut take = |frames: &mut Vec<Vec<u8>>, on: &dyn Fn(Ev)| {
        while let Ok((rate, block)) = audio.try_recv() {
            if last_level.elapsed() >= Duration::from_millis(40) { on(Ev::Level(voice::level(&block))); last_level = Instant::now(); }
            let d = match &mut down { Some((r, d)) if *r == rate => d, _ => { down = Some((rate, voice::Down::new(rate))); &mut down.as_mut().unwrap().1 } };
            d.push(&block, &mut frame);
            while frame.len() >= 2730 { frames.push(frame.drain(..2730).collect()); }
        }
    };
    // Connecting: the audio is kept (up to 40 frames).
    let (tx_conn, rx_conn) = mpsc::channel();
    let u = url.clone();
    // Bounded (live.rs): a half-open origin never holds Cru at "Starting". Just over the 15 s
    // after which Cru's own timer gives a try up (the web's), so hers is the one that does.
    thread::spawn(move || { let _ = tx_conn.send(crate::live::connect_within(u.as_str(), Duration::from_secs(16))); });
    let mut ws = loop {
        if stop.load(Ordering::Relaxed) { return; }
        take(&mut kept, &on);
        if kept.len() > voice::BUFFER_FRAMES { kept.drain(..kept.len() - voice::BUFFER_FRAMES); }
        match rx_conn.recv_timeout(Duration::from_millis(20)) {
            Ok(Ok(ws)) => break ws,
            Ok(Err(e)) => { eprintln!("[native] voice: cannot connect: {e}"); if !stop.load(Ordering::Relaxed) { on(Ev::Closed); } return; }
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => return,
        }
    };
    match ws.get_mut() {
        MaybeTlsStream::Plain(s) => { let _ = s.set_read_timeout(Some(Duration::from_millis(20))); }
        MaybeTlsStream::Rustls(s) => { let _ = s.sock.set_read_timeout(Some(Duration::from_millis(20))); }
        _ => {}
    }
    for f in kept.drain(..) { let _ = ws.send(Message::binary(f)); }
    let mut out: Vec<Vec<u8>> = Vec::new();
    loop {
        if stop.load(Ordering::Relaxed) { let _ = ws.close(None); let _ = ws.flush(); return; }
        while let Ok(c) = rx.try_recv() {
            let text = match c {
                Ctl::Stop => r#"{"type":"stop"}"#.to_string(),
                Ctl::Discard => r#"{"type":"discard"}"#.to_string(),
                Ctl::Pause => { paused = true; r#"{"type":"pause"}"#.to_string() }
                Ctl::Resume => { paused = false; r#"{"type":"resume"}"#.to_string() }
                Ctl::Saying(t) => serde_json::json!({ "type": "saying", "text": t }).to_string(),
                Ctl::Said => r#"{"type":"said"}"#.to_string(),
            };
            let _ = ws.send(Message::text(text));
        }
        take(&mut out, &on);
        for f in out.drain(..) { if !paused { let _ = ws.send(Message::binary(f)); } }
        match ws.read() {
            Ok(Message::Text(t)) => {
                let m = voice::parse(t.as_str());
                if m != Msg::Other { on(Ev::Msg(m)); } else if let Some(e) = voice::parse_event(t.as_str()) { events(e); } else { unknown_once(&voice::kind_of(t.as_str())); }
            }
            Ok(Message::Close(f)) => { eprintln!("[native] voice: the server closed the socket: {f:?}"); if !stop.load(Ordering::Relaxed) { on(Ev::Closed); } return; }
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(e) => { eprintln!("[native] voice: the socket failed: {e}"); if !stop.load(Ordering::Relaxed) { on(Ev::Closed); } return; }
        }
    }
}

#[cfg(test)]
mod given_tests {
    use super::*;

    #[test]
    fn a_handed_microphone_gives_what_it_kept_first_then_its_blocks_and_ends_with_it() {
        let (tx, rx) = mpsc::channel();
        let (otx, orx) = mpsc::channel();
        tx.send(vec![9.0; 10]).unwrap();
        drop(tx);
        relay(Given { rate: 16_000, kept: vec![1.0; 16_000 * 3 / 2], rx }, otx, Arc::new(AtomicBool::new(false)));
        let got: Vec<(u32, Vec<f32>)> = orx.try_iter().collect();
        let kept: usize = got.iter().filter(|(_, b)| b[0] == 1.0).map(|(_, b)| b.len()).sum();
        assert_eq!(kept, 24_000, "the 1.5 s kept, all of it");
        assert!(got.iter().all(|(r, b)| *r == 16_000 && b.len() <= 1360));
        assert_eq!(got.last().map(|(_, b)| b[0]), Some(9.0), "then the running microphone's blocks");
    }
}

// ─── Who has the microphone ───

/// One microphone for the client (round 10, item 4): Cru, a chat's
/// recorder and a widget's mic field each take it here before they open it,
/// and give it back by letting go of their `Hold`. The newest takes it: the
/// one before is told at once (`tell`, with who took it) and stops keeping
/// what it hears, ending in a way that loses nothing without saying so:
/// Cru stops listening with a notice, a chat sends what was heard (a hold
/// as on its release, voice mode with the words in progress) and says why,
/// a widget keeps what it recorded and says why. The browser has no such
/// rule (its getUserMedia lets the web's Cru and a widget's mic record at
/// once); this is the simplest one in which nobody loses words untold.
/// While a chat or a widget has it the wake word waits, and it listens
/// again when it is given back (`on_change`).
pub mod mic {
    use std::sync::atomic::{AtomicU8, Ordering};
    use std::sync::{Arc, Mutex};

    /// Who has it.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Who { Cru, Chat, Widget }

    impl Who {
        /// As said in a sentence: "the microphone went to …".
        pub fn name(self) -> &'static str { match self { Who::Cru => "Cru", Who::Chat => "a chat", Who::Widget => "a widget" } }
        fn code(self) -> u8 { match self { Who::Cru => 1, Who::Chat => 2, Who::Widget => 3 } }
        fn of(n: u8) -> Option<Who> { match n { 1 => Some(Who::Cru), 2 => Some(Who::Chat), 3 => Some(Who::Widget), _ => None } }
    }

    type Tell = Box<dyn Fn(Who) + Send>;
    struct Now { id: u64, who: Who, lost: Arc<AtomicU8>, tell: Tell }
    struct State { next: u64, now: Option<Now>, hook: Option<Arc<dyn Fn() + Send + Sync>> }
    static STATE: Mutex<State> = Mutex::new(State { next: 1, now: None, hook: None });
    fn state() -> std::sync::MutexGuard<'static, State> { STATE.lock().unwrap_or_else(|p| p.into_inner()) }

    /// The microphone, while kept. Let go, it is given back (unless someone
    /// took it since).
    pub struct Hold { id: u64, who: Who, lost: Arc<AtomicU8> }

    impl Hold {
        /// Who took it from this one, if anyone did.
        pub fn lost(&self) -> Option<Who> { Who::of(self.lost.load(Ordering::Relaxed)) }
        pub fn who(&self) -> Who { self.who }
    }

    impl Drop for Hold {
        fn drop(&mut self) {
            let hook = {
                let mut s = state();
                if s.now.as_ref().is_none_or(|n| n.id != self.id) { return; }
                s.now = None;
                s.hook.clone()
            };
            if let Some(h) = hook { h(); }
        }
    }

    /// Take it for `who`. Whoever had it is told (`tell` of theirs, called
    /// here, on this thread: it should only pass the news on) and its
    /// `Hold::lost` says who took it.
    pub fn take(who: Who, tell: impl Fn(Who) + Send + 'static) -> Hold {
        let lost = Arc::new(AtomicU8::new(0));
        let (id, before, hook) = {
            let mut s = state();
            let id = s.next;
            s.next += 1;
            let before = s.now.replace(Now { id, who, lost: lost.clone(), tell: Box::new(tell) });
            (id, before, s.hook.clone())
        };
        if let Some(b) = before { b.lost.store(who.code(), Ordering::Relaxed); (b.tell)(who); }
        if let Some(h) = hook { h(); }
        Hold { id, who, lost }
    }

    /// Who has it now.
    pub fn holder() -> Option<Who> { state().now.as_ref().map(|n| n.who) }

    /// Called (on the thread that took or gave it back) each time it
    /// changes hands: the wake word looks again.
    pub fn on_change(f: impl Fn() + Send + Sync + 'static) { state().hook = Some(Arc::new(f)); }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::sync::atomic::AtomicUsize;

        #[test]
        fn the_newest_takes_it_the_one_before_is_told_and_letting_go_gives_it_back() {
            static CHANGES: AtomicUsize = AtomicUsize::new(0);
            on_change(|| { CHANGES.fetch_add(1, Ordering::Relaxed); });
            let told = Arc::new(Mutex::new(vec![]));
            let t1 = told.clone();
            let cru = take(Who::Cru, move |by| t1.lock().unwrap().push(("cru", by)));
            assert_eq!(holder(), Some(Who::Cru));
            assert_eq!(cru.lost(), None);
            let t2 = told.clone();
            let chat = take(Who::Chat, move |by| t2.lock().unwrap().push(("chat", by)));
            assert_eq!(holder(), Some(Who::Chat), "the newest has it");
            assert_eq!(cru.lost(), Some(Who::Chat), "Cru knows who took it");
            assert_eq!(*told.lock().unwrap(), vec![("cru", Who::Chat)], "and was told, once");
            drop(cru);
            assert_eq!(holder(), Some(Who::Chat), "the one it was taken from letting go gives nothing back");
            let widget = take(Who::Widget, |_| {});
            assert_eq!(chat.lost(), Some(Who::Widget));
            assert_eq!(told.lock().unwrap().last(), Some(&("chat", Who::Widget)));
            drop(chat);
            assert_eq!(holder(), Some(Who::Widget));
            drop(widget);
            assert_eq!(holder(), None, "given back");
            assert_eq!(CHANGES.load(Ordering::Relaxed), 4, "three takes and one giving back: the wake word looks each time");
            assert_eq!(Who::Chat.name(), "a chat");
        }
    }
}

/// A message kind the client does not know: logged the first time, then dropped.
fn unknown_once(kind: &str) {
    static SEEN: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());
    let mut s = SEEN.lock().unwrap();
    if s.iter().any(|k| k == kind) { return; }
    s.push(kind.to_string());
    eprintln!("[native] voice: a message of a kind this client does not know, dropped: {kind:?}");
}

// ─── The speaker ───

/// What the speaker does.
pub enum Out {
    /// A tone: the sent one (true) or the listen one.
    Tone(bool),
    /// A reply starts (its id); its samples follow; then it ends.
    Begin(u64, u32),
    Pcm(u64, Vec<i16>),
    End(u64),
    Pause,
    Resume,
    /// Stop the reply being said (and drop the rest).
    Stop,
    /// A sound is coming (Cru woken): the output opened now, not cold at the
    /// first tone (redesign-8-3.md 5.4 row 8); closed again if none comes.
    Warm,
}

/// The speaker's output while it plays: this PC's (rodio's stream and its
/// two sinks), opened on the first sound and closed once nothing has played
/// for `LINGER`, so an idle client holds no audio device (nothing runs
/// while idle; round 10, the Director's: a desktop suite's client kept an
/// ALSA stream open with nothing to play).
struct Opened { _stream: Option<rodio::OutputStream>, tones: rodio::Sink, reply: rodio::Sink }

/// How many speakers hold an output open now.
static OPEN: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
impl Drop for Opened { fn drop(&mut self) { OPEN.fetch_sub(1, Ordering::Relaxed); } }
/// The speakers that hold an output open (the driver's state and the tests').
pub fn speakers_open() -> usize { OPEN.load(Ordering::Relaxed) }

/// After the last sound, the output stays open this long (a tone then its
/// reply do not open it twice).
const LINGER: Duration = Duration::from_secs(2);

fn open_default() -> Option<Opened> {
    let (stream, h) = rodio::OutputStream::try_default().ok()?;
    let (tones, reply) = (rodio::Sink::try_new(&h).ok()?, rodio::Sink::try_new(&h).ok()?);
    OPEN.fetch_add(1, Ordering::Relaxed);
    Some(Opened { _stream: Some(stream), tones, reply })
}

/// The speaker's thread (rodio's output stays on it). `done(id)` is called
/// when a reply has been said (or could not be: no output device). The
/// output is open only around sounds; while nothing plays the thread
/// sleeps until it is told something.
pub fn speaker(done: impl Fn(u64) + Send + 'static) -> mpsc::Sender<Out> { speaker_on(open_default, done) }

fn speaker_on(open: impl Fn() -> Option<Opened> + Send + 'static, done: impl Fn(u64) + Send + 'static) -> mpsc::Sender<Out> {
    let (tx, rx) = mpsc::channel::<Out>();
    thread::spawn(move || {
        use rodio::Source;
        let mut out: Option<Opened> = None;
        let mut said_none = false;
        let ensure = |out: &mut Option<Opened>, said_none: &mut bool| {
            if out.is_none() { *out = open(); }
            if out.is_none() && !*said_none { *said_none = true; eprintln!("[native] voice: no audio output; tones and replies are not played"); }
        };
        // The reply being said: its id, rate, whether all its samples came; whether it is paused.
        let mut cur: Option<(u64, u32, bool)> = None;
        let mut paused = false;
        // Since when nothing has played (the output open).
        let mut quiet: Option<Instant> = None;
        loop {
            let sounding = out.as_ref().is_some_and(|o| !o.tones.empty() || (!paused && !o.reply.empty()));
            let got = if sounding {
                // Played out: looked at every 50 ms while it plays, and only then.
                quiet = None;
                rx.recv_timeout(Duration::from_millis(50))
            } else if out.is_some() && cur.is_none() {
                let left = LINGER.saturating_sub(quiet.get_or_insert_with(Instant::now).elapsed());
                if left.is_zero() { out = None; quiet = None; continue; }
                rx.recv_timeout(left)
            } else {
                // Closed, a reply waiting for its samples, or paused: until told.
                rx.recv().map_err(|_| mpsc::RecvTimeoutError::Disconnected)
            };
            match got {
                Ok(Out::Tone(sent)) => {
                    ensure(&mut out, &mut said_none);
                    if let Some(o) = &out { o.tones.append(rodio::buffer::SamplesBuffer::new(1, 24_000, voice::tone(sent, 24_000)).amplify(1.0)); }
                }
                Ok(Out::Begin(id, rate)) => {
                    ensure(&mut out, &mut said_none);
                    if let Some(o) = &out { o.reply.clear(); o.reply.play(); }
                    (cur, paused) = (Some((id, rate, false)), false);
                }
                Ok(Out::Pcm(id, samples)) => {
                    if let (Some((cid, rate, _)), Some(o)) = (cur, &out) {
                        if cid == id { o.reply.append(rodio::buffer::SamplesBuffer::new(1, rate, samples)); }
                    }
                }
                Ok(Out::End(id)) => { if let Some(c) = cur.as_mut() { if c.0 == id { c.2 = true; } } }
                Ok(Out::Warm) => ensure(&mut out, &mut said_none),
                Ok(Out::Pause) => { paused = true; if let Some(o) = &out { o.reply.pause(); } }
                Ok(Out::Resume) => { paused = false; if let Some(o) = &out { o.reply.play(); } }
                Ok(Out::Stop) => {
                    paused = false;
                    if let Some(o) = &out { o.reply.clear(); o.reply.play(); }
                    if let Some((id, _, _)) = cur.take() { done(id); }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(_) => return,
            }
            // A reply whose samples all came and have played: done.
            if let Some((id, _, true)) = cur {
                if !paused && out.as_ref().is_none_or(|o| o.reply.empty()) { cur = None; done(id); }
            }
        }
    });
    tx
}

#[cfg(test)]
mod speaker_tests {
    use super::*;

    /// An output that is no sound card: its sinks are played out (ten times
    /// faster than heard) by a thread that ends when they are dropped.
    fn idle_output() -> Option<Opened> {
        let (tones, a) = rodio::Sink::new_idle();
        let (reply, b) = rodio::Sink::new_idle();
        for q in [a, b] {
            thread::spawn(move || for (i, _) in q.enumerate() { if i % 441 == 0 { thread::sleep(Duration::from_millis(1)); } });
        }
        OPEN.fetch_add(1, Ordering::Relaxed);
        Some(Opened { _stream: None, tones, reply })
    }

    #[test]
    fn the_output_is_open_only_around_a_sound() {
        let (dtx, drx) = mpsc::channel();
        let sp = speaker_on(idle_output, move |id| { let _ = dtx.send(id); });
        thread::sleep(Duration::from_millis(200));
        assert_eq!(speakers_open(), 0, "made, nothing played: no output");
        sp.send(Out::Tone(true)).unwrap();
        sp.send(Out::Begin(7, 24_000)).unwrap();
        sp.send(Out::Pcm(7, vec![0; 24_000 / 4])).unwrap();
        sp.send(Out::End(7)).unwrap();
        assert_eq!(drx.recv_timeout(Duration::from_secs(5)), Ok(7), "the reply is said");
        assert_eq!(speakers_open(), 1, "open while it sounds, and a moment after");
        let t = Instant::now();
        while speakers_open() > 0 && t.elapsed() < Duration::from_secs(6) { thread::sleep(Duration::from_millis(50)); }
        assert_eq!(speakers_open(), 0, "closed after the last sound");
        assert!(t.elapsed() >= LINGER - Duration::from_millis(300), "not before {LINGER:?}");
        // Warmed at a trigger, it is open before the first tone, and closes if none comes.
        sp.send(Out::Warm).unwrap();
        thread::sleep(Duration::from_millis(100));
        assert_eq!(speakers_open(), 1, "warm");
        let t = Instant::now();
        while speakers_open() > 0 && t.elapsed() < Duration::from_secs(6) { thread::sleep(Duration::from_millis(50)); }
        assert_eq!(speakers_open(), 0, "nothing came: closed");
        // The next sound opens it again; a stop says the reply is done.
        sp.send(Out::Begin(8, 24_000)).unwrap();
        thread::sleep(Duration::from_millis(100));
        assert_eq!(speakers_open(), 1);
        sp.send(Out::Stop).unwrap();
        assert_eq!(drx.recv_timeout(Duration::from_secs(2)), Ok(8));
        drop(sp);
        thread::sleep(Duration::from_millis(200));
        assert_eq!(speakers_open(), 0, "the speaker gone, its output is closed");
    }
}

// ─── The device's own voice (no Deepgram voice, or over its limit) ───

/// What the device voice does.
pub enum Dev {
    /// Say a reply (its id) at a speed (1 = normal, the settings' speechRate).
    Say(u64, String, f32),
    Pause,
    Resume,
    Stop,
}

/// One engine: says a sentence, is it still saying it, stops it.
trait Engine {
    fn say(&mut self, text: &str, rate: f32) -> bool;
    fn busy(&mut self) -> bool;
    fn stop(&mut self);
}

/// Linux: speech-dispatcher's spd-say (en, a male voice), waiting for the
/// sentence to be said (-w).
#[cfg(not(any(windows, target_os = "macos")))]
struct Spd { child: Option<std::process::Child> }

#[cfg(not(any(windows, target_os = "macos")))]
impl Engine for Spd {
    fn say(&mut self, text: &str, rate: f32) -> bool {
        // speechRate 0.5..2 to spd-say's -100..100.
        let r = (((rate - 1.0) * 100.0).round() as i32).clamp(-100, 100);
        let c = std::process::Command::new("spd-say").args(["-w", "-l", "en", "-t", "male1", "-r", &r.to_string(), "--", text])
            .stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn();
        match c { Ok(ch) => { self.child = Some(ch); true } Err(_) => false }
    }
    fn busy(&mut self) -> bool { self.child.as_mut().is_some_and(|c| matches!(c.try_wait(), Ok(None))) }
    fn stop(&mut self) {
        if let Some(mut c) = self.child.take() { let _ = c.kill(); let _ = c.wait(); }
        let _ = std::process::Command::new("spd-say").arg("-S").stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).status();
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
fn engine() -> Option<Box<dyn Engine>> {
    // Only where speech-dispatcher's command is there.
    let ok = std::env::var_os("PATH").is_some_and(|p| std::env::split_paths(&p).any(|d| d.join("spd-say").is_file()));
    ok.then(|| Box::new(Spd { child: None }) as Box<dyn Engine>)
}

/// Windows and macOS: the tts crate (SAPI / WinRT, AVSpeechSynthesizer),
/// an en-GB voice (a male one where there is one) at the given speed.
#[cfg(any(windows, target_os = "macos"))]
struct Os { tts: tts::Tts }

#[cfg(any(windows, target_os = "macos"))]
impl Engine for Os {
    fn say(&mut self, text: &str, rate: f32) -> bool {
        let (n, lo, hi) = (self.tts.normal_rate(), self.tts.min_rate(), self.tts.max_rate());
        let _ = self.tts.set_rate((n * rate).clamp(lo, hi));
        self.tts.speak(text, true).is_ok()
    }
    fn busy(&mut self) -> bool { self.tts.is_speaking().unwrap_or(false) }
    fn stop(&mut self) { let _ = self.tts.stop(); }
}

#[cfg(any(windows, target_os = "macos"))]
fn engine() -> Option<Box<dyn Engine>> {
    let mut t = tts::Tts::default().ok()?;
    if let Ok(voices) = t.voices() {
        let gb: Vec<_> = voices.iter().filter(|v| v.language().to_string().to_lowercase().starts_with("en-gb")).collect();
        let pick = gb.iter().find(|v| matches!(v.gender(), Some(tts::Gender::Male))).or(gb.first());
        if let Some(v) = pick { let _ = t.set_voice(v); }
    }
    Some(Box::new(Os { tts: t }))
}

/// The device voice's thread. `done(id, voiced)` when a reply is said (or
/// could not be: `voiced` false, the system has no voice).
pub fn device_voice(done: impl Fn(u64, bool) + Send + 'static) -> mpsc::Sender<Dev> {
    let (tx, rx) = mpsc::channel::<Dev>();
    thread::spawn(move || {
        let mut eng = engine();
        if eng.is_none() { eprintln!("[native] voice: this system has no voice to say replies with"); }
        // The reply: its id, sentences, the one being said, its deadline, the speed.
        let mut cur: Option<(u64, Vec<String>, usize, Instant, f32)> = None;
        let mut paused = false;
        loop {
            match rx.recv_timeout(Duration::from_millis(50)) {
                Ok(Dev::Say(id, text, rate)) => {
                    if let Some(e) = eng.as_mut() { e.stop(); }
                    if let Some((old, ..)) = cur.take() { done(old, true); }
                    paused = false;
                    let Some(e) = eng.as_mut() else { done(id, false); continue };
                    let s = voice::sentences(&text);
                    if s.is_empty() || !e.say(&s[0], rate) { done(id, false); continue; }
                    cur = Some((id, s, 0, Instant::now() + Duration::from_millis(voice::say_cap_ms(&text)), rate));
                }
                Ok(Dev::Pause) => { if cur.is_some() { paused = true; if let Some(e) = eng.as_mut() { e.stop(); } } }
                // Where it can't pause, it starts again from the sentence it was in.
                Ok(Dev::Resume) => {
                    if paused { paused = false; if let (Some((_, s, i, _, r)), Some(e)) = (cur.as_ref(), eng.as_mut()) { e.say(&s[*i], *r); } }
                }
                Ok(Dev::Stop) => { if let Some(e) = eng.as_mut() { e.stop(); } if let Some((id, ..)) = cur.take() { done(id, true); } paused = false; }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(_) => return,
            }
            if paused { continue; }
            let Some((id, s, i, deadline, rate)) = cur.as_mut() else { continue };
            let Some(e) = eng.as_mut() else { continue };
            if Instant::now() > *deadline { e.stop(); let id = *id; cur = None; done(id, true); continue; }
            if e.busy() { continue; }
            *i += 1;
            if *i < s.len() { let (t, r) = (s[*i].clone(), *rate); if !e.say(&t, r) { let id = *id; cur = None; done(id, true); } }
            else { let id = *id; cur = None; done(id, true); }
        }
    });
    tx
}
