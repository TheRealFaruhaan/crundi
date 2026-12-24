//! A department's lanes: one painted element, a row for the one who leads
//! and one for each branch, a bar a round, the times under them (Detail.jsx
//! `Lanes`). It is drawn when its data or its width changed, and stands
//! still between: "now" is the run's last change.

use super::{rounds::{lane_name, Bar, Lanes}, sizes as z};
use crundi_theme::T;
use crundi_widgets::paint::Txt;
use gpui::*;

type Text = (Txt, Point<Pixels>);
struct Laid { texts: Vec<Text>, quads: Vec<PaintQuad> }

/// How high the lanes of so many rows are.
fn height(rows: usize) -> Pixels { px(z::LANE_TOP + rows as f32 * z::LANE_H + z::LANE_AXIS) }

pub fn lanes(d: &Lanes) -> impl IntoElement {
    let d = d.clone();
    let h = height(d.rows.len());
    div().id("run-lanes").role(Role::Image).aria_label("The department\u{2019}s rounds over time").w_full().p(T::S_3).rounded(T::R_CARD).bg(T::bg0()).child(
        canvas(move |b, window, cx| lay(&d, b, window, cx), |_, laid, window, cx| {
            crundi_core::driver::rendered("fx-run-lanes");
            for q in laid.quads { window.paint_quad(q); }
            for (t, at) in laid.texts { let mut at = at; for l in &t.lines { let _ = l.paint(at, t.lh, TextAlign::Left, None, window, cx); at.y += t.lh; } }
        }).w_full().h(h))
}

fn lay(d: &Lanes, b: Bounds<Pixels>, window: &mut Window, cx: &mut App) -> Laid {
    let mut out = Laid { texts: vec![], quads: vec![] };
    let (w, right) = (f32::from(b.size.width), f32::from(b.size.width) - z::LANE_R);
    let at = |x: f32, y: f32| b.origin + point(px(x), px(y));
    let rect = |x: f32, y: f32, w: f32, h: f32| Bounds { origin: at(x, y), size: size(px(w), px(h)) };
    let text = |t: &str, size: Pixels, mono: bool, c: Hsla, window: &mut Window, cx: &App| Txt::shape_in(if mono { T::MONO_DS } else { T::SANS }, t, size, T::W_400, c, z::LINE_H, None, None, window, cx);
    for (i, row) in d.rows.iter().enumerate() {
        let y = z::LANE_TOP + i as f32 * z::LANE_H;
        let name = text(&lane_name(&row.name), T::TX_META, false, T::t2(), window, cx);
        let h = f32::from(name.lh);
        out.texts.push((name, at(0., y - h / 2.)));
        out.quads.push(fill(rect(z::LANE_L, y - 0.5, (right - z::LANE_L).max(0.), 1.), T::line()));
        for t in &row.turns { let x = d.x(*t, z::LANE_L, right); out.quads.push(fill(rect(x - z::TURN_W / 2., y - z::TURN_H / 2., z::TURN_W, z::TURN_H), T::accent()).corner_radii(px(z::TURN_R))); }
        for r in &row.bars {
            let x0 = d.x(r.from, z::LANE_L, right);
            let x1 = d.x(r.to, z::LANE_L, right).max(x0 + z::BAR_MIN);
            let no = text(&format!("r{}", r.round), T::TX_SMALL, true, T::t3(), window, cx);
            let h = f32::from(no.lh);
            out.texts.push((no, at(x0, y - 4. - h)));
            let (c, a, edge) = match r.how { Bar::Done => (T::t3(), z::DONE_A, false), Bar::Live => (T::ok(), z::LIVE_A, true), Bar::Wait => (T::warn(), z::LIVE_A, true) };
            out.quads.push(quad(rect(x0, y - z::BAR_H / 2., x1 - x0, z::BAR_H), px(z::BAR_H / 2.), c.opacity(a), px(if edge { 1. } else { 0. }), if edge { c } else { transparent_black() }, BorderStyle::Solid));
            if r.failed { out.quads.push(fill(rect(x1 - z::FAIL_W / 2., y - z::FAIL_H / 2., z::FAIL_W, z::FAIL_H), T::bad())); }
            else if r.unread { out.quads.push(fill(rect(x1 + z::UNREAD_AT - z::UNREAD_R, y - z::UNREAD_R, z::UNREAD_R * 2., z::UNREAD_R * 2.), T::accent()).corner_radii(px(z::UNREAD_R))); }
        }
    }
    let ticks = d.ticks(w - z::LANE_L);
    let last = ticks.len().saturating_sub(1);
    let base = f32::from(height(d.rows.len()));
    for (i, (t, word)) in ticks.iter().enumerate() {
        let t2 = text(word, T::TX_SMALL, true, T::t3(), window, cx);
        let (tw, th) = (f32::from(t2.w), f32::from(t2.lh));
        let x = d.x(*t, z::LANE_L, right);
        out.texts.push((t2, at(if i == 0 { x } else if i == last && *t >= d.t1 { w - z::LANE_R - tw } else { x - tw / 2. }, base - th)));
    }
    out
}
