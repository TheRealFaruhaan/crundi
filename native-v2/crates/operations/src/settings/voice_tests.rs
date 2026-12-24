//! Cru's page, with no server.

use super::*;
use crate::settings::tests::tab;
use core::prelude::v1::test;

fn some() -> Value {
    json!({ "ok": true, "brain": "api", "model": "m2", "effort": "high", "efforts": ["low", "high"], "models": [{ "id": "m1", "label": "Claude One", "efforts": ["low"] }, { "id": "m2", "label": "Claude Two" }],
        "speechRate": 1, "volume": 63, "pauseMs": 2000, "cliIdleMinutes": 30, "screenCloseSeconds": 90, "ttsVoice": "", "adminMode": false, "away": { "on": true, "allow": ["services"] },
        "awayClasses": [{ "id": "services", "label": "Services" }, { "id": "kanban", "label": "Kanban" }], "monthlyLimitUsd": 20, "billingDay": 5, "deepgramLimitUsd": 100000, "deepgramBillingDay": 1, "anthropicKeySet": true })
}

fn page(cx: &mut TestAppContext) -> (View, &mut VisualTestContext) {
    let (_, cx) = tab(cx, 1000.);
    let e = cx.update(|window, cx| cx.new(|cx| Voice::new(window, cx)));
    cx.update(|_, cx| { e.update(cx, |p, cx| { p.take(&some()); p.hold.read = kit::Read::Ready; cx.notify(); }); fill(&e.downgrade(), cx); });
    cx.run_until_parked();
    (View(e), cx)
}
fn act(v: &View, cx: &mut VisualTestContext, name: &str, a: &[&str]) -> bool {
    let a: Vec<String> = a.iter().map(|s| s.to_string()).collect();
    let r = cx.update(|window, cx| v.act(name, &a, window, cx));
    cx.run_until_parked();
    r
}

/// The limits as they stand; one that is wrong is said under its row and the page still asks when it is left.
#[gpui::test]
fn limits_as_they_are_typed(cx: &mut TestAppContext) {
    let (v, cx) = page(cx);
    let st = |cx: &mut VisualTestContext| cx.update(|_, cx| v.state(cx));
    assert_eq!((&st(cx)["limits"], &st(cx)["dirty"]), (&json!(["20", "5", "", "1"]), &json!(false)));
    assert!(act(&v, cx, "field", &["monthlyLimitUsd", "plenty"]) && act(&v, cx, "field", &["billingDay", "44"]));
    assert_eq!(st(cx)["dirty"], true);
    act(&v, cx, "save-limits", &[]);
    assert_eq!(st(cx)["wrong"], json!(["Enter a number", "Enter a day, 1 to 31", "", ""]));
    cx.update(|_, cx| v.forget(cx));
    cx.run_until_parked();
    assert_eq!((&st(cx)["limits"], &st(cx)["dirty"], &st(cx)["wrong"]), (&json!(["20", "5", "", "1"]), &json!(false), &json!(["", "", "", ""])));
}

/// Saving keys sends keys alone, and what comes back leaves a limit that is being typed.
#[gpui::test]
fn keys_leave_the_limits(cx: &mut TestAppContext) {
    assert_eq!(Value::Object(keys_body([String::new(), "dg".into(), String::new()])), json!({ "deepgramKey": "dg" }));
    let (v, cx) = page(cx);
    act(&v, cx, "field", &["deepgramLimitUsd", "7"]);
    cx.update(|_, cx| { v.0.update(cx, |p, _| { p.take(&json!({ "ok": true, "deepgramKeySet": true, "monthlyLimitUsd": 25 })); }); fill(&v.0.downgrade(), cx); });
    cx.run_until_parked();
    let st = cx.update(|_, cx| v.state(cx));
    assert_eq!((&st["limits"], &st["dirty"]), (&json!(["25", "5", "7", "1"]), &json!(true)));
    assert_eq!(st["keys"], json!([true, true, false]));
}

/// The rows' words, and a value that is no choice.
#[gpui::test]
fn the_rows(cx: &mut TestAppContext) {
    assert_eq!([secs(45.), secs(60.), secs(90.), secs(120.)], ["45 seconds", "1 minute", "1 min 30 s", "2 minutes"]);
    assert_eq!([speed(1.), speed(1.15), effort("xhigh"), effort("new")], ["Normal", "1.15x", "Extra high", "new"]);
    let g = json!({ "brain": "claude-code", "model": "m1", "turns": 1, "failed": 2, "p90Ms": 9120, "medianMs": 3050, "cacheReadShare": 0.876, "costPerTurnUsd": 0.0123 });
    assert_eq!(compared(&g, &arr(&some(), "models")), ("Claude Code, One".into(), "1 turn, 2 failed, up to 9.1 s, 88% cached".into(), "3.0 s, $0.0123".into()));
    let (v, cx) = page(cx);
    let st = cx.update(|_, cx| v.state(cx));
    assert_eq!((&st["volume"], &st["allow"], &st["voice"], &st["wakes"]["shown"], &st["speaker"]["shown"]), (&json!("63"), &json!(["services"]), &json!(voices::OWN), &json!(false), &json!(false)));
}

/// A step further in has its name; leaving the page closes it.
#[gpui::test]
fn the_voices_are_a_step_further_in(cx: &mut TestAppContext) {
    let (v, cx) = page(cx);
    assert!(!act(&v, cx, "use", &["x"]), "only there");
    assert!(act(&v, cx, "voices", &[]));
    assert_eq!(cx.update(|_, cx| v.step(cx)), Some("Voice".into()));
    act(&v, cx, "male", &["true"]);
    assert_eq!(cx.update(|_, cx| v.state(cx)["voices"]["male"].clone()), true);
    cx.update(|window, cx| v.up(window, cx));
    assert_eq!(cx.update(|_, cx| v.step(cx)), None);
}

/// Push to talk takes the next keys; Esc keeps the old ones.
#[gpui::test]
fn the_talk_key_is_taken(cx: &mut TestAppContext) {
    let (v, cx) = page(cx);
    act(&v, cx, "ptt", &[]);
    assert_eq!(cx.update(|_, cx| v.state(cx)["taking"].clone()), true);
    cx.update(|_, cx| v.left(cx));
    assert_eq!(cx.update(|_, cx| v.state(cx)["taking"].clone()), false);
}
