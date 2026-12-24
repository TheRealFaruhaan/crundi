//! DS › Crop view (ds.css `.ds-crop`; CrundiDS.crop): Icon… for a project.
//! A square stage 240 (radius 12, `bg0`, its focus ring after a key), the
//! picture under a square frame 16 in (a `line_2` edge) with `scrim` outside
//! it; under it the zoom (zoom-out 14, the range, zoom-in 14; `t3`) and the
//! hint "Drag to place, pinch or scroll to zoom" (12 `t3`, centred).
//!
//! The sums are `crundi_core::crop::Crop`'s, kept by the caller: it lays the
//! crop out once with `crop_frame()`, and the view hands it each drag, wheel,
//! key and zoom through `CropView`'s callbacks and draws `Crop::place()`.
//! Each move is drawn in its own handler; nothing runs between moves.

use crundi_core::crop::{Frame, Key, Place, LABEL, ZOOM_MAX, ZOOM_MIN};
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};
use std::{cell::Cell, rc::Rc};

/// The hint under the range.
pub const HINT: &str = "Drag to place, pinch or scroll to zoom";

/// The frame's square inside its edge, in the stage's coordinates (the web
/// measures the same: 16 in, then its 1 px edge).
pub fn crop_frame() -> Frame {
    let at = f64::from(f32::from(T::CROP_FRAME_IN)) + 1.0;
    let side = f64::from(f32::from(T::CROP_STAGE)) - at * 2.0;
    Frame::of(at, at, side, side)
}

type Move = Rc<dyn Fn(f64, f64, &mut Window, &mut App)>;

/// The view. `place` is the crop's `place()`, `zoom` its `range_value()`.
pub fn crop_view(id: impl Into<ElementId>, image: ImageSource, place: Place, zoom: f64) -> CropView {
    CropView { id: id.into(), image, place, zoom, disabled: false, hint_move: false, focus: None, zoom_focus: None, zoom_ring: false, on_drag: None, on_wheel: None, on_key: None, on_zoom: None }
}

#[derive(IntoElement)]
pub struct CropView {
    id: ElementId,
    image: ImageSource,
    place: Place,
    zoom: f64,
    disabled: bool,
    hint_move: bool,
    focus: Option<FocusHandle>,
    zoom_focus: Option<FocusHandle>,
    zoom_ring: bool,
    on_drag: Option<Move>,
    on_wheel: Option<Rc<dyn Fn(f64, f64, f64, &mut Window, &mut App)>>,
    on_key: Option<Rc<dyn Fn(Key, bool, &mut Window, &mut App)>>,
    on_zoom: Option<Rc<dyn Fn(f64, &mut Window, &mut App)>>,
}

impl CropView {
    /// While saving: the stage takes nothing and the range is at 40%.
    pub fn disabled(mut self, on: bool) -> Self { self.disabled = on; self }
    /// The hint led by the move icon (13, `t3`, 6 before the words: Icon…'s .shl-icon__hint).
    pub fn hint_move(mut self, on: bool) -> Self { self.hint_move = on; self }
    /// The stage's focus (arrows move, + and - zoom); its ring after a key.
    pub fn focus(mut self, f: FocusHandle) -> Self { self.focus = Some(f); self }
    /// The range's focus (its arrow, Page and Home and End keys); its ring
    /// after a key.
    pub fn zoom_focus(mut self, f: FocusHandle) -> Self { self.zoom_focus = Some(f); self }
    /// The range's ring drawn still (a picture of its focus: the gallery).
    pub fn zoom_ring(mut self, on: bool) -> Self { self.zoom_ring = on; self }
    /// A drag by (dx, dy) in the stage's points: `Crop::drag`.
    pub fn on_drag(mut self, f: impl Fn(f64, f64, &mut Window, &mut App) + 'static) -> Self { self.on_drag = Some(Rc::new(f)); self }
    /// A wheel's delta and where in the stage: `Crop::wheel`.
    pub fn on_wheel(mut self, f: impl Fn(f64, f64, f64, &mut Window, &mut App) + 'static) -> Self { self.on_wheel = Some(Rc::new(f)); self }
    /// A key and Shift: `Crop::key`.
    pub fn on_key(mut self, f: impl Fn(Key, bool, &mut Window, &mut App) + 'static) -> Self { self.on_key = Some(Rc::new(f)); self }
    /// The range moved: `Crop::zoom`.
    pub fn on_zoom(mut self, f: impl Fn(f64, &mut Window, &mut App) + 'static) -> Self { self.on_zoom = Some(Rc::new(f)); self }
}

fn sub(id: &ElementId, part: &'static str) -> ElementId { ElementId::Name(format!("{id}-{part}").into()) }

impl RenderOnce for CropView {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let id = self.id.clone();
        let stage_side = T::CROP_STAGE;
        let inset = T::CROP_FRAME_IN;
        // Where the stage is, measured as it is laid out, for the wheel's point.
        let at: Rc<Cell<Point<Pixels>>> = Rc::new(Cell::new(Point::default()));
        let last = window.use_keyed_state(sub(&id, "drag"), cx, |_, _| None::<Point<Pixels>>);
        let p = self.place;
        let scrim = T::scrim();
        let ring = self.focus.as_ref().is_some_and(|f| crate::looks::key_focused(f, window));
        let off = self.disabled;
        let stage = div().id(sub(&id, "stage")).relative().flex_none().size(stage_side).rounded(T::R_CARD).bg(T::bg0())
            .when(!off, |d| d.cursor(CursorStyle::OpenHand))
            .child(div().absolute().inset_0().rounded(T::R_CARD).overflow_hidden()
                .child(img(self.image).absolute().left(px(p.x as f32)).top(px(p.y as f32)).w(px(p.w as f32)).h(px(p.h as f32)))
                // The scrim outside the frame, in four bands (the top and bottom
                // ones take the stage's round corners: a mask clips square), and
                // the frame's edge.
                .child(div().absolute().top_0().left_0().right_0().h(inset).rounded_t(T::R_CARD).bg(scrim))
                .child(div().absolute().bottom_0().left_0().right_0().h(inset).rounded_b(T::R_CARD).bg(scrim))
                .child(div().absolute().top(inset).bottom(inset).left_0().w(inset).bg(scrim))
                .child(div().absolute().top(inset).bottom(inset).right_0().w(inset).bg(scrim))
                .child(div().absolute().top(inset).bottom(inset).left(inset).right(inset).border_1().border_color(T::line_2())))
            .child({ let at = at.clone(); canvas(move |b, _, _| at.set(b.origin), |_, _, _, _| {}).absolute().inset_0() })
            .child(crate::find::label_mark(LABEL))
            .when(ring, |d| d.child(crate::looks::ring_box(T::R_CARD)))
            .when_some(self.focus.clone().filter(|_| !off), |d, f| d.track_focus(&f))
            .when(!off, |d| {
                let (l1, l2, l3) = (last.clone(), last.clone(), last.clone());
                let (drag, wheel, key) = (self.on_drag.clone(), self.on_wheel.clone(), self.on_key.clone());
                let focus = self.focus.clone();
                d.on_mouse_down(MouseButton::Left, move |e, w, cx| {
                    l1.update(cx, |l, _| *l = Some(e.position));
                    if let Some(f) = &focus { w.focus(f, cx); }
                })
                .on_mouse_move(move |e: &MouseMoveEvent, w, cx| {
                    let Some(from) = *l2.read(cx) else { return };
                    if e.pressed_button != Some(MouseButton::Left) { l2.update(cx, |l, _| *l = None); return; }
                    l2.update(cx, |l, _| *l = Some(e.position));
                    if let Some(f) = &drag { f(f64::from(f32::from(e.position.x - from.x)), f64::from(f32::from(e.position.y - from.y)), w, cx); }
                })
                .on_mouse_up(MouseButton::Left, move |_, _, cx| l3.update(cx, |l, _| *l = None))
                .on_scroll(move |e: &ScrollEvent, w, cx| {
                    let Some(f) = &wheel else { return };
                    let dy = f32::from(e.delta.pixel_delta(px(16.)).y);
                    let o = at.get();
                    // The web's deltaY is down-positive; GPUI's scroll is up-positive.
                    f(-f64::from(dy), f64::from(f32::from(e.position.x - o.x)), f64::from(f32::from(e.position.y - o.y)), w, cx);
                    cx.stop_propagation();
                })
                .on_key_down(move |e: &KeyDownEvent, w, cx| {
                    let Some(f) = &key else { return };
                    let k = match e.keystroke.key.as_str() {
                        "left" => Key::Left, "right" => Key::Right, "up" => Key::Up, "down" => Key::Down,
                        "+" | "=" => Key::Plus, "-" | "_" => Key::Minus,
                        _ => return,
                    };
                    f(k, e.keystroke.modifiers.shift, w, cx);
                    cx.stop_propagation();
                })
            });
        let zoom = self.on_zoom.clone();
        let range = crate::slider::range(sub(&id, "zoom"), ZOOM_MIN as f32, ZOOM_MAX as f32, 0.01, self.zoom as f32, false, off, self.zoom_focus.as_ref().map(|f| (f, &*window)),
            move |v, w, cx| if let Some(f) = &zoom { f(f64::from(v), w, cx) })
            .when(self.zoom_ring, |d| d.child(crate::looks::ring_box(px(0.))));
        let ic = |i: Ico| div().flex().flex_none().child(crate::ico(i, T::IC));
        div().flex().flex_col().items_center().gap(T::S_3)
            .child(stage)
            .child(div().flex().items_center().gap(T::S_2).w(stage_side).text_color(T::t3())
                .child(ic(Ico::ZoomOut)).child(range).child(ic(Ico::ZoomIn)))
            .child(div().flex().items_center().justify_center().gap(T::CROP_HINT_GAP).text_size(T::TX_META).text_color(T::t3()).text_center()
                .when(self.hint_move, |d| d.child(div().flex().flex_none().child(crate::ico(Ico::Move, T::CROP_HINT_IC))))
                .child(HINT))
    }
}
