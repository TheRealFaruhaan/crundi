//! Cru's messages, one at a time (docs/build/redesign-8-3.md 5.2; the web's
//! report, tell, canTell, whenQuiet and nextReport in crundi-voice.js).
//!
//! A message comes from /ws (`voice-report`, Cru closed) or from the voice
//! socket (`report`, Cru open). Messages carry no id: each one that arrives
//! is one message, in the order they arrive; the server sends to the voice
//! screen or to the PC app, never both, so a message is doubled only by a
//! second listener of ours (cru_mic.rs keeps one socket).
//!
//! Pure but for what it answers (`Out`): Cru opens (`Open`), or a message is
//! told (`Tell`, said or shown). cru.rs reads the screen's state into `Now`,
//! acts on the answers, and asks again when Cru goes quiet.

use serde_json::Value;
use std::collections::VecDeque;
use std::time::{Duration, Instant};

/// Opened only for a message, floating, nobody answered: she closes this
/// long after her last word (REPORT_LINGER_MS; O5).
pub const LINGER: Duration = Duration::from_millis(8000);

/// One message: what she says, what she shows under it, its pictures and
/// files, and whether it needs him (the window comes to the front).
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Item { pub say: String, pub show: String, pub media: Vec<Value>, pub needs_owner: bool }

impl Item {
    /// From a `voice-report` (/ws) or a `report` (the voice socket): {speak, show, media, needsOwner}.
    pub fn from(v: &Value) -> Item {
        let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
        Item {
            say: s("speak"),
            show: s("show"),
            media: v.get("media").and_then(|m| m.as_array()).cloned().unwrap_or_default(),
            needs_owner: v.get("needsOwner").and_then(|x| x.as_bool()).unwrap_or(false),
        }
    }
}

/// The screen as it is when a message could be told.
#[derive(Clone, Debug, Default)]
pub struct Now {
    pub open: bool,
    /// "listen", "think", "speak", "waking", "ended"…
    pub phase: String,
    /// A turn sent and not answered, or words of his heard and not sent.
    pub pending: bool,
    pub heard: bool,
    /// He has begun speaking and not finished (talking: the web's).
    pub talking: bool,
    /// An answer held for him is under way (HELD_MAX_MS).
    pub held: bool,
    /// A video plays on her screen.
    pub video: bool,
    pub voice_off: bool,
    /// His last message was typed, or she is in keyboard mode.
    pub last_typed: bool,
    pub keyboard: bool,
    pub kid: bool,
}

/// Can a message be told now: she listens, and he is neither speaking nor waiting on an answer (canTell).
pub fn can_tell(s: &Now) -> bool {
    s.open && s.phase == "listen" && !s.pending && !s.heard && !s.talking && !s.held && !s.video
}

/// Is a message said aloud (speaks(…, 'unprompted')): kid mode always; muted
/// never; else only when he last spoke to her and she is not in keyboard mode.
pub fn speaks(s: &Now) -> bool {
    s.kid || (!s.voice_off && !s.last_typed && !s.keyboard)
}

/// What cru.rs does.
#[derive(Clone, Debug, PartialEq)]
pub enum Out {
    /// She opens for the message (her own form; floating over the PC lock),
    /// the window to the front only when it needs him.
    Open { front: bool },
    /// Tell it: a turn in her conversation, said aloud when `say`.
    Tell { item: Item, say: bool },
}

#[derive(Default, Debug)]
pub struct News {
    queue: VecDeque<Item>,
    /// Opened only for messages: closes LINGER after the last word unless he does anything.
    report_only: bool,
    close_at: Option<Instant>,
}

impl News {
    /// A message came. Closed: she opens for it (report only) and it waits for
    /// her to listen. Open: told now if she can, else after what is under way.
    /// Kid mode gets none from /ws (the server keeps them as unread); the kid
    /// screen's own come on its socket while it is open.
    pub fn arrive(&mut self, item: Item, s: &Now) -> Vec<Out> {
        if s.kid && !s.open { return vec![]; }
        if !s.open {
            let front = item.needs_owner;
            self.queue.push_back(item);
            self.report_only = true;
            self.close_at = None;
            return vec![Out::Open { front }];
        }
        self.queue.push_back(item);
        self.close_at = None;
        self.next(s).into_iter().collect()
    }

    /// She is quiet (listening, his words sent, her answer said): the next message, if one waits and she can tell it.
    pub fn next(&mut self, s: &Now) -> Option<Out> {
        if !can_tell(s) { return None; }
        let item = self.queue.pop_front()?;
        Some(Out::Tell { say: speaks(s) && !item.say.is_empty(), item })
    }

    /// Her last word is said (or the message only shown): opened only for
    /// messages and none waiting, she closes LINGER from now.
    pub fn said(&mut self, now: Instant) {
        if self.report_only && self.queue.is_empty() { self.close_at = Some(now + LINGER); }
    }

    /// He did something in her (spoke, typed, pressed): an ordinary opening, she stays.
    pub fn touched(&mut self) { self.report_only = false; self.close_at = None; }

    /// She closed: what waits is dropped (the history has it, and the server's unread count).
    pub fn closed(&mut self) { *self = News::default(); }

    /// When to look again (her close after the linger).
    pub fn due(&self) -> Option<Instant> { self.close_at }

    /// Close now: the linger is over and nothing is under way (she listens, nobody spoke).
    pub fn close_now(&self, now: Instant, s: &Now) -> bool {
        self.report_only && self.close_at.is_some_and(|t| now >= t) && s.phase == "listen" && !s.heard && !s.pending && !s.talking
    }

    /// The linger is over but something is under way: looked at again in a
    /// second, never a deadline left in the past (it would wake the pump on
    /// every turn).
    pub fn not_yet(&mut self, now: Instant) {
        if self.close_at.is_some_and(|t| now >= t) { self.close_at = Some(now + Duration::from_secs(1)); }
    }

    pub fn waiting(&self) -> usize { self.queue.len() }
    /// The messages waiting to be told (the conversation read again leaves them to their telling).
    pub fn items(&self) -> Vec<&Item> { self.queue.iter().collect() }
    pub fn report_only(&self) -> bool { self.report_only }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn listening() -> Now { Now { open: true, phase: "listen".into(), ..Default::default() } }
    fn item(say: &str) -> Item { Item { say: say.into(), ..Default::default() } }

    #[test]
    fn a_message_while_closed_opens_her_once_and_waits_for_her_to_listen() {
        let mut n = News::default();
        let closed = Now::default();
        assert_eq!(n.arrive(item("The build passed."), &closed), [Out::Open { front: false }]);
        assert!(n.report_only());
        // She is waking: nothing told yet.
        let waking = Now { open: true, phase: "waking".into(), ..Default::default() };
        assert_eq!(n.next(&waking), None);
        // Listening: told and said, once.
        assert_eq!(n.next(&listening()), Some(Out::Tell { item: item("The build passed."), say: true }));
        assert_eq!(n.next(&listening()), None);
    }

    #[test]
    fn the_window_comes_forward_only_for_one_that_needs_him() {
        let mut n = News::default();
        let v = json!({ "speak": "A question for you.", "show": "Approve the merge?", "needsOwner": true });
        assert_eq!(n.arrive(Item::from(&v), &Now::default()), [Out::Open { front: true }]);
    }

    #[test]
    fn it_waits_while_he_speaks_she_thinks_or_speaks_or_a_video_plays() {
        for busy in [
            Now { talking: true, ..listening() },
            Now { phase: "think".into(), ..listening() },
            Now { phase: "speak".into(), ..listening() },
            Now { pending: true, ..listening() },
            Now { held: true, ..listening() },
            Now { video: true, ..listening() },
        ] {
            let mut n = News::default();
            assert_eq!(n.arrive(item("Later."), &busy), [], "{busy:?}");
            assert_eq!(n.waiting(), 1);
            assert!(matches!(n.next(&listening()), Some(Out::Tell { .. })));
        }
    }

    #[test]
    fn one_at_a_time_in_the_order_they_came() {
        let mut n = News::default();
        let think = Now { phase: "think".into(), ..listening() };
        n.arrive(item("first"), &think);
        n.arrive(item("second"), &think);
        let Some(Out::Tell { item: a, .. }) = n.next(&listening()) else { panic!() };
        // Saying the first: the second waits.
        assert_eq!(n.next(&Now { phase: "speak".into(), ..listening() }), None);
        let Some(Out::Tell { item: b, .. }) = n.next(&listening()) else { panic!() };
        assert_eq!((a.say.as_str(), b.say.as_str()), ("first", "second"));
    }

    #[test]
    fn said_only_with_her_voice_on_and_his_last_words_spoken() {
        let mut n = News::default();
        for (s, say) in [
            (listening(), true),
            (Now { voice_off: true, ..listening() }, false),
            (Now { last_typed: true, ..listening() }, false),
            (Now { keyboard: true, ..listening() }, false),
        ] {
            assert_eq!(n.arrive(item("Hi"), &s), [Out::Tell { item: item("Hi"), say }], "{s:?}");
        }
        // Words only shown: nothing to say.
        assert_eq!(n.arrive(Item { show: "a table".into(), ..Default::default() }, &listening()), [Out::Tell { item: Item { show: "a table".into(), ..Default::default() }, say: false }]);
    }

    #[test]
    fn opened_for_it_she_closes_8_s_after_her_last_word_unless_he_does_anything() {
        let t0 = Instant::now();
        let mut n = News::default();
        n.arrive(item("Done."), &Now::default());
        n.next(&listening());
        n.said(t0);
        assert_eq!(n.due(), Some(t0 + LINGER));
        assert!(!n.close_now(t0 + Duration::from_secs(7), &listening()));
        assert!(n.close_now(t0 + LINGER, &listening()));
        // He speaks meanwhile: not closed while he does.
        assert!(!n.close_now(t0 + LINGER, &Now { heard: true, ..listening() }));
        // He touched her: an ordinary opening.
        n.touched();
        assert_eq!(n.due(), None);
        assert!(!n.close_now(t0 + LINGER * 2, &listening()));
    }

    #[test]
    fn an_ordinary_opening_never_closes_by_itself() {
        let t0 = Instant::now();
        let mut n = News::default();
        n.arrive(item("Hi"), &listening());
        n.said(t0);
        assert_eq!(n.due(), None);
    }

    #[test]
    fn a_close_held_up_looks_again_in_a_second_not_on_every_turn() {
        let mut n = News::default();
        let t = Instant::now();
        n.arrive(item("x"), &Now::default());
        assert!(n.next(&listening()).is_some());
        n.said(t);
        let late = t + LINGER;
        let busy = Now { open: true, phase: "think".into(), ..Default::default() };
        assert!(!n.close_now(late, &busy));
        n.not_yet(late);
        assert_eq!(n.due(), Some(late + Duration::from_secs(1)));
        n.not_yet(late);
        assert_eq!(n.due(), Some(late + Duration::from_secs(1)), "not moved while still ahead");
    }

    #[test]
    fn kid_mode_takes_none_from_ws_but_tells_the_kid_screens_own() {
        let mut n = News::default();
        assert_eq!(n.arrive(item("Hi"), &Now { kid: true, ..Default::default() }), []);
        assert_eq!(n.waiting(), 0);
        // The kid screen is open: its socket's report is told, and always said.
        assert_eq!(n.arrive(item("Well done!"), &Now { kid: true, voice_off: true, ..listening() }), [Out::Tell { item: item("Well done!"), say: true }]);
    }
}
