//! DS › Meter line (`.ds-mline`): a run limit. 6 high, radius 3, `bg3`, the
//! fill `t2`, a 2 wide `t1` mark reaching 3 above and below (where it
//! pauses). `meter_steps`: n segments 2 apart (a loop of n rounds), the done
//! ones `t2`, the one now `t1`. A tone ("ok", "warn", "bad") only when the
//! value is a status. As wide as what it is put in, 24 at least.

use crate::part::tone;
use crate::sizes::*;
use crundi_theme::T;
use gpui::*;

/// `frac` 0 to 1, `mark` where it pauses.
pub fn meter_line(frac: f32, mark: Option<f32>, tone_: &str) -> Div { line(frac, mark, tone(tone_, T::t2()), MLINE_H) }

/// The same at another height (a band's 4).
pub(crate) fn line(frac: f32, mark: Option<f32>, fill: Hsla, h: Pixels) -> Div {
    let at = |v: f32| relative(v.clamp(0., 1.));
    div().relative().w_full().min_w(MLINE_MIN_W).h(h).rounded(MLINE_R).bg(T::bg3())
        .child(div().absolute().top_0().bottom_0().left_0().w(at(frac)).rounded(MLINE_R).bg(fill))
        .children(mark.map(|m| div().absolute().top(-MLINE_MARK_OUT).bottom(-MLINE_MARK_OUT).left(at(m)).ml(-MLINE_MARK_W / 2.).w(MLINE_MARK_W).rounded(R_LINE).bg(T::t1())))
}

/// `done` of `n` rounds over, the next one running when `now`.
pub fn meter_steps(n: usize, done: usize, now: bool, tone_: &str) -> Div {
    let fill = tone(tone_, T::t2());
    div().flex().w_full().min_w(MLINE_MIN_W).h(MLINE_H).gap(T::S_05)
        .children((0..n).map(|i| div().flex_1().h_full().rounded(MLINE_R).bg(if i < done { fill } else if i == done && now { T::t1() } else { T::bg3() })))
}
