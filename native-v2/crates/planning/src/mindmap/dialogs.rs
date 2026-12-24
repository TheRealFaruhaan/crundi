//! What is asked about an idea (MM13 to MM17): to delete it, where to move
//! it, what to link it to. Move and Link stay open until the server has
//! answered, and say why when it refused.

use super::{sizes::*, *};
use crate::util::{enc, truthy};
use crundi_core::driver::rendered;
use crundi_theme::{Ico, T};
use crundi_widgets::{self as w, IconName, Kind};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

/// The one dialog of the map that is open (for its own answers, the driver).
#[derive(Clone)]
pub(super) enum Dlg { Move(Entity<MoveTo>), Link(Entity<LinkTo>), Help(Entity<help::Sheet>) }

/// A dialog's title, and what may stand beside it.
pub(super) fn dialog_head(title: impl Into<SharedString>, beside: Option<AnyElement>) -> Div {
    div().flex().items_center().gap(T::S_2).px(T::S_5).pt(T::S_4).pb(T::S_1)
        .child(div().flex_1().min_w_0().text_size(T::TX_TITLE).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1()).child(title.into())).children(beside)
}
pub(super) fn dialog_foot() -> Div { w::modal_foot().px(T::S_5).pb(T::S_5) }

/// A dialog over the window; closed by Esc, the scrim or a button of its own.
pub(super) fn open_dialog(d: Dlg, back: Option<At>, window: &mut Window, cx: &mut App) {
    // (Details over the map give way, and come back when it closes.)
    let over = back.as_ref().and_then(|at| detail_of(at, cx).filter(|d| d.read(cx).sheet).map(|d| (at.clone(), d.read(cx).id.clone())));
    if let Some(d) = over.as_ref().and_then(|(at, _)| at.update(cx, |m, _| m.detail.take())) { d.update(cx, |d, _| d.sheet = false); }
    quiet(cx, |x| (x.dialog, x.after_dialog) = (Some(d.clone()), over));
    let (view, width): (AnyView, _) = match d { Dlg::Move(v) => (v.into(), T::FORM_W), Dlg::Link(v) => (v.into(), T::FORM_W), Dlg::Help(v) => (v.into(), T::FORM_W_WIDE) };
    w::modal_pinned(window, cx, width, view, dialog_gone);
}

pub(super) fn close_dialog(window: &mut Window, cx: &mut App) { w::close_dialog(window, cx); dialog_gone(window, cx); }

fn dialog_gone(window: &mut Window, cx: &mut App) {
    let (was, over) = quiet(cx, |d| (d.dialog.take(), d.after_dialog.take()));
    if was.is_none() { return; }
    match over { Some((at, id)) => open_detail(&at, &id, window, cx), None => { let at = front(window, cx); focus_canvas(&at, window, cx); } }
}
/// It worked: the dialog closes, if it is still this one.
fn worked(me: EntityId, at: &WeakEntity<M>, cx: &mut App) {
    let mine = of(cx, |d| match &d.dialog { Some(Dlg::Move(v)) => v.entity_id() == me, Some(Dlg::Link(v)) => v.entity_id() == me, _ => false });
    if let (true, Some(at)) = (mine, at.upgrade()) { soon(&at, cx, |_, window, cx| close_dialog(window, cx)); }
    load(cx);
}

// ─── Delete ───

/// "Delete this idea and the 3 ideas under it?"
pub(super) fn delete_words(under: usize) -> String { if under > 0 { format!("Delete this idea and the {} under it?", plural(under, "idea")) } else { "Delete this idea?".into() } }

/// Asked, and open until the server has answered. (One that is not on the
/// server yet just goes.)
pub(super) fn ask_delete(at: &At, id: &str, window: &mut Window, cx: &mut App) {
    let Some(n) = node(id, cx) else { return };
    let under = of(cx, |d| tree::under(&d.nodes, id));
    let (keys, map) = (window.focused(cx), at.clone());
    let (at, id) = (at.downgrade(), id.to_string());
    let f = w::Form { title: "Delete idea".into(), intro: delete_words(under).into(), ok: "Delete".into(), danger: true, ..Default::default() };
    w::form(window, cx, f, move |_, reply, window, cx| {
        let (at, id2) = (at.clone(), id.clone());
        let gone = move |cx: &mut App| {
            let set = deleted(&id2, cx);
            let Some(at) = at.upgrade() else { return };
            at.update(cx, |m, _| if set.contains(&m.sel) { m.sel.clear(); });
            if detail_of(&at, cx).is_some_and(|d| set.contains(&d.read(cx).id)) { close_detail(&at, cx); }
            marked(&at, cx);
        };
        if n.pending { gone(cx); reply.done(window, cx); return; }
        let win = window.window_handle();
        ask(json!({ "action": "deleteNode", "id": id }), cx, move |r, cx| match r {
            Ok(_) => { let _ = cx.update_window(win, |_, window, cx| reply.done(window, cx)); gone(cx); }
            Err(why) => reply.refused(if why.is_empty() { "It was not deleted".to_string() } else { why }, None, cx),
        });
    }, move |done, window, cx| if done { focus_canvas(&map, window, cx) } else if let Some(k) = &keys { k.focus(window, cx) });
}

// ─── A list to pick from ───

/// A search, and the tree it narrows.
struct Pick { q: Entity<w::InputState>, tree: Entity<w::Tree>, scroll: ScrollHandle }

impl Pick {
    fn new<V: 'static>(hint: &'static str, name: &'static str, window: &mut Window, cx: &mut Context<V>, picked: fn(&mut V, &str, &mut Context<V>), typed: fn(&mut V, &mut Context<V>)) -> (Pick, Subscription) {
        let q = cx.new(|cx| w::InputState::new(window, cx).placeholder(hint));
        let sub = cx.subscribe(&q, move |v: &mut V, _, e: &w::InputEvent, cx| if matches!(e, w::InputEvent::Change) { typed(v, cx); });
        let (scroll, me) = (ScrollHandle::new(), cx.entity().downgrade());
        let tree = cx.new(|cx| w::Tree::new(name, cx).in_scroll(&scroll).on_pick(move |r, _, cx| { let id = r.id.to_string(); let _ = me.update(cx, |v, cx| picked(v, &id, cx)); }));
        (Pick { q, tree, scroll }, sub)
    }
    fn words(&self, cx: &App) -> String { self.q.read(cx).value().trim().to_lowercase() }
    fn show(&self, rows: Vec<w::TreeRow>, cx: &mut App) { self.tree.update(cx, |t, cx| t.set_rows(rows, cx)); }
    fn list(&self, id: &'static str, window: &Window) -> Div {
        div().relative().child(div().id(id).max_h((window.viewport_size().height / 2.).min(px(PICK_TREE))).overflow_y_scroll().track_scroll(&self.scroll).child(self.tree.clone())).child(w::bar_over("mm-pick-bar", &self.scroll))
    }
}

/// Under the list: nothing found, why the server refused.
fn quiet_line(t: &'static str) -> Div { div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(t) }

// ─── Move ───

pub struct MoveTo { id: String, at: WeakEntity<M>, pub(super) title: String, pub(super) up: bool, pub(super) down: bool, pub(super) top: bool, place: (Option<String>, usize), pick: Pick, rows: Vec<(String, usize, String)>, pub(super) why: String, busy: bool, _sub: Subscription }

/// Every idea it could go under, in the map's own order, by depth: not
/// itself, not what is under it, not the one it is under.
pub(super) fn may_hold(nodes: &[Node], id: &str) -> Vec<(String, usize, String)> {
    let mut banned = tree::subtree(nodes, id);
    if let Some(p) = nodes.iter().find(|n| n.id == id).and_then(|n| n.parent.clone()) { banned.insert(p); }
    fn walk(nodes: &[Node], up: Option<&str>, depth: usize, out: &mut Vec<(String, usize, String)>) {
        for n in nodes.iter().filter(|n| n.parent.as_deref().filter(|p| nodes.iter().any(|x| x.id == *p)) == up) {
            out.push((n.id.clone(), depth.min(4), n.text.clone()));
            if depth < 32 { walk(nodes, Some(&n.id), depth + 1, out); }
        }
    }
    let mut all = vec![];
    walk(nodes, None, 0, &mut all);
    all.retain(|r| !banned.contains(&r.0));
    all
}

pub(super) fn open_move(at: &At, id: &str, window: &mut Window, cx: &mut App) {
    let Some(n) = node(id, cx) else { return };
    let (rows, i, count) = of(cx, |d| {
        let sibs: Vec<&str> = d.nodes.iter().filter(|x| x.parent == n.parent).map(|x| x.id.as_str()).collect();
        (may_hold(&d.nodes, id), sibs.iter().position(|x| *x == id).unwrap_or(0), sibs.len())
    });
    let (place, title) = ((n.parent.clone(), i), format!("Move \u{201c}{}\u{201d}", tree::trunc(&n.text, 40)));
    let v = cx.new(|cx| {
        let (pick, _sub) = Pick::new("Search ideas\u{2026}", "Put it under", window, cx, |m: &mut MoveTo, id, cx| m.go("under", id, cx), |m, cx| m.narrow(cx));
        let m = MoveTo { id: id.to_string(), at: at.downgrade(), title, up: i > 0, down: i + 1 < count, top: n.parent.is_some(), place, pick, rows, why: String::new(), busy: false, _sub };
        m.narrow(cx);
        m
    });
    let q = v.read(cx).pick.q.clone();
    open_dialog(Dlg::Move(v), Some(at.clone()), window, cx);
    q.update(cx, |q, cx| q.focus(window, cx));
}

impl MoveTo {
    fn narrow(&self, cx: &mut App) {
        let q = self.pick.words(cx);
        let rows = self.rows.iter().filter(|r| q.is_empty() || r.2.to_lowercase().contains(&q)).map(|r| w::tree_row(r.0.clone(), r.2.clone(), if q.is_empty() { r.1 } else { 0 }, w::TreeKind::Step).icon(Ico::Mindmap)).collect();
        self.pick.show(rows, cx);
    }
    pub(super) fn ids(&self, cx: &App) -> Vec<String> { self.pick.tree.read(cx).ids().iter().map(|x| x.to_string()).collect() }

    /// "up", "down", "top", or "under" an idea.
    pub(super) fn go(&mut self, how: &str, to: &str, cx: &mut Context<Self>) {
        if self.busy { return; }
        let (up, i) = self.place.clone();
        let (parent, index) = match how { "up" if i > 0 => (up, Some(i - 1)), "down" => (up, Some(i + 1)), "top" => (None, None), "under" => (Some(to.to_string()), None), _ => return };
        (self.busy, self.why) = (true, String::new());
        cx.notify();
        let (me, id, at, view) = (cx.entity_id(), self.id.clone(), self.at.clone(), cx.entity().downgrade());
        cx.defer(move |cx| move_asked(&id, parent.clone(), index, cx, move |r, cx| match r {
            Ok(()) => {
                if let (Some(p), Some(at)) = (&parent, at.upgrade()) { at.update(cx, |m, _| m.collapsed.remove(p)); }
                worked(me, &at, cx);
            }
            Err(why) => match view.upgrade() {
                Some(v) if of(cx, |d| matches!(&d.dialog, Some(Dlg::Move(m)) if m.entity_id() == me)) => v.update(cx, |v, cx| { (v.busy, v.why) = (false, why); cx.notify(); }),
                _ => say(cx, &why),
            },
        }));
    }
}

impl Render for MoveTo {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("mindmap-move");
        let go = |how: &'static str| cx.listener(move |m: &mut Self, _: &ClickEvent, _, cx| m.go(how, "", cx));
        let (up, down, top) = (go("up"), go("down"), go("top"));
        let rows = div().flex().flex_col().mx(-T::S_2)
            .when(self.up, |d| d.child(todo_row("mmm-up", Ico::ChevronUp, "Move up", false, up)))
            .when(self.down, |d| d.child(todo_row("mmm-down", Ico::ChevronDown, "Move down", false, down)))
            .when(self.top, |d| d.child(todo_row("mmm-top", Ico::ArrowUp, "Make it a top-level idea", false, top)));
        let body = div().flex().flex_col().gap(T::S_3).px(T::S_5).py(T::S_1)
            .when(self.up || self.down || self.top, |d| d.child(rows))
            .child(w::field_label("Put it under").mt(T::S_1).mb(T::S_2)).child(w::search_field(&self.pick.q).h(T::H_SM)).child(self.pick.list("mmm-list", window))
            .when(self.rows.is_empty(), |d| d.child(quiet_line("No other idea to put it under")))
            .when(!self.why.is_empty(), |d| d.child(w::alert_line(self.why.clone())));
        w::dialog("mmm-body", dialog_head(self.title.clone(), None), body, Some(dialog_foot().child(w::button("mmm-cancel", "Cancel").on_click(|_, window, cx| close_dialog(window, cx))).into_any_element()))
    }
}

// ─── Link ───

pub struct LinkTo {
    id: String, at: WeakEntity<M>,
    /// The projects to choose from (alias, name), and the one chosen. Under
    /// an idea with a project it is that one's, and there is no choice.
    pub(super) projects: Vec<(String, String)>, pub(super) on: usize, pub(super) locked: bool,
    board: Option<Value>, failed: Option<w::LoadError>, asked: u64,
    pick: Pick, pub(super) rows: Vec<LinkRow>, pub(super) why: String, busy: bool, _sub: Subscription,
}

/// A card of the board, or a subtask of one.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct LinkRow { pub(super) task: String, pub(super) todo: String, pub(super) text: String, pub(super) status: String, pub(super) done: bool }

/// The board's cards with their subtasks under them, less the deleted ones;
/// with words, those that have them (a card also for its subtask's).
pub(super) fn link_rows(board: &Value, q: &str) -> Vec<LinkRow> {
    let list = |v: &Value| v.as_array().cloned().unwrap_or_default().into_iter().filter(|x| !truthy(&x["deleted"])).collect::<Vec<_>>();
    let has = |t: &str| q.is_empty() || t.to_lowercase().contains(q);
    let mut out = vec![];
    for t in list(&board["tasks"]) {
        let (task, title) = (s_of(&t, "id"), s_of(&t, "title"));
        let todos: Vec<Value> = list(&t["todos"]).into_iter().filter(|d| has(&s_of(d, "text"))).collect();
        if !has(&title) && todos.is_empty() { continue; }
        out.push(LinkRow { task: task.clone(), todo: String::new(), text: title, status: status(&s_of(&t, "status")).to_string(), done: false });
        out.extend(todos.iter().map(|d| LinkRow { task: task.clone(), todo: s_of(d, "id"), text: s_of(d, "text"), status: String::new(), done: truthy(&d["done"]) }));
    }
    out
}

pub(super) fn open_link(at: &At, id: &str, window: &mut Window, cx: &mut App) {
    let Some(n) = node(id, cx) else { return };
    // An idea under another keeps that one's project.
    let locked = n.parent.as_ref().and_then(|p| node(p, cx)).map(|p| p.eff).unwrap_or_default();
    let names = Names::now(cx);
    let mut projects: Vec<(String, String)> = crundi_shell::stores(cx).projects.read(cx).list.iter().map(|p| (p.alias.clone(), names.of(&p.alias))).collect();
    if !locked.is_empty() { projects = vec![(locked.clone(), names.of(&locked))]; }
    let here = project_of(at, cx);
    let on = projects.iter().position(|p| p.0 == here).unwrap_or(0);
    let v = cx.new(|cx| {
        let (pick, _sub) = Pick::new("Search tasks & subtasks\u{2026}", "Tasks and subtasks", window, cx, |l: &mut LinkTo, id, cx| { let (task, todo) = id.split_once('\n').unwrap_or((id, "")); let (task, todo) = (task.to_string(), todo.to_string()); l.link(&task, &todo, cx) }, |l, cx| l.narrow(cx));
        LinkTo { id: id.to_string(), at: at.downgrade(), projects, on, locked: !locked.is_empty(), board: None, failed: None, asked: 0, pick, rows: vec![], why: String::new(), busy: false, _sub }
    });
    let q = v.read(cx).pick.q.clone();
    open_dialog(Dlg::Link(v.clone()), Some(at.clone()), window, cx);
    q.update(cx, |q, cx| q.focus(window, cx));
    v.update(cx, |v, cx| v.read_board(cx));
}

impl LinkTo {
    pub(super) fn project(&self) -> String { self.projects.get(self.on).map(|p| p.0.clone()).unwrap_or_default() }
    fn name(&self) -> String { self.projects.get(self.on).map(|p| p.1.clone()).unwrap_or_else(|| "General".into()) }
    pub(super) fn loading(&self) -> bool { self.board.is_none() && self.failed.is_none() }
    pub(super) fn search(&self) -> Entity<w::InputState> { self.pick.q.clone() }
    pub(super) fn scope_words(&self) -> String { format!("Scope to \u{201c}{}\u{201d} (no task)", self.name()) }
    pub(super) fn locked_words(&self) -> String { format!("Scoped to \u{201c}{}\u{201d} (inherited from the idea above): only tasks in this project can be linked", self.name()) }

    pub(super) fn choose(&mut self, i: usize, cx: &mut Context<Self>) { if i != self.on && i < self.projects.len() { self.on = i; self.why.clear(); self.read_board(cx); } }

    /// The chosen project's board; an answer for another one is late.
    fn read_board(&mut self, cx: &mut Context<Self>) {
        self.asked += 1;
        (self.board, self.failed) = (None, None);
        self.narrow(cx);
        let (mine, me, path) = (self.asked, cx.entity().downgrade(), format!("/api/kanban?project={}", enc(&self.project())));
        let Some(api) = crundi_shell::api(cx) else { return };
        crundi_shell::run(cx, move || api.get(&path), move |r, cx| {
            let _ = me.update(cx, |l, cx| {
                if l.asked != mine { return; }
                match r {
                    Ok(v) if truthy(&v["ok"]) && !v["board"].is_null() => l.board = Some(v["board"].clone()),
                    Ok(v) => l.failed = Some(w::LoadError::Said(s_of(&v, "error").into())),
                    Err(e) => l.failed = Some(why_not(e)),
                }
                l.narrow(cx);
            });
        });
    }

    pub(super) fn narrow(&mut self, cx: &mut Context<Self>) {
        self.rows = self.board.as_ref().map(|b| link_rows(b, &self.pick.words(cx))).unwrap_or_default();
        let rows = self.rows.iter().map(|r| {
            let id = if r.todo.is_empty() { r.task.clone() } else { format!("{}\n{}", r.task, r.todo) };
            if r.todo.is_empty() { w::tree_row(id, r.text.clone(), 0, w::TreeKind::Step).icon(Ico::Kanban).tag(r.status.clone()) }
            else { w::tree_row(id, r.text.clone(), 1, w::TreeKind::Step).icon(if r.done { Ico::CheckSquare } else { Ico::Square }) }
        }).collect();
        self.pick.show(rows, cx);
        cx.notify();
    }

    /// Only the project, no card.
    pub(super) fn scope(&mut self, cx: &mut Context<Self>) { let p = self.project(); if !p.is_empty() { self.ask(json!({ "action": "scopeProject", "id": self.id, "project": p }), "scope the idea", cx); } }
    pub(super) fn link(&mut self, task: &str, todo: &str, cx: &mut Context<Self>) {
        let mut b = json!({ "action": "linkNode", "id": self.id, "project": self.project(), "taskId": task });
        if !todo.is_empty() { b["todoId"] = json!(todo); }
        self.ask(b, "link the task", cx);
    }

    fn ask(&mut self, body: Value, what: &'static str, cx: &mut Context<Self>) {
        if std::mem::replace(&mut self.busy, true) { return; }
        self.why.clear();
        cx.notify();
        let (me, at, view) = (cx.entity_id(), self.at.clone(), cx.entity().downgrade());
        ask(body, cx, move |r, cx| match r {
            Ok(_) => worked(me, &at, cx),
            Err(why) => {
                let why = format!("Could not {what}: {why}");
                match view.upgrade() {
                    Some(v) if of(cx, |d| matches!(&d.dialog, Some(Dlg::Link(l)) if l.entity_id() == me)) => v.update(cx, |v, cx| { (v.busy, v.why) = (false, why); cx.notify(); }),
                    _ => say(cx, &why),
                }
            }
        });
    }
}

impl Render for LinkTo {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("mindmap-link");
        let me = cx.entity();
        let (m1, m2) = (me.clone(), me.downgrade());
        let body = div().flex().flex_col().gap(T::S_3).px(T::S_5).py(T::S_1)
            .map(|d| if self.locked { d.child(div().px(T::S_3).py(T::S_2).rounded(T::R_CTL).bg(T::bg3()).text_size(LINK_TEXT).line_height(relative(LINK_LH)).text_color(T::t2()).child(self.locked_words())) } else {
                let names = self.projects.iter().map(|p| p.1.clone().into()).collect();
                d.child(w::field_label("Project").mb(T::S_2)).child(w::select("mml-project", names, (!self.projects.is_empty()).then_some(self.on), "No project", self.projects.is_empty(), move |i, _, cx| m1.update(cx, |l, cx| l.choose(i, cx))))
            })
            .child(w::small_button("mml-scope", self.scope_words(), Some(IconName::Folder), Kind::Default).w_full().on_click(cx.listener(|l, _, _, cx| l.scope(cx))))
            .child(div().flex().justify_center().text_size(T::TX_META).text_color(T::t3()).child("or link a specific task"))
            .child(w::search_field(&self.pick.q).h(T::H_SM)).child(self.pick.list("mml-list", window))
            .when(self.loading(), |d| d.child(quiet_line("Loading\u{2026}")))
            .when(self.board.is_some() && self.rows.is_empty(), |d| d.child(quiet_line("No matching tasks or subtasks")))
            .when_some(self.failed.clone(), |d, e| d.child(w::not_loaded("mml-failed", "the board", &e, Some(std::rc::Rc::new(move |_: &mut Window, cx: &mut App| { let _ = m2.update(cx, |l, cx| l.read_board(cx)); }))).name("the board")))
            .when(!self.why.is_empty(), |d| d.child(w::alert_line(self.why.clone())));
        w::dialog("mml-body", dialog_head("Scope to a project, or link a task", None), body, Some(dialog_foot().child(w::button("mml-cancel", "Cancel").on_click(|_, window, cx| close_dialog(window, cx))).into_any_element()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn n(id: &str, up: Option<&str>) -> Node { Node { id: id.into(), text: id.to_uppercase(), parent: up.map(Into::into), ..Default::default() } }

    #[test]
    fn where_an_idea_can_go() {
        let nodes = [n("a", None), n("z", None), n("b", Some("a")), n("c", Some("b")), n("d", Some("a")), n("e", Some("z"))];
        let ids = |id: &str| may_hold(&nodes, id).into_iter().map(|r| (r.0, r.1)).collect::<Vec<_>>();
        // In the map's order, by depth; not itself, what is under it, or its parent.
        assert_eq!(ids("b"), [("d".to_string(), 1), ("z".into(), 0), ("e".into(), 1)]);
        assert_eq!(ids("c"), [("a".to_string(), 0), ("d".into(), 1), ("z".into(), 0), ("e".into(), 1)]);
        assert!(may_hold(&[n("a", None), n("b", Some("a"))], "a").is_empty());
    }

    #[test]
    fn what_can_be_linked() {
        let b = json!({ "tasks": [
            { "id": "k1", "title": "Winter lines", "status": "in_progress", "todos": [{ "id": "t1", "text": "Berth 7", "done": true }, { "id": "t2", "text": "Gone", "deleted": true }] },
            { "id": "k2", "title": "Old", "status": "done", "deleted": true, "todos": [] },
            { "id": "k3", "title": "Sign", "status": "todo" } ] });
        let say = |q: &str| link_rows(&b, q).into_iter().map(|r| format!("{}{}", if r.todo.is_empty() { "" } else { "- " }, r.text)).collect::<Vec<_>>();
        assert_eq!(say(""), ["Winter lines", "- Berth 7", "Sign"]);
        // A card is there for its subtask; a card found by its own words shows only the subtasks that match.
        assert_eq!(say("berth"), ["Winter lines", "- Berth 7"]);
        assert_eq!(say("winter"), ["Winter lines"]);
        assert_eq!(link_rows(&b, "")[0].status, "In progress");
        assert!(say("nothing").is_empty());
    }

    #[test]
    fn what_goes_with_it_is_said() {
        assert_eq!((delete_words(0), delete_words(1), delete_words(21)), ("Delete this idea?".into(), "Delete this idea and the 1 idea under it?".into(), "Delete this idea and the 21 ideas under it?".into()));
    }
}
