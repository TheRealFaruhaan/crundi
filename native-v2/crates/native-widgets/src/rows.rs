//! Rows of any height, only those that show built: each is measured once and
//! its height remembered until what is in it changes (docs/build/
//! redesign-8-3.md 9.5). And `Unfold`, what a section opens with.

use crate::list::between;
use crundi_theme::T;
use gpui::*;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use std::time::Instant;

/// The heights of rows by their keys, and what each was measured with (`S`).
pub type Heights<S> = Rc<RefCell<HashMap<SharedString, (S, f32)>>>;
type Make = Rc<dyn Fn(usize, &mut Window, &mut App) -> AnyElement>;

/// Rows one under the other. `held`: those built also where they are not
/// seen, with their neighbours: one has the keys, or is to be shown.
pub struct Rows<S> { wide: f32, gap: f32, rows: Vec<(SharedString, S)>, held: Vec<usize>, known: Heights<S>, make: Make, other: Rc<dyn Fn(&mut App)> }

/// `other`: a row turned out to have another height than the remembered one,
/// so what they stand in is to be laid out again.
#[allow(clippy::too_many_arguments)]
pub fn rows<S: PartialEq + Clone + 'static>(wide: f32, gap: f32, rows: Vec<(SharedString, S)>, held: Vec<usize>, known: Heights<S>, make: impl Fn(usize, &mut Window, &mut App) -> AnyElement + 'static, other: impl Fn(&mut App) + 'static) -> Rows<S> {
    Rows { wide, gap, rows, held, known, make: Rc::new(make), other: Rc::new(other) }
}

/// Only these rows' heights are remembered on.
pub fn keep<'a, S>(known: &Heights<S>, n: usize, keys: impl Iterator<Item = &'a str>) {
    if known.borrow().len() <= n { return; }
    let keys: HashSet<&str> = keys.collect();
    known.borrow_mut().retain(|k, _| keys.contains(k.as_ref()));
}

/// A row at its width, as high as it is.
fn lay(e: &mut AnyElement, wide: Pixels, window: &mut Window, cx: &mut App) -> f32 {
    let h = e.layout_as_root(size(AvailableSpace::Definite(wide), AvailableSpace::MinContent), window, cx).height;
    if h != h.ceil() { e.layout_as_root(size(AvailableSpace::Definite(wide), AvailableSpace::Definite(h.ceil())), window, cx); }
    f32::from(h.ceil())
}

impl<S: PartialEq + Clone + 'static> IntoElement for Rows<S> { type Element = Self; fn into_element(self) -> Self { self } }
impl<S: PartialEq + Clone + 'static> Element for Rows<S> {
    /// Where each row begins, and where the last one ends.
    type RequestLayoutState = Vec<f32>;
    type PrepaintState = Vec<AnyElement>;
    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, Vec<f32>) {
        let mut tops = vec![0.];
        for (i, (key, s)) in self.rows.iter().enumerate() {
            let had = self.known.borrow_mut().get_mut(key).filter(|k| k.0 == *s).map(|k| { k.0 = s.clone(); k.1 });
            let h = had.unwrap_or_else(|| {
                let h = lay(&mut (self.make)(i, window, cx), px(self.wide), window, cx);
                self.known.borrow_mut().insert(key.clone(), (s.clone(), h));
                h
            });
            tops.push(tops[i] + h + if i + 1 < self.rows.len() { self.gap } else { 0. });
        }
        let mut style = Style::default();
        style.size.width = px(self.wide).into();
        style.size.height = px(tops[tops.len() - 1]).into();
        style.flex_shrink = 0.;
        (window.request_layout(style, None, cx), tops)
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, bounds: Bounds<Pixels>, tops: &mut Vec<f32>, window: &mut Window, cx: &mut App) -> Vec<AnyElement> {
        let clip = window.content_mask().bounds;
        let edge = crate::list::EDGE;
        let seen = between(tops, f32::from(clip.top() - bounds.top()) - edge, f32::from(clip.bottom() - bounds.top()) + edge);
        let n = self.rows.len();
        let mut all: Vec<usize> = self.held.iter().flat_map(|i| i.saturating_sub(1)..(i + 2).min(n)).chain(seen).collect();
        all.sort_unstable();
        all.dedup();
        let mut wrong = false;
        let out = all.into_iter().map(|i| {
            let mut e = (self.make)(i, window, cx);
            let h = lay(&mut e, bounds.size.width, window, cx);
            // It is another height by now (a picture came).
            if let Some(k) = self.known.borrow_mut().get_mut(&self.rows[i].0) && k.1 != h { (k.1, wrong) = (h, true); }
            e.prepaint_at(point(bounds.left(), bounds.top() + px(tops[i])), window, cx);
            e
        }).collect();
        if wrong { let other = self.other.clone(); cx.defer(move |cx| other(cx)); }
        out
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, _: Bounds<Pixels>, _: &mut Vec<f32>, rows: &mut Vec<AnyElement>, window: &mut Window, cx: &mut App) {
        for r in rows { r.paint(window, cx); }
    }
}

// ─── What opens ───

/// How far something that opened then has come (0 to 1), by the one curve;
/// all the way where the system asks for no motion.
pub fn come(opened: Option<Instant>, cx: &App) -> f32 {
    let Some(at) = opened.filter(|_| !cx.reduce_motion()) else { return 1. };
    let t = cx.background_executor().now().saturating_duration_since(at).as_secs_f32() / T::FAST.as_secs_f32();
    if t >= 1. { 1. } else { T::ease(t) }
}

/// What is in it, as far as it has come: cut at its height so far. It asks
/// for the next frame until it is all there.
pub struct Unfold { pub inner: AnyElement, pub wide: f32, pub come: f32 }
impl IntoElement for Unfold { type Element = Self; fn into_element(self) -> Self { self } }
impl Element for Unfold {
    type RequestLayoutState = ();
    type PrepaintState = ();
    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, ()) {
        let h = self.inner.layout_as_root(size(AvailableSpace::Definite(px(self.wide)), AvailableSpace::MinContent), window, cx).height;
        let mut style = Style::default();
        style.size.width = px(self.wide).into();
        style.size.height = (h * self.come).round().into();
        style.flex_shrink = 0.;
        (window.request_layout(style, None, cx), ())
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, b: Bounds<Pixels>, _: &mut (), window: &mut Window, cx: &mut App) {
        window.with_content_mask(Some(ContentMask { bounds: b }), |window| self.inner.prepaint_at(b.origin, window, cx));
        window.request_animation_frame();
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, b: Bounds<Pixels>, _: &mut (), _: &mut (), window: &mut Window, cx: &mut App) {
        window.with_content_mask(Some(ContentMask { bounds: b }), |window| self.inner.paint(window, cx));
    }
}
