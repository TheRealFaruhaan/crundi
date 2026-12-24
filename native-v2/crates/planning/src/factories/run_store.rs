//! One factory run, read and kept in one place for every screen that shows it
//! (docs/build/redesign-8-4a.md 5): the workbench's panel and its cards now,
//! the Factories tab's run screen after it (AD).
//!
//! `open(id, project, cx)` gives the run's store: the same one to everybody,
//! gone when the last of them lets it go. It reads the run's record and the
//! new part of its journal together:
//! - when it is asked for the first time, and by its `factoryRun` events
//!   (`event`, a burst of them one read), while one of its places is on show;
//! - once more after an event that came during a read (`Again`);
//! - once a minute in case an event was missed: the view that shows it draws
//!   `safety(..)`, which asks only while it is in view, the window is the
//!   active one and the run is live.
//!
//! What is drawn from it is a `Part` each: `bar`, `figures`, `tree`,
//! `waiting`, `ctl`, `extra`, `graph`. An answer that changes none of them
//! tells nobody. No clock counts here: `w::elapsed` does, where it is seen.
//!
//! What the person answered is here too (`said`, by the waiting item's key),
//! so a row, a card and the Director's chat's band show the same echo.

use super::{answers::{self, arr, b, n, s, truthy}, store::{Part, Shared}, words};
use crate::util::{enc, toast};
use crundi_core::flow::{live::{self, Dot, Figures, MonoText, Row, WaitItem}, replay};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::{collections::HashMap, rc::Rc, time::Duration};

// ─── What is drawn ───

/// The run's name line: the header of the panel.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Bar {
    pub name: String,
    pub short: String,
    pub task: String,
    /// The dot's tone and whether it breathes; its word.
    pub dot: (&'static str, bool),
    pub tip: &'static str,
    pub since: Option<i64>,
    /// The server says what the run's tree is ('factory-run-view').
    pub view: bool,
}

/// The tiles. The clock runs from `since`; while it does, the time that was
/// worked out by the server differs at each answer and is left out.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Tiles { pub of: Figures }

/// What the run's buttons offer now.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Ctl {
    pub act: Option<Control>,
    /// It holds its project: it can be stopped.
    pub live: bool,
    /// Why it crashed ("" when nobody says).
    pub crash: String,
    pub away: Vec<Away>,
    /// The Director's chat.
    pub director: String,
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Control { Pause, Resume, CarryOn, Recover }

/// A PC of the run that is offline, and who waits for it.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Away { pub id: String, pub pc: String, pub who: String }

/// Under the tree: why it stands still, its Wait steps, its findings.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Extra {
    /// Its words, and whether it crashed (else: paused).
    pub line: Option<(String, bool)>,
    pub waits: Vec<Wait>,
    pub findings: Vec<Finding>,
    pub open: usize,
}
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Wait { pub token: String, pub label: String, pub head: String, pub gives: String, pub last: String, pub url: String, pub two: bool }
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Finding { pub id: String, pub sub: String, pub open: bool }

/// What the canvas draws: the run without what it does not show (a token
/// count changes at every turn), and when each line of its history was made.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Graph { pub run: Value, pub times: HashMap<i64, i64> }

/// What waits for the person, and the line that says so.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Waiting { pub items: Vec<WaitItem>, pub line: Option<MonoText> }

/// What became of an answer.
#[derive(Clone, PartialEq, Debug)]
pub enum Said {
    /// On its way: the button that was pressed ("allow-once", "deny", a reply's id…).
    Busy(String),
    /// The server took it: the card stands still until the next answer of the run.
    Done,
    /// The server's words.
    Refused(String),
}

#[derive(Clone)]
pub struct RunParts {
    pub bar: Entity<Part<Bar>>,
    pub figures: Entity<Part<Tiles>>,
    pub tree: Entity<Part<Vec<Row>>>,
    pub waiting: Entity<Part<Waiting>>,
    pub ctl: Entity<Part<Ctl>>,
    pub extra: Entity<Part<Extra>>,
    pub graph: Entity<Part<Graph>>,
    pub said: Entity<Part<HashMap<String, Said>>>,
    /// Nothing of it yet: "" while it is read, or why it did not come. None: it came.
    pub first: Entity<Part<Option<String>>>,
    /// Counts what came of it: for what works its own words out from the whole run (the tab's screen).
    pub news: Entity<Part<u64>>,
}

// ─── The store ───

type Looks = Rc<dyn Fn(&mut App) -> bool>;

/// One run as the server last gave it.
pub struct Run {
    pub id: String,
    /// Its project, in small letters.
    pub project: String,
    run: Option<Shared<Value>>,
    events: Vec<Value>,
    /// Counts what makes an answer late: another start, a sign-out.
    gn: u64,
    out: bool,
    again: bool,
    /// Something happened to it that no read has seen yet.
    pub(super) due: bool,
    /// The minute's read holds its turn until the answer.
    turn: Option<w::Asked>,
    said: HashMap<String, Said>,
    /// Refused since the last answer of the run: an item gone in the next one takes its card along, so its words are
    /// told then ("That request is no longer waiting: it was denied").
    late: Vec<String>,
    /// Who shows it, and whether it can be seen there now.
    places: Vec<(String, Looks)>,
    pub parts: RunParts,
}

#[derive(Default)]
struct Runs { all: Vec<(String, WeakEntity<Run>)>, gather: bool }
impl Global for Runs {}

/// A burst of events is one read, this long after the first.
const GATHER_MS: u64 = 250;
/// In case an event was missed.
const SAFETY: Duration = Duration::from_secs(60);

/// The store of a run. It reads nothing by itself (`read`).
pub fn open(id: &str, project: &str, cx: &mut App) -> Entity<Run> {
    if let Some(r) = cx.default_global::<Runs>().all.iter().find(|(i, _)| i == id).and_then(|(_, r)| r.upgrade()) { return r; }
    let parts = RunParts { bar: Part::new(cx), figures: Part::new(cx), tree: Part::new(cx), waiting: Part::new(cx), ctl: Part::new(cx), extra: Part::new(cx), graph: Part::new(cx), said: Part::new(cx), first: Part::new(cx), news: Part::new(cx) };
    Part::set(&parts.first, Some(String::new()), cx);
    let r = cx.new(|_| Run { id: id.into(), project: project.to_lowercase(), run: None, events: vec![], gn: 0, out: false, again: false, due: false, turn: None, said: HashMap::new(), late: vec![], places: vec![], parts });
    let runs = cx.default_global::<Runs>();
    runs.all.retain(|(_, r)| r.upgrade().is_some());
    runs.all.push((id.into(), r.downgrade()));
    r
}

impl Run {
    /// The run as it was last read (null before the first answer).
    pub fn value(&self) -> Shared<Value> { self.run.clone().unwrap_or_default() }
    pub fn came(&self) -> bool { self.run.is_some() }
    pub fn journal(&self) -> &[Value] { &self.events }
    /// It holds its project (nothing known of it yet: it may).
    pub fn live(&self) -> bool { self.run.as_ref().is_none_or(|r| live::active(&s(r, "status"))) }
    /// A place that shows it (`key` names it: the panel of a project, the
    /// tab), and whether it is on show there now.
    pub fn shown_at(&mut self, key: &str, look: impl Fn(&mut App) -> bool + 'static) {
        self.places.retain(|(k, _)| k != key);
        self.places.push((key.into(), Rc::new(look)));
    }
    /// Its Wait steps that go on.
    pub fn waits(run: &Entity<Run>, cx: &App) -> Vec<Wait> { run.read(cx).parts.extra.read(cx).get().waits.clone() }
    pub fn left(&mut self, key: &str) { self.places.retain(|(k, _)| k != key); }
}

/// It is on show somewhere.
fn seen(run: &Entity<Run>, cx: &mut App) -> bool {
    let looks: Vec<Looks> = run.read(cx).places.iter().map(|(_, l)| l.clone()).collect();
    looks.iter().any(|l| l(cx))
}

/// Everybody signed out: nothing of any run is kept, no answer on its way counts.
pub fn clear(cx: &mut App) {
    let runs = std::mem::take(&mut cx.default_global::<Runs>().all);
    for r in runs.iter().filter_map(|(_, r)| r.upgrade()) { r.update(cx, |r, _| { r.gn += 1; r.out = false; r.turn = None; r.places.clear(); }); }
}

// ─── Reading ───

/// A read that is out: what it was asked with.
struct Asked { gn: u64, from: usize }

/// Start a read, unless one is out: then `news` (something happened) is asked once more after it.
fn begin(r: &mut Run, news: bool) -> Option<Asked> {
    if r.out { r.again |= news; return None; }
    (r.out, r.again, r.due) = (true, false, false);
    Some(Asked { gn: r.gn, from: r.events.len() })
}

/// Read the run and the new part of its journal. `news`: something happened
/// to it (an event, the person's own answer), so a read that is out already
/// may be older than that.
pub fn read(run: &Entity<Run>, news: bool, cx: &mut App) {
    if crundi_shell::api(cx).is_none() { return; }
    let Some(ask) = run.update(cx, |r, _| begin(r, news)) else { return };
    let id = enc(&run.read(cx).id);
    let (ep, rp) = (format!("/api/factory-runs/events?id={id}&from={}", ask.from), format!("/api/factory-runs/get?id={id}"));
    let me = run.downgrade();
    crundi_shell::call(cx, move |api| {
        let one = |p: &str| match api.get(p) { Err(crundi_core::api::ApiError::SignedOut) => Err(crundi_core::api::ApiError::SignedOut), Err(e) => Ok(json!({ "ok": false, "error": e.to_string() })), Ok(v) => Ok(v) };
        Ok(json!({ "e": one(&ep)?, "r": one(&rp)? }))
    }, move |res, cx| {
        let Some(run) = me.upgrade() else { return };
        if answered(&run, &ask, &res.unwrap_or_else(|e| json!({ "r": { "error": e } })), cx) { read(&run, false, cx); }
    });
}

/// The answer, put in: each part that differs tells its views, and an answer
/// that changes nothing tells nobody. True: read once more.
fn answered(run: &Entity<Run>, ask: &Asked, x: &Value, cx: &mut App) -> bool {
    let (e, a) = (&x["e"], &x["r"]);
    let Some((mut again, changed)) = run.update(cx, |r, _| {
        // Late: signed out since.
        if r.gn != ask.gn { return None; }
        r.out = false;
        r.turn = None;
        let mut again = std::mem::take(&mut r.again);
        let mut changed = false;
        if b(a, "ok") && a["run"].is_object() {
            // (An answer older than what the person just did does not end their echo.)
            if !again { let had = r.said.len(); r.said.retain(|_, x| *x != Said::Done); changed |= had != r.said.len(); }
            changed |= match &mut r.run { Some(have) => have.put(a["run"].clone()), none => { *none = Some(a["run"].clone().into()); true } };
            // (Opened by its id alone: its project is what it says.)
            if r.project.is_empty() { r.project = s(&a["run"], "project").to_lowercase(); }
        }
        if b(e, "ok") {
            let evs = arr(e, "events");
            if !evs.is_empty() && n(e, "from") as usize == r.events.len() { r.events.extend(evs.iter().cloned()); changed = true; }
            // A shorter journal than the one held: from its start.
            else if (n(e, "total") as usize) < r.events.len() { r.events.clear(); (again, changed) = (true, true); }
        }
        Some((again, changed))
    }) else { return false };
    let r = run.read(cx);
    let (parts, came) = (r.parts.clone(), r.came());
    let first = if came { None } else { Some(Some(s(a, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| "the server did not answer".into())) };
    let told = Part::set(&parts.first, first, cx);
    // (The words of a Wait turn by themselves: worked out again at each answer.)
    if came && (changed || !parts.extra.read(cx).get().waits.is_empty()) { put(run, cx); }
    if changed || told { let n = *parts.news.read(cx).get(); Part::set(&parts.news, n + 1, cx); }
    // (A refusal this answer leaves standing is its card's from now on.)
    if came { run.update(cx, |r, _| r.late.clear()); }
    // Of a run that ended nothing more comes: what was asked during the read is still read once.
    if again && !seen(run, cx) { run.update(cx, |r, _| r.due = true); again = false; }
    again
}

/// The run's `factoryRun` event (its id; "" for any): the ones that are on
/// show read again, once for a burst; the others when they are shown again.
pub fn event(id: &str, cx: &mut App) {
    let runs: Vec<Entity<Run>> = cx.default_global::<Runs>().all.iter().filter(|(i, _)| id.is_empty() || i == id).filter_map(|(_, r)| r.upgrade()).collect();
    if runs.is_empty() { return; }
    for r in &runs { r.update(cx, |r, _| r.due = true); }
    if std::mem::replace(&mut cx.default_global::<Runs>().gather, true) { return; }
    cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(Duration::from_millis(GATHER_MS)).await;
        cx.update(|cx| { cx.default_global::<Runs>().gather = false; catch_up(cx); });
    }).detach();
}

/// Read what is due and can be seen now (a panel came back into view, the
/// events of the last moments).
pub fn catch_up(cx: &mut App) {
    let runs: Vec<Entity<Run>> = cx.default_global::<Runs>().all.iter().filter_map(|(_, r)| r.upgrade()).collect();
    for r in runs { if r.read(cx).due && seen(&r, cx) { read(&r, true, cx); } }
}

/// The minute's read of a run, for the view that shows it: it draws the
/// guard's `mark()` while the run is live, and asks at once when that comes
/// into view (what came while it was away is in that answer).
pub fn safety(run: &Entity<Run>, window: &mut Window, cx: &mut App) -> w::Watch {
    let me = run.downgrade();
    w::watch(SAFETY, window, cx, move |turn, cx| {
        let Some(run) = me.upgrade() else { return };
        // (With a read out, its turn is over at once: that read is as good.)
        if run.update(cx, |r, _| { let free = !r.out; if free { r.turn = Some(turn); } free }) {
            read(&run, false, cx);
            if !run.read(cx).out { run.update(cx, |r, _| r.turn = None); }
        }
    })
}

// ─── The parts, worked out ───

/// What each part shows now.
fn put(run: &Entity<Run>, cx: &mut App) {
    let r = run.read(cx);
    let (v, parts, said) = (r.value(), r.parts.clone(), r.said.clone());
    let base = crundi_shell::api(cx).map(|a| a.base().to_string()).unwrap_or_default();
    let now = answers::now_ms();
    let graph = { let old = parts.graph.read(cx).get(); graph_of(&v, r.journal(), &old) };
    let view = live::View::of_run(&v).unwrap_or_default();
    let items = live::open_waiting(&v);
    Part::set(&parts.bar, bar_of(&v, &items), cx);
    let mut of = words::run_figures(&v, now);
    if of.since.is_some() { of.elapsed_ms = 0; }
    Part::set(&parts.figures, Tiles { of }, cx);
    Part::set(&parts.tree, view.tree, cx);
    let gone: Vec<String> = { let keys: Vec<String> = items.iter().map(|w| w.key()).collect(); said.keys().filter(|k| !k.starts_with("ctl:") && !keys.contains(k)).cloned().collect() };
    Part::set(&parts.waiting, Waiting { items, line: words::wait_words_of(&v) }, cx);
    Part::set(&parts.ctl, ctl_of(&v), cx);
    Part::set(&parts.extra, extra_of(&v, now, &base), cx);
    if let Some(g) = graph { Part::set(&parts.graph, g, cx); }
    // What is not asked any more has no answer to show.
    let (said, late) = run.update(cx, |r, _| {
        let late = std::mem::take(&mut r.late);
        let mut why = None;
        for k in &gone { if let Some(Said::Refused(w)) = r.said.remove(k) && late.contains(k) { why = Some(w); } }
        (r.said.clone(), why)
    });
    Part::set(&parts.said, said, cx);
    if let Some(why) = late { toast(cx, &why, w::Toast::Error); }
}

/// The header's words (the web's `head()`).
fn bar_of(run: &Value, waiting: &[WaitItem]) -> Bar {
    let st = s(run, "status");
    let has = run["view"].is_object();
    let paused = truthy(&run["paused"]);
    let since = if has { run["view"]["figures"]["since"].as_i64().filter(|x| *x != 0) } else { (matches!(st.as_str(), "running" | "waiting" | "starting") && !paused).then(|| answers::iso_ms(&s(run, "createdAt")).unwrap_or(0.0) as i64) };
    let on = since.is_some();
    let (dot, tip) = if st == "crashed" { (("warn", false), "Crashed") }
        else if paused && !on { (("parked", false), "Paused") }
        else if !waiting.is_empty() { (("warn", false), "Waiting on you") }
        else if on { (("ok", run["view"]["working"] == Value::Bool(true)), "Running") }
        else { (("parked", false), "Waiting on you") };
    let name = s(run, "factoryName");
    Bar { name: if name.is_empty() { "Factory".into() } else { name }, short: live::short(run), task: s(run, "task"), dot, tip, since: since.filter(|x| *x > 0), view: has }
}

/// One rule for the foot's buttons (the web's `runControl`): a crashed run
/// offers Recover alone, one that is over nothing.
fn ctl_of(run: &Value) -> Ctl {
    let st = s(run, "status");
    let on = live::active(&st);
    let act = match st.as_str() {
        _ if !on => None,
        "crashed" => Some(Control::Recover),
        "finishing" => None,
        _ if truthy(&run["capHit"]) => Some(Control::CarryOn),
        _ if truthy(&run["paused"]) || st == "paused" => Some(Control::Resume),
        _ => Some(Control::Pause),
    };
    let away = arr(run, "pcsAway").iter().map(|a| Away { id: s(a, "workerId"), pc: s(a, "worker"), who: names(a) }).collect();
    Ctl { act, live: on, crash: s(&run["crash"], "reason"), away, director: s(run, "managerChatId") }
}
fn names(a: &Value) -> String { arr(a, "employees").iter().filter_map(|e| e.as_str()).collect::<Vec<_>>().join(", ") }

fn extra_of(run: &Value, now: f64, base: &str) -> Extra {
    let st = s(run, "status");
    let line = if st == "crashed" { Some((words::status_word(run), true)) }
        else { Some(words::paused_text(&run["paused"])).filter(|t| !t.is_empty() && live::active(&st)).map(|t| (t, false)) };
    let waits = if !live::takes_answers(&st) { vec![] } else {
        arr(run, "tokens").iter().filter(|t| t["wait"].is_object()).map(|t| {
            let x = &t["wait"];
            let (head, gives) = words::wait_words(x, now);
            let path = s(x, "signalPath");
            Wait { token: s(t, "id"), label: s(t, "label"), head, gives, last: s(x, "last"), url: if path.is_empty() { path } else { format!("{base}{path}") }, two: matches!(s(x, "kind").as_str(), "command" | "signal") }
        }).collect()
    };
    let fs = arr(run, "findings");
    let findings = fs.iter().map(|f| {
        let st = s(f, "status");
        let word = match st.as_str() { "claimed" => "said fixed", "closed" => "verified", x => x };
        let at = s(f, "where");
        Finding { id: s(f, "id"), sub: format!("{word}, {}: {}{}", if b(f, "blocking") { "blocking" } else { "nit" }, s(f, "text"), if at.is_empty() { at } else { format!(" ({at})") }), open: st == "open" }
    }).collect();
    Extra { line, waits, findings, open: fs.iter().filter(|f| matches!(s(f, "status").as_str(), "open" | "claimed")).count() }
}

/// None: the canvas's run is what it was. (The server's tree stays in it: a card's words, dot and clock are its row's.)
fn graph_of(run: &Value, events: &[Value], old: &Graph) -> Option<Graph> {
    let mut run = run.clone();
    if let Some(m) = run.as_object_mut() {
        for k in ["usage", "updatedAt", "limits"] { m.remove(k); }
        if let Some(v) = m.get_mut("view").and_then(|v| v.as_object_mut()) { for k in ["figures", "waiting"] { v.remove(k); } }
    }
    let times = replay::times(&replay::Line::of_run(&run), events);
    (old.run != run || old.times != times).then_some(Graph { run, times })
}

/// The dot of `status_dot` for core's.
pub fn tone_of(d: Dot) -> &'static str { match d { Dot::Ok => "ok", Dot::Warn => "warn", Dot::Bad => "bad", Dot::Idle => "idle", Dot::Parked => "parked" } }

// ─── The person's answers ───

/// What a person answers a waiting item with (the cards' `onAnswer`).
#[derive(Clone, PartialEq, Debug)]
pub enum Answer {
    Allow { run: bool },
    Deny,
    Reply { id: String, note: String },
    Other(String),
    Skip,
    /// The one action of a secret, a limit, a crash, a finished run, a PC away.
    Act(String),
}

impl Answer {
    /// The pressed button's key, for its echo (`live::busy`) and to know it again.
    pub fn key(&self) -> String {
        match self { Answer::Allow { run: false } => "allow-once".into(), Answer::Allow { run: true } => "allow-run".into(), Answer::Deny => "deny".into(), Answer::Reply { id, .. } => format!("reply:{id}"), Answer::Other(_) => "other".into(), Answer::Skip => "skip".into(), Answer::Act(a) => a.clone() }
    }
}

const NOT_HERE: &str = "This server does not support answering it here: the Director answers it in its chat";
/// A refusal with no words of its own.
const TRY_AGAIN: &str = "That did not go through. Try again.";

/// What goes to the server for it (Err: why it does not go).
fn body_of(run: &str, w: &WaitItem, a: &Answer, person: Option<bool>) -> Result<Value, &'static str> {
    Ok(match a {
        Answer::Allow { .. } | Answer::Deny => {
            if person == Some(false) { return Err(NOT_HERE); }
            json!({ "action": "permission", "id": w.id, "runId": run, "allow": matches!(a, Answer::Allow { .. }), "scope": if *a == (Answer::Allow { run: true }) { "run" } else { "once" } })
        }
        Answer::Reply { id, note } => json!({ "action": "ask", "id": run, "tokenId": w.token_id, "replyId": id, "note": note.trim() }),
        Answer::Other(t) => json!({ "action": "ask", "id": run, "tokenId": w.token_id, "other": t.trim() }),
        Answer::Skip => json!({ "action": "ask", "id": run, "tokenId": w.token_id, "skip": true }),
        Answer::Act(k) => match k.as_str() {
            "carry-on" => json!({ "action": "resume", "id": run }),
            "recover" => json!({ "action": "recover", "id": run, "note": "" }),
            _ => json!({ "action": "moveToServer", "id": run, "worker": w.worker_id }),
        },
    })
}

/// Answer a waiting item: its button echoes, every other of it is dead until
/// the server answered; what the server refuses comes back with its words.
/// The run's own questions (Move asks first) are the caller's: `cards.rs`.
pub fn answer(run: &Entity<Run>, item: &WaitItem, a: Answer, cx: &mut App) {
    let key = item.key();
    if matches!(run.read(cx).said.get(&key), Some(Said::Busy(_) | Said::Done)) { return; }
    let id = run.read(cx).id.clone();
    match body_of(&id, item, &a, crundi_shell::caps::has(cx, "factory-person-permission")) {
        Err(why) => say(run, &key, Some(Said::Refused(why.into())), cx),
        Ok(body) => { say(run, &key, Some(Said::Busy(a.key())), cx); send(run, body, cx, move |run, r, cx| match r { Ok(()) => say(run, &key, Some(Said::Done), cx), Err(e) => refused(run, &key, e, cx) }); }
    }
}
/// The server did not take it: its card is back, with the server's words.
fn refused(run: &Entity<Run>, key: &str, why: String, cx: &mut App) {
    run.update(cx, |r, _| r.late.push(key.into()));
    say(run, key, Some(Said::Refused(if why.is_empty() { TRY_AGAIN.into() } else { why })), cx);
}

/// What a waiting item's (or a control's, "ctl:pause") answer is at; None: nothing any more.
pub fn say(run: &Entity<Run>, key: &str, x: Option<Said>, cx: &mut App) {
    let (part, all) = run.update(cx, |r, _| { match x { Some(x) => { r.said.insert(key.into(), x); } None => { r.said.remove(key); } } (r.parts.said.clone(), r.said.clone()) });
    Part::set(&part, all, cx);
}
pub fn said(run: &Entity<Run>, key: &str, cx: &App) -> Option<Said> { run.read(cx).said.get(key).cloned() }

/// One of the run's own controls (pause, resume, stop, recover, endWait,
/// moveToServer): `key` echoes ("ctl:stop"); a refusal is told in a toast.
pub fn control(run: &Entity<Run>, key: &str, body: Value, cx: &mut App) {
    control_or(run, key, body, cx, |r, cx| if let Err(e) = r { toast(cx, if e.is_empty() { "That did not work" } else { &e }, w::Toast::Error); });
}
/// The same, where `done` hears what the server said (Err: its words).
pub fn control_or(run: &Entity<Run>, key: &str, mut body: Value, cx: &mut App, done: impl FnOnce(Result<(), String>, &mut App) + 'static) {
    if matches!(said(run, key, cx), Some(Said::Busy(_))) { return; }
    body["id"] = json!(run.read(cx).id);
    say(run, key, Some(Said::Busy(key.into())), cx);
    let k = key.to_string();
    send(run, body, cx, move |run, r, cx| { say(run, &k, None, cx); done(r, cx); });
}

/// Ask the server, then read the run again whatever it said (it was answered
/// elsewhere, say). Err: its words. Sent to the owner to approve: told so.
fn send(run: &Entity<Run>, body: Value, cx: &mut App, then: impl FnOnce(&Entity<Run>, Result<(), String>, &mut App) + 'static) {
    #[cfg(test)]
    tests::SENT.with(|s| s.borrow_mut().push(body.clone()));
    let (me, gn) = (run.downgrade(), run.read(cx).gn);
    crundi_shell::call(cx, move |api| api.post("/api/factory-runs", &body), move |r, cx| {
        let Some(run) = me.upgrade().filter(|x| x.read(cx).gn == gn) else { return };
        let r = match r { Ok(v) if b(&v, "ok") || truthy(&v["pendingApproval"]) => { if truthy(&v["pendingApproval"]) { toast(cx, "Sent to the owner to approve", w::Toast::Info); } Ok(()) } Ok(v) => Err(s(&v, "error")), Err(e) => Err(e) };
        then(&run, r, cx);
        read(&run, true, cx);
        super::panel::panel_load(cx);
    });
}

/// The reads by hand, for the tests of the screens that show a run.
#[cfg(test)]
pub(super) mod by_hand {
    use super::*;
    /// An answer of the server's to the read asked for now.
    pub fn give(run: &Entity<Run>, v: Value, events: &[Value], cx: &mut App) -> bool {
        let ask = run.update(cx, |r, _| { r.out = false; begin(r, false) }).unwrap();
        answered(run, &ask, &json!({ "e": { "ok": true, "from": ask.from, "total": ask.from + events.len(), "events": events }, "r": { "ok": true, "run": v } }), cx)
    }
    pub fn refuse(run: &Entity<Run>, why: &str, cx: &mut App) { let ask = run.update(cx, |r, _| { r.out = false; begin(r, false) }).unwrap(); answered(run, &ask, &json!({ "r": { "ok": false, "error": why } }), cx); }
    pub fn sent() -> Vec<Value> { super::tests::SENT.with(|s| std::mem::take(&mut *s.borrow_mut())) }
}

#[cfg(test)]
pub(super) mod tests {
    use super::{by_hand::{give, refuse, sent}, *};
    use core::prelude::v1::test;
    use gpui::TestAppContext;
    use std::cell::{Cell, RefCell};

    thread_local! { pub(super) static SENT: RefCell<Vec<Value>> = const { RefCell::new(vec![]) }; }

    /// A run around one of the server's own answers (scripts/fixtures/factory-view).
    pub fn of(file: &str) -> Value {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../scripts/fixtures/factory-view").join(format!("{file}.json"));
        let x: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        let paused = if file == "r7-paused" { json!({ "by": "user" }) } else { Value::Null };
        json!({ "id": "r7", "short": "r7", "project": "demo", "status": x["status"], "factoryName": "Crundi redesign", "factoryId": "f1", "task": "Phase 2", "createdAt": "2026-12-20T10:00:00.000Z", "managerChatId": "c-dir", "paused": paused, "view": x["view"], "snapshot": super::super::testing::factory(), "tokens": [], "employees": {} })
    }

    /// What each part told since the last look.
    struct Told(Rc<RefCell<std::collections::BTreeSet<&'static str>>>);
    impl Told {
        fn of(run: &Entity<Run>, cx: &mut TestAppContext) -> Told {
            let to: Rc<RefCell<std::collections::BTreeSet<&'static str>>> = Rc::default();
            let p = cx.update(|cx| run.read(cx).parts.clone());
            macro_rules! on { ($($k:ident)*) => { $( { let to = to.clone(); cx.update(|cx| cx.observe(&p.$k, move |_, _| { to.borrow_mut().insert(stringify!($k)); }).detach()); } )* } }
            on!(bar figures tree waiting ctl extra graph said first);
            Told(to)
        }
        fn take(&self, cx: &mut TestAppContext) -> Vec<&'static str> { cx.run_until_parked(); std::mem::take(&mut *self.0.borrow_mut()).into_iter().collect() }
    }

    fn shown(id: &str, cx: &mut App) -> Entity<Run> { let r = open(id, "Demo", cx); r.update(cx, |r, _| r.shown_at("panel:demo", |_| true)); r }

    #[gpui::test]
    fn one_store_a_run_and_an_equal_answer_tells_nobody(cx: &mut TestAppContext) {
        let run = cx.update(|cx| shown("r7", cx));
        cx.update(|cx| { assert!(open("r7", "demo", cx) == run && open("r8", "demo", cx) != run); assert_eq!((run.read(cx).project.as_str(), run.read(cx).came(), run.read(cx).live()), ("demo", false, true)); });
        let told = Told::of(&run, cx);
        cx.update(|cx| give(&run, of("r7-running"), &[], cx));
        assert_eq!(told.take(cx), ["bar", "ctl", "figures", "first", "graph", "tree", "waiting"]);
        cx.update(|cx| give(&run, of("r7-running"), &[], cx));
        assert!(told.take(cx).is_empty());
        // The cost alone, the time worked out anew: the tiles, and nothing else.
        let mut v = of("r7-running");
        (v["view"]["figures"]["costUsd"], v["view"]["figures"]["elapsedMs"], v["updatedAt"]) = (json!(18.6), json!(6_800_000), json!("2026-12-20T12:00:00.000Z"));
        cx.update(|cx| give(&run, v.clone(), &[], cx));
        assert_eq!(told.take(cx), ["figures"]);
        v["view"]["figures"]["elapsedMs"] = json!(6_900_000);
        cx.update(|cx| give(&run, v, &[], cx));
        assert!(told.take(cx).is_empty(), "its clock runs by itself");
        // A read that fails leaves what is drawn.
        cx.update(|cx| refuse(&run, "The disk is full", cx));
        assert!(told.take(cx).is_empty());
    }

    #[gpui::test]
    fn what_the_parts_say(cx: &mut TestAppContext) {
        let run = cx.update(|cx| shown("r7", cx));
        cx.update(|cx| {
            give(&run, of("r7-running"), &[], cx);
            let p = run.read(cx).parts.clone();
            let bar = p.bar.read(cx).get();
            assert_eq!((bar.name.as_str(), bar.short.as_str(), bar.dot.0, bar.tip, bar.since, bar.view), ("Crundi redesign", "r7", "warn", "Waiting on you", Some(1797800000000), true));
            assert_eq!((p.ctl.read(cx).get().act, p.ctl.read(cx).get().live, p.ctl.read(cx).get().director.as_str()), (Some(Control::Pause), true, "c-dir"));
            assert_eq!(p.waiting.read(cx).get().items.iter().map(|w| w.key()).collect::<Vec<_>>().len(), 2);
            assert_eq!(p.tree.read(cx).get().len(), 14);
            assert!(p.extra.read(cx).get().line.is_none());
            // Paused: no clock anywhere, Resume, and why it stands still.
            give(&run, of("r7-paused"), &[], cx);
            assert_eq!((p.bar.read(cx).get().since, p.figures.read(cx).get().of.since, p.ctl.read(cx).get().act), (None, None, Some(Control::Resume)));
            assert!(p.tree.read(cx).get().iter().all(|r| r.state.as_ref().is_none_or(|s| s.since.is_none() && s.dot != "live")));
            assert_eq!(p.extra.read(cx).get().line, Some(("Paused".into(), false)));
            // Its limit reached, crashed, over.
            let with = |k: &[(&str, Value)]| { let mut v = of("r7-running"); for (a, b) in k { v[a] = b.clone(); } v };
            give(&run, with(&[("capHit", json!({ "what": "time" }))]), &[], cx);
            assert_eq!(p.ctl.read(cx).get().act, Some(Control::CarryOn));
            give(&run, with(&[("status", json!("crashed")), ("crash", json!({ "reason": "The server restarted" }))]), &[], cx);
            let c = p.ctl.read(cx).get();
            assert_eq!((c.act, c.live, c.crash.as_str(), p.bar.read(cx).get().tip), (Some(Control::Recover), true, "The server restarted", "Crashed"));
            give(&run, with(&[("status", json!("merged"))]), &[], cx);
            assert_eq!((p.ctl.read(cx).get().act, p.ctl.read(cx).get().live, run.read(cx).live(), p.waiting.read(cx).get().items.len()), (None, false, false, 0));
        });
    }

    #[gpui::test]
    fn no_event_is_lost_under_a_read_and_no_late_answer_counts(cx: &mut TestAppContext) {
        cx.update(|cx| {
            let run = shown("r7", cx);
            let of_run = |v: Value| json!({ "e": { "ok": true, "from": 0, "total": 1, "events": [{ "type": "start", "at": "2026-01-01T10:00:00.000Z" }] }, "r": { "ok": true, "run": v } });
            // A read is out; two events and an ask of the person's come: one more read after it.
            let ask = run.update(cx, |r, _| begin(r, false)).unwrap();
            for _ in 0..3 { assert!(run.update(cx, |r, _| begin(r, true)).is_none()); }
            assert!(answered(&run, &ask, &of_run(of("r7-running")), cx), "once more");
            assert_eq!(run.read(cx).journal().len(), 1);
            let ask = run.update(cx, |r, _| begin(r, false)).unwrap();
            assert_eq!(ask.from, 1);
            assert!(!answered(&run, &ask, &json!({ "e": { "ok": true, "from": 1, "total": 1, "events": [] }, "r": { "ok": true, "run": of("r7-running") } }), cx), "and no more");
            // The minute's read is not news: it asks for none after it.
            let ask = run.update(cx, |r, _| begin(r, false)).unwrap();
            assert!(run.update(cx, |r, _| begin(r, false)).is_none());
            // Signed out meanwhile: the answer is nobody's.
            clear(cx);
            let was = run.read(cx).value();
            let mut late = of("r7-running");
            late["task"] = json!("Another one's");
            assert!(!answered(&run, &ask, &of_run(late), cx));
            assert!(run.read(cx).value() == was);
        });
    }

    #[gpui::test]
    fn a_run_nobody_sees_is_read_when_it_is_seen_again(cx: &mut TestAppContext) {
        let on = Rc::new(Cell::new(false));
        let run = cx.update(|cx| { let r = open("r7", "demo", cx); let on = on.clone(); r.update(cx, |r, _| r.shown_at("panel:demo", move |_| on.get())); r });
        cx.update(|cx| {
            let ask = run.update(cx, |r, _| begin(r, false)).unwrap();
            run.update(cx, |r, _| begin(r, true));
            assert!(!answered(&run, &ask, &json!({ "r": { "ok": true, "run": of("r7-running") } }), cx) && run.read(cx).due, "kept for later");
            event("r7", cx);
        });
        cx.executor().advance_clock(Duration::from_secs(1));
        cx.run_until_parked();
        cx.update(|cx| {
            assert!(run.read(cx).due);
            assert!(!seen(&run, cx));
            on.set(true);
            assert!(seen(&run, cx));
            run.update(cx, |r, _| r.left("panel:demo"));
            assert!(!seen(&run, cx));
        });
    }

    #[gpui::test]
    fn an_answer_goes_once_and_a_refusal_comes_back_with_its_words(cx: &mut TestAppContext) {
        cx.update(|cx| {
            let run = shown("r7", cx);
            give(&run, of("waiting-kinds"), &[], cx);
            sent();
            let items = run.read(cx).parts.waiting.read(cx).get().items.clone();
            let (perm, ask) = (items.iter().find(|w| w.id == "p7").unwrap(), items.iter().find(|w| w.kind == "ask").unwrap());
            answer(&run, perm, Answer::Allow { run: true }, cx);
            answer(&run, perm, Answer::Deny, cx);
            answer(&run, ask, Answer::Reply { id: "r2".into(), note: " soon ".into() }, cx);
            assert_eq!(sent(), [json!({ "action": "permission", "id": "p7", "runId": "r7", "allow": true, "scope": "run" }), json!({ "action": "ask", "id": "r7", "tokenId": "t4", "replyId": "r2", "note": "soon" })]);
            assert_eq!(said(&run, &perm.key(), cx), Some(Said::Busy("allow-run".into())));
            // Refused: its words, and it can be answered again.
            refused(&run, &perm.key(), "Already answered".into(), cx);
            assert_eq!(said(&run, &perm.key(), cx), Some(Said::Refused("Already answered".into())));
            give(&run, of("waiting-kinds"), &[], cx);
            assert!(run.read(cx).late.is_empty() && said(&run, &perm.key(), cx).is_some(), "still asked: its card says why");
            answer(&run, perm, Answer::Deny, cx);
            assert_eq!(sent()[0]["allow"], false);
            // Answered elsewhere: gone with the run's next answer, and so is what was said of it; the ask stands.
            let mut v = of("waiting-kinds");
            v["view"]["waiting"].as_array_mut().unwrap().retain(|w| w["id"] != "p7");
            give(&run, v.clone(), &[], cx);
            assert_eq!((said(&run, &perm.key(), cx), said(&run, &ask.key(), cx)), (None, Some(Said::Busy("reply:r2".into()))));
            // Taken: it stands still until an answer that knows.
            say(&run, &ask.key(), Some(Said::Done), cx);
            answer(&run, ask, Answer::Skip, cx);
            assert!(sent().is_empty());
            give(&run, v, &[], cx);
            assert_eq!(said(&run, &ask.key(), cx), None);
            // The run's own controls: one at a time.
            control(&run, "ctl:stop", json!({ "action": "stop" }), cx);
            control(&run, "ctl:stop", json!({ "action": "stop" }), cx);
            assert_eq!(sent(), [json!({ "action": "stop", "id": "r7" })]);
        });
    }
}
