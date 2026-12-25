//! Rows of one height in a page that scrolls: the page knows how high they
//! all are, and only those in view are made. (`uniform_list` scrolls by
//! itself, and a page has one scroll.)

use gpui::*;
use std::{ops::Range, rc::Rc};

/// Made over and under what is in view, so Tab has a next row to go to.
const MORE: usize = 3;

type Each = Rc<dyn Fn(usize, &mut Window, &mut App) -> AnyElement>;

pub struct InView { id: ElementId, n: usize, h: Pixels, each: Each }

pub fn in_view(id: impl Into<ElementId>, n: usize, h: Pixels, each: impl Fn(usize, &mut Window, &mut App) -> AnyElement + 'static) -> InView { InView { id: id.into(), n, h, each: Rc::new(each) } }

/// Which of `n` rows of `h`, the first at `top`, stand between `from` and `to`.
fn seen(n: usize, h: f32, top: f32, from: f32, to: f32) -> Range<usize> {
    if to <= from || top + n as f32 * h <= from || top >= to { return 0..0; }
    let (a, b) = (((from - top) / h).floor().max(0.) as usize, ((to - top) / h).ceil().max(0.) as usize);
    a.saturating_sub(MORE)..(b + MORE).min(n)
}

impl IntoElement for InView { type Element = Self; fn into_element(self) -> Self { self } }

impl Element for InView {
    type RequestLayoutState = ();
    type PrepaintState = Vec<AnyElement>;
    fn id(&self) -> Option<ElementId> { Some(self.id.clone()) }
    fn source_location(&self) -> Option<&'static core::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, ()) {
        let style = Style { size: size(relative(1.).into(), (self.h * self.n as f32).into()), flex_shrink: 0., ..Default::default() };
        (window.request_layout(style, [], cx), ())
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, b: Bounds<Pixels>, _: &mut (), window: &mut Window, cx: &mut App) -> Vec<AnyElement> {
        let mask = window.content_mask().bounds;
        seen(self.n, self.h.into(), b.top().into(), mask.top().into(), mask.bottom().into()).map(|i| {
            let mut e = (self.each)(i, window, cx);
            e.layout_as_root(size(b.size.width, self.h).into(), window, cx);
            e.prepaint_at(point(b.left(), b.top() + self.h * i as f32), window, cx);
            e
        }).collect()
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, _: Bounds<Pixels>, _: &mut (), rows: &mut Vec<AnyElement>, window: &mut Window, cx: &mut App) {
        for r in rows { r.paint(window, cx); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn only_the_rows_in_view() {
        assert_eq!(seen(100, 44., 0., 0., 440.), 0..13);
        assert_eq!(seen(100, 44., -440., 0., 440.), 7..23);
        assert_eq!(seen(5, 44., 0., 0., 440.), 0..5);
        assert_eq!((seen(5, 44., 500., 0., 440.), seen(5, 44., -300., 0., 440.), seen(0, 44., 0., 0., 440.)), (0..0, 0..0, 0..0));
    }
}
