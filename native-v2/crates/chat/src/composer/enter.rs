//! The Enter switch (the web's .cc-toggle, `crundi_chat_enter`): which key
//! sends, in every chat. One setting, saved in the client's settings
//! (`Saved.chat_enter`: "newline" for Ctrl+Enter), held by one entity every
//! composer observes, so a click in one pane switches them all at once (the
//! intent of the web's "Shared by every chat cell"; the web applies it to a
//! pane when the pane is built).

use crundi_core::store;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

/// false: Enter sends (Shift+Enter a newline); true: Ctrl/Cmd+Enter sends
/// (Enter a newline).
pub struct EnterMode { pub ctrl: bool }

struct Handle(Entity<EnterMode>);
impl Global for Handle {}

/// The setting's entity (made, from the saved settings, the first time).
pub fn mode(cx: &mut App) -> Entity<EnterMode> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let ctrl = store::load().chat_enter == "newline";
    let e = cx.new(|_| EnterMode { ctrl });
    cx.set_global(Handle(e.clone()));
    e
}

/// Switch it: saved, and every composer follows (they observe it).
pub fn set(cx: &mut App, ctrl: bool) {
    let e = mode(cx);
    e.update(cx, |m, cx| if m.ctrl != ctrl { m.ctrl = ctrl; cx.notify(); });
    store::update(|s| s.chat_enter = if ctrl { "newline".into() } else { String::new() });
}

/// The field's placeholder (paintSend): "Message Claude", while it works
/// "Queue a message, it goes in after this step"; a factory's Director has
/// its own words; ended, "Session ended".
pub fn placeholder(busy: bool, director: bool, exited: bool) -> &'static str {
    if exited { "Session ended" }
    else if director { if busy { "Message the Director. It reads it after this step" } else { "Message the Director" } }
    else if busy { "Queue a message, it goes in after this step" }
    else { "Message Claude" }
}

/// The send-key hint (DS › Keys toggle, `.ds-keys-tg`): "Enter sends" or
/// "Ctrl Enter sends", 28 high, `t3` (hover `bg3`, `t2`); a click swaps the
/// key and puts the focus back in the field (`refocus`). `hover`: the
/// composer's (it observes it; the driver's state shows it).
pub fn switch(ctrl: bool, refocus: impl Fn(&mut Window, &mut App) + 'static, hover: Entity<bool>, cx: &App) -> AnyElement {
    let tip = if ctrl { "Enter makes a newline, Ctrl+Enter sends. Click to swap" } else { "Enter sends, Shift+Enter makes a newline. Click to swap" };
    let hot = *hover.read(cx);
    let h2 = hover.clone();
    w::tip(div().id("enter-switch").flex().flex_none().items_center().gap(px(6.)).h(T::H_SM).px(T::S_2).rounded(T::R_CTL).cursor_pointer()
        .text_size(T::TX_META).whitespace_nowrap().text_color(if hot { T::t2() } else { T::t3() }).when(hot, |d| d.bg(T::bg3()))
        .on_hover(move |over, _, cx| h2.update(cx, |h, cx| if *h != *over { *h = *over; cx.notify(); }))
        .child(div().flex().items_center().when(ctrl, |d| d.child(w::kbd("Ctrl").mr(px(-2.)))).child(w::kbd("Enter")))
        .child("sends")
        .on_click(move |_, window, cx| { set(cx, !ctrl); refocus(window, cx); }), tip)
        .into_any_element()
}
