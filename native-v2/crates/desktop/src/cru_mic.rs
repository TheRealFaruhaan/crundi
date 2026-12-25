//! Cru's microphone and her voice socket (docs/build/redesign-8-3.md 3.1).
//!
//! One socket at a time, /api/voice/listen: with the microphone, or in
//! keyboard mode (`?keyboard=1`) for what it carries while nobody speaks.
//! It brings everything the server sends Cru there (voice::Msg for the
//! words, voice::Event for the rest: `report`, `update`, `screen`,
//! `game-command`, `kid`, `say`, `speaker`, `speech`, `settings`); the
//! second socket cru_screen.rs held beside it is gone, so the server never
//! believes a voice screen is open after Cru has closed (5.3), and a message
//! is never taken twice. Its read timeout is set for plain and TLS streams
//! alike (voiceio.rs), so a closed Cru lets go of it at once.

use crate::ctx as kit;
use crundi_core::{voice, voiceio};
use std::collections::VecDeque;
use std::sync::{mpsc, Arc, Mutex};

/// The sound a running microphone keeps for a handover (5.4 step 2).
pub const KEEP_MS: usize = 1500;

/// The wake worker's microphone as Cru can take it: its last 1.5 s, and,
/// once taken, where its blocks go instead of the spotter.
pub struct Tap { rate: u32, ring: VecDeque<f32>, to: Option<mpsc::Sender<Vec<f32>>>, handed: bool }

impl Tap {
    pub fn new(rate: u32) -> Tap { Tap { rate, ring: VecDeque::new(), to: None, handed: false } }
    /// Cru has it: the spotter hears nothing more, and the worker's stop no longer ends it.
    pub fn handed(&self) -> bool { self.handed }
    /// A block heard. False: taken and then let go (Cru's socket ended), so the device closes.
    pub fn hear(&mut self, b: &[f32]) -> bool {
        if let Some(to) = &self.to { return to.send(b.to_vec()).is_ok(); }
        if self.handed { return false; }
        self.ring.extend(b.iter().copied());
        let keep = self.rate as usize * KEEP_MS / 1000;
        if self.ring.len() > keep { self.ring.drain(..self.ring.len() - keep); }
        true
    }
    /// Hand it over: its kept sound (if `keep`) and its blocks from now on.
    fn take(&mut self, keep: bool) -> Option<voiceio::Given> {
        if self.handed { return None; }
        let (tx, rx) = mpsc::channel();
        self.to = Some(tx);
        self.handed = true;
        let kept: Vec<f32> = if keep { self.ring.drain(..).collect() } else { self.ring.clear(); vec![] };
        Some(voiceio::Given { rate: self.rate, kept, rx })
    }
}

/// The wake worker's running microphone, while it runs.
static WAKE_MIC: Mutex<Option<Arc<Mutex<Tap>>>> = Mutex::new(None);

/// The wake worker's microphone started: Cru may take it.
pub fn wake_mic(tap: Arc<Mutex<Tap>>) { *WAKE_MIC.lock().unwrap_or_else(|p| p.into_inner()) = Some(tap); }

/// That microphone ended (only it: a newer worker's stays).
pub fn wake_mic_ended(tap: &Arc<Mutex<Tap>>) {
    let mut w = WAKE_MIC.lock().unwrap_or_else(|p| p.into_inner());
    if w.as_ref().is_some_and(|t| Arc::ptr_eq(t, tap)) { *w = None; }
}

/// The wake worker's own device, still running, for Cru: no second
/// capture, no cold start. `keep`: with the last 1.5 s ("Hey Cru": the
/// words said right after it); else from now (the mark, push to talk).
pub fn take_from_wake(keep: bool) -> Option<voiceio::Given> {
    let t = WAKE_MIC.lock().unwrap_or_else(|p| p.into_inner()).take()?;
    let g = t.lock().unwrap_or_else(|p| p.into_inner()).take(keep);
    g
}

/// Cru closed: the wake worker goes on, with a microphone of its own (it
/// starts again now, not at its next look).
pub fn give_back() { crate::wake::resume(); }

/// A chat's recorder or a widget's mic field has the microphone: hovering
/// the mark does not open Cru (which would take it), and the wake word waits.
pub fn elsewhere() -> bool { voiceio::mic::holder().is_some_and(|w| w != voiceio::mic::Who::Cru) }

/// How Cru listens.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Listen { Mic, Keyboard }

/// The one voice socket; dropped, it closes (and the microphone is given back).
pub struct VoiceSocket { pub how: Listen, io: voiceio::Listen, _mic: Option<voiceio::mic::Hold> }

impl VoiceSocket {
    pub fn send(&self, c: voiceio::Ctl) { self.io.send(c) }
    pub fn mic(&self) -> bool { self.how == Listen::Mic }
}

/// The socket's address: the microphone's (16 kHz linear PCM) or keyboard mode's, with the client's tag.
pub fn url(base: &str, token: &str, how: Listen) -> String {
    match how {
        Listen::Mic => voice::listen_url(base, token),
        Listen::Keyboard => {
            let ws = base.replacen("https://", "wss://", 1).replacen("http://", "ws://", 1);
            format!("{ws}/api/voice/listen?keyboard=1&token={token}{}", crundi_core::api::client_param())
        }
    }
}

/// Open the socket (`how`): the words and its state to `on`, Cru's own
/// messages to `events`, both on the socket's thread. `given`: a running
/// microphone to use (take_from_wake) instead of opening one. With the
/// microphone it takes the client's one (voiceio::mic) first: `lost` hears
/// who took it after. None when signed out.
pub fn listen(how: Listen, given: Option<voiceio::Given>, on: impl Fn(voiceio::Ev) + Send + Sync + 'static, events: impl Fn(voice::Event) + Send + 'static, lost: impl Fn(voiceio::mic::Who) + Send + 'static) -> Option<VoiceSocket> {
    let c = kit::get();
    let api = c.api?;
    let mic = (how == Listen::Mic).then(|| voiceio::mic::take(voiceio::mic::Who::Cru, lost));
    let base = c.base;
    let url = move || api.fresh_access().ok().map(|t| url(&base, &t, how));
    let io = match (how, given) {
        (Listen::Mic, Some(g)) => voiceio::Listen::start_given(url, g, on, events),
        (how, _) => voiceio::Listen::start_with(url, how == Listen::Mic, on, events),
    };
    Some(VoiceSocket { how, io, _mic: mic })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_wake_microphone_keeps_its_last_second_and_a_half_and_is_handed_over_once() {
        let mut t = Tap::new(1000);
        for _ in 0..4 { assert!(t.hear(&[0.5; 1000])); }
        assert!(t.hear(&[1.0; 100]));
        let g = t.take(true).expect("handed over");
        assert_eq!(g.kept.len(), 1500, "1.5 s at 1 kHz");
        assert_eq!(g.kept.last(), Some(&1.0));
        assert!(t.handed() && t.take(true).is_none(), "never to two");
        assert!(t.hear(&[0.2; 10]));
        assert_eq!(g.rx.try_recv().ok().map(|b| b.len()), Some(10), "its blocks go to Cru now");
        drop(g);
        assert!(!t.hear(&[0.2; 10]), "Cru let go: the device closes");
        let mut m = Tap::new(1000);
        m.hear(&[0.5; 800]);
        assert!(m.take(false).unwrap().kept.is_empty(), "the mark and push to talk take it from now");
    }

    #[test]
    fn one_address_for_each_way_to_listen() {
        let tag = crundi_core::api::client_param();
        assert_eq!(url("https://h", "T", Listen::Mic), format!("wss://h/api/voice/listen?encoding=linear16&sample_rate=16000&token=T{tag}"));
        assert_eq!(url("http://127.0.0.1:4770", "T", Listen::Keyboard), format!("ws://127.0.0.1:4770/api/voice/listen?keyboard=1&token=T{tag}"));
    }
}
