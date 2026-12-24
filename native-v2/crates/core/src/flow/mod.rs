//! The factory's flow, pure (redesign-8-4a.md section 7): no GPUI, tested without a window. Ports of the web's
//! tools/factory-flow/src and src/factory-model.js and of Android's ui/planning, held to the same fixtures.
//!
//! - `tree`: the definition's readers (branch_tree, departments, home_of, shown_*), which `edit` builds on.
//! - `model`, `route`: every box, frame and line of a factory with these departments closed, and the lines' routes.
//! - `words`: the words on a line and their place, and the hold words.
//! - `tidy`: Tidy (layoutFactory with departments).
//! - `edit`: what a change on the canvas does to the factory, its rules, and its undo.
//! - `team`: the people: who is a manager, their branches and Finish, the Team by department, models and Auto-compact.
//! - `live`: what a node, a frame and a line say while a run goes, with the server's view and without.
//! - `replay`: the run after its nth history line, and what was open at that moment.

pub mod edit;
pub mod live;
pub mod model;
pub mod replay;
pub mod route;
pub mod team;
pub mod tidy;
pub mod tree;
pub mod words;
