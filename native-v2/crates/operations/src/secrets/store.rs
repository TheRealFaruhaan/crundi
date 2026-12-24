//! What the tab holds, and its talk with the server: the secrets (never a
//! value), what waits for a yes, and the values on show, each for 30 s. The
//! views only draw it.

use super::rules::*;
use crate::services::kit;
use crundi_core::{api::ApiError, sreq::{self, Req}};
use crundi_widgets as w;
use gpui::*;
use serde_json::Value;
use std::{collections::HashMap, time::Duration};

/// A value goes this long after it was shown.
pub const SHOWN: Duration = Duration::from_secs(30);

/// A value on show: its box, and the one timer that takes it away.
pub struct OnShow { pub log: Entity<w::LogView>, value: String, _gone: Task<()> }

#[derive(Default)]
pub struct Store {
    /// The tab is the one in front.
    pub shown: bool,
    pub list: Option<Vec<Secret>>,
    pub error: Option<w::LoadError>,
    pub requests: Vec<Req>,
    /// What is looked for.
    pub q: String,
    /// The values on show, by their secret.
    pub values: HashMap<String, OnShow>,
    /// The view is under 560 wide.
    pub narrow: bool,
    /// Loads and pushes counted: a late answer is not laid over a later state.
    n: u64,
    pushes: u64,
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
pub fn upd<R>(cx: &mut App, f: impl FnOnce(&mut Store, &mut Context<Store>) -> R) -> R {
    let e = ent(cx);
    e.update(cx, |s, cx| { let r = f(s, cx); cx.notify(); r })
}
pub fn read<R>(cx: &mut App, f: impl FnOnce(&Store) -> R) -> R { let e = ent(cx); f(e.read(cx)) }

impl Store {
    pub fn secret(&self, id: &str) -> Option<&Secret> { self.list.iter().flatten().find(|x| x.id == id) }
    pub fn named(&self, name: &str) -> Option<&Secret> { self.list.iter().flatten().find(|x| x.name == name) }
    /// Those the search leaves.
    pub fn found(&self) -> impl Iterator<Item = &Secret> { self.list.iter().flatten().filter({ let q = self.q.to_lowercase(); move |x| x.meets(&q) }) }
    /// There are enough to look through, or it is looking.
    pub fn searches(&self) -> bool { !self.q.is_empty() || self.list.as_ref().is_some_and(|l| l.len() >= SEARCH_FROM) }
    pub fn value(&self, id: &str) -> Option<&str> { self.values.get(id).map(|v| v.value.as_str()) }
}

/// Secrets are the owner's: a collaborator's client never asks for them.
fn guest(cx: &App) -> bool { crundi_shell::stores(cx).projects.read(cx).role == "collaborator" }

pub fn load(cx: &mut App) {
    if crundi_shell::api(cx).is_none() || guest(cx) { return; }
    let e = ent(cx);
    let (n, pushes) = e.update(cx, |s, _| { s.n += 1; (s.n, s.pushes) });
    kit::go(cx, |api| kit::meant(api.get("/api/secrets")), move |r, cx| {
        let e = ent(cx);
        if e.read(cx).n == n { e.update(cx, |s, cx| s.answered(r, pushes, cx)); }
    });
}

impl Store {
    /// `pushes`: how many there were when it was asked. What was pushed since is newer than its requests.
    fn answered(&mut self, r: Result<Value, ApiError>, pushes: u64, cx: &mut Context<Self>) {
        match r {
            Ok(v) => {
                let list: Vec<Secret> = kit::arr(&v, "secrets").into_iter().map(Secret::of).collect();
                let requests = if self.pushes == pushes { sreq::parse(&v["requests"]) } else { self.requests.clone() };
                if self.error.is_none() && self.list.as_ref() == Some(&list) && self.requests == requests { return; }
                // A value goes with its secret.
                self.values.retain(|id, _| list.iter().any(|x| x.id == *id));
                (self.list, self.requests, self.error) = (Some(list), requests, None);
            }
            Err(ApiError::SignedOut) => return,
            Err(e) => {
                let e = if kit::missing(&e) { w::LoadError::Missing } else { w::LoadError::Said(kit::why(&e).into()) };
                if self.error.as_ref() == Some(&e) { return; }
                self.error = Some(e);
            }
        }
        cx.notify();
    }
}

/// The server's event: it has the requests, never the list.
pub fn pushed(v: &Value, cx: &mut App) {
    let list = sreq::parse(&v["requests"]);
    let e = ent(cx);
    e.update(cx, |s, cx| { s.pushes += 1; if s.requests != list { s.requests = list; cx.notify(); } });
}

/// It was answered here: it goes before the server says so.
pub fn drop_request(id: &str, cx: &mut App) { upd(cx, |s, _| s.requests.retain(|r| r.id != id)); }

/// A change, and what came of it: the server's answer, or why not.
pub fn post(cx: &mut App, body: Value, done: impl FnOnce(Result<Value, String>, &mut App) + 'static) {
    kit::go(cx, move |api| kit::meant(api.post("/api/secrets", &body)), move |r, cx| done(r.map_err(|e| {
        let why = kit::why(&e);
        if why.contains("Unknown secrets action") { UNSUPPORTED.into() } else { why }
    }), cx));
}

// ─── A value on show ───

/// Under its row, for 30 s or until the tab is left.
pub fn show_value(id: &str, value: String, cx: &mut App) {
    let id = id.to_string();
    upd(cx, |s, cx| {
        let Some(name) = s.secret(&id).map(|x| x.name.clone()).filter(|_| s.shown) else { return };
        let log = cx.new(|cx| { let mut l = w::LogView::output(format!("The value of {name}"), cx).with(&value); l.set_wrap(true, cx); l });
        let to = id.clone();
        let _gone = cx.spawn(async move |me, cx| {
            cx.background_executor().timer(SHOWN).await;
            let _ = me.update(cx, |s, cx| if s.values.remove(&to).is_some() { cx.notify(); });
        });
        s.values.insert(id, OnShow { log, value, _gone });
    });
}
pub fn hide(id: &str, cx: &mut App) { upd(cx, |s, _| s.values.remove(id)); }

/// The tab came to the front, or was left: no value stays.
pub fn in_front(on: bool, cx: &mut App) {
    let e = ent(cx);
    let was = e.update(cx, |s, cx| { let was = std::mem::replace(&mut s.shown, on); if was != on { s.values.clear(); cx.notify(); } was });
    if on && !was { load(cx); }
}

/// Signed out: nothing of that server stays.
pub fn forget(cx: &mut App) {
    if !cx.has_global::<Handle>() { return; }
    upd(cx, |s, _| *s = Store { shown: s.shown, narrow: s.narrow, n: s.n + 1, pushes: s.pushes, ..Default::default() });
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use serde_json::json;

    fn listed() -> Value { json!({ "ok": true, "secrets": [{ "id": "1", "name": "ONE", "lock": "passphrase" }], "requests": [{ "id": "r", "secretName": "ONE", "lock": "passphrase" }] }) }
    fn answer(cx: &mut TestAppContext, r: Result<Value, ApiError>) { cx.update(|cx| ent(cx).update(cx, |s, cx| { let p = s.pushes; s.answered(r, p, cx) })); }

    #[gpui::test]
    fn a_value_is_on_show_for_thirty_seconds(cx: &mut TestAppContext) {
        answer(cx, Ok(listed()));
        // Not while the tab is not in front.
        cx.update(|cx| { show_value("1", "v".into(), cx); assert!(read(cx, |s| s.values.is_empty())); ent(cx).update(cx, |s, _| s.shown = true); show_value("1", "v".into(), cx); });
        cx.executor().advance_clock(Duration::from_secs(29));
        cx.run_until_parked();
        cx.update(|cx| assert_eq!(read(cx, |s| s.value("1").map(str::to_string)), Some("v".into())));
        // Shown anew it has its 30 s anew.
        cx.update(|cx| show_value("1", "v".into(), cx));
        cx.executor().advance_clock(Duration::from_secs(2));
        cx.run_until_parked();
        cx.update(|cx| assert!(read(cx, |s| s.value("1").is_some())));
        cx.executor().advance_clock(Duration::from_secs(29));
        cx.run_until_parked();
        cx.update(|cx| assert!(read(cx, |s| s.values.is_empty())));
    }

    #[gpui::test]
    fn a_value_goes_with_the_tab_and_with_its_secret(cx: &mut TestAppContext) {
        answer(cx, Ok(listed()));
        cx.update(|cx| { ent(cx).update(cx, |s, _| s.shown = true); show_value("1", "v".into(), cx); in_front(false, cx); assert!(read(cx, |s| s.values.is_empty())); });
        cx.update(|cx| { ent(cx).update(cx, |s, _| s.shown = true); show_value("1", "v".into(), cx); });
        answer(cx, Ok(json!({ "ok": true, "secrets": [], "requests": [] })));
        cx.update(|cx| assert!(read(cx, |s| s.values.is_empty() && s.list.as_ref().is_some_and(|l| l.is_empty()))));
    }

    #[gpui::test]
    fn a_refusal_is_not_an_empty_list(cx: &mut TestAppContext) {
        answer(cx, kit::meant(Ok(json!({ "ok": false, "error": "The store is locked" }))));
        cx.update(|cx| assert!(read(cx, |s| s.list.is_none() && s.error == Some(w::LoadError::Said("The store is locked".into())))));
        answer(cx, Err(ApiError::Status(404, "Not found".into())));
        cx.update(|cx| assert!(read(cx, |s| s.error == Some(w::LoadError::Missing))));
        answer(cx, Ok(listed()));
        cx.update(|cx| assert!(read(cx, |s| s.error.is_none() && s.list.as_ref().is_some_and(|l| l.len() == 1))));
    }

    #[gpui::test]
    fn what_was_pushed_since_is_newer_than_an_answer(cx: &mut TestAppContext) {
        cx.update(|cx| { pushed(&json!({ "requests": [] }), cx); ent(cx).update(cx, |s, cx| s.answered(Ok(listed()), 0, cx)); assert!(read(cx, |s| s.requests.is_empty() && s.list.is_some())); });
    }
}
