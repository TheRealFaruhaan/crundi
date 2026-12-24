//! The annotation bar (VD renderAnn): the tools, the marks' count, the chat to
//! send to, Send as text or as a picture, remove the marks, Done.

use crate::{drawer, ui::{measure, pick, Measured}};
use crundi_core::driver::rendered;
use crundi_theme::{IconName, T};
use crundi_webview::engine as browser;
use crundi_widgets as w;
use gpui::*;

#[derive(Clone, PartialEq, Default)]
pub(crate) struct AnnCopy { pub(crate) tool: String, pub(crate) count: String, pub(crate) css_ok: bool, pub(crate) css_tip: String, pub(crate) shot_ok: bool, pub(crate) shot_tip: String, pub(crate) chats: Vec<String>, pub(crate) chat_on: Option<usize> }

pub(crate) struct AnnBar { pub(crate) c: AnnCopy, pub(crate) height: Pixels }

impl Measured for AnnBar { fn height(&self) -> Pixels { self.height } fn set_height(&mut self, h: Pixels) { self.height = h; } }

impl Render for AnnBar {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("drawer-ann");
        let c = &self.c;
        let tool = c.tool.clone();
        let t = |id: &'static str, icon: IconName, tip: &'static str| w::icon_toggle(id, icon, tip, tool == id).on_click(move |_, _, _| drawer::set_tool(id));
        w::layer(div().relative().w_full().child(w::toolbar()
            .child(t("pick", IconName::Layers, "Select an element and annotate it (its CSS selector goes with the note)"))
            .child(t("pin", IconName::Pin, "Draw: a pin with a note"))
            .child(t("box", IconName::Square, "Draw: a box"))
            .child(t("pen", IconName::Pencil, "Draw: freehand"))
            .child(div().flex_1().min_w_0().truncate().text_size(T::TEXT_12).text_color(T::text_secondary()).child(c.count.clone()))
            // The chat to send to: a select showing the chat's title (.brd-chat,
            // max 110px), "No chat open in this project" when there is none.
            .child(w::tip(div().id("chat-sel").flex_none().max_w(px(110.)).overflow_hidden().child(w::select("chat", c.chats.iter().map(|t| SharedString::from(t.clone())).collect(), c.chat_on, "No chat open in this project", c.chats.is_empty(),
                |i, _, _| { let id = drawer::with(|d| d.chats.get(i).map(|x| x.0.clone())); if let Some(id) = id { pick("chat", &id); } })), "Chat to send to"))
            .child(div().text_size(T::TEXT_12).text_color(T::text_muted()).child("Send"))
            .child(w::disabled(w::icon_button("send-css", IconName::FileText, c.css_tip.clone()), !c.css_ok).on_click(|_, _, _| drawer::send(false)))
            .child(w::disabled(w::icon_button("send-shot", IconName::Image, c.shot_tip.clone()), !c.shot_ok).on_click(|_, _, _| drawer::send(true)))
            .child(w::icon_button("clear-marks", IconName::Trash, "Remove your marks").on_click(|_, _, _| if let Some(i) = drawer::active_tab().and_then(|t| t.panel) { browser::clear_marks(i); }))
            .child(w::icon_button("done", IconName::Check, "Done annotating").on_click(|_, _, _| drawer::annotate(false))))
            .child(measure(cx.entity())))
    }
}
