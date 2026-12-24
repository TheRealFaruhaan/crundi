//! The Kanban's own sizes, read from the web's src/design-system/kanban.css
//! (the rule named at each). Everything the theme has is taken from there.

use gpui::{px, Pixels};

/// `.kan-col`: 272 to 360, 8 apart.
pub const COL_MIN: Pixels = px(272.);
pub const COL_MAX: Pixels = px(360.);
/// `kanStack`: under this width of the panel the columns are one stack.
pub const STACK: Pixels = px(700.);
/// `.kan-bar`'s container: Trash, History and Media as icons under the
/// first, Board | List under the second, Add task under the third.
pub const BAR_ICONS: Pixels = px(480.);
pub const BAR_SEG: Pixels = px(360.);
pub const BAR_PLUS: Pixels = px(300.);
/// `.kan-card__top > .kan-card__more`: 2 up.
pub const MORE_UP: Pixels = px(2.);
/// `.ds-card__title`: 13 on 1.45.
pub const TITLE_LH: f32 = 1.45;
/// `.ds-card__body`: four lines at most.
pub const BODY_LINES: usize = 4;
/// `.kan-sub__ck`: 2 down.
pub const CHECK_DOWN: Pixels = px(2.);
/// The line a new subtask is typed on.
pub const NEW_SUB_H: Pixels = px(20.);
/// `.kan-mline`: 2 high, 40 wide to begin with, 24 at least.
pub const LINE_H: Pixels = px(2.);
pub const LINE_W: Pixels = px(40.);
pub const LINE_MIN: Pixels = px(24.);
pub const LINE_R: Pixels = px(1.);
/// `.kan-run`'s gap, `.kan-slot`'s and the fold's.
pub const GAP_6: Pixels = px(6.);
/// `@container kan-meta (max-width: 300px)`.
pub const META_NARROW: Pixels = px(300.);
/// Less room than this for a run's line and it is left out: one cut letter
/// says nothing.
pub const RUN_LINE_MIN: Pixels = px(14.);
/// `.kan-hist__t`.
pub const HIST_W: Pixels = px(88.);
/// `.kan-clip` and `.kan-thumb`.
pub const CLIP_W: Pixels = px(288.);
pub const THUMB: Pixels = px(56.);
pub const THUMB_IC: Pixels = px(18.);
/// `.kan-card.dragging`, `.kan-li.dragging`; the clone (`makeDraggable`).
pub const O_DRAGGED: f32 = 0.35;
pub const O_CLONE: f32 = 0.92;
/// How far a press moves before it is a drag (`THRESH`).
pub const DRAG_AFTER: Pixels = px(6.);
/// `.jump-flash`: the ring's width.
pub const FLASH_W: Pixels = px(2.);
pub const FLASH_FPS: f32 = 24.;
/// The toolbar's line: Board | List with its edge, the tallest on it.
pub const BAR_H: Pixels = px(30.);
/// What the kit's text area puts between its edge and the text itself, on top
/// of the padding it is given (its `input_px`, `input_py`).
pub const AREA_IN_X: Pixels = px(10.);
pub const AREA_IN_Y: Pixels = px(6.);
/// A small button's sides (`w::small_button`).
pub const PAD_SM: Pixels = px(10.);
/// What a list measures beyond what it shows.
pub const OVERDRAW: Pixels = px(192.);
/// The scrollbar's room under the board, and beside a list.
pub const BAR_ROOM: Pixels = px(6.);

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use crundi_theme::T;

    /// What a card at rest paints itself (its subtasks' boxes, the run's
    /// pill) has the sizes of the shared controls, on the web and Android too.
    #[test]
    fn a_painted_card_has_the_fixtures_sizes() {
        let p = format!("{}/../../../scripts/fixtures/planning-components.json", env!("CARGO_MANIFEST_DIR"));
        let f: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap();
        for (group, name, ours) in [
            ("check", "box", T::CHECKBOX), ("check", "radius", T::R_KEY), ("check", "label", T::TX_DESC), ("check", "labelGap", T::S_2),
            ("pill", "h", T::H_PILL), ("pill", "text", T::TX_META), ("pill", "iconGap", GAP_6),
            ("lrow", "leadIcon", T::IC), ("lrow", "dot", T::DOT_DS), ("sect", "below", T::S_2),
        ] {
            assert_eq!(f[group][name].as_f64(), Some(f64::from(f32::from(ours))), "{group}.{name}");
        }
    }
}
