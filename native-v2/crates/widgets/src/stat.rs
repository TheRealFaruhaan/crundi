//! DS › Stat tile (`.ds-stat`, `CrundiDS.stat`): Time, Handoffs, Cost. The
//! label 12 `t3` over the figure in mono 13/500 (`lg` 18), its "of 200" 12
//! `t3` after it (`stack`: on a line of its own, in a narrow tile); 8 by 12 in
//! a `line` edge, radius 8, no fill (`bare`: without the box). `stats`: three
//! in a row, 8 apart.

use crate::part::one_line;
use crate::sizes::*;
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

pub fn stat(label: impl Into<SharedString>, value: impl Into<SharedString>) -> Stat {
    Stat { label: label.into(), value: value.into(), since: None, of: "".into(), lg: false, bare: false, stack: false }
}

#[derive(IntoElement)]
pub struct Stat { label: SharedString, value: SharedString, since: Option<i64>, of: SharedString, lg: bool, bare: bool, stack: bool }

impl Stat {
    /// "of 200", "of 8:00:00".
    pub fn of(mut self, t: impl Into<SharedString>) -> Self { self.of = t.into(); self }
    /// The time since then in the figure's place, counting while on screen.
    pub fn since(mut self, ms: i64) -> Self { self.since = Some(ms); self }
    pub fn lg(mut self) -> Self { self.lg = true; self }
    pub fn bare(mut self) -> Self { self.bare = true; self }
    pub fn stack(mut self) -> Self { self.stack = true; self }
}

impl RenderOnce for Stat {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let Stat { label, value, since, of, lg, bare, stack } = self;
        let (size, lh) = if lg { (STAT_LG, STAT_LG_LH) } else { (T::TX, T::LH) };
        div().flex().flex_col().min_w_0()
            .when(!bare, |d| d.py(T::S_2).px(T::S_3).rounded(T::R_CTL).border_1().border_color(T::line()))
            .child(one_line(div(), T::TX_META).text_color(T::t3()).child(label.clone()))
            .child(div().flex().min_w_0().overflow_hidden().line_height(relative(lh)).map(|d| if stack { d.flex_col() } else { d.items_baseline() })
                .child(div().min_w_0().truncate().font_family(T::MONO_DS).font_weight(T::W_500).text_size(size).text_color(T::t1())
                    .map(|d| match since { Some(ms) => d.child(crate::elapsed(SharedString::from(format!("stat-{label}")), ms)), None => d.child(value) }))
                .when(!of.is_empty(), |d| d.child(div().flex_none().when(!stack, |d| d.ml(T::S_1)).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(of))))
    }
}

/// Three tiles in a row, 8 apart, each a third (`.ds-stats`).
pub fn stats(tiles: impl IntoIterator<Item = Stat>) -> Div { div().grid().grid_cols(STAT_COLS).gap(T::S_2).children(tiles) }
