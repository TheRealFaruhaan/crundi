//! Where everything goes (docs/design-system.md, "Native widgets: the
//! components"; `core::nw_layout`). Every box is told its width by what it
//! stands in, so its options are resolved by that width, as the web's
//! containers do, and a part's height is measured at the width it gets.

use crate::button;
use crate::eval::{n, s, yes, Row};
use crate::leaf::{Fit, Hand, Seat};
use crate::look::{self, body, icon, mono, small};
use crate::model::Model;
use crate::rows;
use crate::runtime::{word_of, BoxItem, Face, Fold, Head, Item, Native, Tab};
use crate::sizes::*;
use crundi_core::nw_bind::Tone;
use crundi_core::nw_layout::{self, RowWidth, WidthClass};
use crundi_core::nw_view::{Kind, Node};
use crundi_theme::T;
use crundi_widgets::{self as w};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;
use std::cell::{Cell, RefCell};
use std::rc::Rc;

/// A copy as an element: laid out at the width it had, and again within the
/// frame when it turns out to have another; as high as what is in it.
pub struct Frame { pub native: Entity<Native>, pub wide: Rc<Cell<f32>>, pub high: Rc<Cell<f32>> }

impl Frame {
    fn lay(&self, wide: f32, window: &mut Window, cx: &mut App) -> (AnyElement, Pixels) {
        let mut e = self.native.update(cx, |n, cx| n.body(wide, window, cx));
        let s = e.layout_as_root(size(AvailableSpace::Definite(px(wide)), AvailableSpace::MinContent), window, cx);
        self.high.set(f32::from(s.height));
        (e, s.height)
    }
}
impl IntoElement for Frame { type Element = Self; fn into_element(self) -> Self { self } }
impl Element for Frame {
    type RequestLayoutState = Option<(AnyElement, Pixels)>;
    type PrepaintState = ();
    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, Self::RequestLayoutState) {
        let wide = self.wide.get();
        let laid = (wide > 0.).then(|| self.lay(wide, window, cx));
        let mut style = Style::default();
        style.size.width = relative(1.).into();
        style.size.height = laid.as_ref().map_or(px(0.), |l| l.1).into();
        style.flex_shrink = 0.;
        (window.request_layout(style, None, cx), laid)
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, bounds: Bounds<Pixels>, laid: &mut Self::RequestLayoutState, window: &mut Window, cx: &mut App) {
        let wide = f32::from(bounds.size.width);
        if wide <= 0. { *laid = None; return; }
        if laid.is_none() || (self.wide.get() - wide).abs() > 0.01 {
            let had = laid.as_ref().map(|l| l.1);
            self.wide.set(wide);
            let new = self.lay(wide, window, cx);
            // The box it stands in learns the new height in the next frame.
            if had != Some(new.1) { let n = self.native.clone(); cx.defer(move |cx| n.update(cx, |_, cx| cx.notify())); }
            *laid = Some(new);
        }
        if let Some((e, _)) = laid { e.prepaint_at(bounds.origin, window, cx); }
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, _: Bounds<Pixels>, laid: &mut Self::RequestLayoutState, _: &mut (), window: &mut Window, cx: &mut App) {
        if let Some((e, _)) = laid { e.paint(window, cx); }
    }
}

fn cls(w: f32) -> WidthClass { nw_layout::width_class(w as f64) }
fn gap_of(p: &Value, w: f32, d: u32) -> f32 { nw_layout::gap(p.get("gap"), cls(w), d) as f32 }

/// The widths of a row's children in `wide`: (its own, whether it shares
/// what is left, its least). Returns the lines, each its children's widths.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Want { Is(f32), Share(f32) }
pub fn row_lines(kids: &[(Want, f32)], wide: f32, gap: f32, wrap: bool) -> Vec<Vec<f32>> {
    let least = |(w, min): &(Want, f32)| match w { Want::Is(x) => x.max(*min).min(if wrap { wide } else { f32::MAX }), Want::Share(_) => *min };
    let mut lines: Vec<Vec<usize>> = vec![vec![]];
    let mut used = 0.;
    for (i, k) in kids.iter().enumerate() {
        let b = least(k);
        let line = lines.last_mut().expect("one at least");
        if wrap && !line.is_empty() && used + gap + b > wide + 0.5 { lines.push(vec![i]); used = b; } else { used += b + if line.is_empty() { 0. } else { gap }; line.push(i); }
    }
    lines.into_iter().filter(|l| !l.is_empty()).map(|line| {
        let mut out: Vec<f32> = line.iter().map(|i| least(&kids[*i])).collect();
        let mut open: Vec<usize> = (0..line.len()).filter(|k| matches!(kids[line[*k]].0, Want::Share(_))).collect();
        // What is left is shared; one whose share is under its least keeps that.
        while !open.is_empty() {
            let taken: f32 = (0..line.len()).filter(|k| !open.contains(k)).map(|k| out[k]).sum();
            let left = (wide - gap * (line.len() - 1) as f32 - taken).max(0.);
            let parts = |k: usize| match kids[line[k]].0 { Want::Share(n) => n, _ => 0. };
            let all: f32 = open.iter().map(|k| parts(*k)).sum();
            let small: Vec<usize> = open.iter().copied().filter(|k| left * parts(*k) / all < kids[line[*k]].1 - 0.01).collect();
            if small.is_empty() { for k in &open { out[*k] = left * parts(*k) / all; } break; }
            open.retain(|k| !small.contains(k));
        }
        out
    }).collect()
}

/// The components that have no width of their own in a row: a share of it.
fn shares(k: Kind) -> bool {
    crate::model::is_box(k) || k.is_input() || matches!(k, Kind::Chart | Kind::Table | Kind::List | Kind::Checklist | Kind::Timeline | Kind::Heatmap | Kind::Log | Kind::Code)
}

/// What a row, or a line of a grid, was measured with.
#[derive(Clone, PartialEq)]
pub struct Stood { items: Vec<Item>, wide: f32, base: f32, parts: Vec<u64>, said: Vec<SharedString> }
pub type Heights = rows::Heights<Stood>;
/// A grid's children: how many columns and rows each takes, and where it stands.
type Cells = Vec<(Item, (usize, usize), (usize, usize))>;

impl Native {
    fn node(&self, i: &Item) -> &Node { &self.view.nodes[match i { Item::Leaf { node, .. } => *node, Item::Box(b) => b.node }] }
    fn kind(&self, i: &Item) -> Kind { self.node(i).kind }

    /// Everything, at a width.
    pub(crate) fn body(&mut self, wide: f32, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let plan = self.plan.clone();
        div().w_full().font_family(T::SANS).text_color(T::t1()).child(self.stack(&plan, wide, 12., "stretch", window, cx)).into_any_element()
    }

    /// One part or one box, `wide` wide.
    fn put(&mut self, i: &Item, wide: f32, fill: bool, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        match i {
            Item::Leaf { key, .. } => match self.leaf(key) {
                Some(l) => Seat { leaf: l.clone(), fit: if fill { Fit::Fill(wide) } else { Fit::Hug(wide) }, base: self.base }.into_any_element(),
                None => div().into_any_element(),
            },
            Item::Box(b) => {
                let base = self.base;
                let e = self.boxed(&b.clone(), wide, window, cx);
                self.base = base;
                e
            }
        }
    }

    /// Whether a part in a stack is as wide as its words, and where it stands.
    fn hugs(&self, i: &Item, cx: &App) -> Option<&'static str> {
        let Item::Leaf { key, .. } = i else { return None };
        match &self.leaf(key)?.read(cx).model { Model::Button(b) if !b.wide(self.base) => Some(b.align), _ => None }
    }

    fn stack(&mut self, items: &[Item], wide: f32, gap: f32, align: &str, window: &mut Window, cx: &mut Context<Self>) -> Div {
        self.base = wide;
        self.pile(items, wide, gap, align, window, cx)
    }
    /// A stack in a layout whose own width its parts' options go by.
    fn pile(&mut self, items: &[Item], wide: f32, gap: f32, align: &str, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let mut col = div().w_full().flex().flex_col().gap(px(gap));
        for i in items {
            let own = self.hugs(i, cx);
            // A layout, a table, a chart or a list always takes the width.
            let whole = matches!(i, Item::Box(_)) || matches!(self.kind(i), Kind::Table | Kind::Chart | Kind::List);
            let hug = own.is_some() || (!whole && matches!(align, "start" | "center" | "end" | "baseline"));
            let at = match own { Some(a) if a != "start" => a, _ => align };
            let e = self.put(i, wide, !hug, window, cx);
            col = col.child(if hug { div().w_full().flex().map(|d| match at { "center" => d.justify_center(), "end" => d.justify_end(), _ => d }).child(e).into_any_element() } else { e });
        }
        col
    }

    /// How wide a part is by its own words.
    fn natural(&self, i: &Item, most: f32, window: &mut Window, cx: &mut Context<Self>) -> f32 {
        let (Item::Leaf { key, .. }, base) = (i, self.base) else { return 0. };
        self.leaf(key).cloned().map_or(0., |l| f32::from(l.update(cx, |l, cx| l.size_for(Fit::Hug(most), base, window, cx)).width))
    }

    fn row(&mut self, items: &[Item], p: &Value, wide: f32, window: &mut Window, cx: &mut Context<Self>) -> Div {
        self.base = wide;
        let c = cls(wide);
        let gap = gap_of(p, wide, 8);
        if nw_layout::stack_below(p.get("stackBelow"), c, false).is_some_and(|b| nw_layout::split_stacked(wide as f64, b)) { return self.stack(items, wide, gap, "stretch", window, cx); }
        let wrap = p.get("wrap") != Some(&Value::Bool(false));
        let wants: Vec<(Want, f32)> = items.iter().map(|i| {
            let (props, kind) = { let n = self.node(i); (n.props.clone(), n.kind) };
            let min = nw_layout::min_width(props.get("minWidth"), c).unwrap_or(0.) as f32;
            let want = match nw_layout::row_width(props.get("width"), c) {
                RowWidth::Px(x) => Want::Is(x as f32),
                RowWidth::Share(n) => Want::Share(n as f32),
                RowWidth::Unset if shares(kind) => Want::Share(1.),
                // (A box has no width of its own to ask for: it shares.)
                RowWidth::Auto if matches!(i, Item::Box(_)) => Want::Share(1.),
                RowWidth::Unset | RowWidth::Auto => match i { Item::Leaf { key, .. } if self.leaf(key).is_some_and(|l| matches!(&l.read(cx).model, Model::Button(b) if b.wide(wide))) => Want::Is(wide), _ => Want::Is(self.natural(i, if wrap { wide } else { 4000. }, window, cx)) },
            };
            (want, min)
        }).collect();
        let lines = row_lines(&wants, wide, gap, wrap);
        let (align, justify) = (word_of(p, "align", c, "center"), word_of(p, "justify", c, "start"));
        let mut col = div().w_full().flex().flex_col().gap(px(gap));
        let mut at = 0;
        for line in lines {
            let mut d = div().w_full().flex().gap(px(gap));
            d = match align.as_str() { "start" => d.items_start(), "end" => d.items_end(), "stretch" => d, "baseline" => d.items_baseline(), _ => d.items_center() };
            d = match justify.as_str() { "center" => d.justify_center(), "end" => d.justify_end(), "between" => d.justify_between(), "around" => d.justify_around(), _ => d };
            for wd in line {
                let i = &items[at];
                let fits = matches!(wants[at].0, Want::Is(_)) && matches!(i, Item::Leaf { .. });
                let end = self.hugs(i, cx) == Some("end");
                at += 1;
                // A part at its own words' width was measured so; any other is laid at the width it got.
                let e = if fits && nw_layout::resolve(self.node(i).props.get("width"), c).is_none_or(|v| !v.is_number()) { self.put(i, if wrap { wide } else { 4000. }, false, window, cx) } else { self.put(i, wd, true, window, cx) };
                d = d.child(div().flex_none().w(px(wd)).when(end, |d| d.ml_auto()).when(align == "stretch", |d| d.flex().flex_col()).child(e));
            }
            col = col.child(d);
        }
        col
    }

    /// What a row's height is measured with, and whether it is to stay built.
    fn stood(&self, items: &[Item], wide: f32, said: Option<SharedString>, window: &Window, cx: &App) -> (Stood, bool) {
        let mut s = Stood { items: items.to_vec(), wide, base: self.base, parts: vec![], said: said.into_iter().collect() };
        let mut held = false;
        self.walk(items, &mut |i| match i {
            Item::Leaf { key, .. } => if let Some(l) = self.leaf(key) { let l = l.read(cx); s.parts.push(l.rev); held |= l.held(window, cx); },
            Item::Box(b) => {
                s.said.extend(self.acts.borrow().said(&b.key));
                let come = self.least_come(&b.key, cx);
                if come < 1. { s.parts.push((come * 1e6) as u64); }
            }
        });
        (s, held)
    }
    fn walk(&self, items: &[Item], f: &mut impl FnMut(&Item)) {
        for i in items { f(i); if let Item::Box(b) = i { for s in &b.slots { self.walk(s, f); } } }
    }
    /// Rows of components, `each` one's own: only those that show are built.
    #[allow(clippy::too_many_arguments)]
    fn only_seen(&self, key: &SharedString, wide: f32, gap: f32, all: Vec<(SharedString, Stood)>, held: Vec<usize>, each: impl Fn(&mut Self, usize, &mut Window, &mut Context<Self>) -> AnyElement + 'static, cx: &mut Context<Self>) -> AnyElement {
        let known = self.heights_of(key);
        rows::keep(&known, all.len(), all.iter().map(|r| r.0.as_ref()));
        let (me, me2, base) = (cx.weak_entity(), cx.weak_entity(), self.base);
        rows::rows(wide, gap, all, held, known, move |i, window, cx| {
            // What is laid out at another moment stands in the same width.
            me.update(cx, |me, cx| { let was = std::mem::replace(&mut me.base, base); let e = each(me, i, window, cx); me.base = was; e }).unwrap_or_else(|_| div().into_any_element())
        }, move |cx| { me2.update(cx, |_, cx| cx.notify()).ok(); }).into_any_element()
    }

    /// `rows`: the key of a grid whose cells are rows of data, one the same
    /// as another: of many, only the lines that show are built.
    fn grid(&mut self, items: &[Item], p: &Value, rows: Option<&SharedString>, wide: f32, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        self.base = wide;
        let c = cls(wide);
        let gap = gap_of(p, wide, 8);
        let min = n(p, "min").filter(|m| *m != 0.).unwrap_or(140.).clamp(80., 480.);
        let cols = nw_layout::grid_columns(wide as f64, p.get("columns"), min, Some(&Value::from(gap as f64)), Some(items.len())).max(1);
        let cells: Vec<(usize, usize)> = items.iter().map(|i| { let p = &self.node(i).props; (nw_layout::grid_span(p.get("span"), c, cols), nw_layout::row_span(p.get("rowSpan"), c)) }).collect();
        let (places, _) = nw_layout::grid_place(cols, &cells);
        let align = word_of(p, "align", c, "stretch");
        if let Some(key) = rows && cells.iter().all(|c| c.1 == 1) && !items.is_empty() {
            let mut lines: Vec<Vec<usize>> = vec![];
            for (k, (r, _)) in places.iter().enumerate() { while lines.len() <= *r { lines.push(vec![]); } lines[*r].push(k); }
            lines.retain(|l| !l.is_empty());
            let (mut all, mut held) = (vec![], vec![]);
            for (n, l) in lines.iter().enumerate() {
                let of: Vec<Item> = l.iter().map(|k| items[*k].clone()).collect();
                let (s, h) = self.stood(&of, wide, None, window, cx);
                if h { held.push(n); }
                all.push((match &of[0] { Item::Leaf { key, .. } => key.clone(), Item::Box(b) => b.key.clone() }, s));
            }
            let at: Vec<Cells> = lines.iter().map(|l| l.iter().map(|k| (items[*k].clone(), cells[*k], (0, places[*k].1))).collect()).collect();
            return self.only_seen(key, wide, gap, all, held, move |me, n, window, cx| me.cells(&at[n], cols, wide, gap, &align, window, cx).into_any_element(), cx);
        }
        let all: Cells = items.iter().cloned().zip(cells).zip(places).map(|((i, c), p)| (i, c, p)).collect();
        self.cells(&all, cols, wide, gap, &align, window, cx).into_any_element()
    }
    #[allow(clippy::too_many_arguments)]
    fn cells(&mut self, all: &Cells, cols: usize, wide: f32, gap: f32, align: &str, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let one = (wide - gap * (cols - 1) as f32) / cols as f32;
        let mut g = div().w_full().grid().grid_cols(cols as u16).gap(px(gap));
        g = match align { "start" => g.items_start(), "center" => g.items_center(), "end" => g.items_end(), _ => g };
        for (i, (span, rows), (r, col)) in all {
            let (span, rows, r, col) = (*span, *rows, *r, *col);
            let wd = one * span as f32 + gap * (span - 1) as f32;
            let hug = self.hugs(i, cx).is_some();
            let e = self.put(i, wd, !hug || align == "stretch", window, cx);
            // A picture's box is as high as its row, the picture in its middle, unless it has a height of its own.
            let frame = align == "stretch" && self.kind(i) == Kind::Image && self.node(i).props.get("height").is_none();
            g = g.child(div().min_w_0().flex().flex_col().when(frame, |d| d.justify_center().rounded(T::R_CTL).bg(T::bg3())).col_start(col as i16 + 1).col_span(span as u16).row_start(r as i16 + 1).row_span(rows as u16).child(e));
        }
        g
    }

    /// How a box's own press is told.
    fn hand(&self, b: &BoxItem, cx: &mut Context<Self>) -> Hand {
        Hand { native: cx.weak_entity(), acts: self.acts.clone(), subs: Rc::default(), node: b.node, key: b.key.clone(), owner: b.key.clone(), row: Rc::new(RefCell::new(b.row.clone())), place: self.place, base: self.base }
    }

    fn boxed(&mut self, b: &Rc<BoxItem>, wide: f32, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let view = self.view.clone();
        let p = &view.nodes[b.node].props;
        let kids = |i: usize| b.slots.get(i).map(Vec::as_slice).unwrap_or(&[]);
        match &b.face {
            Face::Stack => self.stack(kids(0), wide, gap_of(p, wide, 12), &word_of(p, "align", cls(wide), "stretch"), window, cx).into_any_element(),
            Face::Row => self.row(kids(0), p, wide, window, cx).into_any_element(),
            Face::Grid { more, empty } => {
                if let Some(e) = empty { return look::none(e.clone()).into_any_element(); }
                let each = p.get("items").is_some().then_some(&b.key);
                let g = self.grid(kids(0), p, each, wide, window, cx);
                if *more == 0 { g } else { div().w_full().flex().flex_col().child(g).child(crate::list::more(*more)).into_any_element() }
            }
            Face::Split => self.split(b, p, wide, window, cx),
            Face::Section { head, open } => self.section(b, head, *open, p, wide, window, cx),
            Face::Tabs { tabs, on } => self.tabs(b, tabs, *on, p, wide, window, cx),
            Face::Accordion(folds) => self.accordion(b, folds, wide, window, cx),
            Face::Card { head, own, foot, click } => self.card(b, head.as_ref(), *own, *foot, *click, p, wide, window, cx),
            Face::Form { label, icon } => self.form(b, label, icon.as_deref(), p, wide, window, cx),
            Face::Rows { rows, more, empty } => self.rows(b, rows, *more, empty, p, wide, window, cx),
        }
    }

    fn split(&mut self, b: &BoxItem, p: &Value, wide: f32, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let c = cls(wide);
        let below = nw_layout::stack_below(p.get("stackBelow"), c, true).unwrap_or(600.);
        let last = s(p, "sidebarAt") == Some("last");
        let line = |d: Div| d.flex_none().bg(T::line());
        if nw_layout::split_stacked(wide as f64, below) {
            let side = self.stack(&b.slots[0], wide, 12., "stretch", window, cx);
            let main = self.stack(&b.slots[1], wide, 12., "stretch", window, cx);
            let rule = line(div()).w_full().h(px(1.));
            let col = div().w_full().flex().flex_col();
            return if last { col.child(main).child(rule).child(side.pt(T::S_3)) } else { col.child(side.pb(T::S_3)).child(rule).child(main) }.into_any_element();
        }
        self.base = wide;
        // The sidebar's width holds its padding and its line.
        let sw = nw_layout::sidebar_width(p.get("sidebarWidth"), c) as f32;
        let (side_w, main_w) = (sw - 13., (wide - sw - 12.).max(1.));
        let side = div().flex_none().w(px(side_w)).child(self.pile(&b.slots[0], side_w, 12., "stretch", window, cx));
        let main = div().flex_none().w(px(main_w)).child(self.pile(&b.slots[1], main_w, 12., "stretch", window, cx));
        let rule = line(div()).w(px(1.));
        let row = div().w_full().flex().gap(T::S_3);
        if s(p, "side") == Some("end") { row.child(main).child(rule).child(side) } else { row.child(side).child(rule).child(main) }.into_any_element()
    }

    /// The small buttons at the end of a head.
    fn ends(&mut self, items: &[Item], wide: f32, window: &mut Window, cx: &mut Context<Self>) -> Option<Div> {
        if items.is_empty() { return None; }
        let mut d = div().flex_none().ml_auto().flex().items_center().gap(button::GAP);
        for i in items { d = d.child(self.put(i, wide, false, window, cx)); }
        Some(d)
    }

    #[allow(clippy::too_many_arguments)]
    fn section(&mut self, b: &BoxItem, head: &Head, open: Option<bool>, p: &Value, wide: f32, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let words = |d: Div| d.flex().items_center().gap(T::S_2).min_w_0().h(ROW_28)
            .children(head.icon.as_ref().map(|i| icon(i, T::IC_ROW, T::t3())))
            .child(body(head.title.clone(), T::t1()).font_weight(T::W_500).min_w_0().truncate())
            .children(head.meta.as_ref().map(|m| mono(m.clone(), T::t3()).flex_none()));
        let title = match open {
            None => words(div()).flex_1().into_any_element(),
            Some(o) => {
                let (id, key) = (b.node, b.key.clone());
                look::press(words(div()).id(("fold", b.node)).rounded(T::R_ITEM)).flex_1()
                    .on_click(cx.listener(move |me, _, _, cx| me.fold(id, &key, o, cx)))
                    .child(div().ml_auto().child(look::chevron(o, "chevron-right"))).into_any_element()
            }
        };
        let acts = self.ends(&b.slots[0], wide, window, cx);
        let top = div().w_full().flex().items_center().gap(T::S_2).min_h(ROW_28).child(title).children(acts);
        let col = div().id(SharedString::from(format!("s{}", b.key))).w_full().flex().flex_col().child(top);
        if open == Some(false) { return col.into_any_element(); }
        let body = div().w_full().pt(T::S_2).child(self.stack(&b.slots[1], wide, gap_of(p, wide, 12), "stretch", window, cx));
        col.child(self.opening(b, 0, body, wide, cx)).into_any_element()
    }
    /// What just opened, as far as it has come; else as it is.
    fn opening(&self, b: &BoxItem, i: usize, body: Div, wide: f32, cx: &App) -> AnyElement {
        let come = self.come(&b.key, i, cx);
        if come < 1. { rows::Unfold { inner: body.into_any_element(), wide, come }.into_any_element() } else { body.into_any_element() }
    }

    #[allow(clippy::too_many_arguments)]
    fn tabs(&mut self, b: &BoxItem, tabs: &[Tab], on: usize, p: &Value, wide: f32, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        // Whether they fit is worked out from the labels as written.
        let written: Vec<&str> = p.get("items").and_then(Value::as_array).into_iter().flatten().map(|t| s(t, "label").unwrap_or_default()).collect();
        let (id, key) = (b.node, b.key.clone());
        let keys = self.keys_of(&b.key);
        let at = tabs.iter().position(|t| t.i == on).unwrap_or(0);
        let stop = Some(keys.stop(at, window));
        let bar = if nw_layout::tabs_as_segments(wide as f64, &written) {
            let me = cx.weak_entity();
            let places: Vec<usize> = tabs.iter().map(|t| t.i).collect();
            let segs = tabs.iter().map(|t| (None, t.label.clone(), t.count.clone())).collect();
            div().flex().child(crate::inputs::segments("tabs", segs, Some(at), false, &keys, stop, move |i, _, cx| { let (key, i) = (key.clone(), places[i]); me.update(cx, |me, cx| me.pick_tab(id, &key, i, cx)).ok(); }, cx)).into_any_element()
        } else {
            div().id("bar").w_full().overflow_x_scroll().restrict_scroll_to_axis().flex().items_center().gap(T::S_05).children(tabs.iter().enumerate().map(|(k, t)| {
                let (sel, key, i) = (t.i == on, key.clone(), t.i);
                keys.item(look::press(div().id(("tab", t.i))), k, tabs.len(), stop, cx).flex_none().h(T::H_SM).px(px(10.)).flex().items_center().gap(T::S_2).rounded(T::R_CTL)
                    .text_size(T::TX).line_height(relative(1.)).text_color(if sel { T::t1() } else { T::t2() }).whitespace_nowrap()
                    .map(|d| if sel { d.bg(T::bg3()) } else { d.hover(|s| s.bg(T::bg2()).text_color(T::t1())) })
                    .on_click(cx.listener(move |me, _, _, cx| me.pick_tab(id, &key, i, cx)))
                    .children(t.icon.as_ref().map(|ic| icon(ic, T::IC_TAB, if sel { T::t1() } else { T::t3() })))
                    .child(t.label.clone())
                    .when(!t.count.is_empty(), |d| d.child(div().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(t.count.clone())))
            })).into_any_element()
        };
        // The web's tab body is a plain block: its parts stand one under the other with no gap.
        div().id(SharedString::from(format!("t{}", b.key))).w_full().flex().flex_col().child(bar).child(self.stack(&b.slots[0], wide, 0., "stretch", window, cx).mt(T::S_3)).into_any_element()
    }

    fn accordion(&mut self, b: &BoxItem, folds: &[Fold], wide: f32, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let mut col = div().id(SharedString::from(format!("a{}", b.key))).w_full().flex().flex_col();
        for (k, f) in folds.iter().enumerate() {
            let (id, key, i) = (b.node, b.key.clone(), f.i);
            let head = look::press(div().id(("fold", f.i))).w_full().min_h(ACC_H).py(T::S_1).pr(T::S_1).flex().items_center().gap(T::S_2).rounded(T::R_ITEM)
                .on_click(cx.listener(move |me, _, _, cx| me.unfold(id, &key, i, cx)))
                .child(div().flex_1().min_w_0().flex().flex_col().child(body(f.title.clone(), T::t1()).font_weight(T::W_500)).when(!f.sub.is_empty(), |d| d.child(small(f.sub.clone(), T::t2()))))
                .child(icon(if f.open { "chevron-up" } else { "chevron-down" }, T::IC_ROW, T::t3()));
            let body = f.open.then(|| { let body = self.stack(&b.slots[k], wide, 12., "stretch", window, cx).pb(T::S_3); self.opening(b, f.i, body, wide, cx) });
            col = col.child(div().w_full().flex().flex_col().when(k > 0, |d| d.border_t_1().border_color(T::line())).child(head).children(body));
        }
        col.into_any_element()
    }

    #[allow(clippy::too_many_arguments)]
    fn card(&mut self, b: &BoxItem, head: Option<&Head>, own: bool, foot: bool, click: bool, p: &Value, wide: f32, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let compact = b.env.compact || s(p, "density") == Some("compact");
        let inner = (wide - 26.).max(1.);
        let hand = self.hand(b, cx);
        let mut card = div().id(SharedString::from(format!("c{}", b.key))).w_full().flex_1().flex().flex_col().gap(if compact { T::S_2 } else { T::S_3 }).p(T::S_3)
            .rounded(T::R_CARD).border_1().border_color(T::line()).bg(look::card_fill(self.place, b.env.card));
        if let Some(h) = head {
            let acts = self.ends(&b.slots[0], inner, window, cx);
            card = card.child(div().w_full().min_h(T::S_6).flex().items_center().gap(T::S_2)
                .children(h.icon.as_ref().map(|i| icon(i, T::IC, T::t3())))
                .child(body(h.title.clone(), T::t1()).font_weight(T::W_500).min_w_0().truncate())
                .children(h.meta.as_ref().map(|m| mono(m.clone(), T::t3()).flex_none()))
                .children(acts));
        } else if own {
            card = card.child(self.stack(&b.slots[0], inner, 0., "stretch", window, cx));
        }
        card = card.child(self.stack(&b.slots[1], inner, gap_of(p, inner, 12), "stretch", window, cx));
        if foot {
            let row = serde_json::json!({ "justify": "end" });
            card = card.child(self.row(&b.slots[2], &row, inner, window, cx));
        }
        if !click { return card.into_any_element(); }
        let card = hand.press_whole(card, None).hover(|s| s.bg(T::bg3()));
        match hand.failed() {
            Some(w) => div().w_full().flex().flex_col().gap(T::S_2).child(card).child(look::alert(Tone::Bad, w, None)).into_any_element(),
            None => card.into_any_element(),
        }
    }

    /// Its fields 12 apart, the button that sends them at the end (as wide as
    /// a narrow form), and what failed under it.
    #[allow(clippy::too_many_arguments)]
    fn form(&mut self, b: &BoxItem, label: &SharedString, mark: Option<&str>, p: &Value, wide: f32, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let (busy, failed) = { let a = self.acts.borrow(); (a.busy.contains(&b.key), a.said(&b.key)) };
        let key = b.key.clone();
        let go = button::face("go", label, mark.and_then(crundi_theme::Ico::from_name), w::Kind::Primary, w::Ctl::Normal, busy, false)
            .on_click(cx.listener(move |me, _, _, cx| me.submit(key.clone(), cx))).when(cls(wide) == WidthClass::Narrow, |g| g.w_full());
        div().id(SharedString::from(format!("f{}", b.key))).w_full().flex().flex_col().gap(T::S_3)
            .child(self.stack(&b.slots[0], wide, gap_of(p, wide, 12), "stretch", window, cx))
            .child(div().w_full().flex().justify_end().child(go))
            .children(failed.map(|w| look::alert(Tone::Bad, w, None)))
            .into_any_element()
    }

    #[allow(clippy::too_many_arguments)]
    fn rows(&mut self, b: &Rc<BoxItem>, rows: &[(Row, bool)], more: usize, empty: &SharedString, p: &Value, wide: f32, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        if rows.is_empty() { return look::none(empty.clone()).into_any_element(); }
        let act = p.get("action").is_some();
        let low = yes(p, "dense") || b.env.compact;
        let (mut all, mut held) = (vec![], vec![]);
        for (k, (r, _)) in rows.iter().enumerate() {
            let (s, h) = self.stood(&b.slots[k], wide, self.row_failed(&b.key, r), window, cx);
            if h { held.push(k); }
            all.push((r.key.clone(), s));
        }
        let it = b.clone();
        let list = self.only_seen(&b.key, wide, 0., all, held, move |me, k, window, cx| me.li(&it, k, act, low, wide, window, cx), cx);
        let col = div().id(SharedString::from(format!("l{}", b.key))).w_full().flex().flex_col().child(list);
        col.when(more > 0, |d| d.child(crate::list::more(more))).into_any_element()
    }
    fn row_failed(&self, key: &str, r: &Row) -> Option<SharedString> { self.acts.borrow().said(&format!("{key}/{}", r.key)) }
    /// One row of such a list, and under it what failed of its press.
    #[allow(clippy::too_many_arguments)]
    fn li(&mut self, b: &Rc<BoxItem>, k: usize, act: bool, low: bool, wide: f32, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let Face::Rows { rows, .. } = &b.face else { return div().into_any_element() };
        let (r, on) = &rows[k];
        let hand = self.hand(b, cx);
        let inner = self.pile(&b.slots[k], (wide - 16.).max(1.), 0., "stretch", window, cx);
        let row = div().id(("li", k)).relative().w_full().min_h(if low { T::H_SM } else { T::H_CTL }).py(T::S_1).px(T::S_2).flex().flex_col().justify_center().rounded(T::R_CTL)
            .when(k > 0, |d| d.child(div().absolute().top_0().left(T::S_2).right(T::S_2).h(px(1.)).bg(T::line())))
            .when(*on, |d| d.bg(T::bg3()))
            .when(act, |d| hand.press_whole(d, Some(r.clone())).hover(|s| s.bg(T::bg3())))
            .child(inner);
        let bad = self.row_failed(&b.key, r).map(|w| look::alert(Tone::Bad, w, None).my(T::S_2));
        div().w_full().flex().flex_col().child(row).children(bad).into_any_element()
    }
}


#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn a_row_wraps_and_shares() {
        use Want::*;
        assert_eq!(row_lines(&[(Is(100.), 0.), (Is(120.), 0.), (Is(90.), 0.)], 240., 8., true), vec![vec![100., 120.], vec![90.]]);
        assert_eq!(row_lines(&[(Is(100.), 0.), (Share(1.), 0.), (Share(2.), 0.)], 316., 8., true), vec![vec![100., 200. / 3., 400. / 3.]]);
        assert_eq!(row_lines(&[(Share(1.), 200.), (Share(1.), 0.)], 308., 8., true), vec![vec![200., 100.]]);
        assert_eq!(row_lines(&[(Is(500.), 0.)], 300., 8., true), vec![vec![300.]]);
        assert_eq!(row_lines(&[(Is(200.), 0.), (Is(200.), 0.)], 300., 8., false), vec![vec![200., 200.]]);
    }
}
