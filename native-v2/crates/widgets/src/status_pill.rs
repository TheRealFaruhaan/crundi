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
