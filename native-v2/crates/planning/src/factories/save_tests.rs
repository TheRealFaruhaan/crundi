//! The editor with a server of its own (a thread that keeps versions as
//! src/factory-store.js does): one save at a time, what leaves the editor,
//! a sign-out; and the lists, when a read fails. Each as it went wrong.

// (No glob: gpui's own `test` would come with it.)
use super::{act, edit, edit_field, model::s, on_batch, on_signed_in, on_signed_out, open_run_in_tab, open_sub, save_unsaved, store, unsaved, with};
use crundi_core::{api::{Api, Tokens}, live::Event};
use crundi_shell::Stores;
use crundi_widgets as w;
use gpui::{IntoElement as _, ParentElement as _, Styled as _, TestAppContext, VisualTestContext};
use serde_json::{json, Value};
use std::{cell::RefCell, collections::HashMap, io::{BufRead, BufReader, Read, Write}, net::{TcpListener, TcpStream}, rc::Rc, sync::{Arc, Mutex}, time::{Duration, Instant}};

#[derive(Clone, Copy, PartialEq)]
enum Mode { Up, Down, Refuse }

struct Srv { factories: HashMap<String, Value>, mode: Mode, saves: Vec<Value>, asked: Vec<String> }

impl Srv {
    fn answer(&mut self, path: &str, body: Value) -> Value {
        self.asked.push(path.to_string());
        let id = path.split("id=").nth(1).unwrap_or("");
        if path.starts_with("/api/factories/get?") {
            return match self.factories.get(id) { Some(f) => json!({ "ok": true, "factory": f, "validation": { "ok": true } }), None => json!({ "ok": false, "error": "Factory not found" }) };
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
    let a = { let mut s = s.lock().unwrap(); if s.mode == Mode::Down { return None; } s.answer(&path, serde_json::from_slice(&b).unwrap_or(Value::Null)) }.to_string();
    write!(c, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{a}", a.len()).ok()
}

/// A window for the questions and the toasts.
struct Desk;
impl gpui::Render for Desk {
    fn render(&mut self, _: &mut gpui::Window, cx: &mut gpui::Context<Self>) -> impl gpui::IntoElement { gpui::div().size_full().child(w::ask_layer(cx)).into_any_element() }
}

struct T<'a> { cx: &'a mut VisualTestContext, srv: Arc<Mutex<Srv>>, stores: Stores, api: Api }

/// Signed in, the Factories tab on show, "Pair" (f1, version 3) in its editor.
fn start(cx: &mut TestAppContext) -> T<'_> {
    let named = |id: &str, name: &str| { let mut f = super::redraw_tests::factory(); f["id"] = json!(id); f["name"] = json!(name); (id.to_string(), f) };
    let srv = Arc::new(Mutex::new(Srv { factories: [named("f1", "Pair"), named("f2", "Other")].into(), mode: Mode::Up, saves: vec![], asked: vec![] }));
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    let s2 = srv.clone();
    std::thread::spawn(move || for c in l.incoming().flatten() { serve(&s2, c); });
    let api = Api::new(&base, Tokens { access: "a".into(), refresh: "r".into(), expires_at: Instant::now() + Duration::from_secs(9999) }, |_| {});
    let stores = cx.update(crundi_shell::init);
    cx.update(gpui_component::init);
    let (_, cx) = cx.add_window_view(|_, _| Desk);
    let mut t = T { cx, srv, stores, api };
    t.sign_in("ada");
    t.cx.update(|_, cx| { with(cx, |f| f.cur_tab = "factories".into()); open_sub("editor", "f1", cx); });
    t.run();
    assert_eq!(t.save(), "Saved");
    t
}

impl T<'_> {
    fn run(&mut self) { self.cx.run_until_parked(); }
    fn wait(&mut self, ms: u64) { self.cx.executor().advance_clock(Duration::from_millis(ms)); self.run(); }
    fn sign_in(&mut self, who: &str) {
        let (st, api, who) = (self.stores.clone(), self.api.clone(), who.to_string());
        self.cx.update(|_, cx| { st.session.update(cx, |s, _| { s.api = Some(api); s.username = who; }); on_signed_in(&st, cx); });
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
    assert!(q.starts_with("Leave without saving?") && q.contains("The disk is full"), "{q}");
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
    assert_eq!((t.unsaved(), t.sub(), t.asked()), (true, "".into(), None));
    t.mode(Mode::Up);
    t.sign_in("grace");
    assert_eq!((t.sub(), t.has("f1")), ("".into(), is("Pair", 3)), "not theirs");
    t.sign_out();
    t.sign_in("ada");
    assert_eq!((t.sub(), t.name(), t.save(), t.has("f1"), t.unsaved()), ("editor f1".into(), "Mine".into(), "Saved".into(), is("Mine", 4), false));
}
