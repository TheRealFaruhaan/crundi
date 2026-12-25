//! An empty pane's controls (the web's .mosaic-empty): the launch chips, pills
//! with an accent icon that light up in the accent on hover (.me-chip), and
//! the small actions under them (.me-acts button: Split ▸, Split ▾, ×).
//! Added by Workbench (AREAS.md, "A new control").

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};

/// A pane's split control (the web's .leaf-ctrls button, V5): 22 × 18, the
/// small radius, a border on the secondary surface, the layout icon;
/// hover: accent border, primary text. Shown over the pane's head while the
/// pointer is on the pane (Workbench).
pub fn leaf_split(id: impl Into<ElementId>, icon: IconName, tip: impl Into<SharedString>) -> Stateful<Div> {
    let tip: SharedString = tip.into();
    div().id(id).flex().flex_none().items_center().justify_center().w(px(22.)).h(px(18.)).rounded(px(5.)).cursor_pointer()
        .border_1().border_color(T::border()).bg(T::bg_secondary()).text_color(T::text_secondary())
        .hover(|s| s.border_color(T::accent()).text_color(T::text()))
        .child(div().flex_none().text_size(px(13.)).child(icon))
        .tooltip(crate::tooltip(tip))
}
