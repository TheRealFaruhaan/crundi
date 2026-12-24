//! Cru's bar (crundi-voice.js markup .crv-bot, micControls, holdStart, holdEnd, micRings; cru.css .crv-bot,
//! .crv-mic; redesign-8-3.md 6.3, C7, C8): the mic in the middle, 56 round in the state's two colours with two soft
//! rings 6 and 12 out that follow the level.
//!
//! - A tap is as today (wake, stop her talking, listen again).
//! - Held 350 ms it listens while held: the hint says "Listening while held: let go to send, slide away to cancel";
//!   80 px away "Let go to cancel" in `bad`. Let go sends 700 ms after (ptt_up); slid away, Esc, the pointer out of
//!   the window or the window losing the focus drop it. Keyboard mode and kid mode: a tap only.
//!
//! A leaf of its own: its rings move with the field's level (it observes `FieldView`, which asks for frames only
//! through the one gate); the rest of the bar is Cru's screen's.

use crate::cru;
use crate::cru_field::FieldView;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::time::Duration;

/// A press on the mic: where, held yet, slid away.
#[derive(Clone, Copy)]
struct Press { at: Point<Pixels>, on: bool, off: bool, n: u64 }

pub struct MicView {
    field: Entity<FieldView>,
    press: Option<Press>,
    n: u64,
    /// Keyboard or kid mode: a tap only.
    tap_only: bool,
    win: Option<AnyWindowHandle>,
    /// What the field gave it last (its colours, phase, state and level): a field frame that changes none redraws nothing here.
    look: Option<((Hsla, Hsla), String, String, f32)>,
    /// The mic takes the keys when Cru opens (the web's focusIn): Enter or Space taps it; its ring shows while the
    /// last input was a key (.crv-mic:focus-visible).
    pub(crate) focus: FocusHandle,
    _subs: Vec<Subscription>,
}

/// What the mic draws from the field.
fn look_of(f: &FieldView) -> ((Hsla, Hsla), String, String, f32) {
    let l = if f.inp.phase == "listen" || f.inp.phase == "speak" { f.shown().lvl } else { 0. };
    (f.colors_now(), f.inp.phase.clone(), f.inp.st.clone(), l)
}

impl MicView {
    pub fn new(field: Entity<FieldView>, cx: &mut Context<Self>) -> Self {
        let sub = cx.observe(&field, |this: &mut Self, f, cx| {
            let look = Some(look_of(f.read(cx)));
            if look != this.look { this.look = look; cx.notify(); }
        });
        MicView { field, press: None, n: 0, tap_only: false, win: None, look: None, focus: cx.focus_handle().tab_index(0).tab_stop(true), _subs: vec![sub] }
    }

    pub fn set_tap_only(&mut self, on: bool) { self.tap_only = on; }

    /// Held now (the screen's Esc cancels it).
    pub fn held(&self) -> bool { self.press.is_some_and(|p| p.on) }

    /// Let go, or given up (`cancelled`): a short press is a tap; a hold sends, or drops what was heard.
    pub fn end(&mut self, cancelled: bool, cx: &mut Context<Self>) {
        let Some(p) = self.press.take() else { return };
        cx.notify();
        if !p.on { if !cancelled { cru::mic(); } return; }
        cru::hold_end(cancelled || p.off);
    }

    fn down(&mut self, at: Point<Pixels>, window: &mut Window, cx: &mut Context<Self>) {
        self.n += 1;
        let n = self.n;
        self.press = Some(Press { at, on: false, off: false, n });
        cx.notify();
        if self.tap_only { return; }
        cx.spawn_in(window, async move |this, cx| {
            cx.background_executor().timer(Duration::from_millis(T::CRV_HOLD_MS)).await;
            let _ = this.update(cx, |this, cx| if let Some(p) = this.press.as_mut().filter(|p| p.n == n && !p.on) {
                p.on = true;
                cru::hold_start();
                cx.notify();
            });
        }).detach();
    }

    fn moved(&mut self, at: Point<Pixels>, out: bool, cx: &mut Context<Self>) {
        let Some(p) = self.press.as_mut().filter(|p| p.on) else { return };
        let d = ((f32::from(at.x) - f32::from(p.at.x)).powi(2) + (f32::from(at.y) - f32::from(p.at.y)).powi(2)).sqrt();
        let off = out || d > f32::from(T::CRV_SLIDE);
        if off != p.off { p.off = off; cru::hold_words(off); cx.notify(); }
    }
}

/// The mic's two colours as the gradient's ends (radial-gradient at 34% 28%: A with a fifth of white, to B).
fn face((a, b): (Hsla, Hsla)) -> Background {
    let hi = { let x = a.to_rgb(); Hsla::from(Rgba { r: x.r * 0.78 + 0.22, g: x.g * 0.78 + 0.22, b: x.b * 0.78 + 0.22, a: 1. }) };
    linear_gradient(150., linear_color_stop(hi, 0.), linear_color_stop(b, 0.72))
}

impl Render for MicView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("cru-mic");
        let (cols, phase, st, l) = look_of(self.field.read(cx));
        let (pressed, held) = (self.press.is_some(), self.held() && !self.press.is_some_and(|p| p.off));
        let asleep = matches!(phase.as_str(), "ended" | "offline");
        let tip = if phase == "speak" { "Stop talking" } else if asleep { "Wake Cru" } else { "Talk" };
        let m = f32::from(T::CRV_MIC);
        let ring = |out: Pixels, k: f32, a: f32| {
            let s = (m + 2. * f32::from(out)) * if l > 0.004 { 1. + l * k } else { 1. };
            div().absolute().left(px((m - s) / 2.)).top(px((m - s) / 2.)).size(px(s)).rounded_full().bg(cols.0.opacity(a))
        };
        // While held, the pointer anywhere in the window: a move slides, a let go ends, leaving the window slides away.
        let watch = self.press.is_some().then(|| {
            let me = cx.entity().downgrade();
            canvas(|_, _, _| {}, move |_, _, window, _| {
                let me2 = me.clone();
                window.on_mouse_event(move |e: &MouseMoveEvent, ph, window, cx| if ph == DispatchPhase::Capture {
                    let vp = window.viewport_size();
                    let out = e.position.x < px(0.) || e.position.y < px(0.) || e.position.x > vp.width || e.position.y > vp.height;
                    let _ = me2.update(cx, |this, cx| this.moved(e.position, out, cx));
                });
                let me3 = me.clone();
                window.on_mouse_event(move |e: &MouseUpEvent, ph, _, cx| if ph == DispatchPhase::Capture && e.button == MouseButton::Left {
                    let _ = me3.update(cx, |this, cx| this.end(false, cx));
                });
                let me4 = me.clone();
                window.on_mouse_event(move |_: &MouseExitEvent, ph, _, cx| if ph == DispatchPhase::Capture {
                    let _ = me4.update(cx, |this, cx| this.moved(point(px(-1e4), px(-1e4)), true, cx));
                });
            }).absolute().size_0()
        });
        // The window losing the focus while held lets it go, cancelled (watched once per window).
        if self.win != Some(window.window_handle()) {
            self.win = Some(window.window_handle());
            self._subs.truncate(1);
            self._subs.push(cx.observe_window_activation(window, |this, window, cx| if !window.is_window_active() && this.press.is_some() { this.end(true, cx); }));
            // (A cached view: its ring follows the focus by these.)
            self._subs.push(cx.on_focus(&self.focus, window, |_, _, cx| cx.notify()));
            self._subs.push(cx.on_blur(&self.focus, window, |_, _, cx| cx.notify()));
        }
        let ring_on = self.focus.is_focused(window) && window.last_input_was_keyboard();
        div().id("cru-mic").relative().flex_none().size(T::CRV_MIC).cursor_pointer().track_focus(&self.focus)
            .when(st == "problem", |d| d.opacity(T::O_OFF))
            .when(ring_on, |d| d.child(div().absolute().left(-T::CRV_MIC_FOCUS).top(-T::CRV_MIC_FOCUS).size(T::CRV_MIC + T::CRV_MIC_FOCUS * 2.)
                .rounded_full().border_2().border_color(T::accent())))
            .child(ring(T::CRV_MIC_R2, 0.32, 0.07))
            .child(ring(T::CRV_MIC_R1, 0.18, if held { 0.22 } else { 0.12 }))
            .child(div().absolute().inset_0().rounded_full().bg(face(cols)).flex().items_center().justify_center()
                .when(pressed, |d| d.p(px(1.)))
                .text_color(gpui::white()).child(w::icon(IconName::Mic, T::CRV_MIC_ICON)))
            .children(watch)
            .child(w::find::label_mark(tip))
            .tooltip(w::tooltip(tip))
            .on_mouse_down(MouseButton::Left, cx.listener(|this, e: &MouseDownEvent, window, cx| { cx.stop_propagation(); cru::panel_pressed(); this.down(e.position, window, cx); }))
            .on_key_down(cx.listener(|this, e: &KeyDownEvent, _, cx| if matches!(e.keystroke.key.as_str(), "enter" | "space") && !e.keystroke.modifiers.modified() && this.press.is_none() {
                cx.stop_propagation();
                cru::mic();
            }))
    }
}
