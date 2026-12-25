//! `CrundiDS.zoom`: a picture fitted in its box, never larger than its own
//! size, and zoomed about the pointer: the wheel (with Ctrl or a pinch,
//! faster), + and -, a double click; dragged or moved by the arrows while it
//! is zoomed; 0 fits it. The bar's three buttons sit at the right foot. It
//! draws on events only; a picture of many frames (a GIF, a moving WebP)
//! shows its next one while it is on the screen.

use crate::{looks::Kind, part::ring_in, sizes::*};
use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use std::{cell::Cell, rc::Rc, sync::Arc, time::Duration};

/// Where the picture stands: `k` times its fitted size, its middle `x`, `y`
/// from the box's. Sizes are the box's and the picture's own.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Zoom { pub k: f32, pub x: f32, pub y: f32 }

impl Default for Zoom { fn default() -> Self { Zoom { k: 1., x: 0., y: 0. } } }

/// The fitted size of a picture `own` in a box: kept whole, never enlarged.
pub fn fitted(own: (f32, f32), area: (f32, f32)) -> (f32, f32) {
    if own.0 <= 0. || own.1 <= 0. { return (0., 0.); }
    let s = (area.0 / own.0).min(area.1 / own.1).clamp(0., 1.);
    (own.0 * s, own.1 * s)
}

impl Zoom {
    /// Its own size against the fitted one.
    fn full(own: (f32, f32), area: (f32, f32)) -> f32 { let f = fitted(own, area); if f.0 > 0. { own.0 / f.0 } else { 1. } }
    /// The percentage of its own size it shows at.
    pub fn percent(&self, own: (f32, f32), area: (f32, f32)) -> i32 { (self.k / Self::full(own, area) * 100.).round() as i32 }
    /// No edge of a picture larger than the box comes inside it.
    pub fn held(mut self, own: (f32, f32), area: (f32, f32)) -> Self {
        let f = fitted(own, area);
        let (ex, ey) = (((f.0 * self.k - area.0) / 2.).max(0.), ((f.1 * self.k - area.1) / 2.).max(0.));
        self.x = self.x.clamp(-ex, ex);
        self.y = self.y.clamp(-ey, ey);
        self
    }
    /// At `k`, the point `at` (from the box's middle) staying where it is.
    pub fn to(self, k: f32, at: (f32, f32), own: (f32, f32), area: (f32, f32)) -> Self {
        let k = k.clamp(1., ZOOM_MAX.max(Self::full(own, area) * ZOOM_MAX));
        let r = k / self.k;
        Zoom { k, x: at.0 - (at.0 - self.x) * r, y: at.1 - (at.1 - self.y) * r }.held(own, area)
    }
    /// What a double click does at `at`: fits it, or shows it at its own size (twice at least).
    pub fn double(self, at: (f32, f32), own: (f32, f32), area: (f32, f32)) -> Self {
        if self.k > 1. { Zoom::default() } else { self.to(Self::full(own, area).max(2.), at, own, area) }
    }
    /// What the percentage does: fits it, or its own size (twice when that is the fitted one).
    pub fn percent_press(self, own: (f32, f32), area: (f32, f32)) -> Self {
        if self.k != 1. { return Zoom::default(); }
        let full = Self::full(own, area);
        self.to(if (full - 1.).abs() > 0.01 { full } else { 2. }, (0., 0.), own, area)
    }
}

/// The view: made once for the place, told its picture with `set`.
pub struct ZoomView {
    pic: Option<Arc<RenderImage>>, own: Option<(f32, f32)>, name: SharedString, z: Zoom, bar: bool, pad: Pixels, focus: FocusHandle,
    /// The box as last drawn, and the drag: where it was taken against the picture.
    area: Rc<Cell<Bounds<Pixels>>>, taken: Option<(f32, f32)>,
    /// The frame shown, and the wait for the next one (set as one is painted).
    frame: usize, next: Option<Task<()>>,
    /// Pictures shown before: the window lets go of them as it draws again.
    gone: Vec<Arc<RenderImage>>, subs: Vec<Subscription>,
}

/// How long a frame stands. One that says (almost) nothing gets the 100 ms
/// every browser gives it.
fn stands(pic: &RenderImage, frame: usize) -> Duration { let d = Duration::from(pic.delay(frame)); if d <= Duration::from_millis(10) { Duration::from_millis(100) } else { d } }

impl ZoomView {
    pub fn new(cx: &mut Context<Self>) -> Self {
        ZoomView { pic: None, own: None, name: "".into(), z: Zoom::default(), bar: true, pad: T::S_6, focus: cx.focus_handle(), area: Default::default(), taken: None, frame: 0, next: None, gone: vec![], subs: vec![] }
    }
    /// Its buttons are drawn elsewhere (`out`, `percent`, `into`).
    pub fn no_bar(mut self) -> Self { self.bar = false; self }
    /// The room round the picture (24; the viewer's own).
    pub fn pad(mut self, p: Pixels) -> Self { self.pad = p; self }
    /// Another picture (fitted), or the same one read again (kept as it is
    /// when its size is the same). `name`: what it is called.
    pub fn set(&mut self, pic: Option<Arc<RenderImage>>, name: impl Into<SharedString>, cx: &mut Context<Self>) {
        let same = matches!((&self.pic, &pic), (Some(a), Some(b)) if a.size(0) == b.size(0));
        let name = name.into();
        if !same || name != self.name { self.z = Zoom::default(); self.taken = None; }
        self.name = name;
        if !matches!((&self.pic, &pic), (Some(a), Some(b)) if Arc::ptr_eq(a, b)) {
            self.gone.extend(self.pic.take());
            self.frame = 0;
            self.next = None;
        }
        self.pic = pic;
        cx.notify();
    }
    /// Its own size where that is not its pixels': a vector picture is drawn
    /// at more than it says.
    pub fn own_size(&mut self, size: Option<(f32, f32)>, cx: &mut Context<Self>) { if self.own != size { self.own = size; self.z = Zoom::default(); cx.notify(); } }
    pub fn zoom(&self) -> Zoom { self.z }
    /// The keys come to it.
    pub fn focus(&self, window: &mut Window, cx: &mut App) { self.focus.focus(window, cx) }

    /// A frame was painted: the next one after its time. Nothing waits for a
    /// picture that is not painted, so it stops where it is when it goes out
    /// of sight, and goes on when it is drawn again.
    fn moves(&mut self, cx: &mut Context<Self>) {
        let Some(pic) = self.pic.as_ref().filter(|p| p.frame_count() > 1 && self.next.is_none()) else { return };
        let wait = stands(pic, self.frame);
        self.next = Some(cx.spawn(async move |me: WeakEntity<Self>, cx: &mut AsyncApp| {
            cx.background_executor().timer(wait).await;
            let _ = me.update(cx, |v, cx| { v.next = None; if let Some(p) = &v.pic { v.frame = (v.frame + 1) % p.frame_count().max(1); cx.notify(); } });
        }));
    }
    fn own(&self) -> (f32, f32) { if let (Some(own), true) = (self.own, self.pic.is_some()) { return own; } self.pic.as_ref().map_or((0., 0.), |p| { let s = p.size(0); (i32::from(s.width) as f32, i32::from(s.height) as f32) }) }
    fn room(&self) -> (f32, f32) { let s = self.area.get().size; ((f32::from(s.width - self.pad * 2.)).max(1.), (f32::from(s.height - self.pad * 2.)).max(1.)) }
    fn put(&mut self, z: Zoom, cx: &mut Context<Self>) { if z != self.z { self.z = z; cx.notify(); } }
    fn at(&self, p: Point<Pixels>) -> (f32, f32) { let c = self.area.get().center(); (f32::from(p.x - c.x), f32::from(p.y - c.y)) }

    pub fn by(&mut self, f: f32, at: Option<Point<Pixels>>, cx: &mut Context<Self>) {
        if self.pic.is_none() { return; }
        let at = at.map_or((0., 0.), |p| self.at(p));
        self.put(self.z.to(self.z.k * f, at, self.own(), self.room()), cx);
    }
    pub fn fit(&mut self, cx: &mut Context<Self>) { self.put(Zoom::default(), cx) }
    /// Fits it, or shows it at its own size.
    pub fn percent(&mut self, cx: &mut Context<Self>) { if self.pic.is_some() { self.put(self.z.percent_press(self.own(), self.room()), cx) } }
    /// "42%".
    pub fn percent_words(&self) -> String { format!("{}%", self.z.percent(self.own(), self.room())) }

    fn key(&mut self, e: &KeyDownEvent, cx: &mut Context<Self>) {
        let m = &e.keystroke.modifiers;
        if m.control || m.alt || m.platform || self.pic.is_none() { return; }
        let key = e.keystroke.key_char.as_deref().unwrap_or(&e.keystroke.key).to_string();
        let mut z = self.z;
        match (key.as_str(), e.keystroke.key.as_str()) {
            ("+" | "=", _) => return { self.by(ZOOM_STEP, None, cx); cx.stop_propagation() },
            ("-", _) => return { self.by(1. / ZOOM_STEP, None, cx); cx.stop_propagation() },
            ("0", _) => return { self.fit(cx); cx.stop_propagation() },
            (_, "left") if z.k > 1. => z.x += ZOOM_PAN,
            (_, "right") if z.k > 1. => z.x -= ZOOM_PAN,
            (_, "up") if z.k > 1. => z.y += ZOOM_PAN,
            (_, "down") if z.k > 1. => z.y -= ZOOM_PAN,
            _ => return,
        }
        cx.stop_propagation();
        self.put(z.held(self.own(), self.room()), cx);
    }
}

impl Render for ZoomView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        for p in self.gone.drain(..) { let _ = window.drop_image(p); }
        if self.subs.is_empty() {
            // The window shows again: a moving picture goes on.
            self.subs = vec![cx.observe_window_visibility(window, |v, _, window, cx| if window.is_visible() && v.pic.as_ref().is_some_and(|p| p.frame_count() > 1) { cx.notify() }),
                cx.on_release_in(window, |v, window, _| for p in v.gone.drain(..).chain(v.pic.take()) { let _ = window.drop_image(p); })];
        }
        let (frame, mover) = (self.frame, cx.weak_entity());
        let (own, z, pad) = (self.own(), self.z, self.pad);
        let (area, pic, zoomed) = (self.area.clone(), self.pic.clone(), z.k > 1.);
        let me = cx.weak_entity();
        let first = area.clone();
        let taken = self.taken.is_some();
        let drag = cx.weak_entity();
        let name = if self.name.is_empty() { SharedString::from("Picture") } else { self.name.clone() };
        div().id("zoom").relative().flex_1().size_full().min_w_0().min_h_0().overflow_hidden()
            .track_focus(&self.focus).tab_index(0).role(Role::Image).aria_label(name)
            .map(|d| if taken { d.cursor(CursorStyle::ClosedHand) } else if zoomed { d.cursor(CursorStyle::OpenHand) } else if pic.is_some() { d.cursor_pointer() } else { d })
            .child(canvas(move |b, _, cx| {
                // The percentage is of the box: a new size says it again, once.
                if b != first.replace(b) && b.size != Size::default() { cx.defer(move |cx| { let _ = me.update(cx, |v, cx| { v.z = v.z.held(v.own(), v.room()); cx.notify(); }); }); }
            }, move |b, _, window, cx| {
                if let Some(pic) = &pic {
                    if pic.frame_count() > 1 && !cx.reduce_motion() && window.is_visible() && !b.intersect(&window.visible_mask()).is_empty() { let _ = mover.update(cx, |v, cx| v.moves(cx)); }
                    let room = (f32::from(b.size.width - pad * 2.).max(1.), f32::from(b.size.height - pad * 2.).max(1.));
                    let f = fitted(own, room);
                    let (w, h) = (px(f.0 * z.k), px(f.1 * z.k));
                    let at = Bounds::new(point(b.center().x + px(z.x) - w / 2., b.center().y + px(z.y) - h / 2.), size(w, h));
                    window.with_content_mask(Some(ContentMask { bounds: b }), |window| { let _ = window.paint_image(at, at, Corners::default(), pic.clone(), frame, false); });
                }
                if taken { window.set_window_cursor_style(CursorStyle::ClosedHand); }
                // From the press on, whether a frame was drawn since or not.
                let (me, up) = (drag.clone(), drag);
                window.on_mouse_event(move |e: &MouseMoveEvent, phase, _, cx| if phase == DispatchPhase::Capture && me.upgrade().is_some_and(|v| v.read(cx).taken.is_some()) {
                    cx.stop_propagation();
                    let _ = me.update(cx, |v, cx| match (v.taken, e.pressed_button) {
                        (Some(t), Some(MouseButton::Left)) => { let p = v.at(e.position); if v.z.k > 1. { let z = Zoom { x: p.0 - t.0, y: p.1 - t.1, ..v.z }.held(v.own(), v.room()); v.put(z, cx); } }
                        _ => { v.taken = None; cx.notify(); }
                    });
                });
                window.on_mouse_event(move |_: &MouseUpEvent, phase, _, cx| if phase == DispatchPhase::Capture { let _ = up.update(cx, |v, cx| if v.taken.take().is_some() { cx.notify(); }); });
            }).absolute().inset_0())
            .on_scroll(cx.listener(|v, e: &ScrollEvent, _, cx| {
                cx.stop_propagation();
                let dy = f32::from(e.delta.pixel_delta(px(ZOOM_LINE)).y);
                v.by((dy * if e.modifiers.control { ZOOM_WHEEL_CTRL } else { ZOOM_WHEEL }).exp(), Some(e.position), cx);
            }))
            .on_pinch(cx.listener(|v, e: &PinchEvent, _, cx| { cx.stop_propagation(); v.by(1. + e.delta, Some(e.position), cx); }))
            .on_mouse_down(MouseButton::Left, cx.listener(|v, e: &MouseDownEvent, _, cx| {
                if v.pic.is_none() { return; }
                if e.click_count == 2 { v.taken = None; let z = v.z.double(v.at(e.position), v.own(), v.room()); return v.put(z, cx); }
                let p = v.at(e.position);
                v.taken = Some((p.0 - v.z.x, p.1 - v.z.y));
                cx.notify();
            }))
            .on_key_down(cx.listener(|v, e: &KeyDownEvent, _, cx| v.key(e, cx)))
            // The ring over the picture, inside the box.
            .child(ring(&self.focus))
            .when(self.bar && self.pic.is_some(), |d| d.child(
                div().absolute().right(T::S_3).bottom(T::S_3).flex().items_center().p(T::S_05).border_1().border_color(T::line_2()).rounded(T::R_CTL).bg(T::bg2()).occlude()
                    .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                    .child(crate::icon_button("out", IconName::Minus, "Zoom out").on_click(cx.listener(|v, _, _, cx| v.by(1. / ZOOM_STEP, None, cx))))
                    .child(crate::small_button("percent", self.percent_words(), None, Kind::Ghost).min_w(ZOOM_PCT_W).font_family(T::MONO_DS).tooltip("Fit it, or its own size").on_click(cx.listener(|v, _, _, cx| v.percent(cx))))
                    .child(crate::icon_button("into", IconName::Plus, "Zoom in").on_click(cx.listener(|v, _, _, cx| v.by(ZOOM_STEP, None, cx))))))
    }
}

/// The focus ring drawn over what fills the box, while the keys are on it.
fn ring(focus: &FocusHandle) -> impl IntoElement {
    let focus = focus.clone();
    canvas(|_, _, _| (), move |b, _, window, _| if focus.is_focused(window) && window.last_input_was_keyboard() { window.paint_quad(outline(b, T::accent(), BorderStyle::Solid).border_widths(ring_in()[0].spread_radius)) }).absolute().inset_0()
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    const OWN: (f32, f32) = (1600., 800.);
    const AREA: (f32, f32) = (800., 600.);

    #[test]
    fn fitted_never_enlarged_and_its_percent() {
        assert_eq!(fitted(OWN, AREA), (800., 400.));
        assert_eq!(fitted((100., 50.), AREA), (100., 50.));
        assert_eq!(fitted((0., 0.), AREA), (0., 0.));
        assert_eq!(Zoom::default().percent(OWN, AREA), 50);
        assert_eq!(Zoom::default().percent((100., 50.), AREA), 100);
        assert_eq!(Zoom::default().percent_press(OWN, AREA).k, 2.);
        assert_eq!(Zoom::default().percent_press((100., 50.), AREA).percent((100., 50.), AREA), 200);
        assert_eq!(Zoom { k: 3., x: 4., y: 0. }.percent_press(OWN, AREA), Zoom::default());
    }

    #[test]
    fn the_point_under_the_pointer_stays_and_no_edge_comes_in() {
        let z = Zoom::default().to(2., (100., 50.), OWN, AREA);
        // The picture's point there before, and after.
        assert_eq!(z, Zoom { k: 2., x: -100., y: -50. });
        let far = Zoom { k: 2., x: 9999., y: -9999. }.held(OWN, AREA);
        assert_eq!((far.x, far.y), (400., -100.));
        // Out again: it comes back to the middle, and never under its fit.
        assert_eq!(z.to(0.2, (0., 0.), OWN, AREA), Zoom::default());
        assert_eq!(z.to(1e6, (0., 0.), OWN, AREA).k, 16.);
        assert_eq!(Zoom::default().double((0., 0.), OWN, AREA).k, 2.);
        assert_eq!(z.double((0., 0.), OWN, AREA), Zoom::default());
    }

    /// A GIF of 4 by 4: three frames, of 200, 0 and 200 ms.
    const MOVING: [u8; 216] = [71, 73, 70, 56, 57, 97, 4, 0, 4, 0, 240, 0, 0, 255, 0, 0, 0, 0, 0, 33, 255, 11, 78, 69, 84, 83, 67, 65, 80, 69, 50, 46, 48, 3, 1, 0, 0, 0, 33, 249, 4, 0, 20, 0, 0, 0, 33, 255, 11, 73, 109, 97, 103, 101, 77, 97, 103, 105, 99, 107, 14, 103, 97, 109, 109, 97, 61, 48, 46, 52, 53, 52, 53, 52, 53, 0, 44, 0, 0, 0, 0, 4, 0, 4, 0, 0, 2, 4, 132, 143, 9, 5, 0, 33, 249, 4, 0, 0, 0, 0, 0, 33, 255, 11, 73, 109, 97, 103, 101, 77, 97, 103, 105, 99, 107, 14, 103, 97, 109, 109, 97, 61, 48, 46, 52, 53, 52, 53, 52, 53, 0, 44, 0, 0, 0, 0, 4, 0, 4, 0, 128, 0, 128, 0, 0, 0, 0, 2, 4, 132, 143, 9, 5, 0, 33, 249, 4, 0, 20, 0, 0, 0, 33, 255, 11, 73, 109, 97, 103, 101, 77, 97, 103, 105, 99, 107, 14, 103, 97, 109, 109, 97, 61, 48, 46, 52, 53, 52, 53, 52, 53, 0, 44, 0, 0, 0, 0, 4, 0, 4, 0, 128, 0, 0, 255, 0, 0, 0, 2, 4, 132, 143, 9, 5, 0, 59];

    /// The view in a place that can hide it.
    struct Place { zoom: Entity<ZoomView>, on: bool }
    impl Render for Place {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().w(px(400.)).h(px(300.)).children(self.on.then(|| self.zoom.clone())) }
    }

    #[gpui::test]
    fn a_moving_picture_moves_only_while_it_is_seen(cx: &mut TestAppContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crate::init(cx); });
        let read = |f, b: &[u8]| cx.update(|cx| Image::from_bytes(f, b.to_vec()).to_image_data(cx.svg_renderer())).unwrap();
        let (moving, still) = (read(ImageFormat::Gif, &MOVING), read(ImageFormat::Svg, br##"<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>"##));
        assert_eq!(moving.frame_count(), 3);
        let (v, cx) = cx.add_window_view(|_, cx| Place { zoom: cx.new(|cx| { let mut z = ZoomView::new(cx); z.set(Some(moving.clone()), "a.gif", cx); z }), on: true });
        let z = v.read_with(cx, |v, _| v.zoom.clone());
        let wait = |ms, cx: &mut VisualTestContext| { cx.run_until_parked(); cx.executor().advance_clock(Duration::from_millis(ms)); cx.run_until_parked(); z.read_with(cx, |z, _| z.frame) };
        assert_eq!((wait(150, cx), wait(60, cx), wait(80, cx), wait(30, cx), wait(210, cx)), (0, 1, 1, 2, 0));
        // Out of sight: the one wait that runs ends, and no other starts.
        v.update(cx, |v, cx| { v.on = false; cx.notify(); });
        wait(210, cx);
        let at = wait(5000, cx);
        assert_eq!(wait(5000, cx), at);
        assert!(z.read_with(cx, |z, _| z.next.is_none()));
        v.update(cx, |v, cx| { v.on = true; cx.notify(); });
        assert_ne!(wait(210, cx), at);
        // Another picture: the first is let go, and one that stands still waits for nothing.
        z.update(cx, |z, cx| { z.set(Some(still), "b.svg", cx); assert_eq!(z.gone.len(), 1); });
        wait(10, cx);
        z.read_with(cx, |z, _| assert!(z.gone.is_empty() && z.next.is_none()));
    }
}
