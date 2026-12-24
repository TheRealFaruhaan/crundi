//! New chats: what the chat area puts in the slot `chats`.

use super::{kit::*, pages::PageView};
use crundi_widgets as w;
use gpui::*;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { held(cx, |_| Chats { base: Base::new() }) }

/// Not there until the chat area fills its slot.
pub fn when(cx: &App) -> bool { crate::compat::has_settings_part(cx, "chats") && super::frame::owner(cx) }

struct Chats { base: Base }

impl Body for Chats {
    fn base(&self) -> &Base { &self.base }
    fn base_mut(&mut self) -> &mut Base { &mut self.base }
    /// (What fills it reads for itself.)
    fn load(&mut self, cx: &mut Context<Self>) { self.base.read_now(); cx.notify(); }
}

impl Render for Chats {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-chats");
        crate::compat::settings_parts(window, cx, "chats").into_iter().fold(w::view_page("settings-chats-col").form().scroll(&self.base.scroll), |p, x| p.section(x))
    }
}
