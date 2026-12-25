//! The Notes screen with a server of its own (a thread that keeps versions as
//! src/notes-store.js does), no window: the faults of redesign-8-4b.md 6.1,
//! each as it happened. What the line of saves decides is tested in save.rs.

// (No glob: gpui's own `test` would come with it.)
use super::{attach, before_quit, block_menu_do, block_rows, menus::sel_send_rows, select::select_all, edited, ed_mut, init, item_do, item_rows, jstr, list_err_words, nest, on_batch, on_pick, on_project, on_signed_in, on_signed_out, page_md, rd, remote_change, request_focus, restore, save_again, search, set_view, tab_list, tab_open, tab_reload, tail, title_edited, toggle_fold, trash_count, trash_page, when_of, with, Event, Say, Stores};
use crundi_core::api::{Api, Tokens};
use gpui::TestAppContext;
use serde_json::{json, Value};
use std::{collections::HashMap, time::{Duration, Instant}, io::{BufRead, BufReader, Read, Write}, net::{TcpListener, TcpStream}, sync::{Arc, Mutex}};

#[derive(Clone, Copy, PartialEq)]
enum Mode { Up, Down, Refuse }

struct Srv { pages: HashMap<(String, String), Value>, mode: Mode, refuse_create: bool, posts: Vec<Value>, tries: usize, made: u32 }

impl Srv {
    fn answer(&mut self, path: &str, body: Value) -> Value {
        let q = |k: &str| path.split(['?', '&']).find_map(|p| p.strip_prefix(&format!("{k}="))).unwrap_or("").to_string();
        if path.starts_with("/api/notes/page?") {
            return match self.pages.get(&(q("project"), q("id"))) { Some(p) => json!({ "ok": true, "page": p }), None => json!({ "ok": false, "error": "Page not found" }) };
        }
        if path.starts_with("/api/notes?") {
            let mut v: Vec<Value> = self.pages.iter().filter(|(k, _)| k.0 == q("project")).map(|(_, p)| p.clone()).collect();
            v.sort_by_key(|p| jstr(p, "id"));
            return json!({ "ok": true, "pages": v });
        }
        if path != "/api/notes" { return json!({ "ok": true }); }
        self.posts.push(body.clone());
        let (project, action) = (jstr(&body, "project"), jstr(&body, "action"));
        if action == "create" {
            if self.refuse_create { return json!({ "ok": false, "error": "disk full" }); }
            self.made += 1;
            let id = format!("made{}", self.made);
            let p = json!({ "id": id, "title": body["title"], "blocks": body["blocks"], "version": 1, "deleted": false });
            self.pages.insert((project, id), p.clone());
            return json!({ "ok": true, "page": p });
        }
        let Some(p) = self.pages.get_mut(&(project, jstr(&body, "id"))) else { return json!({ "ok": false, "error": "Page not found" }) };
        if action == "save" {
            if self.mode == Mode::Refuse { return json!({ "ok": false, "error": "too large" }); }
            if p["deleted"] == true { return json!({ "ok": false, "error": "This page is in the trash" }); }
            if body["baseVersion"] != p["version"] { return json!({ "ok": false, "conflict": true, "page": p }); }
            p["title"] = body["title"].clone();
            p["blocks"] = body["blocks"].clone();
        }
        if action == "delete" { p["deleted"] = json!(true); }
        if action == "restore" { p["deleted"] = json!(false); }
        p["version"] = json!(p["version"].as_i64().unwrap() + 1);
        json!({ "ok": true, "version": p["version"] })
    }
}

fn serve(s: &Mutex<Srv>, mut c: TcpStream) -> Option<()> {
    let mut r = BufReader::new(c.try_clone().ok()?);
    let mut line = String::new();
    r.read_line(&mut line).ok()?;
    let path = line.split(' ').nth(1)?.to_string();
    let mut n = 0;
    loop {
        let mut h = String::new();
        r.read_line(&mut h).ok()?;
        if h.trim().is_empty() { break; }
        if let Some(v) = h.to_ascii_lowercase().strip_prefix("content-length:") { n = v.trim().parse().ok()?; }
    }
    let mut b = vec![0; n];
    r.read_exact(&mut b).ok()?;
    let a = { let mut s = s.lock().unwrap(); s.tries += 1; if s.mode == Mode::Down { return None; } s.answer(&path, serde_json::from_slice(&b).unwrap_or(Value::Null)) }.to_string();
    write!(c, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{a}", a.len()).ok()
}

struct T<'a> { cx: &'a mut TestAppContext, srv: Arc<Mutex<Srv>>, stores: Stores, api: Api, _one: std::sync::MutexGuard<'static, ()> }

/// Signed in, project "one" open on the Notes tab, its page p1 ("Plan", "hello") shown.
fn start(cx: &mut TestAppContext) -> T<'_> {
    // One at a time: the last page open is remembered in one file (its folder
    // is named before anything reads it: every test comes through here first).
    static ONE: Mutex<()> = Mutex::new(());
    let one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    let dir = std::env::temp_dir().join(format!("crundi-notes-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    unsafe { std::env::set_var("CRUNDI_CONFIG_DIR", &dir) };
    let page = |id: &str, t: &str| json!({ "id": id, "title": t, "version": 3, "deleted": false, "blocks": [{ "id": "b1", "type": "p", "text": "hello" }] });
    let pages = [("one", page("p1", "Plan")), ("one", page("p2", "Other")), ("two", page("q1", "Second"))].into_iter().map(|(a, p)| ((a.to_string(), jstr(&p, "id")), p)).collect();
    let srv = Arc::new(Mutex::new(Srv { pages, mode: Mode::Up, refuse_create: false, posts: vec![], tries: 0, made: 0 }));
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    let s2 = srv.clone();
    std::thread::spawn(move || for c in l.incoming().flatten() { serve(&s2, c); });
    let api = Api::new(&base, Tokens { access: "a".into(), refresh: "r".into(), expires_at: Instant::now() + Duration::from_secs(9999) }, |_| {});
    let stores = cx.update(crundi_shell::init);
    cx.update(init);
    let mut t = T { cx, srv, stores, api, _one: one };
    t.cx.update(|cx| t.stores.nav.update(cx, |n, cx| n.show_tab("notes", cx)));
    t.sign_in();
    assert_eq!(t.shown(), ("Plan".into(), "hello".into()));
    t
}

impl T<'_> {
    fn run(&mut self) { self.cx.run_until_parked(); }
    fn wait(&mut self, ms: u64) { self.cx.executor().advance_clock(Duration::from_millis(ms)); self.run(); }
    fn sign_in(&mut self) { self.sign_in_as("owner") }
    /// Signed in as someone ("owner", "collab:<name>"), as the session has it.
    fn sign_in_as(&mut self, who: &str) {
        let (st, api, who) = (self.stores.clone(), self.api.clone(), who.to_string());
        self.cx.update(|cx| { st.session.update(cx, |s, _| { s.api = Some(api); s.who = who; }); st.projects.update(cx, |p, _| p.open = "one".into()); on_signed_in(&st, cx); });
        self.run();
    }
    fn sign_out(&mut self) {
        let st = self.stores.clone();
        // As the shell does: the API is gone before the areas are told.
        self.cx.update(|cx| { st.session.update(cx, |s, _| s.api = None); st.projects.update(cx, |p, _| p.open.clear()); on_signed_out(&st, cx); });
        self.run();
    }
    fn project(&mut self, p: &str) {
        let st = self.stores.clone();
        self.cx.update(|cx| { st.projects.update(cx, |x, _| x.open = p.into()); on_project(&st, p, cx); });
        self.run();
    }
    fn mode(&self, m: Mode) { self.srv.lock().unwrap().mode = m; }
    fn open(&mut self, id: &str) { self.cx.update(|cx| tab_open(id, false, cx)); self.run(); }
    fn typed(&mut self, t: &str) { self.typed_in("", t) }
    fn typed_in(&mut self, key: &str, t: &str) {
        self.cx.update(|cx| { let id = with(cx, |s| ed_mut(s, key, |e| e.blocks.first().map(|b| b.id.clone())).flatten()).unwrap_or_default(); edited(key, &id, t, t.len() as i32, cx); });
    }
    /// The title and the first block on the tab's page.
    fn shown(&mut self) -> (String, String) { self.cx.update(|cx| with(cx, |s| ed_mut(s, "", |e| (e.title.clone(), e.blocks.first().map(|b| b.text.clone()).unwrap_or_default())).unwrap_or_default())) }
    fn state(&mut self) -> (String, String) { self.cx.update(|cx| with(cx, |s| ed_mut(s, "", |e| (e.save_state.clone(), e.save_text.clone())).unwrap_or_default())) }
    /// What the server has: a page's title and first block.
    fn has(&self, p: &str, id: &str) -> Option<(String, String)> { self.srv.lock().unwrap().pages.get(&(p.into(), id.into())).map(|v| (jstr(v, "title"), jstr(&v["blocks"][0], "text"))) }
    fn server_page(&self, id: &str, f: impl FnOnce(&mut Value)) { let mut s = self.srv.lock().unwrap(); let p = s.pages.get_mut(&("one".into(), id.into())).unwrap(); f(p); p["version"] = json!(p["version"].as_i64().unwrap() + 1); }
    fn posts(&self) -> usize { self.srv.lock().unwrap().posts.len() }
}

fn is(t: &str, b: &str) -> (String, String) { (t.into(), b.into()) }

/// H1: typed, and the project switched before the save.
#[gpui::test]
fn a_project_switch_saves_to_the_project_it_was_typed_in(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.typed("hello there");
    t.project("two");
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "hello there")));
    assert_eq!(t.shown(), is("Second", "hello"));
    t.project("one");
    assert_eq!(t.shown(), is("Plan", "hello there"));
}

/// H1, H2: the same with the server away: the page has the words when it is
/// opened again, and they go by themselves once it is back.
#[gpui::test]
fn a_page_left_offline_keeps_its_words_and_sends_them_later(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.mode(Mode::Down);
    t.typed("typed offline");
    t.project("two");
    t.mode(Mode::Up);
    t.wait(29_000);
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "hello")), "not on screen: seldom");
    t.wait(1_500);
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "typed offline")));
    // Shown again while the server is still away.
    t.project("one");
    t.mode(Mode::Down);
    t.typed("typed again");
    t.open("p2");
    t.open("p1");
    assert_eq!(t.shown(), is("Plan", "typed again"));
    let st = t.stores.clone();
    t.mode(Mode::Up);
    t.cx.update(|cx| on_batch(&st, &[Event::Connected(true)], cx));
    t.run();
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "typed again")));
    assert_eq!(t.state(), is("ok", "Saved"));
}

/// H2: refused after the page was left.
#[gpui::test]
fn a_page_left_keeps_words_that_were_refused(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.mode(Mode::Refuse);
    t.typed("refused");
    t.open("p2");
    let n = t.posts();
    t.wait(60_000);
    assert_eq!(t.posts(), n, "not again by itself");
    t.mode(Mode::Up);
    t.open("p1");
    assert_eq!(t.shown(), is("Plan", "refused"));
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "refused")));
}

/// H2, H3: changed elsewhere, and left before the answer.
#[gpui::test]
fn a_clash_after_leaving_makes_the_copy(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.server_page("p1", |p| p["title"] = json!("Theirs"));
    t.typed("mine");
    t.open("p2");
    assert_eq!(t.has("one", "made1"), Some(is("Plan (your copy)", "mine")));
    assert_eq!(t.has("one", "p1"), Some(is("Theirs", "hello")));
}

/// H3: the copy cannot be made: mine stays on the page.
#[gpui::test]
fn a_clash_shows_theirs_only_once_the_copy_is_there(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.srv.lock().unwrap().refuse_create = true;
    t.server_page("p1", |p| p["title"] = json!("Theirs"));
    t.typed("mine");
    t.wait(800);
    assert_eq!(t.shown(), is("Plan", "mine"));
    assert_eq!(t.state().0, "err");
    t.srv.lock().unwrap().refuse_create = false;
    t.typed("mine!");
    t.wait(800);
    assert_eq!(t.has("one", "made1"), Some(is("Plan (your copy)", "mine!")));
    assert_eq!(t.shown(), is("Theirs", "hello"));
}

/// H4: the trash, with something typed just before.
#[gpui::test]
fn the_trash_saves_first(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.typed("last words");
    t.cx.update(|cx| { item_do("p1", "trash", cx); });
    t.run();
    t.wait(800);
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "last words")));
    assert!(t.srv.lock().unwrap().pages[&("one".to_string(), "p1".to_string())]["deleted"] == true);
    assert_ne!(t.shown().0, "Plan");
}

/// H4: a sign-out, with the server still taking the save, and without.
#[gpui::test]
fn a_sign_out_saves_first_or_keeps_the_words(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.typed("before the sign-out");
    t.sign_out();
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "before the sign-out")));
    t.sign_in();
    t.mode(Mode::Down);
    t.typed("kept");
    t.sign_out();
    t.mode(Mode::Up);
    t.wait(60_000);
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "before the sign-out")), "signed out: nothing is sent");
    t.sign_in();
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "kept")));
    assert_eq!(t.shown(), is("Plan", "kept"));
}

/// A1: two collaborators on one PC: the first one's kept words are his, and
/// go out with his own sign-in, never with the other's.
#[gpui::test]
fn kept_words_go_out_only_for_their_own_person(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.sign_out();
    t.sign_in_as("collab:Ann");
    t.mode(Mode::Down);
    t.typed("words of Ann");
    t.sign_out();
    t.mode(Mode::Up);
    t.sign_in_as("collab:Bob");
    t.wait(1_000);
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "hello")), "not under Bob's sign-in");
    t.sign_out();
    t.sign_in_as("collab:Ann");
    t.wait(1_000);
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "words of Ann")));
}

/// A7: a page restored elsewhere comes back to life in its pane, with the
/// words it held (typed on the version before the trash: kept as a copy).
#[gpui::test]
fn a_restored_page_comes_back_in_its_pane(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.cx.update(|cx| { attach("panel:notes:1", cx); on_pick("panel:notes:1", "p2", "Other", false, cx); });
    t.run();
    t.mode(Mode::Refuse);
    t.typed_in("panel:notes:1", "kept in the trash");
    t.wait(800);
    t.cx.update(|cx| trash_page("one", "p2", cx));
    t.wait(800);
    t.mode(Mode::Up);
    t.server_page("p2", |p| p["deleted"] = json!(false));
    t.cx.update(|cx| remote_change("panel:notes:1", &json!({ "id": "p2", "action": "restore", "by": "other", "project": "one" }), cx));
    t.wait(1_500);
    let mine = t.srv.lock().unwrap().pages.values().find(|p| p["blocks"][0]["text"] == "kept in the trash").map(|p| jstr(p, "title"));
    assert!(mine.is_some(), "the held words reached the server");
}

/// The tab's page put in the trash by another client: the tab goes on to the
/// first page, and what was typed is there when the page is back.
#[gpui::test]
fn the_tab_goes_on_from_a_page_trashed_elsewhere(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.open("p2");
    t.typed("typed on it");
    t.server_page("p2", |p| p["deleted"] = json!(true));
    t.cx.update(tab_reload);
    t.wait(1_500);
    assert_eq!(t.shown().0, "Plan");
    t.server_page("p2", |p| p["deleted"] = json!(false));
    t.open("p2");
    t.wait(1_500);
    assert!(t.srv.lock().unwrap().pages.values().any(|p| p["blocks"][0]["text"] == "typed on it"), "the words are kept");
}

/// H4: a page that could not be read is no page to type on.
#[gpui::test]
fn no_editor_without_a_page(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.mode(Mode::Down);
    t.open("p2");
    let mode = t.cx.update(|cx| with(cx, |s| s.places[0].mode.clone()));
    assert_eq!(mode, "msg");
    t.cx.update(|cx| { title_edited("", "typed on nothing", cx); tail("", cx); });
    assert_eq!(t.shown(), is("", ""));
    // Read when the server is back.
    t.mode(Mode::Up);
    let st = t.stores.clone();
    t.cx.update(|cx| on_batch(&st, &[Event::Connected(true)], cx));
    t.run();
    assert_eq!(t.shown(), is("Other", "hello"));
}

/// H4: whatever ends the client, what is typed is sent first.
#[gpui::test]
fn quitting_saves_first(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.typed("last words");
    t.cx.update(|cx| cx.shutdown());
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "last words")));
}

/// A letter typed while a newer version is being read: it is not overwritten.
#[gpui::test]
fn an_answer_after_the_first_new_letter_is_dropped(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.server_page("p1", |p| p["title"] = json!("Theirs"));
    t.cx.update(|cx| remote_change("", &json!({ "id": "p1", "by": "other", "action": "save", "version": 4 }), cx));
    t.typed("hello, mine");
    t.run();
    assert_eq!(t.shown(), is("Plan", "hello, mine"));
    t.wait(800);
    assert_eq!(t.has("one", "made1"), Some(is("Plan (your copy)", "hello, mine")));
    assert_eq!(t.shown(), is("Theirs", "hello"));
}

/// 6.2: on screen it is tried every 4 s; left, seldom.
#[gpui::test]
fn the_retry_is_soon_only_on_screen(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.mode(Mode::Down);
    t.typed("x");
    t.wait(700);
    assert_eq!(t.state().0, "err");
    let was = t.state();
    t.wait(4_100);
    assert_eq!(t.state(), was, "a try that fails changes nothing on the page");
    t.mode(Mode::Up);
    t.wait(4_100);
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "x")));
    assert_eq!(t.state(), is("ok", "Saved"));
}

/// 1c (6.2): the page on screen, in a window that is not shown (minimised,
/// hidden to the tray): tried seldom, as one off screen.
#[gpui::test]
fn a_hidden_window_tries_seldom(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.cx.add_empty_window().simulate_visibility_change(gpui::WindowVisibility::Hidden);
    t.mode(Mode::Down);
    t.typed("x");
    t.wait(700);
    let n = t.srv.lock().unwrap().tries;
    for _ in 0..25 { t.wait(1_000); }
    assert_eq!(t.srv.lock().unwrap().tries, n, "not every 4 s");
    t.mode(Mode::Up);
    t.wait(6_000);
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "x")), "then, seldom, it goes");
}

/// 6.2: a pane's page while another tab is on show.
#[gpui::test]
fn a_page_not_on_screen_is_tried_seldom(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.cx.update(|cx| { attach("panel:notes:1", cx); on_pick("panel:notes:1", "p2", "Other", false, cx); });
    t.run();
    t.mode(Mode::Down);
    t.typed_in("panel:notes:1", "in a pane");
    t.wait(700);
    let n = t.srv.lock().unwrap().tries;
    for _ in 0..29 { t.wait(1_000); }
    assert_eq!(t.srv.lock().unwrap().tries, n);
    t.mode(Mode::Up);
    t.wait(1_100);
    assert_eq!(t.has("one", "p2"), Some(is("Other", "in a pane")));
}

/// B12: with everything saved it quits; offline it asks, once, after 2 s at most.
#[gpui::test]
fn before_quitting_it_sends_and_then_asks(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crundi_widgets::init(cx); });
    t.cx.add_empty_window();
    let quit = std::rc::Rc::new(std::cell::Cell::new(0));
    let go = |t: &mut T| { let q = quit.clone(); t.cx.update(|cx| before_quit(cx, move |_| q.set(q.get() + 1))); t.run(); };
    go(&mut t);
    assert_eq!(quit.get(), 1, "nothing to save");
    t.typed("last words");
    go(&mut t);
    assert_eq!((quit.get(), t.has("one", "p1")), (2, Some(is("Plan", "last words"))));
    t.mode(Mode::Down);
    t.typed("not saved");
    go(&mut t);
    let ask = t.cx.update(|cx| crundi_widgets::ask_props(cx));
    assert_eq!(quit.get(), 2, "it asks first");
    assert_eq!((jstr(&ask, "title"), jstr(&ask, "message")), is("Quit without saving?", "Plan is not on the server yet."), "{ask}");
    // Nothing more comes of the 2 s.
    t.wait(2_500);
    assert_eq!(quit.get(), 2);
}

/// NT5, NT17: what the page's state says, and why a refused save was refused,
/// until it is saved.
#[gpui::test]
fn the_state_says_what_a_save_came_to(cx: &mut TestAppContext) {
    let mut t = start(cx);
    let refused = |t: &mut T| t.cx.update(|cx| with(cx, |s| ed_mut(s, "", |e| e.refused.clone()).flatten()));
    assert_eq!(t.state(), is("ok", "Saved"));
    t.mode(Mode::Refuse);
    t.typed("hello!");
    assert_eq!(t.state(), is("busy", "Saving\u{2026}"), "at the first letter");
    t.wait(800);
    assert_eq!((t.state(), refused(&mut t)), (is("err", "Not saved"), Some("too large".into())));
    // Typing on does not take the reason away; Retry sends all of it.
    t.typed("hello!!");
    assert_eq!(refused(&mut t), Some("too large".into()));
    t.mode(Mode::Up);
    t.cx.update(|cx| save_again("", cx));
    t.run();
    assert_eq!((t.state(), refused(&mut t)), (is("ok", "Saved"), None));
    assert_eq!(t.has("one", "p1"), Some(is("Plan", "hello!!")));
    t.mode(Mode::Down);
    t.typed("away");
    t.wait(800);
    assert_eq!((t.state(), refused(&mut t)), (is("err", "Offline, kept here"), None));
}

/// NT4, NT13, NT7: the list's words, the trash by when each page went there,
/// and a search that is gone in another view.
#[gpui::test]
fn the_lists_say_what_they_hold(cx: &mut TestAppContext) {
    let mut t = start(cx);
    let list = |t: &mut T| t.cx.update(|cx| rd(cx, |s| { let (i, b) = tab_list(s); (i.into_iter().map(|i| i.id).collect::<Vec<_>>(), b.map(|b| b.words())) }));
    assert_eq!(list(&mut t), (vec!["p1".to_string(), "p2".into()], None));
    t.cx.update(|cx| search("", " Barnacle ", cx));
    assert_eq!(list(&mut t), (vec![], Some("Nothing matches \u{201c}Barnacle\u{201d}".into())));
    t.cx.update(|cx| set_view("trash", cx));
    assert_eq!(list(&mut t), (vec![], Some("The trash is empty".into())), "the search went with the view");
    t.server_page("p1", |p| { p["deleted"] = json!(true); p["deletedAt"] = json!("2026-12-01T10:00:00Z"); });
    t.server_page("p2", |p| { p["deleted"] = json!(true); p["deletedAt"] = json!("2026-12-03T10:00:00Z"); });
    t.cx.update(tab_reload);
    t.run();
    assert_eq!(list(&mut t), (vec!["p2".to_string(), "p1".into()], None), "the newest first");
    assert_eq!(t.cx.update(|cx| rd(cx, trash_count)), 2);
    // Back out of it.
    t.cx.update(|cx| restore("p1", cx));
    assert!(t.cx.update(|cx| rd(cx, |s| tab_list(s).0[1].waits)), "its row waits for the answer");
    t.run();
    assert_eq!(list(&mut t), (vec!["p2".to_string()], None));
    t.cx.update(|cx| set_view("pages", cx));
    assert_eq!(list(&mut t).0, ["p1"]);
    t.project("none");
    assert_eq!(list(&mut t), (vec![], Some("No pages yet".into())));
    assert_eq!(t.cx.update(|cx| with(cx, |s| s.places[0].say.clone())), Say::NoPages);
    assert_eq!(list_err_words("", false), "");
    assert_eq!(list_err_words("Not supported by this server", false), "This server does not support notes");
}

/// NT4: a time that stays true while the screen stands.
#[test]
fn when_a_page_was_changed() {
    let at = |now: &str| when_of(&chrono::Utc, &json!("2026-12-20T14:05:30Z"), chrono::DateTime::parse_from_rfc3339(now).unwrap().timestamp_millis());
    assert_eq!(at("2026-12-20T23:00:00Z"), "14:05");
    assert_eq!(at("2026-12-22T01:00:00Z"), "20 Dec");
    assert_eq!(when_of(&chrono::Utc, &Value::Null, 0), "");
}

/// NT4: a page open in a pane is not opened a second time, and its row says so.
#[gpui::test]
fn a_page_in_a_pane_is_greyed_in_the_list(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.cx.update(|cx| { attach("panel:notes:1", cx); on_pick("panel:notes:1", "p2", "Other", false, cx); });
    t.run();
    let busy = |t: &mut T, id: &str| t.cx.update(|cx| item_rows(id, cx).iter().filter(|r| r.off).map(|r| (r.id.clone(), r.desc.to_string())).collect::<Vec<_>>());
    let why = "It is open in a workbench pane".to_string();
    assert_eq!(busy(&mut t, "p2"), [("open".into(), why.clone()), ("pane".into(), why)]);
    assert!(busy(&mut t, "p1").is_empty());
}

/// NT8, NT16: the block's menu is whole, and a greyed row says why; the copy of
/// a block takes the caret; folding over the caret puts it on the parent.
#[gpui::test]
fn the_blocks_menu_and_the_caret(cx: &mut TestAppContext) {
    let mut t = start(cx);
    let id = |t: &mut T, i: usize| t.cx.update(|cx| with(cx, |s| ed_mut(s, "", |e| e.blocks[i].id.clone()).unwrap()));
    let focus = |t: &mut T| t.cx.update(|cx| with(cx, |s| s.places[0].focus.clone()));
    let first = id(&mut t, 0);
    let rows = |t: &mut T, id: &str| { let id = id.to_string(); t.cx.update(move |cx| block_rows("", &id, cx)) };
    let r = rows(&mut t, &first);
    let ids: Vec<_> = r.iter().skip(1).filter(|r| !r.id.starts_with("to:")).map(|r| r.id.as_str()).collect();
    assert_eq!(ids, ["up", "down", "in", "out", "dup", "copy", "send", "del"]);
    assert_eq!(r[1].label.as_ref(), "Turn into heading 1");
    assert_eq!(r.iter().filter(|r| r.off).map(|r| r.desc.to_string()).collect::<Vec<_>>(), ["Nothing above it to go under", "It is not nested", "This project has no chat open"]);
    // Duplicate, with the caret after "he".
    t.cx.update(|cx| { request_focus("", &first, -1, -1, 2, 2, cx); block_menu_do("", &first, "dup", cx); });
    let copy = id(&mut t, 1);
    assert_eq!(focus(&mut t), (copy.clone(), -1, -1, 2, 2));
    // The copy under the first, the caret in it, and the first folded.
    t.cx.update(|cx| { nest("", &copy, false, cx); super::focused("", &copy, -1, -1, cx); toggle_fold("", &first, cx); });
    assert_eq!(focus(&mut t).0, first);
    let n = t.cx.update(|cx| with(cx, |s| s.places[0].focus_gen));
    t.cx.update(|cx| toggle_fold("", &first, cx));
    assert_eq!(t.cx.update(|cx| with(cx, |s| s.places[0].focus_gen)), n, "opened: the caret stays");
    assert_eq!(t.cx.update(|cx| page_md("", cx)), "# Plan\n\nhello\n\n  hello");
    // The selection bar's send (the web's): it says why there is no chat to choose.
    assert_eq!(t.cx.update(|cx| sel_send_rows("", cx).err()), Some("Nothing to send: it is empty"));
    t.cx.update(|cx| select_all("", cx));
    assert_eq!(t.cx.update(|cx| sel_send_rows("", cx).err()), Some("This project has no chat open"));
}

/// W-C: two panes of two projects side by side. A note event of one
/// project reloads that project's pane alone, and a pane keeps the page it
/// showed under its own project.
#[gpui::test]
fn each_pane_hears_its_own_projects_notes(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.cx.update(|cx| { attach("pa", cx); with(cx, |s| s.places.push(super::store::place_new("pb", "two"))); super::list::reload_picker("pb", cx); });
    t.run();
    let count = |t: &mut T, k: &str| t.cx.update(|cx| rd(cx, |s| s.places.iter().find(|p| p.key == k).map(|p| (p.project.clone(), p.pages.len())).unwrap()));
    assert_eq!((count(&mut t, "pa"), count(&mut t, "pb")), (("one".into(), 2), ("two".into(), 1)));
    // A page more in each project on the server; the event is two's alone.
    let page = |id: &str| json!({ "id": id, "title": id, "version": 1, "deleted": false, "blocks": [] });
    { let mut s = t.srv.lock().unwrap(); s.pages.insert(("one".into(), "p3".into()), page("p3")); s.pages.insert(("two".into(), "q2".into()), page("q2")); }
    t.cx.update(|cx| super::on_notes(&json!({ "project": "two", "action": "create", "id": "q2", "by": "someone" }), cx));
    t.run();
    assert_eq!((count(&mut t, "pa").1, count(&mut t, "pb").1), (2, 2));
    // What pb shows is kept under two, not under the open project.
    t.cx.update(|cx| super::store::save_pane("pb", Some(("q2", "q2")), cx));
    assert_eq!(t.cx.update(|cx| super::store::saved_pane("pb", cx)), Some(("q2".into(), "q2".into())));
    assert!(!super::prefs::get(&super::store::panes_key("one")).contains("\"pb\""));
}

/// W-C: the main window moves to another project; its panes move with it,
/// a pane of another project (in a window of its own) stays where it is.
#[gpui::test]
fn a_project_switch_leaves_another_projects_pane(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.cx.update(|cx| { super::store::attach_in("pa", "one", cx); super::store::attach_in("pb", "two", cx); });
    t.run();
    let of = |t: &mut T, k: &str| t.cx.update(|cx| rd(cx, |s| s.places.iter().find(|p| p.key == k).map(|p| (p.project.clone(), p.pages.len())).unwrap()));
    assert_eq!((of(&mut t, "pa"), of(&mut t, "pb")), (("one".into(), 2), ("two".into(), 1)));
    t.project("three");
    assert_eq!(of(&mut t, "pa").0, "three", "the main window's pane goes with it");
    assert_eq!(of(&mut t, "pb"), ("two".into(), 1), "two's pane is left as it was");
}
