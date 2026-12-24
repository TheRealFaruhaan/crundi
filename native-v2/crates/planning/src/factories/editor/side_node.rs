//! The side's pane on a step (Inspector.jsx NodeInspector).

use super::*;

/// A field of a step.
pub(super) fn set_node(f: &mut Value, id: &str, k: &str, v: &str) {
    let roster_ids: Vec<String> = arr(f, "roster").iter().map(|r| s(r, "id")).collect();
    let forks: Vec<String> = arr(f, "nodes").iter().filter(|x| s(x, "type") == "decision" && s(&x["decision"], "kind") == "many").map(|x| s(x, "id")).collect();
    let drop_handles = |f: &mut Value, keep: &[String]| {
        let edges: Vec<Value> = arr(f, "edges").iter().filter(|e| !(s(e, "source") == id && s(e, "kind") == "flow" && !keep.contains(&s(e, "sourceHandle")))).cloned().collect();
        f["edges"] = Value::Array(edges);
    };
    match k {
        "label" => { if let Some(nd) = node_mut(f, id) { nd["label"] = json!(v); } }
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

pub(super) fn choices(key: &'static str, items: &[Opt], min: usize, add: &str, fx: &mut Draw, window: &mut Window, cx: &mut Context<parts::P>) -> Div {
    let mut d = div().flex().flex_col().gap(T::SP_6);
    for (i, it) in items.iter().enumerate() {
        let (id, id2) = (it.id.clone(), it.id.clone());
        let k = format!("{key}-label:{id}");
        d = d.child(div().flex().items_center().gap(T::SP_4)
            .child(div().flex_1().min_w_0().child(line(&k, &it.label, &format!("Choice {}", i + 1), false, fx, window, cx)))
            .child(w::disabled(w::icon_button((key, i), IconName::X, "Remove"), items.len() <= min).on_click(move |_, _, cx| set(&format!("{key}-remove"), &id2, cx))));
        let _ = id;
    }
    d.child(div().child(btn((key, 999usize), add, Some(IconName::Plus), "ghost", true, false).on_click(move |_, _, cx| set(&format!("{key}-add"), "", cx))))
}

pub(super) fn node_insp(d: &Insp, p: Stateful<Div>, fx: &mut Draw, window: &mut Window, cx: &mut Context<parts::P>) -> Stateful<Div> {
    let mut p = issues(p.child(pane_title(&d.kind_label, false, d.can_delete, "Delete", "e-delete")), &d.issues, false);
    p = p.child(field("Label", "", "Shown on the canvas; also how the team refers to this step.", line("label", &d.label, &d.label_ph, false, fx, window, cx)));
    match d.kind.as_str() {
        "employee" => {
            p = p.child(field("Who does this step", "", "", pick("e-who", d.who.clone(), d.who_i, "who")));
            if d.has_person { p = p.child(div().child(btn("e-persona", "Edit their persona", Some(IconName::User), "ghost", true, false).on_click(a0("e-person")))); }
        }
        "manager" => { p = p.child(div().child(btn("e-mpersona", "Edit the Manager's persona", Some(IconName::Crown), "ghost", true, false).on_click(a("e-person", "manager".into())))); }
        "decision" => {
            p = p.child(field("Question", "", "Answered at handoff. You can name skills with /skill-name.", skill_text("question", &d.question, "Does it need a UI change?", 2, &d.mentions_q, fx, window, cx)))
                .child(field("Kind of answer", "", "", pick("e-dkind", vec!["Yes or no".into(), "Pick one".into(), "Pick any (runs them in parallel)".into()], d.dkind_i, "dkind")));
            if d.dkind_i != 0 { p = p.child(field("Options", "", "", choices("options", &d.options, 2, "Add option", fx, window, cx))); }
            if d.dkind_i == 0 {
                p = p.child(tick("e-review", "This is a review gate (approval)", d.review, true, "review".into()));
                if d.review { p = p.child(note("hint", "\"No\" needs at least one open blocking finding saying what must change; \"yes\" needs none left open. Findings carry over between rounds, so reviewers check last round's requests first, and nits become follow-ups instead of blocking.")); }
            }
            p = p.child(field("Who answers", "", "Usually whoever arrives here. After a Join or an Ask me, someone has to be named.", pick("e-answered", d.answered.clone(), d.answered_i, "answered")));
        }
        "ask" => {
            p = p.child(field("What you are asked", "", "You get a notification and the run waits for your reply.", skill_text("prompt", &d.prompt, "Ship it?", 2, &d.mentions_q, fx, window, cx)))
                .child(field("Replies", "", "", choices("replies", &d.replies, 1, "Add reply", fx, window, cx)));
        }
        "wait" => {
            p = p.child(field("Wait for", "", "", pick("e-wkind", vec!["A command to succeed (CI, a deploy, a health check)".into(), "A signal (a URL called by CI or a hook, or you)".into(), "A length of time".into(), "A time of day".into()], d.wkind_i, "wkind")));
            if d.wkind_i == 2 { p = p.child(field("Minutes", "", "", line("minutes", &d.minutes, "", false, fx, window, cx))); }
            if d.wkind_i == 3 { p = p.child(field("Until (this server's time)", "", "The next time the clock says this; tomorrow if it has passed today.", line("wat", &d.at, "07:30", false, fx, window, cx))); }
            if d.wkind_i == 0 {
                p = p.child(field("Command", "", "Run in the run's worktree; the wait is over when it exits 0. E.g. gh run watch --exit-status, curl -fs localhost:4310/health, npm test.", line("command", &d.command, "gh run watch --exit-status", true, fx, window, cx)))
                    .child(field("Try every (seconds)", "", "", line("every", &d.every, "", false, fx, window, cx)));
            }
            if d.wkind_i == 1 { p = p.child(field("Waiting for", "", "Shown on the live graph. Each run gets a secret URL to POST to; you can also end the wait from the run.", line("what", &d.what, "The staging deploy to finish", false, fx, window, cx))); }
            if d.wkind_i <= 1 { p = p.child(field("Give up after (minutes)", "", "Then it goes down Timed out, so the run never waits forever.", line("timeout", &d.timeout, "", false, fx, window, cx))); }
            p = p.child(note("hint", "What came in (the last summary, any note) goes on to whoever is next, with what happened during the wait. Waits survive a restart."));
        }
        "join" => { p = p.child(field("Joins the branches of", "", "The pick-any decision whose parallel branches meet here.", pick("e-fork", d.forks.clone(), d.fork_i, "fork"))); }
        "start" => { p = p.child(note("hint", "The task you give when starting the factory enters here and goes to the Manager.")); }
        "end" => { p = p.child(note("hint", "Only the Manager's Finish reaches here. The Manager then presents the result and you decide whether to merge it.")); }
        _ => {}
    }
    p
}
