//! When Git asks the server (docs/build/redesign-8-4a.md section 5; the web's
//! "the poll" in app/vendor/crundi-git.js).
//!
//! - One request at a time: asked again meanwhile, it asks once more after.
//! - A timer of 8 s after each answer, armed only while one of Git's screens
//!   is on show (git/seen.rs) and Crundi's window is the active one. Hidden,
//!   nothing ticks. Shown, or the window come back to: at once.
//! - The server's "git" events and Git's own writes ask at once too.
//!
//! These are the rules alone, with no GPUI and no server; git/store.rs asks.

use std::time::Duration;

pub const EVERY: Duration = Duration::from_secs(8);

/// What to do next.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Next { Nothing, Ask, Arm }

/// Who asks when. It holds no timer: `armed` is there to be told from.
#[derive(Default)]
pub struct Asker {
    /// Git is on screen; Crundi's window is the active one.
    pub shown: bool,
    pub active: bool,
    asking: bool,
    again: bool,
    /// Another project, or signed out: an answer asked for before then is dropped.
    turn: u64,
}

impl Asker {
    pub fn polls(&self) -> bool { self.shown && self.active }

    /// Something asks. The turn of the question to send, or None: one is on its way, and another follows it.
    pub fn start(&mut self) -> Option<u64> {
        if self.asking { self.again = true; return None; }
        self.asking = true;
        Some(self.turn)
    }

    /// Its answer came. None: it is late, and changes nothing.
    pub fn ended(&mut self, turn: u64) -> Option<Next> {
        if turn != self.turn { return None; }
        self.asking = false;
        Some(if std::mem::take(&mut self.again) { Next::Ask } else if self.polls() { Next::Arm } else { Next::Nothing })
    }

    /// Whether it is on screen and the window active, as they are now. Shown, or come back to: it asks at once (the
    /// answer already on its way will do).
    pub fn see(&mut self, shown: bool, active: bool) -> Next {
        let back = shown && (!self.shown || (active && !self.active));
        (self.shown, self.active) = (shown, active);
        if back && !self.asking { Next::Ask } else { Next::Nothing }
    }

    pub fn reset(&mut self) { *self = Asker { shown: self.shown, active: self.active, turn: self.turn + 1, ..Default::default() }; }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_at_a_time_and_only_on_screen() {
        let mut a = Asker::default();
        let t = a.start().unwrap();
        assert_eq!(a.see(true, true), Next::Nothing, "the answer on its way will do");
        assert_eq!((a.start(), a.start()), (None, None));
        assert_eq!(a.ended(t), Some(Next::Ask), "asked for meanwhile: once more, not twice");
        let t = a.start().unwrap();
        assert_eq!(a.ended(t), Some(Next::Arm));
        assert_eq!(a.see(true, false), Next::Nothing);
        assert_eq!(a.see(true, true), Next::Ask, "the window come back to");
        a.see(false, true);
        let t = a.start().unwrap();
        assert_eq!(a.ended(t), Some(Next::Nothing), "not on screen: no timer");
        assert_eq!(a.see(true, false), Next::Ask, "shown");
        let t = a.start().unwrap();
        a.reset();
        assert_eq!(a.ended(t), None, "another project's answer is late");
        assert!(a.start().is_some(), "and holds nobody up");
    }
}
