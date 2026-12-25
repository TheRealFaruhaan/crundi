//! What a chart says of the place under the pointer: a card of its own that
//! goes with it and stays inside the plot. Nothing moves in or out.

use super::legend::swatch;
use super::plot::Hit;
use crate::draw::drawing;
use crate::look::{mono, small};
use crate::sizes::GAP_6;
use crundi_core::driver::rendered;
use crundi_theme::T;
use gpui::*;
use std::cell::Cell;
use std::rc::Rc;

/// `.wv-tip`: 120 to 240 wide.
const LEAST: Pixels = px(120.);
const MOST: Pixels = px(240.);

fn card(hit: &Hit) -> Div {
    div().min_w(LEAST).max_w(MOST).px(T::S_2).py(GAP_6).rounded(T::R_CTL).border_1().border_color(T::line_2()).bg(T::bg2()).flex().flex_col().font_family(T::SANS)
        .children(hit.title.as_ref().map(|t| small(t.clone(), T::t2()).mb(T::S_05)))
        .children(hit.rows.iter().map(|(c, name, value)| div().w_full().flex().items_center().gap(GAP_6).child(swatch(*c)).child(small(name.clone(), T::t2()).flex_1().min_w_0().truncate()).child(mono(value.clone(), T::t1()).flex_none())))
}

/// Where a card of `tip` stands for the pointer at `p` in a plot of `room`:
/// 12 beside it, over it, and inside.
pub fn place(p: (f32, f32), tip: (f32, f32), room: (f32, f32)) -> (f32, f32) {
    let x = if p.0 + 12. + tip.0 > room.0 { p.0 - 12. - tip.0 } else { p.0 + 12. };
    let y = if p.1 - tip.1 - 8. < 0. { p.1 + 12. } else { p.1 - tip.1 - 8. };
    (x.clamp(0., (room.0 - tip.0).max(0.)).round(), y.clamp(0., (room.1 - tip.1).max(0.)).round())
}

/// What is under the pointer over a chart, a view of its own: the crosshair
/// and the card. The chart below is not drawn again for it.
pub struct Tip {
    over: Option<(Hit, (f32, f32))>,
    /// Where the chart's part stands, and its drawing in it.
    part: Rc<Cell<Bounds<Pixels>>>,
    plot: Rc<Cell<Bounds<Pixels>>>,
}
impl Tip {
    pub fn new(part: Rc<Cell<Bounds<Pixels>>>, plot: Rc<Cell<Bounds<Pixels>>>) -> Tip { Tip { over: None, part, plot } }
    /// The point hit, by the pointer at `p`; the same one again draws nothing.
    pub fn set(&mut self, hit: Option<Hit>, p: (f32, f32), cx: &mut Context<Self>) {
        if self.over.as_ref().map(|o| &o.0) == hit.as_ref() { return; }
        self.over = hit.map(|h| (h, p));
        cx.notify();
    }
    #[cfg(test)]
    pub fn says(&self) -> Option<String> { self.over.as_ref().map(|(h, _)| h.rows.iter().map(|r| format!("{} {}", r.1, r.2)).collect::<Vec<_>>().join(", ")) }
}
impl Render for Tip {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        rendered("nw:tip");
        let (part, plot) = (self.part.get(), self.plot.get());
        div().size_full().children(self.over.as_ref().map(|(h, p)| {
            let (w, high) = (plot.size.width, plot.size.height);
            div().absolute().left(plot.left() - part.left()).top(plot.top() - part.top()).w(w).h(high)
                .child(drawing(Rc::new(h.marks.clone()), w.into(), high.into()).absolute().top_0().left_0()).child(tip(h, *p))
        }))
    }
}

/// Over the whole plot.
fn tip(hit: &Hit, p: (f32, f32)) -> impl IntoElement {
    let mut e = card(hit).into_any_element();
    canvas(move |b, window, cx| {
        let s = e.layout_as_root(size(AvailableSpace::MaxContent, AvailableSpace::MinContent), window, cx);
        let at = place(p, (s.width.into(), s.height.into()), (b.size.width.into(), b.size.height.into()));
        e.prepaint_at(point(b.left() + px(at.0), b.top() + px(at.1)), window, cx);
        e
    }, |_, mut e, window, cx| e.paint(window, cx)).absolute().inset_0()
}

#[cfg(test)]
mod tests {
    use super::place;

    #[test]
    fn it_stays_inside() {
        assert_eq!(place((20., 100.), (120., 40.), (300., 140.)), (32., 52.));
        assert_eq!(place((250., 20.), (120., 40.), (300., 140.)), (118., 32.));
        assert_eq!(place((50., 20.), (120., 200.), (100., 140.)), (0., 0.));
    }
}
