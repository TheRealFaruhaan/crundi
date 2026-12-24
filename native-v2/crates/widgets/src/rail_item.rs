//! DS › Rail (ds.css `.ds-rail`): the projects' column, 56 wide on `bg1`
//! with a `line` edge on its right, items 4 apart and 8 in at the ends.
//!
//! - `rail_item`: a 36 square per project, a `line` edge, radius 10, `bg1`,
//!   `t2`, mono 11/500; its picture 34 inside (`project_pic` at `Pic::Rail`).
//!   Hover `bg2` and `t1`; pressed `bg3`; selected `bg3`, a `line_2` edge,
//!   `t1` and a 2 × 20 `t1` bar 10 to its left. Its status dot (8) sits at
//!   its bottom right corner ringed 2 in the rail's own `bg1`.
//! - `rail_add`: Add project, the same square with a dashed `line_2` edge,
//!   no fill, `t3`, its icon 16.
//! - `rail_foot`: the foot's buttons (App settings, Show project names, the
//!   Inbox), 36 square, radius 10, `t2`, icons 18, a count at their top right.
//!
//! Each hands back a box the caller gives its click, tooltip and focus to
//! (`looks::key_focus` for the ring after a key).

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::Icon;

/// The rail's column: the items go in it, then `rail_foot_box` at its end.
/// (1 in at the left: the 36 squares centre in 55 at 9.5, which the web
/// draws at 10 and GPUI at 9; so they, their dots and the counts sit at 10.)
pub fn rail() -> Div {
    div().flex().flex_col().items_center().flex_none().gap(T::S_1).w(T::RAIL_W).min_h_0().py(T::S_2).pl(T::RAIL_PL)
        .border_r_1().border_color(T::line()).bg(T::bg1())
}

/// The status dot at a rail item's corner (ds-dot--rail, ringed in `bg1`):
/// tone "ok", "warn", "bad", "parked" or "idle". In a paint layer of its
/// own: inside one layer GPUI draws every image over every quad, so a
/// project's picture covered its dot.
pub fn rail_dot(tone: &str) -> crate::Layer {
    let ring = T::S_05;
    let d = div().flex_none().size(T::DOT_RAIL).rounded_full();
    let d = match tone {
        "ok" => d.bg(T::ok()),
        "warn" => d.bg(T::warn()),
        "bad" => d.bg(T::bad()),
        "parked" => d.bg(T::bg1()).border(px(1.5)).border_color(T::t3()),
        _ => d.bg(T::t3()),
    };
    // Its ring, in the rail's own bg1 (2 round the 8), the dot 2 past the
    // corner (of the box inside the item's edge, as the web's absolute).
    crate::layer(div().absolute().right(-T::S_05 - ring).bottom(-T::S_05 - ring).p(ring).rounded_full().bg(T::bg1()).child(d))
}

/// A project's square: `inner` is its `project_pic(.., Pic::Rail)`; `on`
/// when it is the current project; `dot` its state's tone, if any.
pub fn rail_item(id: impl Into<ElementId>, inner: impl IntoElement, on: bool, dot: Option<&str>) -> Stateful<Div> {
    div().id(id).relative().flex().flex_none().items_center().justify_center().size(T::RAIL_IT).rounded(T::RAIL_R).border_1()
        .font_family(T::MONO_DS).font_weight(T::W_500).text_size(T::PIC_TX_36).cursor_pointer()
        .map(|d| if on {
            d.bg(T::bg3()).border_color(T::line_2()).text_color(T::t1())
                .child(div().absolute().left(-T::RAIL_BAR_X).top(T::RAIL_BAR_Y).w(T::RAIL_BAR_W).h(T::RAIL_BAR_H).rounded(T::RAIL_BAR_W / 2.).bg(T::t1()))
        } else {
            d.bg(T::bg1()).border_color(T::line()).text_color(T::t2()).hover(|s| s.bg(T::bg2()).text_color(T::t1())).active(|s| s.bg(T::bg3()))
        })
        .child(inner)
        .when_some(dot, |d, t| d.child(rail_dot(t)))
}

/// Add project: a dashed `line_2` square, `t3`, its plus 16.
pub fn rail_add(id: impl Into<ElementId>) -> Stateful<Div> {
    div().id(id).relative().flex().flex_none().items_center().justify_center().size(T::RAIL_IT).rounded(T::RAIL_R)
        .border_1().border_dashed().border_color(T::line_2()).text_color(T::t3()).cursor_pointer()
        .hover(|s| s.bg(T::bg2()).text_color(T::t1())).active(|s| s.bg(T::bg3()))
        .child(crate::icon(IconName::Plus, T::RAIL_ADD_IC))
}

/// The foot's column (pushed to the rail's end, 8 above it).
pub fn rail_foot_box() -> Div { div().flex().flex_col().items_center().gap(T::S_1).mt_auto().pt(T::S_2) }

/// One of the foot's buttons: 36 square, `t2`, its icon 18 (an `IconName`,
/// or an `Icon` turned: Show project names is chevrons-left turned half
/// round, as the web's ds-arw--d); `count` at its top right when there is
/// one (the Inbox's).
pub fn rail_foot(id: impl Into<ElementId>, icon: impl Into<Icon>, count: Option<SharedString>) -> Stateful<Div> {
    div().id(id).relative().flex().flex_none().items_center().justify_center().size(T::RAIL_IT).rounded(T::RAIL_R)
        .text_color(T::t2()).cursor_pointer()
        .hover(|s| s.bg(T::bg3()).text_color(T::t1())).active(|s| s.bg(T::bg3()))
        .child(icon.into().size(T::RAIL_FOOT_IC))
        .when_some(count.filter(|c| !c.is_empty()), |d, c| d.child(div().absolute().top(T::S_05).right_0().child(crate::count(c))))
}
