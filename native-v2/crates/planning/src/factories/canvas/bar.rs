//! What stands over the canvas and does not move with it (canvas.jsx, Viewer.jsx OutCard): the legend at the bottom
//! left, the zoom at the bottom right, and in a run Out now and Returns to read above it. One view: it draws again when
//! the zoom's figure, the run's rows or what is folded changed, never for a pan.

use super::marks::Clock;
use super::say::{Back, Live, Out};
use super::sizes as z;
use super::view::CanvasView;
use super::Mode;
use crate::util::prefs;
use crundi_core::driver::rendered;
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::button::Button;
use std::collections::HashMap;

/// What it shows, compared before it is drawn again.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Shown {
    /// The zoom in percent.
    pub percent: i32,
    pub wide: bool,
    pub follow: bool,
    pub out: Vec<Out>,
    pub returns: Vec<Back>,
    pub still: bool,
}

/// The web's names: whether the legend is folded on this PC.
const LEGEND: &str = "crundi.factoryFlow.legend";

pub struct Bar {
    mode: Mode,
    view: WeakEntity<CanvasView>,
    shown: Shown,
    /// As the person left them; None: as the width has it.
    legend: Option<bool>,
    out: Option<bool>,
    clocks: HashMap<usize, Entity<Clock>>,
}

impl Bar {
    pub fn new(mode: Mode, view: WeakEntity<CanvasView>) -> Self { Bar { mode, view, shown: Shown { percent: 100, ..Default::default() }, legend: None, out: None, clocks: HashMap::new() } }

    pub fn show(&mut self, s: Shown, cx: &mut Context<Self>) {
        if self.shown == s { return; }
        // (The width folds the card again, as the web's.)
        if self.shown.wide != s.wide { self.out = None; }
        self.shown = s;
        cx.notify();
    }
    pub fn set_mode(&mut self, mode: Mode, cx: &mut Context<Self>) { self.mode = mode; cx.notify(); }
    pub fn rows(live: &Live) -> (Vec<Out>, Vec<Back>, bool) { (live.out.clone(), live.returns.clone(), live.still) }
    /// Whether its card takes the canvas's bottom right (a fit keeps clear of it).
    pub fn has_out(&self) -> bool { !self.shown.out.is_empty() }

    fn legend_open(&self) -> bool { self.legend.unwrap_or_else(|| self.shown.wide && prefs::get(LEGEND) != "closed") }
    pub fn fold_legend(&mut self, open: bool, cx: &mut Context<Self>) {
        self.legend = Some(open);
        if self.shown.wide { prefs::set(LEGEND, if open { "open" } else { "closed" }); }
        cx.notify();
    }

    fn legend(&self, cx: &mut Context<Self>) -> AnyElement {
        let card = || div().absolute().left(z::OVER_IN).bottom(z::OVER_IN).bg(T::bg1()).border_1().border_color(T::line()).occlude();
        if !self.legend_open() {
            return card().rounded(T::R_CTL).child(icon(Button::new("canvas-legend-open"), Ico::HelpCircle, "What the lines mean", px(30.), px(16.), false).on_click(cx.listener(|b, _, _, cx| b.fold_legend(true, cx)))).into_any_element();
        }
        let row = |mark: AnyElement, words: &'static str| div().flex().items_center().gap(T::S_2).child(mark).child(words);
        let line = |c: Hsla| div().flex_none().w(z::LEGEND_LINE).h(px(1.5)).bg(c).into_any_element();
        card().rounded(T::R_CARD).py(T::S_3).px(T::S_4).flex().flex_col().gap(T::S_2).text_size(T::TX_META).text_color(T::t2())
            .child(row(line(T::line_2()), "Sends work")).child(row(line(T::accent()), "Returns to its manager")).child(row(line(T::ok()), "Finish, to the parent"))
            .child(row(div().flex_none().w(z::LEGEND_LINE).h(z::LEGEND_FRAME_H).rounded(T::R_KEY).border(px(1.5)).border_dashed().border_color(T::accent().opacity(0.5)).bg(T::accent().opacity(0.05)).into_any_element(), "Department"))
            .child(row(w::tag("max 3", "").into_any_element(), "Round limit"))
            .child(div().absolute().top(px(6.)).right(px(6.)).child(icon(Button::new("canvas-legend-close"), Ico::X, "Close the legend", T::H_PILL, T::IC, false).on_click(cx.listener(|b, _, _, cx| b.fold_legend(false, cx)))))
            .into_any_element()
    }

    fn zoom(&self) -> AnyElement {
        let to = |f: fn(&mut CanvasView, &mut Window, &mut Context<CanvasView>)| { let v = self.view.clone(); move |_: &ClickEvent, window: &mut Window, cx: &mut App| { let _ = v.update(cx, |v, cx| f(v, window, cx)); } };
        let b = |id: &'static str, i: Ico, tip: &'static str, on: bool| icon(Button::new(id), i, tip, T::H_PILL, T::IC, on);
        div().absolute().right(z::OVER_IN).bottom(z::OVER_IN).flex().items_center().gap(T::S_05).p(T::S_05).rounded(T::R_CTL).bg(T::bg1()).border_1().border_color(T::line()).occlude()
            .when(self.mode.runs(), |d| d
                .child(b("canvas-now", Ico::Pin, "Go to the current step", false).on_click(to(|v, _, cx| v.go_current(cx))))
                .child(b("canvas-follow", Ico::Eye, "Follow the work", self.shown.follow).on_click(to(|v, _, cx| { let on = !v.follows(); v.set_follow(on, cx); })))
                .child(div().w(px(1.)).h(T::S_4).mx(T::S_05).bg(T::line())))
            .child(b("canvas-zoom-out", Ico::ZoomOut, "Zoom out", false).on_click(to(|v, _, cx| v.zoom_by(1.0 / z::ZOOM_BY, cx))))
            .child(div().min_w(z::ZOOM_NUM_W).text_center().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t1()).child(format!("{}%", self.shown.percent)))
            .child(b("canvas-zoom-in", Ico::ZoomIn, "Zoom in", false).on_click(to(|v, _, cx| v.zoom_by(z::ZOOM_BY, cx))))
            .child(b("canvas-fit", Ico::Fit, "Fit", false).on_click(to(|v, _, cx| v.fit(true, cx))))
            .into_any_element()
    }

    fn out_card(&mut self, cx: &mut Context<Self>) -> Option<AnyElement> {
        let (out, returns) = (self.shown.out.clone(), self.shown.returns.clone());
        if out.is_empty() && returns.is_empty() { return None; }
        let open = self.out.unwrap_or(self.shown.wide);
        let n = |n: usize| div().font_family(T::MONO_DS).text_color(T::t3()).child(n.to_string());
        let head = div().id("canvas-out-head").flex().items_center().gap(px(6.)).h(T::H_PILL).cursor_pointer().on_click(cx.listener(move |b, _, _, cx| { b.out = Some(!open); cx.notify(); }))
            .child("Out now").child(n(out.len()))
            .when(!open && !returns.is_empty(), |d| d.child(div().w(px(1.)).h(T::S_3).mx(T::S_1).bg(T::line())).child("Returns to read").child(n(returns.len())))
            .child(div().ml_auto().flex().text_size(T::IC_CHEV).text_color(T::t3()).child(if open { Ico::ChevronDown } else { Ico::ChevronUp }));
        let card = div().id("canvas-out").absolute().right(z::OVER_IN).bottom(z::OUT_BOTTOM).bg(T::bg1()).border_1().border_color(T::line_2()).rounded(T::R_CARD).text_size(T::TX_META).text_color(T::t2()).occlude();
        if !open { return Some(card.py(T::S_1).px(T::S_2).child(head).into_any_element()); }
        let go = |id: String| { let v = self.view.clone(); move |_: &ClickEvent, _: &mut Window, cx: &mut App| { let _ = v.update(cx, |v, cx| v.show_step(&id, cx)); } };
        let row = |id: ElementId, dot: AnyElement| div().id(id).flex().items_center().gap(T::S_2).min_h(z::OUT_ROW).cursor_pointer().hover(|d| d.text_color(T::t1())).child(dot);
        let bold = |t: &str| div().flex_none().text_color(T::t1()).font_weight(T::W_500).child(t.to_string());
        self.clocks.retain(|i, _| out.get(*i).is_some_and(|o| o.since.is_some()));
        let mut rows: Vec<AnyElement> = vec![];
        for (i, o) in out.iter().enumerate() {
            let clock = o.since.map(|s| {
                let c = self.clocks.entry(i).or_insert_with(|| cx.new(|_| Clock::new(s, f32::from(T::TX_META), T::t3()))).clone();
                c.update(cx, |c, cx| c.set(s, f32::from(T::TX_META), cx));
                c.cached(StyleRefinement::default().w(px(56.)).h(T::S_4).flex_none())
            });
            let place = if o.place.is_empty() { String::new() } else { format!(", {}", o.place) };
            rows.push(row(("canvas-out-row", i).into(), w::status_dot(if o.warn { "warn" } else if self.shown.still { "parked" } else { "ok" }, false))
                .child(div().flex_1().min_w_0().flex().overflow_hidden().whitespace_nowrap().child(bold(&o.name)).child(div().flex_none().child(format!("{place}{}", if o.at.is_empty() { "" } else { ":\u{a0}" })))
                    .child(div().min_w_0().text_ellipsis().overflow_hidden().when(o.warn, |d| d.text_color(T::warn())).child(o.at.clone())))
                .children(clock).on_click(go(o.node_id.clone())).into_any_element());
        }
        if !returns.is_empty() {
            rows.push(div().flex().items_center().gap(px(6.)).h(px(31.)).mt(px(6.)).pt(px(6.)).border_t_1().border_color(T::line()).child("Returns to read").child(n(returns.len())).into_any_element());
            for (i, r) in returns.iter().enumerate() {
                rows.push(row(("canvas-return-row", i).into(), div().flex_none().size(T::DOT_DS).rounded_full().bg(T::accent()).into_any_element())
                    .child(div().flex_1().min_w_0().flex().overflow_hidden().whitespace_nowrap().child(bold(&r.name)).child(div().min_w_0().text_ellipsis().overflow_hidden().child(format!("\u{a0}{}", r.words))))
                    .child(div().flex_none().font_family(T::MONO_DS).text_color(T::t3()).child(r.at.clone())).on_click(go(r.node_id.clone())).into_any_element());
            }
        }
        // (At most 420 and never past the canvas's left edge.)
        Some(card.when(self.shown.wide, |d| d.w(z::OUT_W)).when(!self.shown.wide, |d| d.left(z::OVER_IN).max_w(z::OUT_W)).max_h(relative(0.45)).overflow_y_scroll().pt(T::S_2).pb(px(10.)).px(T::S_4).child(head).children(rows).into_any_element())
    }
}

/// An icon button of the canvas (.ff-ib: 24, radius 6, a 14 icon), on while pressed.
fn icon(b: Button, i: Ico, tip: &'static str, side: Pixels, size: Pixels, on: bool) -> Button {
    w::look(b, if on { w::Kind::Open } else { w::Kind::Icon }).w(side).h(side).p_0().rounded(T::R_ITEM)
        .child(div().flex().text_size(size).child(i)).child(w::find::label_mark(SharedString::from(tip))).tooltip(tip)
}

impl Render for Bar {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("canvas-bar");
        let out = if self.mode.runs() { self.out_card(cx) } else { None };
        div().relative().size_full().child(self.legend(cx)).children(out).child(self.zoom())
    }
}
