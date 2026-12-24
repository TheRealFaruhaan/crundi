//! The factories' list's own sizes, each read from
//! `src/design-system/factory.css` ("The Factories tab"); the design system's
//! are the theme's (`T`).

use gpui::{px, Pixels};

/// Three columns from here on, of the tab's own width (`@container fac-tab`).
pub const THREE_FROM: Pixels = px(1280.);
/// `.fac-cols`: the start form's column.
pub const START_W: Pixels = px(400.);
/// `.fac-pn--runs`, `.fac-pn--trig`: how they share their column.
pub const RUNS_SHARE: f32 = 1.35;
/// `.fac-cols` under 1280: the saved factories' row over the runs' and the triggers'.
pub const SAVED_SHARE: f32 = 1.3;
/// `@container fac-runs`: under this a run's time and cost go under its two lines.
pub const RUN_NARROW: Pixels = px(380.);
/// Its third line (12 at 1.5), and the row with it.
pub const LINE_H: Pixels = px(18.);
pub const RUN_NARROW_H: Pixels = px(71.5);
/// `.ds-lrow`: its name and its line under it, 6 over and under.
pub const LROW_H: Pixels = px(49.5);
/// `.ds-lrow__lead` and the gap after it: where a row's words begin.
pub const LROW_LEAD: Pixels = px(16.);
/// `.fac-fitem.is-sel::after`.
pub const BAR_W: Pixels = px(2.);
pub const BAR_IN: Pixels = px(6.);
/// `.fac-fx`: what a chosen factory opens stands under its name.
pub const OPEN_IN: Pixels = px(36.);
/// `.fac-fitem__dot`, `.fac-chip__n`, `.fac-fld__req`.
pub const DOT_GAP: Pixels = px(6.);
/// `.fac-fld__req`: its letters.
pub const REQ: Pixels = px(11.);
/// `.ds-pill--dash`: a department's edge, of the accent.
pub const DASH: f32 = 0.4;
/// `.ds-btn--sm`: 10 at its sides.
pub const BTN_PX: Pixels = px(10.);
/// `.fac-lfoot`.
pub const FOOT_H: Pixels = px(40.);
/// `.fac-ltools`: the filter's own line.
pub const TOOLS_H: Pixels = px(52.);
/// `.fac-lede`: 46 characters of 12.5.
pub const LEDE_W: Pixels = px(368.);
/// `.fac-cr__chip`.
pub const CHIP_W: Pixels = px(220.);
/// `.fac-pin__err`.
pub const ERR_H: Pixels = px(18.);
/// `.fac-clean__days`.
pub const DAYS_W: Pixels = px(96.);
/// `.ds-area`: 12 in, of which the kit's box has 10 and 8 of its own.
pub const AREA_PX: Pixels = px(2.);
pub const AREA_PY: Pixels = px(4.);
pub const AREA_H: Pixels = px(72.);
/// A text area grows to so many lines, then scrolls (the web's `grow`: 320 high).
pub const ROWS_MAX: usize = 14;
/// `.fac-dlg__body`, `.fac-chat__box` aside: a dialog's own gaps are the theme's.
pub const LH_LEDE: f32 = 1.6;
pub const LH_DESC: f32 = 1.55;
pub const LH_META: f32 = 1.5;
