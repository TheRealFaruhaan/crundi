//! Widgets in a chat (the web's widgetToolExtra and the dock, crundi-widgets.js
//! inlineNode and dockSync): the card under a widget_open call whose slot is
//! inline, and the widgets docked to the chat, above it or, in a body 900 or
//! wider, beside it. Both are Operations' (panels::inline_card, panels::dock);
//! this crate does not depend on it, so desktop registers them here
//! (`on_widgets`) and tells us when its widgets change (`changed`).
//!
//! Nothing here draws on its own: the log and the dock draw again only when
//! the widgets' store notifies (`changed`), and the dock's height is told to
//! the pane only when it changes.

use gpui::*;
use crundi_theme::T;
use serde_json::Value;
use std::rc::Rc;

/// What Operations gives a chat.
#[derive(Clone)]
pub struct Hooks {
    /// A call that draws a card under it (`panels::is_inline_card`: a
    /// widget_open with slot "inline" and an id).
    pub is_inline: Rc<dyn Fn(&str, &Value) -> bool>,
    /// The card: the chat's project, the widget's id, the chat.
    pub inline: Rc<dyn Fn(&str, &str, &str, &mut Window, &mut App) -> AnyElement>,
    /// The chat's dock for a body of this size; None when none is docked.
    pub dock: Rc<dyn Fn(&str, Size<Pixels>, &mut Window, &mut App) -> Option<AnyElement>>,
    /// Beside the messages in a body this wide (`dock_beside`), and then its
    /// width (`dock_side_width`).
    pub beside: Rc<dyn Fn(Pixels) -> bool>,
    pub side_width: Rc<dyn Fn(Pixels) -> Pixels>,
}

struct H(Hooks);
impl Global for H {}

/// Desktop, at start.
pub fn on_widgets(cx: &mut App, hooks: Hooks) { cx.set_global(H(hooks)); }

pub(crate) fn hooks(cx: &App) -> Option<Hooks> { cx.try_global::<H>().map(|h| h.0.clone()) }

/// Notified when the widgets' store changes (`changed`).
pub struct Tick;
struct TickH(Entity<Tick>);
impl Global for TickH {}

pub(crate) fn tick(cx: &mut App) -> Entity<Tick> {
    if let Some(t) = cx.try_global::<TickH>() { return t.0.clone(); }
    let e = cx.new(|_| Tick);
    cx.set_global(TickH(e.clone()));
    e
}

/// Desktop, from the widgets' store: a widget opened, moved, changed or closed.
pub fn changed(cx: &mut App) { tick(cx).update(cx, |_, cx| cx.notify()); }

/// The card under a done call (none for a failed one, as the web's).
pub(crate) fn under(chat: &str, project: &str, raw: &Value, window: &mut Window, cx: &mut App) -> Option<AnyElement> {
    let h = hooks(cx)?;
    let s = |k: &str| raw.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    if s("status") != "done" || raw.get("isError").and_then(|x| x.as_bool()).unwrap_or(false) { return None; }
    let input = raw.get("input").cloned().unwrap_or(Value::Null);
    if !(h.is_inline)(&s("name"), &input) { return None; }
    let id = input.get("id").and_then(|x| x.as_str()).unwrap_or("").to_lowercase();
    if id.is_empty() || project.is_empty() { return None; }
    // Its margins as the web's (.wf-card--inline: s-2 above, s-05 below).
    let card = (h.inline)(project, &id, chat, window, cx);
    Some(div().w_full().mt(T::S_2).mb(T::S_05).child(card).into_any_element())
}

/// A chat's dock: its own view, placed cached by the pane's body (above or
/// beside the chat), told the body's size by it. It draws again when the
/// widgets change or the body's size does.
pub struct DockView {
    chat: String,
    /// The pane body's size (measured by the body).
    pub(crate) area: Size<Pixels>,
    /// Shown, and its height as it measured itself (above the chat).
    pub(crate) shown: bool,
    pub(crate) h: Pixels,
    _sub: Subscription,
}

impl DockView {
    pub fn new(chat: String, cx: &mut Context<Self>) -> Self {
        let t = tick(cx);
        let sub = cx.observe(&t, |_, _, cx| cx.notify());
        DockView { chat, area: Size::default(), shown: false, h: px(0.), _sub: sub }
    }

    /// Beside the chat (in a body 900 or wider), and then its width.
    pub(crate) fn beside(&self, cx: &App) -> Option<Pixels> {
        let h = hooks(cx)?;
        ((h.beside)(self.area.width)).then(|| (h.side_width)(self.area.width))
    }
}

impl Render for DockView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("dock");
        let el = if self.area.width > px(0.) { hooks(cx).and_then(|h| (h.dock)(&self.chat, self.area, window, cx)) } else { None };
        let shown = el.is_some();
        if shown != self.shown {
            // The pane lays the chat out again (its body reads `shown`).
            self.shown = shown;
            if !shown { self.h = px(0.); }
            cx.defer_in(window, |_, _, cx| cx.notify());
        }
        let Some(el) = el else { return div().into_any_element() };
        // Beside: the column's full height, as wide as panels::dock made it.
        if self.beside(cx).is_some() { return div().flex().size_full().child(el).into_any_element(); }
        // Above: laid out at its own height (at most 44% of the body, then it
        // scrolls), measured, and that height told to the pane when it changes.
        let me = cx.entity().downgrade();
        let was = self.h;
        let measure = canvas(move |b, window, cx| if (b.size.height - was).abs() > px(0.5) {
            let me = me.clone();
            window.defer(cx, move |_, cx| { let _ = me.update(cx, |d, cx| { d.h = b.size.height; cx.notify(); }); });
        }, |_, _, _, _| {}).absolute().size_full();
        div().relative().w_full().h(self.h)
            .child(div().absolute().top_0().left_0().w_full().flex().flex_col().child(el).child(measure))
            .into_any_element()
    }
}
