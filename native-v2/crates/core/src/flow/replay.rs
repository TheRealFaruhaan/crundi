//! Ports Android's replay (android/app/src/main/java/mv/obitech/crundi/ui/planning/FactoryRun.kt `replayRun`,
//! `ReplaySeats`, `endsTurn`, and `RunJournal.eventOf`, `timeOf`, `times`): the run as it stood after its nth
//! history line, worked out from the snapshot and the lines alone (who was at work, which branches were out),
//! held by android/app/src/test/resources/api/factory-replay.json exactly as FactoryReplayTest.kt checks it: every
//! department's line at every point the same as the web's (live.rs `RunView::dept_line` over `replay_run`).
//!
//! It adds what Android's replay does not show (the Director's condition on K3, redesign-8-4a.md 0.2): the
//! questions (Ask me) and permissions open at a past moment, from the run's journal (GET /api/factory-runs/events,
//! read from `from` 0) beside its history lines.
//! - A permission opens at its `perm-asked` event (the runner's onPermissionRequest, and askSecret's with
//!   `kind: "secret"`) and closes at the `perm-decided` with its id whose decision is not `escalated` (allowed,
//!   denied, dropped). An `escalated` one stays open, passed on (by the Gatekeeper, or by the manager named in its
//!   `decider`). `stop`, `merged`, `kept`, `discarded`, `crash` and `recover` end them all (the requests in flight
//!   die with the chats; src/factory-journal.js clears them, recover included).
//! - A question has no event of its own: the engine moves a token onto an Ask step while it folds some other event
//!   (its `ask` effect is ticked off by an `effect-done` that does not say what it was). So it opens at the history
//!   line that brought the work to the Ask step (`ReplaySeats`'s rule, and the `start` line) and closes at that
//!   step's `ask-reply` line, whose journal event names the token. A crashed run asks nothing until it is
//!   recovered (factory-view.js waitingOf); `stop`, `merged`, `kept`, `discarded` end them.
//!
//! The definition is read through flow/tree.rs; the few readers it lacks (node_name, and int and flag over the
//! run's JSON) are here, and live.rs uses them too.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

use serde_json::{json, Map, Value};

use super::tree::{branch_tree, branches_of, decision_of, edge_kind, employee_id, is_manager_node, items, label, node, node_id, node_type, person, shown_label, shown_name, source, source_handle, target, BranchTree};

/// The replay's own token: where the history line shown was made.
pub const REPLAY_TOKEN: &str = "replay";

// ─── Readers over the server's JSON ───

/// A string field, "" when absent.
pub(super) fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

/// A whole number field, 0 when absent.
pub(super) fn int(v: &Value, k: &str) -> i64 {
    v.get(k).and_then(|x| x.as_i64().or_else(|| x.as_f64().map(|f| f as i64))).unwrap_or(0)
}

/// A true/false field, false when absent.
pub(super) fn flag(v: &Value, k: &str) -> bool {
    v.get(k).and_then(Value::as_bool).unwrap_or(false)
}

/// One line of a run's history (Android's RunHistoryItem), read from the run's `history`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Line {
    pub seq: i64,
    /// The line's `type`.
    pub kind: String,
    pub node_id: String,
    pub by: String,
    pub summary: String,
    pub answers: Value,
    pub reply: String,
    pub outcome: String,
    pub branch: String,
    pub name: String,
    pub round: i64,
    pub escalated: bool,
    pub from: String,
    pub after: String,
    pub finish: bool,
    pub at: String,
}

impl Line {
    /// One line of `history`.
    pub fn from_json(v: &Value) -> Self {
        Line {
            seq: int(v, "seq"),
            kind: text(v, "type").into(),
            node_id: text(v, "nodeId").into(),
            by: text(v, "by").into(),
            summary: text(v, "summary").into(),
            answers: v.get("answers").cloned().unwrap_or(Value::Null),
            reply: text(v, "reply").into(),
            outcome: text(v, "outcome").into(),
            branch: text(v, "branch").into(),
            name: text(v, "name").into(),
            round: int(v, "round"),
            escalated: flag(v, "escalated"),
            from: text(v, "from").into(),
            after: text(v, "after").into(),
            finish: flag(v, "finish"),
            at: text(v, "at").into(),
        }
    }

    /// A run's history lines, in order.
    pub fn of_run(run: &Value) -> Vec<Line> {
        items(run, "history").into_iter().map(Line::from_json).collect()
    }
}

/// A manager's line that ends its department's round: its Finish, or its escalation.
pub fn ends_turn(h: &Line) -> bool {
    h.kind == "escalate" || (h.kind == "handoff" && h.finish)
}

// ─── What flow/tree.rs does not have ───

/// A step's kind in words (FactoryEdit.kindWord): a manager's own node is a Manager, the top one the Director.
fn kind_word(n: &Value) -> String {
    if is_manager_node(Some(n)) {
        return "Manager".into();
    }
    let t = node_type(n);
    match t {
        "start" => "Start",
        "manager" => "Director",
        "employee" => "Employee",
        "decision" => "Decision",
        "join" => "Join",
        "ask" => "Ask me",
        "wait" => "Wait",
        "end" => "End",
        _ => t,
    }
    .into()
}

/// What a step is called in the panels (FactoryEdit.nodeName, Inspector.jsx name()): its shown label, else its
/// person's shown name, else its kind.
pub(super) fn node_name(f: &Value, n: &Value) -> String {
    if !label(n).is_empty() {
        return shown_label(Some(n));
    }
    if node_type(n) == "employee" || is_manager_node(Some(n)) {
        let name = shown_name(person(f, employee_id(n)));
        if !name.is_empty() {
            return name;
        }
    }
    kind_word(n)
}

// ─── A manager's branches as they stand ───

/// One branch of a manager in a run (RunBranchState): out on `round`, or back; `stopped`: taken back by an
/// escalation; `escalated`: its round ended by one.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct BranchState {
    pub id: String,
    pub name: String,
    pub out: bool,
    pub round: i64,
    pub stopped: bool,
    pub escalated: bool,
}

/// A manager (or the Director) and its branches (RunBranches), the run's `branches` rows.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Branches {
    pub node_id: String,
    pub roster_id: String,
    pub name: String,
    pub status: String,
    pub unread: i64,
    pub list: Vec<BranchState>,
}

impl Branches {
    /// One row of the run's `branches`.
    pub fn from_json(v: &Value) -> Self {
        let list = items(v, "list")
            .into_iter()
            .map(|b| BranchState { id: text(b, "id").into(), name: text(b, "name").into(), out: flag(b, "out"), round: int(b, "round"), stopped: flag(b, "stopped"), escalated: flag(b, "escalated") })
            .collect();
        Branches { node_id: text(v, "nodeId").into(), roster_id: text(v, "rosterId").into(), name: text(v, "name").into(), status: text(v, "status").into(), unread: int(v, "unread"), list }
    }

    /// The row as the server writes it, for a replayed run.
    pub fn to_json(&self) -> Value {
        let list: Vec<Value> = self.list.iter().map(|b| json!({ "id": b.id, "name": b.name, "out": b.out, "round": b.round, "stopped": b.stopped, "escalated": b.escalated })).collect();
        json!({ "nodeId": self.node_id, "rosterId": self.roster_id, "name": self.name, "status": self.status, "unread": self.unread, "list": list })
    }
}

// ─── ReplaySeats ───

/// Where the departments stand after `history`, from the snapshot and the lines alone (the replay; F266): the
/// server lists only the managers with a seat now, and by the end of a run a finished department has none.
pub struct ReplaySeats<'a> {
    f: &'a Value,
    history: &'a [Line],
    tree: BranchTree,
    by_id: HashMap<&'a str, &'a Value>,
    /// source|handle to its edge (the last one wins), and the keys in their first order.
    out: HashMap<String, &'a Value>,
    out_order: Vec<String>,
    closed: HashSet<i64>,
    sent_at: RefCell<HashMap<String, Option<i64>>>,
    seated: RefCell<HashMap<String, bool>>,
}

impl<'a> ReplaySeats<'a> {
    /// The seats of the factory `f` (the run's snapshot) after the lines `history`.
    pub fn new(f: &'a Value, history: &'a [Line]) -> Self {
        let mut out = HashMap::new();
        let mut out_order = Vec::new();
        for e in items(f, "edges").into_iter().filter(|e| edge_kind(e) == "flow") {
            let k = format!("{}|{}", source(e), source_handle(e));
            if out.insert(k.clone(), e).is_none() {
                out_order.push(k);
            }
        }
        let closed = history.windows(2).filter(|w| w[1].kind == "limit").map(|w| w[0].seq).collect();
        ReplaySeats {
            f,
            history,
            tree: branch_tree(f, false),
            by_id: items(f, "nodes").into_iter().map(|n| (node_id(n), n)).collect(),
            out,
            out_order,
            closed,
            sent_at: RefCell::new(HashMap::new()),
            seated: RefCell::new(HashMap::new()),
        }
    }

    /// What a decision's answer in a handoff picks: "yes", an option's id, several, or "none".
    fn picks(n: &Value, a: &Value) -> Vec<String> {
        let one = |x: &Value| match x {
            Value::String(s) => s.clone(),
            Value::Bool(b) => b.to_string(),
            Value::Number(k) => k.to_string(),
            _ => String::new(),
        };
        let said: Vec<String> = match a {
            Value::Array(l) if l.is_empty() => vec!["none".into()],
            Value::Array(l) => l.iter().map(one).collect(),
            x => vec![one(x)],
        };
        let options = decision_of(n).1;
        said.into_iter()
            .map(|v| {
                let w = v.trim().to_lowercase();
                match w.as_str() {
                    "true" => "yes".into(),
                    "false" => "no".into(),
                    _ => options.iter().find(|o| o.id.to_lowercase() == w || o.label.to_lowercase() == w).map(|o| o.id.clone()).unwrap_or(w),
                }
            })
            .collect()
    }

    /// What was last answered to this decision, up to the line `seq`.
    fn last_answer(&self, id: &str, seq: i64) -> Option<&'a Value> {
        self.history.iter().rev().find(|h| h.seq <= seq && h.answers.as_object().is_some_and(|o| o.contains_key(id))).and_then(|h| h.answers.get(id))
    }

    /// Nothing was picked at this Join's fork, up to the line `seq`: the work passes it without waiting.
    fn passes(&self, join: &Value, seq: i64) -> bool {
        let fork = join.get("join").map(|j| text(j, "forkId")).unwrap_or("");
        let Some(fork) = self.by_id.get(fork) else { return false };
        self.last_answer(text(fork, "id"), seq).is_some_and(|a| Self::picks(fork, a) == ["none"])
    }

    /// Whether going out by `handle` of `from` at the line `seq` comes to `to`, over the decisions `answers` settles.
    fn leads(&self, seq: i64, from: &str, handle: &str, answers: Option<&Map<String, Value>>, to: &str, seen: usize) -> bool {
        let Some(e) = self.out.get(&format!("{from}|{handle}")) else { return false };
        let t = target(e);
        if t == to {
            return true;
        }
        let Some(n) = self.by_id.get(t) else { return false };
        if seen > 20 {
            return false;
        }
        if node_type(n) == "join" {
            return self.passes(n, seq) && self.leads(seq, t, "out", None, to, seen + 1);
        }
        if node_type(n) != "decision" {
            return false;
        }
        // A pick-many not answered again keeps its last picks, as in the engine.
        let many = n.get("decision").is_some_and(|d| text(d, "kind") == "many");
        let Some(a) = answers.and_then(|m| m.get(t)).or_else(|| if many { self.last_answer(t, seq) } else { None }) else { return false };
        Self::picks(n, a).iter().any(|p| self.leads(seq, t, p, answers, to, seen + 1))
    }

    /// Whether this line brought the work to the node `to`.
    fn brings(&self, h: &Line, to: &str) -> bool {
        if self.closed.contains(&h.seq) {
            return false;
        }
        match h.kind.as_str() {
            "handoff" => {
                let answers = h.answers.as_object();
                if self.by_id.get(h.node_id.as_str()).is_some_and(|n| node_type(n) == "decision") {
                    // Answered by somebody else, at the decision itself.
                    let into = self.out_order.iter().map(|k| self.out[k]).find(|e| target(e) == h.node_id);
                    into.is_some_and(|e| self.leads(h.seq, source(e), source_handle(e), answers, to, 0))
                } else {
                    self.leads(h.seq, &h.node_id, if h.finish { "finish" } else { "out" }, answers, to, 0)
                }
            }
            "ask-reply" => self.leads(h.seq, &h.node_id, &h.reply, None, to, 0),
            "wait-done" => {
                let out = if self.out.contains_key(&format!("{}|out", h.node_id)) { "out" } else if h.outcome.is_empty() { "done" } else { h.outcome.as_str() };
                self.leads(h.seq, &h.node_id, out, None, to, 0)
            }
            "join" => self.leads(h.seq, &h.node_id, "out", None, to, 0),
            "branch-out" => {
                let before = self.history.iter().rev().find(|x| x.seq < h.seq && x.node_id == h.node_id && x.kind == "handoff");
                self.leads(h.seq, &h.node_id, &h.branch, before.and_then(|x| x.answers.as_object()), to, 0)
            }
            _ => false,
        }
    }

    fn last_end(&self, id: &str) -> i64 {
        self.history.iter().rev().find(|h| h.node_id == id && ends_turn(h)).map(|h| h.seq).unwrap_or(0)
    }

    /// When the branch this manager's department sits in was sent out, while it still is; None when it is not.
    /// The Director's is out from the start.
    pub fn sent(&self, id: &str) -> Option<i64> {
        if let Some(v) = self.sent_at.borrow().get(id) {
            return *v;
        }
        let v = self.sent_now(id);
        self.sent_at.borrow_mut().insert(id.into(), v);
        v
    }

    fn sent_now(&self, id: &str) -> Option<i64> {
        let m = self.tree.manager(id)?;
        let Some(parent) = m.parent.as_deref() else { return Some(0) };
        let from = self.sent(parent).filter(|_| self.at_work(parent))?;
        let line = if self.by_id.get(parent).map(|n| branches_of(Some(n)).is_empty()).unwrap_or(true) {
            // A Director without branches sends no branch out: its handoff does.
            self.history.iter().rev().find(|h| h.node_id == parent && h.kind == "handoff" && !h.finish)
        } else {
            self.history
                .iter()
                .rev()
                .find(|h| h.node_id == parent && h.branch == m.parent_branch && (h.kind == "branch-out" || h.kind == "branch-back"))
                .filter(|h| h.kind == "branch-out")
        };
        line.map(|h| h.seq).filter(|s| *s > from && *s > self.last_end(parent))
    }

    /// The manager sits at its department now: the work came to it, and its round has not ended since (sent back
    /// to, it is at work again).
    pub fn at_work(&self, id: &str) -> bool {
        if let Some(v) = self.seated.borrow().get(id) {
            return *v;
        }
        let v = self.at_work_now(id);
        self.seated.borrow_mut().insert(id.into(), v);
        v
    }

    fn at_work_now(&self, id: &str) -> bool {
        if self.tree.manager(id).and_then(|m| m.parent.as_ref()).is_none() {
            return true;
        }
        let Some(from) = self.sent(id) else { return false };
        let lines: Vec<&Line> = self.history.iter().filter(|h| h.seq >= from).collect();
        // A manager without branches hands the work on, as any step does.
        let plain = self.by_id.get(id).map(|n| branches_of(Some(n)).is_empty()).unwrap_or(true);
        let last = lines.iter().rev().find(|h| h.node_id == id && (ends_turn(h) || h.kind == "dept-round" || (plain && h.kind == "handoff")));
        match last {
            None => lines.iter().any(|h| (h.seq > from && h.node_id == id) || self.brings(h, id)),
            Some(l) if l.kind == "dept-round" => true,
            Some(l) => lines.iter().any(|h| h.seq > l.seq && self.brings(h, id)),
        }
    }

    /// The round its department is out in.
    pub fn round(&self, id: &str) -> i64 {
        self.tree
            .manager(id)
            .and_then(|m| self.history.iter().rev().find(|h| Some(h.node_id.as_str()) == m.parent.as_deref() && h.branch == m.parent_branch && h.kind == "branch-out"))
            .map(|h| h.round)
            .unwrap_or(1)
    }

    /// Every manager's branches: one is out when its last line sent it out and its manager still sits there (an
    /// escalation stops them without a line of their own).
    pub fn branches(&self) -> Vec<Branches> {
        let mut rows = Vec::new();
        for m in &self.tree.managers {
            let list = branches_of(self.by_id.get(m.node_id.as_str()).copied());
            if list.is_empty() {
                continue;
            }
            let from = self.sent(&m.node_id).filter(|_| self.at_work(&m.node_id)).map(|s| s.max(self.last_end(&m.node_id)));
            let list = list
                .into_iter()
                .map(|b| {
                    let (bid, name) = (b.id, b.name);
                    let last = self.history.iter().rev().find(|h| h.node_id == m.node_id && h.branch == bid && (h.kind == "branch-out" || h.kind == "branch-back"));
                    let sent = last.is_some_and(|h| h.kind == "branch-out");
                    let out = sent && from.is_some_and(|f| last.is_some_and(|h| h.seq > f));
                    BranchState { id: bid, name, out, round: last.map(|h| h.round).unwrap_or(0), stopped: sent && !out, escalated: last.is_some_and(|h| h.escalated) }
                })
                .collect();
            rows.push(Branches { node_id: m.node_id.clone(), roster_id: m.roster_id.clone(), name: shown_name(person(self.f, &m.roster_id)), status: String::new(), unread: 0, list });
        }
        rows
    }
}

/// A run as it stood after its `n`th history line (the replay; `n` is clamped to the lines there are): its lines
/// by then, one token where the last of them was made, which branches were out; no view and no edge counts.
pub fn replay_run(run: &Value, n: usize) -> Value {
    let all = items(run, "history");
    let up_to = &all[..n.clamp(1, all.len().max(1)).min(all.len())];
    let lines: Vec<Line> = up_to.iter().map(|v| Line::from_json(v)).collect();
    let at = lines.iter().rev().find(|h| !h.node_id.is_empty()).map(|h| h.node_id.clone());
    let branches: Vec<Value> = match run.get("snapshot").filter(|s| s.is_object()) {
        Some(f) => ReplaySeats::new(f, &lines).branches().iter().map(Branches::to_json).collect(),
        None => Vec::new(),
    };
    let mut r = run.clone();
    if let Some(o) = r.as_object_mut() {
        o.insert("history".into(), Value::Array(up_to.iter().map(|v| (*v).clone()).collect()));
        o.insert("tokens".into(), json!(at.map(|id| vec![json!({ "id": REPLAY_TOKEN, "nodeId": id, "status": "work" })]).unwrap_or_default()));
        o.insert("status".into(), json!("running"));
        o.insert("branches".into(), Value::Array(branches));
        o.insert("view".into(), Value::Null);
        o.insert("edgeCounts".into(), Value::Null);
    }
    r
}

// ─── The journal's times (RunJournal) ───

/// The journal events that make a history line of this type.
fn made_by(kind: &str) -> Option<&'static [&'static str]> {
    Some(match kind {
        "start" => &["start"],
        "handoff" | "finish" | "delegate-done" | "delegate-escalated" => &["handoff"],
        "escalate" => &["handoff", "escalate"],
        "ask" | "ask-reply" => &["ask-reply"],
        "wait-done" => &["wait-done"],
        "delegate" => &["delegate"],
        "reopen" => &["reopen"],
        "retire" => &["retire"],
        "secret-used" => &["secret-used"],
        "trigger-message" => &["trigger-message"],
        "step-failed" => &["step-failed"],
        "worker-offline" => &["worker-offline", "worker-away"],
        "worker-online" => &["worker-online"],
        "run-limits" => &["run-limits"],
        "recover" => &["recover"],
        "crash" => &["crash"],
        "merged" | "merge" => &["merged"],
        "kept" => &["kept"],
        "discarded" => &["discarded"],
        "undone" => &["undone"],
        "branch-merged" | "department-merged" => &["effect-done"],
        _ => return None,
    })
}

/// Logged just before the handoff that makes it (three handoffs with no change).
const BEFORE_NEXT: &str = "no-progress";

/// Each history line's event, by its seq (an index into `events`); none without a journal. A long run sends only
/// its last lines: those are matched by their own times, or, from a server that sends none, from the end back.
pub fn event_of(history: &[Line], events: &[Value]) -> HashMap<i64, usize> {
    let mut out = HashMap::new();
    if events.is_empty() || history.is_empty() {
        return out;
    }
    let types: Vec<&str> = events.iter().map(|e| text(e, "type")).collect();
    let wants = |h: &Line, j: usize| made_by(&h.kind).is_some_and(|w| w.contains(&types[j]));
    let mut waiting: Vec<i64> = Vec::new();
    if history.iter().all(|h| !h.at.is_empty()) {
        let ats: Vec<&str> = events.iter().map(|e| text(e, "at")).collect();
        let mut from = 0;
        for h in history {
            let same: Vec<usize> = (from..ats.len()).filter(|j| ats[*j] == h.at).collect();
            let Some(j) = same.iter().copied().find(|j| wants(h, *j)).or_else(|| same.first().copied()) else { continue };
            out.insert(h.seq, j);
            from = j;
        }
        return out;
    }
    if history[0].kind != "start" {
        let mut next = types.len();
        for h in history.iter().rev() {
            if h.kind == BEFORE_NEXT {
                if next < types.len() {
                    out.insert(h.seq, next);
                }
            } else if made_by(&h.kind).is_some() {
                if let Some(j) = (0..next).rev().find(|j| wants(h, *j)) {
                    next = j;
                    out.insert(h.seq, j);
                    for w in waiting.drain(..) {
                        out.insert(w, j);
                    }
                }
            } else {
                waiting.push(h.seq);
            }
        }
        return out;
    }
    let mut cur: Option<usize> = None;
    for h in history {
        if h.kind == BEFORE_NEXT {
            waiting.push(h.seq);
        } else if made_by(&h.kind).is_some() {
            let start = cur.map_or(0, |c| c + 1);
            if let Some(j) = (start..types.len()).find(|j| wants(h, *j)) {
                cur = Some(j);
            }
            if let Some(c) = cur {
                out.insert(h.seq, c);
                for w in waiting.drain(..) {
                    out.insert(w, c);
                }
            }
        } else if let Some(c) = cur {
            out.insert(h.seq, c);
        }
    }
    if let Some(c) = cur {
        for w in waiting {
            out.insert(w, c);
        }
    }
    out
}

/// An event's time, ms since 1970.
pub fn event_at(e: &Value) -> Option<i64> {
    e.get("at").and_then(crate::pace::to_ms)
}

/// When a history line was made: the server's word, else its event's (`of`: event_of).
pub fn time_of(h: &Line, of: &HashMap<i64, usize>, events: &[Value]) -> Option<i64> {
    crate::pace::to_ms(&Value::String(h.at.clone())).or_else(|| of.get(&h.seq).and_then(|j| events.get(*j)).and_then(event_at))
}

/// When each history line was made, by its seq.
pub fn times(history: &[Line], events: &[Value]) -> HashMap<i64, i64> {
    let of = event_of(history, events);
    history.iter().filter_map(|h| time_of(h, &of, events).map(|t| (h.seq, t))).collect()
}

/// The moment (events folded) right after the `n`th history line's event; 0 before the first. None when the
/// journal does not date that line.
pub fn moment_after(history: &[Line], events: &[Value], n: usize) -> Option<usize> {
    if n == 0 {
        return Some(0);
    }
    let h = history.get(n.min(history.len()) - 1)?;
    event_of(history, events).get(&h.seq).map(|j| j + 1)
}

// ─── What was open at a moment (K3) ───

/// An Ask me question as it stood: its step, its token (from the reply's event, else the run's tokens; "" when
/// neither says), its prompt, the line that asked it (None: before the lines the server sent) and when.
#[derive(Clone, Debug, PartialEq)]
pub struct Question {
    pub node_id: String,
    pub token_id: String,
    pub prompt: String,
    pub asked: Option<i64>,
    pub at: Option<i64>,
}

/// A permission request in flight: who asked for what (`kind` "secret" for a secret's use), the event that asked
/// it (an index into the journal) and when, and who passed it on since ("gatekeeper", or the manager's roster id).
#[derive(Clone, Debug, PartialEq)]
pub struct Permission {
    pub id: String,
    pub employee_id: String,
    pub employee: String,
    pub tool_name: String,
    pub input: Value,
    pub kind: String,
    pub asked: usize,
    pub at: Option<i64>,
    pub passed: Vec<String>,
}

/// What waited at a moment: the run's open questions and permissions.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct OpenAt {
    pub questions: Vec<Question>,
    pub permissions: Vec<Permission>,
}

/// A question from the line that asked it (an index into the history) to the line that answered it.
struct Asked {
    node_id: String,
    token_id: String,
    asked: Option<usize>,
    answered: Option<usize>,
}

/// Every question of the run over its whole history, in the order they were asked.
fn asked_all(run: &Value, history: &[Line], events: &[Value]) -> Vec<Asked> {
    let Some(f) = run.get("snapshot").filter(|s| s.is_object()) else { return Vec::new() };
    let asks: Vec<&str> = items(f, "nodes").into_iter().filter(|n| node_type(n) == "ask").map(node_id).collect();
    if asks.is_empty() {
        return Vec::new();
    }
    let seats = ReplaySeats::new(f, history);
    let start = items(f, "nodes").into_iter().find(|n| node_type(n) == "start").map(node_id).unwrap_or("");
    let of = event_of(history, events);
    let mut all: Vec<Asked> = Vec::new();
    for (i, h) in history.iter().enumerate() {
        if h.kind == "ask-reply" {
            let token = of.get(&h.seq).and_then(|j| events.get(*j)).filter(|e| text(e, "type") == "ask-reply").map(|e| text(e, "tokenId").to_string()).unwrap_or_default();
            match all.iter_mut().find(|q| q.node_id == h.node_id && q.answered.is_none()) {
                Some(q) => {
                    q.answered = Some(i);
                    q.token_id = token;
                }
                // Asked before the first line sent (a long run's last lines).
                None => all.push(Asked { node_id: h.node_id.clone(), token_id: token, asked: None, answered: Some(i) }),
            }
        }
        for a in &asks {
            let brought = if h.kind == "start" { seats.leads(h.seq, start, "out", None, a, 0) } else { seats.brings(h, a) };
            if brought {
                all.push(Asked { node_id: a.to_string(), token_id: String::new(), asked: Some(i), answered: None });
            }
        }
    }
    // Still open at the end: the run's own tokens at that step say which.
    let mut left: Vec<&Value> = items(run, "tokens").into_iter().filter(|t| text(t, "status") == "ask").collect();
    for q in all.iter_mut().filter(|q| q.answered.is_none()) {
        if let Some(k) = left.iter().position(|t| text(t, "nodeId") == q.node_id) {
            q.token_id = text(left.remove(k), "id").into();
        }
    }
    all
}

fn question(run: &Value, history: &[Line], q: &Asked, at: Option<i64>) -> Question {
    let prompt = run.get("snapshot").and_then(|f| node(f, &q.node_id)).and_then(|n| n.get("ask")).map(|a| text(a, "prompt")).unwrap_or("");
    Question { node_id: q.node_id.clone(), token_id: q.token_id.clone(), prompt: prompt.into(), asked: q.asked.map(|i| history[i].seq), at }
}

/// The questions open after the run's `n`th history line, from the lines alone (no journal: no end of the run
/// and no crash is known, and times only where the lines carry them).
pub fn questions_after(run: &Value, n: usize) -> Vec<Question> {
    let history = Line::of_run(run);
    asked_all(run, &history, &[])
        .iter()
        .filter(|q| q.asked.is_none_or(|i| i < n) && q.answered.is_none_or(|i| i >= n))
        .map(|q| question(run, &history, q, q.asked.and_then(|i| crate::pace::to_ms(&Value::String(history[i].at.clone())))))
        .collect()
}

/// The events that end everything open: the run stopped or decided.
const ENDS: [&str; 4] = ["stop", "merged", "kept", "discarded"];

/// The questions open at `moment` (the first `moment` events of the journal folded): asked by a line made by then
/// and not answered by then, none after the run ended, none while it is crashed.
pub fn questions_at(run: &Value, events: &[Value], moment: usize) -> Vec<Question> {
    let done = &events[..moment.min(events.len())];
    let ended = done.iter().rposition(|e| ENDS.contains(&text(e, "type")));
    let crashed = done.iter().rposition(|e| text(e, "type") == "crash");
    let recovered = done.iter().rposition(|e| text(e, "type") == "recover");
    if ended.is_some() || crashed.is_some_and(|c| recovered.is_none_or(|r| r < c)) {
        return Vec::new();
    }
    let history = Line::of_run(run);
    let of = event_of(&history, events);
    let by = |i: usize| of.get(&history[i].seq).is_some_and(|j| *j < done.len());
    asked_all(run, &history, events)
        .iter()
        .filter(|q| q.asked.is_none_or(by) && !q.answered.is_some_and(by))
        .map(|q| question(run, &history, q, q.asked.and_then(|i| time_of(&history[i], &of, events))))
        .collect()
}

/// The permissions in flight at `moment` (the first `moment` events of the journal folded), oldest first.
pub fn permissions_at(events: &[Value], moment: usize) -> Vec<Permission> {
    let mut open: Vec<Permission> = Vec::new();
    for (i, e) in events.iter().take(moment).enumerate() {
        match text(e, "type") {
            "perm-asked" => open.push(Permission {
                id: text(e, "id").into(),
                employee_id: text(e, "employeeId").into(),
                employee: text(e, "employee").into(),
                tool_name: text(e, "toolName").into(),
                input: e.get("input").cloned().unwrap_or(Value::Null),
                kind: text(e, "kind").into(),
                asked: i,
                at: event_at(e),
                passed: Vec::new(),
            }),
            "perm-decided" if text(e, "decision") == "escalated" => {
                if let Some(p) = open.iter_mut().find(|p| p.id == text(e, "id")) {
                    let who = if text(e, "by") == "gatekeeper" || text(e, "decider").is_empty() { text(e, "by") } else { text(e, "decider") };
                    p.passed.push(who.into());
                }
            }
            "perm-decided" => open.retain(|p| p.id != text(e, "id")),
            t if ENDS.contains(&t) || t == "crash" || t == "recover" => open.clear(),
            _ => {}
        }
    }
    open
}

/// What waited at `moment`: questions_at and permissions_at together.
pub fn open_at(run: &Value, events: &[Value], moment: usize) -> OpenAt {
    OpenAt { questions: questions_at(run, events, moment), permissions: permissions_at(events, moment) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{android, json};
    use crate::flow::live::RunView;

    #[test]
    fn factory_replay_reads_as_on_the_web() {
        let f = android("factory-replay.json");
        let mut wrong = Vec::new();
        let mut all = 0;
        for c in f["cases"].as_array().unwrap() {
            let deps: Vec<&str> = c["departments"].as_array().unwrap().iter().map(|d| d.as_str().unwrap()).collect();
            for (k, run) in c["runs"].as_array().unwrap().iter().enumerate() {
                let r = json!({ "id": "r", "status": "finished", "history": run["history"], "snapshot": c["factory"] });
                for p in run["points"].as_array().unwrap() {
                    let n = p[0].as_u64().unwrap() as usize;
                    let at = replay_run(&r, n);
                    let v = RunView::new(Some(&at), false, HashMap::new(), HashMap::new(), chrono::FixedOffset::east_opt(0).unwrap());
                    for (i, id) in deps.iter().enumerate() {
                        all += 1;
                        let web = p[i + 1].as_str().unwrap();
                        let here = v.dept_line(id).map(|l| l.text).unwrap_or_default();
                        if web != here {
                            wrong.push(format!("{}, run {k}, line {n}, {id}: the web says \"{web}\", here \"{here}\"", c["name"]));
                        }
                    }
                }
            }
        }
        assert!(all > 1000, "{all}");
        assert!(wrong.is_empty(), "{} of {all} differ:\n{}", wrong.len(), wrong.iter().take(40).cloned().collect::<Vec<_>>().join("\n"));
    }

    /// FactoryLiveTest runScreenReplayStandsAtTheNthLine, over PlanningFakes.runBranched's lines and factory-branched.json.
    #[test]
    fn replay_stands_at_the_nth_line() {
        let f = android("factory-branched.json")["factory"].clone();
        let h = |seq: i64, t: &str, node: &str, extra: Value| {
            let mut o = json!({ "seq": seq, "type": t, "nodeId": node });
            o.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            o
        };
        let history = vec![
            h(1, "start", "", json!({})),
            h(2, "handoff", "dir", json!({ "by": "manager" })),
            h(3, "branch-out", "dir", json!({ "branch": "mobile", "name": "Mobile", "round": 1 })),
            h(4, "branch-out", "dir", json!({ "branch": "web", "name": "Web", "round": 1 })),
            h(5, "handoff", "lead", json!({})),
        ];
        let r = json!({ "id": "run_branched", "status": "running", "history": history, "snapshot": f, "view": { "line": "x" } });
        let at = replay_run(&r, 3);
        assert_eq!(items(&at, "history").len(), 3);
        assert_eq!(items(&at, "tokens").into_iter().map(|t| text(t, "nodeId")).collect::<Vec<_>>(), ["dir"]);
        assert!(at["view"].is_null());
        // Out of range is clamped.
        assert_eq!(items(&replay_run(&r, 99), "history").len(), 5);
        assert_eq!(items(&replay_run(&r, 0), "history").len(), 1);
        // After the Director sent Mobile out, Mobile is out and Web not yet.
        let b: Vec<Branches> = items(&at, "branches").into_iter().map(Branches::from_json).collect();
        assert_eq!(b[0].list.iter().map(|x| (x.id.as_str(), x.out)).collect::<Vec<_>>(), [("mobile", true), ("web", false)]);
    }

    /// The replay at a run's last line sees the branches the server reports for it (flow-canvas/runs.json, real runs).
    #[test]
    fn replay_at_the_end_is_the_servers_branches() {
        let runs = json("flow-canvas/runs.json");
        let mut wrong = Vec::new();
        let mut checks = 0;
        for k in ["running", "paused"] {
            let run = &runs[k]["run"];
            let at = replay_run(run, items(run, "history").len());
            let mine: Vec<Branches> = items(&at, "branches").into_iter().map(Branches::from_json).collect();
            for s in items(run, "branches").into_iter().map(Branches::from_json) {
                for b in &s.list {
                    checks += 1;
                    let here = mine.iter().find(|m| m.node_id == s.node_id).and_then(|m| m.list.iter().find(|x| x.id == b.id));
                    if here.map(|x| (x.out, x.round)) != Some((b.out, b.round)) {
                        wrong.push(format!("{k}: {}/{}: the server says {:?}, here {:?}", s.node_id, b.id, (b.out, b.round), here.map(|x| (x.out, x.round))));
                    }
                }
            }
        }
        assert!(checks >= 8, "{checks}");
        assert!(wrong.is_empty(), "{} of {checks} differ:\n{}", wrong.len(), wrong.iter().take(40).cloned().collect::<Vec<_>>().join("\n"));
    }

    fn line(seq: i64, t: &str) -> Line {
        Line { seq, kind: t.into(), ..Line::default() }
    }

    fn ev(t: &str, at: &str) -> Value {
        json!({ "type": t, "at": at })
    }

    /// FactoryLiveTest runJournalDatesEachHistoryLine.
    #[test]
    fn the_journal_dates_each_history_line() {
        let h = vec![line(1, "start"), Line { node_id: "a".into(), ..line(2, "no-progress") }, Line { node_id: "a".into(), ..line(3, "handoff") }, line(4, "limit"), line(5, "ask-reply")];
        let at = "2026-12-21T10:00:00Z";
        let of = event_of(&h, &[ev("start", at), ev("begin", at), ev("handoff", at), ev("usage", at), ev("ask-reply", at)]);
        // no-progress is logged just before the handoff it rides on; a limit rides on the handoff before it.
        assert_eq!(of, HashMap::from([(1, 0), (2, 2), (3, 2), (4, 2), (5, 4)]));
        assert!(event_of(&h, &[]).is_empty());
    }

    /// FactoryLiveTest aLongRunsLastLinesAreDatedRight.
    #[test]
    fn a_long_runs_last_lines_are_dated_right() {
        let e = |t: &str, m: i32| ev(t, &format!("2026-12-21T10:0{m}:00Z"));
        let events = [e("start", 0), e("handoff", 1), e("handoff", 2), e("handoff", 3), e("usage", 4), e("handoff", 5)];
        let h = vec![Line { node_id: "a".into(), ..line(40, "handoff") }, Line { node_id: "a".into(), branch: "x".into(), ..line(41, "branch-out") }, Line { node_id: "b".into(), ..line(42, "handoff") }];
        // From the end back, a branch going out still riding on the handoff before it.
        assert_eq!(event_of(&h, &events), HashMap::from([(40, 3), (41, 3), (42, 5)]));
        // The server's own times win, and need no journal.
        let own: Vec<Line> = h.iter().zip(["2026-12-21T10:02:00Z", "2026-12-21T10:02:00Z", "2026-12-21T10:03:00Z"]).map(|(l, at)| Line { at: at.into(), ..l.clone() }).collect();
        assert_eq!(event_of(&own, &events), HashMap::from([(40, 2), (41, 2), (42, 3)]));
        assert_eq!(times(&own, &[])[&42], crate::pace::to_ms(&json!("2026-12-21T10:03:00Z")).unwrap());
    }

    /// The real journals (factory-journal-v1/v2.json, flow-canvas/runs.json) ask no question and no permission: at
    /// every moment nothing is open, and every history line of runs.json is dated by its journal.
    #[test]
    fn real_journals_have_nothing_open() {
        let mut wrong = Vec::new();
        let mut checks = 0;
        for name in ["factory-journal-v1.json", "factory-journal-v2.json"] {
            let events = json(name)["events"].as_array().unwrap().clone();
            let run = json!({ "history": [], "snapshot": events[0]["factory"] });
            for m in 0..=events.len() {
                checks += 1;
                if open_at(&run, &events, m) != OpenAt::default() {
                    wrong.push(format!("{name}, moment {m}"));
                }
            }
        }
        let runs = json("flow-canvas/runs.json");
        for k in ["running", "paused", "finished"] {
            let (run, events) = (&runs[k]["run"], runs[k]["events"].as_array().unwrap());
            let history = Line::of_run(run);
            let of = event_of(&history, events);
            for h in &history {
                checks += 1;
                if !of.contains_key(&h.seq) {
                    wrong.push(format!("{k}: line {} has no event", h.seq));
                }
            }
            for m in 0..=events.len() {
                checks += 1;
                if open_at(run, events, m) != OpenAt::default() {
                    wrong.push(format!("{k}, moment {m}"));
                }
            }
            checks += 1;
            if moment_after(&history, events, history.len()).is_none_or(|m| m > events.len()) {
                wrong.push(format!("{k}: the last line's moment"));
            }
        }
        assert!(wrong.is_empty(), "{} of {checks} differ:\n{}", wrong.len(), wrong.iter().take(40).cloned().collect::<Vec<_>>().join("\n"));
    }

    /// Permissions as the runner journals them (factory-runner.js onPermissionRequest, decided, dropPermissions,
    /// askSecret): open from perm-asked to the perm-decided that settles it; an escalation keeps it, passed on.
    #[test]
    fn permissions_from_asked_to_decided() {
        let at = |m: i32| format!("2026-12-21T10:{m:02}:00Z");
        let asked = |id: &str, who: &str, cmd: &str, m: i32| json!({ "type": "perm-asked", "id": id, "employeeId": who, "employee": who, "toolName": "Bash", "input": { "command": cmd }, "at": at(m) });
        let decided = |id: &str, d: &str, by: &str, m: i32| json!({ "type": "perm-decided", "id": id, "decision": d, "by": by, "at": at(m) });
        let events = vec![
            ev("start", &at(0)),
            ev("begin", &at(0)),
            asked("p1", "shelldev", "pnpm build", 1),
            decided("p1", "escalated", "gatekeeper", 2),
            json!({ "type": "perm-asked", "id": "p2", "kind": "secret", "employeeId": "paneldev", "employee": "Panel dev", "toolName": "secret_run", "input": { "secret": "npm token" }, "at": at(3) }),
            json!({ "type": "perm-decided", "id": "p2", "decision": "escalated", "by": "manager", "decider": "weblead", "at": at(4) }),
            decided("p1", "allowed", "person", 5),
            asked("p3", "shelldev", "rm -rf x", 6),
            decided("p2", "dropped", "crundi", 7),
            ev("crash", &at(8)),
            ev("recover", &at(9)),
            asked("p4", "shelldev", "pnpm test", 10),
            ev("stop", &at(11)),
        ];
        let ids = |m: usize| permissions_at(&events, m).iter().map(|p| p.id.clone()).collect::<Vec<_>>().join(",");
        let want = ["", "", "", "p1", "p1", "p1,p2", "p1,p2", "p2", "p2,p3", "p3", "", "", "p4", ""];
        let mut wrong = Vec::new();
        for (m, w) in want.iter().enumerate() {
            if ids(m) != *w {
                wrong.push(format!("moment {m}: want \"{w}\", here \"{}\"", ids(m)));
            }
        }
        assert!(wrong.is_empty(), "{} of {} differ:\n{}", wrong.len(), want.len(), wrong.join("\n"));
        let p = permissions_at(&events, 6);
        assert_eq!((p[0].passed.clone(), p[0].asked, p[0].at), (vec!["gatekeeper".to_string()], 2, crate::pace::to_ms(&json!(at(1)))));
        assert_eq!((p[1].kind.as_str(), p[1].passed.clone(), p[1].input["secret"].as_str()), ("secret", vec!["weblead".to_string()], Some("npm token")));
        // A moment past the end is the end.
        assert_eq!(ids(99), "");
    }

    /// Questions over the engine's own runs (factory-replay.json, "a question and a wait before it"): every answer
    /// finds its question open at its step just before it, and every question was asked by a line.
    #[test]
    fn questions_from_the_line_that_asked_to_the_reply() {
        let f = android("factory-replay.json");
        let mut wrong = Vec::new();
        let mut checks = 0;
        for c in f["cases"].as_array().unwrap() {
            for (k, run) in c["runs"].as_array().unwrap().iter().enumerate() {
                let r = json!({ "history": run["history"], "snapshot": c["factory"] });
                let history = Line::of_run(&r);
                if !items(&c["factory"], "nodes").into_iter().any(|n| text(n, "type") == "ask") {
                    continue;
                }
                for (i, h) in history.iter().enumerate().filter(|(_, h)| h.kind == "ask-reply") {
                    checks += 1;
                    if !questions_after(&r, i).iter().any(|q| q.node_id == h.node_id) {
                        wrong.push(format!("{}, run {k}: line {} answers {} with no question open", c["name"], h.seq, h.node_id));
                    }
                    // The reply closes one, and opens those its way leads to.
                    checks += 1;
                    let (before, now) = (questions_after(&r, i).len(), questions_after(&r, i + 1));
                    if now.len() + 1 != before + now.iter().filter(|q| q.asked == Some(h.seq)).count() {
                        wrong.push(format!("{}, run {k}: line {} leaves {} of {before} open", c["name"], h.seq, now.len()));
                    }
                }
                for q in questions_after(&r, history.len()) {
                    checks += 1;
                    if q.asked.is_none() || q.prompt.is_empty() {
                        wrong.push(format!("{}, run {k}: {q:?}", c["name"]));
                    }
                }
            }
        }
        assert!(checks > 20, "{checks}");
        assert!(wrong.is_empty(), "{} of {checks} differ:\n{}", wrong.len(), wrong.iter().take(40).cloned().collect::<Vec<_>>().join("\n"));
    }

    /// A question at a moment of the journal: asked by a line, answered by an ask-reply whose event names its
    /// token; none while crashed, back once recovered, gone once stopped.
    #[test]
    fn questions_at_a_moment_of_the_journal() {
        let f = json!({
            "nodes": [
                { "id": "s", "type": "start" }, { "id": "dir", "type": "manager", "label": "Director" },
                { "id": "w", "type": "employee", "employeeId": "e1" },
                { "id": "q", "type": "ask", "label": "Owner", "ask": { "prompt": "Blue or green?", "replies": [{ "id": "b", "label": "Blue" }] } },
                { "id": "end", "type": "end" }
            ],
            "edges": [
                { "id": "e1", "source": "s", "target": "dir" }, { "id": "e2", "source": "dir", "target": "w" },
                { "id": "e3", "source": "w", "target": "q" }, { "id": "e4", "source": "q", "sourceHandle": "b", "target": "w" },
                { "id": "e5", "source": "dir", "sourceHandle": "finish", "target": "end" }
            ],
            "roster": [{ "id": "manager", "name": "Director" }, { "id": "e1", "name": "Dev" }]
        });
        let at = |m: i32| format!("2026-12-21T10:{m:02}:00Z");
        let history = json!([
            { "seq": 1, "type": "start" }, { "seq": 2, "type": "handoff", "nodeId": "dir" }, { "seq": 3, "type": "handoff", "nodeId": "w" },
            { "seq": 4, "type": "ask-reply", "nodeId": "q", "reply": "b" }, { "seq": 5, "type": "handoff", "nodeId": "w" }
        ]);
        let events = vec![
            ev("start", &at(0)),
            ev("begin", &at(0)),
            json!({ "type": "handoff", "tokenId": "t0", "at": at(1) }),
            json!({ "type": "handoff", "tokenId": "t1", "at": at(2) }),
            json!({ "type": "ask-reply", "tokenId": "t1", "replyId": "b", "at": at(3) }),
            json!({ "type": "handoff", "tokenId": "t1", "at": at(4) }),
            ev("crash", &at(5)),
            ev("recover", &at(6)),
            ev("stop", &at(7)),
        ];
        let run = json!({ "history": history, "snapshot": f, "tokens": [{ "id": "t1", "nodeId": "q", "status": "ask" }] });
        let say = |m: usize| questions_at(&run, &events, m).iter().map(|q| format!("{}:{}@{}", q.node_id, q.token_id, q.asked.unwrap_or(0))).collect::<Vec<_>>().join(",");
        let want = ["", "", "", "", "q:t1@3", "", "q:t1@5", "", "q:t1@5", ""];
        let mut wrong = Vec::new();
        for (m, w) in want.iter().enumerate() {
            if say(m) != *w {
                wrong.push(format!("moment {m}: want \"{w}\", here \"{}\"", say(m)));
            }
        }
        assert!(wrong.is_empty(), "{} of {} differ:\n{}", wrong.len(), want.len(), wrong.join("\n"));
        let q = &questions_at(&run, &events, 4)[0];
        assert_eq!((q.prompt.as_str(), q.at), ("Blue or green?", crate::pace::to_ms(&json!(at(2)))));
        assert_eq!(moment_after(&Line::of_run(&run), &events, 3), Some(4));
        assert_eq!(open_at(&run, &events, 4).questions.len(), 1);
        // Without the journal, by the lines alone.
        assert_eq!(questions_after(&run, 3).len(), 1);
        assert_eq!(questions_after(&run, 4).len(), 0);
        assert_eq!(questions_after(&run, 5)[0].token_id, "t1");
    }
}
