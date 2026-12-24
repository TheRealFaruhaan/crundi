//! Git (docs/build/redesign-8-4a.md section 11): its tab and its panel.
//!
//!   store.rs     what is known of a project's git; poll.rs: when it is asked
//!   acts.rs      what can be done, and why not; asks.rs: doing it, and its questions
//!   menus.rs     the menus of a file, a commit, a branch, a tag, and "…"
//!   graph.rs, commit_view.rs, branches.rs, stashes.rs  the graph and what opens from it
//!   diff/        a file's diff
//!   old.rs       the tab and the panel of today

mod old;
mod poll;
pub mod diff;
pub mod acts;
pub mod asks;
pub mod branches;
pub mod changes;
pub mod commit;
pub mod commit_view;
pub mod keep;
pub mod graph;
pub mod menus;
pub mod sizes;
pub mod stashes;
pub mod store;

pub use old::*;

use gpui::*;
use std::{cell::Cell, rc::Rc};

/// Where a button stands, for the menu that opens under it.
pub type Spot = Rc<Cell<Bounds<Pixels>>>;
pub fn spot(at: &Spot, b: impl IntoElement) -> Div {
    let at = at.clone();
    div().relative().flex_none().child(b).child(canvas(move |b, _, _| at.set(b), |_, _, _, _| {}).absolute().inset_0())
}
