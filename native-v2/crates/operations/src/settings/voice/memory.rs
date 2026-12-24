//! Cru's page, Memory: a fresh conversation, the search of what was said
//! before, and the notebook (the web's `memory()` and `look()`).

use crate::{services::kit as net, skills::{kit::{self, arr, s, Held, Hold}, sheet::{self, Field, Kind, Spec}}};
use crundi_theme::Ico;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::time::Duration;

const PAUSE: Duration = Duration::from_millis(350);

pub struct Memory {
    hold: Hold,
    pub find: Entity<w::InputState>,
    /// What was looked for, and what was found.
    hits: Option<(String, Vec<Value>)>,
    asked: u64,
    /// The notebook, or why it could not be read.
    book: Result<Value, String>,
    _sub: Subscription,
}

impl Memory {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let find = cx.new(|cx| w::InputState::new(window, cx).placeholder("Search what was said before"));
        let _sub = cx.subscribe(&find, |p: &mut Self, _, e: &w::InputEvent, cx| if matches!(e, w::InputEvent::Change) { p.look(cx) });
        Memory { hold: Hold::new("Cru\u{2019}s notebook"), find, hits: None, asked: 0, book: Ok(Value::Null), _sub }
    }
    /// Once the typing rests; an answer to an earlier word is dropped.
    fn look(&mut self, cx: &mut Context<Self>) {
        let q = self.find.read(cx).value().trim().to_string();
        self.asked += 1;
        let turn = self.asked;
        if q.is_empty() { if self.hits.take().is_some() { cx.notify(); } return; }
        cx.spawn(async move |me, cx| {
            cx.background_executor().timer(PAUSE).await;
            let _ = me.update(cx, |p, cx| {
                if p.asked != turn { return; }
                let (path, me) = (format!("/api/voice/memory/search?q={}", kit::enc(&q)), cx.weak_entity());
                net::go(cx, move |api| api.get(&path), move |r, cx| {
                    let found: Vec<Value> = r.map(|v| arr(&v, "results").into_iter().cloned().collect()).unwrap_or_default();
                    let _ = me.update(cx, |p, cx| if p.asked == turn { let now = Some((q, found)); if p.hits != now { p.hits = now; cx.notify(); } });
                });
            });
        }).detach();
    }
    /// Left: nothing waits to be asked.
    pub fn rest(&mut self) { self.asked += 1; }
    pub fn state(&self) -> Value {
        json!({ "hold": self.hold.state(), "words": self.words(), "files": self.book.as_ref().map(|b| arr(b, "files").iter().map(|f| json!([s(f, "path"), lines(f)])).collect::<Vec<_>>()).unwrap_or_default(),
            "found": self.hits.as_ref().map(|h| json!({ "for": h.0, "n": h.1.len() })) })
    }
    fn words(&self) -> String {
        match &self.book {
            Err(e) => e.clone(),
            Ok(Value::Null) => String::new(),
            Ok(b) => format!("{}{} things remembered. Meaning search: {}.", if arr(b, "files").is_empty() { "Nothing in the notebook yet. " } else { "" }, s(b, "entries"), s(b, "meaning")),
        }
    }
}

fn lines(f: &Value) -> String { kit::many(s(f, "text").split('\n').filter(|l| !l.trim().is_empty()).count(), "line", "lines") }

pub fn load(me: &Entity<Memory>, cx: &mut App) {
    let me = me.downgrade();
    net::go(cx, |api| api.get("/api/voice/memory"), move |r, cx| {
        let now = net::meant(r).map(|v| json!({ "files": v["files"], "entries": v["entries"], "meaning": v["meaning"] })).map_err(|e| kit::why(&e));
        let _ = me.update(cx, |p, cx| if p.book != now { p.book = now; cx.notify(); });
    });
}

impl Held for Memory {
    fn hold(&self) -> &Hold { &self.hold }
    fn hold_mut(&mut self) -> &mut Hold { &mut self.hold }
    fn choose(me: &Entity<Self>, name: &str, v: &str, window: &mut Window, cx: &mut App) -> bool {
        match name {
            "fresh" => {
                if me.read(cx).hold.busy("fresh") { return true; }
                kit::save(me, "fresh", Value::Null, |api| api.post("/api/voice/reset", &json!({})), |_, _, cx| net::ok(cx, "Cru starts a fresh conversation"), cx);
            }
            "find" => { let (e, v) = (me.read(cx).find.clone(), v.to_string()); e.update(cx, |e, cx| e.set_value(v, window, cx)); me.update(cx, |p, cx| p.look(cx)); }
            "note" => {
                let Some(text) = me.read(cx).book.as_ref().ok().and_then(|b| arr(b, "files").into_iter().find(|f| s(f, "path") == v).map(|f| s(f, "text"))) else { return false };
                let (path, me) = (v.to_string(), me.downgrade());
                let field = Field::new("text", Kind::Area(16), "", text).desc("What Cru keeps for good. Empty it to have Cru forget it.").mono();
                sheet::open(Spec { title: v.to_string().into(), fields: vec![field], wide: true, ..Default::default() }, move |vals, reply, cx| {
                    let (body, me) = (json!({ "path": path, "text": vals.get("text") }), me.clone());
                    net::go(cx, move |api| api.post("/api/voice/memory", &body), move |r, cx| match net::meant(r) {
                        Ok(_) => { reply.done(cx); if let Some(me) = me.upgrade() { load(&me, cx); } }
                        Err(e) => reply.refused(kit::why(&e), cx),
                    });
                }, window, cx);
            }
            _ => return false,
        }
        true
    }
}

impl Render for Memory {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-memory");
        let mut part = kit::part("st-memory", "Memory")
            .child(w::list_card().row(w::set_row("row-fresh", "Fresh conversation").desc("Nothing is lost: the search below still finds every earlier turn.").error(self.hold.wrong("fresh")).control(kit::button(self, cx, "fresh", "Start one", w::Kind::Default, false, None, false))))
            .child(w::search_field(&self.find));
        if let Some((q, found)) = &self.hits {
            part = if found.is_empty() { part.child(w::empty_state(format!("Nothing matches \u{201c}{q}\u{201d}")).icon(Ico::Search)) } else {
                let mut card = w::list_card();
                for (i, x) in found.iter().enumerate() {
                    let text: String = s(x, "text").chars().take(400).collect();
                    card = card.row(w::set_row(("hit", i), format!("{}, {}", s(x, "kind"), kit::at(&x["at"]))).desc(text).clip());
                }
                part.child(card)
            };
        }
        let files = self.book.as_ref().map(|b| arr(b, "files")).unwrap_or_default();
        if !files.is_empty() {
            let mut card = w::list_card();
            for f in files { let path = s(f, "path"); card = card.row(w::set_row(kit::row_id(&path), path.clone()).value(lines(f)).go(kit::act(cx, "note", path))); }
            part = part.child(card);
        }
        part.words(self.words())
    }
}
