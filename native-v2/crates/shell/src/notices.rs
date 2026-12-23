//! The notices over the window (docs/build/redesign-8.md section 10: too old
//! for the server, a new app version): one layer the Shell places over the
//! signed-in tree. Empty until P1b fills it: it draws nothing and takes no
//! pointer.

use gpui::*;

pub struct Notices;

impl Render for Notices {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div() }
}

struct NoticesHandle(Entity<Notices>);
impl Global for NoticesHandle {}

/// The notices' layer (made the first time).
pub fn layer(cx: &mut App) -> AnyView {
    if let Some(h) = cx.try_global::<NoticesHandle>() { return h.0.clone().into(); }
    let e = cx.new(|_| Notices);
    cx.set_global(NoticesHandle(e.clone()));
    e.into()
}
