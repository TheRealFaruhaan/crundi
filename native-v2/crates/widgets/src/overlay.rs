//! A modal dialog over the whole window, drawn from inside any view (the
//! web's dialogs: `#sched-modal` + `.sched-modal-card`, `.input-modal`,
//! `#add-project-modal`…): a scrim that takes the pointer (nothing under it
//! hovers) and closes the dialog when pressed (the web's `e.target ===
//! modal` click); the card centred, `width` wide, never closer than sp-16
//! to the window's edges and at most 90% of the window tall (the web's
//! `max-height: 90vh`). Tab and Shift+Tab go round inside the card. Esc does not close it (the web's dialogs ignore
//! it); a dialog that does (Add project, a help sheet) says so in its own
//! `on_key`.
//!
//! Two ways to fill it:
//! - `overlay_modal(m, window, children)`: the children in the padded card,
//!   scrolling as a whole when they are taller than the card;
//! - `overlay_dialog(m, window, head, body, foot)` (and `dialog(…)` for a
//!   view's own body in `modal_pinned`): the web's `.sm-head` / `.sm-bodyscroll`
//!   / `.sm-foot`: the head and the footer stay pinned, only the body scrolls.

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::FocusTrapElement as _;
use std::rc::Rc;

thread_local! { static HELD: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }

/// While the PC lock or the kid screen is on, a dialog's keys do nothing and an
/// ask takes no focus (F228; the web drops every key outside the lock).
pub fn hold_keys(on: bool) { HELD.with(|h| h.set(on)); }
pub fn keys_held() -> bool { HELD.with(|h| h.get()) }

pub struct Modal {
    pub id: &'static str,
    pub width: Pixels,
    pub focus: FocusHandle,
    pub scroll: ScrollHandle,
    pub on_close: Rc<dyn Fn(&mut Window, &mut App)>,
    pub on_key: Rc<dyn Fn(&KeyDownEvent, &mut Window, &mut App)>,
}

/// The card's tallest: 90% of the window, never closer than sp-16 to its edges.
fn max_h(window: &Window) -> Pixels {
    let vp = window.viewport_size();
    (vp.height * 0.9).min(vp.height - T::SP_16 * 2.).max(px(0.))
}

fn frame(m: Modal, window: &Window, padded: bool, inner: AnyElement) -> impl IntoElement { frame_in(m, window, padded, inner, None, None) }

/// `edge`: the least room to the window's edges, the card as tall as that leaves (the usage history's
/// `calc(100vh - 40px)`); None: the dialogs' 90%, sp-16 from the edges.
/// `top`: its top that share of the window down, whatever it holds, and at
/// most 70% tall (the web's resume chooser: `top: 15vh; max-height: 70vh`);
/// None: in the middle.
fn frame_in(m: Modal, window: &Window, padded: bool, inner: AnyElement, edge: Option<Pixels>, top: Option<f32>) -> impl IntoElement {
    let vp = window.viewport_size();
    let w = m.width.min(vp.width - edge.unwrap_or(T::SP_16) * 2.);
    let tall = match (edge, top) { (Some(e), _) => (vp.height - e * 2.).max(px(0.)), (None, Some(_)) => vp.height * 0.7, (None, None) => max_h(window) };
    let (close, key) = (m.on_close.clone(), m.on_key.clone());
    let card = div().id((m.id, 1usize)).track_focus(&m.focus).on_key_down(move |e, window, cx| if !keys_held() { key(e, window, cx) })
        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
        // DS › Dialog: `bg2`, a `line_2` edge, radius 12, the float shadow;
        // padded 12 above, 8 at the sides, 16 below (the title and body take
        // 12 more inside).
        .w(w).max_h(tall).flex().flex_col().overflow_hidden().bg(T::bg2()).border_1().border_color(T::line_2()).rounded(T::R_PANEL)
        .shadow(T::shadow_float());
    let card = if padded { card.pt(T::S_3).px(T::S_2).pb(T::S_4) } else { card };
    deferred(anchored().position(point(px(0.), px(0.))).child(
        div().id((m.id, 0usize)).occlude().w(vp.width).h(vp.height).bg(T::scrim()).flex()
            .map(|d| match top { Some(f) => d.flex_col().items_center().justify_start().pt(vp.height * f), None => d.items_center().justify_center() })
            .on_mouse_down(MouseButton::Left, move |_, window, cx| close(window, cx))
            // What is under the scrim is out of sight (the toast's place).
            // Tab and Shift+Tab stay in the card and reach each field and
            // button (the window's root moves the keys; the trap holds them).
            .child(card.child(inner).child(crate::find::cover()).focus_trap((m.id, 4usize), &m.focus)),
    )).with_priority(1)
}

/// The children in the padded card, scrolling as a whole.
pub fn overlay_modal(m: Modal, window: &Window, children: Vec<AnyElement>) -> impl IntoElement {
    let inner = div().id((m.id, 2usize)).flex().flex_col().w_full().min_h_0().overflow_y_scroll().track_scroll(&m.scroll).children(children).into_any_element();
    frame(m, window, true, inner)
}

/// `overlay_modal` with its top `top` of the window down (`modal_top`).
pub(crate) fn overlay_modal_at(m: Modal, window: &Window, children: Vec<AnyElement>, top: f32) -> impl IntoElement {
    let inner = div().id((m.id, 2usize)).flex().flex_col().w_full().min_h_0().overflow_y_scroll().track_scroll(&m.scroll).children(children).into_any_element();
    frame_in(m, window, true, inner, None, Some(top))
}

/// The web's pinned dialog: `head` (`modal_head`) on top, `body` scrolling
/// (`m.scroll`), `foot` (`modal_foot`) at the bottom, always in view.
pub fn overlay_dialog(m: Modal, window: &Window, head: impl IntoElement, body: impl IntoElement, foot: Option<AnyElement>) -> impl IntoElement {
    let inner = dialog_parts((m.id, 3usize), Some(&m.scroll), head, body, foot).into_any_element();
    frame(m, window, false, inner)
}

/// The pinned layer's card around a view that draws `dialog(…)` itself.
pub(crate) fn overlay_dialog_view(m: Modal, window: &Window, inner: AnyElement, edge: Option<Pixels>) -> impl IntoElement {
    frame_in(m, window, false, inner, edge, None)
}

/// A view's own body for `modal_pinned` (the view draws its head, body and
/// footer; the body alone scrolls).
pub fn dialog(id: impl Into<ElementId>, head: impl IntoElement, body: impl IntoElement, foot: Option<AnyElement>) -> Div {
    dialog_parts(id, None, head, body, foot)
}

fn dialog_parts(id: impl Into<ElementId>, scroll: Option<&ScrollHandle>, head: impl IntoElement, body: impl IntoElement, foot: Option<AnyElement>) -> Div {
    let mut mid = div().id(id).flex_1().min_h_0().flex().flex_col().overflow_y_scroll();
    if let Some(s) = scroll { mid = mid.track_scroll(s); }
    let mut d = div().flex().flex_col().w_full().min_h_0().max_h_full()
        .child(div().flex_none().child(head))
        .child(mid.child(body));
    if let Some(f) = foot { d = d.child(div().flex_none().child(f)); }
    d
}

/// A dialog's footer (the web's `.sm-foot`): its buttons on the right, a
/// hairline above.
pub fn modal_foot() -> Div {
    // DS › Dialog's foot: right-aligned, 8 apart.
    div().flex().flex_none().flex_wrap().justify_end().items_center().gap(T::S_2).px(T::S_4).pt(T::S_3).pb(T::S_4)
}

/// A dialog's head (the web's `.sm-head`: the title as written, its ×).
pub fn modal_head(id: &'static str, title: impl Into<SharedString>, close_focused: bool, on_close: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Div {
    // DS › Dialog's title (14/500) and its close, a 24 row icon button.
    div().flex().flex_none().items_center().justify_between().gap(T::S_2).pt(T::S_4).pb(T::S_1).px(T::S_4)
        .child(div().flex_1().min_w_0().text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(title.into()))
        .child(div().id(id).relative().flex().flex_none().items_center().justify_center().size(T::ICON_BTN_ROW).rounded(T::R_CTL).cursor_pointer().text_color(T::t3())
            .when(close_focused, |d| d.child(crate::looks::ring_box(T::R_CTL)))
            .hover(|d| d.bg(T::bg3()).text_color(T::t1())).child(crate::control::icon_of(crundi_theme::IconName::X, T::IC_ROW)).on_click(on_close))
}
