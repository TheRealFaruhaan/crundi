//! A terminal's header (docs/build/redesign-8-2.md 8.1): its icon, mark, PC
//! chip and "…", through the workbench's register_head for "term:". Filled
//! by N4; today its text size ("Aa": the size now, A− and A+, Reset to 14).

use gpui::App;

/// The terminal's head, once at start.
pub fn register(cx: &mut App) {
    crundi_workbench::register_head(cx, "term:", crundi_workbench::KindHead::new()
        .size(|key, cx| crate::terms::find(cx, &crate::terms::id_of(key)).map(|p| crundi_workbench::TextSize {
            now: p.state.read(cx).font, base: crate::terms::FONT_BASE, lo: crate::terms::FONT_LO, hi: crate::terms::FONT_HI,
        })));
}
