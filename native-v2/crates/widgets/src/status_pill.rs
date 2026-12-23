//! The top bar's status pills (the web's `.topbar .status-badge` and its
//! states, src/webapp-html.js): the connection badge (connected,
//! reconnecting, offline, disconnected), the Telegram badge ("tg: @bot" /
//! "tg: offline") and the usage badge ("updated … ago", `.usage-updated`).
//! Mono 12, a pill 3 by 10; a 6 px dot before the text: green (connected),
//! yellow and blinking (reconnecting: the web's reconnBlink, 1.2 s, only
//! while it shows, capped at T::ANIM_FPS), red (offline), red at 80%
//! (disconnected); the usage badge has its icon and no dot, slate, brighter
//! on hover. (The web's connected pulse, an endless ring, is left out: an
//! idle window draws no frames, ARCHITECTURE.md rule 6.)
//! `status_badge` (lib.rs) stays as it was.

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum PillTone { Connected, Reconnecting, Offline, Disconnected, Neutral }

/// Retired: DS › Pill, mono, with its status dot (connected `ok`,
/// reconnecting `warn` and live while it shows, offline `bad`, disconnected
/// `bad` at 80%); the usage badge its icon, no dot, brighter on hover. The
/// shell's `conn_dot` takes its place in round 3.
pub fn status_pill(id: impl Into<ElementId>, icon: Option<IconName>, label: impl Into<SharedString>, tone: PillTone) -> Stateful<Div> {
    let d = crate::pill_box(id).gap(px(6.)).font_family(T::MONO_DS);
    let d = match tone {
        PillTone::Connected => d.child(crate::status_dot("ok", false)),
        PillTone::Offline => d.child(crate::status_dot("bad", false)),
        PillTone::Disconnected => d.child(div().flex().opacity(0.8).child(crate::status_dot("bad", false))),
        PillTone::Reconnecting => d.child(crate::status_dot("warn", true)),
        PillTone::Neutral => d.cursor_pointer().hover(|d| d.text_color(T::t1())),
    };
    d.when_some(icon, |d, i| d.child(crate::icon(i, T::IC_ROW))).child(label.into())
}
