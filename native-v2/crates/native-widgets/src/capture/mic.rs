//! `mic`: a voice memo (the web's `B.mic`). Record opens the microphone off
//! the frame; the recorder is in the button's place until Done, Cancel or
//! the longest it may be; what was recorded goes up as any file does, and
//! its row has a play button. The microphone is open from the press to the
//! end of the recording and never else: a widget that is hidden or goes
//! drops what it was recording.
//!
//! It takes the client's one microphone (crundi_core::voiceio::mic) from
//! the press and gives it back at the end: Cru or a chat's recorder taking
//! it then ends this recording as Done does, what was recorded kept, with a
//! line saying why; the wake word waits while it records.

use super::kept_of;
use crate::host::{Play, Played, Player, Track};
use crate::inputs::FieldM;
use crate::leaf::Leaf;
use crate::look;
use crundi_core::capture::{self, Recorder};
use crundi_core::nw_bind::Tone;
use crundi_core::voiceio::mic as one_mic;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets::{self as w, elapsed::now_ms, Ctl, Kind};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;
use std::collections::HashMap;
use std::rc::Rc;
use std::time::Duration;

/// The longest a recording may be, in seconds, and what it is with none said.
const MOST: f64 = 120.;
/// How often the level is looked at, only while it records (the web's).
const LOOK: Duration = Duration::from_millis(100);
/// What it is called: the recorder gives a WAV (16 kHz, mono).
const NAME: (&str, &str) = ("recording.wav", "audio/wav");

/// The microphone while it is open. Let go, it is closed.
struct Take(Option<Recorder>);
impl Take {
    /// Not on the frame: it can take a while.
    fn open() -> Result<Take, String> {
        // No test hears a real one.
        #[cfg(test)]
        if std::env::var_os("CRUNDI_TEST_MIC_WAV").is_none() { return Err("no microphone".into()); }
        Recorder::start().map(|r| Take(Some(r)))
    }
    fn level(&self) -> f32 { self.0.as_ref().map_or(0., Recorder::level) }
    fn seconds(&self) -> f64 { self.0.as_ref().map_or(0., Recorder::seconds) }
    /// Closed: the file, at most `most` seconds of it, and how many it has.
    /// None: it heard nothing at all. Not on the frame.
    fn end(mut self, most: f64) -> Option<(Vec<u8>, u64)> {
        let mut heard = self.0.take()?.stop();
        let rate = capture::OUT_RATE as f64;
        heard.truncate((most * rate) as usize);
        (!heard.is_empty()).then(|| (capture::wav16(&heard), (heard.len() as f64 / rate) as u64))
    }
}
impl Drop for Take {
    // It waits for the device to close: not here.
    fn drop(&mut self) { if let Some(r) = self.0.take() { std::thread::spawn(move || r.stop()); } }
}

#[derive(Default)]
enum Now {
    #[default]
    Still,
    Opening,
    /// Since when, and the level as it is drawn.
    On { take: Take, since: i64, level: f32 },
    /// Ended; its file is being made.
    Making,
    /// As it looks in the middle, with no microphone (the gallery).
    Held,
}

/// What the field keeps beside its files.
#[derive(Default)]
pub struct Mic {
    now: Now,
    /// Which press this is: what an earlier one still brings is let go.
    turn: u64,
    /// Why there is no recording: a refusal (a warning) or a failure.
    why: Option<SharedString>,
    /// The client's microphone, from the press to the end (None: given back).
    hold: Option<one_mic::Hold>,
    /// The recordings that were played, by their refs.
    clips: HashMap<String, Clip>,
}
/// A recording's sound.
#[derive(Default)]
struct Clip { it: Option<Rc<dyn Player>>, seq: u64, on: bool, ended: bool, failed: Option<SharedString> }

impl Mic {
    /// A recording is not a file yet, but will be.
    pub fn moves(&self) -> bool { matches!(self.now, Now::Making) }
    /// The recordings that are gone are silent.
    fn only(&mut self, refs: &[String]) { self.clips.retain(|r, _| refs.contains(r)); }
}

/// Why the microphone cannot be used, in the widget's words (the web's
/// `mediaRefusal`; on a PC it is the system that asks and not a browser).
fn refusal(e: &str) -> SharedString {
    let low = e.to_lowercase();
    let has = |all: &[&str]| all.iter().any(|w| low.contains(w));
    // 0x80070005: Windows' "access denied" of a microphone turned off in its settings.
    if has(&["denied", "permission", "not allowed", "80070005"]) { return "Microphone access is blocked. Allow it in the system's settings, then try again.".into(); }
    if has(&["no microphone", "no longer available"]) { return "No microphone was found.".into(); }
    format!("The microphone could not start: {}", match e { "The microphone did not start" => "it did not answer", "" => "it gave no reason", e => e }).into()
}

/// The microphone went to Cru or a chat: before it recorded, or with what it
/// recorded kept.
fn went(by: one_mic::Who, kept: bool) -> SharedString {
    if kept { format!("Recording stopped: the microphone went to {}. What was recorded is kept.", by.name()).into() }
    else { format!("Not recording: the microphone went to {}.", by.name()).into() }
}

/// The five bars at a level (0 to 1), as the chat's recorder has them; in
/// steps, so that a breath draws nothing.
fn step(level: f32) -> f32 { ((level * 2.2).clamp(0., 1.) * 6.).round() / 6. }
fn bars(step: f32) -> [f32; 5] { [0.55, 0.85, 1., 0.8, 0.6].map(|w: f32| (step * w).max(0.25)) }

fn most(m: &FieldM) -> f64 { crate::eval::n(&m.p, "maxSeconds").filter(|s| *s != 0.).unwrap_or(MOST).clamp(1., MOST) }

/// A recording's words after its name: "0:12 · 48 KB".
pub(super) fn length(seconds: Option<f64>, size: Option<f64>) -> Option<String> {
    let all: Vec<String> = seconds.filter(|s| s.is_finite()).map(|s| w::elapsed::clock(s as i64 * 1000)).into_iter().chain(size.map(super::bytes)).collect();
    (!all.is_empty()).then(|| all.join(" · "))
}

impl Leaf {
    fn mic(&mut self) -> Option<&mut Mic> { self.cap().map(|c| &mut c.mic) }

    /// Record, or the recorder in its place; why it could not; the files.
    pub(super) fn draw_mic(&mut self, m: &Rc<FieldM>, _: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let Some(f) = self.field.as_ref() else { return div().into_any_element() };
        let focus = f.focus.clone();
        let refs: Vec<String> = kept_of(&f.value).iter().map(|k| super::ref_of(k).to_string()).collect();
        let Some(mic) = self.mic() else { return div().into_any_element() };
        mic.only(&refs);
        let why = mic.why.clone();
        let control = match &mic.now {
            Now::On { since, level, .. } => {
                let (me, me2) = (cx.weak_entity(), cx.weak_entity());
                w::recorder("rec", *since).levels(bars(*level))
                    .cancel(move |_, cx| { me.update(cx, |me, cx| me.cancel(cx)).ok(); })
                    .done(move |_, cx| { me2.update(cx, |me, cx| me.record_done(cx)).ok(); }).into_any_element()
            }
            Now::Held => w::recorder("rec", 0).still(12_000).levels(bars(0.8)).into_any_element(),
            now => {
                let off = m.off || !matches!(now, Now::Still);
                crate::button::face("record", &"Record".into(), Ico::from_name("mic"), Kind::Default, Ctl::Normal, false, off).track_focus(&focus).on_click(cx.listener(|me, _: &ClickEvent, _, cx| me.record(cx))).into_any_element()
            }
        };
        let rec = matches!(mic.now, Now::On { .. } | Now::Held);
        let files = self.files(m.off, cx);
        div().id("mic").w_full().flex().flex_col().items_start().gap(T::S_2)
            .child(div().when(rec, |d| d.w_full()).child(control))
            .children(why.map(|t| look::alert(Tone::Warn, t, None).w_full())).children(files)
            .into_any_element()
    }

    /// Shown as it looks while it records, or once there was no microphone:
    /// none is asked (the gallery).
    pub(crate) fn hold_mic(&mut self, refused: bool, cx: &mut Context<Self>) {
        let Some(mic) = self.mic() else { return };
        if refused { mic.why = Some(refusal("No microphone found")); } else { mic.now = Now::Held; }
        self.changed(cx);
    }

    // ─── The recording ───

    fn record(&mut self, cx: &mut Context<Self>) {
        let Some(m) = self.meta().filter(|m| !m.off) else { return };
        if !self.mic().is_some_and(|mic| matches!(mic.now, Now::Still)) { return; }
        self.hush_clips(cx);
        let Some(mic) = self.mic() else { return };
        mic.turn += 1;
        (mic.now, mic.why) = (Now::Opening, None);
        // Polled where the level is (looked): nothing is told to it.
        mic.hold = Some(one_mic::take(one_mic::Who::Widget, |_| {}));
        let turn = mic.turn;
        self.changed(cx);
        cx.spawn(async move |me, cx| {
            // Not wanted any more once it is open: let go, it is closed.
            let got = cx.background_spawn(async { Take::open() }).await;
            let on = me.update(cx, |me, cx| {
                let seen = me.seen;
                let Some(mic) = me.mic().filter(|mic| mic.turn == turn) else { return false };
                let lost = mic.hold.as_ref().and_then(one_mic::Hold::lost);
                let on = match got {
                    Ok(_) if lost.is_some() => { (mic.now, mic.why) = (Now::Still, lost.map(|by| went(by, false))); false }
                    Ok(take) if seen => { mic.now = Now::On { take, since: now_ms(), level: 0. }; true }
                    Ok(_) => { mic.now = Now::Still; false }
                    Err(e) => { (mic.now, mic.why) = (Now::Still, Some(refusal(&e))); false }
                };
                if !on { mic.hold = None; }
                me.changed(cx);
                on
            });
            if !matches!(on, Ok(true)) { return; }
            loop {
                cx.background_executor().timer(LOOK).await;
                if !matches!(me.update(cx, |me, cx| me.looked(turn, most(&m), cx)), Ok(true)) { return; }
            }
        }).detach();
    }

    /// Its level now. Whether it goes on.
    fn looked(&mut self, turn: u64, most: f64, cx: &mut Context<Self>) -> bool {
        let seen = self.seen;
        let Some(mic) = self.mic().filter(|mic| mic.turn == turn) else { return false };
        let Now::On { take, since, level } = &mut mic.now else { return false };
        if !seen { self.cancel(cx); return false; }
        // Cru or a chat took the microphone: ended as Done ends it, and said.
        if let Some(by) = mic.hold.as_ref().and_then(one_mic::Hold::lost) {
            self.record_done(cx);
            if let Some(mic) = self.mic() { mic.why = Some(went(by, true)); }
            self.changed(cx);
            return false;
        }
        // By the clock too, a little later: a device may stop giving anything.
        if take.seconds() >= most || (now_ms() - *since) as f64 >= (most + 1.) * 1000. { self.record_done(cx); return false; }
        let now = step(take.level());
        if now != *level { *level = now; cx.notify(); }
        true
    }

    /// Nothing is kept of it.
    fn cancel(&mut self, cx: &mut Context<Self>) {
        let Some(mic) = self.mic().filter(|mic| matches!(mic.now, Now::On { .. })) else { return };
        mic.turn += 1;
        mic.now = Now::Still;
        mic.hold = None;
        self.changed(cx);
    }

    /// It is long enough: its file is made and sent.
    fn record_done(&mut self, cx: &mut Context<Self>) {
        let Some(m) = self.meta() else { return };
        let Some(mic) = self.mic() else { return };
        mic.hold = None;
        let Now::On { take, .. } = std::mem::replace(&mut mic.now, Now::Making) else { mic.now = Now::Still; return };
        mic.turn += 1;
        // What is wrong with the one before goes with this one.
        if let Some(f) = self.field.as_mut() { f.error = None; }
        self.changed(cx);
        cx.spawn(async move |me, cx| {
            let most = most(&m);
            let got = cx.background_spawn(async move { take.end(most) }).await;
            me.update(cx, |me, cx| {
                let Some(mic) = me.mic() else { return };
                mic.now = Now::Still;
                match got {
                    Some((wav, seconds)) => me.give_long(NAME.0.into(), NAME.1.into(), wav, Some(seconds), cx),
                    None => { mic.why = Some("The microphone could not start: it gave no sound".into()); me.changed(cx); me.all_there(cx); }
                }
            }).ok();
        }).detach();
    }

    // ─── Its sound ───

    /// A recording's play button, in the place of its icon.
    pub(super) fn clip_button(&self, i: usize, file: &Value, cx: &mut Context<Self>) -> AnyElement {
        let on = self.clip(file).is_some_and(|c| c.on);
        let (ic, tip) = if on { (IconName::Pause, "Pause") } else { (IconName::Play, "Play") };
        let of = file.clone();
        w::row_icon_button(("play", i), ic, tip).p_0().on_click(cx.listener(move |me, _: &ClickEvent, _, cx| me.clip_press(&of, cx))).into_any_element()
    }
    /// Why it could not play, with Retry.
    pub(super) fn clip_line(&self, i: usize, file: &Value, cx: &mut Context<Self>) -> Option<AnyElement> {
        let why = self.clip(file)?.failed.clone()?;
        let name = file.get("name").and_then(Value::as_str).filter(|n| !n.is_empty()).unwrap_or("the sound");
        if let Some(no) = self.no_sound(i, &why, &Track::File(super::ref_of(file).into()), Some(name), cx) { return Some(no.into_any_element()); }
        let of = file.clone();
        let again = crate::button::face(("again", i), &"Retry".into(), Ico::from_name("refresh"), Kind::Default, Ctl::Small, false, false).on_click(cx.listener(move |me, _: &ClickEvent, _, cx| me.clip_press(&of, cx)));
        Some(look::alert(Tone::Bad, format!("Could not play {name}: {why}"), Some(again.into_any_element())).w_full().into_any_element())
    }
    fn clip(&self, file: &Value) -> Option<&Clip> { self.field.as_ref()?.cap.as_ref()?.mic.clips.get(super::ref_of(file)) }

    fn clip_press(&mut self, file: &Value, cx: &mut Context<Self>) {
        let (r, host) = (super::ref_of(file).to_string(), self.host());
        let Some(mic) = self.mic() else { return };
        let c = mic.clips.entry(r.clone()).or_default();
        c.on = !c.on;
        c.failed = None;
        let on = c.on;
        if let Some(p) = c.it.clone() {
            let again = on && std::mem::take(&mut c.ended);
            cx.defer(move |cx| if on { if again { p.seek(0., cx); } p.play(cx) } else { p.pause(cx) });
        } else if on {
            c.seq += 1;
            let (mine, me) = (c.seq, cx.weak_entity());
            let its = move |me: &mut Leaf, r: &str| me.mic().is_some_and(|m| m.clips.get(r).is_some_and(|c| c.seq == mine));
            // What the host says may come while it is asked: heard once that is over.
            let told: Rc<dyn Fn(Played, &mut App)> = {
                let (me, r) = (me.clone(), r.clone());
                Rc::new(move |p, cx| { let (me, r) = (me.clone(), r.clone()); cx.defer(move |cx| { me.update(cx, |me, cx| if its(me, &r) { me.clip_told(&r, p, cx) }).ok(); }); })
            };
            cx.defer(move |cx| {
                // It may be taken away by now.
                if !me.update(cx, |me, _| its(me, &r)).unwrap_or(false) { return; }
                let p = host.play(Play { track: Track::File(r.clone()), looped: false, told }, cx);
                me.update(cx, |me, cx| if its(me, &r) && let Some(c) = me.mic().and_then(|m| m.clips.get_mut(&r)) {
                    // Stopped before it began.
                    if !c.on { let p = p.clone(); cx.defer(move |cx| p.pause(cx)); }
                    c.it = Some(p);
                }).ok();
            });
        }
        self.changed(cx);
    }

    /// The host's news of a recording that plays.
    fn clip_told(&mut self, r: &str, p: Played, cx: &mut Context<Self>) {
        let Some(c) = self.mic().and_then(|m| m.clips.get_mut(r)) else { return };
        match p {
            Played::Length(_) => return,
            Played::Paused => c.on = false,
            Played::Ended => (c.on, c.ended) = (false, true),
            Played::Failed(why) => {
                (c.it, c.on, c.ended) = (None, false, false);
                c.seq += 1;
                c.failed = Some(if why.is_empty() { "it could not be fetched".into() } else { why.into() });
            }
        }
        self.changed(cx);
    }

    /// Nothing of ours is in what is recorded.
    fn hush_clips(&mut self, cx: &mut Context<Self>) {
        let Some(mic) = self.mic() else { return };
        for c in mic.clips.values_mut().filter(|c| c.on) {
            c.on = false;
            if let Some(p) = c.it.clone() { cx.defer(move |cx| p.pause(cx)); }
        }
    }
}

/// What a test sees of it: whether it records, why not, and which of its
/// recordings plays.
#[cfg(test)]
impl Leaf {
    fn mic_says(&self) -> (&'static str, Option<String>, Option<String>) {
        let mic = &self.field.as_ref().unwrap().cap.as_ref().unwrap().mic;
        let now = match mic.now { Now::Still => "still", Now::Opening => "opening", Now::On { .. } | Now::Held => "on", Now::Making => "making" };
        (now, mic.why.as_ref().map(|w| w.to_string()), mic.clips.iter().find(|c| c.1.on).map(|c| c.0.clone()))
    }
    /// Seconds of the one that is on.
    fn mic_heard(&self) -> Option<f64> { match &self.field.as_ref().unwrap().cap.as_ref().unwrap().mic.now { Now::On { take, .. } => Some(take.seconds()), _ => None } }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::host::{Do, Export, Host as _};
    use crate::repairs::{at, click, click_part};
    use crate::runtime::Native;
    use crate::samples::Memory;
    use crate::tests::*;
    use core::prelude::v1::test;
    use serde_json::json;
    use std::time::Instant;

    /// The microphone is this file: no test hears a real one.
    struct File(std::path::PathBuf);
    impl File {
        fn new(name: &str, seconds: usize) -> File {
            let p = std::env::temp_dir().join(format!("crundi-nw-mic-{name}-{}.wav", std::process::id()));
            let tone: Vec<f32> = (0..48_000 * seconds).map(|i| (i as f32 * 0.03).sin() * 0.3).collect();
            std::fs::write(&p, capture::wav16(&tone)).unwrap();
            // Alone (`alone`), and nothing else here reads it.
            unsafe { std::env::set_var("CRUNDI_TEST_MIC_WAV", &p) };
            File(p)
        }
    }
    impl Drop for File { fn drop(&mut self) { unsafe { std::env::remove_var("CRUNDI_TEST_MIC_WAV") }; std::fs::remove_file(&self.0).ok(); } }

    fn one(most: u64) -> Rc<Memory> { widget(json!({ "type": "stack", "children": [{ "type": "mic", "id": "memo", "label": "Voice memo", "maxSeconds": most }, { "type": "text", "text": "other" }] }), json!({}), json!({})) }
    fn says(n: &Entity<Native>, cx: &mut VisualTestContext) -> (&'static str, Option<String>, Option<String>) { n.update(cx, |n, cx| n.leaf("1").unwrap().read(cx).mic_says()) }
    fn high(n: &Entity<Native>, cx: &mut VisualTestContext) -> f32 { f32::from(at(n, "1", cx).size.height) }
    /// Under the label: 18, 4, and the button of 32 or the recorder of 40.
    fn press_record(n: &Entity<Native>, cx: &mut VisualTestContext) { click_part(n, "1", 30., 18. + 4. + 16., cx); }
    fn press_done(n: &Entity<Native>, cx: &mut VisualTestContext) { let b = at(n, "1", cx); click(f32::from(b.right()) - 15., f32::from(b.top()) + 42., cx); }
    fn press_cancel(n: &Entity<Native>, cx: &mut VisualTestContext) { let b = at(n, "1", cx); click(f32::from(b.right()) - 80., f32::from(b.top()) + 42., cx); }
    /// The file goes by in its own time, not the test's: until that much was
    /// heard (a busy PC gives it slower), or it records no more.
    fn hear(ms: u64, n: &Entity<Native>, cx: &mut VisualTestContext) {
        let t = Instant::now();
        while t.elapsed() < Duration::from_secs(20) {
            std::thread::sleep(Duration::from_millis(20));
            wait(100, cx);
            if n.update(cx, |n, cx| n.leaf("1").unwrap().read(cx).mic_heard()).is_none_or(|s| s * 1000. >= ms as f64) { return; }
        }
        panic!("{ms} ms were not heard in 20 s");
    }

    #[gpui::test]
    fn it_records_plays_records_again_and_is_taken_away(cx: &mut TestAppContext) {
        let _g = alone();
        let _f = File::new("whole", 2);
        init(cx);
        let host = one(60);
        let (n, cx) = mount(&host, 360., cx);
        let none = high(&n, cx);
        assert_eq!(none, 18. + 4. + 32.);
        assert_eq!(drawn(cx, |cx| wait(3000, cx)), [], "it only waits");
        press_record(&n, cx);
        assert_eq!((says(&n, cx).0, high(&n, cx)), ("on", 18. + 4. + 40.));
        let parts = drawn(cx, |cx| hear(1300, &n, cx));
        assert!(parts.iter().all(|p| p.0 == "nw:mic"), "{parts:?}");
        press_done(&n, cx);
        assert_eq!(says(&n, cx).0, "still");
        assert_eq!(high(&n, cx), none + 8. + 2. + 24. + 4. + 4. + 2., "its row with the bar");
        wait(400, cx);
        let memo = host.stored("memo").unwrap();
        assert_eq!((&memo["name"], &memo["mime"], &memo["seconds"], &memo["ref"]), (&json!("recording.wav"), &json!("audio/wav"), &json!(1), &json!("files/1-recording.wav")));
        let (rate, heard) = crundi_core::voice::wav(&host.files.borrow()["files/1-recording.wav"].1).unwrap();
        assert!(rate == 16_000 && (16_000..32_000).contains(&heard.len()), "{rate} {}", heard.len());
        assert_eq!((memo["size"].as_u64().unwrap() as usize, high(&n, cx)), (44 + heard.len() * 2, none + 8. + 32.));
        // Its play button is where another file has its icon.
        let play = |cx: &mut VisualTestContext| click_part(&n, "1", 12., none + 8. + 16., cx);
        play(cx);
        assert_eq!((says(&n, cx).2.as_deref(), &host.played.borrow()[..]), (Some("files/1-recording.wav"), &[Track::File("files/1-recording.wav".into())][..]));
        assert_eq!(drawn(cx, |cx| wait(5000, cx)), [], "nothing of it moves while it plays");
        play(cx);
        assert_eq!(says(&n, cx).2, None);
        play(cx);
        wait(64_000, cx);
        assert_eq!((says(&n, cx).2, host.played.borrow().len()), (None, 1), "to its end, one sound");
        play(cx);
        assert!(says(&n, cx).2.is_some(), "and from the beginning");
        // Again: what plays is silent, the new one takes its place.
        press_record(&n, cx);
        assert_eq!((says(&n, cx).0, says(&n, cx).2), ("on", None));
        hear(150, &n, cx);
        press_done(&n, cx);
        wait(400, cx);
        assert_eq!((&host.stored("memo").unwrap()["ref"], &host.stored("memo").unwrap()["seconds"]), (&json!("files/2-recording.wav"), &json!(0)));
        let b = at(&n, "1", cx);
        click(f32::from(b.right()) - 12., f32::from(b.bottom()) - 16., cx);
        assert_eq!((host.stored("memo"), high(&n, cx)), (Some(Value::Null), none));
    }

    #[gpui::test]
    fn it_ends_by_itself_at_its_longest(cx: &mut TestAppContext) {
        let _g = alone();
        let _f = File::new("longest", 3);
        init(cx);
        let host = one(1);
        let (n, cx) = mount(&host, 360., cx);
        press_record(&n, cx);
        hear(1500, &n, cx);
        assert_eq!(says(&n, cx).0, "still");
        wait(400, cx);
        assert_eq!(host.stored("memo").unwrap()["seconds"], json!(1));
        let files = host.files.borrow();
        assert_eq!(crundi_core::voice::wav(&files["files/1-recording.wav"].1).unwrap().1.len(), 16_000, "no more than its second");
    }

    #[gpui::test]
    fn cru_taking_the_microphone_ends_it_as_done_with_what_it_recorded_kept(cx: &mut TestAppContext) {
        let _g = alone();
        let _f = File::new("taken", 2);
        init(cx);
        let host = one(60);
        let (n, cx) = mount(&host, 360., cx);
        press_record(&n, cx);
        assert_eq!((says(&n, cx).0, one_mic::holder()), ("on", Some(one_mic::Who::Widget)), "it has the client's microphone");
        hear(300, &n, cx);
        let cru = one_mic::take(one_mic::Who::Cru, |_| {});
        wait(300, cx);
        assert_eq!(says(&n, cx), ("still", Some("Recording stopped: the microphone went to Cru. What was recorded is kept.".into()), None));
        wait(400, cx);
        assert_eq!(host.stored("memo").unwrap()["ref"], json!("files/1-recording.wav"), "what it heard is a file");
        assert_eq!(one_mic::holder(), Some(one_mic::Who::Cru), "and Cru keeps it");
        drop(cru);
        // Pressed again, it takes it back: the line goes.
        press_record(&n, cx);
        assert_eq!((says(&n, cx).0, says(&n, cx).1, one_mic::holder()), ("on", None, Some(one_mic::Who::Widget)));
        press_cancel(&n, cx);
        assert_eq!(one_mic::holder(), None, "given back");
    }

    #[gpui::test]
    fn cancelled_hidden_or_gone_nothing_is_kept(cx: &mut TestAppContext) {
        let _g = alone();
        let _f = File::new("dropped", 1);
        init(cx);
        let host = one(60);
        let (n, cx) = mount(&host, 360., cx);
        press_record(&n, cx);
        hear(100, &n, cx);
        press_cancel(&n, cx);
        assert_eq!(says(&n, cx), ("still", None, None));
        press_record(&n, cx);
        assert_eq!(says(&n, cx).0, "on");
        n.update(cx, |n, cx| n.set_seen(false, cx));
        wait(100, cx);
        assert_eq!(says(&n, cx).0, "still", "hidden, it does not listen");
        n.update(cx, |n, cx| n.set_seen(true, cx));
        press_record(&n, cx);
        assert_eq!(says(&n, cx).0, "on");
        cx.update(|window, _| window.remove_window());
        drop(n);
        wait(1000, cx);
        assert!(host.files.borrow().is_empty() && host.stored("memo").is_none());
    }

    #[gpui::test]
    fn no_microphone_says_so_and_a_clip_that_fails_too(cx: &mut TestAppContext) {
        let _g = alone();
        init(cx);
        let host = one(60);
        let (n, cx) = mount(&host, 360., cx);
        press_record(&n, cx);
        assert_eq!(says(&n, cx), ("still", Some("No microphone was found.".into()), None));
        assert!(high(&n, cx) > 18. + 4. + 32. + 8. + 24., "the line is under Record");
        let _f = File::new("then", 1);
        press_record(&n, cx);
        assert_eq!(says(&n, cx), ("on", None, None), "another press tries again");
        hear(150, &n, cx);
        press_done(&n, cx);
        wait(400, cx);
        let row = high(&n, cx);
        host.fail_on("sound", "");
        click_part(&n, "1", 12., row - 16., cx);
        assert_eq!(says(&n, cx).2, None);
        assert!(high(&n, cx) > row + 24.);
        // Retry, at the end of the line.
        let b = at(&n, "1", cx);
        click(f32::from(b.right()) - 30., f32::from(b.bottom()) - 20., cx);
        assert_eq!((says(&n, cx).2.is_some(), high(&n, cx)), (true, row));
        // One this PC cannot play is offered as it is.
        cx.update(|_, cx| host.store_set("memo", json!({ "ref": "files/9-recording.webm", "name": "recording.webm", "mime": "audio/webm", "size": 9, "seconds": 1 }), Box::new(|_, _| {}), cx));
        cx.run_until_parked();
        host.fail_on("sound", "This PC cannot play this file");
        click_part(&n, "1", 12., row - 16., cx);
        let b = at(&n, "1", cx);
        click(f32::from(b.right()) - 30., f32::from(b.bottom()) - 20., cx);
        assert_eq!(host.asked.borrow().last(), Some(&Do::Download { name: "recording.webm".into(), from: Export::File("files/9-recording.webm".into()) }));
        assert_eq!(says(&n, cx).2, None);
    }

    #[test]
    fn the_words_of_a_refusal() {
        for (e, t) in [("No microphone found", "No microphone was found."), ("no microphone", "No microphone was found."), ("The requested device is no longer available. For example, it has been unplugged.", "No microphone was found."),
            ("A backend-specific error has occurred: Access is denied. (os error -2147024891)", "Microphone access is blocked. Allow it in the system's settings, then try again."), ("The microphone did not start", "The microphone could not start: it did not answer"), ("This microphone's format is not supported", "The microphone could not start: This microphone's format is not supported")] {
            assert_eq!(refusal(e).as_ref(), t, "{e}");
        }
        assert_eq!(length(Some(12.9), Some(49_152.)).as_deref(), Some("0:12 · 48 KB"));
    }
}
