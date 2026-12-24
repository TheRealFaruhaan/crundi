//! The Dry run (DryRun.jsx): the flow walked by hand, without Claude.

use super::*;

/// apply(): a step of the engine; its refusal shows, or the run moves on and the log says what happened.
pub(super) fn dry_apply(res: Value, what: String, cx: &mut App) {
    if !b(&res, "ok") { let er = s(&res, "error"); with(cx, |e| e.dry_err = er); render_model(cx); return; }
    let names: HashMap<String, String> = with(cx, |e| arr(&e.f, "roster").iter().map(|r| (s(r, "id"), s(r, "name"))).collect());
    let lines: Vec<String> = arr(&res, "effects").iter().map(|x| format!("  \u{2192} {}", describe_effect(x, &names))).collect();
    with(cx, |e| {
        e.dry_err.clear();
        e.run = Some(res["run"].clone().into());
        e.dry_answers.clear(); e.dry_notes.clear();
        e.dry_log.push(what); e.dry_log.extend(lines);
        let n2 = e.dry_log.len(); if n2 > 80 { e.dry_log.drain(..n2 - 80); }
    });
    parts::pwith(cx, |p| parts::forget(p, "ed|dry-"));
    render_model(cx);
}

/// describe(): an effect in words.
pub(super) fn describe_effect(x: &Value, names: &HashMap<String, String>) -> String {
    let who = |k: &str| names.get(&s(x, k)).cloned().unwrap_or_else(|| "undefined".into());
    match s(x, "type").as_str() {
        "activate" => if s(x, "mode") == "answer" { format!("{} is asked to decide", who("employeeId")) } else { format!("{} gets the work", who("employeeId")) },
        "workspace" => format!("a separate worktree is made for \"{}\"", s(x, "name")),
        "merge" => if b(x, "abort") { "the branches are stopped and their work merged back".into() } else { "the branches are merged back together".into() },
        "cancel" => "the other branches are stopped".into(),
        "ask" => format!("you are asked: {}", s(x, "prompt")),
        "wait" => "the flow waits".into(),
        "finish" => "the Manager finishes and presents the result".into(),
        "cap" => format!("the run reaches its limit of {} handoffs and waits for you", x.get("limit").map(|l| l.to_string()).unwrap_or_default()),
        t => t.to_string(),
    }
}

pub(super) fn dry_start(cx: &mut App) {
    let (f, ok) = with(cx, |e| (crate::factories::valid::normalize(&e.f), b(&e.validation, "ok")));
    if !ok { return; }
    let r = crate::factories::engine::create_run("dry", "dry", &f, "A dry run");
    let res = crate::factories::engine::start(&r);
    with(cx, |e| { e.dry_log.clear(); e.dry_tree = 0; });
    dry_apply(res, "Started".into(), cx);
}

/// send(): whoever has `token` hands off (extra: "" | finish | escalate).
pub(super) fn dry_send(token: &str, extra: &str, cx: &mut App) {
    let Some(run) = with(cx, |e| e.run.clone()) else { return };
    let req = crate::factories::engine::requirements(&run, token);
    let who_id = s(&req, "who");
    let who = with(cx, |e| arr(&e.f, "roster").iter().find(|r| s(r, "id") == who_id).map(|r| s(r, "name"))).unwrap_or(who_id);
    let (answers, notes, same, tree) = with(cx, |e| { e.dry_tree += 1; (e.dry_answers.clone(), e.dry_notes.clone(), e.dry_same, e.dry_tree) });
    let mut payload = json!({ "summary": "Dry run step", "answers": answers, "notes": notes });
    if extra == "finish" { payload["finish"] = json!(true); }
    if extra == "escalate" { payload["escalate"] = json!("Stuck in the dry run"); }
    let res = crate::factories::engine::handoff(&run, token, &payload, &if same { "same".to_string() } else { format!("tree{tree}") });
    dry_apply(res, format!("{who} handed off{}", match extra { "finish" => " (finish)", "escalate" => " (escalated)", _ => "" }), cx);
}

/// A decision's answer (toggle()); "" with `none`: the pick-any's None.
pub(super) fn dry_answer(decision: &str, h: &str, cx: &mut App) {
    let Some(run) = with(cx, |e| e.run.clone()) else { return };
    // The routes of everyone with work now: the decision is in one of them.
    let routes: Vec<Value> = arr(&run, "tokens").iter().filter(|t| ["work", "answer"].contains(&s(t, "status").as_str())).map(|t| crate::factories::engine::requirements(&run, &s(t, "id"))["route"].clone()).collect();
    let dc = find_decision(&routes, decision);
    let many = dc.as_ref().map(|d| s(d, "kind") == "many").unwrap_or(false);
    let last = dc.map(|d| d["lastPicks"].clone()).unwrap_or(Value::Null);
    with(cx, |e| {
        if !many { e.dry_answers.insert(decision.to_string(), json!(h)); return; }
        if h.is_empty() { e.dry_answers.insert(decision.to_string(), json!([])); return; }
        let cur = e.dry_answers.get(decision).cloned().filter(|v| v.is_array()).or_else(|| last.is_array().then(|| last.clone())).unwrap_or(json!([]));
        let mut l: Vec<String> = cur.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
        if let Some(i) = l.iter().position(|x| x == h) { l.remove(i); } else { l.push(h.to_string()); }
        e.dry_answers.insert(decision.to_string(), json!(l));
    });
    render_model(cx);
}

pub(super) fn find_decision(routes: &[Value], id: &str) -> Option<Value> {
    fn walk(item: &Value, id: &str) -> Option<Value> {
        let d = &item["decision"];
        if d.is_object() {
            if s(d, "id") == id { return Some(d.clone()); }
            for br in arr(d, "branches") { if let Some(x) = walk(&br["next"], id) { return Some(x); } }
        }
        None
    }
    routes.iter().find_map(|r| walk(r, id))
}

pub(super) fn dry_reply(token: &str, reply: &str, cx: &mut App) {
    let Some(run) = with(cx, |e| e.run.clone()) else { return };
    let (label, note) = with(cx, |e| {
        let node = arr(&run, "tokens").iter().find(|t| s(t, "id") == token).map(|t| s(t, "nodeId")).and_then(|nid| arr(&e.f, "nodes").iter().find(|x| s(x, "id") == nid).cloned()).unwrap_or(Value::Null);
        (arr(&node["ask"], "replies").iter().find(|r| s(r, "id") == reply).map(|r| s(r, "label")).unwrap_or_default(), e.dry_notes.get("__ask").and_then(|v| v.as_str()).unwrap_or("").to_string())
    });
    dry_apply(crate::factories::engine::ask_reply(&run, token, reply, &note), format!("You replied \"{label}\""), cx);
}

pub(super) fn dry_wait(token: &str, outcome: &str, cx: &mut App) {
    let Some(run) = with(cx, |e| e.run.clone()) else { return };
    let two = with(cx, |e| arr(&run, "tokens").iter().find(|t| s(t, "id") == token).map(|t| s(t, "nodeId")).and_then(|nid| arr(&e.f, "nodes").iter().find(|x| s(x, "id") == nid).map(|x| { let k = s(&x["wait"], "kind"); k == "command" || k == "signal" })).unwrap_or(false));
    let what = if outcome == "timeout" { "The wait timed out" } else if two { "The wait was done" } else { "The time passed" };
    dry_apply(crate::factories::engine::wait_done(&run, token, outcome, "in the dry run"), what.into(), cx);
}

pub(super) fn dry_insp(d: &Insp, mut p: Stateful<Div>, fx: &mut Draw, window: &mut Window, cx: &mut Context<parts::P>) -> Stateful<Div> {
    let side = fx.s;
    let Some(dry) = side.dry.as_ref() else {
        return p.child(pane_title("Dry run", false, false, "", ""))
            .child(note("hint", "Walk through the flow by hand, answering for each person, before spending anything on Claude. The canvas shows where the work is and how many rounds each loop has used."))
            .when(!d.ok, |p| p.child(parts::issue("e-dry-bad", "error", "Fix the problems first: a factory that cannot run cannot be walked either.", "")))
            .child(div().child(btn("e-dry", "Start a dry run", Some(IconName::Play), "primary", d.ok, false).on_click(a0("e-dry-start"))));
    };
    let (run, f): (&Value, &Value) = (&dry.run, &dry.f);
    let roster: HashMap<String, String> = arr(f, "roster").iter().map(|r| (s(r, "id"), s(r, "name"))).collect();
    let status = s(run, "status");
    p = p.child(div().flex().items_center().gap(T::SP_8)
        .child(div().flex_1().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).child("Dry run"))
        .child(btn("e-dry-end", "End", Some(IconName::X), "ghost", true, false).on_click(a0("e-dry-end"))))
        .child(note("hint", format!("Handoffs: {}{}", n(run, "handoffs") as i64, if status == "waiting" { " · waiting for you" } else { "" })));
    if status == "finishing" {
        p = p.child(div().flex().items_center().gap(T::SP_6).text_color(T::green()).text_size(T::TEXT_13).child(w::icon(IconName::Check, T::ICON_MD)).child("Finished: the Manager would now present the result."));
    }
    let active: Vec<Value> = arr(run, "tokens").iter().filter(|t| ["work", "answer", "ask", "wait"].contains(&s(t, "status").as_str())).cloned().collect();
    for (i, t) in active.iter().enumerate() { p = p.child(dry_actor(i, t, run, f, &roster, fx, window, cx)); }
    let (err, log) = (&dry.err, &dry.log);
    if !err.is_empty() { p = p.child(parts::issue("e-dry-err", "error", err, "")); }
    if !log.is_empty() {
        p = p.child(div().id("e-dry-log").max_h(T::FACTORIES_MINI_W).overflow_y_scroll().p(T::SP_8).rounded(T::R_CONTROL).border_1().border_color(T::border()).bg(T::bg())
            .font_family(T::MONO).text_size(T::TEXT_11).text_color(T::text_secondary()).child(log.join("\n")));
    }
    p
}

/// Actor(): the one with the work (a wait, a question for you, or a person).
#[allow(clippy::too_many_arguments)]
pub(super) fn dry_actor(i: usize, t: &Value, run: &Value, f: &Value, roster: &HashMap<String, String>, fx: &mut Draw, window: &mut Window, cx: &mut Context<parts::P>) -> Div {
    let node = arr(f, "nodes").iter().find(|x| s(x, "id") == s(t, "nodeId")).cloned().unwrap_or(Value::Null);
    let tid = s(t, "id");
    let head = |icon: IconName, text: String| div().flex().items_center().gap(T::SP_6).font_weight(T::W_SEMIBOLD).text_size(T::TEXT_13).child(w::icon(icon, T::ICON_MD)).child(text);
    let card = w::card().p(T::SP_10).gap(T::SP_8);
    match s(t, "status").as_str() {
        "wait" => {
            let wt = &node["wait"];
            let two = { let k = s(wt, "kind"); k == "command" || k == "signal" };
            let l = s(&node, "label");
            let (t1, t2) = (tid.clone(), tid.clone());
            card.child(head(IconName::Clock, format!("{}: {}", if l.is_empty() { "Wait".to_string() } else { l }, model::wait_text(wt))))
                .child(div().flex().flex_wrap().gap(T::SP_6)
                    .child(btn(("e-dry-done", i), if two { "Done" } else { "Time passes" }, None, "", true, false).on_click(move |_, _, cx| fact("e-dry-wait", &t1, "done", cx)))
                    .when(two, |d| d.child(btn(("e-dry-timeout", i), "Timed out", None, "", true, false).on_click(move |_, _, cx| fact("e-dry-wait", &t2, "timeout", cx)))))
        }
        "ask" => {
            let note_v = fx.dry_note("__ask");
            let mut row = div().flex().flex_wrap().gap(T::SP_6);
            for (j, r) in arr(&node["ask"], "replies").iter().enumerate() {
                let (t1, rid) = (tid.clone(), s(r, "id"));
                row = row.child(btn(("e-dry-reply", i * 100 + j), &s(r, "label"), None, "", true, false).on_click(move |_, _, cx| fact("e-dry-reply", &t1, &rid, cx)));
            }
            card.child(head(IconName::MessageCircleQuestionMark, format!("You are asked: {}", s(&node["ask"], "prompt"))))
                .child(area("dry-note:__ask", &note_v, "Optional note", 2, false, fx, window, cx))
                .child(row)
        }
        st => {
            let req = crate::factories::engine::requirements(run, &tid);
            let who_id = s(&req, "who");
            let who = roster.get(&who_id).cloned().unwrap_or_else(|| who_id.clone());
            let l = s(&node, "label");
            let mut c = card.child(head(if who_id == "manager" { IconName::Crown } else { IconName::User },
                format!("{who} {}{}", if st == "answer" { "is asked to decide" } else { "has the work" }, if !l.is_empty() && l != who { format!(" · {l}") } else { String::new() })));
            let route = &req["route"];
            if route.is_object() { c = c.child(dry_route(route, fx, window, cx)); } else { c = c.child(note("hint", "No decisions here.")); }
            for nt in arr(&req, "noteTargets") {
                let k = s(nt, "key");
                let v = fx.dry_note(&k);
                let lb = s(nt, "label");
                c = c.child(line(&format!("dry-note:{k}"), &v, &format!("Optional note for {}{}", s(nt, "to"), if lb.is_empty() { String::new() } else { format!(" ({lb})") }), false, fx, window, cx));
            }
            let (t1, t2, t3) = (tid.clone(), tid.clone(), tid.clone());
            c = c.child(div().flex().flex_wrap().gap(T::SP_6)
                .child(btn(("e-dry-hand", i), "Hand off", None, "primary", true, false).on_click(move |_, _, cx| fact("e-dry-handoff", &t1, "", cx)))
                .when(b(&req, "canFinish"), |d| d.child(btn(("e-dry-finish", i), "Finish", None, "", true, false).on_click(move |_, _, cx| fact("e-dry-handoff", &t2, "finish", cx))))
                .when(s(&req, "mode") == "work" && who_id != "manager", |d| d.child(btn(("e-dry-esc", i), "Escalate", None, "ghost", true, false).on_click(move |_, _, cx| fact("e-dry-handoff", &t3, "escalate", cx)))));
            if who_id != "manager" && st == "work" {
                c = c.child(w::check(("e-dry-same", i), "Pretend nothing changed in the code (tests the no-progress check)", fx.s.dry.as_ref().is_some_and(|d| d.same), |_, _, cx| fact("e-dry-same", "", "", cx)));
            }
            c
        }
    }
}

/// Route(): a route's note, then where it goes, or its question and the routes of the answers chosen.
pub(super) fn dry_route(item: &Value, fx: &mut Draw, window: &mut Window, cx: &mut Context<parts::P>) -> AnyElement {
    let mut d = div().flex().flex_col().gap(T::SP_6);
    if b(item, "requireNote") {
        let k = s(item, "edgeId");
        let v = fx.dry_note(&k);
        let nl = s(item, "noteLabel");
        d = d.child(line(&format!("dry-note:{k}"), &v, &format!("Required: {}", if nl.is_empty() { "a note".to_string() } else { nl }), false, fx, window, cx));
    }
    let dc = &item["decision"];
    if !dc.is_object() {
        let to = &item["to"];
        let (nm, ab) = (s(to, "name"), s(to, "answeredBy"));
        let where_ = if !nm.is_empty() || !ab.is_empty() { if s(to, "type") == "decision" { format!("{ab} is asked \"{}\"", s(to, "label")) } else { nm } } else { let l = s(to, "label"); if l.is_empty() { s(to, "type") } else { l } };
        let mr = n(item, "maxRounds") as i64;
        let rounds = if mr > 0 { format!(" (round {} of {mr})", ((n(item, "used") as i64) + 1).min(mr)) } else { String::new() };
        return d.child(note("hint", format!("Then: {where_}{rounds}"))).into_any_element();
    }
    let id = s(dc, "id");
    let kind = s(dc, "kind");
    let many = kind == "many";
    let cur = fx.s.dry.as_ref().and_then(|d| d.answers.get(&id).cloned());
    let handles: Vec<String> = if kind == "yesno" { vec!["yes".into(), "no".into()] } else { arr(dc, "options").iter().map(|o| s(o, "id")).collect() };
    let label = |h: &str| -> String { if kind == "yesno" { if h == "yes" { "Yes".into() } else { "No".into() } } else { arr(dc, "options").iter().find(|o| s(o, "id") == h).map(|o| s(o, "label")).unwrap_or_default() } };
    let picked: Vec<String> = if many {
        match &cur { Some(Value::Array(a)) => a.iter().filter_map(|x| x.as_str().map(String::from)).collect(), None if dc["lastPicks"].is_array() => arr(dc, "lastPicks").iter().filter_map(|x| x.as_str().map(String::from)).collect(), _ => vec![] }
    } else { cur.as_ref().and_then(|v| v.as_str()).map(|x| vec![x.to_string()]).unwrap_or_default() };
    let q = { let x = s(dc, "question"); if x.is_empty() { s(dc, "label") } else { x } };
    let mut row = div().flex().flex_wrap().gap(T::SP_6);
    for h in &handles {
        let on = picked.contains(h);
        let (id2, h2) = (id.clone(), h.clone());
        row = row.child(w::toggle(SharedString::from(format!("e-dry-pick-{id}-{h}")), label(h), on).on_click(move |_, _, cx| fact("e-dry-answer", &id2, &h2, cx)));
    }
    if many {
        let id2 = id.clone();
        let none_on = matches!(&cur, Some(Value::Array(a)) if a.is_empty());
        row = row.child(w::toggle(SharedString::from(format!("e-dry-none-{id}")), "None", none_on).on_click(move |_, _, cx| fact("e-dry-answer", &id2, "", cx)));
    }
    d = d.child(div().text_size(T::TEXT_12).child(q)).child(row);
    if many && dc["lastPicks"].is_array() && cur.is_none() { d = d.child(note("hint", "Last time's picks are used unless you change them.")); }
    let chosen: Vec<String> = if many { if picked.is_empty() { vec!["none".into()] } else { picked } } else { picked };
    for h in chosen {
        if let Some(br) = arr(dc, "branches").iter().find(|x| s(x, "answer") == h) {
            if br["next"].is_object() { d = d.child(div().flex().flex_col().gap(T::SP_6).pl(T::SP_10).border_l_2().border_color(T::border()).child(dry_route(&br["next"], fx, window, cx))); }
        }
    }
    d.into_any_element()
}

pub fn dry_props(cx: &mut App) -> Value {
    with(cx, |e| match &e.run {
        None => json!({ "on": false }),
        Some(r) => json!({ "on": true, "status": s(r, "status"), "handoffs": n(r, "handoffs"), "error": e.dry_err, "log": e.dry_log,
            "tokens": arr(r, "tokens").iter().filter(|t| ["work", "answer", "ask", "wait"].contains(&s(t, "status").as_str())).map(|t| json!({ "id": s(t, "id"), "nodeId": s(t, "nodeId"), "status": s(t, "status") })).collect::<Vec<_>>(),
            "edgeCounts": r["edgeCounts"].clone() }),
    })
}

/// A Dry run going.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Dry {
    pub run: Shared<Value>, pub f: Shared<Value>, pub answers: serde_json::Map<String, Value>, pub notes: serde_json::Map<String, Value>,
    pub err: String, pub log: Vec<String>, pub same: bool,
}
