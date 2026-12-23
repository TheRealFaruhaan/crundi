//! The minimap at the top right of a wide canvas: a still picture of the whole factory, and over it the part on show,
//! which alone moves with a pan. A drag that began on it moves the view as far as the pointer goes on it, the wheel zooms
//! about the middle (React Flow's `pannable`, `zoomable`), and a press goes there.

use super::content::Stage;
use super::sizes as z;
use super::view::CanvasView;
use crundi_core::driver::rendered;
use crundi_core::flow::live::Dot;
use crundi_core::flow::model::Rect;
use crundi_core::flow::route::{p, P};
use crundi_theme::T;
use gpui::*;

/// How the factory lies in the map: its scale and its corner.
fn fit(b: &Rect) -> (f32, f32, f32) {
    let k = ((z::MAP_W - 16.0) / b.w.max(1.0) as f32).min((z::MAP_H - 16.0) / b.h.max(1.0) as f32);
    (k, (z::MAP_W - b.w as f32 * k) / 2.0 - b.x as f32 * k, (z::MAP_H - b.h as f32 * k) / 2.0 - b.y as f32 * k)
}

/// How far the view goes for one pixel on the map, in the factory's units.
pub fn per_px(b: &Rect) -> f32 { 1.0 / fit(b).0 }

/// The factory's point under a place on the map.
pub fn world(b: &Rect, x: f32, y: f32) -> P { let (k, ox, oy) = fit(b); p(((x - ox) / k) as f64, ((y - oy) / k) as f64) }

pub struct Picture { stage: Entity<Stage> }
impl Picture { pub fn new(stage: Entity<Stage>) -> Self { Picture { stage } } }
impl Render for Picture {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("canvas-map");
        let s = self.stage.read(cx);
        let mut boxes: Vec<(Rect, f32, Hsla)> = vec![];
        let mut whole = Rect::default();
        if let Some(sc) = &s.scene {
            whole = sc.bounds;
            // A step by its state (canvas.jsx miniColor): wrong, at work, waiting on you, else grey.
            let tone = |id: &str, bad: bool| if bad { T::bad() } else { match s.live.cards.get(id).map(|l| l.dot) { Some(Dot::Ok) => T::ok(), Some(Dot::Warn) => T::warn(), _ => T::t3().opacity(0.5) } };
            for f in &sc.frames { if f.at.closed { boxes.push((f.at.rect, 5.0, tone(&super::say::closed_key(&f.at.id), f.bad))); } else { boxes.push((f.at.rect, 5.0, T::accent().opacity(0.06))); } }
            for c in &sc.cards { boxes.push((c.at.rect, 5.0, tone(&c.at.id, !c.say.error.is_empty()))); }
        }
        canvas(|_, _, _| {}, move |b, _, window, _| window.paint_layer(b, |window| {
            let (k, ox, oy) = fit(&whole);
            for (r, rad, c) in &boxes {
                let r = Bounds { origin: b.origin + point(px(r.x as f32 * k + ox), px(r.y as f32 * k + oy)), size: size(px((r.w as f32 * k).max(1.0)), px((r.h as f32 * k).max(1.0))) };
                window.paint_quad(quad(r, Corners::all(px(rad * k)).clamp_radii_for_quad_size(r.size), *c, Edges::default(), transparent_black(), BorderStyle::Solid));
            }
        })).size_full()
    }
}

/// The part on show: what is outside it under a veil, and its outline.
pub struct OnShow { stage: Entity<Stage> }
impl OnShow { pub fn new(stage: Entity<Stage>) -> Self { OnShow { stage } } }
impl Render for OnShow {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("canvas-map-window");
        let s = self.stage.read(cx);
        let (v, whole) = (s.view((0.0, 0.0)), s.scene.as_ref().map(|c| c.bounds).unwrap_or_default());
        canvas(|_, _, _| {}, move |b, _, window, _| window.paint_layer(b, |window| {
            let (k, ox, oy) = fit(&whole);
            let at = |t: f64, o: f32, max: f32| (t as f32 * k + o).clamp(0.0, max);
            let (x0, x1, y0, y1) = (at(v.x, ox, z::MAP_W), at(v.r(), ox, z::MAP_W), at(v.y, oy, z::MAP_H), at(v.b(), oy, z::MAP_H));
            let q = |x: f32, y: f32, w: f32, h: f32| Bounds { origin: b.origin + point(px(x), px(y)), size: size(px(w), px(h)) };
            let veil = T::bg0().opacity(0.7);
            for r in [q(0.0, 0.0, z::MAP_W, y0), q(0.0, y1, z::MAP_W, z::MAP_H - y1), q(0.0, y0, x0, y1 - y0), q(x1, y0, z::MAP_W - x1, y1 - y0)] { if r.size.width > px(0.) && r.size.height > px(0.) { window.paint_quad(fill(r, veil)); } }
            window.paint_quad(outline(q(x0, y0, x1 - x0, y1 - y0), T::t3(), BorderStyle::Solid));
        })).size_full()
    }
}

/// The map in its card.
pub fn map(picture: &Entity<Picture>, on_show: &Entity<OnShow>, view: WeakEntity<CanvasView>) -> AnyElement {
    let full = || StyleRefinement::default().absolute().top_0().left_0().size_full();
    let zoom = view.clone();
    div().id("canvas-map").absolute().top(z::MAP_IN).right(z::MAP_IN).w(px(z::MAP_W)).h(px(z::MAP_H)).rounded(T::R_CARD).bg(T::bg1()).overflow_hidden().occlude().cursor_pointer()
        .child(picture.clone().cached(full())).child(on_show.clone().cached(full()))
        .child(div().absolute().top_0().left_0().size_full().rounded(T::R_CARD).border_1().border_color(T::line()))
        .on_mouse_down(MouseButton::Left, move |e, _, cx| { let _ = view.update(cx, |v, cx| v.map_down(e.position, cx)); cx.stop_propagation(); })
        .on_scroll(move |e, window, cx| { let _ = zoom.update(cx, |v, cx| v.map_wheel(e, window, cx)); cx.stop_propagation(); })
        .into_any_element()
}
