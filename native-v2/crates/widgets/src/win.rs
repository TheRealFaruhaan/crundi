//! Layers by window (docs/build/redesign-8-windows.md 3.2): each window has
//! its own set of what is drawn over it — the modal (modal.rs), questions,
//! forms and the menu (ask.rs), the toast (toast.rs) — kept here by the
//! window's slot, and drawn by `layers(window, cx)` in today's order
//! (dialogs, then the ask layer: toast, menu, questions; the tooltip is
//! GPUI's own, per window already).
//!
//! Which set a call goes to: one that has the window, that window's; one
//! with only `cx`, the window being updated now (an event's, a frame's, a
//! task's that runs in a window: GPUI patch (j)'s `crundi_window_now`), so a
//! menu opened by a press goes to the window of the press; outside any
//! window, the main one's (an answer from the server). The main window's set
//! is `Slot::Main` and outlives the window (on Wayland × closes it and Open
//! makes another: the next one draws the same set). Until the shell names the
//! main window (`set_main_window`), every window counts as the main one, as
//! with one window before.
//!
//! A window that closes drops its set; a dialog or a question in it is
//! answered as Cancel, in the main window. The find marks (find.rs) and the
//! tooltip's pointer state (tip.rs) hold their window; the edge scroll of a
//! drag (ref_drag.rs) is keyed by its view, which one window draws.

use gpui::*;
use std::collections::HashMap;

/// Whose set: the main window's, or another window's own.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Slot { Main, Win(WindowId) }

struct MainWin(WindowId);
impl Global for MainWin {}

/// The shell names its main window (each time it opens one).
pub fn set_main_window(id: WindowId, cx: &mut App) { cx.set_global(MainWin(id)); }

/// The main window's id, once the shell has named it.
pub fn main_window_id(cx: &App) -> Option<WindowId> { cx.try_global::<MainWin>().map(|m| m.0) }

/// The set window `id` draws.
pub fn slot_of(id: WindowId, cx: &App) -> Slot {
    match main_window_id(cx) { Some(m) if m != id => Slot::Win(id), _ => Slot::Main }
}

/// The set `window` draws.
pub fn slot(window: &Window, cx: &App) -> Slot { slot_of(window.window_handle().window_id(), cx) }

/// The set of the window being updated now; outside any, the main one's.
pub fn slot_now(cx: &App) -> Slot { cx.crundi_window_now().map_or(Slot::Main, |id| slot_of(id, cx)) }

/// The window that draws `slot` now (the main one: the named one, or with
/// none named the only one there is).
pub fn window_of(slot: Slot, cx: &App) -> Option<AnyWindowHandle> {
    let id = match slot { Slot::Win(id) => id, Slot::Main => match main_window_id(cx) { Some(id) => id, None => return cx.windows().into_iter().next() } };
    cx.windows().into_iter().find(|w| w.window_id() == id)
}

/// One kind of layer, by slot.
struct Sets<T: 'static>(HashMap<Slot, Entity<T>>);
impl<T: 'static> Global for Sets<T> {}

/// `slot`'s layer of kind `T`, if made.
pub(crate) fn get<T: 'static>(slot: Slot, cx: &App) -> Option<Entity<T>> {
    cx.try_global::<Sets<T>>().and_then(|s| s.0.get(&slot).cloned())
}

/// `slot`'s layer of kind `T`, made by `make` the first time.
pub(crate) fn get_or<T: 'static>(slot: Slot, cx: &mut App, make: impl FnOnce(Slot, &mut App) -> Entity<T>) -> Entity<T> {
    if let Some(e) = get::<T>(slot, cx) { return e; }
    let e = make(slot, cx);
    if !cx.has_global::<Sets<T>>() { cx.set_global(Sets::<T>(HashMap::new())); }
    cx.global_mut::<Sets<T>>().0.insert(slot, e.clone());
    e
}

/// `slot`'s layer of kind `T`, taken out (its window closed).
pub(crate) fn take<T: 'static>(slot: Slot, cx: &mut App) -> Option<Entity<T>> {
    if !cx.has_global::<Sets<T>>() { return None; }
    cx.global_mut::<Sets<T>>().0.remove(&slot)
}

/// Which slots have a layer of kind `T` (tests and the driver).
pub fn slots<T: 'static>(cx: &App) -> Vec<Slot> {
    cx.try_global::<Sets<T>>().map(|s| s.0.keys().copied().collect()).unwrap_or_default()
}

/// What a window draws over everything: its dialogs, then its toast, menu
/// and questions. `Shell` calls it, and so will a panel window.
pub fn layers(window: &Window, cx: &mut App) -> Div {
    let s = slot(window, cx);
    div().child(crate::modal::layer_in(s, cx)).child(crate::ask::layer_in(s, cx))
}

/// Window `id` closed: its set goes; a dialog or a question in it hears
/// Cancel, in the main window. (Registered by `crate::init`.)
pub(crate) fn closed(id: WindowId, cx: &mut App) {
    let s = slot_of(id, cx);
    if s == Slot::Main { return; }
    let modal = take::<crate::ModalLayer>(s, cx);
    let ask = take::<crate::ask::AskLayer>(s, cx);
    take::<crate::ToastLayer>(s, cx);
    let Some(main) = window_of(Slot::Main, cx) else { return };
    cx.defer(move |cx| {
        let _ = main.update(cx, |_, window, cx| {
            if let Some(m) = modal { crate::modal::cancel(&m, window, cx); }
            if let Some(a) = ask { crate::ask::cancel(&a, window, cx); }
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use std::{cell::RefCell, rc::Rc};

    /// A window that draws its layers, as `Shell` does.
    struct Win;
    impl Render for Win {
        fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement { div().size_full().child(layers(window, cx)) }
    }
    struct Body;
    impl Render for Body { fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size(px(100.)) } }

    fn open(cx: &mut TestAppContext) -> (WindowHandle<Win>, WindowHandle<Win>) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crate::init(cx); });
        let w1 = cx.add_window(|_, _| Win);
        let w2 = cx.add_window(|_, _| Win);
        cx.update(|cx| set_main_window(w1.window_id(), cx));
        cx.run_until_parked();
        (w1, w2)
    }

    #[gpui::test]
    fn a_menu_a_dialog_and_a_toast_in_window_2_leave_window_1_alone(cx: &mut TestAppContext) {
        let (w1, w2) = open(cx);
        let id2 = w2.window_id();
        // Opened in window 2's handlers (cx only, as the callers do).
        w2.update(cx, |_, window, cx| {
            crate::open_menu(cx, crate::Placement::At(point(px(20.), px(20.))), vec![crate::MenuRow::item("a", "A")], crate::MenuOpts::default(), |_, _, _| {});
            let body = cx.new(|_| Body);
            crate::modal(window, cx, px(300.), body.into(), |_, _| {});
            crate::ask(window, cx, crate::Ask { title: "Sure?".into(), ..Default::default() }, |_, _, _| {});
            crate::toast::show(cx, "Saved".into(), crate::Toast::Success);
        }).unwrap();
        cx.run_until_parked();
        let in1 = w1.update(cx, |_, _, cx| (crate::menu_props(cx).is_null(), crate::modal_open(cx), crate::ask_props(cx).is_null(), crate::toast::showing(cx))).unwrap();
        assert_eq!(in1, (true, false, true, false), "window 1's set is empty");
        let in2 = w2.update(cx, |_, _, cx| (crate::menu_props(cx).is_null(), crate::modal_open(cx), crate::ask_props(cx).is_null(), crate::toast::showing(cx))).unwrap();
        assert_eq!(in2, (false, true, false, true), "window 2 has its menu, dialog, question and toast");
        cx.update(|cx| {
            assert!(slots::<crate::ask::AskLayer>(cx).contains(&Slot::Win(id2)));
            // Outside any window: the main one's.
            assert_eq!(slot_now(cx), Slot::Main);
        });
        // The main window's own, by cx alone outside any window: there.
        cx.update(|cx| crate::toast::show(cx, "Hello".into(), crate::Toast::Info));
        assert!(w1.update(cx, |_, _, cx| crate::toast::showing(cx)).unwrap());
    }

    #[gpui::test]
    fn closing_window_2_answers_its_dialog(cx: &mut TestAppContext) {
        let (w1, w2) = open(cx);
        let id2 = w2.window_id();
        let heard: Rc<RefCell<Vec<&'static str>>> = Rc::default();
        let (h1, h2) = (heard.clone(), heard.clone());
        w2.update(cx, |_, window, cx| {
            let body = cx.new(|_| Body);
            crate::modal(window, cx, px(300.), body.into(), move |_, _| h1.borrow_mut().push("modal closed"));
            crate::ask(window, cx, crate::Ask { title: "Sure?".into(), ..Default::default() }, move |r, _, _| h2.borrow_mut().push(if r.is_none() { "cancel" } else { "ok" }));
        }).unwrap();
        cx.run_until_parked();
        w2.update(cx, |_, window, _| window.remove_window()).unwrap();
        cx.run_until_parked();
        let mut got = heard.borrow().clone();
        got.sort();
        assert_eq!(got, vec!["cancel", "modal closed"], "its dialog and question answered as Cancel");
        cx.update(|cx| {
            assert!(!slots::<crate::ask::AskLayer>(cx).contains(&Slot::Win(id2)), "its set is gone");
            assert!(!slots::<crate::ModalLayer>(cx).contains(&Slot::Win(id2)));
        });
        // Window 1 never had them.
        assert_eq!(w1.update(cx, |_, _, cx| (crate::modal_open(cx), crate::ask_props(cx).is_null())).unwrap(), (false, true));
    }
}
