//! A slider (the web's `<input type=range>` with `accent-color`: the
//! factory run's replay bar): a thin track, the part up to the value in the
//! accent, a round thumb. A press on the track sets the value there and a
//! drag follows the pointer (even past the track's ends) until the button is
//! let go; `step` rounds the value. Theme tokens only; an id for its hover
//! (the thumb brightens). Added by Planning (Factories, F92).

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

/// `value` in `min..=max`, rounded to `step` (0: any). `on_change` hears each
/// new value (only when it changes) while pressed or dragged.
pub fn slider(id: impl Into<ElementId>, min: f32, max: f32, step: f32, value: f32, disabled: bool, on_change: impl Fn(f32, &mut Window, &mut App) + 'static) -> Stateful<Div> {
    let id: ElementId = id.into();
    let share = share_of(min, max, value);
    let on_change: Rc<dyn Fn(f32, &mut Window, &mut App)> = Rc::new(on_change);
    let input = pointer(id.clone(), min, max, step, value, disabled, px(0.), on_change);
    let group: SharedString = format!("slider-{id}").into();
    div().id(id).group(group.clone()).relative().flex().flex_1().min_w_0().h(T::SP_16).items_center()
        .when(!disabled, |d| d.cursor_pointer()).when(disabled, |d| d.opacity(0.45))
        .child(div().absolute().left_0().right_0().h(T::SP_4).rounded(T::R_PILL).bg(T::bg_tertiary()))
        .child(div().absolute().left_0().h(T::SP_4).rounded(T::R_PILL).bg(T::accent()).w(relative(share)))
        .child(div().absolute().left(relative(share)).ml(-T::SP_6).size(T::SP_12).rounded(T::R_PILL).bg(T::accent())
            .group_hover(group, |d| d.bg(T::accent_hover())))
        .child(input)
}

/// DS's range (the slider's look, docs/design-system.md: track 4 `bg3`, the
/// part up to the value `t2` when `fill`, knob 16 `t1`), 24 high; disabled
/// at 40%. With `focus`, the keys move it as a browser's range: Left and
/// Down a `step`, Right and Up a `step` on, Page Down and Up a tenth, Home
/// and End to its ends; its ring after a key. The crop's zoom has no fill.
#[allow(clippy::too_many_arguments)]
pub fn range(id: impl Into<ElementId>, min: f32, max: f32, step: f32, value: f32, fill: bool, disabled: bool, focus: Option<(&FocusHandle, &Window)>,
    on_change: impl Fn(f32, &mut Window, &mut App) + 'static) -> Stateful<Div> {
    let id: ElementId = id.into();
    let share = share_of(min, max, value);
    let on_change: Rc<dyn Fn(f32, &mut Window, &mut App)> = Rc::new(on_change);
    let knob = T::RANGE_KNOB;
    let input = pointer(id.clone(), min, max, step, value, disabled, knob / 2., on_change.clone());
    let d = div().id(id).relative().flex().flex_1().min_w_0().h(T::H_PILL).items_center().rounded(T::R_PILL)
        .when(!disabled, |d| d.cursor_pointer()).when(disabled, |d| d.opacity(T::O_OFF))
        // The knob's centre runs from half a knob in at each end, as a browser's.
        .child(div().absolute().left_0().right_0().h(T::RANGE_TRACK).rounded(T::RANGE_TRACK / 2.).bg(T::bg3()))
        .when(fill, |d| d.child(div().absolute().left_0().w(knob).h(T::RANGE_TRACK).rounded(T::RANGE_TRACK / 2.).bg(T::t2()))
            .child(div().absolute().left(knob / 2.).right(knob / 2.).h(T::RANGE_TRACK).child(div().h_full().w(relative(share)).bg(T::t2()))))
        .child(div().absolute().left_0().right(knob).h(knob)
            .child(div().absolute().left(relative(share)).size(knob).rounded_full().bg(T::t1())))
        .child(input);
    match focus {
        Some((f, window)) if !disabled => {
            let span = (max - min).max(f32::EPSILON);
            let st = if step > 0.0 { step } else { span / 100.0 };
            crate::looks::key_focus(d, f, T::R_PILL, window).on_key_down(move |e: &KeyDownEvent, w, cx| {
                let v = match e.keystroke.key.as_str() {
                    "left" | "down" => value - st,
                    "right" | "up" => value + st,
                    "pagedown" => value - span / 10.0,
                    "pageup" => value + span / 10.0,
                    "home" => min,
                    "end" => max,
                    _ => return,
                }.clamp(min, max);
                cx.stop_propagation();
                if v != value { on_change(v, w, cx); }
            })
        }
        _ => d,
    }
}

fn share_of(min: f32, max: f32, value: f32) -> f32 { ((value - min) / (max - min).max(f32::EPSILON)).clamp(0.0, 1.0) }

/// The pointer's part: a hitbox over the track; while pressed, the window's
/// moves and the release (so a drag past the ends keeps following).
/// `inset`: where the value's ends sit in from the track's (half a knob on a
/// range, as a browser's).
fn pointer(key: ElementId, min: f32, max: f32, step: f32, value: f32, disabled: bool, inset: Pixels, on_change: Rc<dyn Fn(f32, &mut Window, &mut App)>) -> impl IntoElement {
    let span = (max - min).max(f32::EPSILON);
    let pick = move |x: Pixels, b: Bounds<Pixels>| -> f32 {
        let f = (f32::from(x - b.origin.x - inset) / f32::from(b.size.width - inset * 2.).max(1.0)).clamp(0.0, 1.0);
        let v = min + f * span;
        if step > 0.0 { (min + ((v - min) / step).round() * step).clamp(min, max) } else { v }
    };
    canvas(
        move |b, window, cx| {
            let drag = window.use_keyed_state(key.clone(), cx, |_, _| false);
            (window.insert_hitbox(b, HitboxBehavior::Normal), drag)
        },
        move |b, (hit, drag), window, _cx| {
            if disabled { return; }
            let last = Rc::new(std::cell::Cell::new(value));
            { let (drag, on, last) = (drag.clone(), on_change.clone(), last.clone());
                window.on_mouse_event(move |e: &MouseDownEvent, phase, window, cx| {
                    if phase != DispatchPhase::Bubble || e.button != MouseButton::Left || !hit.is_hovered(window) { return; }
                    drag.update(cx, |d, _| *d = true);
                    let v = pick(e.position.x, b);
                    if v != last.get() { last.set(v); on(v, window, cx); }
                    cx.stop_propagation();
                }); }
            { let (drag, on, last) = (drag.clone(), on_change.clone(), last.clone());
                window.on_mouse_event(move |e: &MouseMoveEvent, phase, window, cx| {
                    if phase != DispatchPhase::Bubble || !*drag.read(cx) { return; }
                    if e.pressed_button != Some(MouseButton::Left) { drag.update(cx, |d, _| *d = false); return; }
                    let v = pick(e.position.x, b);
                    if v != last.get() { last.set(v); on(v, window, cx); }
                }); }
            window.on_mouse_event(move |e: &MouseUpEvent, phase, _, cx| {
                if phase == DispatchPhase::Bubble && e.button == MouseButton::Left && *drag.read(cx) { drag.update(cx, |d, _| *d = false); }
            });
        },
    ).absolute().top_0().left_0().size_full()
}
