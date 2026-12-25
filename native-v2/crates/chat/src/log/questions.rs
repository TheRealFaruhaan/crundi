//! 2.13: question cards (the web's questionNode: AskUserQuestion, one or
//! several questions, multi-select, a note under a choice, Other, Submit,
//! Dismiss, an orphaned card) and permission cards (permissionNode: Allow,
//! Allow always, Deny; escalated: who decides; answered: the tool and its
//! tag).
//!
//! The rules are crundi_core::questions. Each open card's picks are the
//! chat's (`Shared::cards`, the same in a pane and a bubble), kept as the
//! card's answer draft (crundi_core::drafts, per server, in the saved
//! settings) so a half-answered card outlives a restart. Each log keeps the
//! card's text boxes and the radios' focus (`View`). Submit / Dismiss post
//! `respond`, or `answer-closed` for an orphaned card; the card shows its
//! answer at once.

use super::LogView;
use crate::store::{ChatStore, Row};
use crundi_core::{drafts::Drafts, questions::{self as q, Pick, Q}, store as saved};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::collections::HashMap;

/// One open card: its questions, the picks (one per question) and the
/// question on show (`at`: one at a time, "2 of 3").
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Card { pub qs: Vec<Q>, pub picks: Vec<Pick>, pub at: usize }

impl Card {
    fn new(qs: Vec<Q>, mut picks: Vec<Pick>) -> Card { picks.resize(qs.len(), Pick::default()); Card { qs, picks, at: 0 } }
    /// The question on show's answer waits for Send: a multi-select, a note
    /// open, or words in "Something else" (a single choice sends at once).
    pub fn send_shown(&self) -> bool {
        let (Some(qq), Some(p)) = (self.qs.get(self.at), self.picks.get(self.at)) else { return false };
        !q::answer_of(p).is_empty() && (qq.multi || !p.note_opt.is_empty() || !p.other.is_empty())
    }
    pub fn can(&self) -> bool { q::can_submit(&self.qs, &self.picks) }
    fn label(&self, qi: usize, oi: usize) -> String { self.qs.get(qi).and_then(|x| x.options.get(oi)).map(|o| o.label.clone()).unwrap_or_default() }
}

/// A card's text boxes (Other, the note, per question) and its radios' focus.
struct CardUi { other: Vec<Entity<w::InputState>>, note: Vec<Entity<w::InputState>>, radios: Vec<Vec<FocusHandle>>, _subs: Vec<Subscription> }

#[derive(Default)]
pub struct View { ui: HashMap<String, CardUi>, pub dropping: std::collections::HashSet<String> }

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }

fn now_ms() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) }

// ─── The answer drafts (per server) ───

#[derive(Default)]
struct QDrafts { server: String, d: Drafts }
impl Global for QDrafts {}

fn server(cx: &App) -> String { crundi_shell::api(cx).map(|a| a.base().to_string()).unwrap_or_default() }

fn drafts(cx: &mut App) -> &mut Drafts {
    let sv = server(cx);
    let g = cx.default_global::<QDrafts>();
    if g.server != sv {
        g.server = sv.clone();
        g.d = Drafts::from_saved(saved::load().drafts.get(&sv).unwrap_or(&Value::Null));
        g.d.prune(now_ms());
    }
    &mut g.d
}

/// A card's picks changed (None: answered, or nothing picked): in memory,
/// and this card's key in the saved settings at once.
fn save_draft(cx: &mut App, chat: &str, entry: &str, picks: Option<Value>, at: usize) {
    let now = now_ms();
    drafts(cx).set_answer_at(chat, entry, picks.clone(), at, now);
    let sv = server(cx);
    if sv.is_empty() { return; }
    saved::update(|st| {
        let mut d = Drafts::from_saved(st.drafts.get(&sv).unwrap_or(&Value::Null));
        d.set_answer_at(chat, entry, picks, at, now);
        st.drafts.insert(sv, d.to_saved());
    });
}

fn picks_value(k: &Card) -> Option<Value> { (!q::blank(&k.picks)).then(|| q::to_value(&k.picks)) }

/// The batch changed these entries: a card for each open question (its
/// picks from the draft), none for an answered one.
pub fn follow(st: &mut ChatStore, ids: &[String], cx: &mut Context<ChatStore>) {
    let chat = st.id.clone();
    for id in ids {
        let Some(p) = st.conv.position(id) else { continue };
        let e = &st.conv.entries[p];
        if s(e, "kind") != "question" { continue; }
        if !q::open(&s(e, "status")) {
            if st.log.cards.remove(id).is_some() { save_draft(cx, &chat, id, None, 0); }
            continue;
        }
        let qs = q::parse(e.get("input").unwrap_or(&Value::Null));
        if st.log.cards.get(id).is_some_and(|k| k.qs == qs) { continue; }
        let picks = drafts(cx).answer(&chat, id).map(|d| q::from_value(d, &qs)).unwrap_or_default();
        let at = drafts(cx).answer_at(&chat, id);
        let mut k = Card::new(qs, picks);
        if at < k.qs.len() { k.at = at; }
        st.log.cards.insert(id.clone(), k);
    }
}

// ─── Editing a card ───

fn ensure_ui(v: &mut LogView, entry: &str, window: &mut Window, cx: &mut Context<LogView>) {
    if v.ui.questions.ui.contains_key(entry) { return; }
    let Some(k) = v.store.read(cx).log.cards.get(entry).cloned() else { return };
    let mut subs = vec![];
    let (mut other, mut note) = (vec![], vec![]);
    for (qi, p) in k.picks.iter().enumerate() {
        let (o, n) = (p.other.clone(), p.note.clone());
        let os = cx.new(|cx| { let mut st = w::InputState::new(window, cx).placeholder("Something else"); st.set_value(o, window, cx); st });
        let ns = cx.new(|cx| { let mut st = w::InputState::new(window, cx).placeholder("Note for Claude about this choice"); st.set_value(n, window, cx); st });
        let e1 = entry.to_string();
        subs.push(cx.subscribe_in(&os, window, move |this: &mut LogView, st, ev: &w::InputEvent, window, cx| match ev {
            w::InputEvent::Change => { let t = st.read(cx).value().to_string(); edit(this, &e1, window, cx, |k| { if let Some(p) = k.picks.get_mut(qi) { q::type_other(p, &t); } }); }
            w::InputEvent::PressEnter { .. } => { if !st.read(cx).value().trim().is_empty() { next(this, &e1, window, cx); } }
            _ => {}
        }));
        let e2 = entry.to_string();
        subs.push(cx.subscribe_in(&ns, window, move |this: &mut LogView, st, ev: &w::InputEvent, window, cx| match ev {
            w::InputEvent::Change => { let t = st.read(cx).value().to_string(); edit(this, &e2, window, cx, |k| { if let Some(p) = k.picks.get_mut(qi) { p.note = t; } }); }
            w::InputEvent::PressEnter { .. } => next(this, &e2, window, cx),
            _ => {}
        }));
        subs.extend(w::watch_focus(&os.focus_handle(cx), window, cx));
        subs.extend(w::watch_focus(&ns.focus_handle(cx), window, cx));
        other.push(os);
        note.push(ns);
    }
    let radios = k.qs.iter().map(|x| (0..x.options.len()).map(|_| cx.focus_handle()).collect()).collect();
    v.ui.questions.ui.insert(entry.to_string(), CardUi { other, note, radios, _subs: subs });
}

/// A change to a card's picks: the boxes follow (a pick clears Other…), the
/// draft is saved, the card is measured again (a note row opens or closes).
fn edit(v: &mut LogView, entry: &str, window: &mut Window, cx: &mut Context<LogView>, f: impl FnOnce(&mut Card)) {
    let chat = v.chat(cx);
    let Some(mut k) = v.store.read(cx).log.cards.get(entry).cloned() else { return };
    f(&mut k);
    if let Some(ui) = v.ui.questions.ui.get(entry) {
        for (i, p) in k.picks.iter().enumerate() {
            for (st, want) in [(ui.other.get(i), &p.other), (ui.note.get(i), &p.note)] {
                if let Some(st) = st { if st.read(cx).value().as_ref() != want.as_str() { let t = want.clone(); st.update(cx, |st, cx| st.set_value(t, window, cx)); } }
            }
        }
    }
    let saved = picks_value(&k);
    let at = k.at;
    let e = entry.to_string();
    v.store.update(cx, |st, cx| { st.log.cards.insert(e.clone(), k); st.remeasure(&e); cx.notify(); });
    save_draft(cx, &chat, entry, saved, at);
}

/// A press on a choice (or its number): a multi-select toggles it; a single
/// choice picks it and goes on to the next question (or sends), unless a
/// note is open, which moves to it and waits for Send.
fn do_pick(v: &mut LogView, entry: &str, qi: usize, oi: usize, window: &mut Window, cx: &mut Context<LogView>) {
    let mut go = false;
    edit(v, entry, window, cx, |k| {
        let l = k.label(qi, oi);
        if let (Some(qq), Some(p)) = (k.qs.get(qi).cloned(), k.picks.get_mut(qi)) {
            let had_note = !p.note_opt.is_empty();
            q::pick(&qq, p, &l);
            go = !qq.multi && !had_note;
        }
    });
    if go { next(v, entry, window, cx); return; }
    if let Some(h) = v.ui.questions.ui.get(entry).and_then(|u| u.radios.get(qi)).and_then(|r| r.get(oi)) { h.focus(window, cx); }
}

/// Send (or a single choice, or Enter): on to the next question, or the
/// answers sent after the last.
fn next(v: &mut LogView, entry: &str, window: &mut Window, cx: &mut Context<LogView>) {
    let Some(k) = v.store.read(cx).log.cards.get(entry).cloned() else { return };
    let Some(p) = k.picks.get(k.at) else { return };
    if q::answer_of(p).is_empty() { return; }
    if k.at + 1 < k.qs.len() { go_to(v, entry, k.at + 1, window, cx); return; }
    answer(v, entry, false, cx);
}

/// Back, or on: the question on show, the first choice's key focused when
/// the card had the keys.
fn go_to(v: &mut LogView, entry: &str, at: usize, window: &mut Window, cx: &mut Context<LogView>) {
    let had = v.ui.questions.ui.get(entry).is_some_and(|u| u.radios.iter().flatten().any(|h| h.is_focused(window)));
    edit(v, entry, window, cx, |k| k.at = at);
    if had { if let Some(h) = v.ui.questions.ui.get(entry).and_then(|u| u.radios.get(at)).and_then(|r| r.first()) { h.focus(window, cx); } }
}

/// The choice an arrow lands on: the next (or previous), wrapping.
fn wrap(oi: i32, d: i32, n: i32) -> usize { (((oi + d) % n + n) % n) as usize }

/// ↑ ↓ move the focus between the choices, wrapping (the choice is made by
/// Space, Enter, a press or its number).
fn do_move(v: &mut LogView, entry: &str, qi: usize, oi: i32, d: i32, window: &mut Window, cx: &mut Context<LogView>) {
    let n = v.store.read(cx).log.cards.get(entry).and_then(|k| k.qs.get(qi)).map(|x| x.options.len() as i32).unwrap_or(0);
    if n == 0 { return; }
    if let Some(h) = v.ui.questions.ui.get(entry).and_then(|u| u.radios.get(qi)).and_then(|r| r.get(wrap(oi, d, n))) { h.focus(window, cx); }
}

/// The keys the newest waiting question takes while its chat has them and
/// no text box does: a digit picks that choice, Esc skips. True: taken.
pub fn key(v: &mut LogView, key: &str, window: &mut Window, cx: &mut Context<LogView>) -> bool {
    let Some(entry) = v.store.read(cx).conv.entries.iter().rev().find(|e| s(e, "kind") == "question" && q::open(&s(e, "status"))).map(|e| s(e, "id")) else { return false };
    if key == "escape" { answer(v, &entry, true, cx); return true; }
    let Some(n) = key.parse::<usize>().ok().filter(|n| (1..=9).contains(n)) else { return false };
    let Some(k) = v.store.read(cx).log.cards.get(&entry).cloned() else { return false };
    if k.qs.get(k.at).is_none_or(|x| x.options.len() < n) { return false; }
    ensure_ui(v, &entry, window, cx);
    do_pick(v, &entry, k.at, n - 1, window, cx);
    true
}

/// Whether the focus is on a choice of a card (its keys are the card's).
pub fn on_choice(v: &LogView, window: &Window) -> bool { v.ui.questions.ui.values().any(|u| u.radios.iter().flatten().any(|h| h.is_focused(window))) }

fn do_note(v: &mut LogView, entry: &str, qi: usize, oi: usize, window: &mut Window, cx: &mut Context<LogView>) {
    ensure_ui(v, entry, window, cx);
    edit(v, entry, window, cx, |k| { let l = k.label(qi, oi); if let (Some(qq), Some(p)) = (k.qs.get(qi).cloned(), k.picks.get_mut(qi)) { q::open_note(&qq, p, &l); } });
    if let Some(st) = v.ui.questions.ui.get(entry).and_then(|u| u.note.get(qi).cloned()) { st.update(cx, |s, cx| s.focus(window, cx)); }
}

fn do_note_remove(v: &mut LogView, entry: &str, qi: usize, window: &mut Window, cx: &mut Context<LogView>) {
    edit(v, entry, window, cx, |k| { if let Some(p) = k.picks.get_mut(qi) { q::remove_note(p); } });
}

// ─── Answering ───

/// Submit (or Enter in Other) and Dismiss: a live question to `respond`, an
/// orphaned one to `answer-closed`. The card shows its answer at once and
/// its draft goes. A refused `respond` puts the card back with the chat's
/// error line; a refused `answer-closed` adds an error entry under it.
fn answer(v: &mut LogView, entry: &str, dismiss: bool, cx: &mut Context<LogView>) {
    let chat = v.chat(cx);
    let store = v.store.clone();
    let Some(k) = store.read(cx).log.cards.get(entry).cloned() else { return };
    if !dismiss && !k.can() { return; }
    let Some(p) = store.read(cx).conv.position(entry) else { return };
    let prev = store.read(cx).conv.entries[p].clone();
    let status = s(&prev, "status");
    if !q::open(&status) { return; }
    let input = prev.get("input").cloned().unwrap_or(json!({}));
    let orphaned = q::orphaned(&status);
    let (patch, body) = if orphaned {
        let answers = if dismiss { json!({}) } else { q::answers(&k.qs, &k.picks) };
        let text = if dismiss { String::new() } else { q::closed_text(&k.qs, &k.picks) };
        let mut ai = input.clone();
        ai["answers"] = answers.clone();
        (json!({ "status": "answered-late", "answeredInput": ai }), json!({ "entryId": entry, "answers": answers, "text": text }))
    } else if dismiss {
        (json!({ "status": "denied" }), json!({ "requestId": s(&prev, "requestId"), "behavior": "deny", "message": "The user dismissed the question." }))
    } else {
        let upd = q::updated_input(&input, &k.qs, &k.picks);
        (json!({ "status": "allowed", "answeredInput": upd.clone() }), json!({ "requestId": s(&prev, "requestId"), "behavior": "allow", "updatedInput": upd }))
    };
    let keep = picks_value(&k);
    super::shared::local(&store, json!({ "type": "patch", "id": entry, "patch": patch }), cx);
    super::shared::set_error(&store, String::new(), cx);
    v.ui.questions.ui.remove(entry);
    save_draft(cx, &chat, entry, None, 0);
    let path = format!("/api/ui-sessions/{chat}/{}", if orphaned { "answer-closed" } else { "respond" });
    let id = entry.to_string();
    crundi_shell::call(cx, move |api| api.post(&path, &body), move |r, cx| {
        let err = match r {
            Err(e) if orphaned && e == "Not supported by this server" => Some("Answering an old question is not supported by this server".to_string()),
            Ok(x) if x.get("ok").and_then(|o| o.as_bool()) == Some(false) => Some(x.get("error").and_then(|e| e.as_str()).unwrap_or("The answer was not taken").to_string()),
            Ok(_) => None,
            Err(e) => Some(e),
        };
        let Some(err) = err else { return };
        if !orphaned {
            // The card back as it was, its picks and draft with it.
            save_draft(cx, &chat, &id, keep, k.at);
            let back = json!({ "status": s(&prev, "status"), "answeredInput": Value::Null });
            super::shared::local(&store, json!({ "type": "patch", "id": id, "patch": back }), cx);
            super::shared::set_error(&store, err, cx);
        } else {
            // The server could not pass it on: an error entry under the card.
            let n = store.update(cx, |st, _| { st.log.local_errors += 1; st.log.local_errors });
            super::shared::local(&store, json!({ "type": "entry", "entry": { "id": format!("local-q-error-{n}"), "kind": "error", "text": err } }), cx);
        }
    });
}

/// A permission card's Allow / Allow always / Deny.
fn respond(store: &Entity<ChatStore>, request_id: String, behavior: &str, always: bool, cx: &mut App) {
    let chat = store.read(cx).id.clone();
    let mut body = json!({ "requestId": request_id, "behavior": behavior });
    if always { body["always"] = json!(true); }
    let store = store.clone();
    // Parked (an answer in Peek): resumed first, then it goes (parked::live_then).
    super::parked::live_then(&chat, cx, move |live, cx| {
    let Some(chat) = live else { return };
    crundi_shell::call(cx, move |api| api.post(&format!("/api/ui-sessions/{chat}/respond"), &body), move |r, cx| {
        // Refused (an error, or the server's ok: false): the chat's alert line.
        let err = match r {
            Err(e) => Some(e),
            Ok(x) if x.get("ok").and_then(|o| o.as_bool()) == Some(false) => Some(x.get("error").and_then(|e| e.as_str()).unwrap_or("The answer was not taken").to_string()),
            Ok(_) => None,
        };
        if let Some(e) = err { store.update(cx, |s, cx| s.alert(e, None, cx)); }
    });
    });
}

// ─── The driver ───

/// The latest question card as the driver sees it.
pub fn state(v: &LogView, cx: &App) -> Value {
    let st = v.store.read(cx);
    let Some(e) = st.conv.entries.iter().rev().find(|e| s(e, "kind") == "question") else { return Value::Null };
    let id = s(e, "id");
    let status = s(e, "status");
    let card = st.log.cards.get(&id);
    let d = q::done(e);
    json!({ "entry": id, "status": status, "open": q::open(&status), "orphaned": q::orphaned(&status),
        "can": card.map(|k| k.can()).unwrap_or(false), "picks": card.map(|k| q::to_value(&k.picks)).unwrap_or(Value::Null),
        "questions": card.map(|k| k.qs.len()).unwrap_or(0), "at": card.map(|k| k.at).unwrap_or(0), "send": card.is_some_and(|k| k.send_shown()), "tags": d.tags, "notes": d.notes, "dismissed": d.dismissed })
}

/// The driver's actions on the chat's latest open question card
/// (q-pick, q-note, q-note-type, q-note-remove, q-other, q-move, q-submit,
/// q-dismiss) and on its latest pending permission (perm-allow, perm-always, perm-deny).
pub fn act(name: &str, args: &[String], v: &mut LogView, window: &mut Window, cx: &mut Context<LogView>) -> Option<Value> {
    if let Some(b) = name.strip_prefix("perm-") {
        let e = v.store.read(cx).conv.entries.iter().rev().find(|e| s(e, "kind") == "permission" && s(e, "status") == "pending").cloned();
        let Some(e) = e else { return Some(json!({ "ok": false, "error": "no pending permission" })) };
        let store = v.store.clone();
        match b { "allow" => respond(&store, s(&e, "requestId"), "allow", false, cx), "always" => respond(&store, s(&e, "requestId"), "allow", true, cx), _ => respond(&store, s(&e, "requestId"), "deny", false, cx) }
        return Some(json!({ "ok": true }));
    }
    let what = name.strip_prefix("q-")?;
    if !["pick", "note", "note-type", "note-remove", "other", "move", "submit", "dismiss", "back", "next"].contains(&what) { return None; }
    let entry = v.store.read(cx).conv.entries.iter().rev().find(|e| s(e, "kind") == "question" && q::open(&s(e, "status"))).map(|e| s(e, "id"));
    let Some(entry) = entry else { return Some(json!({ "ok": false, "error": "no open question" })) };
    ensure_ui(v, &entry, window, cx);
    let n = |i: usize| args.get(i).and_then(|x| x.parse::<i32>().ok()).unwrap_or(0);
    let t = |i: usize| args.get(i).cloned().unwrap_or_default();
    let qi = n(0).max(0) as usize;
    match what {
        "pick" => do_pick(v, &entry, qi, n(1).max(0) as usize, window, cx),
        "note" => do_note(v, &entry, qi, n(1).max(0) as usize, window, cx),
        "note-type" => { let x = t(1); edit(v, &entry, window, cx, |k| { if let Some(p) = k.picks.get_mut(qi) { p.note = x; } }) }
        "note-remove" => do_note_remove(v, &entry, qi, window, cx),
        "other" => { let x = t(1); edit(v, &entry, window, cx, |k| { if let Some(p) = k.picks.get_mut(qi) { q::type_other(p, &x); } }) }
        "move" => do_move(v, &entry, qi, n(1), n(2), window, cx),
        "submit" => answer(v, &entry, false, cx),
        "next" => next(v, &entry, window, cx),
        "back" => { let at = v.store.read(cx).log.cards.get(&entry).map(|k| k.at).unwrap_or(0); if at > 0 { go_to(v, &entry, at - 1, window, cx); } }
        _ => answer(v, &entry, true, cx),
    }
    Some(json!({ "ok": true }))
}

// ─── Drawing ───

/// A press inside a card's controls stays there (the log's own press would
/// take the keyboard and start a selection).
fn keep<E: InteractiveElement>(el: E) -> E { el.on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation()) }

/// A choice's key (`.cc-q__key`): 32 square, radius 8, `bg3`, mono 14/500
/// `t2`; a multi-select's a box with a `line_2` edge; picked, an `accent`
/// edge and mark.
fn key_box(content: AnyElement, boxed: bool, on: bool) -> Div {
    div().flex_none().flex().items_center().justify_center().size(T::Q_KEY).rounded(T::R_CTL).border_1()
        .border_color(if on { T::accent() } else if boxed { T::line_2() } else { transparent_black() })
        .when(!boxed, |d| d.bg(T::bg3()))
        .text_color(if on { T::accent() } else { T::t2() })
        .font_family(T::MONO_DS).text_size(T::TX_TITLE).font_weight(T::W_500)
        .child(content)
}

/// A question's card (`.cc-card.cc-q`), one question at a time: Back, "2
/// of 3" and the header over the question; each choice a row (its key, the
/// label and its words, a preview, the note's pencil and, open, the note);
/// "Something else" with Skip and Send. Answered: a line per question.
pub fn row(v: &mut LogView, r: &Row, fs: f32, window: &mut Window, cx: &mut Context<LogView>) -> AnyElement {
    let e = &r.shown;
    let status = s(&e.raw, "status");
    if !q::open(&status) { return answered(&e.raw, fs); }
    ensure_ui(v, &e.id, window, cx);
    let frame = || div().flex().flex_col().w_full().min_w_0().p(T::Q_PAD).rounded(T::R_SHEET).border_1().border_color(T::line()).bg(T::bg2());
    let Some(k) = v.store.read(cx).log.cards.get(&e.id).cloned() else { return frame().into_any_element() };
    let Some(ui) = v.ui.questions.ui.get(&e.id) else { return frame().into_any_element() };
    let (others, notes, radios) = (ui.other.clone(), ui.note.clone(), ui.radios.clone());
    let entry = e.id.clone();
    let qi = k.at.min(k.qs.len().saturating_sub(1));
    let Some(qq) = k.qs.get(qi).cloned() else { return frame().into_any_element() };
    let p = k.picks.get(qi).cloned().unwrap_or_default();
    let mut card = frame();
    if q::orphaned(&status) {
        card = card.child(div().mb(T::S_2).text_size(T::TX_DESC * fs).line_height(relative(T::LH)).text_color(T::t2())
            .child("This question outlived the session that asked it. Answering sends your choice as a message."));
    }
    if k.qs.len() > 1 || !qq.header.is_empty() {
        let eb = entry.clone();
        card = card.child(div().flex().items_center().gap(T::S_2).mb(T::S_2).min_h(T::S_5)
            .when(qi > 0, |d| d.child(keep(div().ml(-T::S_2)).child(w::small_button(SharedString::from(format!("qb-{entry}")), "Back", Some(IconName::ChevronLeft), w::Kind::Ghost)
                .on_click(cx.listener(move |this, _, window, cx| go_to(this, &eb, qi - 1, window, cx))))))
            .when(k.qs.len() > 1, |d| d.child(div().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(format!("{} of {}", qi + 1, k.qs.len()))))
            .when(!qq.header.is_empty(), |d| d.child(div().min_w_0().overflow_hidden().text_ellipsis().whitespace_nowrap().text_size(T::TX_META).text_color(T::t3()).child(qq.header.clone()))));
    }
    card = card.child(div().mb(T::S_3).text_size(T::Q_TITLE * fs).font_weight(T::W_600).line_height(relative(1.3)).text_color(T::t1()).child(qq.question.clone()));
    let multi = qq.multi;
    for (oi, o) in qq.options.iter().enumerate() {
        let on = p.chosen.contains(&o.label);
        let note_open = !p.note_opt.is_empty() && p.note_opt == o.label;
        let h = radios.get(qi).and_then(|r| r.get(oi)).cloned().unwrap_or_else(|| cx.focus_handle());
        let ring = w::looks::key_focused(&h, window);
        let hk = h.clone();
        let (e1, e2, e3, e4) = (entry.clone(), entry.clone(), entry.clone(), entry.clone());
        let mark: AnyElement = if multi { w::ico(if on { Ico::CheckSquare } else { Ico::Square }, T::IC).into_any_element() }
            else if on { w::ico(Ico::Check, T::IC).into_any_element() }
            else if oi < 9 { div().child(format!("{}", oi + 1)).into_any_element() } else { div().into_any_element() };
        let body = div().flex().flex_col().flex_1().min_w_0()
            .child(div().text_size(T::Q_LABEL * fs).font_weight(T::W_500).line_height(relative(1.4)).text_color(T::t1()).child(o.label.clone()))
            .when(!o.desc.is_empty(), |d| d.child(div().text_size(T::Q_DESC * fs).line_height(relative(1.45)).text_color(T::t2()).child(o.desc.clone())));
        let pick = keep(div().id(SharedString::from(format!("qo-{entry}-{qi}-{oi}"))))
            .track_focus(&h)
            .relative().flex_1().min_w_0().flex().flex_wrap().items_center().gap(T::S_3).min_h(T::Q_ROW_H).py(T::S_2).cursor_pointer()
            .rounded(T::R_CTL)
            .child(key_box(mark, multi, on))
            .child(body)
            .when(!o.preview.is_empty(), |d| d.child(div().w_full().ml(T::Q_INDENT).px(T::S_3).py(T::S_2).rounded(T::R_CTL).bg(T::bg0())
                .font_family(T::MONO_DS).text_size(T::TX_META * fs).line_height(relative(T::LH)).text_color(T::t2()).child(o.preview.clone())))
            .when(ring, |d| d.child(w::looks::ring_box(T::R_CTL)))
            .on_click(cx.listener(move |this, _, window, cx| do_pick(this, &e1, qi, oi, window, cx)))
            // The keyboard: Space or Enter picks (or toggles); ↑ ↓ move the focus, wrapping.
            .on_key_down(cx.listener(move |this, ev: &KeyDownEvent, window, cx| {
                if !hk.is_focused(window) { return; }
                match ev.keystroke.key.as_str() {
                    "space" | " " | "enter" => do_pick(this, &e4, qi, oi, window, cx),
                    "down" => do_move(this, &e4, qi, oi as i32, 1, window, cx),
                    "up" => do_move(this, &e4, qi, oi as i32, -1, window, cx),
                    _ => return,
                }
                cx.stop_propagation();
            }));
        let mut row = div().flex().flex_wrap().items_center().gap(T::S_1).w_full()
            .when(oi > 0, |d| d.border_t_1().border_color(T::line()))
            .child(pick)
            .child(keep(div().flex_none()).child(w::icon_toggle(SharedString::from(format!("qn-{entry}-{qi}-{oi}")), IconName::Pencil, "Add a note to this choice", note_open)
                .on_click(cx.listener(move |this, _, window, cx| { cx.stop_propagation(); do_note(this, &e2, qi, oi, window, cx); }))));
        if note_open {
            if let Some(ns) = notes.get(qi) {
                let focus = ns.focus_handle(cx);
                row = row.child(keep(div().w_full().flex().items_center().gap(T::S_2).ml(T::Q_INDENT).mb(T::S_2))
                    .child(div().flex_1().min_w_0().child(w::text_box(&focus, w::input(ns), window, cx)))
                    .child(w::row_icon_button(SharedString::from(format!("qnx-{entry}-{qi}")), IconName::X, "Remove the note")
                        .on_click(cx.listener(move |this, _, window, cx| { cx.stop_propagation(); do_note_remove(this, &e3, qi, window, cx); }))));
            }
        }
        card = card.child(row);
    }
    // "Something else" is always there (the tool promises it): Enter sends it.
    let (es, ed) = (entry.clone(), entry.clone());
    let mut other = div().flex().flex_wrap().items_center().gap(T::S_3).w_full().min_h(T::Q_ROW_H)
        .when(!qq.options.is_empty(), |d| d.border_t_1().border_color(T::line()))
        .child(key_box(w::ico(Ico::Pencil, T::IC).into_any_element(), false, false));
    if let Some(os) = others.get(qi) {
        let focus = os.focus_handle(cx);
        let input = w::Input::new(os).appearance(false).text_size(T::Q_LABEL * fs);
        other = other.child(keep(div().flex_1().min_w(px(120.))).child(w::text_box(&focus, input, window, cx)));
    }
    other = other.child(keep(div().flex().items_center().gap(T::S_2).ml_auto())
        .child(w::small_button(SharedString::from(format!("qd-{entry}")), "Skip", None, w::Kind::Ghost).tooltip("Skip this question (Esc)")
            .on_click(cx.listener(move |this, _, _, cx| answer(this, &ed, true, cx))))
        .when(k.send_shown(), |d| d.child(w::small_button(SharedString::from(format!("qs-{entry}")), "Send", None, w::Kind::Primary)
            .on_click(cx.listener(move |this, _, window, cx| next(this, &es, window, cx))))));
    card.child(other).into_any_element()
}

/// An answered question (`.cc-qa-list`): a line per question, its answer
/// (or Skipped, or Answered), its note, "by Cru"; 12.5, 2 apart.
fn answered(raw: &Value, fs: f32) -> AnyElement {
    let ai = raw.get("answeredInput").cloned().unwrap_or(Value::Null);
    let answers = ai.get("answers").cloned().unwrap_or(Value::Null);
    let status = s(raw, "status");
    let mut qs: Vec<String> = q::parse(raw.get("input").unwrap_or(&Value::Null)).into_iter().map(|x| x.question).collect();
    if qs.is_empty() { qs = answers.as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default(); }
    let by_cru = s(raw, "answeredBy") == "cru";
    let mut list = div().flex().flex_col().gap(T::S_05).w_full();
    for qt in qs {
        let a = if status == "denied" { "Skipped".to_string() } else {
            let given = answers.get(&qt).and_then(|x| x.as_str()).unwrap_or("").to_string();
            if !given.is_empty() { given } else if status == "answered-late" { String::new() } else { "Answered".into() }
        };
        let note = ai.pointer(&format!("/annotations/{}/notes", qt.replace('~', "~0").replace('/', "~1"))).and_then(|x| x.as_str()).unwrap_or("").to_string();
        let span = |w: String, c: Hsla| div().min_w_0().text_color(c).child(w);
        list = list.child(div().flex().flex_wrap().gap_x(T::S_2).text_size(T::TX_DESC * fs).line_height(relative(T::LH)).text_color(T::t2())
            .child(span(qt.clone(), T::t2()))
            .when(!a.is_empty(), |d| d.child(span(a.clone(), T::t1())))
            .when(!note.is_empty(), |d| d.child(span(format!("Note: {note}"), T::t2())))
            .when(by_cru, |d| d.child(span("by Cru".into(), T::t3()))));
    }
    list.into_any_element()
}

/// A permission card (the web's permissionNode, `.cc-card.cc-perm`):
/// pending, its title, description and reason, what is allowed (the
/// command, the file or the input), then Allow, Allow always (only with the
/// CLI's suggestions and no suppressAlwaysAllow) and Deny; sent on to whoever
/// decides for a factory, or to the project owner with "Carry on without
/// this"; answered, one line: the tool and the answer, "by Cru", and for a
/// prompt nobody answered what it wanted.
pub fn permission(v: &mut LogView, r: &Row, fs: f32, cx: &mut Context<LogView>) -> AnyElement {
    let e = &r.shown;
    if e.status != "pending" {
        let tag = e.group_summary.trim_end_matches(" by Cru");
        let by = e.group_summary.ends_with(" by Cru");
        return super::kit::ansline(&e.text, tag, by, &e.group, fs);
    }
    let mut c = super::kit::card().child(super::kit::title(e.title.clone(), fs));
    c = super::kit::opt(c, !e.detail.is_empty(), || super::kit::desc(e.detail.clone(), fs));
    c = super::kit::opt(c, !e.note.is_empty(), || super::kit::desc(e.note.clone(), fs));
    c = c.child(super::kit::pre(SharedString::from(format!("pp-{}", e.id)), e.args.clone(), fs, None));
    let tag = e.group_summary.clone();
    if tag == "manager" {
        return c.child(super::kit::desc("Sent to whoever decides for this factory: its Gatekeeper first when it has one, else the manager of their department or the Director. You will see the answer here.", fs)).into_any_element();
    }
    if tag == "escalated" {
        let id = e.group.clone();
        let busy = v.ui.questions.dropping.contains(&e.id);
        let eid = e.id.clone();
        let b = w::disabled(w::small_button(SharedString::from(format!("pc-{}", e.id)), "Carry on without this", None, w::Kind::Default), busy)
            .on_click(cx.listener(move |this, _, _, cx| carry_on(this, eid.clone(), id.clone(), cx)));
        return c.child(super::kit::desc("Sent to the project owner. You will see the answer here.", fs)).child(super::kit::acts().child(b)).into_any_element();
    }
    let store = v.store.clone();
    let btn = |b: gpui_component::button::Button, behavior: &'static str, always: bool, rid: String, store: Entity<ChatStore>| b.on_click(move |_, _, cx| respond(&store, rid.clone(), behavior, always, cx));
    let rid = e.request_id.clone();
    c.child(super::kit::acts()
        .child(btn(w::small_button(SharedString::from(format!("pa-{}", e.id)), "Allow", None, w::Kind::Primary), "allow", false, rid.clone(), store.clone()))
        .when(!e.options.is_empty(), |d| d.child(btn(w::small_button(SharedString::from(format!("pA-{}", e.id)), "Allow always", None, w::Kind::Default), "allow", true, rid.clone(), store.clone())))
        .child(btn(w::small_button(SharedString::from(format!("pd-{}", e.id)), "Deny", None, w::Kind::Danger), "deny", false, rid.clone(), store.clone())))
        .into_any_element()
}

/// "Carry on without this": the escalated ask withdrawn (Claude is told the
/// collaborator took it back); the button stays off unless that failed.
fn carry_on(v: &mut LogView, entry: String, approval: String, cx: &mut Context<LogView>) {
    if !v.ui.questions.dropping.insert(entry.clone()) { return; }
    cx.notify();
    let me = cx.entity().downgrade();
    let body = json!({ "id": approval });
    crundi_shell::call(cx, move |api| api.post("/api/collab/cancel", &body), move |r, cx| {
        if r.is_err() { let _ = me.update(cx, |this, cx| { this.ui.questions.dropping.remove(&entry); cx.notify(); }); }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn arrows_wrap() {
        assert_eq!(wrap(1, 1, 2), 0);
        assert_eq!(wrap(0, -1, 2), 1);
    }

    #[::core::prelude::v1::test]
    fn a_card_from_its_draft() {
        let qs = q::parse(&json!({ "questions": [
            { "question": "A?", "options": [{ "label": "x" }, { "label": "y" }] },
            { "question": "B?", "multiSelect": true, "options": [{ "label": "u" }, { "label": "v" }] },
        ] }));
        let mut k = Card::new(qs.clone(), vec![]);
        assert!(picks_value(&k).is_none() && !k.can());
        let (q0, l) = (k.qs[0].clone(), k.label(0, 1));
        q::pick(&q0, &mut k.picks[0], &l);
        q::type_other(&mut k.picks[1], "mine");
        assert!(k.can());
        let back = Card::new(qs.clone(), q::from_value(&picks_value(&k).unwrap(), &qs));
        assert_eq!(back.picks, k.picks);
    }
}
