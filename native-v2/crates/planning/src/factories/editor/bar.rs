//! The bar on top: the name, the save's state, undo; the narrow editor's bar below.

use super::*;

/// The bar on top: the name, the save state, undo.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Top { pub name: String, pub save: String, pub save_label: String, pub draft: bool, pub can_undo: bool, pub can_redo: bool, pub phone: bool, pub dry: bool }

/// The Issues tab's words, in the narrow editor's bar.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Foot { pub issues_label: String, pub issues_bad: bool }

pub(super) fn top_view(ed: &Top, _: &mut parts::P, _: &mut Window, _: &mut Context<parts::P>) -> AnyElement {
    let (phone, dry) = (ed.phone, ed.dry);
    let save_c = if ed.save == "conflict" || ed.save == "error" { T::red() } else if ed.draft { T::yellow() } else if ed.save == "saving" || ed.save == "dirty" { T::text_secondary() } else { T::text_muted() };
    let show_status = !phone || ed.save == "conflict" || ed.save == "error";
    let status = div().id("e-status").text_size(T::TEXT_11).text_color(save_c).child(format!("{}{}", ed.save_label, if ed.draft { " · draft" } else { "" }));
    let status = w::tip(status, if ed.draft { "Saved as a draft: fix the problems to run it" } else { "" });
    let top = div().w_full().flex().flex_none().items_center().gap(T::SP_6).px(T::SP_8).h(T::CONTROL + T::SP_10).bg(T::bg_secondary()).border_b_1().border_color(T::border())
        .child(w::icon_button("e-back", IconName::ArrowLeft, "Back").on_click(a0("e-back")))
        // .ff-name: the factory's settings.
        .child(w::ghost("e-name", if ed.name.is_empty() { "Untitled factory".to_string() } else { ed.name.clone() }).tooltip("Factory settings").on_click(a0("e-settings")))
        .when(show_status, |d| d.child(status))
        .when(ed.save == "conflict", |d| d.child(btn("e-reload", "Reload", None, "", true, false).on_click(a0("e-reload"))))
        .when(ed.save == "error", |d| d.child(btn("e-retry", "Retry", None, "", true, false).on_click(a0("e-save"))))
        .child(div().flex_1())
        .child(w::disabled(w::icon_button("e-undo", IconName::Undo2, "Undo (Ctrl+Z)"), !ed.can_undo || dry).on_click(a0("e-undo")))
        .child(w::disabled(w::icon_button("e-redo", IconName::Redo2, "Redo (Ctrl+Shift+Z)"), !ed.can_redo || dry).on_click(a0("e-redo")))
        .child(w::disabled(w::icon_button("e-tidy", IconName::LayoutGrid, "Tidy the layout"), dry).on_click(a0("e-tidy")))
        .child(w::icon_button("e-fit", IconName::Maximize, "Fit to screen").on_click(|_, _, cx| fact("cv-fit", "e", "", cx)));
    top.into_any_element()
}

pub(super) fn foot_view(u: &Foot, _: &mut parts::P, _: &mut Window, _: &mut Context<parts::P>) -> AnyElement {
    div().flex().flex_none().p(T::SP_4).bg(T::bg_secondary()).border_t_1().border_color(T::border())
        .child(div().flex_1().child(tab_strip("e-bar", &tab_list(true, &u.issues_label), None, true, u.issues_bad))).into_any_element()
}
