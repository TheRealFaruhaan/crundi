//! DS › Tree (`.ds-tree`, `CrundiDS.tree`): a run's departments and
//! branches, a factory's people. Rows of 44 at least between hairlines (46.5
//! with a line under the name), a 20 toggle column with a 16 chevron; the name
//! 13/500 behind a 14 icon, its kind 12.5 `t3`; one line under it 12 `t2`,
//! `warn` when it waits; its state at the right. 16 of indent a level, with a
//! `line_2` guide in each. A department's name is `accent` and the rows inside
//! an open one sit on `accent` at 4%; one not started is at 55%.
//!
//! One Tab stop. ↑ ↓ move, Home and End go to the ends, → opens or goes in, ←
//! folds or goes out, Enter and Space open and fold a row with children and
//! pick one without. What the person folded wins over a row's own `open`; the
//! caller keeps it (`on_fold`, `set_folds`).
//!
//! Each row is a small view of its own, kept while nothing it shows changes:
//! a dot that breathes or a time that counts draws its row alone.

use crate::part::{at, ico, one_line, ring_in, tone, Words};
use crate::sizes::*;
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};
use std::{collections::HashMap, rc::Rc};

/// What a row is: its icon and its colours.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum TreeKind { Director, Manager, Department, Branch, #[default] Step, After, Ask }

impl TreeKind {
    pub fn icon(self) -> Ico { match self { TreeKind::Director | TreeKind::Manager | TreeKind::Department => Ico::Crown, TreeKind::Branch => Ico::Branch, TreeKind::Ask => Ico::Ask, _ => Ico::User } }
}

/// A row's state, at its right.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct TreeState {
    /// "live", "ok", "warn", "bad", "idle", "parked", "unread"; "" for none.
    pub dot: &'static str,
    /// The time since then, counting (ms since 1970).
    pub since: Option<i64>,
    pub text: SharedString,
    pub tag: SharedString,
    pub tick: bool,
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct TreeRow {
    pub id: SharedString,
    /// The row it is under ("" for none); it comes after it in the list.
    pub parent: SharedString,
    pub level: usize,
    pub kind: TreeKind,
    /// In the kind's icon's place.
    pub icon: Option<Ico>,
    pub name: SharedString,
    pub k: Words,
    pub sub: Words,
    /// "warn" or "bad".
    pub sub_tone: &'static str,
    pub state: TreeState,
    /// Open or folded, until the person says otherwise.
    pub open: bool,
    /// Not started.
    pub idle: bool,
    /// A press picks it (a row with no children).
    pub target: bool,
}

/// `tree_row("b1", "Tests", 2, TreeKind::Branch).under("d1")`.
pub fn tree_row(id: impl Into<SharedString>, name: impl Into<SharedString>, level: usize, kind: TreeKind) -> TreeRow {
    TreeRow { id: id.into(), name: name.into(), level, kind, open: true, ..Default::default() }
}

impl TreeRow {
    pub fn under(mut self, parent: impl Into<SharedString>) -> Self { self.parent = parent.into(); self }
    pub fn icon(mut self, i: Ico) -> Self { self.icon = Some(i); self }
    pub fn k(mut self, w: impl Into<Words>) -> Self { self.k = w.into(); self }
    pub fn sub(mut self, w: impl Into<Words>) -> Self { self.sub = w.into(); self }
    pub fn sub_tone(mut self, t: &'static str) -> Self { self.sub_tone = t; self }
    pub fn folded(mut self) -> Self { self.open = false; self }
    pub fn idle(mut self) -> Self { self.idle = true; self }
    pub fn target(mut self) -> Self { self.target = true; self }
    pub fn dot(mut self, d: &'static str) -> Self { self.state.dot = d; self }
    pub fn since(mut self, ms: i64) -> Self { self.state.since = Some(ms); self }
    pub fn says(mut self, t: impl Into<SharedString>) -> Self { self.state.text = t.into(); self }
    pub fn tag(mut self, t: impl Into<SharedString>) -> Self { self.state.tag = t.into(); self }
    pub fn tick(mut self) -> Self { self.state.tick = true; self }
    fn faint(&self) -> bool { let s = &self.state; self.idle || (s.dot == "idle" && s.since.is_none() && !s.tick && s.text.is_empty()) }
}

/// A row as it is shown: its place in the list, has it children, is it open, is it inside an open department.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) struct Shown { at: usize, kids: bool, open: bool, dept: bool }

/// The rows shown: none under a folded one.
pub(crate) fn shown(rows: &[TreeRow], folds: &HashMap<SharedString, bool>) -> Vec<Shown> {
    let by: HashMap<&str, usize> = rows.iter().enumerate().map(|(i, r)| (r.id.as_ref(), i)).collect();
    let mut kids = vec![false; rows.len()];
    for r in rows { if let Some(&p) = by.get(r.parent.as_ref()) { kids[p] = true; } }
    let open = |r: &TreeRow| folds.get(&r.id).copied().unwrap_or(r.open);
    let mut out = vec![];
    'rows: for (at, r) in rows.iter().enumerate() {
        let (mut dept, mut p) = (false, by.get(r.parent.as_ref()));
        // A list that goes round in a circle ends here.
        for _ in 0..64 {
            let Some(&i) = p else { break };
            if !open(&rows[i]) { continue 'rows; }
            dept |= rows[i].kind == TreeKind::Department;
            p = by.get(rows[i].parent.as_ref());
        }
        out.push(Shown { at, kids: kids[at], open: open(r), dept });
    }
    out
}

/// What a key does.
#[derive(Debug, PartialEq, Eq)]
enum KeyDo { To(usize), Fold(usize, bool), Act(usize), Pass }

fn key_does(rows: &[TreeRow], shown: &[Shown], at: usize, key: &str) -> KeyDo {
    let Some(s) = shown.get(at) else { return KeyDo::Pass };
    match key {
        "down" => KeyDo::To((at + 1).min(shown.len() - 1)),
        "up" => KeyDo::To(at.saturating_sub(1)),
        "home" => KeyDo::To(0),
        "end" => KeyDo::To(shown.len() - 1),
        "right" if s.kids && !s.open => KeyDo::Fold(at, true),
        "right" if s.kids => KeyDo::To((at + 1).min(shown.len() - 1)),
        "left" if s.kids && s.open => KeyDo::Fold(at, false),
        "left" => shown.iter().position(|x| rows[x.at].id == rows[s.at].parent && !rows[s.at].parent.is_empty()).map(KeyDo::To).unwrap_or(KeyDo::Pass),
        "enter" | "space" => KeyDo::Act(at),
        _ => KeyDo::Pass,
    }
}

type OnFold = Rc<dyn Fn(&SharedString, bool, &mut Window, &mut App)>;
type OnPick = Rc<dyn Fn(&TreeRow, &mut Window, &mut App)>;

pub struct Tree {
    label: SharedString,
    rows: Vec<TreeRow>,
    folds: HashMap<SharedString, bool>,
    shown: Vec<Shown>,
    views: HashMap<SharedString, Entity<RowView>>,
    /// The row the keys are on.
    on: SharedString,
    focus: FocusHandle,
    on_fold: Option<OnFold>,
    on_pick: Option<OnPick>,
}

impl Tree {
    /// `label`: its accessible name.
    pub fn new(label: impl Into<SharedString>, cx: &mut Context<Self>) -> Self {
        Tree { label: label.into(), rows: vec![], folds: HashMap::new(), shown: vec![], views: HashMap::new(), on: "".into(), focus: cx.focus_handle().tab_stop(true).tab_index(0), on_fold: None, on_pick: None }
    }
    /// The person folded or opened a row (keep it, per run).
    pub fn on_fold(mut self, f: impl Fn(&SharedString, bool, &mut Window, &mut App) + 'static) -> Self { self.on_fold = Some(Rc::new(f)); self }
    /// A row with no children was picked.
    pub fn on_pick(mut self, f: impl Fn(&TreeRow, &mut Window, &mut App) + 'static) -> Self { self.on_pick = Some(Rc::new(f)); self }

    /// The rows, parents before their children. Only those that changed are drawn again.
    pub fn set_rows(&mut self, rows: Vec<TreeRow>, cx: &mut Context<Self>) { if self.rows != rows { self.rows = rows; self.lay(cx); } }
    pub fn set_folds(&mut self, folds: HashMap<SharedString, bool>, cx: &mut Context<Self>) { if self.folds != folds { self.folds = folds; self.lay(cx); } }
    pub fn focus_handle(&self) -> FocusHandle { self.focus.clone() }
    /// The rows shown now, by id (for a test, a driver).
    pub fn ids(&self) -> Vec<SharedString> { self.shown.iter().map(|s| self.rows[s.at].id.clone()).collect() }

    fn lay(&mut self, cx: &mut Context<Self>) {
        self.shown = shown(&self.rows, &self.folds);
        let me = cx.entity().downgrade();
        let mut views = HashMap::with_capacity(self.shown.len());
        for s in &self.shown {
            let row = &self.rows[s.at];
            let v = match self.views.remove(&row.id) {
                Some(v) => {
                    if v.read(cx).row != *row || v.read(cx).s != (Shown { at: 0, ..*s }) { v.update(cx, |v, cx| { v.row = row.clone(); v.s = Shown { at: 0, ..*s }; cx.notify(); }); }
                    v
                }
                None => cx.new(|_| RowView { row: row.clone(), s: Shown { at: 0, ..*s }, tree: me.clone(), focus: self.focus.clone(), on: false }),
            };
            views.insert(row.id.clone(), v);
        }
        self.views = views;
        if !self.views.contains_key(&self.on) { self.on = self.shown.first().map(|s| self.rows[s.at].id.clone()).unwrap_or_default(); }
        self.mark(cx);
        cx.notify();
    }
    /// The row the keys are on knows it.
    fn mark(&self, cx: &mut Context<Self>) {
        for (id, v) in &self.views { let on = *id == self.on; if v.read(cx).on != on { v.update(cx, |v, cx| { v.on = on; cx.notify(); }); } }
    }
    fn go(&mut self, id: SharedString, cx: &mut Context<Self>) { if self.on != id { self.on = id; self.mark(cx); cx.notify(); } }

    fn fold(&mut self, i: usize, open: bool, window: &mut Window, cx: &mut Context<Self>) {
        let id = self.rows[self.shown[i].at].id.clone();
        self.folds.insert(id.clone(), open);
        self.on = id.clone();
        self.lay(cx);
        // The caller's word once this view is let go: it may change it.
        if let Some(f) = self.on_fold.clone() { window.defer(cx, move |w, cx| f(&id, open, w, cx)); }
    }
    fn act(&mut self, i: usize, window: &mut Window, cx: &mut Context<Self>) {
        let Some(s) = self.shown.get(i).copied() else { return };
        let row = self.rows[s.at].clone();
        self.go(row.id.clone(), cx);
        if s.kids { return self.fold(i, !s.open, window, cx); }
        if let Some(f) = self.on_pick.clone() { window.defer(cx, move |w, cx| f(&row, w, cx)); }
    }
    fn key(&mut self, e: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let m = &e.keystroke.modifiers;
        if m.control || m.alt || m.platform { return; }
        let at = self.shown.iter().position(|s| self.rows[s.at].id == self.on).unwrap_or(0);
        match key_does(&self.rows, &self.shown, at, &e.keystroke.key) {
            KeyDo::Pass => return,
            KeyDo::To(i) => { let id = self.rows[self.shown[i].at].id.clone(); self.go(id, cx); }
            KeyDo::Fold(i, open) => self.fold(i, open, window, cx),
            KeyDo::Act(i) => self.act(i, window, cx),
        }
        cx.stop_propagation();
    }
}

impl Render for Tree {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div().id("tree").role(Role::Tree).aria_label(self.label.clone()).track_focus(&self.focus).on_key_down(cx.listener(Self::key))
            .w_full().min_w_0().flex().flex_col().border_t_1().border_color(T::line())
            .children(self.shown.iter().filter_map(|s| {
                let r = &self.rows[s.at];
                let v = self.views.get(&r.id)?;
                Some(AnyView::from(v.clone()).cached(StyleRefinement::default().w_full().flex_none().h(if r.sub.is_empty() { T::LROW_H } else { TREE_ROW2 })))
            }))
    }
}

struct RowView { row: TreeRow, s: Shown, tree: WeakEntity<Tree>, focus: FocusHandle, on: bool }

impl Render for RowView {
    fn render(&mut self, window: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let (r, s) = (&self.row, self.s);
        let ring = self.on && self.focus.is_focused(window) && window.last_input_was_keyboard();
        let level = r.level.min(4);
        let acts = s.kids || r.target;
        let name_fg = if r.kind == TreeKind::Department { T::accent() } else { T::t1() };
        let icon_fg = match r.kind { TreeKind::Director => T::warn(), TreeKind::Manager | TreeKind::Department => T::accent(), _ => T::t3() };
        let st = &r.state;
        let warn = r.sub_tone == "warn" || st.dot == "warn";
        let dot = match st.dot { "live" => Some(crate::lrow::dot("ok", true)), "" => None, "idle" if st.tick => None, "idle" => Some(crate::lrow::dot("parked", false)), d => Some(crate::lrow::dot(d, false)) };
        let says: SharedString = if st.dot == "unread" && st.text.is_empty() { "Unread".into() } else { st.text.clone() };
        let id = r.id.clone();
        let tree = self.tree.clone();
        div().id("row").role(Role::TreeItem).aria_level(level + 1).aria_label(r.name.clone()).when(s.kids, |d| d.aria_expanded(s.open))
            .relative().size_full().flex().items_center().gap(T::S_2).py(T::S_1).pl(T::S_05 + TREE_INDENT * level as f32).pr(T::S_05)
            .border_b_1().border_color(T::line()).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1())
            .when(s.dept, |d| d.bg(at(T::accent(), TREE_TINT))).when(r.faint(), |d| d.opacity(TREE_IDLE))
            .when(ring, |d| d.shadow(ring_in()))
            .when(acts, |d| d.cursor_pointer().hover(|s| s.bg(T::bg2())).active(|s| s.bg(T::bg3())))
            .on_click(move |_, window, cx| { let _ = tree.update(cx, |t, cx| if let Some(i) = t.shown.iter().position(|s| t.rows[s.at].id == id) { t.act(i, window, cx); }); })
            .child(crate::find::mark(r.name.clone()))
            // One guide a row, its own level's, as the web's `::before`.
            .children(level.checked_sub(1).map(|l| div().absolute().top_0().bottom_0().left(TREE_GUIDE + TREE_INDENT * l as f32).w(px(1.)).bg(T::line_2())))
            .child(div().flex_none().size(TREE_TOGGLE).flex().items_center().justify_center().text_color(T::t3())
                .when(s.kids, |d| d.child(ico(if s.open { Ico::ChevronDown } else { Ico::ChevronRight }, TREE_CHEV))))
            .child(div().flex_1().min_w_0().flex().flex_col()
                .child(div().flex().items_center().gap(GAP_6).min_w_0().overflow_hidden().whitespace_nowrap().font_weight(T::W_500).text_color(name_fg)
                    .child(div().flex_none().flex().text_color(icon_fg).child(ico(r.icon.unwrap_or(r.kind.icon()), T::IC)))
                    .child(div().min_w_0().truncate().child(r.name.clone()))
                    .when(!r.k.is_empty(), |d| d.child(div().flex_none().text_size(T::TX_DESC).font_weight(T::W_400).text_color(T::t3()).child(r.k.el(None)))))
                .when(!r.sub.is_empty(), |d| d.child(one_line(div(), T::TX_META).text_color(tone(r.sub_tone, T::t2())).child(r.sub.el(None)))))
            .child(div().flex_none().flex().items_center().gap(T::S_2).text_size(T::TX_DESC).text_color(T::t3()).whitespace_nowrap()
                .children(dot)
                .when_some(st.since, |d, ms| d.child(div().font_family(T::MONO_DS).text_color(if warn { T::warn() } else { T::t2() }).child(crate::elapsed("since", ms))))
                .when(!says.is_empty(), |d| d.child(says))
                .when(!st.tag.is_empty(), |d| d.child(crate::pill::ds_tag(st.tag.clone(), "")))
                .when(st.tick, |d| d.child(ico(Ico::Check, T::IC_CHEV))))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn rows() -> Vec<TreeRow> {
        vec![
            tree_row("dir", "Director", 0, TreeKind::Director),
            tree_row("d1", "Build", 0, TreeKind::Department),
            tree_row("b1", "Server", 1, TreeKind::Branch).under("d1"),
            tree_row("s1", "Writer", 2, TreeKind::Step).under("b1"),
            tree_row("d2", "Check", 0, TreeKind::Department).folded(),
            tree_row("b2", "Tests", 1, TreeKind::Branch).under("d2"),
        ]
    }
    fn ids(rows: &[TreeRow], s: &[Shown]) -> String { s.iter().map(|s| rows[s.at].id.to_string()).collect::<Vec<_>>().join(" ") }

    #[test]
    fn a_folded_row_hides_what_is_under_it() {
        let r = rows();
        let mut f = HashMap::new();
        let s = shown(&r, &f);
        assert_eq!(ids(&r, &s), "dir d1 b1 s1 d2");
        assert_eq!(s[3], Shown { at: 3, kids: false, open: true, dept: true });
        assert!(s[1].kids && s[1].open && !s[1].dept && !s[4].open);
        f.insert("d1".into(), false);
        f.insert("d2".into(), true);
        assert_eq!(ids(&r, &shown(&r, &f)), "dir d1 d2 b2", "what the person folded wins");
    }

    #[test]
    fn a_circle_of_parents_ends() {
        let r = vec![tree_row("a", "A", 0, TreeKind::Step).under("b"), tree_row("b", "B", 0, TreeKind::Step).under("a")];
        assert_eq!(shown(&r, &HashMap::new()).len(), 2);
    }

    #[test]
    fn the_keys() {
        let r = rows();
        let s = shown(&r, &HashMap::new());
        let k = |at, key| key_does(&r, &s, at, key);
        assert_eq!((k(0, "up"), k(0, "down"), k(4, "down")), (KeyDo::To(0), KeyDo::To(1), KeyDo::To(4)));
        assert_eq!((k(2, "home"), k(2, "end")), (KeyDo::To(0), KeyDo::To(4)));
        assert_eq!((k(1, "right"), k(4, "right"), k(3, "right")), (KeyDo::To(2), KeyDo::Fold(4, true), KeyDo::Pass));
        assert_eq!((k(1, "left"), k(3, "left"), k(0, "left")), (KeyDo::Fold(1, false), KeyDo::To(2), KeyDo::Pass));
        assert_eq!(k(3, "enter"), KeyDo::Act(3));
    }

    #[gpui::test]
    fn a_change_draws_its_row_alone(cx: &mut TestAppContext) {
        let (t, cx) = cx.add_window_view(|_, cx| { let mut t = Tree::new("Run", cx); t.set_rows(rows(), cx); t });
        cx.run_until_parked();
        let told = Rc::new(std::cell::RefCell::new(Vec::<String>::new()));
        let subs: Vec<_> = cx.update(|_, cx| {
            let views: Vec<_> = t.read(cx).views.iter().map(|(i, v)| (i.to_string(), v.clone())).collect();
            views.into_iter().map(|(i, v)| { let told = told.clone(); cx.observe(&v, move |_, _| told.borrow_mut().push(i.clone())) }).collect()
        });
        t.update(cx, |t, cx| { let mut r = rows(); r[2] = r[2].clone().says("Done").tick(); t.set_rows(r, cx); });
        cx.run_until_parked();
        assert_eq!(*told.borrow(), vec!["b1".to_string()]);
        drop(subs);
    }

    #[gpui::test]
    fn the_keys_fold_and_pick(cx: &mut TestAppContext) {
        let said = Rc::new(std::cell::RefCell::new(Vec::<String>::new()));
        let (a, b) = (said.clone(), said.clone());
        let (t, cx) = cx.add_window_view(move |_, cx| {
            let mut t = Tree::new("Run", cx).on_fold(move |id, open, _, _| a.borrow_mut().push(format!("{id} {open}"))).on_pick(move |r, _, _| b.borrow_mut().push(format!("pick {}", r.id)));
            t.set_rows(rows(), cx);
            t
        });
        cx.update(|window, cx| { let f = t.read(cx).focus.clone(); window.focus(&f, cx); });
        cx.simulate_keystrokes("down left right down down enter");
        assert_eq!(*said.borrow(), vec!["d1 false", "d1 true", "pick s1"]);
        assert_eq!(cx.update(|_, cx| t.read(cx).ids().len()), 5);
    }
}
