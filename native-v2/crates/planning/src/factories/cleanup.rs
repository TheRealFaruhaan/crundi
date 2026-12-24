//! Cleanup (`openCleanup`): what merged, discarded and stopped runs left
//! behind, the choice of what goes, and after how many days it goes by
//! itself. A form of its own over the window.

use super::list::{answered, ask, list_in};
use super::answers::{self, arr, n, s};
use super::sizes as z;
use super::start::{self, frame, put_up, words, Sheet};
use super::store::{self, did, send, Said};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::collections::HashSet;

const AT: &str = "/api/factory-cleanup";
const INTRO: &str = "Merging and discarding clean up after themselves. What is listed here was kept: stopped runs, kept branches, and folders no run knows about. Nothing is deleted unless you choose to.";
const DAYS_MAX: i64 = 365;

/// The leftovers, over what is on show.
pub(super) fn open(cx: &mut App) {
    if is_open(cx) { return; }
    let f = cx.new(|cx| Form { items: None, failed: String::new(), picks: HashSet::new(), days: 0, box_: None, working: false, turn: 0, trap: cx.focus_handle() });
    start::forms(cx, |d| d.cleanup = Some(f.clone()));
    f.update(cx, |f, cx| f.load(cx));
    store::window(cx, move |window, cx| { let back = window.focused(cx); put_up(&f, T::FORM_W_WIDE, back, window, cx); });
}
pub(super) fn is_open(cx: &mut App) -> bool { start::forms(cx, |d| d.cleanup.is_some()) }
pub(super) fn shut(cx: &mut App) { if start::forms(cx, |d| d.cleanup.take()).is_some() { start::close_layer(cx); } }

pub struct Form {
    items: Option<Vec<Value>>,
    failed: String,
    picks: HashSet<String>,
    /// After how many days they go by themselves, as the server has it.
    days: i64,
    box_: Option<(Entity<w::InputState>, Subscription)>,
    working: bool,
    turn: u64,
    trap: FocusHandle,
}

impl Sheet for Form {
    fn keys(&self) -> FocusHandle { self.trap.clone() }
    fn busy(&self) -> bool { self.working }
    fn gone(&mut self, cx: &mut Context<Self>) {
        // (A number typed and not left yet is kept too.)
        self.keep_days(cx);
        let me = cx.entity();
        cx.defer(move |cx| start::forms(cx, |d| if d.cleanup.as_ref() == Some(&me) { d.cleanup = None }));
    }
}

/// What goes with the chosen ones, before they do.
fn lost(picked: &[&Value]) -> (String, String) {
    let k = picked.iter().filter(|i| n(i, "uncommitted") > 0. || s(i, "kind") == "kept-branch").count();
    let body = if k == 0 { "This cannot be undone".to_string() } else { format!("{k} of them {} work that will be lost. This cannot be undone.", if k == 1 { "holds" } else { "hold" }) };
    (format!("Delete {}?", super::words::plural(picked.len() as u64, "item", "items")), body)
}
/// What deleting it loses ("" for nothing).
fn warning(it: &Value) -> String { let k = n(it, "uncommitted") as u64; if k == 0 { String::new() } else { format!("{} in it: deleting loses them", super::words::plural(k, "uncommitted change", "uncommitted changes")) } }

impl Form {
    fn load(&mut self, cx: &mut Context<Self>) {
        self.turn += 1;
        let (me, turn) = (cx.weak_entity(), self.turn);
        crundi_shell::call(cx, |api| api.get(AT), move |r, cx| { let _ = me.update(cx, |f, cx| if f.turn == turn { f.put(r.unwrap_or_else(|e| json!({ "error": e })), cx) }); });
    }
    fn put(&mut self, j: Value, cx: &mut Context<Self>) {
        match list_in(&j, "items") {
            Err(why) => if self.items.is_none() { self.failed = why },
            Ok(items) => {
                self.picks.retain(|p| items.iter().any(|i| s(i, "id") == *p));
                self.failed.clear();
                self.items = Some(items);
                self.days = n(&j["settings"], "autoDeleteDays") as i64;
                self.box_ = None;
            }
        }
        cx.notify();
    }
    fn pick(&mut self, id: &str, on: bool, cx: &mut Context<Self>) { if on { self.picks.insert(id.into()); } else { self.picks.remove(id); } cx.notify(); }
    fn picked(&self) -> Vec<&Value> { self.items.iter().flatten().filter(|i| self.picks.contains(&s(i, "id"))).collect() }

    fn delete(&mut self, cx: &mut Context<Self>) {
        let picked = self.picked();
        if picked.is_empty() || self.working { return; }
        let (ids, (title, body)): (Vec<String>, _) = (picked.iter().map(|i| s(i, "id")).collect(), lost(&picked));
        let me = cx.weak_entity();
        cx.defer(move |cx| ask(cx, title, body, "Delete", true, move |reply, cx| {
            let me = me.clone();
            let _ = me.update(cx, |f, cx| { f.working = true; cx.notify(); });
            send(cx, AT, json!({ "action": "remove", "ids": ids }), move |r, cx| {
                // Some may be gone: the list is as the server has it now.
                let _ = me.update(cx, |f, cx| { f.working = false; f.load(cx); cx.notify(); });
                let some = matches!(&r, Said::No(_, v) if !arr(v, "removed").is_empty());
                if some { store::window(cx, move |window, cx| reply.done(window, cx)); did(r, "Some could not be deleted", cx); return; }
                answered(reply, r, "Some could not be deleted", cx, |_, cx| store::toast(cx, "Deleted", w::Toast::Success));
            });
        }));
    }

    fn set_days(&mut self, days: i64, cx: &mut Context<Self>) {
        let days = days.clamp(0, DAYS_MAX);
        if days == self.days || self.items.is_none() { return; }
        let was = std::mem::replace(&mut self.days, days);
        let me = cx.weak_entity();
        send(cx, AT, json!({ "action": "settings", "autoDeleteDays": days }), move |r, cx| match did(r, "Not saved", cx) {
            Some(_) => store::toast(cx, "Saved", w::Toast::Success),
            // Not saved: what the server has is shown again.
            None => { let _ = me.update(cx, |f, cx| if f.days == days { f.days = was; f.box_ = None; cx.notify(); }); }
        });
    }
    fn keep_days(&mut self, cx: &mut Context<Self>) { if let Some(v) = self.box_.as_ref().map(|(e, _)| w::number_value(e, cx).unwrap_or(0.) as i64) { self.set_days(v, cx); } }

    fn days_box(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Entity<w::InputState> {
        let days = self.days;
        self.box_.get_or_insert_with(|| {
            let e = w::number_state(window, cx, &days.to_string(), Some(0.), Some(DAYS_MAX as f64), 1.);
            let sub = cx.subscribe(&e, |f: &mut Form, _, ev: &w::InputEvent, cx| if matches!(ev, w::InputEvent::Blur | w::InputEvent::PressEnter { .. }) { f.keep_days(cx) });
            (e, sub)
        }).0.clone()
    }

    fn row(&self, i: usize, it: &Value, cx: &mut Context<Self>) -> AnyElement {
        let (id, on) = (s(it, "id"), self.picks.contains(&s(it, "id")));
        let me = cx.weak_entity();
        let meta = |t: String, c: Hsla| div().text_size(T::TX_META).line_height(relative(z::LH_META)).text_color(c).child(t);
        let warn = warning(it);
        let figure = |t: String| div().font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(z::LH_META)).text_color(T::t2()).child(t);
        // The whole row is the check.
        div().id(("left", i)).flex().items_start().gap(T::S_3).py(T::S_2).px(T::S_1).border_t_1().border_color(T::line()).cursor_pointer().tab_index(0).role(Role::CheckBox).aria_label(answers::cleanup_title(it)).aria_toggled(if on { Toggled::True } else { Toggled::False })
            .focus_visible(|d| d.bg(T::bg3())).on_click(move |_, _, cx| { let _ = me.update(cx, |f, cx| f.pick(&id, !on, cx)); })
            .child(div().flex_none().mt(T::S_05).child(w::check("box", "", on, |_, _, _| {})))
            .child(div().flex_1().min_w_0().flex().flex_col().gap(T::S_05)
                .child(w::find::mark(answers::cleanup_title(it))).child(div().text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1()).child(answers::cleanup_title(it)))
                .child(meta(answers::cleanup_meta(it), T::t3())).child(meta(s(it, "why"), T::t3())).when(!warn.is_empty(), |d| d.child(meta(warn, T::warn()))))
            .child(div().flex_none().flex().flex_col().items_end().gap(T::S_05).child(figure(answers::cleanup_size(it))).child(figure(answers::cleanup_age(it))))
            .into_any_element()
    }
}

impl Render for Form {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("factories-cleanup");
        let days = self.days_box(window, cx);
        let say = |t: &'static str| div().text_size(T::TX_DESC).line_height(relative(z::LH_META)).text_color(T::t2()).child(t);
        let mut body = vec![words(INTRO).into_any_element()];
        body.push(div().flex().flex_wrap().items_center().gap(T::S_2).child(say("Delete leftovers older than")).child(div().flex_none().w(z::DAYS_W).child(w::input(&days).disabled(self.items.is_none()).font_family(T::MONO_DS)))
            .child(say("days automatically (0 = never; never one with uncommitted work, never a kept branch)")).into_any_element());
        let note = |t: &'static str| div().py(T::S_2).px(T::S_1).text_size(T::TX_DESC).line_height(relative(z::LH_LEDE)).text_color(T::t2()).child(t).into_any_element();
        body.push(if !self.failed.is_empty() {
            let me = cx.weak_entity();
            w::not_loaded("clean-failed", "the leftovers", &w::LoadError::Said(self.failed.clone().into()), Some(w::act(move |_, cx| { let _ = me.update(cx, |f, cx| f.load(cx)); }))).into_any_element()
        } else { match &self.items {
            None => note("Looking for leftovers…"),
            Some(l) if l.is_empty() => note("Nothing to clean up"),
            Some(l) => div().flex().flex_col().children(l.iter().enumerate().map(|(i, it)| self.row(i, it, cx))).into_any_element(),
        } });
        let me = cx.weak_entity();
        let rm = if self.working { w::busy("clean-delete", "Delete selected", w::Kind::Danger, w::Ctl::Normal) } else {
            w::disabled(w::sized(w::look(gpui_component::button::Button::new("clean-delete"), w::Kind::Danger), Some("Delete selected".into()), Some(IconName::Trash), false, w::Ctl::Normal), self.picks.is_empty()).on_click(move |_, _, cx| { let _ = me.update(cx, |f, cx| f.delete(cx)); })
        };
        let close = w::button("clean-close", "Close").on_click(|_, window, cx| window.defer(cx, w::modal_leave)).into_any_element();
        frame("fac-cleanup", "Cleanup", &self.trap, None, body, Some((vec![close], vec![rm.into_any_element()])))
    }
}

// ─── What a button and a field do, for the driver ───

fn form(cx: &mut App) -> Option<Entity<Form>> { start::forms(cx, |d| d.cleanup.clone()) }

pub(super) fn on_act(a: &str, _: &str, _: &str, cx: &mut App) -> bool {
    match a {
        "cleanup-delete" => if let Some(f) = form(cx) {
            if f.read(cx).picks.is_empty() { store::toast(cx, "Choose what to delete first", w::Toast::Info); }
            f.update(cx, |f, cx| f.delete(cx));
        },
        "cleanup-close" => shut(cx),
        _ => return false,
    }
    true
}

pub(super) fn on_edit(which: &str, k: &str, v: &str, cx: &mut App) -> bool {
    if which != "cleanup" { return false; }
    if let Some(f) = form(cx) { f.update(cx, |f, cx| {
        if let Some(id) = k.strip_prefix("pick:") { f.pick(id, v == "1", cx); }
        if k == "days" { f.set_days(v.trim().parse().unwrap_or(0), cx); f.box_ = None; cx.notify(); }
    }); }
    true
}

/// Its own "factories-<name>" actions: none (its buttons and fields are `factories-act` and `factories-edit`).
pub(super) fn test_ui(_: &str, _: &[String], _: &mut Window, _: &mut App) -> Option<Value> { None }

pub(super) fn state(out: &mut Value, cx: &mut App) {
    out["cleanup"] = match form(cx) {
        None => json!({ "open": false, "loading": false, "items": [] }),
        Some(f) => { let f = f.read(cx); json!({ "open": true, "loading": f.items.is_none() && f.failed.is_empty(), "failed": f.failed, "days": f.days, "busy": f.working,
            "items": f.items.iter().flatten().map(|it| json!({ "id": s(it, "id"), "title": answers::cleanup_title(it), "meta": answers::cleanup_meta(it), "size": answers::cleanup_size(it), "age": answers::cleanup_age(it), "picked": f.picks.contains(&s(it, "id")), "warn": warning(it) })).collect::<Vec<_>>() }) }
    };
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn what_deleting_loses() {
        let (a, k, c) = (json!({ "id": "a", "uncommitted": 1 }), json!({ "id": "k", "kind": "kept-branch" }), json!({ "id": "c", "kind": "orphan" }));
        assert_eq!(lost(&[&c]), ("Delete 1 item?".into(), "This cannot be undone".into()));
        assert_eq!(lost(&[&a, &c]).1, "1 of them holds work that will be lost. This cannot be undone.");
        assert_eq!(lost(&[&a, &k, &c]), ("Delete 3 items?".into(), "2 of them hold work that will be lost. This cannot be undone.".into()));
        assert_eq!((warning(&a).as_str(), warning(&json!({ "uncommitted": 3 })).as_str(), warning(&c).as_str()), ("1 uncommitted change in it: deleting loses them", "3 uncommitted changes in it: deleting loses them", ""));
    }
}
