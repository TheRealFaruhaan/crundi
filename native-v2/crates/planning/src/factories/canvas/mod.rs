//! The factory canvas (docs/build/redesign-8-4a.md 3.5 and section 8): one canvas for the editor, a run, the panel
//! and a Dry run, each a `Mode` of the same view.
//!
//! - `Source` holds what is drawn: the factory with its undo, its checks, the run or the Dry run's holders. The editor
//!   and the run screen own one each and put the server's answers in; a change made on the canvas comes out of it as an
//!   `Edited` (core's `flow::edit`), saved by whoever listens. The canvas saves nothing.
//! - `CanvasView::new(source, mode, cx)` draws it: `view.rs` the frame (pointer, keys, wheel, pan and zoom), `content.rs`
//!   the drawing (a cached view: a pan inside its margin replays it) and what lies over it while something is hovered,
//!   chosen or dragged, `marks.rs` the dots and clocks of people at work, `bar.rs` the legend, the zoom and Out now,
//!   `map.rs` the minimap, `menus.rs` the menus.
//! - `scene.rs` says what is where, from core's `flow::model`; `say.rs` what each card and line says, from core's
//!   `flow::live`; `draw.rs` how each looks. No place, route or word of core's is worked out again here.
//!
//! What draws when: a pan moves cached views and draws nothing again; a zoom lays the words out once per twentieth and
//! scales the rest; a run's news lays out the cards whose words changed. Nothing is drawn while nothing changes, but
//! for the dots of people at work that are in view (`marks.rs`). `tests.rs` counts all of it.
//!
//! The editor has it (`editor/`); the run screen keeps its old one until it takes this one (N8), and until then the
//! driver's `factories-canvas` (`demo.rs`) shows a run on it.

// What only the run screen (N8) will call is not dead.
#![allow(dead_code)]

mod bar;
mod content;
mod demo;
mod draw;
mod map;
mod marks;
mod menus;
pub mod say;
pub mod scene;
mod sizes;
#[cfg(test)]
mod tests;
mod view;

pub use demo::drive;
pub use crundi_core::flow::edit::{self, Edit, Pick};
pub use view::{CanvasEvent, CanvasView};

use edit::{Done, History};
use gpui::{Context, EventEmitter};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Arc;

/// Counted for the driver; and in a test for that test alone, which others draw beside.
pub(super) fn rendered(name: &'static str) {
    crundi_core::driver::rendered(name);
    #[cfg(test)]
    DREW.with_borrow_mut(|d| *d.entry(name).or_default() += 1);
}
#[cfg(test)]
thread_local! { pub(super) static DREW: std::cell::RefCell<HashMap<&'static str, i64>> = std::cell::RefCell::default(); }

/// What the canvas is for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    /// The editor: steps are moved, led to each other, added and deleted.
    Edit,
    /// A run: who is at work, the way the work took, what is out. Nothing is changed.
    Run,
    /// A run in the workbench's panel: it follows the work from the start, without a minimap.
    Panel,
    /// A Dry run in the editor: who holds what. Nothing is changed.
    Dry,
}

impl Mode {
    pub fn edits(self) -> bool { self == Mode::Edit }
    pub fn runs(self) -> bool { matches!(self, Mode::Run | Mode::Panel) }
}

/// What a canvas draws.
pub struct Source {
    pub(crate) factory: Option<Arc<Value>>,
    /// The last save's `{ errors, warnings }`.
    pub(crate) validation: Arc<Value>,
    pub(crate) run: Option<Arc<Value>>,
    /// The run is shown as it is now (not a replay).
    pub(crate) live: bool,
    /// When each history line was made, by its seq (core's `replay::times`).
    pub(crate) times: Arc<HashMap<i64, i64>>,
    /// Who holds what in a Dry run: a step's id and its token's status.
    pub(crate) holders: Vec<(String, String)>,
    /// How often each connection was taken in it.
    pub(crate) taken: HashMap<String, i64>,
    /// The server runs a manager's Finish on into its parent's branch ('factory-finish-onward').
    pub(crate) onward: bool,
    history: History,
}

/// The factory changed by the person: what they did on the canvas (None: a panel's field, an undo, a redo).
#[derive(Clone, Debug)]
pub struct Edited { pub edit: Option<Edit>, pub factory: Arc<Value> }
impl EventEmitter<Edited> for Source {}

impl Default for Source {
    fn default() -> Self { Source { factory: None, validation: Arc::new(Value::Null), run: None, live: true, times: Arc::default(), holders: vec![], taken: HashMap::new(), onward: false, history: History::default() } }
}

impl Source {
    /// A factory to edit.
    pub fn of_factory(f: Value) -> Self { Source { factory: Some(Arc::new(f)), ..Default::default() } }
    /// A run: its snapshot is the factory.
    pub fn of_run(run: Value, live: bool) -> Self { let mut s = Source { live, ..Default::default() }; s.take_run(run); s }

    pub fn factory(&self) -> Option<Arc<Value>> { self.factory.clone() }
    pub fn can_undo(&self) -> bool { self.history.can_undo() }
    pub fn can_redo(&self) -> bool { self.history.can_redo() }

    /// The factory as the server has it (opened, or read again): its undo starts over.
    pub fn set_factory(&mut self, f: Value, cx: &mut Context<Self>) { self.factory = Some(Arc::new(f)); self.history.clear(); cx.notify(); }
    pub fn set_validation(&mut self, v: Value, cx: &mut Context<Self>) { if *self.validation != v { self.validation = Arc::new(v); cx.notify(); } }
    pub fn set_onward(&mut self, on: bool) { self.onward = on; }
    /// The Dry run as the server left it (`{ tokens, edgeCounts }`); null when it ended.
    pub fn set_dry(&mut self, state: &Value, cx: &mut Context<Self>) { if self.take_dry(state) { cx.notify(); } }
    pub(crate) fn take_dry(&mut self, state: &Value) -> bool {
        let text = |t: &Value, k: &str| t.get(k).and_then(Value::as_str).unwrap_or("").to_string();
        let holders: Vec<_> = state.get("tokens").and_then(Value::as_array).into_iter().flatten().map(|t| (text(t, "nodeId"), text(t, "status"))).collect();
        let taken: HashMap<_, _> = state.get("edgeCounts").and_then(Value::as_object).into_iter().flatten().filter_map(|(k, v)| Some((k.clone(), v.as_i64()?))).collect();
        if self.holders == holders && self.taken == taken { return false; }
        (self.holders, self.taken) = (holders, taken);
        true
    }
    pub fn set_times(&mut self, t: HashMap<i64, i64>, cx: &mut Context<Self>) { if *self.times != t { self.times = Arc::new(t); cx.notify(); } }

    /// The run as it is now (`live`), or as it was (a replay).
    pub fn set_run(&mut self, run: Value, live: bool, cx: &mut Context<Self>) {
        if self.live == live && self.run.as_deref() == Some(&run) { return; }
        self.live = live;
        self.take_run(run);
        cx.notify();
    }
    fn take_run(&mut self, run: Value) {
        let snap = run.get("snapshot").filter(|s| s.is_object());
        if let Some(s) = snap && self.factory.as_deref() != Some(s) { self.factory = Some(Arc::new(s.clone())); }
        self.run = Some(Arc::new(run));
    }

    /// Do an edit: one step to undo; within 1.5 s of the last with the same `run` ("move:<id>": an arrow held down), the
    /// same step. Err: the sentence that says why not ("" for nothing to say).
    pub fn edit(&mut self, e: Edit, run: Option<&str>, cx: &mut Context<Self>) -> Result<Done, String> {
        let was = self.factory.clone().ok_or_else(String::new)?;
        let done = edit::apply(&was, &e, self.onward)?;
        self.put(done.factory.clone(), run, Some(e), cx);
        Ok(done)
    }
    /// A change made in a panel. `typing`: the field it is typed in; within 1.5 s it is the same step.
    pub fn change(&mut self, f: Value, typing: Option<&str>, cx: &mut Context<Self>) { if self.factory.as_deref() != Some(&f) { self.put(f, typing, None, cx); } }

    fn put(&mut self, f: Value, typing: Option<&str>, edit: Option<Edit>, cx: &mut Context<Self>) {
        let f = Arc::new(f);
        if let Some(was) = self.factory.replace(f.clone()) { self.history.push(was, typing, chrono::Utc::now().timestamp_millis()); }
        cx.emit(Edited { edit, factory: f });
        cx.notify();
    }
    pub fn undo(&mut self, cx: &mut Context<Self>) -> bool { let Some(now) = self.factory.clone() else { return false }; let back = self.history.undo(now); self.stand(back, cx) }
    pub fn redo(&mut self, cx: &mut Context<Self>) -> bool { let Some(now) = self.factory.clone() else { return false }; let next = self.history.redo(now); self.stand(next, cx) }
    fn stand(&mut self, f: Option<Arc<Value>>, cx: &mut Context<Self>) -> bool {
        let Some(f) = f else { return false };
        self.factory = Some(f.clone());
        cx.emit(Edited { edit: None, factory: f });
        cx.notify();
        true
    }
}
