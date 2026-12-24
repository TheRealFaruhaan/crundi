//! The Factories tab's page: the head with Library, Runs and Cleanup, the
//! library's cards and templates, the runs; their loads; New, Import, Export,
//! Copy, Delete and Use a template; and what the tab shows in the page's place
//! (the editor, a run). The Cleanup page itself is cleanup.rs. Spec:
//! app/vendor/crundi-factories.js (`mountTab`).
//!
//! `ListView` is all that mod.rs places; `Page` is what it draws.

use super::{act, cleanup, editor, model::{self, arr, b, n, s}, parts::{self, btn, get, note, post, Card, Clean, RunRow, Tpl}, publish, run, store::{self, with, Leaf, Part, Shared}, Body};
use crundi_core::api::{Api, ApiError, ApiResult};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::collections::HashMap;

// ─── State ───

#[derive(Default)]
pub struct Tab {
    pub(super) view: String,
    pub(super) sub: String, // "" | editor | viewer | loading | error
    pub(super) sub_id: String,
    pub(super) sub_error: String,
    pub(super) picks: HashMap<String, bool>,
    pub(super) busy_tpl: String,
    pub(super) gn: u64,
    // What the tab shows (the Slint global's properties).
    pub(super) lib_loading: bool,
    pub(super) factories: Shared<Vec<Card>>,
    pub(super) templates: Shared<Vec<Tpl>>,
    pub(super) runs_loading: bool,
    pub(super) run_rows: Shared<Vec<RunRow>>,
    pub(super) clean_loading: bool,
    pub(super) clean_rows: Shared<Vec<Clean>>,
    pub(super) clean_days: String,
    /// The page whose lists are being read, and whether to read once more after.
    pub(super) out: Option<String>,
    pub(super) again: bool,
    /// Why the page's list, or the templates, did not come (only told while there is none).
    pub(super) failed: String,
    pub(super) tpl_failed: String,
}

/// The tab's page: the one of the three that is picked, and its rows.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Page {
    view: String, narrow: bool, cols: usize, loading: bool, failed: String, tpl_failed: String,
    factories: Shared<Vec<Card>>, templates: Shared<Vec<Tpl>>, runs: Shared<Vec<RunRow>>,
    pub(super) leftovers: Shared<Vec<Clean>>, pub(super) days: String,
}

/// Put in what the page and the tab's badge show now. What the tab shows: its
/// page, or what is open in the page's place.
pub(super) fn publish_tab(cx: &mut App) -> Body {
    let h = store::handles(cx);
    let (f, p) = (h.place.read(cx), h.fields.read(cx));
    let t = &f.tab;
    let body = match t.sub.as_str() { "viewer" => Body::Run(h.run.clone()), "editor" => Body::Edit(h.edit.clone()), "error" => Body::Error(t.sub_error.clone()), _ => Body::Page };
    let page = Page { view: t.view.clone(), narrow: parts::bounds_of(p, "fx-tab").map(|b| b.size.width < T::FACTORIES_NARROW).unwrap_or(false), ..Default::default() };
    let page = Page { failed: t.failed.clone(), tpl_failed: t.tpl_failed.clone(), ..page };
    let page = match t.view.as_str() {
        "runs" => Page { loading: t.runs_loading, runs: t.run_rows.clone(), ..page },
        "cleanup" => Page { loading: t.clean_loading, leftovers: t.clean_rows.clone(), days: t.clean_days.clone(), ..page },
        _ => Page { loading: t.lib_loading, cols: lib_cols(p), factories: t.factories.clone(), templates: t.templates.clone(), ..page },
    };
    let badge = f.badge.clone();
    Part::set(&h.shown.page, page, cx);
    Part::set(&h.shown.badge, badge, cx);
    body
}

// ─── The tab ───

pub(super) fn show_tab_view(cx: &mut App) {
    let view = with(cx, |s| s.tab.view.clone());
    match view.as_str() { "runs" => load_runs(cx), "cleanup" => cleanup::load_cleanup(cx), _ => load_library(cx) }
}

pub(super) fn set_view(v: &str, cx: &mut App) {
    with(cx, |s| { s.tab.view = v.to_string(); s.tab.failed.clear(); s.tab.tpl_failed.clear(); match v { "runs" => s.tab.runs_loading = true, "cleanup" => s.tab.clean_loading = true, _ => s.tab.lib_loading = true } });
    show_tab_view(cx);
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
    let was = with(cx, |s| { let w = s.tab.sub.clone(); s.tab.sub.clear(); s.tab.sub_id.clear(); w });
    if was == "viewer" { run::close(cx); }
    if was == "editor" { editor::reset_quiet(cx); }
    show_tab_view(cx);
}

/// ctx.openTab(runId): the Factories tab, on that run's graph.
pub(crate) fn open_run_in_tab(id: &str, cx: &mut App) {
    crate::util::show_tab(cx, "factories");
    let id = id.to_string();
    editor::leave(cx, move |cx| { with(cx, |s| s.tab.view = "runs".into()); open_sub("viewer", &id, cx); });
}

// ─── Reading a list ───

/// A read's answer among others in one call: one that failed says why in it,
/// a sign-in that ended ends the call.
pub(super) fn part(r: ApiResult) -> ApiResult { match r { Err(ApiError::SignedOut) => Err(ApiError::SignedOut), Err(e) => Ok(json!({ "ok": false, "error": e.to_string() })), ok => ok } }

/// The list `k` of an answer; or why there is none (not the same as an empty one).
pub(super) fn list_in(v: &Value, k: &str) -> Result<Vec<Value>, String> {
    match v.get(k).and_then(|x| x.as_array()) { Some(l) => Ok(l.clone()), None => Err(parts::err_text(v, "the server did not answer")) }
}

/// The page on show reads its lists: one request out, asked again meanwhile
/// it reads once more after. `put` puts the answer in.
pub(super) fn read_page(cx: &mut App, work: impl FnOnce(&Api) -> ApiResult + Send + 'static, put: impl FnOnce(&Value, &mut App) + 'static) {
    if crundi_shell::api(cx).is_none() { return; }
    let gn = with(cx, |s| { let t = &mut s.tab; if t.out.as_ref() == Some(&t.view) { t.again = true; return None; } t.gn += 1; t.out = Some(t.view.clone()); t.again = false; Some(t.gn) });
    let Some(gn) = gn else { return };
    crundi_shell::call(cx, work, move |r, cx| {
        if with(cx, |s| s.tab.gn != gn) { return; }
        let again = with(cx, |s| { s.tab.out = None; std::mem::take(&mut s.tab.again) });
        put(&r.unwrap_or_else(|e| json!({ "error": e })), cx);
        publish(cx);
        if again { show_tab_view(cx); }
    });
}

fn load_library(cx: &mut App) {
    read_page(cx, |api| Ok(json!({ "f": part(api.get("/api/factories"))?, "t": part(api.get("/api/factory-templates"))? })), |v, cx| {
        let (list, tpls) = (list_in(&v["f"], "factories"), list_in(&v["t"], "templates"));
        // What did not come leaves what is shown as it is.
        let have = store::handles(cx).lists.update(cx, |l, _| {
            let failed = match list { Ok(x) => { store::put_list(&mut l.factories, x); None } Err(e) => l.factories.is_none().then_some(e) };
            let tpl_failed = match tpls { Ok(x) => { l.templates.put(x); None } Err(e) => l.templates.is_empty().then_some(e) };
            (failed.unwrap_or_default(), tpl_failed.unwrap_or_default())
        });
        with(cx, |s| { (s.tab.failed, s.tab.tpl_failed) = have; s.tab.lib_loading = false; });
        render_library(cx);
    });
}

fn render_library(cx: &mut App) {
    let busy = with(cx, |s| s.tab.busy_tpl.clone());
    let (list, tpls) = { let l = store::handles(cx).lists; let l = l.read(cx); (l.factories.clone(), l.templates.clone()) };
    let list = list.unwrap_or_default();
    let now = model::now_ms();
    let cards: Vec<Card> = list.iter().map(|f| Card {
        id: s(f, "id"), name: s(f, "name"), runnable: b(f, "runnable"),
        chip: if b(f, "runnable") { "Ready".to_string() } else { format!("Draft · {} to fix", n(f, "errorCount") as i64) },
        desc: { let d = s(f, "description"); if d.is_empty() { "No description.".into() } else { d } },
        meta: model::factory_meta(f, now),
    }).collect();
    let tcards: Vec<Tpl> = tpls.iter().map(|t| Tpl {
        id: s(t, "id"), name: s(t, "name"), good_for: s(t, "goodFor"), description: s(t, "description"),
        team: arr(t, "team").iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(", "), busy: busy == s(t, "id"),
    }).collect();
    with(cx, |s| { s.tab.factories.put(cards); s.tab.templates.put(tcards); s.tab.lib_loading = false; });
}

pub(crate) fn run_row(r: &Value, now: f64, earlier: bool) -> RunRow {
    let (chip, cls) = model::status_chip(r);
    RunRow {
        id: s(r, "id"), name: s(r, "factoryName"), project: s(r, "project"), chip, tone: model::chip_tone(&cls).to_string(),
        task: s(r, "task"), meta: if earlier { model::earlier_meta(r, now) } else { model::run_meta(r, now) }, ..Default::default()
    }
}

fn load_runs(cx: &mut App) {
    read_page(cx, |api| api.get("/api/factory-runs"), |j, cx| {
        let runs = list_in(j, "runs");
        let now = model::now_ms();
        let rows = runs.as_ref().ok().map(|l| l.iter().map(|r| run_row(r, now, false)).collect::<Vec<RunRow>>());
        let failed = store::handles(cx).lists.update(cx, |l, _| match runs { Ok(x) => { store::put_list(&mut l.runs, x); None } Err(e) => l.runs.is_none().then_some(e) });
        with(cx, |s| { if let Some(rows) = rows { s.tab.run_rows.put(rows); } s.tab.failed = failed.unwrap_or_default(); s.tab.runs_loading = false; });
    });
}

// ─── The library's actions ───

fn new_factory(cx: &mut App) {
    parts::prompt(cx, "New factory", "Name the new factory", "New factory", "Create", |name, cx| {
        let Some(name) = name else { return };
        let name = if name.trim().is_empty() { "New factory".to_string() } else { name };
        post(cx, "/api/factories", json!({ "action": "create", "name": name }), |r, cx| {
            if !b(&r, "ok") { parts::toast_error(cx, &parts::err_text(&r, "Could not create it.")); return; }
            open_sub("editor", &s(&r["factory"], "id"), cx);
        });
    });
}

fn import_factory(cx: &mut App) {
    crundi_shell::run(cx, || crundi_core::driver::take_pick().or_else(|| rfd::FileDialog::new().add_filter("Factory", &["json"]).pick_file()).and_then(|p| std::fs::read_to_string(p).ok()), |text, cx| {
        let Some(text) = text else { return };
        post(cx, "/api/factories", json!({ "action": "import", "data": text }), |r, cx| {
            if !b(&r, "ok") { parts::toast_error(cx, &parts::err_text(&r, "Could not import it.")); return; }
            parts::toast_ok(cx, &model::import_toast(&r));
            load_library(cx);
        });
    });
}

fn name_of(cx: &mut App, id: &str) -> String {
    store::handles(cx).lists.read(cx).factory(id).map(|f| s(f, "name")).unwrap_or_default()
}

fn export_factory(id: &str, cx: &mut App) {
    let name = name_of(cx, id);
    get(cx, format!("/api/factories/export?id={}", parts::enc(id)), move |r, cx| {
        if !b(&r, "ok") { parts::toast_error(cx, &parts::err_text(&r, "Could not export it.")); return; }
        let text = serde_json::to_string_pretty(&r["data"]).unwrap_or_default();
        let file = model::export_name(&name);
        crundi_shell::run(cx, move || {
            let path = crundi_core::driver::take_pick().or_else(|| rfd::FileDialog::new().set_title(format!("Save {file}")).set_file_name(&file).save_file());
            path.map(|p| std::fs::write(&p, text).map(|_| p.display().to_string()).map_err(|e| e.to_string()))
        }, |res, cx| match res { Some(Ok(p)) => parts::toast_ok(cx, &format!("Saved {p}")), Some(Err(e)) => parts::toast_error(cx, &e), None => {} });
    });
}

fn delete_factory(id: &str, cx: &mut App) {
    let name = name_of(cx, id);
    let id = id.to_string();
    let msg = format!("Delete \"{name}\"? Runs that already started keep their own copy.");
    parts::confirm(cx, "Delete factory", &msg, "Delete", true, move |ok, cx| {
        if !ok { return; }
        post(cx, "/api/factories", json!({ "action": "delete", "id": id }), |r, cx| { if !b(&r, "ok") { parts::toast_error(cx, &parts::err_text(&r, "That did not work.")); } load_library(cx); });
    });
}

fn use_template(id: &str, cx: &mut App) {
    with(cx, |st| st.tab.busy_tpl = id.to_string());
    let name = store::handles(cx).lists.read(cx).template(id).map(|t| s(t, "name")).unwrap_or_default();
    render_library(cx);
    post(cx, "/api/factories", json!({ "action": "fromTemplate", "templateId": id }), move |r, cx| {
        with(cx, |s| s.tab.busy_tpl.clear());
        render_library(cx);
        if !b(&r, "ok") { parts::toast_error(cx, &parts::err_text(&r, "Could not copy it.")); return; }
        parts::toast_ok(cx, &format!("\"{name}\" is in your factories now. Change it however you like."));
        open_sub("editor", &s(&r["factory"], "id"), cx);
    });
}

// ─── What a button does ───

pub(super) fn on_act(a: &str, x: &str, _: &str, cx: &mut App) -> bool {
    match a {
        "view" => set_view(x, cx),
        "new" => new_factory(cx),
        "import" => import_factory(cx),
        "edit" => open_sub("editor", x, cx),
        "copy" => post(cx, "/api/factories", json!({ "action": "duplicate", "id": x }), |r, cx| { if !b(&r, "ok") { parts::toast_error(cx, &parts::err_text(&r, "That did not work.")); } load_library(cx); }),
        "export" => export_factory(x, cx),
        "delete" => delete_factory(x, cx),
        "use-template" => use_template(x, cx),
        "open-run" => open_run_in_tab(x, cx),
        "sub-back" => close_sub(cx),
        "retry" => show_tab_view(cx),
        _ => return false,
    }
    true
}

// ─── Drawing ───

/// The tab's page, placed by the area's `Screen` (layout: its one leaf).
pub struct ListView(Entity<Leaf<Page>>);
impl ListView {
    pub fn new(cx: &mut App) -> Entity<ListView> {
        let h = store::handles(cx);
        let page = Leaf::new("factories", &h.shown.page, &h.fields, tab_page, cx);
        cx.new(|_| ListView(page))
    }
}
impl Render for ListView {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size_full().child(Leaf::full(&self.0)) }
}

fn lib_cols(p: &parts::P) -> usize {
    let w = parts::bounds_of(p, "fx-lib").map(|b| f32::from(b.size.width)).unwrap_or(900.0);
    let (gap, min) = (f32::from(T::SP_12), f32::from(T::FACTORIES_CARD_MIN));
    (((w + gap) / (min + gap)).floor() as usize).max(1)
}

fn grid(cols: usize, cells: Vec<AnyElement>) -> Div {
    let mut out = div().flex().flex_col().gap(T::SP_12).w_full();
    let mut cells = cells.into_iter().peekable();
    while cells.peek().is_some() {
        let mut row = div().flex().gap(T::SP_12).w_full();
        for i in 0..cols {
            let c = cells.next();
            row = row.child(div().flex().flex_col().flex_1().min_w_0().when_some(c, |d, c| d.child(c)));
            let _ = i;
        }
        out = out.child(row);
    }
    out
}

fn factory_card(i: usize, f: &Card) -> AnyElement {
    let id = f.id.clone();
    let a = |what: &'static str, id: String| move |_: &ClickEvent, _: &mut Window, cx: &mut App| act(what, &id, "", cx);
    w::card().flex_1().min_w_0().overflow_hidden().px(T::SP_16).py(T::SP_12).gap(T::SP_8)
        .child(div().flex().items_center().gap(T::SP_8)
            .child(div().flex_1().min_w_0().truncate().text_size(T::TEXT_14).font_weight(T::W_SEMIBOLD).child(f.name.clone()))
            .child(w::tag(f.chip.clone(), if f.runnable { "ok" } else { "warn" })))
        .child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).line_clamp(2).text_ellipsis().child(f.desc.clone()))
        .child(div().text_size(T::TEXT_11).text_color(T::text_muted()).truncate().child(f.meta.clone()))
        .child(div().flex_1())
        .child(div().flex().flex_wrap().gap(T::SP_6)
            .child(btn(("fx-edit", i), "Edit", Some(IconName::Pencil), "primary", true, false).on_click(a("edit", id.clone())))
            .child(btn(("fx-start", i), "Start", Some(IconName::Play), "", f.runnable, false).when(!f.runnable, |b| b.tooltip("Fix it in the editor first")).on_click(a("start-one", id.clone())))
            .child(btn(("fx-copy", i), "Copy", Some(IconName::Copy), "ghost", true, false).on_click(a("copy", id.clone())))
            .child(btn(("fx-export", i), "Export", Some(IconName::Download), "ghost", true, false).on_click(a("export", id.clone())))
            .child(btn(("fx-delete", i), "Delete", Some(IconName::Trash), "ghost-danger", true, false).on_click(a("delete", id))))
        .into_any_element()
}

fn template_card(i: usize, t: &Tpl) -> AnyElement {
    let id = t.id.clone();
    w::card().flex_1().min_w_0().overflow_hidden().px(T::SP_16).py(T::SP_12).gap(T::SP_8)
        .child(div().flex().items_center().gap(T::SP_8)
            .child(div().flex_1().min_w_0().truncate().text_size(T::TEXT_14).font_weight(T::W_SEMIBOLD).child(t.name.clone()))
            .child(w::tag("Template", "")))
        .child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).line_clamp(3).text_ellipsis().child(t.good_for.clone()))
        .child(div().text_size(T::TEXT_11).text_color(T::text_muted()).child(t.description.clone()))
        .child(div().text_size(T::TEXT_11).text_color(T::text_muted()).child(format!("Team: Manager, {}", t.team)))
        .child(div().flex_1())
        .child(div().child(btn(("fx-use", i), "Use this", Some(IconName::Copy), "primary", !t.busy, false).on_click(move |_, _, cx| act("use-template", &id, "", cx))))
        .into_any_element()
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

fn tab_page(u: &Page, p: &mut parts::P, window: &mut Window, cx: &mut Context<parts::P>) -> AnyElement {
    let (view, narrow, loading) = (u.view.as_str(), u.narrow, u.loading);
    let pad = if narrow { T::SP_10 } else { T::SP_16 };
    let seg_on = match view { "runs" => 1, "cleanup" => 2, _ => 0 };
    let head = div().flex().flex_none().items_center().gap(T::SP_8).px(pad).py(T::SP_10).border_b_1().border_color(T::border())
        .child(div().text_size(T::TEXT_15).font_weight(T::W_SEMIBOLD).child("Factories"))
        .child(w::segmented("fx-seg", &["Library", "Runs", "Cleanup"], seg_on, |i, _, cx| act("view", match i { 1 => "runs", 2 => "cleanup", _ => "library" }, "", cx)))
        .child(div().flex_1())
        .when(view == "library", |d| d
            .child(btn("fx-start-one", "Start one", Some(IconName::Play), "", true, narrow).on_click(|_, _, cx| act("start-one", "", "", cx)))
            .child(btn("fx-import", "Import", Some(IconName::Upload), "ghost", true, narrow).on_click(|_, _, cx| act("import", "", "", cx)))
            .child(btn("fx-new", "New factory", Some(IconName::Plus), "primary", true, narrow).on_click(|_, _, cx| act("new", "", "", cx))));
    let mut body = div().id("fx-body").relative().flex().flex_col().flex_1().min_h_0().overflow_y_scroll().p(pad).gap(T::SP_12);
    if !u.failed.is_empty() {
        let what = match view { "runs" => "runs", "cleanup" => "leftovers", _ => "factories" };
        body = body.child(did_not_load("fx-failed", what, &u.failed, "retry"));
    }
    match view {
        // (Nothing to say of a list nobody knows.)
        "runs" | "cleanup" if !u.failed.is_empty() => {}
        "runs" => {
            let rows = &u.runs;
            body = body.gap(T::SP_8);
            if !loading && rows.is_empty() { body = body.child(note("note", "No runs yet. Start a factory from the Library, or from a project's Factory panel.")); }
            for (i, r) in rows.iter().enumerate() { let id = r.id.clone(); body = body.child(run_row_view(("fx-run", i), r, true, move |cx| act("open-run", &id, "", cx))); }
        }
        "cleanup" => {
            if loading { body = body.child(note("note", "Looking for leftovers…")); } else { body = body.gap(T::SP_10).child(cleanup::cleanup_body(u, p, window, cx)); }
        }
        _ => {
            let (cards, tpls, cols) = (&u.factories, &u.templates, u.cols);
            body = body.child(div().relative().w_full().h(px(1.)).child(parts::probe(cx.entity(), "fx-lib", |_, _| {})));
            if loading { body = body.child(note("note", "Loading…")); }
            if !loading && cards.is_empty() && u.failed.is_empty() {
                body = body.child(note("note", "No factories of your own yet. A factory is a team: a Manager who owns the change request and employees with personas, wired together as a flow of steps and decisions. Start from one of the templates below, build your own with New factory, or ask any Claude chat to build one for you."));
            }
            body = body.child(grid(cols, cards.iter().enumerate().map(|(i, c)| factory_card(i, c)).collect()));
            if !loading && !u.tpl_failed.is_empty() && u.failed.is_empty() { body = body.child(did_not_load("fx-tpl-failed", "templates", &u.tpl_failed, "retry")); }
            if !loading && !tpls.is_empty() {
                body = body.child(div().flex().flex_col().gap(T::SP_2).pt(T::SP_8)
                    .child(div().text_size(T::TEXT_14).font_weight(T::W_BOLD).child("Templates"))
                    .child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child("Modelled on how real teams work. Use one as it is, copy it and change it to fit how your team works, or build your own from scratch.")));
                body = body.child(grid(cols, tpls.iter().enumerate().map(|(i, t)| template_card(i, t)).collect()));
            }
        }
    }
    div().relative().flex().flex_col().size_full().min_h_0()
        .child(parts::probe(cx.entity(), "fx-tab", |_, _| {}))
        .child(head).child(body).into_any_element()
}

// ─── The driver ───

/// The driver's "factories-<name>" actions of the tab's page.
pub(super) fn test_ui(name: &str, _: &[String], _: &mut Window, cx: &mut App) -> Option<Value> {
    match name {
        "badge" => Some(json!({ "ok": true, "badge": with(cx, |s| s.badge.clone()) })),
        _ => None,
    }
}

/// A run's or a trigger's row, as the driver reads it.
pub(super) fn row_props(r: &RunRow) -> Value { json!({ "id": r.id, "name": r.name, "project": r.project, "chip": r.chip, "tone": r.tone, "task": r.task, "meta": r.meta, "off": r.off, "tags": [r.tag1, r.tag2] }) }

/// The page's part of the area's state.
pub(super) fn state(out: &mut Value, cx: &mut App) {
    let cols = parts::pwith(cx, |p| lib_cols(p));
    with(cx, |s| {
        (out["view"], out["sub"], out["subError"], out["badge"]) = (json!(s.tab.view), json!(s.tab.sub), json!(s.tab.sub_error), json!(s.badge));
        out["library"] = json!({
            "loading": s.tab.lib_loading, "empty": s.tab.factories.is_empty(), "cols": cols, "failed": s.tab.failed, "templatesFailed": s.tab.tpl_failed,
            "factories": s.tab.factories.iter().map(|c| json!({ "id": c.id, "name": c.name, "runnable": c.runnable, "chip": c.chip, "desc": c.desc, "meta": c.meta })).collect::<Vec<_>>(),
            "templates": s.tab.templates.iter().map(|c| json!({ "id": c.id, "name": c.name, "team": c.team })).collect::<Vec<_>>(),
        });
        out["runs"] = json!({ "loading": s.tab.runs_loading, "items": s.tab.run_rows.iter().map(row_props).collect::<Vec<_>>() });
    });
}
