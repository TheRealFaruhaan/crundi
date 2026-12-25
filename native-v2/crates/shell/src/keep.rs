//! Projects kept live, and let go (docs/build/redesign-8-2.md 3.3, 7.2): the
//! shell's side of `crundi_core::keep`. Everything is by project, never by
//! "the open one": a project with a panel in a window of its own counts as
//! open too (docs/build/redesign-8-windows.md 3.6), so the open ones are a
//! list.
//!
//! - [set_open] after a switch (and when a panel window opens or closes),
//!   [set_busy] when what runs in a project changed: then the plan is worked
//!   out again, and what it lets go is released.
//! - [on_release]: an area drops what it holds of a project.
//! - [Kept]: a panel's last answer, by project; it empties itself on release.
//! - One timer, at the moment the plan names; none when nothing expires.

use crundi_core::keep::{self, Busy, Entry};
use gpui::*;
use std::{cell::RefCell, collections::{HashMap, HashSet}, rc::{Rc, Weak}, time::Instant};

type Hook = Rc<dyn Fn(&str, &mut App) -> bool>;

#[derive(Default)]
struct Keeper {
    entries: Vec<Entry>,
    /// The areas' hooks; one that answers false is gone (a dropped Kept).
    hooks: Vec<Hook>,
    /// The one timer, and the moment it is for.
    timer: Option<(Instant, Task<()>)>,
    /// What the state says runs in each kept project, and the projects with an unsaved edit (Working).
    ran: HashMap<String, Busy>,
    unsaved: HashSet<String>,
}
impl Global for Keeper {}

/// An area drops what it holds of a project when it is let go.
pub fn on_release(cx: &mut App, f: impl Fn(&str, &mut App) + 'static) {
    cx.default_global::<Keeper>().hooks.push(Rc::new(move |p, cx| { f(p, cx); true }));
}

/// The projects kept, the open ones first.
pub fn kept(cx: &App) -> Vec<String> {
    cx.try_global::<Keeper>().map(|k| keep::order(&k.entries, Instant::now()).0).unwrap_or_default()
}

/// The projects open now (the main window's, and any with a panel window).
pub fn open(cx: &App) -> Vec<String> {
    cx.try_global::<Keeper>().map(|k| k.entries.iter().filter(|e| e.open).map(|e| e.project.clone()).collect()).unwrap_or_default()
}

/// The projects with a panel in a window of its own (the workbench's
/// window.rs): open as long as it is, whichever the main window shows.
#[derive(Default)]
struct Windowed(Vec<String>);
impl Global for Windowed {}

/// The panel windows' projects changed: the main window's project and these
/// are the open ones now (worked out again only on a change).
pub fn set_windowed(cx: &mut App, projects: Vec<String>) {
    if cx.try_global::<Windowed>().is_some_and(|w| w.0 == projects) { return; }
    cx.set_global(Windowed(projects));
    let main = crate::project(cx);
    set_open(cx, if main.is_empty() { vec![] } else { vec![main] });
}

/// The projects shown now (the main window's; the panel windows' are added).
/// One no longer shown is left now (its time starts); one never seen is
/// added. The live link's streams come back in this order after a reconnect.
pub fn set_open(cx: &mut App, mut open: Vec<String>) {
    for p in cx.try_global::<Windowed>().map(|w| w.0.clone()).unwrap_or_default() { if !open.contains(&p) { open.push(p); } }
    let now = Instant::now();
    {
        let k = cx.default_global::<Keeper>();
        for e in k.entries.iter_mut() {
            let on = open.contains(&e.project);
            if e.open && !on { e.left_at = now; }
            e.open = on;
        }
        for p in &open {
            if !p.is_empty() && !k.entries.iter().any(|e| e.project == *p) { k.entries.push(Entry { project: p.clone(), busy: Busy::Idle, left_at: now, open: true }); }
        }
    }
    if let Some(l) = cx.try_global::<crate::StoresHandle>().and_then(|h| h.0.session.read(cx).live()) { l.set_open(open); }
    // A project just added: what runs in it, from the last state.
    if let Some(st) = crate::try_stores(cx) { from_state(&st, cx); }
    replan(cx);
}

/// What runs in a kept project now. Falling idle while not open starts its
/// time then. A project not kept is not added (one never opened costs nothing).
pub fn set_busy(cx: &mut App, project: &str, busy: Busy) {
    if mark(cx, project, busy, Instant::now()) { replan(cx); }
}

fn mark(cx: &mut App, project: &str, busy: Busy, now: Instant) -> bool {
    let k = cx.default_global::<Keeper>();
    match k.entries.iter_mut().find(|e| e.project == project) {
        Some(e) if e.busy != busy => { if busy == Busy::Idle && !e.open { e.left_at = now; } e.busy = busy; true }
        _ => false,
    }
}

/// The event stream's state changed: what runs in each kept project, from
/// it (the state has every project's), with an unsaved edit as Working.
/// The plan is worked out again only when that changed something.
pub fn from_state(stores: &crate::Stores, cx: &mut App) {
    let projects: Vec<String> = cx.default_global::<Keeper>().entries.iter().map(|e| e.project.clone()).collect();
    let p = stores.projects.read(cx);
    let ran: HashMap<String, Busy> = projects.iter().map(|a| (a.clone(), keep::busy(a, &p.terminals, p.services(), p.factory_runs()))).collect();
    cx.default_global::<Keeper>().ran = ran;
    refresh(cx);
}

/// A project has an edit not saved (Files): it counts as Working until saved
/// or dropped, so it is never let go with it.
pub fn set_unsaved(cx: &mut App, project: &str, on: bool) {
    let k = cx.default_global::<Keeper>();
    let changed = if on { k.unsaved.insert(project.to_string()) } else { k.unsaved.remove(project) };
    if changed { refresh(cx); }
}

fn refresh(cx: &mut App) {
    let now = Instant::now();
    let k = cx.default_global::<Keeper>();
    let want: Vec<(String, Busy)> = k.entries.iter().map(|e| {
        let b = if k.unsaved.contains(&e.project) { Busy::Working } else { k.ran.get(&e.project).copied().unwrap_or_default() };
        (e.project.clone(), b)
    }).collect();
    let mut changed = false;
    for (p, b) in want { changed |= mark(cx, &p, b, now); }
    if changed { replan(cx); }
}

/// The plan worked out again: what it lets go is released; the timer is
/// armed for the moment it names (or dropped).
pub fn replan(cx: &mut App) { replan_at(cx, Instant::now()); }

pub(crate) fn replan_at(cx: &mut App, now: Instant) {
    let p = keep::plan(&cx.default_global::<Keeper>().entries, now);
    for project in &p.let_go { release(cx, project); }
    let k = cx.default_global::<Keeper>();
    match p.next {
        None => k.timer = None,
        Some(at) if k.timer.as_ref().is_some_and(|t| t.0 == at) => {}
        Some(at) => {
            let wait = at.saturating_duration_since(Instant::now());
            let t = cx.background_executor().timer(wait);
            let task = cx.spawn(async move |cx: &mut AsyncApp| { t.await; let _ = cx.update(|cx| { cx.default_global::<Keeper>().timer = None; replan(cx); }); });
            cx.default_global::<Keeper>().timer = Some((at, task));
        }
    }
}

/// Let a project go: every area drops what it holds of it.
pub fn release(cx: &mut App, project: &str) {
    { let k = cx.default_global::<Keeper>(); k.entries.retain(|e| e.project != project); k.ran.remove(project); }
    let hooks = std::mem::take(&mut cx.default_global::<Keeper>().hooks);
    let alive: Vec<Hook> = hooks.into_iter().filter(|h| h(project, cx)).collect();
    let k = cx.default_global::<Keeper>();
    let added = std::mem::take(&mut k.hooks);
    k.hooks = alive;
    k.hooks.extend(added);
}

/// Everything goes (sign-out, another server).
pub fn release_all(cx: &mut App) {
    let all: Vec<String> = cx.default_global::<Keeper>().entries.iter().map(|e| e.project.clone()).collect();
    for p in all { release(cx, &p); }
    let k = cx.default_global::<Keeper>();
    k.entries.clear();
    k.ran.clear();
    k.unsaved.clear();
    k.timer = None;
}

/// A panel's last answer, by project: taken back when its project is
/// opened again, emptied when the project is let go.
pub struct Kept<T: 'static> { by: Rc<RefCell<HashMap<String, T>>> }

impl<T: 'static> Clone for Kept<T> { fn clone(&self) -> Self { Kept { by: self.by.clone() } } }

impl<T: 'static> Kept<T> {
    pub fn new(cx: &mut App) -> Self {
        let by: Rc<RefCell<HashMap<String, T>>> = Rc::default();
        let w: Weak<RefCell<HashMap<String, T>>> = Rc::downgrade(&by);
        cx.default_global::<Keeper>().hooks.push(Rc::new(move |p, _| match w.upgrade() { Some(b) => { b.borrow_mut().remove(p); true } None => false }));
        Kept { by }
    }
    pub fn put(&self, project: &str, v: T) { self.by.borrow_mut().insert(project.to_string(), v); }
    pub fn take(&self, project: &str) -> Option<T> { self.by.borrow_mut().remove(project) }
    pub fn has(&self, project: &str) -> bool { self.by.borrow().contains_key(project) }
    pub fn with<R>(&self, project: &str, f: impl FnOnce(Option<&T>) -> R) -> R { f(self.by.borrow().get(project)) }
}

impl<T: Clone + 'static> Kept<T> {
    pub fn get(&self, project: &str) -> Option<T> { self.by.borrow().get(project).cloned() }
}

#[cfg(test)]
mod tests {
    use super::{kept, on_release, open, release_all, replan_at, set_busy, set_open, Keeper, Kept};
    use crundi_core::keep::{Busy, KEPT_IDLE_FOR};
    use gpui::{App, TestAppContext};
    use std::{cell::RefCell, rc::Rc, time::{Duration, Instant}};

    fn hooks(cx: &mut App) -> usize { cx.default_global::<Keeper>().hooks.len() }

    #[gpui::test]
    fn kept_by_project_and_let_go(cx: &mut TestAppContext) {
        cx.update(|cx| {
            let gone = Rc::new(RefCell::new(Vec::<String>::new()));
            let g = gone.clone();
            on_release(cx, move |p, _| g.borrow_mut().push(p.to_string()));
            let k: Kept<u32> = Kept::new(cx);
            set_open(cx, vec!["a".into()]);
            k.put("a", 1);
            set_open(cx, vec!["b".into()]);
            k.put("b", 2);
            assert_eq!(kept(cx), vec!["b", "a"], "the open one first, then the one just left");
            assert_eq!(open(cx), vec!["b"]);
            // A panel window: two open at once.
            set_open(cx, vec!["b".into(), "a".into()]);
            assert_eq!(open(cx), vec!["a", "b"]);
            set_open(cx, vec!["b".into()]);
            // Busy keeps it past its time; idle again starts its time then.
            set_busy(cx, "a", Busy::Working);
            replan_at(cx, Instant::now() + KEPT_IDLE_FOR + Duration::from_secs(60));
            assert!(gone.borrow().is_empty(), "a working project is kept");
            set_busy(cx, "a", Busy::Idle);
            assert!(cx.default_global::<Keeper>().timer.is_some(), "one timer for its time");
            replan_at(cx, Instant::now() + KEPT_IDLE_FOR + Duration::from_secs(1));
            assert_eq!(*gone.borrow(), vec!["a"]);
            assert_eq!((k.get("a"), k.get("b")), (None, Some(2)), "Kept emptied itself of it");
            assert!(cx.default_global::<Keeper>().timer.is_none(), "nothing left to expire: no timer");
            // A dropped Kept's hook goes at the next release.
            let n = hooks(cx);
            drop(k);
            release_all(cx);
            assert_eq!(hooks(cx), n - 1);
            assert_eq!(*gone.borrow(), vec!["a", "b"]);
            assert!(kept(cx).is_empty());
        });
    }
}
