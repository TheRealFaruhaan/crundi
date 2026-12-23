//! Choosing lines of a diff (redesign-8-4a.md 11.5; the web's `pick` and `keysBetween`): press or drag on the numbers,
//! Shift for a range, Ctrl for one more. What is chosen is kept by hunk and line, so it stays through a change of
//! layout; and what Stage, Unstage and Discard send for chosen lines, a change or a hunk (redesign-7b.md 3.3, `lines`).

use super::{
    model::{plural, DiffFile, LineRef, Of},
    rows::{Change, Rows, Side},
};
use serde_json::{json, Value};
use std::collections::BTreeSet;

/// What can be done with a change or with chosen lines.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Act { Stage, Unstage, Discard }

impl Act {
    /// The `to` of the request.
    pub fn wire(self) -> &'static str { match self { Act::Stage => "stage", Act::Unstage => "unstage", Act::Discard => "discard" } }

    /// What a diff offers its owner: work Stage and Discard, what is staged Unstage; an older server only Stage, by a
    /// patch (`legacy::patch_for`); a commit or a comparison nothing.
    pub fn offered(of: &Of, older: bool) -> &'static [Act] {
        match (of, older) {
            (Of::Work, false) => &[Act::Stage, Act::Discard],
            (Of::Work, true) => &[Act::Stage],
            (Of::Index, false) => &[Act::Unstage],
            _ => &[],
        }
    }
}

/// What is sent of one hunk: some of its lines, or (none) all of it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Pick { pub id: u32, pub lines: Option<Vec<u32>> }

impl Pick {
    pub fn wire(&self) -> Value { match &self.lines { Some(l) => json!({ "id": self.id, "lines": l }), None => json!({ "id": self.id }) } }

    /// A whole hunk.
    pub fn hunk(file: &DiffFile, hunk: u32) -> Option<Pick> { file.hunks.get(hunk as usize).map(|h| Pick { id: h.id, lines: None }) }

    /// A change: its lines, or the hunk where it is the only one.
    pub fn change(file: &DiffFile, c: &Change) -> Option<Pick> {
        Pick::hunk(file, c.hunk).map(|p| if c.whole { p } else { Pick { lines: Some(c.lines.clone()), ..p } })
    }
}

/// The act `lines` for `POST /api/git/do`, after the project and the repository (which the caller adds). `token` is the
/// answer's to a question already asked (Discard always asks) and is the caller's too.
pub fn request(file: &DiffFile, of: &Of, act: Act, picks: &[Pick]) -> Value {
    json!({ "act": "lines", "file": file.file, "of": of.wire(), "to": act.wire(), "diff": file.token, "hunks": picks.iter().map(Pick::wire).collect::<Vec<_>>() })
}

/// The keys held at a press.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum How {
    One,
    /// Shift.
    Range,
    /// Ctrl.
    More,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Selection {
    chosen: BTreeSet<LineRef>,
    /// The line a range starts from: the last one pressed without Shift.
    anchor: Option<LineRef>,
    /// While the button is held: what stays chosen beside the lines passed.
    held: Option<BTreeSet<LineRef>>,
    /// The line pressed, until the pointer has left it: a drag starts only then (review 12).
    pressed: Option<LineRef>,
}

/// What a quiet answer for the file on show did (the web's DiffPane quiet load).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fresh {
    /// The same lines: only the token is newer. It is taken; the choice stays; nothing is drawn.
    Token,
    /// Other lines, and nothing chosen: the new diff is shown.
    Took,
    /// Other lines while lines are chosen: what is drawn and its token stay until Reload ("The file changed"), so a
    /// stage or a discard sends the old token with the old lines and the server refuses it, never the wrong lines.
    Stale,
}

/// The changed lines from `a` to `b` in the order drawn, either way round. Side by side, a removed line on a row that
/// is passed is passed too.
fn between(file: &DiffFile, rows: &Rows, a: LineRef, b: LineRef) -> Vec<LineRef> {
    let place = |l: LineRef| {
        let row = rows.row_of(l)?;
        // A pair's old side comes before its new one.
        Some((row, rows.get(row)?.on(Side::Old) != Some(l)))
    };
    let (Some(a), Some(b)) = (place(a), place(b)) else { return vec![] };
    let (from, to) = (a.min(b), a.max(b));
    let mut out = vec![];
    for row in from.0..=to.0 {
        let Some(r) = rows.get(row) else { break };
        let (old, new) = (r.on(Side::Old), r.on(Side::New));
        for (l, second) in [(old, false), (new.filter(|n| Some(*n) != old), true)] {
            let Some(l) = l else { continue };
            if (row, second) >= from && (row, second) <= to && file.line(l).is_some_and(|l| l.changed()) { out.push(l); }
        }
    }
    out
}

impl Selection {
    pub fn is_empty(&self) -> bool { self.chosen.is_empty() }
    pub fn count(&self) -> usize { self.chosen.len() }
    pub fn has(&self, at: LineRef) -> bool { self.chosen.contains(&at) }
    /// The bar's "3 lines".
    pub fn words(&self) -> String { plural(self.count(), "line") }
    pub fn clear(&mut self) { *self = Selection::default(); }

    /// A press on a line's number. Only a removed or added line can be chosen; the one line chosen, pressed again, is
    /// let go. True when the choice changed.
    pub fn press(&mut self, file: &DiffFile, rows: &Rows, at: LineRef, how: How) -> bool {
        if !file.line(at).is_some_and(|l| l.changed()) { return false; }
        let before = self.chosen.clone();
        match (how, self.anchor) {
            (How::Range, Some(a)) => self.chosen.extend(between(file, rows, a, at)),
            (How::More, _) => {
                if !self.chosen.remove(&at) { self.chosen.insert(at); }
                self.anchor = Some(at);
            }
            _ => {
                let again = self.chosen.len() == 1 && self.has(at);
                self.chosen = if again { BTreeSet::new() } else { BTreeSet::from([at]) };
                self.anchor = Some(at);
            }
        }
        // With Ctrl, what is let go stays let go through the drag.
        self.held = Some(match how { How::One => BTreeSet::new(), How::More if !self.chosen.contains(&at) => self.chosen.clone(), _ => before.clone() });
        self.pressed = Some(at);
        self.chosen != before
    }

    /// The pointer moved to another line with the button held: every changed line from the one pressed is chosen, and
    /// let go again as it comes back. True when the choice changed.
    pub fn drag(&mut self, file: &DiffFile, rows: &Rows, to: LineRef) -> bool {
        // A small move on the line pressed is no drag: the press stands.
        if self.pressed == Some(to) { return false; }
        self.pressed = None;
        let (Some(held), Some(a)) = (&self.held, self.anchor) else { return false };
        let mut next = held.clone();
        next.extend(between(file, rows, a, to));
        let moved = next != self.chosen;
        self.chosen = next;
        moved
    }

    /// The button was let go.
    pub fn release(&mut self) { (self.held, self.pressed) = (None, None); }

    /// A quiet answer for the file on show (`shown`): the web's rule (crundi-git.js DiffPane, crundi-diff.js update).
    pub fn fresh(&mut self, shown: &mut DiffFile, new: DiffFile) -> Fresh {
        let same = { let mut a = shown.clone(); a.token = new.token.clone(); a == new };
        if same { shown.token = new.token; return Fresh::Token; }
        if !self.is_empty() { return Fresh::Stale; }
        *shown = new;
        self.clear();
        Fresh::Took
    }

    /// What is sent of it: by hunk, each hunk's lines in order.
    pub fn picks(&self, file: &DiffFile) -> Vec<Pick> {
        let mut out: Vec<(u32, Vec<u32>)> = vec![];
        for l in &self.chosen {
            match out.last_mut() { Some((h, lines)) if *h == l.hunk => lines.push(l.line), _ => out.push((l.hunk, vec![l.line])) }
        }
        out.into_iter().filter_map(|(h, lines)| Pick::hunk(file, h).map(|p| Pick { lines: Some(lines), ..p })).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::super::{rows::Layout, web};
    use super::*;

    fn at(hunk: u32, line: u32) -> LineRef { LineRef { hunk, line } }
    fn pick(id: u32, lines: &[u32]) -> Pick { Pick { id, lines: Some(lines.to_vec()) } }
    fn open(layout: Layout) -> (DiffFile, Rows) {
        let f = DiffFile::read(&web::fixture("diff-words")).unwrap();
        let r = Rows::new(&f, layout, false);
        (f, r)
    }

    /// The steps scripts/test-git-ui.mjs takes with the mouse on the web, with its answers.
    #[test]
    fn as_the_web_with_the_mouse() {
        for (layout, lines) in [(Layout::Unified, &[5, 6, 7][..]), (Layout::Split, &[4, 5, 6, 7])] {
            let (f, r) = open(layout);
            let mut s = Selection::default();
            assert!(s.press(&f, &r, at(0, 5), How::One));
            assert_eq!((s.count(), s.words()), (1, "1 line".into()));
            assert!(s.press(&f, &r, at(1, 3), How::Range));
            assert_eq!(s.picks(&f), [pick(0, lines), pick(1, &[3])]);
            assert!(s.press(&f, &r, at(0, 6), How::More));
            assert_eq!((s.count(), s.has(at(0, 6))), (lines.len(), false));
            s.press(&f, &r, at(0, 3), How::One);
            assert_eq!(s.picks(&f), [pick(0, &[3])]);
            s.clear();
            assert!(s.is_empty() && s.picks(&f).is_empty());
        }
    }

    #[test]
    fn presses() {
        let (f, r) = open(Layout::Unified);
        let mut s = Selection::default();
        // A line without a change is not chosen; Shift with nothing pressed before is a press.
        assert!(!s.press(&f, &r, at(0, 0), How::One) && s.is_empty());
        assert!(s.press(&f, &r, at(0, 4), How::Range) && s.count() == 1);
        // The same line again lets it go; upwards is a range too.
        assert!(s.press(&f, &r, at(0, 4), How::One) && s.is_empty());
        s.press(&f, &r, at(1, 3), How::One);
        s.press(&f, &r, at(0, 6), How::Range);
        assert_eq!(s.picks(&f), [pick(0, &[6, 7]), pick(1, &[3])]);
        assert!(!s.press(&f, &r, at(9, 9), How::One));
    }

    #[test]
    fn a_drag_follows_the_pointer() {
        let (f, r) = open(Layout::Unified);
        let mut s = Selection::default();
        s.press(&f, &r, at(0, 4), How::One);
        // Over lines without a change, into the next hunk, and back.
        assert!(s.drag(&f, &r, at(1, 4)));
        assert_eq!(s.picks(&f), [pick(0, &[4, 5, 6, 7]), pick(1, &[3])]);
        assert!(s.drag(&f, &r, at(0, 5)));
        assert!(!s.drag(&f, &r, at(0, 5)));
        assert_eq!(s.picks(&f), [pick(0, &[4, 5])]);
        assert!(s.drag(&f, &r, at(0, 1)));
        assert_eq!(s.picks(&f), [pick(0, &[3, 4])]);
        s.release();
        assert!(!s.drag(&f, &r, at(1, 3)));
        // With Ctrl what was chosen stays.
        s.press(&f, &r, at(1, 3), How::More);
        s.drag(&f, &r, at(0, 7));
        assert_eq!(s.picks(&f), [pick(0, &[3, 4, 7]), pick(1, &[3])]);
    }

    /// Review 3: through a layout the choice stays; a new answer with the same lines only takes its token; other lines
    /// while lines are chosen keep the old diff and token (never other lines than the chosen ones); with nothing
    /// chosen, the new diff.
    #[test]
    fn it_stays_through_a_layout_and_a_new_answer() {
        let (f, r) = open(Layout::Split);
        let mut s = Selection::default();
        s.press(&f, &r, at(0, 7), How::One);
        s.press(&f, &r, at(1, 3), How::More);
        let r = Rows::new(&f, Layout::Unified, false);
        s.press(&f, &r, at(0, 7), How::Range);
        assert_eq!(s.count(), 2);
        let mut shown = f.clone();
        let mut newer = f.clone();
        newer.token = "tok-2".into();
        assert_eq!(s.fresh(&mut shown, newer), Fresh::Token);
        assert_eq!((shown.token.as_str(), s.count()), ("tok-2", 2));
        let mut less = f.clone();
        less.hunks.truncate(1);
        less.token = "tok-3".into();
        assert_eq!(s.fresh(&mut shown, less.clone()), Fresh::Stale);
        assert_eq!((shown.token.as_str(), shown.hunks.len(), s.picks(&shown)), ("tok-2", 2, vec![pick(0, &[7]), pick(1, &[3])]));
        let v = request(&shown, &Of::Work, Act::Stage, &s.picks(&shown));
        assert_eq!(v["diff"], "tok-2", "the old token with the old lines");
        s.clear();
        assert_eq!(s.fresh(&mut shown, less.clone()), Fresh::Took);
        assert_eq!(shown, less);
    }

    /// Review 12: a press that lets a line go is not undone by the next small move.
    #[test]
    fn a_small_move_after_a_press_is_no_drag() {
        let (f, r) = open(Layout::Unified);
        let mut s = Selection::default();
        s.press(&f, &r, at(0, 4), How::One);
        assert!(s.press(&f, &r, at(0, 4), How::One) && s.is_empty(), "the one line let go");
        assert!(!s.drag(&f, &r, at(0, 4)) && s.is_empty());
        s.release();
        s.press(&f, &r, at(0, 4), How::One);
        s.press(&f, &r, at(0, 6), How::More);
        assert!(s.press(&f, &r, at(0, 6), How::More) && !s.has(at(0, 6)), "Ctrl takes it away");
        assert!(!s.drag(&f, &r, at(0, 6)) && !s.has(at(0, 6)));
        // Left and come back: a drag from it; Ctrl's let-go stays let go beside the lines passed.
        assert!(s.drag(&f, &r, at(0, 7)));
        assert_eq!(s.picks(&f), [pick(0, &[4, 6, 7])]);
    }

    #[test]
    fn what_is_sent() {
        let (f, r) = open(Layout::Unified);
        assert_eq!(Pick::change(&f, &r.changes[0]), Some(Pick { id: 0, lines: None }));
        let whole = DiffFile::read(&web::fixture("diff-nonewline")).unwrap();
        let rows = Rows::new(&whole, Layout::Unified, true);
        assert_eq!(Pick::change(&whole, &rows.changes[1]), Some(pick(0, &rows.changes[1].lines)));
        let v = request(&f, &Of::Work, Act::Stage, &[pick(0, &[3, 5]), Pick::hunk(&f, 1).unwrap()]);
        assert_eq!(v, json!({ "act": "lines", "file": "src/a.js", "of": "work", "to": "stage", "diff": "tok-1", "hunks": [{ "id": 0, "lines": [3, 5] }, { "id": 1 }] }));
        assert_eq!((Act::offered(&Of::Work, false), Act::offered(&Of::Index, false), Act::offered(&Of::Work, true)), (&[Act::Stage, Act::Discard][..], &[Act::Unstage][..], &[Act::Stage][..]));
        assert!(Act::offered(&Of::Index, true).is_empty() && Act::offered(&Of::Stash("s".into()), false).is_empty());
    }
}
