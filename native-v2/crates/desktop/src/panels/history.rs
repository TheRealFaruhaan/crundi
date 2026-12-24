//! History (VD showHistory): a search, the visits (200 at most, those on screen drawn).

use super::DrawerBody;
use crate::drawer;
use crundi_webview::engine as browser;
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::*;

/// The panel's body (under its head): the search, the visits, and in its
/// foot "Clear browsing data…" (VD showHistory's foot, BD7).
pub(super) fn body(this: &DrawerBody, cx: &mut Context<DrawerBody>) -> AnyElement {
    let n = this.c.hist.len();
    let list = if n == 0 {
        w::empty_state(this.c.hist_empty).icon(Ico::Clock).into_any_element()
    } else {
        uniform_list("drawer-hist", n, cx.processor(|this, range: std::ops::Range<usize>, _, _| {
            range.filter_map(|i| this.c.hist.get(i).cloned().map(|(url, title, ago)| {
                let u = url.clone();
                div().pb(T::SP_2).child(w::address_row(("hist", i), if title.is_empty() { url.clone() } else { title }, url, ago)
                    .on_click(move |_, _, _| { let u = u.clone(); browser::defer(move || drawer::history_open(&u)); })).into_any_element()
            })).collect()
        })).flex_1().min_h_0().into_any_element()
    };
    div().flex().flex_col().flex_1().min_h_0()
        .child(div().flex().flex_col().flex_1().min_h_0().gap(T::SP_8).p(T::SP_12).child(w::search_field(&this.hist)).child(list))
        .child(super::foot().child(w::button("to-clear", "Clear browsing data\u{2026}").on_click(|_, _, _| drawer::open_panel("clear"))))
        .into_any_element()
}
