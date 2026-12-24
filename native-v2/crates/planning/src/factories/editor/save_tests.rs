//! The editor with a server of its own (a thread that keeps versions as
//! src/factory-store.js does): one save at a time, what leaves the editor,
//! a sign-out; and the lists, when a read fails. Each as it went wrong.

// (No glob: gpui's own `test` would come with it.)
use crate::factories::{self as fac, act, editor as edit, edit_field, answers::s, on_batch, on_project, on_signed_in, on_signed_out, on_tab, open_run_in_tab, open_sub, save_unsaved, unsaved, unsaved_all, with, Screen};
use crundi_core::{api::{Api, Tokens}, live::Event};
use crundi_shell::Stores;
use crundi_widgets as w;
use gpui::{IntoElement as _, ParentElement as _, Styled as _, TestAppContext, VisualTestContext};
use serde_json::{json, Value};
use std::{cell::RefCell, collections::HashMap, io::{BufRead, BufReader, Read, Write}, net::{TcpListener, TcpStream}, rc::Rc, sync::{Arc, Mutex}, time::{Duration, Instant}};

#[derive(Clone, Copy, PartialEq)]
enum Mode { Up, Down, Refuse, Silent }

struct Srv { factories: HashMap<String, Value>, runs: Vec<Value>, triggers: Vec<Value>, mode: Mode, saves: Vec<Value>, asked: Vec<String> }

// The panel stands in the workbench (there is none here).
thread_local! { pub(in crate::factories) static PLACED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }

impl Srv {
    fn answer(&mut self, path: &str, body: Value) -> Value {
        self.asked.push(path.to_string());
        let id = path.split("id=").nth(1).unwrap_or("");
        if path.starts_with("/api/factories/get?") {
            return match self.factories.get(id) { Some(f) => json!({ "ok": true, "factory": f, "validation": { "ok": true } }), None => json!({ "ok": false, "error": "Factory not found" }) };
        }
        if self.mode == Mode::Refuse && body.is_null() { return json!({ "ok": false, "error": "The disk is full" }); }
        match path.split('?').next().unwrap_or("") {
            "/api/factories" if body.is_null() => return json!({ "ok": true, "factories": self.factories.values().collect::<Vec<_>>() }),
            "/api/factory-templates" => return json!({ "ok": true, "templates": [{ "id": "t1", "name": "Skeleton" }] }),
            "/api/factory-runs" => return json!({ "ok": true, "runs": self.runs }),
            "/api/factory-runs/get" => return match self.runs.iter().find(|r| s(r, "id") == id) { Some(r) => json!({ "ok": true, "run": r }), None => json!({ "ok": false, "error": "Run not found" }) },
            "/api/factory-runs/events" => return json!({ "ok": true, "from": 0, "total": 0, "events": [] }),
            "/api/factory-triggers" => return json!({ "ok": true, "triggers": self.triggers }),
            "/api/factory-cleanup" => return json!({ "ok": true, "items": [], "settings": { "autoDeleteDays": 3 } }),
            _ => {}
        }
        if path != "/api/factories" || body["action"] != "save" { return json!({ "ok": true }); }
        self.saves.push(body.clone());
        if self.mode == Mode::Refuse { return json!({ "ok": false, "error": "The disk is full" }); }
        let Some(f) = self.factories.get_mut(&s(&body, "id")) else { return json!({ "ok": false, "error": "Factory not found" }) };
        if body["baseVersion"] != f["version"] { return json!({ "ok": false, "conflict": true, "factory": f }); }
        let v = f["version"].as_i64().unwrap() + 1;
        *f = body["definition"].clone();
        f["version"] = json!(v);
        json!({ "ok": true, "factory": f, "validation": { "ok": true } })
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
    // Silent: the request is taken and never answered (the line goes after a while).
    if s.lock().unwrap().mode == Mode::Silent { std::thread::sleep(Duration::from_millis(800)); return None; }
    let a = { let mut s = s.lock().unwrap(); if s.mode == Mode::Down { return None; } s.answer(&path, serde_json::from_slice(&b).unwrap_or(Value::Null)) }.to_string();
    write!(c, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{a}", a.len()).ok()
}

/// A window for the questions and the toasts.
struct Desk(Option<gpui::AnyView>);
impl gpui::Render for Desk {
    fn render(&mut self, _: &mut gpui::Window, cx: &mut gpui::Context<Self>) -> impl gpui::IntoElement { gpui::div().size_full().children(self.0.clone()).child(w::ask_layer(cx)).into_any_element() }
}

struct T<'a> { cx: &'a mut VisualTestContext, desk: gpui::Entity<Desk>, srv: Arc<Mutex<Srv>>, stores: Stores, api: Api }

/// Signed in, the Factories tab on show, "Pair" (f1, version 3) in its editor.
fn start(cx: &mut TestAppContext) -> T<'_> {
    let named = |id: &str, name: &str| { let mut f = fac::testing::factory(); f["id"] = json!(id); f["name"] = json!(name); (id.to_string(), f) };
    let srv = Arc::new(Mutex::new(Srv { factories: [named("f1", "Pair"), named("f2", "Other")].into(), runs: vec![], triggers: vec![], mode: Mode::Up, saves: vec![], asked: vec![] }));
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    let s2 = srv.clone();
    std::thread::spawn(move || for c in l.incoming().flatten() { serve(&s2, c); });
    let api = Api::new(&base, Tokens { access: "a".into(), refresh: "r".into(), expires_at: Instant::now() + Duration::from_secs(9999) }, |_| {});
    let stores = cx.update(crundi_shell::init);
    cx.update(gpui_component::init);
    let (desk, cx) = cx.add_window_view(|_, _| Desk(None));
    let mut t = T { cx, desk, srv, stores, api };
    t.sign_in("ada");
    t.cx.update(|_, cx| { with(cx, |f| f.cur_tab = "factories".into()); open_sub("editor", "f1", cx); });
    t.run();
    assert_eq!(t.save(), "Saved");
    t
}

impl T<'_> {
    fn run(&mut self) { self.cx.run_until_parked(); }
    fn wait(&mut self, ms: u64) { self.cx.executor().advance_clock(Duration::from_millis(ms)); self.run(); }
    /// ("ada" and "grace" are invited people: the shell has no user name for them.)
    fn sign_in(&mut self, who: &str) {
        let (st, api, name) = (self.stores.clone(), self.api.clone(), who.to_string());
        let who = if who == "owner" { who.to_string() } else { format!("collab:{who}") };
        self.cx.update(|_, cx| { st.session.update(cx, |s, _| { s.api = Some(api); s.who = who; s.username = name; }); on_signed_in(&st, cx); });
        self.run();
    }
    /// As the shell does: the API is gone before the areas are told.
    fn sign_out(&mut self) {
        let st = self.stores.clone();
        self.cx.update(|_, cx| { st.session.update(cx, |s, _| s.api = None); on_signed_out(&st, cx); });
        self.run();
    }
    fn mode(&self, m: Mode) { self.srv.lock().unwrap().mode = m; }
    /// The factory's name typed over; nothing is sent or answered yet.
    fn typed(&mut self, name: &str) { self.cx.update(|_, cx| edit_field("ed", "name", name, cx)); }
    fn act(&mut self, a: &'static str) { self.cx.update(|_, cx| act(a, "", "", cx)); }
    fn ed(&mut self) -> Value { self.cx.update(|_, cx| edit::props(cx)) }
    fn save(&mut self) -> String { s(&self.ed(), "saveLabel") }
    fn name(&mut self) -> String { s(&self.ed(), "name") }
    fn sub(&mut self) -> String { self.cx.update(|_, cx| with(cx, |f| format!("{} {}", f.tab.sub, f.tab.sub_id).trim().to_string())) }
    fn unsaved(&mut self) -> bool { self.cx.update(|_, cx| unsaved(cx)) }
    /// What quitting would lose: whose, and what.
    fn all(&mut self) -> Vec<String> { self.cx.update(|_, cx| unsaved_all(cx)).iter().map(|u| u.words()).collect() }
    /// The question on show: its words.
    fn asked(&mut self) -> Option<String> { let v = self.cx.update(|_, cx| w::ask_props(cx)); (!v.is_null()).then(|| format!("{} {}", s(&v, "title"), s(&v, "intro"))) }
    fn answer(&mut self, ok: bool) { self.cx.update(|window, cx| assert!(w::ask_answer(ok, None, window, cx))); self.run(); }
    /// What the server has: its name and version.
    fn has(&self, id: &str) -> (String, i64) { let s2 = self.srv.lock().unwrap(); let f = &s2.factories[id]; (s(f, "name"), f["version"].as_i64().unwrap()) }
    /// The versions the saves were made on.
    fn bases(&self) -> Vec<i64> { self.srv.lock().unwrap().saves.iter().map(|x| x["baseVersion"].as_i64().unwrap()).collect() }
    /// Someone else saves it.
    fn elsewhere(&self, id: &str, name: &str) { let mut s2 = self.srv.lock().unwrap(); let f = s2.factories.get_mut(id).unwrap(); f["name"] = json!(name); f["version"] = json!(f["version"].as_i64().unwrap() + 1); }
}

/// What the lists show, and what is asked (8 to 11).
impl T<'_> {
    /// Past the editor: a page of the tab, or the workbench with the panel.
    fn at(&mut self, place: &'static str) {
        PLACED.set(place == "panel");
        let st = self.stores.clone();
        self.cx.update(|_, cx| {
            st.projects.update(cx, |p, _| p.open = "demo".into());
            fac::close_sub(cx);
            on_project(&st, "demo", cx);
            if place == "panel" { on_tab("workbench", cx); } else { on_tab("factories", cx); act("view", place, "", cx); }
        });
        self.run();
        self.forget();
    }
    fn forget(&mut self) { self.srv.lock().unwrap().asked.clear(); }
    /// What was asked since, without what it was asked with.
    fn gets(&mut self) -> Vec<String> { std::mem::take(&mut self.srv.lock().unwrap().asked).iter().map(|p| p.trim_start_matches("/api/").split('?').next().unwrap().to_string()).collect() }
    fn event(&mut self, name: &str, d: Value) { let st = self.stores.clone(); let e = Event::Server(name.into(), d); self.cx.update(|_, cx| { on_batch(&st, std::slice::from_ref(&e), cx); fac::panel::heard(&[e], cx); }); }
    fn shows(&mut self) -> Value { let st = self.stores.clone(); self.cx.update(|window, cx| fac::state(&st, window, cx))["factories"].take() }
    fn runs(&self, status: &[&str]) { self.srv.lock().unwrap().runs = status.iter().enumerate().map(|(i, st)| { let mut r = fac::testing::a_run(); r["id"] = json!(format!("r{}", i + 1)); r["status"] = json!(st); r }).collect(); }
    fn triggers(&self, n: usize) { self.srv.lock().unwrap().triggers = (0..n).map(|i| json!({ "id": format!("t{i}"), "name": format!("Trigger {i}"), "enabled": true, "kind": "time" })).collect(); }
}

fn is(name: &str, v: i64) -> (String, i64) { (name.into(), v) }

// ─── One save at a time (1) ───

#[gpui::test]
fn asked_while_a_save_is_out_the_next_goes_after_it_on_its_version(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.typed("Pair 1");
    t.act("e-save");
    t.typed("Pair 2");
    t.act("e-save");
    t.act("e-save");
    t.run();
    assert_eq!((t.bases(), t.has("f1"), t.save()), (vec![3, 4], is("Pair 2", 5), "Saved".into()));
    // Nothing was typed between two asks: one is enough.
    t.typed("Pair 3");
    t.act("e-back");
    t.act("e-back");
    t.run();
    assert_eq!((t.bases(), t.has("f1"), t.sub()), (vec![3, 4, 5], is("Pair 3", 6), "".into()));
}

#[gpui::test]
fn who_waits_for_a_save_hears_of_the_last_one(cx: &mut TestAppContext) {
    let mut t = start(cx);
    let heard = Rc::new(RefCell::new(vec![]));
    let ask = |t: &mut T, n: u32| { let h = heard.clone(); t.cx.update(|_, cx| save_unsaved(cx, move |ok, _| h.borrow_mut().push((n, ok)))); };
    ask(&mut t, 0);
    assert_eq!(*heard.borrow(), [(0, true)], "nothing to save: at once");
    t.typed("Pair 1");
    ask(&mut t, 1);
    t.typed("Pair 2");
    ask(&mut t, 2);
    assert!(t.unsaved() && heard.borrow().len() == 1);
    t.run();
    assert_eq!((heard.borrow().clone(), t.has("f1"), t.unsaved()), (vec![(0, true), (1, true), (2, true)], is("Pair 2", 5), false));
    t.mode(Mode::Refuse);
    t.typed("Pair 3");
    ask(&mut t, 3);
    t.run();
    assert_eq!((heard.borrow().last().copied(), t.unsaved(), t.asked()), (Some((3, false)), true, None));
}

// ─── Quitting and signing out (B12, the shell's one way out) ───

/// An edit is saved before the client quits; a server that does not
/// answer: asked once, with the factory's name, and Stay keeps it. Signing
/// out asks the same.
#[gpui::test]
fn quitting_saves_an_edit_first_and_asks_when_it_could_not_be(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.cx.update(|_, cx| crundi_shell::session::add_keeper(cx, fac::keeper()));
    let quit = Rc::new(std::cell::Cell::new(0));
    let go = |t: &mut T| { let q = quit.clone(); t.cx.update(|_, cx| crundi_shell::session::quit_then(cx, move |_| q.set(q.get() + 1))); t.run(); };
    go(&mut t);
    assert_eq!(quit.get(), 1, "nothing to save: at once");
    t.typed("Pair 1");
    go(&mut t);
    assert_eq!((quit.get(), t.has("f1")), (2, is("Pair 1", 4)), "saved first, then gone");
    t.mode(Mode::Silent);
    t.typed("Pair 2");
    go(&mut t);
    t.wait(2_000);
    let a = t.cx.update(|_, cx| w::ask_props(cx));
    assert_eq!((s(&a, "title"), s(&a, "message")), ("Quit without saving?".into(), "Your last changes to \u{201c}Pair 2\u{201d} are not saved. The server cannot be reached. Check the connection and try again.".into()), "{a}");
    assert_eq!((a["buttons"].clone(), quit.get()), (json!(["Quit", "Stay"]), 2));
    t.cx.update(|window, cx| assert!(w::ask_pick("Stay", window, cx)));
    t.run();
    assert!(quit.get() == 2 && t.unsaved(), "Stay: still here, the edit too");
    // His own sign-out asks the same; Stay keeps him signed in.
    let st = t.stores.clone();
    t.cx.update(|_, cx| st.session.update(cx, |x, cx| x.sign_out("", cx)));
    t.run();
    t.wait(2_000);
    assert_eq!(s(&t.cx.update(|_, cx| w::ask_props(cx)), "title"), "Sign out without saving?");
    t.cx.update(|window, cx| assert!(w::ask_pick("Stay", window, cx)));
    t.run();
    assert!(t.cx.update(|_, cx| st.session.read(cx).signed_in()));
    // The server back: saved, and it quits without asking.
    t.mode(Mode::Up);
    go(&mut t);
    assert_eq!((quit.get(), t.has("f1"), t.unsaved()), (3, is("Pair 2", 5), false));
}

// ─── Leaving (2, 3) ───

#[gpui::test]
fn back_closes_only_what_is_saved(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.mode(Mode::Refuse);
    t.typed("Mine");
    t.act("e-back");
    t.run();
    assert_eq!((t.sub(), t.save()), ("editor f1".into(), "Not saved".into()));
    let q = t.asked().expect("a question");
    assert!(q.starts_with("Leave without saving?") && q.ends_with("are not saved. The disk is full."), "{q}");
    // Stay: as it was, and Back asks again.
    t.answer(false);
    assert_eq!((t.sub(), t.name(), t.asked()), ("editor f1".into(), "Mine".into(), None));
    // The disk has room again: Back saves and closes.
    t.mode(Mode::Up);
    t.act("e-back");
    t.run();
    assert_eq!((t.sub(), t.has("f1"), t.asked()), ("".into(), is("Mine", 4), None));
}

#[gpui::test]
fn leaving_without_saving_lets_it_go(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.mode(Mode::Down);
    t.typed("Mine");
    t.act("e-back");
    t.run();
    t.answer(true);
    t.mode(Mode::Up);
    t.wait(5000);
    assert_eq!((t.sub(), t.has("f1"), t.bases().len(), t.unsaved()), ("".into(), is("Pair", 3), 0, false));
}

#[gpui::test]
fn the_error_pages_back_closes(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.cx.update(|_, cx| open_sub("editor", "gone", cx));
    t.run();
    assert_eq!(s(&t.ed(), "error"), "Factory not found");
    t.act("e-back");
    t.run();
    assert_eq!((t.sub(), t.asked()), ("".into(), None));
}

#[gpui::test]
fn another_factory_or_a_run_opens_once_this_one_is_saved(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.typed("Mine");
    t.cx.update(|_, cx| open_sub("editor", "f2", cx));
    t.run();
    assert_eq!((t.has("f1"), t.sub(), t.name()), (is("Mine", 4), "editor f2".into(), "Other".into()));
    t.mode(Mode::Refuse);
    t.typed("Theirs");
    t.cx.update(|_, cx| open_run_in_tab("r1", cx));
    t.run();
    assert_eq!((t.sub(), t.name(), t.asked().is_some()), ("editor f2".into(), "Theirs".into(), true));
    t.answer(false);
    assert_eq!((t.sub(), t.name()), ("editor f2".into(), "Theirs".into()));
    // Asked for two places: the last one is where it goes.
    t.cx.update(|_, cx| { open_sub("editor", "f1", cx); open_run_in_tab("r1", cx); });
    t.run();
    t.answer(true);
    assert_eq!((t.sub(), t.unsaved()), ("viewer r1".into(), false));
}

// ─── Signing out (4) ───

#[gpui::test]
fn a_sign_out_saves_what_was_typed(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.typed("Mine");
    assert!(t.unsaved());
    t.sign_out();
    assert_eq!((t.has("f1"), t.unsaved(), t.sub()), (is("Mine", 4), false, "".into()));
    // With a save on its way: what came after it goes too.
    t.sign_in("ada");
    t.cx.update(|_, cx| open_sub("editor", "f1", cx));
    t.run();
    t.typed("Mine 1");
    t.act("e-save");
    t.typed("Mine 2");
    t.sign_out();
    assert_eq!((t.has("f1"), t.bases()), (is("Mine 2", 6), vec![3, 4, 5]));
}

#[gpui::test]
fn what_a_sign_out_could_not_save_is_there_for_the_same_person(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.mode(Mode::Down);
    t.typed("Mine");
    t.sign_out();
    assert_eq!((t.unsaved(), t.sub(), t.asked()), (false, "".into(), None));
    assert_eq!(t.all(), ["\u{201c}Mine\u{201d}, changed by ada, is not on the server yet."]);
    t.mode(Mode::Up);
    t.sign_in("grace");
    assert_eq!((t.sub(), t.has("f1")), ("".into(), is("Pair", 3)), "not theirs");
    t.sign_out();
    t.sign_in("ada");
    assert_eq!((t.sub(), t.name(), t.save(), t.has("f1"), t.unsaved()), ("editor f1".into(), "Mine".into(), "Saved".into(), is("Mine", 4), false));
}

/// Phase 8, job L: a kept factory is out of the kept ones only once it is on show (J1).
#[gpui::test]
fn a_kept_factory_stays_kept_until_it_is_shown(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.mode(Mode::Down);
    t.typed("Mine");
    t.sign_out();
    t.sign_in("grace");
    t.mode(Mode::Up);
    t.cx.update(|_, cx| open_sub("editor", "f2", cx));
    t.run();
    t.mode(Mode::Refuse);
    t.typed("Hers");
    // The sign-in passes to ada with grace's on show: it cannot be saved, and it stays.
    t.sign_in("ada");
    assert!(t.asked().is_some());
    t.answer(false);
    assert_eq!((t.name(), t.unsaved()), ("Hers".into(), true));
    assert!(t.all().iter().any(|x| x.contains("Mine")), "{:?}", t.all());
    // Opened by its name, it is what was typed, not the server's.
    t.mode(Mode::Up);
    t.cx.update(|_, cx| open_sub("editor", "f1", cx));
    t.run();
    assert_eq!((t.name(), t.has("f1"), t.has("f2"), t.unsaved()), ("Mine".into(), is("Mine", 4), is("Hers", 4), false));
}

/// With the question up another leave only changes the place (J2).
#[gpui::test]
fn left_again_with_the_question_up_only_the_place_changes(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.mode(Mode::Refuse);
    t.typed("Mine");
    t.cx.update(|_, cx| open_sub("editor", "f2", cx));
    t.run();
    let (q, saves) = (t.asked(), t.bases().len());
    assert!(q.is_some());
    t.cx.update(|_, cx| open_run_in_tab("r1", cx));
    t.run();
    assert_eq!((t.asked(), t.bases().len(), t.sub(), t.name()), (q, saves, "editor f1".into(), "Mine".into()));
    t.answer(true);
    assert_eq!((t.sub(), t.unsaved(), t.asked()), ("viewer r1".into(), false, None));
}

/// Another dialog in the question's place takes its answer with it; asked anew, it goes where asked last (J2).
#[gpui::test]
fn a_question_another_dialog_took_the_place_of_is_asked_again(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.mode(Mode::Refuse);
    t.typed("Mine");
    t.act("e-back");
    t.run();
    t.cx.update(|window, cx| w::confirm(window, cx, w::Confirm { title: "Something else?".into(), message: "".into(), ok: "Yes".into(), danger: false }, |_, _| {}));
    t.run();
    assert_eq!((t.asked().unwrap().starts_with("Something else?"), t.name()), (true, "Mine".into()));
    t.cx.update(|_, cx| open_sub("editor", "f2", cx));
    t.run();
    assert!(t.asked().unwrap().starts_with("Leave without saving?"));
    t.answer(true);
    assert_eq!((t.sub(), t.name(), t.unsaved()), ("editor f2".into(), "Other".into(), false));
}

/// A sign-out asks about this person's only; quitting about everybody's, with whose it is (J4).
#[gpui::test]
fn whose_it_is_that_is_not_saved(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.mode(Mode::Down);
    t.typed("Mine");
    t.sign_out();
    t.mode(Mode::Up);
    t.sign_in("owner");
    assert!(!t.unsaved(), "ada's is no matter of the owner's sign-out");
    let heard = Rc::new(RefCell::new(vec![]));
    let h = heard.clone();
    t.cx.update(|_, cx| save_unsaved(cx, move |ok, _| h.borrow_mut().push(ok)));
    t.run();
    assert_eq!(*heard.borrow(), [true]);
    t.cx.update(|_, cx| open_sub("editor", "f2", cx));
    t.run();
    t.typed("Ours");
    assert_eq!((t.unsaved(), t.all()), (true, vec!["\u{201c}Ours\u{201d} is not on the server yet.".into(), "\u{201c}Mine\u{201d}, changed by ada, is not on the server yet.".into()]));
}

/// A sign-out answers who waits for a save: not saved (J5).
#[gpui::test]
fn a_sign_out_answers_who_waits_for_a_save(cx: &mut TestAppContext) {
    let mut t = start(cx);
    let heard = Rc::new(RefCell::new(vec![]));
    t.typed("Mine");
    let h = heard.clone();
    t.cx.update(|_, cx| save_unsaved(cx, move |ok, _| h.borrow_mut().push(ok)));
    let st = t.stores.clone();
    t.cx.update(|_, cx| { st.session.update(cx, |s, _| s.api = None); on_signed_out(&st, cx); });
    assert_eq!(*heard.borrow(), [false]);
    t.run();
    assert_eq!((heard.borrow().len(), t.has("f1")), (1, is("Mine", 4)));
}

// ─── A window out of sight (8) ───

/// A run's graph on show, its answers given by hand.
fn on_a_run<'a>(cx: &'a mut TestAppContext, named: &[&str]) -> T<'a> {
    let mut t = start(cx);
    t.runs(named);
    t.at("runs");
    t.cx.update(|window, _| window.activate_window());
    let desk = t.desk.clone();
    t.cx.update(|window, cx| {
        let screen = Screen::new(window, cx);
        desk.update(cx, |d, cx| { d.0 = Some(screen.into()); cx.notify(); });
        open_sub("viewer", "r1", cx);
    });
    t.run();
    t.wait(1000);
    assert_eq!(t.reads(), 1);
    t
}
impl T<'_> {
    /// How often the run was read since the last look.
    fn reads(&mut self) -> usize { self.gets().iter().filter(|p| *p == "factory-runs/get").count() }
}

#[gpui::test]
fn it_ticks_and_is_read_only_while_on_show_and_live(cx: &mut TestAppContext) {
    let mut t = on_a_run(cx, &["running"]);
    let ticking = |t: &mut T| t.cx.update(|_, cx| w::elapsed::ticking(cx));
    assert!(ticking(&mut t));
    t.wait(50_000);
    assert_eq!(t.reads(), 0, "no read every few seconds");
    t.wait(12_000);
    assert_eq!(t.reads(), 1);
    // Another tab: it is not drawn, so nothing ticks. Back: read at once.
    let desk = t.desk.clone();
    let was = t.cx.update(|_, cx| { let v = desk.update(cx, |d, cx| { cx.notify(); d.0.take() }); on_tab("kanban", cx); v });
    t.wait(200_000);
    assert_eq!((ticking(&mut t), t.reads()), (false, 0));
    t.cx.update(|_, cx| { on_tab("factories", cx); desk.update(cx, |d, cx| { d.0 = was; cx.notify(); }); });
    t.wait(1000);
    assert_eq!((ticking(&mut t), t.reads()), (true, 1));
    // The run ended: one read says so, and no more.
    t.runs(&["merged"]);
    t.event("factoryRun", json!({ "id": "r1", "project": "demo", "status": "merged" }));
    t.wait(1000);
    t.reads();
    t.wait(200_000);
    assert_eq!((ticking(&mut t), t.reads()), (false, 0));
}

#[gpui::test]
fn nothing_ticks_in_a_window_out_of_sight(cx: &mut TestAppContext) {
    let mut t = on_a_run(cx, &["running"]);
    let ticking = |t: &mut T| t.cx.update(|_, cx| w::elapsed::ticking(cx));
    assert!(ticking(&mut t));
    for hide in [true, false] {
        t.reads();
        // Hidden or minimised; then: behind another window.
        if hide { t.cx.simulate_visibility_change(gpui::WindowVisibility::Hidden); } else { t.cx.deactivate_window(); }
        t.run();
        t.wait(200_000);
        assert_eq!((t.reads(), ticking(&mut t)), (0, false), "hidden: {hide}");
        // Events meanwhile wait for it, where it is not seen at all.
        if hide { t.event("factoryRun", json!({ "id": "r1", "project": "demo" })); t.event("factoryRun", json!({ "id": "r1", "project": "demo" })); t.wait(1000); assert_eq!(t.reads(), 0); }
        // Back: one read, and it ticks again.
        if hide { t.cx.simulate_visibility_change(gpui::WindowVisibility::Visible); } else { t.cx.update(|window, _| window.activate_window()); }
        t.run();
        t.wait(1000);
        assert_eq!((t.reads(), ticking(&mut t)), (1, true), "back: {hide}");
    }
}

// ─── Events (9) ───

#[gpui::test]
fn a_burst_of_events_is_one_read(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.runs(&["merged"]);
    t.at("panel");
    for _ in 0..5 { t.event("factoryRun", json!({ "id": "r1", "project": "demo", "status": "merged" })); t.wait(20); }
    assert!(t.gets().is_empty(), "gathered");
    t.wait(250);
    assert_eq!(t.gets(), ["factory-runs", "factory-triggers"]);
    // Another project's run is nothing to it.
    t.event("factoryRun", json!({ "id": "r7", "project": "other", "status": "merged" }));
    t.wait(1000);
    assert!(t.gets().is_empty());
    // Asked again and again while one is out: one more after it.
    t.cx.update(|_, cx| for _ in 0..4 { fac::panel_load(cx); });
    t.run();
    assert_eq!(t.gets(), ["factory-runs", "factory-triggers", "factory-runs", "factory-triggers"]);
    // The tab too: its one screen shows all three.
    t.at("runs");
    for _ in 0..5 { t.event("factoryRun", json!({ "id": "r1", "project": "demo" })); }
    t.wait(1000);
    assert_eq!(t.gets(), ["factories", "factory-runs", "factory-triggers"]);
}

#[gpui::test]
fn the_editors_autosaves_are_nothing_to_a_run(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.runs(&["running", "merged"]);
    t.triggers(1);
    t.at("panel");
    assert_eq!(t.shows()["panel"]["state"], "live");
    t.gets();
    for _ in 0..3 { t.event("factories", json!({ "id": "f1", "action": "save" })); t.wait(1200); }
    assert!(t.gets().is_empty());
    // Its own: the run is read, the runs are, the triggers are not while it goes.
    t.event("factoryRun", json!({ "id": "r1", "project": "demo", "status": "waiting" }));
    t.wait(1000);
    let asked = t.gets();
    assert!(asked.iter().any(|p| p == "factory-runs") && asked.iter().any(|p| p == "factory-runs/get") && !asked.iter().any(|p| p == "factory-triggers"), "{asked:?}");
    // It ends: they are.
    t.runs(&["merged", "merged"]);
    t.event("factoryRun", json!({ "id": "r1", "project": "demo", "status": "merged" }));
    t.wait(1000);
    assert!(t.gets().iter().any(|p| p == "factory-triggers"));
    // Idle, the library's changes are news.
    t.event("factories", json!({ "id": "f1", "action": "save" }));
    t.wait(1000);
    assert_eq!(t.gets(), ["factory-runs", "factory-triggers"]);
}

// ─── A read that fails (10), the fold (11) ───

#[gpui::test]
fn a_failed_read_is_not_an_empty_list(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.runs(&["merged"]);
    t.triggers(2);
    // Nothing on show yet: why, and Retry.
    t.mode(Mode::Refuse);
    for (page, retry) in [("library", "retry"), ("runs", "retry"), ("cleanup", "retry")] {
        t.cx.update(|_, cx| fac::store::handles(cx).lists.update(cx, |l, _| *l = Default::default()));
        t.at(page);
        assert_eq!((t.shows()[page]["loading"].clone(), t.shows()["library"]["failed"].clone()), (json!(false), json!("The disk is full")), "{page}");
        t.mode(Mode::Up);
        t.act(retry);
        t.run();
        let v = t.shows();
        assert_eq!(v["library"]["failed"], "", "{page}");
        // Read once: it stays when the next one fails.
        t.mode(Mode::Refuse);
        t.act("retry");
        t.run();
        assert_eq!(t.shows()[page], v[page], "{page}");
    }
    assert_eq!(t.shows()["library"]["factories"].as_array().unwrap().len(), 2);
    t.at("panel");
    assert_eq!((t.shows()["panel"]["state"].clone(), t.shows()["panel"]["failed"].clone()), (json!("failed"), json!("The disk is full")));
    t.mode(Mode::Up);
    t.act("panel-retry");
    t.run();
    let v = t.shows()["panel"].take();
    assert_eq!((v["state"].clone(), v["failed"].clone(), v["earlier"].as_array().unwrap().len(), v["triggers"].as_array().unwrap().len()), (json!("idle"), json!(""), 1, 2));
    t.mode(Mode::Refuse);
    t.act("panel-retry");
    t.run();
    assert_eq!(t.shows()["panel"], v);
}

#[gpui::test]
fn triggers_folded_stay_folded(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.runs(&["merged"]);
    t.triggers(1);
    t.at("panel");
    let open = |t: &mut T| t.shows()["panel"]["triggersOpen"].as_bool().unwrap();
    assert!(open(&mut t), "a project's first: there are some");
    t.act("triggers-open");
    t.event("factoryRun", json!({ "id": "r1", "project": "demo" }));
    t.wait(1000);
    assert!(!open(&mut t));
    // Another project's too: the fold is kept on this PC, as the web's.
    let st = t.stores.clone();
    t.cx.update(|_, cx| { st.projects.update(cx, |p, _| p.open = "two".into()); on_project(&st, "two", cx); });
    t.run();
    assert!(!open(&mut t));
    t.act("triggers-open");
    assert!(open(&mut t));
}

// ─── Ctrl+S, a conflict, Reload (13, 14, 15, 18) ───

#[gpui::test]
fn ctrl_s_saves_only_what_changed_and_retry_always(cx: &mut TestAppContext) {
    let mut t = start(cx);
    let key = |t: &mut T| { t.cx.update(|_, cx| act("e-save", "key", "", cx)); t.run(); };
    key(&mut t);
    assert!(t.bases().is_empty());
    t.typed("Mine");
    key(&mut t);
    assert_eq!(t.bases(), [3]);
    t.act("e-save");
    t.run();
    assert_eq!(t.bases(), [3, 4]);
}

#[gpui::test]
fn after_a_conflict_nothing_is_saved_until_it_is_reloaded(cx: &mut TestAppContext) {
    let mut t = start(cx);
    t.elsewhere("f1", "Theirs");
    t.typed("Mine");
    t.wait(1300);
    assert_eq!((t.save(), t.bases()), ("Changed elsewhere".into(), vec![3]));
    // Typing on, undo and Ctrl+S leave it so; the words stay.
    t.typed("Mine too");
    t.act("e-undo");
    t.act("e-redo");
    t.act("e-save");
    t.wait(5000);
    assert_eq!((t.save(), t.bases(), t.name(), t.has("f1"), t.unsaved()), ("Changed elsewhere".into(), vec![3], "Mine too".into(), is("Theirs", 4), true));
    // Back asks, and says so.
    t.act("e-back");
    t.run();
    let q = t.asked().expect("a question");
    assert!(q.contains("changed elsewhere"), "{q}");
    t.answer(false);
    // A Reload that fails says why, and changes nothing.
    t.mode(Mode::Down);
    t.act("e-reload");
    t.run();
    let toast = t.cx.update(|_, cx| w::toast_text(cx).to_string());
    assert!(toast.starts_with("Could not reload it: "), "{toast}");
    assert_eq!((t.save(), t.name()), ("Changed elsewhere".into(), "Mine too".into()));
    t.mode(Mode::Up);
    t.act("e-reload");
    t.run();
    assert_eq!((t.save(), t.name(), t.unsaved()), ("Saved".into(), "Theirs".into(), false));
    t.typed("Ours");
    t.wait(1300);
    assert_eq!((t.save(), t.has("f1")), ("Saved".into(), is("Ours", 5)));
}

#[gpui::test]
fn a_reload_puts_down_what_is_dragged(cx: &mut TestAppContext) {
    let mut t = start(cx);
    let at = |t: &mut T| { let e = t.ed(); let w = e["nodes"].as_array().unwrap().iter().find(|x| x["id"] == "w").unwrap().clone(); (w["x"].as_f64().unwrap(), w["y"].as_f64().unwrap()) };
    let was = at(&mut t);
    let view = t.cx.update(|_, cx| { let h = fac::store::handles(cx); edit::EditView::new(&h.edit, cx) });
    let desk = t.desk.clone();
    t.cx.update(|_, cx| desk.update(cx, |d, cx| { d.0 = Some(view.into()); cx.notify(); }));
    t.wait(600);
    let from = t.cx.update(|_, cx| edit::flow_view(cx).unwrap().read(cx).place_of("w", "", cx)).expect("drawn");
    let (left, off) = (gpui::MouseButton::Left, gpui::Modifiers::default());
    let to = |t: &mut T, by: f32| { t.cx.simulate_mouse_move(from + gpui::point(gpui::px(by), gpui::px(0.)), left, off); };
    t.cx.simulate_mouse_move(from, None, off);
    t.cx.simulate_mouse_down(from, left, off);
    to(&mut t, 40.0); to(&mut t, 80.0);
    t.act("e-reload");
    // Still held while the answer is on its way.
    to(&mut t, 160.0);
    t.run();
    to(&mut t, 240.0);
    t.cx.simulate_mouse_up(from + gpui::point(gpui::px(240.), gpui::px(0.)), left, off);
    t.wait(5000);
    let e = t.ed();
    assert_eq!((at(&mut t), t.save(), e["canUndo"].clone(), t.has("f1")), (was, "Saved".into(), json!(false), is("Pair", 3)));
}
