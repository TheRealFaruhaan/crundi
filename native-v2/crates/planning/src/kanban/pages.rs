//! Kanban's Trash and History: one virtualised list each.

use super::{act, acts::fold, board::Row, cols::splice_diff, sizes::*, Here};
use crate::util::eid;
use crundi_core::driver::rendered;
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

#[derive(Clone, PartialEq)]
enum TRow { Section { key: &'static str, title: &'static str, n: usize, open: bool }, Empty(&'static str), Space, Row(Row) }

/// The two sections' rows (the web's `trash:tasks` and `trash:subs`).
fn trash_rows(t: &(Vec<Row>, Vec<Row>), folded: impl Fn(&str) -> bool) -> Vec<TRow> {
    let mut out = vec![];
    for (key, title, none, rows) in [("trash:tasks", "Deleted tasks", "No deleted tasks", &t.0), ("trash:subs", "Deleted subtasks", "No deleted subtasks", &t.1)] {
        if !out.is_empty() { out.push(TRow::Space); }
        let open = !folded(key);
        out.push(TRow::Section { key, title, n: rows.len(), open });
        if !open { continue; }
        if rows.is_empty() { out.push(TRow::Empty(none)); }
        out.extend(rows.iter().cloned().map(TRow::Row));
    }
    out.push(TRow::Space);
    out
}

/// A page's words with nothing to list (`.kan-empty`).
fn empty(t: &'static str) -> Div { div().py(T::S_2).px(T::S_1).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(t) }

/// The bar beside a page's list.
fn page_bar(id: &'static str, l: &ListState, window: &mut Window, cx: &mut App, view: EntityId) -> Option<AnyElement> {
    let (vh, max, off) = (l.viewport_bounds().size.height, l.max_offset_for_scrollbar().y.max(px(0.)), -l.scroll_px_offset_for_scrollbar().y);
    let l = l.clone();
    w::scrollbar(id, true, vh.into(), (vh + max).into(), off.into(), px(0.), window, cx, move |to, _, cx| { l.set_offset_from_scrollbar(point(px(0.), px(-to))); cx.notify(view); })
        .map(|bar| div().absolute().top_0().bottom_0().right(T::S_3).w(BAR_ROOM).child(bar).into_any_element())
}

pub struct TrashView { here: Here, rows: Rc<Vec<TRow>>, list: ListState, _sub: Subscription }

impl TrashView {
    pub(super) fn new(here: Here, cx: &mut Context<Self>) -> Self {
        let sub = cx.observe(&here.st, |this: &mut Self, _, cx| if this.sync(cx) { cx.notify() });
        let mut v = TrashView { here, rows: Rc::default(), list: ListState::new(0, ListAlignment::Top, T::SP_48 * 4.), _sub: sub };
        v.sync(cx);
        v
    }
    fn sync(&mut self, cx: &App) -> bool {
        let k = self.here.st.read(cx);
        let rows = trash_rows(&k.trash, |key| k.folds.contains(key));
        let changed = splice_diff(&self.list, &self.rows, &rows, |_| None);
        if changed { self.rows = Rc::new(rows); }
        changed
    }
}

fn trow_el(r: &TRow, here: &Here) -> AnyElement {
    let el = div().w_full().px(T::S_3);
    match r {
        TRow::Section { key, title, n, open } => { let key = *key; el.child(w::sect(key, *title).n(n).folds(*open, move |_, cx| fold(key, cx))) }
        TRow::Empty(t) => el.child(empty(t)),
        TRow::Space => el.h(T::S_3),
        TRow::Row(r) => {
            let (h, task, todo) = (here.clone(), r.task.clone(), r.todo.clone());
            let key = format!("{task}-{todo}");
            el.child(div().w_full().flex().items_center().gap(T::S_1).min_w_0()
                .child(div().flex_1().min_w_0().child(w::lrow(eid("kanban-trash", &key), r.text.clone()).icon(Ico::Trash).sub(r.sub.clone()).quiet(true)))
                .child(div().flex_none().mr(T::S_1).child(w::small_button(eid("kanban-restore", &key), "Restore", None, w::Kind::Default)
                    .on_click(move |_, window, cx| if todo.is_empty() { act(&h, "restore-task", &task, "", window, cx) } else { act(&h, "restore-todo", &task, &todo, window, cx) }))))
        }
    }.into_any_element()
}

impl Render for TrashView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("kanban-trash");
        let (rows, here) = (self.rows.clone(), self.here.clone());
        let view = cx.entity_id();
        let bar = page_bar("kanban-trash-bar", &self.list, window, cx, view);
        div().id("kanban-trash").relative().size_full()
            .child(div().size_full().when(bar.is_some(), |d| d.pr(BAR_ROOM)).child(list(self.list.clone(), move |ix, _, _| rows.get(ix).map(|r| trow_el(r, &here)).unwrap_or_else(|| div().into_any_element())).size_full()))
            .children(bar)
    }
}

pub struct HistView { here: Here, rows: Rc<Vec<Row>>, list: ListState, _sub: Subscription }

impl HistView {
    pub(super) fn new(here: Here, cx: &mut Context<Self>) -> Self {
        let sub = cx.observe(&here.st, |this: &mut Self, _, cx| if this.sync(cx) { cx.notify() });
        let mut v = HistView { here, rows: Rc::default(), list: ListState::new(0, ListAlignment::Top, T::SP_48 * 4.), _sub: sub };
        v.sync(cx);
        v
    }
    fn sync(&mut self, cx: &App) -> bool {
        let h = self.here.st.read(cx).history.clone();
        if Rc::ptr_eq(&h, &self.rows) { return false; }
        let changed = splice_diff(&self.list, &self.rows, &h, |_| None);
        self.rows = h;
        changed
    }
}

/// `.kan-hist`: when, in mono, and what happened.
fn hist_row(r: &Row, last: bool) -> AnyElement {
    div().w_full().px(T::S_3).when(last, |d| d.pb(T::S_3))
        .child(div().w_full().flex().items_baseline().gap(T::S_3).py(GAP_6).px(T::S_1).border_b_1().border_color(T::line())
            .child(div().flex_none().min_w(HIST_W).font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(r.sub.clone()))
            .child(div().relative().flex_1().min_w_0().text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1()).child(w::find::mark(r.text.clone())).child(r.text.clone())))
        .into_any_element()
}

impl Render for HistView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("kanban-history");
        let rows = self.rows.clone();
        let n = rows.len();
        let view = cx.entity_id();
        let bar = page_bar("kanban-history-bar", &self.list, window, cx, view);
        div().id("kanban-history").relative().size_full()
            .child(div().size_full().when(bar.is_some(), |d| d.pr(BAR_ROOM)).child(if n == 0 { div().px(T::S_3).child(empty("No history yet")).into_any_element() } else {
                list(self.list.clone(), move |ix, _, _| rows.get(ix).map(|r| hist_row(r, ix + 1 == n)).unwrap_or_else(|| div().into_any_element())).size_full().into_any_element()
            }))
            .children(bar)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn the_trashs_two_sections_fold() {
        let row = |t: &str| Row { text: t.into(), ..Default::default() };
        let t = (vec![row("a"), row("b")], vec![]);
        let all = trash_rows(&t, |_| false);
        assert!(matches!(&all[0], TRow::Section { title: "Deleted tasks", n: 2, open: true, .. }));
        assert!(matches!(&all[4], TRow::Section { title: "Deleted subtasks", n: 0, .. }) && matches!(all[5], TRow::Empty("No deleted subtasks")));
        let shut = trash_rows(&t, |k| k == "trash:tasks");
        assert!(matches!(&shut[0], TRow::Section { open: false, .. }) && matches!(shut[1], TRow::Space));
        assert_eq!(all.len() - shut.len(), 2);
    }
}
