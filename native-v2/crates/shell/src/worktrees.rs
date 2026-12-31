//! The worktrees under each project (docs/build/next-4.md B, C, E): what the rail, the narrow rail's menu, the top
//! bar's switcher and an opened worktree read. The rules are core's (`crundi_core::worktrees`); this holds them for
//! the window and asks the server, only while rows are on screen, never on a timer (next-4.md B "No polling").
//!
//! Without the server's `worktrees` capability, or for a collaborator, nothing is asked and nothing extra is shown.

use crundi_core::{store, worktrees::{self as wt, Asker, Kind, List, Plan}};
use gpui::*;
use serde_json::Value;
use std::collections::HashSet;

#[derive(Default)]
pub struct Worktrees {
    asker: Asker,
    /// Open under their project in the rail (kept on this device).
    open: HashSet<String>,
    /// Groups opened (closed at first, not kept): (project, kind).
    groups: HashSet<(String, Kind)>,
    loaded: bool,
}

pub(crate) struct Handle(pub(crate) Entity<Worktrees>);
impl Global for Handle {}

/// The store (made on first use).
pub fn store(cx: &mut App) -> Entity<Worktrees> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(|_| { let mut w = Worktrees::default(); w.load(); w });
    cx.set_global(Handle(e.clone()));
    e
}

/// The worktree `alias` of `project` can still be used, as its project's list says (F71, F76): false when the list
/// was read and holds it no more, or holds it with its folder gone; true while the list is not read.
pub fn here(project: &str, alias: &str, cx: &mut App) -> bool {
    wt::usable(store(cx).read(cx).list(project), alias)
}

/// Whether worktrees are shown at all: the server has them and the one signed in is the owner.
pub fn on(cx: &App) -> bool {
    crate::caps::has(cx, wt::CAP) == Some(true) && !crate::collaborator(cx)
}

impl Worktrees {
    fn load(&mut self) {
        if self.loaded { return; }
        self.loaded = true;
        self.open = store::load().wt_open.into_iter().collect();
    }
    /// The project's rows are open under it (the arrow).
    pub fn is_open(&self, project: &str) -> bool { self.open.contains(project) }
    pub fn group_open(&self, project: &str, kind: Kind) -> bool { self.groups.contains(&(project.to_string(), kind)) }
    pub fn list(&self, project: &str) -> Option<&List> { self.asker.lists.get(project) }
    pub fn error(&self, project: &str) -> Option<&str> { self.asker.errors.get(project).map(String::as_str) }
    /// A worktree by its alias, if its project's list was read.
    pub fn find(&self, alias: &str) -> Option<&wt::Worktree> {
        self.asker.lists.values().flat_map(|l| l.worktrees.iter()).find(|w| w.alias == alias)
    }
    /// What the top bar says after the project: the branch, else the short commit ("" until its list is read).
    pub fn branch_of(&self, alias: &str) -> String { self.find(alias).map(|w| w.name.clone()).unwrap_or_default() }
}

/// What the test driver reads: the arrows open, each list read (its rows' aliases) and each error.
pub fn props(cx: &mut App) -> Value {
    let s = store(cx);
    let w = s.read(cx);
    let mut open: Vec<&String> = w.open.iter().collect();
    open.sort();
    let lists: serde_json::Map<String, Value> = w.asker.lists.iter().map(|(p, l)| (p.clone(), serde_json::json!(l.worktrees.iter().map(|t| t.alias.clone()).collect::<Vec<_>>()))).collect();
    // Each row's dot as the rail draws it (only those that have one).
    let pr = crate::stores(cx).projects.read(cx);
    let dots: serde_json::Map<String, Value> = w.asker.lists.values().flat_map(|l| l.worktrees.iter()).filter_map(|t| { let d = pr.folder_dot(&t.alias); (!d.is_empty()).then(|| (t.alias.clone(), Value::from(d))) }).collect();
    // Each group's dot (the strongest of its rows), "<project>:<group>".
    let mut group_dots = serde_json::Map::new();
    for (p, l) in &w.asker.lists {
        for k in [Kind::Factory, Kind::Collaborator, Kind::Worker] {
            let d = crate::rail::strongest(l.worktrees.iter().filter(|t| t.kind == k).map(|t| pr.folder_dot(&t.alias)));
            if !d.is_empty() { group_dots.insert(format!("{p}:{}", k.group()), Value::from(d)); }
        }
    }
    serde_json::json!({ "on": on(cx), "open": open, "lists": lists, "dots": dots, "groupDots": group_dots, "errors": w.asker.errors, "groups": w.groups.iter().map(|(p, k)| format!("{p}:{}", k.group())).collect::<Vec<_>>() })
}

/// Send what the asker says to ask; each answer comes back to it.
fn send(asks: Vec<wt::Ask>, cx: &mut App) {
    for wt::Ask { project, path } in asks {
        crate::call(cx, move |api| api.get(&path), move |r, cx| {
            let s = store(cx);
            let projects = crate::stores(cx).projects.clone();
            let (open, home, wt_open) = { let p = projects.read(cx); (p.open.clone(), p.open_parent().to_string(), p.open_is_worktree()) };
            let name = s.read(cx).find(&open).map(|t| t.name.clone());
            let read = r.is_ok();
            // The names as they were, for a menu whose worktree goes in this read (F71).
            let names: std::collections::HashMap<String, String> = s.read(cx).list(&project).map(|l| l.worktrees.iter().map(|t| (t.alias.clone(), t.name.clone())).collect()).unwrap_or_default();
            let next = s.update(cx, |w, cx| {
                let r = r.map_err(|e| if e.contains("Not supported") { "This server does not list worktrees".to_string() } else { e });
                let (changed, next) = w.asker.took(&project, r);
                if changed { cx.notify(); }
                next
            });
            // The worktree open here was removed elsewhere: its project opens, and it says so (next-4.md E).
            let left = read && wt_open && home == project && s.read(cx).list(&project).is_some_and(|l| wt::open_gone(l, &open));
            if left {
                s.update(cx, |w, _| w.asker.gone(&open));
                projects.update(cx, |p, cx| p.pick(&project, cx));
                let what = name.map(|n| format!("The worktree {n}")).unwrap_or_else(|| "The worktree open here".to_string());
                let pname = projects.read(cx).open_name();
                crate::toast(cx, format!("{what} is no longer there: {pname} is open"), crundi_widgets::Toast::Info);
            }
            if read { crate::wt_menu::went(&project, &names, if left { open.as_str() } else { "" }, cx); crate::wt_menu::redraw(&project, cx); }
            send(next, cx);
        });
    }
}

/// Rows of `project` came on screen, or left it (the rail's rows, the narrow rail's menu, the top bar's switcher).
pub fn show(project: &str, shown: bool, cx: &mut App) {
    if shown && !on(cx) { return; }
    let s = store(cx);
    let asks = s.update(cx, |w, _| w.asker.show(project, shown));
    send(asks, cx);
}

/// The arrow: open or close the rows under a project (kept on this device). Opened, they are read.
pub fn toggle(project: &str, cx: &mut App) {
    store(cx).update(cx, |w, cx| {
        w.load();
        if !w.open.remove(project) { w.open.insert(project.to_string()); }
        let mut keep: Vec<String> = w.open.iter().cloned().collect();
        keep.sort();
        store::update(|x| x.wt_open = keep);
        cx.notify();
    });
}

/// Open or close a group's rows.
pub fn toggle_group(project: &str, kind: Kind, cx: &mut App) {
    store(cx).update(cx, |w, cx| {
        let k = (project.to_string(), kind);
        if !w.groups.remove(&k) { w.groups.insert(k); }
        cx.notify();
    });
}

/// The live event `worktrees` { project, rev, worktree?, count? }: `worktree` names the one that changed (only it is
/// read again); `count`, its worktrees now: a project whose list was never read takes its arrow from it, nothing read.
pub fn event(v: &Value, cx: &mut App) {
    if !on(cx) { return; }
    let project = v.get("project").and_then(Value::as_str).unwrap_or("").to_string();
    let rev = v.get("rev").and_then(Value::as_str).unwrap_or("").to_string();
    let one = v.get("worktree").and_then(Value::as_str).map(str::to_string);
    let s = store(cx);
    if let Some(n) = v.get("count").and_then(Value::as_u64) {
        if s.read(cx).list(&project).is_none() {
            let projects = crate::stores(cx).projects.clone();
            projects.update(cx, |p, cx| { p.set_worktree_count(&project, n as usize, cx); });
        }
    }
    let asks = s.update(cx, |w, _| w.asker.event(&project, &rev, one.as_deref()));
    send(asks, cx);
}

/// A worktree's menu opens: that one is read again; the open menu is drawn again when it lands (F50).
pub fn read_one(project: &str, alias: &str, cx: &mut App) {
    if !on(cx) { return; }
    let s = store(cx);
    let asks = s.update(cx, |w, _| w.asker.one(project, alias));
    send(asks, cx);
}

/// The window came back: what is shown is asked again, quietly.
pub fn back(cx: &mut App) {
    if !on(cx) { return; }
    let s = store(cx);
    let asks = s.update(cx, |w, _| w.asker.back());
    send(asks, cx);
}

/// The worktree `alias` was removed here or found gone: no read names it again (F97).
pub fn gone(alias: &str, cx: &mut App) { store(cx).update(cx, |w, _| w.asker.gone(alias)); }

/// Signed out or in again: nothing held.
pub fn reset(cx: &mut App) {
    store(cx).update(cx, |w, cx| { w.asker.reset(); cx.notify(); });
}

/// After a change from here: the server's event reads it again too; this does not wait for it.
fn changed(project: &str, cx: &mut App) {
    let s = store(cx);
    let asks = s.update(cx, |w, _| w.asker.event(project, "", None));
    send(asks, cx);
}

/// What the server answered an act: Ok, or its words (and the whole answer, for `stale` and its new list).
pub type Done = Box<dyn FnOnce(Result<Value, (String, Value)>, &mut App)>;

fn post(body: Value, project: String, cx: &mut App, done: Done) {
    // Its refusals come as 409 with the whole answer (`code`, `preview`): read raw, so the body is kept.
    let bytes = body.to_string().into_bytes();
    // A removal: once it went, the worktree is named in no read again (F97).
    let removing = (body.get("act").and_then(Value::as_str) == Some("remove")).then(|| body.get("alias").and_then(Value::as_str).unwrap_or("").to_string());
    let Some(api) = crate::api(cx) else { return done(Err(("Not signed in".to_string(), Value::Null)), cx) };
    crate::run(cx, move || api.send_raw("POST", wt::DO, "application/json", &bytes), move |r, cx| {
        let r = match r {
            Err(e) => Err((e.to_string(), Value::Null)),
            Ok((0, _)) => Err(("The server did not answer".to_string(), Value::Null)),
            Ok((status, text)) => {
                let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
                if v.get("ok").and_then(Value::as_bool) == Some(true) { Ok(v) } else {
                    let words = v.get("error").and_then(Value::as_str).map(str::to_string)
                        .unwrap_or_else(|| if status == 404 { "This server does not list worktrees".into() } else { format!("The server answered {status}") });
                    Err((words, v))
                }
            }
        };
        if r.is_ok() && let Some(a) = removing.as_deref().filter(|a| !a.is_empty()) { gone(a, cx); }
        if r.is_ok() || r.as_ref().err().is_some_and(|(_, v)| v.get("code").and_then(Value::as_str) == Some("stale")) { changed(&project, cx); }
        done(r, cx);
    });
}

/// New worktree…: a branch (new or existing), from `from` (HEAD when empty).
pub fn create(project: &str, branch: &str, from: Option<&str>, cx: &mut App, done: Done) {
    post(wt::create(project, branch, from), project.to_string(), cx, done)
}

/// Clean up: `git worktree prune` (`force`: the gone ones with commits only in them too).
pub fn prune(project: &str, force: Vec<String>, cx: &mut App, done: Done) {
    post(wt::prune(project, &force), project.to_string(), cx, done)
}

/// What Remove would do.
pub fn plan(alias: &str, cx: &mut App, done: impl FnOnce(Result<Plan, String>, &mut App) + 'static) {
    let path = wt::remove_path(alias);
    crate::call(cx, move |api| api.get(&path), move |r, cx| done(match r {
        Ok(v) if v.get("ok").and_then(Value::as_bool) == Some(true) => Ok(Plan::read(&v)),
        Ok(v) => Err(v.get("error").and_then(Value::as_str).unwrap_or("It could not be read").to_string()),
        Err(e) => Err(e),
    }, cx));
}

/// Remove a worktree of `project`, as the plan listed it, with the person's choice for the branch.
pub fn remove(project: &str, alias: &str, plan: &Plan, delete_branch: bool, cx: &mut App, done: Done) {
    post(plan.body(alias, delete_branch), project.to_string(), cx, done)
}

