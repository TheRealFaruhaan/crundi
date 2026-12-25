//! The host against a small server on this machine: what it asks, and what
//! two copies of one widget hear of the answers.

use super::*;
use crundi_core::voiceio::Out;
use crundi_native_widgets::{Action, Do, Export, Native, Pick, Play, Played, Player, Track, Upload};
use crundi_testkit::{show, window, Fake};
use std::{cell::{Cell, RefCell}, io::{BufRead, BufReader, Read, Write}, net::TcpListener, rc::Rc, sync::{mpsc, Arc, Mutex}};
use super::widget::State;
use core::prelude::v1::test;

/// A server that answers with any bytes: `answer(path, head, body)` gives
/// the status, the kind and the body. (The testkit's speaks JSON only.)
fn raw(answer: impl Fn(&str, &str, &[u8]) -> (u16, &'static str, Vec<u8>) + Send + 'static) -> Fake {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    std::thread::spawn(move || for s in l.incoming() {
        let Ok(s) = s else { return };
        let mut r = BufReader::new(s);
        let (mut line, mut head) = (String::new(), String::new());
        if r.read_line(&mut line).is_err() || line.is_empty() { continue; }
        let path = line.split_whitespace().nth(1).unwrap_or("").to_string();
        loop {
            let mut h = String::new();
            if r.read_line(&mut h).is_err() || h.trim().is_empty() { break; }
            head += &h.to_lowercase();
        }
        let len = head.lines().find_map(|h| h.strip_prefix("content-length:")).and_then(|n| n.trim().parse().ok()).unwrap_or(0);
        let mut body = vec![0; len];
        if r.read_exact(&mut body).is_err() { continue; }
        let (code, kind, a) = answer(&path, &head, &body);
        let w = r.get_mut();
        write!(w, "HTTP/1.1 {code} OK\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", a.len()).ok();
        w.write_all(&a).ok();
    });
    let mut f = Fake::start(|_, _| Value::Null);
    f.base = base;
    f
}

/// What the server has: the document's answer, the values and the store.
#[derive(Clone)]
struct Has(Arc<Mutex<Value>>);
impl Has {
    fn new(view: Value, data: Value, store: Value) -> Has {
        Has(Arc::new(Mutex::new(json!({
            "doc": { "ok": true, "kind": "native", "view": view, "chipView": [], "when": [], "state": {}, "storeDefaults": {}, "widget": { "id": "w", "project": "demo", "title": "W" }, "grant": { "needed": false } },
            "data": data, "store": store, "list": [{ "id": "w", "state": "open" }], "refuse": null,
        }))))
    }
    fn set(&self, at: &str, v: Value) { *self.0.lock().unwrap().pointer_mut(at).unwrap() = v; }
    fn get(&self, at: &str) -> Value { self.0.lock().unwrap().pointer(at).cloned().unwrap_or(Value::Null) }
    fn serve(&self) -> (Fake, Arc<Mutex<Vec<String>>>) {
        let (me, asked) = (self.clone(), Arc::new(Mutex::new(Vec::<String>::new())));
        let log = asked.clone();
        let f = Fake::start(move |path, body| {
            log.lock().unwrap().push(path.into());
            let mut h = me.0.lock().unwrap();
            let p = path.split('?').next().unwrap();
            match p {
                "/api/widgets/doc" => h["doc"].clone(),
                "/api/widgets/data" if path.contains("storeOnly") => json!({ "ok": true, "data": {}, "store": h["store"] }),
                "/api/widgets/data" => match path.split("source=").nth(1) {
                    Some(s) => json!({ "ok": true, "data": { s: h["data"][s] } }),
                    None => json!({ "ok": true, "data": h["data"], "store": h["store"] }),
                },
                "/api/widgets" => json!({ "ok": true, "widgets": h["list"] }),
                "/api/widgets/call" => {
                    if !h["refuse"].is_null() { return json!({ "ok": false, "said": h["refuse"], "error": h["refuse"] }); }
                    if body["op"] == "store.set" { let k = body["args"]["key"].as_str().unwrap().to_string(); h["store"][k] = body["args"]["value"].clone(); }
                    json!({ "ok": true })
                }
                _ => json!({ "ok": true }),
            }
        });
        (f, asked)
    }
}

/// A frame with copies of the widget in it, some of them or none.
struct Two { places: Vec<Place> }
impl Render for Two {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div().size_full().flex().flex_col().children(self.places.clone().into_iter().map(|p| body("demo", "w", p, window, cx)))
    }
}
fn two(cx: &mut VisualTestContext) -> Entity<Two> {
    let v = cx.new(|_| Two { places: vec![Place::Cell, Place::Dock] });
    show(cx, v.clone().into());
    v
}
fn the(cx: &mut VisualTestContext) -> Entity<Widget> { cx.update(|_, cx| find("demo", "w", cx)).expect("the host") }
fn event(kind: &str, source: &str, cx: &mut VisualTestContext) { cx.update(|_, cx| on_event(&json!({ "project": "demo", "id": "w", "kind": kind, "source": source }), cx)); }
fn copies(cx: &mut VisualTestContext) -> Vec<Entity<Native>> { let w = the(cx); cx.update(|_, cx| w.read(cx).live.natives()) }

#[gpui::test]
fn one_host_for_two_copies(cx: &mut TestAppContext) {
    let has = Has::new(json!([{ "type": "text", "text": "{{d.n}}" }]), json!({ "d": { "value": { "n": 1 }, "rev": 4 } }), json!({ "k": 1 }));
    let (f, asked) = has.serve();
    let cx = window(cx, &f);
    let v = two(cx);
    assert_eq!(asked.lock().unwrap().iter().filter(|p| p.contains("/doc?")).count(), 1, "one reading for both");
    let (w, all) = (the(cx), copies(cx));
    assert_eq!(all.len(), 2);
    cx.update(|_, cx| { let l = &w.read(cx).live; assert_eq!((l.rev("d"), l.loaded(), l.data("d").map(|v| (*v).clone())), (Some(4), true, Some(json!({ "n": 1 })))); });
    // One goes and comes back: the same copy, with what it had.
    v.update(cx, |v, cx| { v.places.pop(); cx.notify(); });
    cx.run_until_parked();
    // (What a frame lets go of is told with the next update.)
    cx.update(|_, _| {});
    assert_eq!(cx.update(|_, cx| w.read(cx).props(cx)["onScreen"].clone()), 1);
    v.update(cx, |v, cx| { v.places.push(Place::Dock); cx.notify(); });
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| w.read(cx).props(cx)["onScreen"].clone()), 2);
    assert_eq!(copies(cx), all);
}

#[gpui::test]
fn why_it_is_not_there_and_retry(cx: &mut TestAppContext) {
    let has = Has::new(json!([]), json!({}), json!({}));
    let good = has.get("/doc");
    has.set("/doc", json!({ "ok": false, "error": "No such widget" }));
    let (f, _) = has.serve();
    let cx = window(cx, &f);
    two(cx);
    let w = the(cx);
    assert_eq!(cx.update(|_, cx| w.read(cx).state.clone()), State::Failed("No such widget".into()));
    has.set("/doc", json!({ "ok": true, "kind": "native", "view": null }));
    cx.update(|_, cx| reload("demo", "w", cx));
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| w.read(cx).state.clone()), State::Refused(String::new()));
    has.set("/doc", good);
    event("doc", "", cx);
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| w.read(cx).state.clone()), State::Ready);
}

#[gpui::test]
fn the_values_are_there_before_the_copies_are_told(cx: &mut TestAppContext) {
    let has = Has::new(json!([{ "type": "text", "text": "{{d.n}}" }]), json!({ "d": { "value": { "n": 1 }, "rev": 1 }, "e": { "value": 1, "rev": 1 } }), json!({}));
    let (f, asked) = has.serve();
    let cx = window(cx, &f);
    let v = cx.new(|_| Two { places: vec![Place::Cell, Place::Dock] });
    // Drawn, and an event comes before the first answer: it is asked after that one.
    let w = cx.update(|_, cx| host("demo", "w", cx));
    event("data", "d", cx);
    assert!(!cx.update(|_, cx| w.read(cx).live.loaded()));
    show(cx, v.into());
    assert_eq!(asked.lock().unwrap().iter().map(|p| p.split('?').next().unwrap().to_string() + if p.contains("source=d") { " d" } else { "" }).collect::<Vec<_>>(), ["/api/widgets/doc", "/api/widgets/data", "/api/widgets/data d"]);
    has.set("/data/d", json!({ "value": { "n": 2 }, "rev": 2 }));
    let revs = Rc::new(Cell::new(0));
    let subs: Vec<Subscription> = copies(cx).iter().map(|n| cx.update(|_, cx| { let (w, revs) = (w.clone(), revs.clone()); cx.observe(n, move |_, cx| { assert_eq!(w.read(cx).live.rev("d"), Some(2)); revs.set(revs.get() + 1); }) })).collect();
    event("data", "d", cx);
    cx.run_until_parked();
    drop(subs);
    assert_eq!(cx.update(|_, cx| w.read(cx).live.rev("d")), Some(2));
    assert!(revs.get() <= 2);
}

#[gpui::test]
fn saves_of_one_key_go_one_after_the_other(cx: &mut TestAppContext) {
    let has = Has::new(json!([]), json!({}), json!({ "k": 0 }));
    let (f, _) = has.serve();
    let cx = window(cx, &f);
    two(cx);
    let w = the(cx);
    let live = cx.update(|_, cx| w.read(cx).live.clone());
    let said = Rc::new(std::cell::RefCell::new(vec![]));
    for n in 1..=3 { let said = said.clone(); cx.update(|_, cx| live.store_set("k", json!(n), Box::new(move |r, _| said.borrow_mut().push((n, r.is_ok()))), cx)); }
    // An older echo meanwhile is not taken for the newer value.
    cx.update(|_, cx| live.take_store(&json!({ "k": 0, "other": 5 }), cx));
    cx.run_until_parked();
    assert_eq!(*said.borrow(), [(1, true), (2, true), (3, true)]);
    assert_eq!(f.posts("/api/widgets/call").iter().map(|p| p["args"]["value"].clone()).collect::<Vec<_>>(), [json!(1), json!(2), json!(3)]);
    assert_eq!(cx.update(|_, _| live.data("store")).unwrap()["k"], json!(3));
    // Refused: the server's words, and the other copies keep what it has.
    has.set("/refuse", json!("the store is full"));
    let why = Rc::new(std::cell::RefCell::new(None));
    let to = why.clone();
    cx.update(|_, cx| live.store_set("k", json!(9), Box::new(move |r, _| *to.borrow_mut() = r.err()), cx));
    cx.run_until_parked();
    assert_eq!(why.borrow().as_deref(), Some("the store is full"));
    assert_eq!(cx.update(|_, _| live.data("store")).unwrap()["k"], json!(3));
}

#[gpui::test]
fn closed_and_signed_out_it_ends(cx: &mut TestAppContext) {
    let has = Has::new(json!([]), json!({}), json!({}));
    let (f, _) = has.serve();
    let cx = window(cx, &f);
    two(cx);
    let w = the(cx);
    has.set("/list", json!([{ "id": "w", "state": "closed" }]));
    event("list", "", cx);
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| w.read(cx).state.clone()), State::Ended);
    has.set("/list", json!([{ "id": "w", "state": "open" }]));
    event("list", "", cx);
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| w.read(cx).state.clone()), State::Ready, "opened again");
    cx.update(|_, cx| signed_out(cx));
    assert_eq!(cx.update(|_, cx| w.read(cx).state.clone()), State::Ended);
    assert!(cx.update(|_, cx| every(cx)).is_empty());
}

// ─── Its files (9.13, 9.14) ───

/// What was asked, with the sign-in it carried; and what the server has.
#[derive(Clone, Default)]
struct Files(Arc<Mutex<(Vec<(String, bool)>, Vec<Value>)>>);
impl Files {
    fn asked(&self, what: &str) -> Vec<(String, bool)> { self.0.lock().unwrap().0.iter().filter(|(p, _)| p.contains(what)).cloned().collect() }
    fn posted(&self) -> Vec<Value> { self.0.lock().unwrap().1.clone() }
}
/// A second of sound.
fn wav(seconds: f64) -> Vec<u8> { crundi_core::capture::wav16(&vec![0.25; (48_000. * seconds) as usize]) }
const PNG: &[u8] = include_bytes!("../../../../app/assets/icon-256.png");

fn full(view: Value) -> (Fake, Files) {
    let log = Files::default();
    let to = log.clone();
    let f = raw(move |path, head, body| {
        to.0.lock().unwrap().0.push((path.into(), head.contains("authorization:")));
        let js = |c: u16, v: Value| (c, "application/json", v.to_string().into_bytes());
        let body: Value = serde_json::from_slice(body).unwrap_or(Value::Null);
        let p = path.split('?').next().unwrap();
        if p == "/api/widgets/upload" || p == "/api/widgets/call" { to.0.lock().unwrap().1.push(body.clone()); }
        match p {
            "/api/widgets/doc" => js(200, json!({ "ok": true, "kind": "native", "view": view, "voice": true, "widget": { "id": "w", "project": "demo" } })),
            "/api/widgets/data" => js(200, json!({ "ok": true, "data": {}, "store": {} })),
            "/api/widgets/upload" if body["name"] == "large.bin" => js(413, json!({ "ok": false, "error": "it is larger than 20 MB" })),
            "/api/widgets/upload" => js(200, json!({ "ok": true, "file": { "ref": "files/1-a.txt", "name": "a.txt", "size": 3 } })),
            "/api/voice/speak" if body["text"] == "no" => js(400, json!({ "ok": false, "error": "the limit is reached" })),
            "/api/voice/speak" => (200, "audio/L16; rate=16000; channels=1", vec![1; 32_000]),
            "/web.wav" => (200, "audio/wav", wav(2.)),
            "/api/widgets/file" => match path.split("path=").nth(1).unwrap().split('&').next().unwrap() {
                "chime.wav" => (200, "audio/wav", wav(10.)),
                "one.wav" => (200, "audio/wav", wav(1.)),
                "old.mp3" => (200, "audio/mpeg", b"ID3\x04 and so on".to_vec()),
                ".%2Fp.png" => (200, "image/png", PNG.to_vec()),
                "report.txt" => (200, "text/plain", b"all of it".to_vec()),
                _ => js(404, json!({ "ok": false, "error": "No such file" })),
            },
            _ => js(200, json!({ "ok": true })),
        }
    });
    (f, log)
}

/// What came of something, in order.
type Heard<T> = Rc<RefCell<Vec<T>>>;
fn heard<T>() -> Heard<T> { Rc::default() }
/// Until it is so, at most ten seconds of real time (the clock stands): what
/// comes over a socket is waited for itself, however slow the machine.
fn until(what: &str, mut so: impl FnMut() -> bool, cx: &mut VisualTestContext) {
    let end = std::time::Instant::now() + Duration::from_secs(10);
    loop {
        cx.run_until_parked();
        if so() { return; }
        assert!(std::time::Instant::now() < end, "not in ten seconds: {what}");
        std::thread::sleep(Duration::from_millis(5));
    }
}
fn wait(ms: u64, cx: &mut VisualTestContext) { cx.executor().advance_clock(Duration::from_millis(ms)); cx.run_until_parked(); }
fn live(cx: &mut VisualTestContext) -> Rc<widget::Live> { let w = the(cx); cx.update(|_, cx| w.read(cx).live.clone()) }
fn act(live: &Rc<widget::Live>, what: Do, cx: &mut VisualTestContext) -> Heard<Result<Value, String>> {
    let (said, press) = (heard(), true);
    let to = said.clone();
    cx.update(|_, cx| live.act(Action { what, press, done: Box::new(move |r, _| to.borrow_mut().push(r)) }, cx));
    said
}

#[gpui::test]
fn pictures_come_from_the_widgets_address_once_for_both_copies(cx: &mut TestAppContext) {
    let (f, log) = full(json!([{ "type": "image", "src": "./p.png" }, { "type": "image", "src": "./gone.png", "height": 50 }, { "type": "image", "src": "https://elsewhere.example/p.png", "height": 50 }, { "type": "download", "style": "row", "label": "Report", "from": { "path": "report.txt" } }]));
    let cx = window(cx, &f);
    two(cx);
    wait(0, cx);
    let live = live(cx);
    assert_eq!(log.asked("path=.%2Fp.png"), [("/api/widgets/file?project=demo&id=w&path=.%2Fp.png".to_string(), true)]);
    assert_eq!(log.asked("path=.%2Fgone.png").len(), 1);
    assert!(log.asked("elsewhere").is_empty());
    assert_eq!(live.file("report.txt").size, Some(9));
    // It is here: the source answers with it.
    let Some(ImageSource::Custom(source)) = live.file("./p.png").image else { panic!() };
    let size = Rc::new(Cell::new(None));
    let (to, seen) = (size.clone(), source.clone());
    let v = cx.new(|_| Draws(Rc::new(move |window, cx| to.set(Some(seen(window, cx).unwrap().unwrap().size(0).width.0)))));
    show(cx, v.into());
    assert_eq!(size.get(), Some(256));
    assert_eq!(log.asked("path=.%2Fp.png").len(), 1);
}
struct Draws(Rc<dyn Fn(&mut Window, &mut App)>);
impl Render for Draws { fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement { (self.0)(window, cx); div() } }

/// The driver's answer for the dialogs is one for the whole process.
static PICKS: Mutex<()> = Mutex::new(());

#[gpui::test]
fn a_download_is_saved_where_the_person_says(cx: &mut TestAppContext) {
    let _g = PICKS.lock().unwrap_or_else(|e| e.into_inner());
    let (f, log) = full(json!([]));
    let cx = window(cx, &f);
    two(cx);
    let live = live(cx);
    let d = std::env::temp_dir().join(format!("crundi-nwd-{}", std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    let get = |from: Export, name: &str, cx: &mut VisualTestContext| {
        crundi_core::driver::set_pick(Some(d.join(name)));
        let said = act(&live, Do::Download { name: name.into(), from }, cx);
        wait(0, cx);
        said.borrow_mut().pop().unwrap()
    };
    assert_eq!(get(Export::File("report.txt".into()), "r.txt", cx), Ok(Value::Null));
    assert_eq!(std::fs::read_to_string(d.join("r.txt")).unwrap(), "all of it");
    assert_eq!(log.asked("path=report.txt").last().unwrap(), &("/api/widgets/file?project=demo&id=w&path=report.txt&download=1".to_string(), true));
    assert_eq!(get(Export::Made(Rc::new(b"a,b".to_vec())), "t.csv", cx), Ok(Value::Null));
    assert_eq!(std::fs::read_to_string(d.join("t.csv")).unwrap(), "a,b");
    assert_eq!(get(Export::File("gone.txt".into()), "g.txt", cx), Err("it is no longer on the server".into()));
    assert_eq!(std::fs::read_dir(&d).unwrap().count(), 2, "nothing half done is left");
    std::fs::remove_dir_all(&d).unwrap();
}

#[gpui::test]
fn the_dialog_gives_the_files_that_were_chosen(cx: &mut TestAppContext) {
    let _g = PICKS.lock().unwrap_or_else(|e| e.into_inner());
    let (f, _) = full(json!([]));
    let cx = window(cx, &f);
    two(cx);
    let (live, got) = (live(cx), heard());
    crundi_core::driver::set_pick(Some("/tmp/a.pdf".into()));
    let to = got.clone();
    cx.update(|_, cx| live.pick(Pick { many: true, endings: vec!["pdf".into()], done: Box::new(move |p, _| to.borrow_mut().push(p)) }, cx));
    assert!(got.borrow().is_empty(), "off the window's thread");
    wait(0, cx);
    assert_eq!(*got.borrow(), [vec![std::path::PathBuf::from("/tmp/a.pdf")]]);
}

#[derive(Debug, PartialEq)]
enum Went { Part(f32), Done(Result<Value, String>) }
fn upload(live: &Rc<widget::Live>, name: &str, cx: &mut VisualTestContext) -> (crundi_native_widgets::UploadId, Heard<Went>) {
    let went = heard();
    let (a, b) = (went.clone(), went.clone());
    let id = cx.update(|_, cx| live.upload(Upload { name: name.into(), mime: "text/plain".into(), bytes: Rc::new(b"abc".to_vec()), progress: Box::new(move |p, _| a.borrow_mut().push(Went::Part(p))), done: Box::new(move |r, _| b.borrow_mut().push(Went::Done(r))) }, cx));
    (id, went)
}

#[gpui::test]
fn uploads_go_up_are_refused_and_are_stopped(cx: &mut TestAppContext) {
    let (f, log) = full(json!([]));
    let cx = window(cx, &f);
    two(cx);
    let w = the(cx);
    let live = live(cx);
    let (_, went) = upload(&live, "a.txt", cx);
    assert!(cx.update(|_, cx| w.read(cx).busy()));
    wait(0, cx);
    assert_eq!(*went.borrow(), [Went::Part(1.), Went::Done(Ok(json!({ "ok": true, "file": { "ref": "files/1-a.txt", "name": "a.txt", "size": 3 } })))]);
    assert_eq!(log.posted(), [json!({ "project": "demo", "id": "w", "name": "a.txt", "mime": "text/plain", "data": "YWJj" })]);
    let (_, went) = upload(&live, "large.bin", cx);
    wait(0, cx);
    assert_eq!(*went.borrow(), [Went::Done(Err("it is larger than 20 MB".into()))]);
    // Stopped, and cut off by the widget's end: neither is told anything.
    let (id, went) = upload(&live, "b.txt", cx);
    cx.update(|_, cx| live.stop_upload(id, cx));
    let (_, other) = upload(&live, "c.txt", cx);
    cx.update(|_, cx| w.update(cx, |w, cx| w.end(cx)));
    wait(500, cx);
    assert!(went.borrow().is_empty() && other.borrow().is_empty());
    assert!(!cx.update(|_, cx| w.read(cx).busy()));
    assert_eq!(log.posted().len(), 2, "nothing of them was sent");
}

/// Stopped in the middle, the request ends there: the server never has all of it.
#[test]
fn an_upload_is_cut_off_where_it_is() {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    let way = files::Way::default();
    let stop = way.clone();
    let server = std::thread::spawn(move || {
        let (mut s, _) = l.accept().unwrap();
        let mut b = vec![0; 1 << 16];
        let mut got = s.read(&mut b).unwrap();
        stop.stop();
        loop { match s.read(&mut b) { Ok(0) | Err(_) => return got, Ok(n) => got += n } }
    });
    let api = crundi_core::api::Api::new(&base, crundi_core::api::Tokens::from_answer(&json!({ "token": "t", "refreshToken": "r" })).unwrap(), |_| {});
    let size = 24 << 20;
    assert_eq!(files::up(&api, json!({}), "a", "", vec![0; size], &way).ok(), Some(Err(String::new())));
    drop(api);
    let got = server.join().unwrap();
    assert!(got < size, "{got} of {size}");
}

/// A frame that scrolls, with a form in it that is higher than the frame.
struct Scrolls(ScrollHandle);
impl Render for Scrolls {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        scrolls("demo", "w", Place::Cell, &self.0, cx);
        div().id("frame").w(px(300.)).h(px(200.)).overflow_y_scroll().track_scroll(&self.0).child(div().w_full().h(px(600.)).child(body("demo", "w", Place::Cell, window, cx)))
    }
}
#[gpui::test]
fn a_field_is_brought_into_view(cx: &mut TestAppContext) {
    let (f, _) = full(json!([{ "type": "code", "text": "a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl\nm\nn\no\np\nq\nr\ns\nt" }]));
    let cx = window(cx, &f);
    let by = ScrollHandle::new();
    let v = { let by = by.clone(); cx.new(|_| Scrolls(by)) };
    show(cx, v.into());
    wait(0, cx);
    let live = live(cx);
    let at = |y: f32| Do::Focus { at: Bounds { origin: point(px(10.), px(y)), size: size(px(50.), px(30.)) } };
    act(&live, at(100.), cx);
    assert_eq!(by.offset().y, px(0.), "it is in view");
    act(&live, at(250.), cx);
    assert_eq!(by.offset().y, px(-92.), "as little as shows it, with some air");
    cx.run_until_parked();
    act(&live, at(-50.), cx);
    assert_eq!(by.offset().y, px(-30.));
}

// ─── Its sounds (9.7, 9.14) ───

/// What a speaker was given: `(begin or not, its rate, its samples)`.
#[derive(Clone, Default)]
struct Ears(Rc<RefCell<Vec<mpsc::Receiver<Out>>>>, Rc<Cell<u32>>);
impl Ears {
    /// No speaker: each opening is kept here. `deaf`: it is through at once, as a PC without one.
    fn listen(deaf: bool, cx: &mut VisualTestContext) -> Ears {
        let e = Ears::default();
        let to = e.clone();
        cx.update(|_, cx| cx.set_global(sound::Speakers(Rc::new(move |done| {
            let (tx, rx) = mpsc::channel();
            to.0.borrow_mut().push(rx);
            if deaf { (1..9).for_each(|n| done(n)); done(1); }
            tx
        }))));
        e
    }
    fn opened(&self) -> usize { self.0.borrow().len() }
    /// The seconds the last speaker was given since it was asked.
    fn given(&self) -> f64 { (self.taken() * 100.).round() / 100. }
    fn taken(&self) -> f64 {
        let (rate, mut s) = (&self.1, 0.);
        for o in self.0.borrow().last().expect("no speaker was opened").try_iter() { match o { Out::Begin(_, r) => rate.set(r), Out::Pcm(_, p) => s += p.len() as f64 / rate.get().max(1) as f64, _ => {} } }
        s
    }
    /// What comes as it is read (speech): waited for until there is so much of it.
    fn given_by(&self, seconds: f64, cx: &mut VisualTestContext) -> f64 {
        let mut s = 0.;
        until(&format!("{seconds} s given"), || { if self.opened() > 0 { s += self.taken(); } s >= seconds - 0.005 }, cx);
        (s * 100.).round() / 100.
    }
    /// So many speakers opened, waited for.
    fn opened_by(&self, n: usize, cx: &mut VisualTestContext) -> usize { until(&format!("{n} speakers"), || self.opened() >= n, cx); self.opened() }
    /// The last speaker is closed: nothing more is heard of it.
    fn closed(&self) -> bool { loop { match self.0.borrow().last().unwrap().try_recv() { Err(e) => return e == mpsc::TryRecvError::Disconnected, Ok(_) => {} } } }
}
fn play(live: &Rc<widget::Live>, track: Track, looped: bool, cx: &mut VisualTestContext) -> (Rc<dyn Player>, Heard<Played>) {
    let told = heard();
    let to = told.clone();
    let p = cx.update(|_, cx| live.play(Play { track, looped, told: Rc::new(move |p, _| to.borrow_mut().push(p)) }, cx));
    until("the track is here or cannot play", || !told.borrow().is_empty(), cx);
    (p, told)
}
fn file(p: &str) -> Track { Track::File(p.into()) }

#[gpui::test]
fn a_player_plays_seeks_pauses_and_ends(cx: &mut TestAppContext) {
    let (f, log) = full(json!([]));
    let cx = window(cx, &f);
    two(cx);
    let (live, w, ears) = (live(cx), the(cx), Ears::listen(false, cx));
    let (p, told) = play(&live, file("chime.wav"), false, cx);
    assert_eq!(*told.borrow(), [Played::Length(10.)]);
    assert_eq!((ears.opened(), ears.given()), (1, 10.));
    let asked = log.asked("").len();
    wait(3000, cx);
    assert_eq!((p.at(), log.asked("").len()), (3., asked), "from memory");
    cx.update(|_, cx| p.seek(8., cx));
    assert_eq!((p.at(), ears.given()), (8., 2.));
    cx.update(|_, cx| p.pause(cx));
    assert!(ears.closed(), "a paused one holds no speaker");
    assert!(!cx.update(|_, cx| w.read(cx).busy()));
    wait(5000, cx);
    assert_eq!(p.at(), 8.);
    cx.update(|_, cx| p.play(cx));
    wait(1999, cx);
    assert_eq!(told.borrow().len(), 1);
    wait(1, cx);
    assert_eq!((told.borrow().last().unwrap(), p.at()), (&Played::Ended, 10.));
    wait(400, cx);
    assert!(ears.closed());
    // Let go in the middle of it, it is silent and says nothing more.
    let (p, told) = play(&live, file("chime.wav"), true, cx);
    assert_eq!(ears.given(), 60., "one that goes round is given a minute of it at once");
    wait(12_000, cx);
    assert_eq!(p.at(), 2.);
    drop(p);
    cx.run_until_parked();
    assert!(ears.closed());
    wait(90_000, cx);
    assert_eq!(*told.borrow(), [Played::Length(10.)]);
}

#[gpui::test]
fn one_sound_a_widget(cx: &mut TestAppContext) {
    let (f, _) = full(json!([]));
    let cx = window(cx, &f);
    two(cx);
    let (live, ears) = (live(cx), Ears::listen(false, cx));
    let (a, heard_a) = play(&live, file("chime.wav"), false, cx);
    wait(1000, cx);
    let (_b, heard_b) = play(&live, file("chime.wav"), false, cx);
    assert_eq!(heard_a.borrow().last(), Some(&Played::Paused));
    // The first again: now the second hears it.
    cx.update(|_, cx| a.play(cx));
    assert_eq!((heard_b.borrow().last(), a.at()), (Some(&Played::Paused), 1.));
    // A sound of the widget's own pauses it too, and is over by itself.
    act(&live, Do::Sound { name: Some("chime".into()), file: String::new(), seconds: 10. }, cx);
    assert_eq!((heard_a.borrow().last(), ears.given()), (Some(&Played::Paused), 0.62));
    assert!(cx.update(|_, cx| the_busy(cx)));
    wait(620, cx);
    assert!(!cx.update(|_, cx| the_busy(cx)));
    // At most so many seconds of a file.
    let n = ears.opened();
    act(&live, Do::Sound { name: None, file: "chime.wav".into(), seconds: 2.5 }, cx);
    ears.opened_by(n + 1, cx);
    assert_eq!(ears.given(), 2.5);
}
fn the_busy(cx: &App) -> bool { find("demo", "w", cx).unwrap().read(cx).busy() }

#[gpui::test]
fn why_a_sound_cannot_play(cx: &mut TestAppContext) {
    let (f, log) = full(json!([]));
    let web = format!("{}/web.wav", f.base);
    let cx = window(cx, &f);
    two(cx);
    let live = live(cx);
    let _ears = Ears::listen(false, cx);
    let mut why = |t: Track| play(&live, t, false, cx).1.borrow_mut().pop().unwrap();
    assert_eq!(why(file("gone.wav")), Played::Failed("No such file".into()));
    assert_eq!(why(file("old.mp3")), Played::Failed("This PC cannot play this file".into()));
    assert_eq!(why(Track::Web(web.clone() + ".gone")), Played::Failed("This PC cannot play this file".into()));
    // Ours goes with the sign-in, another's without it.
    assert_eq!(why(Track::Web(web)), Played::Length(2.));
    assert_eq!(log.asked("/web.wav").iter().map(|a| a.1).collect::<Vec<_>>(), [false, false]);
    assert!(log.asked("path=old.mp3")[0].1);
}

#[gpui::test]
fn without_a_sound_device(cx: &mut TestAppContext) {
    let (f, log) = full(json!([]));
    let cx = window(cx, &f);
    two(cx);
    let live = live(cx);
    let _ears = Ears::listen(true, cx);
    let (_p, told) = play(&live, file("chime.wav"), false, cx);
    wait(200, cx);
    assert_eq!(told.borrow().last(), Some(&Played::Failed("no sound device was found".into())));
    act(&live, Do::Sound { name: Some("chime".into()), file: String::new(), seconds: 10. }, cx);
    wait(200, cx);
    until("Claude is told", || !log.posted().is_empty(), cx);
    assert_eq!(log.posted().last().unwrap()["args"], json!({ "name": "$sound-skipped", "payload": { "reason": "no sound device was found" } }));
    // The person who pressed for it is told too, not left in silence.
    assert_eq!(cx.update(|_, cx| crundi_widgets::toast_text(cx)), "No sound was played: this PC has no sound device");
}

#[gpui::test]
fn crundis_voice(cx: &mut TestAppContext) {
    let (f, log) = full(json!([]));
    let cx = window(cx, &f);
    two(cx);
    let (live, ears) = (live(cx), Ears::listen(false, cx));
    act(&live, Do::Speak { text: "The build is done".into() }, cx);
    assert_eq!((ears.given_by(1., cx), log.posted().len()), (1., 0));
    wait(3000, cx);
    assert!(ears.closed() && !cx.update(|_, cx| the_busy(cx)));
    act(&live, Do::Speak { text: "no".into() }, cx);
    until("Claude is told", || !log.posted().is_empty(), cx);
    assert_eq!(log.posted().last().unwrap()["args"]["payload"]["reason"], "the limit is reached");
}

#[gpui::test]
fn muted_it_is_silent_and_its_time_goes_on(cx: &mut TestAppContext) {
    // Its own client.json, for this test's thread only.
    let d = std::env::temp_dir().join(format!("crundi-nwm-{}", std::process::id()));
    sound::KEPT.with(|k| *k.borrow_mut() = Some(d.join("client.json")));
    let (f, _) = full(json!([]));
    let cx = window(cx, &f);
    two(cx);
    let (live, ears) = (live(cx), Ears::listen(false, cx));
    let mute = |on: bool, cx: &mut VisualTestContext| cx.update(|_, cx| set_muted("demo", "w", on, cx));
    let (p, told) = play(&live, file("chime.wav"), false, cx);
    wait(1000, cx);
    mute(true, cx);
    assert!(ears.closed());
    wait(3000, cx);
    act(&live, Do::Sound { name: Some("tick".into()), file: String::new(), seconds: 10. }, cx);
    act(&live, Do::Speak { text: "Hello".into() }, cx);
    cx.run_until_parked();
    assert_eq!((p.at(), ears.opened(), told.borrow().len()), (4., 1, 1), "neither heard nor in the way");
    assert!(sound::is_muted("demo/w") && cx.update(|_, cx| muted("demo", "w", cx) && !muted("demo", "x", cx)));
    mute(false, cx);
    assert_eq!((ears.opened(), ears.given(), p.at()), (2, 6., 4.));
    assert!(!sound::is_muted("demo/w"));
    sound::KEPT.with(|k| k.take());
    std::fs::remove_dir_all(&d).ok();
}

#[gpui::test]
fn closed_or_signed_out_its_sound_ends(cx: &mut TestAppContext) {
    let (f, _) = full(json!([]));
    let cx = window(cx, &f);
    two(cx);
    let (live, w, ears) = (live(cx), the(cx), Ears::listen(false, cx));
    let (p, told) = play(&live, file("chime.wav"), false, cx);
    cx.update(|_, cx| signed_out(cx));
    assert!(ears.closed());
    cx.update(|_, cx| p.play(cx));
    wait(20_000, cx);
    assert_eq!((told.borrow().len(), ears.opened()), (1, 1), "nothing more is told, and it does not begin again");
    assert!(!cx.update(|_, cx| w.read(cx).busy()));
}

/// A rule that plays when its data turns true (9.7): once for both copies,
/// never at what stood there first, however late that came.
#[gpui::test]
fn a_rule_sounds_once_for_all_copies(cx: &mut TestAppContext) {
    for slow in [false, true] {
        let has = Has::new(json!([{ "type": "text", "text": "{{d.up}}" }]), json!({ "d": { "value": { "up": true }, "rev": 1 } }), json!({}));
        has.set("/doc/when", json!([{ "if": "d.up", "do": [{ "kind": "sound", "sound": "chime" }] }]));
        let (f, _) = has.serve();
        let mut own = cx.clone();
        let cx = window(&mut own, &f);
        let ears = Ears::listen(false, cx);
        let has_rev = |rev: u64, cx: &mut VisualTestContext| { let l = live(cx); until(&format!("rev {rev}"), || l.rev("d") == Some(rev), cx); };
        let turn = |up: bool, rev: u64, cx: &mut VisualTestContext| { has.set("/data/d", json!({ "value": { "up": up }, "rev": rev })); event("data", "d", cx); has_rev(rev, cx); };
        if slow {
            // It is asked, and there is news of it before the first answer is here.
            let w = cx.update(|_, cx| host("demo", "w", cx));
            event("data", "d", cx);
            assert!(!cx.update(|_, cx| w.read(cx).live.loaded()));
            two(cx);
            drop(w);
        } else { two(cx); }
        has_rev(1, cx);
        assert_eq!((copies(cx).len(), ears.opened()), (2, 0), "what stood there makes no sound");
        turn(false, 2, cx);
        assert_eq!(ears.opened(), 0);
        turn(true, 3, cx);
        assert_eq!(ears.opened(), 1, "one change is one sound");
        // The link was gone, and it turned meanwhile: once, too.
        turn(false, 4, cx);
        has.set("/data/d", json!({ "value": { "up": true }, "rev": 5 }));
        cx.update(|_, cx| for w in every(cx) { w.update(cx, |w, cx| w.connected(cx)); });
        has_rev(5, cx);
        assert_eq!(ears.opened(), 2);
        cx.update(|_, cx| signed_out(cx));
    }
}
