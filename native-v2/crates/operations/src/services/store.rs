//! What the tab holds, and its talk with the server: the services (every
//! project's: the view chooses), the forwards, the figures, the logs, what was
//! just asked of a service. The views only draw it.

use super::{kit, rules::*};
use crundi_core::api::ApiError;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::{collections::HashMap, time::Duration};

/// The figures are asked for this often, while they are looked at.
pub const EVERY: Duration = Duration::from_secs(2);
/// After an act the list is read once more (a server that pushes no state).
const AFTER_ACT: Duration = Duration::from_millis(600);
/// What was asked and never told again is let go.
const GIVE_UP: Duration = Duration::from_secs(15);

/// What was asked of a service, and how it was then.
#[derive(Clone, Debug, PartialEq)]
pub struct Busy { pub act: Act, at: i64, was: String, pid: String }

/// A service's log as it was last read.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Log { pub lines: Option<Vec<String>>, pub error: String, pub busy: bool, n: u64 }

/// A line over the list, until what it waits for is there.
#[derive(Clone, Debug, PartialEq)]
pub struct Note { pub text: SharedString, until: Until }
#[derive(Clone, Debug, PartialEq)]
pub enum Until {
    /// A service of this name in this project.
    Service { name: String, project: String },
    Tunnel { key: String },
    /// It has this port.
    Port { key: String, port: i64 },
    /// A forward of this name, open to anyone, the way and the port asked for
    /// (the new address, not the old one of the same name that still stands).
    Public { host: String, mode: String, port: i64 },
}

/// A figure with its line in a row of facts: a leaf, told its number.
#[derive(Default)]
pub struct Meter(w::Fig);
impl Meter { fn set(&mut self, f: w::Fig, cx: &mut Context<Self>) { if f != self.0 { self.0 = f; cx.notify(); } } }
impl Render for Meter {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { super::page::meter(&self.0) }
}

/// A service's figures, each told by itself: in its row, and on its page.
#[derive(Clone)]
pub struct Figs { pub cpu: Entity<w::Figure>, pub mem: Entity<w::Figure>, pub cpu_line: Entity<Meter>, pub mem_line: Entity<Meter>, pub ctrs: Vec<(String, Entity<w::Figure>)> }

#[derive(Default)]
pub struct Store {
    /// The tab is the one on show.
    pub shown: bool,
    /// The open project, and every project's alias and name.
    pub project: String,
    pub projects: Vec<(String, String)>,
    /// The one who looks is an outside collaborator.
    pub guest: bool,
    pub list: Option<Vec<Svc>>,
    /// The list as it came (its first figures).
    raw: Vec<Value>,
    pub loading: bool,
    pub error: Option<w::LoadError>,
    pub forwards: Vec<Fwd>,
    pub options: Option<Value>,
    /// It may offer others by now (it was started again).
    pub options_old: bool,
    stats: Option<Value>,
    pub figs: HashMap<String, Figs>,
    pub usage: HashMap<String, Usage>,
    /// When each running one started (ms).
    pub since: HashMap<String, i64>,
    pub busy: HashMap<String, Busy>,
    /// The one whose page is open; every project's, with one open.
    pub sel: Option<String>,
    pub all: bool,
    /// List and page side by side; the figures' lines have their room.
    pub wide: bool,
    pub lines: bool,
    pub note: Option<Note>,
    pub logs: HashMap<String, Log>,
    pub watch: Option<w::Watch>,
    pub list_scroll: ScrollHandle,
    pub page_scroll: ScrollHandle,
    /// The page is to show its log, once it is laid out.
    pub to_log: bool,
    /// Each row's keys: a page that closes gives them back.
    pub rows: HashMap<String, FocusHandle>,
    pub back_to: Option<FocusHandle>,
    /// Loads and pushes counted: a late answer is not laid over a later state.
    n: u64,
    pushes: u64,
    sig: String,
    pub last_url: String,
    /// The Register form is open (for the driver).
    pub registering: bool,
}

struct Handle(Entity<Store>);
impl Global for Handle {}

pub fn ent(cx: &mut App) -> Entity<Store> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(|_| Store::default());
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
    pub fn svc(&self, key: &str) -> Option<&Svc> { self.list.iter().flatten().find(|x| x.key == key) }
    /// The services of the view: the open project's, or all.
    pub fn view(&self) -> impl Iterator<Item = &Svc> { self.list.iter().flatten().filter(|x| self.all || self.project.is_empty() || x.alias == self.project) }
    /// More than one project's are shown.
    pub fn mixed(&self) -> bool { self.all || self.project.is_empty() }
    pub fn open(&self) -> Option<&Svc> { self.sel.as_deref().and_then(|k| self.svc(k)) }
    /// A project by its name; its alias where it is not known here.
    pub fn project_name(&self, alias: &str) -> String { self.projects.iter().find(|p| p.0 == alias && !p.1.is_empty()).map_or(alias, |p| &p.1).to_string() }
    pub fn act(&self, key: &str) -> Option<Act> { self.busy.get(key).map(|b| b.act) }
    /// Its port, its address and its end are the owner's, and of who added it.
    pub fn may_edit(&self, x: &Svc) -> bool { !self.guest || x.mine }
    pub fn loose(&self) -> Vec<Fwd> {
        match &self.list { Some(l) if !self.guest => loose(&self.forwards, l, if self.all { "" } else { &self.project }), _ => vec![] }
    }
    pub fn forward(&self, host: &str) -> Option<&Fwd> { self.forwards.iter().find(|f| f.host == host) }
    fn listed(&self, key: &str) -> Option<&Value> { self.raw.iter().find(|v| kit::s(v, "key") == key) }

    /// One look at the state for what the page is about: closed when its
    /// service left the view; beside the list something is always open.
    /// The key of a page that opened by this.
    fn settle(&mut self) -> Option<String> {
        if self.sel.is_some() && !self.view().any(|x| Some(&x.key) == self.sel.as_ref()) { self.sel = None; }
        if !self.shown || !self.wide || self.sel.is_some() { return None; }
        let first = self.view().next().map(|x| x.key.clone());
        self.sel = first;
        self.page_scroll.set_offset(point(px(0.), px(0.)));
        self.sel.clone()
    }

    pub(super) fn waited_for(&self, u: &Until) -> bool {
        match u {
            Until::Service { name, project } => self.list.iter().flatten().any(|x| x.name == *name && (project.is_empty() || x.alias == *project)),
            Until::Tunnel { key } => self.svc(key).is_some_and(|x| x.tunnel),
            Until::Port { key, port } => self.svc(key).is_some_and(|x| x.port == *port),
            Until::Public { host, mode, port } => self.forward(host).is_some_and(|f| f.public && f.mode == *mode && f.port == *port),
        }
    }
    /// The line over the list goes once what it waited for is there. True when it went.
    fn look_at_note(&mut self) -> bool { let gone = self.note.as_ref().is_some_and(|n| self.waited_for(&n.until)); if gone { self.note = None; } gone }

    /// Every running one's figures, from the list and /api/stats: each leaf is
    /// told its own. True when something round them changed too (what it was
    /// measured by, or that there is anything to show).
    fn figures(&mut self, cx: &mut Context<Self>) -> bool {
        let mut round = false;
        let running: Vec<String> = self.list.iter().flatten().filter(|x| x.running()).map(|x| x.key.clone()).collect();
        self.figs.retain(|k, _| running.contains(k));
        self.usage.retain(|k, _| running.contains(k));
        for k in running {
            let u = usage(self.listed(&k), self.stats.as_ref().and_then(|m| m.get(&k)));
            let lines = self.lines;
            let mut f = self.figs.remove(&k).unwrap_or_else(|| Figs { cpu: cx.new(|_| w::Figure::new(lines)), mem: cx.new(|_| w::Figure::new(lines)), cpu_line: cx.new(|_| Meter::default()), mem_line: cx.new(|_| Meter::default()), ctrs: vec![] });
            let cpu = w::Fig::new(pct(u.cpu), as_drawn(&u.cpu_h)).floor(100.).limit(u.cpu.unwrap_or(0.) as f32, HOT);
            let mem = w::Fig::new(bytes(u.mem), as_drawn(&u.mem_h));
            // (A row without its lines is not told of them: they move at each poll.)
            let row = |f: &w::Fig| if lines { f.clone() } else { w::Fig { line: vec![], ..f.clone() } };
            let (c, m) = (row(&cpu), row(&mem));
            f.cpu.update(cx, |e, cx| e.set(c, cx));
            f.mem.update(cx, |e, cx| e.set(m, cx));
            f.cpu_line.update(cx, |e, cx| e.set(cpu, cx));
            f.mem_line.update(cx, |e, cx| e.set(mem, cx));
            let ctrs = u.ctrs.clone().unwrap_or_default();
            f.ctrs = ctrs.iter().map(|c| {
                let e = f.ctrs.iter().find(|x| x.0 == c.name).map(|x| x.1.clone()).unwrap_or_else(|| cx.new(|_| w::Figure::new(false)));
                e.update(cx, |e, cx| e.set(w::Fig::new(c.words.clone(), vec![]), cx));
                (c.name.clone(), e)
            }).collect();
            self.figs.insert(k.clone(), f);
            let names = |u: &Usage| (u.measured(), u.cpu.is_some() || u.mem.is_some(), u.ctrs.iter().flatten().map(|c| c.name.clone()).collect::<Vec<_>>());
            round |= self.usage.get(&k).map(names) != Some(names(&u));
            self.usage.insert(k, u);
        }
        round
    }
}

// ─── The projects, the tab ───

/// The open project and every project's name, kept here for drawing
/// (ARCHITECTURE.md rule 1); told only when they changed.
pub fn sync_projects(cx: &mut App) {
    let (project, projects, guest) = {
        let p = crundi_shell::stores(cx).projects.read(cx);
        (crundi_shell::project(cx), p.list.iter().map(|p| (p.alias.clone(), p.name.clone())).collect::<Vec<_>>(), p.collaborator())
    };
    if read(cx, |s| s.project == project && s.projects == projects && s.guest == guest) { return; }
    upd(cx, |s, _| {
        // Another project: what was open in the last one closes.
        if s.project != project && !s.all { s.sel = None; }
        (s.project, s.projects, s.guest) = (project, projects, guest);
    });
    settle(cx);
}

/// The page that belongs to the state, with its log.
fn settle(cx: &mut App) {
    let e = ent(cx);
    let opened = e.update(cx, |s, cx| { let had = s.sel.clone(); let o = s.settle(); if s.sel != had { cx.notify(); } o });
    if let Some(k) = opened { read_log(&k, cx); }
}

/// The tab is on show, or not.
pub fn show(on: bool, cx: &mut App) {
    if quiet(cx, |s| std::mem::replace(&mut s.shown, on)) == on || !on { return; }
    sync_projects(cx);
    settle(cx);
    load(cx);
    // What was read before is old by now.
    if let Some(k) = read(cx, |s| s.sel.clone()) { read_log(&k, cx); }
}

/// How wide it stands (told when it is laid out).
pub fn set_shape(wide: bool, lines: bool, cx: &mut App) {
    if read(cx, |s| (s.wide, s.lines) == (wide, lines)) { return; }
    upd(cx, |s, cx| {
        // As the web's: one that no longer stands beside its list gives way to it.
        if s.wide && !wide { s.sel = None; }
        (s.wide, s.lines) = (wide, lines);
        for f in s.figs.values() { for e in [&f.cpu, &f.mem] { e.update(cx, |e, cx| e.show_line(lines, cx)); } }
        s.figures(cx);
    });
    settle(cx);
}

pub fn set_scope(all: bool, cx: &mut App) {
    if read(cx, |s| s.all == all) { return; }
    upd(cx, |s, _| { s.all = all; s.sel = None; });
    settle(cx);
}

/// Its page. What its log was is old by now: it is read again.
pub fn open(key: &str, cx: &mut App) {
    if read(cx, |s| s.svc(key).is_none()) { return; }
    upd(cx, |s, _| {
        if s.sel.as_deref() != Some(key) { s.page_scroll.set_offset(point(px(0.), px(0.))); }
        s.sel = Some(key.into());
        s.back_to = s.rows.get(key).cloned();
    });
    if read(cx, |s| !s.logs.get(key).is_some_and(|l| l.busy)) { read_log(key, cx); }
}

/// Back to the list, where the page stands alone.
pub fn back(cx: &mut App) { if read(cx, |s| !s.wide && s.sel.is_some()) { upd(cx, |s, _| s.sel = None); } }

/// Signed out: nothing of it stays.
pub fn forget(cx: &mut App) {
    upd(cx, |s, _| {
        let old = std::mem::take(s);
        *s = Store { shown: old.shown, wide: old.wide, lines: old.lines, watch: old.watch, last_url: old.last_url, n: old.n + 1, pushes: old.pushes, ..Default::default() };
    });
}

// ─── Loading ───

impl Log {
    /// Whether it is being read says nothing of its lines.
    pub fn settled(&mut self) { (self.busy, self.n) = (false, 0); }
}

fn load_error(e: &ApiError) -> w::LoadError { if kit::missing(e) { w::LoadError::Missing } else { w::LoadError::Said(kit::why(e).into()) } }

/// The services, then the forwards and (once) what the server offers for them.
pub fn load(cx: &mut App) {
    if crundi_shell::api(cx).is_none() { return; }
    // (The spinner is for a first list only: a later one is read unseen.)
    let first = read(cx, |s| s.list.is_none() && !s.loading);
    let (n, pushes, options) = quiet(cx, |s| { s.loading = true; s.n += 1; (s.n, s.pushes, s.options.is_none() || s.options_old) });
    if first { upd(cx, |_, _| ()); }
    kit::go(cx, move |api| {
        let list = kit::meant(api.get("/api/services"))?;
        // As best it can: an older server has no forwards, and the page goes without.
        let forwards = kit::meant(api.get("/api/forwards")).ok();
        let options = if options { kit::meant(api.get("/api/forwards/options")).ok() } else { None };
        Ok((list, forwards, options))
    }, move |r, cx| {
        if read(cx, |s| s.n != n) { return; }
        quiet(cx, |s| s.loading = false);
        match r {
            Err(e) => { let e = Some(load_error(&e)); if read(cx, |s| s.error != e || s.list.is_none()) { upd(cx, |s, _| s.error = e); } }
            Ok((list, forwards, options)) => {
                let list = kit::arr(&list, "services").into_iter().cloned().collect();
                let e = ent(cx);
                e.update(cx, |s, cx| {
                    let forwards = forwards.map(|f| kit::arr(&f, "forwards").into_iter().map(Fwd::of).collect::<Vec<_>>()).filter(|f| *f != s.forwards);
                    let told = s.error.is_some() || forwards.is_some() || options.as_ref().is_some_and(|o| s.options.as_ref() != Some(o));
                    s.error = None;
                    if let Some(f) = forwards { s.forwards = f; }
                    if options.is_some() { (s.options, s.options_old) = (options, false); }
                    if s.look_at_note() || told { cx.notify(); }
                });
                // A state that came while it was asked for is the later one.
                if read(cx, |s| s.pushes == pushes || s.list.is_none()) { set_list(list, cx); }
                if let Some(w) = read(cx, |s| s.watch.clone()) { w.now(cx); }
            }
        }
    });
}

/// Asks again a while after an act, with the log of the page that is open.
fn load_soon(key: String, cx: &mut App) {
    cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(AFTER_ACT).await;
        cx.update(|cx| { load(cx); if read(cx, |s| s.logs.contains_key(&key)) { read_log(&key, cx); } });
    }).detach();
}

/// The server's state push: the services as they are now.
pub fn pushed(v: &Value, cx: &mut App) {
    sync_projects(cx);
    let Some(list) = v.get("services").and_then(Value::as_array) else { return };
    // Its rows have no figures of a first moment: /api/stats brings them.
    let sig = list.iter().map(|x| ["key", "status", "tunnelPort", "tunnelEnabled", "tunnelStatus"].map(|k| kit::s(x, k)).join("|")).collect::<Vec<_>>().join(";");
    let (again, live) = quiet(cx, |s| { s.pushes += 1; (std::mem::replace(&mut s.sig, sig.clone()) != sig, s.list.is_some()) });
    if !live { return; }
    set_list(list.clone(), cx);
    // A service changed, by someone else maybe: its forward may have too.
    if again && read(cx, |s| s.shown) { load(cx); }
}

/// The services now. What was asked of one has happened once the state says
/// so, and is said then.
pub fn set_list(raw: Vec<Value>, cx: &mut App) {
    let now = w::elapsed::now_ms();
    let list: Vec<Svc> = raw.iter().map(Svc::of).collect();
    let e = ent(cx);
    let (said, logs) = e.update(cx, |s, cx| {
        let was: HashMap<String, String> = s.list.iter().flatten().map(|x| (x.key.clone(), x.status.clone())).collect();
        let (mut said, mut told) = (vec![], false);
        let mut since = HashMap::new();
        for (x, v) in list.iter().zip(&raw) {
            // A new process is a new start, whatever its uptime reads.
            let held = s.since.get(&x.key).copied().filter(|_| s.svc(&x.key).is_none_or(|o| o.pid == x.pid));
            let at = super::rules::since(held, &kit::s(v, "uptime"), now);
            if let Some(b) = s.busy.get(&x.key) && let Some(words) = b.done(x, at) { s.busy.remove(&x.key); said.push(words); told = true; }
            if let Some(at) = at.filter(|_| x.running()) { since.insert(x.key.clone(), at); }
        }
        let gone = s.busy.len();
        s.busy.retain(|k, _| list.iter().any(|x| x.key == *k));
        // (A start read a little earlier, nearer the truth, changes nothing
        // drawn: told only for one that came, went or started again.)
        let started = since.iter().any(|(k, t)| s.since.get(k).is_none_or(|o| *t > *o + 2000 || *o - *t >= 60_000)) || s.since.keys().any(|k| !since.contains_key(k));
        told |= s.busy.len() != gone || started || s.list.as_ref() != Some(&list);
        s.since = since;
        s.logs.retain(|k, _| list.iter().any(|x| x.key == *k));
        s.rows.retain(|k, _| list.iter().any(|x| x.key == *k));
        for x in &list { if !s.rows.contains_key(&x.key) { s.rows.insert(x.key.clone(), cx.focus_handle()); } }
        // A push has no CPU in it: under one, the last list's figures of the same process stay.
        s.raw = raw.into_iter().map(|v| match s.listed(&kit::s(&v, "key")) {
            Some(o) if v.get("cpuPct").is_none() && kit::s(o, "pid") == kit::s(&v, "pid") => o.clone(),
            _ => v,
        }).collect();
        // One that started, stopped or failed has a new log.
        let logs: Vec<String> = list.iter().filter(|x| s.logs.contains_key(&x.key) && Some(&x.key) == s.sel.as_ref() && was.get(&x.key) != Some(&x.status)).map(|x| x.key.clone()).collect();
        s.list = Some(list);
        told |= s.figures(cx);
        if s.look_at_note() || told { cx.notify(); }
        (said, logs)
    });
    for (text, kind) in said { kit::toast(cx, &text, kind); }
    settle(cx);
    for k in logs { read_log(&k, cx); }
}

impl Busy {
    /// Has it happened? What is said of it then.
    fn done(&self, x: &Svc, since: Option<i64>) -> Option<(String, w::Toast)> {
        let name = &x.name;
        if self.act == Act::Stop { return (!x.running()).then(|| (format!("Stopped {name}"), w::Toast::Success)); }
        // It ran again since it was asked: another process, or a start after that.
        let anew = self.was != "running" && x.running() || !x.pid.is_empty() && x.pid != self.pid || since.is_some_and(|t| t >= self.at - 1000);
        if !anew { return None; }
        Some(match (x.running(), x.failed()) {
            (true, _) => (format!("{} {name}", if self.act == Act::Start { "Started" } else { "Restarted" }), w::Toast::Success),
            (_, true) => (format!("{name} ended with an error. Its log says why."), w::Toast::Error),
            _ => (format!("{name} has ended. Its log says more."), w::Toast::Info),
        })
    }
}

/// A line as it is drawn: spread across its box, a level one is the same
/// line however many points it has. So one that only grows longer, as the
/// server's history fills (a `sleep` at 0%, the same memory), is the same
/// figure, and its leaf, the row and the list round it are not drawn again.
pub fn as_drawn(line: &[f32]) -> Vec<f32> {
    match line { [a, rest @ ..] if !rest.is_empty() && rest.iter().all(|x| x == a) => vec![*a, *a], l => l.to_vec() }
}

/// /api/stats, asked by the watch: only what changed is drawn.
pub fn ask_stats(one: w::Asked, cx: &mut App) {
    // Nothing runs: there is nothing to ask for.
    if !read(cx, |s| s.list.iter().flatten().any(|x| x.running())) { return; }
    kit::go(cx, |api| kit::meant(api.get("/api/stats")), move |r, cx| {
        // A failed one says nothing of the services: what is shown stays.
        if let Ok(v) = r { set_stats(v.get("services").cloned().unwrap_or(json!({})), cx); }
        drop(one);
    });
}

/// The figures now. The same again tells nobody.
pub fn set_stats(v: Value, cx: &mut App) -> bool {
    let e = ent(cx);
    if e.read(cx).stats.as_ref() == Some(&v) { return false; }
    e.update(cx, |s, cx| { s.stats = Some(v); if s.figures(cx) { cx.notify(); } });
    true
}

/// Its last hundred lines.
pub fn read_log(key: &str, cx: &mut App) {
    let k = key.to_string();
    let n = upd(cx, |s, _| { let l = s.logs.entry(k.clone()).or_default(); l.n += 1; l.busy = true; l.n });
    let path = format!("/api/services/{}/logs", kit::enc(&k));
    kit::go(cx, move |api| kit::meant(api.get(&path)), move |r, cx| {
        if read(cx, |s| s.logs.get(&k).is_none_or(|l| l.n != n)) { return; }
        upd(cx, |s, _| {
            let Some(l) = s.logs.get_mut(&k) else { return };
            l.busy = false;
            match r {
                Ok(v) => { l.lines = Some(kit::strs(&v, "logs")); l.error.clear(); }
                Err(e) => l.error = format!("Could not read the log: {}", kit::why(&e)),
            }
        });
    });
}

// ─── Doing things ───

/// A line over the list, until what it waits for is there.
pub fn note(text: impl Into<SharedString>, until: Until, cx: &mut App) { let text = text.into(); upd(cx, |s, _| s.note = Some(Note { text, until })); }
pub fn drop_note(cx: &mut App) { upd(cx, |s, _| s.note = None); }

/// Start, stop or start it again: "Starting" until the state says so.
pub fn act(key: &str, act: Act, cx: &mut App) {
    let Some(x) = read(cx, |s| s.svc(key).filter(|_| !s.busy.contains_key(key)).cloned()) else { return };
    let at = w::elapsed::now_ms();
    let k = x.key.clone();
    upd(cx, |s, _| s.busy.insert(k.clone(), Busy { act, at, was: x.status, pid: x.pid }));
    let path = format!("/api/services/{}/{}", kit::enc(&k), act.word());
    let k2 = k.clone();
    kit::go(cx, move |api| kit::meant(api.post(&path, &json!({}))), move |r, cx| match r {
        Ok(_) => load_soon(k2, cx),
        Err(e) => { upd(cx, |s, _| s.busy.remove(&k2)); kit::err(cx, &kit::why(&e)); }
    });
    cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(GIVE_UP).await;
        cx.update(|cx| if read(cx, |s| s.busy.get(&k).is_some_and(|b| b.at == at)) { upd(cx, |s, _| s.busy.remove(&k)); });
    }).detach();
}

pub fn open_url(url: &str, cx: &mut App) {
    let full = kit::open_url(cx, url);
    if !full.is_empty() { quiet(cx, |s| s.last_url = full); }
}
