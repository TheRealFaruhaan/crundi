//! The bar over something that scrolls (`w::scrollbar`, the thin thumb of the
//! web's own scrollers): `bar_over(id, &handle)`, a child of the same relative
//! box, after what scrolls, so that it knows this frame's length and place.
//! Only a list longer than its room has one.

use gpui::*;

/// `scroll`: the handle of what it stands over (a `uniform_list`'s is its
/// `base_handle`: `bar_over_list`).
pub fn bar_over(id: impl Into<SharedString>, scroll: &ScrollHandle) -> BarOver { BarOver { id: id.into(), scroll: scroll.clone() } }
pub fn bar_over_list(id: impl Into<SharedString>, scroll: &UniformListScrollHandle) -> BarOver { bar_over(id, &scroll.0.borrow().base_handle) }

pub struct BarOver { id: SharedString, scroll: ScrollHandle }

impl IntoElement for BarOver { type Element = Self; fn into_element(self) -> Self { self } }

impl Element for BarOver {
    type RequestLayoutState = ();
    type PrepaintState = Option<AnyElement>;
    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, ()) {
        (window.request_layout(Style { position: Position::Absolute, ..Default::default() }, [], cx), ())
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, _: Bounds<Pixels>, _: &mut (), window: &mut Window, cx: &mut App) -> Option<AnyElement> {
        let (b, h, view) = (self.scroll.bounds(), self.scroll.clone(), window.current_view());
        let (len, at) = (b.size.height, -self.scroll.offset().y);
        let bar = crate::scrollbar(self.id.clone(), true, len.into(), (len + self.scroll.max_offset().y).into(), at.into(), px(0.), window, cx, move |to, _, cx| {
            let to = px(to).clamp(px(0.), h.max_offset().y);
            if -h.offset().y != to { h.set_offset(point(h.offset().x, -to)); cx.notify(view); }
        })?;
        let mut e = div().relative().w(b.size.width).h(len).child(bar).into_any_element();
        e.layout_as_root(b.size.map(AvailableSpace::Definite), window, cx);
        e.prepaint_at(b.origin, window, cx);
        Some(e)
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, _: Bounds<Pixels>, _: &mut (), bar: &mut Option<AnyElement>, window: &mut Window, cx: &mut App) {
        if let Some(b) = bar { b.paint(window, cx); }
    }
}

/// Move `scroll` so that what stands from `top` to `bottom` of the window is
/// in its box, by as little as it takes. True when it moved.
pub(crate) fn into_view(scroll: &ScrollHandle, top: Pixels, bottom: Pixels) -> bool {
    let (b, o) = (scroll.bounds(), scroll.offset());
    if b.size.height <= px(0.) { return false; }
    let by = if top < b.top() { b.top() - top } else if bottom > b.bottom() { (b.bottom() - bottom).max(b.top() - top) } else { return false };
    let to = (o.y + by).clamp(-scroll.max_offset().y, px(0.));
    if to == o.y { return false; }
    scroll.set_offset(point(o.x, to));
    true
}
