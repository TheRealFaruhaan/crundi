//! The wait line (docs/build/redesign-8-2.md 8.2): what the chat waits for
//! (the store's HeadMeta waiting_on), between the log and the composer, and
//! its Go. Filled by N4; draws nothing yet.

use crate::store::ChatStore;
use gpui::*;

pub struct WaitLine {
    pub store: Entity<ChatStore>,
}

impl WaitLine {
    pub fn new(store: Entity<ChatStore>) -> Self { WaitLine { store } }
}

impl Render for WaitLine {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { Empty }
}

/// Go to what the chat waits for (its card, the plan, the factory, the PC).
pub fn go(store: &Entity<ChatStore>, window: &mut Window, cx: &mut App) {
    let _ = (store, window, cx);
}
