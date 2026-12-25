//! The player of a sound (docs/design-system.md, "Native widgets"; the web's
//! `B.audio`): its button, its title, the bar and the time, and under them
//! the line that says why it could not play. The host plays (`Host::play`);
//! here is what is shown of it. The place is asked four times a second, only
//! while it plays and its row is on the screen, and the row is drawn again
//! only when the bar or the time would look different.

use crate::download::elsewhere;
use crate::eval::{src, yes, Eval};
use crate::host::{Action, Do, Export, Play, Played, Player, Track};
use crate::leaf::Leaf;
use crate::look;
use crate::model::Model;
use crate::sizes::{BAR_MIN, BAR_W};
use crundi_core::nw_bind::Tone;
use crundi_core::nw_names::safe_name;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets::{self as w, Ctl, Kind};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;
use std::cell::Cell;
use std::rc::Rc;
use std::time::Duration;

#[derive(Clone, Debug, PartialEq)]
pub struct Audio { pub src: String, title: Option<SharedString>, looped: bool }

impl Audio {
    pub fn read(p: &Value, ev: &Eval) -> Audio { Audio { src: src(p.get("src"), ev), title: p.get("title").map(|t| ev.text(Some(t))), looped: yes(p, "loop") } }
    /// What it plays. None: nothing named, or an address it does not fetch
    /// (only https is), and its button is off.
    fn track(&self) -> Option<Track> {
        let s = self.src.trim();
        if s.starts_with("https://") { return Some(Track::Web(s.into())); }
        (!s.is_empty() && !elsewhere(s)).then(|| Track::File(s.into()))
    }
}

/// What the host says of a file it has but cannot read as a sound.
const CANNOT: &str = "This PC cannot play this file";
/// How often its place is asked.
const TOLD: Duration = Duration::from_millis(250);
/// The bar's steps, as the web's range has them.
const STEPS: f32 = 1000.;

/// What a player's row keeps.
#[derive(Default)]
pub struct Sound {
    it: Option<Rc<dyn Player>>,
    /// Which start this is: what an earlier one still says is not heard.
    seq: u64,
    on: bool,
    /// How long it is, in seconds, once known.
    len: Option<f64>,
    /// It played to its end: the next start is from the beginning.
    ended: bool,
    pub failed: Option<SharedString>,
    tick: Option<Task<()>>,
    /// The bar and the time as last drawn, and whether that came on the screen.
    drawn: Option<(i32, String)>,
    seen: Rc<Cell<bool>>,
}

impl Sound {
    fn at(&self) -> f64 { self.it.as_ref().map_or(0., |p| p.at()).max(0.) }
    fn share(&self) -> f32 { self.len.map_or(0., |l| (self.at() / l).clamp(0., 1.) as f32) }
    fn time(&self) -> String { match self.len { Some(l) => format!("{} / {}", clock(self.at().min(l)), clock(l)), None => clock(self.at()) } }
    /// What of it shows: the bar to the pixel, and the time.
    fn look(&self, room: f32) -> (i32, String) { ((self.share() * room).round() as i32, self.time()) }
}

/// "0:42", "61:05".
fn clock(s: f64) -> String { let s = if s.is_finite() { s.max(0.) as u64 } else { 0 }; format!("{}:{:02}", s / 60, s % 60) }

impl Leaf {
    /// The row, and its failure under it.
    pub(crate) fn draw_audio(&mut self, m: &Audio, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let room = self.room();
        let Some(s) = self.sound.as_mut() else { return div().into_any_element() };
        let look = s.look(room);
        let (on, share, len, failed) = (s.on, s.share(), s.len, s.failed.clone());
        let time = look.1.clone();
        s.drawn = Some(look);
        let (ic, tip) = if on { (IconName::Pause, "Pause") } else { (IconName::Play, "Play") };
        let play = w::disabled(w::icon_button("play", ic, tip), m.track().is_none()).flex_none().on_click(cx.listener(|me, _: &ClickEvent, _, cx| me.play_or_pause(cx)));
        let me = cx.weak_entity();
        let bar = w::range("bar", 0., STEPS, 1., (share * STEPS).round(), true, false, Some((&self.days, window)), move |v, _, cx| { me.update(cx, |me, cx| me.seek(v / STEPS, cx)).ok(); });
        let row = div().w_full().min_h(T::H_CTL).flex().items_center().gap(T::S_2)
            .child(play)
            .children(m.title.clone().filter(|t| !t.is_empty()).map(|t| look::body(t, T::t1()).min_w_0().truncate()))
            // As wide as a browser's range where nothing gives it a width.
            .child(div().relative().flex_1().min_w(BAR_MIN).h(T::H_PILL).child(div().w(BAR_W).h(px(0.))).child(div().absolute().inset_0().flex().when(len.is_none(), |d| d.cursor_default()).child(bar)))
            .child(look::mono(time, T::t3()).flex_none().whitespace_nowrap());
        let again = crate::button::face("retry", &"Retry".into(), Ico::from_name("refresh"), Kind::Default, Ctl::Small, false, false).on_click(cx.listener(|me, _: &ClickEvent, _, cx| me.start(cx)));
        let no = failed.as_deref().and_then(|t| Some(self.no_sound(0, t, &m.track()?, None, cx)?));
        let line = no.or_else(|| failed.map(|t| look::alert(Tone::Bad, format!("Could not play {}: {t}", m.title.clone().filter(|t| !t.is_empty()).unwrap_or("the sound".into())), Some(again.into_any_element())).w_full()));
        look::own(div().w_full().flex().flex_col().gap(T::S_1).child(row).children(line)).into_any_element()
    }

    /// The line of a file that this PC cannot play (`CANNOT`): asking again
    /// would not help, so it can be had as it is. None: it failed otherwise.
    pub(crate) fn no_sound(&self, i: usize, why: &str, track: &Track, name: Option<&str>, cx: &mut Context<Self>) -> Option<Div> {
        if why != CANNOT { return None; }
        let (Track::File(at) | Track::Web(at)) = track;
        let own = at.split(['?', '#']).next().unwrap_or_default().rsplit(['/', '\\']).next().unwrap_or_default();
        let name = name.unwrap_or(own).to_string();
        // What a `mic` field gave: the web's recordings are WebM.
        let text = if name.contains("recording.") { "This PC cannot play this recording" } else { CANNOT };
        let track = track.clone();
        let save = crate::button::face(("save", i), &"Download".into(), Ico::from_name("download"), Kind::Default, Ctl::Small, false, false).on_click(cx.listener(move |me, _: &ClickEvent, _, cx| {
            let host = me.host();
            let what = match &track { Track::File(f) => Do::Download { name: safe_name(&name), from: Export::File(f.clone()) }, Track::Web(url) => Do::Open { url: url.clone() } };
            let (told, name) = (host.clone(), name.clone());
            let done = Box::new(move |out: Result<Value, String>, cx: &mut App| if let Err(e) = out { cx.defer(move |cx| crate::actions::say(&told, &format!("Could not download {name}: {e}"), cx)) });
            cx.defer(move |cx| host.act(Action { what, press: true, done }, cx));
        }));
        Some(look::alert(Tone::Bad, text, Some(save.into_any_element())).w_full())
    }

    fn play_or_pause(&mut self, cx: &mut Context<Self>) {
        let Some(s) = self.sound.as_mut() else { return };
        if !s.on { return self.start(cx); }
        s.on = false;
        s.tick = None;
        if let Some(p) = s.it.clone() { cx.defer(move |cx| p.pause(cx)); }
        self.changed(cx);
    }

    /// Play it, from where it stands or from the beginning.
    fn start(&mut self, cx: &mut Context<Self>) {
        let Model::Audio(m) = &self.model else { return };
        let (track, looped, host) = (m.track(), m.looped, self.host());
        let (Some(track), Some(s)) = (track, self.sound.as_mut()) else { return };
        (s.on, s.failed) = (true, None);
        let again = std::mem::take(&mut s.ended);
        if let Some(p) = s.it.clone() {
            cx.defer(move |cx| { if again { p.seek(0., cx); } p.play(cx); });
        } else {
            s.seq += 1;
            let (mine, me) = (s.seq, cx.weak_entity());
            // What the host says may come while it is asked: heard once that is over.
            let told: Rc<dyn Fn(Played, &mut App)> = { let me = me.clone(); Rc::new(move |p, cx| { let me = me.clone(); cx.defer(move |cx| { me.update(cx, |me, cx| me.played(mine, p, cx)).ok(); }); }) };
            cx.defer(move |cx| {
                // Its file may be another by now, or its row gone.
                if !me.update(cx, |me, _| me.sound.as_ref().is_some_and(|s| s.seq == mine)).unwrap_or(false) { return; }
                let p = host.play(Play { track, looped, told }, cx);
                me.update(cx, |me, cx| if let Some(s) = me.sound.as_mut().filter(|s| s.seq == mine) {
                    // Stopped before it began.
                    if !s.on { let p = p.clone(); cx.defer(move |cx| p.pause(cx)); }
                    s.it = Some(p);
                    cx.notify();
                }).ok();
            });
        }
        self.changed(cx);
    }

    /// The host's news of the start `mine`.
    fn played(&mut self, mine: u64, p: Played, cx: &mut Context<Self>) {
        let Some(s) = self.sound.as_mut().filter(|s| s.seq == mine) else { return };
        match p {
            Played::Length(l) => s.len = Some(l).filter(|l| l.is_finite() && *l > 0.),
            Played::Paused => (s.on, s.tick) = (false, None),
            Played::Ended => (s.on, s.tick, s.ended) = (false, None, true),
            Played::Failed(why) => {
                s.stop();
                s.failed = Some(if why.is_empty() { "it could not be fetched".into() } else { why.into() });
            }
        }
        self.changed(cx);
    }

    /// The bar was moved to `share` of it. Its length unknown, it has no such place.
    fn seek(&mut self, share: f32, cx: &mut Context<Self>) {
        let Some(s) = self.sound.as_mut() else { return };
        let (Some(p), Some(len)) = (s.it.clone(), s.len) else { return };
        s.ended = false;
        let me = cx.weak_entity();
        cx.defer(move |cx| {
            p.seek(share as f64 * len, cx);
            me.update(cx, |me, cx| me.moved(cx)).ok();
        });
    }

    /// Its place is another: drawn if that shows. Whether it was.
    fn moved(&mut self, cx: &mut Context<Self>) -> bool {
        let room = self.room();
        let Some(s) = self.sound.as_mut() else { return false };
        let now = s.look(room);
        let Some(was) = &s.drawn else { return false };
        if *was == now { return false; }
        // Another figure more, and it is wider.
        if was.1.len() != now.1.len() { self.changed(cx) } else { cx.notify() }
        true
    }

    /// Another file: what played stops, and nothing is said of it any more.
    pub(crate) fn other_sound(&mut self) { if let Some(s) = self.sound.as_mut() { s.stop(); s.failed = None; } }

    /// It is on the screen, drawn just now: while it plays its place is asked.
    pub(crate) fn in_view(&mut self, cx: &mut Context<Self>) {
        let shown = self.seen;
        let Some(s) = self.sound.as_mut() else { return };
        s.seen.set(true);
        if !s.on || !shown || s.tick.is_some() { return; }
        s.tick = Some(cx.spawn(async move |me, cx| {
            // Whether the last change asked for a frame: one that did not
            // reach the screen since says the row is out of view.
            let mut asked = false;
            loop {
                cx.background_executor().timer(TOLD).await;
                let go = me.update(cx, |me, cx| {
                    let shown = me.seen;
                    let Some(s) = me.sound.as_mut() else { return false };
                    if !s.on || !shown || (asked && !s.seen.get()) { s.tick = None; return false; }
                    let seen = s.seen.clone();
                    asked = me.moved(cx);
                    if asked { seen.set(false); }
                    true
                });
                if !matches!(go, Ok(true)) { return; }
            }
        }));
    }
}

impl Sound {
    fn stop(&mut self) {
        // Let go, it is silent.
        (self.it, self.on, self.len, self.ended, self.tick) = (None, false, None, false, None);
        self.seq += 1;
    }
    #[cfg(test)]
    pub(crate) fn says(&self) -> (bool, String) { (self.on, self.time()) }
    #[cfg(test)]
    pub(crate) fn asks(&self) -> bool { self.tick.is_some() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn what_it_plays() {
        let of = |s: &str| Audio { src: s.into(), title: None, looped: false }.track();
        assert_eq!(of("./chime.mp3"), Some(Track::File("./chime.mp3".into())));
        assert_eq!(of("https://a.b/c.mp3"), Some(Track::Web("https://a.b/c.mp3".into())));
        for bad in ["", "http://a.b/c.mp3", "file:///etc/passwd", "//server/x.mp3", "\\\\server\\x.mp3", "data:audio/mp3;base64,AA"] { assert_eq!(of(bad), None, "{bad}"); }
    }

    #[test]
    fn the_time_as_words() {
        for (s, t) in [(0., "0:00"), (42.9, "0:42"), (61., "1:01"), (3665., "61:05"), (f64::NAN, "0:00"), (-3., "0:00")] { assert_eq!(clock(s), t); }
    }

    /// A file the host has but cannot play: no Retry, the file itself.
    #[gpui::test]
    fn one_that_cannot_be_played_is_offered(cx: &mut TestAppContext) {
        use crate::{repairs::{at, click, click_part}, tests::*};
        let _g = alone();
        init(cx);
        let host = widget(serde_json::json!({ "type": "audio", "src": "./talk.opus", "title": "Talk" }), serde_json::json!({}), serde_json::json!({}));
        let (native, cx) = mount(&host, 360., cx);
        host.fail_on("sound", CANNOT);
        click_part(&native, "0", 14., 16., cx);
        let b = at(&native, "0", cx);
        assert!(f32::from(b.size.height) >= 32. + 4. + 32., "the line is under it: {b:?}");
        click(f32::from(b.right()) - 30., f32::from(b.bottom()) - 20., cx);
        assert_eq!(host.asked.borrow().last(), Some(&Do::Download { name: "talk.opus".into(), from: Export::File("./talk.opus".into()) }));
        assert_eq!(host.played.borrow().len(), 1);
    }
}
