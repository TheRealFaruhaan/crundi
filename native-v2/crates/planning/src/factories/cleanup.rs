//! The Factories tab's Cleanup page: what merged, discarded and stopped runs
//! left behind, the choice of what goes, and after how many days it goes by
//! itself. Spec: app/vendor/crundi-factories.js (`openCleanup`).

use super::{act, edit_field, list::{self, list_in, read_page, Page}, model::{self, b, n, s}, parts::{self, btn, note, post, Clean}, store::{self, with}};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

/// The leftovers, on show in the tab.
#[allow(dead_code)] // The new list's "Cleanup" button (cloud job AA) is the first to call it.
pub(super) fn open(cx: &mut App) { list::set_view("cleanup", cx); }

pub(super) fn load_cleanup(cx: &mut App) {
    read_page(cx, |api| api.get("/api/factory-cleanup"), |j, cx| {
        let items = match list_in(j, "items") {
            Ok(x) => x,
            Err(e) => {
                let none = store::handles(cx).lists.read(cx).leftovers.is_none();
                with(cx, |s| { if none { s.tab.failed = e; } s.tab.clean_loading = false; });
                return;
            }
        };
        let settings = j.get("settings").cloned().unwrap_or(json!({}));
        let days = (n(&settings, "autoDeleteDays") as i64).to_string();
        store::handles(cx).lists.update(cx, |l, _| match l.leftovers.as_mut() { Some(x) => { x.0.put(items); x.1 = settings; } None => l.leftovers = Some((items.into(), settings)) });
        with(cx, |s| { s.tab.picks.clear(); s.tab.clean_days = days; s.tab.failed.clear(); s.tab.clean_loading = false; });
        render_cleanup(cx);
    });
}

fn render_cleanup(cx: &mut App) {
    let picks = with(cx, |s| s.tab.picks.clone());
    let Some((items, _)) = store::handles(cx).lists.read(cx).leftovers.clone() else { return };
    let rows: Vec<Clean> = items.iter().map(|it| Clean {
        id: s(it, "id"), title: model::cleanup_title(it), meta: model::cleanup_meta(it), why: s(it, "why"), warn: model::cleanup_warn(it),
        size: model::cleanup_size(it), age: model::cleanup_age(it), picked: picks.get(&s(it, "id")).copied().unwrap_or(false),
    }).collect();
    with(cx, |s| s.tab.clean_rows.put(rows));
}

fn cleanup_delete(cx: &mut App) {
    let picks = with(cx, |s| s.tab.picks.clone());
    let items = store::handles(cx).lists.read(cx).leftovers.as_ref().map(|c| c.0.clone()).unwrap_or_default();
    let ids: Vec<String> = picks.iter().filter(|(_, v)| **v).map(|(k, _)| k.clone()).collect();
    if ids.is_empty() { parts::toast(cx, "Choose what to delete first."); return; }
    let picked: Vec<&Value> = items.iter().filter(|i| ids.contains(&s(i, "id"))).collect();
    let msg = model::cleanup_confirm(&picked);
    parts::confirm(cx, "Delete", &msg, "Delete", true, move |ok, cx| {
        if !ok { return; }
        post(cx, "/api/factory-cleanup", json!({ "action": "remove", "ids": ids }), |r, cx| {
            if b(&r, "ok") { parts::toast_ok(cx, "Deleted."); } else { parts::toast_error(cx, &parts::err_text(&r, "Some could not be deleted.")); }
            load_cleanup(cx);
        });
    });
}

// ─── What a button and a field do ───

pub(super) fn on_act(a: &str, _: &str, _: &str, cx: &mut App) -> bool {
    if a != "cleanup-delete" { return false; }
    cleanup_delete(cx);
    true
}

pub(super) fn on_edit(form: &str, k: &str, v: &str, cx: &mut App) -> bool {
    if form != "cleanup" { return false; }
    if let Some(id) = k.strip_prefix("pick:") { with(cx, |s| { s.tab.picks.insert(id.to_string(), v == "1"); }); render_cleanup(cx); }
    if k == "days" {
        let days: i64 = v.trim().parse::<i64>().unwrap_or(0).clamp(0, 365);
        let cur = store::handles(cx).lists.read(cx).leftovers.as_ref().map(|c| n(&c.1, "autoDeleteDays") as i64).unwrap_or(0);
        if days == cur { return true; }
            post(cx, "/api/factory-cleanup", json!({ "action": "settings", "autoDeleteDays": days }), move |r, cx| {
                if b(&r, "ok") { store::handles(cx).lists.update(cx, |l, _| if let Some(c) = l.leftovers.as_mut() { c.1["autoDeleteDays"] = json!(days); }); parts::toast_ok(cx, "Saved."); } else { parts::toast_error(cx, &parts::err_text(&r, "Not saved")); }
            });
    }
    true
}

// ─── Drawing ───

pub(super) fn cleanup_body(u: &Page, p: &mut parts::P, window: &mut Window, cx: &mut Context<parts::P>) -> AnyElement {
    let (rows, days) = (&u.leftovers, &u.days);
    let mut d = div().flex().flex_col().gap(T::SP_10)
        .child(note("note", "Merging and discarding clean up after themselves. What is listed here was kept: stopped runs, kept branches, and folders no run knows about. Nothing is deleted unless you choose to."))
        .child(div().flex().items_center().gap(T::SP_8)
            .child(div().text_size(T::TEXT_12).text_color(T::text_muted()).child("Delete leftovers older than"))
            .child(div().w(T::FACTORIES_DAYS_W).child(parts::line(p, "cleanup|days", days, "", false, false, parts::Commit::Leave, window, cx, |v, cx| edit_field("cleanup", "days", &v, cx))))
            .child(div().flex_1().text_size(T::TEXT_12).text_color(T::text_muted()).child("days automatically (0 = never; never one with uncommitted work, never a kept branch).")));
    if rows.is_empty() { return d.child(note("note", "Nothing to clean up.")).into_any_element(); }
    let colh = |t: &'static str| div().text_size(T::TEXT_11).text_color(T::text_muted()).font_weight(T::W_MEDIUM).child(t);
    let mut tbl = div().flex().flex_col()
        .child(div().flex().gap(T::SP_12).py(T::SP_8).child(div().w(T::SP_16)).child(colh("What").flex_1()).child(colh("Size").w(T::SP_48 + T::SP_24)).child(colh("Age").w(T::SP_40)))
        .child(w::rule());
    for (i, it) in rows.iter().enumerate() {
        let id = it.id.clone();
        tbl = tbl.child(div().flex().gap(T::SP_12).py(T::SP_8)
            .child(div().pt(T::SP_2).w(T::SP_16).child(w::check(("fx-pick", i), "", it.picked, move |v, _, cx| edit_field("cleanup", &format!("pick:{id}"), if *v { "1" } else { "0" }, cx))))
            .child(div().flex().flex_col().flex_1().min_w_0().gap(T::SP_2)
                .child(div().text_size(T::TEXT_12).font_weight(T::W_SEMIBOLD).child(it.title.clone()))
                .child(div().text_size(T::TEXT_11).text_color(T::text_muted()).child(it.meta.clone()))
                .child(div().text_size(T::TEXT_11).text_color(T::text_muted()).child(it.why.clone()))
                .when(!it.warn.is_empty(), |d| d.child(div().pt(T::SP_4).child(note("warn", it.warn.clone())))))
            .child(div().w(T::SP_48 + T::SP_24).text_size(T::TEXT_12).child(it.size.clone()))
            .child(div().w(T::SP_40).text_size(T::TEXT_12).child(it.age.clone())))
            .child(w::rule());
    }
    d = d.child(tbl).child(div().child(btn("fx-clean-del", "Delete selected", Some(IconName::Trash), "danger", true, false).on_click(|_, _, cx| act("cleanup-delete", "", "", cx))));
    d.into_any_element()
}

// ─── The driver ───

/// Its own "factories-<name>" actions: none (its buttons and fields are `factories-act` and `factories-edit`).
pub(super) fn test_ui(_: &str, _: &[String], _: &mut Window, _: &mut App) -> Option<Value> { None }

/// The page's part of the area's state.
pub(super) fn state(out: &mut Value, cx: &mut App) {
    out["cleanup"] = with(cx, |s| json!({ "loading": s.tab.clean_loading, "days": s.tab.clean_days, "items": s.tab.clean_rows.iter().map(|c| json!({ "id": c.id, "title": c.title, "meta": c.meta, "size": c.size, "age": c.age, "picked": c.picked, "warn": c.warn })).collect::<Vec<_>>() }));
}
