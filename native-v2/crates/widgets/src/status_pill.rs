//! The connection's tones (the top bar's connection dot and word name them).

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum PillTone { Connected, Reconnecting, Offline, Disconnected, Neutral }
