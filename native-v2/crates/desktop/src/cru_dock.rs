//! Cru's form of the moment and her docked column (redesign-8-3.md 3.3, 6.1; the web's cruFormNow, cruRefit, cruOnDock,
//! cruShowFrames). The form comes from crundi_core::cru_forms on every change that may move her: she opened, the dock
//! button, the drawer opened, closed or resized, the rail folded, the window resized. Docked, the shell draws her in its
//! column at the window's right edge, after the drawer (the web's #shl-cru-dock); floating, she is the top overlay
//! (`CruLayer`). One entity, `CruScreen`, drawn in one place at a time.
//!
//! The choice and the docked width are this device's, under the web's names (crundi_cru_dock, crundi_cru_w; cru.json):
//! a docked Cru with no room floats and keeps the choice, and docks again when there is room.

use crate::{cru, cru_kid, cru_ui::CruScreen, pclock};
use crundi_core::cru_forms::{self, CruForm, Form, Why};
use gpui::*;
use std::rc::Rc;

/// The top overlay: floating Cru, nothing while she is docked (then the shell's column draws her).
pub struct CruLayer(pub Entity<CruScreen>);

impl Render for CruLayer {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        if docked() { return div().into_any_element(); }
        self.0.clone().into_any_element()
    }
}

/// Cru is docked at the moment.
pub fn docked() -> bool { cru::with(|c| c.open && c.form == Form::Dock) }

/// The form she would take now, open or not: the PC lock and the kid screen float her (cruFormNow), else the rule.
/// Docked, the width is the column's as it is (a drag not yet let go included).
pub fn form_now(window: &Window, cx: &App) -> CruForm {
    let (dock, w) = cru::with(|c| (c.dock, c.dock_w));
    let w = crundi_shell::cru_column_width(cx).map(|p| f32::from(p) as f64).or(w);
    if pclock::on() || cru_kid::on() { return CruForm { form: Form::Float, why: Why::None, width: w.unwrap_or(cru_forms::DOCK_W) }; }
    let mut i = crundi_shell::cru_room(window, cx);
    i.dock = dock;
    i.cru = w;
    cru_forms::cru_form(&i)
}

/// Find her form again and, when it changed, move her (no animation): the shell's column, the overlay, the screen.
pub fn refit(window: &mut Window, cx: &mut App) {
    let Some(v) = crate::views(cx) else { return };
    let open = cru::with(|c| c.open);
    let f = form_now(window, cx);
    let (form, why) = if open { (f.form, f.why) } else { (Form::Float, Why::None) };
    let changed = cru::with(|c| { let ch = c.form != form || c.why != why; c.form = form; c.why = why; ch });
    let col = (open && form == Form::Dock).then(|| crundi_shell::CruColumn {
        width: px(f.width as f32),
        view: v.cru.clone().into(),
        kept: Rc::new(|w: Pixels, _: &mut App| cru::keep_dock_w(f32::from(w) as f64)),
    });
    crundi_shell::set_cru_column(cx, col);
    // The mark's 1 px ring while she floats from it (the web's is-float); none docked.
    crundi_shell::set_cru_float(cx, open && form == Form::Float && !cru_kid::on());
    if changed {
        if let Some(l) = layer(cx) { l.update(cx, |_, cx| cx.notify()); }
        v.cru.update(cx, |s, cx| s.form_changed(window, cx));
        cru::render();
    }
}

/// The dock button (cruOnDock): the choice kept on this device, then she goes where she now belongs. Unavailable (too
/// narrow) it does nothing, as the web's aria-disabled button.
pub fn toggle(window: &mut Window, cx: &mut App) {
    let (form, why) = cru::with(|c| (c.form, c.why));
    if form != Form::Dock && why != Why::None { return; }
    cru::set_dock(form != Form::Dock);
    refit(window, cx);
}

/// The dock button's icon and words (dockButton): "Float" while docked; else "Dock as a side panel", or while there is
/// no room its reason, unavailable.
pub fn button(form: Form, why: Why) -> (crundi_theme::Ico, &'static str, bool) {
    if form == Form::Dock { return (crundi_theme::Ico::Float, "Float", true); }
    if why != Why::None { return (crundi_theme::Ico::Dock, why.dock_why(), false); }
    (crundi_theme::Ico::Dock, "Dock as a side panel", true)
}

struct LayerHandle(Entity<CruLayer>);
impl Global for LayerHandle {}
pub fn set_layer(cx: &mut App, l: Entity<CruLayer>) { cx.set_global(LayerHandle(l)); }
fn layer(cx: &App) -> Option<Entity<CruLayer>> { cx.try_global::<LayerHandle>().map(|h| h.0.clone()) }

#[cfg(test)]
mod tests {
    use super::button;
    use crundi_core::cru_forms::{Form, Why};

    #[test]
    fn the_dock_button_says_the_webs_words() {
        assert_eq!(button(Form::Dock, Why::None).1, "Float");
        assert_eq!(button(Form::Float, Why::None).1, "Dock as a side panel");
        assert_eq!(button(Form::Float, Why::Narrow), (crundi_theme::Ico::Dock, "Too narrow to dock", false));
        assert_eq!(button(Form::Float, Why::Browser).1, "Too narrow to dock beside the browser");
    }
}
