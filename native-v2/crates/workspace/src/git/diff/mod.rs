//! The diff's engine (redesign-8-4a.md 11.5): pure data and rules, no view and no GPUI types, so all of it can run off
//! the UI thread. The web's app/vendor/crundi-diff.js is the reference, and the tests run it beside this.
//!
//! - `model`: one file's diff from the server's answer, its states and words, a commit's files.
//! - `legacy`: the same from an older server's answer, and the patch its Stage needs.
//! - `rows`: the rows and changes of a layout, taken by index.
//! - `select`: choosing lines, and what Stage, Unstage and Discard send.
//! - here: the colours of the code, and a line as it is drawn.
//!
//! For a view: read the answer (`DiffFile::read` or `legacy::read`) and make `Rows` on the background executor, show
//! them, then make `Colours` there too; until they are in, the text stands plain. A layout or width that changes the
//! `Layout` needs new `Rows` only.

pub mod legacy;
pub mod model;
pub mod pane;
pub mod rows;
pub mod select;
pub mod view;

use crundi_core::syntax::{highlight, Syn};
use model::{DiffFile, Kind, Line, LineRef};
use std::{ops::Range, sync::Arc};

/// More text than this, or one line longer than `LONG_LINE`, stays plain: the colours would come late, or never.
const MOST_TEXT: usize = 2 * 1024 * 1024;
const LONG_LINE: usize = 10_000;

/// A run of one line's text, in bytes.
type Run = (Range<usize>, Syn);

/// The colours of a file's code, by hunk and line. Slow (a parse of the text): never on the UI thread.
#[derive(Clone, Debug, Default)]
pub struct Colours(Vec<Vec<Vec<Run>>>);

/// The language of a file, as `core::syntax` names it: its extension, or its whole name (Makefile).
fn language(file: &str) -> &str {
    let name = file.rsplit(['/', '\\']).next().unwrap_or(file);
    name.rsplit_once('.').map_or(name, |(_, ext)| ext)
}

impl Colours {
    /// Each hunk's old and new side are read as code of their own, so a removed line's open quote does not colour the
    /// added ones. A hunk starts as if outside any comment or string: what stands above it is not known.
    pub fn of(file: &DiffFile) -> Colours {
        let lines = || file.hunks.iter().flat_map(|h| &h.lines);
        if file.binary || file.submodule || lines().map(|l| l.text.len()).sum::<usize>() > MOST_TEXT { return Colours::default(); }
        let lang = language(&file.file);
        Colours(file.hunks.iter().map(|h| {
            let mut out = vec![vec![]; h.lines.len()];
            if h.lines.iter().any(|l| l.text.len() > LONG_LINE) { return out; }
            // The new side last: a line both sides have takes its colours.
            for side in [Kind::Removed, Kind::Added] {
                if !h.lines.iter().any(|l| l.kind == side || side == Kind::Added && l.kind == Kind::Same) { continue; }
                let mut code = String::new();
                let mut at = vec![];
                for (i, l) in h.lines.iter().enumerate().filter(|(_, l)| l.kind == side || l.kind == Kind::Same) {
                    at.push((i, code.len()..code.len() + l.text.len()));
                    code.push_str(&l.text);
                    code.push('\n');
                }
                let runs = highlight(lang, &code);
                let mut first = 0;
                for (i, r) in at {
                    // A run may go on over several lines (a comment): each takes its part.
                    while runs.get(first).is_some_and(|(x, _)| x.end <= r.start) { first += 1; }
                    out[i] = runs[first..].iter().take_while(|(x, _)| x.start < r.end)
                        .map(|(x, s)| (x.start.max(r.start) - r.start..x.end.min(r.end) - r.start, *s)).filter(|(x, _)| !x.is_empty()).collect();
                }
            }
            out
        }).collect())
    }

    /// A line's coloured runs; none until they are made.
    pub fn line(&self, at: LineRef) -> &[Run] { self.0.get(at.hunk as usize).and_then(|h| h.get(at.line as usize)).map_or(&[], Vec::as_slice) }
}

/// A piece of a line drawn in one way.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Span { pub range: Range<usize>, pub syn: Option<Syn>, /** A changed word. */ pub word: bool }

/// A line as it is drawn: its text with tabs as spaces to their stops, and its pieces that are not plain, in order and
/// apart. Without a tab the text is the line's own, not a copy. The stops count columns as they stand on screen (a wide
/// letter takes two: review 19). The drawn text is for drawing only: a copy takes the line's own text (`Line::text`).
pub fn drawn(l: &Line, colours: &[Run]) -> (Arc<str>, Vec<Span>) {
    let mut cuts: Vec<usize> = l.words.iter().chain(colours.iter().map(|c| &c.0)).flat_map(|r| [r.start, r.end]).collect();
    cuts.sort_unstable();
    cuts.dedup();
    let (mut w, mut c) = (0, 0);
    let mut spans: Vec<Span> = vec![];
    for p in cuts.windows(2) {
        while l.words.get(w).is_some_and(|r| r.end <= p[0]) { w += 1; }
        while colours.get(c).is_some_and(|r| r.0.end <= p[0]) { c += 1; }
        let word = l.words.get(w).is_some_and(|r| r.start <= p[0]);
        let syn = colours.get(c).filter(|r| r.0.start <= p[0]).map(|r| r.1);
        if word || syn.is_some() { spans.push(Span { range: p[0]..p[1], syn, word }); }
    }
    if !l.text.contains('\t') { return (l.text.clone(), spans); }
    let mut text = String::with_capacity(l.text.len() + 16);
    let mut col = 0;
    // Each span's ends move by the spaces put in before them.
    let mut ends = spans.iter_mut().flat_map(|s| { let Range { start, end } = &mut s.range; [start, end] }).peekable();
    for (i, ch) in l.text.char_indices() {
        while let Some(e) = ends.next_if(|e| **e <= i) { *e = text.len(); }
        if ch == '\t' {
            let n = rows::TAB - col % rows::TAB;
            text.extend(std::iter::repeat_n(' ', n));
            col += n;
        } else { text.push(ch); col += unicode_width::UnicodeWidthChar::width(ch).unwrap_or(0); }
    }
    for e in ends { *e = text.len(); }
    (text.into(), spans)
}

/// The web's own code beside this one's, for the tests.
#[cfg(test)]
pub(crate) mod web {
    use super::model::*;
    use serde_json::{json, Value};
    use std::{io::Write as _, ops::Range, path::PathBuf, process::{Command, Stdio}};

    /// The fixtures of the server's answers to `diff`.
    pub const DIFFS: [&str; 8] = ["diff-binary", "diff-crlf", "diff-new", "diff-nonewline", "diff-renamed", "diff-submodule", "diff-truncated", "diff-words"];

    fn root() -> PathBuf { PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..") }

    pub fn fixture(name: &str) -> Value {
        let p = root().join("scripts/fixtures/git").join(format!("{name}.json"));
        serde_json::from_str(&std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{}: {e}", p.display()))).unwrap()
    }

    /// `js`, an expression over `input` and the web's `D` (window.CrundiDiff), run in Node. None, said aloud, on a
    /// machine without Node: the tests beside it hold the main cases by themselves.
    pub fn run(js: &str, input: &Value) -> Option<Value> {
        let script = format!(r#"
            const src = require('fs').readFileSync({path}, 'utf8');
            const window = {{}};
            new Function('window', src.replace('window.CrundiDiff = {{', 'window.inner = {{ eolOnly, submoduleWords }}; window.CrundiDiff = {{'))(window);
            const D = window.CrundiDiff, inner = window.inner;
            const wire = (f) => ({{ file: f.file, from: f.from, status: f.status, binary: f.binary, submodule: f.submodule, eol: f.eol, add: f.add, del: f.del,
              hunks: f.hunks.map((h) => ({{ id: h.id, at: [h.oldStart, h.oldLines, h.newStart, h.newLines], head: h.head,
                lines: h.lines.map((l) => [l.k, l.o ?? null, l.n ?? null, l.t, l.w || [], !!l._raw && l.k !== '\\' && l._raw.endsWith('\r')]) }})) }});
            const input = {input};
            process.stdout.write(JSON.stringify({js}));"#, path = json!(root().join("app/vendor/crundi-diff.js")));
        let mut node = match Command::new("node").arg("-").stdin(Stdio::piped()).stdout(Stdio::piped()).spawn() {
            Ok(n) => n,
            Err(e) => { eprintln!("SKIP: the web's code was not run beside this one, no Node here ({e})"); return None; }
        };
        node.stdin.take().unwrap().write_all(script.as_bytes()).unwrap();
        let out = node.wait_with_output().unwrap();
        assert!(out.status.success(), "node failed on {js}");
        Some(serde_json::from_slice(&out.stdout).unwrap())
    }

    /// Byte ranges as the web counts them.
    pub fn units(t: &str, r: &[Range<usize>]) -> Value {
        let to = |i: usize| t[..i].encode_utf16().count();
        json!(r.iter().map(|r| [to(r.start), to(r.end)]).collect::<Vec<_>>())
    }

    /// A diff in the shape of the script's `wire`.
    pub fn wire(f: &DiffFile) -> Value {
        json!({ "file": f.file, "from": f.from, "status": f.status, "binary": f.binary, "submodule": f.submodule,
            "eol": f.eol.map(|e| match e { Eol::Lf => "lf", Eol::Crlf => "crlf", Eol::Mixed => "mixed" }), "add": f.add, "del": f.del,
            "hunks": f.hunks.iter().map(|h| json!({ "id": h.id, "at": [h.old_start, h.old_lines, h.new_start, h.new_lines], "head": &*h.head,
                "lines": h.lines.iter().map(|l| json!([match l.kind { Kind::Same => " ", Kind::Removed => "-", Kind::Added => "+", Kind::NoNewline => "\\" },
                    l.old, l.new, &*l.text, units(&l.text, &l.words), l.cr])).collect::<Vec<_>>() })).collect::<Vec<_>>() })
    }

    /// A diff of one hunk with `n` lines, every fifth pair changed.
    pub fn long(n: usize) -> DiffFile {
        let (mut old, mut new) = (0, 0);
        let lines: Vec<Value> = (0..n).map(|i| {
            let k = match i % 10 { 4 => "-", 5 => "+", _ => " " };
            if k != "+" { old += 1; }
            if k != "-" { new += 1; }
            json!({ "k": k, "o": (k != "+").then_some(old), "n": (k != "-").then_some(new), "t": format!("let v{i} = \"{i}\";"), "w": [] })
        }).collect();
        DiffFile::read(&json!({ "ok": true, "file": "a.js", "hunks": [{ "id": 0, "oldStart": 1, "oldLines": old, "newStart": 1, "newLines": new, "lines": lines }] })).unwrap()
    }

    /// Numbers that are the same on every run.
    pub struct Random(pub u64);
    impl Random {
        pub fn below(&mut self, n: usize) -> usize {
            self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            ((self.0 >> 33) % n as u64) as usize
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{model::*, *};
    use serde_json::json;

    /// Every fixture is read as the web holds it, and its state agrees with the web's own test for it.
    #[test]
    fn every_fixture_as_the_web() {
        for name in web::DIFFS {
            let v = web::fixture(name);
            let f = DiffFile::read(&v).unwrap();
            let Some(want) = web::run("[wire(input), inner.eolOnly(input), inner.submoduleWords(input)]", &v) else { return };
            assert_eq!(web::wire(&f), want[0], "{name}");
            assert_eq!(f.state() == State::LineEndings, want[1] == true, "{name}");
            if let State::Submodule(w) = f.state() { assert_eq!(json!(w), want[2], "{name}"); }
        }
    }

    fn code(file: &str, lines: &[(&str, &str)]) -> DiffFile {
        DiffFile::read(&json!({ "ok": true, "file": file, "hunks": [{ "id": 0, "lines": lines.iter().map(|(k, t)| json!({ "k": k, "t": t })).collect::<Vec<_>>() }] })).unwrap()
    }
    fn at(line: u32) -> LineRef { LineRef { hunk: 0, line } }

    #[test]
    fn colours_by_side() {
        // The removed line opens a comment that the added one does not.
        let f = code("src/a.js", &[(" ", "let a = 1;"), ("-", "/* open"), ("+", "let b = \"x\";"), (" ", "return 42;"), ("\\", "No newline at end of file")]);
        let c = Colours::of(&f);
        let of = |line: u32, syn: Syn| c.line(at(line)).iter().filter(|r| r.1 == syn).map(|r| &f.line(at(line)).unwrap().text[r.0.clone()]).collect::<Vec<_>>();
        assert_eq!(of(1, Syn::Comment).concat(), "/* open");
        assert!(of(2, Syn::Comment).is_empty() && of(2, Syn::String).concat().contains('x'));
        assert_eq!(of(3, Syn::Number), ["42"]);
        assert!(of(3, Syn::Comment).is_empty() && c.line(at(4)).is_empty() && c.line(at(99)).is_empty());
        // A comment over several lines is cut at each.
        let f = code("a.rs", &[("+", "/* one"), ("+", ""), ("+", "two */ fn x() {}")]);
        let c = Colours::of(&f);
        assert_eq!((c.line(at(0)), c.line(at(1)).len(), c.line(at(2))[0].clone()), (&[(0..6, Syn::Comment)][..], 0, (0..6, Syn::Comment)));
    }

    #[test]
    fn what_stays_plain() {
        for file in ["notes.txt", "LICENSE", "a.unknown"] { assert!(Colours::of(&code(file, &[("+", "let a = 1;")])).line(at(0)).is_empty(), "{file}"); }
        assert!(Colours::of(&code("a.js", &[("+", &format!("let a = \"{}\";", "x".repeat(LONG_LINE)))])).line(at(0)).is_empty());
        assert_eq!((language("a/b.test.js"), language("deep.dir/Makefile"), language("w\\x.rs")), ("js", "Makefile", "rs"));
    }

    #[test]
    fn off_the_ui_thread() {
        let f = Arc::new(web::long(500));
        let c = std::thread::spawn({ let f = f.clone(); move || Colours::of(&f) }).join().unwrap();
        assert!((0..500).all(|i| c.line(at(i)).iter().any(|r| r.1 == Syn::String)));
    }

    #[test]
    fn a_line_as_drawn() {
        let mut l = code("a.js", &[("+", "let é = 1;")]).hunks[0].lines[0].clone();
        l.words = vec![4..6, 9..11];
        // Words and colours cross: each piece says both.
        let (t, s) = drawn(&l, &[(0..5 - 2, Syn::Keyword), (9..10, Syn::Number)]);
        assert!(Arc::ptr_eq(&t, &l.text));
        let span = |range, syn, word| Span { range, syn, word };
        assert_eq!(s, [span(0..3, Some(Syn::Keyword), false), span(4..6, None, true), span(9..10, Some(Syn::Number), true), span(10..11, None, true)]);
        // Tabs go to their stops, and the pieces with them.
        l.text = "\tab\tc".into();
        l.words = vec![1..3, 4..5];
        let (t, s) = drawn(&l, &[(0..4, Syn::Comment)]);
        assert_eq!(&*t, "    ab  c");
        // A wide letter takes two columns: the tab after it goes to the stop on screen.
        let mut w = l.clone();
        (w.text, w.words) = ("日\tb".into(), vec![]);
        assert_eq!(&*drawn(&w, &[]).0, "日  b");
        assert_eq!(s, [span(0..4, Some(Syn::Comment), false), span(4..6, Some(Syn::Comment), true), span(6..8, Some(Syn::Comment), false), span(8..9, None, true)]);
    }
}
