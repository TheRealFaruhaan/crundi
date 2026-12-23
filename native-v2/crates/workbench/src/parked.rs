//! A parked pane (docs/build/redesign-8-2.md 10): what is behind it, its
//! card (core::parked), Peek, Resume, and the swap to the live pane. In
//! workbench so chats and terminals both use it. Filled by P2e.

use gpui::*;

pub struct ParkedPane {
    pub key: String,
    /// What was there before it was parked (drawn behind at 45%).
    pub behind: Option<AnyView>,
}

impl ParkedPane {
    pub fn new(key: &str, behind: Option<AnyView>) -> Self { ParkedPane { key: key.to_string(), behind } }
}

impl Render for ParkedPane {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { Empty }
}

/// Resume parked pane `id`: mode "resume", "compact" or "new".
pub fn resume(id: &str, mode: &str, cx: &mut App) {
    let _ = (id, mode, cx);
}
