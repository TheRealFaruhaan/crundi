//! A run's Detail (9.4): the handoffs, a department's history, the limits,
//! cost and usage, the merge result. The shape and the entry only: it draws
//! nothing and nobody calls it until the run screen's job lands.

#![allow(dead_code)] // The run screen is its caller.

pub(super) mod rounds;
pub(super) mod rows;
pub(super) mod say;

use super::store::RunStore;
use gpui::*;

/// The Detail side of a run's screen (its other side: Live).
pub(super) struct Detail { run: Entity<RunStore> }
impl Detail {
    pub(super) fn new(run: &Entity<RunStore>, cx: &mut App) -> Entity<Detail> { let run = run.clone(); cx.new(|_| Detail { run }) }
}
impl Render for Detail {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div() }
}
