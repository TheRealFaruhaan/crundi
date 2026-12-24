//! Kanban's Trash and History: one virtualised list each.

use super::{act, board, cols::splice_diff, view::muted, KStore};
use crundi_core::driver::rendered;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

pub(super) fn section(text: &'static str) -> Div {
    div().text_size(T::TEXT_12).font_weight(T::W_SEMIBOLD).text_color(T::text_secondary()).child(text)
}

pub(super) fn hist_row(id: impl Into<ElementId>, ts: String, text: String, sub: String, restore: Option<Box<dyn Fn(&mut Window, &mut App)>>) -> AnyElement {
    div().id(id).flex().items_center().gap(T::SP_8).py(T::SP_4).border_b_1().border_color(T::border_subtle())
        .when(!ts.is_empty(), |d| d.child(div().flex_none().font_family(T::MONO).text_size(T::TEXT_11).text_color(T::text_muted()).child(ts)))
        .child(div().flex_1().min_w_0().text_size(T::TEXT_12).text_color(T::text_secondary()).child(text))
        .when(!sub.is_empty(), |d| d.child(div().flex_none().max_w(T::KANBAN_COL_MIN).truncate().text_size(T::TEXT_11).text_color(T::text_muted()).child(sub)))
        .when_some(restore, |d, f| d.child(w::button("restore", "Restore").on_click(move |_, window, cx| f(window, cx))))
        .into_any_element()
}

#[derive(Clone, PartialEq)]
pub(super) enum TRow { Section(&'static str), Empty(&'static str), Space, Task(usize, board::Row), Todo(usize, board::Row) }

pub struct TrashView { store: Entity<KStore>, rows: Rc<Vec<TRow>>, list: ListState, _sub: Subscription }

impl TrashView {
    pub(super) fn new(store: Entity<KStore>, cx: &mut Context<Self>) -> Self {
        let sub = cx.observe(&store, |this: &mut Self, _, cx| if this.sync(cx) { cx.notify() });
        let mut v = TrashView { store, rows: Rc::new(vec![]), list: ListState::new(0, ListAlignment::Top, T::SP_48 * 4.), _sub: sub };
        v.sync(cx);
        v
    }
    pub(super) fn sync(&mut self, cx: &App) -> bool {
        let t = self.store.read(cx).trash.clone();
        let mut rows = vec![TRow::Section("DELETED TASKS")];
        if t.0.is_empty() { rows.push(TRow::Empty("No deleted tasks.")); }
        rows.extend(t.0.iter().cloned().enumerate().map(|(i, r)| TRow::Task(i, r)));
        rows.push(TRow::Space);
        rows.push(TRow::Section("DELETED TODOS"));
        if t.1.is_empty() { rows.push(TRow::Empty("No deleted todos.")); }
        rows.extend(t.1.iter().cloned().enumerate().map(|(i, r)| TRow::Todo(i, r)));
        let changed = splice_diff(&self.list, &self.rows, &rows);
        self.rows = Rc::new(rows);
        changed
    }
}

pub(super) fn trow_el(r: &TRow, first: bool, last: bool) -> AnyElement {
    let el: AnyElement = match r {
        TRow::Section(t) => section(t).into_any_element(),
        TRow::Empty(t) => muted(*t).into_any_element(),
        TRow::Space => div().h(T::SP_8).into_any_element(),
        TRow::Task(i, t) => {
            let id = t.task.clone();
            div().flex().flex_col().gap(T::SP_8).px(T::SP_12).pt(T::SP_12).pb(T::SP_10).rounded(T::R_CARD).border_1().border_color(T::border()).bg(T::bg_card())
                .child(div().w_full().min_w_0().opacity(T::KANBAN_O_SOFT).text_size(T::TEXT_14).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(t.text.clone()))
                .child(div().flex().child(w::button(("kanban-restore", *i), "Restore").on_click(move |_, window, cx| act("restore-task", &id, "", window, cx))))
                .into_any_element()
        }
        TRow::Todo(i, t) => {
            let (task, todo) = (t.task.clone(), t.todo.clone());
            div().id(("kanban-dtodo", *i)).child(hist_row(("kanban-dtodo-row", *i), String::new(), t.text.clone(), format!("in {}", t.sub),
                Some(Box::new(move |window, cx| act("restore-todo", &task, &todo, window, cx))))).into_any_element()
        }
    };
    // The list's padding (sp-12) and its gap (sp-8), per row.
    div().w_full().px(T::SP_12).pt(if first { T::SP_12 } else { T::SP_8 }).when(last, |d| d.pb(T::SP_12)).child(el).into_any_element()
}

impl Render for TrashView {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        rendered("kanban-trash");
        let rows = self.rows.clone();
        let n = rows.len();
        div().id("kanban-trash").size_full()
            .child(list(self.list.clone(), move |ix, _, _| rows.get(ix).map(|r| trow_el(r, ix == 0, ix + 1 == n)).unwrap_or_else(|| div().into_any_element())).size_full())
    }
}

pub struct HistView { store: Entity<KStore>, rows: Rc<Vec<board::Row>>, list: ListState, _sub: Subscription }

impl HistView {
    pub(super) fn new(store: Entity<KStore>, cx: &mut Context<Self>) -> Self {
        let sub = cx.observe(&store, |this: &mut Self, _, cx| if this.sync(cx) { cx.notify() });
        let mut v = HistView { store, rows: Rc::new(vec![]), list: ListState::new(0, ListAlignment::Top, T::SP_48 * 4.), _sub: sub };
        v.sync(cx);
        v
    }
    pub(super) fn sync(&mut self, cx: &App) -> bool {
        let h = self.store.read(cx).history.clone();
        if Rc::ptr_eq(&h, &self.rows) { return false; }
        let changed = splice_diff(&self.list, &self.rows, &h);
        self.rows = h;
        changed
    }
}

impl Render for HistView {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        rendered("kanban-history");
        let rows = self.rows.clone();
        let n = rows.len();
        let body = if n == 0 { muted("No history yet.").into_any_element() } else {
            list(self.list.clone(), move |ix, _, _| rows.get(ix).map(|r| div().w_full().px(T::SP_12).when(ix == 0, |d| d.pt(T::SP_12)).when(ix + 1 == n, |d| d.pb(T::SP_12))
                .child(hist_row(("kanban-hist", ix), r.sub.clone(), r.text.clone(), String::new(), None)).into_any_element()).unwrap_or_else(|| div().into_any_element()))
                .size_full().into_any_element()
        };
        div().id("kanban-history").size_full().child(body)
    }
}

