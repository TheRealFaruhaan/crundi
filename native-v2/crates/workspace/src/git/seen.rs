//! Which of Git's screens are on show (docs/build/redesign-8-4a.md 11.1): its
//! tab, its panels, its diffs in windows. Each says for itself; a store is
//! asked by itself only while one of its screens is seen, and Crundi's window
//! is the active one.

use super::store::GitStore;
use crundi_workbench as wb;
use gpui::*;
use std::rc::Rc;

/// Whether a screen shows, and whether its window is the active one; None: it is gone.
type Look = Rc<dyn Fn(&mut App) -> Option<(bool, bool)>>;

#[derive(Default)]
struct Seen { list: Vec<(WeakEntity<GitStore>, Look)>, _subs: Vec<Subscription>, bench: Option<(EntityId, Subscription)>, waits: bool }
impl Global for Seen {}

/// Another screen over a store. `look` is asked again whenever what is on show may have changed.
pub fn join(store: &Entity<GitStore>, l: impl Fn(&mut App) -> Option<(bool, bool)> + 'static, cx: &mut App) {
    if !cx.has_global::<Seen>() {
        let st = crundi_shell::stores(cx);
        let subs = vec![cx.observe(&st.nav, |_, cx| look(cx)), cx.observe(&st.session, |_, cx| look(cx)), cx.observe(&st.projects, |_, cx| look(cx))];
        cx.set_global(Seen { _subs: subs, ..Default::default() });
    }
    cx.global_mut::<Seen>().list.push((store.downgrade(), Rc::new(l)));
    look(cx);
}

/// Look again, once what is under way is done: the Workbench may be the one that makes or drops the panel.
pub fn look(cx: &mut App) {
    if !cx.has_global::<Seen>() || std::mem::replace(&mut cx.global_mut::<Seen>().waits, true) { return; }
    cx.defer(now);
}

fn now(cx: &mut App) {
    cx.global_mut::<Seen>().waits = false;
    // The Workbench is made when it is first shown.
    if let Some(w) = wb::workbench(cx) && cx.global::<Seen>().bench.as_ref().map(|(id, _)| *id) != Some(w.entity_id()) {
        let sub = cx.observe(&w, |_, cx| look(cx));
        cx.global_mut::<Seen>().bench = Some((w.entity_id(), sub));
    }
    let on = super::store::online(cx);
    let list = cx.global::<Seen>().list.clone();
    let mut by: Vec<(EntityId, bool, bool)> = vec![];
    let mut gone = vec![];
    for (i, (s, l)) in list.iter().enumerate() {
        let (Some(s), Some((shown, active))) = (s.upgrade(), l(cx)) else { gone.push(i); continue };
        let (shown, id) = (shown && on, s.entity_id());
        match by.iter_mut().find(|b| b.0 == id) { Some(b) => { b.1 |= shown; b.2 |= shown && active; } None => by.push((id, shown, shown && active)) }
    }
    let mut i = 0;
    cx.global_mut::<Seen>().list.retain(|_| { i += 1; !gone.contains(&(i - 1)) });
    // (Every store there is: one that lost its last screen is told too.)
    for s in super::store::all(cx) {
        let (_, shown, active) = by.iter().find(|b| b.0 == s.entity_id()).copied().unwrap_or((s.entity_id(), false, false));
        GitStore::show(&s, shown, active, cx);
    }
}

/// Git's tab, of this project.
pub fn tab(project: &str, cx: &App) -> bool { crundi_shell::project(cx) == project && crundi_shell::stores(cx).nav.read(cx).tab == "git" }
/// Its panel: in the Workbench's layout, and no other panel over it in full screen; or in a window of its own.
pub fn panel(project: &str, cx: &App) -> bool {
    match wb::place_of(cx, project, KEY) {
        wb::Place::None => false,
        wb::Place::Window(_) => true,
        wb::Place::Workbench => crundi_shell::project(cx) == project && crundi_shell::stores(cx).nav.read(cx).tab == "workbench" && wb::workbench(cx).is_some_and(|w| w.read(cx).full().is_none_or(|k| k == KEY)),
    }
}
pub const KEY: &str = "panel:git";
/// Its project is on show: the main window's (its tab, its workbench), or one
/// whose Git panel has a window of its own (redesign-8-windows 3.6: a panel
/// asks its own project, never only the open one).
pub fn project_shown(project: &str, cx: &App) -> bool { crundi_shell::project(cx) == project || matches!(wb::place_of(cx, project, KEY), wb::Place::Window(_)) }

#[cfg(test)]
mod tests {
    use super::{super::{poll::EVERY, screen::Git, store}, *};
    use core::prelude::v1::test;
    use gpui::{TestAppContext, VisualTestContext};
    use serde_json::json;
    use std::{io::{BufRead, BufReader, Read, Write}, sync::{Arc, Mutex}, time::Duration};

    /// A server on this machine: the calls it got; `rev` is where its repository is.
    #[derive(Clone)]
    struct Fake { base: String, calls: Arc<Mutex<Vec<String>>>, rev: Arc<Mutex<String>> }
    impl Fake {
        fn start() -> Fake {
            let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let f = Fake { base: format!("http://{}", l.local_addr().unwrap()), calls: Default::default(), rev: Arc::new(Mutex::new("r1".into())) };
            let f2 = f.clone();
            std::thread::spawn(move || for c in l.incoming() {
                let Ok(mut c) = c else { return };
                let f = f2.clone();
                std::thread::spawn(move || {
                    let mut lines = BufReader::new(c.try_clone().unwrap());
                    let (mut first, mut len) = (String::new(), 0);
                    if lines.read_line(&mut first).unwrap_or(0) == 0 { return; }
                    loop {
                        let mut h = String::new();
                        if lines.read_line(&mut h).unwrap_or(0) == 0 || h == "\r\n" { break; }
                        if let Some(n) = h.to_lowercase().strip_prefix("content-length:") { len = n.trim().parse().unwrap_or(0); }
                    }
                    let _ = lines.read_exact(&mut vec![0; len]);
                    let path = first.split(' ').nth(1).unwrap_or("").to_string();
                    let rev = f.rev.lock().unwrap().clone();
                    let same = path.ends_with(&format!("since={rev}"));
                    let v = match path.split('?').next().unwrap() {
                        "/api/handshake" => json!({ "server": { "capabilities": ["git-repos", "git-graph"] } }),
                        _ if same => json!({ "ok": true, "same": true, "rev": rev }),
                        "/api/git/repos" => json!({ "ok": true, "rev": rev, "repos": [{ "repo": "", "name": "p", "rev": rev, "head": { "branch": rev } }] }),
                        "/api/git/info" => json!({ "ok": true, "rev": rev, "files": [{ "file": rev, "staged": false, "status": "modified" }] }),
                        _ => json!({ "ok": false, "error": "not here" }),
                    }.to_string();
                    if path.starts_with("/api/git/repos") || path.starts_with("/api/git/info") { f.calls.lock().unwrap().push(path); }
                    let _ = write!(c, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{v}", v.len());
                });
            });
            f
        }
        /// How many calls since last asked.
        fn n(&self) -> usize { std::mem::take(&mut *self.calls.lock().unwrap()).len() }
    }

    fn tab(t: &str, cx: &mut VisualTestContext) {
        cx.update(|_, cx| crundi_shell::stores(cx).nav.update(cx, |n, cx| { n.tab = t.into(); cx.notify(); }));
        cx.run_until_parked();
    }
    fn wait(cx: &mut VisualTestContext) { cx.executor().advance_clock(EVERY + Duration::from_millis(10)); cx.run_until_parked(); }

    struct Root(AnyView);
    impl Render for Root { fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size_full().child(self.0.clone()) } }

    #[gpui::test]
    fn a_store_is_asked_only_while_seen(cx: &mut TestAppContext) {
        let f = Fake::start();
        cx.update(|cx| {
            gpui_component::init(cx);
            crundi_theme::init(cx);
            crundi_widgets::init(cx);
            let st = crundi_shell::init(cx);
            let t = crundi_core::api::Tokens { access: "t".into(), refresh: "t".into(), expires_at: std::time::Instant::now() + Duration::from_secs(3600) };
            st.session.update(cx, |s, _| s.api = Some(crundi_core::api::Api::new(&f.base, t, |_| {})));
            st.projects.update(cx, |p, _| p.open = "p".into());
            st.nav.update(cx, |n, _| n.tab = "files".into());
        });
        let (_root, cx) = cx.add_window_view(|window, cx| Root(super::super::ensure(window, cx).into()));
        cx.update(|window, _| window.activate_window());
        cx.run_until_parked();
        let git = |cx: &mut VisualTestContext| cx.update(|_, cx| super::super::current(cx).unwrap());
        let g: Entity<Git> = git(cx);
        let ticks = |g: &Entity<Git>, cx: &mut VisualTestContext| g.read_with(cx, |g, cx| g.store.read(cx).ticks_for_tests());
        let branch = |g: &Entity<Git>, cx: &mut VisualTestContext| g.read_with(cx, |g, cx| g.store.read(cx).repo("").map(|r| r.head.branch.clone()).unwrap_or_default());
        assert_eq!((f.n(), ticks(&g, cx)), (0, false), "on no screen it asks nothing");
        wait(cx);
        assert_eq!(f.n(), 0, "hidden, nothing ticks");

        tab("git", cx);
        assert_eq!((f.n(), ticks(&g, cx), branch(&g, cx)), (2, true, "r1".into()), "shown: at once, then the timer");
        // (Drawn once: it knows its width.)
        wait(cx);
        f.n();
        let told = std::rc::Rc::new(std::cell::Cell::new(0));
        let changes = g.read_with(cx, |g, _| g.changes.clone());
        let subs = cx.update(|_, cx| { let (t1, t2) = (told.clone(), told.clone()); (cx.observe(&g, move |_, _| t1.set(t1.get() + 1)), cx.observe(&changes, move |_, _| t2.set(t2.get() + 1))) });
        wait(cx);
        wait(cx);
        assert_eq!((f.n(), told.get()), (2, 0), "every 8 s, and the same draws nothing");
        drop(subs);
        *f.rev.lock().unwrap() = "r2".into();
        wait(cx);
        assert_eq!((f.n(), branch(&g, cx)), (2, "r2".into()));

        // The server says so: at once, for that project.
        *f.rev.lock().unwrap() = "r3".into();
        let says = |p: &str, cx: &mut VisualTestContext| { let v = json!({ "project": p }); cx.update(|_, cx| store::event("git", &v, cx)); cx.run_until_parked(); };
        says("other", cx);
        assert_eq!(f.n(), 0);
        says("p", cx);
        assert_eq!((f.n(), branch(&g, cx)), (2, "r3".into()));

        // Another window is the active one: no timer; come back to, at once.
        cx.deactivate_window();
        cx.run_until_parked();
        assert!(!ticks(&g, cx));
        wait(cx);
        assert_eq!(f.n(), 0);
        cx.update(|window, _| window.activate_window());
        cx.run_until_parked();
        assert_eq!((f.n(), ticks(&g, cx)), (1, true));

        // Another project: its own screen and store; this one asks no more, and comes back as it was.
        let kept = cx.update(|_, cx| crundi_shell::keep::Kept::new(cx));
        let open = |p: &str, cx: &mut VisualTestContext| { let k = kept.clone(); cx.update(|_, cx| { crundi_shell::stores(cx).projects.update(cx, |x, cx| { x.open = p.into(); cx.notify(); }); super::super::project_switched(&k, cx); }); cx.run_until_parked(); };
        open("q", cx);
        let q = git(cx);
        assert!(q != g && !ticks(&g, cx) && ticks(&q, cx));
        assert_eq!(f.n(), 2);
        open("p", cx);
        assert!(git(cx) == g && ticks(&g, cx) && !ticks(&q, cx));
        f.n();

        // Signed out while on screen: nothing asks any more.
        cx.update(|_, cx| crundi_shell::stores(cx).session.update(cx, |s, cx| { s.api = None; cx.notify(); }));
        cx.run_until_parked();
        f.n();
        wait(cx);
        assert_eq!((f.n(), ticks(&g, cx)), (0, false));
    }
}
