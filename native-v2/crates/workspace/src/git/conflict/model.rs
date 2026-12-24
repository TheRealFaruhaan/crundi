//! A file in conflict as the server gives it (`/api/git/conflict`), what is
//! chosen of it, the text that comes of that, and the rows it is drawn in.
//! Nothing here draws or asks.

use serde_json::Value;
use std::{collections::BTreeMap, ops::Range};

/// A piece of the file, its line ends all `\n`, and where its lines are in it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Piece { raw: String, lines: Vec<Range<usize>> }
impl Piece {
    pub fn new(t: &str) -> Piece {
        let raw = t.replace("\r\n", "\n");
        let mut lines = vec![];
        let mut at = 0;
        for l in raw.split_inclusive('\n') { lines.push(at..at + l.trim_end_matches('\n').len()); at += l.len(); }
        Piece { raw, lines }
    }
    /// (A list of lines is one too.)
    fn read(v: &Value) -> Option<Piece> {
        match v {
            Value::String(s) => Some(Piece::new(s)),
            Value::Array(l) => Some(Piece::new(&l.iter().filter_map(Value::as_str).map(|x| format!("{x}\n")).collect::<String>())),
            _ => None,
        }
    }
    pub fn len(&self) -> usize { self.lines.len() }
    pub fn is_empty(&self) -> bool { self.lines.is_empty() }
    pub fn line(&self, i: usize) -> Option<&str> { self.raw.get(self.lines.get(i)?.clone()) }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Part { Same(Piece), Clash { a: Piece, b: Piece, base: Option<Piece> } }

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Side { A, B }
impl Side { pub const BOTH: [Side; 2] = [Side::A, Side::B]; pub fn wire(self) -> &'static str { if self == Side::A { "a" } else { "b" } } }

/// What is kept of one conflict: a side, or both, in this order.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pick { A, B, Ab, Ba }
impl Pick {
    pub fn wire(self) -> &'static str { match self { Pick::A => "a", Pick::B => "b", Pick::Ab => "ab", Pick::Ba => "ba" } }
    pub fn sides(self) -> &'static [Side] { match self { Pick::A => &[Side::A], Pick::B => &[Side::B], Pick::Ab => &[Side::A, Side::B], Pick::Ba => &[Side::B, Side::A] } }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Name { pub label: String, pub sub: String, pub yours: bool }

/// How it is resolved: by its parts, or one way for all of it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape { Text, /** Deleted in one side or both. */ Deleted, /** Added in one side only. */ Added, Binary, TooBig }

#[derive(Clone, Debug, PartialEq)]
pub struct Conflict { pub kind: String, pub shape: Shape, pub token: Value, pub crlf: bool, pub names: [Name; 2], pub parts: Vec<Part> }

impl Conflict {
    pub fn read(v: &Value) -> Conflict {
        let t = |v: &Value| v.as_str().unwrap_or("").to_string();
        let name = |k: &str| { let s = &v["sides"][k]; Name { label: t(&s["label"]), sub: t(&s["sub"]), yours: s["yours"] == true } };
        let kind = t(&v["kind"]);
        let shape = if v["tooBig"] == true { Shape::TooBig } else if kind.contains("deleted") { Shape::Deleted } else if kind.starts_with("added-by-") { Shape::Added } else if v["binary"] == true { Shape::Binary } else { Shape::Text };
        let parts = v["parts"].as_array().into_iter().flatten().map(|p| if p["n"].is_null() && p["a"].is_null() {
            Part::Same(Piece::read(&p["t"]).or_else(|| Piece::read(&p["text"])).unwrap_or_default())
        } else { Part::Clash { a: Piece::read(&p["a"]).unwrap_or_default(), b: Piece::read(&p["b"]).unwrap_or_default(), base: Piece::read(&p["base"]) } }).collect();
        Conflict { shape, token: v["token"].clone(), crlf: v["eol"] == "crlf", names: [name("a"), name("b")], parts, kind }
    }
    pub fn name(&self, s: Side) -> &Name { &self.names[s as usize] }
    pub fn clash(&self, c: usize) -> Option<(&Piece, &Piece, Option<&Piece>)> { self.parts.iter().filter_map(|p| match p { Part::Clash { a, b, base } => Some((a, b, base.as_ref())), _ => None }).nth(c) }
    pub fn count(&self) -> usize { self.parts.iter().filter(|p| matches!(p, Part::Clash { .. })).count() }

    /// A side in a button: its branch, else the commit in its words, else whose it is.
    pub fn use_label(&self, s: Side) -> String {
        let n = self.name(s);
        let lab = if n.label.is_empty() { if s == Side::A { "this side" } else { "the other side" } } else { &n.label };
        if !lab.contains(char::is_whitespace) && lab.chars().count() <= 32 { return lab.into(); }
        let hash = |t: &str| t.split(|c: char| !c.is_ascii_alphanumeric()).find(|w| (7..=40).contains(&w.len()) && w.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f'))).map(|w| w[..7].to_string());
        hash(&n.sub).or_else(|| hash(lab)).unwrap_or_else(|| if n.yours { "your commit" } else { "the other side" }.into())
    }
    pub fn pick_label(&self, p: Pick) -> String {
        match p { Pick::A => self.use_label(Side::A), Pick::B => self.use_label(Side::B), Pick::Ab => format!("Both, {} first", self.use_label(Side::A)), Pick::Ba => format!("Both, {} first", self.use_label(Side::B)) }
    }
    /// The side that has no file, for one that was deleted or added; none: both deleted it.
    pub fn gone(&self) -> Option<Side> { if self.kind.ends_with("-by-us") { Some(Side::A) } else if self.kind.ends_with("-by-them") { Some(Side::B) } else { None } }

    /// The file as text: what is chosen in its place, the rest between git's markers.
    pub fn text(&self, picks: &Picks) -> String {
        let (mut out, mut c) = (String::new(), 0);
        for p in &self.parts {
            match p {
                Part::Same(t) => out += &t.raw,
                Part::Clash { a, b, .. } => {
                    match picks.get(&c) {
                        Some(k) => for (i, s) in k.sides().iter().enumerate() {
                            // (Two sides joined need a line break between them; the server writes one too.)
                            if i > 0 && !out.is_empty() && !out.ends_with('\n') { out.push('\n'); }
                            out += if *s == Side::A { &a.raw } else { &b.raw };
                        },
                        None => {
                            let end = |t: &str| if t.is_empty() || t.ends_with('\n') { "" } else { "\n" };
                            out += &format!("<<<<<<< {}\n{}{}=======\n{}{}>>>>>>> {}\n", self.names[0].label, a.raw, end(&a.raw), b.raw, end(&b.raw), self.names[1].label);
                        }
                    }
                    c += 1;
                }
            }
        }
        out
    }
}

/// The choice made in each conflict, by its number in the file.
pub type Picks = BTreeMap<usize, Pick>;

/// A row of the file on the screen. `n`: the number of the line.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Row {
    Line { part: usize, line: usize, n: usize },
    /// The two sides' heads beside each other, and their lines.
    Heads { c: usize },
    Two { c: usize, line: usize, n: usize },
    /// A side's head over its lines, where there is no room for two.
    Head { c: usize, side: Side },
    One { c: usize, side: Side, line: usize, n: usize },
    /// The room under a side's lines.
    Pad { c: usize, two: bool },
    BaseHead { c: usize },
    Base { c: usize, line: usize },
    BaseNone { c: usize },
    Foot { c: usize },
    DoneHead { c: usize },
    Done { c: usize, side: Side, line: usize, n: usize },
    DoneFoot { c: usize },
    Whole,
}
impl Row {
    /// Where a conflict starts.
    pub fn starts(&self) -> Option<usize> { match self { Row::Heads { c } | Row::Head { c, side: Side::A } | Row::DoneHead { c } => Some(*c), _ => None } }
}

/// The rows of a file. `two`: there is room for the sides beside each other; `base`: whose lines before either changed
/// them are shown.
pub fn rows(f: &Conflict, picks: &Picks, base: &std::collections::HashSet<usize>, two: bool) -> Vec<Row> {
    let (mut out, mut n, mut c) = (vec![], 1, 0);
    for (part, p) in f.parts.iter().enumerate() {
        match p {
            Part::Same(t) => for line in 0..t.len() { out.push(Row::Line { part, line, n }); n += 1; },
            Part::Clash { a, b, base: was } => {
                let of = |s: Side| if s == Side::A { a.len() } else { b.len() };
                if let Some(k) = picks.get(&c) {
                    out.push(Row::DoneHead { c });
                    for s in k.sides() { for line in 0..of(*s) { out.push(Row::Done { c, side: *s, line, n }); n += 1; } }
                    out.push(Row::DoneFoot { c });
                } else {
                    let most = a.len().max(b.len());
                    if two {
                        out.push(Row::Heads { c });
                        out.extend((0..most).map(|line| Row::Two { c, line, n: n + line }));
                        out.push(Row::Pad { c, two });
                    } else {
                        for s in Side::BOTH {
                            out.push(Row::Head { c, side: s });
                            out.extend((0..of(s)).map(|line| Row::One { c, side: s, line, n: n + line }));
                            out.push(Row::Pad { c, two });
                        }
                    }
                    if let Some(t) = was.as_ref().filter(|_| base.contains(&c)) {
                        out.push(Row::BaseHead { c });
                        if t.is_empty() { out.push(Row::BaseNone { c }) }
                        out.extend((0..t.len()).map(|line| Row::Base { c, line }));
                        out.push(Row::Pad { c, two: false });
                    }
                    out.push(Row::Foot { c });
                    n += most;
                }
                c += 1;
            }
        }
    }
    out.push(Row::Whole);
    out
}

/// What of a text is still between git's markers.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ink { A, Was, B, Marker }
pub fn inks(text: &str) -> Vec<(Range<usize>, Ink)> {
    let mark = |l: &str, m: &str| l.strip_prefix(m).is_some_and(|r| r.is_empty() || r.starts_with(' '));
    let mut out: Vec<(Range<usize>, Ink)> = vec![];
    let mut side = None;
    for (i, l) in text.split('\n').enumerate() {
        let l = l.trim_end_matches('\r');
        let ink = if mark(l, "<<<<<<<") { side = Some(Ink::A); Some(Ink::Marker) }
            else if side.is_some() && mark(l, "|||||||") { side = Some(Ink::Was); Some(Ink::Marker) }
            else if side.is_some() && l == "=======" { side = Some(Ink::B); Some(Ink::Marker) }
            else if side.is_some() && mark(l, ">>>>>>>") { side = None; Some(Ink::Marker) }
            else { side };
        let Some(ink) = ink else { continue };
        match out.last_mut() { Some((r, k)) if *k == ink && r.end == i => r.end += 1, _ => out.push((i..i + 1, ink)) }
    }
    out
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::git::diff::web::fixture;
    use core::prelude::v1::test;
    use serde_json::json;

    fn picks(l: &[Pick]) -> Picks { l.iter().copied().enumerate().collect() }

    /// Each choice gives the text the server would write, and none leaves git's own.
    #[test]
    fn a_choice_gives_its_text() {
        let f = Conflict::read(&fixture("conflict-text"));
        assert_eq!((f.shape, f.count(), f.crlf), (Shape::Text, 1, false));
        assert_eq!([Side::A, Side::B].map(|s| f.use_label(s)), ["dev", "feature/clash"]);
        for (k, t) in [(Pick::A, "\tlet a = 2;\n"), (Pick::B, "\tlet a = 3;\n"), (Pick::Ab, "\tlet a = 2;\n\tlet a = 3;\n"), (Pick::Ba, "\tlet a = 3;\n\tlet a = 2;\n")] {
            assert_eq!(f.text(&picks(&[k])), format!("function load() {{\n{t}}}\n"));
        }
        assert_eq!(f.text(&Picks::new()), "function load() {\n<<<<<<< dev\n\tlet a = 2;\n=======\n\tlet a = 3;\n>>>>>>> feature/clash\n}\n");
        assert_eq!(f.pick_label(Pick::Ba), "Both, feature/clash first");
        // The last line of a file has no line break, and windows' line ends are lines too.
        let f = Conflict::read(&json!({ "kind": "both-modified", "eol": "crlf", "parts": [{ "t": "x\r\n" }, { "n": 0, "a": "one", "b": "two", "base": null }] }));
        assert!(f.crlf);
        assert_eq!(f.text(&picks(&[Pick::Ab])), "x\none\ntwo");
        assert_eq!(f.text(&Picks::new()), "x\n<<<<<<< \none\n=======\ntwo\n>>>>>>> \n");
    }

    #[test]
    fn a_side_is_named_so_that_it_fits_a_button() {
        let f = Conflict::read(&fixture("conflict-rebase"));
        assert_eq!([Side::A, Side::B].map(|s| f.use_label(s)), ["dev", "feature/x"]);
        let of = |label: &str, sub: &str, yours: bool| Conflict::read(&json!({ "sides": { "a": { "label": label, "sub": sub, "yours": yours } } })).use_label(Side::A);
        assert_eq!(of("the picked commit", "84390a5 Remove gone.js", false), "84390a5");
        assert_eq!(of("the stash", "the changes being applied", true), "your commit");
        assert_eq!(of("the stash", "the changes being applied", false), "the other side");
        assert_eq!(of("", "", false), "the other side");
    }

    #[test]
    fn what_kind_of_conflict_it_is() {
        for (name, shape, gone) in [("conflict-delete", Shape::Deleted, Some(Side::B)), ("conflict-binary", Shape::Binary, None), ("conflict-text", Shape::Text, None)] {
            let f = Conflict::read(&fixture(name));
            assert_eq!((f.shape, f.gone()), (shape, gone), "{name}");
        }
        let of = |v: Value| Conflict::read(&v).shape;
        assert_eq!(of(json!({ "kind": "added-by-us" })), Shape::Added);
        assert_eq!(of(json!({ "kind": "both-modified", "tooBig": true })), Shape::TooBig);
    }

    /// Every line of the file has its number and its row, beside each other and one under the other.
    #[test]
    fn the_rows_of_a_file() {
        let f = Conflict::read(&json!({ "kind": "both-modified", "parts": [{ "t": "one\n" }, { "n": 0, "a": "a\nb\n", "b": "c\n", "base": "" }, { "t": "two\n" }] }));
        let none = Default::default();
        assert_eq!(rows(&f, &Picks::new(), &none, true), [Row::Line { part: 0, line: 0, n: 1 }, Row::Heads { c: 0 }, Row::Two { c: 0, line: 0, n: 2 }, Row::Two { c: 0, line: 1, n: 3 }, Row::Pad { c: 0, two: true }, Row::Foot { c: 0 }, Row::Line { part: 2, line: 0, n: 4 }, Row::Whole]);
        let one = rows(&f, &Picks::new(), &[0].into(), false);
        assert_eq!(one[1..], [Row::Head { c: 0, side: Side::A }, Row::One { c: 0, side: Side::A, line: 0, n: 2 }, Row::One { c: 0, side: Side::A, line: 1, n: 3 }, Row::Pad { c: 0, two: false },
            Row::Head { c: 0, side: Side::B }, Row::One { c: 0, side: Side::B, line: 0, n: 2 }, Row::Pad { c: 0, two: false }, Row::BaseHead { c: 0 }, Row::BaseNone { c: 0 }, Row::Pad { c: 0, two: false }, Row::Foot { c: 0 }, Row::Line { part: 2, line: 0, n: 4 }, Row::Whole]);
        assert_eq!(one.iter().filter_map(Row::starts).collect::<Vec<_>>(), [0]);
        let done = rows(&f, &picks(&[Pick::Ba]), &none, true);
        assert_eq!(done[1..6], [Row::DoneHead { c: 0 }, Row::Done { c: 0, side: Side::B, line: 0, n: 2 }, Row::Done { c: 0, side: Side::A, line: 0, n: 3 }, Row::Done { c: 0, side: Side::A, line: 1, n: 4 }, Row::DoneFoot { c: 0 }]);
        assert_eq!(done[6], Row::Line { part: 2, line: 0, n: 5 });
    }

    #[test]
    fn what_is_still_between_markers() {
        let t = "x\n<<<<<<< dev\na\nb\n||||||| base\nw\n=======\nc\n>>>>>>> other\n=======\ny";
        assert_eq!(inks(t), [(1..2, Ink::Marker), (2..4, Ink::A), (4..5, Ink::Marker), (5..6, Ink::Was), (6..7, Ink::Marker), (7..8, Ink::B), (8..9, Ink::Marker)]);
        assert!(inks("=======\n<<<<<<<x\n>>>>>>> a").is_empty());
    }
}
