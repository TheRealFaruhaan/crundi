//! Saved passwords (VD showPasswords): each login, shown with the PIN, deleted; the sites never offered.

use super::{scroll, DrawerBody};
use crate::passwords as pw;
use crundi_theme::{IconName, Ico, T};
use crundi_widgets as w;
use gpui::*;

/// The panel's body (under its head).
pub(super) fn body(this: &DrawerBody, _cx: &mut Context<DrawerBody>) -> AnyElement {
    let c = &this.c;
    let mut d = div().flex().flex_col().gap(T::SP_8).p(T::SP_12);
    if !c.pw_ok && !c.pw_reason.is_empty() { d = d.child(w::notice("pw-off", w::Tone::Warn, c.pw_reason.clone())); }
    d = d.child(div().text_size(T::TEXT_12).text_color(T::text_muted()).child("Kept on this computer only, encrypted for your account on it, as Chrome keeps them. Filling needs no PIN; showing one does. Chats can never read them."));
    // The PIN row (.brd-pinrow): under the note, over the list, while a Show waits for it.
    if c.pin_for.is_some() {
        let pin = this.pin.clone();
        d = d.child(div().flex().items_center().gap(T::SP_8).my(T::SP_8)
            .child(div().flex_none().w(px(140.)).child(w::input(&this.pin)))
            .child(w::primary("pw-unlock", "Unlock").on_click(move |_, _, cx| pw::unlock(&pin.read(cx).value()))));
    }
    if c.pw_rows.is_empty() { d = d.child(w::empty_state("No saved passwords yet").icon(Ico::Lock).body("Sign in to a site in a drawer tab and choose Save.")); }
    for (n, (id, user, host)) in c.pw_rows.iter().enumerate() {
        let shown = c.revealed.iter().find(|r| &r.0 == id).map(|r| r.1.clone());
        let (i1, i2) = (id.clone(), id.clone());
        d = d.child(div().flex().items_center().gap(T::SP_8).py(T::SP_6).px(T::SP_2).border_b_1().border_color(T::border())
            .child(div().flex().flex_col().flex_1().min_w_0()
                .child(div().truncate().text_size(T::TEXT_13).text_color(T::text()).child(if user.is_empty() { "(no username)".to_string() } else { user.clone() }))
                .child(div().truncate().font_family(T::MONO).text_size(T::TEXT_11).text_color(T::text_muted()).child(host.clone())))
            .child(div().px(T::SP_6).py(T::SP_2).rounded(T::R_CHIP).bg(T::bg()).font_family(T::MONO).text_size(T::TEXT_12).text_color(T::text()).child(shown.clone().unwrap_or_else(|| "••••••••".into())))
            .child(if shown.is_some() { w::icon_button(("pw-show", n), IconName::EyeOff, "Hide") } else { w::icon_button(("pw-show", n), IconName::Eye, "Show") }.on_click(move |_, _, _| pw::show(&i1)))
            .child(w::icon_button(("pw-del", n), IconName::Trash, "Delete").on_click(move |_, _, _| pw::remove(&i2))));
    }
    if !c.pw_never.is_empty() {
        d = d.child(div().pt(T::SP_8).text_size(T::TEXT_12).text_color(T::text_secondary()).child("Never offered for"));
        for (n, o) in c.pw_never.iter().enumerate() {
            let o2 = o.clone();
            d = d.child(div().flex().items_center().gap(T::SP_8)
                .child(div().flex_1().truncate().text_size(T::TEXT_13).text_color(T::text()).child(o.split("://").nth(1).unwrap_or(o).to_string()))
                .child(w::button(("pw-unnever", n), "Remove").on_click(move |_, _, _| pw::unnever(&o2))));
        }
    }
    scroll(d.into_any_element())
}
