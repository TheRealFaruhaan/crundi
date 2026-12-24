//! DS › Token gauge (`.ds-gauge`, CrundiDS.gauge; the model is
//! core::gauge, held by scripts/fixtures/token-gauge.json). The head: the
//! count mono 13/600 `t1`, " tokens" 12 `t3`, the window and the model right
//! 12 `t3`. Then 40 cells across the width, 10 high, 2 apart, radius 1.5:
//! empty `bg3`, filled `t3`, filled past 100k `warn`. Two ticks 2 × 14, 2 over
//! and under the cells: 100k `t2`, the auto-compact point `t1`. No window
//! known: one cell per 10k, each a cell of the 40 wide, wrapping 2 apart, the
//! 100k tick after the tenth on the first row. `row`: the cells alone (the
//! chooser's long step, and the parked card under 210). Its tooltip and
//! name: the model's sentence. Nothing in it moves.

use crundi_core::gauge::{Gauge, CELLS};
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

pub fn gauge(id: impl Into<ElementId>, m: &Gauge, row: bool) -> Stateful<Div> {
    let sentence: SharedString = m.sentence.clone().into();
    // Rows of 40 slots (a free gauge wraps; a known window is one row), each
    // slot an equal share less the 2 between: the grid's 40 columns.
    let rows = ((m.cells + CELLS - 1) / CELLS).max(1);
    let cells = div().relative().w_full().flex().flex_col().gap(T::S_05)
        .children((0..rows).map(|r| div().flex().gap(T::S_05).children((0..CELLS).map(move |k| {
            let c = r * CELLS + k;
            let slot = div().flex_1().min_w_0().h(T::GAUGE_CELL_H).rounded(T::GAUGE_CELL_R);
            if c >= m.cells { return slot; }
            slot.bg(if m.is_warn(c) { T::warn() } else if c < m.on { T::t3() } else { T::bg3() })
        }))))
        .when_some(m.tick100, |d, s| d.child(tick(s, T::t2())))
        .when_some(m.tick_ac, |d, s| d.child(tick(s, T::t1())));
    div().id(id).flex().flex_col().gap(T::GAP_6).min_w_0().role(Role::Image).aria_label(sentence.clone()).tooltip(crate::tooltip(sentence))
        .when(!row, |d| d.child(div().flex().items_baseline().min_w_0().whitespace_nowrap()
            .child(div().flex_none().font_family(T::MONO_DS).text_size(T::TX).line_height(relative(1.5)).font_weight(T::W_600).text_color(T::t1()).child(m.head.clone()))
            .child(div().flex_none().ml(T::S_1).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t3()).child("tokens"))
            .when(!m.of.is_empty(), |d| d.child(div().flex_shrink_1().min_w_0().ml_auto().pl(T::S_2).truncate().text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t3()).child(m.of.clone())))))
        .child(cells)
}

/// A tick at `share` of the cells' width, 2 over and under the first row.
fn tick(share: f64, c: Hsla) -> Div {
    div().absolute().top(-(T::GAUGE_TICK_H - T::GAUGE_CELL_H) / 2.).left(relative(share as f32)).ml(-T::TICK_W / 2.)
        .w(T::TICK_W).h(T::GAUGE_TICK_H).rounded(T::TICK_W / 2.).bg(c)
}
