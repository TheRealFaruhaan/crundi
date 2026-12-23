//! DS › Two columns (`.ds-cols`): a list and the thing opened from it. By
//! its own width, never the window's: from 760 both, the list 300 (`nav`,
//! Settings' pages, 240) on `bg1`, 8 in, a hairline, then the detail; under it
//! one at a time, the list until something is `open`. The list keeps its
//! place while the detail stands alone (the caller's scroll handle).

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

type Side = Box<dyn FnOnce(bool, &mut Window, &mut App) -> AnyElement>;

/// `list` and `main` are told whether the two stand side by side: alone, no
/// row of the list is the chosen one, and the detail's bar has its Back.
pub fn cols<A: IntoElement, B: IntoElement>(
    key: impl Into<ElementId>, open: bool, scroll: &ScrollHandle,
    list: impl FnOnce(bool, &mut Window, &mut App) -> A + 'static, main: impl FnOnce(bool, &mut Window, &mut App) -> B + 'static,
) -> Cols {
    Cols { key: key.into(), open, nav: false, scroll: scroll.clone(), list: Box::new(move |b, w, cx| list(b, w, cx).into_any_element()), main: Box::new(move |b, w, cx| main(b, w, cx).into_any_element()) }
}

#[derive(IntoElement)]
pub struct Cols { key: ElementId, open: bool, nav: bool, scroll: ScrollHandle, list: Side, main: Side }

impl Cols {
    /// The list 240 (Settings' pages).
    pub fn nav(mut self) -> Self { self.nav = true; self }
}

/// Side by side at this width?
pub fn cols_beside(width: Pixels) -> bool { width >= T::COLS_MIN }

impl RenderOnce for Cols {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let Cols { key, open, nav, scroll, list, main } = self;
        div().id(key).flex_1().w_full().min_w_0().min_h_0().child(container_query(move |s, window, cx| {
            let both = cols_beside(s.width);
            let side = (both || !open).then(|| div().id("list").flex().flex_col().min_w_0().min_h_0().h_full().overflow_y_scroll().track_scroll(&scroll).p(T::S_2)
                .map(|d| if both { d.flex_none().w(if nav { T::COLS_NAV } else { T::COLS_LIST }).border_r_1().border_color(T::line()).bg(T::bg1()) } else { d.flex_1() })
                .child(list(both, window, cx)));
            let main = (both || open).then(|| div().flex().flex_col().flex_1().min_w_0().min_h_0().h_full().child(main(both, window, cx)));
            div().flex().size_full().children(side).children(main)
        }))
    }
}
