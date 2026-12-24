//! Today's fold bodies, on the new pages until each is built anew
//! (docs/build/redesign-8-cloud.md, "Settings: two sessions side by side"):
//! what is left is Cru's (`voice`), and the pages that draw `skills`' sections.
//! One state (`St`: the server's answers and the text boxes' text), its loads
//! and buttons, and a `Legacy` page that draws the sections a page has.
//! Nothing new goes in here; what no page uses any more goes out.

use super::{pages::PageView, rules::*, speaker};
use crate::rows::{parts, Parts, Want};
use crate::skills::common::{self as c, Fields, HasFields};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Map, Value};
use std::{collections::HashMap, time::Instant};

// ─── State ───

/// The text boxes the driver can type into (its names), and the screen's own.
const FIELDS: &[&str] = &["vs-limit", "vs-bday", "vs-dlimit", "vs-dday", "vs-akey", "vs-dkey", "vs-xkey"];

/// Cru's server settings (showVoiceServer): each select's labels, the chosen
/// one and the values to send; the rest as the Slint client's properties.
#[derive(Default)]
struct Voice {
    shown: bool, has_brain: bool, has_effort: bool, effort_hint: String, has_volume: bool, has_sclose: bool,
    sel: HashMap<&'static str, (Vec<String>, i32, Vec<Value>)>,
    has_admin: bool, admin: bool, admin_hint: String,
    has_away: bool, away: bool, away_classes: Vec<(String, String, bool)>, away_note: String, away_bad: bool,
    spend: String, akey_set: bool, dkey_set: bool, xkey_set: bool,
    status: String, status_bad: bool, spend_note: String, spend_bad: bool, keys_note: String, keys_bad: bool, reset_note: String, reset_bad: bool,
}

#[derive(Default)]
pub struct St {
    // Cru.
    voice: Voice,
    f: Fields,
    /// Each box's text as it was last filled: another one now is not saved.
    filled: HashMap<&'static str, String>,
    asked: Option<Instant>,
    /// Waiting for the new push-to-talk shortcut (the page takes the keys).
    ptt_capturing: bool,
    /// The line beside Reset (#voice-ptt-status): what to do while
    /// capturing, "Saved on this device" once set, nothing after Esc.
    ptt_status: &'static str,
    ptt_focus: Option<FocusHandle>,
    /// The driver asked to bring the open skill into view (its row's place as last laid out).
    reveal_skill: bool,
}

/// The handle to the state (a Global holds only it: ARCHITECTURE.md rule 1).
struct StH(Entity<St>);
impl Global for StH {}
impl HasFields for St {
    fn handle(cx: &App) -> Option<Entity<St>> { cx.try_global::<StH>().map(|h| h.0.clone()) }
    fn fields(&mut self) -> &mut Fields { &mut self.f }
}

pub(super) fn ent(cx: &mut App) -> Entity<St> {
    if let Some(h) = cx.try_global::<StH>() { return h.0.clone(); }
    let e = cx.new(|_| St::default());
    cx.set_global(StH(e.clone()));
    e
}

impl St {
    /// A box's text from the server (or emptied after a save).
    fn fill(&mut self, k: &'static str, v: impl Into<String>) { let v = v.into(); self.filled.insert(k, v.clone()); self.f.set(k, v); }
    fn touched(&self, k: &str) -> bool { self.f.get(k) != self.filled.get(k).cloned().unwrap_or_default() }
}

fn ensure(cx: &mut App) { ent(cx); }

/// Change the state; the page (which observes it) draws again.
fn upd<R>(cx: &mut App, f: impl FnOnce(&mut St) -> R) -> R {
    let e = ent(cx);
    e.update(cx, |s, cx| { let r = f(s); cx.notify(); r })
}

/// Change what the page does not show (no redraw).
fn quiet<R>(cx: &mut App, f: impl FnOnce(&mut St) -> R) -> R { let e = ent(cx); e.update(cx, |s, _| f(s)) }

fn get<R>(cx: &mut App, f: impl FnOnce(&St) -> R) -> R { let e = ent(cx); f(e.read(cx)) }

/// The state, while the page draws (after `ensure`).
fn st(cx: &App) -> &St { cx.global::<StH>().0.read(cx) }


fn set_field(cx: &mut App, k: &'static str, v: impl Into<String>) { let v = v.into(); upd(cx, |s| s.f.set(k, v)); }

fn post(cx: &mut App, path: &'static str, body: Value, done: impl FnOnce(Result<Value, String>, &mut App) + 'static) {
    crundi_shell::call(cx, move |api| api.post(path, &body), done);
}

/// What these boxes hold is saved.
fn stands(s: &mut St, keys: &'static [&'static str]) { for k in keys { let v = s.f.get(k); s.filled.insert(k, v); } }

// ─── The hooks ───

pub(super) fn on_signed_out(cx: &mut App) { if cx.has_global::<StH>() { upd(cx, |s| { s.asked = None; s.voice = Voice::default(); s.filled.clear(); for k in FIELDS { s.f.set(k, ""); } }); } }

fn load(cx: &mut App) {
    if crundi_shell::api(cx).is_none() { return; }
    quiet(cx, |s| s.asked = Some(Instant::now()));
    voice_load(cx);
}

// ─── Cru ───

fn voice_load(cx: &mut App) {
    speaker::load(cx);
    crundi_shell::call(cx, |api| api.get("/api/voice/settings"), |r, cx| {
        let s = match r { Ok(s) if s.get("ok") == Some(&Value::Bool(true)) => s, _ => { upd(cx, |s| s.voice.shown = false); return; } };
        upd(cx, |st| voice_show(st, &s));
    });
}

fn nums(list: &[f64]) -> Vec<Value> { list.iter().map(|n| json!(n)).collect() }

fn voice_show(st: &mut St, s: &Value) {
    let f = |k: &str| s.get(k).and_then(|v| v.as_f64());
    let v = &mut st.voice;
    v.sel.clear();
    v.has_brain = !c::s(s, "brain").is_empty();
    v.sel.insert("brain", (vec!["Claude API (the key)".into(), "Claude Code (your subscription)".into()], if c::s(s, "brain") == "claude-code" { 1 } else { 0 }, vec![json!("api"), json!("claude-code")]));
    let models = s.get("models").and_then(|m| m.as_array()).cloned().unwrap_or_default();
    let model = c::s(s, "model");
    v.sel.insert("model", (models.iter().map(|m| c::s(m, "label")).collect(), models.iter().position(|m| c::s(m, "id") == model).map(|i| i as i32).unwrap_or(-1), models.iter().map(|m| json!(c::s(m, "id"))).collect()));
    let efforts = s.get("efforts").and_then(|e| e.as_array()).cloned().unwrap_or_default();
    let effort = c::s(s, "effort");
    v.has_effort = !efforts.is_empty() && !effort.is_empty();
    if v.has_effort {
        let cur = models.iter().find(|m| c::s(m, "id") == model).cloned().unwrap_or(Value::Null);
        let takes = cur.get("efforts").and_then(|e| e.as_array()).filter(|a| !a.is_empty()).cloned().unwrap_or(efforts);
        let ids: Vec<String> = takes.iter().map(|e| e.as_str().unwrap_or("").to_string()).collect();
        v.sel.insert("effort", (ids.iter().map(|e| effort_label(e)).collect(), ids.iter().position(|e| *e == effort).map(|i| i as i32).unwrap_or(-1), ids.iter().map(|e| json!(e)).collect()));
        v.effort_hint = effort_hint(&cur);
    }
    let mut pick = |key: &'static str, list: &[f64], cur: f64, label: &dyn Fn(f64) -> String| {
        let ch = choices(list, cur);
        let labels: Vec<String> = ch.iter().map(|n| label(*n)).collect();
        v.sel.insert(key, (labels, index_of(&ch, cur), nums(&ch)));
    };
    pick("cliIdleMinutes", &[5.0, 10.0, 15.0, 30.0, 60.0, 120.0], f("cliIdleMinutes").unwrap_or(30.0), &|n| format!("{} minutes idle", js_num(n)));
    pick("speechRate", &[0.85, 1.0, 1.15, 1.3, 1.5], f("speechRate").filter(|r| *r > 0.0).unwrap_or(1.0), &rate_label);
    if let Some(vol) = f("volume") { pick("volume", &[25.0, 40.0, 55.0, 70.0, 85.0, 100.0], vol, &|n| format!("{}%", js_num(n))); }
    pick("pauseMs", &[1500.0, 2000.0, 2500.0, 3000.0, 4000.0], f("pauseMs").filter(|p| *p > 0.0).unwrap_or(2000.0), &|n| format!("{} seconds", js_num(n / 1000.0)));
    let sclose = f("screenCloseSeconds").unwrap_or(0.0);
    if sclose > 0.0 { pick("screenCloseSeconds", &[30.0, 45.0, 60.0, 120.0, 300.0], sclose, &|n| format!("{} of silence", sec_label(n as i64))); }
    v.has_volume = s.get("volume").is_some();
    v.has_sclose = sclose > 0.0;
    v.has_admin = s.get("adminMode").is_some();
    v.admin = c::t(s, "adminMode");
    v.admin_hint = admin_hint(s);
    let away = s.get("away").filter(|a| a.is_object());
    let classes = s.get("awayClasses").and_then(|c| c.as_array()).cloned();
    v.has_away = away.is_some() && classes.is_some();
    let allow: Vec<String> = away.and_then(|a| a.get("allow")).and_then(|a| a.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
    if let (Some(a), Some(cl)) = (away, classes) {
        v.away = c::t(a, "on");
        v.away_classes = cl.iter().map(|x| (c::s(x, "id"), c::s(x, "label"), allow.contains(&c::s(x, "id")))).collect();
    }
    v.spend = spend_line(s);
    v.akey_set = c::t(s, "anthropicKeySet");
    v.dkey_set = c::t(s, "deepgramKeySet");
    v.xkey_set = c::t(s, "anthropicAdminKeySet");
    v.shown = true;
    st.fill("vs-limit", js_num(f("monthlyLimitUsd").unwrap_or(0.0)));
    st.fill("vs-bday", js_num(f("billingDay").filter(|n| *n > 0.0).unwrap_or(1.0)));
    st.fill("vs-dlimit", js_num(f("deepgramLimitUsd").unwrap_or(0.0)));
    st.fill("vs-dday", js_num(f("deepgramBillingDay").filter(|n| *n > 0.0).unwrap_or(1.0)));
    for k in ["vs-akey", "vs-dkey", "vs-xkey"] { st.fill(k, ""); }
}

/// The status line under Cru's settings (vsNote('vs-status')).
pub(super) fn voice_status(cx: &mut App, text: String, bad: bool) { upd(cx, |s| { s.voice.status = text; s.voice.status_bad = bad; }); }

/// Save a part of Cru's settings; the status line says how it went.
fn voice_save(cx: &mut App, body: Value, note: String, then: impl FnOnce(bool, &mut App) + 'static) {
    crundi_shell::call(cx, move |api| api.post("/api/voice/settings", &body), move |r, cx| {
        let good = matches!(&r, Ok(v) if v.get("ok") == Some(&Value::Bool(true)));
        let text = if good { note } else { match &r { Ok(v) if !c::s(v, "error").is_empty() => c::s(v, "error"), _ => "Not saved".into() } };
        upd(cx, |s| { s.voice.status = text; s.voice.status_bad = !good; });
        then(good, cx);
    });
}

fn voice_pick(cx: &mut App, field: &str, i: i32) {
    let Some((key, v)) = upd(cx, |s| {
        let (k, e) = s.voice.sel.iter_mut().find(|(k, _)| **k == field)?;
        let v = e.2.get(i.max(0) as usize).cloned()?;
        e.1 = i;
        Some((*k, v))
    }) else { return };
    let note = match key {
        "brain" => if v == "claude-code" { "Cru answers through Claude Code now".to_string() } else { "Cru answers through the Claude API now".into() },
        "model" => "Model saved. It applies from the next conversation.".into(),
        "effort" => "Thinking effort saved. It applies from the next answer.".into(),
        "speechRate" => format!("Cru talks at {}", rate_label(v.as_f64().unwrap_or(1.0))),
        "volume" => format!("Cru talks at {}%", js_num(v.as_f64().unwrap_or(0.0))),
        _ => "Saved".into(),
    };
    let mut b = Map::new();
    b.insert(key.to_string(), v);
    voice_save(cx, Value::Object(b), note, |_, _| {});
}

fn voice_admin(cx: &mut App, want: bool) {
    upd(cx, |s| s.voice.admin = want);
    let note = if want { "Admin mode is on: Cru can run any command, also on its own; spoken requests need your voice" } else { "Admin mode is off" };
    voice_save(cx, json!({ "adminMode": want }), note.into(), move |good, cx| if !good { upd(cx, |s| s.voice.admin = !want); });
}

fn voice_away(cx: &mut App, on: Option<bool>, class: Option<(String, bool)>) {
    let (was, now_on, allow) = upd(cx, |s| {
        let was = s.voice.away;
        if let Some(on) = on { s.voice.away = on; }
        if let Some((id, ch)) = &class { for r in s.voice.away_classes.iter_mut() { if r.0 == *id { r.2 = *ch; } } }
        let allow: Vec<String> = s.voice.away_classes.iter().filter(|r| r.2).map(|r| r.0.clone()).collect();
        (was, s.voice.away, allow)
    });
    let note = match on { Some(true) => "Cru may now act on its own, as ticked", Some(false) => "Cru asks before every change again", None => "Saved" };
    voice_save(cx, json!({ "away": { "on": now_on, "allow": allow } }), note.into(), move |good, cx| {
        if !good && on.is_some() { upd(cx, |s| s.voice.away = was); }
    });
}

fn voice_away_stop(cx: &mut App) {
    c::confirm(cx, "Stop everything?", "Stop everything Cru does on its own? Its tickers, triggers and jobs pause until switched on again.", "Stop everything", true, |cx| {
        post(cx, "/api/voice/away/stop", json!({ "everything": true }), |r, cx| match r {
            Ok(d) if d.get("ok") == Some(&Value::Bool(true)) => upd(cx, |s| {
                s.voice.away = false;
                s.voice.away_note = format!("Stopped: {} wake-ups paused, {} jobs paused", d.get("wakeupsPaused").and_then(|n| n.as_i64()).unwrap_or(0), d.get("jobsPaused").and_then(|n| n.as_i64()).unwrap_or(0));
                s.voice.away_bad = false;
            }),
            other => {
                let e = match &other { Ok(d) => c::s(d, "error"), Err(_) => String::new() };
                upd(cx, |s| { s.voice.away_note = if e.is_empty() { "Could not stop".into() } else { e }; s.voice.away_bad = true; });
            }
        });
    });
}

fn voice_save_spend(cx: &mut App) {
    let body = get(cx, |s| {
        let n = |k: &str| s.f.trim(k).parse::<f64>().unwrap_or(0.0);
        let day = |k: &str| { let d = s.f.trim(k).parse::<f64>().unwrap_or(0.0); if d > 0.0 { d } else { 1.0 } };
        json!({ "monthlyLimitUsd": n("vs-limit"), "deepgramLimitUsd": n("vs-dlimit"), "billingDay": day("vs-bday"), "deepgramBillingDay": day("vs-dday") })
    });
    post(cx, "/api/voice/settings", body, |r, cx| {
        let good = matches!(&r, Ok(v) if v.get("ok") == Some(&Value::Bool(true)));
        let e = match &r { Ok(v) => c::s(v, "error"), Err(_) => String::new() };
        upd(cx, |s| { if good { stands(s, &["vs-limit", "vs-bday", "vs-dlimit", "vs-dday"]); } s.voice.spend_note = if good { "Saved".into() } else if e.is_empty() { "Not saved".into() } else { e }; s.voice.spend_bad = !good; });
    });
}

fn voice_save_keys(cx: &mut App) {
    let body = get(cx, |s| {
        let mut b = Map::new();
        for (f, k) in [("vs-akey", "anthropicKey"), ("vs-dkey", "deepgramKey"), ("vs-xkey", "anthropicAdminKey")] {
            let v = s.f.trim(f);
            if !v.is_empty() { b.insert(k.into(), Value::String(v)); }
        }
        b
    });
    if body.is_empty() { upd(cx, |s| { s.voice.keys_note = "Type a key to change it".into(); s.voice.keys_bad = false; }); return; }
    post(cx, "/api/voice/settings", Value::Object(body), |r, cx| match r {
        Ok(v) if v.get("ok") == Some(&Value::Bool(true)) => { upd(cx, |s| s.voice.keys_note.clear()); voice_load(cx); }
        other => {
            let e = match &other { Ok(d) => c::s(d, "error"), Err(_) => String::new() };
            upd(cx, |s| { s.voice.keys_note = if e.is_empty() { "Not saved".into() } else { e }; s.voice.keys_bad = true; });
        }
    });
}

fn voice_reset(cx: &mut App) {
    post(cx, "/api/voice/reset", json!({}), |r, cx| {
        let good = matches!(&r, Ok(v) if v.get("ok") != Some(&Value::Bool(false)));
        upd(cx, |s| { s.voice.reset_note = if good { "Cru starts a fresh conversation" } else { "Could not reset" }.into(); s.voice.reset_bad = !good; });
    });
}

// ─── Drawing ───

/// A section's text boxes (what "Leave this page?" is asked for).
fn typed_in(section: &str) -> &'static [&'static str] { if section == "voice" { FIELDS } else { &[] } }

/// A page made of today's sections: (key, its title there).
pub struct Legacy { sections: &'static [(&'static str, &'static str)], view: Entity<View> }

/// `make` of a page that is not built yet.
pub fn page(id: &'static str, sections: &'static [(&'static str, &'static str)], cx: &mut App) -> Box<dyn PageView> {
    let (st_e, sk_e) = (ent(cx), crate::skills::ent(cx));
    let view = cx.new(|cx| View { id, sections, scroll: ScrollHandle::new(), _subs: vec![cx.observe(&st_e, |_, _, cx| cx.notify()), cx.observe(&sk_e, |_, _, cx| cx.notify())] });
    Box::new(Legacy { sections, view })
}

impl Legacy {
    fn boxes(&self) -> impl Iterator<Item = &'static str> { self.sections.iter().flat_map(|(k, _)| typed_in(k).iter().copied()) }
}

impl PageView for Legacy {
    fn view(&self) -> AnyView { self.view.clone().into() }
    fn opened(&self, cx: &mut App) {
        let ask = { let s = ent(cx).read(cx); s.asked.is_none_or(|t| t.elapsed() > super::pages::STALE) && !FIELDS.iter().any(|k| s.touched(k)) };
        if ask { load(cx); }
    }
    fn dirty(&self, cx: &App) -> bool { cx.try_global::<StH>().is_some_and(|h| { let s = h.0.read(cx); self.boxes().any(|k| s.touched(k)) }) }
    fn forget(&self, cx: &mut App) { let keys: Vec<_> = self.boxes().collect(); upd(cx, |s| for k in keys { let v = s.filled.get(k).cloned().unwrap_or_default(); s.f.set(k, v); }); }
    fn save(&self, _: &mut Window, _: &mut App) {}
    fn act(&self, _: &str, _: &[String], _: &mut Window, _: &mut App) -> bool { false }
    fn state(&self, _: &App) -> Value { json!({ "state": "data" }) }
}

/// The sections under one another, each under its title where there are more.
pub struct View { id: &'static str, sections: &'static [(&'static str, &'static str)], scroll: ScrollHandle, _subs: Vec<Subscription> }

impl Render for View {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-legacy");
        ensure(cx);
        if quiet(cx, |s| std::mem::take(&mut s.reveal_skill)) && let Some(y) = crate::skills::open_row_y() {
            let mut o = self.scroll.offset();
            o.y -= y - self.scroll.bounds().origin.y - T::S_4;
            self.scroll.set_offset(o);
        }
        let mut p = w::view_page(SharedString::from(format!("settings-old-{}", self.id))).form().scroll(&self.scroll);
        for (k, title) in self.sections {
            let body = body_of(k, None, window, cx);
            p = p.section(div().flex().flex_col().when(self.sections.len() > 1, |d| d.child(w::sect(SharedString::from(format!("sect-{k}")), *title))).child(body));
        }
        page_with(window, cx, p.into_any_element())
    }
}

/// A section's body, as its parts.
fn body_of(key: &str, want: Want, window: &mut Window, cx: &mut App) -> Parts {
    match key {
        "skills" => crate::skills::skills_section(want, window, cx),
        "voice" => voice_body(want, window, cx),
        "backup" => crate::skills::backup_section(want, window, cx),
        _ => Parts::one(div()),
    }
}

fn hint(text: impl Into<SharedString>) -> Div { div().text_size(T::TEXT_11).text_color(T::text_muted()).child(text.into()) }

fn label(text: impl Into<SharedString>) -> Div { div().text_size(T::TEXT_12).text_color(T::text_secondary()).child(text.into()) }

fn sub_head(text: impl Into<SharedString>) -> Div { div().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(text.into()) }

fn status(text: impl Into<SharedString>, tone: &str) -> Div {
    div().text_size(T::TEXT_12).text_color(match tone { "warn" => T::yellow(), "error" => T::red(), "ok" => T::green(), _ => T::text_muted() }).child(text.into())
}

fn note(text: impl Into<SharedString>, bad: bool) -> Div { status(text, if bad { "error" } else { "" }) }

fn row() -> Div { div().flex().items_center().gap(T::SP_8) }

fn col(gap: Pixels) -> Div { div().flex().flex_col().gap(gap) }

/// An element id from a name and a key.
fn eid(a: &str, b: &str) -> ElementId { ElementId::Name(format!("{a}-{b}").into()) }

/// Change: the next key pressed with its modifiers becomes the shortcut (the
/// page has the focus and takes the keys until then; Esc cancels).
fn ptt_begin(window: &mut Window, cx: &mut App) {
    upd(cx, |s| { s.ptt_capturing = true; s.ptt_status = "Press the keys you want (Esc to cancel)"; });
    if let Some(f) = get(cx, |s| s.ptt_focus.clone()) { window.focus(&f, cx); }
}

fn ptt_key(e: &KeyDownEvent, _: &mut Window, cx: &mut App) {
    if !get(cx, |s| s.ptt_capturing) { return; }
    match crate::ptt::capture(&e.keystroke) {
        crate::ptt::Capture::Wait => {}
        crate::ptt::Capture::Cancel => upd(cx, |s| { s.ptt_capturing = false; s.ptt_status = ""; }),
        crate::ptt::Capture::Set(p) => { crate::ptt::set(Some(&p)); upd(cx, |s| { s.ptt_capturing = false; s.ptt_status = "Saved on this device"; }); }
    }
    cx.stop_propagation();
}

fn page_with(window: &mut Window, cx: &mut App, body: AnyElement) -> AnyElement {
    let restore = crate::skills::login_restore(window, cx);
    let fh = match get(cx, |s| s.ptt_focus.clone()) { Some(f) => f, None => { let f = cx.focus_handle(); quiet(cx, |s| s.ptt_focus = Some(f.clone())); f } };
    div().relative().size_full().flex().flex_col().min_h_0().track_focus(&fh).on_key_down(ptt_key)
        .child(body)
        .children(restore)
        .into_any_element()
}

fn vs_select(key: &'static str, label_text: &str, hint_text: &str, s: &St) -> Div {
    let (labels, on) = s.voice.sel.get(key).map(|e| (e.0.clone(), e.1)).unwrap_or_default();
    col(T::SP_4).child(label(label_text.to_string()))
        .child(div().w(T::SETTINGS_SELECT_W).child(w::select(eid("vs-sel", key), labels.into_iter().map(SharedString::from).collect(), (on >= 0).then_some(on as usize), "", false,
            move |i, _, cx| voice_pick(cx, key, i as i32))))
        .when(!hint_text.is_empty(), |d| d.child(hint(hint_text.to_string())))
}

fn vs_field(e: &Entity<w::InputState>, label_text: &str, hint_text: &str) -> Div {
    col(T::SP_4).child(label(label_text.to_string())).child(div().w(T::SETTINGS_SELECT_W).child(w::input(e)))
        .when(!hint_text.is_empty(), |d| d.child(hint(hint_text.to_string())))
}

fn voice_body(want: Want, window: &mut Window, cx: &mut App) -> Parts {
    let keep = "Leave empty to keep the current key";
    let lim = c::line::<St>(window, cx, "vs-limit", "", false, None);
    let bday = c::line::<St>(window, cx, "vs-bday", "", false, None);
    let dlim = c::line::<St>(window, cx, "vs-dlimit", "", false, None);
    let dday = c::line::<St>(window, cx, "vs-dday", "", false, None);
    let ak = c::line::<St>(window, cx, "vs-akey", keep, true, None);
    let dk = c::line::<St>(window, cx, "vs-dkey", keep, true, None);
    let xk = c::line::<St>(window, cx, "vs-xkey", keep, true, None);
    // On this device (the web's, kept per device): the push-to-talk shortcut.
    // (The web's: the key shown as it is, Change and Reset, and the status line beside them.)
    let status = st(cx).ptt_status;
    let device = col(T::SP_8).child(sub_head("On this device"))
        .child(row().flex_wrap()
            .child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child("Push to talk"))
            .child(w::kbd(crate::ptt::label(&crate::ptt::get())).id("vs-ptt-key"))
            .child(w::button("vs-ptt-change", "Change").on_click(|_, window, cx| ptt_begin(window, cx)))
            .child(w::button("vs-ptt-reset", "Reset").on_click(|_, _, cx| { crate::ptt::set(None); upd(cx, |s| { s.ptt_capturing = false; s.ptt_status = ""; }); }))
            .when(!status.is_empty(), |d| d.child(div().id("vs-ptt-status").text_size(T::TEXT_12).text_color(T::text_muted()).child(status))))
        .children(crate::compat::settings_parts(window, cx, "voice-device"));
    let s = st(cx);
    let v = &s.voice;
    let mut d = parts(T::SP_10).wanting(want).part(|| hint("Click the mic in the top bar, hover over it, or hold the shortcut anywhere to talk to Cru, the voice assistant. What follows applies to Cru on every device."));
    if !v.shown { return d.part(|| device); }
    let set = |b: bool| if b { "set" } else { "not set" };
    d = d.part(|| sub_head("Brain and model"))
        .when(v.has_brain, |d| d.part(|| vs_select("brain", "Brain", "An experiment: the same tools, rules and notebook either way. Each keeps its own conversation.", s)))
        .part(|| vs_select("model", "Model", "Haiku is the quickest and cheapest. A change applies from the next conversation.", s))
        .when(v.has_effort, |d| d.part(|| vs_select("effort", "Thinking effort", &v.effort_hint, s)))
        .when(v.has_brain, |d| d.part(|| vs_select("cliIdleMinutes", "Stop Claude Code after", "Your next message starts it again and carries on the same conversation.", s)))
        .part(|| sub_head("Voice and listening"))
        .part(|| vs_select("speechRate", "Talking speed", "", s))
        .when(v.has_volume, |d| d.part(|| vs_select("volume", "Volume", "How loud Cru talks, everywhere. Cru can change it too: say louder or quieter.", s)))
        .part(|| vs_select("pauseMs", "Pause before sending", "How long you may pause before what you said is sent.", s))
        .when(v.has_sclose, |d| d.part(|| vs_select("screenCloseSeconds", "Close the voice screen after", "On the phone, the web and the PC. Hey Cru opens it again.", s)))
        // Whose voice Cru acts on (capability 'voice-speaker'; an older server: left out).
        .when_some(speaker::part(), |d, p| d.part(move || p))
        .when(v.has_admin, |d| d.part(|| col(T::SP_4)
            .child(row().gap(T::SP_6).child(w::check("vs-admin", "", v.admin, |on, _, cx| voice_admin(cx, *on))).child(w::icon(IconName::ShieldAlert, T::ICON_SM))
                .child(div().text_size(T::TEXT_13).text_color(T::text()).child("Admin mode")))
            .child(hint(v.admin_hint.clone()))))
        .when(v.has_away, |d| d.part(|| col(T::SP_4)
            .child(row().gap(T::SP_6).child(w::check("vs-away", "", v.away, |on, _, cx| voice_away(cx, Some(*on), None))).child(w::icon(IconName::Zap, T::ICON_SM))
                .child(div().text_size(T::TEXT_13).text_color(T::text()).child("Cru on its own")))
            .child(hint("When nobody is talking to it (a wake-up, the heartbeat, a job it took on), Cru may do what is ticked below without asking. Anything else comes to your phone to approve or decline. With chats ticked, Cru also closes a chat without asking, even while you talk to it, once it has read what the chat is doing. Cru can switch this off, never on."))
            .child(col(T::SP_4).pl(T::SP_24).opacity(if v.away { 1.0 } else { T::SETTINGS_O_DIM }).children(v.away_classes.iter().enumerate().map(|(i, (id, l, on))| {
                let id = id.clone();
                w::check(("vs-class", i), l.clone(), *on, move |v, _, cx| voice_away(cx, None, Some((id.clone(), *v)))).into_any_element()
            })))
            .child(row().child(w::danger("vs-stop", "Stop everything").icon(IconName::Pause).on_click(|_, _, cx| voice_away_stop(cx))).child(note(v.away_note.clone(), v.away_bad)))
            .child(hint("Switches this off, pauses every ticker and trigger Cru keeps (the heartbeat too), drops its questions and pauses its jobs."))))
        .part(|| sub_head("Spending"))
        .part(|| hint(v.spend.clone()))
        .part(|| vs_field(&lim, "Claude API monthly limit (US$)", "Cru stops answering through the API at it."))
        .part(|| vs_field(&bday, "Claude API billing day", "The day of the month the API is billed; its spend restarts then."))
        .part(|| vs_field(&dlim, "Deepgram monthly limit (US$)", "At it, the device voice and recogniser take over."))
        .part(|| vs_field(&dday, "Deepgram billing day", ""))
        .part(|| row().child(w::button("vs-spend", "Save spending").on_click(|_, _, cx| voice_save_spend(cx))).child(note(v.spend_note.clone(), v.spend_bad)))
        .part(|| sub_head("Keys"))
        .part(|| vs_field(&ak, &format!("Claude API key ({})", set(v.akey_set)), ""))
        .part(|| vs_field(&dk, &format!("Deepgram API key ({})", set(v.dkey_set)), "Listening and speaking."))
        .part(|| vs_field(&xk, &format!("Anthropic Admin API key, optional ({})", set(v.xkey_set)), "Only to show the whole account usage."))
        .part(|| row().child(w::button("vs-keys", "Save keys").on_click(|_, _, cx| voice_save_keys(cx))).child(note(v.keys_note.clone(), v.keys_bad)))
        .part(|| sub_head("Conversation and notebook"))
        .part(|| row().child(w::button("vs-reset", "Start a fresh conversation").on_click(|_, _, cx| voice_reset(cx))).child(note(v.reset_note.clone(), v.reset_bad)))
        .part(|| hint("Nothing is lost: memory search keeps every earlier turn."))
        .when(!v.status.is_empty(), |d| d.part(|| note(v.status.clone(), v.status_bad)))
        .part(|| device);
    d
}

// ─── The test driver ───

/// The driver's "ops:settings-*" actions of what is left here: they call what the controls call.
pub(super) fn test_ui(name: &str, args: &[String], cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    ensure(cx);
    match name {
        // Bring the open skill into view (the snapshot of an open skill).
        "settings-reveal-skill" => upd(cx, |s| s.reveal_skill = true),
        // Type into a field, as a person would.
        "settings-field" => match FIELDS.iter().find(|k| **k == a(0)) {
            Some(k) => set_field(cx, k, a(1)),
            None => return Some(json!({ "ok": false, "error": "no such field" })),
        },
        // Press a control: its name and its arguments.
        "settings-do" => match a(0).as_str() {
            "vs-pick" => voice_pick(cx, &a(1), a(2).parse().unwrap_or(0)),
            "vs-save-spend" => voice_save_spend(cx),
            "vs-save-keys" => voice_save_keys(cx),
            "vs-set-admin" => voice_admin(cx, a(1) == "true"),
            "vs-set-away" => voice_away(cx, Some(a(1) == "true"), None),
            "vs-reset" => voice_reset(cx),
            _ => return Some(json!({ "ok": false, "error": "no such control" })),
        },
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

/// What is left here of the area's props (under "settings"): the Slint client's names.
pub(super) fn props(cx: &mut App) -> Value {
    ensure(cx);
    let s = st(cx);
    json!({
        "voice": { "shown": s.voice.shown, "model": s.voice.sel.get("model").map(|e| e.1).unwrap_or(-1), "models": s.voice.sel.get("model").map(|e| e.0.len()).unwrap_or(0),
            "status": s.voice.status, "admin": s.voice.admin, "spend": s.voice.spend, "spendNote": s.voice.spend_note, "keysNote": s.voice.keys_note,
            "away": s.voice.away, "awayClasses": s.voice.away_classes.len(), "speaker": speaker::state() },
        "ptt": crate::ptt::label(&crate::ptt::get()), "pttCapturing": s.ptt_capturing,
    })
}
