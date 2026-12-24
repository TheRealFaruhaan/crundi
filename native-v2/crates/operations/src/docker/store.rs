//! What the Docker tab holds, and its talk with the server: the status gate,
//! a store for each view (`Held`), the disk use, the container whose page is
//! open, the job that runs. An answer that says the same tells nobody; a
//! failed one leaves what was there. The views only draw.

use super::{detail::Open, fmt, jobs::Job, kept::{self, Kept}, kit::{self, arr, s as ss, strs, t}, stats::Numbers};
use crate::shell_term::{ShellTerm, ShellViews};
use crundi_core::api::ApiError;
use crundi_widgets as w;
use gpui::*;
use serde_json::Value;
use std::{collections::HashMap, time::{Duration, Instant}};

// ─── The views ───

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum V { #[default] Containers, Stacks, Images, Volumes, Networks, Forwards, System }

impl V {
    pub const ALL: [V; 7] = [V::Containers, V::Stacks, V::Images, V::Volumes, V::Networks, V::Forwards, V::System];
    pub fn of(key: &str) -> Option<V> { V::ALL.into_iter().find(|v| v.key() == key) }
    pub fn key(self) -> &'static str { ["containers", "stacks", "images", "volumes", "networks", "forwards", "system"][self as usize] }
    pub fn label(self) -> &'static str { ["Containers", "Stacks", "Images", "Volumes", "Networks", "Forwards", "System"][self as usize] }
    /// What a server too old for it does not support.
    pub fn what(self) -> &'static str { ["the list of containers", "Compose stacks", "images", "volumes", "networks", "forwards in the Docker tab", "the engine’s details"][self as usize] }
    fn path(self) -> &'static str {
        ["/api/docker/containers?stats=1", "/api/docker/stacks", "/api/docker/images", "/api/docker/volumes", "/api/docker/networks", "/api/docker/forwards", "/api/docker/system"][self as usize]
    }
    /// How often a list that changes by itself is read again while it is looked at; the others only when asked.
    pub fn every(self) -> Option<Duration> {
        match self { V::Containers => Some(3), V::Stacks => Some(5), V::Forwards => Some(10), _ => None }.map(Duration::from_secs)
    }
}

/// The forwards on the containers' rows are read this often at most.
const FORWARDS_KEPT: Duration = Duration::from_secs(15);

// ─── A view's store ───

/// One view's list as the server gave it last (the engine: a list of one),
/// and what its filter leaves of it, worked out when either changes.
#[derive(Default)]
pub struct Held {
    pub v: V,
    pub rows: Option<Vec<Value>>,
    pub err: Option<w::LoadError>,
    pub filter: String,
    /// The rows that match, by their place.
    pub shown: Vec<usize>,
    /// Each row's keys: a page that closes gives them back.
    pub keys: HashMap<String, FocusHandle>,
    /// Loads counted: a late answer is not laid over a later one.
    pub n: u64,
    pub out: bool,
}

/// A row's own key in its view.
pub fn key_of(v: V, x: &Value) -> String {
    match v {
        V::Containers => ss(x, "id"),
        V::Images | V::Networks => { let f = ss(x, "fullId"); if f.is_empty() { ss(x, "id") } else { f } }
        V::Forwards => ss(x, "host"),
        _ => ss(x, "name"),
    }
}

/// The words a view's filter looks in.
fn hay(v: V, x: &Value, projects: &[(String, String)]) -> Vec<String> {
    let of = |ks: &[&str]| ks.iter().map(|k| ss(x, k)).collect::<Vec<_>>();
    match v {
        V::Containers => of(&["name", "image", "project", "service", "status", "state", "id"]),
        V::Stacks => of(&["name", "directory"]).into_iter().chain(arr(x, "containers").iter().map(|c| format!("{} {} {}", ss(c, "service"), ss(c, "name"), ss(c, "image")))).collect(),
        V::Images => of(&["name", "id"]).into_iter().chain(strs(x, "tags")).chain(strs(x, "usedBy")).collect(),
        V::Volumes => of(&["name", "project", "driver", "mountpoint"]).into_iter().chain(strs(x, "usedBy")).collect(),
        V::Networks => of(&["name", "driver", "subnet", "project"]).into_iter().chain(strs(x, "usedBy")).collect(),
        V::Forwards => {
            let mut h = of(&["host", "url", "port", "project", "description", "state"]);
            h.push(name_of(projects, &ss(x, "project")));
            h.push(ss(&x["container"], "name"));
            h
        }
        V::System => vec![],
    }
}

fn load_error(e: &ApiError) -> w::LoadError { if kit::missing(e) { w::LoadError::Missing } else { w::LoadError::Said(kit::why(e).into()) } }

/// Does it show the same? A container's figures count as they are read ("2.4%",
/// "24 MB"), not when they were measured.
fn same(v: V, a: &[Value], b: &[Value]) -> bool {
    if v != V::Containers { return a == b; }
    let figures = |x: &Value| x.get("stats").filter(|s| !s.is_null()).map(|s| (fmt::pct(fmt::num(s, "cpuPct")), fmt::bytes(fmt::num(s, "memory"))));
    let rest = |x: &Value| x.as_object().map(|o| o.iter().filter(|(k, _)| *k != "stats").map(|(k, v)| (k.clone(), v.clone())).collect::<Vec<_>>());
    a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x == y || (figures(x) == figures(y) && rest(x) == rest(y)))
}

impl Held {
    fn sift(&mut self, projects: &[(String, String)]) {
        self.shown = self.rows.iter().flatten().enumerate().filter(|(_, x)| fmt::matches(&self.filter, &hay(self.v, x, projects))).map(|(i, _)| i).collect();
    }

    /// An answer. True when it says something new.
    pub fn take(&mut self, r: Result<Vec<Value>, w::LoadError>, projects: &[(String, String)], mut key: impl FnMut() -> FocusHandle) -> bool {
        match r {
            Err(e) => { let new = self.err.as_ref() != Some(&e); self.err = Some(e); new }
            Ok(rows) => {
                let failed = self.err.take().is_some();
                if self.rows.as_ref().is_some_and(|old| same(self.v, old, &rows)) { return failed; }
                self.keys.retain(|k, _| rows.iter().any(|x| key_of(self.v, x) == *k));
                for x in &rows { self.keys.entry(key_of(self.v, x)).or_insert_with(&mut key); }
                self.rows = Some(rows);
                self.sift(projects);
                true
            }
        }
    }

    pub fn n(&self) -> Option<usize> { self.rows.as_ref().map(Vec::len) }
    pub fn all(&self) -> impl Iterator<Item = &Value> { self.rows.iter().flatten() }
    pub fn shown_rows(&self) -> impl Iterator<Item = &Value> { let r = self.rows.as_deref().unwrap_or_default(); self.shown.iter().filter_map(move |i| r.get(*i)) }
    pub fn row(&self, key: &str) -> Option<&Value> { self.all().find(|x| key_of(self.v, x) == key) }
}

// ─── The tab's store ───

/// What stands in the tab's place, or that it is open.
#[derive(Clone, PartialEq, Debug)]
pub enum Gate { Asking, Missing, Failed(String), Absent, Unreachable(String), Open }

pub struct Docker {
    /// The tab is the one on show.
    pub shown: bool,
    pub connected: bool,
    pub status: Option<Result<Value, w::LoadError>>,
    pub view: V,
    pub held: [Entity<Held>; 7],
    /// The disk use, measured; none while it is asked for.
    pub disk: Option<Result<Value, w::LoadError>>,
    disk_busy: bool,
    /// The container whose page is open, and what gets the keys when it closes.
    pub open: Option<Entity<Open>>,
    pub page: Option<AnyView>,
    pub back_to: Option<FocusHandle>,
    /// Containers' samples, kept while the tab lives.
    pub numbers: HashMap<String, Entity<Numbers>>,
    pub job: Option<Entity<Job>>,
    /// Every project's alias and name.
    pub projects: Vec<(String, String)>,
    pub kept: Kept,
    /// The widest of `sizes::STEPS` the tab has room for (0 under the first).
    pub step: f32,
    /// The shell's emulator, one for the tab, and its two cached leaves.
    pub shell: Option<Entity<ShellTerm>>,
    pub shell_views: Option<ShellViews>,
    pub subs: Vec<Subscription>,
    fwd_at: Option<Instant>,
    asked: u64,
    pub refs: u64,
    saving: Option<Task<()>>,
    /// What was last opened in the browser (for the driver).
    pub last_url: String,
}

struct Handle(Entity<Docker>);
impl Global for Handle {}

pub fn ent(cx: &mut App) -> Entity<Docker> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(Docker::new);
    cx.set_global(Handle(e.clone()));
    e
}
/// Change it, and tell its views.
pub fn upd<R>(cx: &mut App, f: impl FnOnce(&mut Docker) -> R) -> R { let e = ent(cx); e.update(cx, |s, cx| { let r = f(s); cx.notify(); r }) }
/// Change what no view draws.
pub fn quiet<R>(cx: &mut App, f: impl FnOnce(&mut Docker) -> R) -> R { let e = ent(cx); e.update(cx, |s, _| f(s)) }
pub fn read<R>(cx: &mut App, f: impl FnOnce(&Docker) -> R) -> R { let e = ent(cx); f(e.read(cx)) }
pub fn held(v: V, cx: &mut App) -> Entity<Held> { read(cx, |s| s.held[v as usize].clone()) }
/// Something of a view's list.
pub fn from<R>(v: V, cx: &mut App, f: impl FnOnce(&Held) -> R) -> R { let h = held(v, cx); f(h.read(cx)) }

/// A project by its name; its alias where it is not known here.
pub fn name_of(projects: &[(String, String)], alias: &str) -> String { projects.iter().find(|p| p.0 == alias && !p.1.is_empty()).map_or(alias, |p| &p.1).to_string() }

impl Docker {
    fn new(cx: &mut Context<Self>) -> Self {
        let kept = if cfg!(test) { Kept::default() } else { kept::load() };
        Docker {
            held: V::ALL.map(|v| { let filter = kept.filter.get(v.key()).cloned().unwrap_or_default(); cx.new(|_| Held { v, filter, ..Default::default() }) }),
            shown: false, connected: true, status: None, view: V::default(), disk: None, disk_busy: false, open: None, page: None, back_to: None, numbers: HashMap::new(), job: None, projects: vec![],
            kept, step: 0., shell: None, shell_views: None, subs: vec![], fwd_at: None, asked: 0, refs: 0, saving: None, last_url: String::new(),
        }
    }
    pub fn at(&self, v: V) -> &Entity<Held> { &self.held[v as usize] }
    /// Has the tab this much room of its own?
    pub fn wide(&self, from: f32) -> bool { self.step >= from }

    pub fn gate(&self) -> Gate {
        match &self.status {
            None => Gate::Asking,
            Some(Err(w::LoadError::Missing)) => Gate::Missing,
            Some(Err(w::LoadError::Said(e))) => Gate::Failed(e.to_string()),
            Some(Ok(x)) if !t(x, "installed") => Gate::Absent,
            Some(Ok(x)) if !t(x, "reachable") => Gate::Unreachable(ss(x, "error")),
            _ => Gate::Open,
        }
    }
    pub fn engine(&self) -> String { self.status.as_ref().and_then(|r| r.as_ref().ok()).map(|x| ss(x, "version")).unwrap_or_default() }

    /// How many each view has, where it is known. The stacks follow from the
    /// containers until they are read themselves.
    pub fn counts(&self, cx: &App) -> [Option<usize>; 7] {
        let mut n = V::ALL.map(|v| if v == V::System { None } else { self.at(v).read(cx).n() });
        if n[V::Stacks as usize].is_none() && let Some(rows) = &self.at(V::Containers).read(cx).rows {
            let mut p: Vec<String> = rows.iter().map(|c| ss(c, "project")).filter(|p| !p.is_empty()).collect();
            p.sort();
            p.dedup();
            n[V::Stacks as usize] = Some(p.len());
        }
        n
    }
}

/// The forwards that reach a port of this machine.
pub fn on_port<'a>(forwards: &'a Held, port: &str) -> impl Iterator<Item = &'a Value> + use<'a> { let p = port.to_string(); forwards.all().filter(move |f| !p.is_empty() && p != "0" && ss(f, "port") == p) }

// ─── The tab ───

/// Every project's name, kept here for drawing (ARCHITECTURE.md rule 1).
pub fn sync_projects(cx: &mut App) {
    let Some(stores) = crundi_shell::try_stores(cx) else { return };
    let now: Vec<(String, String)> = stores.projects.read(cx).list.iter().map(|p| (p.alias.clone(), p.name.clone())).collect();
    if read(cx, |s| s.projects == now) { return; }
    upd(cx, |s| s.projects = now.clone());
    held(V::Forwards, cx).update(cx, |h, cx| { h.sift(&now); cx.notify(); });
}

/// The tab is on show, or not. Logs stop following while nobody looks; a
/// shell is left alone, since whatever runs in it would die with it.
pub fn show(on: bool, cx: &mut App) {
    if quiet(cx, |s| std::mem::replace(&mut s.shown, on)) == on { return; }
    if !on { return super::logs::rest(cx); }
    sync_projects(cx);
    ask_status(false, cx);
}

/// Is Docker there, and does it answer? Then what is on show is read again.
pub fn ask_status(force: bool, cx: &mut App) {
    let n = quiet(cx, |s| { s.asked += 1; s.asked });
    let path = if force { "/api/docker/status?force=1" } else { "/api/docker/status" };
    kit::go(cx, move |api| kit::meant(api.get(path)), move |r, cx| {
        if read(cx, |s| s.asked != n) { return; }
        let r = r.map_err(|e| load_error(&e));
        // It answered before: one that does not get through now takes nothing away.
        let stays = matches!(r, Err(w::LoadError::Said(_))) && read(cx, |s| s.gate() == Gate::Open);
        if !stays && read(cx, |s| s.status.as_ref() != Some(&r)) { upd(cx, |s| s.status = Some(r)); }
        if read(cx, |s| s.gate() != Gate::Open || !s.shown) { return; }
        if read(cx, |s| s.open.is_some()) { super::detail::seen(cx) } else { let v = read(cx, |s| s.view); load(v, None, cx); }
    });
}

pub fn set_view(v: V, cx: &mut App) {
    super::detail::close(cx);
    if read(cx, |s| s.view == v) { return; }
    upd(cx, |s| s.view = v);
    load(v, None, cx);
}

/// Refresh, asked for by hand.
pub fn refresh(cx: &mut App) {
    if read(cx, |s| s.open.is_some()) { return super::detail::refresh(false, None, cx); }
    let v = read(cx, |s| s.view);
    if v == V::System { load_disk(cx); }
    quiet(cx, |s| s.fwd_at = None);
    load(v, None, cx);
}
/// What is on show, read again after something was done.
pub fn reload(cx: &mut App) { let v = read(cx, |s| s.view); quiet(cx, |s| s.fwd_at = None); load(v, None, cx); }

/// A view's list, read. `one`: a poll's turn, which it skips while a read is out.
pub fn load(v: V, one: Option<w::Asked>, cx: &mut App) {
    let h = held(v, cx);
    if one.is_some() && h.read(cx).out { return; }
    if read(cx, |s| s.gate() != Gate::Open) || crundi_shell::api(cx).is_none() { return; }
    let n = h.update(cx, |h, _| { h.out = true; h.n += 1; h.n });
    if v == V::Forwards { quiet(cx, |s| s.fwd_at = Some(Instant::now())); }
    if v == V::Containers { load_forwards(cx); }
    if v == V::System && read(cx, |s| s.disk.is_none()) { load_disk(cx); }
    kit::go(cx, move |api| kit::meant(api.get(v.path())), move |r, cx| {
        drop(one);
        if h.read(cx).n != n { return; }
        let r = r.map(|d| if v == V::System { d.get("engine").filter(|e| !e.is_null()).cloned().into_iter().collect() } else { arr(&d, v.key()).into_iter().cloned().collect() }).map_err(|e| load_error(&e));
        let projects = read(cx, |s| s.projects.clone());
        h.update(cx, |h, cx| { h.out = false; let new = h.take(r, &projects, || cx.focus_handle()); if new { cx.notify(); } });
    });
}

/// Crundi's forwards, for the containers' rows and ports: every 15 s at most.
pub fn load_forwards(cx: &mut App) { if read(cx, |s| s.fwd_at.is_none_or(|t| t.elapsed() >= FORWARDS_KEPT)) { load(V::Forwards, None, cx); } }

/// The disk use. Docker walks every layer for it.
pub fn load_disk(cx: &mut App) {
    if quiet(cx, |s| std::mem::replace(&mut s.disk_busy, true)) { return; }
    upd(cx, |s| s.disk = None);
    kit::go(cx, |api| kit::meant(api.get("/api/docker/system/df")), |r, cx| upd(cx, |s| { s.disk_busy = false; s.disk = Some(r.map(|d| d.get("disk").cloned().unwrap_or_default()).map_err(|e| load_error(&e))); }));
}

/// What was measured is not so any more.
pub fn forget_disk(cx: &mut App) { if read(cx, |s| s.disk.is_some()) { upd(cx, |s| s.disk = None); } }

pub fn set_filter(v: V, words: &str, cx: &mut App) {
    let projects = read(cx, |s| s.projects.clone());
    let new = held(v, cx).update(cx, |h, cx| { if h.filter == words { return false; } h.filter = words.into(); h.sift(&projects); cx.notify(); true });
    if new { keep(cx, |k| if words.is_empty() { k.filter.remove(v.key()); } else { k.filter.insert(v.key().into(), words.into()); }); }
}

/// Remember it on this PC, written once the changing rests.
pub fn keep(cx: &mut App, f: impl FnOnce(&mut Kept)) {
    quiet(cx, |s| f(&mut s.kept));
    if cfg!(test) { return; }
    let task = cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(Duration::from_millis(400)).await;
        let k = cx.update(|cx| read(cx, |s| s.kept.clone()));
        cx.background_executor().spawn(async move { kept::save(&k) }).await;
    });
    quiet(cx, |s| s.saving = Some(task));
}

/// How wide it stands (told when it is laid out).
pub fn set_width(width: Pixels, cx: &mut App) {
    let step = super::sizes::STEPS.into_iter().filter(|s| f32::from(width) >= *s).last().unwrap_or(0.);
    if read(cx, |s| s.step != step) { upd(cx, |s| s.step = step); }
}

/// The socket is back. The server dropped our streams with the old one: the
/// shell is over, shown or not (it looked alive before).
pub fn linked(cx: &mut App) {
    if let Some(t) = read(cx, |s| s.shell.clone()) { t.update(cx, |t, cx| t.dropped(cx)); }
    super::logs::again(cx);
    if read(cx, |s| s.shown) { ask_status(false, cx); }
}

/// Signed out: nothing of it stays but what is this PC's.
pub fn forget(cx: &mut App) {
    super::detail::close(cx);
    let e = ent(cx);
    e.update(cx, |s, cx| {
        let old = std::mem::replace(s, Docker::new(cx));
        // The views hold on to these.
        s.held = old.held;
        for (v, h) in V::ALL.into_iter().zip(&s.held) { h.update(cx, |h, cx| { *h = Held { v, filter: std::mem::take(&mut h.filter), n: h.n + 1, ..Default::default() }; cx.notify(); }); }
        (s.shown, s.kept, s.step, s.shell, s.shell_views, s.subs, s.asked, s.refs) = (old.shown, old.kept, old.step, old.shell, old.shell_views, old.subs, old.asked + 1, old.refs);
        cx.notify();
    });
}

pub fn open_url(url: &str, cx: &mut App) { let u = kit::open_url(cx, url); quiet(cx, |s| s.last_url = u); }
