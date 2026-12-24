//! Ports the Workers tab's pure parts (app/vendor/crundi-workers.js, CrundiWorkers._: size, ago, dotOf, what,
//! stateWord, rowModel, copyName, copyKind, workWord, useWord, copySub, groups, totals, freeEstimate, cacheEstimate,
//! removeCheck, REFUSED, refusal, resultWords, storageState; from the tab itself awayOptions, the Free space choices
//! and words, the measured line, the shown disk and cleanCard's rows, names and head) with what Android's
//! WorkersModel.kt adds (workWarn, ownName, freeWords, measuredParts, cleanRows, cleanHead, cleanCount), held by
//! scripts/fixtures/workers-storage-ui.json, the example data the web (scripts/test-workers-ui.mjs) and Android
//! (WorkersModelTest) pass. docs/design-system.md, Patterns, Workers, says how they are shown.
//!
//! Everything reads the server's JSON as it comes (the list's workers, a PC's storage status, its report's copies
//! and own files, a cleanup's results), a field left out by an older server or PC app read as the web reads it.
//! Where the web and Android differ the web's words and rules hold. `now` is an argument; nothing reads the clock.
//!
//! Left to the caller (the web's tab does it, nothing here does):
//! - every report that comes is given to one [`CopyNames`], kept as long as the tab, and a cleanup's rows are named by
//!   it: the server takes a removed copy out of its report at once;
//! - the disk ([`storage_disk`]) is shown only when its `total` is not 0;
//! - a result has up to 10 `errors` ([`result_words`]): the first 5 are shown.

use chrono::{DateTime, Datelike, Local, TimeZone};
use serde_json::Value;
use std::collections::HashMap;

use crate::pace::round_half_up;

/// A day in ms (Free space's ages).
pub const DAY: i64 = 86_400_000;

static NULL: Value = Value::Null;

fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

fn num(v: &Value, k: &str) -> f64 {
    v.get(k).and_then(Value::as_f64).filter(|f| f.is_finite()).unwrap_or(0.0)
}

fn bytes(v: &Value, k: &str) -> i64 {
    round_half_up(num(v, k))
}

fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) | Some(Value::Bool(false)) => false,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|f| f != 0.0 && !f.is_nan()),
        Some(Value::String(t)) => !t.is_empty(),
        _ => true,
    }
}

fn is(v: &Value, k: &str) -> bool {
    truthy(v.get(k))
}

fn ms(v: Option<&Value>) -> i64 {
    v.and_then(crate::pace::to_ms).unwrap_or(0)
}

fn list<'a>(v: &'a Value, k: &str) -> &'a [Value] {
    v.get(k).and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[])
}

fn plural(n: i64, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

fn cap(t: &str) -> String {
    let mut c = t.chars();
    c.next().map(|f| f.to_uppercase().chain(c).collect()).unwrap_or_default()
}

fn mb(m: f64) -> f64 {
    m * 1_048_576.0
}

/// Bytes as the screens show them: "412 B", "3.1 KB", "820 MB", "14.2 GB", "476 GB" (one decimal under 100, none from 100).
pub fn size(b: f64) -> String {
    const UNITS: [&str; 4] = ["KB", "MB", "GB", "TB"];
    let b = if b.is_finite() { b } else { 0.0 };
    if b < 1024.0 {
        return format!("{} B", round_half_up(b).max(0));
    }
    let (mut v, mut i) = (b / 1024.0, 0);
    while v >= 1024.0 && i < UNITS.len() - 1 {
        v /= 1024.0;
        i += 1;
    }
    let t = if v < 100.0 {
        let k = round_half_up(v * 10.0);
        if k % 10 == 0 { (k / 10).to_string() } else { format!("{}.{}", k / 10, k % 10) }
    } else {
        round_half_up(v).to_string()
    };
    format!("{t} {}", UNITS[i])
}

/// "just now", "4 min ago", "3 h ago", "2 d ago" for `at` (ms since 1970) at `now`; "" for never (0).
pub fn ago(at: i64, now: i64) -> String {
    if at == 0 {
        return String::new();
    }
    let d = (now - at).max(0);
    if d < 60_000 {
        "just now".into()
    } else if d < 3_600_000 {
        format!("{} min ago", d / 60_000)
    } else if d < DAY {
        format!("{} h ago", d / 3_600_000)
    } else {
        format!("{} d ago", d / DAY)
    }
}

/// A PC's dot (a tone's name, never a colour).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dot {
    Ok,
    Idle,
    Warn,
    Bad,
}

impl Dot {
    /// The web's name: "ok", "idle", "warn", "bad".
    pub fn key(self) -> &'static str {
        match self {
            Dot::Ok => "ok",
            Dot::Idle => "idle",
            Dot::Warn => "warn",
            Dot::Bad => "bad",
        }
    }
}

/// Its dot: bad revoked, idle offline, warn paused, else ok.
pub fn dot_of(w: &Value) -> Dot {
    if is(w, "revoked") {
        Dot::Bad
    } else if !is(w, "online") {
        Dot::Idle
    } else if is(w, "paused") {
        Dot::Warn
    } else {
        Dot::Ok
    }
}

/// The system's name: "Windows", "macOS", "Linux", else as the PC says it.
pub fn os_word(os: &str) -> &str {
    match os {
        "windows" => "Windows",
        "macos" => "macOS",
        "linux" => "Linux",
        _ => os,
    }
}

/// What a PC is, in one line: "Windows x86_64 · 16 threads · 14 GB RAM · NVIDIA GeForce RTX 2060".
pub fn what(w: &Value) -> String {
    let i = w.get("info").unwrap_or(&NULL);
    let mut bits = Vec::new();
    let (os, arch) = (s(i, "os"), s(i, "arch"));
    if !os.is_empty() {
        bits.push(if arch.is_empty() { os_word(os).to_string() } else { format!("{} {arch}", os_word(os)) });
    }
    let threads = i.get("cpu").map_or(0.0, |c| num(c, "threads"));
    if threads != 0.0 {
        bits.push(format!("{threads} threads"));
    }
    let ram = num(i, "ramMb");
    if ram != 0.0 {
        bits.push(format!("{} RAM", size(mb(ram))));
    }
    bits.extend(list(i, "gpus").iter().map(|g| s(g, "name")).filter(|n| !n.is_empty()).map(String::from));
    bits.join(" · ")
}

/// Its state in words (the dot never stands alone): "Revoked", "Offline, last seen 3 d ago", "Never connected",
/// "Paused on the PC", "Paused", "Running a job", "Online".
pub fn state_word(w: &Value, now: i64) -> String {
    if is(w, "revoked") {
        "Revoked".into()
    } else if !is(w, "online") {
        if is(w, "lastSeenAt") { format!("Offline, last seen {}", ago(ms(w.get("lastSeenAt")), now)) } else { "Never connected".into() }
    } else if is(w, "paused") {
        if s(w, "pausedBy") == "pc" { "Paused on the PC".into() } else { "Paused".into() }
    } else if is(w, "busy") {
        "Running a job".into()
    } else {
        "Online".into()
    }
}

/// A PC's row in the list.
#[derive(Clone, Debug, PartialEq)]
pub struct Row {
    pub id: String,
    pub dot: Dot,
    pub name: String,
    /// Its state and what it is: "Online · Windows x86_64 · 16 threads · …".
    pub sub: String,
    /// At the right: its free disk ("120 GB free") and what Crundi keeps there ("Crundi 12.9 GB"), each "" when not known.
    pub rt: [String; 2],
}

/// The row of worker `w` from the list answer, with its storage status (None: not had yet).
pub fn row_model(w: &Value, storage: Option<&Value>, now: i64) -> Row {
    let info = w.get("info").unwrap_or(&NULL);
    let rep = storage.and_then(|st| st.get("report")).filter(|r| truthy(Some(*r)));
    let free = match rep.and_then(|r| r.get("disk")) {
        Some(d) if is(d, "total") => Some(num(d, "free")),
        _ => info.get("disk").and_then(|d| d.get("freeMb")).filter(|m| !m.is_null()).map(|m| mb(m.as_f64().unwrap_or(0.0))),
    };
    let total = rep.and_then(|r| r.get("total")).filter(|t| !t.is_null());
    let sub = [state_word(w, now), what(w)].into_iter().filter(|b| !b.is_empty()).collect::<Vec<_>>().join(" · ");
    Row {
        id: s(w, "id").into(),
        dot: dot_of(w),
        name: s(w, "name").into(),
        sub,
        rt: [free.map(|f| format!("{} free", size(f))).unwrap_or_default(), total.map(|t| format!("Crundi {}", size(t.as_f64().unwrap_or(0.0)))).unwrap_or_default()],
    }
}

// ─── Storage ───

fn factory_alive(c: &Value) -> bool {
    c.get("factory").is_some_and(|f| is(f, "alive"))
}

/// A chat the server has a record of (only an explicit `known: false` says not).
fn known(c: &Value) -> bool {
    c.get("known") != Some(&Value::Bool(false))
}

/// A copy's name: "Shared clone", "Jobs’ copy", a chat's title or "Chat a4d5e6f7".
pub fn copy_name(c: &Value) -> String {
    match s(c, "kind") {
        "clone" => "Shared clone".into(),
        "jobs" => "Jobs\u{2019} copy".into(),
        _ if !s(c, "title").is_empty() => s(c, "title").into(),
        _ => format!("Chat {}", s(c, "chat").chars().take(8).collect::<String>()),
    }
}

/// What kind of copy: "Git clone, jobs run in it", "Copy for jobs", "Chat copy", "Chat worktree".
pub fn copy_kind(c: &Value) -> &'static str {
    match s(c, "kind") {
        "clone" => "Git clone, jobs run in it",
        "jobs" => "Copy for jobs",
        _ if s(c, "source") == "copy" => "Chat copy",
        _ => "Chat worktree",
    }
}

/// Its work in words: "Work not brought back", "May hold work", "No work left here".
pub fn work_word(c: &Value) -> &'static str {
    match s(c, "work") {
        "yes" => "Work not brought back",
        "unknown" => "May hold work",
        _ => "No work left here",
    }
}

/// The work word is said in the warn tone.
pub fn work_warn(c: &Value) -> bool {
    matches!(s(c, "work"), "yes" | "unknown")
}

/// Why it is in use, in words, or "".
pub fn use_word(c: &Value) -> String {
    let kind = s(c, "kind");
    if factory_alive(c) {
        let f = &c["factory"];
        format!("Held by factory run {}", if s(f, "name").is_empty() { s(f, "run") } else { s(f, "name") })
    } else if !is(c, "inUse") {
        String::new()
    } else if kind == "chat" && s(c, "state") == "running" {
        "Its chat is running".into()
    } else if kind != "chat" {
        "A job is using it".into()
    } else {
        "In use".into()
    }
}

/// The second line of a copy's row (after its work word): "Chat worktree · chat over · used 12 d ago".
pub fn copy_sub(c: &Value, now: i64) -> String {
    let chat = s(c, "kind") == "chat";
    let mut bits = vec![copy_kind(c).to_string()];
    if chat && !known(c) {
        bits.push("not on the server\u{2019}s record".into());
    } else if chat && s(c, "state") == "over" {
        bits.push("chat over".into());
    } else if chat && s(c, "state") == "parked" {
        bits.push("chat parked".into());
    }
    let used = ms(c.get("usedAt"));
    if used != 0 {
        bits.push(format!("used {}", ago(used, now)));
    }
    let u = use_word(c);
    if !u.is_empty() {
        bits.push(u);
    }
    if s(c, "kind") == "clone" && is(c, "chats") {
        bits.push(format!("{} made from it", plural(round_half_up(num(c, "chats")), "chat folder", "chat folders")));
    }
    if is(c, "partial") {
        bits.push("not fully measured".into());
    }
    bits.join(" · ")
}

/// One project's copies.
#[derive(Clone, Debug, PartialEq)]
pub struct Group<'a> {
    pub project: String,
    pub bytes: i64,
    pub copies: Vec<&'a Value>,
}

/// A report's copies by project, the biggest project first; in each the clone, the jobs' copy, then chats, newest first.
pub fn groups(report: &Value) -> Vec<Group<'_>> {
    let mut out: Vec<Group> = Vec::new();
    for c in list(report, "copies") {
        let p = s(c, "project");
        let i = out.iter().position(|g| g.project == p).unwrap_or_else(|| {
            out.push(Group { project: p.into(), bytes: 0, copies: Vec::new() });
            out.len() - 1
        });
        out[i].copies.push(c);
        out[i].bytes += bytes(c, "bytes");
    }
    let rank = |c: &Value| match s(c, "kind") {
        "clone" => 0,
        "jobs" => 1,
        "chat" => 2,
        _ => 3,
    };
    for g in &mut out {
        g.copies.sort_by(|a, b| rank(*a).cmp(&rank(*b)).then(ms(b.get("usedAt")).cmp(&ms(a.get("usedAt")))).then(s(a, "id").cmp(s(b, "id"))));
    }
    out.sort_by(|a, b| b.bytes.cmp(&a.bytes).then(a.project.cmp(&b.project)));
    out
}

/// A report's totals: the copies' bytes, their caches', the worker's own files', and how many copies.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Totals {
    pub copies: i64,
    pub caches: i64,
    pub own: i64,
    pub n: usize,
}

/// The totals of a report (null: none).
pub fn totals(report: &Value) -> Totals {
    let cs = list(report, "copies");
    Totals {
        copies: cs.iter().map(|c| bytes(c, "bytes")).sum(),
        caches: cs.iter().map(|c| bytes(c, "cacheBytes")).sum(),
        own: list(report, "temp").iter().map(|x| bytes(x, "bytes")).sum(),
        n: cs.len(),
    }
}

/// What an act would free: `bytes` from `n` copies (`ids`); `kept` stay (finished but holding work or in use),
/// `skipped` are passed by (in use).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Estimate {
    pub bytes: i64,
    pub n: usize,
    pub kept: usize,
    pub skipped: usize,
    pub ids: Vec<String>,
}

/// Free space: the chats' copies that are over, not in use and hold no work, not used for `days` days (0: any age).
/// The server decides; this is what it would free.
pub fn free_estimate(report: &Value, days: i64, now: i64) -> Estimate {
    let mut e = Estimate::default();
    for c in list(report, "copies") {
        if s(c, "kind") != "chat" || !known(c) || s(c, "state") != "over" {
            continue;
        }
        let used = ms(c.get("usedAt"));
        if days > 0 && used != 0 && now - used < days * DAY {
            continue;
        }
        if is(c, "inUse") || factory_alive(c) || s(c, "work") != "no" {
            e.kept += 1;
            continue;
        }
        e.bytes += bytes(c, "bytes");
        e.n += 1;
        e.ids.push(s(c, "id").into());
    }
    e
}

/// Clearing caches: of the copies named (all of them when `ids` is None), those with a cache; those in use passed by.
pub fn cache_estimate(report: &Value, ids: Option<&[&str]>) -> Estimate {
    let mut e = Estimate::default();
    for c in list(report, "copies") {
        if ids.is_some_and(|l| !l.contains(&s(c, "id"))) || num(c, "cacheBytes") <= 0.0 {
            continue;
        }
        if is(c, "inUse") {
            e.skipped += 1;
            continue;
        }
        e.bytes += bytes(c, "cacheBytes");
        e.n += 1;
        e.ids.push(s(c, "id").into());
    }
    e
}

/// How a copy can be removed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum How {
    Safe,
    /// By its folder's name.
    Confirm,
    Blocked,
}

impl How {
    /// The web's name: "safe", "confirm", "blocked".
    pub fn key(self) -> &'static str {
        match self {
            How::Safe => "safe",
            How::Confirm => "confirm",
            How::Blocked => "blocked",
        }
    }
}

/// Whether a copy can be removed, and why not or why by name ("" when safe).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RemoveCheck {
    pub how: How,
    pub why: String,
}

/// Whether copy `c` can be removed, before asking: safe, confirm (work not brought back or maybe not, or a running
/// chat that is ended first) or blocked. `ids`: what else goes in the same cleanup (a clone whose chat folders all
/// go with it is not held by them); None: it alone, its chat folders unknown.
pub fn remove_check(c: &Value, report: &Value, ids: Option<&[&str]>) -> RemoveCheck {
    let it = |how, why: &str| RemoveCheck { how, why: why.into() };
    if factory_alive(c) {
        return it(How::Blocked, "A factory run holds this chat: its folder stays until the run is over.");
    }
    let kind = s(c, "kind");
    let running = kind == "chat" && s(c, "state") == "running";
    if is(c, "inUse") && !running {
        return it(
            How::Blocked,
            if kind == "chat" { "Something is using it now: a pull, a terminal or a job. Wait until it ends, then try again." } else { "A job of this project is running in it. Wait until it ends, then try again." },
        );
    }
    if kind == "clone" {
        let going = |id: &str| ids.is_some_and(|l| l.contains(&id));
        let left = list(report, "copies").iter().filter(|x| s(x, "kind") == "chat" && s(x, "project") == s(c, "project") && s(x, "source") != "copy" && !going(s(x, "id"))).count();
        if left > 0 || (is(c, "chats") && ids.is_none()) {
            return it(How::Blocked, &refusal("has-chats", ""));
        }
    }
    let ends = if running { " Its chat is ended first." } else { "" };
    let or = |why: &str, default: &str| format!("{}{ends}", if why.is_empty() { default } else { why });
    match s(c, "work") {
        "yes" => RemoveCheck { how: How::Confirm, why: or(s(c, "why"), "It holds work that was not brought back to the server.") },
        "unknown" if !known(c) => RemoveCheck { how: How::Confirm, why: or("", "The server has no record of this chat (it keeps the newest 200), so nobody can tell whether its work was brought back.") },
        "unknown" => RemoveCheck { how: How::Confirm, why: or(s(c, "why"), "The PC cannot tell whether its work was brought back.") },
        _ if running => it(How::Confirm, "Its chat is running: it is ended first."),
        _ => it(How::Safe, ""),
    }
}

/// A refusal in plain words, with what to do, by the PC's reason.
pub const REFUSED: [(&str, &str); 6] = [
    ("in-use", "It is in use: a chat, a pull, a terminal or a job has it open. End that first, then try again."),
    ("work", "It holds work that was not brought back to the server. Bring the chat\u{2019}s changes back first, or remove it confirming its folder\u{2019}s name."),
    ("work-unknown", "It may hold work nobody can vouch for. Remove it confirming its folder\u{2019}s name if you do not need it."),
    ("has-chats", "Chat folders made from this clone are still on the PC. Remove those first."),
    ("not-found", "It is no longer on the PC. Measure again to see what is there now."),
    ("busy", "The PC is busy with another scan or cleanup. Try again in a moment."),
];

/// The words for refusal `reason`; one not known: the PC's `error`, else "The PC refused it.".
pub fn refusal(reason: &str, error: &str) -> String {
    match REFUSED.iter().find(|(k, _)| *k == reason) {
        Some((_, t)) => (*t).into(),
        None if !error.is_empty() => error.into(),
        None => "The PC refused it.".into(),
    }
}

/// A result's tone (a name, never a colour): plain (the web's ""), warn or bad.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tone {
    Plain,
    Warn,
    Bad,
}

impl Tone {
    /// The web's name: "", "warn", "bad".
    pub fn key(self) -> &'static str {
        match self {
            Tone::Plain => "",
            Tone::Warn => "warn",
            Tone::Bad => "bad",
        }
    }
}

/// One result of a cleanup in words; `errors` (some of the files that stayed) only when files could not be removed.
#[derive(Clone, Debug, PartialEq)]
pub struct ResultWords {
    pub ok: bool,
    pub tone: Tone,
    pub text: String,
    pub freed: i64,
    pub errors: Option<Vec<String>>,
}

/// One result of a cleanup (`{ id, action, ok, freed, failed, errors, refused, error }`) in words.
pub fn result_words(r: &Value) -> ResultWords {
    let words = |ok, tone, text: String, freed| ResultWords { ok, tone, text, freed, errors: None };
    let caches = s(r, "action") == "caches";
    if is(r, "refused") {
        return words(false, Tone::Warn, refusal(s(r, "refused"), s(r, "error")), 0);
    }
    if is(r, "failed") {
        let text = format!(
            "{}{} could not be removed (held open?). Close what uses them and try again.",
            if caches { "Caches partly cleared: " } else { "Partly removed: " },
            plural(round_half_up(num(r, "failed")), "file", "files")
        );
        let errors = list(r, "errors").iter().map(|e| e.as_str().unwrap_or("").to_string()).collect();
        return ResultWords { errors: Some(errors), ..words(false, Tone::Bad, text, bytes(r, "freed")) };
    }
    if !is(r, "ok") {
        let e = s(r, "error");
        return words(false, Tone::Bad, if e.is_empty() { "It could not be removed." } else { e }.into(), 0);
    }
    words(true, Tone::Plain, if caches { "Caches cleared" } else { "Removed" }.into(), bytes(r, "freed"))
}

/// What a PC's storage section is showing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StorageState {
    NoServer,
    Revoked,
    Loading,
    Error,
    NeedsUpdate,
    Offline,
    Report,
    Empty,
}

impl StorageState {
    /// The web's name: "no-server", "revoked", "loading", "error", "needs-update", "offline", "report", "empty".
    pub fn key(self) -> &'static str {
        match self {
            StorageState::NoServer => "no-server",
            StorageState::Revoked => "revoked",
            StorageState::Loading => "loading",
            StorageState::Error => "error",
            StorageState::NeedsUpdate => "needs-update",
            StorageState::Offline => "offline",
            StorageState::Report => "report",
            StorageState::Empty => "empty",
        }
    }
}

/// The storage section's state for worker `w` with its status (None: not had yet). `caps`: the server's
/// capabilities, None while not known (asked as if supported).
pub fn storage_state(w: &Value, storage: Option<&Value>, caps: Option<&[&str]>) -> StorageState {
    if caps.is_some_and(|c| !c.contains(&"worker-storage")) {
        return StorageState::NoServer;
    }
    if is(w, "revoked") {
        return StorageState::Revoked;
    }
    let Some(st) = storage.filter(|v| truthy(Some(*v))) else { return StorageState::Loading };
    let online = is(w, "online");
    let unsupported = st.get("supported") == Some(&Value::Bool(false));
    let report = is(st, "report");
    if is(st, "error") && !report {
        return if is(st, "offline") || !online {
            StorageState::Offline
        } else if is(st, "needsUpdate") || unsupported {
            StorageState::NeedsUpdate
        } else {
            StorageState::Error
        };
    }
    if !online {
        StorageState::Offline
    } else if unsupported || is(st, "needsUpdate") {
        StorageState::NeedsUpdate
    } else if report {
        StorageState::Report
    } else {
        StorageState::Empty
    }
}

/// A scan is under way.
pub fn scanning(storage: &Value) -> bool {
    storage.get("scan").is_some_and(|x| s(x, "state") == "running")
}

/// The disk to show (`{ free, total }`): a finished cleanup's when it came after the report, else the report's.
pub fn storage_disk(storage: &Value) -> Option<&Value> {
    let c = storage.get("clean").unwrap_or(&NULL);
    if is(c, "disk") && s(c, "state") == "done" && ms(c.get("endedAt")) > ms(storage.get("reportAt")) {
        return c.get("disk");
    }
    storage.get("report").and_then(|r| r.get("disk")).filter(|d| truthy(Some(*d)))
}

/// One of the worker's own files by what it is, with a capital ("Bundles and tars of pulls and uploads"), else its id.
pub fn own_name(x: &Value) -> String {
    cap(if s(x, "what").is_empty() { s(x, "id") } else { s(x, "what") })
}

/// The measured line as its parts, words and figures in turn (the figures, at odd places, are mono):
/// "Measured 4 min ago, in ", "2.1 s", ". Copies ", "12 GB", ", of which caches ", "5.4 GB", "; the worker’s own files ", "932 MB", ".".
pub fn measured_parts(storage: &Value, report: &Value, now: i64) -> Vec<String> {
    let t = totals(report);
    let at = match ms(storage.get("reportAt")) {
        0 => ms(report.get("at")),
        x => x,
    };
    let when = ago(at, now);
    let took = report.get("tookMs").filter(|v| !v.is_null()).map(|v| format!("{} s", round_half_up(v.as_f64().unwrap_or(0.0) / 100.0) as f64 / 10.0));
    vec![
        format!("Measured {}{}", if when.is_empty() { "at an unknown time" } else { when.as_str() }, if took.is_some() { ", in " } else { "" }),
        took.unwrap_or_default(),
        ". Copies ".into(),
        size(t.copies as f64),
        ", of which caches ".into(),
        size(t.caches as f64),
        "; the worker\u{2019}s own files ".into(),
        size(t.own as f64),
        ".".into(),
    ]
}

/// The choices of Free space: days not used (0: any age) and their words.
pub const FREE_DAYS: [(i64, &str); 5] = [(0, "Any age"), (7, "Not used for 7 days"), (14, "Not used for 14 days"), (30, "Not used for 30 days"), (90, "Not used for 90 days")];

/// What Free space would do: "Frees 1.5 GB from 2 copies. 2 other finished chats hold work or are in use, and stay.".
pub fn free_words(e: &Estimate) -> String {
    if e.n == 0 {
        return "Nothing to free with this choice.".into();
    }
    let kept = match e.kept {
        0 => String::new(),
        1 => " 1 other finished chat holds work or is in use, and stays.".into(),
        k => format!(" {k} other finished chats hold work or are in use, and stay."),
    };
    format!("Frees {} from {}.{kept}", size(e.bytes as f64), plural(e.n as i64, "copy", "copies"))
}

const AWAY: [(i64, &str); 8] = [(0, "Any time"), (5, "After 5 min idle"), (10, "After 10 min idle"), (15, "After 15 min idle"), (30, "After 30 min idle"), (60, "After 1 h idle"), (120, "After 2 h idle"), (240, "After 4 h idle")];

/// The choices of Only when I am away (minutes idle, words), with the PC's own `v` when it is none of them.
pub fn away_options(v: i64) -> Vec<(i64, String)> {
    let mut out: Vec<(i64, String)> = AWAY.iter().map(|(m, t)| (*m, (*t).to_string())).collect();
    if v != 0 && !out.iter().any(|(m, _)| *m == v) {
        out.push((v, format!("After {v} min idle")));
    }
    out.sort_by_key(|(m, _)| *m);
    out
}

/// A row of the cleanup card: an asked copy (or cache) or what came besides, with its result once it has one.
#[derive(Clone, Debug, PartialEq)]
pub struct CleanRow<'a> {
    pub id: String,
    pub result: Option<&'a Value>,
}

/// The cleanup card's rows: each asked copy, each asked cache not already there, then the results besides.
pub fn clean_rows(storage: &Value) -> Vec<CleanRow<'_>> {
    let c = storage.get("clean").unwrap_or(&NULL);
    let res = list(c, "results");
    // The web's byId: the last result of that id and action, else the first of that id.
    let find = |id: &str, action: &str| res.iter().rev().find(|r| s(r, "id") == id && s(r, "action") == action).or_else(|| res.iter().find(|r| s(r, "id") == id));
    let asked = c.get("asked").unwrap_or(&NULL);
    let mut rows: Vec<CleanRow> = Vec::new();
    for id in list(asked, "copies").iter().filter_map(Value::as_str) {
        rows.push(CleanRow { id: id.into(), result: find(id, "delete") });
    }
    for id in list(asked.get("caches").unwrap_or(&NULL), "copies").iter().filter_map(Value::as_str) {
        if !rows.iter().any(|r| r.id == id) {
            rows.push(CleanRow { id: id.into(), result: find(id, "caches") });
        }
    }
    for r in res {
        if !rows.iter().any(|x| x.id == s(r, "id")) {
            rows.push(CleanRow { id: s(r, "id").into(), result: Some(r) });
        }
    }
    rows
}

/// A copy's name with its folder: "Shared clone (crundi)".
fn copy_and_folder(c: &Value) -> String {
    format!("{} ({})", copy_name(c), if s(c, "folder").is_empty() { s(c, "id") } else { s(c, "folder") })
}

/// The names of the copies and own files of every report there has been (the web's `st.names`). A copy that is removed
/// is gone from the next report, and its row in the cleanup keeps its name by this.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct CopyNames(HashMap<String, String>);

impl CopyNames {
    /// A report that came (null: none): what it has goes by its name in it from now on.
    pub fn note(&mut self, report: &Value) {
        for c in list(report, "copies") {
            self.0.insert(s(c, "id").into(), copy_and_folder(c));
        }
        for x in list(report, "temp") {
            self.0.insert(s(x, "id").into(), own_name(x));
        }
    }

    /// A cleanup row's name: its result's title, its name in the report there is now, the one it had in an earlier
    /// report, else what kind of thing it was (never the raw id).
    pub fn row_name(&self, id: &str, result: Option<&Value>, report: &Value) -> String {
        let title = result.map(|r| s(r, "title")).filter(|t| !t.is_empty()).map(String::from);
        title.or_else(|| name_in(id, report)).or_else(|| self.0.get(id).cloned()).unwrap_or_else(|| kind_name(id))
    }
}

/// The name of a copy or an own file in a report.
fn name_in(id: &str, report: &Value) -> Option<String> {
    let find = |k: &str| list(report, k).iter().find(|q| s(q, "id") == id);
    find("copies").map(copy_and_folder).or_else(|| find("temp").map(own_name))
}

/// [`CopyNames::row_name`] with no report but this one. A copy that is removed loses its name with it: a screen uses
/// [`CopyNames`].
pub fn clean_row_name(id: &str, result: Option<&Value>, report: &Value) -> String {
    CopyNames::default().row_name(id, result, report)
}

/// What kind of thing an id was, in words.
fn kind_name(id: &str) -> String {
    if let Some(rest) = id.strip_prefix("temp:") {
        let n = cap(&rest.replace(['-', '_'], " "));
        return if n.is_empty() { "The worker\u{2019}s own files".into() } else { n };
    }
    if id.starts_with("chat:") {
        "A chat\u{2019}s folder".into()
    } else if id.starts_with("clone:") {
        "A project\u{2019}s clone".into()
    } else {
        "A folder".into()
    }
}

/// A cleanup row's line: its result's words, else "Waiting" while it runs, else that no answer came.
pub fn clean_row_sub(row: &CleanRow, running: bool) -> String {
    match row.result {
        Some(r) => result_words(r).text,
        None if running => "Waiting".into(),
        None => "No answer for it: measure again to see whether it went".into(),
    }
}

/// The cleanup card's head: "Cleaning up", "The cleanup stopped: …" or "Cleanup done: freed 1.7 GB, 2 items not removed"; "" with none.
pub fn clean_head(storage: &Value) -> String {
    let c = storage.get("clean").unwrap_or(&NULL);
    if !c.is_object() {
        return String::new();
    }
    match s(c, "state") {
        "running" => "Cleaning up".into(),
        "failed" => format!("The cleanup stopped: {}", if s(c, "error").is_empty() { "it did not finish" } else { s(c, "error") }),
        _ => {
            let bad = clean_rows(storage).iter().filter(|r| r.result.is_some_and(|x| !result_words(x).ok)).count() as i64;
            let not = if bad > 0 { format!(", {} not removed", plural(bad, "item", "items")) } else { String::new() };
            format!("Cleanup done: freed {}{not}", size(num(c, "freed")))
        }
    }
}

/// How far a cleanup is: "1 of 3" (shown while it runs); "" with none.
pub fn clean_count(storage: &Value) -> String {
    let c = storage.get("clean").unwrap_or(&NULL);
    if !c.is_object() {
        return String::new();
    }
    let done = list(c, "results").len();
    format!("{done} of {}", clean_rows(storage).len().max(done))
}

// ─── A PC's page ───

fn local(at: i64) -> Option<DateTime<Local>> {
    Local.timestamp_millis_opt(at).single().filter(|_| at != 0)
}

/// "14:12" here, for `at` (ms since 1970); "" for none.
pub fn clock(at: i64) -> String {
    local(at).map(|d| d.format("%H:%M").to_string()).unwrap_or_default()
}

/// "24 Oct 2026" here, as dates are written everywhere in Crundi.
pub fn day(at: i64) -> String {
    local(at).map(|d| format!("{} {}", d.day(), d.format("%b %Y"))).unwrap_or_default()
}

/// A time of the server's JSON in ms since 1970; 0 for none.
pub fn time_of(v: &Value, k: &str) -> i64 {
    ms(v.get(k))
}

/// How it gets its updates: "updates itself", "updates with the PC app", or "".
fn upd_word(w: &Value) -> &'static str {
    match s(w, "updates") {
        "self" => "updates itself",
        "app" => "updates with the PC app",
        _ => "",
    }
}

/// The line at the head of its page, words and figures in turn (the version is mono):
/// "Online, connected 2 h ago · ", "1.31.0", ", updates with the PC app".
pub fn head_parts(w: &Value, now: i64) -> [String; 3] {
    let since = if is(w, "online") && is(w, "connectedSince") { format!(", connected {}", ago(ms(w.get("connectedSince")), now)) } else { String::new() };
    let state = format!("{}{since}", state_word(w, now));
    let version = s(w, "version").to_string();
    if version.is_empty() {
        return [state, version, String::new()];
    }
    let upd = upd_word(w);
    [format!("{state} · "), version, if upd.is_empty() { String::new() } else { format!(", {upd}") }]
}

/// A figure of a PC: its name and value, whether the value is words (not mono) and whether it has a Copy.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Figure {
    pub name: &'static str,
    pub value: String,
    pub words: bool,
    pub copy: bool,
}

/// Its figures, those that are known, in the page's order.
pub fn figures(w: &Value) -> Vec<Figure> {
    let i = w.get("info").unwrap_or(&NULL);
    let join = |bits: &[String], by: &str| bits.iter().filter(|b| !b.is_empty()).cloned().collect::<Vec<_>>().join(by);
    let either = |k: &str, yes: &str, no: &str| match i.get(k) {
        Some(Value::Bool(true)) => yes.to_string(),
        Some(Value::Bool(false)) => no.to_string(),
        _ => String::new(),
    };
    let had = |v: Option<&Value>, k: &str| v.and_then(|v| v.get(k)).filter(|x| !x.is_null()).is_some();
    let kind = match s(w, "kind") {
        "tray" => "Tray app",
        "headless" => "Headless",
        "electron" | "native" => "Crundi PC client",
        k => k,
    };
    let version = s(w, "version");
    let os = if s(i, "os").is_empty() { String::new() } else { join(&[os_word(s(i, "os")).into(), s(i, "osVersion").into(), s(i, "arch").into()], " ") };
    let cpu = i.get("cpu").map_or(String::new(), |c| {
        let threads = num(c, "threads");
        join(&[s(c, "model").into(), if threads != 0.0 { format!("{threads} threads") } else { String::new() }], ", ")
    });
    let ram = num(i, "ramMb");
    let ram = if ram == 0.0 {
        String::new()
    } else {
        format!("{}{}", size(mb(ram)), if had(Some(i), "ramFreeMb") { format!(", {} free", size(mb(num(i, "ramFreeMb")))) } else { String::new() })
    };
    let gpus: Vec<String> = list(i, "gpus")
        .iter()
        .map(|g| {
            let vram = num(g, "vramMb");
            let name = if s(g, "name").is_empty() { s(g, "vendor") } else { s(g, "name") };
            format!("{name}{}", if vram != 0.0 { format!(" ({})", size(mb(vram))) } else { String::new() })
        })
        .collect();
    let gpus = if gpus.is_empty() && is(w, "info") { "None found".into() } else { gpus.join(", ") };
    let disk = i.get("disk");
    let free = if had(disk, "freeMb") {
        let d = disk.unwrap_or(&NULL);
        let total = num(d, "totalMb");
        format!("{}{}", size(mb(num(d, "freeMb"))), if total != 0.0 { format!(" of {}", size(mb(total))) } else { String::new() })
    } else {
        String::new()
    };
    let load = list(i, "load").iter().map(|x| x.as_f64().map_or("-".into(), |x| format!("{x:.2}"))).collect::<Vec<_>>().join(" ");
    let f = |name, value: String| Figure { name, value, words: matches!(name, "Runs as" | "Power" | "Claude" | "Joined"), copy: matches!(name, "Work folder" | "Host name") };
    vec![
        f("Runs as", format!("{kind}{}", if version.is_empty() { String::new() } else { format!(" {version}") })),
        f("System", os),
        f("CPU", cpu),
        f("Memory", ram),
        f("GPU", gpus),
        f("Free disk", free),
        f("Work folder", s(i, "workDir").into()),
        f("Load", load),
        f("Power", either("onBattery", "On battery", "Plugged in")),
        f("Claude", either("claudeLoggedIn", "Signed in", "Not signed in")),
        f("Host name", s(i, "hostname").into()),
        f("Joined", day(ms(w.get("createdAt")))),
    ]
    .into_iter()
    .filter(|x| !x.value.is_empty())
    .collect()
}

/// The PC has details, and in them no idle time: "Only when I am away" has no effect on it.
pub fn no_idle(w: &Value) -> bool {
    w.get("info").is_some_and(|i| i.is_object() && i.get("idleSec").is_none_or(Value::is_null))
}

/// The tools it found, by name, with their versions.
pub fn tools(w: &Value) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = w.get("info").and_then(|i| i.get("tools")).and_then(Value::as_object).into_iter().flatten().map(|(k, v)| (k.clone(), v.as_str().map_or_else(|| v.to_string(), String::from))).collect();
    out.sort();
    out
}

/// The last 50 lines of the PC's own log with their level ("info", "warn", "error"): "11:48:00  A pull took 41 s".
pub fn log_lines(w: &Value) -> Vec<(String, String)> {
    let all = list(w, "logs");
    let at = |l: &Value| local(ms(l.get("at"))).map(|d| d.format("%H:%M:%S").to_string()).unwrap_or_default();
    all[all.len().saturating_sub(50)..].iter().map(|l| (format!("{}  {}", at(l), s(l, "text")), s(l, "level").to_string())).collect()
}

/// Its history as text: "2026-12-23 11:56:00  settings (owner): Studio".
pub fn history_text(history: &[Value]) -> String {
    let word = |e: &Value, k: &str| e.get(k).filter(|v| truthy(Some(*v))).map(|v| v.as_str().map_or_else(|| v.to_string(), String::from));
    let line = |e: &Value| {
        let at = local(ms(e.get("at"))).map(|d| d.format("%Y-%m-%d %H:%M:%S").to_string()).unwrap_or_default();
        format!("{at}  {}{}{}", s(e, "type"), word(e, "by").map(|b| format!(" ({b})")).unwrap_or_default(), word(e, "to").map(|t| format!(": {t}")).unwrap_or_default())
    };
    history.iter().map(line).collect::<Vec<_>>().join("\n")
}

/// How long it took: "42 s", "6 min 52 s", "1 h 3 min".
pub fn duration(ms: f64) -> String {
    let t = round_half_up(ms / 1000.0).max(0);
    if t < 60 {
        format!("{t} s")
    } else if t < 3600 {
        format!("{} min {} s", t / 60, t % 60)
    } else {
        format!("{} h {} min", t / 3600, t % 3600 / 60)
    }
}

/// A job's row: its dot (`live`: it runs), its command, its state and what it is of, how long it took and how long ago.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Job {
    pub id: String,
    pub dot: Dot,
    pub live: bool,
    pub running: bool,
    pub command: String,
    pub sub: String,
    pub took: String,
    pub ago: String,
}

pub fn job(j: &Value, now: i64) -> Job {
    let (state, running, offline) = (s(j, "state"), is(j, "running"), is(j, "offline"));
    let dot = match state {
        "done" => Dot::Ok,
        "failed" | "lost" | "error" | "refused" => Dot::Bad,
        _ if running => Dot::Warn,
        _ => Dot::Idle,
    };
    let word = if running && offline {
        "PC away".to_string()
    } else if running && !s(j, "phase").is_empty() {
        s(j, "phase").into()
    } else if state == "failed" && !running {
        format!("failed (exit {})", j.get("exitCode").unwrap_or(&NULL))
    } else {
        state.into()
    };
    let commit: String = s(j, "commit").chars().take(7).collect();
    let from = match (s(j, "branch"), commit.as_str()) {
        ("", _) => s(j, "source").to_string(),
        (b, "") => b.into(),
        (b, c) => format!("{b} {c}"),
    };
    let back = j.get("artifacts").filter(|a| a.is_object()).map(|a| format!("{} back ({})", plural(bytes(a, "count"), "file", "files"), size(num(a, "bytes")))).unwrap_or_default();
    Job {
        id: s(j, "job").into(),
        dot,
        live: running && !offline,
        running,
        command: s(j, "command").into(),
        sub: [word, s(j, "project").into(), from, back].into_iter().filter(|b| !b.is_empty()).collect::<Vec<_>>().join(" · "),
        took: j.get("durationMs").and_then(Value::as_f64).map(duration).unwrap_or_default(),
        ago: ago(ms(j.get("createdAt")), now),
    }
}

// ─── What is asked before anything goes ───

/// A question about folders or files that go: its title and words, and each with its size.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Goes {
    pub title: String,
    pub words: String,
    pub files: Vec<(String, String)>,
    /// The copies meant (caches of the ones named).
    pub ids: Vec<String>,
}

fn folder(c: &Value) -> String {
    if s(c, "folder").is_empty() { s(c, "id") } else { s(c, "folder") }.into()
}

/// Clear the caches of the copies named on `pc`, or of every copy (None): None when there is nothing to clear.
pub fn ask_caches(report: &Value, ids: Option<&[&str]>, pc: &str) -> Option<Goes> {
    let e = cache_estimate(report, ids);
    let copies: Vec<&Value> = list(report, "copies").iter().filter(|c| e.ids.iter().any(|i| i == s(c, "id"))).collect();
    if copies.is_empty() {
        return None;
    }
    let passed = match e.skipped {
        0 => String::new(),
        1 => " 1 copy in use is passed by.".into(),
        n => format!(" {n} copies in use are passed by."),
    };
    Some(Goes {
        title: match ids {
            None => format!("Clear every cache on {pc}?"),
            Some(_) => format!("Clear the caches of {}?", plural(copies.len() as i64, "copy", "copies")),
        },
        words: format!("Build output and installed packages (node_modules, target, .venv and the like) are deleted; the next build makes them again. Frees {}.{passed}", size(e.bytes as f64)),
        files: copies.iter().map(|c| (folder(c), size(num(c, "cacheBytes")))).collect(),
        ids: e.ids,
    })
}

/// Remove the worker's own files on `pc`.
pub fn ask_own(report: &Value, pc: &str) -> Goes {
    Goes {
        title: format!("Remove the worker\u{2019}s own files on {pc}?"),
        words: format!("Pieces of pulls and uploads, output of chats that have ended, records of chats whose folder is gone and logs of jobs that ended. What was written in the last 10 minutes stays. Frees up to {}.", size(totals(report).own as f64)),
        files: list(report, "temp").iter().map(|x| (own_name(x), size(num(x, "bytes")))).collect(),
        ids: vec![],
    }
}

/// A copy that may hold work: it goes only when it is meant by its name.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Risky {
    pub id: String,
    pub folder: String,
    pub why: String,
}

/// What removing copies asks.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Removal {
    pub title: String,
    pub words: String,
    /// These go when it is answered yes.
    pub safe: Vec<String>,
    /// One: its folder's name is typed. Several: each is ticked by name.
    pub risky: Vec<Risky>,
}

impl Removal {
    /// None of them can go now: `title` and `words` say why, and there is nothing to answer.
    pub fn stopped(&self) -> bool {
        self.safe.is_empty() && self.risky.is_empty()
    }

    /// What is typed over the field of the one that holds work.
    pub fn typed_label(&self) -> String {
        self.risky.first().map(|r| format!("{} To remove it with that, type its folder\u{2019}s name: {}", r.why, r.folder)).unwrap_or_default()
    }

    /// The copies to send and those of them confirmed, by what was typed (`name`) or ticked; Err: why nothing is sent.
    /// Nothing goes on a guess: a name that is not the folder's whole name confirms nothing.
    pub fn answer(&self, name: &str, ticked: &[bool]) -> Result<(Vec<String>, Vec<String>), &'static str> {
        let one = self.risky.len() == 1;
        if one && !name.trim().is_empty() && name.trim() != self.risky[0].folder {
            return Err("Type the folder\u{2019}s name as it is shown");
        }
        let meant = |i: usize, r: &Risky| if one { name.trim() == r.folder } else { ticked.get(i) == Some(&true) };
        let confirm: Vec<String> = self.risky.iter().enumerate().filter(|(i, r)| meant(*i, r)).map(|(_, r)| r.id.clone()).collect();
        let copies: Vec<String> = self.safe.iter().chain(&confirm).cloned().collect();
        if copies.is_empty() {
            return Err(if one { "Type the folder\u{2019}s name to remove it." } else { "Tick the folders to remove with what they hold." });
        }
        Ok((copies, confirm))
    }
}

/// What removing the copies `ids` from `pc` asks. Those not in the report are left out.
pub fn ask_remove(report: &Value, ids: &[&str], pc: &str) -> Removal {
    let copies: Vec<&Value> = list(report, "copies").iter().filter(|c| ids.contains(&s(c, "id"))).collect();
    let (mut safe, mut risky, mut blocked, mut total) = (Vec::new(), Vec::new(), Vec::new(), 0);
    for c in &copies {
        let k = remove_check(c, report, Some(ids));
        match k.how {
            How::Safe => safe.push(s(c, "id").to_string()),
            How::Confirm => risky.push(Risky { id: s(c, "id").into(), folder: folder(c), why: k.why }),
            How::Blocked => {
                blocked.push((*c, k.why));
                continue;
            }
        }
        total += bytes(c, "bytes");
    }
    let n = (safe.len() + risky.len()) as i64;
    if n == 0 {
        let title = match blocked.as_slice() {
            [(c, _)] => format!("{} cannot be removed now", copy_name(c)),
            _ => "These cannot be removed now".into(),
        };
        let many = blocked.len() > 1;
        let words = blocked.iter().map(|(c, why)| if many { format!("{}: {why}", folder(c)) } else { why.clone() }).collect::<Vec<_>>().join(" ");
        return Removal { title, words, ..Default::default() };
    }
    let words = if risky.len() == 1 && copies.len() == 1 {
        format!("Its folder is deleted on the PC, {}.", size(total as f64))
    } else {
        let nothing = match safe.len() {
            0 => String::new(),
            1 => " 1 copy holds nothing the server does not have.".into(),
            k => format!(" {k} copies hold nothing the server does not have."),
        };
        let low = |w: &str| {
            let mut c = w.chars();
            c.next().map(|f| f.to_lowercase().chain(c).collect::<String>()).unwrap_or_default()
        };
        let stay = blocked.iter().map(|(c, why)| format!("{}, {}", folder(c), low(why))).collect::<Vec<_>>().join(" ");
        let stays = match blocked.len() {
            0 => String::new(),
            1 => format!(" 1 copy stays: {stay}"),
            k => format!(" {k} copies stay: {stay}"),
        };
        format!("Their folders are deleted on the PC, up to {}.{nothing}{stays}", size(total as f64))
    };
    let title = if copies.len() == 1 { format!("Remove {}?", copy_name(copies[0])) } else { format!("Remove {} from {pc}?", plural(n, "copy", "copies")) };
    Removal { title, words, safe, risky }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{dir, json, text};
    use serde_json::json;
    use std::collections::BTreeSet;

    fn row_json(r: &Row) -> Value {
        json!({ "id": r.id, "dot": r.dot.key(), "name": r.name, "sub": r.sub, "rt": r.rt })
    }

    fn check_json(k: &RemoveCheck) -> Value {
        json!({ "how": k.how.key(), "why": k.why })
    }

    fn words_json(w: &ResultWords) -> Value {
        let mut o = json!({ "ok": w.ok, "tone": w.tone.key(), "text": w.text, "freed": w.freed });
        if let Some(e) = &w.errors {
            o["errors"] = json!(e);
        }
        o
    }

    /// Every key of the fixture's `expect`, as scripts/test-workers-ui.mjs checks it.
    #[test]
    fn workers_storage_ui_fixture() {
        let f = json("workers-storage-ui.json");
        let (e, now) = (&f["expect"], f["now"].as_i64().unwrap());
        let ws = f["list"]["workers"].as_array().unwrap();
        let caps: Vec<&str> = f["caps"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
        let studio = &f["storage"]["w-studio"];
        let rep = &studio["report"];
        let cs = rep["copies"].as_array().unwrap();
        let storage = |id: &Value| f["storage"].get(id.as_str().unwrap());
        let mut wrong = Vec::new();
        let mut checks = 0;
        let mut seen = BTreeSet::new();
        let mut check = |key: &'static str, what: String, got: Value, want: &Value| {
            checks += 1;
            seen.insert(key);
            if &got != want {
                wrong.push(format!("{key} {what}: got {got}, want {want}"));
            }
        };

        let n = |k: &str| e[k].as_array().map_or(0, Vec::len);
        check("rows", "count".into(), json!(ws.len()), &json!(n("rows")));
        for (w, want) in ws.iter().zip(e["rows"].as_array().unwrap()) {
            check("rows", w["id"].to_string(), row_json(&row_model(w, storage(&w["id"]), now)), want);
        }
        let states = e["storageState"].as_object().unwrap();
        check("storageState", "count".into(), json!(ws.len()), &json!(states.len()));
        for w in ws {
            let id = w["id"].as_str().unwrap();
            check("storageState", id.into(), json!(storage_state(w, storage(&w["id"]), Some(caps.as_slice())).key()), &states[id]);
        }
        check("storageStateOldServer", "w-studio".into(), json!(storage_state(&ws[0], Some(studio), Some(&["workers"][..])).key()), &e["storageStateOldServer"]);
        let gs = groups(rep);
        check("groups", "count".into(), json!(gs.len()), &json!(n("groups")));
        for (g, want) in gs.iter().zip(e["groups"].as_array().unwrap()) {
            let got = json!({ "project": g.project, "bytes": g.bytes, "ids": g.copies.iter().map(|c| &c["id"]).collect::<Vec<_>>() });
            check("groups", g.project.clone(), got, want);
        }
        check("copies", "count".into(), json!(cs.len()), &json!(n("copies")));
        for (c, want) in cs.iter().zip(e["copies"].as_array().unwrap()) {
            let id = c["id"].as_str().unwrap();
            let got = json!({ "id": id, "name": copy_name(c), "sub": copy_sub(c, now), "work": work_word(c), "use": use_word(c), "remove": check_json(&remove_check(c, rep, Some(&[id][..]))) });
            check("copies", id.into(), got, want);
        }
        let all: Vec<&str> = cs.iter().filter_map(|c| c["id"].as_str()).collect();
        check("removeCloneWithItsChats", "clone:crundi".into(), check_json(&remove_check(&cs[0], rep, Some(all.as_slice()))), &e["removeCloneWithItsChats"]);
        for d in [0, 7, 30] {
            let x = free_estimate(rep, d, now);
            check("freeSpace", format!("{d} days"), json!({ "bytes": x.bytes, "n": x.n, "kept": x.kept, "ids": x.ids }), &e["freeSpace"][d.to_string()]);
        }
        let x = cache_estimate(rep, None);
        check("cachesAll", "all".into(), json!({ "bytes": x.bytes, "n": x.n, "skipped": x.skipped, "ids": x.ids }), &e["cachesAll"]);
        let t = totals(rep);
        check("totals", "w-studio".into(), json!({ "copies": t.copies, "caches": t.caches, "own": t.own, "n": t.n }), &e["totals"]);
        let res = f["states"]["studio-cleaned"]["clean"]["results"].as_array().unwrap();
        check("results", "count".into(), json!(res.len()), &json!(n("results")));
        for (r, want) in res.iter().zip(e["results"].as_array().unwrap()) {
            check("results", r["id"].to_string(), json!({ "id": r["id"], "words": words_json(&result_words(r)) }), want);
        }
        let table: serde_json::Map<String, Value> = REFUSED.iter().map(|(k, t)| ((*k).to_string(), json!(t))).collect();
        check("refusals", "the table".into(), Value::Object(table), &e["refusals"]);
        for (k, want) in e["refusals"].as_object().unwrap() {
            check("refusals", k.clone(), json!(refusal(k, "")), want);
        }
        for p in e["sizes"].as_array().unwrap() {
            check("sizes", p[0].to_string(), json!(size(p[0].as_f64().unwrap())), &p[1]);
        }

        let keys: BTreeSet<&str> = e.as_object().unwrap().keys().map(String::as_str).collect();
        assert_eq!(seen, keys, "every key of expect checked");
        assert!(wrong.is_empty(), "{} of {checks} checks wrong:\n{}", wrong.len(), wrong.join("\n"));
    }

    /// The names a cleanup's rows have after some reports, as the web's setStorage and cleanCard give them.
    #[test]
    fn a_removed_copy_keeps_its_name() {
        let f = json("port-repairs.json");
        let cases = f["copyNames"].as_array().unwrap();
        assert_eq!(cases.len(), 5);
        for c in cases {
            let reports = c["reports"].as_array().unwrap();
            let mut names = CopyNames::default();
            reports.iter().for_each(|r| names.note(r));
            let got: Vec<String> = c["ids"].as_array().unwrap().iter().map(|id| names.row_name(id.as_str().unwrap(), None, reports.last().unwrap())).collect();
            assert_eq!(json!(got), c["expect"], "{}", c["name"]);
        }
        // Its result's own title comes first, as before.
        let mut names = CopyNames::default();
        names.note(&json!({ "copies": [{ "id": "clone:crundi", "kind": "clone", "folder": "crundi" }] }));
        assert_eq!(names.row_name("clone:crundi", Some(&json!({ "title": "Crundi" })), &Value::Null), "Crundi");
        assert_eq!(names.row_name("clone:crundi", Some(&json!({ "ok": true })), &Value::Null), "Shared clone (crundi)");
    }

    /// WorkersModelTest's assertions beyond the fixture's expect, and the web's tab's words.
    #[test]
    fn android_assertions() {
        let f = json("workers-storage-ui.json");
        let now = f["now"].as_i64().unwrap();
        let ws = f["list"]["workers"].as_array().unwrap();
        let caps: Vec<&str> = f["caps"].as_array().unwrap().iter().filter_map(Value::as_str).collect();
        let studio = &f["storage"]["w-studio"];
        let rep = &studio["report"];
        let cs = rep["copies"].as_array().unwrap();
        let (cleaned, running) = (&f["states"]["studio-cleaned"], &f["states"]["studio-cleaning"]);
        let mut wrong = Vec::new();
        let mut checks = 0;
        let mut eq = |what: &str, got: String, want: &str| {
            checks += 1;
            if got != want {
                wrong.push(format!("{what}: got {got:?}, want {want:?}"));
            }
        };

        // theCopyIsTheSameAsTheShared: Android's copy of the fixture (when this checkout has it) is the shared one.
        let copy = "../../android/app/src/test/resources/workers-storage-ui.json";
        if dir().join(copy).exists() {
            eq("Android's copy", (text(copy) == text("workers-storage-ui.json")).to_string(), "true");
        }
        eq("rows", f["expect"]["rows"].as_array().unwrap().len().to_string(), "4");
        eq("caps not known yet: asked as if supported", storage_state(&ws[0], Some(studio), None).key().into(), "report");
        eq("no status yet", storage_state(&ws[0], None, Some(caps.as_slice())).key().into(), "loading");
        let crundi: Vec<&str> = cs.iter().filter(|c| c["project"] == "crundi").filter_map(|c| c["id"].as_str()).collect();
        eq("a clone with the chat folders of its project", remove_check(&cs[0], rep, Some(crundi.as_slice())).how.key().into(), f["expect"]["removeCloneWithItsChats"]["how"].as_str().unwrap());
        eq("a clone alone, its chats not known", remove_check(&cs[0], rep, None).how.key().into(), "blocked");
        eq("free any age", free_words(&free_estimate(rep, 0, now)), "Frees 1.5 GB from 2 copies. 2 other finished chats hold work or are in use, and stay.");
        eq("free 30 days", free_words(&free_estimate(rep, 30, now)), "Nothing to free with this choice.");
        eq("free 7 days", free_words(&free_estimate(rep, 7, now)), "Frees 1.4 GB from 1 copy. 1 other finished chat holds work or is in use, and stays.");
        eq("cleaned head", clean_head(cleaned), "Cleanup done: freed 1.7 GB, 2 items not removed");
        eq("running head", clean_head(running), "Cleaning up");
        eq("running count", clean_count(running), "1 of 3");
        let rows = clean_rows(running);
        eq("running rows", rows.iter().map(|r| r.id.as_str()).collect::<Vec<_>>().join(","), "chat:a1f3c2d4e5b6a7c8,chat:a3c4d5e6f7a8b9c0,clone:crundi");
        eq("the ones not done yet wait", rows.iter().skip(1).all(|r| r.result.is_none()).to_string(), "true");
        eq("a waiting row", clean_row_sub(&rows[1], true), "Waiting");
        eq("a done row's name", clean_row_name(&rows[0].id, rows[0].result, rep), "Fix the login form");
        eq("a waiting row's name", clean_row_name(&rows[2].id, None, rep), "Shared clone (crundi)");
        eq("an own file's name", clean_row_name("temp:pieces", None, rep), "Bundles and tars of pulls and uploads");
        eq("a gone chat's name", clean_row_name("chat:0000", None, &Value::Null), "A chat\u{2019}s folder");
        eq("no clean", clean_head(studio), "");
        eq("the cleaned disk", storage_disk(cleaned).map(|d| d["free"].to_string()).unwrap_or_default(), "130674379980.8");
        eq("the report's disk", storage_disk(studio).map(|d| d["free"].to_string()).unwrap_or_default(), "128849018880");
        for (k, v) in f["expect"]["refusals"].as_object().unwrap() {
            eq(k, refusal(k, ""), v.as_str().unwrap());
        }
        eq("a new reason", refusal("new-reason", "Something else"), "Something else");
        eq("a new reason, no error", refusal("new-reason", ""), "The PC refused it.");
        eq("12.9 GB", size(13_888_183_501.0), "12.9 GB");
        eq("122 GB", size(122.0 * 1024.0 * 1024.0 * 1024.0), "122 GB");
        eq("30 s", ago(now - 30_000, now), "just now");
        eq("4 min", ago(now - 4 * 60_000, now), "4 min ago");
        eq("3 h", ago(now - 3 * 3_600_000, now), "3 h ago");
        eq("2 d", ago(now - 2 * DAY, now), "2 d ago");
        eq("never", ago(0, now), "");
        eq("measuring", scanning(&f["states"]["studio-measuring"]).to_string(), "true");
        eq("partial", f["states"]["studio-partial"]["report"]["partial"].to_string(), "true");
        eq("measured", measured_parts(studio, rep, now).concat(), "Measured 4 min ago, in 2.1 s. Copies 12 GB, of which caches 5.4 GB; the worker\u{2019}s own files 932 MB.");
        eq("away choices", away_options(0).len().to_string(), "8");
        eq("an odd away", away_options(45).iter().find(|(m, _)| *m == 45).map(|(_, t)| t.clone()).unwrap_or_default(), "After 45 min idle");
        eq("own file", own_name(&json!({ "id": "temp:pulls", "what": "bundles and tars of pulls and uploads" })), "Bundles and tars of pulls and uploads");
        // The web's cap(what || id): Android leaves the id as it is ("temp:logs").
        eq("own file by id", own_name(&json!({ "id": "temp:logs" })), "Temp:logs");
        eq("work warn", cs.iter().map(|c| work_warn(c).to_string()).collect::<Vec<_>>().join(","), "false,false,true,true,true,false,false,false");

        assert!(wrong.is_empty(), "{} of {checks} checks wrong:\n{}", wrong.len(), wrong.join("\n"));
    }

    /// A PC's page on the fixture's PCs (the times written here are those of the place it runs in).
    #[test]
    fn a_pcs_page() {
        let f = json("workers-storage-ui.json");
        let now = f["now"].as_i64().unwrap();
        let ws = f["list"]["workers"].as_array().unwrap();
        assert_eq!(head_parts(&ws[0], now), ["Online, connected 2 h ago · ".to_string(), "1.31.0".into(), ", updates with the PC app".into()]);
        assert_eq!(head_parts(&json!({ "online": false }), now), ["Never connected".to_string(), String::new(), String::new()]);
        let of = |w: &Value| figures(w).into_iter().map(|x| format!("{}: {}", x.name, x.value)).collect::<Vec<_>>();
        assert_eq!(
            of(&ws[0]),
            ["Runs as: Crundi PC client 1.31.0", "System: Windows 11 23H2 x86_64", "CPU: Intel Core i7-10750H, 16 threads", "Memory: 14 GB, 6 GB free", "GPU: NVIDIA GeForce RTX 2060 (6 GB), AMD Radeon Graphics (512 MB)", "Free disk: 120 GB of 476 GB", "Work folder: C:\\Users\\farhan\\crundi-work", "Power: Plugged in", "Claude: Signed in", "Host name: farhan-RP-15", "Joined: 24 Oct 2026"]
        );
        let laptop = of(&ws[1]);
        for line in ["Runs as: Tray app 0.6.2", "Memory: 16 GB", "GPU: None found", "Load: 0.40 0.60 0.50", "Power: On battery", "Claude: Not signed in"] {
            assert!(laptop.iter().any(|l| l == line), "{line} in {laptop:?}");
        }
        assert!(of(&json!({ "name": "New" })).is_empty(), "never connected: no figures");
        assert_eq!((no_idle(&ws[0]), no_idle(&ws[1]), no_idle(&json!({}))), (false, true, false));
        assert_eq!(tools(&ws[0]).iter().map(|t| t.0.as_str()).collect::<Vec<_>>(), ["cargo", "claude", "docker", "git", "node"]);
        let lines = log_lines(&ws[0]);
        assert_eq!((lines.len(), lines[1].1.as_str()), (2, "warn"));
        assert!(lines[1].0.ends_with(":00  A pull took 41 s") && lines[1].0.len() == "11:48:00  A pull took 41 s".len(), "{lines:?}");
        assert_eq!(history_text(&[json!({ "type": "paused", "by": "owner" }), json!({ "type": "renamed", "to": "Studio" })]), "  paused (owner)\n  renamed: Studio");
    }

    #[test]
    fn a_jobs_row() {
        for (ms, want) in [(41_600.0, "42 s"), (412_000.0, "6 min 52 s"), (3_780_000.0, "1 h 3 min")] {
            assert_eq!(duration(ms), want);
        }
        let now = 10_000_000;
        let j = job(&json!({ "job": "j1", "command": "cargo build", "state": "failed", "exitCode": 101, "project": "crundi", "branch": "dev", "commit": "0123456789", "durationMs": 1000, "createdAt": now - 3_600_000 }), now);
        assert_eq!((j.dot, j.live, j.sub.as_str(), j.took.as_str(), j.ago.as_str()), (Dot::Bad, false, "failed (exit 101) · crundi · dev 0123456", "1 s", "1 h ago"));
        let run = |extra: Value| {
            let mut v = json!({ "state": "running", "running": true, "source": "copy", "artifacts": { "count": 1, "bytes": 2048 } });
            v.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            job(&v, now)
        };
        assert_eq!((run(json!({ "phase": "building" })).sub.as_str(), run(json!({})).live), ("building · copy · 1 file back (2 KB)", true));
        let away = run(json!({ "offline": true }));
        assert_eq!((away.sub.starts_with("PC away"), away.live, away.running), (true, false, true));
    }

    /// Nothing goes on a guess: what is asked, and what an answer sends.
    #[test]
    fn what_a_removal_asks_and_sends() {
        let f = json("workers-storage-ui.json");
        let rep = &f["storage"]["w-studio"]["report"];
        let all: Vec<&str> = list(rep, "copies").iter().map(|c| s(c, "id")).collect();
        let how = |id: &str| remove_check(list(rep, "copies").iter().find(|c| s(c, "id") == id).unwrap(), rep, Some(&[id])).how;
        // One that is safe: nothing to type.
        let r = ask_remove(rep, &["chat:a1f3c2d4e5b6a7c8"], "Studio PC");
        assert_eq!((r.title.as_str(), r.risky.len()), ("Remove Fix the login form?", 0));
        assert_eq!(r.words, "Their folders are deleted on the PC, up to 1.4 GB. 1 copy holds nothing the server does not have.");
        assert_eq!(r.answer("", &[]), Ok((vec!["chat:a1f3c2d4e5b6a7c8".into()], vec![])));
        // One that holds work: its folder's name, whole.
        let id = "chat:a3c4d5e6f7a8b9c0";
        assert_eq!(how(id), How::Confirm);
        let r = ask_remove(rep, &[id], "Studio PC");
        assert!(r.words.starts_with("Its folder is deleted on the PC, ") && r.typed_label().ends_with("To remove it with that, type its folder\u{2019}s name: crundi@a3c4d5e6f7a8b9c0"));
        assert_eq!(r.answer(" ", &[]), Err("Type the folder\u{2019}s name to remove it."));
        for near in ["crundi@a3c4", "crundi", "Crundi@a3c4d5e6f7a8b9c0", id] {
            assert_eq!(r.answer(near, &[true]), Err("Type the folder\u{2019}s name as it is shown"), "{near}");
        }
        assert_eq!(r.answer(" crundi@a3c4d5e6f7a8b9c0 ", &[]), Ok((vec![id.into()], vec![id.into()])));
        // Several: each that holds work is ticked; what is blocked stays, and is said.
        let r = ask_remove(rep, &all, "Studio PC");
        assert!(r.title.starts_with("Remove ") && r.title.ends_with(" from Studio PC?") && r.words.contains(" stay"), "{r:?}");
        assert!(r.risky.len() > 1);
        let (copies, confirm) = r.answer("", &vec![false; r.risky.len()]).unwrap();
        assert_eq!((copies, confirm), (r.safe.clone(), vec![]), "none ticked: only what the server has");
        let mut tick = vec![false; r.risky.len()];
        tick[1] = true;
        let (copies, confirm) = r.answer("", &tick).unwrap();
        assert_eq!((copies.len(), &confirm[..]), (r.safe.len() + 1, &[r.risky[1].id.clone()][..]));
        let only = Removal { safe: vec![], ..r };
        assert_eq!(only.answer("", &[]), Err("Tick the folders to remove with what they hold."));
        // None can go: it says why, and there is nothing to send.
        let r = ask_remove(rep, &["clone:crundi"], "Studio PC");
        assert!(r.stopped() && r.title == "Shared clone cannot be removed now" && r.words.contains("Remove those first."), "{r:?}");
        assert!(ask_remove(rep, &["chat:nobody"], "Studio PC").stopped());
    }

    #[test]
    fn what_clearing_says() {
        let f = json("workers-storage-ui.json");
        let rep = &f["storage"]["w-studio"]["report"];
        let c = ask_caches(rep, None, "Studio PC").unwrap();
        assert!(c.title == "Clear every cache on Studio PC?" && c.words.ends_with("Frees 5.4 GB. 1 copy in use is passed by.") && c.files.len() == 4, "{c:?}");
        let one = ask_caches(rep, Some(&["chat:a1f3c2d4e5b6a7c8"]), "Studio PC").unwrap();
        assert_eq!((one.title.as_str(), one.ids.len()), ("Clear the caches of 1 copy?", 1));
        assert_eq!(ask_caches(rep, Some(&[]), "Studio PC"), None);
        let own = ask_own(rep, "Studio PC");
        assert!(own.words.ends_with("Frees up to 932 MB.") && own.files.iter().any(|x| x.0 == "Bundles and tars of pulls and uploads"));
    }
}
