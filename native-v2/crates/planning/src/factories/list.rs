//! The Factories tab's one screen (10.1): Start, Saved factories, Recent runs
//! and Triggers side by side, All runs in their place; the loads, New, Import,
//! Export, Duplicate, Delete and Use this; and what the tab shows instead (the
//! editor, a run). Library, Runs and Cleanup, the tabs of before, are places in
//! it: their names go on working. Spec: app/vendor/crundi-factories.js
//! (`mountTab`).
//!
//! `Tab` is where the person is; `list/rows.rs` what a row says; `list/home.rs`
//! what is drawn: `Home`, a part and a leaf per row, and `ListView`, which
//! places them.

mod home;
mod rows;
#[cfg(test)]
mod tests;

pub(super) use rows::when;
pub use home::{Home, ListView};
use super::{act, cleanup, editor, model::{self, arr, b, s}, parts::{self, RunRow}, publish, run, start, store::{self, did, send, send_or, toast, with, Part}, triggers, Body};
use crundi_core::api::{Api, ApiError, ApiResult};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Map, Value};
use std::collections::HashMap;

// ─── State ───

/// Where the person is in the tab.
#[derive(Default)]
pub struct Tab {
    /// "library" (the screen) or "runs" (All runs).
    pub(super) view: String,
    pub(super) sub: String, // "" | editor | viewer | loading | error
    pub(super) sub_id: String,
    pub(super) sub_error: String,
    pub(super) gn: u64,
    /// The first answer came.
    pub(super) loaded: bool,
    /// The lists are being read, and whether to read once more after.
    pub(super) out: bool,
    pub(super) again: bool,
    /// Why a list did not come (told while there is none).
    pub(super) failed: Failed,
    /// The factory that is opened in the list ("": none), and that one was chosen on arrival.
    pub(super) sel: String,
    pub(super) sel_init: bool,
    pub(super) filter: String,
    pub(super) by_name: bool,
    /// What is folded, by its name on the web (`crundi.facOpen`).
    pub(super) open: Map<String, Value>,
    /// All runs: the state, and the factory ("": every one) they are shown of.
    pub(super) run_filter: String,
    pub(super) run_factory: String,
    pub(super) busy_tpl: String,
    /// When each row's answer came: its times are told as of then, so that a
    /// row nothing happened to says the same (never a running clock).
    asof: HashMap<(char, String), f64>,
    /// The day of those.
    day: i64,
    pub(super) size: home::Size,
}

#[derive(Clone, Default, PartialEq, Debug)]
pub(super) struct Failed { pub factories: String, pub runs: String, pub triggers: String }

const SORT: &str = "crundi.facSort";
const OPEN: &str = "crundi.facOpen";
use store::prefs;

impl Tab {
    pub(super) fn fresh() -> Tab {
        Tab {
            view: "library".into(), run_filter: "all".into(), by_name: prefs::get(SORT) == "name",
            open: serde_json::from_str::<Value>(&prefs::get(OPEN)).ok().and_then(|v| v.as_object().cloned()).unwrap_or_default(), ..Default::default()
        }
    }
    fn folded(&self, key: &str, open: bool) -> bool { self.open.get(key).and_then(|v| v.as_bool()).unwrap_or(open) }
    /// When the row `id` of the list `k` was last news.
    fn at(&self, k: char, id: &str, now: f64) -> f64 { self.asof.get(&(k, id.to_string())).copied().unwrap_or(now) }
    /// An answer: the rows it changed are news now, the others stay as they were told.
    fn news(&mut self, k: char, was: &[Value], is: &[Value], now: f64) {
        let had: HashMap<String, &Value> = was.iter().map(|v| (s(v, "id"), v)).collect();
        for v in is { let id = s(v, "id"); if had.get(&id) != Some(&v) { self.asof.insert((k, id), now); } }
    }
    /// All of it is told as of now (the tab was left and is back; another day began).
    fn renew(&mut self, now: f64) { self.asof.clear(); self.day = day_of(now); }
}
fn day_of(now: f64) -> i64 { use chrono::{Datelike, TimeZone}; chrono::Local.timestamp_millis_opt(now as i64).earliest().map(|d| d.num_days_from_ce() as i64).unwrap_or(0) }

/// What the tab shows: its screen, or what is open in its place. The screen's
/// parts and the tab's badge are put in.
pub(super) fn publish_tab(cx: &mut App) -> Body {
    let h = store::handles(cx);
    let f = h.place.read(cx);
    let body = match f.tab.sub.as_str() { "viewer" => Body::Run(h.run.clone()), "editor" => Body::Edit(h.edit.clone()), "error" => Body::Error(f.tab.sub_error.clone()), _ => Body::Page };
    let badge = f.badge.clone();
    if body == Body::Page && f.cur_tab == "factories" { home::publish(cx); }
    Part::set(&h.shown.badge, badge, cx);
    body
}

// ─── The tab ───

/// The tab is on show (again): its lists are read.
pub(super) fn show_tab_view(cx: &mut App) { load(cx); }

/// A place in the screen, by today's names and those of the tabs of before.
pub(super) fn set_view(v: &str, cx: &mut App) {
    if v == "cleanup" { return cleanup::open(cx); }
    cleanup::shut(cx);
    let now = model::now_ms();
    with(cx, |s| {
        s.tab.view = if v == "runs" { "runs" } else { "library" }.into();
        if v != "runs" { s.tab.run_factory.clear(); }
        s.tab.renew(now);
    });
    load(cx);
}

/// All runs, of one factory (the editor's "Runs").
#[allow(dead_code)] // The new editor's bar (cloud job AB) is the first to call it.
pub(super) fn runs_of(factory: &str, cx: &mut App) {
    let id = factory.to_string();
    editor::leave(cx, move |cx| {
        with(cx, |s| { (s.tab.sel, s.tab.run_factory, s.tab.run_filter) = (id.clone(), id, "all".into()); s.tab.view = "runs".into(); });
        close_sub(cx);
        publish(cx);
    });
}

/// Open the editor or a run's graph in the tab (openSub()), once the factory
/// that is in the editor is saved or let go.
pub(crate) fn open_sub(kind: &'static str, id: &str, cx: &mut App) {
    let id = id.to_string();
    editor::leave(cx, move |cx| {
        with(cx, |s| { s.tab.sub = kind.to_string(); s.tab.sub_id = id.clone(); });
        if kind == "viewer" { editor::reset_quiet(cx); run::show(&id, false, cx); } else { editor::open(&id, cx); }
        publish(cx);
    });
}

/// The tab shows the editor, on a factory it has already.
pub(super) fn show_editor(id: &str, cx: &mut App) { with(cx, |s| { s.tab.sub = "editor".into(); s.tab.sub_id = id.to_string(); }); }

/// closeSub() and show(current). (The editor is left through `editor::leave`.)
pub(crate) fn close_sub(cx: &mut App) {
    let now = model::now_ms();
    let was = with(cx, |s| { s.tab.renew(now); let w = s.tab.sub.clone(); s.tab.sub.clear(); s.tab.sub_id.clear(); w });
    if was == "viewer" { run::close(cx); }
    if was == "editor" { editor::reset_quiet(cx); }
    show_tab_view(cx);
}

/// ctx.openTab(runId): the Factories tab, on that run's graph.
pub(crate) fn open_run_in_tab(id: &str, cx: &mut App) {
    crate::util::show_tab(cx, "factories");
    let id = id.to_string();
    editor::leave(cx, move |cx| open_sub("viewer", &id, cx));
}

// ─── Reading the lists ───

/// A read's answer among others in one call: one that failed says why in it,
/// a sign-in that ended ends the call.
pub(super) fn part(r: ApiResult) -> ApiResult { match r { Err(ApiError::SignedOut) => Err(ApiError::SignedOut), Err(e) => Ok(json!({ "ok": false, "error": e.to_string() })), ok => ok } }

/// The list `k` of an answer; or why there is none (not the same as an empty one).
pub(super) fn list_in(v: &Value, k: &str) -> Result<Vec<Value>, String> {
    match v.get(k).and_then(|x| x.as_array()) {
        Some(l) => Ok(l.clone()),
        None => { let e = s(v, "error"); Err(if e.is_empty() { "the server did not answer".into() } else { e }) }
    }
}

/// The factories, the runs and the triggers of every project, and the
/// templates once: one read out, asked again meanwhile it reads once more after.
pub(super) fn load(cx: &mut App) {
    if crundi_shell::api(cx).is_none() { return; }
    let gn = with(cx, |s| { let t = &mut s.tab; if t.out { t.again = true; return None; } t.gn += 1; t.out = true; t.again = false; Some(t.gn) });
    let Some(gn) = gn else { return };
    let templates = store::handles(cx).lists.read(cx).templates.is_empty();
    crundi_shell::call(cx, move |api| read(api, templates), move |r, cx| {
        if with(cx, |s| s.tab.gn != gn) { return; }
        let again = with(cx, |s| { s.tab.out = false; std::mem::take(&mut s.tab.again) });
        put(&r.unwrap_or_else(|e| json!({ "error": e })), cx);
        publish(cx);
        if again { load(cx); }
    });
}

fn read(api: &Api, templates: bool) -> ApiResult {
    Ok(json!({
        "f": part(api.get("/api/factories"))?, "r": part(api.get("/api/factory-runs"))?, "t": part(api.get("/api/factory-triggers"))?,
        "p": if templates { part(api.get("/api/factory-templates"))? } else { Value::Null },
    }))
}

/// An answer. What did not come leaves what is shown as it is; why is told
/// where there is nothing yet. An equal list is no news to anybody.
pub(super) fn put(v: &Value, cx: &mut App) {
    let of = |k: &str, name: &str| match v.get(k) { Some(x) => list_in(x, name), None => list_in(v, name) };
    let (f, r, t) = (of("f", "factories"), of("r", "runs"), of("t", "triggers"));
    let now = model::now_ms();
    let h = store::handles(cx);
    if with(cx, |s| s.tab.day != day_of(now)) { with(cx, |s| s.tab.renew(now)); }
    let take = |k: char, list: Result<Vec<Value>, String>, cx: &mut App| -> String {
        let had = { let l = h.lists.read(cx); match k { 'f' => l.factories.clone(), 'r' => l.runs.clone(), _ => l.triggers.clone() } };
        match list {
            Err(e) => if had.is_none() { e } else { String::new() },
            Ok(is) => {
                with(cx, |s| s.tab.news(k, had.as_deref().map_or(&[], |v| v.as_slice()), &is, now));
                h.lists.update(cx, |l, _| store::put_list(match k { 'f' => &mut l.factories, 'r' => &mut l.runs, _ => &mut l.triggers }, is));
                String::new()
            }
        }
    };
    let failed = Failed { factories: take('f', f, cx), runs: take('r', r, cx), triggers: take('t', t, cx) };
    if let Ok(p) = v.get("p").map_or(Err(String::new()), |p| list_in(p, "templates")) { h.lists.update(cx, |l, _| l.templates.put(p)); }
    with(cx, |s| { s.tab.failed = failed; s.tab.loaded = true; });
    start::lists_came(cx);
}

// ─── What is done to a factory ───

/// The factories' own route.
const AT: &str = "/api/factories";

/// Named, made and opened: a factory with a Director and nothing else.
fn new_factory(cx: &mut App) {
    store::window(cx, |window, cx| {
        let f = w::Form { title: "Name the new factory".into(), fields: vec![w::FormField::new("name", "Name", "New factory")], ok: "Create".into(), ..Default::default() };
        w::form(window, cx, f, |vals, reply, _, cx| {
            let name = vals.into_iter().next().map(|v| v.1.trim().to_string()).filter(|v| !v.is_empty()).unwrap_or_else(|| "New factory".into());
            // Refused, the name stays as typed.
            send(cx, AT, json!({ "action": "create", "name": name }), move |r, cx| match r {
                store::Said::No(why, _) => reply.refused(if why.is_empty() { "Could not create it".into() } else { why }, Some("name"), cx),
                r => {
                    let made = did(r, "", cx);
                    store::window(cx, move |window, cx| { reply.done(window, cx); if let Some(v) = made { open_sub("editor", &s(&v["factory"], "id"), cx); } });
                }
            });
        }, |_, _, _| {});
    });
}

fn import_factory(cx: &mut App) {
    crundi_shell::run(cx, || crundi_core::driver::take_pick().or_else(|| rfd::FileDialog::new().add_filter("Factory", &["json"]).pick_file()).map(|p| std::fs::read_to_string(p).map_err(|e| e.to_string())), |text, cx| {
        let text = match text { Some(Ok(t)) => t, Some(Err(e)) => return toast(cx, &e, w::Toast::Error), None => return };
        send_or(cx, AT, json!({ "action": "import", "data": text }), "Could not import it", |r, cx| { toast(cx, &imported(&r), w::Toast::Success); load(cx); });
    });
}
/// What came in, and what is left to fix in it.
fn imported(r: &Value) -> String {
    let k = arr(&r["validation"], "errors").len();
    format!("Imported \"{}\"{}", s(&r["factory"], "name"), if b(&r["validation"], "ok") { String::new() } else { format!(". It is a draft: open it to fix {k} problem{}.", if k == 1 { "" } else { "s" }) })
}

fn name_of(cx: &mut App, id: &str) -> String { store::handles(cx).lists.read(cx).factory(id).map(|f| s(f, "name")).unwrap_or_default() }

/// Before something is done with what the server has of a factory: what the
/// editor holds of it is saved first. It could not be: `not` ("Not exported")
/// and why.
pub(super) fn saved_first(id: &str, not: &'static str, cx: &mut App, go: impl FnOnce(&mut App) + 'static) {
    let open = with(cx, |s| s.tab.sub == "editor" && s.tab.sub_id == id);
    if !open || !editor::unsaved(cx) { return go(cx); }
    editor::save(cx, move |saved, cx| {
        if saved { return go(cx); }
        // (Its own words for what is not saved, and why.)
        let words = match editor::left_words(false, cx) { Some(why) => format!("{not}: {why}"), None => not.to_string() };
        toast(cx, &words, w::Toast::Error);
    });
}

fn export_factory(id: &str, cx: &mut App) {
    let id = id.to_string();
    saved_first(&id.clone(), "Not exported", cx, move |cx| {
        let name = name_of(cx, &id);
        crundi_shell::call(cx, move |api| api.get(&format!("/api/factories/export?id={}", crate::util::enc(&id))), move |r, cx| {
            let r = match r { Ok(r) if b(&r, "ok") => r, Ok(r) => return toast(cx, &Some(s(&r, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| "Could not export it".into()), w::Toast::Error), Err(e) => return toast(cx, &e, w::Toast::Error) };
            let text = serde_json::to_string_pretty(&r["data"]).unwrap_or_default();
            let file = model::export_name(&if name.is_empty() { s(&r["data"]["factory"], "name") } else { name });
            crundi_shell::run(cx, move || {
                let path = crundi_core::driver::take_pick().or_else(|| rfd::FileDialog::new().set_title(format!("Save {file}")).set_file_name(&file).save_file());
                path.map(|p| std::fs::write(&p, text).map(|_| p.display().to_string()).map_err(|e| e.to_string()))
            }, |res, cx| match res { Some(Ok(p)) => toast(cx, &format!("Saved {p}"), w::Toast::Success), Some(Err(e)) => toast(cx, &format!("Not exported: {e}"), w::Toast::Error), None => {} });
        });
    });
}

/// A copy, chosen in the list; from the editor or New factory it is opened.
fn duplicate(id: &str, open: bool, cx: &mut App) {
    let id = id.to_string();
    saved_first(&id.clone(), "Not copied", cx, move |cx| {
        send_or(cx, AT, json!({ "action": "duplicate", "id": id }), "Could not copy it", move |r, cx| {
            let new = s(&r["factory"], "id");
            if open || with(cx, |s| s.tab.sub == "editor") { return open_sub("editor", &new, cx); }
            with(cx, |s| s.tab.sel = new);
            load(cx);
        });
    });
}

fn delete_factory(id: &str, cx: &mut App) {
    let (id, title) = (id.to_string(), format!("Delete \"{}\"?", name_of(cx, id)));
    ask(cx, title, "Runs that already started keep their own copy", "Delete", true, move |reply, cx| {
        send(cx, AT, json!({ "action": "delete", "id": id }), move |r, cx| {
            answered(reply, r, "Could not delete it", cx, |_, cx| { with(cx, |s| s.tab.sel.clear()); load(cx); });
        });
    });
}

/// A question with one yes, red where something is lost. Refused, it stays and says why.
pub(super) fn ask(cx: &mut App, title: String, body: impl Into<SharedString>, yes: &'static str, danger: bool, go: impl Fn(w::FormReply, &mut App) + 'static) {
    let f = w::Form { title: title.into(), intro: body.into(), ok: yes.into(), danger, ..Default::default() };
    store::window(cx, move |window, cx| {
        let from = window.focused(cx);
        start::forms(cx, |d| d.asked_from = from);
        w::form(window, cx, f, move |_, reply, _, cx| go(reply, cx), |_, window, cx| keys_back(window, cx));
    });
}
/// The question is gone: the keys go where they were before it.
fn keys_back(window: &mut Window, cx: &mut App) {
    if let (Some(h), false) = (start::forms(cx, |d| d.asked_from.take()), w::keys_held()) { h.focus(window, cx); }
}
/// The answer to what an `ask` did.
pub(super) fn answered(reply: w::FormReply, r: store::Said, or: &str, cx: &mut App, then: impl FnOnce(Value, &mut App) + 'static) {
    if let store::Said::No(why, _) = r { return reply.refused(if why.is_empty() { or.to_string() } else { why }, None, cx); }
    let v = did(r, or, cx);
    store::window(cx, move |window, cx| { reply.done(window, cx); if let Some(v) = v { then(v, cx); } });
}

fn use_template(id: &str, cx: &mut App) {
    if with(cx, |st| !std::mem::replace(&mut st.tab.busy_tpl, id.to_string()).is_empty()) { return; }
    let name = store::handles(cx).lists.read(cx).template(id).map(|t| s(t, "name")).unwrap_or_default();
    send(cx, AT, json!({ "action": "fromTemplate", "templateId": id }), move |r, cx| {
        with(cx, |s| s.tab.busy_tpl.clear());
        let Some(r) = did(r, "Could not copy it", cx) else { return };
        toast(cx, &format!("\"{name}\" is in your factories now. Change it however you like."), w::Toast::Success);
        open_sub("editor", &s(&r["factory"], "id"), cx);
    });
}

fn plural(k: usize, one: &str, many: &str) -> String { super::words::plural(k as u64, one, many) }

/// New factory's menu: Blank, From a template…, A copy of….
fn new_menu(place: w::Placement, keyboard: bool, cx: &mut App) {
    let l = store::handles(cx).lists.read(cx);
    let (list, tpls) = (l.factories.clone().unwrap_or_default(), l.templates.clone());
    let some = |r: w::MenuRow, title: &str, rows: Vec<w::MenuRow>, why: &str, desc: String| if rows.is_empty() { r.unavailable(why.to_string()) } else { r.desc(desc).more([w::MenuRow::title(title.to_string())].into_iter().chain(rows).collect()) };
    let rows = vec![
        w::MenuRow::title("New factory"),
        w::MenuRow::item("blank", "Blank").icon(IconName::Plus).desc("A Director and nothing else yet"),
        some(w::MenuRow::item("tpls", "From a template…").icon(IconName::Copy), "From a template", tpls.iter().map(|t| w::MenuRow::item(format!("tpl:{}", s(t, "id")), s(t, "name")).desc(s(t, "goodFor"))).collect(), "None on this server", plural(tpls.len(), "template", "templates")),
        some(w::MenuRow::item("copies", "A copy of…").icon(IconName::Copy), "A copy of", list.iter().map(|f| w::MenuRow::item(format!("copy:{}", s(f, "id")), s(f, "name")).desc(super::words::people_words(f))).collect(), "No factories yet", format!("One of your {}", plural(list.len(), "factory", "factories"))),
    ];
    w::open_menu(cx, place, rows, w::MenuOpts { keyboard, opener: Some("fac-new".into()), ..Default::default() }, |id, _, cx| cx.defer(move |cx| match id.split_once(':') {
        Some(("tpl", x)) => act("use-template", x, "", cx),
        Some(("copy", x)) => act("copy", x, "open", cx),
        _ => act("new", "", "", cx),
    }));
}

// ─── What a button does ───

pub(super) fn on_act(a: &str, x: &str, y: &str, cx: &mut App) -> bool {
    match a {
        "view" => set_view(x, cx),
        "new" => new_factory(cx),
        "import" => import_factory(cx),
        "edit" => open_sub("editor", x, cx),
        "copy" => duplicate(x, y == "open", cx),
        "export" => export_factory(x, cx),
        "delete" => delete_factory(x, cx),
        "use-template" => use_template(x, cx),
        "open-run" => open_run_in_tab(x, cx),
        "sub-back" => close_sub(cx),
        "retry" => load(cx),
        // The chosen factory opens in its place; again, it closes.
        "pick" => with(cx, |s| s.tab.sel = if s.tab.sel == x { String::new() } else { x.into() }),
        "filter" => with(cx, |s| s.tab.filter = x.into()),
        "sort" => { let on = x == "name"; if with(cx, |s| std::mem::replace(&mut s.tab.by_name, on) != on) { prefs::set(SORT, if on { "name" } else { "run" }); } }
        "fold" => {
            let kept = with(cx, |s| { let on = !s.tab.folded(x, false); s.tab.open.insert(x.into(), json!(on)); Value::Object(s.tab.open.clone()).to_string() });
            prefs::set(OPEN, &kept);
        }
        "runs-of" => with(cx, |s| s.tab.run_factory = x.into()),
        "run-filter" => with(cx, |s| s.tab.run_filter = x.into()),
        // A trigger from the list: its own project's, or a new one for the project on show.
        "list-trigger" => { let p = { let l = store::handles(cx).lists.read(cx); l.triggers.iter().flat_map(|t| t.iter()).find(|t| s(t, "id") == x).map(|t| s(t, "project")) }; let p = p.unwrap_or_else(|| crundi_shell::project(cx)); triggers::open(&p, x, cx); }
        _ => return false,
    }
    true
}

// ─── The driver ───

/// The driver's "factories-<name>" actions of the tab's page.
pub(super) fn test_ui(name: &str, _: &[String], _: &mut Window, cx: &mut App) -> Option<Value> {
    match name {
        "badge" => Some(json!({ "ok": true, "badge": with(cx, |s| s.badge.clone()) })),
        _ => None,
    }
}

/// The page's part of the area's state. (Cleanup, open over it, is a view of its own by its old name.)
pub(super) fn state(out: &mut Value, cx: &mut App) {
    let clean = cleanup::is_open(cx);
    let l = store::handles(cx).lists.read(cx);
    let (facs, tpls, runs, trigs) = (l.factories.clone().unwrap_or_default(), l.templates.clone(), l.runs.clone(), l.triggers.clone().unwrap_or_default());
    let now = model::now_ms();
    with(cx, |f| {
        let t = &f.tab;
        (out["view"], out["sub"], out["subError"], out["badge"]) = (json!(if clean { "cleanup" } else { &t.view }), json!(t.sub), json!(t.sub_error), json!(f.badge));
        let all = runs.as_deref().map_or(&[][..], |r| r.as_slice());
        let shown = rows::sorted(&facs, all, &t.filter, t.by_name);
        out["library"] = json!({
            "loading": !t.loaded, "empty": facs.is_empty(), "failed": t.failed.factories, "chosen": t.sel, "filter": t.filter, "sort": if t.by_name { "name" } else { "run" }, "three": t.size.three,
            "factories": shown.iter().map(|v| { let c = rows::saved(v, runs.as_deref().map(|r| r.as_slice()), s(v, "id") == t.sel, t.at('f', &s(v, "id"), now));
                json!({ "id": c.id, "name": c.name, "runnable": c.ready, "chip": if c.ready { "Ready".to_string() } else { format!("Draft · {} to fix", c.to_fix) }, "desc": c.desc, "meta": c.sub, "open": c.open, "end": format!("{}{}", c.end.text, c.end.mono), "departments": c.departments, "run": c.run.map(|r| r.0) }) }).collect::<Vec<_>>(),
            "templates": tpls.iter().map(|t| json!({ "id": s(t, "id"), "name": s(t, "name"), "team": arr(t, "team") })).collect::<Vec<_>>(), "templatesOpen": t.folded("templates", false),
        });
        let line = |r: &Value| { let x = rows::run(r, true, false, t.at('r', &s(r, "id"), now)); json!({ "id": x.id, "name": x.name, "project": x.project, "chip": super::words::status_word(r), "tone": x.tone, "dot": x.dot, "task": x.task, "line": x.line, "short": x.short, "meta": format!("{} · {}{}", x.at, x.took, if x.cost.is_empty() { String::new() } else { format!(" · {}", x.cost) }) }) };
        out["runs"] = json!({ "loading": !t.loaded, "failed": t.failed.runs, "filter": t.run_filter, "factory": t.run_factory, "items": all.iter().map(line).collect::<Vec<_>>() });
        out["triggers"] = json!({ "loading": !t.loaded, "failed": t.failed.triggers, "items": trigs.iter().map(|v| { let x = home::trigger_of(v, &facs, t.at('t', &s(v, "id"), now)); json!({ "id": x.id, "name": x.name, "sub": x.sub, "end": format!("{}{}", x.end.text, x.end.mono), "on": x.on }) }).collect::<Vec<_>>() });
    });
}

// ─── Today's panel (cloud job AC draws its own; these go with it) ───

pub(crate) fn run_row(r: &Value, now: f64, earlier: bool) -> RunRow {
    let (chip, cls) = model::status_chip(r);
    RunRow {
        id: s(r, "id"), name: s(r, "factoryName"), project: s(r, "project"), chip, tone: model::chip_tone(&cls).to_string(),
        task: s(r, "task"), meta: if earlier { model::earlier_meta(r, now) } else { model::run_meta(r, now) }, ..Default::default()
    }
}

/// A run row (.fx-run): name (and project), status chip, task, meta; a trigger row too.
pub(crate) fn run_row_view(id: impl Into<ElementId>, r: &RunRow, with_project: bool, on: impl Fn(&mut App) + 'static) -> AnyElement {
    // flex_none: in the scrolling column a row keeps its height (shrunk to fit, its text was clipped).
    w::card().id(id).flex_none().min_w_0().overflow_hidden().px(T::SP_12).py(T::SP_10).gap(T::SP_6).cursor_pointer().hover(|d| d.border_color(T::accent()))
        .when(r.off, |d| d.opacity(T::FACTORIES_O_SOFT))
        .child(div().flex().items_center().gap(T::SP_8)
            .child(div().flex().flex_1().min_w_0().items_center().gap(T::SP_4)
                .child(div().truncate().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).child(r.name.clone()))
                .when(with_project, |d| d.child(div().truncate().text_size(T::TEXT_11).text_color(T::text_muted()).child(format!("in {}", r.project))))
                .when(!r.tag1.is_empty(), |d| d.child(w::tag(r.tag1.clone(), "")))
                .when(!r.tag2.is_empty(), |d| d.child(w::tag(r.tag2.clone(), ""))))
            .when(!r.chip.is_empty(), |d| d.child(w::tag(r.chip.clone(), parts::tone(&r.tone)))))
        .when(!r.task.is_empty(), |d| d.child(div().truncate().text_size(T::TEXT_12).text_color(T::text_secondary()).child(r.task.clone())))
        .when(!r.meta.is_empty(), |d| d.child(div().truncate().text_size(T::TEXT_11).text_color(T::text_muted()).child(r.meta.clone())))
        .on_click(move |_, _, cx| on(cx))
        .into_any_element()
}

/// A list that did not come, and why, in its place.
// 4a: error_state gets the web's failMsg look with its page
pub(super) fn did_not_load(id: &'static str, what: &str, why: &str, again: &'static str) -> AnyElement {
    div().w_full().child(w::error_state(id, format!("Could not load the {what}: {why}"), move |_, _, cx| act(again, "", "", cx))).into_any_element()
}

/// A run's or a trigger's row, as the driver reads it.
pub(super) fn row_props(r: &RunRow) -> Value { json!({ "id": r.id, "name": r.name, "project": r.project, "chip": r.chip, "tone": r.tone, "task": r.task, "meta": r.meta, "off": r.off, "tags": [r.tag1, r.tag2] }) }
