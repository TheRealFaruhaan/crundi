//! One file's diff as data: the server's `parts=1` answer (docs/build/redesign-7b.md 3.4) read once, what is asked for
//! (`Of`), the states of redesign-8-4a.md 11.5 and the words the view says for each, and a commit's own list of files
//! (`show` with `parts=1`). Words and rules are the web's (app/vendor/crundi-diff.js).

use serde_json::Value;
use std::{ops::Range, sync::Arc};

fn text(v: &Value, k: &str) -> String { v.get(k).and_then(Value::as_str).unwrap_or("").to_string() }
fn some(v: &Value, k: &str) -> Option<String> { v.get(k).and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_string) }
fn flag(v: &Value, k: &str) -> bool { v.get(k).and_then(Value::as_bool).unwrap_or(false) }
fn num(v: &Value, k: &str) -> Option<u32> { v.get(k).and_then(Value::as_u64).map(|n| n.min(u32::MAX as u64) as u32) }
fn list<'a>(v: &'a Value, k: &str) -> &'a [Value] { v.get(k).and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]) }

/// "1 line", "3 lines".
pub fn plural(n: usize, one: &str) -> String { if n == 1 { format!("1 {one}") } else { format!("{n} {one}s") } }

/// What a diff is of (3.4's `of`).
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Of {
    /// The folder against what is staged.
    Work,
    /// What is staged against HEAD.
    Index,
    /// A commit, against one of its parents (a merge has several; none: the first).
    Commit { hash: String, parent: Option<String> },
    Range { from: String, to: String },
    Stash(String),
}

impl Of {
    /// As the server takes it.
    pub fn wire(&self) -> String {
        match self {
            Of::Work => "work".into(),
            Of::Index => "index".into(),
            Of::Commit { hash, parent: Some(p) } => format!("commit:{hash}:{p}"),
            Of::Commit { hash, parent: None } => format!("commit:{hash}"),
            Of::Range { from, to } => format!("range:{from}..{to}"),
            Of::Stash(hash) => format!("stash:{hash}"),
        }
    }
}

/// The query of `GET /api/git/diff` for one file, after the project and the repository (which the caller adds). `whole`:
/// the whole file; `full`: "Show all of it" of a diff that was cut.
pub fn query(file: &str, from: Option<&str>, of: &Of, whole: bool, full: bool) -> Vec<(&'static str, String)> {
    let mut q = vec![("file", file.to_string()), ("parts", "1".into()), ("of", of.wire()), ("context", if whole { "all" } else { "3" }.into())];
    if let Some(f) = from.filter(|f| !f.is_empty()) { q.push(("from", f.to_string())); }
    if full { q.push(("full", "1".into())); }
    q
}

/// A request the server refused: its plain sentence, git's own words, and the code.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Refused { pub code: String, pub error: String, pub detail: String }

impl Refused {
    fn read(v: &Value) -> Refused {
        Refused { code: some(v, "code").unwrap_or_else(|| "git".into()), error: some(v, "error").unwrap_or_else(|| "Git could not do it".into()), detail: text(v, "detail") }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Eol { Lf, Crlf, Mixed }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Same,
    Removed,
    Added,
    /// git's "\ No newline at end of file", about the line before it.
    NoNewline,
}

/// One line of a hunk. Its text is shared, never copied: a row on screen takes the `Arc`.
#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    pub kind: Kind,
    pub old: Option<u32>,
    pub new: Option<u32>,
    /// Without its line ending.
    pub text: Arc<str>,
    /// The changed parts, as byte ranges of `text`, in order (the server counts in UTF-16; `bytes` turns them once).
    pub words: Vec<Range<usize>>,
    /// The line ended in CRLF: only known from an older server's patch, and only its Stage needs it (`legacy::patch_for`).
    pub cr: bool,
}

impl Line {
    /// A line that can be chosen, staged or discarded.
    pub fn changed(&self) -> bool { matches!(self.kind, Kind::Removed | Kind::Added) }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Hunk {
    pub id: u32,
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    /// The function git names over the hunk.
    pub head: Arc<str>,
    pub lines: Vec<Line>,
}

impl Hunk {
    /// The hunk's head as drawn: its place, then the function; compact, the function alone when there is one.
    pub fn words(&self, compact: bool) -> String {
        if compact && !self.head.is_empty() { return self.head.to_string(); }
        let at = format!("@@ -{},{} +{},{} @@", self.old_start, self.old_lines, self.new_start, self.new_lines);
        if self.head.is_empty() { at } else { format!("{at} {}", self.head) }
    }
}

/// A line's place: the hunk's index in `DiffFile::hunks` and the line's in `Hunk::lines` (the index `lines` sends).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct LineRef { pub hunk: u32, pub line: u32 }

/// One file's diff, from any server.
#[derive(Clone, Debug, PartialEq)]
pub struct DiffFile {
    pub file: String,
    /// The old name of a renamed file.
    pub from: Option<String>,
    /// The server's word: modified, added, untracked, deleted, renamed…
    pub status: String,
    pub binary: bool,
    pub submodule: bool,
    pub eol: Option<Eol>,
    pub add: u32,
    pub del: u32,
    /// The server's sentence about the file; shown as sent.
    pub note: String,
    /// Too long: `hunks` holds the first part only.
    pub truncated: bool,
    /// Goes back with `lines`, so a file that changed meanwhile is refused.
    pub token: String,
    pub hunks: Vec<Hunk>,
    /// Made here from an older server's answer (`legacy`).
    pub older: bool,
    /// Worked out once, by `sealed`.
    eol_only: bool,
}

/// What stands in the view's body.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum State {
    /// The rows.
    Lines,
    Binary,
    /// "9f3c1a2 to c062048".
    Submodule(String),
    /// Only the line endings changed: the note over the body says from what to what, the lines are not drawn.
    LineEndings,
    /// Another name and nothing else: the note says the old one.
    Renamed,
    /// Nothing but what the note says (a file's mode).
    Noted,
    NoDifferences,
}

impl State {
    /// The centred title and its line; none where the rows, or the note alone, stand.
    pub fn words(&self) -> Option<(&'static str, &str)> {
        match self {
            State::Binary => Some(("Binary file", "It is not shown as text.")),
            State::Submodule(w) => Some(("Submodule", w)),
            State::NoDifferences => Some(("No differences", "")),
            State::Lines | State::LineEndings | State::Renamed | State::Noted => None,
        }
    }
}

/// A line over the body.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Note {
    /// The file changed under the diff (said by the screen when lines are chosen, so nothing chosen is lost).
    Changed,
    TooLong,
    /// The server's own sentence.
    Said(String),
}

impl Note {
    pub fn words(&self) -> &str {
        match self {
            Note::Changed => "The file changed",
            Note::TooLong => "This diff is long, so only part of it is shown",
            Note::Said(t) => t,
        }
    }
    pub fn button(&self) -> Option<&'static str> {
        match self { Note::Changed => Some("Reload"), Note::TooLong => Some("Show all of it"), Note::Said(_) => None }
    }
}

impl DiffFile {
    pub(super) fn empty(file: &str, status: &str) -> DiffFile {
        DiffFile {
            file: file.to_string(), from: None, status: status.to_string(), binary: false, submodule: false, eol: Some(Eol::Lf), add: 0, del: 0,
            note: String::new(), truncated: false, token: String::new(), hunks: vec![], older: false, eol_only: false,
        }
    }

    /// The last step of every way to make one: what is asked on each draw is worked out once.
    pub(super) fn sealed(mut self) -> DiffFile {
        let side = |k: Kind| self.hunks.iter().flat_map(|h| &h.lines).filter(move |l| l.kind == k).map(|l| &l.text);
        let only = side(Kind::Removed).next().is_some() && side(Kind::Removed).eq(side(Kind::Added));
        self.eol_only = only;
        self
    }

    /// The server's answer to `diff` with `parts=1`.
    pub fn read(v: &Value) -> Result<DiffFile, Refused> {
        if !flag(v, "ok") { return Err(Refused::read(v)); }
        let status = some(v, "status").unwrap_or_else(|| "modified".into());
        let mut f = DiffFile::empty(&text(v, "file"), &status);
        f.from = some(v, "from");
        f.binary = flag(v, "binary");
        f.submodule = flag(v, "submodule");
        f.eol = match v.get("eol").and_then(Value::as_str) { Some("lf") => Some(Eol::Lf), Some("crlf") => Some(Eol::Crlf), Some("mixed") => Some(Eol::Mixed), _ => None };
        f.add = num(v, "add").unwrap_or(0);
        f.del = num(v, "del").unwrap_or(0);
        f.note = text(v, "note");
        f.truncated = flag(v, "truncated");
        f.token = text(v, "token");
        f.hunks = list(v, "hunks").iter().enumerate().map(|(i, h)| Hunk {
            id: num(h, "id").unwrap_or(i as u32),
            old_start: num(h, "oldStart").unwrap_or(0),
            old_lines: num(h, "oldLines").unwrap_or(0),
            new_start: num(h, "newStart").unwrap_or(0),
            new_lines: num(h, "newLines").unwrap_or(0),
            head: h.get("head").and_then(Value::as_str).unwrap_or("").into(),
            lines: list(h, "lines").iter().map(line).collect(),
        }).collect();
        Ok(f.sealed())
    }

    pub fn line(&self, at: LineRef) -> Option<&Line> { self.hunks.get(at.hunk as usize)?.lines.get(at.line as usize) }

    pub fn state(&self) -> State {
        if self.binary { return State::Binary; }
        if self.submodule { return State::Submodule(self.submodule_words()); }
        if self.eol_only && !self.note.is_empty() { return State::LineEndings; }
        if !self.hunks.is_empty() { return State::Lines; }
        if self.note.is_empty() { State::NoDifferences } else if self.from.is_some() { State::Renamed } else { State::Noted }
    }

    /// The lines over the body. A long diff has one, the one with "Show all of it"; a binary file and a submodule say
    /// theirs once, in the body. `changed`: the file changed underneath.
    pub fn notes(&self, changed: bool) -> Vec<Note> {
        let mut out = vec![];
        if changed { out.push(Note::Changed); }
        if self.truncated { out.push(Note::TooLong); }
        else if !self.note.is_empty() && !self.submodule && !self.binary { out.push(Note::Said(self.note.clone())); }
        out
    }

    /// The head offers Unified | Side by side, Changed parts | Whole file (and the arrows, when there is a change).
    pub fn has_layout(&self) -> bool { !self.binary && !self.submodule && !(self.eol_only && !self.note.is_empty()) }

    fn submodule_words(&self) -> String {
        let (mut a, mut b) = ("", "");
        for l in self.hunks.iter().flat_map(|h| &h.lines) {
            let Some(hash) = subproject(&l.text) else { continue };
            match l.kind { Kind::Removed => a = &hash[..7], Kind::Added => b = &hash[..7], _ => {} }
        }
        match (a, b) {
            ("", "") if self.note.is_empty() => "The submodule moved".into(),
            ("", "") => self.note.clone(),
            ("", b) => format!("Added at {b}"),
            (a, "") => format!("Removed, was at {a}"),
            (a, b) => format!("{a} to {b}"),
        }
    }
}

/// The hash of git's "Subproject commit <hash>" line (seven digits at least).
pub(super) fn subproject(t: &str) -> Option<&str> {
    let t = t.strip_prefix("Subproject commit ")?;
    let n = t.bytes().take_while(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')).count();
    (n >= 7).then(|| &t[..n])
}

fn line(v: &Value) -> Line {
    let t = v.get("t").and_then(Value::as_str).unwrap_or("");
    let kind = match v.get("k").and_then(Value::as_str) { Some("-") => Kind::Removed, Some("+") => Kind::Added, Some("\\") => Kind::NoNewline, _ => Kind::Same };
    let words = list(v, "w").iter().filter_map(|r| Some((r.get(0)?.as_u64()? as usize, r.get(1)?.as_u64()? as usize)));
    Line { kind, old: num(v, "o"), new: num(v, "n"), words: bytes(t, words), text: t.into(), cr: false }
}

/// UTF-16 ranges of `t` as byte ranges: in order, cut to the text, none empty, none overlapping, never inside a character.
fn bytes(t: &str, ranges: impl Iterator<Item = (usize, usize)>) -> Vec<Range<usize>> {
    let ascii = t.is_ascii();
    // Where the walk stands, in bytes and in UTF-16 units: the ranges come in order, so the text is walked once.
    let (mut at, mut unit) = (0, 0);
    let mut to = |u: usize| {
        if ascii { return u.min(t.len()); }
        if u < unit { (at, unit) = (0, 0); }
        for c in t[at..].chars() {
            if unit + c.len_utf16() > u { break; }
            unit += c.len_utf16();
            at += c.len_utf8();
        }
        at
    };
    let mut out: Vec<Range<usize>> = vec![];
    for (s, e) in ranges {
        let (s, e) = (to(s).max(out.last().map_or(0, |r| r.end)), to(e));
        if e > s { out.push(s..e); }
    }
    out
}

/// A commit's file (`show`, a stash, a comparison): what is asked for its diff, and what its row shows.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Changed { pub file: String, pub from: Option<String>, pub status: String, pub add: u32, pub del: u32, pub binary: bool }

impl Changed {
    pub fn read(v: &Value) -> Changed {
        Changed { file: text(v, "file"), from: some(v, "from"), status: text(v, "status"), add: num(v, "add").unwrap_or(0), del: num(v, "del").unwrap_or(0), binary: flag(v, "binary") }
    }
}

/// A mark on a commit: `kind` branch, remote, tag or head.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Mark { pub name: String, pub kind: String }

/// The answer to `show` with `parts=1`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Commit {
    pub hash: String,
    pub short: String,
    pub parents: Vec<String>,
    pub author: String,
    pub email: String,
    pub date: String,
    pub committer: String,
    pub committed_at: String,
    pub subject: String,
    pub body: String,
    pub refs: Vec<Mark>,
    pub files: Vec<Changed>,
    /// The parent of a merge that `files` are held against, where another than the first was asked for.
    pub against: String,
    /// Files past the server's limit, not in `files`.
    pub more: u32,
    /// It is too large to be shown whole.
    pub truncated: bool,
}

impl Commit {
    pub fn read(v: &Value) -> Result<Commit, Refused> {
        let Some(c) = v.get("commit").filter(|_| flag(v, "ok")) else { return Err(Refused::read(v)) };
        Ok(Commit {
            hash: text(c, "hash"), short: text(c, "short"), author: text(c, "author"), email: text(c, "email"), date: text(c, "date"),
            committer: text(c, "committer"), committed_at: text(c, "committedAt"), subject: text(c, "subject"), body: text(c, "body"),
            parents: list(c, "parents").iter().filter_map(Value::as_str).map(str::to_string).collect(),
            refs: list(c, "refs").iter().map(|r| Mark { name: text(r, "name"), kind: text(r, "kind") }).collect(),
            files: list(c, "files").iter().map(Changed::read).collect(),
            against: text(c, "against"),
            more: num(c, "more").unwrap_or(0),
            truncated: flag(c, "truncated"),
        })
    }

    /// What the diff of one of its files is of; for a merge, against its parent `parent` (0 the first).
    pub fn of(&self, parent: usize) -> Of {
        Of::Commit { hash: self.hash.clone(), parent: if self.parents.len() > 1 { self.parents.get(parent).cloned() } else { None } }
    }

    /// Lines added and removed in all of `files`.
    pub fn totals(&self) -> (u32, u32) { self.files.iter().fold((0, 0), |(a, d), f| (a + f.add, d + f.del)) }
}

#[cfg(test)]
mod tests {
    use super::super::web;
    use super::*;
    use serde_json::json;

    fn read(name: &str) -> DiffFile { DiffFile::read(&web::fixture(name)).unwrap() }

    #[test]
    fn every_state() {
        let bin = read("diff-binary");
        assert_eq!((bin.state(), bin.notes(false), bin.has_layout(), bin.eol), (State::Binary, vec![], false, None));
        assert_eq!(bin.state().words(), Some(("Binary file", "It is not shown as text.")));

        let sub = read("diff-submodule");
        assert_eq!((sub.state(), sub.notes(false), sub.has_layout()), (State::Submodule("ec23536 to 45b5bdd".into()), vec![], false));

        let ends = read("diff-crlf");
        assert_eq!((ends.state(), ends.eol, ends.has_layout()), (State::LineEndings, Some(Eol::Crlf), false));
        assert_eq!(ends.notes(false), vec![Note::Said("Only the line endings changed: LF to CRLF".into())]);
        assert_eq!(ends.state().words(), None);

        let name = read("diff-renamed");
        assert_eq!((name.state(), name.from.as_deref()), (State::Renamed, Some("docs/old name.md")));
        assert_eq!(name.notes(false), vec![Note::Said("Renamed from docs/old name.md, with no other change".into())]);

        let long = read("diff-truncated");
        assert_eq!((long.state(), long.notes(false), long.add), (State::Lines, vec![Note::TooLong], 6000));
        assert_eq!(long.notes(true)[0].button(), Some("Reload"));
        assert_eq!(long.notes(true)[1].button(), Some("Show all of it"));

        let end = read("diff-nonewline");
        assert_eq!((end.state(), end.hunks[0].lines.last().unwrap().kind), (State::Lines, Kind::NoNewline));
        assert_eq!((read("diff-words").state(), read("diff-new").state()), (State::Lines, State::Lines));

        let none = DiffFile::read(&json!({ "ok": true, "file": "a", "status": "unchanged", "hunks": [] })).unwrap();
        assert_eq!((none.state(), none.state().words()), (State::NoDifferences, Some(("No differences", ""))));
        let mode = DiffFile::read(&json!({ "ok": true, "file": "a", "note": "Its mode changed", "hunks": [] })).unwrap();
        assert_eq!(mode.state(), State::Noted);
    }

    #[test]
    fn submodules_added_and_removed() {
        let of = |k: &str, note: &str| DiffFile::read(&json!({ "ok": true, "file": "m", "submodule": true, "note": note,
            "hunks": [{ "id": 0, "lines": [{ "k": k, "t": "Subproject commit 0123456789abcdef" }] }] })).unwrap().state();
        assert_eq!(of("+", ""), State::Submodule("Added at 0123456".into()));
        assert_eq!(of("-", ""), State::Submodule("Removed, was at 0123456".into()));
        assert_eq!(of(" ", "as sent"), State::Submodule("as sent".into()));
        assert_eq!(of(" ", ""), State::Submodule("The submodule moved".into()));
    }

    #[test]
    fn heads() {
        let f = read("diff-words");
        assert_eq!(f.hunks[0].words(false), "@@ -7,8 +7,9 @@ function load() {");
        assert_eq!(f.hunks[0].words(true), "function load() {");
        assert_eq!(read("diff-new").hunks[0].words(true), "@@ -0,0 +1,3 @@");
    }

    #[test]
    fn utf16_ranges_become_bytes() {
        // "é" is one unit and two bytes, "😀" two units and four bytes.
        let t = "é😀 = 1;";
        assert_eq!(bytes(t, [(0, 1), (1, 3), (6, 7)].into_iter()), vec![0..2, 2..6, 9..10]);
        // Cut to the text, never inside a character, empty and overlapping ones dropped or cut.
        assert_eq!(bytes(t, [(2, 99)].into_iter()), vec![2..t.len()]);
        assert_eq!(bytes("abc", [(1, 1), (0, 2), (1, 9)].into_iter()), vec![0..2, 2..3]);
        assert!(bytes(t, [(50, 60)].into_iter()).is_empty());
    }

    #[test]
    fn what_is_asked() {
        assert_eq!(query("a.js", None, &Of::Work, false, false), vec![("file", "a.js".into()), ("parts", "1".into()), ("of", "work".into()), ("context", "3".into())]);
        let q = query("b", Some("a"), &Of::Range { from: "x".into(), to: "y".into() }, true, true);
        assert_eq!(q[2..], [("of", "range:x..y".to_string()), ("context", "all".into()), ("from", "a".into()), ("full", "1".into())]);
        assert_eq!((Of::Index.wire(), Of::Stash("s".into()).wire()), ("index".into(), "stash:s".into()));
    }

    #[test]
    fn a_merge_commit() {
        let c = Commit::read(&web::fixture("show-merge")).unwrap();
        assert_eq!((c.short.as_str(), c.subject.as_str(), c.body.as_str()), ("ef23cc1", "Merge feature/x into dev", "Brings the login form."));
        assert_eq!(c.refs, vec![Mark { name: "origin/dev".into(), kind: "remote".into() }, Mark { name: "v1.1".into(), kind: "tag".into() }]);
        assert_eq!(c.files, vec![Changed { file: "src/login.js".into(), from: None, status: "added".into(), add: 1, del: 0, binary: false }]);
        assert_eq!((c.totals(), c.more), ((1, 0), 0));
        assert_eq!(c.of(1).wire(), format!("commit:{}:{}", c.hash, c.parents[1]));
        let one = Commit { parents: vec!["p".into()], ..c.clone() };
        assert_eq!(one.of(0).wire(), format!("commit:{}", c.hash));
    }

    #[test]
    fn a_refusal() {
        let r = DiffFile::read(&json!({ "ok": false, "error": "Not here", "code": "not-a-repo", "detail": "fatal" })).unwrap_err();
        assert_eq!(r, Refused { code: "not-a-repo".into(), error: "Not here".into(), detail: "fatal".into() });
        assert_eq!(Commit::read(&json!({ "ok": false })).unwrap_err().error, "Git could not do it");
    }
}
