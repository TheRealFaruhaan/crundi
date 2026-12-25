//! Cru's field (crundi-voice.js drawField, layoutCells, drawRings, micRings, moving; cru.css .crv-field, .crv-disc,
//! .crv-cell, .crv-mic; redesign-8-3.md 6.2): the disc in the middle (104, `bg0`, a hairline edge, the two usage rings
//! of `cru_rings` and Cru's head 48 inside), the contour rings round it in the state's two colours, the projects as
//! still cells with a status dot, each joined to the disc by a strand.
//!
//! **One gate.** `moving` is the web's `moving`, and the only place that asks for a frame: the field and the mic's two
//! soft rings move only while there is sound to show, she thinks, or she speaks (and for the 260 ms the state's colours
//! cross-fade). In silence, idle, asleep, keyboard mode with nothing to show, the chat view while the mic is still, a
//! hidden window or under reduced motion, no frame is asked for: the last picture stays. A change (the state, the
//! cells, the usage) draws once.
//!
//! The leaf of its own (`FieldView`, at most `FPS` a second) steps the level and notifies itself alone; the mic
//! (`cru_bar.rs`) observes it for its rings. Nothing else in Cru's screen draws again for a frame.

use crate::cru::Cell;
use crundi_core::cru_rings::{Kind, Ring, Rings};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::cell::Cell as StdCell;
use std::f32::consts::{PI, TAU};
use std::time::{Duration, Instant};

/// The disc's radius (DISC_R) and the contour rings round it (CONTOURS; 6 on a short field).
pub const DISC_R: f32 = 52.;
pub const CONTOURS: usize = 12;
/// A level under this is silence (LEVEL_FLOOR).
pub const LEVEL_FLOOR: f32 = 0.02;
/// The field's frames, at most (6.2: a `with_max_fps(30)` leaf).
pub const FPS: f32 = 30.;
/// The state's colours cross-fade in 240 ms; the field follows them a little longer (fadeUntil).
const FADE: Duration = Duration::from_millis(260);

thread_local! {
    /// The field's loop is running (a frame is asked for): the microphone's level, heard while it is not, wakes it.
    static RUNNING: StdCell<bool> = const { StdCell::new(false) };
    /// Held still at a level and a turn (the picture pairs: the web's FIELD, its test page's frozen frame).
    static FROZEN: StdCell<Option<(f32, f32)>> = const { StdCell::new(None) };
}
/// The field held at (level, spin) for a picture, or let go (None): the test driver's.
pub fn freeze(at: Option<(f32, f32)>) { FROZEN.with(|f| f.set(at)); }
/// Where the field is held, if it is.
pub fn frozen() -> Option<(f32, f32)> { FROZEN.with(|f| f.get()) }
/// A frame is asked for now.
pub fn running() -> bool { RUNNING.with(|r| r.get()) }

/// A short field (the chat view's 160): 6 contour rings, the cells on the side arcs.
pub fn compact(h: f32) -> bool { h < 2. * (DISC_R + 40.) }
pub fn contour_count(h: f32) -> usize { if compact(h) { 6 } else { CONTOURS } }
/// The space between two contour rings: the free radius shared out, 4 to 7 apart.
pub fn ring_gap(w: f32, h: f32) -> f32 {
    let room = (w.min(h) / 2. - DISC_R - 8.).max(8.);
    (room / contour_count(h) as f32).clamp(4., 7.)
}

/// The state's two colours (.crv[data-st]: --crv-a, --crv-b). Cru is the one place with full colour.
pub fn colors(st: &str) -> (Hsla, Hsla) {
    match st {
        "think" => (T::cru_think(), T::brand_2()),
        "speak" => (T::cru_speak(), T::cru_listen()),
        "start" => (T::brand_1(), T::brand_2()),
        "ended" => (T::t3(), T::t3()),
        "offline" => (T::warn(), T::warn()),
        "problem" => (T::bad(), T::bad()),
        _ => (T::cru_listen(), T::brand_1()),
    }
}

fn mix(a: Hsla, b: Hsla, k: f32) -> Hsla {
    let (x, y) = (a.to_rgb(), b.to_rgb());
    Rgba { r: x.r + (y.r - x.r) * k, g: x.g + (y.g - x.g) * k, b: x.b + (y.b - x.b) * k, a: x.a + (y.a - x.a) * k }.into()
}

/// What the gate is asked about (the web's S, as far as `moving` reads it).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Gate<'a> {
    /// Something the loop draws can be seen, the window not hidden: the field, or in the chat view the mic alone.
    pub shown: bool,
    /// The chat view (no field: only the mic's rings).
    pub chat: bool,
    /// Reduced motion: still frames only.
    pub still: bool,
    pub phase: &'a str,
    /// She is giving sound (speaking).
    pub speaking: bool,
    /// The microphone's level as shown (0 to 1).
    pub mic: f32,
    /// The level the field shows now.
    pub lvl: f32,
    /// The state's colours are cross-fading.
    pub fading: bool,
}

/// The level the field follows now (levelTarget): his voice while listening, a little while thinking.
pub fn level_target(g: &Gate, voice: f32) -> f32 {
    if g.still { return 0.; }
    match g.phase {
        "listen" => if g.mic < LEVEL_FLOOR { 0. } else { g.mic },
        "speak" => if g.speaking { voice.max(LEVEL_FLOOR) } else { 0. },
        "think" => 0.12,
        _ => 0.,
    }
}

/// The one gate (the web's `moving`): a frame is asked for only while this is true.
pub fn moving(g: &Gate) -> bool {
    if !g.shown { return false; }
    // The chat view draws only the mic's rings: they move with his voice, or hers while she speaks, and nothing else.
    if g.chat {
        if g.still || (g.phase != "listen" && g.phase != "speak") { return false; }
        if g.phase == "speak" && g.speaking { return true; }
        let tc = level_target(g, 0.);
        return tc > 0. || (g.lvl - tc).abs() > 0.005;
    }
    if g.fading { return true; }
    if g.still { return false; }
    if g.phase == "think" { return true; }
    if g.phase == "speak" && g.speaking { return true; }
    let target = level_target(g, 0.);
    target > 0. || (g.lvl - target).abs() > 0.005
}

/// The level and the clock the field moves by (S.lvl, S.t, S.spin; her voice a bump on each word).
#[derive(Clone, Debug, PartialEq)]
pub struct FieldState { pub lvl: f32, pub t: f32, pub spin: f32, voice: f32, bump: f32, seed: u32 }

impl Default for FieldState {
    fn default() -> Self { FieldState { lvl: 0., t: 0., spin: 0., voice: 0., bump: 0.4, seed: 0x2545_f491 } }
}

impl FieldState {
    /// One frame (frame()): `dt` seconds since the last, at most 0.05.
    pub fn step(&mut self, dt: f32, g: &Gate) {
        let dt = dt.clamp(0., 0.05);
        self.voice = if g.speaking {
            self.bump *= 0.94;
            if self.bump < 0.3 { self.seed ^= self.seed << 13; self.seed ^= self.seed >> 17; self.seed ^= self.seed << 5; self.bump = 0.6 + (self.seed % 1000) as f32 / 1000. * 0.35; }
            0.3 + self.bump * 0.6 + 0.1 * (self.t * 9.).sin().abs()
        } else { 0. };
        let target = level_target(g, self.voice);
        if g.still { self.lvl = 0.; return; }
        // The web's rates are per frame at 60 a second: the same in time at any rate.
        let rate: f32 = if target > self.lvl { 0.45 } else { 0.15 };
        self.lvl += (target - self.lvl) * (1. - (1. - rate).powf(dt * 60.));
        if (self.lvl - target).abs() <= 0.005 { self.lvl = target; }
        self.t += dt;
        if g.phase == "think" { self.spin += dt * 0.6; }
    }
}

/// What the field is given (by Cru's screen, when it changed).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct FieldIn {
    /// The state as the colours name it (cru::tone), and the phase.
    pub st: String,
    pub phase: String,
    /// The field is on screen (the voice view, no live screen in its place).
    pub field: bool,
    /// The chat view, and the mic in the bar (not keyboard mode).
    pub chat: bool,
    pub mic: bool,
    pub cells: Vec<Cell>,
    pub rings: Option<Rings>,
    /// Held still at (level, spin): drawn so, and no frame asked for.
    pub frozen: Option<(f32, f32)>,
}

/// The field's leaf: the canvas and the disc; its own frame loop under the gate.
pub struct FieldView {
    pub inp: FieldIn,
    pub st: FieldState,
    /// The colours shown, and the ones they cross-fade from (and since when).
    from: (Hsla, Hsla),
    fade_at: Option<Instant>,
    last: Option<Instant>,
    due: bool,
    /// Frames drawn (the driver's still-screen checks).
    pub frames: u64,
}

impl FieldView {
    pub fn new(_cx: &mut Context<Self>) -> Self {
        FieldView { inp: FieldIn::default(), st: FieldState::default(), from: colors(""), fade_at: None, last: None, due: false, frames: 0 }
    }

    fn still(cx: &App) -> bool { cx.reduce_motion() }

    /// The two colours now (a cross-fade under way included).
    /// What it draws: its state, or where it is held.
    pub fn shown(&self) -> FieldState {
        match self.inp.frozen { Some((lvl, spin)) => FieldState { lvl, spin, t: 0., ..Default::default() }, None => self.st.clone() }
    }

    pub fn colors_now(&self) -> (Hsla, Hsla) {
        let to = colors(&self.inp.st);
        let Some(at) = self.fade_at else { return to };
        let k = (at.elapsed().as_secs_f32() / 0.24).min(1.);
        if k >= 1. { return to; }
        (mix(self.from.0, to.0, k), mix(self.from.1, to.1, k))
    }

    pub fn gate(&self, cx: &App) -> Gate<'_> {
        let level = if self.inp.phase == "listen" { crate::cru::with(|c| c.level) } else { 0. };
        Gate {
            shown: !crate::ctx::hidden() && if self.inp.chat { self.inp.mic } else { self.inp.field || self.inp.mic },
            chat: self.inp.chat, still: Self::still(cx), phase: &self.inp.phase,
            speaking: self.inp.phase == "speak", mic: level, lvl: self.st.lvl,
            fading: self.fade_at.is_some_and(|a| a.elapsed() < FADE),
        }
    }

    /// What it shows changed: drawn once, and on while the gate says so.
    pub fn set(&mut self, inp: FieldIn, cx: &mut Context<Self>) {
        if inp == self.inp { self.wake(cx); return; }
        if inp.frozen.is_some() { self.fade_at = None; }
        if inp.st != self.inp.st && !Self::still(cx) && inp.frozen.is_none() { self.from = self.colors_now(); self.fade_at = Some(Instant::now()); }
        if inp.st != self.inp.st && Self::still(cx) { self.fade_at = None; }
        self.inp = inp;
        cx.notify();
        self.wake(cx);
    }

    /// Asks for the next frame if the gate is open and none is asked for (his voice came, a change).
    pub fn wake(&mut self, cx: &mut Context<Self>) {
        if self.due || self.inp.frozen.is_some() || !moving(&self.gate(cx)) { return; }
        self.ask(cx);
    }

    fn ask(&mut self, cx: &mut Context<Self>) {
        self.due = true;
        RUNNING.with(|r| r.set(true));
        let every = Duration::from_secs_f32(1. / FPS);
        cx.spawn(async move |this, cx| {
            cx.background_executor().timer(every).await;
            let _ = this.update(cx, |this, cx| { this.due = false; this.frame(cx); });
        }).detach();
    }

    /// One frame: the level stepped, drawn, and the next asked for only while it moves.
    fn frame(&mut self, cx: &mut Context<Self>) {
        let now = Instant::now();
        let dt = self.last.map(|l| (now - l).as_secs_f32()).unwrap_or(1. / FPS);
        let g = self.gate(cx);
        let mut st = self.st.clone();
        st.step(dt, &g);
        if self.fade_at.is_some_and(|a| a.elapsed() >= FADE) { self.fade_at = None; }
        let changed = st != self.st;
        self.st = st;
        if changed { cx.notify(); }
        if self.inp.frozen.is_none() && moving(&self.gate(cx)) { self.last = Some(now); self.ask(cx); } else { self.last = None; RUNNING.with(|r| r.set(false)); }
    }
}

fn pt(x: f32, y: f32) -> Point<Pixels> { point(px(x), px(y)) }

fn stroke(window: &mut Window, pts: &[Point<Pixels>], closed: bool, width: f32, c: Hsla) {
    if pts.len() < 2 { return; }
    let mut pb = PathBuilder::stroke(px(width));
    pb.add_polygon(pts, closed);
    if let Ok(p) = pb.build() { window.paint_path(p, c); }
}

/// Where the cells sit (layoutCells): just outside the contour rings, never past the field's edges; on a short field
/// on the left and right arcs, 50 degrees either side of level, the right side first from the top.
pub fn cell_places(n: usize, w0: f32, h0: f32) -> Vec<(f32, f32)> {
    let outer = DISC_R + 6. + (contour_count(h0) - 1) as f32 * ring_gap(w0, h0) + 16.;
    let (mut rx, mut ry) = ((DISC_R + 30.).max((w0 / 2. - 26.).min(outer)), (DISC_R + 16.).max((h0 / 2. - 16.).min(outer)));
    let short = compact(h0);
    let (right, left) = (n.div_ceil(2), n - n.div_ceil(2));
    let side = 50f32.to_radians();
    if short { rx = (DISC_R + 30.).max((w0 / 2. - 26.).min(130.)); ry = (h0 / 2. - 16.).max(0.); }
    let side_at = |j: usize, m: usize| if m < 2 { 0. } else { -side + j as f32 * (2. * side) / (m - 1) as f32 };
    (0..n).map(|i| {
        let mut an = -PI / 2. + (i as f32 + 0.5) / n as f32 * TAU;
        if short { an = if i < right { side_at(i, right) } else { PI + side_at(i - right, left) }; }
        (w0 / 2. + an.cos() * rx, h0 / 2. + an.sin() * ry)
    }).collect()
}

/// A cell's two letters (letters): the first of two words, or the first two of one.
pub fn letters(name: &str) -> String {
    let clean: String = name.chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    let words: Vec<&str> = clean.split_whitespace().collect();
    let t: String = if words.len() > 1 { words[0].chars().take(1).chain(words[1].chars().take(1)).collect() } else { words.first().map(|w| w.chars().take(2).collect()).unwrap_or_else(|| "?".into()) };
    t.to_uppercase()
}

/// A cell's dot (CELL_DOT): None where it has none.
pub fn cell_dot(c: &Cell) -> Option<Hsla> {
    match c.kind {
        "needs" | "waiting" => Some(T::warn()),
        "working" | "running" => Some(T::ok()),
        "error" => Some(T::bad()),
        _ if c.service.is_some() => Some(T::ok()),
        _ => None,
    }
}

/// The strands and the contour rings (drawField), then the cells over them.
fn paint(b: Bounds<Pixels>, inp: &FieldIn, st: &FieldState, (ca, cb): (Hsla, Hsla), window: &mut Window, cx: &mut App) {
    let (w0, h0) = (f32::from(b.size.width), f32::from(b.size.height));
    if w0 < 40. || h0 < 40. { return; }
    let (ox, oy) = (f32::from(b.origin.x), f32::from(b.origin.y));
    let (cx0, cy0) = (ox + w0 / 2., oy + h0 / 2.);
    let places = cell_places(inp.cells.len(), w0, h0);
    // Strands: 1 px line_2, from the disc's edge to each cell.
    for &(x, y) in &places {
        let (dx, dy) = (x - w0 / 2., y - h0 / 2.);
        let d = (dx * dx + dy * dy).sqrt();
        if d < DISC_R + 4. { continue; }
        stroke(window, &[pt(cx0 + dx / d * DISC_R, cy0 + dy / d * DISC_R), pt(ox + x - dx / d * 12., oy + y - dy / d * 8.)], false, 1., T::line_2());
    }
    // Contours: circles at level 0, deformed by the shown level (the slow spin while thinking).
    let (gap, n) = (ring_gap(w0, h0), contour_count(h0));
    for k in 0..n {
        let fr = k as f32 / (n - 1) as f32;
        let base = DISC_R + 6. + k as f32 * gap;
        let amp = st.lvl * (3. + fr * fr * 22.);
        let col = mix(ca, cb, fr).opacity(0.55 - 0.43 * fr);
        let pts: Vec<Point<Pixels>> = (0..=96).map(|s| {
            let an = s as f32 / 96. * TAU;
            let sh = if amp < 0.05 { 0. } else { 0.55 * (an * 3. + st.t * 0.9 + fr * 1.2 + st.spin).sin() + 0.3 * (an * 5. - st.t * 0.7 + fr * 2.1 - st.spin).sin() + 0.15 * (an * 2. + st.t * 1.1).sin() };
            let rr = base + amp * sh;
            pt(cx0 + (an - PI / 2.).cos() * rr, cy0 + (an - PI / 2.).sin() * rr)
        }).collect();
        stroke(window, &pts, true, 1., col);
    }
    // The cells: 28 x 20, a line_2 edge, radius 6, bg2, two letters in mono 10 t2, the dot 6 at the top right.
    for (c, &(x, y)) in inp.cells.iter().zip(&places) {
        let cb0 = Bounds { origin: pt(ox + x - 14., oy + y - 10.), size: size(T::CRU_CELL_W, T::CRU_CELL_H) };
        window.paint_quad(fill(cb0, T::bg2()).corner_radii(T::CRV_CELL_R).border_widths(px(1.)).border_color(T::line_2()));
        let s = letters(&c.name);
        let run = TextRun { len: s.len(), font: Font { weight: T::W_500, ..font(T::MONO_DS) }, color: T::t2(), background_color: None, underline: None, strikethrough: None };
        let line = window.text_system().shape_line(s.into(), T::CRU_CELL_TEXT, &[run], None);
        let lw = f32::from(line.width);
        let _ = line.paint(pt(ox + x - lw / 2., oy + y - f32::from(T::CRU_CELL_TEXT) / 2.), T::CRU_CELL_TEXT, TextAlign::Left, None, window, cx);
        if let Some(dc) = cell_dot(c) {
            let r = f32::from(T::DOT_DS) / 2.;
            let (dx, dy) = (ox + x + 14. + 3. - r, oy + y - 10. - 3. + r);
            window.paint_quad(fill(Bounds { origin: pt(dx - r - 2., dy - r - 2.), size: size(px(2. * r + 4.), px(2. * r + 4.)) }, T::bg0()).corner_radii(px(r + 2.)));
            window.paint_quad(fill(Bounds { origin: pt(dx - r, dy - r), size: size(px(2. * r), px(2. * r)) }, dc).corner_radii(px(r)));
        }
    }
}

/// One usage ring (ringSvg): its arcs 3 wide, butt ends; the pace tick 2 wide in t1, 10 long across it.
fn paint_ring(c: Point<Pixels>, ring: &Ring, r: f32, window: &mut Window) {
    let (cx0, cy0) = (f32::from(c.x), f32::from(c.y));
    let at = |a: f32, rr: f32| { let q = (a - 90.).to_radians(); pt(cx0 + rr * q.cos(), cy0 + rr * q.sin()) };
    for a in &ring.arcs {
        let (a0, a1) = (a.a0 as f32, a.a1 as f32);
        if a1 - a0 < 0.05 { continue; }
        let col = match a.kind { Kind::Track => T::bg3(), Kind::Fill => T::t2(), Kind::Over(m) => w::over_colour(m) };
        let steps = ((a1 - a0) / 3.).ceil().max(2.) as usize;
        let pts: Vec<_> = (0..=steps).map(|s| at(a0 + (a1 - a0) * s as f32 / steps as f32, r)).collect();
        let mut pb = PathBuilder::stroke(px(3.));
        pb.add_polygon(&pts, false);
        if let Ok(p) = pb.build() { window.paint_path(p, col); }
    }
    if let Some(t) = ring.tick {
        stroke(window, &[at(t as f32, r - 5.), at(t as f32, r + 5.)], false, 2., T::t1());
    }
}

/// The disc (.crv-disc): 104 round in bg0 with a line edge, the two rings (the week at 46, the five hours at 38) and
/// the head 48 in the middle. A press opens the usage meters; its tooltip is the rings' words.
pub fn disc(rings: Option<&Rings>) -> Stateful<Div> {
    let rings = rings.cloned();
    let label: SharedString = rings.as_ref().map(|r| r.label.clone()).unwrap_or_default().into();
    div().id("cru-disc").relative().flex_none().size(px(2. * DISC_R)).rounded_full().bg(T::bg0()).border_1().border_color(T::line()).cursor_pointer()
        .child(canvas(|_, _, _| {}, move |b, _, window, _| if let Some(r) = &rings {
            let c = b.center();
            paint_ring(c, &r.week, 46., window);
            paint_ring(c, &r.five, 38., window);
        }).absolute().inset_0())
        .child(div().absolute().inset_0().flex().items_center().justify_center().child(w::brand_head(T::CRU_DISC_MARK)))
        .when(!label.is_empty(), |d| d.tooltip(w::tooltip(label.clone())).child(w::find::label_mark(label)))
}

impl Render for FieldView {
    fn render(&mut self, _window: &mut Window, _cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("cru-field");
        self.frames += 1;
        let (inp, st, cols) = (self.inp.clone(), self.shown(), self.colors_now());
        let rings = self.inp.rings.clone();
        div().id("cru-field").relative().size_full().overflow_hidden()
            .child(canvas(|_, _, _| {}, move |b, _, window, cx| paint(b, &inp, &st, cols, window, cx)).absolute().inset_0())
            .child(div().absolute().inset_0().flex().items_center().justify_center()
                // The rings open the usage dialog over her, its scrim over her too; she stays open under it (O5, the web's
                // usage sheet "is-over-cru").
                .child(disc(rings.as_ref()).on_click(|_, window, cx| {
                    if crundi_shell::usage_dlg::open_then(window, cx, |_| { crate::cru::with(|c| c.usage_over = false); crate::cru::render(); }) {
                        crate::cru::with(|c| c.usage_over = true);
                        crate::cru::render();
                    }
                })))
    }
}

#[cfg(test)]
mod tests {
    use super::{cell_places, colors, contour_count, letters, moving, ring_gap, FieldState, Gate};
    use crundi_theme::T;

    fn g(phase: &str) -> Gate<'_> { Gate { shown: true, phase, ..Default::default() } }

    #[test]
    fn the_gate_asks_for_frames_only_while_something_moves() {
        // Idle, asleep, waking, offline, a problem: still.
        for p in ["ended", "start", "waking", "offline", "problem", ""] { assert!(!moving(&g(p)), "{p}"); }
        // Listening to silence (the level fallen): still; to his voice: moving; the level still falling: moving.
        assert!(!moving(&g("listen")));
        assert!(!moving(&Gate { mic: 0.01, ..g("listen") }));
        assert!(moving(&Gate { mic: 0.3, ..g("listen") }));
        assert!(moving(&Gate { lvl: 0.2, ..g("listen") }));
        // Thinking, speaking: moving; speaking with no sound yet: as listening to silence.
        assert!(moving(&g("think")));
        assert!(moving(&Gate { speaking: true, ..g("speak") }));
        assert!(!moving(&g("speak")));
        // Hidden (the window, or nothing of hers on screen): never.
        for p in ["think", "speak", "listen"] { assert!(!moving(&Gate { shown: false, speaking: true, mic: 0.5, ..g(p) })); }
        // Reduced motion: still, but for the colours' cross-fade.
        for p in ["think", "speak", "listen"] { assert!(!moving(&Gate { still: true, speaking: true, mic: 0.5, ..g(p) })); }
        assert!(moving(&Gate { still: true, fading: true, ..g("ended") }));
        // The chat view: the mic's rings alone, with his voice or hers; thinking draws nothing there.
        let chat = |p| Gate { chat: true, ..g(p) };
        assert!(!moving(&chat("think")));
        assert!(!moving(&chat("ended")));
        assert!(!moving(&chat("listen")));
        assert!(moving(&Gate { mic: 0.3, ..chat("listen") }));
        assert!(moving(&Gate { speaking: true, ..chat("speak") }));
        assert!(!moving(&Gate { still: true, speaking: true, ..chat("speak") }));
        assert!(!moving(&Gate { fading: true, ..chat("ended") }));
    }

    #[test]
    fn the_level_settles_and_the_loop_stops() {
        let mut s = FieldState::default();
        let loud = Gate { mic: 0.6, ..g("listen") };
        for _ in 0..20 { s.step(1. / 30., &loud); }
        assert!(s.lvl > 0.55);
        let quiet = g("listen");
        let mut n = 0;
        while moving(&Gate { lvl: s.lvl, ..quiet }) { s.step(1. / 30., &quiet); n += 1; assert!(n < 200, "never settles"); }
        assert_eq!(s.lvl, 0.);
        // (Settled in about the web's time, a third of a second, not a frame count.)
        assert!(n <= 15, "{n} frames to settle");
        // Thinking spins; reduced motion holds the level at nothing and the clock still.
        let t0 = s.t;
        s.step(1. / 30., &g("think"));
        assert!(s.spin > 0. && s.t > t0);
        let t1 = s.t;
        s.step(1. / 30., &Gate { still: true, ..g("think") });
        assert_eq!((s.lvl, s.t), (0., t1));
    }

    #[test]
    fn contours_and_cells_as_the_web_places_them() {
        assert_eq!((contour_count(400.), contour_count(160.)), (12, 6));
        assert_eq!(ring_gap(400., 400.), 7.);
        assert_eq!((ring_gap(200., 160.), ring_gap(400., 300.)), (4., 7.));
        // A tall field: round the rings from the top; a short one: the side arcs, the right first.
        let p = cell_places(4, 400., 400.);
        assert!((p[0].0 - 200.).abs() > 1. && p[0].1 < 200.);
        let s = cell_places(4, 400., 160.);
        assert!(s[0].0 > 200. && s[1].0 > 200. && s[2].0 < 200. && s[3].0 < 200.);
        for (x, y) in p.iter().chain(&s) { assert!(*x > 0. && *x < 400. && *y >= 0. && *y <= 400.); }
        assert_eq!((letters("Crundi web"), letters("crundi"), letters("--"), letters("été plage")), ("CW".into(), "CR".into(), "?".into(), "ÉP".into()));
    }

    #[test]
    fn every_state_has_its_two_colours() {
        assert_eq!(colors("listen"), (T::cru_listen(), T::brand_1()));
        assert_eq!(colors("think"), (T::cru_think(), T::brand_2()));
        assert_eq!(colors("speak"), (T::cru_speak(), T::cru_listen()));
        assert_eq!(colors("problem"), (T::bad(), T::bad()));
    }
}
