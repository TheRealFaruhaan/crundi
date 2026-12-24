//! A run's screen in the Factories tab (section 9): its entries. The state is
//! `run/page.rs`, the words `run/say.rs`, the bar and the lines `run/bar.rs`,
//! the layout with the canvas and the chats `follow.rs`, its other side
//! `detail.rs`; the Director's chat's cards `run/band.rs`.

pub(super) mod band;
pub(super) mod bar;
pub(super) mod page;
pub(super) mod say;
pub(super) mod sizes;
#[cfg(test)]
mod tests;

pub(super) use super::follow::RunView;
pub use page::Page;
use super::{answers::s, cards::Card, list, run_store, store};
use crundi_core::flow::live;
use gpui::*;
use page::{Do, View};
use serde_json::{json, Value};

/// Open a run in the Factories tab, wherever the person is; `at`: with the
/// Director's chat at that card. A factory in the editor with unsaved changes
/// is asked about first (`editor::leave`).
#[allow(dead_code)] // (Nobody outside asks for a card yet: the Inbox and the notifications name only the run.)
pub(crate) fn open(id: &str, at: Option<Card>, cx: &mut App) { list::open_run_at(id, at, cx); }

/// The run on show in the tab.
pub(super) fn page(cx: &mut App) -> Option<Entity<Page>> { store::handles(cx).run }
pub(super) fn with_page(cx: &mut App, f: impl FnOnce(&mut Page, &mut Context<Page>)) { if let Some(p) = page(cx) { p.update(cx, f); } }

/// Put a run on show in the tab (again: as it was left), and read it.
pub(super) fn show(id: &str, at: Option<Card>, cx: &mut App) {
    let p = match page(cx).filter(|p| p.read(cx).id == id) {
        Some(p) => { if let Some(c) = at { p.update(cx, |p, cx| p.open_chat(Some(&c.0), cx)); } p }
        None => {
            close(cx);
            let project = project_of(id, cx);
            let p = Page::new(id, &project, at, cx);
            cx.global_mut::<store::Handles>().run = Some(p.clone());
            p
        }
    };
    let run = p.read(cx).run.clone();
    run_store::read(&run, false, cx);
}
/// Its project, as a list or the state says it ("" when neither does: the run's own answer says it).
fn project_of(id: &str, cx: &mut App) -> String {
    let h = store::handles(cx);
    let of = |l: &[Value]| l.iter().find(|r| s(r, "id") == id).map(|r| s(r, "project")).filter(|p| !p.is_empty());
    let all = h.lists.read(cx).runs.as_ref().and_then(|l| of(l));
    all.or_else(|| of(&h.place.read(cx).state_runs)).unwrap_or_default().to_lowercase()
}

/// The tab leaves it.
pub(super) fn close(cx: &mut App) {
    store::handles(cx);
    if let Some(p) = cx.global_mut::<store::Handles>().run.take() { page::left(&p, cx); }
}

/// The run holds its project.
pub(super) fn going(run: &Value) -> bool { live::active(&s(run, "status")) }

/// The driver's "factories-run <what> <words…>" (test/planning/factory-run.mjs):
/// live, detail, at <n>, now, step <id>, press <id>, open <id>, esc-step,
/// need, pause, resume, stop, recover, pause-finish, pause-now, pop-close, folds <open|close>,
/// chat <show|hide|width <n>|pin|unpin>, talk <chat> <name>, back, head <what> <words> (of the chat on show),
/// and Detail's: filter <n>, dept <id>, whole <row>, jump <n>, limits <…>, say <…>, finish <…>, diff <…>.
pub(super) fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    if name != "run" { return None; }
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let Some(p) = page(cx) else { return Some(json!({ "error": "no run" })) };
    let view = super::tab_run(cx);
    let done = json!({ "ok": true });
    if a(0) == "head" {
        let Some(t) = view.as_ref().and_then(|v| v.read(cx).talk()) else { return Some(json!({ "error": "no chat" })) };
        return Some(json!({ "ok": t.update(cx, |t, cx| t.drive(&a(1), &a(2), window, cx)) }));
    }
    if a(0) == "place" {
        let at = view.as_ref().and_then(|v| v.read(cx).canvas()).and_then(|c| c.read(cx).place_of(&a(1), &a(2), cx));
        return Some(at.map_or(json!({ "error": "not there" }), |p| json!({ "x": f32::from(p.x), "y": f32::from(p.y) })));
    }
    let detail = view.and_then(|v| v.read(cx).detail());
    if let Some(r) = detail.and_then(|d| d.update(cx, |d, cx| d.drive(&a(0), &a(1), &a(2), window, cx))) { return Some(r); }
    p.update(cx, |p, cx| {
        match a(0).as_str() {
            "live" => p.show(View::Live, cx),
            "detail" => p.show(View::Detail, cx),
            "at" => p.go(a(1).parse().unwrap_or(1), cx),
            "now" => p.back_to_live(cx),
            "step" => cx.emit(Do::Step(a(1))),
            "press" => p.press_step(&a(1), cx),
            "open" => p.open_step(&a(1), cx),
            "need" => { let need = p.parts.lines.read(cx).get().need.clone(); if let Some((act, _)) = need.and_then(|n| n.act) { p.need(act, cx); } }
            "pause" => cx.emit(Do::Press(run_store::Control::Pause)),
            "resume" => cx.emit(Do::Press(run_store::Control::Resume)),
            "recover" => cx.emit(Do::Press(run_store::Control::Recover)),
            "stop" => cx.emit(Do::Stop),
            "pause-finish" => cx.emit(Do::Choice("finish")),
            "pause-now" => cx.emit(Do::Choice("now")),
            "pop-close" => cx.emit(Do::Choice("close")),
            "folds" => cx.emit(Do::FoldAll(a(1) == "close")),
            "chat" => match a(1).as_str() { "show" => p.open_chat(None, cx), "hide" => p.hide_chat(true, cx), "width" => p.chat_width(px(a(2).parse().unwrap_or(420.)), cx), x => p.pin_chat(x == "pin", cx) },
            "talk" => p.open_talk(&a(1), &a(2), cx),
            "back" => p.close_talk(cx),
            "diff-close" => p.set_diff(None, cx),
            x => return if p.detail_drive(x, &a(1), &a(2), cx) { done } else { json!({ "error": format!("unknown: {x}") }) },
        }
        done
    }).into()
}

/// The run's part of the area's state (`viewer`; null with none on show).
pub(super) fn state(out: &mut Value, cx: &mut App) {
    let Some(p) = page(cx) else { return };
    let mut v = p.read(cx).state(cx);
    if let Some(x) = super::tab_run(cx) { v["shown"] = x.read(cx).state(cx); }
    out["viewer"] = v;
}
