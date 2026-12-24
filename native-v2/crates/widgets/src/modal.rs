//! A modal dialog whose body is a part's own view (Operations' resume
//! picker, 2.22), drawn with the one modal look (`overlay_modal`, the web's
//! `.cc-modal-back` + `.cc-modal`; Planning's and Operations' modals unified
//! by the Lead). `modal` opens it; the shell draws it (`render_modal`, over
//! the window); `close_dialog` closes it. A press on the scrim closes it
//! and calls `on_close` (the web's click outside); Esc does not (the web's
//! dialogs ignore it; a body that wants it handles its own keys). The body
//! keeps its own state, focus and keys (it is a view). `modal_pinned` opens
//! a body drawn with `dialog(head, body, foot)`: no card padding, the head
//! and footer pinned, the body alone scrolling.
//!
//! A body with fields says what is changed in it (`modal_asks`): Esc and the
//! scrim then close it too, and with much changed (`Dirty::asks`) "Leave
//! this page?" comes first. Its Cancel and its × call `modal_leave`.
//!
//! One modal layer for each window (win.rs): `modal` opens it over the
//! window it is given; the calls with only `cx` go to the window being
//! updated now.

use crate::Dirty;
use crate::overlay::{overlay_dialog_view, overlay_modal, Modal};
use gpui::*;
use std::rc::Rc;

struct Open {
    width: Pixels,
    body: AnyView,
    on_close: Rc<dyn Fn(&mut Window, &mut App)>,
    focus: FocusHandle,
    scroll: ScrollHandle,
    pinned: bool,
    /// The least room to the window's edges (`modal_pinned_edge`); None: the dialogs' own.
    edge: Option<Pixels>,
    /// What of its fields is changed (`modal_asks`).
    dirty: Option<Rc<dyn Fn(&App) -> Dirty>>,
    /// Its top that share of the window down (`modal_top`); None: in the middle.
    top: Option<f32>,
}

/// The modal layer (v2): one view, over the window, that draws the open
/// modal. Opening or closing a modal notifies this view alone (never a
/// window refresh, ARCHITECTURE.md rule 2).
#[derive(Default)]
pub struct ModalLayer(Option<Open>);

/// The modal layer of the window being drawn or updated now (made the
/// first time; the shell draws it, `win::layers`).
pub fn modal_layer(cx: &mut App) -> Entity<ModalLayer> { layer_in(crate::win::slot_now(cx), cx) }

/// `slot`'s modal layer (made the first time).
pub(crate) fn layer_in(slot: crate::win::Slot, cx: &mut App) -> Entity<ModalLayer> {
    crate::win::get_or(slot, cx, |slot, cx| {
        let e = cx.new(|_| ModalLayer::default());
        // Tab with the keys outside the open modal (nothing took them when it
        // opened, or a press behind let them go): they go to its card first, so
        // the window's root moves them inside it (overlay.rs traps them there).
        let weak = e.downgrade();
        cx.intercept_keystrokes(move |ev, window, cx| {
            // Its own window's keys only.
            if crate::win::slot(window, cx) != slot { return; }
            if ev.keystroke.key != "tab" || ev.keystroke.modifiers.control || ev.keystroke.modifiers.alt || ev.keystroke.modifiers.platform { return; }
            let Some(l) = weak.upgrade() else { return };
            let Some(f) = l.read(cx).0.as_ref().map(|o| o.focus.clone()) else { return };
            // A question over it has the keys (ask.rs), and the lock holds them.
            if crate::overlay::keys_held() || crate::ask::asking(cx) || f.contains_focused(window, cx) { return; }
            f.focus(window, cx);
        }).detach();
        e
    })
}

/// The open modal of the window being updated now.
fn here(cx: &App) -> Option<Entity<ModalLayer>> { crate::win::get(crate::win::slot_now(cx), cx) }

/// Open the modal over the window (replacing one already open).
pub fn modal(window: &mut Window, cx: &mut App, width: Pixels, body: AnyView, on_close: impl Fn(&mut Window, &mut App) + 'static) {
    open(window, cx, width, body, Rc::new(on_close), false);
}

/// Open a modal whose body view draws `w::dialog(head, body, foot)`: the
/// head and footer stay in view, the body scrolls (the web's sched-modal).
pub fn modal_pinned(window: &mut Window, cx: &mut App, width: Pixels, body: AnyView, on_close: impl Fn(&mut Window, &mut App) + 'static) {
    open(window, cx, width, body, Rc::new(on_close), true);
}

/// `modal_pinned` as tall as `edge` from the window's edges leaves (the usage history's 20).
pub fn modal_pinned_edge(window: &mut Window, cx: &mut App, width: Pixels, edge: Pixels, body: AnyView, on_close: impl Fn(&mut Window, &mut App) + 'static) {
    open_in(window, cx, width, body, Rc::new(on_close), true, Some(edge));
}

/// `modal` with its top `top` of the window down whatever it holds, so a
/// dialog whose steps differ in height does not move (the web's resume
/// chooser: 15vh).
pub fn modal_top(window: &mut Window, cx: &mut App, width: Pixels, top: f32, body: AnyView, on_close: impl Fn(&mut Window, &mut App) + 'static) {
    open_in(window, cx, width, body, Rc::new(on_close), false, None);
    layer_in(crate::win::slot(window, cx), cx).update(cx, |l, _| if let Some(o) = l.0.as_mut() { o.top = Some(top); });
}

fn open(window: &Window, cx: &mut App, width: Pixels, body: AnyView, on_close: Rc<dyn Fn(&mut Window, &mut App)>, pinned: bool) { open_in(window, cx, width, body, on_close, pinned, None) }

fn open_in(window: &Window, cx: &mut App, width: Pixels, body: AnyView, on_close: Rc<dyn Fn(&mut Window, &mut App)>, pinned: bool, edge: Option<Pixels>) {
    let open = Open { width, body, on_close, focus: cx.focus_handle(), scroll: ScrollHandle::new(), pinned, edge, dirty: None, top: None };
    layer_in(crate::win::slot(window, cx), cx).update(cx, |l, cx| { l.0 = Some(open); cx.notify(); });
}

/// A view modal is open (in the window being updated now).
pub fn modal_open(cx: &App) -> bool { here(cx).is_some_and(|h| h.read(cx).0.is_some()) }

/// The open modal's body is a form: `f` counts its changed fields when it is
/// about to close. Call it after `modal` or `modal_pinned`.
pub fn modal_asks(cx: &mut App, f: impl Fn(&App) -> Dirty + 'static) { modal_layer(cx).update(cx, |l, _| if let Some(o) = l.0.as_mut() { o.dirty = Some(Rc::new(f)); }) }

/// What Esc, the scrim, Cancel and × of a form do: close it, or ask first
/// when much would be lost.
pub fn modal_leave(window: &mut Window, cx: &mut App) {
    let Some(h) = crate::win::get::<ModalLayer>(crate::win::slot(window, cx), cx) else { return };
    let Some((asks, body, keys)) = h.read(cx).0.as_ref().map(|o| (o.dirty.as_ref().is_some_and(|f| f(cx).asks()), o.body.entity_id(), window.focused(cx))) else { return };
    if !asks { close(window, cx); return; }
    crate::leave(window, cx, None, move |yes, window, cx| {
        // Another one may have taken its place while it was asked.
        if h.read(cx).0.as_ref().is_none_or(|o| o.body.entity_id() != body) { return; }
        if yes { close(window, cx); } else if let (Some(k), false) = (&keys, crate::overlay::keys_held()) { k.focus(window, cx); }
    });
}

/// Close it (Esc, the driver, the body's own answer); `on_close` runs.
pub(crate) fn close(window: &mut Window, cx: &mut App) -> bool {
    let Some(h) = crate::win::get::<ModalLayer>(crate::win::slot(window, cx), cx) else { return false };
    cancel(&h, window, cx)
}

/// Close `h`'s modal, if one is open; `on_close` runs in `window` (its own,
/// or the main one when its window closed: win.rs).
pub(crate) fn cancel(h: &Entity<ModalLayer>, window: &mut Window, cx: &mut App) -> bool {
    let Some(open) = h.update(cx, |l, cx| { let o = l.0.take(); if o.is_some() { cx.notify(); } o }) else { return false };
    (open.on_close)(window, cx);
    true
}

impl Render for ModalLayer {
    fn render(&mut self, window: &mut Window, _cx: &mut Context<Self>) -> impl IntoElement {
        let Some(h) = self.0.as_ref() else { return div().into_any_element() };
        let form = h.dirty.is_some();
        let m = Modal {
            id: "view-modal",
            width: h.width,
            focus: h.focus.clone(),
            scroll: h.scroll.clone(),
            // A press on the scrim closes it (deferred: not while the
            // layer is being dispatched to); Esc only a form (`modal_asks`).
            on_close: Rc::new(|window, cx| window.defer(cx, modal_leave)),
            on_key: Rc::new(move |e: &KeyDownEvent, window, cx| if form && e.keystroke.key == "escape" && !e.keystroke.modifiers.modified() { cx.stop_propagation(); window.defer(cx, modal_leave) }),
        };
        if h.pinned {
            let body = div().flex().flex_col().w_full().min_h_0().max_h_full().child(h.body.clone());
            return overlay_dialog_view(m, window, body.into_any_element(), h.edge).into_any_element();
        }
        if let Some(top) = h.top { return crate::overlay::overlay_modal_at(m, window, vec![h.body.clone().into_any_element()], top).into_any_element(); }
        overlay_modal(m, window, vec![h.body.clone().into_any_element()]).into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use std::cell::{Cell, RefCell};

    struct Win;
    impl Render for Win { fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement { div().size_full().child(modal_layer(cx)).child(crate::ask_layer(cx)) } }
    struct Body(FocusHandle);
    impl Render for Body { fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size(px(100.)).track_focus(&self.0) } }

    #[gpui::test]
    fn a_form_in_it_asks_when_much_would_be_lost(cx: &mut TestAppContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crate::init(cx); });
        let (_, cx) = cx.add_window_view(|_, _| Win);
        let (closed, changed) = (Rc::new(RefCell::new(0)), Rc::new(Cell::new(0)));
        let open = |form: bool, cx: &mut VisualTestContext| {
            let (c, n) = (closed.clone(), changed.clone());
            cx.update(|window, cx| {
                let body = cx.new(|cx| Body(cx.focus_handle()));
                body.read(cx).0.clone().focus(window, cx);
                modal(window, cx, px(300.), body.into(), move |_, _| *c.borrow_mut() += 1);
                if form { modal_asks(cx, move |_| Dirty { changed: n.get(), of: 4 }); }
            });
            cx.run_until_parked();
        };
        let press = |k: &str, cx: &mut VisualTestContext| { cx.simulate_keystrokes(k); cx.run_until_parked(); cx.update(|_, cx| (modal_open(cx), crate::ask_props(cx)["title"].as_str().is_some())) };
        // One that is no form ignores Esc, as before.
        open(false, cx);
        assert_eq!(press("escape", cx), (true, false));
        cx.update(|window, cx| { close(window, cx); });
        // Little changed: it goes. Much: it asks; Esc there is Stay, and the keys are back in it.
        open(true, cx);
        changed.set(2);
        assert_eq!(press("escape", cx), (false, false));
        open(true, cx);
        changed.set(3);
        assert_eq!(press("escape", cx), (true, true));
        assert_eq!(press("escape", cx), (true, false));
        assert_eq!(press("escape", cx), (true, true));
        cx.update(|window, cx| { crate::ask_answer(true, None, window, cx); });
        cx.run_until_parked();
        assert!(!cx.update(|_, cx| modal_open(cx)));
        assert_eq!(*closed.borrow(), 3);
    }
}
