//! A table (docs/design-system.md, "Native widgets: the components"): sort
//! by head, a filter, a limit, a row's action; under 480 with more than
//! three columns a list of two lines. Its columns are as wide as their
//! words, what is left over shared by that, as a web table lays them out.

use crate::eval::{n, one_of, s, yes, Eval, Row};
use crate::leaf::Hand;
use crate::list::{cull, li, limit, plain, told};
use crate::look::{self, body, icon, small};
use crate::model::{piece, Env, Piece};
use crate::rows;
use crate::sizes::*;
use crundi_core::nw_format::{to_number, to_text};
use crundi_core::nw_layout;
use crundi_core::nw_view::{NodeId, View};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;
use std::rc::Rc;

#[derive(Clone, Debug, PartialEq)]
struct Col { key: String, label: SharedString, align: &'static str, width: Option<f32>, narrow: bool, format: String }
#[derive(Clone, Debug, PartialEq)]
struct Cell { text: SharedString, mono: bool, piece: Option<Piece> }
#[derive(Clone, Debug, PartialEq)]
struct TRow { row: Row, cells: Vec<Cell>, on: bool }

#[derive(Clone, Debug, PartialEq)]
pub struct Table {
    cols: Vec<Col>, rows: Vec<TRow>, sortable: bool, by: Option<String>, desc: bool, filter: String, limit: usize, act: bool, list: bool, empty: SharedString,
    /// The cells that are views of their own, and whether each shows.
    pub subs: Vec<(NodeId, Row, bool)>,
}

/// What the person did to it: the column it is sorted by, a filter an action
/// set, all rows shown.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Ui { sort: Option<(String, bool)>, q: Option<String>, pub all: bool }

/// What a row with components was measured with. Two are the same when its
/// height is.
#[derive(Clone)]
pub struct Stood { table: Rc<Table>, i: usize, widths: Rc<Vec<f32>>, base: f32, parts: Vec<u64>, said: Vec<SharedString> }
impl PartialEq for Stood {
    fn eq(&self, o: &Stood) -> bool {
        self.widths == o.widths && self.base == o.base && self.parts == o.parts && self.said == o.said
            && (Rc::ptr_eq(&self.table, &o.table) && self.i == o.i || self.table.rows[self.i].cells == o.table.rows[o.i].cells)
    }
}
pub type Heights = rows::Heights<Stood>;

impl Table {
    pub fn read(view: &View, id: NodeId, ev: &Eval, env: Env, path: &str) -> Table {
        let node = &view.nodes[id];
        let p = &node.props;
        let mut subs = vec![];
        let given: Vec<(usize, &Value)> = p.get("columns").and_then(Value::as_array).into_iter().flatten().enumerate().filter(|(_, c)| s(c, "key").is_some()).collect();
        let cols: Vec<Col> = given.iter().map(|(_, c)| Col {
            key: s(c, "key").unwrap_or_default().into(), label: ev.text_or(c.get("label"), s(c, "key").unwrap_or_default()), align: one_of(c, "align", &["start", "center", "end"]),
            width: n(c, "width").map(|x| x.clamp(24., 960.) as f32), narrow: c.get("narrow") != Some(&Value::Bool(false)), format: s(c, "format").unwrap_or_default().into(),
        }).collect();
        let own: Vec<Option<NodeId>> = given.iter().map(|(i, _)| node.slots.iter().find(|x| x.name == format!("columns.{i}.cell")).and_then(|x| x.kids.first().copied())).collect();
        let all = ev.rows(p.get("items"), s(p, "key"), false);
        let rows = all.into_iter().map(|row| {
            let on = ev.on(&row);
            let at = if path.is_empty() { row.key.to_string() } else { format!("{path}/{}", row.key) };
            let cells = cols.iter().zip(&own).map(|(c, own)| {
                let v = row.v.get(&c.key);
                Cell { text: on.fmt(v, &c.format), mono: v.is_some_and(Value::is_number), piece: own.map(|k| piece(view, k, &row, &on, env, &at, true, &mut subs)) }
            }).collect();
            TRow { cells, on: p.get("selected").is_some_and(|c| on.cond(c)), row: row.clone() }
        }).collect();
        let sort = p.get("sort");
        Table {
            list: one_of(p, "narrowAs", &["list", "table", "scroll"]) == "list" && cols.iter().filter(|c| c.narrow).count() > 3,
            cols, rows, sortable: yes(p, "sortable"), by: sort.and_then(|x| s(x, "by")).map(str::to_string), desc: sort.and_then(|x| s(x, "order")) == Some("desc"),
            filter: s(p, "filter").and_then(|f| ev.path(f)).map_or(String::new(), |v| to_text(&v, "")), limit: limit(p), act: p.get("action").is_some(),
            empty: ev.text_or(p.get("empty"), "Nothing to show"), subs,
        }
    }

    pub fn rows(&self) -> impl Iterator<Item = &Row> { self.rows.iter().map(|r| &r.row) }
    fn sort<'a>(&'a self, ui: &'a Ui) -> Option<(&'a str, bool)> { ui.sort.as_ref().map(|(b, d)| (b.as_str(), *d)).or(self.by.as_deref().map(|b| (b, self.desc))) }

    /// Sort by a column: `order` "asc", "desc", or the other way round.
    pub fn sort_by(&self, ui: &mut Ui, by: &str, order: &str) {
        let desc = match order { "asc" => false, "desc" => true, _ => self.sort(ui) == Some((by, false)) };
        ui.sort = Some((by.to_string(), desc));
    }
    pub fn filter_by(ui: &mut Ui, q: String) { ui.q = Some(q); }

    /// The rows as shown, filtered and sorted, by their place in `rows`.
    pub fn order(&self, ui: &Ui) -> Vec<usize> {
        let q = ui.q.as_ref().unwrap_or(&self.filter).trim().to_lowercase();
        let missing = |r: &TRow, c: usize| r.row.v.get(&self.cols[c].key).is_none_or(Value::is_null);
        let mut out: Vec<usize> = (0..self.rows.len()).filter(|i| q.is_empty() || self.rows[*i].cells.iter().enumerate().any(|(c, x)| !missing(&self.rows[*i], c) && x.text.to_lowercase().contains(&q))).collect();
        if let Some((by, desc)) = self.sort(ui) {
            // Numbers as numbers, else words; a missing value is last either way.
            out.sort_by(|a, b| {
                use std::cmp::Ordering::*;
                let v = |i: &usize| self.rows[*i].row.v.get(by).filter(|v| !v.is_null());
                let turn = |o: std::cmp::Ordering| if desc { o.reverse() } else { o };
                match (v(a), v(b)) {
                    (None, None) => Equal, (None, _) => Greater, (_, None) => Less,
                    (Some(x), Some(y)) => match (to_number(x), to_number(y)) {
                        (Some(m), Some(n)) => turn(m.partial_cmp(&n).unwrap_or(Equal)),
                        _ => { let (x, y) = (plain(Some(x)), plain(Some(y))); turn(x.to_lowercase().cmp(&y.to_lowercase()).then_with(|| y.cmp(&x))) }
                    },
                }
            });
        }
        out
    }

    /// The columns shown at a width, and whether it is a list there.
    fn shape(&self, wide: f32) -> (Vec<usize>, bool) {
        let narrow = nw_layout::width_class(wide as f64) == nw_layout::WidthClass::Narrow;
        let cols = (0..self.cols.len()).filter(|i| !narrow || self.cols[*i].narrow).collect();
        (cols, narrow && self.list)
    }

    /// The rows as shown and the columns that show, as CSV (RFC 4180) or JSON.
    pub fn export(&self, ui: &Ui, wide: f32, json: bool) -> String {
        let (cols, _) = self.shape(wide);
        let rows = self.order(ui);
        if json {
            let list: Vec<Value> = rows.iter().map(|i| Value::Object(cols.iter().map(|c| (self.cols[*c].key.clone(), self.rows[*i].row.v.get(&self.cols[*c].key).cloned().unwrap_or(Value::Null))).collect())).collect();
            return serde_json::to_string_pretty(&list).unwrap_or_default();
        }
        let mut out = cols.iter().map(|c| quoted(&self.cols[*c].label)).collect::<Vec<_>>().join(",") + "\r\n";
        for i in rows {
            let r = &self.rows[i];
            let cells: Vec<String> = cols.iter().map(|c| if r.row.v.get(&self.cols[*c].key).is_none_or(Value::is_null) { String::new() } else { quoted(&r.cells[*c].text) }).collect();
            out += &(cells.join(",") + "\r\n");
        }
        out
    }

    #[allow(clippy::too_many_arguments)]
    pub fn draw(self: &Rc<Self>, ui: &Ui, wide: f32, compact: bool, hand: &Hand, heights: &Heights, sort: impl Fn(&str, &mut Window, &mut App) + 'static, all: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static, window: &mut Window, cx: &mut App) -> Div {
        let order = self.order(ui);
        let total = order.len();
        let cap = if ui.all { DRAWN } else { self.limit };
        let order: Rc<Vec<usize>> = Rc::new(order.into_iter().take(cap).collect());
        let col = div().w_full().flex().flex_col().gap(T::S_1);
        if total == 0 { return col.child(look::none(self.empty.clone())); }
        let (cols, list) = self.shape(hand.base);
        let grid = if list { self.as_list(order.clone(), cols, wide, compact, hand) } else { self.as_grid(ui, order.clone(), cols, wide, hand, heights, sort, window, cx) };
        col.child(grid)
            .when(total > order.len(), |d| d.child(div().flex().child(look::own(w::small_button("all", format!("Show all {total}"), None, w::Kind::Ghost)).on_click(all))))
    }

    /// Two lines a row: the first column, the ones between under it, the last at the end.
    fn as_list(self: &Rc<Self>, order: Rc<Vec<usize>>, cols: Vec<usize>, wide: f32, _compact: bool, hand: &Hand) -> AnyElement {
        let failed = hand.failed_rows(order.iter().map(|i| &self.rows[*i].row));
        let (me, hand, n) = (self.clone(), hand.clone(), order.len());
        let row = Rc::new(move |i: usize| {
            let r = &me.rows[order[i]];
            let cell = |c: usize, d: Div| match &r.cells[c].piece {
                Some(p) => d.child(hand.piece(p, &r.row, wide)),
                None => d.when(r.cells[c].mono, |d| d.font_family(T::MONO_DS)).child(look::cut(r.cells[c].text.clone())),
            };
            let (first, last) = (cols[0], cols[cols.len() - 1]);
            let mut sub = look::face(T::TX_META, T::t2()).flex().items_center().min_w_0().overflow_hidden().whitespace_nowrap();
            for (k, c) in cols[1..cols.len() - 1].iter().enumerate() {
                sub = sub.when(k > 0, |d| d.child(div().flex_none().font_family(T::MONO_DS).text_color(T::t3()).child("\u{a0}·\u{a0}"))).child(cell(*c, div().min_w_0().truncate()));
            }
            li(("row", i), ROW_2, i == 0, r.on, me.act.then(|| (&hand, Some(r.row.clone()))))
                .child(div().flex_1().min_w_0().flex().flex_col().child(cell(first, look::face(T::TX, T::t1()).truncate())).child(sub))
                .child(cell(last, look::face(T::TX_META, T::t3()).flex_none().whitespace_nowrap()))
                .into_any_element()
        });
        div().w_full().flex().flex_col().children(told(n, failed, |from, to| { let row = row.clone(); cull(to - from, ROW_2, move |i| row(i + from)).into_any_element() })).into_any_element()
    }

    #[allow(clippy::too_many_arguments)]
    fn as_grid(self: &Rc<Self>, ui: &Ui, order: Rc<Vec<usize>>, cols: Vec<usize>, wide: f32, hand: &Hand, heights: &Heights, sort: impl Fn(&str, &mut Window, &mut App) + 'static, window: &mut Window, cx: &mut App) -> AnyElement {
        let natural = self.measure(&order, &cols, hand, window, cx);
        let fixed: Vec<Option<f32>> = cols.iter().map(|c| self.cols[*c].width).collect();
        let widths = share(&natural, &fixed, wide);
        let whole: f32 = widths.iter().sum();
        let sorted = self.sort(ui).map(|(b, d)| (b.to_string(), d));
        let sort = Rc::new(sort);
        let put = |d: Div, align: &str| match align { "end" => d.justify_end(), "center" => d.justify_center(), _ => d };
        let head = div().w(px(whole)).h(TROW).flex().border_b_1().border_color(T::line_2()).children(cols.iter().zip(&widths).map(|(c, wd)| {
            let col = &self.cols[*c];
            let on = sorted.as_ref().filter(|(b, _)| *b == col.key).map(|(_, d)| *d);
            let words = small(col.label.clone(), if on.is_some() { T::t2() } else { T::t3() }).whitespace_nowrap();
            let at = put(div().flex_none().w(px(*wd)).h_full().px(T::S_2).flex().items_center(), col.align);
            if !self.sortable { return at.child(words); }
            let (sort, key) = (sort.clone(), col.key.clone());
            at.child(look::press(div().id(("head", *c)).h(SORT_H).mx(-T::S_1).px(T::S_1).flex().items_center().gap(T::S_1).rounded(T::R_ITEM)).hover(|s| s.text_color(T::t1()))
                .on_click(move |_, window, cx| sort(&key, window, cx)).child(words)
                .child(match on { Some(desc) => icon(if desc { "chevron-down" } else { "chevron-up" }, T::IC_CHEV, T::t3()), None => div().size(T::IC_CHEV).into_any_element() }))
        }));
        let widths = Rc::new(widths);
        // Rows of words are 32 high; one with components is as high as they are.
        let tall = cols.iter().any(|c| self.rows[order[0]].cells[*c].piece.is_some());
        let stood = (cols.clone(), widths.clone());
        let (me, own, last, places) = (self.clone(), hand.clone(), order.len() - 1, order.clone());
        let row = Rc::new(move |i: usize| {
            let (r, hand) = (&me.rows[places[i]], &own);
            div().id(("row", i)).w_full().min_h(TROW).flex().when(i < last, |d| d.border_b_1().border_color(T::line())).when(r.on, |d| d.bg(T::bg3()))
                .when(me.act, |d| hand.press_whole(d, Some(r.row.clone())).hover(|s| s.bg(T::bg3())))
                .children(cols.iter().zip(widths.iter()).enumerate().map(|(k, (c, wd))| {
                    let x = &r.cells[*c];
                    let at = put(div().flex_none().w(px(*wd)).px(T::S_2).flex().items_center(), me.cols[*c].align);
                    match &x.piece {
                        Some(p) => at.child(hand.piece(p, &r.row, *wd - 16.)),
                        None => at.child(body(x.text.clone(), if k == 0 { T::t1() } else { T::t2() }).min_w_0().truncate().when(x.mono, |d| d.font_family(T::MONO_DS))),
                    }
                }))
                .into_any_element()
        });
        let failed = hand.failed_rows(order.iter().map(|i| &self.rows[*i].row));
        if tall { rows::keep(heights, order.len(), order.iter().map(|i| self.rows[*i].row.key.as_ref())); }
        let rows = told(order.len(), failed, |from, to| {
            let row = row.clone();
            let row = move |i: usize| row(i + from);
            if tall { self.tall(&order[from..to], &stood.0, stood.1.clone(), whole, hand, heights, row, window, cx) } else { cull(to - from, TROW, row).into_any_element() }
        });
        div().id("table").w_full().overflow_x_scroll().restrict_scroll_to_axis().child(div().w(px(whole)).flex().flex_col().child(head).children(rows)).into_any_element()
    }

    /// Rows with components in them, each as high as its own.
    #[allow(clippy::too_many_arguments)]
    fn tall(self: &Rc<Self>, order: &[usize], cols: &[usize], widths: Rc<Vec<f32>>, whole: f32, hand: &Hand, known: &Heights, row: impl Fn(usize) -> AnyElement + 'static, window: &Window, cx: &App) -> AnyElement {
        let (subs, acts) = (hand.subs.borrow(), hand.acts.borrow());
        let mut held = vec![];
        let all = order.iter().enumerate().map(|(k, i)| {
            let r = &self.rows[*i];
            let (mut parts, mut said, mut holds) = (vec![], vec![], false);
            for c in cols { if let Some(p) = &r.cells[*c].piece { p.walk(&mut |p| {
                if let Some(l) = subs.get(&p.key) { let l = l.read(cx); parts.push(l.rev); holds |= l.held(window, cx); }
                if let Some(w) = acts.said(&p.key) { said.push(w); }
            }) } }
            if holds { held.push(k); }
            (r.row.key.clone(), Stood { table: self.clone(), i: *i, widths: widths.clone(), base: hand.base, parts, said })
        }).collect();
        let (native, key) = (hand.native.clone(), hand.key.clone());
        rows::rows(whole, 0., all, held, known.clone(), move |i, _, _| row(i), move |cx| { native.update(cx, |n, cx| if let Some(l) = n.leaf(&key).cloned() { l.update(cx, |l, cx| l.changed(cx)) }).ok(); }).into_any_element()
    }

    /// Each column's width by its words (the longest few shaped), padding
    /// and the head's arrow in it.
    fn measure(&self, order: &[usize], cols: &[usize], hand: &Hand, window: &mut Window, cx: &mut App) -> Vec<f32> {
        let wide = |t: &SharedString, size: Pixels, mono: bool, window: &mut Window| {
            let font = Font { family: if mono { T::MONO_DS } else { T::SANS }.into(), ..crundi_theme::ui_font() };
            let run = TextRun { len: t.len(), font, color: T::t1(), background_color: None, underline: None, strikethrough: None };
            f32::from(window.text_system().shape_line(t.clone(), size, &[run], None).width).ceil()
        };
        cols.iter().map(|c| {
            let col = &self.cols[*c];
            let head = wide(&one_line(&col.label), T::TX_META, false, window) + if self.sortable { f32::from(T::S_1 + T::IC_CHEV) } else { 0. };
            let mut by: Vec<(usize, usize)> = order.iter().map(|i| (self.rows[*i].cells[*c].text.chars().count(), *i)).collect();
            by.sort_by(|a, b| b.cmp(a));
            let pieces = self.rows.first().is_some_and(|r| r.cells[*c].piece.is_some());
            let cells = by.iter().take(if pieces { 16 } else { 4 }).map(|(_, i)| {
                let r = &self.rows[*i];
                match &r.cells[*c].piece {
                    Some(p) => {
                        f32::from(hand.piece(p, &r.row, 160.).layout_as_root(size(AvailableSpace::MaxContent, AvailableSpace::MinContent), window, cx).width).ceil()
                    }
                    None => wide(&one_line(&r.cells[*c].text), T::TX, r.cells[*c].mono, window),
                }
            }).fold(0f32, f32::max);
            head.max(cells) + f32::from(T::S_4)
        }).collect()
    }
}

fn one_line(t: &SharedString) -> SharedString { if t.contains('\n') { t.replace('\n', " ").into() } else { t.clone() } }

/// The columns' widths in `wide`: their own (a given one as given), what is
/// left over shared by those with none given, in proportion; more than there
/// is room for scrolls.
pub fn share(natural: &[f32], fixed: &[Option<f32>], wide: f32) -> Vec<f32> {
    let base: Vec<f32> = natural.iter().zip(fixed).map(|(n, f)| f.map_or(*n, |f| f.max(*n))).collect();
    let left = wide - base.iter().sum::<f32>();
    if left <= 0. { return base; }
    let free = |i: usize| fixed[i].is_none() || fixed.iter().all(Option::is_some);
    let whole: f32 = base.iter().enumerate().filter(|(i, _)| free(*i)).map(|(_, b)| b).sum();
    base.iter().enumerate().map(|(i, b)| if free(i) && whole > 0. { b + left * b / whole } else { *b }).collect()
}

/// A CSV cell. What a spreadsheet would run as a formula starts with ' (a
/// figure such as "-4" or "+12%" is a figure and stays as it is).
fn quoted(t: &str) -> String {
    let figure = || {
        let r = t.strip_prefix(['+', '-']).unwrap_or(t);
        let r = r.strip_prefix(['$', '€', '£']).unwrap_or(r);
        let end = r.find(|c: char| !c.is_ascii_digit() && c != ',' && c != '.').unwrap_or(r.len());
        let (num, unit) = r.split_at(end);
        num.starts_with(|c: char| c.is_ascii_digit()) && !num.ends_with('.') && num.matches('.').count() <= 1
            && matches!(unit.strip_prefix(' ').unwrap_or(unit), "" | "%" | "k" | "M" | "B" | "T" | "KB" | "MB" | "GB" | "TB" | "PB")
    };
    let t = if t.starts_with(['=', '+', '-', '@', '\t', '\r']) && !figure() { format!("'{t}") } else { t.to_string() };
    if t.contains(['"', ',', '\r', '\n']) { format!("\"{}\"", t.replace('"', "\"\"")) } else { t }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::eval::{World, Zone};
    use core::prelude::v1::test;
    use serde_json::json;

    fn table(view: Value, items: Value) -> Table {
        let v = View::parse(&json!({ "sources": { "d": {} }, "view": view }));
        let world = World { data: json!({ "d": { "value": items } }), store: json!({}), defaults: json!({}), state: json!({ "q": "" }), now: 0, fixed: true, zone: Zone::utc() };
        let next = std::cell::Cell::new(None);
        Table::read(&v, v.view[0], &Eval::new(&world, None, &next), Env::default(), "")
    }

    #[test]
    fn sorts_and_filters_as_the_web() {
        let t = table(json!({ "type": "table", "items": "d", "columns": [{ "key": "n" }, { "key": "v", "format": "int" }] }), json!([{ "n": "b", "v": 10 }, { "n": "a", "v": 9 }, { "n": "c" }, { "n": "d", "v": "1200" }]));
        let mut ui = Ui::default();
        assert_eq!(t.order(&ui), [0, 1, 2, 3]);
        t.sort_by(&mut ui, "v", "toggle");
        assert_eq!(t.order(&ui), [1, 0, 3, 2]);
        t.sort_by(&mut ui, "v", "toggle");
        assert_eq!(t.order(&ui), [3, 0, 1, 2], "a missing value stays last");
        Table::filter_by(&mut ui, " 1,2 ".into());
        assert_eq!(t.order(&ui), [3], "the words as shown");
    }

    #[test]
    fn csv_and_json() {
        let t = table(json!({ "type": "table", "items": "d", "columns": [{ "key": "n", "label": "Name" }, { "key": "v" }] }), json!([{ "n": "a, \"b\"", "v": -4 }, { "n": "=1+1" }]));
        assert_eq!(t.export(&Ui::default(), 900., false), "Name,v\r\n\"a, \"\"b\"\"\",-4\r\n'=1+1,\r\n");
        assert_eq!(serde_json::from_str::<Value>(&t.export(&Ui::default(), 900., true)).unwrap(), json!([{ "n": "a, \"b\"", "v": -4 }, { "n": "=1+1", "v": null }]));
        assert_eq!(quoted("-$1,250.00"), "\"-$1,250.00\"");
        assert_eq!(quoted("+x"), "'+x");
    }

    #[test]
    fn widths_share_what_is_left() {
        assert_eq!(share(&[100., 300.], &[None, None], 800.), [200., 600.]);
        assert_eq!(share(&[100., 300.], &[Some(120.), None], 800.), [120., 680.]);
        assert_eq!(share(&[500., 400.], &[None, None], 600.), [500., 400.]);
    }
}
