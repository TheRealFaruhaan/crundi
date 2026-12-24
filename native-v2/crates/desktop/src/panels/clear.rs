//! Clear browsing data (VD showClear): every site or one, what to clear.

use super::{row, scroll, DrawerBody};
use crate::drawer;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;

/// The panel's body (under its head).
pub(super) fn body(this: &DrawerBody, _cx: &mut Context<DrawerBody>) -> AnyElement {
    let c = &this.c.clr;
    let set = |f: fn(&mut drawer::Clear, bool)| move |on: bool| { drawer::with(|d| f(&mut d.clr, on)); drawer::render(); };
    let body = scroll(div().flex().flex_col().px(T::SP_12).py(T::SP_8)
        .child(row("clr-all", false, !c.site_only, "Every site", "", |_| { drawer::with(|d| d.clr.site_only = false); drawer::render(); }))
        .child(row("clr-site", false, c.site_only, "Only this site", "Its subdomains too", |_| { drawer::with(|d| d.clr.site_only = true); drawer::render(); }))
        .child(w::input(&this.site))
        .child(row("clr-history", true, c.history, "Browsing history", "Every address visited, and each tab’s back and forward list", set(|c, on| c.history = on)))
        .child(row("clr-cookies", true, c.cookies, "Cookies and site data", "Logins, local storage, databases, service workers. Signs you out of sites.", set(|c, on| c.cookies = on)))
        .child(row("clr-cache", true, c.cache, "Cached images and files", "Pages load again from the network", set(|c, on| c.cache = on)))
        .child(row("clr-passwords", true, c.passwords, "Saved passwords", "Every saved login, on every site (not limited to one site)", set(|c, on| c.passwords = on)))
        .child(div().my(T::SP_8).mx(T::SP_2).text_size(T::TEXT_12).text_color(T::text_muted()).child("For this computer’s browser: every tab in every project, on every network. Open tabs stay open. For one site, the back and forward lists are left as they are."))
        .into_any_element());
    div().flex().flex_col().flex_1().min_h_0().child(body)
        .child(div().flex().flex_none().justify_end().gap(T::SP_8).px(T::SP_12).py(T::SP_10).border_t_1().border_color(T::border())
            .child(w::button("clr-cancel", "Cancel").on_click(|_, _, _| drawer::panel_close()))
            .child(w::danger("clr-run", "Clear").on_click(|_, _, _| drawer::clear_run())))
        .into_any_element()
}
