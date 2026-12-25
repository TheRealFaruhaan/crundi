//! `radial_glow`: the canvas' radial gradient as stacked discs (GPUI paints
//! no radial gradients), the glow behind Cru's field. Added by Desktop
//! (AREAS.md, "A new control").

use gpui::*;

fn circle(window: &mut Window, c: Point<Pixels>, r: f32, color: Hsla) {
    if r <= 0. { return; }
    let b = Bounds { origin: point(c.x - px(r), c.y - px(r)), size: size(px(2. * r), px(2. * r)) };
    window.paint_quad(fill(b, color).corner_radii(px(r)));
}

/// A radial gradient from `color` at `alpha` in the middle to nothing at
/// `radius`, as stacked discs.
pub fn radial_glow(window: &mut Window, c: Point<Pixels>, radius: f32, color: Hsla, alpha: f32) {
    const N: usize = 16;
    let a = alpha.clamp(0., 1.);
    if a <= 0.001 { return; }
    let step = 1. - (1. - a).powf(1. / N as f32);
    for k in (1..=N).rev() { circle(window, c, radius * k as f32 / N as f32, color.opacity(step)); }
}
