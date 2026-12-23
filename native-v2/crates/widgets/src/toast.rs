//! The toast (DS › Toast; the web's `CrundiToast.show(text, kind)`): one
//! short message that comes and goes, a result's icon before its words. It
//! fades in over T::FAST, shows for 3.5 s and fades out (capped at
//! T::ANIM_FPS, drawn only while it shows). One at a time: a new one takes
//! the place of the one on show. It takes no click. Drawn once, over the
//! window, by the ask layer (the shell draws that).

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use std::time::Duration;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Toast { Info, Error, Success }

const SHOW: Duration = Duration::from_millis(3500);
/// DS's --t-fast.
const FADE: Duration = T::FAST;

struct On { text: SharedString, kind: Toast, n: u64, leaving: bool }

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
        l.on = Some(On { text, kind, n, leaving: false });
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
            .child(div().min_w_0().child(o.text.clone()));
        let leaving = o.leaving;
        let anim = Animation::new(FADE).with_max_fps(T::ANIM_FPS);
        let key = ("toast-in", (o.n * 2 + leaving as u64) as usize);
        let moving = card.with_animation(key, anim, move |d, t| d.opacity(if leaving { 1. - t } else { t }));
        // Under the top bar at the right, where no control of the page's own
        // stands on the PC client's frame (the web looks for a free spot among
        // the page's controls; GPUI keeps where controls are to itself).
        deferred(anchored().position(point(vp.width - T::S_4, T::TOPBAR_H + T::S_3)).anchor(Anchor::TopRight).child(moving))
            .with_priority(3).into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::{show, toast_layer, Toast, FADE, SHOW};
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
