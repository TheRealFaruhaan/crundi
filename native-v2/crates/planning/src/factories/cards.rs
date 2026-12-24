//! The factory's cards (10.3): what a run waits on the person for, in its
//! Director's chat's band. The shape and the entry only: it draws nothing and
//! nobody calls it until its job lands.

#![allow(dead_code)] // The panel's job (cards first) and the run screen's are its callers.

use super::store::RunStore;
use gpui::*;

/// One card of a run, by its key (core's `flow::live::card_of`: an ask's
/// token, else the waiting item's id).
#[derive(Clone, PartialEq, Eq, Debug)]
pub(crate) struct Card(pub String);

/// A run's cards.
pub(super) struct Cards { run: Entity<RunStore> }
impl Cards {
    pub(super) fn new(run: &Entity<RunStore>, cx: &mut App) -> Entity<Cards> { let run = run.clone(); cx.new(|_| Cards { run }) }
}
impl Render for Cards {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div() }
}
