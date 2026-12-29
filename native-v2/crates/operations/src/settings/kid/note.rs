//! The note of kid mode while it runs, first on its page (the web's
//! crundi-kid.js `note`): how long, what is played, what it asks, and Pause,
//! Add 15 min and End. It draws by itself once a minute.

use super::{super::frame, sizes};
use crate::{services::kit as net, skills::kit::{self, arr, n, s}};
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::time::Duration;

pub struct Note {
    /// The button whose work is under way (one at a time: a second press of
    /// "Add 15 min" would be 30).
    going: Option<&'static str>,
    failed: SharedString,
    tick: Option<Task<()>>,
    _sub: Subscription,
}

fn minutes(k: &Value, now: f64) -> i64 { let since = n(k, "since"); if k["on"] == true && since > 0. { ((now - since) / 60_000.).floor().max(0.) as i64 } else { 0 } }

/// Where the kid screen runs (`screen`, capability `voice-kid-screen`): the
/// web's crundi-kid.js `where`, in its words.
fn where_(k: &Value) -> String {
    let sc = &k["screen"];
    let dev = s(sc, "device");
    let dev = dev.trim();
    match s(sc, "kind").as_str() {
        "pc" if !dev.is_empty() => format!("On the PC, {dev}"),
        "pc" => "On the PC".into(),
        "web" => "In a browser".into(),
        _ => String::new(),
    }
}

/// "On the PC, Studio PC · 12 min, +15 added · Letters · paused": where
/// first, as the web's `line` and the parent's card (F57).
pub(super) fn line(k: &Value, now: f64) -> String {
    let more = n(k, "extraMinutes");
    let time = format!("{} min{}", minutes(k, now), if more > 0. { format!(", +{} added", kit::num(more)) } else { String::new() });
    [where_(k), time, s(k, "playing"), if k["paused"] == true { "paused".into() } else { String::new() }].into_iter().filter(|t| !t.is_empty()).collect::<Vec<_>>().join(" \u{b7} ")
}

impl Note {
    pub fn new(cx: &mut Context<Self>) -> Self {
        let know = frame::know_ent(cx);
        Note { going: None, failed: "".into(), tick: None, _sub: cx.observe(&know, |p, _, cx| { p.tick = None; cx.notify(); }) }
    }
    pub fn state(&self, cx: &App) -> Value {
        let k = frame::know(cx, |k| k.kid.clone());
        if k["on"] != true { return Value::Null; }
        json!({ "line": line(&k, crate::skills::common::now_ms()), "asks": arr(&k, "asks").first().map(|a| s(a, "title")), "paused": k["paused"] == true, "failed": self.failed.to_string(), "going": self.going })
    }
    /// `pause`, `time`, `end`, `ask`.
    pub fn press(me: &Entity<Self>, name: &str, window: &mut Window, cx: &mut App) -> bool {
        let k = frame::know(cx, |k| k.kid.clone());
        if k["on"] != true { return false; }
        match name {
            "pause" => send(me, "pause", "/api/voice/kid/pause", json!({ "paused": k["paused"] != true }), cx),
            "time" => send(me, "time", "/api/voice/kid/time", json!({ "minutes": 15 }), cx),
            "end" => { let me = me.downgrade(); kit::ask("End kid mode on the kid screen now?", "", "End kid mode", true, move |_, cx| if let Some(me) = me.upgrade() { send(&me, "end", "/api/voice/kid/end", json!({}), cx) }, window, cx); }
            // Its questions are answered in the inbox.
            "ask" => crate::compat::show_tab(cx, "inbox"),
            _ => return false,
        }
        true
    }
}

fn send(me: &Entity<Note>, what: &'static str, path: &'static str, body: Value, cx: &mut App) {
    if me.read(cx).going.is_some() { return; }
    me.update(cx, |p, cx| { p.going = Some(what); p.failed = "".into(); cx.notify(); });
    let me = me.downgrade();
    net::go(cx, move |api| api.post(path, &body), move |r, cx| {
        let _ = me.update(cx, |p, cx| { p.going = None; if let Err(e) = net::meant(r) { p.failed = kit::why(&e).into(); } cx.notify(); });
    });
}

impl Render for Note {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-kid-note");
        let k = frame::know(cx, |k| k.kid.clone());
        let now = crate::skills::common::now_ms();
        if self.tick.is_none() {
            let wait = 60_050. - (now - n(&k, "since")).max(0.) % 60_000.;
            self.tick = Some(cx.spawn(async move |me, cx| {
                cx.background_executor().timer(Duration::from_millis(wait as u64)).await;
                let _ = me.update(cx, |p, cx| { p.tick = None; cx.notify(); });
            }));
        }
        let paused = k["paused"] == true;
        let button = |name: &'static str, label: &'static str, kind: w::Kind| {
            let id = ElementId::Name(format!("kid-{name}").into());
            if self.going == Some(name) { return w::busy(id, label, kind, w::Ctl::Small); }
            let me = cx.weak_entity();
            w::small_button(id, label, None, kind).on_click(move |_, window, cx| { let me = me.clone(); window.defer(cx, move |window, cx| if let Some(me) = me.upgrade() { Note::press(&me, name, window, cx); }); })
        };
        let ask = arr(&k, "asks").first().map(|a| {
            let me = cx.weak_entity();
            w::notice("kid-ask", w::Tone::Info, format!("Asking you: {}", s(a, "title"))).icon(Ico::MessageSquare).action("Open", None, move |window, cx| { let me = me.clone(); window.defer(cx, move |window, cx| if let Some(me) = me.upgrade() { Note::press(&me, "ask", window, cx); }); })
        });
        div().w_full().flex().flex_col().gap(T::S_2).p(T::S_3).border_1().border_color(T::line_2()).rounded(T::R_CARD).bg(T::bg2())
            .child(div().flex().items_center().gap(T::S_2).min_h(T::S_6)
                .child(div().flex_none().size(sizes::DOT).rounded_full().bg(if paused { T::t3() } else { T::warn() }))
                .child(div().flex_1().min_w_0().text_size(T::TX).line_height(relative(T::LH)).font_weight(FontWeight::MEDIUM).text_color(T::t1()).child("Kid mode is on")))
            .child(kit::words(line(&k, now)))
            .children(ask)
            .child(kit::acts().child(button("pause", if paused { "Resume" } else { "Pause" }, w::Kind::Default)).child(button("time", "Add 15 min", w::Kind::Default)).child(button("end", "End kid mode", w::Kind::Danger)))
            .when(!self.failed.is_empty(), |d| d.child(kit::words(self.failed.clone()).text_color(T::bad())))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn the_line_as_the_web() {
        let k = |v: Value| { let mut k = json!({ "on": true, "since": 60_000 }); k.as_object_mut().unwrap().extend(v.as_object().unwrap().clone()); k };
        assert_eq!(line(&k(json!({})), 60_000. * 13.9), "12 min");
        assert_eq!(line(&k(json!({ "extraMinutes": 15, "playing": "Letters", "paused": true })), 60_000. * 13.), "12 min, +15 added \u{b7} Letters \u{b7} paused");
        assert_eq!(line(&json!({ "on": true, "since": 90_000 }), 60_000.), "0 min");
        // F57: where first, in the web's words.
        assert_eq!(line(&k(json!({ "playing": "Count the boats", "screen": { "kind": "pc", "device": "Studio PC", "page": "pg1" } })), 60_000. * 19.), "On the PC, Studio PC \u{b7} 18 min \u{b7} Count the boats");
        assert_eq!(line(&k(json!({ "screen": { "kind": "pc", "device": " " } })), 60_000. * 2.), "On the PC \u{b7} 1 min");
        assert_eq!(line(&k(json!({ "screen": { "kind": "web" } })), 60_000. * 2.), "In a browser \u{b7} 1 min");
    }
}
