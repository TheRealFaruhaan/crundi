//! Cru's liquid mic (crundi-voice.js drawMic, the phone's FluidMic): a
//! sphere of three coloured layers that spreads into water while the owner
//! talks, with ripples on its surface and drops thrown up; its colours say
//! the state (MIC_COLORS, chosen by the caller). The caller keeps a
//! `Liquid` and steps it once a frame (`step`), then draws it here; the
//! box is the click target, the canvas round it larger (it spills over).
//! Also `radial_glow`, the canvas' radial gradient as stacked discs (GPUI
//! paints no radial gradients). Added by Desktop (AREAS.md, "A new control").

use crundi_theme::T;
use gpui::*;

const HIST: usize = 64;

#[derive(Clone)]
pub struct Droplet { x: f32, vx: f32, vy: f32, born: f64 }
#[derive(Clone)]
pub struct Ripple { x: f32, born: f64 }

/// The water's state (the web's S.liq).
#[derive(Clone)]
pub struct Liquid {
    pub m: f32,
    mv: f32,
    pub lv: f32,
    peak: f32,
    hist: [f32; HIST],
    drops: Vec<Droplet>,
    ripples: Vec<Ripple>,
    until: f64,
    last_drop: f64,
    last_t: f64,
    seed: u32,
}

impl Default for Liquid {
    fn default() -> Self { Liquid { m: 0., mv: 0., lv: 0., peak: 0.1, hist: [0.; HIST], drops: vec![], ripples: vec![], until: 0., last_drop: 0., last_t: 0., seed: 0x9e37_79b9 } }
}

impl Liquid {
    fn rnd(&mut self) -> f32 { self.seed ^= self.seed << 13; self.seed ^= self.seed >> 17; self.seed ^= self.seed << 5; (self.seed % 10_000) as f32 / 10_000.0 }

    /// One frame at `ms` (milliseconds): `raw` the microphone's shown level,
    /// `listening` while Cru listens (the water moves only then).
    pub fn step(&mut self, ms: f64, raw: f32, listening: bool) {
        let dt = if self.last_t > 0. { ((ms - self.last_t) / 1000.).min(0.05) as f32 } else { 0.016 };
        self.last_t = ms;
        let raw = if listening { raw } else { 0. };
        self.peak = (self.peak * 0.995).max(raw.max(0.1));
        let level = (raw / self.peak).min(1.);
        self.lv += (level - self.lv) * if level > self.lv { 0.45 } else { 0.12 };
        self.hist.copy_within(0..HIST - 1, 1);
        self.hist[0] = self.lv;
        if level > 0.22 { self.until = ms + 450.; }
        let talking = listening && ms < self.until;
        let target = if talking { 1. } else { 0. };
        self.mv += ((target - self.m) * if talking { 28. } else { 42. } - self.mv * if talking { 9. } else { 5.5 }) * dt;
        self.m += self.mv * dt;
        if talking && self.lv > 0.55 && ms - self.last_drop > 140. {
            let (a, b) = (self.rnd(), self.rnd());
            self.drops.push(Droplet { x: (a - 0.5) * 3., vx: (b - 0.5) * 60., vy: -(90. + self.lv * 120.), born: ms });
            self.last_drop = ms;
        }
        if talking && self.lv > 0.3 && self.rnd() < 0.08 { let x = (self.rnd() - 0.5) * 2.6; self.ripples.push(Ripple { x, born: ms }); }
        self.drops.retain(|d| ms - d.born < 900.);
        self.ripples.retain(|r| ms - r.born < 900.);
    }
}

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

fn polygon(window: &mut Window, pts: &[Point<Pixels>], fill_with: Option<Background>, stroke: Option<(Pixels, Hsla)>) {
    if pts.len() < 3 { return; }
    if let Some(bg) = fill_with {
        let mut pb = PathBuilder::fill();
        pb.add_polygon(pts, true);
        if let Ok(p) = pb.build() { window.paint_path(p, bg); }
    }
    if let Some((w, c)) = stroke {
        let mut pb = PathBuilder::stroke(w);
        pb.add_polygon(pts, true);
        if let Ok(p) = pb.build() { window.paint_path(p, c); }
    }
}

/// `base` with `color` laid over it at `alpha` (normal blending), as RGB.
fn mix(base: Hsla, color: Hsla, alpha: f32) -> Rgba {
    let (b, c, a) = (base.to_rgb(), color.to_rgb(), alpha.clamp(0., 1.));
    Rgba { r: b.r + (c.r - b.r) * a, g: b.g + (c.g - b.g) * a, b: b.b + (c.b - b.b) * a, a: 1. }
}

/// `color` at `k` added to `base`, each channel capped at full: the canvas's
/// 'lighter' blending.
fn add(base: Rgba, color: Rgba, k: f32) -> Rgba {
    Rgba { r: (base.r + color.r * k).min(1.), g: (base.g + color.g * k).min(1.), b: (base.b + color.b * k).min(1.), a: 1. }
}
