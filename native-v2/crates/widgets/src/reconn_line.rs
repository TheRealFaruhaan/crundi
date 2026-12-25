//! DS › Reconnect line (ds.css `.ds-reconn`): 2 high at the foot of the top
//! bar (or of a page's header), laid over its bottom edge. Reconnecting, a
//! 30% `warn` segment sweeps across in 1.4 s, for as long as it lasts (the
//! one loop, at the animation frame cap, and only while it is drawn);
//! offline it is still `bad`; back, it is `ok` and fades once in 1.6 s, then
//! stops (the caller hides it after). Nothing else moves.

use crundi_theme::T;
use gpui::*;
use std::time::Duration;

/// The line's state.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Reconn { Busy, Off, Back }

/// The line, to put last in a `relative` bar. `id` keys its animation: give
/// a new one each time the connection comes back, so the fade runs again.
pub fn reconn_line(id: impl Into<ElementId>, r: Reconn) -> AnyElement {
    let line = div().absolute().left_0().right_0().bottom(-px(1.)).h(T::RECONN_H).overflow_hidden();
    match r {
        Reconn::Off => line.bg(T::bad()).into_any_element(),
        Reconn::Back => line.bg(T::ok())
            .with_animation(id, Animation::new(Duration::from_millis(T::RECONN_BACK_MS)).with_easing(T::ease).with_max_fps(T::ANIM_FPS),
                |d, t| d.opacity(1. - t))
            .into_any_element(),
        Reconn::Busy => {
            let w = T::RECONN_SWEEP;
            line.child(div().absolute().top_0().bottom_0().w(relative(w)).bg(T::warn())
                .with_animation(id, Animation::new(Duration::from_millis(T::RECONN_SWEEP_MS)).repeat().with_easing(T::ease).with_max_fps(T::ANIM_FPS),
                    // ds-sweep: from one width left of the start to 334% of its width on.
                    move |d, t| d.left(relative(-w + t * w * 4.34))))
                .into_any_element()
        }
    }
}

/// The line held still at a moment `t` of its loop or fade (the gallery's
/// picture of it; "held at its start" as the web's own page).
pub fn reconn_still(r: Reconn, t: f32) -> AnyElement {
    let line = div().absolute().left_0().right_0().bottom(-px(1.)).h(T::RECONN_H).overflow_hidden();
    let w = T::RECONN_SWEEP;
    match r {
        Reconn::Off => line.bg(T::bad()).into_any_element(),
        Reconn::Back => line.bg(T::ok()).opacity(1. - T::ease(t)).into_any_element(),
        Reconn::Busy => line.child(div().absolute().top_0().bottom_0().w(relative(w)).bg(T::warn()).left(relative(-w + T::ease(t) * w * 4.34))).into_any_element(),
    }
}
