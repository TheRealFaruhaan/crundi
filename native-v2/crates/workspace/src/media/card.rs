//! Media's sound card in the viewer: the web's `soundCard`
//! (app/vendor/crundi-widgets.js, its look chat-log.css `.cc-snd`, in the
//! viewer media.css `.md-v__aud`). A round play button, the name, the
//! waveform that fills as it plays and seeks where it is pressed or dragged,
//! the place and the length; Mute beside it while it plays.
//!
//! It plays through the client's one player (player.rs). The waveform is a
//! made-up shape, the same for the same name, until the file is here; then
//! its own. A file this PC cannot play (`CANNOT`: a WebM, an Opus) is not
//! the card's: the viewer shows its page instead (`cannot`).
//!
//! At rest nothing runs: while it plays it is drawn again only when a bar
//! turns played or the second shown changes, and not at all once paused.

use super::player::{self as pl, Heard, Opts, Sound};
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::{cell::Cell, rc::Rc, sync::atomic::{AtomicBool, Ordering::Relaxed}, time::Duration};

/// The web's numbers (crundi-widgets.js SND_*, chat-log.css `.cc-snd`).
const BARS: usize = 120;
const SLOT: f32 = 3.5;
const BAR: f32 = 0.62;
const STEP: f64 = 5.;
const MOST_W: Pixels = px(440.);
const PLAY_D: Pixels = px(44.);
const PLAY_IC: Pixels = px(18.);
const SPIN_D: Pixels = px(20.);
const WAVE_H: Pixels = px(34.);
/// The largest file fetched to be played (the server takes sounds up to 60 MB).
const LARGEST: u64 = 64 * 1024 * 1024;

/// What the button shows.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Look { Play, Busy, Pause }

pub struct SoundCard {
    key: SharedString,
    name: SharedString,
    /// Where its bytes are, on the server.
    path: String,
    sound: Option<Rc<Sound>>,
    /// Asked to play (it may still be coming).
    want: bool,
    len: Option<f64>,
    bars: Rc<Vec<f32>>,
    /// Could not be fetched: "Could not load · retry".
    failed: Option<SharedString>,
    /// This PC cannot play it: its page is shown instead.
    pub cannot: bool,
    muted: Rc<Cell<bool>>,
    /// Where a press or a drag on the waveform is, 0 to 1.
    scrub: Option<f32>,
    wave_at: Rc<Cell<Option<Bounds<Pixels>>>>,
    play_focus: FocusHandle,
    wave_focus: FocusHandle,
    tick: Option<Task<()>>,
    /// The played bars and the second last drawn.
    drawn: (usize, u64),
    /// Told when it turns out this PC cannot play it.
    on_cannot: Rc<dyn Fn(&mut App)>,
}

/// m:ss, and h:mm:ss from an hour (the web's `clockOf`).
pub fn clock(sec: f64) -> String {
    let s = if sec.is_finite() { sec.max(0.).floor() as u64 } else { 0 };
    if s >= 3600 { format!("{}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60) } else { format!("{}:{:02}", s / 60, s % 60) }
}

/// How many bars a waveform this wide draws, and how many of them are played at `p`.
fn bars_for(w: f32, p: f32) -> (usize, usize) {
    let n = ((w / SLOT).floor() as usize).max(8);
    (n, ((p.clamp(0., 1.) * n as f32 + 0.5).floor() as usize).min(n))
}

/// The loudest of the 120 each drawn bar stands for, so a narrow card keeps its peaks.
fn bar_of(bars: &[f32], i: usize, n: usize) -> f32 {
    let a = i * bars.len() / n;
    let b = ((i + 1) * bars.len() / n).max(a + 1);
    bars[a.min(bars.len())..b.min(bars.len())].iter().copied().fold(0., f32::max)
}

impl SoundCard {
    /// A card for the file at `path` on the server, playing at once (a press opened it).
    pub fn new(key: SharedString, name: SharedString, path: String, on_cannot: Rc<dyn Fn(&mut App)>, cx: &mut Context<Self>) -> Self {
        let bars = Rc::new(pl::stand_in(&name, BARS));
        let mut c = SoundCard { key, name, path, sound: None, want: false, len: None, bars, failed: None, cannot: false, muted: Rc::default(), scrub: None,
            wave_at: Rc::default(), play_focus: cx.focus_handle(), wave_focus: cx.focus_handle(), tick: None, drawn: (0, 0), on_cannot };
        c.play(cx);
        c
    }

    fn at(&self) -> f64 { self.sound.as_ref().map_or(0., |s| s.at()) }
    fn look(&self) -> Look {
        let here = self.sound.as_ref().is_some_and(|s| s.here_yet());
        if self.want && self.failed.is_none() && !here { Look::Busy } else if self.want { Look::Pause } else { Look::Play }
    }

    /// The sound, made and fetched the first time it is played (and after a failure).
    fn sound(&mut self, cx: &mut Context<Self>) -> Option<Rc<Sound>> {
        if let Some(s) = self.sound.clone().filter(|s| !s.is_over()) { return Some(s); }
        let api = crundi_shell::api(cx)?;
        let me = cx.weak_entity();
        let muted = self.muted.clone();
        let told: Rc<dyn Fn(Heard, &mut App)> = Rc::new(move |h, cx| { let _ = me.update(cx, |c, cx| c.heard(h, cx)); });
        let s = Sound::new(Opts { looped: false, most: f64::MAX, muted: Rc::new(move || muted.get()), told }, false, cx);
        let path = self.path.clone();
        s.fetch(Box::new(move |off: &AtomicBool| read(&api, &path, off)), cx);
        // From where it was before it failed.
        if let Some(was) = self.sound.as_ref().map(|s| s.at()).filter(|a| *a > 0.) { s.seek(was, cx); }
        self.sound = Some(s.clone());
        Some(s)
    }

    /// What the player tells.
    fn heard(&mut self, h: Heard, cx: &mut Context<Self>) {
        match h {
            Heard::Length(l) => {
                self.len = Some(l);
                if let Some(b) = self.sound.as_ref().and_then(|s| s.pcm()).and_then(|p| p.peaks(BARS)) { self.bars = Rc::new(b); }
            }
            Heard::Paused => self.want = false,
            // At its end it is back at the start, ready to play again.
            Heard::Ended => { self.want = false; if let Some(s) = &self.sound { s.seek(0., cx); } }
            Heard::Failed(why) if why == pl::CANNOT => { self.want = false; self.cannot = true; (self.on_cannot.clone())(cx); }
            Heard::Failed(why) => { self.want = false; self.failed = Some(if why == pl::NO_DEVICE { "No sound device was found".into() } else { "Could not load \u{b7} retry".into() }); }
        }
        self.ticks(cx);
        cx.notify();
    }

    pub fn play(&mut self, cx: &mut Context<Self>) {
        if self.cannot { return; }
        self.failed = None;
        let Some(s) = self.sound(cx) else { return };
        self.want = true;
        s.play(cx);
        self.ticks(cx);
        cx.notify();
    }
    pub fn pause(&mut self, cx: &mut Context<Self>) {
        self.want = false;
        if let Some(s) = &self.sound { s.pause(); }
        self.ticks(cx);
        cx.notify();
    }
    fn toggle(&mut self, cx: &mut Context<Self>) { if self.want { self.pause(cx) } else { self.play(cx) } }
    /// Stopped for good (the viewer passed it).
    pub fn stop(&mut self) { if let Some(s) = self.sound.take() { s.quit(); } self.tick = None; }

    fn seek(&mut self, sec: f64, cx: &mut Context<Self>) {
        if self.failed.is_some() || self.cannot { return; }
        let Some(s) = self.sound(cx) else { return };
        s.seek(sec.max(0.), cx);
        self.ticks(cx);
        cx.notify();
    }

    /// While it sounds: drawn again when a bar turns played or the second
    /// changes, whichever is first; nothing otherwise.
    fn ticks(&mut self, cx: &mut Context<Self>) {
        let sounding = self.want && self.sound.as_ref().is_some_and(|s| s.here_yet() && s.playing());
        if !sounding { self.tick = None; return; }
        let (at, len) = (self.at(), self.len.unwrap_or(0.));
        let w = self.wave_at.get().map_or(300., |b| f32::from(b.size.width));
        let (n, _) = bars_for(w, 0.);
        let next_bar = if len > 0. { let step = len / n as f64; ((at / step).floor() + 1.) * step - at } else { 1. };
        let next_sec = at.floor() + 1. - at;
        let wait = Duration::from_secs_f64(next_bar.min(next_sec).max(0.02) + 0.005);
        self.tick = Some(cx.spawn(async move |me: WeakEntity<Self>, cx: &mut AsyncApp| {
            cx.background_executor().timer(wait).await;
            let _ = me.update(cx, |c, cx| { c.ticks(cx); if c.shown_now() != c.drawn { cx.notify(); } });
        }));
    }

    /// The played bars and the second it would show now.
    fn shown_now(&self) -> (usize, u64) {
        let w = self.wave_at.get().map_or(300., |b| f32::from(b.size.width));
        let (_, played) = bars_for(w, self.part());
        (played, self.at().max(0.) as u64)
    }
    /// Where it is, 0 to 1.
    fn part(&self) -> f32 {
        if let Some(p) = self.scrub { return p; }
        match self.len { Some(l) if l > 0. => (self.at() / l) as f32, _ => 0. }
    }
    fn part_at(&self, x: Pixels) -> Option<f32> {
        let b = self.wave_at.get()?;
        Some(((x - b.left()) / b.size.width.max(px(1.))).clamp(0., 1.))
    }

    fn key(&mut self, e: &KeyDownEvent, cx: &mut Context<Self>) {
        let m = &e.keystroke.modifiers;
        if m.alt || m.control || m.platform { return; }
        let (d, t) = (self.len.unwrap_or(0.), self.at());
        let big = STEP.max(d / 10.);
        let to = match e.keystroke.key.as_str() {
            "right" | "up" => t + STEP,
            "left" | "down" => t - STEP,
            "pageup" => t + big,
            "pagedown" => t - big,
            "home" => 0.,
            "end" if d > 0. => d,
            "space" | "enter" => { cx.stop_propagation(); return self.toggle(cx); }
            _ => return,
        };
        cx.stop_propagation();
        // Just short of the end: at the end itself it would be back at the start. The keys only move it.
        self.seek(if d > 0. { to.min(d - 0.25) } else { to }, cx);
    }

    /// The driver's presses.
    pub fn act(&mut self, op: &str, sec: Option<f64>, cx: &mut Context<Self>) -> bool {
        match (op, sec) {
            ("play", _) => self.play(cx),
            ("pause", _) => self.pause(cx),
            ("mute", _) => self.mute(cx),
            ("seek", Some(s)) => self.seek(s, cx),
            _ => return false,
        }
        true
    }

    /// The driver's.
    pub fn props(&self) -> serde_json::Value {
        serde_json::json!({ "key": self.key, "look": format!("{:?}", self.look()).to_lowercase(), "at": clock(self.at()), "len": self.len.map(clock), "failed": self.failed.as_ref().map(|f| f.to_string()),
            "cannot": self.cannot, "muted": self.muted.get(), "real": self.len.is_some() })
    }
}

/// The whole file, read off the window's thread.
fn read(api: &crundi_core::api::Api, path: &str, off: &AtomicBool) -> Result<Vec<u8>, String> {
    let (mut all, mut large) = (vec![], false);
    let r = api.get_stream(path, &mut |b, of| {
        large = of > LARGEST || (all.len() + b.len()) as u64 > LARGEST;
        if large || off.load(Relaxed) { return false; }
        all.extend_from_slice(b);
        true
    });
    match r {
        _ if large => Err(format!("it is larger than {} MB", LARGEST / 1024 / 1024)),
        Ok((200, _)) => Ok(all),
        Ok((code, _)) => Err(format!("the server answered {code}")),
        Err(e) => Err(crundi_core::reach::reason(&e)),
    }
}

impl Render for SoundCard {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("sound-card");
        let look = self.look();
        let (at, len) = (self.at(), self.len);
        let shown_at = if let (Some(p), Some(l)) = (self.scrub, len) { p as f64 * l } else { at };
        self.drawn = self.shown_now();
        let part = self.part();
        let (bars, wave_at) = (self.bars.clone(), self.wave_at.clone());
        let off = self.failed.is_some();
        let on = shown_at > 0. || self.want;
        let label = if self.want { "Pause" } else { "Play" };

        let play = div().id("sound-play").track_focus(&self.play_focus).tab_index(0).role(Role::Button).aria_label(label).flex_none().size(PLAY_D).rounded_full()
            .flex().items_center().justify_center()
            .bg(if off { T::bg3() } else { T::t1() }).text_color(if off { T::t3() } else { T::bg0() })
            .when(!off, |d| d.cursor_pointer().on_click(cx.listener(|c, _, _, cx| c.toggle(cx))))
            .focus_visible(|s| s.border_2().border_color(T::accent()))
            .map(|d| match look {
                Look::Busy => d.child(w::spinner(SPIN_D).color(T::bg0())),
                Look::Pause => d.child(w::ico(Ico::Pause, PLAY_IC)),
                // The triangle's weight sits left of its box: nudged so it looks centred.
                Look::Play => d.child(div().ml(T::S_05).flex().child(w::ico(Ico::Play, PLAY_IC))),
            })
            .tooltip(w::tooltip(label));

        let wave = canvas(move |b, _, _| { wave_at.set(Some(b)); b }, move |_, b, window, _| {
            let (n, played) = bars_for(f32::from(b.size.width), part);
            let step = b.size.width / n as f32;
            let bw = px(SLOT * BAR);
            for i in 0..n {
                let v = bar_of(&bars, i, n).min(1.);
                let bh = b.size.height * (0.12 + 0.88 * v);
                let x = b.left() + step * i as f32 + (step - bw) / 2.;
                let y = b.top() + (b.size.height - bh) / 2.;
                window.paint_quad(fill(Bounds::new(point(x, y), size(bw, bh)), if i < played { T::t2() } else { T::line_2() }).corner_radii(bw / 2.));
            }
        }).size_full();
        let aria = format!("{}{}", clock(shown_at), len.map(|l| format!(" of {}", clock(l))).unwrap_or_default());
        let wave = div().id("sound-wave").track_focus(&self.wave_focus).tab_index(0).role(Role::Slider).aria_label(SharedString::from(format!("Position, {aria}"))).h(WAVE_H).w_full().cursor_pointer()
            .focus_visible(|s| s.border_2().border_color(T::accent()))
            .child(wave)
            .on_key_down(cx.listener(|c, e, _, cx| c.key(e, cx)))
            .when(!off, |d| d
                .on_mouse_down(MouseButton::Left, cx.listener(|c, e: &MouseDownEvent, _, cx| { c.scrub = c.part_at(e.position.x); cx.notify(); }))
                .on_mouse_move(cx.listener(|c, e: &MouseMoveEvent, _, cx| { if c.scrub.is_some() && e.pressed_button == Some(MouseButton::Left) { c.scrub = c.part_at(e.position.x); cx.notify(); } }))
                .on_mouse_up(MouseButton::Left, cx.listener(|c, e: &MouseUpEvent, _, cx| c.let_go(e.position, cx)))
                .on_mouse_up_out(MouseButton::Left, cx.listener(|c, e: &MouseUpEvent, _, cx| c.let_go(e.position, cx))));

        let foot = div().flex().items_center().justify_between().gap(T::S_2).font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3())
            .child(div().when(on, |d| d.text_color(T::t2())).child(clock(shown_at)))
            .child(match &self.failed {
                Some(why) => div().id("sound-retry").font_family(crundi_theme::ui_font().family).text_color(T::bad()).cursor_pointer().role(Role::Button).child(why.clone())
                    .tooltip(w::tooltip("Try again")).on_click(cx.listener(|c, _, window, cx| { c.play(cx); c.play_focus.focus(window, cx); })).into_any_element(),
                None => div().child(len.map(clock).unwrap_or_else(|| "--:--".into())).into_any_element(),
            });

        let muted = self.muted.get();
        // Download has the viewer's bar; its room is kept so nothing moves (`visibility: hidden`).
        let side = div().flex_none().self_stretch().flex().flex_col().justify_between()
            .child(div().invisible().child(w::ico_button("sound-download", Ico::Download, "Download")))
            .when(self.want || muted, |d| d.child(w::ico_button("sound-mute", if muted { Ico::VolumeX } else { Ico::Volume2 }, if muted { "Unmute" } else { "Mute" })
                .on_click(cx.listener(|c, _, _, cx| c.mute(cx)))));

        div().id(ElementId::Name(format!("sound-card-{}", self.key).into())).flex().items_center().gap(T::S_3).w_full().max_w(MOST_W)
            .pt(T::S_2 - px(1.)).pb(T::S_2 - px(1.)).pl(T::S_3 - px(1.)).pr(T::S_1 - px(1.))
            .border_1().border_color(T::line()).rounded(T::R_CARD).bg(T::bg2()).font(crundi_theme::ui_font())
            .child(play)
            .child(div().flex_1().min_w_0().flex().flex_col().gap(T::S_1)
                .child(div().relative().truncate().text_size(T::TX).font_weight(T::W_500).line_height(relative(T::LH)).text_color(T::t1()).child(w::find::mark(self.name.clone())).child(self.name.clone()))
                .child(wave)
                .child(foot))
            .child(side)
    }
}

impl SoundCard {
    fn let_go(&mut self, x: Point<Pixels>, cx: &mut Context<Self>) {
        if self.scrub.take().is_none() { return; }
        let Some(p) = self.part_at(x.x) else { return };
        // A press seeks there and a drag where it is let go, and either starts it.
        let to = self.len.map(|l| p as f64 * l);
        if let Some(t) = to { self.seek(t, cx); }
        self.play(cx);
    }
    fn mute(&mut self, cx: &mut Context<Self>) {
        let on = !self.muted.get();
        self.muted.set(on);
        if let Some(s) = &self.sound { s.mute(on, cx); }
        cx.notify();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn its_words_and_bars() {
        assert_eq!((clock(0.), clock(59.9), clock(61.), clock(3600.), clock(3725.), clock(f64::NAN)), ("0:00".into(), "0:59".into(), "1:01".into(), "1:00:00".into(), "1:02:05".into(), "0:00".into()));
        // 3.5 px a bar, at least 8; played as the web rounds.
        assert_eq!(bars_for(350., 0.), (100, 0));
        assert_eq!(bars_for(350., 0.5), (100, 50));
        assert_eq!(bars_for(350., 1.2), (100, 100));
        assert_eq!(bars_for(10., 0.5), (8, 4));
        let bars: Vec<f32> = (0..120).map(|i| i as f32 / 119.).collect();
        // Each drawn bar is the loudest it stands for.
        assert_eq!(bar_of(&bars, 59, 60), 1.);
        assert!((bar_of(&bars, 0, 60) - 1. / 119.).abs() < 1e-6);
    }
}
