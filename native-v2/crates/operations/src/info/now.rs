//! "Now": the machine as tiles.

use super::{rules::{Chart, Tile, Trace}, sizes, store::Store};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

pub fn view(s: &Store) -> AnyElement {
    if s.tiles.is_empty() { return div().p(T::S_6).text_center().text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t3()).child("Reading the machine").into_any_element(); }
    // Two across, the first as wide as is left over.
    let odd = s.tiles.len() % 2 == 1;
    div().grid().grid_cols(2).gap(T::S_2).children(s.tiles.iter().enumerate().map(|(i, t)| { let d = tile(t); if i == 0 && odd { d.col_span_full() } else { d } })).into_any_element()
}

fn tile(t: &Tile) -> Stateful<Div> {
    let chart = match &t.chart {
        Chart::Meter(share, tone) => w::meter_line(*share, None, tone).mt_auto().into_any_element(),
        Chart::Lines(l) => div().mt_auto().w_full().h(sizes::LINE_H).child(w::spark(l.iter().map(series).collect(), 0, None).size_full()).into_any_element(),
    };
    let d = div().id(t.key).flex().flex_col().min_w_0().p(T::S_3).rounded(T::R_CTL).border_1().border_color(T::line())
        .child(w::stat(t.label, t.value.clone()).of(t.of.clone()).lg().bare())
        .child(div().flex_none().h(T::S_2))
        .when(!t.cores.is_empty(), |d| d.child(cores(&t.cores))).child(chart);
    w::tip(d, t.tip)
}

fn series(l: &Trace) -> w::Series {
    let stroke = match l.look { "warn" => T::warn(), "bad" => T::bad(), "in" => T::series(0), "out" => T::series(1), _ => T::t2() };
    w::Series { values: l.values.clone(), max: l.max, stroke, fill: transparent_black() }
}

/// A bar for each core.
fn cores(all: &[u8]) -> Div {
    div().flex().items_end().gap(T::S_05).h(sizes::CORES_H).mb(T::S_2).children(all.iter().enumerate().map(|(i, p)| w::tip(div().id(i), format!("Core {}, {p}%", i + 1))
        .relative().flex_1().max_w(sizes::CORE_MAX_W).h_full().rounded(sizes::CORE_R).bg(T::bg3()).overflow_hidden()
        .child(div().absolute().left_0().right_0().bottom_0().h(relative(*p as f32 / 100.)).bg(T::t2()))))
}
