//! The band over the log's foot (docs/build/redesign-8-2.md 8.2; the web's
//! `.cc-over`): the recap, the goal and the suggestion, in that order, in
//! one column at most 820 + 16 wide, 8 in from the log's sides, 4 under
//! each. The transcript shows behind and beside them; only the cards have a
//! fill and take a press (the rest of the band lets the log have it). The
//! log keeps the band's height as room under its last row (`room`), so the
//! last line can always be read; "Go to the newest message" sits above it.
//!
//! The height is measured after the frame that drew it and kept; a change
//! of it redraws the log once (never while nothing changes).

use super::LogView;
use crundi_theme::T;
use gpui::*;

/// The band's height for the log's room under its last row (0: no band).
pub fn room(v: &LogView) -> Pixels { px(v.ui.band_h) }

/// The band (None: no recap, no goal, no suggestion).
pub fn band(v: &mut LogView, cx: &mut Context<LogView>) -> Option<AnyElement> {
    let parts: Vec<AnyElement> = [super::suggest::recap(v, cx), super::goal::card(v, cx), super::suggest::suggestion(v, cx)].into_iter().flatten().collect();
    if parts.is_empty() {
        if v.ui.band_h != 0. { v.ui.band_h = 0.; cx.notify(); }
        return None;
    }
    let me = cx.entity().downgrade();
    let col = div().relative().flex().flex_col().w_full().max_w(T::FULL_CHAT_W + T::S_2 * 2.).px(T::S_2)
        .children(parts.into_iter().map(|p| div().w_full().mb(T::S_1).child(p)))
        .child(canvas(move |b, _, cx| {
            let h = f32::from(b.size.height);
            let me = me.clone();
            cx.defer(move |cx| { let _ = me.update(cx, |v, cx| if (v.ui.band_h - h).abs() > 0.5 { v.ui.band_h = h; cx.notify(); }); });
        }, |_, _, _, _| {}).absolute().inset_0());
    Some(div().absolute().left_0().right_0().bottom_0().flex().justify_center().child(col).into_any_element())
}
