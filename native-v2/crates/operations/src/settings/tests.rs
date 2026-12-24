//! Settings' frame, with no server.

use super::{frame, legacy, on_signed_out, open, pages::{self, PAGES}};
use core::prelude::v1::test;
use gpui::*;
use std::{cell::Cell, rc::Rc};

pub(super) struct Host(AnyView, Pixels);
impl Render for Host { fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().w(self.1).h(px(600.)).flex().flex_col().child(self.0.clone()) } }

/// The tab in a window, `w` wide.
pub(super) fn tab(cx: &mut TestAppContext, w: f32) -> (Entity<Host>, &mut VisualTestContext) {
    cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crundi_widgets::init(cx); });
    let v = cx.update(|cx| AnyView::from(frame::ent(cx)));
    let (h, cx) = cx.add_window_view(move |_, _| Host(v, px(w)));
    cx.run_until_parked();
    (h, cx)
}
fn on(cx: &mut VisualTestContext) -> Option<&'static str> { cx.run_until_parked(); cx.update(|_, cx| frame::on_show(cx)) }

#[gpui::test]
fn beside_the_list_the_first_page_is_open_and_alone_the_list(cx: &mut TestAppContext) {
    let (h, cx) = tab(cx, 1000.);
    assert_eq!(on(cx), Some("server"));
    h.update(cx, |h, cx| { h.1 = px(500.); cx.notify(); });
    assert_eq!(on(cx), Some("server"), "made narrow, the page stays");
    assert!(cx.update(|window, cx| frame::back(window, cx)));
    assert_eq!(on(cx), None);
    assert!(!cx.update(|window, cx| frame::back(window, cx)), "the list has nowhere to go back to");
    h.update(cx, |h, cx| { h.1 = px(1000.); cx.notify(); });
    assert_eq!(on(cx), Some("server"), "made wide with nothing open");
}

/// Every name opens its page, the old sections' too; one that is not there
/// yet waits until it is known, and gives way when it is known that it is not.
#[gpui::test]
fn a_page_opens_by_its_new_and_its_old_name(cx: &mut TestAppContext) {
    let (_, cx) = tab(cx, 1000.);
    for name in PAGES.iter().map(|p| p.id).chain(pages::OLD.iter().map(|o| o.0)) {
        let p = pages::named(name).unwrap();
        if p.act.is_some() || !cx.update(|_, cx| (p.when)(cx)) { continue; }
        assert!(cx.update(|_, cx| open(name, cx)), "{name}");
        assert_eq!(on(cx), Some(p.id), "{name}");
    }
    assert!(!cx.update(|_, cx| open("nothing-such", cx)));
    cx.update(|_, cx| { open("server", cx); });
    on(cx);
    cx.update(|_, cx| { open("pin", cx); });
    assert_eq!(cx.update(|_, cx| { let f = frame::state(cx); f["page"].clone() }), "server", "not known yet: what was open stays");
    cx.update(|_, cx| frame::learn(cx, |k| k.kid = serde_json::json!({ "ok": true, "pinSet": true })));
    assert_eq!(on(cx), Some("pin"));
}

/// Something typed and not saved: Stay keeps the page and the words, Leave
/// goes and the words are those that are saved.
#[gpui::test]
fn leaving_with_a_change_asks(cx: &mut TestAppContext) {
    let (_, cx) = tab(cx, 1000.);
    cx.update(|window, cx| { frame::go(Some("config"), window, cx); legacy::type_into("web-port", "4000", cx); });
    assert_eq!(on(cx), Some("config"));
    let answer = |yes: bool, cx: &mut VisualTestContext| { cx.update(|window, cx| frame::go(Some("prompt"), window, cx)); cx.run_until_parked(); assert!(cx.update(|window, cx| crundi_widgets::ask_answer(yes, None, window, cx)), "it asks"); on(cx) };
    assert_eq!(answer(false, cx), Some("config"));
    assert_eq!(cx.update(|_, cx| legacy::typed("web-port", cx)), "4000");
    assert_eq!(answer(true, cx), Some("prompt"));
    assert_eq!(cx.update(|_, cx| legacy::typed("web-port", cx)), "");
    cx.update(|window, cx| frame::go(Some("config"), window, cx));
    assert_eq!(on(cx), Some("config"), "nothing changed: no question");
}

/// What the list knows draws it again only when it is something new, and is
/// forgotten with the sign-in, but for this app's own update.
#[gpui::test]
fn the_list_draws_only_news(cx: &mut TestAppContext) {
    let n = Rc::new(Cell::new(0));
    cx.update(|cx| { let (n, e) = (n.clone(), frame::know_ent(cx)); cx.observe(&e, move |_, _| n.set(n.get() + 1)).detach(); });
    let u = serde_json::json!({ "available": true, "version": "1.24.0" });
    let news = |id: &str, cx: &App| (pages::page(id).unwrap().news)(cx).map(|s| s.to_string());
    cx.update(|cx| super::set_update_state(cx, &u));
    cx.update(|cx| super::set_update_state(cx, &u));
    assert_eq!(n.get(), 1);
    cx.update(|cx| {
        assert_eq!(news("device", cx).as_deref(), Some("1.24.0 of the app is available"));
        frame::learn(cx, |k| { k.kid = serde_json::json!({ "on": true }); k.server = serde_json::json!({ "available": true, "blocker": "No room", "latest": "1.24.0" }); });
        assert_eq!(news("kid", cx).as_deref(), Some("On now"));
        assert_eq!(news("pin", cx).as_deref(), Some("Not set"));
        assert_eq!(news("server", cx).as_deref(), Some("1.24.0 is available"));
        on_signed_out(cx);
        assert_eq!((news("kid", cx), news("server", cx)), (None, None));
        assert!(news("device", cx).is_some());
    });
}

