use super::*;
use crate::settings::{open, tests::tab};
use core::prelude::v1::test;

#[test]
fn four_to_eight_digits() {
    for ok in ["1234", "00000000"] { assert_eq!(wrong(ok), "", "{ok}"); }
    for no in ["", "123", "123456789", "12a4", "12 34", "\u{0661}\u{0662}\u{0663}\u{0664}"] { assert_eq!(wrong(no), "4 to 8 digits", "{no}"); }
}

#[test]
fn the_locks_line() {
    assert_eq!(lock_line(false, &json!({ "on": false })), "Set a PIN first");
    assert_eq!(lock_line(true, &json!({ "on": false })), "Unlocked");
    assert_eq!(lock_line(true, &json!({ "on": true, "mode": "full" })), "Locked");
    assert_eq!(lock_line(true, &json!({ "on": true, "mode": "visible", "since": 0 })), "Locked, screen visible");
    let since = chrono::Local::now().timestamp_millis();
    assert_eq!(lock_line(true, &json!({ "on": true, "mode": "visible", "since": since })), format!("Locked since {}, screen visible", chrono::Local::now().format("%H:%M")));
    assert_eq!([1., 30., 60.].map(after), ["1 min", "30 min", "1 hour"]);
}

/// A refusal in the form's own words, 423 where the server gave none too.
#[test]
fn what_the_server_says_to_a_pin() {
    assert_eq!(refusal(&ApiError::Status(400, "The PIN is 4 to 8 digits".into())), "The PIN is 4 to 8 digits");
    assert_eq!(refusal(&ApiError::Status(423, "The PIN cannot change while kid mode is on".into())), "The PIN cannot change while kid mode is on");
    assert_eq!(refusal(&ApiError::Status(423, String::new())), "Kid mode is on: end it to change the PIN");
}

fn page(cx: &mut TestAppContext, lock: Value) -> (Entity<Pin>, &mut VisualTestContext) {
    let (_, cx) = tab(cx, 1000.);
    cx.update(|_, cx| { frame::learn(cx, |k| k.kid = json!({ "ok": true, "pinSet": true })); open("pin", cx); });
    cx.run_until_parked();
    let e = cx.update(|window, cx| {
        let know = frame::know_ent(cx);
        let _ = window;
        cx.new(|cx| Pin { hold: Hold::new("the PIN"), set: true, lock, _sub: cx.observe(&know, |_, _, cx| cx.notify()) })
    });
    (e, cx)
}

/// What a phone or another PC did is here at once, and an equal word draws nothing.
#[gpui::test]
fn the_lock_as_the_server_tells_it(cx: &mut TestAppContext) {
    let (e, cx) = page(cx, json!({ "on": false, "auto": { "on": false, "minutes": 10, "mode": "full" }, "autoMinutes": [1, 5, 10] }));
    let n = std::rc::Rc::new(std::cell::Cell::new(0));
    cx.update(|_, cx| { let n = n.clone(); cx.observe(&e, move |_, _| n.set(n.get() + 1)).detach(); });
    let v = View(e.clone());
    let told = json!({ "on": true, "mode": "visible", "since": 5, "by": "phone", "pinSet": true, "auto": { "on": true, "minutes": 5, "mode": "visible" } });
    cx.update(|_, cx| v.event(&AreaEvent::Server("pc-lock", &told), cx));
    cx.update(|_, cx| v.event(&AreaEvent::Ws("pc-lock", &json!({ "type": "pc-lock", "lock": told })), cx));
    assert_eq!(n.get(), 1);
    let s = cx.update(|_, cx| v.state(cx));
    assert_eq!((&s["locked"], &s["auto"]["minutes"], &s["auto"]["mode"]), (&json!(true), &json!("5"), &json!("visible")));
}

/// The PIN goes from the form to the server: the driver hears only that there is one.
#[gpui::test]
fn a_pin_is_not_told(cx: &mut TestAppContext) {
    let (e, cx) = page(cx, Value::Null);
    let v = View(e);
    assert!(cx.update(|window, cx| v.act("pin", &[], window, cx)));
    let form = |cx: &mut VisualTestContext| { cx.run_until_parked(); cx.update(|_, cx| v.state(cx)["form"].clone()) };
    assert_eq!((form(cx)["title"].as_str(), form(cx)["waits"].as_bool()), (Some("Change the PIN"), Some(true)));
    let args = |a: &str, b: &str| [a.to_string(), b.to_string()];
    cx.update(|window, cx| v.act("form", &args("pin", "481"), window, cx));
    assert_eq!((&form(cx)["errors"]["pin"], &form(cx)["waits"]), (&json!("4 to 8 digits"), &json!(true)));
    cx.update(|window, cx| v.act("form", &args("pin", "48162"), window, cx));
    let s = form(cx);
    assert_eq!((&s["fields"]["pin"], &s["waits"]), (&json!(true), &json!(false)));
    assert!(!cx.update(|_, cx| v.state(cx)).to_string().contains("48162"));
}

/// While kid mode runs the PIN stands as it is.
#[gpui::test]
fn no_change_in_kid_mode(cx: &mut TestAppContext) {
    let (e, cx) = page(cx, Value::Null);
    cx.update(|window, cx| { frame::learn(cx, |k| k.kid = json!({ "ok": true, "on": true, "pinSet": true })); View(e.clone()).act("pin", &[], window, cx); });
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| View(e.clone()).state(cx)["form"].clone()), Value::Null);
}
