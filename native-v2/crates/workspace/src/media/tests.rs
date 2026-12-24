//! Media with a server of its own (a thread that answers as src/media-store.js
//! does) and a window: whose answer is taken, what a failed load says, what is
//! drawn again.

// (No glob: gpui's own `test` would come with it.)
use super::{s, MediaView};
use crundi_core::api::{Api, Tokens};
use gpui::{AppContext as _, Entity, TestAppContext, VisualTestContext};
use serde_json::{json, Value};
use std::{collections::HashMap, io::{BufRead, BufReader, Read, Write}, net::{TcpListener, TcpStream}, sync::{Arc, Mutex}, time::{Duration, Instant}};

/// What the server has, by project, and whether it answers.
#[derive(Default)]
pub struct Srv { lists: HashMap<String, Vec<Value>>, down: bool }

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
    let sv = srv.lock().unwrap();
    if sv.down { return None; }
    let project = path.split(['?', '&']).find_map(|p| p.strip_prefix("project=")).unwrap_or("");
    let a = json!({ "ok": true, "items": sv.lists.get(project).cloned().unwrap_or_default() }).to_string();
    write!(c, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{a}", a.len()).ok()
}

pub fn item(id: &str, project: &str) -> Value { json!({ "id": id, "originalName": id, "kind": "other", "ext": "csv", "size": 47, "path": format!("/invented/{id}"), "project": project, "projectName": project }) }

pub struct T { srv: Arc<Mutex<Srv>>, stores: crundi_shell::Stores }

/// Signed in, project "one" open (a.csv; "two" has b.csv), the Media view made.
fn start(cx: &mut TestAppContext) -> (T, Entity<MediaView>, &mut VisualTestContext) {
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
    (T { srv, stores }, m, cx)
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
