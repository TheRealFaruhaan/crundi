//! For the tests of the areas' screens (a dev-dependency only; one copy for
//! Operations' Homepool and Info and Planning's Mind map and Schedule): a
//! small server on this machine that answers as the test says and keeps what
//! it was sent, and a window with the shell's stores signed in to it.

#![cfg(feature = "test-support")]

use crundi_core::api::{Api, Tokens};
use gpui::{div, AnyView, Context, IntoElement, ParentElement as _, Render, Styled as _, TestAppContext, VisualTestContext, Window};
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    sync::{Arc, Mutex},
};

/// No text over text, measured (next-2.md, E).
pub mod overlap;

pub struct Fake { pub base: String, posts: Arc<Mutex<Vec<(String, Value)>>> }

impl Fake {
    /// `answer(path, body)`; the body of a GET is null. An answer with an
    /// "error" is refused with a 400, as the server does.
    pub fn start(answer: impl Fn(&str, &Value) -> Value + Send + 'static) -> Fake {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        let posts = Arc::new(Mutex::new(Vec::new()));
        let kept = posts.clone();
        std::thread::spawn(move || for s in l.incoming() {
            let Ok(s) = s else { return };
            let mut r = BufReader::new(s);
            let mut line = String::new();
            if r.read_line(&mut line).is_err() || line.is_empty() { continue; }
            let mut head = line.split_whitespace();
            let (method, path) = (head.next().unwrap_or("").to_string(), head.next().unwrap_or("").to_string());
            let mut len = 0;
            loop {
                let mut h = String::new();
                if r.read_line(&mut h).is_err() || h.trim().is_empty() { break; }
                if let Some((k, v)) = h.split_once(':') { if k.eq_ignore_ascii_case("content-length") { len = v.trim().parse().unwrap_or(0); } }
            }
            let mut body = vec![0; len];
            let _ = r.read_exact(&mut body);
            let body: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
            if method == "POST" { kept.lock().unwrap().push((path.clone(), body.clone())); }
            let a = answer(&path, &body);
            let code = if a.get("error").is_some() { "400 Bad Request" } else { "200 OK" };
            let a = a.to_string();
            let _ = write!(r.get_mut(), "HTTP/1.1 {code}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{a}", a.len());
        });
        Fake { base, posts }
    }

    /// What was posted to `path`, oldest first.
    pub fn posts(&self, path: &str) -> Vec<Value> {
        self.posts.lock().unwrap().iter().filter(|(p, _)| p == path).map(|(_, b)| b.clone()).collect()
    }
}

/// A window whose stores are signed in to `fake`.
pub fn window<'a>(cx: &'a mut TestAppContext, fake: &Fake) -> &'a mut VisualTestContext {
    cx.update(|cx| {
        gpui_component::init(cx);
        crundi_theme::init(cx);
        crundi_widgets::init(cx);
        let stores = crundi_shell::init(cx);
        let tokens = Tokens::from_answer(&json!({ "token": "t", "refreshToken": "r" })).unwrap();
        let api = Api::new(&fake.base, tokens, |_| {});
        stores.session.update(cx, |s, _| { s.api = Some(api); s.who = "owner".into(); });
    });
    cx.add_window_view(|_, _| Host(None)).1
}

/// The window's one view: what the test puts on show.
struct Host(Option<AnyView>);
impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size_full().children(self.0.clone()) }
}

/// Draw `view` in the window (and again whenever it changes).
pub fn show(cx: &mut VisualTestContext, view: AnyView) {
    cx.update(|window, cx| {
        if let Some(Some(host)) = window.root::<Host>() { host.update(cx, |h, cx| { h.0 = Some(view); cx.notify(); }); }
    });
    cx.run_until_parked();
}
