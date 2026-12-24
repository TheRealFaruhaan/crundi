//! Bring changes back from a PC (docs/build/redesign-8-2.md 9.7; the web's
//! app/vendor/crundi-pc-pull.js, all of it; DS › Bring changes back;
//! specs/workers-protocol.md, "Bringing work back"). In workbench so chats
//! and terminals both use it: `open(chat, pc)` from the PC's chip or "…".
//!
//! The state machine (`Pull`) is pure: it takes the server's answers and the
//! `pc-pull` events and says what to show and what to ask next (`Ask`); the
//! dialog only draws it and posts what it asks. Its screens, as the web's:
//!
//! | Screen | Shows |
//! | --- | --- |
//! | Asking | "Asking Studio PC what would come back…" and Close; first whether one is under way |
//! | Look | the commits (whole), the files with sizes and ticks, "and 214 files more"; the total and where it goes; Bring back |
//! | Older PC app | why it cannot show the list; "Bring everything back" |
//! | Nothing | "Nothing to bring back." |
//! | Under way | "12.4 MB of 80 MB" and the bar; not known: the spinner and how much came; "It carries on if you close this."; Hide, Cancel |
//! | Being put in place | "It has all arrived. Putting it in place…"; no Cancel |
//! | Done | where it went, what stayed; Open the folder |
//! | Cancelled, failed, server restarted | the module's words; Try again |
//!
//! POST /api/workers with chat-pull-status, chat-pull-preview, chat-pull-start
//! ({all} or {leave, take}) and chat-pull-cancel; `pc-pull` events on /ws.
//! While it is open and under way it asks for the status when nothing was
//! heard for 4 s: one timer, armed at the last word; closed, it has none. A
//! start whose answer was lost is asked about, never sent twice. Ended while
//! closed: a toast. A server without `pc-pull`: the single `chat-pull`
//! request and its two toasts. Nothing moves while it waits: the bar changes
//! only when the server says how far it is.

use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::time::Duration;

// ─── Words ───

/// The web's size(): B, then KB… with one decimal under 100.
pub fn size(n: f64) -> String {
    let n = if n.is_finite() { n.max(0.) } else { 0. };
    if n < 1024. { return format!("{} B", n.round() as u64); }
    let u = ["KB", "MB", "GB", "TB"];
    let (mut v, mut i) = (n / 1024., 0);
    while v >= 1024. && i < u.len() - 1 { v /= 1024.; i += 1; }
    if v >= 100. { format!("{} {}", v.round() as u64, u[i]) } else { format!("{:.1} {}", v, u[i]) }
}

/// "1 file", "2,140 files".
pub fn files(n: i64) -> String {
    let s = n.abs().to_string();
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() { if i > 0 && (s.len() - i) % 3 == 0 { out.push(','); } out.push(c); }
    format!("{}{} file{}", if n < 0 { "-" } else { "" }, out, if n == 1 { "" } else { "s" })
}

fn commits_text(n: i64) -> String { format!("{n} commit{}", if n == 1 { "" } else { "s" }) }

fn st(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }
fn num(v: &Value, k: &str) -> f64 { v.get(k).and_then(|x| x.as_f64()).unwrap_or(0.) }

/// Where it goes: "To branch <b> on this server." or "To <rel> beside the project (it has no git)."
pub fn where_text(dest: &Value) -> String {
    if !dest.is_object() { return String::new(); }
    if st(dest, "kind") == "branch" { format!("To branch {} on this server.", st(dest, "branch")) }
    else { let r = st(dest, "rel"); format!("To {} beside the project (it has no git).", if r.is_empty() { st(dest, "path") } else { r }) }
}

// ─── The look ───

/// A file or folder of the look.
#[derive(Clone, Debug, PartialEq)]
pub struct Row { pub path: String, pub dir: bool, pub files: i64, pub size: f64, pub status: String, pub cache: bool, pub large: bool, pub ticked: bool }

#[derive(Clone, Debug, PartialEq)]
pub struct Look {
    pub dest: Value,
    /// Commits: how many, their bytes when known.
    pub commits: Option<(i64, Option<f64>)>,
    pub rows: Vec<Row>,
    /// "and N files more": how many, their bytes.
    pub more: Option<(i64, f64)>,
}

impl Look {
    pub fn of(pv: &Value) -> Look {
        let commits = pv.get("commits").filter(|c| c.is_object()).map(|c| (num(c, "count") as i64, c.get("bytes").and_then(|b| b.as_f64())));
        let rows = pv.get("rows").and_then(|r| r.as_array()).map(|a| a.iter().map(|r| Row {
            path: st(r, "path"), dir: r.get("dir").and_then(|x| x.as_bool()).unwrap_or(false), files: num(r, "files") as i64, size: num(r, "size"),
            status: st(r, "status"), cache: r.get("cache").and_then(|x| x.as_bool()).unwrap_or(false),
            large: r.get("large").and_then(|x| x.as_bool()).unwrap_or(false), ticked: r.get("ticked").and_then(|x| x.as_bool()).unwrap_or(false),
        }).collect()).unwrap_or_default();
        let more = pv.get("more").filter(|m| num(m, "files") > 0.).map(|m| (num(m, "files") as i64, num(m, "bytes")));
        Look { dest: pv.get("destination").cloned().unwrap_or(Value::Null), commits, rows, more }
    }

    /// What comes and what stays: (files, bytes) each.
    pub fn totals(&self) -> ((i64, f64), (i64, f64)) {
        let (mut bring, mut stay) = ((0i64, 0f64), (0i64, 0f64));
        for r in &self.rows {
            let t = if r.ticked { &mut bring } else { &mut stay };
            // A file removed on the PC is a change that comes, not bytes.
            t.0 += if r.dir { r.files } else { 1 };
            t.1 += if r.status == "removed" { 0. } else { r.size };
        }
        if let Some((n, b)) = self.more { bring.0 += n; bring.1 += b; }
        (bring, stay)
    }

    /// "Bring back" and its sum: "2 commits, 14 files, 3.1 MB".
    pub fn bring_words(&self) -> String {
        let ((n, b), _) = self.totals();
        let cb = self.commits.and_then(|c| c.1).unwrap_or(0.);
        [self.commits.map(|c| commits_text(c.0)).unwrap_or_default(), if n > 0 { files(n) } else { String::new() }, size(b + cb)]
            .into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ")
    }

    /// "Stays on <pc>": its files and bytes (None when nothing stays).
    pub fn stay_words(&self) -> Option<String> {
        let (_, (n, b)) = self.totals();
        (n > 0).then(|| format!("{}{}", files(n), if b > 0. { format!(", {}", size(b)) } else { String::new() }))
    }

    /// Bring back can be pressed: a file or a commit comes.
    pub fn can_bring(&self) -> bool { self.totals().0 .0 > 0 || self.commits.is_some() }

    /// chat-pull-start's choice: what is unticked stays (`leave`), a cache ticked comes (`take`).
    pub fn choice(&self) -> (Vec<String>, Vec<String>) {
        let (mut leave, mut take) = (vec![], vec![]);
        for r in &self.rows { if r.cache { if r.ticked { take.push(r.path.clone()); } } else if !r.ticked { leave.push(r.path.clone()); } }
        (leave, take)
    }
}

// ─── A pull as the server tells it ───

#[derive(Clone, Debug, PartialEq)]
pub struct Run { pub id: String, pub state: String, pub received: f64, pub total: f64, pub files: i64, pub can_cancel: bool, pub starting: bool, pub pc: String, pub result: Value }

impl Run {
    pub fn of(p: &Value) -> Run {
        Run { id: st(p, "id"), state: st(p, "state"), received: num(p, "receivedBytes"), total: num(p, "totalBytes"),
            files: p.get("files").and_then(|f| f.as_i64()).unwrap_or(-1), can_cancel: p.get("canCancel").and_then(|c| c.as_bool()).unwrap_or(false),
            starting: false, pc: st(p, "pc"), result: p.get("result").cloned().unwrap_or(Value::Null) }
    }
    fn starting() -> Run { Run { id: String::new(), state: "running".into(), received: 0., total: 0., files: -1, can_cancel: false, starting: true, pc: String::new(), result: Value::Null } }
    pub fn going(&self) -> bool { self.state == "running" || self.state == "applying" }
}

/// What the dialog shows.
#[derive(Clone, Debug, PartialEq)]
pub enum Screen {
    Asking,
    Look(Look),
    Older { why: String, dest: Value },
    Nothing,
    Going(Run),
    Done(Run),
    Cancelled(Run),
    Failed { text: String, again: bool },
}

/// What to ask the server next.
#[derive(Clone, Debug, PartialEq)]
pub enum Ask { None, Status, Preview, Start(Value), Cancel }

impl Ask {
    /// Its POST /api/workers body.
    pub fn body(&self, chat: &str) -> Option<Value> {
        let mut b = match self { Ask::None => return None, Ask::Status => json!({ "action": "chat-pull-status" }), Ask::Preview => json!({ "action": "chat-pull-preview" }), Ask::Start(c) => c.clone(), Ask::Cancel => json!({ "action": "chat-pull-cancel" }) };
        b["chat"] = json!(chat);
        Some(b)
    }
}

/// An answer: the server's JSON, or none at all (the request dropped: never
/// a failure of the pull).
pub type Answer = Option<Value>;

fn ok(a: &Value) -> bool { a.get("ok").and_then(|o| o.as_bool()) == Some(true) }

/// The dialog's state machine (the web's dlg and its functions).
#[derive(Clone, Debug)]
pub struct Pull {
    pub chat: String,
    pub pc: String,
    pub screen: Screen,
    /// The pull on show (the web's dlg.pull).
    pub run: Option<Run>,
    /// The run the server already had when it opened (or one that ended in
    /// it): never taken for the next attempt.
    pub before: String,
    /// Bring back was pressed and its request got no answer.
    pub start_dropped: bool,
    /// The status asked is the opening one (else the watch's or after a drop).
    first: bool,
    /// The status asked follows a start that got no answer.
    after_drop: bool,
    /// Cancel was pressed: "Cancelling…", the button off.
    pub cancelling: bool,
}

impl Pull {
    /// Opened: "Asking…", and first whether a pull is under way.
    pub fn open(chat: &str, pc: &str) -> (Pull, Ask) {
        (Pull { chat: chat.into(), pc: pc.into(), screen: Screen::Asking, run: None, before: String::new(), start_dropped: false, first: true, after_drop: false, cancelling: false }, Ask::Status)
    }

    /// The PC's name in words ("the PC" when not known).
    pub fn pc_words(&self) -> String { if self.pc.is_empty() { "the PC".into() } else { self.pc.clone() } }
    pub fn title(&self) -> String { if self.pc.is_empty() { "Bring changes back".into() } else { format!("Bring changes back from {}", self.pc) } }
    fn set_pc(&mut self, name: &str) { if !name.is_empty() { self.pc = name.to_string(); } }

    /// Under way on screen (the watch runs only then).
    pub fn going(&self) -> bool { matches!(self.screen, Screen::Going(_)) }

    /// "Try again" after a failure: the look again.
    pub fn again(&mut self) -> Ask { self.screen = Screen::Asking; self.cancelling = false; Ask::Preview }

    /// The answer to chat-pull-status.
    pub fn status(&mut self, a: Answer) -> Ask {
        if std::mem::take(&mut self.first) {
            if let Some(p) = a.as_ref().filter(|a| ok(a)).and_then(|a| a.get("pull")).filter(|p| p.is_object()) {
                let r = Run::of(p);
                self.set_pc(&r.pc);
                if r.going() { return self.show(r); }
                self.before = r.id;
            }
            return Ask::Preview;
        }
        if !matches!(self.screen, Screen::Going(_) | Screen::Asking) { return Ask::None; }
        let unsent = std::mem::take(&mut self.after_drop) || self.start_dropped;
        let Some(a) = a else { return Ask::None };   // still no answer: the watch asks again
        let pull = a.get("pull").filter(|p| p.is_object()).map(Run::of);
        if ok(&a) {
            if let Some(p) = pull.clone().filter(|p| p.state != "idle") {
                // The only run it knows is the one it already had, ended: the request never came.
                let earlier = unsent && !p.going() && !self.before.is_empty() && p.id == self.before;
                if !earlier { return self.show(p); }
            }
            if unsent { self.start_dropped = false; self.fail("The server did not get the request. Nothing was brought back.", true); return Ask::None; }
            // It knows of no pull while one shows going here: it restarted meanwhile.
            if self.run.as_ref().is_some_and(|r| r.going()) {
                let (pc, applying) = (self.pc_words(), self.run.as_ref().is_some_and(|r| r.state == "applying"));
                self.run = None;
                self.fail(&if applying { format!("The server restarted while the work was being put in place. It is still on {pc}: bring it back again to be sure all of it is here.") }
                    else { format!("The server restarted before this finished. Nothing was put in place; the work is still on {pc}.") }, true);
            }
            return Ask::None;
        }
        // The chat is gone from the server (closed, or no longer on a PC).
        if self.run.as_ref().is_some_and(|r| r.going()) {
            self.run = None;
            let e = st(&a, "error");
            self.fail(if e.is_empty() { "This chat is no longer running on a PC." } else { &e }, false);
        }
        Ask::None
    }

    /// The answer to chat-pull-preview.
    pub fn preview(&mut self, a: Answer) -> Ask {
        if self.screen != Screen::Asking { return Ask::None; }
        let a = a.unwrap_or_else(|| json!({ "ok": false, "error": "No answer" }));
        if !ok(&a) { let e = st(&a, "error"); self.fail(if e.is_empty() { "Could not ask the PC." } else { &e }, true); return Ask::None; }
        let pv = a.get("preview").cloned().unwrap_or(json!({}));
        self.set_pc(&st(&pv, "pc"));
        self.screen = if pv.get("supported").and_then(|s| s.as_bool()) == Some(false) {
            let why = st(&pv, "reason");
            Screen::Older { why: if why.is_empty() { "The PC app needs an update to show what would come back.".into() } else { why }, dest: pv.get("destination").cloned().unwrap_or(Value::Null) }
        } else if pv.get("nothing").and_then(|n| n.as_bool()) == Some(true) { Screen::Nothing } else { Screen::Look(Look::of(&pv)) };
        Ask::None
    }

    /// A tick in the look.
    pub fn tick(&mut self, i: usize, on: bool) { if let Screen::Look(l) = &mut self.screen { if let Some(r) = l.rows.get_mut(i) { r.ticked = on; } } }

    /// Bring back (the look's choice) or Bring everything back (`all`).
    pub fn start(&mut self, all: bool) -> Ask {
        let mut req = json!({ "action": "chat-pull-start" });
        match &self.screen {
            Screen::Look(l) => { if !l.can_bring() { return Ask::None; } let (leave, take) = l.choice(); req["leave"] = json!(leave); req["take"] = json!(take); }
            Screen::Older { .. } if all => req["all"] = json!(true),
            _ => return Ask::None,
        }
        self.run = None;
        self.start_dropped = false;
        self.cancelling = false;
        self.screen = Screen::Going(Run::starting());
        Ask::Start(req)
    }

    /// The answer to chat-pull-start: `mine` is the id started here.
    pub fn started(&mut self, a: Answer) -> (Ask, Option<String>) {
        match a {
            Some(a) if ok(&a) && a.get("pull").is_some_and(|p| p.is_object()) => {
                let r = Run::of(&a["pull"]);
                let id = r.id.clone();
                (self.show(r), Some(id))
            }
            // No answer: it may well have started. Ask, never send again.
            None => {
                if matches!(self.screen, Screen::Going(_)) && self.run.is_none() { self.start_dropped = true; self.after_drop = true; return (Ask::Status, None); }
                (Ask::None, None)
            }
            Some(a) => { let e = st(&a, "error"); self.fail(if e.is_empty() { "Could not start bringing the changes back." } else { &e }, true); (Ask::None, None) }
        }
    }

    /// Cancel: "Cancelling…" until the server says.
    pub fn cancel(&mut self) -> Ask { if !self.going() || self.cancelling { return Ask::None; } self.cancelling = true; Ask::Cancel }

    /// The answer to chat-pull-cancel: its pull, else ask how it went.
    pub fn cancelled(&mut self, a: Answer) -> Ask {
        if let Some(p) = a.as_ref().and_then(|a| a.get("pull")).filter(|p| p.is_object()) { return self.show(Run::of(p)); }
        Ask::Status
    }

    /// The watch: nothing heard for 4 s while it goes.
    pub fn quiet(&mut self) -> Ask { if self.going() { Ask::Status } else { Ask::None } }

    /// A `pc-pull` event for this chat. True when it was this dialog's.
    pub fn event(&mut self, p: &Value) -> bool {
        let r = Run::of(p);
        let take = match &self.screen { Screen::Going(_) => true, Screen::Asking => r.going(), _ => false };
        if !take { return false; }
        // Not an older pull's late word.
        if self.run.as_ref().is_some_and(|d| !d.id.is_empty() && d.id != r.id) && !r.going() { return false; }
        self.show(r);
        true
    }

    fn fail(&mut self, text: &str, again: bool) { self.screen = Screen::Failed { text: text.into(), again }; self.cancelling = false; }

    /// A pull as the server tells it (the web's showPull).
    fn show(&mut self, p: Run) -> Ask {
        // A late answer does not bring an ended pull's bar back.
        if self.run.as_ref().is_some_and(|d| !d.id.is_empty() && d.id == p.id && !d.going()) && p.going() { return Ask::None; }
        self.start_dropped = false;
        if !p.going() && !p.id.is_empty() { self.before = p.id.clone(); }
        self.set_pc(&p.pc);
        self.run = Some(p.clone());
        if p.going() { self.screen = Screen::Going(p); return Ask::None; }
        self.cancelling = false;
        self.screen = match p.state.as_str() {
            "done" => Screen::Done(p),
            "cancelled" => Screen::Cancelled(p),
            _ => { let e = { let e = st(&p.result, "error"); if e.is_empty() { st(&p.result, "text") } else { e } }; Screen::Failed { text: if e.is_empty() { "Could not bring the changes back.".into() } else { e }, again: true } }
        };
        Ask::None
    }
}

/// The progress line of a pull under way (its words, the share when known).
pub fn progress(r: &Run) -> (String, Option<u32>) {
    let applying = r.state == "applying";
    let known = r.total > 0.;
    let line = if applying { "It has all arrived. Putting it in place…".to_string() }
        else if r.starting { "Starting…".into() }
        else if known { format!("{} of {}", size(r.received), size(r.total)) } else { format!("{} received", size(r.received)) };
    let pct = if applying { Some(100) } else if known { Some((100. * r.received / r.total).round().clamp(0., 100.) as u32) } else { None };
    (line, pct)
}

/// The line under the bar.
pub fn progress_sub(r: &Run, pc: &str) -> String {
    let mut sub = vec![];
    if r.files >= 0 { sub.push(files(r.files)); }
    if r.total <= 0. && r.state != "applying" && !r.starting { sub.push(format!("The PC app on {pc} does not say how much is coming.")); }
    sub.push("It carries on if you close this.".into());
    sub.join(" · ")
}

/// A pull started here that ended while the dialog was shut: its toast.
pub fn end_toast(p: &Value) -> Option<(String, w::Toast)> {
    let r = p.get("result").cloned().unwrap_or(Value::Null);
    match st(p, "state").as_str() {
        "done" => { let t = st(&r, "text"); let l = st(&r, "leftText"); Some((format!("{}{}", if t.is_empty() { "Changes brought back".into() } else { t }, if l.is_empty() { String::new() } else { format!(" {l}") }), w::Toast::Success)) }
        "failed" => { let e = st(&r, "error"); Some((if e.is_empty() { "Could not bring the changes back".into() } else { e }, w::Toast::Error)) }
        _ => None,
    }
}

// ─── The dialog ───

/// Pulls started from this client, by chat (their end is said with the dialog shut).
#[derive(Default)]
struct Mine(HashMap<String, String>);
impl Global for Mine {}

struct Open(WeakEntity<PullDlg>);
impl Global for Open {}

/// Where "Open the folder" goes (the workspace's `pull-open-folder` reads it).
#[derive(Clone, Default)]
pub struct Dest { pub project: String, pub path: String }
impl Global for Dest {}
pub fn dest(cx: &App) -> Dest { cx.try_global::<Dest>().cloned().unwrap_or_default() }

pub struct PullDlg {
    m: Pull,
    focus: FocusHandle,
    _watch: Option<Task<()>>,
}

/// Run with the window, after the current update (a toast from an answer).
fn with_window(cx: &mut App, f: impl FnOnce(&mut Window, &mut App) + 'static) {
    cx.defer(move |cx| {
        let Some(win) = cx.active_window().or_else(|| cx.windows().first().copied()) else { return };
        let _ = win.update(cx, move |_, window, cx| f(window, cx));
    });
}

fn dlg(cx: &App) -> Option<Entity<PullDlg>> { cx.try_global::<Open>()?.0.upgrade() }

/// Open "Bring changes back" for chat `chat` on PC `pc` (its name, "" when not known).
pub fn open(chat: &str, pc: &str, window: &mut Window, cx: &mut App) {
    if chat.is_empty() { return; }
    // A server without the look: the one request and its two toasts.
    if crundi_shell::caps::has(cx, "pc-pull") == Some(false) { return pull_once(chat, cx); }
    let (m, ask) = Pull::open(chat, pc);
    let view = cx.new(|cx| PullDlg { m, focus: cx.focus_handle(), _watch: None });
    cx.set_global(Open(view.downgrade()));
    w::modal_pinned(window, cx, T::FORM_W, view.clone().into(), |_, cx| close_now(cx));
    view.update(cx, |d, cx| { d.focus.focus(window, cx); d.post(ask, cx); });
}

fn close_now(cx: &mut App) {
    if let Some(d) = dlg(cx) { d.update(cx, |d, _| d._watch = None); }
    // Twice on a Close (the button, then the modal's own close): gpui's
    // remove_global panics on a global already gone.
    if cx.has_global::<Open>() { cx.remove_global::<Open>(); }
}

fn close(window: &mut Window, cx: &mut App) { close_now(cx); w::close_dialog(window, cx); }

/// The old way, in one request (the web's pullPcChat without the module).
fn pull_once(chat: &str, cx: &mut App) {
    let body = json!({ "action": "chat-pull", "chat": chat });
    crundi_shell::call(cx, move |api| api.post("/api/workers", &body), |r, cx| {
        let say = |cx: &mut App, t: String, k: w::Toast| with_window(cx, move |window, cx| w::toast(window, cx, t, k));
        match r {
            Ok(d) if ok(&d) => {
                let (b, wt) = (st(&d, "branch"), st(&d, "worktree"));
                say(cx, format!("Changes brought back{}{}", if b.is_empty() { String::new() } else { format!(" on branch {b}") }, if wt.is_empty() { String::new() } else { format!(" ({wt})") }), w::Toast::Success);
            }
            Ok(d) => { let e = st(&d, "error"); say(cx, if e.is_empty() { "Could not bring the changes back".into() } else { e }, w::Toast::Error); }
            Err(e) => say(cx, format!("Could not bring the changes back: {e}"), w::Toast::Error),
        }
    });
}

/// A `pc-pull` event from /ws ({type, id, pull}).
pub fn event(v: &Value, cx: &mut App) {
    let Some(p) = v.get("pull").filter(|p| p.is_object()) else { return };
    let chat = { let c = st(v, "id"); if c.is_empty() { let c = st(v, "chat"); if c.is_empty() { st(p, "chat") } else { c } } else { c } };
    if let Some(d) = dlg(cx) {
        if d.read(cx).m.chat == chat {
            let taken = d.update(cx, |d, cx| { let t = d.m.event(p); if t { d.heard(cx); cx.notify(); } t });
            if taken { if !Run::of(p).going() { cx.default_global::<Mine>().0.remove(&chat); } return; }
        }
    }
    // Started here and the dialog is shut: say how it ended.
    let r = Run::of(p);
    if r.going() || cx.try_global::<Mine>().and_then(|m| m.0.get(&chat)) != Some(&r.id) { return; }
    cx.default_global::<Mine>().0.remove(&chat);
    if let Some((t, k)) = end_toast(p) { with_window(cx, move |window, cx| w::toast(window, cx, t, k)); }
}

/// For the driver: the dialog's screen and what it shows.
pub fn props(cx: &App) -> Value {
    let Some(d) = dlg(cx) else { return json!({ "open": false }) };
    let m = &d.read(cx).m;
    let (screen, extra) = match &m.screen {
        Screen::Asking => ("asking", json!({})),
        Screen::Look(l) => ("look", json!({ "rows": l.rows.iter().map(|r| json!({ "path": r.path, "ticked": r.ticked, "cache": r.cache, "large": r.large })).collect::<Vec<_>>(), "bring": l.bring_words(), "stay": l.stay_words(), "can": l.can_bring() })),
        Screen::Older { why, .. } => ("older", json!({ "why": why })),
        Screen::Nothing => ("nothing", json!({})),
        Screen::Going(r) => ("going", json!({ "line": progress(r).0, "pct": progress(r).1, "sub": progress_sub(r, &m.pc_words()), "state": r.state, "cancelling": m.cancelling })),
        Screen::Done(r) => ("done", json!({ "text": st(&r.result, "text") })),
        Screen::Cancelled(_) => ("cancelled", json!({})),
        Screen::Failed { text, again } => ("failed", json!({ "text": text, "again": again })),
    };
    json!({ "open": true, "chat": m.chat, "title": m.title(), "screen": screen, "shows": extra, "watch": d.read(cx)._watch.is_some() })
}

/// The driver's: a tick, Bring back, Cancel, Try again, Close.
pub fn act(what: &str, arg: &str, window: &mut Window, cx: &mut App) -> bool {
    let Some(d) = dlg(cx) else { return false };
    match what {
        "tick" => { let (i, on) = arg.split_once(':').map(|(i, o)| (i.parse().unwrap_or(usize::MAX), o == "true")).unwrap_or((usize::MAX, false)); d.update(cx, |d, cx| { d.m.tick(i, on); cx.notify(); }); }
        "bring" => d.update(cx, |d, cx| { let a = d.m.start(arg == "all"); d.post(a, cx); cx.notify(); }),
        "cancel" => d.update(cx, |d, cx| { let a = d.m.cancel(); d.post(a, cx); cx.notify(); }),
        "again" => d.update(cx, |d, cx| { let a = d.m.again(); d.post(a, cx); cx.notify(); }),
        "close" => close(window, cx),
        _ => return false,
    }
    true
}

impl PullDlg {
    /// Ask the server; its answer goes back into the machine.
    fn post(&mut self, ask: Ask, cx: &mut Context<Self>) {
        let Some(body) = ask.body(&self.m.chat) else { return self.arm(cx) };
        let me = cx.entity().downgrade();
        let Some(api) = crundi_shell::api(cx) else { return };
        crundi_shell::run(cx, move || api.post("/api/workers", &body), move |r, cx| {
            // A refusal keeps the server's words (a 404 "That chat does not
            // run on a PC."); no answer at all is a drop, never a failure.
            use crundi_core::api::ApiError;
            let a: Answer = match r {
                Ok(v) => Some(v),
                Err(ApiError::SignedOut) => { let s = crundi_shell::stores(cx); s.session.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx)); return; }
                Err(ApiError::Status(code, msg)) => Some(json!({ "ok": false, "error": if msg.is_empty() { format!("The server answered with HTTP {code}.") } else { msg } })),
                Err(ApiError::Net(_)) => None,
            };
            let _ = me.update(cx, |d, cx| {
                let next = match &ask {
                    Ask::Status => d.m.status(a),
                    Ask::Preview => d.m.preview(a),
                    Ask::Start(_) => { let (n, mine) = d.m.started(a); if let Some(id) = mine { let c = d.m.chat.clone(); cx.default_global::<Mine>().0.insert(c, id); } n }
                    Ask::Cancel => d.m.cancelled(a),
                    Ask::None => Ask::None,
                };
                if matches!(d.m.screen, Screen::Done(_) | Screen::Cancelled(_) | Screen::Failed { .. }) { let c = d.m.chat.clone(); cx.default_global::<Mine>().0.remove(&c); }
                d.heard(cx);
                cx.notify();
                d.post(next, cx);
            });
        });
    }

    /// A word from the server: the watch is armed again from now (one timer).
    fn heard(&mut self, cx: &mut Context<Self>) { self._watch = None; self.arm(cx); }

    /// While it goes: one timer, 4 s after the last word; none otherwise.
    fn arm(&mut self, cx: &mut Context<Self>) {
        if !self.m.going() { self._watch = None; return; }
        if self._watch.is_some() { return; }
        self._watch = Some(cx.spawn(async move |me: WeakEntity<Self>, cx: &mut AsyncApp| {
            cx.background_executor().timer(Duration::from_secs(4)).await;
            let _ = me.update(cx, |d, cx| { d._watch = None; let a = d.m.quiet(); d.post(a, cx); });
        }));
    }

    fn btn(&self, id: &'static str, label: &'static str, kind: &str, f: impl Fn(&mut Self, &mut Window, &mut Context<Self>) + 'static, cx: &mut Context<Self>) -> AnyElement {
        let b = match kind { "go" => w::primary(id, label), "danger" => w::danger(id, label), _ => w::button(id, label) };
        b.on_click(cx.listener(move |this, _, window, cx| f(this, window, cx))).into_any_element()
    }

    fn message(main: String, sub: Option<String>, lead: Option<AnyElement>) -> Div {
        div().flex().flex_wrap().items_center().gap(T::S_2).py(T::S_2)
            .children(lead)
            .child(div().flex_1().min_w_0().text_size(px(13.5)).line_height(relative(1.5)).text_color(T::t1()).child(main))
            .when_some(sub.filter(|s| !s.is_empty()), |d, s| d.child(div().w_full().text_size(T::TX_DESC).line_height(relative(1.5)).text_color(T::t2()).child(s)))
    }

    fn look(&self, l: &Look, cx: &mut Context<Self>) -> Div {
        let pc = self.m.pc_words();
        let row = || div().flex().items_center().gap(T::S_2).w_full().min_h(px(36.)).py(T::S_1).px(T::S_3).text_size(T::TX).text_color(T::t1());
        let size_col = |t: String| div().flex_none().min_w(px(56.)).text_right().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t2()).whitespace_nowrap().child(t);
        let path_col = |main: AnyElement, sub: Option<String>| div().flex().flex_col().flex_1().min_w_0().gap(px(1.)).child(main)
            .when_some(sub, |d, s| d.child(div().text_size(T::TX_META).text_color(T::t3()).child(s)));
        let fixed = T::S_3 + px(16.) + T::S_2;
        let mut list = div().id("pcp-list").flex().flex_col().flex_1().min_h(px(72.)).max_h(px(320.)).overflow_y_scroll().rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg1());
        let mut n = 0;
        let mut sep = |d: Div| { n += 1; if n > 1 { d.border_t_1().border_color(T::line()) } else { d } };
        if let Some((c, b)) = l.commits {
            list = list.child(sep(row().pl(fixed)).child(w::icon(IconName::GitBranch, T::IC).text_color(T::t3()))
                .child(path_col(div().child(commits_text(c)).into_any_element(), Some("Commits come whole.".into())))
                .child(size_col(b.map(size).unwrap_or_default())));
        }
        for (i, r) in l.rows.iter().enumerate() {
            let mut tags = vec![];
            if r.dir { tags.push(files(r.files)); }
            if r.status == "added" && !r.dir { tags.push("new".into()); }
            if r.status == "removed" { tags.push(format!("removed on {pc}")); }
            let gone = r.status == "removed";
            let me = cx.entity().downgrade();
            let tick = w::check(("pcp-tick", i), "", r.ticked, move |on, _, cx| { let on = *on; let _ = me.update(cx, |d, cx| { d.m.tick(i, on); cx.notify(); }); });
            let name = div().font_family(T::MONO_DS).text_size(T::TX_META).when(gone, |d| d.text_color(T::t2()).line_through()).child(r.path.clone());
            list = list.child(sep(row()).child(tick)
                .child(w::icon(if r.cache { IconName::Archive } else if r.dir { IconName::Folder } else { IconName::File }, T::IC).text_color(T::t3()))
                .child(path_col(name.into_any_element(), (!tags.is_empty()).then(|| tags.join(" · "))))
                .when(r.cache, |d| d.child(w::tag("cache", "")))
                .when(r.large, |d| d.child(w::tag("large", "warn")))
                .child(size_col(if gone { String::new() } else { size(r.size) })));
        }
        if let Some((f, b)) = l.more {
            list = list.child(sep(row().pl(fixed)).child(w::icon(IconName::File, T::IC).text_color(T::t3()))
                .child(path_col(div().child(format!("and {} more", files(f))).into_any_element(), Some("Too many to list; they come too.".into())))
                .child(size_col(size(b))));
        }
        let sum = div().flex().flex_col().flex_none().gap(T::S_05).text_size(T::TX_DESC)
            .child(div().flex().justify_between().gap(T::S_3).text_color(T::t1()).child("Bring back").child(div().text_right().font_weight(T::W_500).child(l.bring_words())))
            .when_some(l.stay_words(), |d, s| d.child(div().flex().justify_between().gap(T::S_3).text_color(T::t2()).child(format!("Stays on {pc}")).child(div().text_right().child(s))));
        div().flex().flex_col().gap(T::S_3)
            .child(div().text_size(T::TX_DESC).line_height(relative(1.5)).text_color(T::t2()).child(format!("{} What you untick stays on {pc}.", where_text(&l.dest))))
            .child(list).child(sum)
    }
}

impl Render for PullDlg {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("pull");
        let m = self.m.clone();
        let pc = m.pc_words();
        let head = div().flex().items_center().gap(T::S_2).pt(T::S_4).pb(T::S_1).pl(T::S_4).pr(T::S_3)
            .child(w::icon(IconName::HardDrive, px(16.)).text_color(T::t2()))
            .child(div().flex_1().min_w_0().text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(m.title()))
            .child(w::icon_button("pcp-x", IconName::X, "Close").on_click(|_, window, cx| close(window, cx)));
        let mut foot: Vec<AnyElement> = vec![];
        let body: AnyElement = match &m.screen {
            Screen::Asking => {
                foot.push(self.btn("pcp-close", "Close", "", |_, w, cx| close(w, cx), cx));
                Self::message(format!("Asking {pc} what would come back…"), None, Some(w::spinner(T::SPIN).into_any_element())).into_any_element()
            }
            Screen::Look(l) => {
                foot.push(self.btn("pcp-cancel", "Cancel", "", |_, w, cx| close(w, cx), cx));
                let can = l.can_bring();
                foot.push(w::primary("pcp-go", "Bring back").when(!can, |b| gpui_component::Disableable::disabled(b, true))
                    .on_click(cx.listener(|this, _, _, cx| { let a = this.m.start(false); this.post(a, cx); cx.notify(); })).into_any_element());
                self.look(l, cx).into_any_element()
            }
            Screen::Older { why, dest } => {
                foot.push(self.btn("pcp-cancel", "Cancel", "", |_, w, cx| close(w, cx), cx));
                foot.push(self.btn("pcp-all", "Bring everything back", "go", |this, _, cx| { let a = this.m.start(true); this.post(a, cx); cx.notify(); }, cx));
                Self::message(why.clone(), Some(where_text(dest)), None).into_any_element()
            }
            Screen::Nothing => {
                foot.push(self.btn("pcp-close", "Close", "go", |_, w, cx| close(w, cx), cx));
                Self::message("Nothing to bring back.".into(), Some(format!("{} has no changes for this chat that are not here already.", if m.pc.is_empty() { "The PC".to_string() } else { m.pc.clone() })), None).into_any_element()
            }
            Screen::Going(r) => {
                let (line, pct) = progress(r);
                let top = div().flex().items_center().gap(T::S_2).text_size(T::TX_META).text_color(T::t2())
                    .when(pct.is_none(), |d| d.child(w::spinner(T::SPIN)))
                    .child(div().flex_1().min_w_0().child(line))
                    .when_some(pct, |d, p| d.child(div().flex_none().font_family(T::MONO_DS).child(format!("{p}%"))));
                foot.push(self.btn("pcp-hide", "Hide", "", |_, w, cx| close(w, cx), cx));
                if r.state != "applying" {
                    let off = !r.can_cancel || m.cancelling;
                    foot.push(w::danger("pcp-stop", if m.cancelling { "Cancelling…" } else { "Cancel" }).when(off, |b| gpui_component::Disableable::disabled(b, true))
                        .on_click(cx.listener(|this, _, _, cx| { let a = this.m.cancel(); this.post(a, cx); cx.notify(); })).into_any_element());
                }
                div().flex().flex_col().gap(T::S_2).py(T::S_2).child(top)
                    .when_some(pct, |d, p| d.child(w::meter(p as f32 / 100., T::t2(), px(4.))))
                    .child(div().text_size(T::TX_DESC).line_height(relative(1.5)).text_color(T::t2()).child(progress_sub(r, &pc))).into_any_element()
            }
            Screen::Done(r) => {
                let text = st(&r.result, "text");
                foot.push(self.btn("pcp-close", "Close", "", |_, w, cx| close(w, cx), cx));
                let dest = r.result.get("destination").cloned().unwrap_or(Value::Null);
                let nothing = r.result.get("nothing").and_then(|n| n.as_bool()).unwrap_or(false);
                if !st(&dest, "path").is_empty() && !(nothing && st(&dest, "kind") == "folder") {
                    let d = Dest { project: st(&dest, "project"), path: st(&dest, "path") };
                    foot.push(w::primary("pcp-open", "Open the folder").tooltip(st(&dest, "path")).on_click(move |_, window, cx| {
                        cx.set_global(d.clone());
                        close(window, cx);
                        let s = crundi_shell::stores(cx);
                        crundi_shell::run_action(&s, "pull-open-folder", window, cx);
                    }).into_any_element());
                }
                Self::message(if text.is_empty() { "The changes are back.".into() } else { text }, Some(st(&r.result, "leftText")), Some(w::icon(IconName::Check, px(16.)).text_color(T::ok()).into_any_element())).into_any_element()
            }
            Screen::Cancelled(r) => {
                foot.push(self.btn("pcp-close", "Close", "go", |_, w, cx| close(w, cx), cx));
                let t = st(&r.result, "text");
                let sub = if t.is_empty() { "Nothing was changed on the server.".to_string() } else { t.trim_start_matches("Cancelled.").trim_start().to_string() };
                Self::message("Cancelled.".into(), Some(sub), None).into_any_element()
            }
            Screen::Failed { text, again } => {
                if *again { foot.push(self.btn("pcp-again", "Try again", "", |this, _, cx| { let a = this.m.again(); this.post(a, cx); cx.notify(); }, cx)); }
                foot.push(self.btn("pcp-close", "Close", "go", |_, w, cx| close(w, cx), cx));
                div().py(T::S_2).child(w::alert("pcp-alert", text.clone())).into_any_element()
            }
        };
        let _ = window;
        let foot = w::modal_foot().children(foot).into_any_element();
        div().id("pcp").track_focus(&self.focus).w_full()
            .on_key_down(cx.listener(|_, e: &KeyDownEvent, window, cx| if e.keystroke.key == "escape" { cx.stop_propagation(); close(window, cx); }))
            .child(w::dialog("pcp-body", head, div().flex().flex_col().px(T::S_4).pb(T::S_2).child(body), Some(foot)))
    }
}

#[cfg(test)]
mod tests {
    // (Not super::*: gpui's own `test` would come with it.)
    use super::{end_toast, files, progress, progress_sub, size, st, where_text, Ask, Pull, Screen};
    use crundi_widgets as w;
    use serde_json::{json, Value};

    fn look_answer() -> Value {
        serde_json::from_str(r#"{ "ok": true, "preview": { "pc": "Studio PC", "destination": { "kind": "branch", "branch": "pc/abc" },
            "commits": { "count": 2, "bytes": 2048 },
            "rows": [
                { "path": "src/a.js", "size": 1200, "status": "modified", "ticked": true },
                { "path": "node_modules/", "dir": true, "files": 2140, "size": 80000000, "cache": true, "ticked": false },
                { "path": "big.bin", "size": 20000000, "large": true, "status": "added", "ticked": true },
                { "path": "old.txt", "size": 0, "status": "removed", "ticked": true } ],
            "more": { "files": 214, "bytes": 4096 } } }"#).unwrap()
    }

    #[test]
    fn words_as_the_web() {
        assert_eq!(size(512.), "512 B");
        assert_eq!(size(12.4 * 1024. * 1024.), "12.4 MB");
        assert_eq!(size(80. * 1024. * 1024.), "80.0 MB");
        assert_eq!(size(150. * 1024.), "150 KB");
        assert_eq!(files(1), "1 file");
        assert_eq!(files(2140), "2,140 files");
        assert_eq!(where_text(&json!({ "kind": "branch", "branch": "pc/x" })), "To branch pc/x on this server.");
        assert_eq!(where_text(&json!({ "kind": "folder", "rel": "../demo-pc" })), "To ../demo-pc beside the project (it has no git).");
    }

    #[test]
    fn asks_first_then_looks_then_brings_back() {
        let (mut p, a) = Pull::open("c1", "");
        assert_eq!(a, Ask::Status);
        assert_eq!(a.body("c1").unwrap(), json!({ "action": "chat-pull-status", "chat": "c1" }));
        assert_eq!(p.screen, Screen::Asking);
        // An earlier run that ended: remembered, then the look.
        assert_eq!(p.status(Some(json!({ "ok": true, "pull": { "id": "p0", "state": "done" } }))), Ask::Preview);
        assert_eq!(p.before, "p0");
        assert_eq!(p.preview(Some(look_answer())), Ask::None);
        assert_eq!(p.title(), "Bring changes back from Studio PC");
        let Screen::Look(l) = &p.screen else { panic!("look") };
        assert_eq!(l.rows.len(), 4);
        assert_eq!(l.bring_words(), "2 commits, 217 files, 19.1 MB");
        assert_eq!(l.stay_words().as_deref(), Some("2,140 files, 76.3 MB"));
        assert_eq!(l.choice(), (vec![], vec![]));
        // Untick a.js, tick the cache: a.js stays, node_modules/ comes.
        p.tick(0, false);
        p.tick(1, true);
        let Ask::Start(req) = p.start(false) else { panic!("start") };
        assert_eq!(req, json!({ "action": "chat-pull-start", "leave": ["src/a.js"], "take": ["node_modules/"] }));
        let Screen::Going(r) = &p.screen else { panic!("going") };
        assert_eq!(progress(r).0, "Starting…");
        let (next, mine) = p.started(Some(json!({ "ok": true, "pull": { "id": "p1", "state": "running", "receivedBytes": 13002342, "totalBytes": 83886080, "files": 12, "canCancel": true } })));
        assert_eq!((next, mine.as_deref()), (Ask::None, Some("p1")));
        let Screen::Going(r) = &p.screen else { panic!("going") };
        assert_eq!(progress(r), ("12.4 MB of 80.0 MB".to_string(), Some(15)));
        assert_eq!(progress_sub(r, "Studio PC"), "12 files · It carries on if you close this.");
        // Put in place: no Cancel, then done.
        assert!(p.event(&json!({ "id": "p1", "state": "applying", "receivedBytes": 83886080, "totalBytes": 83886080 })));
        let Screen::Going(r) = &p.screen else { panic!("applying") };
        assert_eq!(progress(r), ("It has all arrived. Putting it in place…".to_string(), Some(100)));
        assert!(p.event(&json!({ "id": "p1", "state": "done", "result": { "text": "Back on branch pc/abc.", "destination": { "kind": "branch", "path": "/w/demo", "project": "demo" } } })));
        assert!(matches!(&p.screen, Screen::Done(r) if st(&r.result, "text") == "Back on branch pc/abc."));
        // A late "running" for the same pull does not bring the bar back.
        assert!(!p.event(&json!({ "id": "p1", "state": "running" })));
        assert!(matches!(p.screen, Screen::Done(_)));
    }

    #[test]
    fn one_under_way_shows_at_once() {
        let (mut p, _) = Pull::open("c1", "Studio PC");
        assert_eq!(p.status(Some(json!({ "ok": true, "pull": { "id": "p1", "state": "running", "receivedBytes": 4096, "files": -1, "pc": "Studio PC" } }))), Ask::None);
        let Screen::Going(r) = &p.screen else { panic!("going") };
        assert_eq!(progress(r), ("4.0 KB received".to_string(), None));
        assert_eq!(progress_sub(r, "Studio PC"), "The PC app on Studio PC does not say how much is coming. · It carries on if you close this.");
        assert_eq!(p.quiet(), Ask::Status);
    }

    #[test]
    fn older_pc_app_and_nothing() {
        let (mut p, _) = Pull::open("c1", "");
        p.status(Some(json!({ "ok": true, "pull": null })));
        p.preview(Some(json!({ "ok": true, "preview": { "supported": false, "destination": { "kind": "branch", "branch": "pc/x" } } })));
        assert_eq!(p.screen, Screen::Older { why: "The PC app needs an update to show what would come back.".into(), dest: json!({ "kind": "branch", "branch": "pc/x" }) });
        assert_eq!(p.start(false), Ask::None);
        assert_eq!(p.start(true), Ask::Start(json!({ "action": "chat-pull-start", "all": true })));
        let (mut q, _) = Pull::open("c1", "");
        q.status(None);
        q.preview(Some(json!({ "ok": true, "preview": { "nothing": true } })));
        assert_eq!(q.screen, Screen::Nothing);
        let (mut e, _) = Pull::open("c1", "");
        e.status(None);
        e.preview(Some(json!({ "ok": false, "error": "The PC is offline." })));
        assert_eq!(e.screen, Screen::Failed { text: "The PC is offline.".into(), again: true });
        assert_eq!(e.again(), Ask::Preview);
        assert_eq!(e.screen, Screen::Asking);
    }

    #[test]
    fn a_start_whose_answer_was_lost_is_asked_about_never_sent_again() {
        let (mut p, _) = Pull::open("c1", "");
        p.status(Some(json!({ "ok": true, "pull": { "id": "p0", "state": "done" } })));
        p.preview(Some(look_answer()));
        assert!(matches!(p.start(false), Ask::Start(_)));
        // No answer: ask how it went.
        assert_eq!(p.started(None), (Ask::Status, None));
        assert!(p.start_dropped);
        // The server knows only the earlier run: it never got the request.
        assert_eq!(p.status(Some(json!({ "ok": true, "pull": { "id": "p0", "state": "done" } }))), Ask::None);
        assert_eq!(p.screen, Screen::Failed { text: "The server did not get the request. Nothing was brought back.".into(), again: true });
        // Again, and this time it did start: shown as it goes.
        p.again(); p.preview(Some(look_answer())); p.start(false);
        assert_eq!(p.started(None), (Ask::Status, None));
        assert_eq!(p.status(Some(json!({ "ok": true, "pull": { "id": "p2", "state": "running", "totalBytes": 100, "receivedBytes": 50 } }))), Ask::None);
        assert!(matches!(&p.screen, Screen::Going(r) if r.id == "p2"));
    }

    #[test]
    fn cancel_and_server_restarts() {
        let (mut p, _) = Pull::open("c1", "Studio PC");
        p.status(Some(json!({ "ok": true, "pull": { "id": "p1", "state": "running", "canCancel": true } })));
        assert_eq!(p.cancel(), Ask::Cancel);
        assert!(p.cancelling);
        assert_eq!(p.cancel(), Ask::None);
        assert_eq!(p.cancelled(Some(json!({ "ok": true, "pull": { "id": "p1", "state": "cancelled", "result": { "text": "Cancelled. Nothing was changed on the server." } } }))), Ask::None);
        assert!(matches!(p.screen, Screen::Cancelled(_)));
        // The server restarted: it knows no pull while one shows going.
        let (mut q, _) = Pull::open("c1", "Studio PC");
        q.status(Some(json!({ "ok": true, "pull": { "id": "p1", "state": "applying" } })));
        assert_eq!(q.quiet(), Ask::Status);
        q.status(Some(json!({ "ok": true, "pull": null })));
        assert_eq!(q.screen, Screen::Failed { text: "The server restarted while the work was being put in place. It is still on Studio PC: bring it back again to be sure all of it is here.".into(), again: true });
        // No answer to the watch: nothing changes (it asks again later).
        let (mut r, _) = Pull::open("c1", "");
        r.status(Some(json!({ "ok": true, "pull": { "id": "p1", "state": "running" } })));
        assert_eq!(r.status(None), Ask::None);
        assert!(r.going());
        // The chat is gone from the server.
        r.status(Some(json!({ "ok": false, "error": "" })));
        assert_eq!(r.screen, Screen::Failed { text: "This chat is no longer running on a PC.".into(), again: false });
        // A failed pull says the module's words.
        let (mut f, _) = Pull::open("c1", "");
        f.status(Some(json!({ "ok": true, "pull": { "id": "p1", "state": "running" } })));
        f.event(&json!({ "id": "p1", "state": "failed", "result": { "error": "The PC went offline." } }));
        assert_eq!(f.screen, Screen::Failed { text: "The PC went offline.".into(), again: true });
    }

    #[test]
    fn ended_while_closed_says_it() {
        assert_eq!(end_toast(&json!({ "state": "done", "result": { "text": "Back on branch pc/x.", "leftText": "2 files stayed." } })), Some(("Back on branch pc/x. 2 files stayed.".into(), w::Toast::Success)));
        assert_eq!(end_toast(&json!({ "state": "failed", "result": {} })), Some(("Could not bring the changes back".into(), w::Toast::Error)));
        assert_eq!(end_toast(&json!({ "state": "cancelled" })), None);
    }
}
