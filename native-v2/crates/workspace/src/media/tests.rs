//! Media with a server of its own (a thread that answers as src/media-store.js
//! does) and a window: whose answer is taken, what a failed load says, what is
//! drawn again.

// (No glob: gpui's own `test` would come with it.)
use super::{s, MediaView};
use crundi_core::api::{Api, Tokens};
use crundi_core::{driver, live::Event};
use crundi_shell::viewer;
use gpui::{point, px, size, Entity, ExternalPaths, FileDropEvent, TestAppContext, VisualTestContext};
use serde_json::{json, Value};
use std::{collections::HashMap, io::{BufRead, BufReader, Read, Write}, net::{TcpListener, TcpStream}, sync::{Arc, Mutex}, time::{Duration, Instant}};

/// What the server has, by project, and whether it answers.
#[derive(Default)]
pub struct Srv { lists: HashMap<String, Vec<Value>>, down: bool, refuse: Option<&'static str>, got: Vec<Value>, gets: Vec<String> }

fn serve(srv: &Mutex<Srv>, mut c: TcpStream) -> Option<()> {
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
    let mut sv = srv.lock().unwrap();
    if sv.down { return None; }
    if path.starts_with("/api/media/raw/") { return write!(c, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").ok(); }
    if n > 0 {
        let body: Value = serde_json::from_slice(&b).ok()?;
        sv.got.push(json!([path, body]));
        let a = match sv.refuse {
            Some(e) => json!({ "ok": false, "error": e }),
            None => {
                let (p, name) = (s(&body, "project"), s(&body, "name"));
                if path.ends_with("/upload") { let mut i = item(&name, &p); i["link"] = body["link"].clone(); sv.lists.entry(p).or_default().push(i); }
                else { let id = s(&body, "id"); for l in sv.lists.values_mut() { l.retain(|i| s(i, "id") != id); } }
                json!({ "ok": true })
            }
        }.to_string();
        return write!(c, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{a}", a.len()).ok();
    }
    let project = path.split(['?', '&']).find_map(|p| p.strip_prefix("project=")).unwrap_or("");
    sv.gets.push(project.to_string());
    let a = json!({ "ok": true, "items": sv.lists.get(project).cloned().unwrap_or_default() }).to_string();
    write!(c, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{a}", a.len()).ok()
}

pub fn item(id: &str, project: &str) -> Value { json!({ "id": id, "originalName": id, "kind": "other", "ext": "csv", "size": 47, "path": format!("/invented/{id}"), "project": project, "projectName": project }) }

/// One test at a time: what is counted as drawn is counted for all of them.
static ALONE: Mutex<()> = Mutex::new(());

pub struct T { srv: Arc<Mutex<Srv>>, stores: crundi_shell::Stores, _alone: std::sync::MutexGuard<'static, ()> }

/// Signed in, project "one" open (a.csv; "two" has b.csv), the Media view made.
fn start(cx: &mut TestAppContext) -> (T, Entity<MediaView>, &mut VisualTestContext) {
    let _alone = ALONE.lock().unwrap_or_else(|e| e.into_inner());
    let srv = Arc::new(Mutex::new(Srv::default()));
    srv.lock().unwrap().lists = [("one", "a.csv"), ("two", "b.csv")].into_iter().map(|(p, i)| (p.to_string(), vec![item(i, p)])).collect();
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    let s2 = srv.clone();
    std::thread::spawn(move || for c in l.incoming().flatten() { serve(&s2, c); });
    let api = Api::new(&base, Tokens { access: "a".into(), refresh: "r".into(), expires_at: Instant::now() + Duration::from_secs(9999) }, |_| {});
    let stores = cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crundi_widgets::init(cx); let st = crundi_shell::init(cx); super::init(cx); st });
    let st = stores.clone();
    cx.update(|cx| { st.session.update(cx, |x, _| x.api = Some(api)); st.projects.update(cx, |p, _| p.open = "one".into()); });
    let (m, cx) = cx.add_window_view(|window, cx| { let m = MediaView::new(window, cx); m });
    cx.update(|_, cx| m.update(cx, |m, cx| m.load(cx)));
    (T { srv, stores, _alone }, m, cx)
}

impl T {
    fn project(&self, m: &Entity<MediaView>, p: &str, cx: &mut VisualTestContext) {
        cx.update(|_, cx| {
            self.stores.projects.update(cx, |x, _| x.open = p.into());
            let kept = crundi_shell::keep::Kept::new(cx);
            m.update(cx, |m, cx| m.switched(&kept, cx));
        });
    }
}

fn names(m: &Entity<MediaView>, cx: &mut VisualTestContext) -> Vec<String> { cx.update(|_, cx| m.read(cx).props()["cards"].as_array().unwrap().iter().map(|c| s(c, "name")).collect()) }

/// H15: the project is switched before the first one's list is there. Whichever
/// answer comes last, the open project's is on show.
#[gpui::test(iterations = 12)]
fn a_late_answer_of_another_project_changes_nothing(cx: &mut TestAppContext) {
    let (t, m, cx) = start(cx);
    t.project(&m, "two", cx);
    cx.run_until_parked();
    assert_eq!(names(&m, cx), ["b.csv"]);
}

/// H15: a load that failed says so. It never reads as an empty list, and what
/// was on show stays.
#[gpui::test]
fn a_failed_load_is_not_an_empty_list(cx: &mut TestAppContext) {
    let (t, m, cx) = start(cx);
    cx.run_until_parked();
    t.srv.lock().unwrap().down = true;
    cx.update(|_, cx| m.update(cx, |m, cx| m.load(cx)));
    cx.run_until_parked();
    assert_eq!(names(&m, cx), ["a.csv"], "what was there stays");
    t.project(&m, "two", cx);
    cx.run_until_parked();
    let p = cx.update(|_, cx| m.read(cx).props());
    assert_eq!((p["state"].as_str().unwrap(), p["error"].as_str().unwrap().is_empty()), ("error", false));
}

/// W-C: Media panels of two projects side by side, each with its own list;
/// the open project moving takes neither along; a panel gone is freed, and
/// the media event asks nothing for it.
#[gpui::test]
fn two_projects_panels_side_by_side(cx: &mut TestAppContext) {
    let (t, m, cx) = start(cx);
    let (a, b) = cx.update(|window, cx| (super::panel("one", window, cx), super::panel("two", window, cx)));
    cx.run_until_parked();
    assert_eq!((names(&a, cx), names(&b, cx)), (vec!["a.csv".to_string()], vec!["b.csv".to_string()]));
    t.project(&m, "two", cx);
    cx.update(|_, cx| a.update(cx, |a, cx| a.load(cx)));
    cx.run_until_parked();
    assert_eq!((names(&a, cx), names(&m, cx)), (vec!["a.csv".to_string()], vec!["b.csv".to_string()]), "one's panel stays one's");
    assert!(cx.update(|_, cx| super::panel_of("one", cx).is_some_and(|p| p == a)));
    drop(a);
    cx.run_until_parked();
    assert!(cx.update(|_, cx| super::panel_of("one", cx).is_none()), "freed with its pane");
    let asked = |t: &T, p: &str| t.srv.lock().unwrap().gets.iter().filter(|x| *x == p).count();
    let before = (asked(&t, "one"), asked(&t, "two"));
    media(&t, cx);
    assert_eq!(asked(&t, "one"), before.0, "nobody shows one's list: nothing is asked for it");
    assert!(asked(&t, "two") > before.1, "the list on show is read again");
}

/// As the live hub hands it out: to every area.
fn hear(t: &T, e: Event, cx: &mut VisualTestContext) {
    cx.update(|_, cx| for a in crundi_shell::registry::list(cx) { if let Some(f) = a.on_batch { f(&t.stores, std::slice::from_ref(&e), cx); } });
    cx.run_until_parked();
}
fn media(t: &T, cx: &mut VisualTestContext) { hear(t, Event::Server("media".into(), json!({})), cx) }
fn drawn(name: &str) -> u64 { driver::renders()[name].as_u64().unwrap_or(0) }

/// MD5: the event reads the list on the screen again, and only the tile that
/// differs is drawn again; an equal list draws nothing. (The counters are
/// the process's: `ALONE`.)
#[gpui::test]
fn the_event_changes_only_the_tiles_that_differ(cx: &mut TestAppContext) {
    let (t, m, cx) = start(cx);
    t.srv.lock().unwrap().lists.insert("one".into(), vec![item("a.csv", "one"), item("b.csv", "one"), item("c.csv", "one")]);
    media(&t, cx);
    assert_eq!(names(&m, cx), ["a.csv", "b.csv", "c.csv"]);
    let at = (drawn("media"), drawn("media-tile"));
    media(&t, cx);
    assert_eq!((drawn("media"), drawn("media-tile")), at, "an equal list draws nothing");
    t.srv.lock().unwrap().lists.get_mut("one").unwrap()[1]["originalName"] = json!("new.csv");
    media(&t, cx);
    assert_eq!(names(&m, cx), ["a.csv", "new.csv", "c.csv"]);
    assert_eq!(drawn("media-tile"), at.1 + 1, "one tile of three");
    // Hidden, it asks for nothing until it is seen again.
    cx.simulate_visibility_change(gpui::WindowVisibility::Hidden);
    t.srv.lock().unwrap().lists.insert("one".into(), vec![]);
    media(&t, cx);
    assert_eq!(names(&m, cx).len(), 3);
    cx.simulate_visibility_change(gpui::WindowVisibility::Visible);
    cx.run_until_parked();
    assert!(names(&m, cx).is_empty());

    // A strip hears it too.
    let node = json!({ "type": "node", "nodeId": "n1" });
    let st = cx.update(|_, cx| super::strip(node, cx));
    let s2 = st.clone();
    let (_, cx) = cx.add_window_view(move |_, _| Holds(s2));
    cx.run_until_parked();
    assert!(st.read_with(cx, |s, _| s.names()).is_empty());
    // (The fake server gives a list without a project its own.)
    t.srv.lock().unwrap().lists.insert(String::new(), vec![item("sketch.png", ""), item("b.csv", "")]);
    media(&t, cx);
    assert_eq!(st.read_with(cx, |s, _| s.names()), ["sketch.png", "b.csv"]);
}
struct Holds(Entity<super::Strip>);
impl gpui::Render for Holds { fn render(&mut self, _: &mut gpui::Window, _: &mut gpui::Context<Self>) -> impl gpui::IntoElement { self.0.clone() } }

/// MD4: files dropped go to the open project; what fails is said by its place,
/// also after a switch, and Retry sends it there.
#[gpui::test]
fn files_dropped_and_one_tried_again(cx: &mut TestAppContext) {
    let (t, m, cx) = start(cx);
    cx.simulate_resize(size(px(900.), px(700.)));
    cx.run_until_parked();
    let dir = std::env::temp_dir().join(format!("crundi-media-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let f = dir.join("notes.txt");
    std::fs::write(&f, "invented").unwrap();
    t.srv.lock().unwrap().refuse = Some("Too large");
    let at = point(px(450.), px(400.));
    cx.simulate_event(FileDropEvent::Entered { position: at, paths: ExternalPaths([f.clone()].into_iter().collect()) });
    cx.simulate_event(FileDropEvent::Submit { position: at });
    cx.run_until_parked();
    let fails = |cx: &mut VisualTestContext| m.read_with(cx, |m, cx| m.fails(m.up.read(cx)).map(|f| f.words()).collect::<Vec<_>>());
    assert_eq!(fails(cx), ["Could not upload notes.txt: Too large"]);
    t.project(&m, "two", cx);
    cx.run_until_parked();
    assert!(fails(cx).is_empty(), "it was meant for another project");
    t.srv.lock().unwrap().refuse = None;
    let to = m.read_with(cx, |m, cx| m.up.read(cx).q.fails[0].to.clone());
    cx.update(|_, cx| m.read(cx).up.clone().update(cx, |u, cx| u.retry(&to, cx)));
    cx.run_until_parked();
    let last = t.srv.lock().unwrap().got.last().cloned().unwrap();
    assert_eq!((last[0].as_str().unwrap(), s(&last[1], "project"), s(&last[1], "name"), s(&last[1], "data")), ("/api/media/upload", "one".into(), "notes.txt".into(), "aW52ZW50ZWQ=".into()));
    t.project(&m, "one", cx);
    cx.run_until_parked();
    assert_eq!((names(&m, cx), fails(cx).len()), (vec!["a.csv".into(), "notes.txt".into()], 0));
    std::fs::remove_dir_all(&dir).unwrap();
}

/// MD9: a tile opens the viewer among those on show, Next goes round the end,
/// and closed, the view knows. (Its keys: viewer.rs.)
#[gpui::test]
fn the_viewer_among_those_on_show(cx: &mut TestAppContext) {
    let (t, m, cx) = start(cx);
    t.srv.lock().unwrap().lists.insert("one".into(), vec![item("a.csv", "one"), item("b.csv", "one"), item("c.zip", "one")]);
    media(&t, cx);
    // (The shell draws the viewer; here a window of its own does, so its keys are not this window's.)
    cx.update(|_, cx| m.update(cx, |m, cx| m.open("b.csv", cx)));
    cx.run_until_parked();
    let at = |cx: &mut VisualTestContext| cx.update(|_, cx| { let p = viewer::props(cx); (p["at"].as_u64(), p["of"].as_u64(), p["name"].as_str().map(str::to_string)) });
    assert_eq!(at(cx), (Some(1), Some(3), Some("b.csv".into())));
    assert!(m.read_with(cx, |m, _| m.lb.is_some()));
    for _ in 0..2 { cx.update(|window, cx| assert!(viewer::act("next", window, cx))); }
    assert_eq!(at(cx).0, Some(0), "round the end");
    cx.update(|_, cx| m.update(cx, |m, cx| m.close_lightbox(cx)));
    cx.run_until_parked();
    assert_eq!((at(cx).0, m.read_with(cx, |m, _| m.lb.is_none())), (None, true));
}
