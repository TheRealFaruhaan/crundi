//! Homepool for this browser (VD showHp): the PC browser key, its networks and exits, the chats approved.

use super::{chk_row, row, scroll, DrawerBody};
use crate::drawer;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

/// The panel's body (under its head).
pub(super) fn body(this: &DrawerBody, _cx: &mut Context<DrawerBody>) -> AnyElement {
    use crate::hpdrawer as hp;
    let c = &this.c.hp;
    let note = |t: String| div().text_size(T::TEXT_12).text_color(T::text_muted()).child(t);
    let foot = super::foot();
    if !c.available {
        scroll(div().p(T::SP_12).child(note("Homepool is not available on this server.".into())).into_any_element())
    } else {
        let nets = |d: Div| c.nets.iter().enumerate().fold(d, |d, (n, (id, name, me, on))| {
            let id = id.clone();
            d.child(chk_row(("hp-net", n), true, *on, *me, name.clone(), if *me { "This PC is a node of this network, so its browser does not use it" } else { "" }, T::text_muted(), move |_| hp::toggle_net(&id)))
        });
        let mut d = div().flex().flex_col().px(T::SP_12).py(T::SP_8);
        if !c.has_key {
            d = d.child(note("Tabs can go out through your homepool networks: your home line, a friend\u{2019}s. This makes the PC browser key: you choose the networks it may use, and switch it off here or in Homepool \u{203a} Access at any time. Chats ask you before they use it.".into()));
            d = if c.nets.is_empty() { d.child(note("You have no homepool networks yet: make one in the Homepool tab.".into())) } else { nets(d) };
            d = d.child(row("hp-fb", true, c.fallback, "Leave from the server when no exit is up", "Off: with no node up, pages do not load (nothing leaves another way)", |_| hp::toggle_fallback()));
            let none = c.nets.is_empty();
            div().flex().flex_col().flex_1().min_h_0().child(scroll(d.into_any_element()))
                .child(foot.child(w::button("hp-cancel", "Cancel").on_click(|_, _, _| drawer::panel_close()))
                    .child(w::disabled(w::primary("hp-create", "Make the PC browser key"), none).on_click(|_, _, _| hp::save())))
                .into_any_element()
        } else {
            let refusal = !c.refusal.is_empty();
            d = d.child(chk_row("hp-on", true, c.on, false, "PC browser key on", if refusal { c.refusal.clone() } else { "Off: homepool tabs stop loading at once".into() }, if refusal { T::red() } else { T::text_muted() }, |_| hp::toggle_on()));
            d = d.child(note("Exits now (each network keeps one line, so its tabs keep one address):".into()));
            if c.exits.is_empty() { d = d.child(note("No networks.".into())); }
            for (name, text, up) in &c.exits {
                d = d.child(div().flex().items_center().gap(T::SP_8).py(T::SP_6).text_size(T::TEXT_13)
                    .child(div().text_color(T::text()).child(name.clone())).child(div().flex_1())
                    .child(div().text_size(T::TEXT_12).text_color(if *up { T::green() } else { T::red() }).child(text.clone())));
            }
            d = d.child(div().mt(T::SP_12).child(note("Networks it may use:".into())));
            d = nets(d);
            d = d.child(row("hp-fb", true, c.fallback, "Leave from the server when no exit is up", "", |_| hp::toggle_fallback()));
            d = d.child(div().mt(T::SP_12).child(note("Chats you approved (others ask you first; their requests are in Homepool \u{203a} Requests):".into())));
            if c.approvals.is_empty() { d = d.child(note("None yet.".into())); }
            for (n, (chat, project, label, under)) in c.approvals.iter().enumerate() {
                let (ch, pr) = (chat.clone(), project.clone());
                d = d.child(div().flex().items_center().gap(T::SP_8).py(T::SP_6).text_size(T::TEXT_13)
                    .child(div().text_color(T::text()).child(label.clone()))
                    .when(!under.is_empty(), |d| d.child(div().text_size(T::TEXT_11).text_color(T::text_muted()).child(under.clone())))
                    .child(div().flex_1())
                    .child(w::button(("hp-rm", n), "Remove").on_click(move |_, _, _| hp::revoke(&ch, &pr))));
            }
            div().flex().flex_col().flex_1().min_h_0().child(scroll(d.into_any_element()))
                .child(foot.child(w::button("hp-close", "Close").on_click(|_, _, _| drawer::panel_close()))
                    .child(w::primary("hp-save", "Save").on_click(|_, _, _| hp::save())))
                .into_any_element()
        }
    }
}
