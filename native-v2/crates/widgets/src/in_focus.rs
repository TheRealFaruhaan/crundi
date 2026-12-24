//! One focus ring for the text boxes (DS › Text field: `ds.css`
//! `.ds-field:has(.ds-field__input:focus-visible)`: a 2 px `accent` outline
//! 2 px out, over the field's own `line_2` edge): `w::input`, `w::field` (and
//! the search, secret, code and jump fields made from them), the number box
//! the bar's search and the text area (`w::textarea`; `w::Textarea` names
//! the wrapped one, so its callers did not change).
//!
//! The kit's Input draws its own: the edge turns `ring` and a half-alpha band
//! of 3 lies round it, so a focused field showed two rings with a dark line
//! between. `in_focus` turns the kit's off for this one box (the theme's
//! `focus_ring` stays as it is for every other kit control) and lays our
//! `looks::ring_box` over it while its editor has the focus. A text box is
//! `:focus-visible` on the web for a pointer too, so the ring shows for both.
//!
//! The ring needs a box to stand in, so the field is wrapped: what places the
//! field among its neighbours (width, its limits, flex, margin, position)
//! moves to the wrapper, and the field fills it, as it filled its parent
//! before. Everything else (fill, edge, text, height) stays on the field.
//! Nothing is drawn or kept between frames: the ring is there in the frame in
//! which the field has the focus, and a focus change already redraws.
//!
//! A press anywhere in the box puts the caret in the text. The kit's frame
//! has a focus of its own, and its padding (the 4 to 12 px round the text,
//! and the room beside a prefix or a suffix that is not a tool) is outside
//! the text's own element: a press there gave the frame the focus, so the
//! box looked focused and typing went nowhere. The wrapper sees such a press
//! after the kit (the frame took the focus, not a tool in it) and passes it
//! on to the text at the nearest point the text shows, once, so the kit puts
//! the caret at the nearest line and column, as it does for any press.

use crate::looks::ring_box;
use crundi_theme::T;
use gpui::*;
use gpui_component::input::{Input, InputState, NumberInput, Textarea, TextareaState};
use std::cell::Cell;
use std::rc::Rc;

/// A text box with the design system's one focus ring (`in_focus`).
pub struct InFocus<E> {
    el: E,
    focus: Rc<dyn Fn(&App) -> FocusHandle>,
    text: Rc<dyn Fn(&App) -> Option<Bounds<Pixels>>>,
    /// No ring (no look of its own, or disabled).
    off: bool,
    /// Disabled: a press goes nowhere.
    dis: bool,
}

/// A text box's state: where its text was laid out last.
pub trait TextBox { fn text_at(&self) -> Option<Bounds<Pixels>>; }
impl TextBox for InputState { fn text_at(&self) -> Option<Bounds<Pixels>> { self.text_bounds() } }
impl TextBox for TextareaState { fn text_at(&self) -> Option<Bounds<Pixels>> { self.text_bounds() } }

/// `el` (its own focus ring already off) with ours while `state` has the focus.
pub fn in_focus<E, S: Focusable + TextBox + 'static>(el: E, state: &Entity<S>) -> InFocus<E> {
    let (s, t) = (state.clone(), state.clone());
    InFocus { el, focus: Rc::new(move |cx| s.read(cx).focus_handle(cx)), text: Rc::new(move |cx| t.read(cx).text_at()), off: false, dis: false }
}

thread_local! {
    /// A press passed on is under way: it is not passed on again.
    static PASSING: Cell<bool> = const { Cell::new(false) };
}

/// The nearest point to `p` that the text shows: inside both the text's
/// element (`text`, which a scrolled line overhangs) and the box (`frame`),
/// a pixel in from their edges.
pub fn nearest(p: Point<Pixels>, text: Bounds<Pixels>, frame: Bounds<Pixels>) -> Point<Pixels> {
    let one = px(1.);
    let (l, r) = (text.left().max(frame.left()) + one, text.right().min(frame.right()) - one);
    let (t, b) = (text.top().max(frame.top()) + one, text.bottom().min(frame.bottom()) - one);
    point(p.x.max(l).min(r.max(l)), p.y.max(t).min(b.max(t)))
}

impl<E: Styled> Styled for InFocus<E> {
    fn style(&mut self) -> &mut StyleRefinement { self.el.style() }
}

impl<E: gpui_component::Sizable> gpui_component::Sizable for InFocus<E> {
    fn with_size(mut self, size: impl Into<gpui_component::Size>) -> Self { self.el = self.el.with_size(size); self }
}

impl<E: IntoElement + Styled + 'static> IntoElement for InFocus<E> {
    type Element = ViewElement<Self>;
    #[track_caller]
    fn into_element(self) -> Self::Element { ViewElement::new(self) }
}

impl<E: IntoElement + Styled + 'static> RenderOnce for InFocus<E> {
    fn render(mut self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let on = !self.off && !self.dis && (self.focus)(cx).is_focused(window);
        let rem = window.rem_size();
        let mut outer = div().relative();
        let radius = place(self.el.style(), outer.style(), rem);
        // The box's bounds, this frame, for a press in its padding.
        let at = Rc::new(Cell::new(None::<Bounds<Pixels>>));
        let seen = at.clone();
        let (focus, text) = (self.focus.clone(), self.text.clone());
        outer
            .on_children_prepainted(move |b, _, _| seen.set(b.first().copied()))
            .when(!self.dis, |d| d.on_mouse_down(MouseButton::Left, move |e, window, cx| {
                let mine = focus(cx);
                if PASSING.get() || mine.is_focused(window) { return; }
                // The frame took it (a tool in the box takes its own focus).
                if !window.focused(cx).is_some_and(|f| f.contains(&mine, window)) { return; }
                let (Some(frame), Some(t)) = (at.get(), text(cx)) else { return };
                let ev = MouseDownEvent { position: nearest(e.position, t, frame), ..e.clone() };
                window.defer(cx, move |window, cx| {
                    PASSING.set(true);
                    window.dispatch_event(PlatformInput::MouseDown(ev), cx);
                    PASSING.set(false);
                });
            }))
            .child(self.el)
            // Its place among the controls, so the toast does not cover it.
            .child(crate::find::spot())
            .when(on, |d| d.child(ring_box(radius)))
    }
}

/// Move what places the box from the field (`f`) to its wrapper (`o`); the
/// field then fills the wrapper. The field's corner radius, for the ring.
fn place(f: &mut StyleRefinement, o: &mut StyleRefinement, rem: Pixels) -> Pixels {
    // The kit's box is 100% wide of its parent; the wrapper is now that
    // parent, so it takes the 100% (or the caller's width) itself.
    o.size.width = Some(f.size.width.take().unwrap_or_else(|| relative(1.).into()));
    f.size.width = Some(relative(1.).into());
    if let Some(Length::Definite(DefiniteLength::Fraction(_))) = f.size.height {
        o.size.height = f.size.height.take();
        f.size.height = Some(relative(1.).into());
    }
    o.min_size.width = f.min_size.width.take();
    o.max_size.width = f.max_size.width.take();
    o.margin = std::mem::take(&mut f.margin);
    o.flex_grow = f.flex_grow.take();
    o.flex_shrink = f.flex_shrink.take();
    o.flex_basis = f.flex_basis.take();
    o.align_self = f.align_self.take();
    o.position = f.position.take().or(Some(Position::Relative));
    o.inset = std::mem::take(&mut f.inset);
    f.corner_radii.top_left.map(|r| r.to_pixels(rem)).unwrap_or(T::R_CTL)
}

use gpui::prelude::FluentBuilder as _;

// ─── What callers say to the field, passed on ───

impl InFocus<Input> {
    pub fn prefix(mut self, e: impl IntoElement) -> Self { self.el = self.el.prefix(e); self }
    pub fn suffix(mut self, e: impl IntoElement) -> Self { self.el = self.el.suffix(e); self }
    pub fn disabled(mut self, on: bool) -> Self { self.dis = on; self.el = self.el.disabled(on); self }
    /// Without its look (no fill, edge or ring): a box inside a box of its own.
    pub fn appearance(mut self, on: bool) -> Self { self.off = !on; self.el = self.el.appearance(on); self }
    pub fn bordered(mut self, on: bool) -> Self { self.off = !on; self.el = self.el.bordered(on); self }
    pub fn cleanable(mut self, on: bool) -> Self { self.el = self.el.cleanable(on); self }
    pub fn mask_toggle(mut self) -> Self { self.el = self.el.mask_toggle(); self }
    pub fn readonly(mut self, on: bool) -> Self { self.el = self.el.readonly(on); self }
    pub fn tab_index(mut self, i: isize) -> Self { self.el = self.el.tab_index(i); self }
    pub fn aria_label(mut self, l: impl Into<SharedString>) -> Self { self.el = self.el.aria_label(l); self }
    pub fn accessibility_id(mut self, l: impl Into<SharedString>) -> Self { self.el = self.el.accessibility_id(l); self }
    pub fn id(mut self, id: impl Into<ElementId>) -> Self { self.el = self.el.id(id); self }
    /// The kit's own height (a box of many lines); `Styled::h` for one line.
    pub fn h(mut self, h: impl Into<DefiniteLength>) -> Self { self.el = self.el.h(h); self }
    pub fn on_paste(mut self, f: impl Fn(&ClipboardItem, &mut Window, &mut App) -> bool + 'static) -> Self { self.el = self.el.on_paste(f); self }
}

impl InFocus<NumberInput> {
    pub fn disabled(mut self, on: bool) -> Self { use gpui_component::Disableable as _; self.dis = on; self.el = self.el.disabled(on); self }
    pub fn prefix(mut self, e: impl IntoElement) -> Self { self.el = self.el.prefix(e); self }
    pub fn suffix(mut self, e: impl IntoElement) -> Self { self.el = self.el.suffix(e); self }
    pub fn placeholder(mut self, p: impl Into<SharedString>) -> Self { self.el = self.el.placeholder(p); self }
}

/// The text area draws its edge itself (`w::textarea` sets it), as the
/// kit's edge comes with the kit's ring.
impl InFocus<Textarea> {
    /// Without its look (no fill, edge or ring): a box inside a box of its own.
    pub fn appearance(mut self, on: bool) -> Self { if !on { self.off = true; self.el.style().border_widths = Default::default(); } self.el = self.el.appearance(on); self }
    pub fn bordered(mut self, on: bool) -> Self { if !on { self.off = true; self.el.style().border_widths = Default::default(); } self }
    pub fn disabled(mut self, on: bool) -> Self { self.dis = on; self.el = self.el.disabled(on); self }
    pub fn readonly(mut self, on: bool) -> Self { self.el = self.el.readonly(on); self }
    pub fn tab_index(mut self, i: isize) -> Self { self.el = self.el.tab_index(i); self }
    pub fn aria_label(mut self, l: impl Into<SharedString>) -> Self { self.el = self.el.aria_label(l); self }
    pub fn accessibility_id(mut self, l: impl Into<SharedString>) -> Self { self.el = self.el.accessibility_id(l); self }
    /// The kit's own height.
    pub fn h(mut self, h: impl Into<DefiniteLength>) -> Self { self.el = self.el.h(h); self }
    pub fn on_paste(mut self, f: impl Fn(&ClipboardItem, &mut Window, &mut App) -> bool + 'static) -> Self { self.el = self.el.on_paste(f); self }
}

#[cfg(test)]
mod tests {
    use super::place;
    use gpui::{div, px, relative, rgb, StyleRefinement, Styled as _};

    /// What places the field goes to its wrapper and the field fills it;
    /// its fill, edge and height stay on it.
    #[test]
    fn the_wrapper_takes_the_place_and_the_field_fills_it() {
        let mut o = StyleRefinement::default();
        let mut d = div().w(px(180.)).flex_1().min_w_0().mt(px(4.)).h(px(32.)).rounded(px(8.)).bg(rgb(0x1a1b1f));
        let mut f = d.style().clone();
        let r = place(&mut f, &mut o, px(16.));
        assert_eq!(r, px(8.));
        assert_eq!(o.size.width, Some(px(180.).into()));
        assert_eq!(f.size.width, Some(relative(1.).into()));
        assert_eq!(f.size.height, Some(px(32.).into()));
        assert_eq!(o.flex_grow, Some(1.));
        assert!(f.flex_grow.is_none() && f.min_size.width.is_none() && f.margin.top.is_none());
        assert_eq!(o.margin.top, Some(px(4.).into()));
        assert!(f.background.is_some() && o.background.is_none());
        // Nothing said: the wrapper is as wide as its parent, as the kit's box was.
        let (mut f, mut o) = (StyleRefinement::default(), StyleRefinement::default());
        place(&mut f, &mut o, px(16.));
        assert_eq!(o.size.width, Some(relative(1.).into()));
    }

    /// A press 2 px inside each edge of each kind of box puts the caret in
    /// its text, and what is typed goes in: at the start from the left edge,
    /// at the end from the right; nearest from the top and the bottom.
    #[gpui::test]
    fn a_press_anywhere_in_the_box_types(cx: &mut gpui::TestAppContext) {
        use gpui::{AppContext as _, Bounds, Context, Entity, IntoElement, Modifiers, ParentElement as _, Pixels, Render, Window, point, size};
        use gpui_component::input::{InputState, TextareaState};
        use std::{cell::RefCell, rc::Rc};
        struct Boxes { one: [Entity<InputState>; 3], area: Entity<TextareaState>, at: Rc<RefCell<Vec<Bounds<Pixels>>>> }
        impl Render for Boxes {
            fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
                let at = self.at.clone();
                let slot = |y: f32, e: gpui::AnyElement| div().absolute().left(px(40.)).top(px(y)).w(px(240.)).child(e);
                div().size_full().relative()
                    .on_children_prepainted(move |b, _, _| *at.borrow_mut() = b)
                    .child(slot(20., crate::input(&self.one[0]).into_any_element()))
                    .child(slot(80., crate::field(&self.one[1]).into_any_element()))
                    .child(slot(140., crate::search_field(&self.one[2]).into_any_element()))
                    .child(slot(200., crate::textarea(&self.area).h(px(120.)).into_any_element()))
            }
        }
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crate::init(cx); });
        let at = Rc::new(RefCell::new(Vec::new()));
        let a2 = at.clone();
        let (view, cx) = cx.add_window_view(move |window, cx| Boxes {
            one: [0, 1, 2].map(|_| cx.new(|cx| InputState::new(window, cx).default_value("ab"))),
            area: cx.new(|cx| TextareaState::new(window, cx).default_value("ab")),
            at: a2,
        });
        cx.simulate_resize(size(px(400.), px(400.)));
        cx.update(|window, _| window.activate_window());
        cx.run_until_parked();
        let value = |cx: &mut gpui::VisualTestContext, i: usize| cx.update(|_, cx| {
            let v = view.read(cx);
            if i < 3 { v.one[i].read(cx).value().to_string() } else { v.area.read(cx).value().to_string() }
        });
        for i in 0..4 {
            let b = at.borrow()[i];
            let (l, r, t, bt, mx, my) = (b.left() + px(2.), b.right() - px(2.), b.top() + px(2.), b.bottom() - px(2.), b.center().x, b.center().y);
            for (n, (p, edge)) in [(point(l, my), "left"), (point(r, my), "right"), (point(mx, t), "top"), (point(mx, bt), "bottom")].into_iter().enumerate() {
                cx.update(|window, cx| window.blur(cx));
                cx.run_until_parked();
                cx.simulate_click(p, Modifiers::default());
                cx.run_until_parked();
                cx.simulate_input("x");
                cx.run_until_parked();
                let v = value(cx, i);
                assert_eq!(v.matches('x').count(), n + 1, "box {i}, {edge} edge: {v:?}");
                if i < 3 && edge == "left" { assert!(v.starts_with('x'), "box {i}, left edge: {v:?}"); }
                if i < 3 && edge == "right" { assert!(v.ends_with('x'), "box {i}, right edge: {v:?}"); }
            }
        }
    }
}
