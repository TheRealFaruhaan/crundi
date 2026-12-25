//! Two panes side by side with a handle between them (`.shl-colsplit`): the
//! left has its width, the right the rest (`held(SplitSide::Right)`: the
//! other way round, a commit's detail beside its graph). The handle is 6 wide on `bg0`,
//! a 2 px accent line in it under the pointer, while it is dragged and when
//! the keys are on it; the arrows move it by 16, Home and End to its ends, a
//! double click (or Enter) puts it back. Everything is measured against the
//! pane's own width, never the window's.

use crate::sizes::*;
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

/// An arrow's step.
pub const SPLIT_STEP: Pixels = px(16.);

/// The left pane's width for a pane `total` wide: at least `min` each side
/// and the handle between them. Too narrow for both: half and half.
pub fn split_at(want: Pixels, total: Pixels, min: Pixels) -> Pixels {
    let most = total - SPLIT_HANDLE - min;
    if most < min { return ((total - SPLIT_HANDLE) / 2.).max(px(0.)); }
    want.clamp(min, most)
}

/// The side that keeps its width.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum SplitSide { #[default] Left, Right }

type Side = Box<dyn FnOnce(&mut Window, &mut App) -> AnyElement>;
type Moved = Rc<dyn Fn(Pixels, &mut Window, &mut App)>;

/// `width`: the held side's (the left's), kept by the caller, who draws again in `moved` with
/// what it is told (and remembers it, if the web does).
pub fn split_pane<A: IntoElement, B: IntoElement>(
    key: impl Into<ElementId>, width: Pixels,
    left: impl FnOnce(&mut Window, &mut App) -> A + 'static, right: impl FnOnce(&mut Window, &mut App) -> B + 'static,
    moved: impl Fn(Pixels, &mut Window, &mut App) + 'static,
) -> SplitPane {
    SplitPane {
        key: key.into(), width, first: SPLIT_LEFT, min: SPLIT_MIN, held: SplitSide::Left, moved: Rc::new(moved), name: "Resize the panes".into(),
        left: Box::new(move |w, cx| left(w, cx).into_any_element()), right: Box::new(move |w, cx| right(w, cx).into_any_element()),
    }
}

#[derive(IntoElement)]
pub struct SplitPane { key: ElementId, width: Pixels, first: Pixels, min: Pixels, held: SplitSide, name: SharedString, moved: Moved, left: Side, right: Side }

impl SplitPane {
    /// The width a double click puts back (400).
    pub fn first(mut self, w: Pixels) -> Self { self.first = w; self }
    /// Which side keeps its width while the place grows or narrows.
    pub fn held(mut self, s: SplitSide) -> Self { self.held = s; self }
    /// The least each side keeps (240).
    pub fn min(mut self, w: Pixels) -> Self { self.min = w; self }
    /// What the handle is called ("Resize the file list").
    pub fn name(mut self, n: impl Into<SharedString>) -> Self { self.name = n.into(); self }
}

/// The handle taken: the pointer's x and the held side's width then.
#[derive(Default)]
struct Taken(Option<(Pixels, Pixels)>);

impl RenderOnce for SplitPane {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let SplitPane { key, width, first, min, held, name, moved, left, right } = self;
        div().id(key).flex_1().size_full().min_w_0().min_h_0().child(container_query(move |s, window, cx| {
            let total = s.width;
            let w = split_at(width, total, min);
            let left = left(window, cx);
            let right = right(window, cx);
            let pane = |side: SplitSide| div().flex().flex_col().h_full().min_h_0().overflow_hidden().map(|d| if side == held { d.flex_none().w(w) } else { d.flex_1().min_w_0() });
            div().flex().size_full()
                .child(pane(SplitSide::Left).child(left))
                .child(handle(w, total, min, first, held, name, moved, window, cx))
                .child(pane(SplitSide::Right).child(right))
        }))
    }
}

#[allow(clippy::too_many_arguments)]
fn handle(w: Pixels, total: Pixels, min: Pixels, first: Pixels, held: SplitSide, name: SharedString, moved: Moved, window: &mut Window, cx: &mut App) -> impl IntoElement {
    // The handle to the right makes the left wider, and the right narrower.
    let way = if held == SplitSide::Left { 1. } else { -1. };
    let taken = window.use_keyed_state("taken", cx, |_, _| Taken::default());
    let drag = taken.read(cx).0;
    // Only a width that differs is said.
    let to = { let moved = moved.clone(); move |want: Pixels, window: &mut Window, cx: &mut App| { let n = split_at(want, total, min); if n != w { moved(n, window, cx); } } };
    let (to_key, to_click) = (to.clone(), to);
    let (t_down, t_move) = (taken.clone(), taken);
    div().id("handle").relative().flex_none().w(SPLIT_HANDLE).h_full().bg(T::bg0()).cursor_col_resize().occlude()
        .tab_index(0).role(Role::Splitter).aria_label(name.clone())
        // The line is the handle's own middle: its two sides stay the ground's.
        .hover(|s| s.bg(T::accent())).focus_visible(|s| s.bg(T::accent())).when(drag.is_some(), |d| d.bg(T::accent()))
        .child(div().absolute().top_0().bottom_0().left_0().w(T::S_05).bg(T::bg0())).child(div().absolute().top_0().bottom_0().right_0().w(T::S_05).bg(T::bg0()))
        .child(crate::find::label_mark(name))
        .on_mouse_down(MouseButton::Left, move |e, _, cx| { t_down.update(cx, |t, cx| { t.0 = Some((e.position.x, w)); cx.notify(); }); })
        .on_click(move |e, window, cx| if e.click_count() == 2 || e.is_keyboard() { to_click(first, window, cx) })
        .on_key_down(move |e, window, cx| {
            let m = &e.keystroke.modifiers;
            if m.control || m.alt || m.platform { return; }
            let want = match e.keystroke.key.as_str() { "left" => w - SPLIT_STEP * way, "right" => w + SPLIT_STEP * way, "home" => if way > 0. { px(0.) } else { total }, "end" => if way > 0. { total } else { px(0.) }, _ => return };
            cx.stop_propagation();
            to_key(want, window, cx);
        })
        // While it is taken the whole window's moves are its own, also over a
        // page or an editor under the pointer; from the press on, whether a
        // frame was drawn since or not.
        .child(canvas(|_, _, _| (), move |_, _, window, _| {
            if drag.is_some() { window.set_window_cursor_style(CursorStyle::ResizeLeftRight); }
            let (moved, up) = (moved.clone(), t_move.clone());
            window.on_mouse_event(move |e: &MouseMoveEvent, phase, window, cx| {
                if phase != DispatchPhase::Capture { return; }
                let Some((x0, w0)) = up.read(cx).0 else { return };
                cx.stop_propagation();
                if e.pressed_button != Some(MouseButton::Left) { up.update(cx, |t, cx| { t.0 = None; cx.notify(); }); return; }
                let n = split_at(w0 + (e.position.x - x0) * way, total, min);
                if n != w { moved(n, window, cx); }
            });
            window.on_mouse_event(move |_: &MouseUpEvent, phase, _, cx| if phase == DispatchPhase::Capture && t_move.read(cx).0.is_some() { t_move.update(cx, |t, cx| { t.0 = None; cx.notify(); }); });
        }).absolute().size_0())
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn each_side_keeps_its_least() {
        let at = |w: f32, t: f32| f32::from(split_at(px(w), px(t), px(240.)));
        assert_eq!((at(400., 1000.), at(100., 1000.), at(900., 1000.)), (400., 240., 754.));
        // No room for both: they share it.
        assert_eq!((at(400., 400.), at(400., 4.)), (197., 0.));
    }

    struct Two(Pixels, SplitSide);
    impl Render for Two {
        fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            let me = cx.weak_entity();
            div().w(px(1000.)).h(px(200.)).child(split_pane("s", self.0, |_, _| div(), |_, _| div(), move |w, _, cx| { let _ = me.update(cx, |m, cx| { m.0 = w; cx.notify(); }); }).held(self.1))
        }
    }

    #[gpui::test]
    fn dragged_moved_by_keys_and_put_back(cx: &mut TestAppContext) {
        let (v, cx) = cx.add_window_view(|_, _| Two(px(400.), SplitSide::Left));
        let at = |cx: &mut VisualTestContext| f32::from(v.read_with(cx, |v, _| v.0));
        cx.simulate_mouse_down(point(px(403.), px(50.)), MouseButton::Left, Modifiers::default());
        cx.simulate_mouse_move(point(px(453.), px(50.)), MouseButton::Left, Modifiers::default());
        assert_eq!(at(cx), 450.);
        cx.simulate_mouse_move(point(px(20.), px(50.)), MouseButton::Left, Modifiers::default());
        assert_eq!(at(cx), 240.);
        // It follows the pointer from where it was taken, not from its end.
        cx.simulate_mouse_move(point(px(503.), px(50.)), MouseButton::Left, Modifiers::default());
        cx.simulate_mouse_up(point(px(503.), px(50.)), MouseButton::Left, Modifiers::default());
        assert_eq!(at(cx), 500.);
        cx.simulate_mouse_move(point(px(700.), px(50.)), None, Modifiers::default());
        assert_eq!(at(cx), 500.);
        cx.simulate_keystrokes("right");
        assert_eq!(at(cx), 516.);
        cx.simulate_keystrokes("end");
        assert_eq!(at(cx), 754.);
        cx.simulate_keystrokes("enter");
        cx.simulate_event(KeyUpEvent { keystroke: Keystroke::parse("enter").unwrap() });
        assert_eq!(at(cx), 400.);
    }

    #[gpui::test]
    fn the_right_one_held_goes_the_other_way(cx: &mut TestAppContext) {
        let (v, cx) = cx.add_window_view(|_, _| Two(px(400.), SplitSide::Right));
        let at = |cx: &mut VisualTestContext| f32::from(v.read_with(cx, |v, _| v.0));
        // The right is 400 of 1000, so the handle is at 594.
        cx.simulate_mouse_down(point(px(597.), px(50.)), MouseButton::Left, Modifiers::default());
        cx.simulate_mouse_move(point(px(547.), px(50.)), MouseButton::Left, Modifiers::default());
        cx.simulate_mouse_up(point(px(547.), px(50.)), MouseButton::Left, Modifiers::default());
        assert_eq!(at(cx), 450.);
        cx.simulate_keystrokes("left");
        assert_eq!(at(cx), 466.);
        cx.simulate_keystrokes("home");
        assert_eq!(at(cx), 754.);
        cx.simulate_keystrokes("end");
        assert_eq!(at(cx), 240.);
    }
}
