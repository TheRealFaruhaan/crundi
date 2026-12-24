use super::*;
use core::prelude::v1::test;
use serde_json::json;

fn fixture(name: &str) -> Value {
    let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../scripts/fixtures/factory-view").join(name);
    serde_json::from_str(&std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{}: {e}", p.display()))).unwrap()
}
fn with(a: Value, b: Value) -> Value { let mut a = a; a.as_object_mut().unwrap().extend(b.as_object().unwrap().clone()); a }

#[test]
fn the_bars_word_goes_by_the_specs_order() {
    let w = |r: Value| { let (w, d) = state(&r); (w, d) };
    let x = |a: &str, d: &'static str| (a.to_string(), d);
    // Ended, by its outcome; without one by its status.
    assert_eq!(w(json!({ "status": "finished", "outcome": { "how": "merged" } })), x("Merged", "parked"));
    assert_eq!(w(json!({ "status": "stopped", "outcome": { "how": "discarded" } })), x("Discarded", "parked"));
    assert_eq!(w(json!({ "status": "finished", "outcome": { "how": "undone" } })), x("Merge undone", "parked"));
    assert_eq!(w(json!({ "status": "kept" })), x("Kept on its branch", "parked"));
    assert_eq!(w(json!({ "status": "stopped", "view": { "waiting": [{ "kind": "ask" }] } })), x("Stopped", "parked"));
    assert_eq!(w(json!({ "status": "finishing", "paused": { "by": "person" } })), x("Finished: your decision", "warn"));
    assert_eq!(w(json!({ "status": "crashed", "paused": { "by": "person" } })), x("Crashed", "bad"));
    assert_eq!(w(json!({ "status": "failed" })), x("Failed", "bad"));
    assert_eq!(w(json!({ "status": "paused", "view": { "waiting": [{ "kind": "ask" }] } })), x("Paused", "parked"));
    assert_eq!(w(json!({ "status": "running", "waitingOn": "usage" })), x("Paused", "parked"));
    // Anything that waits for the person, whatever the status says.
    for k in ["permission", "ask", "secret", "cap", "pc-away"] { assert_eq!(w(json!({ "status": "running", "view": { "waiting": [{ "kind": k }] } })), x("Waiting on you", "warn"), "{k}"); }
    assert_eq!(w(json!({ "status": "running", "asks": [{ "prompt": "?" }] })), x("Waiting on you", "warn"));
    assert_eq!((w(json!({ "status": "running" })), w(json!({ "status": "starting" }))), (x("Running", "ok"), x("Starting", "ok")));
    assert_eq!((replay_word("r7"), replay_word("")), ("Replay of r7".into(), "Replay".into()));
}

#[test]
fn the_bar_of_the_shared_run() {
    let r = fixture("r7-running.json");
    let run = if r["run"].is_object() { r["run"].clone() } else { r };
    let b = bar(&run, 0);
    assert!(b.word == "Running" || b.word == "Waiting on you", "{}", b.word);
    let run = json!({ "status": "running", "factoryName": "Web app", "short": "r7", "cr": { "title": " Fix the\nbubble " }, "handoffs": 4, "caps": { "maxHandoffs": 60, "maxMinutes": 90 }, "usage": { "costUsd": 3.125 }, "branch": "factory/x", "trigger": { "name": "Nightly" }, "managerChatId": "c", "view": { "working": true } });
    let b = bar(&run, 0);
    assert_eq!((b.name.as_str(), b.short.as_str(), b.title.as_str(), b.works), ("Web app", "r7", "Fix the bubble", true));
    assert_eq!((b.handoffs, b.max_handoffs, b.cost.as_str(), b.from.as_str()), (4, 60, "$3.13", " by the trigger \"Nightly\""));
    assert_eq!((b.pause, b.resume, b.stop), (true, false, true));
    let of = |st: &str, p: bool| { let mut r = run.clone(); r["status"] = json!(st); if p { r["paused"] = json!({ "by": "person" }); } let b = bar(&r, 0); (b.pause, b.resume, b.stop) };
    assert_eq!((of("running", true), of("paused", true), of("waiting", false)), ((false, true, true), (false, true, true), (true, false, true)));
    assert_eq!((of("crashed", true), of("finishing", false), of("stopped", false)), ((false, false, true), (false, false, true), (false, false, false)));
    assert_eq!(started_from(&json!({ "trigger": { "cardId": "k", "name": "x" } })), " from the kanban card");
}

#[test]
fn a_day_ago_says_its_day() {
    let now = chrono::Local.with_ymd_and_hms(2026, 12, 24, 15, 0, 0).unwrap().timestamp_millis();
    assert_eq!(day_time(now - 3_600_000, now), "14:00");
    assert_eq!(day_time(now - 25 * 3_600_000, now), "23 Dec 14:00");
}

#[test]
fn one_line_and_one_action_a_state() {
    let base = json!({ "status": "running", "managerChatId": "c" });
    let need = |x: Value| needs(&with(base.clone(), x)).map(|n| (n.tone, n.whole(), n.act));
    let is = |t: &'static str, w: &str, a: Act, l: &'static str| Some((t, w.to_string(), Some((a, l))));
    assert_eq!(need(json!({})), None);
    assert_eq!(need(json!({ "status": "crashed", "crash": { "reason": "the server restarted" } })), is("bad", "It stopped: the server restarted. Recover picks it up where it was.", Act::Recover, "Recover"));
    assert_eq!(need(json!({ "status": "crashed" })).unwrap().1, "It stopped: it was interrupted. Recover picks it up where it was.");
    assert_eq!(need(json!({ "status": "finishing" })).unwrap().2, Some((Act::Chat(String::new()), "Open the result")));
    assert_eq!(need(json!({ "capHit": { "which": "maxMinutes", "limit": 90 } })), is("warn", "It reached its limit (90 minutes)", Act::CarryOn, "Let it carry on"));
    assert_eq!(need(json!({ "capHit": { "which": "maxHandoffs", "limit": 60 } })).unwrap().1, "It reached its limit (60 handoffs)");
    // A question goes before a request, a request before the Director's words.
    let ask = json!({ "kind": "ask", "tokenId": "t1", "prompt": "Which one?" });
    let perm = json!({ "kind": "permission", "id": "p1", "mono": "pnpm build", "title": "Allow pnpm build" });
    assert_eq!(need(json!({ "view": { "waiting": [perm, ask] } })), is("warn", "A question for you: Which one?", Act::Answer, "Answer"));
    assert_eq!(need(json!({ "waitingOn": "manager", "view": { "waiting": [perm, perm] } })), is("warn", "Waiting for you: allow pnpm build and 1 more", Act::Chat("p:p1".into()), "Open its chat"));
    assert_eq!(need(json!({ "view": { "waiting": [{ "kind": "secret", "id": "s", "title": "DEPLOY_KEY" }] } })), is("warn", "Waiting for you: DEPLOY_KEY", Act::Chat("secret:s".into()), "Open its chat"));
    assert_eq!(need(json!({ "waitingOn": "manager" })), is("warn", "The Director is talking to you in its chat", Act::Chat(String::new()), "Open its chat"));
    assert_eq!(need(json!({ "pcsAway": [{ "worker": "Desk" }, { "workerId": "w2", "worker": "Laptop", "overdue": true, "minutes": 12 }] })), is("warn", "Laptop has been offline 12 minutes; its steps wait for it", Act::Move("w2".into()), "Move to this server"));
    assert_eq!(need(json!({ "paused": { "by": "manager", "reason": "tests" } })), is("info", "Paused by the Director: tests", Act::Resume, "Resume"));
    // Over: nothing is asked for. Without a Director's chat its line has no button.
    for st in ["stopped", "finished", "failed"] { assert_eq!(need(json!({ "status": st, "capHit": { "limit": 1 }, "paused": {} })), None); }
    assert_eq!(needs(&json!({ "status": "finishing" })).unwrap().act, None);
    // An older server says its questions itself.
    assert_eq!(need(json!({ "asks": [{ "tokenId": "t", "prompt": "Go?" }] })).unwrap().1, "A question for you: Go?");
}

#[test]
fn everything_the_server_can_wait_for_has_its_line() {
    let run = fixture("waiting-kinds.json");
    assert_eq!(state(&run).0, "Waiting on you");
    assert!(needs(&run).is_some());
}

#[test]
fn who_works_and_at_what() {
    let run = |t: Value, e: Value| json!({ "status": "running", "snapshot": { "roster": [{ "id": "a", "name": "Ada" }] }, "tokens": [with(json!({ "id": "t1", "status": "work", "employeeId": "a" }), t)], "employees": { "a": e } });
    let w = |t: Value, e: Value| { let x = workers(&run(t, e)).remove(0); (x.what, x.dot, x.quiet) };
    let x = |a: &str, d: &'static str, q: bool| (a.to_string(), d, q);
    let c = json!({ "chatId": "c" });
    assert_eq!(w(json!({}), json!({ "chatId": "c", "held": true })), x("Held by the Director", "parked", false));
    assert_eq!(w(json!({ "blocked": true }), c.clone()), x("Needs permission", "warn", false));
    assert_eq!(w(json!({ "waitingForPc": "Laptop" }), c.clone()), x("Waiting for Laptop", "parked", false));
    assert_eq!(w(json!({ "job": "Look at it" }), c.clone()), x("Job: Look at it", "parked", false));
    assert_eq!(w(json!({}), json!({ "chatId": "c", "activity": { "text": "Reading\na.rs", "state": "working" } })), x("Reading a.rs", "ok", false));
    assert_eq!(w(json!({ "status": "answer" }), c.clone()), x("Deciding", "parked", false));
    assert_eq!(w(json!({}), json!({ "chatId": "c", "busy": "t1" })), x("Working", "ok", false));
    assert_eq!(w(json!({}), json!({ "chatId": "c", "busy": "t9" })), x("Queued", "parked", true));
    assert_eq!((w(json!({}), json!({})), w(json!({}), c)), (x("Not started", "parked", true), x("Waiting", "parked", true)));
    let one = workers(&run(json!({}), json!({ "chatId": "c" }))).remove(0);
    assert_eq!((one.name.as_str(), one.tip.as_str(), one.chat.as_str()), ("Ada", "Open Ada's transcript", "c"));
    // One who waits for a seat; nobody once it stands.
    let mut r = run(json!({}), json!({}));
    r["waitingForSeat"] = json!([{ "tokenId": "t2", "employee": "Bo" }]);
    assert_eq!(workers(&r).iter().map(|w| (w.name.as_str(), w.what.as_str())).collect::<Vec<_>>(), vec![("Ada", "Not started"), ("Bo", "Waiting its turn")]);
    r["status"] = json!("crashed");
    assert_eq!(workers(&r).len(), 1);
    r["status"] = json!("stopped");
    assert!(workers(&r).is_empty());
}

fn small() -> Value {
    json!({ "status": "running", "managerChatId": "dc", "snapshot": { "roster": [{ "id": "manager", "name": "Manager" }, { "id": "a", "name": "Ada", "model": "opus" }, { "id": "l", "name": "Lee", "role": "manager", "department": "Web" }],
            "nodes": [{ "id": "s", "type": "start" }, { "id": "d", "type": "manager", "branches": [{ "id": "x", "name": "Shell" }] }, { "id": "u", "type": "employee", "employeeId": "a" }, { "id": "k", "type": "ask", "label": "Ship it?", "ask": { "prompt": "Ship it?", "replies": [{ "id": "yes", "label": "Yes" }] } }, { "id": "m", "type": "manager", "employeeId": "l" }],
            "edges": [{ "id": "1", "source": "s", "sourceHandle": "out", "target": "d" }, { "id": "2", "source": "d", "sourceHandle": "x", "target": "u" }, { "id": "3", "source": "u", "sourceHandle": "out", "target": "k" }, { "id": "4", "source": "k", "sourceHandle": "yes", "target": "d" }] },
        "history": [{ "seq": 1, "type": "start" }, { "seq": 2, "type": "handoff", "nodeId": "d", "by": "manager", "summary": "Go" }, { "seq": 3, "type": "branch-out", "nodeId": "d", "branch": "x", "name": "Shell", "round": 1 }, { "seq": 4, "type": "handoff", "nodeId": "u", "by": "a", "summary": "Built", "answers": { "k": ["yes", "no"], "q": [] }, "skills": ["x:build"] }, { "seq": 5, "type": "ask-reply", "nodeId": "k", "reply": "yes" }],
        "tokens": [{ "id": "t1", "nodeId": "u", "status": "work", "employeeId": "a", "branch": { "home": "d", "id": "x", "round": 2 } }],
        "employees": { "a": { "chatId": "ac" } },
        "branches": [{ "nodeId": "d", "unread": 1, "list": [{ "id": "x", "name": "Shell", "out": true, "round": 2 }] }] })
}

#[test]
fn a_steps_card() {
    let run = small();
    let x = step(&run, "u", true).unwrap();
    assert_eq!((x.name.as_str(), x.icon, x.chat.as_str(), x.hint), ("Ada", "user", "ac", ""));
    assert_eq!(x.facts, vec![("Who", "Ada · opus".into()), ("Now", "working on it".into()), ("Visits", "1".into()), ("Branch", "Shell · round 2".into())]);
    assert_eq!(x.visits, vec![Visit { who: "Ada".into(), finished: false, no: 1, summary: "Built".into(), answers: "Ship it?: yes, no · q: none".into(), skills: vec!["/build".into()] }]);
    let d = step(&run, "d", true).unwrap();
    assert_eq!((d.icon, d.tone, d.director, d.chat.as_str()), ("crown", "warn", true, "dc"));
    assert!(d.facts.contains(&("Branches", "Shell: out, round 2 · 1 to read".into())));
    let m = step(&run, "m", true).unwrap();
    assert_eq!((m.role.as_str(), m.tone, m.hint), ("Manager of Web", "accent", "No live session right now"));
    assert_eq!(m.facts[1].1, "not reached yet");
    // A past moment has no chat to open; a run that is over says where it was.
    let past = step(&run, "u", false).unwrap();
    assert_eq!((past.chat.as_str(), past.hint), ("", ""));
    assert_eq!(step(&with(run.clone(), json!({ "status": "stopped" })), "u", true).unwrap().facts[1].1, "here when it stopped");
    assert_eq!(step(&with(run.clone(), json!({ "status": "crashed" })), "u", true).unwrap().facts[1].1, "here when it crashed");
    assert_eq!(step(&run, "gone", true), None);
}

#[test]
fn a_question_and_a_request_of_a_past_moment_stand_in_the_replay() {
    let run = small();
    let e = |t: &str, m: i64, x: Value| with(json!({ "type": t, "at": format!("2026-12-24T10:{m:02}:00Z") }), x);
    let events = vec![e("start", 0, json!({})), e("handoff", 1, json!({ "by": "manager" })), e("perm-asked", 2, json!({ "id": "p1", "employeeId": "a", "employee": "Ada", "toolName": "Bash", "input": { "command": "pnpm build" } })),
        e("perm-decided", 3, json!({ "id": "p1", "decision": "escalated", "by": "gatekeeper" })), e("handoff", 4, json!({ "by": "a" })), e("perm-decided", 5, json!({ "id": "p1", "decision": "allowed", "by": "person" })), e("ask-reply", 6, json!({ "tokenId": "t7" }))];
    let mut run = run;
    // (The question came with Ada's own handoff.)
    run["history"][3]["answers"] = json!({});
    let at = |n: usize| waited(&run, &events, n).into_iter().map(|w| (w.icon, w.head, w.mono)).collect::<Vec<_>>();
    assert_eq!(at(3), vec![]);
    assert_eq!(at(4), vec![("ask", "Ship it?".into(), String::new()), ("shield", "Ada asked to use Bash".into(), "pnpm build".into())]);
    assert!(waited(&run, &events, 4)[1].sub.ends_with("Passed on by the Gatekeeper"));
    assert_eq!(at(5), vec![]);
    // With no journal the question alone is known.
    assert_eq!(waited(&run, &[], 4).len(), 1);
}
