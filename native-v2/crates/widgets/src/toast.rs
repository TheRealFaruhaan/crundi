//! The toast (DS › Toast; the web's `CrundiToast.show(text, kind)`): one
//! short message that comes and goes, a result's icon before its words. It
//! fades in over T::FAST, shows for 3.5 s and fades out (capped at
//! T::ANIM_FPS, drawn only while it shows). One at a time: a new one takes
//! the place of the one on show. It takes no click. Drawn once, over the
//! window, by the ask layer (the shell draws that), where it covers no
//! control (crundi-toast.js `place`: as low as it can, in the middle, then
//! at the right, then at the left; the controls are the shared ones' marks).

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use std::time::Duration;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Toast { Info, Error, Success }

const SHOW: Duration = Duration::from_millis(3500);
/// DS's --t-fast.
const FADE: Duration = T::FAST;

struct On { text: SharedString, kind: Toast, n: u64, leaving: bool, at: Option<Point<Pixels>> }

/// The toast's layer: the one on show.
#[derive(Default)]
pub struct ToastLayer { on: Option<On>, n: u64 }

struct Host(Entity<ToastLayer>);
impl Global for Host {}

/// The window's toast layer (made the first time).
pub fn toast_layer(cx: &mut App) -> Entity<ToastLayer> {
    if let Some(h) = cx.try_global::<Host>() { return h.0.clone(); }
    let e = cx.new(|_| ToastLayer::default());
    cx.set_global(Host(e.clone()));
    e
}

/// Show `text` (replacing the toast on show).
pub fn show(cx: &mut App, text: SharedString, kind: Toast) {
    let l = toast_layer(cx);
    l.update(cx, |l, cx| {
        l.n += 1;
        let n = l.n;
        l.on = Some(On { text, kind, n, leaving: false, at: None });
        cx.notify();
        cx.spawn(async move |me, cx| {
            cx.background_executor().timer(SHOW).await;
            let _ = me.update(cx, |l, cx| if let Some(o) = l.on.as_mut().filter(|o| o.n == n) { o.leaving = true; cx.notify(); });
            cx.background_executor().timer(FADE).await;
            let _ = me.update(cx, |l, cx| if l.on.as_ref().is_some_and(|o| o.n == n) { l.on = None; cx.notify(); });
        }).detach();
    });
}

/// Take it down at once.
pub fn clear(cx: &mut App) {
    if let Some(h) = cx.try_global::<Host>().map(|h| h.0.clone()) { h.update(cx, |l, cx| if l.on.take().is_some() { cx.notify(); }); }
}

/// crundi-toast.js: the window's edge it keeps, the step it looks up by, the
/// air round a control.
const EDGE: f32 = 16.;
const STEP: f32 = 12.;
const AIR: f32 = 6.;

/// Where a box of `bw` by `bh` covers the least of `list` ([left, top,
/// right, bottom, weight]), from the bottom up: in the middle, then at the
/// right, then at the left (crundi-toast.js `place`). Pure.
pub fn place(w: f32, h: f32, bw: f32, bh: f32, list: &[[f32; 5]]) -> (f32, f32) {
    let xs = [((w - bw) / 2.).round(), w - bw - EDGE, EDGE];
    let mut best: Option<(f32, f32, f32)> = None;
    let mut y = h - bh - EDGE;
    while y >= EDGE {
        for x0 in xs {
            let x = x0.max(8.);
            let sum: f32 = list.iter().filter(|c| c[0] < x + bw && c[2] > x && c[1] < y + bh && c[3] > y).map(|c| c[4]).sum();
            if sum == 0. { return (x, y); }
            if best.is_none_or(|b| sum < b.2) { best = Some((x, y, sum)); }
        }
        y -= STEP;
    }
    best.map(|b| (b.0, b.1)).unwrap_or((xs[0].max(8.), EDGE))
}

impl Render for ToastLayer {
    fn render(&mut self, window: &mut Window, _cx: &mut Context<Self>) -> impl IntoElement {
        let vp = window.viewport_size();
        let max_w = T::TOAST_MAX_W.min(vp.width - T::S_4 * 2.);
        // Its place where it covers no control, looked for once as it shows
        // (the controls' marks as they were last laid out): its size from its
        // words, the controls with air round them, a button heavier than a
        // pane-high row.
        if let Some(o) = self.on.as_mut().filter(|o| o.at.is_none()) {
            let font = window.text_style().font();
            let run = TextRun { len: o.text.len(), font, color: T::t1(), background_color: None, underline: None, strikethrough: None };
            let words = window.text_system().shape_line(o.text.clone(), T::TX, &[run], None).width;
            let icon = if o.kind == Toast::Info { px(0.) } else { T::IC + T::S_2 };
            let pad = T::S_3 * 2. + px(2.);
            let inner = max_w - pad - icon;
            let lines = (f32::from(words) / f32::from(inner).max(1.)).ceil().max(1.);
            let bw = f32::from((words.min(inner) + icon + pad).ceil());
            let bh = f32::from(T::TX) * 1.5 * lines + f32::from(T::S_2 * 2. + px(2.));
            let list: Vec<[f32; 5]> = crate::find::controls(window).into_iter().map(|b| {
                let (l, t, r, btm) = (f32::from(b.left()), f32::from(b.top()), f32::from(b.right()), f32::from(b.bottom()));
                [l - AIR, t - AIR, r + AIR, btm + AIR, if btm - t < 200. { 20. } else { 1. }]
            }).collect();
            let (x, y) = place(f32::from(vp.width), f32::from(vp.height), bw, bh, &list);
            o.at = Some(point(px(x), px(y)));
        }
        let Some(o) = self.on.as_ref() else { return div().into_any_element() };
        // DS › Toast: `bg2`, a `line_2` edge all round, radius 8, 8 × 12, the
        // float shadow, 13/1.5 `t1`, at most 420; a result's 14 icon first
        // (check `ok`, alert-circle `bad`), no coloured edge. It takes no
        // click: nothing under it stops working while it shows.
        let icon = match o.kind { Toast::Success => Some((IconName::Check, T::ok())), Toast::Error => Some((IconName::CircleAlert, T::bad())), Toast::Info => None };
        let card = div().id(("toast", o.n as usize)).flex().items_start().gap(T::S_2).max_w(max_w)
            .bg(T::bg2()).border_1().border_color(T::line_2()).rounded(T::R_CTL).shadow(T::shadow_float())
            .px(T::S_3).py(T::S_2).text_size(T::TX).line_height(relative(1.5)).text_color(T::t1())
            .when_some(icon, |d, (i, c)| d.child(div().flex().flex_none().mt(px(3.)).text_color(c).child(crate::icon(i, T::IC))))
            .child(div().min_w_0().child(o.text.clone()));
        let leaving = o.leaving;
        let anim = Animation::new(FADE).with_max_fps(T::ANIM_FPS);
        let key = ("toast-in", (o.n * 2 + leaving as u64) as usize);
        let moving = card.with_animation(key, anim, move |d, t| d.opacity(if leaving { 1. - t } else { t }));
        deferred(anchored().position(o.at.unwrap_or(point(T::S_4, T::S_4))).child(moving))
            .with_priority(3).into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::{place, show, toast_layer, Toast, FADE, SHOW};

    /// crundi-toast.js place: the bottom middle when it is free; else the
    /// right, the left, higher up; else where it covers the least.
    #[test]
    fn its_place_covers_no_control() {
        assert_eq!(place(1000., 800., 200., 40., &[]), (400., 744.));
        let mid = [400., 700., 600., 800., 20.];
        assert_eq!(place(1000., 800., 200., 40., &[mid]), (784., 744.));
        let bottom = [0., 700., 1000., 800., 20.];
        assert_eq!(place(1000., 800., 200., 40., &[bottom]), (400., 660.));
        // Covered everywhere: the least weight.
        let all = [0., 0., 1000., 800., 1.];
        assert_eq!(place(1000., 800., 200., 40., &[all]), (400., 744.));
    }
    use std::time::Duration;

    #[gpui::test]
    fn one_toast_at_a_time(cx: &mut gpui::TestAppContext) {
        let on = |cx: &mut gpui::TestAppContext| cx.update(|cx| toast_layer(cx).read(cx).on.as_ref().map(|o| o.text.to_string()));
        cx.update(|cx| show(cx, "Saved".into(), Toast::Success));
        cx.executor().advance_clock(Duration::from_secs(2));
        cx.update(|cx| show(cx, "Renamed".into(), Toast::Info));
        assert_eq!(on(cx).as_deref(), Some("Renamed"), "a new one takes the place of the one on show");
        // The first one's time runs out: the second stays.
        cx.executor().advance_clock(Duration::from_millis(1700));
        assert_eq!(on(cx).as_deref(), Some("Renamed"));
        cx.executor().advance_clock(SHOW + FADE);
        assert_eq!(on(cx), None, "and goes after its own 3.5 s");
    }
}
