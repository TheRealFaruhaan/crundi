//! DS › Card with a head and rows (`.ds-card--list`): a card with no padding
//! of its own, its rows (`set_row`, `kv`, `card_row`) between hairlines; a
//! head of 40 (13/500, a mono count `t3`) over them, "Waiting for you 2".
//! `warn`: the edge `warn` at 35% and the head `warn`, the 6 dot `warn`
//! before its words (crundi-factory-bench.js `waitingCard`: `ds-dot--warn`).

use crate::part::{at, ico, one_line, pressed, Act, Feel, Show, Words};
use crate::sizes::*;
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};

pub fn list_card() -> ListCard { ListCard { head: None, warn: false, rows: vec![] } }

#[derive(IntoElement)]
pub struct ListCard { head: Option<(SharedString, SharedString)>, warn: bool, rows: Vec<Line> }

type Line = (Box<dyn FnOnce(Ends) -> AnyElement>, bool);

/// Where a row stands in its card: its fill and its ring follow the card's
/// corners there (GPUI clips to a box, not to a rounded one), and a `warn`
/// card's icons are `warn`.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Ends { pub top: bool, pub bottom: bool, pub warn: bool }

impl Ends {
    /// The card's radius inside its edge, at the corners it has.
    pub(crate) fn round(self, d: Stateful<Div>) -> Stateful<Div> { let r = T::R_CARD - px(1.); d.when(self.top, |d| d.rounded_t(r)).when(self.bottom, |d| d.rounded_b(r)) }
}

/// What a list card draws as a row.
pub trait CardLine { fn line(self, ends: Ends) -> AnyElement; }

impl ListCard {
    /// Its head's words and count ("" for none).
    pub fn head(mut self, words: impl Into<SharedString>, n: impl Into<SharedString>) -> Self { self.head = Some((words.into(), n.into())); self }
    /// It waits for the person.
    pub fn warn(mut self) -> Self { self.warn = true; self }
    /// A row of 48 at least, its hairline with it (`set_row`, `card_row`).
    pub fn row(mut self, e: impl CardLine + 'static) -> Self { self.rows.push((Box::new(move |at| e.line(at)), true)); self }
    /// Anything else between hairlines, as high as it is (`kv`).
    pub fn block(mut self, e: impl IntoElement) -> Self { let e = e.into_any_element(); self.rows.push((Box::new(move |_| e), false)); self }
}

impl RenderOnce for ListCard {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let ListCard { head, warn, rows } = self;
        let headed = head.is_some();
        let last = rows.len().saturating_sub(1);
        div().w_full().min_w_0().flex().flex_col().flex_none().rounded(T::R_CARD).border_1().border_color(if warn { at(T::warn(), 0.35) } else { T::line() }).bg(T::bg2()).overflow_hidden()
            .when_some(head, |d, (words, n)| d.child(div().flex().flex_none().items_center().gap(T::S_2).h(T::H_FIELD).px(T::S_3).text_size(T::TX).line_height(relative(T::LH))
                .font_weight(T::W_500).text_color(if warn { T::warn() } else { T::t1() })
                .when(warn, |d| d.child(crate::dot(T::warn()))).child(words)
                .when(!n.is_empty(), |d| d.child(div().font_family(T::MONO_DS).font_weight(T::W_400).text_size(T::TX_META).text_color(T::t3()).child(n)))))
            .children(rows.into_iter().enumerate().map(|(i, (r, row))| div().w_full().flex_none().flex().flex_col().when(row, |d| d.min_h(T::H_ROW))
                .when(i > 0 || headed, |d| d.border_t_1().border_color(T::line())).child(r(Ends { top: i == 0 && !headed, bottom: i == last, warn }))))
    }
}

/// A row of it: an icon in a column of 18, the title 13/500 over a 12 `t2`
/// line, an action at the right; 48 at least with the card's hairline, 6 by
/// 12. With `on` the row is a button.
pub fn card_row(key: impl Into<ElementId>, icon: Ico, title: impl Into<Words>) -> CardRow {
    CardRow { key: key.into(), icon, title: title.into(), sub: Words::default(), act: None, ends: Ends::default(), show: Show::Live, on: None }
}

#[derive(IntoElement)]
pub struct CardRow { key: ElementId, icon: Ico, title: Words, sub: Words, act: Option<AnyElement>, ends: Ends, show: Show, on: Option<Act> }

impl CardRow {
    pub fn sub(mut self, l: impl Into<Words>) -> Self { self.sub = l.into(); self }
    pub fn act(mut self, e: impl IntoElement) -> Self { self.act = Some(e.into_any_element()); self }
    pub fn show(mut self, s: Show) -> Self { self.show = s; self }
    pub fn on(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.on = Some(crate::part::act(f)); self }
}

impl CardLine for CardRow { fn line(mut self, ends: Ends) -> AnyElement { self.ends = ends; self.into_any_element() } }

impl RenderOnce for CardRow {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let CardRow { key, icon, title, sub, act, ends, show, on } = self;
        let live = on.is_some();
        let d = div().id(key).relative().w_full().flex().items_center().gap(T::S_2).flex_grow_1().flex_shrink_0().min_h(T::H_ROW - px(1.)).py(ROW_PY).px(T::S_3).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1());
        pressed(ends.round(d), Feel { hover: T::bg3(), press: T::bg3(), show, lit: None }, on).when(live, |d| d.aria_label(title.plain()))
            .child(crate::find::mark(title.plain()))
            .child(div().flex_none().w(CARD_ICON_COL).flex().items_center().justify_center().text_color(if ends.warn { T::warn() } else { T::t3() }).child(ico(icon, T::IC_TAB)))
            .child(div().flex_1().min_w_0().flex().flex_col().child(one_line(div(), T::TX).font_weight(T::W_500).child(title.el(None)))
                .when(!sub.is_empty(), |d| d.child(one_line(div(), T::TX_META).text_color(T::t2()).child(sub.el(None)))))
            .when_some(act, |d, a| d.child(div().flex_none().flex().items_center().gap(T::S_2).child(a)))
    }
}
