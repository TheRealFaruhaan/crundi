//! The map's dialogs in the one modal layer, and the link picker.

use super::*;
use crate::util::{enc, truthy};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

#[derive(Clone, Debug, Default)]
pub(super) struct LinkRow { pub(super) task: String, pub(super) todo: String, pub(super) text: String, pub(super) status: String, pub(super) done: bool }

pub(super) fn open_link(id: &str, window: &mut Window, cx: &mut App) {
    let (node, parent) = with(cx, |s| {
        let n = s.nodes.iter().find(|n| n.id == id).cloned();
        let p = n.as_ref().and_then(|n| n.parent.as_ref()).and_then(|p| s.nodes.iter().find(|x| &x.id == p).cloned());
        (n, p)
    });
    if node.is_none() { return; }
    // A child strictly keeps its parent's project.
    let locked = parent.map(|p| p.eff).unwrap_or_default();
    let mut keys: Vec<String> = vec![];
    let mut names: Vec<SharedString> = vec![];
    for p in crundi_shell::stores(cx).projects.read(cx).list.clone() {
        names.push(if p.name.is_empty() { p.alias.clone().into() } else { p.name.clone().into() });
        keys.push(p.alias);
    }
    if !locked.is_empty() && !keys.contains(&locked) { keys.insert(0, locked.clone()); names.insert(0, locked.clone().into()); }
    let cur = crundi_shell::project(cx);
    let sel = if !locked.is_empty() { keys.iter().position(|k| *k == locked).unwrap_or(0) } else { keys.iter().position(|k| *k == cur).unwrap_or(0) };
    let lname = name_of(&project_names(cx), &locked);
    let e = with(cx, |s| {
        s.link_id = id.to_string(); s.l_keys = keys; s.l_board = Value::Null;
        s.l_names = names; s.l_sel = sel; s.l_locked = !locked.is_empty();
        s.l_locked_text = format!("Scoped to \u{201c}{lname}\u{201d} (inherited from parent) \u{2014} can only link tasks in this project.");
        s.l_open = true; s.l_rows.clear();
        s.ui.as_ref().map(|u| u.l_search.clone())
    });
    set_line(e.clone(), "", window, cx);
    super::open_dialog(super::Dlg::Link, window, cx);
    if let Some(e) = e { e.update(cx, |st, cx| st.focus(window, cx)); }
    load_link_board(cx);
    redraw(cx);
}

pub(super) fn l_project(cx: &mut App) -> String { with(cx, |s| s.l_keys.get(s.l_sel).cloned()).unwrap_or_default() }

pub(super) fn load_link_board(cx: &mut App) {
    let proj = l_project(cx);
    let label = format!("Scope to \u{201c}{}\u{201d} (no task)", name_of(&project_names(cx), &proj));
    let g_ = with(cx, |s| { s.l_scope_label = label; s.l_loading = true; s.l_gen += 1; s.l_gen });
    let path = format!("/api/kanban?project={}", enc(&proj));
    crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
        if with(cx, |s| s.l_gen != g_) { return; }
        let b = r.ok().filter(|v| truthy(&v["ok"])).map(|v| v["board"].clone()).unwrap_or(json!({ "tasks": [] }));
        with(cx, |s| { s.l_board = b; s.l_loading = false; });
        link_list(cx);
        redraw(cx);
    });
}

pub(super) fn link_list(cx: &mut App) {
    let q = with(cx, |s| s.ui.as_ref().map(|u| u.l_search.clone())).map(|e| e.read(cx).value().to_string()).unwrap_or_default().trim().to_lowercase();
    with(cx, |s| {
        let mut rows = vec![];
        for t in s.l_board.get("tasks").and_then(|x| x.as_array()).cloned().unwrap_or_default() {
            let title = s_of(&t, "title");
            let t_match = q.is_empty() || title.to_lowercase().contains(&q);
            let todos: Vec<Value> = t.get("todos").and_then(|x| x.as_array()).cloned().unwrap_or_default().into_iter().filter(|td| !truthy(&td["deleted"])).collect();
            let hits: Vec<&Value> = todos.iter().filter(|td| q.is_empty() || s_of(td, "text").to_lowercase().contains(&q)).collect();
            if !t_match && hits.is_empty() { continue; }
            let tid = s_of(&t, "id");
            rows.push(LinkRow { task: tid.clone(), todo: String::new(), text: title, status: s_of(&t, "status").replacen('_', " ", 1), done: false });
            let shown: Vec<&Value> = if q.is_empty() { todos.iter().collect() } else { hits };
            for td in shown { rows.push(LinkRow { task: tid.clone(), todo: s_of(td, "id"), text: s_of(td, "text"), status: String::new(), done: truthy(&td["done"]) }); }
        }
        s.l_rows = rows;
    });
}

pub(super) fn close_link(window: &mut Window, cx: &mut App) {
    let was = with(cx, |s| std::mem::replace(&mut s.l_open, false));
    if was && w::modal_open(cx) { w::close_dialog(window, cx); }
    focus_canvas(window, cx);
    redraw(cx);
}

pub(super) fn l_act(a: &str, x: &str, y: &str, window: &mut Window, cx: &mut App) {
    let id = with(cx, |s| s.link_id.clone());
    match a {
        "project" => { with(cx, |s| s.l_sel = x.parse().unwrap_or(0)); load_link_board(cx); redraw(cx); }
        "search" => { link_list(cx); redraw(cx); }
        "scope" => {
            let proj = l_project(cx);
            if proj.is_empty() { return; }
            post(json!({ "action": "scopeProject", "id": id, "project": proj }), cx, |d, window, cx| { if truthy(&d["ok"]) { close_link(window, cx); load(cx); } });
        }
        "pick" => {
            let mut body = json!({ "action": "linkNode", "id": id, "project": l_project(cx), "taskId": x });
            if !y.is_empty() { body["todoId"] = json!(y); }
            post(body, cx, |d, window, cx| { if truthy(&d["ok"]) { close_link(window, cx); load(cx); } });
        }
        _ => close_link(window, cx),
    }
}

/// The link picker (#link-modal): the project, a search, "Scope to …", and
/// the project's tasks with their subtasks.
pub(super) fn link(s: &M) -> Option<AnyElement> {
    let u = s.ui.as_ref()?;
    let mut list = div().id("mml-list").flex().flex_col().max_h(T::MINDMAP_LIST_MAX_H).overflow_y_scroll().rounded(T::R_CONTROL).border_1().border_color(T::border()).p(px(1.));
    if s.l_loading || s.l_rows.is_empty() {
        list = list.child(div().flex().justify_center().py(T::SP_16).text_size(T::TEXT_13).text_color(T::text_muted())
            .child(if s.l_loading { "Loading…" } else { "No matching tasks or subtasks." }));
    } else {
        for (i, r) in s.l_rows.iter().enumerate() {
            let (task, todo) = (r.task.clone(), r.todo.clone());
            let sub = !r.todo.is_empty();
            let icon = if !sub { IconName::SquareKanban } else if r.done { IconName::SquareCheck } else { IconName::Square };
            let meta = if r.status.is_empty() { String::new() } else { format!("[{}]", r.status) };
            list = list.child(w::list_row(("mml-row", i), icon, r.text.clone(), "", meta, false).when(sub, |d| d.pl(T::SP_24 + T::SP_4))
                .on_click(move |_, window, cx| super::l_act("pick", &task, &todo, window, cx)));
        }
    }
    let col = div().flex().flex_col().gap(T::SP_10).p(T::SP_16)
        .child(div().text_size(T::TEXT_16).font_weight(T::W_SEMIBOLD).text_color(T::text()).child("Scope to a project \u{2014} or link a task"))
        .child(div().flex().items_center().gap(T::SP_8)
            .child(w::dropdown::dropdown_of("mml-project", s.l_names.clone(), s.l_sel, s.l_locked, false, |i, window, cx| super::l_act("project", &i.to_string(), "", window, cx)))
            .child(div().flex_1().child(w::input(&u.l_search))))
        // .lm-locked: a child keeps its parent's project.
        .when(s.l_locked, |d| d.child(div().flex().gap(T::SP_6).text_size(T::TEXT_12).text_color(T::yellow())
            .child(div().pt(px(1.)).child(w::icon(IconName::Lock, T::ICON_SM))).child(div().flex_1().min_w_0().child(s.l_locked_text.clone()))))
        .child(w::button("mml-scope", s.l_scope_label.clone()).icon(IconName::Folder).w_full().on_click(|_, window, cx| super::l_act("scope", "", "", window, cx)))
        .child(div().flex().justify_center().text_size(T::TEXT_11).text_color(T::text_muted()).child("\u{2014} or link a specific task \u{2014}"))
        .child(list)
        .child(w::button("mml-cancel", "Cancel").w_full().on_click(|_, window, cx| super::l_act("cancel", "", "", window, cx)));
    Some(col.track_focus(&u.l_focus).into_any_element())
}

#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Dlg { Detail, Link, Help }

/// A dialog's body: a view of its own (it redraws as the map's state does
/// while it is open; it is open only now and then).
pub struct DlgView { pub(super) kind: Dlg, pub(super) store: Entity<M>, pub(super) _sub: Subscription }

impl Render for DlgView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let s = self.store.read(cx);
        let body = match self.kind { Dlg::Detail => detail(s), Dlg::Link => link(s), Dlg::Help => help_sheet(s) };
        div().children(body)
    }
}

/// Open a dialog over the window; Esc closes it (as its Close / Cancel).
pub(crate) fn open_dialog(kind: Dlg, window: &mut Window, cx: &mut App) {
    let store = super::store(cx);
    let v = cx.new(|cx| DlgView { kind, store: store.clone(), _sub: cx.observe(&store, |_, _, cx| cx.notify()) });
    let width = if kind == Dlg::Help { T::DIALOG_W_XL } else { T::MINDMAP_DIALOG_W };
    w::modal(window, cx, width, v.into(), move |window, cx| match kind {
        Dlg::Detail => super::d_act("dismiss", window, cx),
        Dlg::Link => super::l_act("cancel", "", "", window, cx),
        Dlg::Help => super::h_act("close", window, cx),
    });
}
