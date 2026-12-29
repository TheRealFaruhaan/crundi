//! Kid mode's card on a grown-up's client (docs/build/redesign-8-3.md 7.2;
//! the web's crundi-kid.js `frames`): how long it is on, what is played, what
//! it asks, and Pause, Add 15 min and End, in the notices' place under the
//! tab bar (`crundi_shell::notices`); folded, a pill. Not on the child's own
//! device (its screen is cru_kid.rs), not for a collaborator, and not over
//! Settings' page of kid mode, which says the same.
//!
//! "12 min" is the only thing that moves: one timer, for the minute's end,
//! set by drawing the card where it is seen.

use crate::cru_kid;
use crundi_core::{api::{ApiError, ApiResult}, live::Event};
use crundi_shell::{notices, Area};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::time::Duration;

/// The dot (kid.css `.kid-dot`).
const DOT: Pixels = px(6.);
/// Its line keeps this much beside the buttons (shell.css `.shl-notices .kid-line`).
const LINE_MIN: Pixels = px(160.);
const NOTHING: &str = "That did not work";

struct Card {
    /// The server's kid mode while it is on, else Null.
    k: Value,
    /// This is the child's own device.
    here: bool,
    folded: bool,
    failed: SharedString,
    /// The button whose work is under way (one at a time: a second press of
    /// "Add 15 min" would be 30).
    going: Option<&'static str>,
    /// What was asked for: an answer that comes after something newer is dropped.
    turn: u64,
    /// The minute's end.
    tick: Option<Task<()>>,
    fold_keys: FocusHandle,
    pill_keys: FocusHandle,
}

struct CardHandle(Entity<Card>);
impl Global for CardHandle {}

/// The card in the notices' place, and what it hears (once, at the area's init).
pub fn register(cx: &mut App) {
    let e = cx.new(|cx| Card { k: Value::Null, here: false, folded: false, failed: "".into(), going: None, turn: 0, tick: None, fold_keys: cx.focus_handle(), pill_keys: cx.focus_handle() });
    cx.set_global(CardHandle(e.clone()));
    let c = e.clone();
    notices::provide(cx, "kid", 10, &e, move |cx| c.read(cx).shows(cx));
    crundi_shell::register(cx, Area::new("kid-card")
        .on_batch(|_, batch, cx| for ev in batch { match ev {
            Event::Connected(true) => load(cx),
            Event::Server(t, v) | Event::Ws(t, v) if t == "voice-kid" => put(v, cx),
            Event::Ws(t, v) if t == "kid-mode" && v["kid"].is_object() => put(&v["kid"], cx),
            _ => {}
        } })
        .on_signed_out(|_, cx| put(&Value::Null, cx))
        .test_ui(|_, name, args, window, cx| (name == "kid-card").then(|| json!({ "ok": press(args.first().map_or("", String::as_str), window, cx) })))
        .state(|_, window, cx| json!({ "kidCard": props(window, cx) })));
}

fn card(cx: &App) -> Option<Entity<Card>> { cx.try_global::<CardHandle>().map(|h| h.0.clone()) }

/// The child's own device: its screen is up, or this PC was given to it.
fn here() -> bool { cru_kid::on() || crundi_core::store::config_dir().join("kid-device").exists() }

/// At the sign-in, and on every reconnect.
fn load(cx: &mut App) {
    let Some(e) = card(cx) else { return };
    let turn = e.update(cx, |c, _| { c.turn += 1; c.turn });
    crundi_shell::call(cx, |api| api.get("/api/voice/kid"), move |r, cx| if let Ok(v) = r { if v["ok"] == true && e.read(cx).turn == turn { put(&v, cx) } });
}

/// Kid mode as the server says it now (all of it, each time).
fn put(v: &Value, cx: &mut App) {
    let Some(e) = card(cx) else { return };
    let k = if v["on"] == true { v.clone() } else { Value::Null };
    let came = e.update(cx, |c, cx| {
        c.turn += 1;
        let (was, was_here) = (std::mem::replace(&mut c.k, k), std::mem::replace(&mut c.here, here()));
        if c.k.is_null() { c.failed = "".into(); c.tick = None; }
        if was["since"] != c.k["since"] { c.tick = None; }
        if was != c.k || was_here != c.here { cx.notify(); }
        was.is_null() && !c.k.is_null() && !c.here
    });
    // Started on this very device (the tray, Settings): the news can be here
    // before the answer that makes it the child's. Looked at once more.
    if came { e.update(cx, |_, cx| cx.spawn(async move |me, cx| {
        cx.background_executor().timer(Duration::from_secs(2)).await;
        let _ = me.update(cx, |c: &mut Card, cx| if here() && !c.here { c.here = true; cx.notify(); });
    }).detach()); }
}

// ─── Its words ───

fn n(v: &Value, k: &str) -> f64 { v[k].as_f64().unwrap_or(0.) }
fn s<'a>(v: &'a Value, k: &str) -> &'a str { v[k].as_str().unwrap_or("") }

fn minutes(k: &Value, now: i64) -> i64 { let since = n(k, "since") as i64; if since > 0 { ((now - since) / 60_000).max(0) } else { 0 } }

/// Where the kid screen is (next-2.md D, `screen.kind`): "On the PC" (with
/// its name when the server knows it), "In a browser", or nothing (not
/// known: an older server, or one started by an older client).
fn where_(k: &Value) -> String {
    let sc = &k["screen"];
    match s(sc, "kind") {
        "pc" if !s(sc, "device").is_empty() => format!("On the PC, {}", s(sc, "device")),
        "pc" => "On the PC".into(),
        "web" => "In a browser".into(),
        _ => String::new(),
    }
}

/// "On the PC, Den · 12 min, +15 added · Letters · paused": where first, as the web's and Android's (F19).
fn line(k: &Value, now: i64) -> String {
    let more = n(k, "extraMinutes");
    let time = format!("{} min{}", minutes(k, now), if more > 0. { format!(", +{more} added") } else { String::new() });
    let at = where_(k);
    [at.as_str(), time.as_str(), s(k, "playing"), if k["paused"] == true { "paused" } else { "" }].into_iter().filter(|t| !t.is_empty()).collect::<Vec<_>>().join(" \u{b7} ")
}

/// How long until "12 min" is "13 min" (a moment past it).
fn next_minute(k: &Value, now: i64) -> Duration { Duration::from_millis((60_050 - (now - n(k, "since") as i64).rem_euclid(60_000)) as u64) }

/// The first of what the child's screen asks a grown-up.
fn ask(k: &Value) -> Option<String> { k["asks"].as_array().and_then(|a| a.first()).map(|a| format!("Asking you: {}", s(a, "title"))) }

/// Why it did not work, as the server says it (`{ok: false, error}` too).
fn refused(r: ApiResult) -> Option<String> {
    let said = |t: &str| if t.is_empty() { NOTHING.to_string() } else { t.to_string() };
    match r {
        Ok(v) if v["ok"] == false => Some(said(s(&v, "error"))),
        Ok(_) => None,
        Err(ApiError::Status(_, m)) => Some(said(&m)),
        Err(e) => Some(e.to_string()),
    }
}

impl Card {
    fn shows(&self, cx: &App) -> bool { !self.k.is_null() && !self.here && !crundi_shell::collaborator(cx) && notices::page(cx) != "kid" }

    fn fold(&mut self, on: bool, window: &mut Window, cx: &mut Context<Self>) {
        if self.folded == on { return; }
        self.folded = on;
        // (The keys stay at the control that brings it back.)
        let keys = if on { &self.pill_keys } else { &self.fold_keys };
        keys.focus(window, cx);
        cx.notify();
    }
}

/// `pause`, `time`, `end`, `ask`, `fold`, `show`: the card's own buttons, and the driver's.
fn press(name: &str, window: &mut Window, cx: &mut App) -> bool {
    let Some(e) = card(cx) else { return false };
    let c = e.read(cx);
    if !notices::shown(cx).contains(&"kid") || c.folded != (name == "show") { return false; }
    match name {
        "fold" | "show" => { let on = name == "fold"; e.update(cx, |c, cx| c.fold(on, window, cx)); }
        "pause" => { let paused = c.k["paused"] != true; send(&e, "pause", "/api/voice/kid/pause", json!({ "paused": paused }), cx); }
        "time" => send(&e, "time", "/api/voice/kid/time", json!({ "minutes": 15 }), cx),
        "end" => {
            let f = w::Form { title: "End kid mode on the kid screen now?".into(), ok: "End kid mode".into(), danger: true, ..Default::default() };
            w::form(window, cx, f, |_, reply, window, cx| reply.done(window, cx), move |on, _, cx| if on { send(&e, "end", "/api/voice/kid/end", json!({}), cx) });
        }
        // What waits for the owner's word, where it is answered.
        "ask" if ask(&c.k).is_some() => if crundi_operations::extras::props(window, cx)["appr"]["open"] != true { crundi_operations::extras::test_ui("extras-appr-toggle", &[], window, cx); },
        _ => return false,
    }
    true
}

fn send(e: &Entity<Card>, what: &'static str, path: &'static str, body: Value, cx: &mut App) {
    if e.read(cx).going.is_some() || e.read(cx).k.is_null() { return; }
    let Some(api) = crundi_shell::api(cx) else { return };
    e.update(cx, |c, cx| { c.going = Some(what); c.failed = "".into(); cx.notify(); });
    let e = e.clone();
    // (Its own words, not `call`'s: a refusal stands on the card.)
    crundi_shell::run(cx, move || api.post(path, &body), move |r, cx| e.update(cx, |c, cx| {
        c.going = None;
        if let Some(why) = refused(r).filter(|_| !c.k.is_null()) { c.failed = why.into(); }
        cx.notify();
    }));
}

fn props(window: &mut Window, cx: &mut App) -> Value {
    let Some(e) = card(cx) else { return Value::Null };
    let c = e.read(cx);
    if !notices::shown(cx).contains(&"kid") { return Value::Null; }
    let now = w::elapsed::now_ms();
    json!({
        "folded": c.folded, "line": line(&c.k, now), "pill": pill_words(&c.k, now), "ask": ask(&c.k), "paused": c.k["paused"] == true,
        "failed": c.failed.to_string(), "going": c.going, "ticking": c.tick.is_some(),
        "focus": if c.pill_keys.is_focused(window) { "pill" } else if c.fold_keys.is_focused(window) { "fold" } else { "" },
    })
}

fn pill_words(k: &Value, now: i64) -> String { format!("Kid mode \u{b7} {} min", minutes(k, now)) }

// ─── How it looks ───

impl Render for Card {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        if self.k.is_null() { return div().into_any_element(); }
        crundi_core::driver::rendered("kid-card");
        let (now, paused, me) = (w::elapsed::now_ms(), self.k["paused"] == true, cx.weak_entity());
        // Seen (not only drawn): the minute's end is waited for.
        let seen = canvas(|_, _, _| {}, move |b, _, window, cx| {
            if b.intersect(&window.visible_mask()).is_empty() { return; }
            let _ = me.update(cx, |c, cx| if c.tick.is_none() && n(&c.k, "since") > 0. {
                let wait = next_minute(&c.k, w::elapsed::now_ms());
                c.tick = Some(cx.spawn(async move |me, cx| {
                    cx.background_executor().timer(wait).await;
                    let _ = me.update(cx, |c: &mut Card, cx| { c.tick = None; cx.notify(); });
                }));
            });
        }).absolute().inset_0();
        let dot = || div().flex_none().size(DOT).rounded_full().bg(if paused { T::t3() } else { T::warn() });
        let go = |name: &'static str| move |_: &ClickEvent, window: &mut Window, cx: &mut App| window.defer(cx, move |window, cx| { press(name, window, cx); });
        // (Its figures all as wide: "12 min" does not move the words beside it.)
        let place = div().font_features(FontFeatures(std::sync::Arc::new(vec![("tnum".into(), 1)]))).relative().w_full().max_w(notices::max_w(cx)).mx_auto().flex().justify_center().child(seen);

        if self.folded {
            return place.child(div().id("kid-pill").track_focus(&self.pill_keys).tab_index(0).role(Role::Button).aria_label("Show the kid mode card").aria_expanded(false)
                .flex().flex_none().items_center().gap(T::S_2).h(T::H_SM).px(T::S_3).rounded(T::H_SM / 2.).border_1().border_color(T::line_2()).bg(T::bg2())
                .text_size(T::TX_DESC).font_weight(T::W_500).text_color(T::t1()).whitespace_nowrap().cursor_pointer().hover(|d| d.bg(T::bg3()))
                .focus_visible(|d| d.shadow(w::looks::ring(T::bg0())))
                .on_click(go("show")).child(dot()).child(pill_words(&self.k, now))).into_any_element();
        }

        let button = |name: &'static str, label: &'static str, kind: w::Kind| {
            let id = ElementId::Name(format!("kid-card-{name}").into());
            if self.going == Some(name) { return w::busy(id, label, kind, w::Ctl::Small); }
            w::small_button(id, label, None, kind).on_click(go(name))
        };
        let words = |text: SharedString| div().min_w_0().text_size(T::TX_DESC).line_height(relative(T::LH)).child(text);
        let name = div().min_w_0().text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1()).child("Kid mode is on");
        let line = words(line(&self.k, now).into()).text_color(T::t2());
        // (`.ds-ib[aria-expanded="true"]`: it is open, so it is lit.)
        let fold = w::row_icon_button("kid-card-fold", IconName::ChevronUp, "Fold").bg(T::bg3()).text_color(T::t1()).track_focus(&self.fold_keys).on_click(go("fold"));
        let acts = div().flex().flex_wrap().gap(T::S_2)
            .child(button("pause", if paused { "Resume" } else { "Pause" }, w::Kind::Default))
            .child(button("time", "Add 15 min", w::Kind::Default))
            .child(button("end", "End kid mode", w::Kind::Danger));
        let asks = ask(&self.k).map(|a| w::notice("kid-card-ask", w::Tone::Info, a).icon(Ico::MessageSquare).action("Open", None, move |window, cx| window.defer(cx, |window, cx| { press("ask", window, cx); })));
        let failed = (!self.failed.is_empty()).then(|| words(self.failed.clone()).id("kid-card-err").role(Role::Alert).text_color(T::bad()));

        let boxed = div().id("kid-card").role(Role::Status).w_full().min_w_0().flex().flex_col().gap(T::S_2).border_1().border_color(T::line_2()).rounded(T::R_CARD).bg(T::bg2());
        let top = div().flex().items_center().gap(T::S_2).child(dot());
        place.child(if notices::wide(cx) {
            // One line; a question or a refusal has a line of its own.
            boxed.p(T::S_2).pl(T::S_3)
                .child(top.child(name.flex_none()).child(line.flex_1().min_w(LINE_MIN)).child(acts.flex_none()).child(fold))
                .children(asks).children(failed)
        } else {
            boxed.p(T::S_3).child(top.min_h(T::H_PILL).child(name.flex_1()).child(fold)).child(line).children(asks).child(acts).children(failed)
        }).into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn k(v: Value) -> Value { let mut k = json!({ "on": true, "since": 60_000 }); k.as_object_mut().unwrap().extend(v.as_object().unwrap().clone()); k }

    #[test]
    fn the_words_as_the_web() {
        assert_eq!(line(&k(json!({})), 60_000 * 13 + 59_000), "12 min");
        assert_eq!(line(&k(json!({ "extraMinutes": 15, "playing": "Letters", "paused": true })), 60_000 * 13), "12 min, +15 added \u{b7} Letters \u{b7} paused");
        assert_eq!(line(&json!({ "on": true, "since": 90_000 }), 60_000), "0 min", "a clock that is behind");
        // Where it is (next-2.md D), when the server says.
        assert_eq!(line(&k(json!({ "screen": { "page": "pg1", "device": "Den", "kind": "pc" }, "playing": "Letters" })), 60_000 * 13), "On the PC, Den \u{b7} 12 min \u{b7} Letters");
        assert_eq!(line(&k(json!({ "screen": { "page": "pg1", "device": "", "kind": "pc" } })), 60_000 * 13), "On the PC \u{b7} 12 min");
        assert_eq!(line(&k(json!({ "screen": { "page": "", "device": "", "kind": "web" } })), 60_000 * 13), "In a browser \u{b7} 12 min");
        assert_eq!(line(&k(json!({ "screen": { "page": "", "device": "", "kind": "" } })), 60_000 * 13), "12 min");
        assert_eq!(pill_words(&k(json!({})), 60_000 * 2), "Kid mode \u{b7} 1 min");
        assert_eq!(ask(&k(json!({ "asks": [{ "title": "More time?" }, { "title": "Another" }] }))).as_deref(), Some("Asking you: More time?"));
        assert_eq!((ask(&k(json!({ "asks": [] }))), ask(&k(json!({})))), (None, None));
    }

    #[test]
    fn the_minute_turns_with_the_words() {
        for now in [60_000, 60_001, 90_000, 119_999, 120_000, 7_000_123] {
            let then = now + next_minute(&k(json!({})), now).as_millis() as i64;
            assert_eq!(minutes(&k(json!({})), then), minutes(&k(json!({})), now) + 1, "{now}");
            assert!((1..=60_050).contains(&(then - now)), "{now}");
        }
    }

    #[test]
    fn why_it_did_not_work() {
        assert_eq!(refused(Ok(json!({ "ok": true }))), None);
        assert_eq!(refused(Ok(json!({ "ok": false }))).as_deref(), Some(NOTHING));
        assert_eq!(refused(Err(ApiError::Status(400, "Kid mode is off".into()))).as_deref(), Some("Kid mode is off"));
        assert_eq!(refused(Err(ApiError::Status(500, "".into()))).as_deref(), Some(NOTHING));
    }
}
