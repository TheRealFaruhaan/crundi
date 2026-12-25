//! What the page holds, and its talk with the server and with this PC's node.
//! The views only draw it.

use super::{editor::Editor, node, rules::{self, Tab}};
use crate::services::kit;
use crundi_core::api::ApiError;
use crundi_core::hp_words as hp;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::collections::HashMap;

/// What the tab shows: its parts, one key, or the access form.
#[derive(Clone, Debug, Default, PartialEq)]
pub enum View { #[default] List, Key(String), Edit }

#[derive(Default)]
pub struct Store {
    /// The tab is the one on show.
    pub shown: bool,
    /// The server has no Homepool.
    pub old: bool,
    pub data: Option<Value>,
    /// Why the last load failed ("" when it did not).
    pub error: String,
    pub tab: Option<Tab>,
    /// Opened since the last answer: it goes to what waits.
    fresh: bool,
    pub view: View,
    /// Switches pressed and not answered yet: they stand as they were pressed.
    pub pend: HashMap<String, bool>,
    /// Requests being approved.
    pub busy: Vec<String>,
    /// This PC's node (None: this build has none).
    pub pc: Option<Value>,
    pub pc_log: bool,
    /// "How to use it" opened or folded by hand, by key.
    pub how: HashMap<String, bool>,
    pub projects: Vec<(String, String)>,
    /// The server's address, and whether it runs on this PC.
    pub base: String,
    pub local: bool,
    /// The driver says whether it does.
    pub said_local: Option<bool>,
    /// When what is shown came.
    pub now: i64,
    pub edit: Option<Entity<Editor>>,
    /// Where the form came from is a key's page.
    pub from_key: Option<String>,
    pub watch: Option<w::Watch>,
    pub scroll: ScrollHandle,
    pub key_scroll: ScrollHandle,
    /// The keys' rows, to give one the focus back.
    pub rows: HashMap<String, FocusHandle>,
    /// Loads and changes counted: what was asked for before a change (or
    /// before a later load) is not laid over it.
    n: u64,
}

struct Handle(Entity<Store>);
impl Global for Handle {}

pub fn ent(cx: &mut App) -> Entity<Store> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(|_| Store::default());
    cx.set_global(Handle(e.clone()));
    e
}
/// Change it, and tell its views.
pub fn upd<R>(cx: &mut App, f: impl FnOnce(&mut Store) -> R) -> R { let e = ent(cx); e.update(cx, |s, cx| { let r = f(s); s.settle(); cx.notify(); r }) }
/// Change what no view draws.
pub fn quiet<R>(cx: &mut App, f: impl FnOnce(&mut Store) -> R) -> R { let e = ent(cx); e.update(cx, |s, _| f(s)) }
pub fn read<R>(cx: &mut App, f: impl FnOnce(&Store) -> R) -> R { let e = ent(cx); f(e.read(cx)) }

static NONE: Value = Value::Null;

impl Store {
    pub fn d(&self) -> &Value { self.data.as_ref().unwrap_or(&NONE) }
    pub fn one(&self, list: &str, id: &str) -> Option<&Value> { rules::one(self.d(), list, id) }
    pub fn project_name(&self, alias: &str) -> String { self.projects.iter().find(|p| p.0 == alias && !p.1.is_empty()).map_or(alias, |p| &p.1).to_string() }
    pub fn waiting(&self) -> usize { rules::pending(self.d()).len() }
    pub fn tab(&self) -> Tab { self.tab.unwrap_or(Tab::Networks) }
    /// A switch: as it was pressed until that is answered, else as it is.
    pub fn on(&self, kind: &str, id: &str, now: bool) -> bool { self.pend.get(&format!("{kind}:{id}")).copied().unwrap_or(now) }
    /// Is "How to use it" open: for software, unless it was folded.
    pub fn how_open(&self, id: &str) -> bool { self.how.get(id).copied().unwrap_or_else(|| self.one("keys", id).is_some_and(|k| kit::s(k, "kind") == "software")) }
    /// This PC among the server's nodes. Until its node has connected once it knows its own id
    /// only as this PC's, by which the server made it.
    pub fn me(&self) -> Option<&Value> {
        let p = self.pc.as_ref()?;
        self.one("nodes", &kit::s(&p["node"], "id")).or_else(|| {
            let pc = kit::s(p, "deviceId");
            if pc.is_empty() || self.pc_is() != Some(rules::Pc::Here) { return None; }
            kit::arr(self.d(), "nodes").into_iter().find(|n| kit::s(n, "deviceId") == pc)
        })
    }
    pub fn pc_is(&self) -> Option<rules::Pc> { self.pc.as_ref().map(|p| rules::pc_is(p, &self.base, self.local)) }

    /// One look at what there is for where the page stands.
    fn settle(&mut self) {
        if self.data.is_none() { return; }
        let waiting = self.waiting();
        self.tab = Some(Tab::settle(self.tab, waiting, kit::arr(self.d(), "keys").len()));
        if std::mem::take(&mut self.fresh) && self.view == View::List && waiting > 0 { self.tab = Some(Tab::Requests); }
        if let View::Key(id) = &self.view && self.one("keys", id).is_none() { self.view = View::List; }
    }
}

// ─── The tab, the session ───

/// The projects' names and the server's address, kept here for drawing
/// (ARCHITECTURE.md rule 1); told only when they changed.
pub fn sync(cx: &mut App) {
    let projects: Vec<_> = crundi_shell::stores(cx).projects.read(cx).list.iter().map(|p| (p.alias.clone(), p.name.clone())).collect();
    let base = kit::base(cx);
    let local = read(cx, |s| s.said_local).unwrap_or_else(|| crundi_core::attach::is_local(&base));
    let old = crundi_shell::caps::has(cx, "homepool") == Some(false);
    if read(cx, |s| s.projects == projects && s.base == base && s.local == local && s.old == old) { return; }
    upd(cx, |s| (s.projects, s.base, s.local, s.old) = (projects, base, local, old));
}

/// The tab is on show, or not.
pub fn show(on: bool, cx: &mut App) {
    if quiet(cx, |s| { if on && !s.shown { s.fresh = true; } std::mem::replace(&mut s.shown, on) }) == on || !on { return; }
    sync(cx);
    load(None, cx);
}

/// Signed out: nothing of it stays.
pub fn forget(cx: &mut App) {
    upd(cx, |s| { let old = std::mem::take(s); *s = Store { shown: old.shown, watch: old.watch, said_local: old.said_local, fresh: true, n: old.n + 1, ..Default::default() }; });
}

// ─── Loading ───

fn load_error(e: &ApiError) -> String {
    let why = match e { ApiError::Status(_, m) if m.is_empty() => "the server said no".into(), ApiError::Status(..) => kit::why(e), _ => "the server did not answer".to_string() };
    format!("Could not load the homepool: {why}")
}

/// What there is now. The same again tells nobody.
pub fn load(one: Option<w::Asked>, cx: &mut App) {
    let n = quiet(cx, |s| { s.n += 1; s.n });
    kit::go(cx, |api| kit::meant(api.get("/api/homepool")), move |r, cx| {
        drop(one);
        if read(cx, |s| s.n != n) { return; }
        match r {
            Err(e) if kit::missing(&e) => if !read(cx, |s| s.old) { upd(cx, |s| (s.old, s.error) = (true, String::new())); },
            Err(e) => { let e = load_error(&e); if read(cx, |s| s.error != e) { upd(cx, |s| s.error = e); } }
            Ok(d) => put(d, true, cx),
        }
    });
}

fn put(d: Value, pc: bool, cx: &mut App) {
    let pc = if pc { node::node_host(cx).map(|h| h.status()).filter(Value::is_object) } else { read(cx, |s| s.pc.clone()) };
    // (The page that was opened again goes to what waits, also when nothing else changed.)
    if read(cx, |s| s.data.as_ref() == Some(&d) && s.pc == pc && s.error.is_empty() && !s.old && !s.fresh) { return; }
    upd(cx, |s| { (s.data, s.pc, s.old, s.now) = (Some(d), pc, false, w::elapsed::now_ms()); s.error.clear(); });
}

/// This PC's node as it is now.
pub fn read_pc(cx: &mut App) {
    let pc = node::node_host(cx).map(|h| h.status()).filter(Value::is_object);
    if read(cx, |s| s.pc != pc) { upd(cx, |s| (s.pc, s.now) = (pc, w::elapsed::now_ms())); }
}

// ─── Doing things ───

/// POST /api/homepool. The answer has the page as it is after it. An `Err` is why not, in words.
pub fn send(payload: Value, cx: &mut App, done: impl FnOnce(Result<Value, String>, &mut App) + 'static) {
    // What was asked for before this, and while it was on its way, is older than it.
    quiet(cx, |s| s.n += 1);
    kit::go(cx, move |api| kit::meant(api.post("/api/homepool", &payload)), move |r, cx| {
        quiet(cx, |s| s.n += 1);
        let r = r.map_err(|e| match &e { ApiError::Status(_, m) if m.is_empty() => "That did not work".into(), ApiError::Status(..) => kit::why(&e), _ => "Could not reach the server".into() });
        if let Ok(d) = &r && let Some(o) = d.get("overview").filter(|x| x.is_object()) { let mut o = o.clone(); o["ok"] = json!(true); put(o, false, cx); }
        done(r, cx);
        if read(cx, |s| s.shown) && let Some(w) = read(cx, |s| s.watch.clone()) { w.now(cx); }
    });
}

/// What is said once it is done; one that waits for the owner is said so.
pub fn said(v: &Value, words: &str, cx: &mut App) {
    if kit::waits(v) { kit::info(cx, "Sent to the owner to approve") } else if !words.is_empty() { kit::ok(cx, words) }
}

/// An act from a row or a menu: said in a toast, also when it is refused.
pub fn run(payload: Value, words: &str, cx: &mut App, then: impl FnOnce(&mut App) + 'static) {
    let words = words.to_string();
    send(payload, cx, move |r, cx| { then(cx); match r { Ok(v) => said(&v, &words, cx), Err(e) => kit::err(cx, &e) } });
}

/// A switch: it stands as it was pressed until the server has answered.
pub fn flip(kind: &str, id: &str, on: bool, cx: &mut App) {
    let k = format!("{kind}:{id}");
    if kind == "pc" { return flip_pc(on, cx); }
    if read(cx, |s| s.pend.contains_key(&k)) { return; }
    let (payload, words) = match kind {
        "pool" => (json!({ "action": "settings", "settings": { "poolBridge": { "enabled": on } } }), if on { "Standalone homepool on" } else { "Standalone homepool off" }),
        "node" => (json!({ "action": "node-update", "id": id, "enabled": on }), ""),
        "key" => (json!({ "action": "key-update", "id": id, "key": { "enabled": on } }), if on { "Switched on" } else { "Switched off: its connections are cut" }),
        _ => return,
    };
    upd(cx, |s| s.pend.insert(k.clone(), on));
    run(payload, words, cx, move |cx| { upd(cx, |s| s.pend.remove(&k)); });
}

fn flip_pc(on: bool, cx: &mut App) {
    let Some(h) = node::node_host(cx) else { return };
    if let Err(e) = if on { h.start() } else { h.stop() } { kit::err(cx, &e); }
    read_pc(cx);
}

pub fn set_tab(t: Tab, cx: &mut App) {
    if read(cx, |s| s.tab() == t && s.view == View::List) { return; }
    upd(cx, |s| { (s.tab, s.view, s.fresh) = (Some(t), View::List, false); s.scroll.set_offset(point(px(0.), px(0.))); });
}
pub fn open_key(id: &str, cx: &mut App) {
    if read(cx, |s| s.one("keys", id).is_none()) { return; }
    upd(cx, |s| { s.view = View::Key(id.into()); s.key_scroll.set_offset(point(px(0.), px(0.))); });
}
/// "“Read the notices”" of a request, for its question.
pub fn who(r: &Value) -> String { hp::chat_name(r, false) }
