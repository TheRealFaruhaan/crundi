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
use std::{cell::RefCell, collections::HashMap, rc::{Rc, Weak}, time::Instant};

type Hook = Rc<dyn Fn(&str, &mut App) -> bool>;

#[derive(Default)]
struct Keeper {
    entries: Vec<Entry>,
    /// The areas' hooks; one that answers false is gone (a dropped Kept).
    hooks: Vec<Hook>,
    /// The one timer, and the moment it is for.
    timer: Option<(Instant, Task<()>)>,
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

/// The projects shown now. One no longer shown is left now (its time
/// starts); one never seen is added. The live link's streams come back in
/// this order after a reconnect.
pub fn set_open(cx: &mut App, open: Vec<String>) {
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
    replan(cx);
}

/// What runs in a kept project now. Falling idle while not open starts its
/// time then. A project not kept is not added (one never opened costs nothing).
pub fn set_busy(cx: &mut App, project: &str, busy: Busy) {
    let now = Instant::now();
    let changed = {
        let k = cx.default_global::<Keeper>();
        match k.entries.iter_mut().find(|e| e.project == project) {
            Some(e) if e.busy != busy => { if busy == Busy::Idle && !e.open { e.left_at = now; } e.busy = busy; true }
            _ => false,
        }
    };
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
    cx.default_global::<Keeper>().entries.retain(|e| e.project != project);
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
    k.timer = None;
}

/// A panel's last answer, by project: taken back when its project is
/// opened again, emptied when the project is let go.
pub struct Kept<T: 'static> { by: Rc<RefCell<HashMap<String, T>>> }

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
