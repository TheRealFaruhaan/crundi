//! What the tab holds, and its talk with the server: the PCs, the join codes,
//! what Crundi keeps on each, the open PC's jobs. The views only draw it.
//!
//! Nothing asks by a clock: the server's `workers` reads the list again (once
//! a second at most, and only on show), its `worker-storage` brings a PC's
//! storage. The one timer stands at the end of the next join code.

use super::term::Term;
use crate::services::kit;
use crundi_core::{api::{Api, ApiError, ApiResult}, workers::{self as rules, CopyNames}};
use crundi_shell::caps;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::{collections::{HashMap, HashSet}, time::{Duration, Instant}};

/// A running job's output tells `workers` often: the list is read this often at most.
const EVERY: Duration = Duration::from_secs(1);
/// After a code's end, so the server too has let go of it.
const AFTER_END: i64 = 500;
/// How much of a job's output is read (its end).
const TAIL: u64 = 65536;

/// The join code just made, shown until it is used or put away.
#[derive(Clone, Debug, PartialEq)]
pub struct Adding { pub code: String, pub expires: i64, asked: Instant }

#[derive(Default)]
pub struct Store {
    /// The tab is the one on show; list and page side by side; the link is up.
    pub shown: bool,
    pub wide: bool,
    pub down: bool,
    /// What the server can do: PCs at all, and what Crundi keeps on them (None: not known yet).
    pub can: Option<bool>,
    pub can_store: Option<bool>,
    /// The PCs and the codes waiting, as the server has them (None: not had yet).
    pub list: Option<Vec<Value>>,
    pub codes: Vec<Value>,
    pub error: Option<w::LoadError>,
    /// The time the words "3 h ago" are read against: when the data last changed, never the clock.
    pub now: i64,
    pub sel: Option<String>,
    pub adding: Option<Adding>,
    pub asking_code: bool,
    pub storage: HashMap<String, Value>,
    /// Asked for since the link came up; being asked for; how many came by themselves.
    asked: HashSet<String>,
    storing: HashSet<String>,
    pushed: HashMap<String, u64>,
    /// The copies ticked on each PC, the cleanups put away, and every name a copy has had.
    pub chosen: HashMap<String, Vec<String>>,
    pub seen: HashSet<String>,
    pub names: CopyNames,
    pub jobs: HashMap<String, Vec<Value>>,
    /// The job that is open, and what was read of it.
    pub job: Option<String>,
    pub output: Option<Value>,
    pub history: HashMap<String, Vec<Value>>,
    pub reading_history: bool,
    /// The new code of a PC that may join again.
    pub rejoin: HashMap<String, String>,
    /// A switch just pressed, until the server has answered (and which press it was).
    held: HashMap<(String, &'static str), (bool, u64)>,
    pub term: Term,
    /// The page is to show its terminal, once it is laid out.
    pub to_term: bool,
    pub list_scroll: ScrollHandle,
    pub page_scroll: ScrollHandle,
    /// Each row's keys: a page that closes gives them back.
    pub rows: HashMap<String, FocusHandle>,
    pub back_to: Option<FocusHandle>,
    /// The loads asked for and the newest answered: an older answer is dropped.
    n: u64,
    done: u64,
    jobs_done: u64,
    presses: u64,
    last: Option<Instant>,
    soon: Option<Task<()>>,
    /// When the code that ends next does, and the timer that waits for it.
    ends: Option<(i64, Task<()>)>,
}

struct Handle(Entity<Store>);
impl Global for Handle {}

pub fn ent(cx: &mut App) -> Entity<Store> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(|_| Store { now: w::elapsed::now_ms(), ..Default::default() });
    cx.set_global(Handle(e.clone()));
    e
}
/// Change it, and tell its views.
pub fn upd<R>(cx: &mut App, f: impl FnOnce(&mut Store, &mut Context<Store>) -> R) -> R {
    let e = ent(cx);
    e.update(cx, |s, cx| { let r = f(s, cx); cx.notify(); r })
}
/// Change what no view draws.
pub fn quiet<R>(cx: &mut App, f: impl FnOnce(&mut Store) -> R) -> R { let e = ent(cx); e.update(cx, |s, _| f(s)) }
pub fn read<R>(cx: &mut App, f: impl FnOnce(&Store) -> R) -> R { let e = ent(cx); f(e.read(cx)) }

impl Store {
    pub fn pcs(&self) -> &[Value] { self.list.as_deref().unwrap_or_default() }
    pub fn pc(&self, id: &str) -> Option<&Value> { self.pcs().iter().find(|w| kit::s(w, "id") == id) }
    /// The PC whose page is open.
    pub fn open(&self) -> Option<&Value> { self.sel.as_deref().and_then(|id| self.pc(id)) }
    pub fn report(&self, id: &str) -> Option<&Value> { self.storage.get(id).and_then(|s| s.get("report")).filter(|r| r.is_object()) }
    pub fn state(&self, w: &Value) -> rules::StorageState {
        let can = self.can_store.map(|yes| if yes { &["worker-storage"][..] } else { &[] });
        rules::storage_state(w, self.storage.get(&kit::s(w, "id")), can)
    }
    /// A cleanup is under way on it.
    pub fn cleaning(&self, id: &str) -> bool { self.storage.get(id).and_then(|s| s.get("clean")).is_some_and(|c| kit::s(c, "state") == "running") }
    /// Its copies can be cleared and removed now.
    pub fn may_clean(&self, w: &Value) -> bool { self.state(w) == rules::StorageState::Report && !self.cleaning(&kit::s(w, "id")) }
    /// Those ticked that are still there.
    pub fn ticked(&self, id: &str) -> Vec<String> {
        let have = self.report(id).map(|r| kit::arr(r, "copies")).unwrap_or_default();
        self.chosen.get(id).into_iter().flatten().filter(|c| have.iter().any(|x| kit::s(x, "id") == **c)).cloned().collect()
    }
    /// A switch: as it was just pressed, else as the PC has it.
    pub fn on(&self, w: &Value, key: &'static str) -> bool { self.held.get(&(kit::s(w, "id"), key)).map_or_else(|| kit::t(w, key), |h| h.0) }
    pub fn codes_waiting(&self) -> Vec<(String, i64)> {
        self.codes.iter().map(|c| (kit::s(c, "code"), rules::time_of(c, "expiresAt"))).filter(|c| self.adding.as_ref().is_none_or(|a| a.code != c.0)).collect()
    }

    /// The PC the page is of: gone, its page closes; beside the list one is always open. True when that changed.
    fn settle(&mut self) -> bool {
        let had = self.sel.clone();
        if self.list.is_some() && self.sel.is_some() && self.open().is_none() { self.sel = None; }
        if self.wide && self.sel.is_none() { self.sel = self.pcs().first().map(|w| kit::s(w, "id")); }
        if self.sel != had { (self.job, self.output) = (None, None); self.page_scroll.set_offset(point(px(0.), px(0.))); }
        self.sel != had
    }
}

// ─── The tab ───

/// What the server can do, kept here for drawing; told only when it changed.
pub fn sync_caps(cx: &mut App) {
    let now = (caps::has(cx, "workers"), caps::has(cx, "worker-storage"));
    if read(cx, |s| (s.can, s.can_store) == now) { return; }
    upd(cx, |s, _| {
        (s.can, s.can_store) = now;
        // Asked before this was known: a server that can not measure has said nothing.
        if s.can_store == Some(false) { s.storage.clear(); s.asked.clear(); }
    });
    if read(cx, |s| s.shown) { load(cx); }
}

pub fn show(on: bool, cx: &mut App) {
    if quiet(cx, |s| std::mem::replace(&mut s.shown, on)) == on { return; }
    if on { sync_caps(cx); return load(cx); }
    quiet(cx, |s| (s.ends, s.soon) = (None, None));
}

pub fn set_wide(wide: bool, cx: &mut App) {
    if read(cx, |s| s.wide == wide) { return; }
    let opened = upd(cx, |s, _| { s.wide = wide; s.settle() });
    if opened { opened_one(cx); }
}

/// The link is up again: what came while it was down was not heard.
pub fn link(on: bool, cx: &mut App) {
    quiet(cx, |s| { s.down = !on; if on { s.asked.clear(); } });
    if !on { return; }
    super::term::dropped(cx);
    if read(cx, |s| s.shown) { load(cx); }
}

/// Signed out: nothing of it stays.
pub fn forget(cx: &mut App) {
    super::term::close(cx);
    upd(cx, |s, _| {
        let old = std::mem::take(s);
        // (An answer still on its way is for the one who left.)
        *s = Store { shown: old.shown, wide: old.wide, term: old.term, now: old.now, n: old.n, done: old.n, jobs_done: old.n, presses: old.presses, ..Default::default() };
    });
}

/// The page of a PC. It asks how the PC's storage is, never for a new scan.
pub fn open(id: &str, cx: &mut App) {
    if read(cx, |s| s.pc(id).is_none()) { return; }
    if read(cx, |s| s.sel.as_deref() != Some(id)) { super::term::close(cx); }
    upd(cx, |s, _| {
        if s.sel.as_deref() != Some(id) { (s.job, s.output) = (None, None); s.page_scroll.set_offset(point(px(0.), px(0.))); }
        (s.sel, s.adding, s.now) = (Some(id.into()), None, w::elapsed::now_ms());
        s.back_to = s.rows.get(id).cloned();
    });
    opened_one(cx);
    load(cx);
}

/// Back to the list, where the page stands alone.
pub fn back(cx: &mut App) {
    if !read(cx, |s| !s.wide && s.sel.is_some()) { return; }
    super::term::close(cx);
    upd(cx, |s, _| (s.sel, s.job, s.output) = (None, None, None));
}

fn opened_one(cx: &mut App) {
    if let Some(id) = read(cx, |s| s.open().filter(|w| !kit::t(w, "revoked")).and_then(|_| s.sel.clone())) { ask_storage(&id, cx); }
    load_jobs(cx);
}

// ─── Asking ───

/// POST /api/workers, its answer as it is meant: refused, with all that was
/// answered (the shared call keeps its words alone).
fn post(api: &Api, body: &Value) -> ApiResult<Result<Value, Refused>> {
    let (status, text) = api.send_raw("POST", "/api/workers", "application/json", body.to_string().as_bytes())?;
    if status == 0 { return Err(ApiError::Net(String::new())); }
    let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    if (200..300).contains(&status) && v.get("ok") != Some(&Value::Bool(false)) { return Ok(Ok(v)); }
    let e = ApiError::Status(status, kit::s(&v, "error"));
    Ok(Err(Refused { why: kit::why(&e), answer: v }))
}

pub struct Refused { pub why: String, pub answer: Value }

/// One action, off the UI thread; refused, or not reached: why, and the answer.
pub fn act(body: Value, cx: &mut App, done: impl FnOnce(Result<Value, Refused>, &mut App) + 'static) {
    kit::go(cx, move |api| post(api, &body), move |r, cx| done(r.unwrap_or_else(|e| Err(Refused { why: kit::why(&e), answer: Value::Null })), cx));
}

/// An action that says how it went (`ok`: "" says nothing), and reads the list again.
pub fn run(body: Value, ok: &'static str, cx: &mut App) {
    act(body, cx, move |r, cx| {
        match r { Ok(_) if ok.is_empty() => {} Ok(_) => kit::ok(cx, ok), Err(no) => kit::err(cx, &no.why) }
        load(cx);
    });
}

/// The PCs and the codes; then the open PC's jobs.
pub fn load(cx: &mut App) {
    if read(cx, |s| s.can == Some(false)) { return upd(cx, |s, _| (s.error, s.list) = (Some(w::LoadError::Missing), None)); }
    if crundi_shell::api(cx).is_none() { return; }
    let from = Instant::now();
    let n = quiet(cx, |s| { (s.last, s.soon) = (Some(from), None); s.n += 1; s.n });
    kit::go(cx, |api| kit::meant(api.get("/api/workers")), move |r, cx| {
        if read(cx, |s| n <= s.done) { return; }
        quiet(cx, |s| s.done = n);
        match r {
            Err(e) => {
                let had = read(cx, |s| s.list.is_some());
                let e = Some(if kit::missing(&e) && !had { w::LoadError::Missing } else { w::LoadError::Said(kit::why(&e).into()) });
                if read(cx, |s| s.error != e) { upd(cx, |s, _| s.error = e); }
            }
            Ok(v) => loaded(&v, from, cx),
        }
    });
}

fn loaded(v: &Value, from: Instant, cx: &mut App) {
    let of = |k: &str| kit::arr(v, k).into_iter().cloned().collect::<Vec<_>>();
    let (list, codes, clock) = (of("workers"), of("codes"), w::elapsed::now_ms());
    // The code shown works once: it waits no more before its end, so a PC joined with it.
    let used = read(cx, |s| s.adding.as_ref().is_some_and(|a| a.asked < from && a.expires > clock && !codes.iter().any(|c| kit::s(c, "code") == a.code)));
    let joined = used.then(|| read(cx, |s| list.iter().find(|w| s.pc(&kit::s(w, "id")).is_none()).map(|w| kit::s(w, "name")))).flatten();
    let (e, mut opened) = (ent(cx), false);
    let gone = e.update(cx, |s, cx| {
        let same = s.list.as_ref() == Some(&list) && s.codes == codes;
        if same && !used && s.error.is_none() { return false; }
        if !same { s.now = clock; }
        s.error = None;
        if used { s.adding = None; }
        let had = s.sel.clone();
        for w in &list { let id = kit::s(w, "id"); if !s.rows.contains_key(&id) { s.rows.insert(id, cx.focus_handle()); } }
        s.rows.retain(|k, _| list.iter().any(|w| kit::s(w, "id") == *k));
        (s.list, s.codes) = (Some(list), codes);
        opened = s.settle();
        cx.notify();
        opened && had.is_some()
    });
    if gone { super::term::close(cx); }
    if let Some(name) = joined { kit::ok(cx, &format!("{} joined", if name.is_empty() { "A PC" } else { &name })); }
    arm(cx);
    // What Crundi keeps on each PC: asked once; after that the server tells.
    if read(cx, |s| s.can_store != Some(false)) {
        for id in read(cx, |s| s.pcs().iter().filter(|w| !kit::t(w, "revoked")).map(|w| kit::s(w, "id")).filter(|id| !s.asked.contains(id)).collect::<Vec<_>>()) { ask_storage(&id, cx); }
    }
    load_jobs(cx);
}

/// The open PC's jobs, and what the open job printed.
pub fn load_jobs(cx: &mut App) {
    let Some(id) = read(cx, |s| s.open().and(s.sel.clone())) else { return };
    let (n, job) = quiet(cx, |s| { s.n += 1; (s.n, s.job.clone()) });
    let ask = id.clone();
    let wants = job.clone();
    kit::go(cx, move |api| {
        let jobs = post(api, &json!({ "action": "jobs", "id": ask }))?;
        let output = match &wants { Some(j) => post(api, &json!({ "action": "job-log", "job": j, "tailBytes": TAIL }))?.ok(), None => None };
        Ok((jobs, output))
    }, move |r, cx| {
        let (jobs, output) = match r { Ok((Ok(v), o)) => (Some(kit::arr(&v, "jobs").into_iter().cloned().collect::<Vec<_>>()), o), _ => (None, None) };
        let e = ent(cx);
        e.update(cx, |s, cx| {
            if n <= s.jobs_done { return; }
            s.jobs_done = n;
            // (Refused: what was there stays, and an empty list says there are none.)
            let jobs = jobs.or_else(|| s.jobs.get(&id).cloned()).unwrap_or_default();
            let mut told = s.jobs.get(&id) != Some(&jobs);
            if told { s.jobs.insert(id.clone(), jobs); s.now = w::elapsed::now_ms(); }
            // Only for the job still open on the same PC: another may have been opened meanwhile.
            if let Some(v) = output.as_ref().and_then(|o| o.get("job")).filter(|v| v.is_object()) && s.job == job && s.sel.as_ref() == Some(&id) && s.output.as_ref() != Some(v) { s.output = Some(v.clone()); told = true; }
            if told { cx.notify(); }
        });
    });
}

/// The server says something changed: read again, once a second at most, while it is looked at.
pub fn soon(cx: &mut App) {
    if read(cx, |s| !s.shown || s.soon.is_some()) { return; }
    let wait = read(cx, |s| s.last.map_or(Duration::ZERO, |t| EVERY.saturating_sub(t.elapsed())));
    let t = cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(wait).await;
        cx.update(load);
    });
    quiet(cx, |s| s.soon = Some(t));
}

/// The one timer: at the end of the next code, so "expired" is said once.
fn arm(cx: &mut App) {
    let clock = w::elapsed::now_ms();
    let next = read(cx, |s| s.codes.iter().map(|c| rules::time_of(c, "expiresAt")).chain(s.adding.iter().map(|a| a.expires)).filter(|t| *t > clock).min());
    if read(cx, |s| s.ends.as_ref().map(|e| e.0) == next) { return; }
    let t = next.map(|at| (at, cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(Duration::from_millis((at - clock + AFTER_END) as u64)).await;
        cx.update(|cx| { upd(cx, |s, _| s.ends = None); if read(cx, |s| s.shown) { arm(cx); load(cx); } });
    })));
    quiet(cx, |s| s.ends = t);
}

// ─── Storage ───

/// A PC's storage as it is now: told only when it is another.
fn set_storage(id: &str, v: Value, cx: &mut App) {
    let e = ent(cx);
    e.update(cx, |s, cx| {
        if s.can_store == Some(false) { return; }
        for r in [s.storage.get(id), Some(&v)].into_iter().flatten().filter_map(|x| x.get("report")) { s.names.note(r); }
        if s.storage.get(id) == Some(&v) { return; }
        s.storage.insert(id.into(), v);
        s.now = w::elapsed::now_ms();
        cx.notify();
    });
}

/// The server's `worker-storage`: a scan, a cleanup, or how one ended.
pub fn pushed(m: &Value, cx: &mut App) {
    let (id, Some(v)) = (kit::s(m, "id"), m.get("storage").filter(|v| v.is_object())) else { return };
    if id.is_empty() { return; }
    quiet(cx, |s| *s.pushed.entry(id.clone()).or_default() += 1);
    set_storage(&id, v.clone(), cx);
}

/// How a PC's storage was last seen, and what goes on there.
pub fn ask_storage(id: &str, cx: &mut App) { storage_of(id, false, cx) }
/// A new scan of it.
pub fn measure(id: &str, cx: &mut App) { storage_of(id, true, cx) }

fn storage_of(id: &str, scan: bool, cx: &mut App) {
    if read(cx, |s| s.can_store == Some(false) || (!scan && s.storing.contains(id))) { return; }
    let id = id.to_string();
    let had = read(cx, |s| s.storage.get(&id).and_then(|v| v.get("scan")).cloned());
    if scan {
        // It says so at once; the server's own word follows.
        let mut v = read(cx, |s| s.storage.get(&id).cloned()).unwrap_or_else(|| json!({}));
        v["scan"] = json!({ "state": "running" });
        set_storage(&id, v, cx);
    }
    let came = quiet(cx, |s| { s.asked.insert(id.clone()); s.storing.insert(id.clone()); s.pushed.get(&id).copied() });
    act(json!({ "action": if scan { "worker-storage" } else { "worker-storage-status" }, "id": id }), cx, move |r, cx| {
        quiet(cx, |s| { s.storing.remove(&id); });
        if scan && let Err(no) = &r { kit::err(cx, &no.why); }
        // What the server told meanwhile is the later word.
        if read(cx, |s| s.pushed.get(&id).copied() != came || s.pc(&id).is_none()) { return; }
        let v = match r {
            Ok(v) => v,
            Err(no) => {
                let mut v = read(cx, |s| s.storage.get(&id).cloned()).unwrap_or_else(|| json!({}));
                if scan { v["scan"] = had.unwrap_or(Value::Null); }
                let report = v.get("report").cloned().filter(|r| !r.is_null()).or_else(|| no.answer.get("report").cloned());
                if let Some(o) = no.answer.as_object() { for (k, x) in o { v[k] = x.clone(); } }
                (v["error"], v["report"]) = (json!(no.why), report.unwrap_or(Value::Null));
                v
            }
        };
        set_storage(&id, v, cx);
    });
}

/// It could not be read: from nothing again.
pub fn storage_again(id: &str, cx: &mut App) { upd(cx, |s, _| { s.storage.remove(id); }); ask_storage(id, cx); }

/// A cleanup was taken: the choice is done with, and its card is there.
pub fn cleaning(id: &str, clean: Option<&Value>, cx: &mut App) {
    if let Some(c) = clean.filter(|c| c.is_object()) {
        let mut v = read(cx, |s| s.storage.get(id).cloned()).unwrap_or_else(|| json!({}));
        // (The server may have told of it already, and of what came after.)
        if v.get("clean").is_none_or(|o| kit::s(o, "req") != kit::s(c, "req")) { v["clean"] = c.clone(); set_storage(id, v, cx); }
    }
    upd(cx, |s, _| { s.chosen.remove(id); });
}

pub fn choose(id: &str, copy: &str, on: bool, cx: &mut App) {
    upd(cx, |s, _| {
        let set = s.chosen.entry(id.into()).or_default();
        set.retain(|c| c != copy);
        if on { set.push(copy.into()); }
    });
}
pub fn choose_none(id: &str, cx: &mut App) { upd(cx, |s, _| { s.chosen.remove(id); }); }
pub fn put_away(req: &str, cx: &mut App) { upd(cx, |s, _| { s.seen.insert(req.into()); }); }

// ─── What it may do, its jobs, its key ───

/// A switch: at once, and back with the reason when it is refused.
pub fn set(key: &'static str, on: bool, cx: &mut App) {
    let Some(id) = read(cx, |s| s.open().and(s.sel.clone())) else { return };
    let press = upd(cx, |s, _| { s.presses += 1; s.held.insert((id.clone(), key), (on, s.presses)); s.presses });
    let mut body = json!({ "action": "set", "id": id });
    body[key] = json!(on);
    act(body, cx, move |r, cx| {
        upd(cx, |s, _| {
            if let Ok(v) = &r { s.took(&id, v); }
            // (Pressed again meanwhile: that press's answer lets it go.)
            if s.held.get(&(id.clone(), key)).is_some_and(|h| h.1 == press) { s.held.remove(&(id.clone(), key)); }
        });
        if let Err(no) = r { kit::err(cx, &no.why); }
        load(cx);
    });
}

/// Only after this many minutes away (0: any time).
pub fn set_away(min: i64, cx: &mut App) {
    let Some(id) = read(cx, |s| s.open().and(s.sel.clone())) else { return };
    act(json!({ "action": "set", "id": id, "onlyWhenAwayMin": min }), cx, move |r, cx| {
        match r { Ok(v) => { upd(cx, |s, _| s.took(&id, &v)); kit::ok(cx, "Saved") } Err(no) => kit::err(cx, &no.why) }
        load(cx);
    });
}

impl Store {
    /// The PC as an answer has it: a list asked for before is older than that.
    fn took(&mut self, id: &str, answer: &Value) {
        let Some(new) = answer.get("worker").filter(|w| kit::s(w, "id") == id) else { return };
        if let Some(w) = self.list.iter_mut().flatten().find(|w| kit::s(w, "id") == id) { *w = new.clone(); }
        self.done = self.n;
    }
}

/// A code for a PC to join with, once.
pub fn add(cx: &mut App) {
    if quiet(cx, |s| std::mem::replace(&mut s.asking_code, true)) { return; }
    upd(cx, |_, _| ());
    act(json!({ "action": "code" }), cx, |r, cx| {
        let alone = read(cx, |s| !s.wide && s.sel.is_some());
        if alone { back(cx); }
        upd(cx, |s, _| {
            s.asking_code = false;
            if let Ok(v) = &r { s.adding = Some(Adding { code: kit::s(v, "code"), expires: rules::time_of(v, "expiresAt"), /* (The list asked for with it does not judge it.) */ asked: Instant::now() + std::time::Duration::from_millis(5) }); }
            s.list_scroll.set_offset(point(px(0.), px(0.)));
        });
        if let Err(no) = r { kit::err(cx, &no.why); }
        arm(cx);
        load(cx);
    });
}
pub fn add_close(cx: &mut App) { upd(cx, |s, _| s.adding = None); arm(cx); }

pub fn open_job(job: &str, cx: &mut App) {
    upd(cx, |s, _| { s.job = (s.job.as_deref() != Some(job)).then(|| job.to_string()); s.output = None; });
    load_jobs(cx);
}
pub fn cancel_job(job: &str, cx: &mut App) { run(json!({ "action": "job-cancel", "job": job }), "Cancelling", cx); }

pub fn read_history(cx: &mut App) {
    let Some(id) = read(cx, |s| s.open().and(s.sel.clone())) else { return };
    if quiet(cx, |s| std::mem::replace(&mut s.reading_history, true)) { return; }
    upd(cx, |_, _| ());
    act(json!({ "action": "history", "id": id }), cx, move |r, cx| {
        upd(cx, |s, _| {
            s.reading_history = false;
            if let Ok(v) = &r { s.history.insert(id, kit::arr(v, "history").into_iter().cloned().collect()); }
        });
        if let Err(no) = r { kit::err(cx, &no.why); }
    });
}

/// A new code for a PC whose key was revoked.
pub fn reissue(cx: &mut App) {
    let Some(id) = read(cx, |s| s.open().and(s.sel.clone())) else { return };
    act(json!({ "action": "reissue", "id": id }), cx, move |r, cx| {
        match r { Ok(v) => upd(cx, |s, _| { s.rejoin.insert(id, kit::s(&v, "code")); }), Err(no) => kit::err(cx, &no.why) }
        load(cx);
    });
}

/// It is forgotten: nothing of it stays here.
pub fn removed(id: &str, cx: &mut App) {
    super::term::close(cx);
    upd(cx, |s, _| {
        s.list.iter_mut().for_each(|l| l.retain(|w| kit::s(w, "id") != id));
        for m in [&mut s.storage] { m.remove(id); }
        (s.jobs.remove(id), s.history.remove(id), s.chosen.remove(id), s.rejoin.remove(id));
        s.done = s.n;
        s.settle();
    });
    opened_one(cx);
    load(cx);
}
