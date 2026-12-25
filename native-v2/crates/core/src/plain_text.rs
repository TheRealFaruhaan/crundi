//! Ports CrundiInbox.plain and whole (app/vendor/crundi-inbox.js, "Markdown to plain text"; Android's InboxText),
//! held by scripts/fixtures/plain-text.json ('plain' and 'whole'), the cases the web and Android pass.
//!
//! What Copy gives for a message in the Inbox: its Markdown as plain text, line for line in reading order. Gone:
//! heading marks, emphasis, quote marks, code marks and fences, rules, a table's line of dashes. Kept: the words, each
//! line where it was, a list's indent and numbers ("•" for every bullet), code as it stands, a table's row as
//! "a | b". A link is its text, then its address in brackets (once when they are the same). The web's regular
//! expressions are written out by hand, each taking what the web's takes; JavaScript's \s is `space`.
//!
//! Marks inside marks are looked for [`DEEPEST`] deep, which no person writes; what is further in is given as it stands,
//! its marks too. Each level is a call of its own, and a message of thousands would end the client.

use std::ops::Range;

const BS: char = '\\';

/// How many marks one inside the other are taken away.
const DEEPEST: usize = 100;

/// JavaScript's \s, and what its trim takes off.
fn space(c: char) -> bool {
    c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}')
}
/// What JavaScript's `.` does not take.
fn line_end(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}
/// The web's isWord: a letter or a digit; past either end is none.
fn word(c: Option<char>) -> bool {
    c.is_some_and(char::is_alphanumeric)
}
/// The web's isSpace: past either end counts as one.
fn is_space(c: Option<char>) -> bool {
    c.is_none_or(space)
}
fn at(s: &[char], i: usize) -> Option<char> {
    s.get(i).copied()
}
fn starts(s: &[char], p: &str) -> bool {
    s.len() >= p.len() && s.iter().zip(p.chars()).all(|(a, b)| *a == b)
}
fn run(s: &[char], from: usize, keep: impl Fn(char) -> bool) -> usize {
    s.get(from..).map_or(0, |r| r.iter().take_while(|&&c| keep(c)).count())
}
fn trim(s: &[char]) -> &[char] {
    let a = run(s, 0, space);
    let b = s[a..].iter().rev().take_while(|&&c| space(c)).count();
    &s[a..s.len() - b]
}
fn trim_end(s: &[char]) -> &[char] {
    &s[..s.len() - s.iter().rev().take_while(|&&c| space(c)).count()]
}
fn text(s: &[char]) -> String {
    s.iter().collect()
}

/// The end of the code span that starts at `i` (its closing marks included).
fn code_end(s: &[char], i: usize) -> Option<usize> {
    let n = run(s, i, |c| c == '`');
    let mut j = i + n;
    while j < s.len() {
        if s[j] != '`' {
            j += 1;
            continue;
        }
        let k = run(s, j, |c| c == '`');
        if k == n {
            return Some(j + k);
        }
        j += k;
    }
    None
}

/// Where the emphasis `tok` (doubled when `two`) opened before `from` closes. Marks inside a code span do not count.
fn close_at(s: &[char], tok: char, two: bool, from: usize) -> Option<usize> {
    let mut j = from;
    while j < s.len() {
        if s[j] == BS {
            j += 2;
            continue;
        }
        if s[j] == '`'
            && let Some(e) = code_end(s, j)
        {
            j = e;
            continue;
        }
        if s[j] != tok || (two && at(s, j + 1) != Some(tok)) {
            j += 1;
            continue;
        }
        if !two && at(s, j + 1) == Some(tok) {
            j += 2; // a pair: a bold inside
            continue;
        }
        if j == from || space(s[j - 1]) || (!two && word(at(s, j + 1))) {
            j += 1;
            continue;
        }
        if two && tok == '*' && at(s, j + 2) == Some('*') && at(s, from) == Some('*') {
            j += 1; // ***both***
        }
        return Some(j);
    }
    None
}

/// The web's /^\s*(?:"[^"]*"|'[^']*')?\s*\)/ from `k`: a link's title and its closing bracket, to where they end.
fn link_end(s: &[char], k: usize) -> Option<usize> {
    let k = k + run(s, k, space);
    if let Some(q @ ('"' | '\'')) = at(s, k)
        && let Some(p) = s[k + 1..].iter().position(|&c| c == q)
    {
        let after = k + p + 2;
        let after = after + run(s, after, space);
        if at(s, after) == Some(')') {
            return Some(after + 1);
        }
    }
    (at(s, k) == Some(')')).then_some(k + 1)
}

/// [text](address "title") at `i`: where its text is, its address, and its end.
fn link_at(s: &[char], i: usize) -> Option<(Range<usize>, String, usize)> {
    let mut depth = 0;
    let mut j = i;
    while j < s.len() {
        match s[j] {
            BS => j += 1,
            '`' => {
                if let Some(e) = code_end(s, j) {
                    j = e;
                    continue;
                }
            }
            '[' => depth += 1,
            ']' => {
                depth -= 1;
                if depth == 0 {
                    break;
                }
            }
            _ => {}
        }
        j += 1;
    }
    if j >= s.len() || at(s, j + 1) != Some('(') {
        return None;
    }
    let mut k = j + 2 + run(s, j + 2, |c| c == ' ');
    let url = if at(s, k) == Some('<') {
        let g = k + s[k..].iter().position(|&c| c == '>')?;
        let url = text(&s[k + 1..g]);
        k = g + 1;
        url
    } else {
        let from = k;
        let mut open = 0;
        while k < s.len() && !space(s[k]) {
            if s[k] == '(' {
                open += 1;
            } else if s[k] == ')' {
                if open == 0 {
                    break;
                }
                open -= 1;
            }
            k += 1;
        }
        text(&s[from..k])
    };
    let end = link_end(s, k)?;
    (!url.is_empty()).then_some((i + 1..j, url, end))
}

/// The web's /^<((?:https?:\/\/|mailto:)[^\s<>]+|[^\s<>@]+@[^\s<>@]+)>/ at a '<': what is inside, and the length taken.
fn angle(s: &[char]) -> Option<(String, usize)> {
    let b = &s[1..];
    let scheme = ["https://", "http://", "mailto:"].iter().find(|p| starts(b, p)).map_or(0, |p| p.len());
    if scheme > 0 {
        let n = scheme + run(b, scheme, |c| !(space(c) || c == '<' || c == '>'));
        if n > scheme && at(b, n) == Some('>') {
            return Some((text(&b[..n]), n + 2));
        }
    }
    let part = |c: char| !(space(c) || matches!(c, '<' | '>' | '@'));
    let a = run(b, 0, part);
    if a == 0 || at(b, a) != Some('@') {
        return None;
    }
    let n = a + 1 + run(b, a + 1, part);
    (n > a + 1 && at(b, n) == Some('>')).then(|| (text(&b[..n]), n + 2))
}

/// The web's /^ .*[^ ].* $/: a code span padded with a space each side, around something that is not one.
fn spaced(code: &[char]) -> bool {
    let [' ', mid @ .., ' '] = code else { return false };
    match mid.iter().filter(|&&c| line_end(c)).count() {
        0 => mid.iter().any(|&c| c != ' '),
        n => n == 1,
    }
}

/// The marks inside a line (or a paragraph's lines) taken away.
fn inline(s: &[char]) -> String {
    inside(s, 0)
}

/// The same for what is inside `depth` marks.
fn inside(s: &[char], depth: usize) -> String {
    if depth > DEEPEST {
        return text(s);
    }
    let mut out = String::new();
    let mut i = 0;
    while i < s.len() {
        let (c, next) = (s[i], at(s, i + 1));
        let prev = i.checked_sub(1).map(|p| s[p]);
        if c == BS
            && let Some(n) = next.filter(|n| "*_`[]#~|".contains(*n))
        {
            out.push(n);
            i += 2;
            continue;
        }
        if c == '`'
            && let Some(e) = code_end(s, i)
        {
            let n = run(s, i, |c| c == '`');
            let code = &s[i + n..e - n];
            out.extend(if spaced(code) { &code[1..code.len() - 1] } else { code });
            i = e;
            continue;
        }
        let start = if c == '!' && next == Some('[') { Some(i + 1) } else if c == '[' { Some(i) } else { None };
        if let Some((words, url, end)) = start.and_then(|a| link_at(s, a)) {
            let t = inside(&s[words], depth + 1);
            let t = t.trim_matches(space);
            if t.is_empty() {
                out += &url;
            } else if t == url || format!("mailto:{t}") == url {
                out += t;
            } else {
                out += &format!("{t} ({url})");
            }
            i = end;
            continue;
        }
        if c == '<'
            && let Some((inner, n)) = angle(&s[i..])
        {
            out += inner.strip_prefix("mailto:").unwrap_or(&inner);
            i += n;
            continue;
        }
        // An address in the text is not looked into: its _ and * are its own. Marks at its very end are the text's.
        let scheme = if starts(&s[i..], "https://") { 8 } else if starts(&s[i..], "http://") { 7 } else { 0 };
        if scheme > 0 && !word(prev) {
            let mut n = scheme + run(s, i + scheme, |c| !(space(c) || c == '<' || c == '`'));
            if n > scheme {
                while matches!(s[i + n - 1], '*' | '_' | '~') {
                    n -= 1;
                }
                out.extend(&s[i..i + n]);
                i += n;
                continue;
            }
        }
        if matches!(c, '*' | '_' | '~') && next == Some(c) {
            let e = if is_space(at(s, i + 2)) || (c == '_' && word(prev)) { None } else { close_at(s, c, true, i + 2) };
            // __init__ is a name, not a bold word.
            let name = |e: usize| word(at(s, e + 2)) || s[i + 2..e].iter().all(|&x| x.is_ascii_alphanumeric() || x == '_');
            if let Some(e) = e.filter(|&e| !(c == '_' && name(e))) {
                out += &inside(&s[i + 2..e], depth + 1);
                i = e + 2;
            } else {
                out.push(c);
                out.push(c);
                i += 2;
            }
            continue;
        }
        if (c == '*' || c == '_')
            && !word(prev)
            && !is_space(next)
            && let Some(e) = close_at(s, c, false, i + 1)
        {
            out += &inside(&s[i + 1..e], depth + 1);
            i = e + 1;
            continue;
        }
        out.push(c);
        i += 1;
    }
    out
}

/// A table's row: its cells, "a | b".
fn cells(line: &[char]) -> String {
    let t = trim(line);
    let s = t.strip_prefix(&['|']).unwrap_or(t);
    let (mut out, mut cur) = (Vec::new(), Vec::new());
    let mut i = 0;
    while i < s.len() {
        if s[i] == BS && at(s, i + 1) == Some('|') {
            cur.extend([BS, '|']);
            i += 1;
        } else if s[i] == '|' {
            out.push(std::mem::take(&mut cur));
        } else {
            cur.push(s[i]);
        }
        i += 1;
    }
    if !trim(&cur).is_empty() {
        out.push(cur);
    }
    out.iter().map(|x| inline(trim(x)).replace("\\|", "|")).collect::<Vec<_>>().join(" | ")
}

/// A table's line of dashes: a bar in it and the web's /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.
fn dashes(line: &[char]) -> bool {
    if !line.contains(&'|') {
        return false;
    }
    // \s*:?-+:?\s* from k, to where it ends.
    let cell = |k: usize| {
        let mut k = k + run(line, k, space);
        k += usize::from(at(line, k) == Some(':'));
        let d = run(line, k, |c| c == '-');
        if d == 0 {
            return None;
        }
        k += d;
        k += usize::from(at(line, k) == Some(':'));
        Some(k + run(line, k, space))
    };
    let mut k = run(line, 0, space);
    k += usize::from(at(line, k) == Some('|'));
    let Some(mut k) = cell(k) else { return false };
    while at(line, k) == Some('|') {
        match cell(k + 1) {
            Some(e) => k = e,
            None => break,
        }
    }
    k += usize::from(at(line, k) == Some('|'));
    k + run(line, k, space) == line.len()
}

/// The length of a quote's mark, the web's /^ {0,3}> ?/.
fn quote_mark(line: &[char]) -> Option<usize> {
    let n = run(line, 0, |c| c == ' ').min(3);
    (at(line, n) == Some('>')).then(|| n + 1 + usize::from(at(line, n + 1) == Some(' ')))
}
/// The web's /^ {0,3}> ?(.*)$/: a quoted line's words.
fn unquote(line: &[char]) -> Option<&[char]> {
    let r = &line[quote_mark(line)?..];
    (!r.iter().any(|&c| line_end(c))).then_some(r)
}
/// A line of a table that began in a quote, its quote's mark (when it has one) taken off.
fn bare(line: &[char], quoted: bool) -> &[char] {
    if quoted { quote_mark(line).map_or(line, |q| &line[q..]) } else { line }
}
/// The web's /^\s*(`{3,}|~{3,})/: a fence's mark, its length and what follows it.
fn fence_mark(line: &[char]) -> Option<(char, usize, &[char])> {
    let w = run(line, 0, space);
    let c = at(line, w).filter(|&c| c == '`' || c == '~')?;
    let n = run(line, w, |x| x == c);
    (n >= 3).then(|| (c, n, &line[w + n..]))
}
/// Up to three spaces, then what the web's ` {0,3}` leaves (a fourth space stays).
fn indent3(line: &[char]) -> &[char] {
    &line[run(line, 0, |c| c == ' ').min(3)..]
}
/// The web's /^ {0,3}(=+|-+)$/: the line under a heading.
fn underline(line: &[char]) -> bool {
    let r = indent3(line);
    matches!(r.first(), Some('=' | '-')) && r.iter().all(|&c| c == r[0])
}
/// The web's /^ {0,3}([-*_])( *\1){2,}$/: a rule.
fn rule(line: &[char]) -> bool {
    let r = indent3(line);
    let Some((&c @ ('-' | '*' | '_'), rest)) = r.split_first() else { return false };
    rest.iter().all(|&x| x == c || x == ' ') && rest.last() == Some(&c) && rest.iter().filter(|&&x| x == c).count() >= 2
}
/// The web's /^ {0,3}#{1,6}\s+(.*)$/: a heading's words, its closing marks (/\s+#+$/) taken off.
fn heading(line: &[char]) -> Option<&[char]> {
    let r = indent3(line);
    let h = run(r, 0, |c| c == '#');
    let w = run(r, h, space);
    let t = &r[h + w..];
    if !(1..=6).contains(&h) || w == 0 || t.iter().any(|&c| line_end(c)) {
        return None;
    }
    let marks = t.iter().rev().take_while(|&&c| c == '#').count();
    let gap = t[..t.len() - marks].iter().rev().take_while(|&&c| space(c)).count();
    Some(if marks > 0 && gap > 0 { &t[..t.len() - marks - gap] } else { t })
}
/// The web's /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/: a list item's indent, mark and words.
fn list_item(line: &[char]) -> Option<(&[char], &[char], &[char])> {
    let ind = run(line, 0, space);
    let r = &line[ind..];
    let m = match r.first()? {
        '-' | '*' | '+' => 1,
        _ => {
            let d = run(r, 0, |c| c.is_ascii_digit());
            if !(1..=9).contains(&d) || !matches!(at(r, d), Some('.' | ')')) {
                return None;
            }
            d + 1
        }
    };
    let w = run(r, m, space);
    let t = &r[m + w..];
    (w > 0 && !t.iter().any(|&c| line_end(c))).then_some((&line[..ind], &r[..m], t))
}

fn flush(out: &mut Vec<String>, para: &mut Vec<&[char]>) {
    if !para.is_empty() {
        out.extend(inline(&para.join(&'\n')).split('\n').map(String::from));
        para.clear();
    }
}
fn gap(out: &mut Vec<String>, para: &mut Vec<&[char]>) {
    flush(out, para);
    if out.last().is_some_and(|l| !l.is_empty()) {
        out.push(String::new());
    }
}

/// The words of `markdown` as plain text: what Copy puts on the clipboard.
pub fn plain(markdown: &str) -> String {
    let src: Vec<char> = markdown.replace("\r\n", "\n").replace('\r', "\n").chars().collect();
    let lines: Vec<&[char]> = src.split(|&c| c == '\n').collect();
    let (mut out, mut para) = (Vec::new(), Vec::new());
    // The open fence: its mark, its length, and whether it opened in a quote.
    let mut fence: Option<(char, usize, bool)> = None;
    let mut next = 0;
    while next < lines.len() {
        let i = next;
        next += 1;
        let (mut line, mut quoted) = (lines[i], false);
        while fence.is_none_or(|f| f.2)
            && let Some(r) = unquote(line)
        {
            line = r;
            quoted = true;
        }
        if let Some((mark, len, _)) = fence {
            if fence_mark(line).is_some_and(|(c, n, rest)| c == mark && n >= len && rest.iter().all(|&x| space(x))) {
                fence = None;
            } else {
                out.push(text(line));
            }
            continue;
        }
        if let Some((c, n, _)) = fence_mark(line).filter(|f| !f.2.contains(&'`')) {
            flush(&mut out, &mut para);
            fence = Some((c, n, quoted));
            continue;
        }
        line = trim_end(line);
        if line.is_empty() {
            gap(&mut out, &mut para);
            continue;
        }
        if !para.is_empty() && underline(line) {
            flush(&mut out, &mut para);
            continue;
        }
        if rule(line) {
            gap(&mut out, &mut para);
            continue;
        }
        if let Some(h) = heading(line) {
            flush(&mut out, &mut para);
            out.push(inline(h));
            continue;
        }
        if line.contains(&'|') && lines.get(i + 1).is_some_and(|l| dashes(bare(l, quoted))) {
            flush(&mut out, &mut para);
            out.push(cells(line));
            let mut j = i + 1;
            while j + 1 < lines.len() && lines[j + 1].contains(&'|') {
                j += 1;
                out.push(cells(bare(lines[j], quoted)));
            }
            next = j + 1;
            continue;
        }
        if let Some((ind, mark, words)) = list_item(line) {
            flush(&mut out, &mut para);
            let mark = if mark[0].is_ascii_digit() { text(mark) } else { "\u{2022}".into() };
            out.push(format!("{}{mark} {}", text(ind), inline(words)));
            continue;
        }
        para.push(line.strip_suffix(&[BS]).unwrap_or(line));
    }
    flush(&mut out, &mut para);
    let keep = |l: &String| !l.trim_matches(space).is_empty();
    let a = out.iter().position(keep).unwrap_or(out.len());
    let b = out.iter().rposition(keep).map_or(a, |b| b + 1);
    out[a..b].join("\n")
}

/// A whole message as plain text: the server keeps its first line apart, as its `title`. One too long for a title is
/// cut there, ending in "…", and `text` has it whole.
pub fn whole(title: &str, text: &str) -> String {
    plain(&if title_is_cut(title, text) { text.to_string() } else { format!("{title}\n{text}") })
}

fn title_is_cut(title: &str, text: &str) -> bool {
    let Some(head) = title.strip_suffix('\u{2026}') else { return false };
    let mut flat = String::new();
    for c in text.chars() {
        if !space(c) {
            flat.push(c);
        } else if !flat.ends_with(' ') {
            flat.push(' ');
        }
    }
    // A leading symbol is not in the title: within 12 of the web's (UTF-16) places.
    flat.find(head.trim_matches(space)).is_some_and(|b| flat[..b].encode_utf16().count() < 12)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::json;

    #[test]
    fn plain_text_fixture() {
        let f = json("plain-text.json");
        let s = |c: &serde_json::Value, k: &str| c[k].as_str().unwrap().to_string();
        let (plains, wholes) = (f["plain"].as_array().unwrap(), f["whole"].as_array().unwrap());
        let mut wrong = Vec::new();
        for c in plains {
            let got = plain(&s(c, "markdown"));
            if got != s(c, "text") {
                wrong.push(format!("plain, {}: {got:?}", c["name"]));
            }
        }
        for c in wholes {
            let got = whole(&s(c, "title"), &s(c, "text"));
            if got != s(c, "whole") {
                wrong.push(format!("whole, {}: {got:?}", c["name"]));
            }
        }
        assert!(plains.len() >= 26 && wholes.len() >= 7, "{} and {} cases", plains.len(), wholes.len());
        assert!(wrong.is_empty(), "{} of {} cases wrong:\n{}", wrong.len(), plains.len() + wholes.len(), wrong.join("\n"));
    }

    /// Links in links: as deep as the web goes at any depth a message has, and at 100,000 an answer, not a stack that
    /// ran out (which ends the client: no test can catch it, this one would end the run).
    #[test]
    fn marks_nested_without_end() {
        let f = json("port-repairs.json");
        let s = |c: &serde_json::Value, k: &str| c[k].as_str().unwrap().to_string();
        for c in f["deep"].as_array().unwrap() {
            assert_eq!(plain(&s(c, "markdown")), s(c, "text"), "{} deep", c["depth"]);
        }
        let n = 100_000;
        let got = plain(&format!("{}*a*{}", "[".repeat(n), "](u)".repeat(n)));
        // The outer ones are taken away, what is in them stays as it was written.
        let left = n - DEEPEST - 1;
        assert_eq!(got.chars().take_while(|c| *c == '[').count(), left);
        assert!(got.contains("[*a*](u)") && got.ends_with(") (u) (u)"));
        // Emphasis in a table's cell and in a list, both with marks that never close.
        for deep in ["[*".repeat(n / 100), "**[_".repeat(n / 100)] {
            assert!(plain(&format!("- {deep}a")).starts_with('\u{2022}'));
        }
    }
}
