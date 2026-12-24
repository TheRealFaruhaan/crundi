//! DS › Two columns (`.ds-cols`): a list and the thing opened from it. By
//! its own width, never the window's: from 760 both, the list 300 (`nav`,
//! Settings' pages, 240) on `bg1`, 8 in, a hairline, then the detail; under it
//! one at a time, the list until something is `open`. The list keeps its
//! place while the detail stands alone (the caller's scroll handle), and
//! closing the detail gives the keys back to its row (`back_to`).

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

type Side = Box<dyn FnOnce(bool, &mut Window, &mut App) -> AnyElement>;

/// `list` and `main` are told whether the two stand side by side: alone, no
/// row of the list is the chosen one, and the detail's bar has its Back.
pub fn cols<A: IntoElement, B: IntoElement>(
    key: impl Into<ElementId>, open: bool, scroll: &ScrollHandle,
    list: impl FnOnce(bool, &mut Window, &mut App) -> A + 'static, main: impl FnOnce(bool, &mut Window, &mut App) -> B + 'static,
) -> Cols {
    Cols { key: key.into(), open, nav: false, width: None, share: None, own: false, scroll: scroll.clone(), bar: None, back_to: None, list: Box::new(move |b, w, cx| list(b, w, cx).into_any_element()), main: Box::new(move |b, w, cx| main(b, w, cx).into_any_element()) }
}

#[derive(IntoElement)]
pub struct Cols { key: ElementId, open: bool, nav: bool, width: Option<Pixels>, share: Option<f32>, own: bool, scroll: ScrollHandle, bar: Option<AnyElement>, back_to: Option<FocusHandle>, list: Side, main: Side }

impl Cols {
    /// The list 240 (Settings' pages).
    pub fn nav(mut self) -> Self { self.nav = true; self }
    /// The list this wide side by side (Services' and Workers' 340, `T::COLS_WIDE`).
    pub fn list_w(mut self, w: Pixels) -> Self { self.width = Some(w); self }
    /// The list `w` wide at most and `share` of the whole at most (the
    /// Inbox's `min(400px, 42%)`, `T::INBOX_LIST_W`).
    pub fn list_up_to(mut self, w: Pixels, share: f32) -> Self { self.width = Some(w); self.share = Some(share); self }
    /// The list scrolls itself (a `uniform_list`, which makes only the rows on
    /// the screen): it gets the side's whole box, without the 8 in, and brings
    /// its own bar (`bar_over_list`). `scroll` is not used then.
    pub fn list_scrolls(mut self) -> Self { self.own = true; self }
    /// The view's own bar over both. While the detail stands alone it is left
    /// out: the detail's bar, with its Back, is the only one.
    pub fn bar(mut self, b: impl IntoElement) -> Self { self.bar = Some(b.into_any_element()); self }
    /// The row that opened the detail (`LRow::keys`): the keys go to it when
    /// the detail that stood alone, and had them, closes.
    pub fn back_to(mut self, row: &FocusHandle) -> Self { self.back_to = Some(row.clone()); self }
}

/// Side by side at this width?
pub fn cols_beside(width: Pixels) -> bool { width >= T::COLS_MIN }

/// The detail's box, and whether it stood alone when last drawn.
struct Detail { keys: FocusHandle, alone: bool }

impl RenderOnce for Cols {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let Cols { key, open, nav, width, share, own, scroll, bar, back_to, list, main } = self;
        div().id(key).flex_1().w_full().min_w_0().min_h_0().child(container_query(move |s, window, cx| {
            let both = cols_beside(s.width);
            let width = match (width, share) { (Some(w), Some(f)) => Some(w.min(s.width * f)), (w, _) => w };
            let detail = window.use_keyed_state("detail", cx, |_, cx| Detail { keys: cx.focus_handle(), alone: false });
            let keys = detail.read(cx).keys.clone();
            let was = detail.update(cx, |d, _| std::mem::replace(&mut d.alone, open && !both));
            // It is gone from this frame, and the keys were in it: its row takes them.
            if was && !open && keys.contains_focused(window, cx) && let Some(row) = back_to { window.defer(cx, move |window, cx| row.focus(window, cx)); }
            let side = (both || !open).then(|| div().relative().flex().flex_col().min_w_0().min_h_0().h_full()
                .map(|d| if both { d.flex_none().w(width.unwrap_or(if nav { T::COLS_NAV } else { T::COLS_LIST })).border_r_1().border_color(T::line()).bg(T::bg1()) } else { d.flex_1() })
                .map(|d| if own { d.child(list(both, window, cx)) } else {
                    d.child(div().id("list").flex().flex_col().size_full().min_h_0().overflow_y_scroll().track_scroll(&scroll).p(T::S_2).child(list(both, window, cx))).child(crate::bar_over("list-y", &scroll))
                }));
            let main = (both || open).then(|| div().flex().flex_col().flex_1().min_w_0().min_h_0().h_full().track_focus(&keys).child(main(both, window, cx)));
            div().flex().flex_col().size_full().children(bar.filter(|_| both || !open)).child(div().flex().flex_1().w_full().min_h_0().children(side).children(main))
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{lrow, view_page, Input, InputState};
    use core::prelude::v1::test;
    use std::{cell::Cell, rc::Rc};

    /// A list of two and the detail of the one opened, which has a field.
    struct Two { w: Pixels, open: Option<usize>, scroll: ScrollHandle, row: FocusHandle, field: Entity<InputState>, bars: Rc<Cell<bool>> }
    impl Render for Two {
        fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            let (me, back, row, field, open, bars) = (cx.weak_entity(), cx.weak_entity(), self.row.clone(), self.field.clone(), self.open, self.bars.clone());
            bars.set(false);
            let put = move |to: Option<usize>, me: &WeakEntity<Two>, cx: &mut App| { let _ = me.update(cx, |v, cx| { v.open = to; cx.notify(); }); };
            div().flex().flex_col().w(self.w).h(px(300.)).child(cols("c", open.is_some(), &self.scroll,
                move |_, _, _| div().children((0..2).map(|i| { let me = me.clone(); let r = lrow(("r", i), "Row"); if i == 1 { r.keys(&row) } else { r }.on(move |_, cx| put(Some(i), &me, cx)) })),
                move |both, _, _| match open {
                    Some(i) => view_page(("p", i)).section(Input::new(&field)).alone(!both).back(move |_, cx| put(None, &back, cx)).into_any_element(),
                    None => div().into_any_element(),
                }).bar(canvas(move |_, _, _| bars.set(true), |_, _, _, _| {}).h(px(20.))).back_to(&self.row))
        }
    }
    fn two(cx: &mut TestAppContext, w: f32) -> (Entity<Two>, &mut VisualTestContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crate::init(cx); });
        cx.add_window_view(|window, cx| Two { w: px(w), open: None, scroll: ScrollHandle::new(), row: cx.focus_handle(), field: cx.new(|cx| InputState::new(window, cx)), bars: Default::default() })
    }

    #[gpui::test]
    fn narrowed_while_one_types_the_field_keeps_the_keys(cx: &mut TestAppContext) {
        let (v, cx) = two(cx, 900.);
        v.update(cx, |v, cx| { v.open = Some(1); cx.notify(); });
        cx.run_until_parked();
        cx.update(|window, cx| { let f = v.read(cx).field.clone(); f.update(cx, |s, cx| s.focus(window, cx)); });
        v.update(cx, |v, cx| { v.w = px(500.); cx.notify(); });
        cx.run_until_parked();
        cx.simulate_input("typed");
        assert_eq!(v.read_with(cx, |v, cx| v.field.read(cx).value().to_string()), "typed");
    }

    #[gpui::test]
    fn alone_the_detail_has_the_keys_and_its_row_gets_them_back(cx: &mut TestAppContext) {
        let (v, cx) = two(cx, 500.);
        let at = |cx: &mut VisualTestContext| { cx.run_until_parked(); v.read_with(cx, |v, _| (v.open, v.bars.get())) };
        assert_eq!(at(cx), (None, true));
        // The second row: 20 of the bar, 8 in, 44 a row.
        cx.simulate_click(point(px(50.), px(20. + 8. + 44. + 20.)), Modifiers::default());
        // One bar at a time: the view's own stands back.
        assert_eq!(at(cx), (Some(1), false));
        cx.simulate_keystrokes("escape");
        assert_eq!(at(cx), (None, true));
        assert!(cx.update(|window, cx| v.read(cx).row.is_focused(window)), "the row has the keys");
    }
}
