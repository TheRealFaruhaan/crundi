//! A list as the server gave it, one store for each address: a project's, all
//! of them, one card's or idea's. Whoever shows a list holds its store, so a
//! tab, a dialog and a strip of the same list read it once, and an answer can
//! only ever land in the list it was asked for (H15). Within a store the
//! questions are numbered: an answer older than the one taken is dropped.
//!
//! It tells its views only when something is different. What was there stays
//! when a load fails, with the reason beside it.

use super::*;
use crundi_core::api::ApiError;
use std::time::Duration;

pub struct Store {
    pub url: String,
    /// None: never answered.
    pub items: Option<Rc<Vec<Value>>>,
    pub err: Option<w::LoadError>,
    /// The first answer takes a while: a spinner.
    pub slow: bool,
    /// The server said that media changed, and it was not asked since.
    pub stale: bool,
    asked: u64,
    took: u64,
    wait: Option<Task<()>>,
}

/// Said when it became stale: a view that is seen asks at once, another when it is seen again.
pub struct Moved;
impl EventEmitter<Moved> for Store {}

#[derive(Default)]
struct Stores(Vec<WeakEntity<Store>>);
impl Global for Stores {}

/// Every store somebody holds.
fn live(cx: &mut App) -> Vec<Entity<Store>> {
    let all = &mut cx.default_global::<Stores>().0;
    all.retain(|s| s.upgrade().is_some());
    all.iter().filter_map(|s| s.upgrade()).collect()
}

/// The store of a list, made when nobody has it.
pub fn store(url: String, cx: &mut App) -> Entity<Store> {
    if let Some(s) = live(cx).into_iter().find(|s| s.read(cx).url == url) { return s; }
    let s = cx.new(|_| Store { url, items: None, err: None, slow: false, stale: false, asked: 0, took: 0, wait: None });
    cx.default_global::<Stores>().0.push(s.downgrade());
    s
}

/// The media changed (the server's event, an upload, a delete): the lists that are seen are read again.
pub fn moved(cx: &mut App) {
    for s in live(cx) { s.update(cx, |s, cx| { s.stale = true; cx.emit(Moved); }); }
}

const SLOW: Duration = Duration::from_millis(200);

impl Store {
    /// What was shown of it before (a project come back to), until the server has answered.
    pub fn seed(&mut self, items: Vec<Value>, cx: &mut Context<Self>) { if self.items.is_none() { self.items = Some(Rc::new(items)); cx.notify(); } }

    pub fn load(&mut self, cx: &mut Context<Self>) {
        let Some(api) = crundi_shell::api(cx) else { return };
        self.stale = false;
        self.asked += 1;
        let (n, url, me) = (self.asked, self.url.clone(), cx.entity().downgrade());
        if self.items.is_none() && self.err.is_none() && self.wait.is_none() {
            self.wait = Some(cx.spawn(async move |me: WeakEntity<Self>, cx: &mut AsyncApp| {
                cx.background_executor().timer(SLOW).await;
                let _ = me.update(cx, |s, cx| if s.items.is_none() && s.err.is_none() { s.slow = true; cx.notify(); });
            }));
        }
        crundi_shell::run(cx, move || api.get(&url), move |r, cx| {
            if let Err(ApiError::SignedOut) = r { return crate::signed_out(cx); }
            let _ = me.update(cx, |s, cx| s.take(n, read(r), cx));
        });
    }

    fn take(&mut self, n: u64, r: Result<Vec<Value>, w::LoadError>, cx: &mut Context<Self>) {
        // An answer to a later question was taken already.
        if n <= self.took { return; }
        self.took = n;
        self.wait = None;
        let was_slow = std::mem::take(&mut self.slow);
        let same = match r {
            Ok(items) => { let same = self.err.take().is_none() && self.items.as_ref().is_some_and(|i| **i == items); if !same { self.items = Some(Rc::new(items)); } same }
            Err(e) => { let same = self.err.as_ref() == Some(&e); self.err = Some(e); same }
        };
        if !same || was_slow { cx.notify(); }
    }
}

/// The list in an answer, or why there is none.
fn read(r: Result<Value, ApiError>) -> Result<Vec<Value>, w::LoadError> {
    match r {
        Ok(v) if v.get("ok").is_some_and(truthy) => Ok(v.get("items").and_then(|i| i.as_array()).cloned().unwrap_or_default()),
        Ok(v) => { let e = s(&v, "error"); Err(w::LoadError::Said(if e.is_empty() { "The server said no".into() } else { e.into() })) }
        Err(ApiError::Status(code, e)) => Err(w::LoadError::of(code, &e)),
        Err(_) => Err(w::LoadError::Said("The server did not answer".into())),
    }
}

/// Is a view on the screen? Its mark lives as long as the frames it is drawn
/// in (cached or not), and the window says when it is hidden.
#[derive(Default)]
pub struct Seen { mark: std::rc::Weak<()>, hidden: bool }

impl Seen {
    /// In the view's render.
    pub fn here(&mut self, window: &mut Window, cx: &mut App) {
        let mark = window.use_keyed_state("media-seen", cx, |_, _| Rc::new(()));
        self.mark = Rc::downgrade(mark.read(cx));
        self.hidden = !window.is_visible();
    }
    pub fn window(&mut self, visible: bool) { self.hidden = !visible; }
    pub fn now(&self) -> bool { !self.hidden && self.mark.strong_count() > 0 }
}
