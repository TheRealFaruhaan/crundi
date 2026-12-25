//! What happened, newest first: who gave what to whom, a run's own events, a
//! failed turn. A press shows the run at that point. A long run has
//! thousands: past `PLAIN_MOST` they are a list that draws what is seen.
//!
//! One stop of the Tab key: the arrows walk the rows, Enter goes there,
//! Space opens a reason that is cut.

use super::{block, hint, rows::{Filter, HRow}, sizes as z, Hand};
use crate::factories::{panel::fit::{self, Fit, Fits}, run::{bar::to_page, say::hm}, store::{Part, Shared}};
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::collections::HashSet;

pub struct HandView {
    part: Entity<Part<Hand>>,
    shown: Shared<Hand>,
    /// Failed turns whose whole reason is open, by their row's key.
    whole: HashSet<String>,
    list: ListState,
    /// The row the arrows stand on.
    at: Option<usize>,
    near: ScrollAnchor,
    focus: FocusHandle,
    /// (A short list is as high as its rows; a clock beside it does not draw them again.)
    fit: Fit,
    _sub: Subscription,
}

impl Fits for HandView { fn fit(&mut self) -> &mut Fit { &mut self.fit } }

impl HandView {
    pub fn new(part: &Entity<Part<Hand>>, cx: &mut App) -> Entity<HandView> {
        let part = part.clone();
        cx.new(|cx| {
            let shown = part.read(cx).get();
            HandView { _sub: cx.observe(&part, |v: &mut HandView, _, cx| v.fresh(cx)), list: ListState::new(shown.rows.len(), ListAlignment::Top, z::OVERDRAW), part, shown, fit: Fit::default(), whole: HashSet::new(), at: None, near: ScrollAnchor::for_handle(ScrollHandle::new()), focus: cx.focus_handle().tab_index(0).tab_stop(true) }
        })
    }
    /// New rows come on top: the list keeps its place under them.
    fn fresh(&mut self, cx: &mut Context<Self>) {
        let now = self.part.read(cx).get();
        let (old, was) = (now.rows.len(), self.shown.clone());
        if was.filter != now.filter { self.at = None; self.list.reset(old); }
        else {
            let same = |a: &HRow, b: &HRow| a.key == b.key;
            let kept = was.rows.first().and_then(|f| now.rows.iter().position(|r| same(r, f)));
            match kept.filter(|k| was.rows.len() + k == now.rows.len()) {
                Some(k) => { self.list.splice(0..0, k); self.at = self.at.map(|a| a + k); }
                None => { self.at = None; self.list.reset(now.rows.len()); }
            }
        }
        self.shown = now;
        self.fit.changed();
        cx.notify();
    }
    pub fn toggle(&mut self, key: &str, cx: &mut Context<Self>) {
        if !self.whole.remove(key) { self.whole.insert(key.into()); }
        if let Some(i) = self.shown.rows.iter().position(|r| r.key == key) { self.list.splice(i..i + 1, 1); }
        self.fit.changed();
        cx.notify();
    }
    fn key(&mut self, e: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let n = self.shown.rows.len();
        if n == 0 || e.keystroke.modifiers.modified() { return; }
        let at = self.at;
        let to = match e.keystroke.key.as_str() {
            "down" => at.map_or(0, |a| (a + 1).min(n - 1)),
            "up" => at.map_or(0, |a| a.saturating_sub(1)),
            "pagedown" => at.map_or(0, |a| (a + 10).min(n - 1)),
            "pageup" => at.map_or(0, |a| a.saturating_sub(10)),
            "home" => 0,
            "end" => n - 1,
            "enter" => { if let Some(r) = at.and_then(|a| self.shown.rows.get(a)) { go(r.replay, window, cx); cx.stop_propagation(); } return; }
            "space" => { if let Some(r) = at.and_then(|a| self.shown.rows.get(a)).filter(|r| !r.whole.is_empty()) { let k = r.key.clone(); self.toggle(&k, cx); cx.stop_propagation(); } return; }
            _ => return,
        };
        self.at = Some(to);
        self.list.scroll_to_reveal_item(to);
        self.near.scroll_to(window, cx);
        cx.stop_propagation();
        cx.notify();
    }

    fn row(&self, i: usize, on: bool, cx: &mut Context<Self>) -> AnyElement {
        let Some(r) = self.shown.rows.get(i) else { return div().into_any_element() };
        let (open, n) = (self.whole.contains(&r.key), r.replay);
        let tone = |t: &str, or: Hsla| match t { "ok" => T::ok(), "warn" => T::warn(), "bad" => T::bad(), "accent" => T::accent(), _ => or };
        let words = r.words();
        // The names in full, " to " between them, the kind in its tone; a line with no names is plain.
        let mut marks: Vec<(std::ops::Range<usize>, HighlightStyle)> = vec![];
        if !r.who.is_empty() {
            let mut at = 0;
            for (j, who) in r.who.iter().enumerate() {
                if j > 0 { marks.push((at..at + 4, T::t3().into())); at += 4; }
                marks.push((at..at + who.len(), HighlightStyle { font_weight: Some(T::W_500), ..Default::default() }));
                at += who.len();
            }
            if at < words.len() { marks.push((at..words.len(), tone(r.tone, T::t2()).into())); }
        }
        let ico = Ico::from_name(r.icon()).unwrap_or(Ico::Circle);
        let sub = if open { r.whole.clone() } else { r.under() };
        let key = r.key.clone();
        let label = [r.at.map(hm).unwrap_or_default(), words.clone(), sub.clone()].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(", ");
        let el = div().id(("run-hand", i)).role(Role::Button).aria_label(label).w_full().min_w_0().flex().items_start().gap(T::S_2).py(T::S_2).px(T::S_1).rounded(T::R_ITEM).border_1().border_color(if on { T::accent() } else { transparent_black() })
            .when(n > 0, |d| d.cursor_pointer().hover(|d| d.bg(T::bg2())).on_click(cx.listener(move |_, _, window, cx| go(n, window, cx))))
            .child(div().flex_none().w(z::TIME_W).font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(1.6)).text_color(if i == 0 && self.shown.filter == Filter::All { T::t1() } else { T::t3() }).child(r.at.map(hm).unwrap_or_default()))
            .child(div().flex_none().w(z::ICON_W).pt(z::ICON_DOWN).text_color(tone(r.icon_tone(), T::t3())).child(w::ico(ico, T::IC_ROW)))
            .child(div().flex_1().min_w_0().flex().flex_col().line_height(relative(z::LINE_H))
                .child(div().w_full().text_size(T::TX).child(StyledText::new(words).with_highlights(marks)))
                .when(!sub.is_empty(), |d| d.child({
                    let s = div().id(("run-hand-sub", i)).w_full().text_size(T::TX_DESC).text_color(T::t2()).when(!open, |s| s.line_clamp(2).text_ellipsis()).child(sub);
                    if r.whole.is_empty() { s } else { s.cursor_pointer().hover(|s| s.text_color(T::t1())).on_click(cx.listener(move |v, _, _, cx| { v.toggle(&key, cx); cx.stop_propagation(); })) }
                })));
        // (What it does is said where it does something: an event older than the lines there are goes nowhere.)
        if n > 0 { w::tip(el, "Show the run at this point").into_any_element() } else { el.into_any_element() }
    }
}

fn go(n: usize, window: &mut Window, cx: &mut App) { to_page(move |p, cx| p.jump(n, cx))(window, cx) }

impl Render for HandView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("fx-run-handoffs");
        let d = self.shown.clone();
        let tabs = w::seg_tabs("run-hand-show", Filter::ALL.map(|f| w::SegTab { label: f.label().into(), ..Default::default() }).into(), Filter::ALL.iter().position(|f| *f == d.filter).unwrap_or(0), |i, window, cx| to_page(move |p, cx| p.filter(Filter::ALL[i], cx))(window, cx));
        let head = w::sect("run-handoffs", "Handoffs").n(d.total).right(tabs);
        let on = self.at.filter(|_| self.focus.contains_focused(window, cx));
        let area = |el: Div| el.track_focus(&self.focus);
        let long = d.rows.len() > z::PLAIN_MOST;
        let b = block(head).id("run-hands").role(Role::List).aria_label("Handoffs").on_key_down(cx.listener(|v, e, window, cx| v.key(e, window, cx)));
        if d.rows.is_empty() { return fit::frame(b.child(area(hint(if d.filter == Filter::All { "Nothing has happened yet" } else { "None of these yet" }))), cx).into_any_element(); }
        if long {
            let me = cx.entity();
            return b.h_full().child(area(div().flex_1().min_h_0().w_full()).child(list(self.list.clone(), move |i, window, cx| me.update(cx, |v, cx| { let on = v.at == Some(i) && v.focus.contains_focused(window, cx); v.row(i, on, cx) })).size_full())).into_any_element();
        }
        let rows: Vec<AnyElement> = (0..d.rows.len()).map(|i| { let on = on == Some(i); let row = self.row(i, on, cx); div().id(("run-hand-at", i)).w_full().anchor_scroll(on.then(|| self.near.clone())).child(row).into_any_element() }).collect();
        let b = b.child(area(div().w_full().flex().flex_col().children(rows)));
        fit::frame(b, cx).into_any_element()
    }
}
