//! The lines of a log or an output, and where each one's rows are: what
//! `log_view` and `output_box` draw. Pure (no window): the tests read it.
//!
//! A line is kept as it is shown (tabs at their stops, colour codes taken
//! out into its tints). Its rows are cut by columns of Geist Mono, at a space
//! where there is one, as `pre-wrap` does; a wide character takes two. The
//! rows' places are a running count, so what is in view is found without
//! going through the lines above it, and a new line costs only itself.

use crate::sizes::PRE_MAX;
use std::ops::Range;

/// What a line, or a stretch of one, is.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum LineKind {
    #[default]
    Plain,
    /// `t3`: a line of ours ("Not live: …"), a colour code's grey.
    Quiet,
    Ok,
    Warn,
    /// stderr.
    Bad,
    Accent,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LogLine {
    /// As the log says it ("2026-12-23 19:46:14.123"), drawn while times show.
    pub at: String,
    pub text: String,
    pub kind: LineKind,
    pub tints: Vec<(Range<usize>, LineKind)>,
    /// What a program wrote in bold (`ESC [ 1 m`).
    pub bold: Vec<Range<usize>>,
    /// Where spaces stand for a tab: a copy has the tab again.
    pub tabs: Vec<Range<usize>>,
}

/// What went off the top: its rows, and how many of the lines shown.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Gone { pub rows: usize, pub lines: usize }

impl std::ops::AddAssign for Gone { fn add_assign(&mut self, o: Gone) { self.rows += o.rows; self.lines += o.lines; } }
impl std::iter::Sum for Gone { fn sum<I: Iterator<Item = Gone>>(i: I) -> Gone { i.fold(Gone::default(), |mut a, b| { a += b; a }) } }

/// The columns a character takes.
fn cols_of(c: char) -> usize {
    match c as u32 {
        0..=0x2ff => 1,
        0x300..=0x36f | 0x200b..=0x200f | 0xfe00..=0xfe0f => 0,
        0x1100..=0x115f | 0x2e80..=0xa4cf | 0xac00..=0xd7a3 | 0xf900..=0xfaff | 0xfe30..=0xfe6f | 0xff00..=0xff60 | 0xffe0..=0xffe6 | 0x1f300..=0x1faff | 0x20000..=0x3fffd => 2,
        _ => 1,
    }
}

/// The columns of a stretch.
pub(crate) fn columns(t: &str) -> usize { if t.is_ascii() { t.len() } else { t.chars().map(cols_of).sum() } }

/// Where the rows of `t` start when `cols` fit in one (0 first, always).
pub(crate) fn wraps(t: &str, cols: usize) -> Vec<u32> {
    let mut out = vec![0u32];
    if cols == 0 || (t.is_ascii() && t.len() <= cols) { return out; }
    // The row's start, its columns so far, and the place after its last space.
    let (mut start, mut n, mut space) = (0usize, 0usize, None::<(usize, usize)>);
    for (i, c) in t.char_indices() {
        let w = cols_of(c);
        // A space that does not fit hangs at the row's end, as on the web.
        if n + w > cols && c != ' ' && i > start {
            match space {
                Some((at, upto)) if at > start => { n -= upto; start = at; }
                _ => { n = 0; start = i; }
            }
            out.push(start as u32);
            space = None;
        }
        n += w;
        if c == ' ' { space = Some((i + 1, n)); }
    }
    out
}

impl LogLine {
    pub fn new(text: &str, kind: LineKind) -> LogLine { Self::timed("", text, kind) }

    /// A line, its colour codes (`ESC [ 31 m`…) as tints and out of its words.
    pub fn timed(at: &str, raw: &str, kind: LineKind) -> LogLine {
        let raw = raw.strip_suffix('\r').unwrap_or(raw);
        let mut l = LogLine { at: at.to_string(), text: String::with_capacity(raw.len()), kind, tints: vec![], bold: vec![], tabs: vec![] };
        if !raw.bytes().any(|b| b < 0x20 || b == 0x7f) { l.text.push_str(raw); return l; }
        let (mut col, mut now, mut from, mut heavy) = (0usize, None::<LineKind>, 0usize, None::<usize>);
        let mut it = raw.char_indices().peekable();
        while let Some((i, c)) = it.next() {
            match c {
                '\t' => {
                    let (n, at) = (crate::sizes::CODE_TAB - col % crate::sizes::CODE_TAB, l.text.len());
                    l.text.extend(std::iter::repeat_n(' ', n));
                    l.tabs.push(at..at + n);
                    col += n;
                }
                '\u{1b}' => {
                    // One sequence: ESC [ … a letter; anything else after ESC is dropped with it.
                    let Some((_, '[')) = it.peek().copied() else { continue };
                    it.next();
                    let mut end = None;
                    for (k, c) in it.by_ref() { if ('\u{40}'..='\u{7e}').contains(&c) { end = Some((k, c)); break; } }
                    let Some((k, 'm')) = end else { continue };
                    for code in raw[i + 2..k].split(';') {
                        match code {
                            "1" => { heavy.get_or_insert(l.text.len()); }
                            "" | "0" | "22" => if let Some(b) = heavy.take() && l.text.len() > b { l.bold.push(b..l.text.len()); },
                            _ => {}
                        }
                        let next = match code { "" | "0" | "39" => Some(None), "2" | "30" | "90" => Some(Some(LineKind::Quiet)), "31" | "91" => Some(Some(LineKind::Bad)), "32" | "92" => Some(Some(LineKind::Ok)),
                            "33" | "93" => Some(Some(LineKind::Warn)), "34" | "35" | "36" | "94" | "95" | "96" => Some(Some(LineKind::Accent)), "37" | "97" => Some(None), _ => None };
                        let Some(next) = next else { continue };
                        if let Some(k) = now && l.text.len() > from { l.tints.push((from..l.text.len(), k)); }
                        now = next;
                        from = l.text.len();
                    }
                }
                c if (c as u32) < 0x20 || c == '\u{7f}' => {}
                c => { l.text.push(c); col += cols_of(c); }
            }
        }
        if let Some(k) = now && l.text.len() > from { l.tints.push((from..l.text.len(), k)); }
        if let Some(b) = heavy && l.text.len() > b { l.bold.push(b..l.text.len()); }
        l
    }

    /// The words of a stretch as they came: a whole tab is a tab again.
    pub fn words(&self, r: Range<usize>) -> String {
        let (mut out, mut from) = (String::new(), r.start);
        for t in self.tabs.iter().filter(|t| t.start >= r.start && t.end <= r.end) {
            out.push_str(self.text.get(from..t.start).unwrap_or_default());
            out.push('\t');
            from = t.end;
        }
        out.push_str(self.text.get(from..r.end).unwrap_or_default());
        out
    }

    /// Where `find` (lower case) stands in it, whatever the case.
    pub fn hits(&self, find: &str) -> Vec<Range<usize>> {
        if find.is_empty() { return vec![]; }
        let low = self.text.to_lowercase();
        // A letter whose lower case has another length moves what follows:
        // such a line is found by its own letters instead.
        let hay = if low.len() == self.text.len() { &low } else { &self.text };
        hay.match_indices(find).map(|(i, m)| i..i + m.len()).filter(|r| self.text.is_char_boundary(r.start) && self.text.is_char_boundary(r.end)).collect()
    }
}

/// The lines, and the rows of those shown.
#[derive(Default)]
pub struct LogBuf {
    lines: std::collections::VecDeque<LogLine>,
    /// What is shown only: lines with these words (lower case).
    find: String,
    /// The last line as it came, while it ends in no newline yet (an output
    /// that comes in pieces): a colour, a tab's stop or half a code goes on
    /// in the next piece.
    open: Option<String>,
    /// The columns a row takes (0: lines are not wrapped).
    cols: usize,
    /// Columns before a line's text (its time), while times show.
    times: bool,
    /// The lines shown, by their index, and the row each starts at.
    shown: Vec<u32>,
    rows: Vec<u32>,
    /// Where the rows of each start, for one of more rows than one.
    cuts: Vec<Box<[u32]>>,
    total: u32,
    widest: usize,
    max: usize,
}

impl LogBuf {
    pub fn new() -> LogBuf { LogBuf { max: PRE_MAX, ..Default::default() } }
    pub fn len(&self) -> usize { self.lines.len() }
    pub fn is_empty(&self) -> bool { self.lines.is_empty() }
    pub fn line(&self, i: usize) -> Option<&LogLine> { self.lines.get(i) }
    /// How many lines are shown (all, or those with the words looked for).
    pub fn shown(&self) -> usize { self.shown.len() }
    pub fn find(&self) -> &str { &self.find }
    pub fn rows(&self) -> usize { self.total as usize }
    /// The columns of the longest line shown.
    pub fn widest(&self) -> usize { self.widest }
    pub fn cols(&self) -> usize { self.cols }

    /// The time before a line's words, a space after it.
    pub fn time_of(&self, l: &LogLine) -> usize { if self.times && !l.at.is_empty() { columns(&l.at) + 1 } else { 0 } }

    /// A line's words as they are drawn: its time first while times show.
    pub fn drawn<'a>(&self, l: &'a LogLine) -> std::borrow::Cow<'a, str> { if self.time_of(l) > 0 { format!("{} {}", l.at, l.text).into() } else { l.text.as_str().into() } }
    /// Where its words start in that.
    pub fn words_at(&self, l: &LogLine) -> usize { if self.time_of(l) > 0 { l.at.len() + 1 } else { 0 } }
    /// A stretch of it as it is copied.
    pub fn copied(&self, l: &LogLine, r: Range<usize>) -> String {
        let w = self.words_at(l);
        let time = self.drawn(l).get(r.start.min(w)..r.end.min(w)).unwrap_or_default().to_string();
        time + &l.words(r.start.max(w) - w..r.end.max(w) - w)
    }
    /// How many rows a shown line takes.
    pub fn rows_of(&self, k: usize) -> usize { self.cuts.get(k).map_or(1, |c| c.len().max(1)) }
    /// The bytes of a shown line's row `n`, as it is drawn (`len` long).
    pub fn segment(&self, k: usize, n: usize, len: usize) -> Range<usize> {
        let c = self.cuts.get(k).map(|c| &c[..]).unwrap_or_default();
        c.get(n).copied().unwrap_or(0) as usize..c.get(n + 1).map(|&x| x as usize).unwrap_or(len)
    }

    fn add(&mut self, i: usize) {
        let Some(l) = self.lines.get(i) else { return };
        if !self.find.is_empty() && l.hits(&self.find).is_empty() { return; }
        let w = columns(&l.text) + self.time_of(l);
        let cuts = if self.cols == 0 || w <= self.cols { vec![] } else { wraps(&self.drawn(l), self.cols) };
        let n = cuts.len().max(1) as u32;
        self.cuts.push(cuts.into());
        self.widest = self.widest.max(w);
        self.shown.push(i as u32);
        self.rows.push(self.total);
        self.total += n;
    }

    /// Count the rows again (another width, other words, a line changed).
    pub fn lay(&mut self) {
        self.shown.clear();
        self.rows.clear();
        self.cuts.clear();
        self.total = 0;
        self.widest = 0;
        for i in 0..self.lines.len() { self.add(i); }
    }

    /// A row's columns (0: not wrapped). True when it changed.
    pub fn set_cols(&mut self, cols: usize) -> bool { if self.cols == cols { return false; } self.cols = cols; self.lay(); true }
    pub fn set_times(&mut self, on: bool) { if self.times != on { self.times = on; self.lay(); } }
    pub fn set_find(&mut self, t: &str) { let t = t.trim().to_lowercase(); if self.find != t { self.find = t; self.lay(); } }
    pub fn clear(&mut self) { self.lines.clear(); self.open = None; self.lay(); }
    /// The most lines it keeps (`PRE_MAX`; a container's log `LOG_MAX`).
    pub fn set_max(&mut self, n: usize) { self.max = n.max(1); }

    /// One whole line. Returns what went off the top (the view keeps its place by it).
    pub fn push(&mut self, l: LogLine) -> Gone {
        self.open = None;
        self.lines.push_back(l);
        if self.lines.len() <= self.max { self.add(self.lines.len() - 1); return Gone::default(); }
        // Past the most, a tenth goes at once, so the rows are counted again
        // once in a while and not at every line.
        let drop = (self.max / 10).max(1);
        let lines = self.shown.partition_point(|&i| (i as usize) < drop);
        let rows = self.rows.get(lines).copied().unwrap_or(self.total) as usize;
        self.lines.drain(..drop);
        self.lay();
        Gone { rows, lines }
    }

    /// A piece of output: its lines, the last one still open until a newline.
    pub fn append(&mut self, text: &str, kind: LineKind) -> Gone {
        let mut gone = Gone::default();
        for (n, part) in text.split_inclusive('\n').enumerate() {
            let (words, ends) = match part.strip_suffix('\n') { Some(w) => (w, true), None => (part, false) };
            let on = if n == 0 { self.open.take() } else { None };
            let raw = match on.filter(|_| self.lines.back().is_some_and(|l| l.kind == kind || words.is_empty())) {
                Some(mut raw) => {
                    if !words.is_empty() && let Some(l) = self.lines.back_mut() {
                        raw.push_str(words);
                        *l = LogLine::timed(&l.at, &raw, kind);
                        self.redo_last();
                    }
                    raw
                }
                None => { gone += self.push(LogLine::new(words, kind)); words.to_string() }
            };
            if !ends { self.open = Some(raw); }
        }
        gone
    }

    fn redo_last(&mut self) {
        let last = self.lines.len() - 1;
        if self.shown.last() == Some(&(last as u32)) { self.shown.pop(); self.cuts.pop(); self.total = self.rows.pop().unwrap_or(0); }
        self.add(last);
    }

    /// All of it, or all that is shown.
    pub fn text(&self, shown: bool) -> String {
        let mut out = String::new();
        let mut first = true;
        let mut put = |l: &LogLine| { if !std::mem::take(&mut first) { out.push('\n'); } out.push_str(&self.copied(l, 0..self.words_at(l) + l.text.len())); };
        if shown { self.shown.iter().filter_map(|&i| self.lines.get(i as usize)).for_each(&mut put) } else { self.lines.iter().for_each(&mut put) }
        out
    }

    /// The shown line a row is in, and the row's place in it.
    pub fn at_row(&self, row: usize) -> Option<(usize, usize)> {
        if row >= self.total as usize { return None; }
        let k = self.rows.partition_point(|&r| r as usize <= row) - 1;
        Some((k, row - self.rows[k] as usize))
    }
    /// The line a shown one is, and the row it starts at.
    pub fn shown_at(&self, k: usize) -> Option<(&LogLine, usize)> { Some((self.lines.get(*self.shown.get(k)? as usize)?, self.rows[k] as usize)) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn kinds(l: &LogLine) -> Vec<(&str, LineKind)> { l.tints.iter().map(|(r, k)| (&l.text[r.clone()], *k)).collect() }

    #[test]
    fn a_line_is_cut_at_a_space_where_there_is_one() {
        assert_eq!(wraps("one two three", 20), vec![0]);
        assert_eq!(wraps("one two three", 8), vec![0, 8]);
        assert_eq!(wraps("one two three", 7), vec![0, 8], "the space that does not fit hangs");
        assert_eq!(wraps("abcdefghij", 4), vec![0, 4, 8]);
        assert_eq!(wraps("ab abcdefghij", 4), vec![0, 3, 7, 11]);
        assert_eq!(wraps("日本語", 4), vec![0, 6], "a wide character takes two columns");
        assert_eq!(wraps("", 4), vec![0]);
        assert_eq!(wraps("abc", 0), vec![0]);
    }

    #[test]
    fn colour_codes_are_tints() {
        let l = LogLine::new("\u{1b}[32mok\u{1b}[0m done \u{1b}[1;31mno\u{1b}[39m\ta\r", LineKind::Plain);
        assert_eq!(l.text, "ok done no  a");
        assert_eq!(kinds(&l), vec![("ok", LineKind::Ok), ("no", LineKind::Bad)]);
        assert_eq!(LogLine::new("a\u{1b}[2Kb", LineKind::Plain).text, "ab");
        assert_eq!(LogLine::new("a\u{1b}", LineKind::Plain).text, "a");
    }

    #[test]
    fn the_rows_are_counted_as_the_lines_come() {
        let mut b = LogBuf::new();
        b.set_cols(8);
        for t in ["one two three", "four", "abcdefghijklmnopqrst"] { b.push(LogLine::new(t, LineKind::Plain)); }
        assert_eq!((b.rows(), b.shown()), (2 + 1 + 3, 3));
        assert_eq!(b.at_row(0), Some((0, 0)));
        assert_eq!(b.at_row(1), Some((0, 1)));
        assert_eq!(b.at_row(2), Some((1, 0)));
        assert_eq!(b.at_row(5), Some((2, 2)));
        assert_eq!(b.at_row(6), None);
        // The same counted all at once.
        let was: Vec<_> = (0..6).map(|r| b.at_row(r)).collect();
        b.lay();
        assert_eq!(was, (0..6).map(|r| b.at_row(r)).collect::<Vec<_>>());
    }

    #[test]
    fn only_the_lines_with_the_words() {
        let mut b = LogBuf::new();
        for t in ["GET /api 200", "restart now", "get /x 404"] { b.push(LogLine::new(t, LineKind::Plain)); }
        b.set_find(" GET ");
        assert_eq!((b.shown(), b.rows()), (2, 2));
        assert_eq!(b.shown_at(1).unwrap().0.text, "get /x 404");
        assert_eq!(b.line(0).unwrap().hits("get"), vec![0..3]);
        b.push(LogLine::new("nothing", LineKind::Plain));
        assert_eq!(b.shown(), 2);
        assert_eq!(b.text(true), "GET /api 200\nget /x 404");
        b.set_find("");
        assert_eq!(b.shown(), 4);
    }

    #[test]
    fn output_in_pieces_is_whole_lines() {
        let mut b = LogBuf::new();
        b.append("Comp", LineKind::Plain);
        b.append("iling\nerr", LineKind::Plain);
        b.append("or: no\n", LineKind::Bad);
        b.append("done", LineKind::Plain);
        // What went wrong starts a line of its own.
        assert_eq!(b.text(false), "Compiling\nerr\nor: no\ndone");
        assert_eq!(b.line(2).unwrap().kind, LineKind::Bad);
        assert_eq!(b.rows(), 4);
    }

    #[test]
    fn the_oldest_go_past_the_most() {
        let mut b = LogBuf::new();
        b.max = 10;
        let gone: Gone = (0..25).map(|i| b.push(LogLine::new(&format!("line {i}"), LineKind::Plain))).sum();
        assert_eq!((b.len(), gone), (10, Gone { rows: 15, lines: 15 }));
        assert_eq!(b.shown_at(0).unwrap().0.text, "line 15");
        // Only those that are shown count.
        b.set_find("7");
        assert_eq!(b.push(LogLine::new("line 25", LineKind::Plain)), Gone::default());
        b.push(LogLine::new("line 26", LineKind::Plain));
        assert_eq!(b.push(LogLine::new("line 27", LineKind::Plain)), Gone { rows: 1, lines: 1 });
    }

    #[test]
    fn bold_is_kept_and_a_tab_is_copied_as_one() {
        let l = LogLine::new("\u{1b}[1mPASS\u{1b}[22m a \u{1b}[1;32mb\tc\u{1b}[0m d", LineKind::Plain);
        assert_eq!(l.text, "PASS a b    c d");
        assert_eq!(l.bold.iter().map(|r| &l.text[r.clone()]).collect::<Vec<_>>(), vec!["PASS", "b    c"]);
        assert_eq!(l.words(0..l.text.len()), "PASS a b\tc d");
        // Half a tab is its spaces.
        assert_eq!(l.words(7..10), "b  ");
        let mut b = LogBuf::new();
        b.append("a\tb\n\n\tc", LineKind::Plain);
        assert_eq!(b.text(false), "a\tb\n\n\tc");
        b.clear();
        b.append("\n\nx", LineKind::Plain);
        assert_eq!(b.text(false), "\n\nx", "an empty first line is a line");
        b.push(LogLine::timed("19:46", "x\ty", LineKind::Plain));
        b.set_times(true);
        let l = b.line(3).unwrap();
        assert_eq!((b.copied(l, 0..11), b.copied(l, 3..7), b.copied(l, 6..11)), ("19:46 x\ty".into(), "46 x".into(), "x\ty".into()));
    }

    #[test]
    fn a_line_in_pieces_is_read_as_one() {
        let mut b = LogBuf::new();
        b.append("ab\u{1b}[3", LineKind::Plain);
        b.append("1mno\t", LineKind::Plain);
        b.append("so\n", LineKind::Plain);
        let l = b.line(0).unwrap();
        assert_eq!((l.text.as_str(), kinds(l)), ("abno    so", vec![("no    so", LineKind::Bad)]));
        assert_eq!(b.len(), 1);
    }

    #[test]
    fn times_are_part_of_a_row() {
        let mut b = LogBuf::new();
        b.push(LogLine::timed("19:46:14", "hello there", LineKind::Plain));
        b.set_cols(12);
        assert_eq!(b.rows(), 1);
        b.set_times(true);
        assert_eq!(b.rows(), 2, "cut after the time");
        assert_eq!(b.text(false), "19:46:14 hello there");
    }
}
