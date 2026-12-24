//! A page's line of saves (app/vendor/crundi-notes.js's `saves`; the design
//! system, Notes, Saving): what is typed on a page is handed to its line,
//! which outlives the editor and keeps the words until the server has them.
//!
//! This file decides and nothing else: no GPUI, no clock, no network. A line
//! says what to send (`next`), is told the answer (`answer`) and says what
//! came of it (`Out`); mod.rs sends, waits and draws. Quitting runs the same
//! line to its end on a thread (`finish`).
//!
//! - It holds the server and person, the project and the page it was made
//!   for, and every request carries them: a switch of project changes nothing.
//! - One request at a time, and the newest words wait for it.
//! - Refused: the words stay, with the reason, until more is typed, the page
//!   is opened again or the client quits.
//! - Offline: the words stay and are tried again (`retry_ms`).
//! - Changed elsewhere: the words become a page of their own first, and only
//!   once they are one is the other version shown.

use serde_json::{json, Value};
use std::collections::HashMap;

/// Whose page: the server and the person signed in to it, the project, the page.
#[derive(Clone, Debug, Default, PartialEq, Eq, Hash)]
pub struct Key { pub who: String, pub project: String, pub page: String }

/// A page as it is sent: its title and its blocks.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Words { pub title: String, pub blocks: Vec<Value> }

impl Words {
    fn name(&self) -> &str { if self.title.is_empty() { "Untitled" } else { &self.title } }
    /// The server's page says exactly this (its title as the server keeps
    /// it: trimmed, at most 200).
    fn is(&self, page: &Value) -> bool { page["title"].as_str() == Some(cut(&self.title).as_str()) && page["blocks"].as_array() == Some(&self.blocks) }
}

/// A title as the server keeps it (notes-store.js: trimmed, then its first
/// 200 UTF-16 units).
pub fn cut(t: &str) -> String {
    let mut n = 0;
    t.trim().chars().take_while(|c| { n += c.len_utf16(); n <= 200 }).collect()
}

/// What the server said to a request.
#[derive(Clone, Debug, PartialEq)]
pub enum Answer {
    /// Saved: the page's version, and the page itself when it was made.
    Saved { version: Option<i64>, page: Value },
    /// Changed elsewhere since: the server's page.
    Clash(Value),
    Refused(String),
    /// Not reached: nobody knows whether it was saved.
    Offline,
    /// The copy whose making was not answered, looked for: the page, or Null.
    Found(Value),
}

impl Answer {
    /// From the body of an answer that arrived.
    pub fn read(d: &Value) -> Answer {
        if d["ok"].as_bool() == Some(true) {
            return Answer::Saved { version: d["version"].as_i64().or_else(|| d["page"]["version"].as_i64()), page: d["page"].clone() };
        }
        if d["conflict"].as_bool() == Some(true) && d["page"].is_object() { return Answer::Clash(d["page"].clone()); }
        Answer::Refused(d["error"].as_str().filter(|e| !e.is_empty()).unwrap_or("the server did not say why").to_string())
    }
}

/// Why the words wait.
#[derive(Clone, Debug, PartialEq)]
pub enum Stuck { Offline, Refused(String) }

/// What came of an answer.
#[derive(Clone, Debug, PartialEq)]
pub enum Out {
    /// More waits: send it (`next`).
    More,
    Saved,
    Offline,
    /// Refused; the words are kept.
    Kept(String),
    /// The words are a page of their own now (its title): show the server's.
    Copied { title: String, theirs: Value },
    /// The page was deleted for good elsewhere: the words are a page of
    /// their own now (its title and id), to be shown in its place.
    Rehomed { title: String, id: String },
}

/// The page the words of a clash went into.
#[derive(Clone, Debug)]
struct Made { id: String, version: i64, title: String }

#[derive(Clone, Debug)]
struct Run { words: Words, copy: bool, find: bool }

#[derive(Clone, Debug, Default)]
pub struct Line {
    pub key: Key,
    /// The version what is typed was typed on.
    base: i64,
    /// What is still to be sent (the newest only).
    words: Option<Words>,
    run: Option<Run>,
    stuck: Option<Stuck>,
    /// A clash being settled: the server's page, shown once the copy is there.
    theirs: Option<Value>,
    /// The copy, kept until the clash is over: a second try writes the same page.
    made: Option<Made>,
    /// Sent, and the answer never came: if the server's page says one of
    /// these, it was saved, and no one else changed it.
    lost: Vec<Words>,
    /// A copy was asked for and the answer never came: its title. It is
    /// looked for before another is made.
    lost_copy: Option<String>,
    /// The page is not on the server any more (deleted for good elsewhere).
    gone: bool,
    /// The page is in the trash: nothing is sent until it is opened again.
    resting: bool,
    turn: u64,
}

impl Line {
    pub fn base(&self) -> i64 { self.base }

    /// The server's page was read and is shown. Not over words still held:
    /// those were typed on the version they were typed on.
    pub fn loaded(&mut self, version: i64) { if !self.unsaved() { self.base = version; } }

    /// A new version of the page from its editor. It is tried at once, also
    /// after a refusal.
    pub fn hand(&mut self, w: Words) { self.words = Some(w); self.stuck = None; self.turn += 1; }

    /// The newest words the server does not have for certain: what a page
    /// opened again shows.
    pub fn held(&self) -> Option<&Words> { self.words.as_ref().or(self.run.as_ref().map(|r| &r.words)) }

    pub fn unsaved(&self) -> bool { self.held().is_some() }

    /// A request is on its way.
    pub fn busy(&self) -> bool { self.run.is_some() }

    pub fn stuck(&self) -> Option<&Stuck> { self.stuck.as_ref() }

    pub fn offline(&self) -> bool { self.stuck == Some(Stuck::Offline) }

    pub fn resting(&self) -> bool { self.resting }

    /// Its page was deleted for good, and its words are being made one again.
    pub fn gone(&self) -> bool { self.gone }

    /// Changes with every step, so that a timer set before it is no longer meant.
    pub fn turn(&self) -> u64 { self.turn }

    /// Try what is held again.
    pub fn again(&mut self) { self.stuck = None; self.turn += 1; }

    /// An editor is on the page (again).
    pub fn join(&mut self) { self.resting = false; self.again(); }

    /// The page went to the trash: what is held stays for when it is restored.
    pub fn rest(&mut self) { self.resting = true; self.turn += 1; }

    /// The request to send now, if any. The caller brings `answer`.
    pub fn next(&mut self) -> Option<Value> {
        if self.run.is_some() || self.stuck.is_some() || self.resting { return None; }
        let w = self.words.take()?;
        let copy = self.theirs.is_some();
        // A page of its own: "(your copy)" beside theirs; under its own name
        // when theirs is gone.
        let named = || if self.gone { w.title.clone() } else { format!("{} (your copy)", w.name()) };
        let find = copy && self.made.is_none() && self.lost_copy.is_some();
        let mut body = match (&self.made, copy) {
            (_, false) => json!({ "action": "save", "id": self.key.page, "title": w.title, "blocks": w.blocks, "baseVersion": self.base }),
            // (Not a server action: the caller looks among the project's pages.)
            (None, true) if find => json!({ "action": "find", "title": self.lost_copy.clone().unwrap_or_default(), "blocks": w.blocks }),
            (None, true) => json!({ "action": "create", "title": named(), "blocks": w.blocks }),
            (Some(m), true) => json!({ "action": "save", "id": m.id, "title": named(), "blocks": w.blocks, "baseVersion": m.version }),
        };
        body["project"] = json!(self.key.project);
        self.run = Some(Run { words: w, copy, find });
        self.turn += 1;
        Some(body)
    }

    /// This answer makes a copy, or adds to one: what is typed up to now
    /// belongs in it, so the editor hands it over before `answer`.
    pub fn copies(&self, a: &Answer) -> bool {
        match (a, &self.run) {
            (Answer::Clash(p), Some(r)) => r.copy || !self.lost.iter().any(|l| l.is(p)),
            (Answer::Saved { .. }, Some(r)) => r.copy && !r.find,
            _ => false,
        }
    }

    pub fn answer(&mut self, a: Answer) -> Out {
        let Some(run) = self.run.take() else { return Out::Saved };
        self.turn += 1;
        if run.find {
            match a {
                Answer::Offline => { self.back(run); self.stuck = Some(Stuck::Offline); return Out::Offline; }
                // Made after all: that one is written (it was changed elsewhere since? a clash says so).
                Answer::Found(p) if p["id"].as_str().is_some_and(|i| !i.is_empty()) => {
                    self.made = Some(Made { id: p["id"].as_str().unwrap_or("").into(), version: p["version"].as_i64().unwrap_or(1), title: p["title"].as_str().unwrap_or("a copy").into() });
                }
                // Not there (or not to be looked for): it is made.
                _ => {}
            }
            self.lost_copy = None;
            self.back(run);
            return Out::More;
        }
        match a {
            Answer::Saved { version, page } if run.copy => {
                self.made = Some(match self.made.take() {
                    Some(m) => Made { version: version.unwrap_or(m.version + 1), ..m },
                    None => Made { id: page["id"].as_str().unwrap_or("").into(), version: version.unwrap_or(1), title: page["title"].as_str().filter(|t| !t.is_empty()).unwrap_or("a copy").into() },
                });
                self.lost_copy = None;
                // Typed while it was sent: into the copy too.
                if self.words.is_some() { return Out::More; }
                let theirs = self.theirs.take().unwrap_or(Value::Null);
                self.base = theirs["version"].as_i64().unwrap_or(self.base);
                self.lost.clear();
                let m = self.made.take();
                if std::mem::take(&mut self.gone) {
                    let m = m.unwrap_or(Made { id: String::new(), version: 1, title: String::new() });
                    return Out::Rehomed { title: if m.title == "a copy" { run.words.name().to_string() } else { m.title }, id: m.id };
                }
                Out::Copied { title: m.map(|m| m.title).unwrap_or_default(), theirs }
            }
            Answer::Saved { version, .. } => {
                self.base = version.unwrap_or(self.base + 1);
                self.lost.clear();
                self.made = None;
                if self.words.is_some() { Out::More } else { Out::Saved }
            }
            // The copy itself was changed elsewhere: a new one.
            Answer::Clash(_) if run.copy => { self.made = None; self.back(run); Out::More }
            // (Only a find is answered so.)
            Answer::Found(_) => { self.back(run); Out::More }
            Answer::Clash(page) => {
                if std::mem::take(&mut self.lost).iter().any(|l| l.is(&page)) {
                    // Ours, from a save whose answer was lost.
                    self.base = page["version"].as_i64().unwrap_or(self.base);
                    if !run.words.is(&page) { self.back(run); }
                    return if self.words.is_some() { Out::More } else { Out::Saved };
                }
                self.theirs = Some(page);
                self.back(run);
                Out::More
            }
            // Deleted for good elsewhere: the words become a page of their own.
            Answer::Refused(e) if !run.copy && e == "Page not found" => {
                (self.theirs, self.gone) = (Some(Value::Null), true);
                self.back(run);
                Out::More
            }
            Answer::Refused(e) => {
                let e = if run.copy && self.gone { format!("it was deleted elsewhere, and what you wrote could not be made a page again: {e}") } else if run.copy { format!("it was changed elsewhere, and a copy of yours could not be saved: {e}") } else { e };
                // The next try asks for their page anew (a copy already made
                // is written again, not made twice).
                self.theirs = None;
                self.gone = false;
                self.back(run);
                self.stuck = Some(Stuck::Refused(e.clone()));
                Out::Kept(e)
            }
            Answer::Offline => {
                // Any one of those lost may be the one that arrived.
                if !run.copy && !self.lost.contains(&run.words) { self.lost.push(run.words.clone()); }
                // A copy asked for may have been made: looked for first.
                if run.copy && self.made.is_none() { self.lost_copy = Some(cut(&if self.gone { run.words.title.clone() } else { format!("{} (your copy)", run.words.name()) })); }
                self.theirs = None;
                self.gone = false;
                self.back(run);
                self.stuck = Some(Stuck::Offline);
                Out::Offline
            }
        }
    }

    /// Not saved: the words wait again, unless newer ones already do.
    fn back(&mut self, run: Run) { self.words.get_or_insert(run.words); }
}

/// How long until words that found no server are tried again: soon while the
/// page is on screen, seldom otherwise (and at once when the server is back).
pub fn retry_ms(shown: bool) -> u64 { if shown { 4_000 } else { 30_000 } }

/// The lines of every page with an editor or with words the server does not have.
#[derive(Default)]
pub struct Lines(HashMap<Key, Line>);

impl Lines {
    pub fn line(&mut self, k: &Key) -> &mut Line { self.0.entry(k.clone()).or_insert_with(|| Line { key: k.clone(), ..Default::default() }) }
    pub fn get(&self, k: &Key) -> Option<&Line> { self.0.get(k) }
    pub fn get_mut(&mut self, k: &Key) -> Option<&mut Line> { self.0.get_mut(k) }
    pub fn drop(&mut self, k: &Key) { self.0.remove(k); }
    /// Its editor went: the line stays only for what it holds.
    pub fn leave(&mut self, k: &Key) { if self.0.get(k).is_some_and(|l| !l.unsaved()) { self.0.remove(k); } }

    /// The pages of `project` that `who` left words for, not on their way
    /// now: those in the trash too.
    pub fn waiting(&self, who: &str, project: &str) -> Vec<Key> {
        self.0.values().filter(|l| l.key.who == who && l.key.project == project && l.unsaved() && !l.busy()).map(|l| l.key.clone()).collect()
    }

    /// The lines of `who` that hold words for the server. What was put in the
    /// trash is not among them, nor what someone else signed in here typed.
    pub fn unsaved(&self, who: &str) -> Vec<&Line> {
        let mut v: Vec<&Line> = self.0.values().filter(|l| l.key.who == who && l.unsaved() && !l.resting).collect();
        v.sort_by(|a, b| (&a.key.project, &a.key.page).cmp(&(&b.key.project, &b.key.page)));
        v
    }
}

/// The question before quitting (B12), or None when everything is saved.
pub fn quit_words(lines: &[&Line]) -> Option<String> {
    let first = lines.first()?.held()?.name();
    Some(match lines.len() {
        1 => format!("{first} is not on the server yet."),
        2 => format!("{first} and 1 more page are not on the server yet."),
        n => format!("{first} and {} more pages are not on the server yet.", n - 1),
    })
}

/// Send all a line holds, one request after the other, until it is saved or
/// stuck (quitting: there is no window to answer to). `first`: the answer to
/// the request already on its way.
pub fn finish(mut line: Line, first: Option<Answer>, mut send: impl FnMut(Value) -> Answer) -> Line {
    if line.busy() { line.answer(first.unwrap_or(Answer::Offline)); }
    else if line.stuck.is_some() { line.again(); }
    while let Some(body) = line.next() { let a = send(body); line.answer(a); }
    line
}

#[cfg(test)]
mod tests {
    use super::*;

    fn w(t: &str) -> Words { Words { title: t.into(), blocks: vec![json!({ "id": "b", "type": "p", "text": t })] } }
    fn page(v: i64, t: &str) -> Value { json!({ "id": "p1", "title": t, "version": v, "blocks": w(t).blocks }) }
    fn saved(v: i64) -> Answer { Answer::Saved { version: Some(v), page: Value::Null } }
    fn line() -> Line {
        let mut l = Line { key: Key { who: "s/me".into(), project: "one".into(), page: "p1".into() }, ..Default::default() };
        l.loaded(3);
        l
    }
    /// The line sends, and what: (action, id, title, base version).
    fn sends(l: &mut Line) -> (String, String, String, i64) {
        let b = l.next().expect("a request");
        assert_eq!(b["project"], "one", "every request carries the line's project");
        let s = |k: &str| b[k].as_str().unwrap_or("").to_string();
        (s("action"), s("id"), s("title"), b["baseVersion"].as_i64().unwrap_or(0))
    }
    fn save(t: &str, v: i64) -> (String, String, String, i64) { ("save".into(), "p1".into(), t.into(), v) }

    #[test]
    fn one_request_at_a_time_and_the_newest_waits() {
        let mut l = line();
        l.hand(w("a"));
        assert_eq!(sends(&mut l), save("a", 3));
        l.hand(w("ab"));
        l.hand(w("abc"));
        assert_eq!(l.next(), None, "the second waits for the first");
        assert_eq!(l.held(), Some(&w("abc")));
        assert_eq!(l.answer(saved(4)), Out::More);
        assert_eq!(sends(&mut l), save("abc", 4));
        assert_eq!(l.answer(saved(5)), Out::Saved);
        assert!(!l.unsaved());
        assert_eq!(l.next(), None);
        assert_eq!(l.base(), 5);
    }

    #[test]
    fn a_refused_save_keeps_the_words_and_says_why() {
        let mut l = line();
        l.hand(w("a"));
        l.next();
        assert_eq!(l.answer(Answer::Refused("too large".into())), Out::Kept("too large".into()));
        assert_eq!(l.held(), Some(&w("a")));
        assert_eq!(l.next(), None, "not again by itself");
        // The next letter tries again; so does opening the page.
        l.hand(w("ab"));
        assert_eq!(sends(&mut l), save("ab", 3));
        l.answer(Answer::Refused("too large".into()));
        l.join();
        assert_eq!(sends(&mut l), save("ab", 3));
        assert_eq!(l.answer(saved(4)), Out::Saved);
    }

    #[test]
    fn words_typed_during_a_save_that_fails_are_the_ones_kept() {
        for a in [Answer::Offline, Answer::Refused("no".into())] {
            let mut l = line();
            l.hand(w("a"));
            l.next();
            l.hand(w("ab"));
            l.answer(a);
            assert_eq!(l.held(), Some(&w("ab")));
        }
    }

    #[test]
    fn offline_waits_and_tries_again() {
        let mut l = line();
        l.hand(w("a"));
        l.next();
        assert_eq!(l.answer(Answer::Offline), Out::Offline);
        assert!(l.offline() && l.next().is_none());
        let t = l.turn();
        l.again();
        assert_ne!(l.turn(), t, "an older timer is no longer meant");
        assert_eq!(sends(&mut l), save("a", 3));
        assert_eq!(l.answer(saved(4)), Out::Saved);
        assert_eq!((retry_ms(true), retry_ms(false)), (4_000, 30_000));
    }

    #[test]
    fn a_clash_makes_the_copy_first_and_then_shows_theirs() {
        let mut l = line();
        l.hand(w("mine"));
        l.next();
        let clash = Answer::Clash(page(7, "theirs"));
        assert!(l.copies(&clash));
        // Typed up to the clash, not only what that save had.
        l.hand(w("mine too"));
        assert_eq!(l.answer(clash), Out::More, "theirs is not shown yet");
        assert_eq!(sends(&mut l), ("create".into(), "".into(), "mine too (your copy)".into(), 0));
        // Typed while the copy is made: into the copy as well.
        let made = Answer::Saved { version: Some(1), page: json!({ "id": "c", "title": "mine too (your copy)", "version": 1 }) };
        assert!(l.copies(&made));
        l.hand(w("mine three"));
        assert_eq!(l.answer(made), Out::More);
        assert_eq!(sends(&mut l), ("save".into(), "c".into(), "mine three (your copy)".into(), 1));
        assert_eq!(l.answer(saved(2)), Out::Copied { title: "mine too (your copy)".into(), theirs: page(7, "theirs") });
        assert!(!l.unsaved());
        // The page goes on from their version.
        l.hand(w("theirs, edited"));
        assert_eq!(sends(&mut l), save("theirs, edited", 7));
    }

    #[test]
    fn a_copy_that_fails_loses_nothing_and_is_not_announced() {
        for (a, out, find) in [(Answer::Refused("disk full".into()), Out::Kept("it was changed elsewhere, and a copy of yours could not be saved: disk full".into()), false), (Answer::Offline, Out::Offline, true)] {
            let mut l = line();
            l.hand(w("mine"));
            l.next();
            l.answer(Answer::Clash(page(7, "theirs")));
            l.next();
            assert_eq!(l.answer(a), out);
            assert_eq!(l.held(), Some(&w("mine")), "the words stay on the page");
            // Tried again: their page as it is by then, then the copy.
            l.again();
            assert_eq!(sends(&mut l), save("mine", 3));
            assert_eq!(l.answer(Answer::Clash(page(8, "theirs, later"))), Out::More);
            // (Offline, the copy may have been made: looked for first, B2.)
            if find { assert_eq!(l.next().unwrap()["action"], "find"); assert_eq!(l.answer(Answer::Found(Value::Null)), Out::More); }
            assert_eq!(sends(&mut l).0, "create");
            let made = Answer::Saved { version: Some(1), page: json!({ "id": "c", "title": "mine (your copy)" }) };
            assert_eq!(l.answer(made), Out::Copied { title: "mine (your copy)".into(), theirs: page(8, "theirs, later") });
        }
    }

    #[test]
    fn a_second_try_writes_the_same_copy() {
        let mut l = line();
        l.hand(w("mine"));
        l.next();
        l.answer(Answer::Clash(page(7, "theirs")));
        l.next();
        l.hand(w("mine two"));
        l.answer(Answer::Saved { version: Some(1), page: json!({ "id": "c", "title": "mine (your copy)" }) });
        l.next();
        assert_eq!(l.answer(Answer::Offline), Out::Offline);
        l.again();
        l.next();
        l.answer(Answer::Clash(page(7, "theirs")));
        assert_eq!(sends(&mut l), ("save".into(), "c".into(), "mine two (your copy)".into(), 1));
        // It was changed elsewhere, or that lost save had arrived: a new one.
        assert_eq!(l.answer(Answer::Clash(page(9, "?"))), Out::More);
        assert_eq!(sends(&mut l).0, "create");
    }

    #[test]
    fn a_save_whose_answer_was_lost_is_no_clash() {
        let mut l = line();
        l.hand(w("a"));
        l.next();
        l.answer(Answer::Offline);
        l.hand(w("ab"));
        l.next();
        // The server has "a": ours. No copy, the newer words go on top.
        let a = Answer::Clash(page(4, "a"));
        assert!(!l.copies(&a));
        assert_eq!(l.answer(a), Out::More);
        assert_eq!(sends(&mut l), save("ab", 4));
        // Nothing newer: it is saved.
        l.answer(Answer::Offline);
        l.again();
        l.next();
        assert_eq!(l.answer(Answer::Clash(page(5, "ab"))), Out::Saved);
        assert_eq!((l.base(), l.unsaved()), (5, false));
    }

    /// B1: every save sent without an answer counts, and the title is the
    /// server's (cut at 200).
    #[test]
    fn any_save_whose_answer_was_lost_is_no_clash() {
        let long = "x".repeat(250);
        let mut l = line();
        l.hand(w("a"));
        l.next();
        l.answer(Answer::Offline);
        l.hand(w(&long));
        l.again();
        l.next();
        l.answer(Answer::Offline);
        l.again();
        l.next();
        // The second one arrived: the server has it, its title cut.
        let mut theirs = page(4, &long);
        theirs["title"] = json!(cut(&long));
        assert_eq!(theirs["title"].as_str().map(|t| t.len()), Some(200));
        let a = Answer::Clash(theirs);
        assert!(!l.copies(&a), "no copy of one's own words");
        assert_eq!(l.answer(a), Out::Saved);
        assert_eq!(l.base(), 4);
        assert_eq!(cut("  é\u{1F600}  "), "é\u{1F600}");
    }

    /// B2: a copy is made once: kept over a refusal, and looked for after a
    /// lost create.
    #[test]
    fn a_copy_is_made_once() {
        // Refused while writing into the copy: the next try writes the same one.
        let mut l = line();
        l.hand(w("mine"));
        l.next();
        l.answer(Answer::Clash(page(7, "theirs")));
        l.next();
        // Typed while the copy is made: it goes into the copy next.
        l.hand(w("mine 2"));
        assert_eq!(l.answer(Answer::Saved { version: Some(1), page: json!({ "id": "c", "title": "mine (your copy)" }) }), Out::More);
        assert_eq!(sends(&mut l).1, "c");
        assert!(matches!(l.answer(Answer::Refused("disk full".into())), Out::Kept(_)));
        l.again();
        l.next();
        l.answer(Answer::Clash(page(7, "theirs")));
        assert_eq!(sends(&mut l), ("save".into(), "c".into(), "mine 2 (your copy)".into(), 1), "not a second copy");
        // A create with no answer: looked for first; found, it is written.
        let mut l = line();
        l.hand(w("mine"));
        l.next();
        l.answer(Answer::Clash(page(7, "theirs")));
        assert_eq!(sends(&mut l).0, "create");
        assert_eq!(l.answer(Answer::Offline), Out::Offline);
        l.again();
        l.next();
        l.answer(Answer::Clash(page(7, "theirs")));
        let b = l.next().unwrap();
        assert_eq!((b["action"].as_str(), b["title"].as_str()), (Some("find"), Some("mine (your copy)")));
        assert_eq!(l.answer(Answer::Found(json!({ "id": "c", "title": "mine (your copy)", "version": 1 }))), Out::More);
        assert_eq!(sends(&mut l), ("save".into(), "c".into(), "mine (your copy)".into(), 1));
        // Not found: made.
        let mut l = line();
        l.hand(w("mine"));
        l.next();
        l.answer(Answer::Clash(page(7, "theirs")));
        l.next();
        l.answer(Answer::Offline);
        l.again();
        l.next();
        l.answer(Answer::Clash(page(7, "theirs")));
        assert_eq!(l.next().unwrap()["action"], "find");
        assert_eq!(l.answer(Answer::Found(Value::Null)), Out::More);
        assert_eq!(sends(&mut l).0, "create");
    }

    /// B4: the page was deleted for good elsewhere: the words are a page of
    /// their own, under their own title.
    #[test]
    fn words_for_a_page_gone_for_good_become_their_own() {
        let mut l = line();
        l.hand(w("mine"));
        l.next();
        assert_eq!(l.answer(Answer::Refused("Page not found".into())), Out::More);
        assert_eq!(sends(&mut l), ("create".into(), "".into(), "mine".into(), 0));
        assert_eq!(l.answer(Answer::Saved { version: Some(1), page: json!({ "id": "n", "title": "mine", "version": 1 }) }), Out::Rehomed { title: "mine".into(), id: "n".into() });
        assert!(!l.unsaved());
        // Refused there too: why, in those words, and they are still held.
        let mut l = line();
        l.hand(w("mine"));
        l.next();
        l.answer(Answer::Refused("Page not found".into()));
        l.next();
        assert!(l.gone());
        assert_eq!(l.answer(Answer::Refused("disk full".into())), Out::Kept("it was deleted elsewhere, and what you wrote could not be made a page again: disk full".into()));
        assert!(l.unsaved());
    }

    #[test]
    fn a_page_read_again_does_not_move_words_to_its_version() {
        let mut l = line();
        l.hand(w("a"));
        l.loaded(9);
        assert_eq!(sends(&mut l), save("a", 3));
    }

    #[test]
    fn in_the_trash_words_rest_until_the_page_is_opened() {
        let mut ls = Lines::default();
        let k = line().key;
        ls.line(&k).hand(w("a"));
        ls.line(&k).rest();
        assert_eq!(ls.line(&k).next(), None);
        assert!(ls.unsaved("s/me").is_empty(), "quitting does not ask about it");
        ls.leave(&k);
        ls.line(&k).join();
        assert_eq!(ls.line(&k).next().unwrap()["title"], "a");
    }

    #[test]
    fn lines_are_kept_for_what_they_hold_and_for_who_typed_it() {
        let mut ls = Lines::default();
        let k = line().key;
        ls.line(&k).loaded(3);
        ls.leave(&k);
        assert!(ls.get(&k).is_none());
        ls.line(&k).hand(w("a"));
        ls.leave(&k);
        // The same page and project for another person, or on another server.
        ls.line(&Key { who: "s/you".into(), ..k.clone() }).hand(w("b"));
        assert_eq!(ls.unsaved("s/me").iter().map(|l| &l.key).collect::<Vec<_>>(), [&k]);
        assert_eq!(quit_words(&ls.unsaved("s/me")), Some("a is not on the server yet.".into()));
        ls.line(&Key { page: "p2".into(), ..k.clone() }).hand(w(""));
        ls.line(&Key { page: "p3".into(), ..k.clone() }).hand(w("c"));
        assert_eq!(quit_words(&ls.unsaved("s/me")), Some("a and 2 more pages are not on the server yet.".into()));
        assert_eq!(quit_words(&ls.unsaved("s/none")), None);
    }

    #[test]
    fn quitting_sends_what_waits_after_what_is_on_its_way() {
        let mut l = line();
        l.hand(w("a"));
        l.next();
        l.hand(w("ab"));
        let mut sent = vec![];
        let l = finish(l, Some(saved(4)), |b| { sent.push((b["title"].clone(), b["baseVersion"].clone())); saved(5) });
        assert_eq!(sent, [(json!("ab"), json!(4))]);
        assert!(!l.unsaved());
        // Offline before: one more try, and it ends.
        let mut l = line();
        l.hand(w("a"));
        l.next();
        l.answer(Answer::Offline);
        let mut n = 0;
        let l = finish(l, None, |_| { n += 1; Answer::Offline });
        assert_eq!((n, l.held()), (1, Some(&w("a"))));
    }

    #[test]
    fn answers_are_read() {
        assert_eq!(Answer::read(&json!({ "ok": true, "version": 4 })), saved(4));
        assert_eq!(Answer::read(&json!({ "ok": false, "conflict": true, "page": page(2, "x") })), Answer::Clash(page(2, "x")));
        assert_eq!(Answer::read(&json!({ "ok": false, "error": "Page not found" })), Answer::Refused("Page not found".into()));
        assert_eq!(Answer::read(&Value::Null), Answer::Refused("the server did not say why".into()));
    }
}
