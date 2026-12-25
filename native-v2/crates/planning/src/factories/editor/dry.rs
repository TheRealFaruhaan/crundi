//! The Dry run (DryRun.jsx): the flow walked by hand, without Claude. Every step is the server's (POST
//! /api/factories/dry-run): the client keeps the state and the log and sends both back with the next action.

use super::*;
use serde_json::Map;

/// A Dry run going.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Dry {
    /// The run as the server left it, what each one must answer next, and what happened.
    pub state: Shared<Value>,
    pub needs: Shared<Vec<Value>>,
    pub log: Shared<Vec<String>>,
    /// How many steps were taken: each has its own boxes.
    pub n: u64,
    /// What the person chose and wrote for the next one: a decision's answer, a note, the branches a manager sends out.
    pub answers: Map<String, Value>,
    pub notes: std::collections::BTreeMap<String, String>,
    pub sends: std::collections::BTreeMap<String, Vec<String>>,
    /// "Pretend nothing changed in the code".
    pub same: bool,
}

/// One step by the server; one at a time. Refused, or not reached: why, and the step stays as it was.
fn step(action: Value, cx: &mut App) {
    let Some((gn, body)) = with(cx, |e| {
        if !e.open || e.state != "ok" || e.dry_busy { return None; }
        let mut body = json!({ "definition": *e.f, "action": action });
        if let Some(d) = &e.dry { body["state"] = (*d.state).clone(); body["log"] = json!(*d.log); }
        e.dry_busy = true;
        e.dry_gn += 1;
        Some(((e.gn, e.dry_gn), body))
    }) else { return };
    post(cx, "/api/factories/dry-run", body, move |r, cx| {
        if with(cx, |e| (e.gn, e.dry_gn) != gn) { return; }
        hear(&r, cx);
    });
}

/// The server's answer to a step.
pub(super) fn hear(r: &Value, cx: &mut App) {
    let src = with(cx, |e| {
        e.dry_busy = false;
        if !b(r, "ok") { e.dry_err = said(r, "That step could not be taken"); return None; }
        e.dry_err.clear();
        let was = e.dry.take().unwrap_or_default();
        e.dry = Some(Dry { state: r["state"].clone().into(), needs: arr(r, "needs").to_vec().into(), log: str_list(&r["log"]).into(), n: was.n + 1, same: was.same, ..Default::default() });
        e.source.clone()
    });
    let Some(src) = src else { return };
    src.update(cx, |s, cx| s.set_dry(&r["state"], cx));
    on_canvas(cx, |c, cx| c.set_mode(Mode::Dry, cx));
}

pub(super) fn dry_start(cx: &mut App) {
    if Can::now(cx).dry == Some(false) || with(cx, |e| e.draft() || e.dry.is_some()) { return; }
    step(json!({ "type": "start" }), cx);
}

/// It is over: ended by hand, or by a change of the factory it walks.
pub(super) fn dry_end(cx: &mut App) {
    let Some(src) = with(cx, |e| {
        let on = e.dry.take().is_some();
        if on || e.dry_busy { e.dry_gn += 1; e.dry_busy = false; e.dry_err.clear(); }
        e.source.clone().filter(|_| on)
    }) else { return };
    src.update(cx, |s, cx| s.set_dry(&Value::Null, cx));
    on_canvas(cx, |c, cx| c.set_mode(Mode::Edit, cx));
}

/// Whoever has `token` hands off (extra: "", "finish", or "escalate").
pub(super) fn dry_send(token: &str, extra: &str, cx: &mut App) {
    let Some(d) = with(cx, |e| e.dry.clone()) else { return };
    if extra == "escalate" { step(json!({ "type": "escalate", "tokenId": token, "reason": "Stuck in the dry run" }), cx); return; }
    let mut p = json!({ "summary": "Dry run step", "answers": d.answers, "notes": d.notes });
    let out = d.sending(token);
    if extra == "finish" { p["finish"] = json!(true); } else if !out.is_empty() { p["send"] = json!(out.iter().map(|x| json!({ "branch": x, "message": "Dry run" })).collect::<Vec<_>>()); }
    step(json!({ "type": "handoff", "tokenId": token, "payload": p, "noChange": d.same }), cx);
}
pub(super) fn dry_reply(token: &str, reply: &str, cx: &mut App) {
    let note = with(cx, |e| e.dry.as_ref().and_then(|d| d.notes.get(ASK).cloned())).unwrap_or_default();
    step(json!({ "type": "askReply", "tokenId": token, "replyId": reply, "note": note }), cx);
}
pub(super) fn dry_wait(token: &str, outcome: &str, cx: &mut App) { step(json!({ "type": "waitDone", "tokenId": token, "outcome": outcome, "detail": "in the dry run" }), cx); }

const ASK: &str = "__ask";

impl Dry {
    fn need(&self, token: &str) -> Option<&Value> { self.needs.iter().find(|n| s(n, "tokenId") == token) }
    /// The branches this manager sends out next: the ones chosen that are still at home.
    fn sending(&self, token: &str) -> Vec<String> {
        let home: Vec<String> = self.need(token).map(|n| arr(&n["branches"], "list").iter().filter(|x| !b(x, "out")).map(|x| s(x, "id")).collect()).unwrap_or_default();
        self.sends.get(token).into_iter().flatten().filter(|x| home.contains(x)).cloned().collect()
    }
    /// The decision with this id, in a route somebody may take now.
    fn decision(&self, id: &str) -> Option<&Value> {
        fn walk<'a>(item: &'a Value, id: &str) -> Option<&'a Value> {
            let d = item.get("decision").filter(|d| d.is_object())?;
            if s(d, "id") == id { return Some(d); }
            arr(d, "branches").iter().find_map(|x| walk(&x["next"], id))
        }
        self.needs.iter().find_map(|n| walk(&n["route"], id).or_else(|| arr(&n["branches"], "list").iter().find_map(|x| walk(&x["route"], id))))
    }
    /// What is picked in it now: last time's picks until something is (a pick-any).
    fn picked(&self, d: &Value) -> Vec<String> {
        match self.answers.get(&s(d, "id")) { Some(Value::Array(a)) => str_list(&json!(a)), Some(v) => v.as_str().map(String::from).into_iter().collect(), None if s(d, "kind") == "many" => str_list(&d["lastPicks"]), None => vec![] }
    }
}

/// A decision's answer; "" the pick-any's None.
pub(super) fn dry_answer(id: &str, h: &str, cx: &mut App) {
    with(cx, |e| {
        let Some(d) = &mut e.dry else { return };
        let Some(dc) = d.decision(id) else { return };
        let v = if s(dc, "kind") != "many" { json!(h) } else if h.is_empty() { json!([]) } else {
            let mut l = d.picked(dc);
            if let Some(i) = l.iter().position(|x| x == h) { l.remove(i); } else { l.push(h.into()); }
            json!(l)
        };
        d.answers.insert(id.into(), v);
    });
}
/// A branch the manager sends out next, or not.
pub(super) fn dry_branch(token: &str, id: &str, cx: &mut App) {
    with(cx, |e| if let Some(d) = &mut e.dry { let l = d.sends.entry(token.into()).or_default(); if let Some(i) = l.iter().position(|x| x == id) { l.remove(i); } else { l.push(id.into()); } });
}

pub fn dry_props(cx: &mut App) -> Value {
    with(cx, |e| match &e.dry {
        None => json!({ "on": false, "error": e.dry_err, "busy": e.dry_busy }),
        Some(d) => json!({ "on": true, "busy": e.dry_busy, "status": s(&d.state, "status"), "handoffs": int(&d.state, "handoffs"), "error": e.dry_err, "log": *d.log, "same": d.same, "answers": d.answers, "needs": *d.needs,
            "tokens": d.needs.iter().map(|t| json!({ "id": s(t, "tokenId"), "nodeId": s(t, "nodeId"), "status": s(t, "status") })).collect::<Vec<_>>(), "edgeCounts": d.state["edgeCounts"] }),
    })
}

// ─── The panel ───

pub(super) fn dry(d: &Side, p: &mut Fields, window: &mut Window, cx: &mut App) -> (AnyElement, Div) {
    let err = (!d.dry_err.is_empty()).then(|| w::notice("ed-dry-err", w::Tone::Bad, d.dry_err.clone()).icon(Ico::AlertCircle));
    let Some(run) = &d.dry else {
        let head = Head::new(Ico::Flask, "Dry run", "no Claude, nothing spent").tone(T::t3(), T::t3()).no_copy().el();
        let off = d.can.dry == Some(false);
        let start = w::disabled(w::small_button("ed-dry-start", "Start a dry run", Some(IconName::Play), w::Kind::Default), off || d.draft || d.dry_busy).on_click(a("e-dry-start", ""));
        return (head, body().child(hint("Walk through the flow by hand, answering for each person, before spending anything on Claude. The canvas shows where the work is and how many rounds each loop has used."))
            .when(d.draft, |o| o.child(w::notice("ed-dry-draft", w::Tone::Bad, "Fix the problems first: a factory that cannot run cannot be walked either").icon(Ico::AlertCircle)))
            .child(div().flex().child(start)).when(off, |o| o.child(hint(UNSUPPORTED))).children(err));
    };
    let status = s(&run.state, "status");
    let head = Head::new(Ico::Flask, "Dry run", format!("Handoffs {}{}", int(&run.state, "handoffs"), if status == "waiting" { ", waiting for you" } else { "" })).tone(T::t3(), T::t3()).no_copy().el();
    let mut o = body().child(div().flex().child(w::small_button("ed-dry-end", "End the dry run", Some(IconName::X), w::Kind::Ghost).on_click(a("e-dry-end", ""))));
    if status == "finishing" { o = o.child(w::notice("ed-dry-done", w::Tone::Done, "Finished: the Director would now present the result")); }
    for (i, t) in run.needs.iter().enumerate() { o = o.child(actor(d, run, i, t, p, window, cx)); }
    o = o.children(err);
    if !run.log.is_empty() {
        o = o.child(div().id("ed-dry-log").w_full().max_h(z::LOG_MAX).overflow_y_scroll().p(T::S_2).rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg0())
            .font_family(T::MONO_DS).text_size(T::TX_SMALL).text_color(T::t2()).children(run.log.iter().map(|l| div().child(l.clone()))));
    }
    (head, o)
}

fn note(p: &mut Fields, run: &Dry, key: &str, ph: &str, window: &mut Window, cx: &mut App) -> AnyElement {
    line(p, &format!("dry-note:{key}"), run.notes.get(key).map_or("", |x| x), ph, PLAIN, window, cx)
}
fn act(id: impl Into<ElementId>, label: impl Into<SharedString>, kind: w::Kind, off: bool, what: &'static str, x: &str, y: &str) -> AnyElement {
    let (x, y) = (x.to_string(), y.to_string());
    w::disabled(w::small_button(id, label, None, kind), off).on_click(move |_, _, cx| fact(what, &x, &y, cx)).into_any_element()
}
/// A pill that is chosen or not (.ff-choice-pill).
fn choice(id: String, label: impl Into<SharedString>, on: bool, off: bool, what: &'static str, x: &str, y: &str) -> AnyElement {
    let (x, y) = (x.to_string(), y.to_string());
    let c = chip(SharedString::from(id), None, label, false, if off { "Still out" } else { "" }).when(on, |d| d.border_color(T::accent()).bg(T::accent().opacity(z::CHOSEN)));
    if off { c.opacity(z::STILL_OUT).into_any_element() } else { pressed(c, move |_, _, cx| fact(what, &x, &y, cx)).into_any_element() }
}
fn wraps() -> Div { div().w_full().flex().flex_wrap().gap(z::FIELD_GAP) }
fn asks(t: impl Into<SharedString>) -> Div { div().text_size(T::TX_DESC).text_color(T::t2()).child(t.into()) }

/// The one with the work: a wait, a question for the person, or somebody of the team.
fn actor(d: &Side, run: &Dry, i: usize, t: &Value, p: &mut Fields, window: &mut Window, cx: &mut App) -> Div {
    let (tid, name, busy) = (s(t, "tokenId"), s(t, "name"), d.dry_busy);
    let node = tree::node(&d.f, &s(t, "nodeId"));
    let head = |icon: Ico, text: String| div().flex().items_start().gap(z::FIELD_GAP).text_size(T::TX).font_weight(T::W_500).child(div().flex().flex_none().pt(T::S_05).text_color(T::t3()).child(w::ico(icon, T::IC))).child(div().min_w_0().child(text));
    let card = div().w_full().flex().flex_col().gap(T::S_2).p(T::S_3).rounded(T::R_CARD).border_1().border_color(T::line_2()).bg(T::bg2());
    match s(t, "status").as_str() {
        "wait" => {
            let wt = node.map(|n| n["wait"].clone()).unwrap_or_default();
            let two = matches!(s(&wt, "kind").as_str(), "command" | "signal");
            card.child(head(Ico::Clock, format!("{name}: {}", crate::factories::canvas::say::wait_words(&wt))))
                .child(wraps().child(act(("ed-dry-wait", i), if two { "Done" } else { "Time passes" }, w::Kind::Default, busy, "e-dry-wait", &tid, "done"))
                    .when(two, |x| x.child(act(("ed-dry-late", i), "Timed out", w::Kind::Default, busy, "e-dry-wait", &tid, "timeout"))))
        }
        "ask" => card.child(head(Ico::Ask, format!("You are asked: {}", s(&t["ask"], "prompt"))))
            .child(fields::area(p, &format!("dry-note:{ASK}"), run.notes.get(ASK).map_or("", |x| x), "Optional note", 2, PLAIN, window, cx))
            .child(wraps().children(arr(&t["ask"], "replies").iter().enumerate().map(|(j, r)| act(SharedString::from(format!("ed-dry-reply-{i}-{j}")), s(r, "label"), w::Kind::Default, busy, "e-dry-reply", &tid, &s(r, "id"))))),
        st => {
            let (director, waiting, branches) = (s(t, "who") == DIRECTOR, b(t, "waiting"), t.get("branches").filter(|x| x.is_object()));
            let label = node.map(|n| team::step_name(&d.f, Some(n))).filter(|l| !l.is_empty() && *l != name && node.is_some_and(|n| !tree::label(n).is_empty()));
            let mut c = card.child(head(if director { Ico::Crown } else { Ico::User }, format!("{name} {}{}", if waiting { "is waiting for its branches" } else if st == "answer" { "is asked to decide" } else { "has the work" }, label.map(|l| format!(" \u{b7} {l}")).unwrap_or_default())));
            let has_route = t["route"].is_object();
            if has_route { c = c.child(route(run, i, &t["route"], p, window, cx)); }
            let out = run.sending(&tid);
            if let Some(bs) = branches {
                let unread = int(bs, "unread");
                let more = if unread > 0 { format!(" ({unread} more return{} to read after this)", if unread == 1 { "" } else { "s" }) } else { String::new() };
                let l = arr(bs, "list");
                let mut q = div().w_full().flex().flex_col().gap(z::FIELD_GAP).child(asks(format!("{}{more}", if waiting { "Send another branch out meanwhile?" } else { "Which branches go out now?" })))
                    .child(wraps().children(l.iter().map(|x| {
                        let (id, round) = (s(x, "id"), int(x, "round"));
                        let then = if b(x, "out") { format!(" \u{b7} out, round {round}") } else if b(x, "stopped") { format!(" \u{b7} stopped in round {round}") } else if b(x, "escalated") { format!(" \u{b7} escalated in round {round}") } else if round > 0 { format!(" \u{b7} back ({round})") } else { String::new() };
                        choice(format!("ed-dry-send-{i}-{id}"), format!("{}{then}", s(x, "name")), out.contains(&id), b(x, "out"), "e-dry-branch", &tid, &id)
                    })));
                for x in l.iter().filter(|x| out.contains(&s(x, "id")) && x["route"].is_object()) { q = q.child(next(route(run, i, &x["route"], p, window, cx))); }
                c = c.child(q.child(hint(if waiting { "It is woken when a branch comes back. Meanwhile it may send out a branch that is not out." } else { "Send none to keep waiting for the ones that are out. Finish is refused while a branch is out or a return is unread." })));
            } else if !has_route { c = c.child(hint("No decisions here")); }
            for x in arr(t, "noteTargets") {
                let label = s(x, "label");
                c = c.child(note(p, run, &s(x, "key"), &format!("Optional note for {}{}", s(x, "to"), if label.is_empty() { String::new() } else { format!(" ({label})") }), window, cx));
            }
            let hand = if branches.is_none() { "Hand off" } else if out.is_empty() { "Wait" } else { "Send out" };
            c = c.child(wraps().child(act(("ed-dry-hand", i), hand, w::Kind::Default, busy || waiting && out.is_empty(), "e-dry-handoff", &tid, ""))
                .when(b(t, "canFinish") && !waiting, |x| x.child(act(("ed-dry-finish", i), "Finish", w::Kind::Default, busy, "e-dry-handoff", &tid, "finish")))
                .when(s(t, "mode") == "work" && !waiting && !director, |x| x.child(act(("ed-dry-stuck", i), "Escalate", w::Kind::Ghost, busy, "e-dry-handoff", &tid, "escalate"))));
            if !director && st == "work" && branches.is_none() { c = c.child(w::check(("ed-dry-same", i), "Pretend nothing changed in the code (tests the no-progress check)", run.same, |_, _, cx| fact("e-dry-same", "", "", cx))); }
            c
        }
    }
}

/// What follows an answer: behind a line of its own (.ff-q-next).
fn next(el: impl IntoElement) -> Div { div().ml(T::S_05).pl(T::S_3).border_l_2().border_color(T::line_2()).child(el) }

/// A route: its note, then where it goes, or its question and the routes of the answers chosen.
fn route(run: &Dry, i: usize, item: &Value, p: &mut Fields, window: &mut Window, cx: &mut App) -> AnyElement {
    let mut o = div().w_full().flex().flex_col().gap(z::FIELD_GAP);
    if b(item, "requireNote") { let l = s(item, "noteLabel"); o = o.child(note(p, run, &s(item, "edgeId"), &format!("Required: {}", if l.is_empty() { "a note" } else { &l }), window, cx)); }
    let Some(d) = item.get("decision").filter(|d| d.is_object()) else {
        let to = &item["to"];
        let (name, by, label, max) = (s(to, "name"), s(to, "answeredBy"), s(to, "label"), int(item, "maxRounds"));
        let there = if s(to, "type") == "decision" && !(name.is_empty() && by.is_empty()) { format!("{by} is asked \"{label}\"") } else { [name, label, s(to, "type")].into_iter().find(|x| !x.is_empty()).unwrap_or_default() };
        let round = if max > 0 { format!(" (round {} of {max})", (int(item, "used") + 1).min(max)) } else { String::new() };
        return o.child(hint(format!("Then: {there}{round}"))).into_any_element();
    };
    let (id, many) = (s(d, "id"), s(d, "kind") == "many");
    let l: Vec<(String, String)> = if s(d, "kind") == "yesno" { vec![("yes".into(), "Yes".into()), ("no".into(), "No".into())] } else { arr(d, "options").iter().map(|x| (s(x, "id"), s(x, "label"))).collect() };
    let (picked, answered) = (run.picked(d), run.answers.contains_key(&id));
    let q = s(d, "question");
    o = o.child(asks(if q.is_empty() { s(d, "label") } else { q }))
        .child(wraps().children(l.iter().map(|(h, t)| choice(format!("ed-dry-pick-{i}-{id}-{h}"), t.clone(), picked.contains(h), false, "e-dry-answer", &id, h)))
            .when(many, |x| x.child(choice(format!("ed-dry-none-{i}-{id}"), "None", answered && picked.is_empty(), false, "e-dry-answer", &id, ""))));
    if many && d["lastPicks"].is_array() && !answered { o = o.child(hint("Last time's picks are used unless you change them")); }
    let chosen = if many && picked.is_empty() { vec!["none".to_string()] } else { picked };
    for h in chosen { if let Some(x) = arr(d, "branches").iter().find(|x| s(x, "answer") == h && x["next"].is_object()) { o = o.child(next(route(run, i, &x["next"], p, window, cx))); } }
    o.into_any_element()
}
