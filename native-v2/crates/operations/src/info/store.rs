//! What Info holds, and its talk with the server. The parts only draw it. A
//! change says which part it is of (`Part`), so only that one is drawn again;
//! the same answer again tells nobody.

use super::rules::{self, Fact, Group, Person, Project, Sandbox, Task, Tile};
use crate::{compat::session, services::kit};
use crundi_core::api::{Api, ApiError, ApiResult};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::time::Duration;

/// The machine is asked for its figures this often.
pub const EVERY: Duration = Duration::from_secs(2);
/// Samples of the traffic kept (the server keeps those of the CPU and the memory).
const KEEP: usize = 60;
/// Lines of the log kept, the newest.
pub const LOG_KEEP: usize = 2000;
/// The view lets a tenth of its lines go at a time: with so many it never shows fewer than those kept.
pub const LOG_VIEW: usize = LOG_KEEP * 10 / 9 + 2;

/// The parts of the page, in the order of one column; `Page` is what is round them.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Part { Now, Server, Reclaim, People, Forwards, Log, Page }
pub const PARTS: [Part; 6] = [Part::Now, Part::Server, Part::Reclaim, Part::People, Part::Forwards, Part::Log];

/// What a part shows: what came last, and why the last read brought nothing.
pub struct Got<T> { pub is: Option<T>, pub why: Option<w::LoadError>, n: u64 }
impl<T> Default for Got<T> { fn default() -> Self { Got { is: None, why: None, n: 0 } } }

pub struct Store {
    /// The tab is the one on show.
    pub shown: bool,
    pub online: bool,
    pub project: Option<Project>,
    pub projects: Vec<(String, String)>,
    services: Vec<Value>,
    /// The machine's figures, as they came.
    sys: Option<Value>,
    net: Vec<(f64, f64)>,
    net_at: Value,
    tunnel: Got<Value>,
    pub up: String,
    pub tiles: Vec<Tile>,
    pub facts: Vec<Fact>,
    pub tasks: Got<(String, Vec<Task>)>,
    pub people: Got<(Vec<Person>, Sandbox)>,
    pub forwards: Got<Vec<Group>>,
    /// Sites on their way off someone's list ("id host").
    pub busy: Vec<String>,
    /// The log's lines (its words, its level), and what draws them.
    pub lines: Vec<(String, String)>,
    pub log: Entity<w::LogView>,
    pub log_read: bool,
    /// What came while it is read, or while nobody looks.
    late: Vec<Value>,
    reading: bool,
    log_n: u64,
    /// The log with the page to itself: a view of its own of the same lines, while it is open.
    pub wide: Option<Entity<w::LogView>>,
    pub open_log: FocusHandle,
    pub watch: Option<w::Watch>,
    pub scroll: ScrollHandle,
}
impl EventEmitter<Part> for Store {}

struct Handle(Entity<Store>);
impl Global for Handle {}

fn fresh(cx: &mut App) -> Store {
    Store {
        shown: false, online: true, project: None, projects: vec![], services: vec![], sys: None, net: vec![], net_at: Value::Null, tunnel: Got::default(), up: String::new(), tiles: vec![], facts: vec![],
        tasks: Got::default(), people: Got::default(), forwards: Got::default(), busy: vec![], lines: vec![], log: cx.new(|cx| w::LogView::output("Server log", cx).max(LOG_VIEW)), log_read: false, late: vec![], reading: false, log_n: 0,
        wide: None, open_log: cx.focus_handle().tab_index(0).tab_stop(true), watch: None, scroll: ScrollHandle::new(),
    }
}

pub fn ent(cx: &mut App) -> Entity<Store> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let s = fresh(cx);
    let e = cx.new(|_| s);
    cx.set_global(Handle(e.clone()));
    e
}
/// Change it, and say which part it is of.
pub fn upd<R>(cx: &mut App, of: Part, f: impl FnOnce(&mut Store) -> R) -> R { let e = ent(cx); e.update(cx, |s, cx| { let r = f(s); cx.emit(of); r }) }
/// Change what no part draws.
pub fn quiet<R>(cx: &mut App, f: impl FnOnce(&mut Store) -> R) -> R { let e = ent(cx); e.update(cx, |s, _| f(s)) }
pub fn read<R>(cx: &mut App, f: impl FnOnce(&Store) -> R) -> R { let e = ent(cx); f(e.read(cx)) }

impl Store {
    pub fn project_name(&self, alias: &str) -> String { self.projects.iter().find(|p| p.0 == alias && !p.1.is_empty()).map_or(alias, |p| &p.1).to_string() }
    /// What everyone may be given: each project's alias and its name.
    pub fn choices(&self) -> Vec<(String, String)> { self.projects.iter().map(|p| (p.0.clone(), self.project_name(&p.0))).collect() }
    pub fn person(&self, id: &str) -> Option<&Person> { self.people.is.as_ref()?.0.iter().find(|p| p.grants.iter().any(|g| g.id == id)) }
    pub fn grant(&self, id: &str) -> Option<(&Person, &rules::Grant)> { let p = self.person(id)?; Some((p, p.grants.iter().find(|g| g.id == id)?)) }
    pub fn forward(&self, host: &str) -> Option<&rules::Forward> { self.forwards.is.iter().flatten().flat_map(|g| &g.rows).find(|f| f.host == host) }
    fn logs(&self) -> Vec<Entity<w::LogView>> { [Some(self.log.clone()), self.wide.clone()].into_iter().flatten().collect() }
    pub fn ready(&self) -> bool { self.sys.is_some() }
    pub fn no_tunnel(&self) -> bool { self.tunnel.is.is_none() }
}

// ─── The session, kept here for drawing (ARCHITECTURE.md rule 1) ───

pub fn services(list: Vec<Value>, cx: &mut App) { quiet(cx, |s| s.services = list); sync(cx); }

/// The open project, everyone's names, whether the server is there; told only
/// when they changed.
pub fn sync(cx: &mut App) {
    let ss = session::get(cx);
    let projects: Vec<_> = crundi_shell::stores(cx).projects.read(cx).list.iter().map(|p| (p.alias.clone(), p.name.clone())).collect();
    let project = ss.projects.iter().find(|p| !ss.project.is_empty() && kit::s(p, "alias") == ss.project).map(|p| {
        let (alias, name) = (ss.project.clone(), kit::s(p, "name"));
        let mine: Vec<Value> = read(cx, |s| s.services.iter().filter(|x| kit::s(x, "alias") == alias).cloned().collect());
        Project {
            name: if name.is_empty() { alias.clone() } else { name }, path: kit::s(p, "path"), chats: ss.terminals.iter().filter(|t| kit::s(t, "project") == alias && kit::s(t, "kind") != "parked").count(),
            services: mine.len(), running: mine.iter().filter(|x| kit::s(x, "status") == "running").count(), alias,
        }
    });
    if read(cx, |s| s.project != project) { quiet(cx, |s| s.project = project); lay(cx); }
    if read(cx, |s| s.projects != projects) { quiet(cx, |s| s.projects = projects); for p in [Part::People, Part::Forwards] { upd(cx, p, |_| {}); } }
    if read(cx, |s| s.online != ss.online) { upd(cx, Part::Page, |s| s.online = ss.online); }
}

/// The tiles, the rows of "This server" and the bar out of what came: each
/// told only when its own words changed.
fn lay(cx: &mut App) {
    let (tiles, up, facts, was) = read(cx, |s| (
        s.sys.as_ref().map(|x| rules::tiles(x, &s.net)).unwrap_or_default(), s.sys.as_ref().map(rules::up).unwrap_or_default(), rules::facts(s.project.as_ref(), s.tunnel.is.as_ref(), s.sys.as_ref()),
        (s.tiles.clone(), s.up.clone(), s.facts.clone()),
    ));
    if tiles != was.0 { upd(cx, Part::Now, |s| s.tiles = tiles); }
    if up != was.1 { upd(cx, Part::Page, |s| s.up = up); }
    if facts != was.2 { upd(cx, Part::Server, |s| s.facts = facts); }
}

/// The tab is on show, or not.
pub fn show(on: bool, cx: &mut App) {
    if quiet(cx, |s| std::mem::replace(&mut s.shown, on)) == on || !on { return; }
    sync(cx);
    load(cx);
    read(cx, |s| s.log.clone()).update(cx, |l, cx| l.set_follow(true, cx));
}

/// Signed out: nothing of it stays.
pub fn forget(cx: &mut App) {
    let new = fresh(cx);
    quiet(cx, |s| {
        let n = (s.tunnel.n, s.tasks.n, s.people.n, s.forwards.n, s.log_n);
        let old = std::mem::replace(s, new);
        (s.shown, s.watch, s.tunnel.n, s.tasks.n, s.people.n, s.forwards.n, s.log_n) = (old.shown, old.watch, n.0 + 1, n.1 + 1, n.2 + 1, n.3 + 1, n.4 + 1);
    });
    for p in PARTS.into_iter().chain([Part::Page]) { upd(cx, p, |_| {}); }
}

// ─── Loading ───

pub fn load(cx: &mut App) {
    load_tunnel(cx);
    load_tasks(cx);
    load_people(cx);
    load_forwards(cx);
    live(cx);
    if let Some(w) = read(cx, |s| s.watch.clone()) { w.now(cx); }
}

fn load_error(e: &ApiError) -> w::LoadError {
    match e { ApiError::Status(c, m) => w::LoadError::of(*c, m), _ => w::LoadError::Said("the server did not answer".into()) }
}

/// Read a part: a late answer (another read was begun since) is dropped, one
/// with nothing new tells nobody.
fn get<T: PartialEq + 'static>(of: Part, at: fn(&mut Store) -> &mut Got<T>, ask: impl FnOnce(&Api) -> ApiResult + Send + 'static, make: impl FnOnce(&Value) -> T + 'static, cx: &mut App) {
    let n = quiet(cx, |s| { let g = at(s); g.n += 1; g.n });
    kit::go(cx, ask, move |r, cx| {
        let r = r.map(|d| make(&d)).map_err(|e| load_error(&e));
        let new = quiet(cx, |s| {
            let g = at(s);
            if g.n != n { return false; }
            match r {
                Ok(x) => { let same = g.why.is_none() && g.is.as_ref() == Some(&x); (g.is, g.why) = (Some(x), None); !same }
                Err(e) => { let same = g.why.as_ref() == Some(&e); g.why = Some(e); !same }
            }
        });
        if new { upd(cx, of, |_| {}); }
    });
}

fn load_tunnel(cx: &mut App) {
    let n = quiet(cx, |s| { s.tunnel.n += 1; s.tunnel.n });
    kit::go(cx, |api| kit::meant(api.get("/api/tunnel")), move |r, cx| {
        if quiet(cx, |s| { let mine = s.tunnel.n == n; if mine { s.tunnel.is = r.ok(); } mine }) { lay(cx); }
    });
}
pub fn load_tasks(cx: &mut App) { get(Part::Reclaim, |s| &mut s.tasks, |api| kit::meant(api.get("/api/maintenance")), |d| rules::tasks(&kit::arr(d, "tasks")), cx); }
pub fn load_people(cx: &mut App) {
    // The time left is part of it: it is looked at again when the tab is opened or something is done.
    get(Part::People, |s| &mut s.people, |api| kit::meant(api.get("/api/collaborators")), |d| (rules::people(&kit::arr(d, "collaborators"), rules::now_ms()), rules::sandbox(d.get("sandbox"))), cx);
}
pub fn load_forwards(cx: &mut App) {
    get(Part::Forwards, |s| &mut s.forwards, |api| {
        let mut d = kit::meant(api.get("/api/forwards"))?;
        d["behind"] = kit::meant(api.get("/api/docker/forwards")).unwrap_or(Value::Null);
        Ok(d)
    }, |d| rules::forwards(&kit::arr(d, "forwards"), d.get("behind")), cx);
}

/// The machine's figures. The same again draw nothing.
pub fn poll(one: Option<w::Asked>, cx: &mut App) {
    kit::go(cx, |api| kit::meant(api.get("/api/stats")), move |r, cx| {
        drop(one);
        let Some(sys) = r.ok().and_then(|mut d| d.get_mut("system").map(Value::take)).filter(Value::is_object) else { return };
        figures(sys, cx);
    });
}
pub fn figures(sys: Value, cx: &mut App) {
    quiet(cx, |s| {
        if let Some(x) = rules::traffic(&sys) && (s.net.is_empty() || s.net_at != sys["at"]) {
            s.net_at = sys["at"].clone();
            s.net.push(x);
            if s.net.len() > KEEP { s.net.remove(0); }
        }
        s.sys = Some(sys);
    });
    lay(cx);
}

// ─── The log ───

/// The connection is new, or the tab is: the live lines are asked for, and
/// the log is read again.
pub fn live(cx: &mut App) { session::ws_send(cx, &json!({ "type": "subscribe-logs" })); load_log(cx); }

fn load_log(cx: &mut App) {
    // What comes in while it is read goes after it.
    let n = quiet(cx, |s| { s.log_n += 1; s.reading = true; s.log_n });
    kit::go(cx, |api| kit::meant(api.get("/api/server-logs")), move |r, cx| {
        if read(cx, |s| s.log_n != n) { return; }
        let (late, had) = quiet(cx, |s| { (s.reading, s.log_read) = (false, true); (std::mem::take(&mut s.late), !s.lines.is_empty()) });
        let mut last = 0.;
        match r {
            Ok(d) => {
                let all = kit::arr(&d, "logs");
                last = all.last().map_or(0., |l| kit::n(l, "time"));
                let lines: Vec<_> = all[all.len().saturating_sub(LOG_KEEP)..].iter().map(|l| rules::log_line(l)).collect();
                // The same lines as are shown stay as they are, with their scroll and what is selected in them.
                if read(cx, |s| s.lines != lines) {
                    for log in quiet(cx, |s| { s.lines.clear(); s.logs() }) { log.update(cx, |l, cx| l.clear(cx)); }
                    append(lines, cx);
                }
            }
            Err(e) if !had => append(vec![(format!("The log could not be read: {}", match load_error(&e) { w::LoadError::Said(x) => x.to_string(), _ => kit::TOO_OLD.into() }), "error".into())], cx),
            Err(_) => {}
        }
        let late = late.iter().filter(|l| kit::n(l, "time") > last).map(rules::log_line).collect();
        append(late, cx);
    });
}

/// Lines at its end; the oldest go. The log's own view alone hears of it.
fn append(new: Vec<(String, String)>, cx: &mut App) {
    if new.is_empty() { return; }
    let logs = quiet(cx, |s| {
        s.lines.extend(new.iter().cloned());
        let over = s.lines.len().saturating_sub(LOG_KEEP);
        s.lines.drain(..over);
        s.logs()
    });
    for log in logs { put(&log, &new, cx); }
}
fn put(log: &Entity<w::LogView>, new: &[(String, String)], cx: &mut App) {
    log.update(cx, |l, cx| for (t, level) in new {
        let kind = match level.as_str() { "error" => w::LineKind::Bad, "warn" => w::LineKind::Warn, _ => w::LineKind::Plain };
        l.append(&format!("{t}\n"), kind, cx);
    });
}

/// A line as it happens. While the page is not seen it is only kept.
pub fn line(l: &Value, cx: &mut App) {
    let wait = quiet(cx, |s| {
        let wait = s.reading || !s.shown;
        if wait { if s.late.len() >= LOG_KEEP { s.late.remove(0); } s.late.push(l.clone()); }
        wait
    });
    if !wait { append(vec![rules::log_line(l)], cx); }
}

/// Open the log on a page of its own, at its newest line, or go back to where that was pressed.
pub fn full(on: bool, window: &mut Window, cx: &mut App) {
    if read(cx, |s| s.wide.is_some() == on) { return; }
    if on {
        let log = cx.new(|cx| w::LogView::new("Server log", cx).max(LOG_VIEW));
        let lines = read(cx, |s| s.lines.clone());
        put(&log, &lines, cx);
        return upd(cx, Part::Page, |s| s.wide = Some(log));
    }
    let (log, back) = upd(cx, Part::Page, |s| { s.wide = None; (s.log.clone(), s.open_log.clone()) });
    log.update(cx, |l, cx| l.set_follow(true, cx));
    window.defer(cx, move |window, cx| window.focus(&back, cx));
}

// ─── Doing things ───

/// Work with the server; an `Err` is why not, in words.
pub fn send(work: impl FnOnce(&Api) -> ApiResult + Send + 'static, cx: &mut App, done: impl FnOnce(Result<Value, String>, &mut App) + 'static) {
    kit::go(cx, move |api| kit::meant(work(api)), move |r, cx| done(r.map_err(|e| match &e { ApiError::Status(..) => kit::why(&e), _ => "Could not reach the server".into() }), cx));
}
/// Something about a collaborator.
pub fn team(body: Value, cx: &mut App, done: impl FnOnce(Result<Value, String>, &mut App) + 'static) { send(move |api| api.post("/api/collaborators", &body), cx, done); }

/// The same from a row or a menu: said in a toast, also when it is refused.
pub fn team_now(body: Value, words: String, cx: &mut App, then: impl FnOnce(&mut App) + 'static) {
    team(body, cx, move |r, cx| {
        then(cx);
        match r { Ok(_) => { if !words.is_empty() { kit::ok(cx, &words); } load_people(cx); } Err(e) => kit::err(cx, &e) }
    });
}
