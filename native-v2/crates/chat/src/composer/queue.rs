//! 2.9: queueing what is typed while Claude is busy (the web's cc-queue,
//! recallQueued). Sent while the chat works: handed over at once (the
//! server holds it; its slot is the conversation's, crundi_core::chat::Slot)
//! in the slate drawer. Sent while it needs input: held here (the dashed
//! drawer), going out as ONE message the moment it no longer needs input;
//! an exited chat's held lines go back into the box. Held lines are kept
//! with the drafts (a restart puts them in the box). A click on either
//! drawer, or ↑ on the box's first row, takes everything still waiting back
//! into the box.

use super::Composer;
use crundi_core::{api::ApiError, chat::{self as cchat, Handed}};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

#[derive(Default)]
pub struct State {
    /// The lines held while the chat needs input, one per send.
    pub held: Vec<String>,
}

/// Sent while the chat needs input: held.
pub fn hold(c: &mut Composer, text: String, cx: &mut Context<Composer>) {
    c.queue.held.push(text);
    sync_held(c, cx);
    cx.notify();
}

fn sync_held(c: &Composer, cx: &mut App) {
    super::drafts::set_held(cx, &c.id, &c.queue.held.join("\n"));
}

/// The chat's state now: held lines go out once it no longer needs input
/// (into the box if it exited).
pub fn on_state(c: &mut Composer, st: &str, cx: &mut Context<Composer>) {
    if c.queue.held.is_empty() || st == "needs-input" { return; }
    let text = std::mem::take(&mut c.queue.held).join("\n");
    sync_held(c, cx);
    if st == "exited" { c.give_back(&text, cx); } else { c.post(text, true, cx); }
}

/// Each message that can still be taken back, once by its server id.
fn recallable(c: &Composer) -> Vec<(String, String)> {
    let mut conv = cchat::Conversation::default();
    conv.slots = c.meta.slots.clone();
    conv.recallable()
}

fn handed(c: &Composer) -> Option<(Handed, String)> {
    let mut conv = cchat::Conversation::default();
    conv.slots = c.meta.slots.clone();
    conv.handed()
}

/// ↑ in the box: on its first row with nothing selected, takes back.
pub fn up(c: &mut Composer, window: &mut Window, cx: &mut Context<Composer>) -> bool {
    if c.queue.held.is_empty() && recallable(c).is_empty() { return false; }
    let (text, r) = { let st = c.input.read(cx); (st.value().to_string(), st.selected_range()) };
    if r.start != r.end { return false; }
    let at = r.start.min(text.len());
    if text.get(..at).is_some_and(|b| b.contains('\n')) { return false; }
    take_back(c, window, cx)
}

/// Take back: the held lines at once, and every recallable handed-over
/// message (POST /cancel-queued each); then the box holds the cancelled
/// texts, the held text, then its own. False: nothing to take back.
pub fn take_back(c: &mut Composer, _window: &mut Window, cx: &mut Context<Composer>) -> bool {
    let held = std::mem::take(&mut c.queue.held).join("\n");
    sync_held(c, cx);
    let recall = recallable(c);
    if held.is_empty() && recall.is_empty() { return false; }
    if recall.is_empty() { taken_back(c, vec![], held, None, cx); return true; }
    cx.notify();
    let Some(api) = crundi_shell::api(cx) else { return true };
    let id = c.id.clone();
    let stubs: Vec<Option<Value>> = recall.iter().map(|_| crundi_core::driver::take_stub("cancel-queued")).collect();
    let me = cx.entity().downgrade();
    crundi_shell::run(cx, move || {
        recall.into_iter().zip(stubs).map(|((uuid, text), stub)| {
            let r = match stub { Some(v) => Ok(v), None => api.post(&format!("/api/ui-sessions/{id}/cancel-queued"), &json!({ "uuid": uuid })) };
            let r = match r {
                Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(false) => Err(v.get("error").and_then(|e| e.as_str()).filter(|e| !e.is_empty()).unwrap_or("Could not take it back").to_string()),
                Ok(v) => Ok(v.get("cancelled").and_then(|c| c.as_bool()).unwrap_or(false)),
                Err(ApiError::Status(404, _)) => Err("Taking back is not supported by this server".into()),
                Err(e) => Err(e.to_string()),
            };
            (uuid, text, r)
        }).collect::<Vec<_>>()
    }, move |results, cx| {
        let _ = me.update(cx, |c, cx| {
            let mut cancelled = vec![];
            let mut error = None;
            c.store.update(cx, |s, cx| s.edit_conv(|conv| {
                for (uuid, text, r) in results {
                    match r {
                        Ok(true) => { conv.slots.retain(|x| x.uuid != uuid); cancelled.push(text); }
                        // Too late: the CLI has it (no error).
                        Ok(false) => { if let Some(x) = conv.slots.iter_mut().find(|x| x.uuid == uuid) { x.state = "started".into(); } }
                        Err(e) => { error.get_or_insert(e); }
                    }
                }
            }, cx));
            taken_back(c, cancelled, held, error, cx);
        });
    });
    true
}

fn taken_back(c: &mut Composer, cancelled: Vec<String>, held: String, error: Option<String>, cx: &mut Context<Composer>) {
    if let Some(e) = &error { c.push_error(e, cx); }
    if cancelled.is_empty() && held.is_empty() { cx.notify(); return; }
    let new = cchat::taken_back(&cancelled, &held, &c.text(cx));
    let me = cx.entity();
    cx.defer(move |cx| super::in_window(cx, move |window, cx| me.update(cx, |c, cx| { c.set_text(&new, window, cx); c.focus_box(window, cx); })));
}

/// The handed-over drawer's words, by its slots (the first that applies).
fn handed_words(h: &Handed) -> (&'static str, &'static str, &'static str, &'static str, &'static str) {
    match h {
        Handed::Recallable => ("Sending", "not read yet", "Click or press ↑ to take it back", "Click to edit — brings it back to the message box", "recallable"),
        Handed::Started => ("Sent", "Claude is reading it", "Claude is reading this one — too late to edit", "Claude has this one; it joins the conversation as it is read", "started"),
        Handed::Waiting => ("Sent", "waiting for Claude to pick it up", "Waiting for the session to confirm", "Claude has this one; it joins the conversation as it is read", "waiting"),
    }
}

/// Four lines at most are shown; more and the hint says it is trimmed.
fn trimmed(body: &str) -> bool { body.lines().count() > 4 }

/// The two drawers above the box: handed over on top, held under it.
pub fn render(c: &mut Composer, cx: &mut Context<Composer>) -> Option<AnyElement> {
    let h = handed(c);
    if h.is_none() && c.queue.held.is_empty() { return None; }
    let fs = c.fs();
    // (Where the first one is, for Mini: it walks along its top.)
    let mut spot = c.spot("queue", cx);
    let mut col = div().flex().flex_col().gap(crundi_theme::T::SP_6).w_full();
    if let Some((h, body)) = h {
        let (label, note, hint, tip, _) = handed_words(&h);
        let hint = if trimmed(&body) { format!("Shown trimmed · {hint}") } else { hint.to_string() };
        let recallable = h == Handed::Recallable;
        let d = w::queue_drawer("q-sent", w::Drawer { held: false, label: label.into(), note: note.into(), body: body.into(), hint: hint.into(), tip: tip.into(), clickable: recallable }, fs).relative().children(spot.take());
        col = col.child(if recallable { d.on_click(cx.listener(|this, _, window, cx| { take_back(this, window, cx); })) } else { d });
    }
    if !c.queue.held.is_empty() {
        let n = c.queue.held.len();
        let body = c.queue.held.join("\n");
        let hint = if trimmed(&body) { "Shown trimmed · Click or press ↑ to take it back" } else { "Click or press ↑ to take it back" };
        let note = if n == 1 { "1 line · as one message, at the next tool call".to_string() } else { format!("{n} lines · as one message, at the next tool call") };
        col = col.child(w::queue_drawer("q-held", w::Drawer { held: true, label: "Sending".into(), note: note.into(), body: body.into(), hint: hint.into(),
            tip: "Click to edit — brings every queued line back to the message box".into(), clickable: true }, fs)
            .relative().children(spot.take())
            .on_click(cx.listener(|this, _, window, cx| { take_back(this, window, cx); })));
    }
    Some(w::layer(col).into_any_element())
}

/// The drawers as Mini counts them (the web's queueSig): how many, their
/// text's length, its lines.
pub(crate) fn sig(c: &Composer) -> (usize, usize, usize) {
    let mut out = (0, 0, 0);
    let mut add = |t: &str| { out.0 += 1; out.1 += t.chars().count(); out.2 += if t.is_empty() { 0 } else { t.split('\n').count() }; };
    if let Some((_, body)) = handed(c) { add(&body); }
    if !c.queue.held.is_empty() { add(&c.queue.held.join("\n")); }
    out
}

/// take-back: as a click on a drawer.
pub fn test_ui(c: &mut Composer, name: &str, _args: &[String], window: &mut Window, cx: &mut Context<Composer>) -> Option<Value> {
    match name {
        "take-back" => { take_back(c, window, cx); Some(json!({ "ok": true })) }
        _ => None,
    }
}

/// qSent, qSentKind (recallable | started | waiting), qHeld, qHeldN.
pub fn state(c: &Composer, _cx: &App) -> Value {
    let (sent, kind) = handed(c).map(|(h, b)| (b, handed_words(&h).4)).unwrap_or_default();
    json!({ "qSent": sent, "qSentKind": kind, "qHeld": c.queue.held.join("\n"), "qHeldN": c.queue.held.len() })
}
