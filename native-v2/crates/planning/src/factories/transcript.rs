//! A person's transcript, laid over what is on show (9.3, 10.2). Forwards to
//! today's over the panel's graph (view.rs); over the tab it is a sheet at the
//! right of the window.

use super::{act as fact, parts::{self, btn, P}, publish, store::{self, with, Part}, view};
use crundi_theme::{IconName, T};
use gpui::*;
use serde_json::{json, Value};

pub(super) use view::{open_in_crundi, release_chats, route_chat, transcript_body as body, ChatView};

/// What a transcript lies over.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Host {
    /// The run in the workbench's panel.
    Panel,
    /// The run in the tab.
    Tab,
}

/// Open a chat's transcript over `host`; `back`: the word that leads back to
/// it ("Tree", "Canvas"). (Today's have a Back and a Close of their own.)
pub(super) fn open_over(host: Host, chat: &str, name: &str, back: &'static str, cx: &mut App) {
    let _ = back;
    match host {
        Host::Panel => view::open_transcript_here(chat, name, cx),
        Host::Tab => with(cx, |f| { f.chat = Some((chat.to_string(), name.to_string())); f.chat_name = name.to_string(); f.chat_open = true; }),
    }
    publish(cx);
}

/// The sheet, placed by the area's `Screen`.
pub(super) fn sheet(cx: &mut App) -> AnyView { SheetView::new(cx).into() }

pub(super) fn on_act(a: &str, _: &str, _: &str, cx: &mut App) -> bool {
    match a {
        "chat-close" => with(cx, |f| { f.chat = None; f.chat_open = false; }),
        "chat-tab" => { if let Some((id, _)) = with(cx, |s2| s2.chat.clone()) { let _ = crundi_shell::session::open_url(&format!("{}/chat/{}", parts::base(cx), parts::enc(&id))); } }
        _ => return a.starts_with("chat-"),
    }
    true
}

/// The driver's "factories-<name>" actions of a transcript.
pub(super) fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    Some(match name {
        // Open on a chat (as a step's "Open their transcript" does, without
        // the workbench's routing of its own chats):
        // factories-transcript <chat> <name> <panel|sheet>.
        "transcript" => { open_over(if a(2) == "panel" { Host::Panel } else { Host::Tab }, &a(0), &a(1), "Canvas", cx); json!({ "ok": true }) }
        // Its header (#cp-head): factories-transcript-head <menu|rename|rename-escape> <text>.
        "transcript-head" => match with(cx, |f| f.chats.first().map(|c| c.head())) {
            Some(h) => json!({ "ok": h.update(cx, |h, cx| h.drive(&a(0), &a(1), window, cx)) }),
            None => json!({ "ok": false, "error": "no transcript" }),
        },
        // Its message box: type, then send (as Enter does).
        "transcript-send" => match with(cx, |f| f.chats.first().map(|c| c.pane.composer.clone())) {
            Some(c) => { c.update(cx, |c, cx| { c.set_text(&a(0), window, cx); c.send(window, cx); }); json!({ "ok": true }) }
            None => json!({ "ok": false, "error": "no transcript" }),
        },
        _ => return None,
    })
}

/// Its part of the area's state: today's is the run's (`viewer`).
pub(super) fn state(_: &mut Value, _: &mut App) {}

// ─── The sheet ───

/// A person's transcript in its sheet: their chat ("" for none), its name and project.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Sheet { open: bool, name: String, chat: String, project: String }
/// The same for the transcript's sheet.
pub(super) fn publish_sheet(cx: &mut App) -> bool {
    let h = store::handles(cx);
    let f = h.place.read(cx);
    let sheet = if f.chat_open {
        let run = h.run.read(cx).v.project();
        Sheet { open: true, name: f.chat_name.clone(), chat: f.chat.as_ref().map(|c| c.0.clone()).unwrap_or_default(), project: if run.is_empty() { f.panel.project.clone() } else { run } }
    } else { Sheet::default() };
    let on = sheet.open;
    Part::set(&h.shown.sheet, sheet, cx);
    on
}
/// The transcript's sheet (layout: the chat's own views are in it).
pub struct SheetView { part: Entity<Part<Sheet>>, fields: Entity<P>, _sub: Subscription }
impl SheetView {
    pub fn new(cx: &mut App) -> Entity<SheetView> {
        let h = store::handles(cx);
        let part = h.shown.sheet;
        cx.new(|cx| SheetView { _sub: cx.observe(&part, |_, _, cx| cx.notify()), part, fields: h.fields })
    }
}
impl Render for SheetView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let x = self.part.read(cx).get();
        let (focus, _) = self.fields.update(cx, |p, cx| p.dialog("fx-chat", cx));
        chat_sheet(&x, focus, window, cx)
    }
}
/// A person's transcript (.fx-chatwrap): a sheet on the right, over the scrim.
fn chat_sheet(x: &Sheet, focus: FocusHandle, window: &mut Window, cx: &mut App) -> AnyElement {
    let vp = window.viewport_size();
    // The chat page in the frame (.fx-chatbox iframe): its header, the conversation, the box.
    let page = super::transcript::body(&x.chat, "chat-close", &x.project, window, cx);
    deferred(anchored().position(point(px(0.), px(0.))).child(
        div().id("fx-chat-scrim").occlude().w(vp.width).h(vp.height).bg(T::scrim()).flex().justify_end()
            .on_mouse_down(MouseButton::Left, |_, _, cx| fact("chat-close", "", "", cx))
            .child(div().id("fx-chat-sheet").track_focus(&focus).flex().flex_col().h_full().w(T::FACTORIES_SHEET_W.min(vp.width)).bg(T::bg()).border_l_1().border_color(T::border())
                // What is under the scrim is out of sight (the toast keeps off the sheet's controls).
                .child(crundi_widgets::find::cover())
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .on_key_down(|e, _, cx| if e.keystroke.key == "escape" { fact("chat-close", "", "", cx) })
                .child(div().flex().flex_none().items_center().gap(T::SP_8).px(T::SP_10).py(T::SP_8).border_b_1().border_color(T::border())
                    .child(div().flex_1().min_w_0().truncate().text_size(T::TEXT_14).font_weight(T::W_BOLD).child(x.name.clone()))
                    .child(btn("chat-tab", "Open in a new tab", None, "ghost", true, false).on_click(|_, _, cx| fact("chat-tab", "", "", cx)))
                    .child(btn("chat-close", "Close", Some(IconName::X), "ghost", true, false).on_click(|_, _, cx| fact("chat-close", "", "", cx))))
                .child(div().flex().flex_col().flex_1().min_h_0().child(page))),
    )).with_priority(1).into_any_element()
}
