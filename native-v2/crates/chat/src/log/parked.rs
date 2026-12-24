//! 2.23, redesign-8-2.md 10 (P2e): a parked chat (the web's mountParked,
//! parkedDraw, parkedPeek, parkedResume). Crundi stopped its process and
//! the pane stays where it was: its stored conversation behind at 45% with
//! its last 48 fading (`w::parked_behind`: no cover over it, it reads
//! nothing; still ghost lines until it is there), and the parked card at
//! its foot in the composer's column (`w::parked_card`, from
//! `core::parked::model`): why and when, what Resume does, the gauge, the
//! long note, Resume, Compact and resume (primary when long), New session,
//! Peek. Busy, the pressed one says so and the others are dead; refused,
//! the server's words in the card. The card folds by the pane's height
//! (the web's 329 and 209).
//!
//! Peek: the transcript whole, the chat's own composer, and the peek strip
//! over it (`w::peek_strip`, Hide or Esc back to the card). A send there
//! resumes the chat first and then goes (the composer's `send_text`); a
//! refusal brings the card back with its words. Resume, from here or from
//! anywhere, turns the pane live in the same place (`follow`; under a new
//! id too: `crundi_workbench::parked::resume` moves it).
//!
//! The chat is parked when the projects' terminals list it with kind
//! "parked" (paneKind "ui"). While parked and not peeked at, the pane hides
//! its composer (`LogView::hides_composer`, asked by the pane's body).

use super::LogView;
use crundi_core::parked::{Act, Parked};
use crundi_theme::T;
use crundi_widgets as w;
use crundi_workbench::parked as pk;
use gpui::*;
use serde_json::{json, Value};

#[derive(Default)]
pub struct View {
    pub parked: bool,
    pub peek: bool,
    /// The pane's height (the card's folds).
    body_h: f32,
    focus: Option<FocusHandle>,
    /// Why the last resume was refused (the card's alert line).
    error: Option<String>,
}

/// The chat's parked item in the projects' terminals (None: live).
pub fn item(cx: &App, chat: &str) -> Option<Value> {
    crundi_shell::stores(cx).projects.read(cx).terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(chat)
        && t.get("kind").and_then(|k| k.as_str()) == Some("parked")
        && t.get("paneKind").and_then(|k| k.as_str()).unwrap_or("ui") == "ui").cloned()
}

/// The card's fold for the pane's height: 0 whole, 1 short (at most 329), 2 tiny (at most 209), as the web's.
pub fn variant(h: f32) -> u8 { w::parked_card::fold(h) }

/// The projects changed: parked or live again (Peek and the busy look go).
pub fn follow(v: &mut LogView, cx: &mut Context<LogView>) {
    let chat = v.chat(cx);
    let parked = item(cx, &chat).is_some();
    if parked == v.ui.parked.parked { return; }
    v.ui.parked.parked = parked;
    v.ui.parked.error = None;
    v.store.update(cx, |st, _| st.log.park_busy.clear());
    if !parked {
        v.ui.parked.peek = false;
        v.store.update(cx, |st, _| st.log.park_preview = false);
        // Live again, whoever resumed it (this card, another client, a call
        // whose answer was lost): subscribe again. The subscription made while
        // it was parked reached no chat, and the log holds the stored preview,
        // so without this the pane would wait for events that never come
        // (3eff8fe8). The server replaces a subscription it already has.
        crundi_shell::resubscribe(cx, &chat);
    } else if v.store.read(cx).conv.entries.is_empty() { load_preview(v, cx); }
    cx.notify();
}

/// The server's refusal of a resume because the pane is live already: the
/// state then says so, and the pane follows it with no words.
fn not_parked(e: &str) -> bool { e.contains("not parked") }

/// Resume chat `id` (mode resume | compact | new), from its card or a send
/// in Peek: the pressed one's echo until the state turns the pane live; a
/// refusal's words in the card, Peek closed. `then` hears the id it is live
/// under, or the words. False: one is under way already (nothing done).
pub fn go(id: &str, mode: &str, cx: &mut App, then: impl FnOnce(Result<String, String>, &mut App) + 'static) -> bool {
    let Some(store) = crate::find(cx, id) else { return false };
    if !store.read(cx).log.park_busy.is_empty() { return false; }
    let m = mode.to_string();
    store.update(cx, |st, cx| { st.log.park_busy = m; cx.notify(); });
    told(id, None, cx);
    let id = id.to_string();
    pk::resume(&id.clone(), mode, cx, move |r, cx| {
        // Done or refused, the card follows the server's state now, not the
        // next push (which a dead event stream may never bring): a resume that
        // went through takes the card away and subscribes again (follow).
        pk::reconcile(cx, move |cx| {
            crate::sync(&crundi_shell::stores(cx), cx);
            if let Err(e) = &r {
                store.update(cx, |st, cx| { st.log.park_busy.clear(); cx.notify(); });
                if !(not_parked(e) && item(cx, &id).is_none()) { told(&id, Some(e.clone()), cx); }
            }
            then(r, cx);
        });
    });
    true
}

/// Something that changes chat `id` (a permission's answer, a choice in
/// the model menu): live, it goes at once; parked (in Peek), the chat is
/// resumed first and `f` hears the id it is live under, or None when the
/// resume was refused (its words are in the card) or one is under way.
pub fn live_then(id: &str, cx: &mut App, f: impl FnOnce(Option<String>, &mut App) + 'static) {
    if item(cx, id).is_none() { return f(Some(id.to_string()), cx); }
    let f = std::rc::Rc::new(std::cell::RefCell::new(Some(f)));
    let f2 = f.clone();
    let started = go(id, "resume", cx, move |r, cx| { if let Some(f) = f2.borrow_mut().take() { f(r.ok(), cx); } });
    if !started { if let Some(f) = f.borrow_mut().take() { f(None, cx); } }
}

/// The card's words (None: clear them); words close Peek. Deferred: a
/// resume may be asked from inside the log's own update (its driver, a key).
fn told(id: &str, e: Option<String>, cx: &mut App) {
    let Some(log) = crate::log_of(cx, id) else { return };
    cx.defer(move |cx| log.update(cx, |v, cx| { if e.is_some() { v.ui.parked.peek = false; } v.ui.parked.error = e; cx.notify(); }));
}

/// The stored conversation, behind the card (asked for once while parked).
fn load_preview(v: &mut LogView, cx: &mut Context<LogView>) {
    if v.store.read(cx).log.park_preview { return; }
    v.store.update(cx, |st, _| st.log.park_preview = true);
    let id = v.chat(cx);
    let store = v.store.clone();
    let path = format!("/api/panes/{id}/preview");
    crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
        let Ok(x) = r else { return };
        if x.get("ok").and_then(|o| o.as_bool()) != Some(true) { return; }
        let msgs = x.get("messages").cloned().unwrap_or(json!([]));
        store.update(cx, |st, cx| st.apply_batch(&[json!({ "type": "ui-history", "id": id, "session": { "id": id, "status": "parked", "state": "idle", "messages": msgs } })], cx));
    });
}

/// Peek on (the composer takes the keyboard) or off (the card again).
fn peek(v: &mut LogView, on: bool, window: &mut Window, cx: &mut Context<LogView>) {
    if on && !can_peek(v, cx) { return; }
    v.ui.parked.peek = on;
    let id = v.chat(cx);
    if on {
        let h = v.ui.parked.focus.get_or_insert_with(|| cx.focus_handle()).clone();
        window.focus(&h, cx);
        // The box takes the keyboard once the composer is drawn (the web's parkedFocus).
        cx.defer_in(window, move |_, window, cx| if let Some(c) = crate::composer_of(cx, &id) { c.update(cx, |c, cx| c.focus_box(window, cx)); });
    }
    cx.notify();
}

/// Peek only where there is something to read: the stored transcript is in.
fn can_peek(v: &LogView, cx: &App) -> bool { !v.store.read(cx).conv.entries.is_empty() }

/// The card's model, Peek offered only with the transcript in.
fn card_model(v: &LogView, it: &Value, cx: &App) -> Parked {
    let mut m = pk::model(it);
    m.peek = m.peek && can_peek(v, cx);
    m
}

pub fn state(v: &LogView, cx: &App) -> Value {
    let chat = v.chat(cx);
    let Some(it) = item(cx, &chat) else { return Value::Null };
    let m = card_model(v, &it, cx);
    let busy = v.store.read(cx).log.park_busy.clone();
    json!({ "peek": v.ui.parked.peek, "why": m.why, "when": m.when, "what": m.what, "long": m.long, "primary": m.primary.key(),
        "actions": m.actions.iter().map(|a| a.key()).collect::<Vec<_>>(), "canPeek": m.peek, "strip": m.strip,
        "busy": busy, "error": v.ui.parked.error.clone().unwrap_or_default(), "variant": variant(v.ui.parked.body_h),
        "ghost": !can_peek(v, cx), "hidesComposer": v.hides_composer() })
}

pub fn act(name: &str, args: &[String], v: &mut LogView, window: &mut Window, cx: &mut Context<LogView>) -> Option<Value> {
    match name {
        "peek" => peek(v, args.first().is_some_and(|a| a == "on"), window, cx),
        "park-resume" => { let mode = args.first().cloned().unwrap_or_else(|| "resume".into()); let id = v.chat(cx); go(&id, &mode, cx, |_, _| {}); }
        "park-dismiss" => { v.ui.parked.error = None; cx.notify(); }
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

/// A parked chat: what is behind, and the card at its foot; or (Peek) the
/// log whole with the peek strip at its foot, over the composer. A live
/// chat's log as it is.
pub fn wrap(v: &mut LogView, log: AnyElement, _window: &mut Window, cx: &mut Context<LogView>) -> AnyElement {
    if !v.ui.parked.parked { return log; }
    let chat = v.chat(cx);
    let Some(it) = item(cx, &chat) else { return log };
    let m = card_model(v, &it, cx);
    let me = cx.entity().downgrade();
    let measure = canvas(move |bd, _, cx| {
        let h = f32::from(bd.size.height);
        let me = me.clone();
        cx.defer(move |cx| { let _ = me.update(cx, |v, cx| if (v.ui.parked.body_h - h).abs() > 0.5 { v.ui.parked.body_h = h; cx.notify(); }); });
    }, |_, _, _, _| {}).absolute().size_full();
    let base = div().relative().flex_1().min_w_0().min_h_0().w_full().flex().flex_col().child(measure);
    if v.ui.parked.peek {
        let strip = w::peek_strip("pk-strip", &m).on_hide({ let me = cx.entity().downgrade(); move |window, cx| { let _ = me.update(cx, |v, cx| peek(v, false, window, cx)); } });
        let fh = v.ui.parked.focus.get_or_insert_with(|| cx.focus_handle()).clone();
        return base.track_focus(&fh)
            .on_key_down(cx.listener(|v, ev: &KeyDownEvent, w, cx| if ev.keystroke.key == "escape" { peek(v, false, w, cx); cx.stop_propagation(); }))
            .child(div().relative().flex_1().min_h_0().w_full().flex().flex_col().child(log))
            .child(div().flex_none().w_full().bg(v.ground()).child(strip))
            .into_any_element();
    }
    let busy = pk::act_of(&v.store.read(cx).log.park_busy);
    let (a, p, d) = (chat.clone(), cx.entity().downgrade(), cx.entity().downgrade());
    let card = w::parked_card("pk-card", &m).height(v.ui.parked.body_h).busy(busy).error(v.ui.parked.error.clone())
        .on_act(move |act: Act, _, cx| { go(&a, act.key(), cx, |_, _| {}); })
        .on_peek(move |window, cx| { let _ = p.update(cx, |v, cx| peek(v, true, window, cx)); })
        .on_dismiss(move |_, cx| { let _ = d.update(cx, |v, cx| { v.ui.parked.error = None; cx.notify(); }); });
    let behind = can_peek(v, cx).then_some(log);
    base.child(w::parked_behind("pk-behind", behind, v.ground()))
        .child(div().flex_none().w_full().px(T::S_2).pb(T::S_2).child(card))
        .into_any_element()
}

#[cfg(test)]
mod tests {
    /// The web's container queries: max-height 329 and 209.
    #[::core::prelude::v1::test]
    fn size_variants() {
        assert_eq!(super::variant(700.), 0);
        assert_eq!(super::variant(330.), 0);
        assert_eq!(super::variant(329.), 1);
        assert_eq!(super::variant(210.), 1);
        assert_eq!(super::variant(209.), 2);
    }
}
