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
pub mod commit_view;
pub mod graph;
pub mod menus;
pub mod sizes;
pub mod stashes;
pub mod store;

pub use old::*;
