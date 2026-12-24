//! What the tab holds and asks: the schedules and the services of the open
//! project (or of all), the switches under way, and the page that is open.
//! A list read again changes only the rows that differ, so the place it is
//! scrolled to stays; an answer that says the same tells nobody.

use super::{draft::{ss, Draft, Lists, Services}, net, page::Page, rules};
use crundi_shell::keep::Kept;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::{collections::HashMap, rc::Rc, time::Duration};

/// How long a load takes before it says so.
const SLOW: Duration = Duration::from_millis(200);

/// A row's places for the keys: the whole of it (what holds it in the list
/// while it has them), the row itself and its switch.
#[derive(Clone)]
pub struct Keys { pub line: FocusHandle, pub row: FocusHandle, pub switch: FocusHandle }

type Last = (Rc<Vec<Value>>, Rc<Vec<Value>>);

pub struct Sched {
    /// The project it is of ("": none is open).
    pub project: String,
    pub projects: Rc<Vec<Value>>,
    /// The filter: every project's.
    pub all: bool,
    pub rows: Option<Rc<Vec<Value>>>,
    pub services: Option<Rc<Vec<Value>>>,
    pub err: Option<w::LoadError>,
    /// A first load that takes its time (then it says so).
    pub slow: bool,
    /// The load asked for last: an answer to another is old news.
    asked: u64,
    /// What a switch was turned to, until the server has answered.
    turning: HashMap<String, bool>,
    pub page: Option<Entity<Page>>,
    /// The row the page was opened from.
    opener: Option<String>,
    opened: u64,
    pub list: ListState,
    pub keys: HashMap<String, Keys>,
    /// Each project's last list, while the project is kept: a switch back
    /// draws it at once, and the list read again changes what differs.
    kept: Kept<Last>,
    _projects: Subscription,
}

/// A list came back (the same as before, too).
pub struct Loaded;
impl EventEmitter<Loaded> for Sched {}

struct Handle(Entity<Sched>);
impl Global for Handle {}

pub fn get(cx: &App) -> Option<Entity<Sched>> { cx.try_global::<Handle>().map(|h| h.0.clone()) }

pub fn ensure(cx: &mut App) -> Entity<Sched> {
    if let Some(e) = get(cx) { return e; }
    let kept = Kept::new(cx);
    let (project, projects) = (crundi_shell::project(cx), all_projects(cx));
    let store = crundi_shell::stores(cx).projects;
    let e = cx.new(|cx| Sched {
        project, projects, all: false, rows: None, services: None, err: None, slow: false, asked: 0, turning: HashMap::new(), page: None, opener: None, opened: 0,
        list: ListState::new(0, ListAlignment::Top, super::sizes::OVERDRAW), keys: HashMap::new(), kept,
        _projects: cx.observe(&store, |s: &mut Sched, _, cx| { let p = all_projects(cx); if p != s.projects { s.projects = p; cx.notify(); } }),
    });
    cx.set_global(Handle(e.clone()));
    e
}

fn all_projects(cx: &App) -> Rc<Vec<Value>> {
    let p = crundi_shell::stores(cx).projects.read(cx);
    Rc::new(p.list.iter().map(|x| json!({ "alias": x.alias, "name": x.name, "path": p.path_of(&x.alias) })).collect())
}

/// Change it from anywhere.
pub fn upd<R>(cx: &mut App, f: impl FnOnce(&mut Sched, &mut Context<Sched>) -> R) -> Option<R> { get(cx).map(|e| e.update(cx, f)) }

impl Sched {
    /// Every project's: by the filter, or because none is open.
    pub fn shows_all(&self) -> bool { self.all || self.project.is_empty() }
    pub fn row(&self, id: &str) -> Option<&Value> { self.rows.iter().flat_map(|r| r.iter()).find(|x| ss(x, "id") == id) }
    /// Is it on: what it was last turned to, or what the server says.
    pub fn is_on(&self, x: &Value) -> bool { self.turning.get(&ss(x, "id")).copied().unwrap_or_else(|| x["enabled"].as_bool().unwrap_or(false)) }

    pub fn lists(&self) -> Lists {
        let services = match (&self.services, &self.err) { (Some(s), _) => Services::Here(s.clone()), (None, Some(_)) => Services::Failed, _ => Services::Loading };
        Lists { projects: self.projects.clone(), services }
    }

    // ─── The list ───

    pub fn load(&mut self, cx: &mut Context<Self>) {
        self.asked += 1;
        let asked = self.asked;
        let path = if self.shows_all() { "/api/schedules".to_string() } else { format!("/api/schedules?project={}", net::enc(&self.project)) };
        let me = cx.entity().downgrade();
        net::go(cx, move |api| api.get(&path), move |r, cx| {
            let _ = me.update(cx, |s, cx| if s.asked == asked { s.answered(r, cx) });
        });
        if self.rows.is_none() && self.err.is_none() && !self.slow {
            cx.spawn(async move |me: WeakEntity<Self>, cx: &mut AsyncApp| {
                cx.background_executor().timer(SLOW).await;
                let _ = me.update(cx, |s, cx| if s.rows.is_none() && s.err.is_none() && !s.slow { s.slow = true; cx.notify(); });
            }).detach();
        }
    }

    fn answered(&mut self, r: crundi_core::api::ApiResult, cx: &mut Context<Self>) {
        self.slow = false;
        match r {
            // What is there stays: it is only not refreshed.
            Err(e) => { let e = Some(net::load_error(&e)); if e != self.err { self.err = e; cx.notify(); } }
            Ok(v) => {
                let list = |k: &str| Rc::new(v[k].as_array().cloned().unwrap_or_default());
                let (rows, services) = (list("schedules"), list("services"));
                if self.err.is_some() || self.rows.as_ref() != Some(&rows) || self.services.as_ref() != Some(&services) {
                    self.err = None;
                    self.services = Some(services);
                    self.put(Some(rows), cx);
                    cx.notify();
                }
                cx.emit(Loaded);
            }
        }
    }

    /// The rows, by their ids: those between the first and the last that
    /// changed places are measured again, the rest keep theirs.
    fn put(&mut self, rows: Option<Rc<Vec<Value>>>, cx: &mut Context<Self>) {
        let ids = |r: &Option<Rc<Vec<Value>>>| r.iter().flat_map(|r| r.iter()).map(|x| ss(x, "id")).collect::<Vec<_>>();
        let (was, now) = (ids(&self.rows), ids(&rows));
        self.rows = rows;
        self.keys.retain(|id, _| now.contains(id));
        let stop = |cx: &mut Context<Self>| cx.focus_handle().tab_index(0).tab_stop(true);
        for id in &now {
            if !self.keys.contains_key(id) { let k = Keys { line: cx.focus_handle(), row: stop(cx), switch: stop(cx) }; self.keys.insert(id.clone(), k); }
        }
        if was == now { return; }
        let head = was.iter().zip(&now).take_while(|(a, b)| a == b).count();
        let tail = was[head..].iter().rev().zip(now[head..].iter().rev()).take_while(|(a, b)| a == b).count();
        self.list.splice_focusable(head..was.len() - tail, now[head..now.len() - tail].iter().map(|id| self.keys.get(id).map(|k| k.line.clone())));
    }

    /// Another list is wanted: the rows on show are not of it.
    fn clear(&mut self, cx: &mut Context<Self>) { self.err = None; self.slow = false; self.asked += 1; self.put(None, cx); }

    pub fn set_all(&mut self, all: bool, cx: &mut Context<Self>) {
        if self.all == all { return; }
        self.all = all;
        self.clear(cx);
        self.load(cx);
        cx.notify();
    }

    /// Another project is open. Its last list is there at once, and never
    /// the left one's under its name.
    pub fn set_project(&mut self, alias: &str, cx: &mut Context<Self>) {
        if self.project == alias { return; }
        let of = std::mem::replace(&mut self.project, alias.to_string());
        if !self.all {
            if let (Some(rows), Some(services), false) = (self.rows.clone(), self.services.clone(), of.is_empty()) { self.kept.put(&of, (rows, services)); }
            self.clear(cx);
            if let Some((rows, services)) = self.kept.take(alias) { self.services = Some(services); self.put(Some(rows), cx); }
        }
        cx.notify();
    }

    pub fn forget(&mut self, cx: &mut Context<Self>) {
        self.page = None;
        self.opener = None;
        self.turning.clear();
        self.services = None;
        self.clear(cx);
        cx.notify();
    }

    // ─── A row ───

    /// On or off, at once; back again when the server says no.
    pub fn turn(&mut self, id: &str, cx: &mut Context<Self>) {
        let Some(x) = self.row(id) else { return };
        if self.turning.contains_key(id) { return; }
        let on = !self.is_on(x);
        let (id, me) = (id.to_string(), cx.entity().downgrade());
        self.turning.insert(id.clone(), on);
        cx.notify();
        net::post(json!({ "action": "enable", "id": id, "enabled": on }), cx, move |r, cx| {
            let _ = me.update(cx, |s, cx| {
                s.turning.remove(&id);
                match r {
                    Ok(v) if net::waits(&v) => net::toast(cx, net::TO_OWNER.into(), w::Toast::Info),
                    // (Its row says so at once; the list is read again for the rest.)
                    Ok(_) => { if let Some(rows) = &mut s.rows { if let Some(x) = Rc::make_mut(rows).iter_mut().find(|x| ss(x, "id") == id) { x["enabled"] = json!(on); } } s.load(cx); }
                    Err(e) => net::toast(cx, net::why(&e, "Could not switch it"), w::Toast::Error),
                }
                cx.notify();
            });
        });
    }

    pub fn is_turning(&self) -> bool { !self.turning.is_empty() }
}

/// "Delete “X”?": it goes when the server says so, and with it its page.
pub fn ask_delete(id: &str, name: &str, window: &mut Window, cx: &mut App) {
    let id = id.to_string();
    let f = w::Form { title: format!("Delete “{}”?", titled(name)).into(), intro: "It stops running, and its settings go. This cannot be undone.".into(), ok: "Delete".into(), danger: true, ..Default::default() };
    w::form(window, cx, f, move |_, reply, _, cx| {
        let id = id.clone();
        net::post(json!({ "action": "delete", "id": id }), cx, move |r, cx| match r {
            Err(e) => reply.refused(net::why(&e, "Could not delete it"), None, cx),
            Ok(v) => cx.defer(move |cx| crate::util::in_window(cx, move |window, cx| {
                reply.done(window, cx);
                if net::waits(&v) { return w::toast(window, cx, net::TO_OWNER, w::Toast::Info); }
                if upd(cx, |s, cx| s.page.as_ref().is_some_and(|p| p.read(cx).d.id() == id)) == Some(true) { close(window, cx); }
                upd(cx, |s, cx| s.load(cx));
            })),
        });
    }, |_, _, _| {});
}

/// A schedule's name, or what stands for one that has none.
pub fn titled(name: &str) -> &str { if name.is_empty() { "Untitled" } else { name } }

// ─── The page ───

/// A schedule's page over the list, or a new one's.
pub fn open(id: Option<&str>, window: &mut Window, cx: &mut App) {
    let Some(e) = get(cx) else { return };
    let s = e.read(cx);
    let lists = s.lists();
    let mut d = match id {
        Some(id) => { let Some(x) = s.row(id) else { return }; Draft::of(x) }
        None => Draft::new(&if s.project.is_empty() { s.projects.first().map(|p| ss(p, "alias")).unwrap_or_default() } else { s.project.clone() }),
    };
    d.opened(&lists);
    let (no, store) = (s.opened + 1, e.clone());
    let page = cx.new(|cx| Page::new(no, d, lists, &store, window, cx));
    e.update(cx, |s, cx| { s.opened = no; s.opener = id.map(Into::into); s.page = Some(page); cx.notify(); });
}

/// Back to the list, as it stood; the keys go to the row it was opened from.
pub fn close(window: &mut Window, cx: &mut App) {
    let row = upd(cx, |s, cx| {
        s.page = None;
        cx.notify();
        s.opener.take().and_then(|id| s.keys.get(&id).map(|k| k.row.clone()))
    }).flatten();
    if let Some(row) = row { window.defer(cx, move |window, cx| row.focus(window, cx)); }
}

/// The server's address, for a called one's own.
pub fn base(cx: &App) -> String { crundi_shell::api(cx).map(|a| a.base().to_string()).unwrap_or_default() }

pub fn copy_address(x: &Value, cx: &mut App) { let u = rules::hook_url(&base(cx), x); w::copy_text(u, "Address copied", cx); }
