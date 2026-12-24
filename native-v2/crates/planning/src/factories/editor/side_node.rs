//! The side's panel on a step (Inspector.jsx NodeInspector).

use super::*;

pub(super) fn node_typed(k: &str) -> bool { matches!(k, "label" | "question" | "prompt" | "minutes" | "wat" | "command" | "every" | "what" | "timeout" | "step-runs-on") || k.contains("-label:") || k.starts_with("branch-name:") }

/// "Add someone" among who does a step.
pub(super) const NEW: &str = "+new";

/// A field of a step.
pub(super) fn set_node(f: &mut Value, id: &str, k: &str, v: &str) {
    let roster_ids: Vec<String> = arr(f, "roster").iter().map(|r| s(r, "id")).collect();
    let forks: Vec<String> = arr(f, "nodes").iter().filter(|x| s(x, "type") == "decision" && s(&x["decision"], "kind") == "many").map(|x| s(x, "id")).collect();
    let drop_handles = |f: &mut Value, keep: &[String]| {
        let edges: Vec<Value> = arr(f, "edges").iter().filter(|e| !(s(e, "source") == id && s(e, "kind") == "flow" && !keep.contains(&s(e, "sourceHandle")))).cloned().collect();
        f["edges"] = Value::Array(edges);
    };
    match k {
        "who-id" => { if let Some(nd) = node_mut(f, id) { nd["employeeId"] = json!(v); } }
        "answered-id" => { if let Some(nd) = node_mut(f, id) { nd["decision"]["answeredBy"] = if v.is_empty() { Value::Null } else { json!(v) }; } }
        "fork-id" => { if let Some(nd) = node_mut(f, id) { nd["join"]["forkId"] = json!(v); } }
        "seat" => if !v.is_empty() { team::seat(f, id, v) },
        "step-runs-on" => { if let Some(nd) = node_mut(f, id) { nd["runsOn"] = json!(cut(v)); } }
        "label" => { if let Some(nd) = node_mut(f, id) { nd["label"] = json!(v); } }
        "who" => { let i: usize = v.parse().unwrap_or(0); let ids: Vec<String> = employees(f).iter().map(|r| s(r, "id")).collect(); if let Some(nd) = node_mut(f, id) { nd["employeeId"] = json!(if i == 0 { "" } else { ids.get(i - 1).map_or("", |x| x) }); } }
        "question" => { if let Some(nd) = node_mut(f, id) { nd["decision"]["question"] = json!(v); } }
        "dkind" => {
            let kk = ["yesno", "one", "many"][v.parse::<usize>().unwrap_or(0).min(2)];
            let mut keep: Vec<String> = vec![];
            if let Some(nd) = node_mut(f, id) {
                nd["decision"]["kind"] = json!(kk);
                if kk == "yesno" { nd["decision"]["options"] = json!([]); keep = vec!["yes".into(), "no".into()]; }
                else {
                    if arr(&nd["decision"], "options").len() < 2 { nd["decision"]["options"] = json!([{ "id": rules::gen_id("o_"), "label": "Option 1" }, { "id": rules::gen_id("o_"), "label": "Option 2" }]); }
                    keep = arr(&nd["decision"], "options").iter().map(|o| s(o, "id")).collect();
                    if kk == "many" { keep.push("none".into()); }
                }
            }
            drop_handles(f, &keep);
        }
        "review" => { if let Some(nd) = node_mut(f, id) { nd["decision"]["review"] = json!(v == "1"); } }
        "answered" => { let i: usize = v.parse().unwrap_or(0); if let Some(nd) = node_mut(f, id) { nd["decision"]["answeredBy"] = if i == 0 { Value::Null } else { json!(roster_ids.get(i - 1).cloned().unwrap_or_default()) }; } }
        "prompt" => { if let Some(nd) = node_mut(f, id) { nd["ask"]["prompt"] = json!(v); } }
        "wkind" => {
            let kk = ["command", "signal", "time", "until"][v.parse::<usize>().unwrap_or(0).min(3)];
            let two = |k: &str| k == "command" || k == "signal";
            let old = node_mut(f, id).map(|nd| s(&nd["wait"], "kind")).unwrap_or_default();
            if two(kk) != two(&old) { let edges: Vec<Value> = arr(f, "edges").iter().filter(|e| s(e, "source") != id || s(e, "kind") == "note").cloned().collect(); f["edges"] = Value::Array(edges); }
            if let Some(nd) = node_mut(f, id) { nd["wait"]["kind"] = json!(kk); }
        }
        "minutes" | "every" | "timeout" => { if let Some(nd) = node_mut(f, id) { nd["wait"][k] = json!(number(k, v)); } }
        "wat" => { if let Some(nd) = node_mut(f, id) { nd["wait"]["at"] = json!(v); } }
        "command" => { if let Some(nd) = node_mut(f, id) { nd["wait"]["command"] = json!(v); } }
        "what" => { if let Some(nd) = node_mut(f, id) { nd["wait"]["what"] = json!(v); } }
        "fork" => { let i: usize = v.parse().unwrap_or(0); if let Some(nd) = node_mut(f, id) { nd["join"]["forkId"] = json!(if i == 0 { String::new() } else { forks.get(i - 1).cloned().unwrap_or_default() }); } }
        x if x.starts_with("branch-name:") => team::rename_branch(f, id, &x["branch-name:".len()..], v),
        x => {
            let (list_key, field) = if x.starts_with("options") { ("decision", "options") } else if x.starts_with("replies") { ("ask", "replies") } else { return };
            if let Some(oid) = x.split_once("-label:").map(|p| p.1.to_string()) {
                if let Some(nd) = node_mut(f, id) { if let Some(l) = nd[list_key][field].as_array_mut() { if let Some(o) = l.iter_mut().find(|o| s(o, "id") == oid) { o["label"] = json!(v); } } }
            } else if x.ends_with("-remove") {
                if let Some(nd) = node_mut(f, id) { if let Some(l) = nd[list_key][field].as_array_mut() { l.retain(|o| s(o, "id") != v); } }
                let edges: Vec<Value> = arr(f, "edges").iter().filter(|e| !(s(e, "source") == id && s(e, "sourceHandle") == v)).cloned().collect();
                f["edges"] = Value::Array(edges);
            } else if x.ends_with("-add") {
                if let Some(nd) = node_mut(f, id) { if let Some(l) = nd[list_key][field].as_array_mut() { let nn = l.len() + 1; l.push(json!({ "id": rules::gen_id("o_"), "label": format!("{} {nn}", if field == "options" { "Option" } else { "Reply" }) })); } }
            }
        }
    }
}

/// What a step is called: the Director's node and a manager's are both of type manager.
pub(super) fn kind_label(n: &Value) -> &'static str {
    match tree::node_type(n) { "start" => "Start", "manager" if tree::is_manager_node(Some(n)) => "Manager", "manager" => "Director", "employee" => "Employee", "decision" => "Decision", "join" => "Join", "ask" => "Ask me", "wait" => "Wait", "end" => "End", _ => "Step" }
}
fn kind_icon(n: &Value) -> Ico {
    match tree::node_type(n) { "start" => Ico::Play, "manager" => Ico::Crown, "decision" => Ico::Decide, "join" => Ico::Join, "ask" => Ico::Ask, "wait" => Ico::Wait, "end" => Ico::Flag, _ => Ico::User }
}

/// Labelled choices: a decision's options, an Ask me's replies.
fn choices(p: &mut Fields, key: &'static str, l: &[(String, String)], min: usize, add: &'static str, window: &mut Window, cx: &mut App) -> Div {
    let mut d = div().w_full().flex().flex_col().gap(z::FIELD_GAP);
    for (i, (id, label)) in l.iter().enumerate() {
        let gone = id.clone();
        d = d.child(div().w_full().flex().items_center().gap(T::S_1)
            .child(div().flex_1().min_w_0().child(line(p, &format!("{key}-label:{id}"), label, &format!("Choice {}", i + 1), PLAIN, window, cx)))
            .child(w::disabled(w::icon_button((key, i), IconName::X, "Remove"), l.len() <= min).on_click(move |_, _, cx| set(&format!("{key}-remove"), &gone, cx))));
    }
    d.child(div().flex().child(w::small_button((key, 999usize), add, Some(IconName::Plus), w::Kind::Ghost).on_click(move |_, _, cx| set(&format!("{key}-add"), "", cx))))
}

const WAITS: [(&str, &str); 4] = [("0", "A command to succeed (CI, a deploy, a health check)"), ("1", "A signal (a URL called by CI or a hook, or you)"), ("2", "A length of time"), ("3", "A time of day")];

pub(super) fn node(d: &Side, id: &str, p: &mut Fields, window: &mut Window, cx: &mut App) -> (AnyElement, Div) {
    let f = &*d.f;
    let Some(n) = tree::node(f, id) else { return (Head::new(Ico::User, "", "").no_copy().el(), body()) };
    let (kind, name) = (kind_label(n), team::step_name(f, Some(n)));
    let head = Head::new(kind_icon(n), if name.is_empty() { kind.to_string() } else { name }, kind);
    let head = if tree::node_type(n) == "manager" { head.tone(T::accent(), T::accent()) } else { head.tone(T::t3(), T::t3()) };
    let head = if tree::is_fixed(Some(n)) { head } else { head.delete("Delete", "e-delete", "") };
    let label = if tree::label(n).is_empty() { String::new() } else { tree::shown_label(Some(n)) };
    let mut o = body().children(alerts(issues_of(&d.v, |i| of_node(i, id))))
        .child(field("Label", line(p, "label", &label, kind, PLAIN, window, cx), "Shown on the canvas; also how the team refers to this step"));
    match tree::node_type(n) {
        "employee" => {
            let who = tree::employee_id(n);
            let l = std::iter::once((String::new(), "Choose someone\u{2026}".to_string())).chain(employees(f).into_iter().map(|r| (tree::node_id(r).to_string(), team::name_of(Some(r))))).chain([(NEW.to_string(), "Add someone to the team\u{2026}".to_string())]).collect();
            o = o.child(field("Who does this step", pick("who-id", l, who), ""));
            if let Some(r) = tree::person(f, who) {
                if d.can.branch() && s(r, "role") != "manager" {
                    o = o.child(div().w_full().flex().flex_col().gap(z::FIELD_GAP).child(div().child(w::small_button("ed-make", format!("Make {} a manager", team::name_of(Some(r))), Some(IconName::Crown), w::Kind::Ghost).on_click(a("e-make-manager", id))))
                        .child(hint("A manager runs a department: branches that start at this step and come back to it. It keeps its memory (recommended for managers: keeps the context of the department).")));
                }
                o = o.child(step_runs_on(d, n, "Runs on", "Leave empty to run where the person runs (their Team setting). A worker PC's name runs this step there.", p, window, cx))
                    .child(div().child(w::small_button("ed-persona-of", "Edit their persona", Some(IconName::User), w::Kind::Ghost).on_click(a("e-person", who))));
            } else { o = o.child(step_runs_on(d, n, "Runs on", "Leave empty to run where the person runs (their Team setting). A worker PC's name runs this step there.", p, window, cx)); }
        }
        // (Its person is not in the team any more.)
        "manager" => o = o.child(if d.can.branch() { seat_field(f, n).into_any_element() } else { warn("ed-no-branches", NO_BRANCHES).into_any_element() }),
        "decision" => {
            let dc = &n["decision"];
            let kind = match s(dc, "kind").as_str() { "one" => 1, "many" => 2, _ => 0 };
            let review = b(dc, "review");
            o = o.child(field("Question", skill_text(d, p, "question", &s(dc, "question"), 2, "Does it need a UI change?", window, cx), "Answered at handoff. You can name skills with /skill-name."))
                .child(field("Kind of answer", pick("dkind", rows(&[("0", "Yes or no"), ("1", "Pick one"), ("2", "Pick any (runs them in parallel)")]), &kind.to_string()), ""));
            if kind != 0 { o = o.child(field("Options", choices(p, "options", &named(dc, "options"), 2, "Add option", window, cx), "")); } else {
                o = o.child(tick("review", "This is a review gate (approval)", review));
                if review { o = o.child(hint("\"No\" needs at least one open blocking finding saying what must change; \"yes\" needs none left open. Findings carry over between rounds, so reviewers check last round's requests first, and nits become follow-ups instead of blocking.")); }
            }
            let l = std::iter::once((String::new(), "Whoever arrives".to_string())).chain(tree::roster(f).into_iter().map(|r| (tree::node_id(r).to_string(), team::name_of(Some(r))))).collect();
            o = o.child(field("Who answers", pick("answered-id", l, tree::answered_by(n)), "Usually whoever arrives here. After a Join or an Ask me, someone has to be named."));
        }
        "ask" => o = o.child(field("What you are asked", skill_text(d, p, "prompt", &s(&n["ask"], "prompt"), 2, "Ship it?", window, cx), "You get a notification and the run waits for your reply"))
            .child(field("Replies", choices(p, "replies", &named(&n["ask"], "replies"), 1, "Add reply", window, cx), "")),
        "wait" => {
            let wt = &n["wait"];
            let kind = match s(wt, "kind").as_str() { "signal" => 1, "time" => 2, "until" => 3, _ => 0 };
            o = o.child(field("Wait for", pick("wkind", rows(&WAITS), &kind.to_string()), ""));
            match kind {
                0 => o = o.child(field("Command", line(p, "command", &s(wt, "command"), "gh run watch --exit-status", MONO, window, cx), "Run in the run's worktree; the wait is over when it exits 0. E.g. gh run watch --exit-status, curl -fs localhost:4310/health, npm test."))
                    .child(field("Try every (seconds)", num(p, "every", int(wt, "every"), "", window, cx), "")),
                1 => o = o.child(field("Waiting for", line(p, "what", &s(wt, "what"), "The staging deploy to finish", PLAIN, window, cx), "Shown on the live graph. Each run gets a secret URL to POST to; you can also end the wait from the run.")),
                2 => o = o.child(field("Minutes", num(p, "minutes", int(wt, "minutes"), "", window, cx), "")),
                _ => o = o.child(field("Until (this server's time)", line(p, "wat", &s(wt, "at"), "07:30", PLAIN, window, cx), "The next time the clock says this; tomorrow if it has passed today")),
            }
            if kind <= 1 { o = o.child(field("Give up after (minutes)", num(p, "timeout", int(wt, "timeout"), "", window, cx), "Then it goes down Timed out, so the run never waits forever")); }
            o = o.child(hint("What came in (the last summary, any note) goes on to whoever is next, with what happened during the wait. Waits survive a restart."));
        }
        "join" => {
            let l = std::iter::once((String::new(), "Choose a decision\u{2026}".to_string())).chain(tree::nodes(f).into_iter().filter(|x| tree::node_type(x) == "decision" && tree::decision_of(x).0 == "many")
                .map(|x| (tree::node_id(x).to_string(), [tree::label(x).to_string(), s(&x["decision"], "question"), "Decision".into()].into_iter().find(|t| !t.is_empty()).unwrap_or_default()))).collect();
            o = o.child(field("Joins the branches of", pick("fork-id", l, &s(&n["join"], "forkId")), "The pick-any decision whose parallel branches meet here"));
        }
        "start" => o = o.child(hint("The task you give when starting the factory enters here and goes to the Director")),
        "end" => o = o.child(hint("Only the Director's Finish reaches here. The Director then presents the result and you decide whether to merge it.")),
        _ => {}
    }
    (head.el(), o)
}

/// A list's choices: (id, words).
fn named(v: &Value, k: &str) -> Vec<(String, String)> { arr(v, k).iter().map(|x| (s(x, "id"), s(x, "label"))).collect() }

/// The person of the step chosen becomes a manager, at this very step.
pub(super) fn make_manager(at: &str, cx: &mut App) {
    let Some(who) = with(cx, |e| tree::node(&e.f, at).map(|n| tree::employee_id(n).to_string())).filter(|w| !w.is_empty()) else { return };
    let (at2, who2) = (at.to_string(), who.clone());
    mutate("", cx, move |f| team::make_manager(f, &who2, &at2));
    person_sel(&who, cx);
}
