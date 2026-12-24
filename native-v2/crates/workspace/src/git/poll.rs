//! When Git asks the server, and what it asks (docs/build/redesign-8-4a.md
//! section 5; the web's "the poll" in app/vendor/crundi-git.js).
//!
//! - One request at a time: asked again meanwhile, it asks once more after.
//! - A timer of 8 s after each answer, armed only while Git is on screen (its
//!   tab, or its panel in the Workbench) and Crundi's window is the active
//!   one. Hidden, nothing ticks. Shown, or the window come back to: at once.
//! - The server's "git" events and Git's own writes ask at once too.
//! - A server with `git-repos` is asked `repos?since=<rev>`, and the
//!   repository's `info?since=<rev>` only where its own rev moved: `same`
//!   tells nobody. An older one is asked `info`, and what it says is compared.
//!
//! The rules are `Asker` (no GPUI, no server); `ask` is one question's calls.

use super::old::GitView;
use crundi_core::api::{ApiError, ApiResult};
use gpui::*;
use serde_json::Value;
use std::time::Duration;

pub const EVERY: Duration = Duration::from_secs(8);

/// The revs of what is on show: the list of repositories, and the project's own repository.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Known { pub list: String, pub info: String }

/// One question's answer: `info` is None when nothing moved.
#[derive(Clone, Debug, PartialEq)]
pub struct Answer { pub known: Known, pub info: Option<Value> }

fn str_of(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }
fn is(v: &Value, k: &str) -> bool { v.get(k).and_then(|x| x.as_bool()).unwrap_or(false) }

/// Ask (blocking). `get`: a GET on the server; `repos`: it has `git-repos`.
pub fn ask(get: &dyn Fn(&str) -> ApiResult, repos: bool, project: &str, known: &Known) -> Result<Answer, ApiError> {
    let since = |rev: &str| if rev.is_empty() { String::new() } else { format!("&since={}", crate::enc(rev)) };
    let project = crate::enc(project);
    let mut now = Known::default();
    let mut from = String::new();
    if repos {
        match get(&format!("/api/git/repos?project={project}{}", since(&known.list))) {
            Ok(v) if is(&v, "ok") => {
                if is(&v, "same") { return Ok(Answer { known: known.clone(), info: None }); }
                now.list = str_of(&v, "rev");
                // The project's own repository: the one this view shows. (Without one, info says so.)
                let own = v.get("repos").and_then(|r| r.as_array()).and_then(|l| l.iter().find(|r| str_of(r, "repo").is_empty()));
                let rev = own.map(|r| str_of(r, "rev")).unwrap_or_default();
                if !rev.is_empty() && rev == known.info { return Ok(Answer { known: Known { info: rev, ..now }, info: None }); }
                if !rev.is_empty() { from = known.info.clone(); }
            }
            // It says why; info says it in the words this view shows.
            Ok(_) | Err(ApiError::Status(..)) => {}
            Err(e) => return Err(e),
        }
    }
    let v = get(&format!("/api/git/info?project={project}{}", since(&from)))?;
    if is(&v, "ok") { now.info = str_of(&v, "rev"); }
    if is(&v, "ok") && is(&v, "same") { return Ok(Answer { known: now, info: None }); }
    Ok(Answer { known: now, info: Some(v) })
}

/// What to do next.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Next { Nothing, Ask, Arm }

/// Who asks when. It holds no timer: `armed` is there to be told from.
#[derive(Default)]
pub struct Asker {
    /// Git is on screen; Crundi's window is the active one.
    pub shown: bool,
    pub active: bool,
    asking: bool,
    again: bool,
    /// Another project, or signed out: an answer asked for before then is dropped.
    turn: u64,
    pub known: Known,
}

impl Asker {
    pub fn polls(&self) -> bool { self.shown && self.active }

    /// Something asks. The turn of the question to send, or None: one is on its way, and another follows it.
    pub fn start(&mut self) -> Option<u64> {
        if self.asking { self.again = true; return None; }
        self.asking = true;
        Some(self.turn)
    }

    /// Its answer came. None: it is late, and changes nothing.
    pub fn ended(&mut self, turn: u64) -> Option<Next> {
        if turn != self.turn { return None; }
        self.asking = false;
        Some(if std::mem::take(&mut self.again) { Next::Ask } else if self.polls() { Next::Arm } else { Next::Nothing })
    }

    /// Whether it is on screen and the window active, as they are now. Shown, or come back to: it asks at once (the
    /// answer already on its way will do).
    pub fn see(&mut self, shown: bool, active: bool) -> Next {
        let back = shown && (!self.shown || (active && !self.active));
        (self.shown, self.active) = (shown, active);
        if back && !self.asking { Next::Ask } else { Next::Nothing }
    }

    pub fn reset(&mut self) { *self = Asker { shown: self.shown, active: self.active, turn: self.turn + 1, ..Default::default() }; }
}

/// Git is on screen: its tab, or its panel in the Workbench's layout.
fn on_screen(cx: &mut App) -> bool {
    if crundi_shell::api(cx).is_none() { return false; }
    let tab = crundi_shell::stores(cx).nav.read(cx).tab.clone();
    match tab.as_str() {
        "git" => true,
        "workbench" => crundi_workbench::workbench(cx).is_some_and(|w| w.update(cx, |w, _| w.keys()).iter().any(|k| k == "panel:git")),
        _ => false,
    }
}

/// What tells that Git was shown or hidden.
pub(super) struct Watch { _subs: Vec<Subscription>, bench: Option<(EntityId, Subscription)> }

impl GitView {
    pub(super) fn watch(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let st = crundi_shell::stores(cx);
        let subs = vec![
            cx.observe(&st.nav, |g, _, cx| g.look(cx)),
            cx.observe(&st.session, |g, _, cx| {
                // Signed out: no answer comes any more.
                if crundi_shell::api(cx).is_none() { g.asker.reset(); g.timer = None; }
                g.look(cx);
            }),
            cx.observe_window_activation(window, |g, window, cx| { g.window_active = window.is_window_active(); g.look(cx); }),
        ];
        self.window_active = window.is_window_active();
        self.watch = Some(Watch { _subs: subs, bench: None });
        self.look(cx);
    }

    /// Is it on screen now? After the update under way: the Workbench may be the one that makes or drops the panel.
    fn look(&mut self, cx: &mut Context<Self>) {
        let me = cx.entity().downgrade();
        cx.defer(move |cx| {
            let shown = on_screen(cx);
            let _ = me.update(cx, |g, cx| {
                // The Workbench is made when it is first shown.
                if let (Some(w), Some(b)) = (crundi_workbench::workbench(cx), &mut g.watch) {
                    if b.bench.as_ref().map(|(id, _)| *id) != Some(w.entity_id()) { b.bench = Some((w.entity_id(), cx.observe(&w, |g, _, cx| g.look(cx)))); }
                }
                let active = g.window_active;
                let next = g.asker.see(shown, active);
                if !g.asker.polls() { g.timer = None; }
                g.go(next, cx);
            });
        });
    }

    pub(super) fn go(&mut self, next: Next, cx: &mut Context<Self>) {
        match next {
            Next::Nothing => {}
            Next::Ask => self.load(cx),
            Next::Arm => self.timer = Some(cx.spawn(async move |this: WeakEntity<GitView>, cx: &mut AsyncApp| {
                cx.background_executor().timer(EVERY).await;
                let _ = this.update(cx, |g, cx| { if let Some(t) = g.timer.take() { t.detach(); } g.load(cx) });
            })),
        }
    }

    /// Git is on a screen (its tab, or its panel in the Workbench), as last seen.
    pub fn shown(&self) -> bool { self.asker.shown }

    /// The server's "git" event: something moved in a repository of `project`. (Not on screen: it asks when shown.)
    pub fn moved(&mut self, project: &str, cx: &mut Context<Self>) {
        if self.asker.shown && project == crundi_shell::project(cx) { self.load(cx); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    // (gpui's own `test`, from `super::*`, would take its place.)
    use core::prelude::v1::test;
    use gpui::{TestAppContext, VisualTestContext};
    use serde_json::json;
    use std::{cell::RefCell, io::{BufRead, BufReader, Read, Write}, sync::{Arc, Mutex}};

    fn known(list: &str, info: &str) -> Known { Known { list: list.into(), info: info.into() } }

    /// One question to a server that answers each path in turn; the paths it was asked.
    fn asked(repos: bool, known: &Known, answers: Vec<ApiResult>) -> (Result<Answer, ApiError>, Vec<String>) {
        let (left, paths) = (RefCell::new(answers.into_iter()), RefCell::new(vec![]));
        let r = ask(&|p| { paths.borrow_mut().push(p.to_string()); left.borrow_mut().next().expect("one call too many") }, repos, "a b", known);
        assert!(left.into_inner().next().is_none(), "a call too few");
        (r, paths.into_inner())
    }

    #[test]
    fn only_what_moved_is_asked_for() {
        let list = |rev: &str, own: &str| Ok(json!({ "ok": true, "rev": rev, "repos": [{ "repo": "sub", "rev": "s9" }, { "repo": "", "rev": own }] }));
        let info = json!({ "ok": true, "rev": "i1", "branch": "main" });
        // First: everything.
        let (r, p) = asked(true, &known("", ""), vec![list("l1", "i1"), Ok(info.clone())]);
        assert_eq!(r.unwrap(), Answer { known: known("l1", "i1"), info: Some(info.clone()) });
        assert_eq!(p, ["/api/git/repos?project=a%20b", "/api/git/info?project=a%20b"]);
        // Nothing moved: one call, nothing to say.
        let (r, p) = asked(true, &known("l1", "i1"), vec![Ok(json!({ "ok": true, "same": true, "rev": "l1" }))]);
        assert_eq!((r.unwrap(), p.len()), (Answer { known: known("l1", "i1"), info: None }, 1));
        // Another repository of the project moved: this one is not asked for.
        let (r, p) = asked(true, &known("l1", "i1"), vec![list("l2", "i1")]);
        assert_eq!((r.unwrap(), p.len()), (Answer { known: known("l2", "i1"), info: None }, 1));
        // This one did, since the rev it had.
        let (r, p) = asked(true, &known("l1", "i0"), vec![list("l2", "i1"), Ok(info.clone())]);
        assert_eq!(r.unwrap().info, Some(info.clone()));
        assert_eq!(p[1], "/api/git/info?project=a%20b&since=i0");
        // The folder is no repository itself: info says so, and then nothing is new.
        let (r, _) = asked(true, &known("", ""), vec![Ok(json!({ "ok": true, "rev": "l1", "repos": [] })), Ok(json!({ "ok": false }))]);
        assert_eq!(r.unwrap(), Answer { known: known("l1", ""), info: Some(json!({ "ok": false })) });
        // An older server has info only; one that cannot be reached is an error at once.
        let (r, p) = asked(false, &known("", ""), vec![Ok(json!({ "ok": true, "branch": "main" }))]);
        assert_eq!((r.unwrap().known, p), (known("", ""), vec!["/api/git/info?project=a%20b".to_string()]));
        assert!(asked(true, &known("l", "i"), vec![Err(ApiError::Net("down".into()))]).0.is_err());
    }

    #[test]
    fn one_at_a_time_and_only_on_screen() {
        let mut a = Asker::default();
        let t = a.start().unwrap();
        assert_eq!(a.see(true, true), Next::Nothing, "the answer on its way will do");
        assert_eq!((a.start(), a.start()), (None, None));
        assert_eq!(a.ended(t), Some(Next::Ask), "asked for meanwhile: once more, not twice");
        let t = a.start().unwrap();
        assert_eq!(a.ended(t), Some(Next::Arm));
        assert_eq!(a.see(true, false), Next::Nothing);
        assert_eq!(a.see(true, true), Next::Ask, "the window come back to");
        a.see(false, true);
        let t = a.start().unwrap();
        assert_eq!(a.ended(t), Some(Next::Nothing), "not on screen: no timer");
        assert_eq!(a.see(true, false), Next::Ask, "shown");
        let t = a.start().unwrap();
        a.known = known("l", "i");
        a.reset();
        assert_eq!((a.ended(t), &a.known), (None, &Known::default()), "another project's answer is late");
        assert!(a.start().is_some(), "and holds nobody up");
    }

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
                        "/api/handshake" => json!({ "server": { "capabilities": ["git-repos"] } }),
                        _ if same => json!({ "ok": true, "same": true, "rev": rev }),
                        "/api/git/repos" => json!({ "ok": true, "rev": rev, "repos": [{ "repo": "", "rev": rev }] }),
                        _ => json!({ "ok": true, "rev": rev, "branch": rev, "files": [] }),
                    }.to_string();
                    if path.starts_with("/api/git/") { f.calls.lock().unwrap().push(path); }
                    let _ = write!(c, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{v}", v.len());
                });
            });
            f
        }
        /// How many calls since last asked.
        fn n(&self) -> usize { std::mem::take(&mut *self.calls.lock().unwrap()).len() }
    }

    struct Root(Entity<GitView>);
    impl Render for Root { fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size_full().child(self.0.clone()) } }

    fn tab(t: &str, cx: &mut VisualTestContext) {
        cx.update(|_, cx| crundi_shell::stores(cx).nav.update(cx, |n, cx| { n.tab = t.into(); cx.notify(); }));
        cx.run_until_parked();
    }
    fn wait(cx: &mut VisualTestContext) { cx.executor().advance_clock(EVERY + Duration::from_millis(10)); cx.run_until_parked(); }

    #[gpui::test]
    fn the_timer_lives_only_on_screen(cx: &mut TestAppContext) {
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
        let (root, cx) = cx.add_window_view(|window, cx| Root(super::super::ensure(window, cx)));
        let g = root.read_with(cx, |r, _| r.0.clone());
        cx.update(|window, _| window.activate_window());
        cx.run_until_parked();
        let timer = |cx: &mut VisualTestContext| g.read_with(cx, |g, _| g.timer.is_some());
        assert_eq!((f.n(), timer(cx)), (2, false), "made: it asks once; not on screen, no timer");
        wait(cx);
        assert_eq!(f.n(), 0, "hidden, nothing ticks");

        tab("git", cx);
        assert_eq!((f.n(), timer(cx)), (1, true), "shown: at once, then the timer");
        let told = std::rc::Rc::new(std::cell::Cell::new(0));
        let t2 = told.clone();
        let _s = cx.update(|_, cx| cx.observe(&g, move |_, _| t2.set(t2.get() + 1)));
        wait(cx);
        wait(cx);
        assert_eq!((f.n(), told.get()), (2, 0), "every 8 s, and the same tells nobody");
        *f.rev.lock().unwrap() = "r2".into();
        wait(cx);
        assert_eq!((f.n(), told.get(), g.read_with(cx, |g, _| g.branch.clone())), (2, 1, "r2".to_string()));

        // The server says so: at once, for the project that is open.
        *f.rev.lock().unwrap() = "r3".into();
        g.update(cx, |g, cx| g.moved("other", cx));
        cx.run_until_parked();
        assert_eq!(f.n(), 0);
        g.update(cx, |g, cx| { g.moved("p", cx); g.moved("p", cx); });
        cx.run_until_parked();
        assert_eq!(g.read_with(cx, |g, _| g.branch.clone()), "r3");
        assert_eq!(f.n(), 3, "one at a time, and once more after");

        // Another window is the active one: no timer; come back to, at once.
        cx.deactivate_window();
        cx.run_until_parked();
        assert!(!timer(cx));
        wait(cx);
        assert_eq!(f.n(), 0);
        cx.update(|window, _| window.activate_window());
        cx.run_until_parked();
        assert_eq!((f.n(), timer(cx)), (1, true));

        tab("chats", cx);
        assert!(!timer(cx));
        wait(cx);
        assert_eq!(f.n(), 0);

        // Review 16: another project while Git is on no screen: cleared, not asked; shown, it asks.
        cx.update(|_, cx| { crundi_shell::stores(cx).projects.update(cx, |p, _| p.open = "q".into()); let k = crundi_shell::keep::Kept::new(cx); super::super::project_switched(&k, cx); });
        cx.run_until_parked();
        assert_eq!((f.n(), g.read_with(cx, |g, _| g.branch.clone())), (0, String::new()));
        tab("git", cx);
        assert_eq!(f.n(), 2, "shown: the new project's, at once");
        tab("chats", cx);
        f.n();

        // Signed out while on screen: nothing asks any more.
        tab("git", cx);
        cx.update(|_, cx| crundi_shell::stores(cx).session.update(cx, |s, cx| { s.api = None; cx.notify(); }));
        cx.run_until_parked();
        f.n();
        wait(cx);
        assert_eq!((f.n(), timer(cx)), (0, false));
    }
}
