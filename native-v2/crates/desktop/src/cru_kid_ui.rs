//! The kid screen (crundi-voice.js .cv-ov.kid): over the whole window, the
//! sky-to-sun background, big type, the big mic and mute, replies in speech
//! bubbles, the grown-ups' lock and its PIN pad, the break scene. Kid mode's
//! phases and words stay in cru.rs and cru_kid.rs; this reads them.
//!
//! Drawn from Cru's screen's copy (cru_ui.rs, rule 1); the mic moves a frame
//! at a time only while the screen is open and shows it (CruScreen::next_frame).

use crate::cru_ui::{paste_files, CruScreen};
use crate::{cru, cru_kid};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

/// The kid screen's own state.
#[derive(Clone, PartialEq, Default)]
pub(crate) struct Kid { pub paused: bool, pub muted: bool, pub pin: bool, pub pin_len: usize, pub pin_err: String }

/// The kid screen's mic (drawLiquid with KID_PALETTE): the phase's bright
/// colour, the accent and the ask violet over the same deep layers, a sky glow.
fn kid_mic_look(tone: &str, phase: &str, t: f32) -> w::MicLook {
    let first: Hsla = match phase { "think" => T::kid_think(), "speak" => T::kid_speak(), "waking" => T::kid_start(), "ended" => T::text_muted(), _ => T::kid_listen() };
    let dim = if tone == "offline" || phase == "waking" { 0.72 + 0.28 * (t * 2.8).sin() } else if phase == "ended" { 0.45 } else { 1. };
    w::MicLook { layers: [(first, T::cru_deep_blue()), (T::accent(), T::cru_deep_indigo()), (T::cru_violet(), T::cru_deep_violet())], glow: T::sky(), dim }
}

/// Cru thinking on the kid screen: three indigo dots that bob together
/// (.cv-reply.think::after, cvkdots: 1 s, .35 → 1 and up 5px).
fn kid_dots() -> AnyElement {
    let dots = || div().flex().gap(T::KID_DOTS_GAP).h(T::KID_DOTS_H).items_center().children((0..3).map(|_| div().size(T::KID_DOT).rounded_full().bg(T::accent())));
    div().id("kid-dots").min_w(T::KID_DOTS_W).child(dots().with_animation("kid-dots", Animation::new(std::time::Duration::from_secs(1)).repeat().with_max_fps(T::ANIM_FPS),
        |d, t| { let k = (1. - (std::f32::consts::TAU * t).cos()) / 2.; d.opacity(0.35 + 0.65 * k).mt(px(-T::KID_DOTS_RISE * k)) })).into_any_element()
}

/// The kid screen (crundi-voice.js .cv-ov.kid), drawn by Cru's screen while kid mode is on.
pub fn view(this: &mut CruScreen, window: &mut Window, cx: &mut Context<CruScreen>) -> AnyElement {
    let c = this.copy.clone();
    let (phase, reply, heard) = (c.phase.clone(), c.reply.clone(), if c.interim.is_empty() { c.heard.clone() } else { c.interim.clone() });
    let Kid { paused, muted, pin, pin_len: _, pin_err } = c.kid.clone().unwrap_or_default();
    let screen = this.screen_panel(false, true, false);
    let has_screen = screen.is_some();
    let top = div().flex().items_center().px(T::SP_24).pt(T::SP_16)
        .child(div().id("kid-wordmark").child(w::cru_mark_kid()))
        .child(div().flex_1())
        // The grown-ups' lock (.cv-ov.kid .cv-lock): 30px round, indigo, calm (.45) until hovered (.9).
        .child(div().id("kid-lock").flex().flex_none().items_center().justify_center().size(T::KID_LOCK).rounded_full().cursor_pointer()
            .text_color(T::accent()).text_size(T::ICON_LG).opacity(0.45).hover(|s| s.opacity(0.9))
            .child(IconName::Lock).child(w::find::label_mark("Grown-ups")).tooltip(w::tooltip("Grown-ups"))
            .on_click(|_, _, cx| { cx.stop_propagation(); cru_kid::pin_open() }));
    let mut words = div().flex().flex_col().items_center().gap(T::SP_8).px(T::SP_24).w_full();
    if !heard.is_empty() {
        words = words.child(div().flex().w_full().max_w(T::KID_BUBBLE_W).justify_end()
            .child(div().px(T::SP_20).py(T::SP_10).rounded(T::R_PILL).bg(T::kid_heard_bg()).text_color(T::kid_heard()).text_size(T::KID_HEARD).font_weight(T::W_BOLD).child(heard)));
    }
    if !reply.is_empty() || phase == "think" {
        words = words.child(div().flex().flex_col().max_w(T::KID_BUBBLE_W).px(T::SP_24).py(T::SP_16).rounded(T::KID_REPLY_R).bg(T::white())
            .text_color(T::kid_text()).text_size(T::KID_REPLY).font_weight(T::W_BOLD).shadow_md()
            .when(phase == "think" && !reply.is_empty(), |d| d.child(div().text_size(T::TEXT_16).text_color(T::kid_wait()).child("Wait for me!")))
            .child(if phase == "think" && reply.is_empty() { kid_dots() } else { div().child(reply).into_any_element() }));
    }
    // What went wrong or what to know, in amber (.cv-ov.kid .cv-note).
    let note = if c.unavailable.is_empty() { c.notice.clone() } else { c.unavailable.clone() };
    if !note.is_empty() {
        words = words.child(div().id("kid-note").max_w(T::KID_BUBBLE_W).text_center().text_size(T::TEXT_14).text_color(T::kid_note()).child(note));
    }
    // The liquid mic, as the grown-ups' (.cv-ov.kid .cv-mic: clamp(110px, 15vmin, 170px)).
    let t = this.start.elapsed().as_secs_f32();
    let ms = t as f64 * 1000.;
    let level = if phase == "listen" && !muted { this.level } else { 0. };
    this.liquid.step(ms, level, phase == "listen" && !muted);
    let un = !c.unavailable.is_empty();
    let vp = window.viewport_size();
    let vmin = f32::from(vp.width.min(vp.height)) / 100.;
    let mic_box = px((vmin * 15.).clamp(110., f32::from(T::KID_MIC_MAX)));
    let mic = w::liquid_mic("kid-mic", &this.liquid, kid_mic_look(cru::tone(&phase, un), if un { "ended" } else { &phase }, t), t, ms, mic_box, if phase == "speak" { "Stop talking" } else { "Talk" })
        .on_click(|_, _, _| cru::mic());
    // Mute (.cv-mute): white with the indigo icon, a pale red while muted; a flat shadow under it.
    let flat = BoxShadow { color: T::kid_btn_shadow(), offset: point(px(0.), T::KID_BTN_DROP), blur_radius: px(0.), spread_radius: px(0.), inset: false };
    let mute = w::round_solid("kid-mute", if muted { IconName::MicOff } else { IconName::Mic }, T::KID_BTN, T::ICON_XL,
        if muted { T::kid_mute_on() } else { T::white() }, if muted { T::kid_mute_on_fg() } else { T::kid_button() }, Some(flat.clone()))
        .tooltip(w::tooltip(if muted { "Turn the microphone back on" } else { "Mute the microphone" }))
        .on_click(|_, _, _| cru_kid::mute());
    // Moving only through the one gate (cru_field::moving): his voice, she thinks or speaks.
    let gate = crate::cru_field::Gate { shown: !crate::ctx::hidden(), still: cx.reduce_motion(), phase: &phase, speaking: phase == "speak", mic: level, lvl: level, ..Default::default() };
    if crate::cru_field::moving(&gate) { this.next_frame(window, cx); }
    // The keyboard button (.cv-ov.kid .cv-kbb): white with the indigo icon, indigo while on.
    let kb = c.keyboard;
    let kbb = w::round_solid("kid-kb", IconName::Keyboard, T::KID_BTN, T::KID_BTN_ICON, if kb { T::kid_button() } else { T::white() }, if kb { T::white() } else { T::kid_button() }, Some(flat))
        .tooltip(w::tooltip(if kb { "Back to voice" } else { "Keyboard mode: type to Cru, no microphone" }))
        .on_click(cx.listener(move |this, _, window, cx| { cru::kid_keyboard(!kb); if !kb { this.focus_box(window, cx); } else { window.focus(&this.focus, cx); } }));
    let bottom = if kb {
        // Kid keyboard mode (.cv-ov.kid.kb): the button, a big friendly typing box, a 64px send.
        let send = w::round_solid("kid-send", IconName::Send, T::KID_BTN, T::ICON_XL, T::accent(), T::white(), None).tooltip(w::tooltip("Send"))
            .on_click(cx.listener(|this, _, window, cx| {
                let Some(input) = this.input.clone() else { return };
                let t = input.read(cx).value().to_string();
                input.update(cx, |s, cx| s.set_value("", window, cx));
                cru::utter(&t, true);
                this.focus_box(window, cx);
            }));
        let boxed = this.input.as_ref().map(|i| {
            let fh = i.read(cx).focus_handle(cx);
            w::text_box(&fh, w::message_box(i, 1.).bg(T::white()).border_3().border_color(T::kid_type_border()).rounded(T::KID_TYPE_R).px(T::KID_TYPE_PAD_X).py(T::KID_TYPE_PAD_Y)
                .text_color(T::kid_text()).text_size(T::KID_TYPE_TEXT).font_weight(T::W_BOLD).font_family(T::KID_FONT).on_paste(paste_files), window, cx)
        });
        div().flex().items_center().gap(T::SP_12).px(T::SP_24).pt(T::KID_TYPE_TOP).pb(T::SP_20).child(kbb).child(div().flex_1().min_w_0().children(boxed)).child(send)
    } else {
        div().relative().flex().items_center().justify_center().py(T::SP_20).child(mic)
            .child(div().absolute().left(T::SP_24).child(kbb))
            .child(div().absolute().right(T::SP_24).child(mute))
    };
    let mut root = div().id("kid-screen").absolute().inset_0().flex().flex_col()
        .bg(linear_gradient(175., linear_color_stop(T::kid_sky(), 0.), linear_color_stop(T::kid_sun(), 1.)))
        .text_color(T::kid_text())
        .track_focus(&this.focus)
        .on_key_down(|e: &KeyDownEvent, _, cx| if cru_kid::pin_shown() && e.keystroke.key == "escape" { cx.stop_propagation(); })
        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
        .child(top)
        .when_some(screen, |d, s| d.child(div().flex().flex_col().flex_1().min_h_0().px(T::SP_24).child(s)))
        .when(!has_screen, |d| d.child(div().flex_1()))
        .child(words)
        .child(bottom);
    // A video playing: "Talk to Cru" pauses it, and Cru listens (.cv-talk).
    if c.video {
        root = root.child(div().absolute().left_0().right_0().bottom(T::KID_TALK_BOTTOM).flex().justify_center()
            .child(w::kid_pill("kid-talk", "Talk to Cru")
                .on_click(|_, _, cx| { cx.stop_propagation(); crate::cru_screen::talk_over_video(); })));
    }
    if paused {
        root = root.child(div().absolute().inset_0().flex().flex_col().items_center().justify_center().gap(T::SP_12).bg(T::kid_break())
            .text_color(T::kid_break_text()).text_size(T::KID_TEXT).font_weight(T::W_BOLD)
            .child(div().text_size(T::KID_MIC_ICON).child(IconName::Sun)).child("Break time! See you soon."));
    }
    if pin {
        // The grown-ups' PIN pad (crundi-voice.js .cv-pin): over the kid screen, a
        // click beside the box closes it; Esc does nothing (Electron blocks it).
        let look = w::PinLook { key_w: T::KID_KEY, key_h: T::KID_PIN_KEY_H, gap: T::SP_10, radius: T::R_BUBBLE, bg: T::kid_pin_key(), hover: None, edge: T::border(), fg: T::text(), text: T::TEXT_20, icons: false };
        root = root.child(div().id("kid-pin").absolute().inset_0().flex().items_center().justify_center().bg(T::kid_pin_scrim())
            .on_click(|_, _, _| cru_kid::pin_close())
            .child(div().id("kid-pin-box").flex().flex_col().gap(T::SP_12).items_center().text_color(T::text())
                .on_click(|_, _, cx| cx.stop_propagation())
                .child(div().text_size(T::TEXT_14).text_color(T::text_secondary()).child("Grown-ups: enter the PIN to leave kid mode"))
                .children(this.pin_in.as_ref().map(|i| div().id("kid-pin-in").child(w::input(i).w(T::KID_PIN_IN_W).text_center().rounded(T::R_BUBBLE)
                    .bg(T::kid_pin_key()).border_color(T::border()).text_color(T::text()).text_size(T::KID_PIN_IN_TEXT).font_family(T::MONO))))
                .child(w::pin_pad("kid-pin-key", look, |k, _, _| cru_kid::pin_key(k)))
                .child(div().min_h(T::PCL_ERR_H).text_size(T::TEXT_13).text_color(T::red()).child(pin_err))));
    }
    root.into_any_element()
}
