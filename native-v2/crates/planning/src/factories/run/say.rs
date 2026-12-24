//! What the run screen says around the canvas: the bar's words, the one line
//! that needs the person, who works, one step's card, a past moment. Pure
//! (the web's Viewer.jsx; Android's FactoryRun.kt where the replay needs it).

use crate::factories::{answers::{self, arr, b, first, n, s, truthy}, words};
use crundi_core::flow::{live::{self, WaitItem}, replay, tree};
use chrono::{Datelike, Local, TimeZone};
use serde_json::Value;

// ─── Times ───

/// "14:02", in the person's zone ("" for no time).
pub fn hm(at: i64) -> String { if at <= 0 { return String::new(); } Local.timestamp_millis_opt(at).single().map(|d| d.format("%H:%M").to_string()).unwrap_or_default() }
/// "14:02" today, else "12 Dec 14:02".
pub fn day_time(at: i64, now: i64) -> String {
    let (Some(d), Some(t)) = (Local.timestamp_millis_opt(at).single(), Local.timestamp_millis_opt(now).single()) else { return String::new() };
    if d.date_naive() == t.date_naive() { hm(at) } else { format!("{} {}", d.day(), d.format("%b %H:%M")) }
}

// ─── The bar ───

/// It still holds its project.
pub fn alive(run: &Value) -> bool { live::active(&s(run, "status")) }
/// It takes answers now.
pub fn answerable(run: &Value) -> bool { matches!(s(run, "status").as_str(), "running" | "waiting" | "paused") }
/// Its clocks run and its dots breathe.
pub fn going(run: &Value) -> bool { matches!(s(run, "status").as_str(), "starting" | "running" | "waiting") && !truthy(&run["paused"]) }

fn how(run: &Value) -> String { s(&run["outcome"], "how") }
/// How a run that is over ended ("" while it is not, or when nobody decided).
pub fn end_word(run: &Value) -> &'static str {
    let st = s(run, "status");
    let w = match how(run).as_str() { "merged" | "auto" => "Merged", "kept" => "Kept on its branch", "discarded" => "Discarded", "undone" => "Merge undone", _ => "" };
    if !w.is_empty() && matches!(st.as_str(), "finished" | "stopped" | "merged" | "kept" | "discarded") { return w; }
    match st.as_str() { "merged" => "Merged", "kept" => "Kept on its branch", "discarded" => "Discarded", _ => "" }
}

/// The bar's word and its dot's tone (9.2's order).
pub fn state(run: &Value) -> (String, &'static str) {
    let st = s(run, "status");
    let end = end_word(run);
    if !end.is_empty() { return (end.into(), "parked"); }
    let parked = truthy(&run["paused"]) || matches!(s(run, "waitingOn").as_str(), "paused" | "usage");
    let waits = !live::open_waiting(run).is_empty() || !arr(run, "asks").is_empty() || truthy(&run["capHit"]) || matches!(s(run, "waitingOn").as_str(), "ask" | "cap" | "manager");
    match st.as_str() {
        "finishing" => ("Finished: your decision".into(), "warn"),
        "crashed" => ("Crashed".into(), "bad"),
        "failed" => ("Failed".into(), "bad"),
        "finished" => ("Finished".into(), "parked"),
        "stopped" => ("Stopped".into(), "parked"),
        "paused" => ("Paused".into(), "parked"),
        _ if live::active(&st) && parked => ("Paused".into(), "parked"),
        "waiting" => ("Waiting on you".into(), "warn"),
        _ if live::active(&st) && waits => ("Waiting on you".into(), "warn"),
        "running" => ("Running".into(), "ok"),
        "starting" => ("Starting".into(), "ok"),
        _ => (st, "parked"),
    }
}
/// The bar's word at a past moment.
pub fn replay_word(short: &str) -> String { if short.is_empty() { "Replay".into() } else { format!("Replay of {short}") } }

/// " from the kanban card", " by the trigger "Nightly"".
pub fn started_from(run: &Value) -> String {
    let t = &run["trigger"];
    if !t.is_object() { String::new() } else if !s(t, "cardId").is_empty() { " from the kanban card".into() } else { let name = s(t, "name"); if name.is_empty() { name } else { format!(" by the trigger \"{name}\"") } }
}

/// What the bar draws.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Bar {
    pub name: String,
    pub short: String,
    /// The change request's title.
    pub title: String,
    pub word: String,
    pub dot: &'static str,
    /// Somebody works: the dot breathes.
    pub works: bool,
    pub departments: bool,
    /// The handoffs' limit; what it cost, when anything.
    pub handoffs: i64,
    pub max_handoffs: i64,
    pub cost: String,
    pub started: String,
    pub from: String,
    pub branch: String,
    pub pause: bool,
    pub resume: bool,
    pub stop: bool,
    pub director: String,
}
pub fn bar(run: &Value, now: i64) -> Bar {
    let st = s(run, "status");
    let (word, dot) = state(run);
    let paused = truthy(&run["paused"]) || st == "paused";
    let f = words::run_figures(run, now as f64);
    let caps = &run["caps"];
    let name = [s(run, "factoryName"), s(&run["snapshot"], "name")].into_iter().find(|x| !x.is_empty()).unwrap_or_else(|| "Factory".into());
    let max = |a: i64, k: &str| if a > 0 { a } else { n(caps, k) as i64 };
    Bar {
        name, short: live::short(run), title: live::one_line(&s(&run["cr"], "title")).trim().into(),
        works: dot == "ok" && run["view"]["working"] == Value::Bool(true), word, dot,
        departments: !tree::departments(&run["snapshot"]).is_empty(),
        handoffs: if run["handoffs"].is_number() { n(run, "handoffs") as i64 } else { f.handoffs }, max_handoffs: max(f.max_handoffs, "maxHandoffs"),
        cost: words::run_cost(run).filter(|c| *c > 0.0).map(live::money).unwrap_or_default(),
        started: answers::iso_ms(&s(run, "createdAt")).map(|t| day_time(t as i64, now)).unwrap_or_default(), from: started_from(run), branch: s(run, "branch"),
        pause: matches!(st.as_str(), "running" | "waiting") && !paused,
        // (A crashed one is picked up by Recover.)
        resume: paused && live::takes_answers(&st) && st != "finishing",
        stop: matches!(st.as_str(), "running" | "waiting" | "paused" | "crashed" | "finishing"),
        director: s(run, "managerChatId"),
    }
}

// ─── What needs the person ───

/// The one action that answers the line.
#[derive(Clone, PartialEq, Debug)]
pub enum Act {
    Recover, CarryOn, Resume,
    /// The Director's chat, at a card of its band ("" none).
    Chat(String),
    /// The question's own place, in Detail.
    Answer,
    Move(String),
}
#[derive(Clone, PartialEq, Debug)]
pub struct Need { pub tone: &'static str, pub text: String, pub mono: String, pub tail: String, pub act: Option<(Act, &'static str)> }
impl Need {
    fn new(tone: &'static str, text: impl Into<String>, act: Option<(Act, &'static str)>) -> Option<Self> { Some(Need { tone, text: text.into(), mono: String::new(), tail: String::new(), act }) }
    pub fn whole(&self) -> String { format!("{}{}{}", self.text, self.mono, self.tail) }
}

/// Said once, at the top, with the one action that answers it.
pub fn needs(run: &Value) -> Option<Need> {
    let st = s(run, "status");
    let dir = !s(run, "managerChatId").is_empty();
    let chat = |card: &str, label: &'static str| dir.then(|| (Act::Chat(card.into()), label));
    if st == "crashed" {
        let why = Some(s(&run["crash"], "reason")).filter(|x| !x.is_empty()).unwrap_or_else(|| "it was interrupted".into());
        return Need::new("bad", format!("{} Recover picks it up where it was.", live::sentence(&format!("It stopped: {why}"))), Some((Act::Recover, "Recover")));
    }
    if !live::active(&st) { return None; }
    if st == "finishing" { return Need::new("warn", "Done. The result is in the Director's chat: merge it, ask for changes, keep the branch or discard it.", chat("", "Open the result")); }
    let waiting = live::open_waiting(run);
    if truthy(&run["capHit"]) || waiting.iter().any(|w| w.kind == "cap") { return Need::new("warn", limit_line(run), Some((Act::CarryOn, "Let it carry on"))); }
    if let Some(q) = asks(run).first() { return Need::new("warn", format!("A question for you: {}", live::one_line(&q.prompt)), Some((Act::Answer, "Answer"))); }
    let for_you: Vec<WaitItem> = waiting.into_iter().filter(|w| matches!(w.kind.as_str(), "permission" | "secret")).collect();
    if let Some(l) = live::wait_line(&for_you) { return Some(Need { tone: "warn", text: l.before, mono: l.mono, tail: l.after, act: chat(&for_you[0].key(), "Open its chat") }); }
    if s(run, "waitingOn") == "manager" { return Need::new("warn", "The Director is talking to you in its chat", chat("", "Open its chat")); }
    if let Some(p) = arr(run, "pcsAway").iter().find(|p| b(p, "overdue")) {
        let pc = Some(s(p, "worker")).filter(|x| !x.is_empty()).unwrap_or_else(|| "A PC".into());
        return Need::new("warn", format!("{pc} has been offline {}; its steps wait for it", words::plural(n(p, "minutes") as u64, "minute", "minutes")), Some((Act::Move(s(p, "workerId")), "Move to this server")));
    }
    if truthy(&run["paused"]) || st == "paused" { return Need::new("info", Some(words::paused_text(&run["paused"])).filter(|x| !x.is_empty()).unwrap_or_else(|| "Paused".into()), Some((Act::Resume, "Resume"))); }
    None
}
/// "It reached its limit (90 minutes)".
pub fn limit_line(run: &Value) -> String {
    let c = &run["capHit"];
    if n(c, "limit") > 0.0 { format!("It reached its limit ({} {})", n(c, "limit"), if s(c, "which") == "maxMinutes" { "minutes" } else { "handoffs" }) } else { "It reached its limit".into() }
}
/// The questions open now, as waiting items; from an older server the run's own list.
pub fn asks(run: &Value) -> Vec<WaitItem> {
    let list: Vec<WaitItem> = live::open_waiting(run).into_iter().filter(|w| w.kind == "ask").collect();
    if !list.is_empty() || run["view"].is_object() || !answerable(run) { return list; }
    arr(run, "asks").iter().map(|a| { let mut w = WaitItem::from_json(a); w.kind = "ask".into(); w }).collect()
}

// ─── Who works ───

/// One pill under the bar.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Worker {
    pub key: String,
    pub name: String,
    pub what: String,
    pub dot: &'static str,
    pub chat: String,
    pub quiet: bool,
    pub tip: String,
}
/// Everyone at a step now and what they do; then who waits for a seat.
pub fn workers(run: &Value) -> Vec<Worker> {
    let st = s(run, "status");
    if !live::active(&st) { return vec![]; }
    let paused = truthy(&run["paused"]);
    let mut out = vec![];
    if !matches!(st.as_str(), "crashed" | "paused") {
        for t in arr(run, "tokens").iter().filter(|t| matches!(s(t, "status").as_str(), "work" | "answer")) {
            let e = &run["employees"][s(t, "employeeId")];
            let (busy, act, state, job, pc) = (s(e, "busy"), s(&e["activity"], "text"), s(&e["activity"], "state"), s(t, "job"), s(t, "waitingForPc"));
            let blocked = b(t, "blocked");
            let what = if b(e, "held") { "Held by the Director".into() } else if blocked { "Needs permission".into() } else if !pc.is_empty() { format!("Waiting for {pc}") } else if paused { "Paused".into() }
                else if !job.is_empty() { format!("Job: {}", first(&job, 50)) } else if !act.is_empty() { live::one_line(&act) } else if s(t, "status") == "answer" { "Deciding".into() }
                else if (!busy.is_empty() && busy == s(t, "id")) || state == "working" { "Working".into() } else if !busy.is_empty() { "Queued".into() } else if s(e, "chatId").is_empty() { "Not started".into() } else { "Waiting".to_string() };
            let who = s(t, "employeeId");
            let name = [tree::shown_name(tree::person(&run["snapshot"], &who)), s(t, "employee")].into_iter().find(|x| !x.is_empty()).unwrap_or_else(|| "Someone".into());
            let chat = s(e, "chatId");
            let quiet = matches!(what.as_str(), "Not started" | "Queued" | "Waiting");
            let dot = if blocked { "warn" } else if (what == "Working" || state == "working") && !paused { "ok" } else { "parked" };
            out.push(Worker { key: s(t, "id"), dot, tip: if chat.is_empty() { String::new() } else { format!("Open {name}'s transcript") }, name, what, chat, quiet });
        }
    }
    for x in arr(run, "waitingForSeat") {
        out.push(Worker { key: format!("seat:{}", s(x, "tokenId")), name: s(x, "employee"), what: "Waiting its turn".into(), dot: "parked", quiet: true, tip: "Waiting for a free seat: the run's limit on people at once".into(), ..Default::default() });
    }
    out
}

// ─── A step ───

/// One visit of a step.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Visit { pub who: String, pub finished: bool, pub no: usize, pub summary: String, pub answers: String, pub skills: Vec<String> }
/// The card of a step pressed on the canvas.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Step {
    pub id: String,
    pub icon: &'static str,
    pub tone: &'static str,
    pub name: String,
    pub role: String,
    pub facts: Vec<(&'static str, String)>,
    /// Its person's chat (the Director's: `director`).
    pub chat: String,
    pub director: bool,
    pub person: String,
    pub hint: &'static str,
    pub visits: Vec<Visit>,
}

/// A branch as it stands (convert.js `branchStateText`).
pub fn branch_words(b: &replay::BranchState) -> String {
    if b.out { format!("out, round {}", b.round) } else if b.stopped { format!("stopped in round {}", b.round) } else if b.escalated { format!("escalated in round {}", b.round) }
        else if b.round > 0 { format!("back ({})", words::plural(b.round as u64, "round", "rounds")) } else { "not sent".into() }
}

/// `run`: the run at the point shown; `live`: that is now.
pub fn step(run: &Value, id: &str, live: bool) -> Option<Step> {
    let f = &run["snapshot"];
    let node = tree::node(f, id)?;
    let ty = tree::node_type(node);
    let director = tree::is_director_node(Some(node));
    let who = { let w = tree::roster_of_node(Some(node)); if w.is_empty() && ty == "decision" { tree::answered_by(node).to_string() } else { w } };
    let person = tree::person(f, &who);
    let names = crate::factories::detail::rows::Names::of(run);
    let dept = person.filter(|p| s(p, "role") == "manager").map(|p| Some(s(p, "department")).filter(|d| !d.is_empty()).unwrap_or_else(|| tree::shown_name(Some(p))));
    let e = &run["employees"][who.as_str()];
    let chat = if !live { String::new() } else if who == tree::MANAGER_ID { s(run, "managerChatId") } else { s(e, "chatId") };
    let retired = live && b(e, "retired");
    let done: Vec<&Value> = arr(run, "history").iter().filter(|h| s(h, "type") == "handoff" && s(h, "nodeId") == id).collect();
    let token = arr(run, "tokens").iter().find(|t| s(t, "nodeId") == id);
    let now = match token {
        Some(_) if live && !answerable(run) => format!("here when it {}", match s(run, "status").as_str() { "crashed" => "crashed", "stopped" | "failed" => "stopped", _ => "ended" }),
        Some(t) => match s(t, "status").as_str() { "work" => "working on it", "answer" => "deciding", "ask" => "waiting for your reply", "join" => "waiting for the other branches", "wait" => "waiting", "idle" => "waiting for its branches", "delegated" => "waiting on a job", "finished" => "finished", _ => "here" }.into(),
        None => if done.is_empty() { "not reached yet".into() } else { "done".to_string() },
    };
    let mut facts = vec![];
    if let Some(p) = person {
        let model = s(p, "model");
        facts.push(("Who", format!("{}{}{}", tree::shown_name(Some(p)), if model.is_empty() { model } else { format!(" · {model}") }, dept.as_ref().map(|d| format!(" · manager of {d}")).unwrap_or_default())));
    }
    facts.push(("Now", format!("{now}{}", if retired { " · session stopped for now" } else { "" })));
    if !done.is_empty() { facts.push(("Visits", done.len().to_string())); }
    if let Some(m) = arr(run, "branches").iter().map(replay::Branches::from_json).find(|m| m.node_id == id).filter(|m| !m.list.is_empty()) {
        facts.push(("Branches", format!("{}{}", m.list.iter().map(|b| format!("{}: {}", b.name, branch_words(b))).collect::<Vec<_>>().join(" · "), if m.unread > 0 { format!(" · {} to read", m.unread) } else { String::new() })));
    }
    if let Some(br) = token.map(|t| &t["branch"]).filter(|x| x.is_object()) {
        let (home, bid) = (s(br, "home"), s(br, "id"));
        let name = tree::branches_of(tree::node(f, &home)).into_iter().find(|x| x.id == bid).map(|x| x.name).filter(|x| !x.is_empty()).unwrap_or(bid);
        facts.push(("Branch", format!("{name} · round {}", n(br, "round"))));
    }
    let label = tree::shown_label(Some(node));
    let name = [label, tree::shown_name(person), ty.to_string()].into_iter().find(|x| !x.is_empty()).unwrap_or_default();
    let visits = done.iter().enumerate().rev().map(|(i, h)| Visit {
        who: names.who(&s(h, "by")), finished: b(h, "finish"), no: i + 1, summary: s(h, "summary"),
        answers: h["answers"].as_object().filter(|a| !a.is_empty()).map(|a| a.iter().map(|(k, v)| format!("{}: {}", Some(tree::shown_label(tree::node(f, k))).filter(|x| !x.is_empty()).unwrap_or_else(|| k.clone()), said(v))).collect::<Vec<_>>().join(" · ")).unwrap_or_default(),
        skills: arr(h, "skills").iter().filter_map(|k| k.as_str()).map(|k| format!("/{}", k.rsplit(':').next().unwrap_or(k))).collect(),
    }).collect();
    Some(Step {
        id: id.into(), icon: match ty { "manager" => "crown", "decision" => "decide", "ask" => "ask", "wait" => "wait", _ => "user" }, tone: if ty != "manager" { "" } else if director { "warn" } else { "accent" },
        role: dept.map(|d| format!("Manager of {d}")).unwrap_or_default(), facts, director: who == tree::MANAGER_ID, person: tree::shown_name(person),
        hint: if !live || person.is_none() || !chat.is_empty() { "" } else if retired { "Their session is stopped for now; it comes back with its memory when the work needs them" } else { "No live session right now" },
        chat, name, visits,
    })
}
fn said(v: &Value) -> String { match v { Value::Array(l) if l.is_empty() => "none".into(), Value::Array(l) => l.iter().map(said).collect::<Vec<_>>().join(", "), Value::String(x) => x.clone(), x => x.to_string() } }

// ─── A past moment ───

/// What waited then: a question, or somebody's request ("Ada asked to use Bash: pnpm build").
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Waited { pub icon: &'static str, pub head: String, pub mono: String, pub sub: String }
/// The questions and permissions open after the run's `n`th history line.
/// Without a journal its questions alone are known.
pub fn waited(run: &Value, events: &[Value], n: usize) -> Vec<Waited> {
    let names = crate::factories::detail::rows::Names::of(run);
    let at = |t: Option<i64>| t.map(hm).filter(|x| !x.is_empty()).map(|x| format!("Asked at {x}")).unwrap_or_default();
    let (questions, permissions) = match replay::moment_after(&replay::Line::of_run(run), events, n) {
        Some(m) => { let o = replay::open_at(run, events, m); (o.questions, o.permissions) }
        None => (replay::questions_after(run, n), vec![]),
    };
    questions.into_iter().map(|q| Waited { icon: "ask", head: q.prompt, mono: String::new(), sub: at(q.at) }).chain(permissions.into_iter().map(|p| {
        let who = Some(names.who(&p.employee_id)).filter(|x| !x.is_empty()).unwrap_or(p.employee);
        let mono = ["command", "url", "file_path", "path"].iter().map(|k| s(&p.input, k)).find(|x| !x.is_empty()).unwrap_or_default();
        let up = p.passed.iter().map(|w| if w == "gatekeeper" { "the Gatekeeper".into() } else { names.who(w) }).collect::<Vec<_>>().join(", then ");
        let secret = p.kind == "secret";
        Waited { icon: if secret { "key" } else { "shield" }, head: if secret { format!("{who} asked to use a secret") } else { format!("{who} asked to use {}", p.tool_name) }, mono, sub: [at(p.at), if up.is_empty() { up } else { format!("Passed on by {up}") }].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" · ") }
    })).collect()
}

#[cfg(test)]
#[path = "say_tests.rs"]
mod tests;
