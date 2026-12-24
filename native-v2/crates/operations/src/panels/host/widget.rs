//! One widget, however many copies of it are drawn: what the server said of
//! it, and what it is asked to do. The order at a change is always the same:
//! the new values and their revisions are taken in, then the copies are told
//! (so one change is one change in every copy, `when.rs`).

use crundi_core::api::ApiError;
use crundi_native_widgets::{Action, CameraAsk, Camera, ChipFace, Do, Doc, Done, FileRef, Host, Native, Pick, Play, Player, Upload, UploadId};
use super::files::{self, Down, Pic, Way};
use super::sound::{self, Playing};
use gpui::*;
use serde_json::{json, Map, Value};
use std::{cell::{Cell, RefCell}, collections::{BTreeSet, HashMap, HashSet}, rc::{Rc, Weak}, time::{Duration, Instant}};

/// How it stands, as a copy draws it.
#[derive(Clone, Debug, PartialEq)]
pub enum State {
    /// Not read yet: nothing is drawn.
    Loading,
    Ready,
    /// It could not be read: why. Retry reads it again.
    Failed(String),
    /// The server's lint refused its view: the first problem.
    Refused(String),
    /// Not one the client draws (a web page of its own).
    Other,
    /// Closed, or signed out.
    Ended,
}

pub struct Widget {
    pub project: String,
    pub id: String,
    pub state: State,
    /// Which reading the copies are drawn from: another view is another one.
    pub made: u64,
    pub live: Rc<Live>,
    /// How many copies are on the screen.
    on_screen: usize,
}

impl Widget {
    pub fn new(project: &str, id: &str, cx: &mut Context<Self>) -> Widget {
        let live = Rc::new_cyclic(|live| Live { me: live.clone(), project: project.into(), id: id.into(), playing: RefCell::default(), muted: Cell::new(sound::is_muted(&mute_key(project, id))), st: RefCell::default(), cams: Default::default() });
        // Its last copy went: what it still does ends.
        cx.on_release(|w: &mut Widget, cx| w.live.end(cx)).detach();
        live.st.borrow_mut().widget = Some(cx.weak_entity());
        let mut w = Widget { project: project.into(), id: id.into(), state: State::Loading, made: 0, live, on_screen: 0 };
        w.load(cx);
        w
    }

    /// Read its document and its values. What is drawn stays until they are here.
    pub fn load(&mut self, cx: &mut Context<Self>) {
        if self.state == State::Ended { self.state = State::Loading; self.live.st.borrow_mut().over = false; }
        let turn = { let mut st = self.live.st.borrow_mut(); st.turn += 1; st.turn };
        if matches!(self.state, State::Failed(_) | State::Refused(_)) { self.state = State::Loading; cx.notify(); }
        let (doc, data, file) = (self.live.path("doc", ""), self.live.path("data", ""), self.live.path("file", "&path="));
        let me = cx.weak_entity();
        crundi_shell::call(cx, move |api| {
            let doc = match api.get(&doc) {
                Ok(d) => d,
                // "No such widget" comes as a 404 with the server's words.
                Err(ApiError::Status(404, m)) if !m.is_empty() => json!({ "ok": false, "error": m }),
                Err(e) => return Err(e),
            };
            let drawn = doc["kind"] == "native" && !doc["view"].is_null();
            // Values that did not come leave it with none: the next event brings them.
            let data = if drawn { match api.get(&data) { Err(ApiError::SignedOut) => return Err(ApiError::SignedOut), r => r.unwrap_or(Value::Null) } } else { Value::Null };
            // A download's row says its file's size from its first drawing on.
            let sizes: Map<String, Value> = if drawn { named(&doc["view"]).into_iter().filter_map(|p| { let n = files::size(api, &format!("{file}{}", super::super::enc(&p)))?; Some((p, n.into())) }).collect() } else { Map::new() };
            Ok(json!({ "doc": doc, "data": data, "sizes": sizes }))
        }, move |r, cx| { me.update(cx, |w, cx| w.read(turn, r, cx)).ok(); });
    }

    fn read(&mut self, turn: u64, r: Result<Value, String>, cx: &mut Context<Self>) {
        if self.live.st.borrow().turn != turn || self.state == State::Ended { return; }
        let had = std::mem::replace(&mut self.state, State::Ready);
        let r = match r {
            Ok(r) => r,
            // Out of reach: what is drawn is not taken away.
            Err(why) => { if had != State::Ready { self.state = State::Failed(why); cx.notify(); } return self.live.next(cx); }
        };
        let (d, data) = (&r["doc"], &r["data"]);
        self.state = if d["ok"] != true { State::Failed(super::super::s(d, "error")) }
            else if d["kind"] != "native" { State::Other }
            else if d["view"].is_null() { State::Refused(super::super::s(d, "error")) }
            else { State::Ready };
        if self.state == State::Ready {
            // Its name is the server's: a global widget is one in every project.
            let scope = Some(super::super::s(&d["widget"], "project")).filter(|p| !p.is_empty()).unwrap_or_else(|| self.project.clone());
            let doc = Doc::of_answer(format!("{}/{}", super::super::pkey(&scope), self.id), d);
            let new = { let mut st = self.live.st.borrow_mut(); st.voice = d["voice"] == true; !(self.made > 0 && had == State::Ready && same(&st.doc, &doc)) || { st.doc_meta(&doc); false } };
            if new { self.live.st.borrow_mut().doc = Rc::new(doc); }
            // (The rows' own sizes are asked again as they are drawn: a file may have changed.)
            { let mut st = self.live.st.borrow_mut(); st.sizes = r["sizes"].as_object().into_iter().flatten().filter_map(|(k, v)| Some((k.clone(), v.as_u64()?))).collect(); st.sized.clear(); }
            self.live.forget_pics(new, cx);
            self.live.take(data, None, cx);
            if new { self.made += 1; self.live.st.borrow_mut().there = true; }
        }
        if self.state != had || self.state == State::Ready { cx.notify(); }
        self.live.next(cx);
    }

    pub fn data_changed(&mut self, source: String, cx: &mut Context<Self>) { self.live.want(Some(source), cx); }
    pub fn store_changed(&mut self, cx: &mut Context<Self>) { self.live.want(None, cx); }

    /// The link is back: what came meanwhile was not heard.
    pub fn connected(&mut self, cx: &mut Context<Self>) { if self.state != State::Ended { self.load(cx); } }

    /// Its line in the list changed: it may be closed, deleted, or open again.
    pub fn listed(&mut self, cx: &mut Context<Self>) {
        let (path, id, me) = (format!("/api/widgets?project={}", super::super::enc(&self.project)), self.id.clone(), cx.weak_entity());
        crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
            let Ok(r) = r else { return };
            let Some(list) = r["widgets"].as_array() else { return };
            let open = list.iter().any(|w| w["id"] == id.as_str() && w["state"] == "open");
            me.update(cx, |w, cx| match (open, &w.state) {
                (false, s) if *s != State::Ended => w.end(cx),
                (true, State::Ended) => w.load(cx),
                _ => {}
            }).ok();
        });
    }

    /// Closed, or signed out: its sound, its uploads and its actions end.
    pub fn end(&mut self, cx: &mut Context<Self>) {
        self.live.end(cx);
        self.state = State::Ended;
        cx.notify();
    }

    pub fn seen(&mut self, on: bool, cx: &mut Context<Self>) {
        self.on_screen = if on { self.on_screen + 1 } else { self.on_screen.saturating_sub(1) };
        if on { cx.defer(super::watched); }
    }
    /// Something of it goes on while nobody looks.
    pub fn busy(&self) -> bool { self.live.busy() }
    /// Its data is to run on the server.
    pub fn wanted(&self) -> bool { self.state != State::Ended && (self.on_screen > 0 || self.busy()) }

    pub fn props(&self, _: &App) -> Value {
        let st = self.live.st.borrow();
        json!({ "muted": self.live.muted(), "playing": self.live.playing.borrow().as_ref().is_some_and(Playing::on), "goes": st.goes.len(), "project": self.project, "id": self.id, "state": format!("{:?}", self.state), "made": self.made, "loaded": st.loaded, "onScreen": self.on_screen, "copies": st.copies.iter().filter(|c| c.upgrade().is_some()).count(), "store": &*st.store, "refused": st.refused, "cameras": self.live.cams.count() })
    }
}

/// The files its downloads' rows name outright (one named by its data is
/// known once that is worked out, and its row says no size).
fn named(view: &Value) -> Vec<String> {
    fn go(v: &Value, out: &mut Vec<String>) {
        match v {
            Value::Array(a) => a.iter().for_each(|v| go(v, out)),
            Value::Object(o) => {
                if v["type"] == "download" && v["style"] == "row" && let Some(p) = v["from"]["path"].as_str().map(str::trim) && !p.is_empty() && !p.contains("{{") && !p.contains("://") && !out.iter().any(|x| x == p) && out.len() < 8 { out.push(p.into()); }
                o.values().for_each(|v| go(v, out));
            }
            _ => {}
        }
    }
    let mut out = vec![];
    go(view, &mut out);
    out
}

/// What its mute is kept under.
pub fn mute_key(project: &str, id: &str) -> String { format!("{}/{id}", super::super::pkey(project)) }

/// The same to draw: only what is said round it is another.
fn same(a: &Doc, b: &Doc) -> bool { Doc { meta: Value::Null, ..a.clone() } == Doc { meta: Value::Null, ..b.clone() } }

// ─── What its copies ask ───

/// The host the copies have (`crundi_native_widgets::Host`).
pub struct Live { me: Weak<Live>, project: String, id: String, playing: RefCell<Option<Playing>>, muted: Cell<bool>, st: RefCell<St>, cams: super::camera::Open }

/// The most pictures that are kept of a widget; the first asked go first.
const PICS: usize = 64;

#[derive(Default)]
struct Source { value: Option<Rc<Value>>, rev: Option<u64>, error: Option<Rc<Value>> }

#[derive(Default)]
struct St {
    doc: Rc<Doc>,
    sources: HashMap<String, Source>,
    /// What the server has, as far as was heard.
    store: Rc<Value>,
    /// Something is drawn.
    there: bool,
    loaded: bool,
    voice: bool,
    over: bool,
    /// Which reading of the document is the last one asked.
    turn: u64,
    copies: Vec<WeakEntity<Native>>,
    /// Its faces in the top bar's chips (`host::chip_face`), told as the copies are.
    faces: Vec<WeakEntity<ChipFace>>,
    /// The sources with something new; "" is all of them.
    data: Lane,
    kept: Lane,
    saves: HashMap<String, Saves>,
    calls: Vec<Instant>,
    sizes: HashMap<String, u64>,
    /// The download rows' files whose size was asked for (once each).
    sized: HashSet<String>,
    /// The pictures asked for, in that order, by their paths.
    pics: Vec<(String, Pic)>,
    /// What goes up or comes down.
    goes: HashMap<u64, Way>,
    count: u64,
    /// Why the last thing asked was not done, for the driver.
    refused: Option<String>,
    /// The last download, as the copies show it.
    down: Option<Down>,
    /// The copies on the screen: where a field is to be brought into view.
    brings: Vec<WeakEntity<super::copy::Copy>>,
    /// Which widget this is the host of, to draw its copies again.
    widget: Option<WeakEntity<Widget>>,
}
impl St { fn doc_meta(&mut self, doc: &Doc) { if self.doc.meta != doc.meta { self.doc = Rc::new(Doc { meta: doc.meta.clone(), ..(*self.doc).clone() }); } } }

/// One request at a time, so an older answer never comes after a newer one.
#[derive(Default)]
struct Lane { busy: bool, want: BTreeSet<String> }

/// The saves of one key, one after the other.
#[derive(Default)]
struct Saves { waiting: std::collections::VecDeque<(Value, Done)>, busy: bool, /** Something came for it meanwhile. */ again: bool }

/// The answer of `/api/widgets/call`: what came of it, or the server's words.
fn answered(r: Result<Value, String>) -> Result<Value, String> {
    let v = r?;
    if v["ok"] == true { Ok(v) } else { Err(Some(super::super::s(&v, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| "it did not work".into())) }
}

pub const SLOW_DOWN: &str = "Too many requests; slow down";

impl Live {
    fn path(&self, what: &str, more: &str) -> String { format!("/api/widgets/{what}?project={}&id={}{more}", super::super::enc(&self.project), super::super::enc(&self.id)) }

    /// A copy hears of changes from now on.
    pub fn copy(&self, n: &Entity<Native>) {
        let all = &mut self.st.borrow_mut().copies;
        all.retain(|c| c.upgrade().is_some());
        all.push(n.downgrade());
    }
    /// A face in a chip hears of changes from now on.
    pub fn face(&self, f: &Entity<ChipFace>) {
        let all = &mut self.st.borrow_mut().faces;
        all.retain(|c| c.upgrade().is_some());
        all.push(f.downgrade());
    }
    /// A camera's page was opened: it goes when the widget ends.
    pub fn camera_opened(&self, p: &Rc<super::camera::Page>) { self.cams.add(p); }
    /// The copies' places on the screen, for `Do::Focus`.
    pub fn brings(&self) -> Vec<WeakEntity<super::copy::Copy>> { self.st.borrow().brings.clone() }
    pub fn brought_by(&self, c: WeakEntity<super::copy::Copy>) { let all = &mut self.st.borrow_mut().brings; all.retain(|c| c.upgrade().is_some()); all.push(c); }
    #[cfg(test)]
    pub fn natives(&self) -> Vec<Entity<Native>> { self.st.borrow().copies.iter().filter_map(|c| c.upgrade()).collect() }
    fn tell(&self, cx: &mut App, f: impl Fn(&mut Native, &mut Context<Native>)) {
        let all = self.st.borrow().copies.clone();
        for c in all { c.update(cx, &f).ok(); }
    }
    /// A source or a key is new: the copies and the faces hear it.
    fn tell_all(&self, data: Option<&str>, key: Option<&str>, cx: &mut App) {
        if let Some(n) = data { self.tell(cx, |c, cx| c.data_changed(n, cx)); }
        if let Some(k) = key { self.tell(cx, |c, cx| c.store_changed(k, cx)); }
        let faces = self.st.borrow().faces.clone();
        for f in faces {
            f.update(cx, |f, cx| { if let Some(n) = data { f.data_changed(n, cx); } if let Some(k) = key { f.store_changed(k, cx); } }).ok();
        }
    }

    pub fn playing(&self) -> &RefCell<Option<Playing>> { &self.playing }
    pub fn muted(&self) -> bool { self.muted.get() }
    pub fn set_muted(&self, on: bool) { self.muted.set(on) }
    /// The server has a voice.
    pub fn voiced(&self) -> bool { self.st.borrow().voice }
    pub fn emit(&self, name: &str, payload: Value, cx: &mut App) { self.call("emit", json!({ "name": name, "payload": payload }), |_, _| {}, cx); }
    pub fn me(&self) -> Weak<Live> { self.me.clone() }
    pub fn over(&self) -> bool { self.st.borrow().over }
    pub fn names(&self) -> Value { json!({ "project": self.project, "id": self.id }) }
    pub fn file_url(&self, path: &str, whole: bool) -> String { self.path("file", &format!("&path={}{}", super::super::enc(path), if whole { "&download=1" } else { "" })) }

    // ─── What goes up and comes down ───

    pub fn begin(&self, _: &mut App) -> (u64, Way) {
        let mut st = self.st.borrow_mut();
        st.count += 1;
        let (n, way) = (st.count, Way::default());
        st.goes.insert(n, way.clone());
        (n, way)
    }
    pub fn goes(&self, n: u64) -> bool { self.st.borrow().goes.contains_key(&n) }
    /// It is over; false: it was stopped before.
    pub fn finish(&self, n: u64) -> bool { self.st.borrow_mut().goes.remove(&n).is_some() }
    /// Not wanted any more: nothing is told of it.
    pub fn stop(&self, n: u64) { if let Some(w) = self.st.borrow_mut().goes.remove(&n) { w.stop(); } }
    /// A download nobody wants any more: its file is not there, and the row that asked says so.
    pub fn stop_down(&self, n: u64, cx: &mut App) { let w = self.st.borrow().goes.get(&n).cloned(); if let Some(w) = w { w.stop(); } self.show_down(None, cx); }
    pub fn show_down(&self, d: Option<Down>, cx: &mut App) {
        let w = {
            let mut st = self.st.borrow_mut();
            if st.down == d { return; }
            st.down = d;
            st.widget.clone()
        };
        // (Not while the widget is at work itself.)
        cx.defer(move |cx| if let Some(w) = w { w.update(cx, |_, cx| cx.notify()).ok(); });
    }
    pub fn down(&self) -> Option<Down> { self.st.borrow().down.clone() }
    /// Its line goes after a while.
    pub fn forget_down(&self, n: u64, cx: &mut App) {
        let me = self.me();
        cx.spawn(async move |cx: &mut AsyncApp| {
            cx.background_executor().timer(Duration::from_secs(12)).await;
            cx.update(|cx| if let Some(me) = me.upgrade().filter(|m| m.down().is_some_and(|d| d.n == n)) { me.show_down(None, cx); });
        }).detach();
    }

    /// Another view: its pictures are asked anew. The same one read again:
    /// only those that did not come.
    fn forget_pics(&self, all: bool, cx: &mut App) {
        let had = std::mem::take(&mut self.st.borrow_mut().pics);
        let mut kept = vec![];
        for (path, p) in had {
            if all || matches!(cx.fetch_asset::<files::Pictures>(&p), Some(Err(_))) { p.forget(cx); } else { kept.push((path, p)); }
        }
        let over = kept.len().saturating_sub(PICS);
        for (_, p) in kept.drain(..over) { p.forget(cx); }
        self.st.borrow_mut().pics = kept;
    }
    fn fewer_pics(&self, cx: &mut App) { if self.st.borrow().pics.len() > PICS { self.forget_pics(false, cx); } }

    /// At most 40 calls in 10 s from one widget.
    pub fn rate(&self, cx: &App) -> bool {
        let now = cx.background_executor().now();
        let calls = &mut self.st.borrow_mut().calls;
        calls.retain(|t| now.saturating_duration_since(*t) < Duration::from_secs(10));
        if calls.len() >= 40 { return false; }
        calls.push(now);
        true
    }

    /// Ask the server; the answer is dropped once the widget has ended.
    fn call(&self, op: &str, args: Value, done: impl FnOnce(Result<Value, String>, &mut App) + 'static, cx: &mut App) {
        if !self.rate(cx) { return done(Err(SLOW_DOWN.into()), cx); }
        let (body, me) = (json!({ "project": self.project, "id": self.id, "op": op, "args": args }), self.me.clone());
        crundi_shell::call(cx, move |api| api.post("/api/widgets/call", &body), move |r, cx| {
            let out = answered(r);
            if let Some(m) = me.upgrade() {
                if m.st.borrow().over { return; }
                m.st.borrow_mut().refused = out.as_ref().err().cloned();
            }
            done(out, cx)
        });
    }

    // ─── Values ───

    /// Take in an answer of `/api/widgets/data` (`only`: it was asked for this
    /// source alone), then tell the copies what is new in it.
    fn take(&self, a: &Value, only: Option<&str>, cx: &mut App) {
        let Some(data) = a["data"].as_object().filter(|_| a["ok"] == true) else { return };
        let mut told: Vec<String> = vec![];
        {
            let mut st = self.st.borrow_mut();
            for (name, v) in data {
                let new = Source {
                    value: v.get("value").filter(|v| !v.is_null()).cloned().map(Rc::new),
                    rev: v.get("rev").and_then(|r| r.as_u64().or_else(|| r.as_f64().map(|r| r as u64))),
                    error: v.get("error").filter(|e| super::super::truthy(e)).cloned().map(Rc::new),
                };
                let was = st.sources.get(name);
                if was.is_none_or(|w| w.rev != new.rev || w.value != new.value || w.error != new.error) { st.sources.insert(name.clone(), new); told.push(name.clone()); }
            }
            if only.is_none() {
                let gone: Vec<String> = st.sources.keys().filter(|k| !data.contains_key(*k)).cloned().collect();
                for k in gone { st.sources.remove(&k); told.push(k); }
            }
        }
        for name in &told { self.tell_all(Some(name), None, cx); }
        if a["store"].is_object() { self.take_store(&a["store"], cx); }
        self.fewer_pics(cx);
        self.st.borrow_mut().loaded = true;
    }

    /// Take in the store. A key still being saved keeps what the person gave
    /// it: this may be older than that. It is asked again once that is over.
    pub fn take_store(&self, store: &Value, cx: &mut App) {
        let new = store.as_object().cloned().unwrap_or_default();
        let told: Vec<String> = {
            let mut st = self.st.borrow_mut();
            let mut next: Map<String, Value> = st.store.as_object().cloned().unwrap_or_default();
            let keys: BTreeSet<String> = next.keys().chain(new.keys()).cloned().collect();
            let told: Vec<String> = keys.into_iter().filter(|k| {
                if next.get(k) == new.get(k) { return false; }
                if let Some(s) = st.saves.get_mut(k) { s.again = true; return false; }
                match new.get(k) { Some(v) => { next.insert(k.clone(), v.clone()); } None => { next.remove(k); } }
                true
            }).collect();
            if !told.is_empty() { st.store = Rc::new(Value::Object(next)); }
            told
        };
        for k in &told { self.tell_all(None, Some(k), cx); }
    }

    /// Something is new on the server: a source ("": any of them), or the store (None).
    fn want(&self, source: Option<String>, cx: &mut App) {
        { let mut st = self.st.borrow_mut(); match source { Some(s) => st.data.want.insert(s), None => st.kept.want.insert(String::new()) }; }
        self.next(cx);
    }

    /// Ask for what is wanted, unless an answer is still out or nothing is drawn yet.
    fn next(&self, cx: &mut App) {
        if !self.st.borrow().there { return; }
        self.next_data(cx);
        self.next_store(cx);
    }
    fn next_data(&self, cx: &mut App) {
        let one = {
            let mut st = self.st.borrow_mut();
            if st.over || st.data.busy || st.data.want.is_empty() { return; }
            st.data.busy = true;
            let mut want = std::mem::take(&mut st.data.want);
            // Several at once are one question.
            if want.len() == 1 { want.pop_first().filter(|s| !s.is_empty()) } else { None }
        };
        let path = self.path("data", &one.as_ref().map_or_else(String::new, |s| format!("&source={}", super::super::enc(s))));
        let me = self.me.clone();
        crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
            let Some(me) = me.upgrade().filter(|m| !m.st.borrow().over) else { return };
            me.st.borrow_mut().data.busy = false;
            if let Ok(a) = r {
                // The store has a way of its own.
                me.take(&json!({ "ok": a["ok"], "data": a["data"] }), one.as_deref(), cx);
            }
            me.next(cx);
        });
    }
    fn next_store(&self, cx: &mut App) {
        {
            let mut st = self.st.borrow_mut();
            if st.over || st.kept.busy || st.kept.want.is_empty() { return; }
            st.kept.busy = true;
            st.kept.want.clear();
        }
        let (path, me) = (self.path("data", "&storeOnly=1"), self.me.clone());
        crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
            let Some(me) = me.upgrade().filter(|m| !m.st.borrow().over) else { return };
            me.st.borrow_mut().kept.busy = false;
            if let Ok(a) = r && a["ok"] == true { me.take_store(if a["store"].is_object() { &a["store"] } else { &Value::Null }, cx); }
            me.next(cx);
        });
    }

    // ─── Saves ───

    fn save_next(&self, key: &str, cx: &mut App) {
        let (v, done) = {
            let mut st = self.st.borrow_mut();
            let Some(s) = st.saves.get_mut(key) else { return };
            if s.busy { return; }
            let Some(one) = s.waiting.pop_front() else {
                // All are answered: what came for the key meanwhile is read now.
                let again = s.again;
                st.saves.remove(key);
                drop(st);
                if again { self.want(None, cx); }
                return;
            };
            s.busy = true;
            one
        };
        let (me, key, sent) = (self.me.clone(), key.to_string(), v.clone());
        // One the server never answers (a widget that ended) lets its words go too.
        self.call("store.set", json!({ "key": key, "value": v }), move |r, cx| {
            let Some(me) = me.upgrade() else { return done(r, cx) };
            let last = { let mut st = me.st.borrow_mut(); st.saves.get_mut(&key).is_none_or(|s| { s.busy = false; if r.is_err() { s.again = true; } s.waiting.is_empty() }) };
            if r.is_ok() && last {
                { let mut st = me.st.borrow_mut(); let mut all = st.store.as_object().cloned().unwrap_or_default(); all.insert(key.clone(), sent); st.store = Rc::new(Value::Object(all)); }
                me.tell_all(None, Some(&key), cx);
            }
            done(r, cx);
            me.save_next(&key, cx);
        }, cx);
    }

    fn end(&self, cx: &mut App) {
        self.forget_pics(true, cx);
        self.quiet();
        // Its cameras go off now, whoever still holds their pages.
        self.cams.close_all();
        let mut st = self.st.borrow_mut();
        for (_, w) in st.goes.drain() { w.stop(); }
        st.down = None;
        st.over = true;
        st.turn += 1;
        (st.data, st.kept) = Default::default();
        st.saves.clear();
        st.copies.clear();
        st.faces.clear();
    }
    fn busy(&self) -> bool { !self.st.borrow().goes.is_empty() || self.playing.borrow().as_ref().is_some_and(Playing::on) }
}

impl Host for Live {
    fn doc(&self) -> Rc<Doc> { self.st.borrow().doc.clone() }
    fn data(&self, source: &str) -> Option<Rc<Value>> {
        let st = self.st.borrow();
        if source == "store" { return Some(st.store.clone()); }
        if let Some(s) = st.sources.get(source) { return s.value.clone(); }
        st.sources.get(source.strip_prefix("error.")?)?.error.clone()
    }
    fn rev(&self, source: &str) -> Option<u64> { self.st.borrow().sources.get(source)?.rev }
    fn loaded(&self) -> bool { self.st.borrow().loaded }
    fn store_set(&self, key: &str, v: Value, done: Done, cx: &mut App) {
        self.st.borrow_mut().saves.entry(key.into()).or_default().waiting.push_back((v, done));
        self.save_next(key, cx);
    }
    fn act(&self, a: Action, cx: &mut App) {
        let Action { what, press, done } = a;
        match what {
            Do::Prompt { text, attach } => self.call("prompt", if attach.is_empty() { json!({ "text": text }) } else { json!({ "text": text, "attach": attach }) }, done, cx),
            Do::Run { name, params } => self.call("action", json!({ "name": name, "params": params }), done, cx),
            Do::Event { name, payload } => self.call("emit", json!({ "name": name, "payload": payload }), done, cx),
            Do::Open { url } => done(crundi_shell::session::open_url(&url).map(|_| Value::Null), cx),
            Do::Toast { text } => { crundi_shell::toast(cx, text.chars().take(200).collect::<String>(), crundi_widgets::Toast::Info); done(Ok(Value::Null), cx) }
            Do::Download { name, from } => self.download(name, from, done, cx),
            Do::Focus { at } => { for c in self.brings() { c.update(cx, |c, cx| c.bring(at, cx)).ok(); } done(Ok(Value::Null), cx) }
            // Heard or not, it is no failure of a press.
            Do::Sound { name, file, seconds } => { self.sound(name, file, seconds, press, cx); done(Ok(Value::Null), cx) }
            Do::Speak { text } => { self.speak(text, cx); done(Ok(Value::Null), cx) }
        }
    }
    fn file(&self, path: &str) -> FileRef {
        let mut st = self.st.borrow_mut();
        let size = st.sizes.get(path).copied();
        if path.is_empty() || st.over { return FileRef::default(); }
        let pic = match st.pics.iter().find(|p| p.0 == path) {
            Some((_, p)) => p.clone(),
            None => {
                st.count += 1;
                let ext = path.rsplit(['/', '\\']).next().and_then(|n| n.rsplit_once('.')).map_or("", |(_, e)| e);
                let p = Pic { url: self.file_url(path, false), ext: ext.into(), turn: st.count };
                st.pics.push((path.into(), p.clone()));
                p
            }
        };
        FileRef { image: Some(pic.source()), size }
    }
    fn file_size(&self, path: &str, cx: &mut App) -> Option<u64> {
        let url = {
            let mut st = self.st.borrow_mut();
            if let Some(n) = st.sizes.get(path) { return Some(*n); }
            // A row's own path (`{{row.path}}`, not asked with the document):
            // asked once, as the web's row asks with a HEAD when it is shown.
            if path.is_empty() || path.contains("://") || st.over || st.sized.len() >= 64 || !st.sized.insert(path.into()) { return None; }
            self.file_url(path, false)
        };
        let (me, p) = (self.me.clone(), path.to_string());
        crundi_shell::call(cx, move |api| Ok(json!(files::size(api, &url))), move |r, cx| {
            let (Some(live), Some(n)) = (me.upgrade(), r.ok().and_then(|v| v.as_u64())) else { return };
            live.st.borrow_mut().sizes.insert(p, n);
            live.tell(cx, |c, cx| c.sizes_known(cx));
            // Its rows grew a line: what hosts it elsewhere (a chat's inline card) measures it again.
            super::super::state(cx).update(cx, |_, cx| cx.notify());
        });
        None
    }
    fn upload(&self, f: Upload, cx: &mut App) -> UploadId { self.send(f, cx) }
    fn stop_upload(&self, id: UploadId, _: &mut App) { self.stop(id.0); }
    fn pick(&self, p: Pick, cx: &mut App) {
        let Pick { many, endings, done } = p;
        crundi_shell::run(cx, move || files::pick(many, &endings), done);
    }
    fn play(&self, p: Play, cx: &mut App) -> Rc<dyn Player> { self.play_track(p, cx) }
    fn camera(&self, ask: CameraAsk, cx: &mut App) -> Option<Rc<dyn Camera>> { super::camera::open(self, ask, cx).map(|p| p as Rc<dyn Camera>) }
}
