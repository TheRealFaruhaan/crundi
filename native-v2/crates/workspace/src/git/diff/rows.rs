//! The rows of a diff and its changes, made once per answer and layout (the web's `rows`, app/vendor/crundi-diff.js):
//! unified or side by side, changed parts or the whole file, in one list. A row is a few numbers that point into the
//! `DiffFile`: a list takes it by index, and a line's text is read where it is.

use super::model::{plural, DiffFile, Kind, Line, LineRef};

/// The Unified | Side by side switch shows from this width of the view's own box; under it, and always in a panel, the
/// diff is compact: unified, one column of numbers, long lines wrapped.
pub const WIDE: f32 = 641.;
/// Until the person chooses: side by side from this width, unified below.
pub const SPLIT_AT: f32 = 900.;
/// A tab goes to the next stop of this many columns.
pub const TAB: usize = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Layout { Unified, Split }

impl Layout {
    /// The layout at `width`: what the person chose, once there is room for the choice.
    pub fn at(width: f32, chosen: Option<Layout>, compact: bool) -> Layout {
        if compact || width < WIDE { return Layout::Unified; }
        chosen.unwrap_or(if width >= SPLIT_AT { Layout::Split } else { Layout::Unified })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Side { Old, New }

/// One row. `hunk` and the lines are indexes into the `DiffFile`; `change` into `Rows::changes`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Row {
    /// A hunk's head and its actions (changed parts only).
    Hunk { hunk: u32 },
    /// Lines left out between two hunks of a whole file that came in several.
    Gap { hunk: u32 },
    /// A change's head and its actions (whole file only).
    Change { hunk: u32, change: u32 },
    Line { hunk: u32, line: u32 },
    /// Side by side; a side with no line is drawn as a filler.
    Pair { hunk: u32, old: Option<u32>, new: Option<u32> },
    /// "No newline at end of file", under the side it is about.
    NoNewline { hunk: u32, line: u32, side: Side },
}

impl Row {
    pub fn hunk(self) -> u32 {
        match self { Row::Hunk { hunk } | Row::Gap { hunk } | Row::Change { hunk, .. } | Row::Line { hunk, .. } | Row::Pair { hunk, .. } | Row::NoNewline { hunk, .. } => hunk }
    }

    /// The line of a side of the row. A unified line stands on both.
    pub fn on(self, side: Side) -> Option<LineRef> {
        let (hunk, line) = match (self, side) {
            (Row::Line { hunk, line }, _) => (hunk, line),
            (Row::Pair { hunk, old, .. }, Side::Old) => (hunk, old?),
            (Row::Pair { hunk, new, .. }, Side::New) => (hunk, new?),
            _ => return None,
        };
        Some(LineRef { hunk, line })
    }
}

/// A run of removed and added lines: what "Change 2 of 5" and the arrows step over, and what one Stage takes.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Change {
    pub hunk: u32,
    /// Its changed lines in the hunk, in order.
    pub lines: Vec<u32>,
    /// The row a step scrolls to: in the whole file its head, else its first line.
    pub row: u32,
    /// The hunk has no other change, so the hunk is sent whole.
    pub whole: bool,
}

impl Change {
    /// The change's head in the whole file: "Change 2, 3 lines". `n` counts from 0.
    pub fn words(&self, n: usize) -> String { format!("Change {}, {}", n + 1, plural(self.lines.len(), "line")) }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Rows {
    pub layout: Layout,
    pub whole: bool,
    rows: Vec<Row>,
    pub changes: Vec<Change>,
    /// The columns of the longest line, for the width the text scrolls in. Counted as the web counts it: UTF-16 units
    /// with tabs to their stops, a line without a change only measured when its plain length is past the longest yet.
    pub longest: usize,
    /// The digits of the largest line number (one at least), for the numbers' width.
    pub digits: usize,
    /// Each line's row, by hunk and line.
    places: Vec<Vec<u32>>,
}

/// UTF-16 units of a line, as the web and the server count.
fn units(t: &str) -> usize { if t.is_ascii() { t.len() } else { t.encode_utf16().count() } }

/// The columns of a line with its tabs at their stops.
fn columns(t: &str) -> usize {
    if !t.contains('\t') { return units(t); }
    t.chars().fold(0, |n, c| n + if c == '\t' { TAB - n % TAB } else { c.len_utf16() })
}

impl Rows {
    pub fn new(file: &DiffFile, layout: Layout, whole: bool) -> Rows {
        let count: usize = file.hunks.iter().map(|h| h.lines.len() + 1).sum();
        let mut out = Rows { layout, whole, rows: Vec::with_capacity(count), changes: vec![], longest: 0, digits: 1, places: Vec::with_capacity(file.hunks.len()) };
        let mut last = 0;
        for (h, hunk) in file.hunks.iter().enumerate() {
            let (h, lines) = (h as u32, &hunk.lines);
            if !whole { out.rows.push(Row::Hunk { hunk: h }); } else if h > 0 { out.rows.push(Row::Gap { hunk: h }); }
            let mut places = vec![0; lines.len()];
            let (first_change, mut changed) = (out.changes.len(), 0);
            let mut i = 0;
            while i < lines.len() {
                let l = &lines[i];
                if !l.changed() {
                    if units(&l.text) > out.longest { out.longest = columns(&l.text); }
                    last = last.max(l.old.unwrap_or(0)).max(l.new.unwrap_or(0));
                    places[i] = out.rows.len() as u32;
                    let line = i as u32;
                    out.rows.push(match (l.kind, layout) {
                        // On its own, after a line both sides have: the new side's.
                        (Kind::NoNewline, _) => Row::NoNewline { hunk: h, line, side: Side::New },
                        (_, Layout::Unified) => Row::Line { hunk: h, line },
                        (_, Layout::Split) => Row::Pair { hunk: h, old: Some(line), new: Some(line) },
                    });
                    i += 1;
                    continue;
                }
                let start = i;
                while i < lines.len() && lines[i].kind != Kind::Same {
                    out.longest = out.longest.max(columns(&lines[i].text));
                    last = last.max(lines[i].old.unwrap_or(0)).max(lines[i].new.unwrap_or(0));
                    i += 1;
                }
                let run = start as u32..i as u32;
                let of = |k: Kind| run.clone().filter(move |i| lines[*i as usize].kind == k);
                let row = out.rows.len() as u32;
                let picks: Vec<u32> = run.clone().filter(|i| lines[*i as usize].changed()).collect();
                changed += picks.len();
                if whole { out.rows.push(Row::Change { hunk: h, change: out.changes.len() as u32 }); }
                out.changes.push(Change { hunk: h, lines: picks, row, whole: false });
                let end = |line: u32| Row::NoNewline { hunk: h, line, side: if lines[line as usize - 1].kind == Kind::Removed { Side::Old } else { Side::New } };
                match layout {
                    Layout::Unified => for line in run.clone() {
                        places[line as usize] = out.rows.len() as u32;
                        out.rows.push(if lines[line as usize].kind == Kind::NoNewline { end(line) } else { Row::Line { hunk: h, line } });
                    },
                    // The nth removed line beside the nth added one.
                    Layout::Split => {
                        let (mut dels, mut adds) = (of(Kind::Removed), of(Kind::Added));
                        loop {
                            let (old, new) = (dels.next(), adds.next());
                            if old.is_none() && new.is_none() { break; }
                            for line in [old, new].into_iter().flatten() { places[line as usize] = out.rows.len() as u32; }
                            out.rows.push(Row::Pair { hunk: h, old, new });
                        }
                        for line in of(Kind::NoNewline) {
                            places[line as usize] = out.rows.len() as u32;
                            out.rows.push(end(line));
                        }
                    }
                }
            }
            for c in &mut out.changes[first_change..] { c.whole = c.lines.len() == changed; }
            out.places.push(places);
        }
        out.digits = last.max(1).ilog10() as usize + 1;
        out
    }

    pub fn len(&self) -> usize { self.rows.len() }
    pub fn is_empty(&self) -> bool { self.rows.is_empty() }
    pub fn get(&self, i: usize) -> Option<Row> { self.rows.get(i).copied() }
    pub fn iter(&self) -> impl Iterator<Item = Row> + '_ { self.rows.iter().copied() }

    /// The row a line stands in.
    pub fn row_of(&self, at: LineRef) -> Option<usize> { self.places.get(at.hunk as usize)?.get(at.line as usize).map(|r| *r as usize) }

    /// The change that a view with `row` at its top is in: the last one that starts there or above.
    pub fn change_at(&self, row: usize) -> Option<usize> { self.changes.partition_point(|c| c.row as usize <= row).checked_sub(1) }

    /// The change after the one shown (none yet: the first), staying at the last.
    pub fn next(&self, at: Option<usize>) -> Option<usize> { self.changes.len().checked_sub(1).map(|last| at.map_or(0, |a| a + 1).min(last)) }

    /// The change before the one shown, staying at the first.
    pub fn prev(&self, at: Option<usize>) -> Option<usize> { self.changes.len().checked_sub(1).map(|last| at.unwrap_or(0).saturating_sub(1).min(last)) }

    /// "Change 2 of 5"; before one is shown "5 changes"; nothing without changes.
    pub fn at_words(&self, at: Option<usize>) -> String {
        match (at, self.changes.len()) {
            (_, 0) => String::new(),
            (None, n) => plural(n, "change"),
            (Some(a), n) => format!("Change {} of {n}", a + 1),
        }
    }
}

/// The unchanged lines folded away over a hunk: how many of the file's lines stand between it and the hunk before (or
/// the file's start). What is after the last hunk is not known; "Whole file" shows them all.
pub fn folded(file: &DiffFile, hunk: usize) -> u32 {
    // git counts an empty side from the line before it.
    let start = |h: &super::model::Hunk| if h.old_lines == 0 { h.old_start } else { h.old_start.saturating_sub(1) };
    let Some(h) = file.hunks.get(hunk) else { return 0 };
    let before = hunk.checked_sub(1).map_or(0, |b| { let b = &file.hunks[b]; start(b) + b.old_lines });
    start(h).saturating_sub(before)
}

/// The number beside a line: side by side its own side's; compact the new line's alone (a removed line has none).
pub fn number(l: &Line, side: Side) -> Option<u32> { match side { Side::Old => l.old, Side::New => l.new } }

#[cfg(test)]
pub(super) mod tests {
    use super::super::web;
    use super::*;
    use serde_json::{json, Value};
    use std::sync::Arc;

    fn read(name: &str) -> DiffFile { DiffFile::read(&web::fixture(name)).unwrap() }

    /// The rows in the web's own shape.
    pub fn wire(r: &Rows) -> Value {
        let no = |l: Option<u32>| l.map_or(-1, |l| l as i64);
        let rows: Vec<Value> = r.iter().map(|row| match row {
            Row::Hunk { hunk } => json!({ "t": "hunk", "h": hunk }),
            Row::Gap { hunk } => json!({ "t": "gap", "h": hunk }),
            Row::Change { hunk, change } => json!({ "t": "chg", "h": hunk, "c": change }),
            Row::Line { hunk, line } => json!({ "t": "line", "h": hunk, "i": line }),
            Row::Pair { hunk, old, new } => json!({ "t": "pair", "h": hunk, "l": no(old), "r": no(new) }),
            Row::NoNewline { hunk, line, side } => json!({ "t": "eof", "h": hunk, "i": line, "side": if side == Side::Old { "a" } else { "b" } }),
        }).collect();
        let changes: Vec<Value> = r.changes.iter().enumerate().map(|(n, c)| json!({ "n": n, "h": c.hunk, "lines": c.lines, "row": c.row, "whole": c.whole, "first": c.row + r.whole as u32 })).collect();
        json!({ "rows": rows, "changes": changes, "maxLen": r.longest, "digits": r.digits })
    }

    const ALL: [(Layout, bool); 4] = [(Layout::Unified, false), (Layout::Split, false), (Layout::Unified, true), (Layout::Split, true)];

    #[test]
    fn every_fixture_as_the_web() {
        for name in web::DIFFS {
            let f = read(name);
            for (layout, whole) in ALL {
                let Some(want) = web::run("D.rows(input.file, input.o)", &json!({ "file": web::fixture(name), "o": { "mode": if layout == Layout::Split { "split" } else { "unified" }, "whole": whole } })) else { return };
                assert_eq!(wire(&Rows::new(&f, layout, whole)), want, "{name} {layout:?} whole {whole}");
            }
        }
    }

    #[test]
    fn side_by_side_pairs() {
        let f = read("diff-words");
        let r = Rows::new(&f, Layout::Split, false);
        assert_eq!((r.len(), r.changes.len(), r.digits), (2 + 9 + 6 + 1, 2, 2));
        assert_eq!(r.get(4), Some(Row::Pair { hunk: 0, old: Some(3), new: Some(5) }));
        assert_eq!(r.get(6), Some(Row::Pair { hunk: 0, old: None, new: Some(7) }));
        assert_eq!((r.get(6).unwrap().on(Side::Old), r.get(6).unwrap().on(Side::New)), (None, Some(LineRef { hunk: 0, line: 7 })));
        assert_eq!(r.get(r.len() - 1), Some(Row::NoNewline { hunk: 1, line: 6, side: Side::New }));
        assert_eq!(r.get(r.len()), None);
        assert_eq!(r.changes[0], Change { hunk: 0, lines: vec![3, 4, 5, 6, 7], row: 4, whole: true });
        // Its numbers and its changed words.
        let (a, b) = (f.line(LineRef { hunk: 0, line: 3 }).unwrap(), f.line(LineRef { hunk: 0, line: 5 }).unwrap());
        assert_eq!((number(a, Side::Old), number(a, Side::New), number(b, Side::New)), (Some(10), None, Some(10)));
        assert_eq!((&a.text[a.words[0].clone()], &b.text[b.words[0].clone()]), ("1", "2"));
    }

    #[test]
    fn whole_file_heads_and_steps() {
        let f = read("diff-nonewline");
        let r = Rows::new(&f, Layout::Unified, true);
        assert_eq!(r.changes.len(), 2);
        assert!(!r.changes[0].whole);
        let head = r.changes[0].row as usize;
        assert_eq!(r.get(head), Some(Row::Change { hunk: 0, change: 0 }));
        assert_eq!((r.changes[0].words(0), r.changes[1].words(1)), ("Change 1, 5 lines".into(), "Change 2, 1 line".into()));
        assert_eq!((r.change_at(0), r.change_at(head), r.change_at(r.len())), (None, Some(0), Some(1)));
        assert_eq!((r.next(None), r.next(Some(0)), r.next(Some(1)), r.prev(Some(1)), r.prev(None)), (Some(0), Some(1), Some(1), Some(0), Some(0)));
        assert_eq!((r.at_words(None), r.at_words(Some(1))), ("2 changes".into(), "Change 2 of 2".into()));
        let none = Rows::new(&read("diff-renamed"), Layout::Unified, false);
        assert_eq!((none.is_empty(), none.next(None), none.at_words(None)), (true, None, String::new()));
    }

    #[test]
    fn what_is_folded() {
        let f = read("diff-words");
        // Lines 1 to 6 over the first hunk; 15 to 35 between the two.
        assert_eq!((folded(&f, 0), folded(&f, 1), folded(&f, 2)), (6, 21, 0));
        assert_eq!((folded(&read("diff-new"), 0), folded(&read("diff-nonewline"), 0)), (0, 0));
    }

    #[test]
    fn the_layout_by_width() {
        use Layout::*;
        assert_eq!((Layout::at(640., Some(Split), false), Layout::at(641., Some(Split), false)), (Unified, Split));
        assert_eq!((Layout::at(899., None, false), Layout::at(900., None, false), Layout::at(1400., Some(Unified), false)), (Unified, Split, Unified));
        assert_eq!(Layout::at(1400., Some(Split), true), Unified);
    }

    #[test]
    fn a_long_diff_shares_its_text() {
        let f = web::long(20_000);
        let texts: Vec<Arc<str>> = f.hunks[0].lines.iter().map(|l| l.text.clone()).collect();
        for (layout, whole) in ALL {
            let r = Rows::new(&f, layout, whole);
            // Every line stands in the row its place says, and is the answer's own text.
            for (i, t) in texts.iter().enumerate() {
                let at = LineRef { hunk: 0, line: i as u32 };
                let row = r.get(r.row_of(at).unwrap()).unwrap();
                assert!(row.on(Side::Old) == Some(at) || row.on(Side::New) == Some(at));
                assert!(Arc::ptr_eq(t, &f.line(at).unwrap().text));
            }
        }
        // A row is a few numbers.
        assert!(size_of::<Row>() <= 24);
    }
}
