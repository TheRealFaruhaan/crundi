//! The people at work: a small dot that breathes and a clock beside it, each a leaf of its own over the drawing, so a
//! second passing draws one figure and the dot's breath one dot. They are placed only while their card is in view and
//! its people are at work: out of view, or done, nothing of them runs.

use super::draw::{state_at, CLOCK_W};
use super::sizes as z;
use crundi_core::driver::rendered;
use crundi_core::flow::live::work_time;
use crundi_core::flow::model::Rect;
use crundi_theme::T;
use gpui::*;
use std::time::Duration;

/// The breathing dot (DS › Status dot, live), at the canvas's zoom.
pub struct Pulse { zoom: f32 }
impl Pulse {
    pub fn new(zoom: f32) -> Self { Pulse { zoom } }
    fn zoom(&mut self, to: f32, cx: &mut Context<Self>) { if self.zoom != to { self.zoom = to; cx.notify(); } }
}
impl Render for Pulse {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        rendered("canvas-dot");
        div().size(px(z::DOT * self.zoom)).rounded_full().bg(T::ok())
            .with_animation("canvas-dot", Animation::new(Duration::from_millis(T::LIVE_MS)).repeat().with_max_fps(T::ANIM_FPS), |d, t| {
                let k = (1.0 - (std::f32::consts::TAU * t).cos()) / 2.0;
                d.opacity(1.0 - 0.65 * k)
            })
    }
}

/// How long since: "0:38", once a second while it is drawn.
pub struct Clock { since: i64, size: f32, color: Hsla, next: Option<Task<()>> }
impl Clock {
    pub fn new(since: i64, size: f32, color: Hsla) -> Self { Clock { since, size, color, next: None } }
    pub fn set(&mut self, since: i64, size: f32, cx: &mut Context<Self>) { if (self.since, self.size) != (since, size) { self.since = since; self.size = size; cx.notify(); } }
}
impl Render for Clock {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("canvas-clock");
        let now = chrono::Utc::now().timestamp_millis();
        // The next second: asked for by being drawn, so a clock out of view stops by itself.
        let left = 1000 - (now - self.since).rem_euclid(1000);
        self.next = Some(cx.spawn(async move |me, cx| { cx.background_executor().timer(Duration::from_millis(left as u64 + 5)).await; let _ = me.update(cx, |_, cx| cx.notify()); }));
        div().size_full().flex().items_center().justify_end().whitespace_nowrap().font_family(T::MONO_DS).text_size(px(self.size)).line_height(relative(1.)).text_color(self.color).child(work_time(now - self.since))
    }
}

/// One card's dot and clock.
pub struct Mark { pub dot: Option<Entity<Pulse>>, pub clock: Option<Entity<Clock>> }

impl Mark {
    /// What this card needs now.
    pub fn sync(&mut self, moving: bool, since: Option<i64>, zoom: f32, cx: &mut App) {
        match (&self.dot, moving) { (None, true) => self.dot = Some(cx.new(|_| Pulse::new(zoom))), (Some(_), false) => self.dot = None, (Some(d), true) => d.update(cx, |d, cx| d.zoom(zoom, cx)), _ => {} }
        let size = z::CLOCK.0 * zoom;
        match (&self.clock, since.filter(|_| size >= z::WORDS_MIN)) {
            (_, None) => self.clock = None,
            (None, Some(s)) => self.clock = Some(cx.new(|_| Clock::new(s, size, T::t2()))),
            (Some(c), Some(s)) => c.update(cx, |c, cx| c.set(s, size, cx)),
        }
    }

    /// Placed on its card, whose corner is at (x, y) on the canvas.
    pub fn place(&self, (x, y): (f32, f32), card: &Rect, closed: bool, zoom: f32, window: &Window) -> Vec<AnyElement> {
        let snap = |v: f32| { let s = window.scale_factor().max(1.0); px((v * s).round() / s) };
        let ((dx, dy), (cx_, cy)) = state_at(card.w as f32, closed);
        let mut out = vec![];
        if let Some(d) = &self.dot {
            let s = px(z::DOT * zoom);
            out.push(d.clone().cached(StyleRefinement::default().absolute().left(snap(x + dx * zoom)).top(snap(y + dy * zoom)).size(s)).into_any_element());
        }
        if let Some(c) = &self.clock {
            let (w, h) = (CLOCK_W * zoom, z::CLOCK.1 * zoom);
            out.push(c.clone().cached(StyleRefinement::default().absolute().left(snap(x + cx_ * zoom - w)).top(snap(y + cy * zoom - h / 2.0)).w(px(w)).h(px(h))).into_any_element());
        }
        out
    }
}
