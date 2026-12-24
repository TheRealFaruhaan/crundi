//! Factories: the state, one entity per thing that changes alone
//! (ARCHITECTURE.md rules 1 to 3; docs/build/redesign-8-4a.md 3.2).
//!
//! What the server said and what the person is at:
//! - `Lists`: the factories, the templates, the runs, the leftovers, and each
//!   project's runs and triggers, every list compared before it is put in;
//! - `RunStore`: the run on show (a new one for each run opened);
//! - `EditStore`: the factory open in the editor (a new one for each);
//! - `Folds`: the closed departments and the folded rows, kept on this PC;
//! - the tab's and the panel's place (`F`), the forms (`start::Forms`) and
//!   the text fields, sizes and pointer of the canvases (`parts::P`).
//!
//! None of these notifies by itself. What is drawn from them is a `Part`: the
//! words and shapes one view shows, and nothing else. After every change
//! `super::publish` works the parts out again and puts in the ones that
//! differ; only the views of those draw again (a token count: the run's
//! figures and facts, never its canvas; an answer that changes nothing: no
//! view at all).
//!
//! The views are the layout views in mod.rs, list.rs, panel.rs, view.rs and edit.rs, which place
//! leaves, and the leaves: `Leaf`, one per part.

use super::{editor, list, model, panel, parts, run, seen::Due, start, transcript, Shape};
use crundi_widgets as w;
use gpui::*;
use serde_json::{Map, Value};
use std::{collections::HashMap, ops::Deref, rc::Rc};

// ─── Values that are shared and compared ───

/// A value several places hold: cheap to clone, and quick to compare when it
/// is the same one (`put` keeps the old one when the new one is equal).
#[derive(Debug, Default)]
pub struct Shared<T>(Rc<T>);
impl<T> Clone for Shared<T> { fn clone(&self) -> Self { Shared(self.0.clone()) } }
impl<T> Deref for Shared<T> { type Target = T; fn deref(&self) -> &T { &self.0 } }
impl<T> From<T> for Shared<T> { fn from(v: T) -> Self { Shared(Rc::new(v)) } }
impl<T: PartialEq> PartialEq for Shared<T> { fn eq(&self, o: &Self) -> bool { Rc::ptr_eq(&self.0, &o.0) || *self.0 == *o.0 } }
impl<T: PartialEq> Shared<T> {
    /// Put `v` in when it differs. True: it did.
    pub fn put(&mut self, v: T) -> bool { if *self.0 == v { return false; } self.0 = Rc::new(v); true }
}

// ─── A part, and the leaf that draws it ───

/// What one view shows. Its view observes it.
pub struct Part<T>(Shared<T>);

impl<T: PartialEq + Default + 'static> Part<T> {
    pub fn new(cx: &mut App) -> Entity<Part<T>> { cx.new(|_| Part(Shared::default())) }
    /// Put in what it shows now: notified only when it differs. True: it did.
    pub fn set(e: &Entity<Part<T>>, v: T, cx: &mut App) -> bool {
        if *e.read(cx).0 == v { return false; }
        e.update(cx, |p, cx| { p.0 = v.into(); cx.notify(); });
        true
    }
}
impl<T> Part<T> { pub fn get(&self) -> Shared<T> { self.0.clone() } }

type Draw<T> = fn(&T, &mut parts::P, &mut Window, &mut Context<parts::P>) -> AnyElement;
type Plain<T> = fn(&T, &mut Window, &mut App) -> AnyElement;

/// How a leaf draws: with the old canvases' fields, or from its part alone.
enum Look<T: 'static> { Fields(Entity<parts::P>, Draw<T>), Plain(Plain<T>) }

/// A view that draws one part and nothing else.
pub struct Leaf<T: 'static> {
    /// Its name in the driver's render counts.
    name: &'static str,
    part: Entity<Part<T>>,
    look: Look<T>,
    fit: Fit,
    _sub: Subscription,
}

/// The height of a leaf as high as what it shows (`Leaf::fit`). A cached view
/// takes its size from its style, so such a leaf is drawn uncached when its
/// part changed, measured, and cached at that height from then on.
#[derive(Default)]
struct Fit { on: bool, height: Option<Pixels>, cached: bool }

impl<T: PartialEq + 'static> Leaf<T> {
    pub fn new(name: &'static str, part: &Entity<Part<T>>, fields: &Entity<parts::P>, draw: Draw<T>, cx: &mut App) -> Entity<Self> {
        Self::make(name, part, Look::Fields(fields.clone(), draw), cx)
    }
    /// One that needs nothing but its part.
    pub fn plain(name: &'static str, part: &Entity<Part<T>>, draw: Plain<T>, cx: &mut App) -> Entity<Self> { Self::make(name, part, Look::Plain(draw), cx) }
    fn make(name: &'static str, part: &Entity<Part<T>>, look: Look<T>, cx: &mut App) -> Entity<Self> {
        let part = part.clone();
        cx.new(|cx| Leaf { name, _sub: cx.observe(&part, |l: &mut Self, _, cx| { l.fit.height = None; cx.notify(); }), part, look, fit: Fit::default() })
    }

    /// Placed over all the room its parent gives.
    pub fn full(this: &Entity<Self>) -> AnyElement { this.clone().cached(StyleRefinement::default().size_full()).into_any_element() }

    /// Placed at a fixed height, as wide as its parent. (Its root says
    /// `w_full`: a view's root is not stretched to the room it is given.)
    pub fn row(this: &Entity<Self>, h: Pixels) -> AnyElement { this.clone().cached(StyleRefinement::default().w_full().h(h).flex_none()).into_any_element() }

    /// Placed as wide as its parent and as high as what it shows.
    pub fn fit(this: &Entity<Self>, cx: &mut App) -> AnyElement {
        let h = this.update(cx, |l, _| { l.fit.on = true; l.fit.cached = l.fit.height.is_some(); l.fit.height });
        match h {
            Some(h) => Self::row(this, h),
            None => div().w_full().flex_none().child(this.clone()).into_any_element(),
        }
    }

    /// The height it took. Not the one it was placed at (its width changed,
    /// say): measured again.
    fn measured(&mut self, h: Pixels, cx: &mut Context<Self>) {
        if !self.fit.cached { self.fit.height = Some(h); return; }
        if self.fit.height.is_some_and(|was| (was - h).abs() > px(0.5)) {
            self.fit.height = None;
            // (A notify while the window draws is not heard: after it.)
            let me = cx.entity();
            cx.defer(move |cx| me.update(cx, |_, cx| cx.notify()));
        }
    }
}

impl<T: PartialEq + 'static> Render for Leaf<T> {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered(self.name);
        let shown = self.part.read(cx).get();
        let el = match &self.look {
            // (An update, not a read: a text field's state is made on its first draw.)
            Look::Fields(fields, draw) => { let draw = *draw; fields.update(cx, |p, cx| draw(&shown, p, window, cx)) }
            Look::Plain(draw) => { let draw = *draw; draw(&shown, window, cx) }
        };
        if !self.fit.on { return el; }
        let me = cx.entity().downgrade();
        div().relative().w_full().child(el)
            .child(canvas(move |b, _, cx| { let _ = me.update(cx, |l, cx| l.measured(b.size.height, cx)); }, |_, _, _, _| {}).absolute().top_0().left_0().size_full())
            .into_any_element()
    }
}

/// A list's rows, each with a part and a leaf of its own: a row that changed
/// draws alone; whoever places them draws again only when one came, went or
/// moved (`set` says so).
pub struct Rows<T: 'static> { name: &'static str, draw: Plain<T>, rows: Vec<RowOf<T>> }
struct RowOf<T: 'static> { id: String, part: Entity<Part<T>>, leaf: Entity<Leaf<T>> }

impl<T: PartialEq + Default + 'static> Rows<T> {
    pub fn new(name: &'static str, draw: Plain<T>) -> Self { Rows { name, draw, rows: vec![] } }
    pub fn len(&self) -> usize { self.rows.len() }
    pub fn leaf(&self, i: usize) -> Option<&Entity<Leaf<T>>> { self.rows.get(i).map(|r| &r.leaf) }
    pub fn iter(&self) -> impl Iterator<Item = (&str, &Entity<Leaf<T>>)> { self.rows.iter().map(|r| (r.id.as_str(), &r.leaf)) }
    /// What the rows show now, in their order. True: they are not the same rows in the same places.
    pub fn set(&mut self, now: Vec<(String, T)>, cx: &mut App) -> bool {
        let same = now.len() == self.rows.len() && now.iter().zip(&self.rows).all(|(a, b)| a.0 == b.id);
        if same { for ((_, v), r) in now.into_iter().zip(&self.rows) { Part::set(&r.part, v, cx); } return false; }
        let mut had: HashMap<String, RowOf<T>> = std::mem::take(&mut self.rows).into_iter().map(|r| (r.id.clone(), r)).collect();
        for (id, v) in now {
            let r = had.remove(&id).unwrap_or_else(|| { let part = Part::new(cx); RowOf { id, leaf: Leaf::plain(self.name, &part, self.draw, cx), part } });
            Part::set(&r.part, v, cx);
            self.rows.push(r);
        }
        true
    }
    #[cfg(test)]
    pub fn part(&self, id: &str) -> Option<&Entity<Part<T>>> { self.rows.iter().find(|r| r.id == id).map(|r| &r.part) }
}

// ─── What the server said ───

/// An answer to something asked for.
pub enum Said {
    Ok(Value),
    /// The owner has to approve it first: neither done nor refused.
    Sent,
    /// Refused, or not reached: why, and the whole answer.
    No(String, Value),
}
impl Said {
    pub fn of(r: Result<Value, String>) -> Said {
        match r {
            Err(e) => Said::No(e, Value::Null),
            Ok(v) if model::b(&v, "pendingApproval") => Said::Sent,
            Ok(v) if model::b(&v, "ok") => Said::Ok(v),
            Ok(v) => Said::No(model::s(&v, "error"), v),
        }
    }
}
/// What is said while it waits for the owner.
pub const SENT: &str = "Sent to the owner to approve";

/// Ask the server to do something. `done` hears what came of it.
pub fn send(cx: &mut App, path: &'static str, body: Value, done: impl FnOnce(Said, &mut App) + 'static) {
    crundi_shell::call(cx, move |api| api.post(path, &body), move |r, cx| { done(Said::of(r), cx); super::publish(cx); });
}
/// The same, where only a refusal says something: a toast with why, or `or`.
pub fn send_or(cx: &mut App, path: &'static str, body: Value, or: &'static str, done: impl FnOnce(Value, &mut App) + 'static) {
    send(cx, path, body, move |r, cx| if let Some(v) = did(r, or, cx) { done(v, cx); });
}
/// Done: its answer. Else the toast that says why not.
pub fn did(r: Said, or: &str, cx: &mut App) -> Option<Value> {
    match r {
        Said::Ok(v) => return Some(v),
        Said::Sent => toast(cx, SENT, w::Toast::Info),
        Said::No(why, _) => toast(cx, if why.is_empty() { or } else { &why }, w::Toast::Error),
    }
    None
}
/// With the window, once what is under way is done (a press holds the window; an answer has none).
pub fn window(cx: &mut App, f: impl FnOnce(&mut Window, &mut App) + 'static) { cx.defer(move |cx| crate::util::in_window(cx, f)); }
/// A toast, from anywhere.
pub fn toast(cx: &mut App, text: &str, kind: w::Toast) { crate::util::toast(cx, text, kind); }

/// What is kept on this PC (a test's own, in a test).
pub mod prefs {
    #[cfg(not(test))]
    pub use crate::util::prefs::{get, set};
    #[cfg(test)]
    thread_local! { static KEPT: std::cell::RefCell<std::collections::HashMap<String, String>> = Default::default(); }
    #[cfg(test)]
    pub fn get(k: &str) -> String { KEPT.with(|m| m.borrow().get(k).cloned().unwrap_or_default()) }
    #[cfg(test)]
    pub fn set(k: &str, v: &str) { KEPT.with(|m| m.borrow_mut().insert(k.into(), v.into())); }
}

// ─── The entities ───

/// The handles, behind one Global (handlers and init; a view keeps the ones
/// it draws from).
#[derive(Clone)]
pub struct Handles {
    pub place: Entity<F>,
    pub lists: Entity<Lists>,
    pub run: Entity<RunStore>,
    pub edit: Entity<EditStore>,
    #[allow(dead_code)] // The canvas's departments and the run's tree (4a, P2 and P3) are the first to read them.
    pub folds: Entity<Folds>,
    /// The forms that are open.
    pub forms: Entity<start::Forms>,
    pub fields: Entity<parts::P>,
    /// What the tab, the panel and what is over both show.
    pub shown: Shown,
}
impl Global for Handles {}

/// The parts that are not a run's or a factory's own.
#[derive(Clone)]
pub struct Shown {
    pub badge: Entity<Part<String>>,
    pub tab: Entity<Part<Shape>>,
    pub panel: Entity<Part<Shape>>,
    /// The tab's one screen (its own parts: `list::Home`).
    pub home: Entity<list::Home>,
    pub idle: Entity<Part<panel::Idle>>,
    pub sheet: Entity<Part<transcript::Sheet>>,
}

pub fn handles(cx: &mut App) -> Handles {
    if let Some(h) = cx.try_global::<Handles>() { return h.clone(); }
    let h = Handles {
        place: cx.new(|_| fresh()),
        lists: cx.new(|_| Lists::default()),
        run: RunStore::make(run::blank(), cx),
        edit: EditStore::make(editor::blank(), cx),
        folds: cx.new(|_| Folds::default()),
        forms: cx.new(|_| start::Forms::default()),
        fields: cx.new(|_| parts::P::default()),
        shown: Shown { badge: Part::new(cx), tab: Part::new(cx), panel: Part::new(cx), home: list::Home::make(cx), idle: Part::new(cx), sheet: Part::new(cx) },
    };
    cx.set_global(h.clone());
    h
}

/// Where the person is in the tab and the panel, and the rows made of the
/// lists (`store::Lists`) with the words they have now.
#[derive(Default)]
pub struct F {
    pub tab: list::Tab,
    pub panel: panel::Panel,
    pub caps: Option<Vec<String>>,
    pub badge: String,
    pub cur_tab: String,
    // A person's transcript (the web's .fx-chatwrap; inside the panel, the graph's).
    pub chat: Option<(String, String)>,
    pub chat_open: bool,
    pub chat_name: String,
    /// The transcripts' live chats on show (view.rs ChatView).
    pub chats: Vec<transcript::ChatView>,
    /// The event stream's active runs, every project's (the panel opens a new project's at once from them).
    pub(super) state_runs: Vec<Value>,
    /// What the events of the last moments ask to read again, once.
    pub(super) due: Due,
    pub(super) due_on: bool,
}

pub(super) fn fresh() -> F {
    F { tab: list::Tab::fresh(),
        panel: panel::Panel { state: "loading".into(), ..Default::default() }, cur_tab: "workbench".into(), ..Default::default() }
}

/// The tab's and the panel's place, from a handler.
pub(crate) fn with<R>(cx: &mut App, f: impl FnOnce(&mut F) -> R) -> R { handles(cx).place.update(cx, |x, _| f(x)) }

/// The factories, the templates, the runs and the leftovers, and each
/// project's runs and triggers, as the server last gave them.
#[derive(Default)]
pub struct Lists {
    pub factories: Option<Shared<Vec<Value>>>,
    pub templates: Shared<Vec<Value>>,
    pub runs: Option<Shared<Vec<Value>>>,
    /// Every project's triggers (the tab's; the panel has its project's own).
    pub triggers: Option<Shared<Vec<Value>>>,
    projects: HashMap<String, OfProject>,
}

/// A project's own lists.
#[derive(Default, Clone)]
pub struct OfProject { pub runs: Shared<Vec<Value>>, pub triggers: Shared<Vec<Value>> }

/// Put a list in when it differs (or there was none). True: it did.
pub fn put_list(have: &mut Option<Shared<Vec<Value>>>, v: Vec<Value>) -> bool {
    match have { Some(h) => h.put(v), None => { *have = Some(v.into()); true } }
}

impl Lists {
    /// A project's lists (empty before the first answer).
    pub fn of(&self, project: &str) -> OfProject { self.projects.get(project).cloned().unwrap_or_default() }
    /// A project's answer (no triggers: they were not asked for). True: something in it is new.
    pub fn put_project(&mut self, project: &str, runs: Vec<Value>, triggers: Option<Vec<Value>>) -> bool {
        let p = self.projects.entry(project.to_string()).or_default();
        let (a, b) = (p.runs.put(runs), triggers.is_some_and(|t| p.triggers.put(t)));
        a || b
    }
    pub fn factory(&self, id: &str) -> Option<&Value> { self.factories.as_ref()?.iter().find(|f| model::s(f, "id") == id) }
    pub fn template(&self, id: &str) -> Option<&Value> { self.templates.iter().find(|f| model::s(f, "id") == id) }
}

/// The run on show: what is known of it and where its reader is (`v`), and
/// the parts its views draw.
pub(crate) struct RunStore { pub v: run::V, pub parts: run::RunParts }
impl RunStore {
    pub fn make(v: run::V, cx: &mut App) -> Entity<RunStore> { let parts = run::RunParts::new(cx); cx.new(|_| RunStore { v, parts }) }
}

/// Another run is on show (or none): the one before lets go of its timers.
pub fn show_run(v: run::V, cx: &mut App) {
    let old = handles(cx).run;
    old.update(cx, |r, _| r.v.stop_timers());
    let new = RunStore::make(v, cx);
    cx.global_mut::<Handles>().run = new;
}

/// The factory open in the editor: its definition, version, checks, undo,
/// save state and what is selected (`e`), and the parts its views draw.
pub(crate) struct EditStore { pub e: editor::E, pub parts: editor::EditParts }
impl EditStore {
    pub fn make(e: editor::E, cx: &mut App) -> Entity<EditStore> { let parts = editor::EditParts::new(cx); cx.new(|_| EditStore { e, parts }) }
}

/// Another factory is in the editor (or none).
pub fn show_edit(e: editor::E, cx: &mut App) {
    handles(cx);
    let new = EditStore::make(e, cx);
    cx.global_mut::<Handles>().edit = new;
}

// ─── What is folded, kept on this PC ───

/// The closed departments of a factory and the folded rows of a run's tree,
/// under the web's names (3.3): `crundi.factoryFlow.closed:<factory>`, a list
/// of steps; `crundi.facBench.folds.<run>`, a row's key to open or not.
#[derive(Default)]
#[allow(dead_code)] // See `Handles::folds`.
pub struct Folds { closed: HashMap<String, Vec<String>>, rows: HashMap<String, Map<String, Value>> }

#[allow(dead_code)]
impl Folds {
    fn closed_key(factory: &str) -> String { format!("crundi.factoryFlow.closed:{factory}") }
    fn rows_key(run: &str) -> String { format!("crundi.facBench.folds.{run}") }

    /// The departments closed in a factory.
    pub fn closed(&mut self, factory: &str) -> &[String] {
        self.closed.entry(factory.to_string()).or_insert_with(|| read_closed(&parts::prefs::get(&Self::closed_key(factory))))
    }
    /// Close or open a department. True: it was the other way.
    pub fn set_closed(&mut self, factory: &str, node: &str, on: bool, cx: &mut Context<Self>) -> bool {
        self.closed(factory);
        let l = self.closed.entry(factory.to_string()).or_default();
        if !flip(l, node, on) { return false; }
        parts::prefs::set(&Self::closed_key(factory), &write_closed(l));
        cx.notify();
        true
    }
    /// A row of a run's tree: open or not, None when the person never said.
    pub fn row(&mut self, run: &str, key: &str) -> Option<bool> { self.rows_of(run).get(key).and_then(|v| v.as_bool()) }
    /// Open or fold a row. True: it was the other way.
    pub fn set_row(&mut self, run: &str, key: &str, open: bool, cx: &mut Context<Self>) -> bool {
        let rows = self.rows_of(run);
        if rows.get(key) == Some(&Value::Bool(open)) { return false; }
        rows.insert(key.to_string(), Value::Bool(open));
        let text = Value::Object(rows.clone()).to_string();
        parts::prefs::set(&Self::rows_key(run), &text);
        cx.notify();
        true
    }
    fn rows_of(&mut self, run: &str) -> &mut Map<String, Value> {
        self.rows.entry(run.to_string()).or_insert_with(|| read_rows(&parts::prefs::get(&Self::rows_key(run))))
    }
}

/// Anything that is not a list of texts reads as nothing closed (convert.js loadClosed).
fn read_closed(text: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    if let Ok(Value::Array(a)) = serde_json::from_str(text) { for x in a { if let Value::String(x) = x && !out.contains(&x) { out.push(x); } } }
    out
}
/// Nothing closed: nothing kept (saveClosed).
fn write_closed(l: &[String]) -> String { if l.is_empty() { String::new() } else { serde_json::to_string(l).unwrap_or_default() } }
fn read_rows(text: &str) -> Map<String, Value> { match serde_json::from_str(text) { Ok(Value::Object(m)) => m, _ => Map::new() } }
/// In the list or not, as `on`. True: it changed.
fn flip(l: &mut Vec<String>, x: &str, on: bool) -> bool {
    let at = l.iter().position(|y| y == x);
    match (at, on) { (None, true) => l.push(x.to_string()), (Some(i), false) => { l.remove(i); } _ => return false }
    true
}

#[cfg(test)]
mod tests {
    use super::{flip, read_closed, read_rows, write_closed};

    #[test]
    fn folds_are_kept_in_the_webs_shape() {
        // convert.js loadClosed, saveClosed: a list of texts; anything else reads as none; none leaves nothing.
        assert_eq!(read_closed(r#"["n_a","n_b",3,"n_a"]"#), ["n_a", "n_b"]);
        for bad in ["", "{}", "nonsense", "null"] { assert!(read_closed(bad).is_empty()); }
        let mut l = read_closed(r#"["n_a"]"#);
        assert!(flip(&mut l, "n_b", true) && !flip(&mut l, "n_b", true));
        assert_eq!(write_closed(&l), r#"["n_a","n_b"]"#);
        assert!(flip(&mut l, "n_a", false) && flip(&mut l, "n_b", false) && !flip(&mut l, "n_b", false));
        assert_eq!(write_closed(&l), "");
        // crundi-factory-bench.js: an object, a row's key to open or not.
        assert_eq!(read_rows(r#"{"m/1":false,"m":true}"#).get("m/1"), Some(&serde_json::Value::Bool(false)));
        assert!(read_rows("[]").is_empty() && read_rows("").is_empty());
    }
}
