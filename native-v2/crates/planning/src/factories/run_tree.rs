//! A run as its tree of departments and branches, and what waits for the
//! person over it (10.2). The shapes and the entries only: they draw nothing
//! and nobody calls them until the panel's job lands.

#![allow(dead_code)] // The panel (and its foot) is their caller.

use super::store::RunStore;
use gpui::*;

/// "Departments and branches": the rows of the run's `view.tree`.
pub(super) struct RunTree { run: Entity<RunStore> }
impl RunTree {
    pub(super) fn new(run: &Entity<RunStore>, cx: &mut App) -> Entity<RunTree> { let run = run.clone(); cx.new(|_| RunTree { run }) }
}
impl Render for RunTree {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div() }
}

/// "Waiting for you": the run's `view.waiting`.
pub(super) struct WaitingCard { run: Entity<RunStore> }
impl WaitingCard {
    pub(super) fn new(run: &Entity<RunStore>, cx: &mut App) -> Entity<WaitingCard> { let run = run.clone(); cx.new(|_| WaitingCard { run }) }
}
impl Render for WaitingCard {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div() }
}
