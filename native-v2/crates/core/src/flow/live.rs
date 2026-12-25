//! Ports what the canvas says about a run while it goes (redesign-8-4a.md 9.3; R7a 3.4.2, 3.4.3), Android's
//! android/app/src/main/java/mv/obitech/crundi/ui/planning/FactoryGraph.kt `RunView` (nodeLive, deptLine,
//! directorLine, closedLive, used, hot, outNow, returnsToRead, doing, activeIds, state) and `ServerView`, the port of
//! tools/factory-flow/src/live.js liveDecor: with the server's `view` (capability 'factory-run-view') its words
//! and states are used as they are; without it (an older server, or the replay: replay.rs) the same are worked
//! out from the run.
//!
//! And the server's run `view` as the screens read it (Android's api/model/Planning.kt RunView, ViewRow, WaitItem,
//! FactoryRun.openWaiting and canResume; ui/planning/FactoryCards.kt FactoryWords, shownRows, treeItem, foldable,
//! deptCount, bandItems; FactoryRun.kt cardOf; FactoryPane.kt BenchWords.card): short, line, lineTone, working,
//! figures, the tree and its rows, out, returns, waiting and departments. Held by every file of
//! scripts/fixtures/factory-view/ as FactoryViewTest.kt reads them, the view's and RunView's cases of
//! FactoryLiveTest.kt, and scripts/fixtures/flow-canvas/runs.json (real runs, with and without their view).
//!
//! The run and its view stay serde_json::Value; the types here are readers over them. `now` and the time zone
//! (a "Finished 21:02") are arguments.

use std::collections::{HashMap, HashSet};

use chrono::{FixedOffset, TimeZone};
use serde_json::Value;

use super::replay::{
    flag, int, node_name, text, Branches, BranchState, Line, ReplaySeats, REPLAY_TOKEN,
};
use super::tree::{
    branch_tree, dept_name, edges, employee_id, is_director_node, is_manager_node, items, node, node_id, node_type, nodes, person, roster_of_node, shown_label, shown_name, source, source_handle, target,
};

/// A state dot (the design system's DsDotKind): Ok is green, someone at work; Parked hollow and still.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dot {
    Ok,
    Warn,
    Bad,
    Idle,
    Parked,
}

/// A line's tone: plain (--t3), idle (not started, faded), warn or bad.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Tone {
    #[default]
    Plain,
    Idle,
    Warn,
    Bad,
}

impl Tone {
    /// The server's name for it ("" plain).
    pub fn from_key(s: &str) -> Self {
        match s {
            "idle" => Tone::Idle,
            "warn" => Tone::Warn,
            "bad" => Tone::Bad,
            _ => Tone::Plain,
        }
    }
    /// Its name as the server writes it.
    pub fn key(self) -> &'static str {
        match self {
            Tone::Plain => "",
            Tone::Idle => "idle",
            Tone::Warn => "warn",
            Tone::Bad => "bad",
        }
    }
}

fn since_of(v: &Value) -> Option<i64> {
    v.get("since").and_then(|x| x.as_i64().or_else(|| x.as_f64().map(|f| f as i64)))
}

// ─── The run's own rows ───

/// Where a token is in a manager's branches: the manager node `home`, the branch `id` and its `round`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TokenBranch {
    pub home: String,
    pub id: String,
    pub round: i64,
}

/// One token of the run (RunToken): where it is, its status, who holds it, a job the Director handed out.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Token {
    pub id: String,
    pub node_id: String,
    pub label: String,
    pub status: String,
    pub employee_id: String,
    pub employee: String,
    pub blocked: bool,
    pub job: Option<String>,
    pub branch: Option<TokenBranch>,
}

impl Token {
    /// One row of the run's `tokens`.
    pub fn from_json(v: &Value) -> Self {
        Token {
            id: text(v, "id").into(),
            node_id: text(v, "nodeId").into(),
            label: text(v, "label").into(),
            status: text(v, "status").into(),
            employee_id: text(v, "employeeId").into(),
            employee: text(v, "employee").into(),
            blocked: flag(v, "blocked"),
            job: v.get("job").and_then(Value::as_str).map(String::from),
            branch: v.get("branch").filter(|b| b.is_object()).map(|b| TokenBranch { home: text(b, "home").into(), id: text(b, "id").into(), round: int(b, "round") }),
        }
    }
}

/// One loop of a run ('factory-run-limits'): its connection, its limit (0 none) and the rounds used.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Loop {
    pub edge_id: String,
    pub max_rounds: i64,
    pub used: i64,
}

// ─── The server's view ───

/// The tiles: a clock runs from `since` (ms) while it is set; none means still.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Figures {
    pub elapsed_ms: i64,
    pub max_minutes: i64,
    pub handoffs: i64,
    pub max_handoffs: i64,
    pub cost_usd: f64,
    pub since: Option<i64>,
}

impl Figures {
    /// The view's `figures`.
    pub fn from_json(v: &Value) -> Self {
        Figures {
            elapsed_ms: int(v, "elapsedMs"),
            max_minutes: int(v, "maxMinutes"),
            handoffs: int(v, "handoffs"),
            max_handoffs: int(v, "maxHandoffs"),
            cost_usd: v.get("costUsd").and_then(Value::as_f64).unwrap_or(0.0),
            since: since_of(v),
        }
    }
    /// The elapsed time at `now`: grows only while the clock runs.
    pub fn elapsed_at(&self, now: i64) -> i64 {
        match self.since {
            Some(s) => self.elapsed_ms.max(now - s),
            None => self.elapsed_ms,
        }
    }
}

/// A tree row's state: its dot as the server names it (live, warn, bad, idle, done, ok, parked, ""), a timer from
/// `since`, its text, a done tick and a tag.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct RowState {
    pub dot: String,
    pub since: Option<i64>,
    pub text: String,
    pub tick: bool,
    pub tag: String,
}

/// What a row opens: the chat, the step on the canvas, the token.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Target {
    pub chat_id: String,
    pub node_id: String,
    pub token_id: String,
}

/// One row of the run's (or the definition's) tree, in order, with its `level` and `parent`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Row {
    pub id: String,
    pub parent: String,
    pub level: i64,
    /// director, manager, department, branch, employee, step, ask, after...
    pub kind: String,
    pub icon: String,
    pub name: String,
    pub k: String,
    pub sub: String,
    pub sub_tone: Tone,
    pub state: Option<RowState>,
    /// Open unless the server says otherwise.
    pub open: bool,
    pub target: Option<Target>,
}

impl Row {
    /// One row of a `tree`.
    pub fn from_json(v: &Value) -> Self {
        Row {
            id: text(v, "id").into(),
            parent: text(v, "parent").into(),
            level: int(v, "level"),
            kind: text(v, "kind").into(),
            icon: text(v, "icon").into(),
            name: text(v, "name").into(),
            k: text(v, "k").into(),
            sub: text(v, "sub").into(),
            sub_tone: Tone::from_key(text(v, "subTone")),
            state: v.get("state").filter(|s| s.is_object()).map(|s| RowState { dot: text(s, "dot").into(), since: since_of(s), text: text(s, "text").into(), tick: flag(s, "tick"), tag: text(s, "tag").into() }),
            open: v.get("open").and_then(Value::as_bool).unwrap_or(true),
            target: v.get("target").filter(|t| t.is_object()).map(|t| Target { chat_id: text(t, "chatId").into(), node_id: text(t, "nodeId").into(), token_id: text(t, "tokenId").into() }),
        }
    }
    /// The rows of a `tree` array (the run's view, or GET /api/factories/get).
    pub fn list(v: &Value) -> Vec<Row> {
        v.as_array().map(|l| l.iter().map(Row::from_json).collect()).unwrap_or_default()
    }
}

/// A branch out of its home: where it is (`step`) and its `words`, its round of `of` (0: no limit).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ViewOut {
    pub home: String,
    pub branch: String,
    pub name: String,
    pub dept: String,
    pub round: i64,
    pub of: i64,
    pub step: String,
    pub words: String,
    pub tone: Tone,
    pub since: Option<i64>,
}

/// A branch back at its home, and whether its manager is reading it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ViewReturn {
    pub home: String,
    pub branch: String,
    pub name: String,
    pub what: String,
    pub words: String,
    pub at: String,
    pub reading: bool,
}

/// A department in the view: its `state` (not-started, out, working, waiting, finished, after, stopped,
/// escalated), round, when it finished and the step after its Finish.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ViewDepartment {
    pub node_id: String,
    pub name: String,
    pub manager: String,
    pub state: String,
    pub round: i64,
    pub finished_at: String,
    /// The step after its Finish: (nodeId, label).
    pub after: Option<(String, String)>,
}

/// Where an Ask waits: the branch `id` of `home`, named `name`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WaitBranch {
    pub home: String,
    pub id: String,
    pub name: String,
}

/// One reply an Ask offers.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WaitReply {
    pub id: String,
    pub label: String,
    pub hint: String,
}

/// One thing the run waits on the person for. `kind`: permission, ask, secret, cap, crash, finish, pc-away.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WaitItem {
    pub kind: String,
    pub id: String,
    pub title: String,
    pub head: String,
    pub mono: String,
    pub sub: String,
    pub who: String,
    pub dept: String,
    pub passed_by: String,
    pub why: String,
    pub cwd: String,
    pub can_rule: Option<bool>,
    pub secret: bool,
    pub token_id: String,
    pub node_id: String,
    /// An object, or only its name as a plain string (UAT F190).
    pub branch: Option<WaitBranch>,
    pub prompt: String,
    pub replies: Vec<WaitReply>,
    pub other: bool,
    pub skip: bool,
    pub action: String,
    pub label: String,
    pub worker_id: String,
    /// The Director's own request, waiting in its chat (UAT WC-9).
    pub own: bool,
    pub rule: String,
}

impl WaitItem {
    /// One item of `waiting`.
    pub fn from_json(v: &Value) -> Self {
        let branch = match v.get("branch") {
            Some(Value::String(s)) => Some(WaitBranch { name: s.clone(), ..WaitBranch::default() }),
            Some(b) if b.is_object() => Some(WaitBranch { home: text(b, "home").into(), id: text(b, "id").into(), name: text(b, "name").into() }),
            _ => None,
        };
        let s = |k: &str| text(v, k).to_string();
        WaitItem {
            kind: s("kind"),
            id: s("id"),
            title: s("title"),
            head: s("head"),
            mono: s("mono"),
            sub: s("sub"),
            who: s("who"),
            dept: s("dept"),
            passed_by: s("passedBy"),
            why: s("why"),
            cwd: s("cwd"),
            can_rule: v.get("canRule").and_then(Value::as_bool),
            secret: flag(v, "secret"),
            token_id: s("tokenId"),
            node_id: s("nodeId"),
            branch,
            prompt: s("prompt"),
            replies: items(v, "replies").into_iter().map(|r| WaitReply { id: text(r, "id").into(), label: text(r, "label").into(), hint: text(r, "hint").into() }).collect(),
            other: flag(v, "other"),
            skip: flag(v, "skip"),
            action: s("action"),
            label: s("label"),
            worker_id: s("workerId"),
            own: flag(v, "own"),
            rule: s("rule"),
        }
    }

    /// One card per thing: a permission by id, an ask by token, the rest by kind and id or title.
    pub fn key(&self) -> String {
        match self.kind.as_str() {
            "permission" => format!("p:{}", self.id),
            "ask" => format!("a:{}", if self.token_id.is_empty() { &self.node_id } else { &self.token_id }),
            _ => format!("{}:{}", self.kind, if self.id.is_empty() { &self.title } else { &self.id }),
        }
    }

    /// The Director's chat card a Waiting row opens in the panel (BenchWords.card): a permission's id, an ask's token.
    pub fn card(&self) -> Option<&str> {
        let c = match self.kind.as_str() {
            "permission" => self.id.as_str(),
            "ask" => self.token_id.as_str(),
            _ => "",
        };
        (!c.is_empty()).then_some(c)
    }
}

/// The card a run screen's Waiting row opens (FactoryRun.kt cardOf): an ask's token, else the item's id.
pub fn card_of(w: &WaitItem) -> Option<&str> {
    let c = if w.kind == "ask" { w.token_id.as_str() } else { w.id.as_str() };
    (!c.is_empty()).then_some(c)
}

/// The run's `view` (spec 1.5); a list row's carries only short, line, lineTone, working and figures.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct View {
    pub short: String,
    pub line: String,
    pub line_tone: Tone,
    /// Somebody is at work on a step right now; None from an older server.
    pub working: Option<bool>,
    pub figures: Figures,
    pub tree: Vec<Row>,
    pub out: Vec<ViewOut>,
    pub returns: Vec<ViewReturn>,
    pub waiting: Vec<WaitItem>,
    pub departments: Vec<ViewDepartment>,
}

impl View {
    /// A `view` object.
    pub fn from_json(v: &Value) -> Self {
        let out = items(v, "out")
            .into_iter()
            .map(|o| ViewOut {
                home: text(o, "home").into(),
                branch: text(o, "branch").into(),
                name: text(o, "name").into(),
                dept: text(o, "dept").into(),
                round: int(o, "round"),
                of: int(o, "of"),
                step: text(o, "step").into(),
                words: text(o, "words").into(),
                tone: Tone::from_key(text(o, "tone")),
                since: since_of(o),
            })
            .collect();
        let returns = items(v, "returns")
            .into_iter()
            .map(|r| ViewReturn { home: text(r, "home").into(), branch: text(r, "branch").into(), name: text(r, "name").into(), what: text(r, "what").into(), words: text(r, "words").into(), at: text(r, "at").into(), reading: flag(r, "reading") })
            .collect();
        let departments = items(v, "departments")
            .into_iter()
            .map(|d| ViewDepartment {
                node_id: text(d, "nodeId").into(),
                name: text(d, "name").into(),
                manager: text(d, "manager").into(),
                state: text(d, "state").into(),
                round: int(d, "round"),
                finished_at: text(d, "finishedAt").into(),
                after: d.get("after").filter(|a| a.is_object()).map(|a| (text(a, "nodeId").to_string(), text(a, "label").to_string())),
            })
            .collect();
        View {
            short: text(v, "short").into(),
            line: text(v, "line").into(),
            line_tone: Tone::from_key(text(v, "lineTone")),
            working: v.get("working").and_then(Value::as_bool),
            figures: v.get("figures").map(Figures::from_json).unwrap_or_default(),
            tree: v.get("tree").map(Row::list).unwrap_or_default(),
            out,
            returns,
            waiting: items(v, "waiting").into_iter().map(WaitItem::from_json).collect(),
            departments,
        }
    }

    /// A run's view, when the server sent one.
    pub fn of_run(run: &Value) -> Option<View> {
        run.get("view").filter(|v| v.is_object()).map(View::from_json)
    }
}

// ─── The run's state, for what it can still take ───

/// The run holds its project: starting, running, waiting, paused, finishing or crashed.
pub fn active(status: &str) -> bool {
    matches!(status, "starting" | "running" | "waiting" | "paused" | "finishing" | "crashed")
}

/// It can be answered, resumed or have a wait ended: not once it is over, and a crashed one only recovers.
pub fn takes_answers(status: &str) -> bool {
    active(status) && status != "crashed"
}

/// What waits for the person now (the web's waitingOf): nothing once it is over, only the crash on a crashed one.
pub fn open_waiting(run: &Value) -> Vec<WaitItem> {
    let status = text(run, "status");
    View::of_run(run).map(|v| v.waiting).unwrap_or_default().into_iter().filter(|w| takes_answers(status) || (status == "crashed" && w.kind == "crash")).collect()
}

/// It is stopped at a pause or a limit it can be sent on from (not once its result is being decided).
pub fn can_resume(run: &Value) -> bool {
    let status = text(run, "status");
    let set = |k: &str| run.get(k).is_some_and(|v| !v.is_null());
    takes_answers(status) && status != "finishing" && (set("paused") || set("capHit") || status == "paused")
}

/// The run's short id ("r7"): the server's, on the summary or its view, never one made here; "" from an older server.
pub fn short(run: &Value) -> String {
    let s = text(run, "short");
    if !s.is_empty() {
        return s.into();
    }
    run.get("view").map(|v| text(v, "short").to_string()).unwrap_or_default()
}

// ─── Words (FactoryWords, the web's word for word) ───

/// A duration as the design system writes it (dsWorkTime): "4:05" under an hour, "1:52:10" from one.
pub fn work_time(ms: i64) -> String {
    let s = ms.max(0) / 1000;
    let (h, m) = (s / 3600, (s / 60) % 60);
    if h > 0 { format!("{h}:{m:02}:{:02}", s % 60) } else { format!("{m}:{:02}", s % 60) }
}

/// "$18.40".
pub fn money(usd: f64) -> String {
    format!("${}", crate::gauge::to_fixed(usd, 2))
}

/// The tiles' words: Time, Handoffs, Cost (O4).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct FigureWords {
    pub time: String,
    pub time_of: String,
    pub handoffs: String,
    pub handoffs_of: String,
    pub cost: String,
}

/// Time, Handoffs, Cost at `now`: the clock grows only while `since` is set.
pub fn figures(f: &Figures, now: i64) -> FigureWords {
    FigureWords {
        time: work_time(f.since.map_or(f.elapsed_ms, |s| now - s)),
        time_of: if f.max_minutes > 0 { format!("of {}", work_time(f.max_minutes * 60_000)) } else { String::new() },
        handoffs: f.handoffs.to_string(),
        handoffs_of: if f.max_handoffs > 0 { format!("of {}", f.max_handoffs) } else { String::new() },
        cost: money(f.cost_usd),
    }
}

/// "Time 1:52:10 of 8:00:00 · Handoffs 34 of 200 · $18.40" (the narrow info line).
pub fn info_line(f: &Figures, now: i64) -> String {
    let w = figures(f, now);
    let of = |s: &str| if s.is_empty() { String::new() } else { format!(" {s}") };
    format!("Time {}{} \u{b7} Handoffs {}{} \u{b7} {}", w.time, of(&w.time_of), w.handoffs, of(&w.handoffs_of), w.cost)
}

/// A name or a line of words as one line shows it: each line break and each control character is one space.
pub fn one_line(s: &str) -> String {
    s.replace("\r\n", " ").chars().map(|c| if c.is_control() || matches!(c, '\u{2028}' | '\u{2029}') { ' ' } else { c }).collect()
}

/// A sentence ends with its stop.
pub fn sentence(s: &str) -> String {
    let t = s.trim();
    match t.chars().last() {
        None => String::new(),
        Some(c) if ".!?\u{2026}".contains(c) => t.into(),
        Some(_) => format!("{t}."),
    }
}

/// "Panel dev, in Web shell, wants to run a command": the server's `head`, else made from who and dept or the sub line.
pub fn perm_head(w: &WaitItem) -> String {
    if !w.head.is_empty() {
        return w.head.clone();
    }
    let (mut who, mut dept) = (w.who.clone(), w.dept.clone());
    if who.is_empty() && !w.sub.is_empty() {
        let parts: Vec<&str> = w.sub.split(", ").collect();
        who = parts[0].into();
        if dept.is_empty() {
            dept = parts[1..].join(", ");
        }
    }
    let what = if w.secret { "wants to use a secret" } else if !w.mono.is_empty() { "wants to run a command" } else { "asks for permission" };
    if who.is_empty() {
        return if w.title.is_empty() { format!("A team member {what}") } else { w.title.clone() };
    }
    format!("{who}{} {what}", if dept.is_empty() { String::new() } else { format!(", in {dept},") })
}

/// "In apps/web. Passed up by Web lead, who cannot allow commands in this run.": the server's sentence as it is, else made.
pub fn perm_why(w: &WaitItem) -> String {
    let why = w.why.trim();
    if why.starts_with("In ") || why.starts_with("Passed up by ") {
        return why.into();
    }
    let mut out = Vec::new();
    if !w.cwd.is_empty() {
        out.push(format!("In {}.", w.cwd));
    }
    let by = w.passed_by.as_str();
    match why.strip_prefix(by).and_then(|r| r.strip_prefix(' ')) {
        Some(rest) if !by.is_empty() => out.push(format!("Passed up by {by}, who {}", sentence(rest))),
        _ => {
            if !by.is_empty() {
                out.push(format!("Passed up by {by}."));
            }
            if !why.is_empty() {
                out.push(sentence(why));
            }
        }
    }
    out.join(" ")
}

/// A one-line card's button: what it does, its word and its icon.
#[derive(Clone, Debug, PartialEq)]
pub struct LineAct {
    pub action: String,
    pub label: String,
    pub icon: String,
}

/// The one-line cards' button (secret, cap, crash, finish, pc-away); the item's own action and label win.
pub fn line_act(w: &WaitItem) -> LineAct {
    let (action, label, icon) = match w.kind.as_str() {
        "secret" => ("unlock", "Unlock", "key"),
        "cap" => ("carry-on", "Let it carry on", "play"),
        "crash" => ("recover", "Recover", "rotate-ccw"),
        "finish" => ("open", "Open the result", "flag"),
        "pc-away" => ("move", "Move to this server", "server"),
        _ => (if w.action.is_empty() { "open" } else { w.action.as_str() }, "Open", "chevron-right"),
    };
    let or = |own: &str, d: &str| if own.is_empty() { d.to_string() } else { own.to_string() };
    LineAct { action: or(&w.action, action), label: or(&w.label, label), icon: icon.into() }
}

/// The pressed button's echo while its answer goes.
pub fn busy(key: &str) -> &'static str {
    match key {
        "allow-once" | "allow-run" => "Allowing…",
        "deny" => "Denying…",
        "unlock" => "Unlocking…",
        "carry-on" => "Carrying on…",
        "recover" => "Recovering…",
        "open" => "Opening…",
        "move" => "Moving…",
        _ => "Sending…",
    }
}

/// The Waiting card's row icon.
pub fn row_icon(kind: &str) -> &'static str {
    match kind {
        "permission" => "shield",
        "ask" => "ask",
        "secret" => "key",
        "finish" => "flag",
        "pc-away" => "server",
        _ => "alert-triangle",
    }
}

/// Words with one part in mono (a command): `before`, `mono`, `after`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct MonoText {
    pub before: String,
    pub mono: String,
    pub after: String,
}

impl MonoText {
    /// The whole of it, as plain words.
    pub fn text(&self) -> String {
        format!("{}{}{}", self.before, self.mono, self.after)
    }
}

fn or<'s>(a: &'s str, b: &'s str) -> &'s str {
    if a.is_empty() { b } else { a }
}

/// "Waiting for you: allow `pnpm build` and 1 more", or None when nothing waits.
pub fn wait_line(waiting: &[WaitItem]) -> Option<MonoText> {
    let w = waiting.first()?;
    let more = if waiting.len() > 1 { format!(" and {} more", waiting.len() - 1) } else { String::new() };
    let said = |s: String| MonoText { before: s, mono: String::new(), after: more.clone() };
    Some(match w.kind.as_str() {
        "permission" => MonoText { before: "Waiting for you: allow ".into(), mono: or(&w.mono, or(&w.title, "a command")).into(), after: more.clone() },
        "ask" => said(format!("Waiting for your answer: {}", or(&w.title, or(&w.prompt, "a question")))),
        "crash" => said(format!("Crashed: {}", or(&w.sub, "recover it to carry on"))),
        _ => said(format!("Waiting for you: {}", or(&w.title, "a decision"))),
    })
}

/// "Ask me, in the Owner branch", else the item's sub, else "Ask me".
pub fn ask_head(w: &WaitItem) -> String {
    match w.branch.as_ref().filter(|b| !b.name.is_empty()) {
        Some(b) => format!("Ask me, in the {} branch", b.name),
        None => or(&w.sub, "Ask me").into(),
    }
}

/// The Waiting card's row: "Allow `cmd`" for a permission, else the title or the prompt.
pub fn row_title(w: &WaitItem) -> MonoText {
    if w.kind == "permission" && !w.mono.is_empty() {
        return MonoText { before: "Allow ".into(), mono: w.mono.clone(), after: String::new() };
    }
    MonoText { before: or(&w.title, &w.prompt).into(), ..MonoText::default() }
}

/// The Waiting card's row's second line.
pub fn row_sub(w: &WaitItem) -> String {
    if w.kind == "ask" { format!("{}. Answer in the Director\u{2019}s chat", or(&w.sub, "Ask me")) } else { w.sub.clone() }
}

/// What the Director's docked chat shows in its band: the waiting items less its own requests (decision 22).
pub fn band_items(waiting: &[WaitItem]) -> Vec<&WaitItem> {
    waiting.iter().filter(|w| !w.own).collect()
}

// ─── The tree (1.5.3) ───

/// The rows that show, each with whether it sits in a department's frame: a row shows unless a parent above it is
/// folded; `folds` by row id override a row's own `open`.
pub fn shown_rows<'r>(rows: &'r [Row], folds: &HashMap<String, bool>) -> Vec<(&'r Row, bool)> {
    let by_id: HashMap<&str, &Row> = rows.iter().map(|r| (r.id.as_str(), r)).collect();
    let open_of = |r: &Row| folds.get(&r.id).copied().unwrap_or(r.open);
    let mut out = Vec::new();
    'rows: for r in rows {
        let mut in_dept = false;
        let mut p = by_id.get(r.parent.as_str());
        let mut guard = 0;
        while let Some(x) = p {
            if guard >= 64 {
                break;
            }
            if !open_of(x) {
                continue 'rows;
            }
            in_dept |= x.kind == "department";
            p = by_id.get(x.parent.as_str());
            guard += 1;
        }
        out.push((r, in_dept));
    }
    out
}

/// The default icon of a row's kind (the web's TREE_ICON).
pub fn tree_icon(kind: &str) -> &'static str {
    match kind {
        "director" | "manager" | "department" => "crown",
        "branch" => "branch",
        "ask" => "ask",
        _ => "user",
    }
}

/// A view row as the tree draws it (treeItem): the icon tint by `kind` (director warn, manager and department
/// accent) is the drawing's.
#[derive(Clone, Debug, PartialEq)]
pub struct TreeItem {
    pub key: String,
    pub name: String,
    pub level: i64,
    pub icon: String,
    pub kind: Option<String>,
    pub sub: Option<String>,
    pub sub_warn: bool,
    pub dept: bool,
    pub in_frame: bool,
    /// Faded: not started and still.
    pub idle: bool,
    pub children: bool,
    pub open: bool,
}

/// A row as the tree draws it; `in_dept` from shown_rows.
pub fn tree_item(r: &Row, rows: &[Row], folds: &HashMap<String, bool>, in_dept: bool) -> TreeItem {
    let kids = rows.iter().any(|x| x.parent == r.id);
    let idle = r.state.as_ref().is_some_and(|s| s.dot == "idle" && s.since.is_none() && !s.tick && s.text.is_empty());
    TreeItem {
        key: r.id.clone(),
        name: r.name.clone(),
        level: r.level,
        icon: or(&r.icon, tree_icon(&r.kind)).into(),
        kind: (!r.k.is_empty()).then(|| r.k.clone()),
        sub: (!r.sub.is_empty()).then(|| r.sub.clone()),
        sub_warn: matches!(r.sub_tone, Tone::Warn | Tone::Bad),
        dept: r.kind == "department",
        in_frame: in_dept,
        idle,
        children: kids,
        open: kids && folds.get(&r.id).copied().unwrap_or(r.open),
    }
}

/// The rows with children (Open all and Close all set each).
pub fn foldable(rows: &[Row]) -> Vec<&str> {
    let kids: HashSet<&str> = rows.iter().map(|r| r.parent.as_str()).collect();
    rows.iter().filter(|r| kids.contains(r.id.as_str())).map(|r| r.id.as_str()).collect()
}

/// How many departments and branches the tree's head counts.
pub fn dept_count(rows: &[Row]) -> usize {
    rows.iter().filter(|r| r.kind == "department" || (r.level == 1 && (r.kind == "branch" || r.kind == "ask"))).count()
}

// ─── The canvas in a run ───

/// A step's state in a run.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NodeState {
    Idle,
    Visited,
    Active,
    Retired,
}

/// Who is at a step this second and what they are doing, from their chat.
#[derive(Clone, Debug, PartialEq)]
pub struct Doing {
    pub who: String,
    pub text: String,
    pub state: String,
    pub chat_id: String,
    pub job: Option<String>,
}

/// What a node shows in a run: its dot, the sub line and its tone (Warn when it waits on the person; "" keeps the
/// node's own line), the tick when `done`, faded when `not_started`, and the start of its timer (only while live).
#[derive(Clone, Debug, PartialEq)]
pub struct NodeLive {
    pub dot: Dot,
    pub sub: String,
    pub tone: Tone,
    pub done: bool,
    pub not_started: bool,
    pub since: Option<i64>,
}

/// A frame's line in a run and its tone.
#[derive(Clone, Debug, PartialEq)]
pub struct FrameLine {
    pub text: String,
    pub tone: Tone,
}

impl FrameLine {
    fn plain(text: impl Into<String>) -> Self {
        FrameLine { text: text.into(), tone: Tone::Plain }
    }
}

/// A branch out now, for the Out now card: "Shell", "Web shell, round 2", "Web reviewer" (Android's `where` is
/// `place`).
#[derive(Clone, Debug, PartialEq)]
pub struct OutRow {
    pub name: String,
    pub place: String,
    pub at: String,
    pub warn: bool,
    pub node_id: String,
}

/// A return its manager has not read yet: "UI", "back from UI reviewer, for Mobile lead", and when it came (ms).
#[derive(Clone, Debug, PartialEq)]
pub struct ReturnRow {
    pub name: String,
    pub words: String,
    pub at: Option<i64>,
    pub node_id: String,
}

/// What the run says about each step, frame and connection. `live`: the point shown is now (not a replay, not
/// the Factories tab's page). `since`: each node's live clock start (`server_since` of the view); `times`: when
/// each history line was made, by its seq (replay.rs `times`); `tz` the person's time zone.
pub struct RunView<'a> {
    run: Option<&'a Value>,
    pub live: bool,
    since: HashMap<String, i64>,
    times: HashMap<i64, i64>,
    tz: FixedOffset,
    snapshot: Option<&'a Value>,
    history: Vec<Line>,
    tokens: Vec<Token>,
    branches: Vec<Branches>,
    view: Option<View>,
    visited: HashSet<String>,
    moving: bool,
    /// Jobs the Director handed out, each drawn on the first step of its person: (node id, token index).
    jobs: Vec<(String, usize)>,
    replay: bool,
}

impl<'a> RunView<'a> {
    /// The view of `run` (None: no run), live or not (a replay, the Factories tab's page).
    pub fn new(run: Option<&'a Value>, live: bool, since: HashMap<String, i64>, times: HashMap<i64, i64>, tz: FixedOffset) -> Self {
        let snapshot = run.and_then(|r| r.get("snapshot")).filter(|s| s.is_object());
        let history = run.map(Line::of_run).unwrap_or_default();
        let tokens: Vec<Token> = run.map(|r| items(r, "tokens").into_iter().map(Token::from_json).collect()).unwrap_or_default();
        let branches = run.map(|r| items(r, "branches").into_iter().map(Branches::from_json).collect()).unwrap_or_default();
        let status = run.map(|r| text(r, "status")).unwrap_or("");
        let moving = live && run.is_some() && !matches!(status, "crashed" | "paused" | "stopped" | "finished");
        let mut visited: HashSet<String> = HashSet::new();
        if run.is_some() {
            visited.extend(history.iter().filter(|h| !h.node_id.is_empty()).map(|h| h.node_id.clone()));
            visited.extend(tokens.iter().map(|t| t.node_id.clone()));
            visited.extend(snapshot.map(nodes).unwrap_or_default().into_iter().filter(|n| node_type(n) == "start").map(|n| node_id(n).to_string()));
        }
        let mut jobs: Vec<(String, usize)> = Vec::new();
        if moving {
            for (i, t) in tokens.iter().enumerate().filter(|(_, t)| t.job.is_some() && t.status == "work") {
                let busy = |id: &str| tokens.iter().any(|k| k.node_id == id && (k.status == "work" || k.status == "answer"));
                let at = snapshot.map(nodes).unwrap_or_default().into_iter().find(|n| (node_type(n) == "employee" || is_manager_node(Some(n))) && employee_id(n) == t.employee_id && !busy(node_id(n)));
                if let Some(at) = at.map(node_id) {
                    if !jobs.iter().any(|j| j.0 == at) {
                        jobs.push((at.into(), i));
                    }
                }
            }
        }
        RunView {
            run,
            live,
            since,
            times,
            tz,
            snapshot,
            replay: tokens.iter().any(|t| t.id == REPLAY_TOKEN),
            history,
            tokens,
            branches,
            view: run.and_then(View::of_run),
            visited,
            moving,
            jobs,
        }
    }

    fn node(&self, id: &str) -> Option<&'a Value> {
        self.snapshot.and_then(|f| node(f, id))
    }

    fn employee(&self, id: &str) -> Option<&'a Value> {
        self.run.and_then(|r| r.get("employees")).and_then(|e| e.get(id)).filter(|e| e.is_object())
    }

    fn activity(&self, id: &str) -> (&'a str, &'a str) {
        let a = self.employee(id).and_then(|e| e.get("activity")).filter(|a| a.is_object());
        a.map(|a| (text(a, "text"), text(a, "state"))).unwrap_or(("", ""))
    }

    /// The tokens at this step.
    pub fn tokens(&self, id: &str) -> Vec<&Token> {
        self.tokens.iter().filter(|t| t.node_id == id).collect()
    }

    fn job_at(&self, id: &str) -> Option<&Token> {
        self.jobs.iter().find(|j| j.0 == id).map(|j| &self.tokens[j.1])
    }

    /// A live run that is not moving (crashed, paused, stopped, finished): no green anywhere; where someone was
    /// stays marked, hollow (F238).
    pub fn still(&self) -> bool {
        self.live && self.run.is_some() && !self.moving
    }

    /// Who is here now and what they are doing, from their chat; None when nobody is at work here.
    pub fn doing(&self, id: &str) -> Option<Doing> {
        if !self.moving {
            return None;
        }
        let director = is_director_node(self.node(id));
        if let Some(t) = self.tokens(id).into_iter().find(|t| t.status == "work" || t.status == "answer") {
            let e = self.employee(&t.employee_id);
            let chat = e.map(|e| text(e, "chatId")).unwrap_or("");
            let chat = if !chat.is_empty() { chat } else if director { self.run.map(|r| text(r, "managerChatId")).unwrap_or("") } else { "" };
            let name = e.map(|e| text(e, "name")).unwrap_or("");
            let who = if !t.employee.is_empty() {
                t.employee.clone()
            } else if !name.is_empty() {
                name.into()
            } else {
                let n = shown_name(self.snapshot.and_then(|f| person(f, &t.employee_id)));
                if n.is_empty() && director { "Director".into() } else { n }
            };
            let (said, state) = self.activity(&t.employee_id);
            let said = if !said.is_empty() { said } else if t.status == "answer" { "Deciding" } else { "Starting" };
            return Some(Doing { who, text: said.into(), state: state.into(), chat_id: chat.into(), job: None });
        }
        let job = self.job_at(id)?;
        let e = self.employee(&job.employee_id);
        let (said, state) = self.activity(&job.employee_id);
        let what = if !said.is_empty() { said.to_string() } else { job.job.as_deref().unwrap_or("").lines().next().unwrap_or("").chars().take(60).collect() };
        Some(Doing {
            who: or(&job.employee, e.map(|e| text(e, "name")).unwrap_or("")).into(),
            text: format!("Job: {what}"),
            state: state.into(),
            chat_id: e.map(|e| text(e, "chatId")).unwrap_or("").into(),
            job: Some(job.id.clone()),
        })
    }

    /// Where the work is, for the camera to follow: steps with someone working, deciding, asking, waiting or
    /// joining there, and the steps a job is drawn on.
    pub fn active_ids(&self) -> Vec<String> {
        if self.run.is_none() || !self.live {
            return Vec::new();
        }
        let at = self.tokens.iter().filter(|t| !t.node_id.is_empty() && t.job.is_none() && matches!(t.status.as_str(), "work" | "answer" | "ask" | "wait" | "join"));
        let mut ids: Vec<String> = at.map(|t| t.node_id.clone()).chain(self.jobs.iter().map(|j| j.0.clone())).collect();
        ids.sort();
        ids.dedup();
        ids
    }

    /// The step's state: work there now, its person retired, reached, or not yet.
    pub fn state(&self, id: &str) -> NodeState {
        if self.run.is_none() {
            return NodeState::Idle;
        }
        let emp = self.node(id).map(employee_id).filter(|e| !e.is_empty()).and_then(|e| self.employee(e));
        if !self.tokens(id).is_empty() || self.job_at(id).is_some() {
            NodeState::Active
        } else if emp.is_some_and(|e| flag(e, "retired")) {
            NodeState::Retired
        } else if self.visited(id) {
            NodeState::Visited
        } else {
            NodeState::Idle
        }
    }

    /// The run reached this step: a line made there, a token there, or the Start.
    pub fn visited(&self, id: &str) -> bool {
        self.visited.contains(id)
    }

    fn blocked(&self, t: &[&Token]) -> bool {
        t.iter().any(|t| t.blocked)
            || t.first().is_some_and(|f| self.run.map(|r| items(r, "permissions")).unwrap_or_default().into_iter().any(|p| !flag(p, "sent") && !text(p, "employee").is_empty() && text(p, "employee") == f.employee))
    }

    /// The last thing said at this step (the newest handoff there).
    pub fn last_summary(&self, id: &str) -> Option<&str> {
        self.history.iter().rev().find(|h| h.node_id == id && !h.summary.is_empty()).map(|h| h.summary.as_str())
    }

    fn branches_at(&self, home: &str) -> Option<&Branches> {
        self.branches.iter().find(|b| b.node_id == home)
    }

    /// One of a manager's branches as it stands in the run.
    pub fn branch_state(&self, home: &str, id: &str) -> Option<&BranchState> {
        self.branches_at(home)?.list.iter().find(|b| b.id == id)
    }

    /// A loop's limit and use in the run ('factory-run-limits').
    pub fn loop_of(&self, edge_id: &str) -> Option<Loop> {
        let l = self.run.map(|r| items(r, "loops")).unwrap_or_default().into_iter().find(|l| text(l, "edgeId") == edge_id)?;
        Some(Loop { edge_id: edge_id.into(), max_rounds: int(l, "maxRounds"), used: int(l, "used") })
    }

    /// The returns `home` has not read yet: the newest branch-backs, as many as the server counts unread.
    pub fn unread_returns(&self, home: &str) -> Vec<&Line> {
        let n = self.branches_at(home).map_or(0, |b| b.unread).max(0) as usize;
        let backs: Vec<&Line> = self.history.iter().filter(|h| h.kind == "branch-back" && h.node_id == home).collect();
        backs[backs.len().saturating_sub(n)..].to_vec()
    }

    /// "2 of 3 out, 1 unread".
    fn branches_line(b: &Branches) -> String {
        let out = b.list.iter().filter(|x| x.out).count();
        format!("{out} of {} out{}", b.list.len(), if b.unread > 0 { format!(", {} unread", b.unread) } else { String::new() })
    }

    /// What the server's view says of a node: its first tree row there, where that has a state (live.js liveDecor).
    /// Nothing is green and no clock runs while the run stands still.
    fn row_live(&self, id: &str) -> Option<NodeLive> {
        let r = self.view.as_ref()?.tree.iter().find(|r| r.target.as_ref().is_some_and(|t| t.node_id == id))?;
        let s = r.state.as_ref()?;
        let dot = match s.dot.as_str() {
            "live" if self.still() => Dot::Parked,
            "live" => Dot::Ok,
            "ok" | "done" => Dot::Idle,
            "warn" => Dot::Warn,
            "bad" => Dot::Bad,
            _ => Dot::Parked,
        };
        Some(NodeLive { dot, sub: r.sub.clone(), tone: r.sub_tone, done: s.tick, not_started: s.dot.is_empty() && !s.tick && self.tokens(id).is_empty(), since: s.since.filter(|_| self.moving) })
    }

    /// What a node shows in the run: the server's own row on it ("Panel dev waits for a permission"), else (an older
    /// server, the replay) these words. A job drawn on a person's step shows there while nothing else is at work, and
    /// the Director's step says how a run that is over ended. None without a run.
    pub fn node_live(&self, id: &str) -> Option<NodeLive> {
        self.run?;
        let mut out = match self.row_live(id) {
            Some(x) => match self.doing(id).filter(|d| d.job.is_some() && x.dot != Dot::Ok) {
                Some(d) => NodeLive { dot: Dot::Ok, sub: d.text, tone: Tone::Plain, done: false, not_started: false, ..x },
                None => x,
            },
            None => self.own_live(id),
        };
        if let Some(how) = self.ended().filter(|_| is_director_node(self.node(id))) {
            (out.sub, out.tone) = (how.into(), Tone::Plain);
        }
        Some(out)
    }

    fn own_live(&self, id: &str) -> NodeLive {
        let b = self.branches_at(id).filter(|b| !b.list.is_empty());
        let clock = if self.moving { self.since.get(id).copied() } else { None };
        let shown = |dot, sub: String, done, not_started| NodeLive { dot, sub, tone: Tone::Plain, done, not_started, since: None };
        match self.state(id) {
            NodeState::Active => {
                let mut t = self.tokens(id);
                if t.is_empty() {
                    t.extend(self.job_at(id));
                }
                let first = t.first().map(|t| t.status.as_str()).unwrap_or("");
                let (sub, warn) = if self.blocked(&t) {
                    ("Needs you: a permission".to_string(), true)
                } else if first == "ask" {
                    ("Waiting for your answer".into(), true)
                } else if let Some(b) = b.filter(|b| first == "idle" || b.list.iter().any(|x| x.out)) {
                    (Self::branches_line(b), false)
                } else if let Some(d) = self.doing(id) {
                    (d.text, false)
                } else {
                    let w = match first {
                        "wait" => "Waiting",
                        "join" | "idle" => "Waiting for its branches",
                        "finished" => "Finished",
                        "answer" => "Deciding",
                        _ => "Working",
                    };
                    (w.into(), false)
                };
                let dot = if warn { Dot::Warn } else if self.still() { Dot::Parked } else { Dot::Ok };
                NodeLive { dot, sub, tone: if warn { Tone::Warn } else { Tone::Plain }, done: false, not_started: false, since: clock }
            }
            NodeState::Retired => shown(Dot::Idle, "Retired".into(), true, false),
            NodeState::Visited => shown(Dot::Idle, b.map(Self::branches_line).unwrap_or_default(), true, false),
            NodeState::Idle => shown(Dot::Parked, String::new(), false, true),
        }
    }

    fn hm(&self, ms: i64) -> String {
        self.tz.timestamp_millis_opt(ms).single().map(|d| d.format("%H:%M").to_string()).unwrap_or_default()
    }

    /// A department's frame line in the run (live.js frames): the server's word on it ("Out, round 1": its round in
    /// its parent's branch; "Working", "Finished 21:02, then Web tester", "Escalated in round 1" in warn). Without
    /// one (an older server, the replay) the same from the run: at work first, then finished only when its
    /// manager's last turn was its Finish, not started until it took one (F266). None: the frame keeps its own line.
    pub fn dept_line(&self, home: &str) -> Option<FrameLine> {
        self.run?;
        if let Some(d) = self.view.as_ref().and_then(|v| v.departments.iter().find(|d| d.node_id == home)) {
            let at = crate::pace::to_ms(&Value::String(d.finished_at.clone())).map(|t| format!(" {}", self.hm(t))).unwrap_or_default();
            let round = d.round.max(1);
            return match d.state.as_str() {
                "not-started" => Some(FrameLine { text: "Not started".into(), tone: Tone::Idle }),
                "out" | "waiting" => Some(FrameLine::plain(format!("Out, round {round}"))),
                "working" => Some(FrameLine::plain("Working")),
                "finished" => Some(FrameLine::plain(format!("Finished{at}"))),
                "after" => {
                    let then = d.after.as_ref().filter(|a| !a.1.is_empty()).map(|a| format!(", then {}", a.1)).unwrap_or_default();
                    Some(FrameLine::plain(format!("Finished{at}{then}")))
                }
                "stopped" => Some(FrameLine::plain("Stopped")),
                "escalated" => Some(FrameLine { text: format!("Escalated in round {round}"), tone: Tone::Warn }),
                _ => None,
            };
        }
        let last = self.history.iter().rev().find(|h| h.node_id == home && (h.kind == "handoff" || h.kind == "escalate"));
        // The replay has only the lines: where each department stood by then is worked out from them (ReplaySeats).
        let seats = self.snapshot.filter(|_| self.replay).map(|f| ReplaySeats::new(f, &self.history));
        let round = match &seats {
            Some(s) => s.round(home),
            None => self
                .snapshot
                .and_then(|f| {
                    let tree = branch_tree(f, false);
                    let m = tree.manager(home)?;
                    self.branch_state(m.parent.as_deref()?, &m.parent_branch).map(|b| b.round)
                })
                .unwrap_or(1),
        };
        if self.branches_at(home).is_some_and(|b| b.list.iter().any(|x| x.out)) {
            return Some(FrameLine::plain(format!("Out, round {}", round.max(1))));
        }
        if seats.as_ref().map_or(!self.tokens(home).is_empty(), |s| s.at_work(home)) {
            return Some(FrameLine::plain("Working"));
        }
        if let Some(last) = last.filter(|l| l.finish) {
            let f = self.snapshot;
            let to = f.and_then(|f| edges(f).into_iter().find(|e| source(e) == home && source_handle(e) == "finish")).and_then(|e| self.node(target(e))).filter(|n| node_type(n) != "manager");
            let at = self.times.get(&last.seq).map(|t| format!(" {}", self.hm(*t))).unwrap_or_default();
            let then = match (f, to) {
                (Some(f), Some(to)) => format!(", then {}", node_name(f, to)),
                _ => String::new(),
            };
            return Some(FrameLine::plain(format!("Finished{at}{then}")));
        }
        // Only the last lines of a long run are sent: what came before them is not known.
        if last.is_some() || self.history.first().is_some_and(|h| h.kind != "start" && h.seq > 1) {
            return None;
        }
        Some(FrameLine { text: "Not started".into(), tone: Tone::Idle })
    }

    /// How a run that is over ended ("Merged"); None while it is not, or when not live.
    fn ended(&self) -> Option<&'static str> {
        let r = self.run.filter(|_| self.live)?;
        let how = match r.get("outcome").map(|o| text(o, "how")).unwrap_or("") {
            "merged" | "auto" => "Merged",
            "kept" => "Kept on its branch",
            "discarded" => "Discarded",
            "undone" => "Merge undone",
            _ => "",
        };
        let status = text(r, "status");
        let over = if !how.is_empty() && matches!(status, "finished" | "stopped" | "merged" | "kept" | "discarded") {
            how
        } else {
            match status {
                "merged" => "Merged",
                "kept" => "Kept on its branch",
                "discarded" => "Discarded",
                _ => "",
            }
        };
        Some(over).filter(|o| !o.is_empty())
    }

    /// The Director's frame's line: how a run that is over ended, else the server's line in its tone ("Mobile and
    /// Web out", "1 waiting on you" in warn); None without either, or when not live.
    pub fn director_line(&self) -> Option<FrameLine> {
        self.run.filter(|_| self.live)?;
        if let Some(over) = self.ended() {
            return Some(FrameLine::plain(over));
        }
        self.view.as_ref().filter(|v| !v.line.is_empty()).map(|v| FrameLine { text: v.line.clone(), tone: v.line_tone })
    }

    /// What a closed department's box shows (Viewer.jsx): the department's own line, with the dot, tick and clock of
    /// the server's first tree row for it (F264), else its manager's; faded until it starts.
    pub fn closed_live(&self, id: &str) -> Option<NodeLive> {
        let own = self.node_live(id)?;
        let line = self.dept_line(id);
        let x = self.row_live(id).unwrap_or(own);
        let tone = line.as_ref().map(|l| l.tone);
        Some(NodeLive {
            sub: line.as_ref().map(|l| l.text.clone()).unwrap_or_default(),
            tone: match tone { Some(Tone::Warn) => Tone::Warn, Some(Tone::Idle) => Tone::Plain, _ => x.tone },
            not_started: tone == Some(Tone::Idle),
            ..x
        })
    }

    /// A connection taken in this run: the server's count (edgeCounts, F245; a department that finished took its
    /// Finish), else, on an older server, both its ends reached.
    pub fn used(&self, edge: &Value) -> bool {
        let Some(counts) = self.run.and_then(|r| r.get("edgeCounts")).filter(|c| c.is_object()) else {
            return self.run.is_some() && self.visited(source(edge)) && self.visited(target(edge));
        };
        int(counts, node_id(edge)) > 0
            || (source_handle(edge) == "finish" && self.view.as_ref().is_some_and(|v| v.departments.iter().any(|d| d.node_id == source(edge) && matches!(d.state.as_str(), "finished" | "after"))))
    }

    /// A connection on the way to where work is now: drawn in ok, held still.
    pub fn hot(&self, edge: &Value) -> bool {
        self.run.is_some() && !self.still() && self.visited(source(edge)) && self.tokens(target(edge)).iter().any(|t| t.status != "idle")
    }

    /// The steps a branch's tokens are at, by name (LiveRun.branchAt).
    fn branch_at(&self, home: &str, branch: &str) -> String {
        let mut names: Vec<String> = Vec::new();
        for t in self.tokens.iter().filter(|t| t.branch.as_ref().is_some_and(|b| b.home == home && b.id == branch)) {
            let n = self.node(&t.node_id);
            let mut name = shown_label(n);
            if name.is_empty() {
                name = shown_name(self.snapshot.and_then(|f| person(f, &roster_of_node(n))));
            }
            if !name.is_empty() && !names.contains(&name) {
                names.push(name);
            }
        }
        names.join(", ")
    }

    /// Branches out now, every manager's, for the Out now card.
    pub fn out_now(&self) -> Vec<OutRow> {
        let mut rows = Vec::new();
        for b in &self.branches {
            for st in b.list.iter().filter(|x| x.out) {
                let toks: Vec<&Token> = self.tokens.iter().filter(|t| t.branch.as_ref().is_some_and(|x| x.home == b.node_id && x.id == st.id)).collect();
                let asking = toks.iter().any(|t| t.status == "ask");
                let stuck = toks.iter().find(|t| self.blocked(&[t]));
                let dept = match (self.snapshot, self.node(&b.node_id)) {
                    (Some(f), n) if is_manager_node(n) => dept_name(f, &b.node_id),
                    _ => String::new(),
                };
                let at = match stuck {
                    Some(t) => format!("{} waits for a permission", or(&t.employee, "Someone")),
                    None if asking => "Ask me waits for your answer".into(),
                    None => self.branch_at(&b.node_id, &st.id),
                };
                let place: Vec<String> = [dept, format!("round {}", st.round)].into_iter().filter(|s| !s.is_empty()).collect();
                let node = toks.first().map(|t| t.node_id.as_str()).filter(|n| !n.is_empty()).unwrap_or(&b.node_id);
                rows.push(OutRow { name: or(&st.name, &st.id).into(), place: place.join(", "), at, warn: stuck.is_some() || asking, node_id: node.into() });
            }
        }
        rows
    }

    /// Returns waiting to be read, every manager's, for the same card.
    pub fn returns_to_read(&self) -> Vec<ReturnRow> {
        let director = self.snapshot.map(nodes).unwrap_or_default().into_iter().find(|n| is_director_node(Some(n))).map(node_id);
        let mut rows = Vec::new();
        for b in &self.branches {
            let reader = if Some(b.node_id.as_str()) == director { "the Director" } else { or(&b.name, "its manager") };
            for h in self.unread_returns(&b.node_id) {
                let from = or(&h.from, &h.after);
                let from = if from.is_empty() { String::new() } else { format!(" from {from}") };
                rows.push(ReturnRow { name: or(&h.name, &h.branch).into(), words: format!("back{from}, for {reader}"), at: self.times.get(&h.seq).copied(), node_id: b.node_id.clone() });
            }
        }
        rows
    }
}

// ─── The server's view on the canvas (ServerView) ───

/// Each node's live clock start, from the tree rows' state (the first row of a node wins).
pub fn server_since(view: &View) -> HashMap<String, i64> {
    let mut out = HashMap::new();
    for r in &view.tree {
        let (Some(at), Some(t)) = (r.state.as_ref().and_then(|s| s.since), r.target.as_ref()) else { continue };
        if !t.node_id.is_empty() {
            out.entry(t.node_id.clone()).or_insert(at);
        }
    }
    out
}

/// "Shell", "Web shell, round 2 of 3", "Web reviewer, reviewing", at the step it names (in the definition `f`).
pub fn server_out(view: &View, f: &Value) -> Vec<OutRow> {
    view.out
        .iter()
        .map(|o| {
            let dept = if o.dept != o.name { o.dept.clone() } else { String::new() };
            let round = if o.round > 0 { format!("round {}{}", o.round, if o.of > 0 { format!(" of {}", o.of) } else { String::new() }) } else { String::new() };
            let place: Vec<String> = [dept, round].into_iter().filter(|s| !s.is_empty()).collect();
            let node = items(f, "nodes").into_iter().find(|n| !o.step.is_empty() && node_name(f, n) == o.step).map(node_id).unwrap_or(&o.home);
            OutRow { name: o.name.clone(), place: place.join(", "), at: o.words.clone(), warn: o.tone == Tone::Warn, node_id: node.into() }
        })
        .collect()
}

/// "Design system read by the Director now", "Tokens queued for Web lead".
pub fn server_returns(view: &View) -> Vec<ReturnRow> {
    view.returns.iter().map(|r| ReturnRow { name: r.name.clone(), words: r.words.clone(), at: crate::pace::to_ms(&Value::String(r.at.clone())), node_id: r.home.clone() }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{android, json};
    use serde_json::json;

    const RUNS: [&str; 7] = ["r7-running.json", "r7-paused.json", "finish-onward-after.json", "finish-onward-round2.json", "branched-finished.json", "waiting-kinds.json", "department-escalated.json"];

    fn utc() -> FixedOffset {
        FixedOffset::east_opt(0).unwrap()
    }

    fn fx(name: &str) -> Value {
        json(&format!("factory-view/{name}"))
    }

    fn view(name: &str) -> View {
        View::from_json(&fx(name)["view"])
    }

    fn done(wrong: Vec<String>, all: usize) {
        assert!(wrong.is_empty(), "{} of {all} differ:\n{}", wrong.len(), wrong.iter().take(40).cloned().collect::<Vec<_>>().join("\n"));
    }

    /// FactoryViewTest everyRunFixtureParses: each run has a tree in order, and every file is read by these tests.
    #[test]
    fn every_run_fixture_parses() {
        let mut wrong = Vec::new();
        let mut all = 0;
        for n in RUNS {
            let v = view(n);
            all += 1;
            if v.tree.is_empty() && n != "waiting-kinds.json" {
                wrong.push(format!("{n} has no tree"));
            }
            let mut seen = HashSet::new();
            for r in &v.tree {
                all += 1;
                if !r.parent.is_empty() && !seen.contains(r.parent.as_str()) {
                    wrong.push(format!("{n}: {}'s parent comes after it", r.id));
                }
                seen.insert(r.id.as_str());
            }
        }
        let known: Vec<&str> = RUNS.iter().copied().chain(["list-rows.json", "definition-tree.json", "kanban-tasks.json", "waiting-on.json"]).collect();
        for e in std::fs::read_dir(crate::fixtures::dir().join("factory-view")).unwrap() {
            let name = e.unwrap().file_name().into_string().unwrap();
            if name.ends_with(".json") {
                all += 1;
                if !known.contains(&name.as_str()) {
                    wrong.push(format!("{name} is not read by these tests"));
                }
            }
        }
        done(wrong, all);
    }

    /// FactoryViewTest runningFiguresTickOnlyWithSince.
    #[test]
    fn running_figures_tick_only_with_since() {
        let v = view("r7-running.json");
        let t = fx("r7-running.json")["now"].as_i64().unwrap();
        assert!(v.figures.since.is_some());
        assert_ne!(figures(&v.figures, t).time, figures(&v.figures, t + 61_000).time);
        let paused = view("r7-paused.json");
        assert!(paused.figures.since.is_none(), "a paused run's clock stands still");
        assert_eq!(figures(&paused.figures, t).time, figures(&paused.figures, t + 61_000).time);
        assert_eq!(figures(&v.figures, t).time_of, "of 8:00:00");
        assert_eq!(money(18.4), "$18.40");
        assert_eq!(v.figures.elapsed_at(v.figures.since.unwrap() + 5_000_000), 5_000_000.max(v.figures.elapsed_ms));
        assert_eq!(paused.figures.elapsed_at(t + 61_000), paused.figures.elapsed_ms);
    }

    /// FactoryViewTest listRowsCarryTheLineAndFigures.
    #[test]
    fn list_rows_carry_the_line_and_figures() {
        let runs = fx("list-rows.json")["runs"].as_array().unwrap().clone();
        assert_eq!(runs.len(), 3);
        assert_eq!(short(&runs[0]), "r7");
        let v: Vec<View> = runs.iter().map(|r| View::of_run(r).unwrap()).collect();
        assert_eq!(v[0].short, "r7");
        // Never one made here: an older server's run has none.
        assert_eq!(short(&json!({ "id": "x", "short": "" })), "");
        assert_eq!(v[0].line, "Web shell finished, Web tester working");
        assert_eq!(v[0].line_tone, Tone::Plain);
        assert!(v[0].tree.is_empty());
        assert_eq!(v.iter().map(|x| x.working).collect::<Vec<_>>(), [Some(true), Some(false), Some(false)]);
        assert_eq!((v[1].line_tone, v[2].line_tone), (Tone::Warn, Tone::Bad));
    }

    /// FactoryViewTest waitingKindsAndTheirWords.
    #[test]
    fn waiting_kinds_and_their_words() {
        let w = view("waiting-kinds.json").waiting;
        // The server's order, what blocks most first.
        assert_eq!(w.iter().map(|x| x.kind.as_str()).collect::<Vec<_>>(), ["permission", "permission", "permission", "permission", "ask", "secret", "cap", "pc-away", "crash", "finish"]);
        let p7 = &w[0];
        assert_eq!(perm_head(p7), "Panel dev, in Web shell, wants to run a command");
        assert_eq!(perm_why(p7), "Passed up by Web lead: I cannot allow commands in this run");
        let moved = WaitItem { why: "Web lead cannot allow commands in this run".into(), cwd: "apps/web".into(), ..p7.clone() };
        assert_eq!(perm_why(&moved), "In apps/web. Passed up by Web lead, who cannot allow commands in this run.");
        // The server's whole sentence wins.
        assert_eq!(perm_head(&WaitItem { head: "Boss".into(), ..p7.clone() }), "Boss");
        assert_eq!(perm_why(&WaitItem { why: "In x. Passed up by y.".into(), ..p7.clone() }), "In x. Passed up by y.");
        // Made here when the server sends no head.
        assert_eq!(perm_head(&WaitItem { head: String::new(), ..p7.clone() }), "Panel dev, in Web shell, wants to run a command");
        let p8 = &w[1];
        assert_eq!(p8.can_rule, Some(false));
        assert_eq!(perm_why(p8), "A secret is answered each time.");
        let p10 = &w[2];
        assert_eq!((p10.cwd.as_str(), p10.mono.as_str()), ("apps/web", "pnpm test"));
        assert!(perm_why(p10).starts_with("In apps/web."));
        let own = &w[3];
        assert!(own.own);
        assert_eq!(own.can_rule, Some(false));
        assert_eq!(own.key(), "p:own:req_41");
        assert_eq!(band_items(&w), w.iter().filter(|x| !x.own).collect::<Vec<_>>());
        assert_eq!(p7.key(), "p:p7");
        let ask = &w[4];
        assert_eq!(ask.key(), "a:t4");
        assert_eq!(ask.branch.as_ref().map(|b| b.name.as_str()), Some("Design"));
        assert_eq!(ask_head(ask), "Ask me, in the Design branch");
        assert_eq!(ask_head(&WaitItem { branch: None, ..ask.clone() }), "Ask me, Design branch");
        assert!(!(ask.other || ask.skip), "no Something else unless the item says");
        assert_eq!(w[5..].iter().map(|x| line_act(x).label).collect::<Vec<_>>(), ["Unlock", "Let it carry on", "Move to this server", "Recover", "Open the result"]);
        assert_eq!(wait_line(&w).unwrap().text(), "Waiting for you: allow pnpm build and 9 more");
        assert_eq!(wait_line(std::slice::from_ref(ask)).unwrap().text(), "Waiting for your answer: Which goes first in phase 2?");
        assert!(wait_line(&[]).is_none());
        let t = row_title(p7);
        assert_eq!((t.text(), t.mono.as_str()), ("Allow pnpm build".to_string(), "pnpm build"), "the command is mono in the Waiting row");
        assert_eq!(row_sub(ask), "Ask me, Design branch. Answer in the Director\u{2019}s chat");
        assert_eq!((busy("allow-run"), busy("ask"), row_icon("finish")), ("Allowing…", "Sending…", "flag"));
    }

    /// FactoryViewTest anAsksBranchIsAnObjectOrAPlainName.
    #[test]
    fn an_asks_branch_is_an_object_or_a_plain_name() {
        let item = |b: Value| WaitItem::from_json(&json!({ "kind": "ask", "sub": "Ask me", "branch": b }));
        assert_eq!(item(json!({ "home": "dir", "id": "b1", "name": "Design" })).branch, Some(WaitBranch { home: "dir".into(), id: "b1".into(), name: "Design".into() }));
        assert_eq!(item(json!("Design")).branch.map(|b| b.name), Some("Design".into()));
        assert_eq!(ask_head(&item(json!("Design"))), "Ask me, in the Design branch");
        assert!(item(Value::Null).branch.is_none());
        let v = View::of_run(&json!({ "id": "r", "canDiff": true, "view": { "working": true, "waiting": [{ "kind": "ask", "branch": "Design" }] } })).unwrap();
        assert_eq!(v.waiting[0].branch.as_ref().map(|b| b.name.as_str()), Some("Design"));
        assert_eq!(v.working, Some(true));
    }

    /// FactoryViewTest anEscalatedDepartmentCountsItsRound.
    #[test]
    fn an_escalated_department_counts_its_round() {
        let v = view("department-escalated.json");
        assert!(v.departments.iter().find(|d| d.state == "escalated").unwrap().round >= 1);
    }

    /// FactoryViewTest treeFoldsHideTheirChildren.
    #[test]
    fn tree_folds_hide_their_children() {
        let rows = view("r7-running.json").tree;
        let shown_by_default = |r: &Row| {
            let mut p = rows.iter().find(|x| x.id == r.parent);
            while let Some(x) = p {
                if !x.open {
                    return false;
                }
                p = rows.iter().find(|y| y.id == x.parent);
            }
            true
        };
        let all = shown_rows(&rows, &HashMap::new());
        assert_eq!(rows.iter().filter(|r| shown_by_default(r)).count(), all.len());
        let top = rows.iter().find(|r| r.parent.is_empty()).unwrap();
        let folded = shown_rows(&rows, &HashMap::from([(top.id.clone(), false)]));
        assert!(folded.iter().any(|(r, _)| r.id == top.id), "the folded root still shows");
        assert!(folded.iter().all(|(r, _)| r.parent != top.id));
        let items: Vec<TreeItem> = all.iter().map(|(r, d)| tree_item(r, &rows, &HashMap::new(), *d)).collect();
        let mut kids: Vec<&str> = items.iter().filter(|i| i.children).map(|i| i.key.as_str()).collect();
        let mut fold = foldable(&rows);
        kids.sort();
        fold.sort();
        assert_eq!(kids, fold);
        assert!(dept_count(&rows) > 0);
        // A row inside a department sits in its frame.
        assert!(all.iter().any(|(r, d)| *d && r.parent.starts_with("dept:")));
    }

    /// FactoryViewTest definitionTreeAndSizes and kanbanCardsCarryTheirRun: the shapes read as they come.
    #[test]
    fn definition_tree_and_kanban_runs() {
        let o = fx("definition-tree.json");
        let tree = Row::list(&o["tree"]);
        assert_eq!((tree[0].id.as_str(), tree[0].icon.as_str()), ("dir", "crown"));
        assert_eq!(o["autocompactSizes"][0].as_i64(), Some(200_000));
        assert_eq!(o["modelWindows"]["claude-haiku-4-5-20251001"].as_i64(), Some(200_000));
        let tasks = fx("kanban-tasks.json")["tasks"].as_array().unwrap().clone();
        let run = |i: usize, k: &str| tasks[i]["run"].get(k).and_then(Value::as_str).map(String::from);
        assert_eq!(run(0, "short").as_deref(), Some("r7"));
        assert_eq!((Tone::from_key(&run(0, "tone").unwrap()), Tone::from_key(&run(1, "tone").unwrap()), Tone::from_key(&run(2, "tone").unwrap())), (Tone::Plain, Tone::Warn, Tone::Bad));
        assert!(tasks[3]["run"].is_null());
    }

    /// FactoryLiveTest's Waiting rows: the card each opens, the words, the info line, what a run that cannot take an
    /// answer still offers (benchRun of the test, in JSON).
    #[test]
    fn waiting_rows_and_what_a_run_still_takes() {
        let bench = json!({
            "id": "run_r7", "short": "r7", "status": "running", "waitingOn": "",
            "view": {
                "line": "2 waiting on you", "lineTone": "warn",
                "figures": { "elapsedMs": 6_730_000, "maxMinutes": 480, "handoffs": 34, "maxHandoffs": 200, "costUsd": 18.4, "since": 1000 },
                "waiting": [
                    { "kind": "permission", "id": "p7", "mono": "pnpm build", "sub": "Panel dev, Web shell" },
                    { "kind": "ask", "tokenId": "t9", "title": "Which goes first in phase 2?", "sub": "Ask me, Owner branch" }
                ],
                "tree": [{ "id": "dir", "kind": "director", "name": "Director", "sub": "Reading Design system's Finish" }]
            }
        });
        let w = View::of_run(&bench).unwrap().waiting;
        assert_eq!((w[0].card(), w[1].card()), (Some("p7"), Some("t9")));
        assert_eq!(WaitItem { kind: "secret".into(), title: "Unlock".into(), ..WaitItem::default() }.card(), None);
        assert_eq!(wait_line(&w).unwrap().text(), "Waiting for you: allow pnpm build and 1 more");
        assert_eq!(row_title(&w[0]).text(), "Allow pnpm build");
        assert_eq!(row_icon(&w[0].kind), "shield");
        assert_eq!(row_sub(&w[1]), "Ask me, Owner branch. Answer in the Director\u{2019}s chat");
        let f = Figures { since: None, ..View::of_run(&bench).unwrap().figures };
        assert_eq!(info_line(&f, 0), "Time 1:52:10 of 8:00:00 \u{b7} Handoffs 34 of 200 \u{b7} $18.40");
        // waitingRowsOpenTheirCard (the run screen's cardOf).
        let item = |v: Value| WaitItem::from_json(&v);
        assert_eq!(card_of(&item(json!({ "kind": "ask", "id": "a1", "tokenId": "tok1" }))), Some("tok1"));
        assert_eq!(card_of(&item(json!({ "kind": "permission", "id": "p7", "tokenId": "t2" }))), Some("p7"));
        assert_eq!(card_of(&item(json!({ "kind": "permission" }))), None);
        // nothingWaitsForThePersonOnARunThatCannotTakeIt.
        let mut r = bench.clone();
        r["view"]["waiting"].as_array_mut().unwrap().push(json!({ "kind": "crash", "id": "crash", "sub": "the server restarted" }));
        r["paused"] = json!({});
        r["capHit"] = json!({});
        assert_eq!(open_waiting(&r).len(), 3);
        let with = |s: &str| {
            let mut x = r.clone();
            x["status"] = json!(s);
            x
        };
        assert_eq!(open_waiting(&with("crashed")).iter().map(|x| x.kind.as_str()).collect::<Vec<_>>(), ["crash"]);
        assert!(!can_resume(&with("crashed")));
        assert!(can_resume(&r));
        for s in ["stopped", "finished", "merged", "discarded"] {
            assert!(open_waiting(&with(s)).is_empty(), "{s}");
            assert!(!can_resume(&with(s)), "{s}");
        }
        assert!(!can_resume(&with("finishing")));
        let crash = item(json!({ "kind": "crash", "id": "crash", "sub": "the server restarted" }));
        assert_eq!(wait_line(&[crash]).unwrap().text(), "Crashed: the server restarted");
        assert_eq!((work_time(40_000), work_time(65 * 60_000)), ("0:40".to_string(), "1:05:00".to_string()));
    }

    /// PlanningFakes.runLive: four at work with what each is doing, one on a job the Director handed out, one
    /// waiting on a permission; the Director talking to the person.
    fn run_live() -> Value {
        let n = |id: &str, t: &str, label: &str, emp: Option<&str>| json!({ "id": id, "type": t, "label": label, "employeeId": emp });
        let e = |id: &str, s: &str, t: &str| json!({ "id": id, "source": s, "target": t });
        let mut edges: Vec<Value> = [("e1", "n_start", "n_lead"), ("e2", "n_lead", "n_api"), ("e3", "n_api", "n_chats"), ("e4", "n_api", "n_work"), ("e5", "n_api", "n_plan"), ("e6", "n_api", "n_ops"), ("e7", "n_chats", "n_join"), ("e8", "n_work", "n_join"), ("e9", "n_plan", "n_join"), ("e10", "n_ops", "n_join"), ("e11", "n_join", "n_test"), ("e12", "n_test", "n_review")]
            .iter()
            .map(|(i, s, t)| e(i, s, t))
            .collect();
        edges.push(json!({ "id": "e13", "source": "n_review", "sourceHandle": "yes", "target": "n_end" }));
        edges.push(json!({ "id": "e14", "source": "n_review", "sourceHandle": "no", "target": "n_join", "maxRounds": 3 }));
        edges.push(json!({ "id": "e15", "kind": "note", "source": "n_api", "target": "n_ci" }));
        let roster: Vec<Value> = [("e_lead", "Lead Android engineer"), ("e_api", "API engineer"), ("e_chats", "Android dev: chats"), ("e_work", "Android dev: workspace"), ("e_plan", "Android dev: planning"), ("e_ops", "Android dev: operations"), ("e_test", "Tester")]
            .iter()
            .map(|(id, name)| json!({ "id": id, "name": name }))
            .collect();
        let snapshot = json!({
            "id": "fac_android", "name": "Android team", "roster": roster, "edges": edges,
            "nodes": [
                n("n_start", "start", "Start", None), n("n_lead", "employee", "Foundation", Some("e_lead")), n("n_api", "employee", "API client", Some("e_api")),
                n("n_chats", "employee", "Chats", Some("e_chats")), n("n_work", "employee", "Workspace", Some("e_work")), n("n_plan", "employee", "Planning", Some("e_plan")),
                n("n_ops", "employee", "Operations", Some("e_ops")), n("n_join", "join", "All areas in", None), n("n_test", "employee", "Test every screen", Some("e_test")),
                n("n_ci", "wait", "Wait for CI", None), n("n_review", "decision", "UI review", None), n("n_end", "end", "End", None)
            ]
        });
        let emp = |chat: &str, name: &str, act: Option<(&str, &str)>| json!({ "chatId": chat, "name": name, "activity": act.map(|(s, t)| json!({ "state": s, "text": t })) });
        json!({
            "id": "run_mvhwe7gr9b668d", "status": "running", "waitingOn": "manager", "managerChatId": "b2c3d4e5f6071829", "snapshot": snapshot,
            "tokens": [
                { "id": "tok1", "nodeId": "n_chats", "status": "work", "employeeId": "e_chats", "employee": "Android dev: chats" },
                { "id": "tok2", "nodeId": "n_plan", "status": "work", "employeeId": "e_plan", "employee": "Android dev: planning" },
                { "id": "tok3", "nodeId": "n_ops", "status": "work", "employeeId": "e_ops", "employee": "Android dev: operations", "blocked": true },
                { "id": "tok5", "nodeId": "", "status": "work", "employeeId": "e_work", "employee": "Android dev: workspace", "job": "Move Downloads.kt onto the API client and drop webkit's CookieManager" }
            ],
            "employees": {
                "e_lead": emp("c1", "Lead Android engineer", None), "e_api": emp("c2", "API engineer", None),
                "e_chats": emp("c3", "Android dev: chats", Some(("working", "Editing Composer.kt"))),
                "e_plan": emp("c4", "Android dev: planning", Some(("working", "Running ./gradlew testPlayDebugUnitTest"))),
                "e_ops": emp("c5", "Android dev: operations", Some(("waiting", "Running adb install -r app-play-debug.apk"))),
                "e_work": emp("c6", "Android dev: workspace", Some(("working", "Reading Downloads.kt")))
            },
            "history": [
                { "seq": 1, "type": "start" },
                { "seq": 2, "type": "handoff", "nodeId": "n_lead", "by": "e_lead", "summary": "Foundation is in place." },
                { "seq": 3, "type": "handoff", "nodeId": "n_api", "by": "e_api", "summary": "API client done and wired." },
                { "seq": 4, "type": "handoff", "nodeId": "n_work", "by": "e_work", "summary": "Git, files and media are native." }
            ]
        })
    }

    fn rv(run: Option<&Value>, live: bool) -> RunView<'_> {
        RunView::new(run, live, HashMap::new(), HashMap::new(), utc())
    }

    /// FactoryLiveTest activeStepsShowWhoAndWhatAndTheJobIsDrawnOnItsPerson.
    #[test]
    fn active_steps_show_who_and_what() {
        let r = run_live();
        let v = rv(Some(&r), true);
        assert_eq!(v.doing("n_chats"), Some(Doing { who: "Android dev: chats".into(), text: "Editing Composer.kt".into(), state: "working".into(), chat_id: "c3".into(), job: None }));
        assert_eq!(v.doing("n_work").map(|d| d.text), Some("Job: Reading Downloads.kt".into()));
        assert_eq!(v.state("n_work"), NodeState::Active);
        assert_eq!(v.active_ids(), ["n_chats", "n_ops", "n_plan", "n_work"]);
        // Not live (the Factories tab's run page): no activity.
        let still = rv(Some(&r), false);
        assert!(still.doing("n_chats").is_none());
        assert!(still.active_ids().is_empty());
        assert_eq!(still.state("n_work"), NodeState::Visited);
        // What each step says (nodeLive).
        let ops = v.node_live("n_ops").unwrap();
        assert_eq!((ops.dot, ops.sub.as_str(), ops.tone), (Dot::Warn, "Needs you: a permission", Tone::Warn));
        assert_eq!(v.node_live("n_chats").unwrap().sub, "Editing Composer.kt");
        let lead = v.node_live("n_lead").unwrap();
        assert_eq!((lead.dot, lead.done, lead.not_started), (Dot::Idle, true, false));
        let test = v.node_live("n_test").unwrap();
        assert_eq!((test.dot, test.not_started), (Dot::Parked, true));
        assert!(rv(None, true).node_live("n_test").is_none());
        // Crashed: still, no green.
        let mut crashed = r.clone();
        crashed["status"] = json!("crashed");
        let c = rv(Some(&crashed), true);
        assert!(c.still() && c.doing("n_chats").is_none());
        assert_eq!(c.node_live("n_chats").unwrap().dot, Dot::Parked);
    }

    /// Phase 8, job L, 18: a step says the server's own row where there is one, as on the web (live.js, Viewer.jsx).
    #[test]
    fn a_step_says_the_servers_row() {
        let f = json("factory-finish-onward.json");
        let o = fx("waiting-kinds.json");
        let token = |n: &str| json!({ "id": format!("t-{n}"), "nodeId": n, "status": "work", "employee": n, "employeeId": n });
        let mut run = json!({ "status": "running", "snapshot": f, "view": o["view"], "tokens": [token("shelldev"), token("paneldev")] });
        let v = rv(Some(&run), true);
        let dev = v.node_live("paneldev").unwrap();
        assert_eq!((dev.dot, dev.sub.as_str(), dev.tone, dev.since.is_some()), (Dot::Warn, "Panel dev waits for a permission", Tone::Warn, true));
        let lead = v.node_live("weblead").unwrap();
        assert_eq!((lead.dot, lead.sub.as_str()), (Dot::Parked, "2 of 2 out"));
        assert_eq!(v.node_live("designer").map(|x| (x.sub, x.not_started)), Some(("Not sent yet".into(), false)));
        // Its own words: the step's line stays the card's where the row has none; a step without a row is core's.
        run["view"]["tree"] = json!([{ "name": "Panel dev", "sub": "", "state": { "dot": "ok", "tick": true }, "target": { "nodeId": "paneldev" } }, { "name": "Shell", "sub": "It failed", "subTone": "bad", "state": { "dot": "bad" }, "target": { "nodeId": "designer" } }]);
        let v = rv(Some(&run), true);
        let dev = v.node_live("paneldev").unwrap();
        assert_eq!((dev.dot, dev.sub.as_str(), dev.done), (Dot::Idle, "", true));
        assert_eq!(v.node_live("designer").map(|x| (x.dot, x.tone)), Some((Dot::Bad, Tone::Bad)));
        assert_eq!(v.node_live("shelldev").map(|x| x.sub), Some("Starting".into()));
        // A job of the Director's, on the step of its person while nothing else is at work there.
        run["tokens"] = json!([{ "id": "j1", "status": "work", "employeeId": text(f["nodes"].as_array().unwrap().iter().find(|n| n["id"] == "designer").unwrap(), "employeeId"), "job": "Draw the icon" }]);
        let x = rv(Some(&run), true).node_live("designer").unwrap();
        assert_eq!((x.dot, x.sub.as_str(), x.tone), (Dot::Ok, "Job: Draw the icon", Tone::Plain));
        // Over: the Director's step says how.
        run["status"] = json!("merged");
        assert_eq!(rv(Some(&run), true).node_live("dir").map(|x| x.sub), Some("Merged".into()));
        assert_ne!(rv(Some(&run), false).node_live("dir").map(|x| x.sub), Some("Merged".into()));
    }

    /// FactoryLiveTest usedConnectionsFollowTheServersCount.
    #[test]
    fn used_connections_follow_the_servers_count() {
        let r = run_live();
        let edges = items(&r["snapshot"], "edges").to_vec();
        let ids = |v: &RunView| edges.iter().filter(|e| v.used(e) && source_handle(e) != "finish").map(|e| text(e, "id").to_string()).collect::<Vec<_>>();
        let with = |c: Value| {
            let mut x = r.clone();
            x["edgeCounts"] = c;
            x
        };
        let counted = with(json!({ "e1": 2 }));
        assert_eq!(ids(&rv(Some(&counted), false)), ["e1"]);
        let none = with(json!({}));
        assert!(ids(&rv(Some(&none), false)).is_empty());
        // An older server sends none: both ends reached.
        let old = with(Value::Null);
        let o = rv(Some(&old), false);
        assert_eq!(ids(&o), edges.iter().filter(|e| o.visited(text(e, "source")) && o.visited(text(e, "target"))).map(|e| text(e, "id").to_string()).collect::<Vec<_>>());
        assert!(ids(&rv(None, false)).is_empty());
        // The way to the work, held still once the run is not moving.
        let e3 = edges.iter().find(|e| text(e, "id") == "e3").unwrap();
        assert!(rv(Some(&r), true).hot(e3));
        let mut paused = r.clone();
        paused["status"] = json!("paused");
        assert!(!rv(Some(&paused), true).hot(e3));
    }

    /// The view's words on the canvas, over the Finish onward example (the r7 run of Android's screens): the
    /// departments, the Director's frame, a closed department's box, Out now and the clocks.
    #[test]
    fn the_views_words_on_the_canvas() {
        let f = json("factory-finish-onward.json");
        let mut wrong = Vec::new();
        let mut all = 0;
        let cases = [
            ("r7-running.json", "running", "Working", Tone::Plain),
            ("r7-paused.json", "paused", "Stopped", Tone::Plain),
            ("finish-onward-after.json", "running", "Finished 20:26, then Web tester", Tone::Plain),
            ("finish-onward-round2.json", "running", "Out, round 2", Tone::Plain),
            ("waiting-kinds.json", "running", "Out, round 1", Tone::Plain),
            ("department-escalated.json", "running", "Escalated in round 1", Tone::Warn),
        ];
        for (name, status, want, tone) in cases {
            let o = fx(name);
            let run = json!({ "id": "run_r7", "status": status, "snapshot": f, "view": o["view"], "tokens": [] });
            let v = rv(Some(&run), true);
            all += 1;
            let got = v.dept_line("weblead");
            if got != Some(FrameLine { text: want.into(), tone }) {
                wrong.push(format!("{name}: weblead says {got:?}, want \"{want}\""));
            }
            all += 1;
            let line = View::from_json(&o["view"]).line;
            if v.director_line().map(|l| l.text) != Some(line.clone()) {
                wrong.push(format!("{name}: the Director's frame says {:?}, want \"{line}\"", v.director_line()));
            }
            // A closed department says its line, with its row's tick.
            let row = View::from_json(&o["view"]).tree.into_iter().find(|r| r.target.as_ref().is_some_and(|t| t.node_id == "weblead")).unwrap();
            let c = v.closed_live("weblead").unwrap();
            all += 1;
            if c.sub != want || c.done != row.state.as_ref().unwrap().tick || (tone == Tone::Warn) != (c.tone == Tone::Warn) {
                wrong.push(format!("{name}: closed {c:?}"));
            }
            all += 1;
            if c.since.is_some() != (status == "running" && row.state.as_ref().unwrap().since.is_some()) {
                wrong.push(format!("{name}: closed clock {:?}", c.since));
            }
        }
        // Out now, where the server says: Web, round 1 of 3, at Web tester.
        let after = view("finish-onward-after.json");
        let out = server_out(&after, &f);
        assert_eq!(out, [OutRow { name: "Web".into(), place: "round 1 of 3".into(), at: "Web tester, working".into(), warn: false, node_id: "webtester".into() }]);
        let since = server_since(&after);
        assert_eq!(since.get("dir"), None);
        assert_eq!(server_returns(&view("branched-finished.json")).len(), view("branched-finished.json").returns.len());
        // Paused: the view's dots that were live stand still.
        let paused = json!({ "status": "paused", "snapshot": f, "view": fx("r7-running.json")["view"], "tokens": [] });
        let p = rv(Some(&paused), true);
        all += 1;
        if p.closed_live("weblead").map(|c| c.dot) == Some(Dot::Ok) {
            wrong.push("paused: a closed department is green".into());
        }
        // The Mobile/Web example finished: its department finished, at the server's time.
        let b = json!({ "status": "finished", "snapshot": android("factory-branched.json")["factory"], "view": fx("branched-finished.json")["view"] });
        all += 1;
        if rv(Some(&b), true).dept_line("lead").map(|l| l.text).as_deref() != Some("Finished 20:30") {
            wrong.push(format!("branched-finished: lead says {:?}", rv(Some(&b), true).dept_line("lead")));
        }
        done(wrong, all);
    }

    /// Real runs (flow-canvas/runs.json, the web's liveDecor cases): without the view as the web's test says,
    /// and with the server's own view saying the same of the department.
    #[test]
    fn real_runs_with_and_without_the_view() {
        let runs = json("flow-canvas/runs.json");
        let mut wrong = Vec::new();
        let mut all = 0;
        let mut check = |ok: bool, what: String| {
            all += 1;
            if !ok {
                wrong.push(what);
            }
        };
        for k in ["running", "paused", "finished"] {
            let run = &runs[k]["run"];
            let events = runs[k]["events"].as_array().unwrap();
            let times = super::super::replay::times(&Line::of_run(run), events);
            let mut bare = run.clone();
            bare["view"] = Value::Null;
            let v = RunView::new(Some(&bare), true, HashMap::new(), times.clone(), utc());
            let view = View::of_run(run).unwrap();
            let w = RunView::new(Some(run), true, server_since(&view), times, utc());
            let lead = v.dept_line("lead").map(|l| l.text).unwrap_or_default();
            let server = w.dept_line("lead").map(|l| l.text).unwrap_or_default();
            check(lead == server, format!("{k}: lead says \"{lead}\" without the view, \"{server}\" with it"));
            match k {
                "running" => {
                    check(v.node_live("dir").map(|x| x.sub).as_deref() == Some("2 of 2 out") && v.node_live("lead").map(|x| x.sub).as_deref() == Some("2 of 2 out"), format!("{k}: managers {:?}", v.node_live("dir")));
                    check(v.node_live("dir").is_some_and(|x| x.dot == Dot::Ok), format!("{k}: dir {:?}", v.node_live("dir")));
                    check(v.node_live("api").is_some_and(|x| x.done && x.dot == Dot::Idle), format!("{k}: api {:?}", v.node_live("api")));
                    check(v.node_live("wr").is_some_and(|x| x.not_started), format!("{k}: wr {:?}", v.node_live("wr")));
                    check(v.node_live("sync").is_some_and(|x| x.dot == Dot::Ok), format!("{k}: sync {:?}", v.node_live("sync")));
                    check(w.node_live("sync").is_some_and(|x| x.since.is_some()), format!("{k}: sync has no clock with the view {:?}", w.node_live("sync")));
                    check(lead == "Out, round 1", format!("{k}: lead \"{lead}\""));
                    let mut names: Vec<String> = v.out_now().into_iter().map(|o| o.name).collect();
                    names.sort();
                    check(names == ["Backend", "Mobile", "UI", "Web"], format!("{k}: out {names:?}"));
                    check(v.out_now().iter().any(|o| o.name == "Backend" && o.place.ends_with("round 2")), format!("{k}: Backend {:?}", v.out_now()));
                    let server_names: Vec<String> = server_out(&view, &run["snapshot"]).into_iter().map(|o| o.name).collect();
                    check(server_names.len() == 4, format!("{k}: the server's out {server_names:?}"));
                    check(v.used(&json!({ "id": "x", "source": "dir", "target": "lead" })), format!("{k}: dir to lead not used"));
                }
                "paused" => {
                    check(["dir", "lead", "sync", "wa"].iter().all(|id| v.node_live(id).is_some_and(|x| x.dot != Dot::Ok && x.since.is_none())), format!("{k}: something is green"));
                }
                _ => {
                    check(v.out_now().is_empty(), format!("{k}: out {:?}", v.out_now()));
                    check(lead.starts_with("Finished"), format!("{k}: lead \"{lead}\""));
                }
            }
        }
        done(wrong, all);
    }

    /// A replayed run (replay.rs) has no timers, and its departments come from the lines.
    #[test]
    fn a_replayed_point_has_no_clock() {
        let runs = json("flow-canvas/runs.json");
        let run = &runs["running"]["run"];
        let n = items(run, "history").len();
        let mut all = 0;
        let mut wrong = Vec::new();
        for k in 1..=n {
            let at = super::super::replay::replay_run(run, k);
            let v = RunView::new(Some(&at), false, HashMap::from([("sync".to_string(), 5)]), HashMap::new(), utc());
            for node in items(&run["snapshot"], "nodes") {
                all += 1;
                if v.node_live(text(node, "id")).is_some_and(|x| x.since.is_some()) {
                    wrong.push(format!("line {k}: {} has a clock", text(node, "id")));
                }
            }
        }
        let end = super::super::replay::replay_run(run, n);
        all += 1;
        if rv(Some(&end), false).dept_line("lead").map(|l| l.text).as_deref() != Some("Out, round 1") {
            wrong.push(format!("the end: {:?}", rv(Some(&end), false).dept_line("lead")));
        }
        done(wrong, all);
    }
}
