//! An older server's diffs, made into the same `DiffFile` (redesign-8-4a.md 11.5; the web's `parsePatch`, `fromTexts`
//! and `patchFor`, app/vendor/crundi-diff.js): from git's own patch, or from the two texts, and the patch its Stage
//! takes (`/api/git/stageHunk`). Such a server has no Unstage and no Discard of a change or of lines.

use super::{
    model::{subproject, DiffFile, Eol, Hunk, Kind, Line, Refused},
    select::Pick,
};
use serde_json::Value;
use std::{ops::Range, sync::Arc};

/// Lines kept around a change ("Changed parts").
const CONTEXT: usize = 3;
/// A pair of lines with more differing words than this is marked whole.
const MAX_WORDS: usize = 400;
/// Two texts further apart than this many lines are shown as all removed, then all added. The search takes room by the
/// square of it (70 MB here); the web's, which has no limit, runs out of memory a little above.
const MAX_APART: usize = 6000;

// ─── An answer ─────────────────────────────────────────────────────────────

/// The older server's answer to `diff` (`{ diff, old, new }`) as the rows' data. `status` is the file's, from the list
/// of changes ("" when it is not known).
pub fn read(v: &Value, file: &str, status: &str, whole: bool) -> Result<DiffFile, Refused> {
    if v.get("ok").and_then(Value::as_bool) != Some(true) {
        // An older server's failure is git's raw text: said in this client's words, git's as the detail (review 13;
        // the web's `b && b.code ? b : { code: 'git', error: 'Git could not do it', detail: b.error }`).
        let has_code = v.get("code").and_then(Value::as_str).is_some_and(|c| !c.is_empty());
        if has_code { return Err(match DiffFile::read(v) { Err(r) => r, Ok(_) => Refused::default() }); }
        let raw = v.get("error").and_then(Value::as_str).unwrap_or("").to_string();
        return Err(Refused { code: "git".into(), error: "Git could not do it".into(), detail: raw });
    }
    let text = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or("");
    let (old, new) = (text("old"), text("new"));
    if whole { return Ok(from_texts(old, new, file, status, None)); }
    let out = parse_patch(text("diff"), file, status);
    // git has no patch for a file it does not track: its text is all new.
    if out.hunks.is_empty() && !out.binary && old != new {
        let status = if !status.is_empty() { status } else if old.is_empty() { "untracked" } else { "modified" };
        return Ok(from_texts(old, new, file, status, Some(CONTEXT)));
    }
    Ok(out)
}

/// One file's part of a whole commit's patch (the older server's `show` sends one patch for all).
pub fn read_commit(patch: &str, file: &str, status: &str) -> DiffFile {
    const HEAD: &str = "diff --git ";
    let mut starts: Vec<usize> = patch.match_indices(HEAD).map(|(i, _)| i).filter(|i| *i == 0 || patch.as_bytes()[i - 1] == b'\n').collect();
    starts.push(patch.len());
    let mine = starts.windows(2).map(|w| &patch[w[0]..w[1]]).find(|p| {
        let names = p.lines().next().and_then(|l| l.strip_prefix(HEAD)?.strip_prefix("a/")?.split_once(" b/"));
        names.is_some_and(|(a, b)| a == file || b == file)
    });
    parse_patch(mine.unwrap_or(""), file, status)
}

// ─── Changed words ─────────────────────────────────────────────────────────

/// JavaScript's `\s` (not Rust's: a zero-width no-break space is one, U+0085 is none).
fn space(c: char) -> bool { matches!(c, '\t'..='\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}') }
fn letter(c: char) -> bool { c.is_ascii_alphanumeric() || c == '_' || c >= '\u{c0}' }

/// Words, runs of spaces and single marks: a changed "1" in "a = 1;" is the one mark.
fn tokens(s: &str) -> Vec<&str> {
    let mut out = vec![];
    let mut rest = s;
    while let Some(c) = rest.chars().next() {
        let run = |is: fn(char) -> bool| rest.find(|c| !is(c)).unwrap_or(rest.len());
        let n = if letter(c) { run(letter) } else if space(c) { run(space) } else { c.len_utf8() };
        let (t, r) = rest.split_at(n);
        out.push(t);
        rest = r;
    }
    out
}

/// The changed parts of a removed line and the added line beside it, as byte ranges of each.
pub fn words(a: &str, b: &str) -> (Vec<Range<usize>>, Vec<Range<usize>>) {
    if a == b { return (vec![], vec![]); }
    let (ta, tb) = (tokens(a), tokens(b));
    // The common start and end first: most pairs differ in one place.
    let s = ta.iter().zip(&tb).take_while(|(x, y)| x == y).count();
    let e = ta[s..].iter().rev().zip(tb[s..].iter().rev()).take_while(|(x, y)| x == y).count();
    let (ma, mb) = (&ta[s..ta.len() - e], &tb[s..tb.len() - e]);
    let size = |t: &[&str]| t.iter().map(|t| t.len()).sum::<usize>();
    let start = size(&ta[..s]);
    let (mut oa, mut ob) = (vec![], vec![]);
    let push = |out: &mut Vec<Range<usize>>, at: &mut usize, n: usize| {
        match out.last_mut() { Some(l) if l.end == *at => l.end += n, _ => if n > 0 { out.push(*at..*at + n) } }
        *at += n;
    };
    let (mut pa, mut pb) = (start, start);
    if ma.is_empty() || mb.is_empty() || ma.len() > MAX_WORDS || mb.len() > MAX_WORDS {
        push(&mut oa, &mut pa, size(ma));
        push(&mut ob, &mut pb, size(mb));
        return (oa, ob);
    }
    // The longest common run of tokens of what is left.
    let (n, m) = (ma.len(), mb.len());
    let mut dp = vec![0u16; (n + 1) * (m + 1)];
    let at = |i: usize, j: usize| i * (m + 1) + j;
    for i in (0..n).rev() { for j in (0..m).rev() {
        dp[at(i, j)] = if ma[i] == mb[j] { dp[at(i + 1, j + 1)] + 1 } else { dp[at(i + 1, j)].max(dp[at(i, j + 1)]) };
    } }
    let (mut i, mut j) = (0, 0);
    while i < n || j < m {
        if i < n && j < m && ma[i] == mb[j] { pa += ma[i].len(); pb += mb[j].len(); i += 1; j += 1; }
        else if j < m && (i >= n || dp[at(i, j + 1)] >= dp[at(i + 1, j)]) { push(&mut ob, &mut pb, mb[j].len()); j += 1; }
        else { push(&mut oa, &mut pa, ma[i].len()); i += 1; }
    }
    (oa, ob)
}

/// Marks the changed words of every run: the nth removed line with the nth added one.
fn mark(lines: &mut [Line]) {
    for run in lines.split_mut(|l| l.kind == Kind::Same) {
        let of = |k: Kind| run.iter().enumerate().filter(|(_, l)| l.kind == k).map(|(i, _)| i).collect::<Vec<_>>();
        for (d, a) in of(Kind::Removed).into_iter().zip(of(Kind::Added)) {
            (run[d].words, run[a].words) = words(&run[d].text, &run[a].text);
        }
    }
}

// ─── git's patch ───────────────────────────────────────────────────────────

/// "@@ -7,8 +7,9 @@ function load()".
fn head(l: &str) -> Option<Hunk> {
    let (old, rest) = l.strip_prefix("@@ -")?.split_once(" +")?;
    let (new, head) = rest.split_once(" @@")?;
    let side = |s: &str| -> Option<(u32, u32)> {
        let (a, n) = s.split_once(',').unwrap_or((s, "1"));
        Some((a.parse().ok()?, n.parse().ok()?))
    };
    let ((old_start, old_lines), (new_start, new_lines)) = (side(old)?, side(new)?);
    Some(Hunk { id: 0, old_start, old_lines, new_start, new_lines, head: head.strip_prefix(' ').unwrap_or(head).into(), lines: vec![] })
}

/// git's own unified diff of one file.
pub fn parse_patch(patch: &str, file: &str, status: &str) -> DiffFile {
    let mut out = DiffFile::empty(file, if status.is_empty() { "modified" } else { status });
    out.older = true;
    if patch.is_empty() { return out; }
    let (mut o, mut n) = (0, 0);
    let (mut crlf, mut lf) = (false, false);
    let mut raw = patch.split('\n').peekable();
    while let Some(r) = raw.next() {
        // A line of the file always starts with its sign, so this is git's own.
        let bare = r.strip_suffix('\r').unwrap_or(r);
        if let Some(h) = head(bare) {
            (o, n) = (h.old_start, h.new_start);
            out.hunks.push(Hunk { id: out.hunks.len() as u32, ..h });
            continue;
        }
        let Some(h) = out.hunks.last_mut() else {
            if bare == "GIT binary patch" || bare.starts_with("Binary files ") && bare.ends_with(" differ") { out.binary = true; }
            else if let Some(from) = bare.strip_prefix("rename from ") { out.from = Some(from.to_string()); out.status = "renamed".into(); }
            else if bare.starts_with("new file mode") { out.status = "added".into(); }
            else if bare.starts_with("deleted file mode") { out.status = "deleted".into(); }
            continue;
        };
        let kind = match r.as_bytes().first() { Some(b'-') => Kind::Removed, Some(b'+') => Kind::Added, Some(b'\\') => Kind::NoNewline, _ => Kind::Same };
        if r.is_empty() && raw.peek().is_none() { continue; }
        let body = if kind == Kind::Same { r.strip_prefix(' ').unwrap_or(r) } else { &r[1..] };
        if kind == Kind::NoNewline {
            h.lines.push(Line { kind, old: None, new: None, text: body.strip_prefix(' ').unwrap_or(body).into(), words: vec![], cr: false });
            continue;
        }
        let text = body.strip_suffix('\r');
        if text.is_some() { crlf = true; } else { lf = true; }
        let mut l = Line { kind, old: None, new: None, text: text.unwrap_or(body).into(), words: vec![], cr: text.is_some() };
        if kind != Kind::Added { l.old = Some(o); o += 1; }
        if kind != Kind::Removed { l.new = Some(n); n += 1; }
        match kind { Kind::Added => out.add += 1, Kind::Removed => out.del += 1, _ => {} }
        h.lines.push(l);
    }
    out.eol = Some(match (crlf, lf) { (true, true) => Eol::Mixed, (true, false) => Eol::Crlf, _ => Eol::Lf });
    // A submodule's moved commit: "Subproject commit <hash>" and nothing else.
    if let [h] = &out.hunks[..] {
        let mut lines = h.lines.iter().filter(|l| l.kind != Kind::NoNewline).peekable();
        out.submodule = lines.peek().is_some() && lines.all(|l| subproject(&l.text).is_some());
    }
    for h in &mut out.hunks { mark(&mut h.lines); }
    out.sealed()
}

// ─── Two texts ─────────────────────────────────────────────────────────────

/// Split at any line ending, so CRLF against LF is not a change of every line.
fn split(s: &str) -> Vec<&str> {
    let mut out = vec![];
    let mut rest = s;
    while let Some(i) = rest.find(['\n', '\r']) {
        out.push(&rest[..i]);
        rest = &rest[i + if rest[i..].starts_with("\r\n") { 2 } else { 1 }..];
    }
    if !rest.is_empty() { out.push(rest); }
    out
}

/// Myers' O(ND) over two lists with no common start or end: each step's kind and its index in the list it is of.
fn myers(a: &[&str], b: &[&str]) -> Vec<(Kind, usize)> {
    let (n, m) = (a.len() as i32, b.len() as i32);
    let apart = |ops: &mut Vec<(Kind, usize)>| {
        ops.extend((0..a.len()).map(|i| (Kind::Removed, i)));
        ops.extend((0..b.len()).map(|i| (Kind::Added, i)));
    };
    let mut ops = vec![];
    if n == 0 || m == 0 { apart(&mut ops); return ops; }
    // How far each diagonal of each round came: round d has d + 1 of them (-d, -d + 2 … d), after those before it.
    let mut far: Vec<i32> = vec![];
    let at = |d: i32, k: i32| (d as usize) * (d as usize + 1) / 2 + ((k + d) / 2) as usize;
    // The diagonal of the round before that round d's k goes on from: down from k + 1, or right from k - 1.
    let before = |far: &[i32], d: i32, k: i32| if k == -d || k != d && far[at(d - 1, k - 1)] < far[at(d - 1, k + 1)] { k + 1 } else { k - 1 };
    let mut d = 0;
    'search: loop {
        for k in (-d..=d).step_by(2) {
            let mut x = if d == 0 { 0 } else { let p = before(&far, d, k); far[at(d - 1, p)] + (p < k) as i32 };
            while x < n && x - k < m && a[x as usize] == b[(x - k) as usize] { x += 1; }
            far.push(x);
            if x >= n && x - k >= m { break 'search; }
        }
        d += 1;
        if d as usize > MAX_APART { apart(&mut ops); return ops; }
    }
    // Back from the end.
    let (mut x, mut y) = (n, m);
    while d > 0 {
        let p = before(&far, d, x - y);
        let px = far[at(d - 1, p)];
        let py = px - p;
        while x > px && y > py { x -= 1; y -= 1; ops.push((Kind::Same, x as usize)); }
        if x == px { y -= 1; ops.push((Kind::Added, y as usize)); } else { x -= 1; ops.push((Kind::Removed, x as usize)); }
        d -= 1;
    }
    while x > 0 { x -= 1; ops.push((Kind::Same, x as usize)); }
    ops.reverse();
    ops
}

/// Two texts as a diff. `context`: the lines kept around a change; none: the whole file, one hunk.
pub fn from_texts(old: &str, new: &str, file: &str, status: &str, context: Option<usize>) -> DiffFile {
    let mut out = DiffFile::empty(file, if !status.is_empty() { status } else if old.is_empty() { "added" } else { "modified" });
    out.older = true;
    let pairs = new.matches("\r\n").count();
    out.eol = Some(if pairs == 0 { Eol::Lf } else if new.matches('\n').count() > pairs { Eol::Mixed } else { Eol::Crlf });
    let (a, b) = (split(old), split(new));
    let start = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let end = a[start..].iter().rev().zip(b[start..].iter().rev()).take_while(|(x, y)| x == y).count();
    let ops = (0..start).map(|i| (Kind::Same, i))
        .chain(myers(&a[start..a.len() - end], &b[start..b.len() - end]).into_iter().map(|(k, i)| (k, start + i)))
        .chain((a.len() - end..a.len()).map(|i| (Kind::Same, i)));
    // Every line with its numbers, then cut into hunks around the changes.
    let (mut o, mut n) = (0, 0);
    let all: Vec<Line> = ops.map(|(kind, i)| {
        if kind != Kind::Added { o += 1; }
        if kind != Kind::Removed { n += 1; }
        match kind { Kind::Added => out.add += 1, Kind::Removed => out.del += 1, _ => {} }
        let text: Arc<str> = if kind == Kind::Added { b[i] } else { a[i] }.into();
        Line { kind, old: (kind != Kind::Added).then_some(o), new: (kind != Kind::Removed).then_some(n), text, words: vec![], cr: false }
    }).collect();
    // The stretches to keep: each change with its context, joined where they meet.
    let mut keep: Vec<Range<usize>> = vec![];
    for i in all.iter().enumerate().filter(|(_, l)| l.changed()).map(|(i, _)| i) {
        let r = context.map_or(0..all.len(), |c| i.saturating_sub(c)..(i + c + 1).min(all.len()));
        match keep.last_mut() { Some(l) if l.end >= r.start => l.end = l.end.max(r.end), _ => keep.push(r) }
    }
    // The numbers reached before each stretch.
    let (mut o, mut n) = (0, 0);
    let mut lines = all.into_iter();
    let mut at = 0;
    for r in keep {
        for l in lines.by_ref().take(r.start - at) { o = l.old.unwrap_or(o); n = l.new.unwrap_or(n); }
        at = r.end;
        let mut h = Hunk { id: out.hunks.len() as u32, old_start: 0, old_lines: 0, new_start: 0, new_lines: 0, head: "".into(), lines: lines.by_ref().take(r.len()).collect() };
        let first = &h.lines[0];
        // A side its first line does not have counts from the line before it.
        (h.old_start, h.new_start) = (first.old.unwrap_or(o), first.new.unwrap_or(n));
        for l in &h.lines {
            if let Some(x) = l.old { h.old_lines += 1; o = x; }
            if let Some(x) = l.new { h.new_lines += 1; n = x; }
        }
        mark(&mut h.lines);
        out.hunks.push(h);
    }
    out.sealed()
}

// ─── Stage ─────────────────────────────────────────────────────────────────

/// The patch of the chosen hunks and lines for `/api/git/stageHunk`; none when nothing is chosen. A removed line left
/// out stays as context, an added line left out goes. The server applies it with git's `--recount`.
pub fn patch_for(file: &DiffFile, picks: &[Pick]) -> Option<String> {
    let from = file.from.as_ref().unwrap_or(&file.file);
    let old = if matches!(file.status.as_str(), "added" | "untracked") { "/dev/null".into() } else { format!("a/{from}") };
    let mut out = format!("diff --git a/{from} b/{0}\n--- {old}\n+++ b/{0}\n", file.file);
    let mut any = false;
    for p in picks {
        let Some(h) = file.hunks.iter().find(|h| h.id == p.id) else { continue };
        let (mut o, mut n) = (0, 0);
        let mut body = String::new();
        // The line before was sent: git's note about it goes too.
        let mut sent = false;
        for (i, l) in h.lines.iter().enumerate() {
            let on = p.lines.as_ref().is_none_or(|w| w.contains(&(i as u32)));
            let sign = match l.kind {
                Kind::NoNewline => {
                    if sent { body += &format!("\\ {}\n", l.text); }
                    continue;
                }
                Kind::Added if !on => { sent = false; continue; }
                Kind::Added => { any = true; '+' }
                Kind::Removed if on => { any = true; '-' }
                Kind::Removed | Kind::Same => ' ',
            };
            sent = true;
            if sign != '+' { o += 1; }
            if sign != '-' { n += 1; }
            body.push(sign);
            body += &l.text;
            body += if l.cr { "\r\n" } else { "\n" };
        }
        // A hunk left with no line (only added ones, none chosen) is an empty line, as the web writes it.
        if body.is_empty() { body.push('\n'); }
        out += &format!("@@ -{},{o} +{},{n} @@\n{body}", h.old_start, h.new_start);
    }
    any.then_some(out)
}

#[cfg(test)]
mod tests {
    use super::super::{rows::{tests::wire as rows_wire, Layout, Rows}, web};
    use super::*;
    use serde_json::json;

    #[test]
    fn words_as_the_web() {
        let cases = [
            ("  let a = 1;", "  let a = 2;"), ("return fetch(url)", "return await fetch(url, opts)"), ("same", "same"), ("", "new"), ("gone", ""),
            ("héllo wörld 😀", "héllo wörlds 😀😀"), ("a\u{a0}b\u{feff}c\u{85}d", "a b c d"), ("\tx  y", "\t\tx y"), ("a.b.c(d)", "a.c.b(d, e)"), ("«q»", "»q«"),
        ];
        let many = ("a b ".repeat(300), "b a ".repeat(300));
        for (a, b) in cases.into_iter().chain([(many.0.as_str(), many.1.as_str())]) {
            let (wa, wb) = words(a, b);
            let Some(want) = web::run("(({ a, b }) => [a, b])(D.words(input[0], input[1]))", &json!([a, b])) else { return };
            assert_eq!(json!([web::units(a, &wa), web::units(b, &wb)]), want, "{a:?} {b:?}");
        }
    }

    #[test]
    fn words_of_a_pair() {
        assert_eq!(words("  let a = 1;", "  let a = 2;"), (vec![10..11], vec![10..11]));
        let (a, b) = words("return fetch(url)", "return await fetch(url, opts)");
        assert_eq!((a.len(), b.len()), (0, 2));
    }

    const PATCH: &str = "diff --git a/src/a.js b/src/a.js\nindex 111..222 100644\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1,3 +1,4 @@ function load()\n one\r\n-two\r\n+TWO\r\n+three\r\n four\r\n@@ -9 +10 @@\n-last\n\\ No newline at end of file\n+final\n\\ No newline at end of file";

    #[test]
    fn gits_patch() {
        let f = parse_patch(PATCH, "src/a.js", "");
        assert_eq!((f.hunks.len(), f.add, f.del, f.eol, f.status.as_str(), f.older), (2, 3, 2, Some(Eol::Mixed), "modified", true));
        let h = &f.hunks[0];
        assert_eq!((&*h.head, h.old_start, h.new_lines, f.hunks[1].old_lines), ("function load()", 1, 4, 1));
        assert_eq!((&*h.lines[1].text, h.lines[1].cr, h.lines[1].words.clone()), ("two", true, vec![0..3]));
        assert_eq!(h.lines.iter().map(|l| (l.old, l.new)).collect::<Vec<_>>(), [(Some(1), Some(1)), (Some(2), None), (None, Some(2)), (None, Some(3)), (Some(3), Some(4))]);
        assert_eq!((f.hunks[1].lines[1].kind, &*f.hunks[1].lines[1].text), (Kind::NoNewline, "No newline at end of file"));
        let name = parse_patch("diff --git a/x b/y\nsimilarity index 100%\nrename from old.md\nrename to new.md\n", "new.md", "");
        assert_eq!((name.from.as_deref(), name.status.as_str(), name.hunks.len()), (Some("old.md"), "renamed", 0));
        assert!(parse_patch("diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n", "i.png", "").binary);
        assert!(parse_patch("@@ -1 +1 @@\n-Subproject commit 9f3c1a2b4c5d\n+Subproject commit c062048b72ee\n", "libs/x", "").submodule);
    }

    #[test]
    fn two_texts() {
        let same = from_texts("a\r\nb\r\nc\r\n", "a\nb\nc\n", "f", "", Some(3));
        assert_eq!((same.hunks.len(), same.add, same.del), (0, 0, 0));
        let new = from_texts("", "x\ny\n", "n", "untracked", Some(3));
        assert!(new.add == 2 && new.hunks.len() == 1 && new.hunks[0].lines.iter().all(|l| l.kind == Kind::Added));
        let a: Vec<String> = (0..50).map(|i| format!("line {i}")).collect();
        let mut b = a.clone();
        (b[10], b[40]) = ("changed 10".into(), "changed 40".into());
        let parts = from_texts(&a.join("\n"), &b.join("\n"), "b", "", Some(3));
        assert_eq!(parts.hunks.iter().map(|h| (h.id, h.old_start, h.lines.len())).collect::<Vec<_>>(), [(0, 8, 8), (1, 38, 8)]);
        let whole = from_texts(&a.join("\n"), &b.join("\n"), "b", "", None);
        assert_eq!((whole.hunks.len(), whole.hunks[0].lines.len()), (1, 52));
    }

    /// Texts too far apart to search are all removed, then all added; every line is still there.
    #[test]
    fn far_apart() {
        let text = |c: char| (0..MAX_APART).map(|i| format!("{c}{i}\n")).collect::<String>();
        let f = from_texts(&text('a'), &text('b'), "f", "", Some(3));
        assert_eq!((f.add as usize, f.del as usize, f.hunks.len()), (MAX_APART, MAX_APART, 1));
        assert_eq!((f.hunks[0].lines[0].kind, f.hunks[0].lines[MAX_APART].kind), (Kind::Removed, Kind::Added));
    }

    #[test]
    fn an_older_answer() {
        let steps = web::fixture("legacy-routes");
        let answer = |file: &str| steps["steps"].as_array().unwrap().iter().find(|s| s["path"] == "/api/git/diff" && s["query"]["file"] == file).unwrap()["answer"].clone();
        let a = read(&answer("src/a.js"), "src/a.js", "modified", false).unwrap();
        assert_eq!((a.hunks.len(), a.add, a.del), (2, 2, 2));
        let whole = read(&answer("src/a.js"), "src/a.js", "modified", true).unwrap();
        assert_eq!((whole.hunks.len(), whole.add, whole.del), (1, 2, 2));
        // git sends no patch for a new file.
        let new = read(&answer("notes.txt"), "notes.txt", "", false).unwrap();
        assert_eq!((new.status.as_str(), new.add, new.del), ("untracked", 2, 0));
        let r = read(&json!({ "ok": false, "error": "fatal: no" }), "x", "", false).unwrap_err();
        assert_eq!((r.code.as_str(), r.error.as_str(), r.detail.as_str()), ("git", "Git could not do it", "fatal: no"));
        assert_eq!(read(&json!({ "ok": false, "code": "not-a-repo", "error": "Not here" }), "x", "", false).unwrap_err().error, "Not here", "an answer with a code is its own");
        // One file of a commit's patch.
        let two = format!("{PATCH}\ndiff --git a/old.md b/new.md\nrename from old.md\nrename to new.md\n@@ -1 +1 @@\n-a\n+b\n");
        assert_eq!((read_commit(&two, "src/a.js", "").add, read_commit(&two, "new.md", "").add, read_commit(&two, "none", "").hunks.len()), (3, 1, 0));
        assert_eq!(read_commit(&two, "new.md", "").from.as_deref(), Some("old.md"));
    }

    #[test]
    fn a_patch_of_lines() {
        let f = parse_patch(PATCH, "src/a.js", "");
        // "three" alone: "two" stays, "TWO" goes; the CR is kept.
        let p = patch_for(&f, &[Pick { id: 0, lines: Some(vec![3]) }]).unwrap();
        assert_eq!(p, "diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1,3 +1,4 @@\n one\r\n two\r\n+three\r\n four\r\n");
        assert_eq!(patch_for(&f, &[Pick { id: 0, lines: Some(vec![]) }]), None);
        assert_eq!(patch_for(&f, &[]), None);
    }

    /// Every function against the web's own code, on texts made at random: with CRLF, tabs, no last newline, letters of
    /// one, two and four bytes.
    #[test]
    fn as_the_web_at_random() {
        let mut r = web::Random(7);
        let mut cases = vec![];
        for i in 0..250 {
            let word = |r: &mut web::Random| ["a", "b", "let x = 1;", "\tx\ty", "é = 😀;", "", "if (a.b) {", "}", "  c  d", "日本 1"][r.below(10)].to_string();
            let old: Vec<String> = (0..r.below(30)).map(|_| word(&mut r)).collect();
            let mut new = vec![];
            for l in &old {
                match r.below(8) { 0 => {} 1 => new.push(word(&mut r)), 2 => { new.push(l.clone()); new.push(word(&mut r)); } 3 => new.push(format!("{l} z")), _ => new.push(l.clone()) }
            }
            let mut join = |ls: &[String]| {
                let ends = r.below(3);
                let mut s = String::new();
                for (i, l) in ls.iter().enumerate() {
                    s += l;
                    if i + 1 < ls.len() || r.below(4) > 0 { s += if ends == 1 || ends == 2 && r.below(2) == 0 { "\r\n" } else { "\n" }; }
                }
                s
            };
            let (old, new) = (join(&old), join(&new));
            let status = ["", "modified", "untracked", "added"][i % 4];
            cases.push((old, new, status, [Some(3), None, Some(0), Some(1)][r.below(4)], r.below(1 << 20)));
        }
        // What is asked of both: the two texts' diff, that diff's patch with some lines ending in CRLF and a last line
        // without an end read back, the rows of each layout, and a patch of some of its lines.
        let patch = |f: &DiffFile, seed: usize| {
            let all: Vec<Pick> = f.hunks.iter().map(|h| Pick { id: h.id, lines: None }).collect();
            let p = patch_for(f, &all).unwrap_or_default();
            let mut p: String = p.split('\n').enumerate().map(|(i, l)| if i > 3 && !l.starts_with("@@") && !l.is_empty() && (seed >> (i % 16)) & 1 == 1 { format!("{l}\r\n") } else { format!("{l}\n") }).collect();
            if seed % 3 == 0 && !f.hunks.is_empty() { p.truncate(p.trim_end_matches(['\r', '\n']).len()); p += "\n\\ No newline at end of file\n"; }
            p
        };
        let some = |f: &DiffFile, seed: usize| -> Vec<Pick> {
            f.hunks.iter().filter(|h| h.id % 3 != 2).map(|h| Pick { id: h.id, lines: (h.id % 3 == 0).then(|| (0..h.lines.len() as u32).filter(|i| h.lines[*i as usize].changed() && (seed >> (i % 18)) & 1 == 1).collect()) }).collect()
        };
        let mut input = vec![];
        let mut ours = vec![];
        for (old, new, status, context, seed) in &cases {
            let texts = from_texts(old, new, "dir/f.txt", status, *context);
            let p = patch(&texts, *seed);
            let git = parse_patch(&p, "dir/f.txt", status);
            let picks = some(&git, *seed);
            let layouts = [(Layout::Unified, false), (Layout::Split, false), (Layout::Unified, true), (Layout::Split, true)];
            let rows: Vec<Value> = [&texts, &git].into_iter().flat_map(|f| layouts.map(|(l, w)| rows_wire(&Rows::new(f, l, w)))).collect();
            ours.push(json!([web::wire(&texts), web::wire(&git), rows, patch_for(&texts, &some(&texts, *seed)).unwrap_or_default(), patch_for(&git, &picks).unwrap_or_default()]));
            input.push(json!({ "old": old, "new": new, "o": { "file": "dir/f.txt", "status": status, "context": context.map_or(json!("all"), |c| json!(c)) }, "patch": p,
                "a": some(&texts, *seed).iter().map(Pick::wire).collect::<Vec<_>>(), "b": picks.iter().map(Pick::wire).collect::<Vec<_>>() }));
        }
        let js = "input.map((c) => { const t = D.fromTexts(c.old, c.new, c.o), g = D.parsePatch(c.patch, c.o); const L = [['unified', false], ['split', false], ['unified', true], ['split', true]];
            return [wire(t), wire(g), [t, g].flatMap((f) => L.map(([mode, whole]) => D.rows(f, { mode, whole }))), D.patchFor(t, c.a), D.patchFor(g, c.b)]; })";
        let Some(want) = web::run(js, &json!(input)) else { return };
        for (i, o) in ours.iter().enumerate() { for k in 0..5 { assert_eq!(o[k], want[i][k], "case {i}, part {k}: {}", input[i]); } }
    }
}
