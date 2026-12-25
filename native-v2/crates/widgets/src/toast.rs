//! The toast (DS › Toast; the web's `CrundiToast.show(text, kind)`): one
//! short message that comes and goes, a result's icon before its words. It
//! fades in over T::FAST, shows for 3.5 s and fades out (capped at
//! T::ANIM_FPS, drawn only while it shows). One at a time: a new one takes
//! the place of the one on show. It takes no click. Drawn once, over the
//! window, by the ask layer (the shell draws that).
//!
//! Its place (crundi-toast.js): where it covers no control, as low as it
//! can, in the middle, then at the right, then at the left (`place`, the
//! web's, with its numbers). Looked for when it shows and again in every
//! frame drawn while it shows (a dialog that opened, a control drawn under
//! it, the window resized): it moves only when it then covers a control or
//! no longer fits. The controls are the find marks of that frame
//! (`find::controls`), read in the toast's own prepaint, which comes after
//! the page's, the dialogs' and floating Cru's (its layer is over theirs), with
//! its own measured size. No timer and no frame of its own: the web looks
//! again after a click or a change of the page; here the frame that shows
//! the change is the look.

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use std::{cell::Cell, rc::Rc, time::Duration};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Toast { Info, Error, Success }

const SHOW: Duration = Duration::from_millis(3500);
/// DS's --t-fast.
const FADE: Duration = T::FAST;

struct On { text: SharedString, kind: Toast, n: u64, leaving: bool }

/// The toast's layer: the one on show, and where it stands (its top left;
/// none until its first frame).
#[derive(Default)]
pub struct ToastLayer { on: Option<On>, n: u64, at: Rc<Cell<Option<Point<Pixels>>>> }

/// The toast layer of the window being drawn or updated now (made the
/// first time; one for each window, win.rs).
pub fn toast_layer(cx: &mut App) -> Entity<ToastLayer> {
    crate::win::get_or(crate::win::slot_now(cx), cx, |_, cx| cx.new(|_| ToastLayer::default()))
}

/// A toast shows in the window being updated now.
pub fn showing(cx: &App) -> bool {
    crate::win::get::<ToastLayer>(crate::win::slot_now(cx), cx).is_some_and(|l| l.read(cx).on.is_some())
}

/// Show `text` (replacing the toast on show), in the window being updated
/// now; outside any window (an answer from the server), in the main one.
pub fn show(cx: &mut App, text: SharedString, kind: Toast) { show_in(crate::win::slot_now(cx), cx, text, kind) }

/// Show `text` over `slot`'s window.
pub fn show_in(slot: crate::win::Slot, cx: &mut App, text: SharedString, kind: Toast) {
    let l = crate::win::get_or(slot, cx, |_, cx| cx.new(|_| ToastLayer::default()));
    l.update(cx, |l, cx| {
        l.n += 1;
        let n = l.n;
        l.on = Some(On { text, kind, n, leaving: false });
        // Looked for again: its own size, not the last one's place.
        l.at.set(None);
        cx.notify();
        cx.spawn(async move |me, cx| {
            cx.background_executor().timer(SHOW).await;
            let _ = me.update(cx, |l, cx| if let Some(o) = l.on.as_mut().filter(|o| o.n == n) { o.leaving = true; cx.notify(); });
            cx.background_executor().timer(FADE).await;
            let _ = me.update(cx, |l, cx| if l.on.as_ref().is_some_and(|o| o.n == n) { l.on = None; cx.notify(); });
        }).detach();
    });
}

/// Take it down at once (the window being updated now).
pub fn clear(cx: &mut App) { clear_in(crate::win::slot_now(cx), cx) }

/// Take `slot`'s down at once.
pub fn clear_in(slot: crate::win::Slot, cx: &mut App) {
    if let Some(h) = crate::win::get::<ToastLayer>(slot, cx) { h.update(cx, |l, cx| if l.on.take().is_some() { cx.notify(); }); }
}

impl Render for ToastLayer {
    fn render(&mut self, window: &mut Window, _cx: &mut Context<Self>) -> impl IntoElement {
        let Some(o) = self.on.as_ref() else { return div().into_any_element() };
        let vp = window.viewport_size();
        // DS › Toast: `bg2`, a `line_2` edge all round, radius 8, 8 × 12, the
        // float shadow, 13/1.5 `t1`, at most 420; a result's 14 icon first
        // (check `ok`, alert-circle `bad`), no coloured edge. It takes no
        // click: nothing under it stops working while it shows.
        let icon = match o.kind { Toast::Success => Some((IconName::Check, T::ok())), Toast::Error => Some((IconName::CircleAlert, T::bad())), Toast::Info => None };
        let max_w = T::TOAST_MAX_W.min(vp.width - T::S_4 * 2.);
        let card = div().id(("toast", o.n as usize)).flex().items_start().gap(T::S_2).max_w(max_w)
            .bg(T::bg2()).border_1().border_color(T::line_2()).rounded(T::R_CTL).shadow(T::shadow_float())
            .px(T::S_3).py(T::S_2).text_size(T::TX).line_height(relative(1.5)).text_color(T::t1())
            .when_some(icon, |d, (i, c)| d.child(div().flex().flex_none().mt(px(3.)).text_color(c).child(crate::icon(i, T::IC))))
            .child(div().relative().min_w_0().child(o.text.clone()).child(crate::find::own_mark(o.text.clone())));
        let leaving = o.leaving;
        let anim = Animation::new(FADE).with_max_fps(T::ANIM_FPS);
        let key = ("toast-in", (o.n * 2 + leaving as u64) as usize);
        let moving = card.with_animation(key, anim, move |d, t| d.opacity(if leaving { 1. - t } else { t }));
        // Over floating Cru (3), under the PC lock (5): the web's 2000 between her 1900 and the lock's 8990.
        deferred(Placed { child: moving.into_any_element(), at: self.at.clone() }).with_priority(4).into_any_element()
    }
}

/// From the window's edges (EDGE), the step looked at upwards (STEP), the air
/// kept round a control (AIR): crundi-toast.js's.
const EDGE: f32 = 16.;
const STEP: f32 = 12.;
const AIR: f32 = 6.;

/// One thing not to cover: left, top, right, bottom, and how much covering
/// it costs (a control 20; a row or a field of text as large as a pane 1).
pub type Keep = [f32; 5];

/// The controls of the frame as `place` takes them: with their air, a
/// control under 200 high costs 20, one as large as a pane 1.
pub fn keeps(controls: &[Bounds<Pixels>]) -> Vec<Keep> {
    controls.iter().map(|b| {
        let (l, t, w, h) = (f32::from(b.origin.x), f32::from(b.origin.y), f32::from(b.size.width), f32::from(b.size.height));
        [l - AIR, t - AIR, l + w + AIR, t + h + AIR, if h < 200. { 20. } else { 1. }]
    }).collect()
}

fn covers(c: &Keep, x: f32, y: f32, bw: f32, bh: f32) -> bool { c[0] < x + bw && c[2] > x && c[1] < y + bh && c[3] > y }

/// Where a box of `bw` by `bh` covers the least in a window of `w` by `h`,
/// from the bottom up: the middle, the right, the left (crundi-toast.js
/// `place`, the same numbers and the same answers).
pub fn place(w: f32, h: f32, bw: f32, bh: f32, list: &[Keep]) -> (f32, f32) {
    let xs = [((w - bw) / 2.).round(), w - bw - EDGE, EDGE];
    let mut best: Option<(f32, f32, f32)> = None;
    let mut y = h - bh - EDGE;
    while y >= EDGE {
        for x in xs {
            let x = x.max(8.);
            let sum: f32 = list.iter().filter(|c| covers(c, x, y, bw, bh)).map(|c| c[4]).sum();
            if sum == 0. { return (x, y); }
            if best.is_none_or(|b| sum < b.2) { best = Some((x, y, sum)); }
        }
        y -= STEP;
    }
    best.map(|b| (b.0, b.1)).unwrap_or((xs[0].max(8.), EDGE))
}

/// Whether it may stay at `at`: whole in the window and over no control.
fn stays(at: (f32, f32), w: f32, h: f32, bw: f32, bh: f32, list: &[Keep]) -> bool {
    at.0 + bw <= w && at.1 + bh <= h && !list.iter().any(|c| covers(c, at.0, at.1, bw, bh))
}

/// The toast, laid out at its own size and set where `place` says, in its
/// prepaint (after the page's: the controls are this frame's).
struct Placed { child: AnyElement, at: Rc<Cell<Option<Point<Pixels>>>> }

impl IntoElement for Placed {
    type Element = Self;
    fn into_element(self) -> Self { self }
}

impl Element for Placed {
    type RequestLayoutState = LayoutId;
    type PrepaintState = ();
    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static core::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, LayoutId) {
        let child = self.child.request_layout(window, cx);
        let st = Style { position: Position::Absolute, display: Display::Flex, ..Style::default() };
        (window.request_layout(st, [child], cx), child)
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, _: Bounds<Pixels>, child: &mut LayoutId, window: &mut Window, cx: &mut App) {
        let b = window.layout_bounds(*child);
        let vp = window.viewport_size();
        let (w, h, bw, bh) = (f32::from(vp.width), f32::from(vp.height), f32::from(b.size.width), f32::from(b.size.height));
        let list = keeps(&crate::find::controls(window));
        let p = match self.at.get() {
            Some(p) if stays((f32::from(p.x), f32::from(p.y)), w, h, bw, bh, &list) => p,
            _ => { let (x, y) = place(w, h, bw, bh, &list); point(px(x), px(y)) }
        };
        self.at.set(Some(p));
        let off = p - b.origin;
        window.with_element_offset(point(off.x.round(), off.y.round()), |window| self.child.prepaint(window, cx));
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, _: Bounds<Pixels>, _: &mut LayoutId, _: &mut (), window: &mut Window, cx: &mut App) {
        self.child.paint(window, cx);
    }
}

#[cfg(test)]
mod tests {
    use super::{place, show, stays, toast_layer, Toast, FADE, SHOW};

    /// The web's own cases (scripts/test-files-ui.mjs, F126): free, it
    /// stands low in the middle; over a control, beside it or above it.
    #[test]
    fn it_stands_where_the_webs_does() {
        assert_eq!(place(1000., 800., 200., 40., &[]), (400., 744.));
        let (x, y) = place(1000., 800., 200., 40., &[[300., 700., 700., 800., 20.]]);
        assert!(y + 40. <= 700. || x >= 700. || x + 200. <= 300., "beside or over what must not be covered: {x},{y}");
        assert_eq!((x, y), (784., 744.), "the right, still as low as it can");
        // Both sides taken too: up, in the middle first.
        let (x, y) = place(1000., 800., 200., 40., &[[0., 700., 1000., 800., 20.]]);
        assert_eq!((x, y), (400., 660.));
        // At 960 with a dialog's foot across the middle: the right of it.
        let (x, y) = place(960., 700., 260., 37., &[[280., 600., 680., 660., 20.]]);
        assert_eq!((x, y), (684., 647.));
        // Nowhere free: the least covered, a pane's text (1) before a control (20).
        let (x, _) = place(400., 100., 200., 40., &[[0., 0., 150., 100., 20.], [150., 0., 400., 100., 1.]]);
        assert_eq!(x, 184.);
        // A narrow window: never closer than 8 to its left.
        assert_eq!(place(150., 300., 200., 40., &[]).0, 8.);
    }

    /// It moves only when it covers a control or no longer fits.
    #[test]
    fn it_stays_until_it_covers_a_control() {
        assert!(stays((400., 744.), 1000., 800., 200., 40., &[]));
        assert!(!stays((400., 744.), 1000., 800., 200., 40., &[[500., 740., 520., 760., 20.]]));
        assert!(!stays((400., 744.), 560., 800., 200., 40., &[]), "the window grew narrower");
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
