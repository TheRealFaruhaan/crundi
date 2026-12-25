//! Notes (4.4): the page model, pure (app/vendor/crundi-notes.js).
//!
//! A page is a title and blocks (src/notes-store.js). Text blocks hold a
//! little inline HTML on the server (strong, em, u, s, code, a, br). The
//! model keeps a block as a short markup *source*; the editor shows only its
//! words, formatted, while it is edited too (view.rs: the box's text
//! decorations, each change diffed back into the runs by edit_runs). The
//! source:
//!
//!   **bold**  *italic*  __underline__  ~~strike~~  `code`  [text](https://…)
//!
//! with `\` before a mark that is meant literally (and before a space right
//! after an opening mark, a backtick inside code, a `)` or space inside an
//! address), so the source says exactly what the runs do. Everything here turns
//! between the three forms: the server's HTML, the source, and runs of text
//! with their styles (the canonical form every edit goes through), and on to
//! the Markdown that Copy and a drag hand out. Moved over from the Slint
//! client (native-client/src/planning/notes_doc.rs) as it was; its StyledText
//! markup (styled, styled_plain) stays for the unit tests, GPUI draws runs.

use serde_json::{json, Value};
use std::rc::Rc;

// ─── Runs: text with its styles ───

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Sty { pub b: bool, pub i: bool, pub u: bool, pub s: bool, pub code: bool, pub href: Option<String> }

#[derive(Clone, Debug, PartialEq)]
pub struct Run { pub text: String, pub st: Sty }

/// Merge neighbours with the same style; drop empty runs.
pub fn norm(runs: Vec<Run>) -> Vec<Run> {
    let mut out: Vec<Run> = vec![];
    for r in runs {
        if r.text.is_empty() { continue; }
        if let Some(l) = out.last_mut() { if l.st == r.st { l.text.push_str(&r.text); continue; } }
        out.push(r);
    }
    out
}

pub fn plain(runs: &[Run]) -> String { runs.iter().map(|r| r.text.as_str()).collect() }

fn ok_href(h: &str) -> bool {
    let l = h.trim().to_ascii_lowercase();
    (l.starts_with("http://") || l.starts_with("https://") || l.starts_with("mailto:")) && !h.contains(['"', '<', '>'])
}

// ─── HTML (the server's) ───

fn decode_entities(s: &str) -> String {
    if !s.contains('&') { return s.to_string(); }
    let mut o = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(p) = rest.find('&') {
        o.push_str(&rest[..p]);
        let tail = &rest[p..];
        let end = tail.find(';').filter(|e| *e <= 10);
        let ent = end.map(|e| &tail[1..e]);
        let ch = match ent {
            Some("amp") => Some('&'), Some("lt") => Some('<'), Some("gt") => Some('>'), Some("quot") => Some('"'),
            Some("apos") => Some('\''), Some("nbsp") => Some(' '),
            Some(e) if e.starts_with("#x") || e.starts_with("#X") => u32::from_str_radix(&e[2..], 16).ok().and_then(char::from_u32),
            Some(e) if e.starts_with('#') => e[1..].parse::<u32>().ok().and_then(char::from_u32),
            _ => None,
        };
        match (ch, end) {
            (Some(c), Some(e)) => { o.push(if c == '\u{a0}' { ' ' } else { c }); rest = &tail[e + 1..]; }
            _ => { o.push('&'); rest = &tail[1..]; }
        }
    }
    o.push_str(rest);
    o.replace('\u{a0}', " ")
}

fn attr_href(attrs: &str) -> Option<String> {
    let l = attrs.to_ascii_lowercase();
    let p = l.find("href")?;
    let after = attrs[p + 4..].trim_start();
    let after = after.strip_prefix('=')?.trim_start();
    let v = if let Some(r) = after.strip_prefix('"') { r.split('"').next()? } else if let Some(r) = after.strip_prefix('\'') { r.split('\'').next()? } else { after.split(|c: char| c.is_whitespace() || c == '>').next()? };
    Some(decode_entities(v))
}

/// The server's inline HTML as runs (unknown tags unwrapped, as sanitize()).
pub fn html_to_runs(html: &str) -> Vec<Run> {
    let mut out = vec![];
    let mut st = Sty::default();
    // A stack of the open tags, to undo each at its close.
    let mut stack: Vec<(String, Sty)> = vec![];
    let mut text = String::new();
    let flush = |text: &mut String, st: &Sty, out: &mut Vec<Run>| { if !text.is_empty() { out.push(Run { text: decode_entities(text), st: st.clone() }); text.clear(); } };
    let mut rest = html;
    let mut skip_until: Option<String> = None;
    while !rest.is_empty() {
        if let Some(lt) = rest.find('<') {
            let (before, tail) = rest.split_at(lt);
            if skip_until.is_none() { text.push_str(before); }
            let Some(gt) = tail.find('>') else { if skip_until.is_none() { text.push_str(tail); } break; };
            let tag = &tail[1..gt];
            rest = &tail[gt + 1..];
            let closing = tag.starts_with('/');
            let body = tag.trim_start_matches('/');
            let name: String = body.chars().take_while(|c| c.is_ascii_alphanumeric()).collect::<String>().to_ascii_lowercase();
            if let Some(s) = &skip_until { if closing && &name == s { skip_until = None; } continue; }
            if name.is_empty() { if skip_until.is_none() { text.push('<'); text.push_str(tag); text.push('>'); } continue; }
            if !closing && matches!(name.as_str(), "script" | "style" | "iframe" | "object" | "embed" | "template") { skip_until = Some(name); continue; }
            match name.as_str() {
                "br" => text.push('\n'),
                "div" | "p" => { if !closing && !(out.is_empty() && text.is_empty()) { text.push('\n'); } }
                "strong" | "b" | "em" | "i" | "u" | "s" | "strike" | "del" | "code" | "a" => {
                    flush(&mut text, &st, &mut out);
                    if closing {
                        if let Some(i) = stack.iter().rposition(|(n, _)| *n == name) { st = stack[i].1.clone(); stack.truncate(i); }
                    } else {
                        stack.push((name.clone(), st.clone()));
                        match name.as_str() {
                            "strong" | "b" => st.b = true,
                            "em" | "i" => st.i = true,
                            "u" => st.u = true,
                            "s" | "strike" | "del" => st.s = true,
                            "code" => st.code = true,
                            _ => { if let Some(h) = attr_href(&tag[name.len()..]).filter(|h| ok_href(h)) { st.href = Some(h.trim().to_string()); } }
                        }
                    }
                }
                _ => {}
            }
        } else {
            if skip_until.is_none() { text.push_str(rest); }
            break;
        }
    }
    flush(&mut text, &st, &mut out);
    norm(out)
}

fn esc_html(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&#39;")
}

// The nesting order, outermost first: link, strike, bold, italic, underline, code.
fn level_key(st: &Sty, lvl: usize) -> Option<String> {
    match lvl {
        0 => st.href.clone(),
        1 => st.s.then(|| "s".into()),
        2 => st.b.then(|| "b".into()),
        3 => st.i.then(|| "i".into()),
        4 => st.u.then(|| "u".into()),
        5 => st.code.then(|| "c".into()),
        _ => None,
    }
}

/// Runs nested by the fixed order: `wrap(level, key, inner)` for a styled
/// group, `leaf(text)` for the text.
fn nest(runs: &[Run], lvl: usize, leaf: &mut dyn FnMut(&str, &Sty) -> String, wrap: &mut dyn FnMut(usize, &str, String) -> String) -> String {
    if lvl > 5 { return runs.iter().map(|r| leaf(&r.text, &r.st)).collect(); }
    let mut o = String::new();
    let mut i = 0;
    while i < runs.len() {
        let k = level_key(&runs[i].st, lvl);
        let mut j = i + 1;
        while j < runs.len() && level_key(&runs[j].st, lvl) == k { j += 1; }
        let inner = nest(&runs[i..j], lvl + 1, leaf, wrap);
        o.push_str(&match k { Some(k) => wrap(lvl, &k, inner), None => inner });
        i = j;
    }
    o
}

pub fn runs_to_html(runs: &[Run]) -> String {
    nest(runs, 0, &mut |t, _| esc_html(t).replace('\n', "<br>"), &mut |lvl, k, inner| match lvl {
        0 => format!("<a href=\"{}\" target=\"_blank\" rel=\"noopener noreferrer\">{inner}</a>", esc_html(k)),
        1 => format!("<s>{inner}</s>"),
        2 => format!("<strong>{inner}</strong>"),
        3 => format!("<em>{inner}</em>"),
        4 => format!("<u>{inner}</u>"),
        _ => format!("<code>{inner}</code>"),
    })
}

// ─── The editing source ───

/// The source of runs, and where each plain character starts in it (byte
/// offsets, one more at the end).
pub fn runs_to_src_map(runs: &[Run]) -> (String, Vec<usize>) {
    let mut map: Vec<usize> = vec![];
    let mut out = String::new();
    // Built run by run (not through nest()) so the map can follow.
    let order = |st: &Sty| -> Vec<(usize, String)> { (0..6).filter_map(|l| level_key(st, l).map(|k| (l, k))).collect() };
    let mut open: Vec<(usize, String)> = vec![];
    let opener = |l: usize| -> &'static str { ["[", "~~", "**", "*", "__", "`"][l] };
    // An address keeps every character: what would end it is escaped, never
    // rewritten ("%20" stays "%20").
    let addr = |k: &str| -> String { k.chars().flat_map(|c| (matches!(c, ')' | '\\') || c.is_whitespace()).then_some('\\').into_iter().chain([c])).collect() };
    let closer = |l: usize, k: &str| -> String { if l == 0 { format!("]({})", addr(k)) } else { opener(l).to_string() } };
    for r in runs {
        let want = order(&r.st);
        // Close what this run doesn't share (from the innermost), open what it adds.
        let keep = open.iter().zip(want.iter()).take_while(|(a, b)| a == b).count();
        while open.len() > keep { let (l, k) = open.pop().unwrap(); out.push_str(&closer(l, &k)); }
        for w in &want[keep..] { out.push_str(opener(w.0)); open.push(w.clone()); }
        // A mark opens only before a word: a space right after it is escaped.
        let hugs = want.len() > keep && matches!(want.last(), Some((1..=4, _)));
        let in_code = r.st.code;
        let chars: Vec<char> = r.text.chars().collect();
        for (ci, c) in chars.iter().enumerate() {
            map.push(out.len());
            if in_code {
                // A backtick would end the code; a backslash is escaped only where it would read as an escape.
                if *c == '`' || (*c == '\\' && matches!(chars.get(ci + 1), None | Some('`' | '\\'))) { out.push('\\'); }
                out.push(*c);
                continue;
            }
            let next = chars.get(ci + 1).copied();
            let prev = if ci > 0 { Some(chars[ci - 1]) } else { None };
            let need = match c {
                '\\' | '*' | '`' | '[' => true,
                c if c.is_whitespace() => hugs && ci == 0,
                ']' => r.st.href.is_some(),
                '~' => next == Some('~') || prev == Some('~') || ci == 0 || ci + 1 == chars.len(),
                '_' => next == Some('_') || prev == Some('_') || ci == 0 || ci + 1 == chars.len(),
                _ => false,
            };
            if need { out.push('\\'); }
            out.push(*c);
        }
    }
    while let Some((l, k)) = open.pop() { out.push_str(&closer(l, &k)); }
    map.push(out.len());
    (out, map)
}

pub fn runs_to_src(runs: &[Run]) -> String { runs_to_src_map(runs).0 }

struct P<'a> { c: &'a [(usize, char)], len: usize }

impl P<'_> {
    fn at(&self, i: usize, s: &str) -> bool {
        let mut k = i;
        for ch in s.chars() { if k >= self.c.len() || self.c[k].1 != ch { return false; } k += 1; }
        true
    }
    fn off(&self, i: usize) -> usize { self.c.get(i).map(|x| x.0).unwrap_or(self.len) }
}

/// Parse source into runs; `map[k]` is the source byte offset of plain char k
/// (and one more at the end).
pub fn src_to_runs_map(src: &str) -> (Vec<Run>, Vec<usize>) {
    let chars: Vec<(usize, char)> = src.char_indices().collect();
    let p = P { c: &chars, len: src.len() };
    let mut runs = vec![];
    let mut map = vec![];
    let mut i = 0;
    parse(&p, &mut i, None, &Sty::default(), &mut runs, &mut map);
    map.push(src.len());
    (norm_keep_map(runs), map)
}

pub fn src_to_runs(src: &str) -> Vec<Run> { src_to_runs_map(src).0 }

// norm() but the map stays per plain char (merging never changes the text).
fn norm_keep_map(runs: Vec<Run>) -> Vec<Run> { norm(runs) }

fn push_char(runs: &mut Vec<Run>, map: &mut Vec<usize>, st: &Sty, c: char, off: usize) {
    map.push(off);
    if let Some(l) = runs.last_mut() { if &l.st == st { l.text.push(c); return; } }
    runs.push(Run { text: c.to_string(), st: st.clone() });
}

/// Parse until `close` (returns true when it was found and consumed).
fn parse(p: &P, i: &mut usize, close: Option<&str>, st: &Sty, runs: &mut Vec<Run>, map: &mut Vec<usize>) -> bool {
    while *i < p.c.len() {
        let c = p.c[*i].1;
        if let Some(cl) = close {
            // `*` closes italics, but not where a `**` opens bold inside it
            // (of three, the first closes: bold right after italics).
            if p.at(*i, cl) && !(cl == "*" && p.at(*i, "**") && !p.at(*i, "***") && try_span(p, *i, "**", st, |s| s.b = true).is_some()) { *i += cl.chars().count(); return true; }
        }
        if c == '\\' && *i + 1 < p.c.len() && (p.c[*i + 1].1.is_ascii_punctuation() || p.c[*i + 1].1.is_whitespace()) {
            push_char(runs, map, st, p.c[*i + 1].1, p.off(*i));
            *i += 2;
            continue;
        }
        if c == '`' && !st.code {
            if let Some(end) = code_end(p, *i).filter(|end| *end > *i + 1) {
                let mut s2 = st.clone(); s2.code = true;
                let mut k = *i + 1;
                while k < end {
                    let e = code_esc(p, k) as usize;
                    push_char(runs, map, &s2, p.c[k + e].1, p.off(k));
                    k += 1 + e;
                }
                *i = end + 1;
                continue;
            }
        }
        let tries: [(&str, fn(&mut Sty)); 4] = [("**", |s| s.b = true), ("__", |s| s.u = true), ("~~", |s| s.s = true), ("*", |s| s.i = true)];
        let mut done = false;
        for (mk, f) in tries {
            if !p.at(*i, mk) { continue; }
            // Not again inside itself; `*` not as the start of `**`.
            let mut probe = st.clone(); f(&mut probe);
            if probe == *st { continue; }
            if let Some((sub, sub_map, ni)) = try_span(p, *i, mk, st, f) {
                runs.extend(sub);
                map.extend(sub_map);
                *i = ni;
                done = true;
                break;
            }
        }
        if done { continue; }
        if c == '[' && st.href.is_none() {
            if let Some((sub, sub_map, ni)) = try_link(p, *i, st) {
                runs.extend(sub);
                map.extend(sub_map);
                *i = ni;
                continue;
            }
        }
        push_char(runs, map, st, c, p.off(*i));
        *i += 1;
    }
    false
}

/// In code, a backslash escapes only a backtick or another backslash.
fn code_esc(p: &P, k: usize) -> bool { p.c[k].1 == '\\' && matches!(p.c.get(k + 1), Some((_, '`' | '\\'))) }

/// Where the code opened at `at` ends (its closing backtick).
fn code_end(p: &P, at: usize) -> Option<usize> {
    let mut k = at + 1;
    while k < p.c.len() {
        if code_esc(p, k) { k += 2; continue; }
        if p.c[k].1 == '`' { return Some(k); }
        k += 1;
    }
    None
}

type Span = (Vec<Run>, Vec<usize>, usize);

fn try_span(p: &P, at: usize, mk: &str, st: &Sty, f: fn(&mut Sty)) -> Option<Span> {
    let n = mk.chars().count();
    // An opener must be followed by text (not a space, not the end).
    if at + n >= p.c.len() || p.c[at + n].1.is_whitespace() { return None; }
    let mut s2 = st.clone(); f(&mut s2);
    let mut i = at + n;
    let mut runs = vec![];
    let mut map = vec![];
    if parse(p, &mut i, Some(mk), &s2, &mut runs, &mut map) && !map.is_empty() { Some((runs, map, i)) } else { None }
}

fn try_link(p: &P, at: usize, st: &Sty) -> Option<Span> {
    // [text](href): the text ends at the first unescaped "](".
    let mut k = at + 1;
    let mut depth = 0;
    while k < p.c.len() {
        let c = p.c[k].1;
        if c == '\\' { k += 2; continue; }
        // Brackets inside code are the code's.
        if c == '`' { if let Some(end) = code_end(p, k).filter(|end| *end > k + 1) { k = end + 1; continue; } }
        if c == '[' { depth += 1; }
        if c == ']' { if depth == 0 { break; } depth -= 1; }
        k += 1;
    }
    if k >= p.c.len() || !p.at(k, "](") { return None; }
    let h0 = k + 2;
    let mut h1 = h0;
    let mut href = String::new();
    loop {
        match p.c.get(h1)?.1 {
            ')' => break,
            '\\' => { h1 += 1; href.push(p.c.get(h1)?.1); }
            c if c.is_whitespace() => return None,
            c => href.push(c),
        }
        h1 += 1;
    }
    if k == at + 1 { return None; }
    let mut s2 = st.clone();
    s2.href = Some(if ok_href(&href) { href } else { String::new() });
    let sub = P { c: &p.c[..k], len: p.off(k) };
    let mut i = at + 1;
    let mut runs = vec![];
    let mut map = vec![];
    parse(&sub, &mut i, None, &s2, &mut runs, &mut map);
    // A link to nowhere (not http/mailto) keeps its text only.
    for r in runs.iter_mut() { if r.st.href.as_deref() == Some("") { r.st.href = None; } }
    Some((runs, map, h1 + 1))
}

// ─── Conversions in one step ───

pub fn html_to_src(html: &str) -> String { runs_to_src(&html_to_runs(html)) }
pub fn src_to_html(src: &str) -> String { runs_to_html(&src_to_runs(src)) }
pub fn src_plain(src: &str) -> String { plain(&src_to_runs(src)) }

/// A source byte offset as a plain-character offset.
pub fn src_to_plain_at(src: &str, byte: usize) -> usize {
    let (_, map) = src_to_runs_map(src);
    map.iter().position(|o| *o >= byte).unwrap_or(map.len().saturating_sub(1))
}

/// A plain-character offset as a byte offset of `src` (as runs_to_src writes it).
pub fn plain_to_src_at(map: &[usize], k: usize) -> usize { map.get(k).copied().unwrap_or_else(|| map.last().copied().unwrap_or(0)) }

// ─── StyledText markup (the block drawn when not being edited) ───

fn esc_styled(s: &str, line_start: bool) -> String {
    let mut o = String::new();
    let mut lead = line_start;
    let mut prev_space = false;
    for ch in s.chars() {
        match ch {
            ' ' if lead || prev_space => { o.push('\u{a0}'); prev_space = true; continue; }
            ' ' => { o.push(' '); prev_space = true; continue; }
            '\t' => { o.push_str("\u{a0}\u{a0}"); }
            c if c.is_ascii_punctuation() => { o.push('\\'); o.push(c); }
            c if c.is_control() => {}
            c => o.push(c),
        }
        lead = false;
        prev_space = false;
    }
    o
}

/// One line of runs (no newlines) as markup.
fn line_markup(runs: &[Run], done: bool) -> String {
    let mut first = true;
    let body = nest(runs, 0, &mut |t, st| {
        if st.code { let t = t.replace('`', "'"); let r = if t.starts_with(' ') || t.ends_with(' ') { format!("` {t} `") } else { format!("`{t}`") }; first = false; return r; }
        let e = esc_styled(t, first);
        first = false;
        e
    }, &mut |lvl, k, inner| {
        // A mark must hug its text: spaces go outside it.
        let lead: String = inner.chars().take_while(|c| *c == ' ' || *c == '\u{a0}').collect();
        if lead.len() == inner.len() { return inner; }
        let tail: String = inner[lead.len()..].chars().rev().take_while(|c| *c == ' ' || *c == '\u{a0}').collect::<String>().chars().rev().collect();
        let core = &inner[lead.len()..inner.len() - tail.len()];
        if core.is_empty() { return inner; }
        let w = match lvl {
            0 => format!("[{core}]({})", k.replace(')', "%29").replace(' ', "%20")),
            1 => format!("~~{core}~~"),
            2 => format!("**{core}**"),
            3 => format!("*{core}*"),
            4 => format!("<u>{core}</u>"),
            _ => core.to_string(),
        };
        format!("{lead}\u{200b}{w}\u{200b}{tail}")
    });
    let body = if done && !body.is_empty() { format!("~~{body}~~") } else { body };
    if body.is_empty() { "\u{a0}".into() } else { body }
}

/// Split runs into lines at their newlines.
pub fn lines(runs: &[Run]) -> Vec<Vec<Run>> {
    let mut out: Vec<Vec<Run>> = vec![vec![]];
    for r in runs {
        let mut parts = r.text.split('\n');
        if let Some(f) = parts.next() { if !f.is_empty() { out.last_mut().unwrap().push(Run { text: f.into(), st: r.st.clone() }); } }
        for p in parts {
            out.push(vec![]);
            if !p.is_empty() { out.last_mut().unwrap().push(Run { text: p.into(), st: r.st.clone() }); }
        }
    }
    out
}

/// A block's text as StyledText markup (`done`: a ticked to-do, struck
/// through; `bold`: a heading, as StyledText has no weight of its own).
pub fn styled(src: &str, done: bool, bold: bool) -> String {
    let mut runs = src_to_runs(src);
    if bold { for r in runs.iter_mut() { if !r.st.code { r.st.b = true; } } }
    lines(&runs).iter().map(|l| line_markup(l, done)).collect::<Vec<_>>().join("\n")
}

/// The same with no styles at all (when Slint refuses the markup).
pub fn styled_plain(src: &str) -> String {
    src_plain(src).split('\n').map(|l| { let e = esc_styled(l, true); if e.is_empty() { "\u{a0}".to_string() } else { e } }).collect::<Vec<_>>().join("\n")
}

// ─── Markdown (Copy, and a block dragged onto a chat) ───

/// The web's inlineMd: **b**, *i*, ~~s~~, `code`, [text](href); underline plain.
pub fn runs_md(runs: &[Run]) -> String {
    nest(runs, 0, &mut |t, st| if st.code { format!("`{t}`") } else { t.to_string() }, &mut |lvl, k, inner| {
        if lvl == 5 { return inner; }
        if inner.trim().is_empty() && lvl != 0 { return inner; }
        match lvl { 0 => format!("[{inner}]({k})"), 1 => format!("~~{inner}~~"), 2 => format!("**{inner}**"), 3 => format!("*{inner}*"), _ => inner }
    })
}

pub fn src_md(src: &str) -> String { runs_md(&src_to_runs(src)) }

// ─── Blocks ───

pub const TYPES: &[(&str, &str, &str, &str)] = &[
    ("p", "T", "Text", ""),
    ("h1", "H1", "Heading 1", "#"),
    ("h2", "H2", "Heading 2", "##"),
    ("h3", "H3", "Heading 3", "###"),
    ("todo", "\u{2610}", "To-do", "[]"),
    ("bullet", "\u{2022}", "Bulleted list", "-"),
    ("number", "1.", "Numbered list", "1."),
    ("quote", "\u{201c}", "Quote", ">"),
    ("code", "</>", "Code", "```"),
    ("table", "\u{25a6}", "Table", ""),
    ("divider", "\u{2014}", "Divider", "---"),
];

pub fn placeholder(t: &str) -> &'static str {
    match t { "p" => "Type '/' for blocks", "h1" => "Heading 1", "h2" => "Heading 2", "h3" => "Heading 3", "todo" => "To-do", "bullet" | "number" => "List", "quote" => "Quote", _ => "" }
}
pub fn texty(t: &str) -> bool { matches!(t, "p" | "h1" | "h2" | "h3" | "todo" | "bullet" | "number" | "quote") }
pub fn listy(t: &str) -> bool { matches!(t, "todo" | "bullet" | "number") }
/// What nests (Tab / Shift+Tab; the owner's 20 Nov decision): paragraphs
/// and list items. A nested block's children are the blocks right after it
/// that sit deeper; they move, copy, delete and fold with it.
pub fn nesty(t: &str) -> bool { t == "p" || listy(t) }

/// The block as the server sent it, and as it was read: what was not touched
/// goes back as it came (H14), not written again from the source. It is no
/// part of what a block says, so two blocks are equal without it.
#[derive(Clone, Default)]
pub struct Came(Option<Rc<(Value, Block)>>);
impl PartialEq for Came { fn eq(&self, _: &Came) -> bool { true } }
impl std::hash::Hash for Came { fn hash<H: std::hash::Hasher>(&self, _: &mut H) {} }
impl std::fmt::Debug for Came { fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { f.write_str(if self.0.is_some() { "came" } else { "new" }) } }

#[derive(Clone, Debug, PartialEq, Default, Hash)]
pub struct Block {
    pub id: String,
    pub kind: String,
    /// Texty: the source; code: the code.
    pub text: String,
    pub checked: bool,
    pub lang: String,
    pub wrap: bool,
    /// A table's cells, as sources.
    pub rows: Vec<Vec<String>>,
    pub header: bool,
    /// A paragraph's or list item's nesting (0 at the left; Tab /
    /// Shift+Tab, the owner's decision): stored as "level" only when above 0.
    pub level: u8,
    /// Its children hidden (the fold beside it): stored as "folded" only
    /// when set.
    pub folded: bool,
    pub came: Came,
}

/// The deepest a list item nests.
pub const LEVEL_MAX: u8 = 5;

pub fn gen_id() -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static N: AtomicU64 = AtomicU64::new(0);
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(0);
    let n = N.fetch_add(1, Ordering::Relaxed);
    let mut x = t ^ n.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ (std::process::id() as u64).rotate_left(32);
    // splitmix64
    x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    let mut z = x;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    format!("{:016x}", z ^ (z >> 31))
}

impl Block {
    pub fn new(kind: &str, text: &str) -> Block { Block { id: gen_id(), kind: kind.into(), text: text.into(), ..Default::default() } }

    /// From the server's JSON.
    pub fn from_json(v: &Value) -> Block {
        let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
        let mut kind = s("type");
        if !TYPES.iter().any(|t| t.0 == kind) { kind = "p".into(); }
        let id = { let i = s("id"); if i.is_empty() { gen_id() } else { i } };
        let mut b = Block { id, kind: kind.clone(), ..Default::default() };
        match kind.as_str() {
            "divider" => {}
            "code" => { b.text = s("text"); b.lang = s("lang"); b.wrap = v.get("wrap").and_then(|x| x.as_bool()).unwrap_or(false); }
            "table" => {
                b.rows = v.get("rows").and_then(|r| r.as_array()).map(|rs| rs.iter().map(|r| r.as_array().map(|cs| cs.iter().map(|c| html_to_src(c.as_str().unwrap_or(""))).collect()).unwrap_or_default()).collect()).unwrap_or_default();
                if b.rows.is_empty() { b.rows = vec![vec![String::new(); 2]; 2]; }
                b.header = v.get("header").and_then(|x| x.as_bool()).unwrap_or(false);
            }
            _ => {
                b.text = html_to_src(&s("text"));
                b.checked = kind == "todo" && v.get("checked").and_then(|x| x.as_bool()).unwrap_or(false);
                if nesty(&kind) {
                    b.level = v.get("level").and_then(|x| x.as_u64()).unwrap_or(0).min(LEVEL_MAX as u64) as u8;
                    b.folded = v.get("folded").and_then(|x| x.as_bool()).unwrap_or(false);
                }
            }
        }
        if v.is_object() {
            let mut sent = v.clone();
            // One the server gave no id keeps the one made here.
            sent["id"] = json!(b.id);
            b.came = Came(Some(Rc::new((sent, b.clone()))));
        }
        b
    }

    /// The words as HTML: as they came while they are the same words.
    fn html(&self) -> String {
        if let Some((v, was)) = self.came.0.as_deref() {
            if texty(&was.kind) && was.text == self.text { if let Some(h) = v["text"].as_str() { return h.to_string(); } }
        }
        src_to_html(&self.text)
    }

    /// A cell as HTML: as it came while it says the same, also when a row or
    /// a column went in before it.
    fn cell_html(&self, r: usize, c: usize) -> String {
        let src = &self.rows[r][c];
        if let Some((v, was)) = self.came.0.as_deref() {
            let same = |r: usize, c: usize| (was.rows.get(r)?.get(c)? == src).then(|| v["rows"][r][c].as_str()).flatten();
            let h = same(r, c).or_else(|| was.rows.iter().enumerate().find_map(|(r, row)| (0..row.len()).find_map(|c| same(r, c))));
            if let Some(h) = h { return h.to_string(); }
        }
        src_to_html(src)
    }

    /// For the server (readBlock()): a block nobody touched as it came, and
    /// of a touched one the words that are still the same.
    pub fn to_json(&self) -> Value {
        if let Some((v, was)) = self.came.0.as_deref() { if was == self { return v.clone(); } }
        match self.kind.as_str() {
            "divider" => json!({ "id": self.id, "type": "divider" }),
            "code" => { let mut o = json!({ "id": self.id, "type": "code", "text": self.text, "lang": if self.lang == "plain" { "" } else { self.lang.as_str() } }); if self.wrap { o["wrap"] = json!(true); } o }
            "table" => json!({ "id": self.id, "type": "table", "rows": (0..self.rows.len()).map(|r| (0..self.rows[r].len()).map(|c| self.cell_html(r, c)).collect::<Vec<_>>()).collect::<Vec<_>>(), "header": self.header }),
            "todo" => self.leveled(json!({ "id": self.id, "type": "todo", "text": self.html(), "checked": self.checked })),
            k => self.leveled(json!({ "id": self.id, "type": k, "text": self.html() })),
        }
    }

    fn leveled(&self, mut o: Value) -> Value {
        if self.level > 0 && nesty(&self.kind) { o["level"] = json!(self.level); }
        if self.folded && nesty(&self.kind) { o["folded"] = json!(true); }
        o
    }

    /// Turn into another type, keeping the text where both have text (convert()).
    pub fn converted(&self, kind: &str) -> Block {
        let mut nb = Block { id: self.id.clone(), kind: kind.into(), came: self.came.clone(), ..Default::default() };
        match kind {
            "code" => { nb.text = if self.kind == "code" { self.text.clone() } else { src_plain(&self.text) }; nb.lang = self.lang.clone(); nb.wrap = self.wrap; }
            "table" => nb.rows = vec![vec![String::new(); 3]; 3],
            "divider" => {}
            _ => nb.text = if self.kind == "code" { runs_to_src(&[Run { text: self.text.clone(), st: Sty::default() }]) } else if self.kind == "table" || self.kind == "divider" { String::new() } else { self.text.clone() },
        }
        // A paragraph or list item turned into another keeps its nesting.
        if nesty(kind) && nesty(&self.kind) { nb.level = self.level; nb.folded = self.folded; }
        nb
    }
}

// ─── Nesting: a block and its children ───

/// A block's depth (0 for what does not nest).
pub fn lvl(b: &Block) -> u8 { if nesty(&b.kind) { b.level.min(LEVEL_MAX) } else { 0 } }

/// The end (exclusive) of block i's children: the blocks after it that sit deeper.
pub fn sub_end(bs: &[Block], i: usize) -> usize {
    let l = lvl(&bs[i]);
    let mut j = i + 1;
    while j < bs.len() && lvl(&bs[j]) > l { j += 1; }
    j
}

/// Block i has children.
pub fn has_kids(bs: &[Block], i: usize) -> bool { i < bs.len() && sub_end(bs, i) > i + 1 }

/// Which blocks are hidden, being under a folded block.
pub fn hidden(bs: &[Block]) -> Vec<bool> {
    let mut out = vec![false; bs.len()];
    for i in 0..bs.len() {
        if bs[i].folded && nesty(&bs[i].kind) { for h in out.iter_mut().take(sub_end(bs, i)).skip(i + 1) { *h = true; } }
    }
    out
}

/// Blocks lo..=hi with every child of theirs: the last index.
pub fn with_kids(bs: &[Block], lo: usize, hi: usize) -> usize {
    if bs.is_empty() { return hi; }
    (lo..=hi.min(bs.len() - 1)).map(|i| sub_end(bs, i) - 1).max().unwrap_or(hi).max(hi)
}

/// The nearest block before i that shows.
pub fn shown_before(bs: &[Block], i: usize) -> Option<usize> {
    let hid = hidden(bs);
    (0..i.min(bs.len())).rev().find(|&j| !hid[j])
}

/// The nearest block after i that shows.
pub fn shown_after(bs: &[Block], i: usize) -> Option<usize> {
    let hid = hidden(bs);
    (i + 1..bs.len()).find(|&j| !hid[j])
}

/// Tab / Shift+Tab on block i: it and its children one level in (at most
/// one below the block shown above it, when that nests; a folded one
/// opens to take it) or one level out. Whether anything changed.
pub fn nest_at(bs: &mut [Block], i: usize, out: bool) -> bool {
    if i >= bs.len() || !nesty(&bs[i].kind) { return false; }
    let end = sub_end(bs, i);
    let l = lvl(&bs[i]);
    if out {
        if l == 0 { return false; }
        for b in bs[i..end].iter_mut() { if nesty(&b.kind) { b.level = b.level.saturating_sub(1); } }
        return true;
    }
    let p = shown_before(bs, i);
    let most = match p { Some(j) if nesty(&bs[j].kind) => (lvl(&bs[j]) + 1).min(LEVEL_MAX), _ => 0 };
    if l >= most { return false; }
    for b in bs[i..end].iter_mut() { if nesty(&b.kind) { b.level = (b.level + 1).min(LEVEL_MAX); } }
    if let Some(j) = p { bs[j].folded = false; }
    true
}

/// The run starting at s (len blocks) just put there: its first block no
/// deeper than the block shown above allows (one below it; level with a
/// folded one, so it lands after the fold, not in it), the rest with it.
pub fn settle(bs: &mut [Block], s: usize, len: usize) {
    if s >= bs.len() || len == 0 { return; }
    let limit = match shown_before(bs, s) {
        Some(j) if nesty(&bs[j].kind) => if j + 1 < s { lvl(&bs[j]) } else { bs[j].folded = false; (lvl(&bs[j]) + 1).min(LEVEL_MAX) },
        _ => 0,
    };
    let head = lvl(&bs[s]);
    if head <= limit { return; }
    let (d, end) = (head - limit, (s + len).min(bs.len()));
    for b in bs[s..end].iter_mut() { if nesty(&b.kind) { b.level = b.level.saturating_sub(d); } }
}

/// Blocks lo..=hi with their children one place up or down (Alt+Up /
/// Alt+Down, the menu's Move up / Move down): up, past the block before
/// with its children when it is level with them (otherwise just past it);
/// down, past the next block with its children when it is level with them
/// or folded (otherwise in under it, first). The run's new start.
pub fn move_unit(bs: &mut Vec<Block>, lo: usize, hi: usize, up: bool) -> Option<usize> {
    if hi >= bs.len() || lo > hi { return None; }
    let end = with_kids(bs, lo, hi) + 1;
    let l = lvl(&bs[lo]);
    let len = end - lo;
    let to = if up {
        if lo == 0 { return None; }
        match (0..lo).rev().find(|&j| lvl(&bs[j]) <= l) { Some(j) if lvl(&bs[j]) == l => j, _ => lo - 1 }
    } else {
        if end >= bs.len() { return None; }
        let k = end;
        let past = if lvl(&bs[k]) == l || (bs[k].folded && has_kids(bs, k)) { sub_end(bs, k) } else { k + 1 };
        past - len
    };
    let run: Vec<Block> = bs.drain(lo..end).collect();
    for (n, b) in run.into_iter().enumerate() { bs.insert(to + n, b); }
    settle(bs, to, len);
    Some(to)
}

/// Where a new block below block i goes (Enter, the "+"): its index and
/// depth. Under a block with its children shown, it is the first child;
/// under a folded one, after its children; otherwise right after it,
/// level with it.
pub fn below(bs: &[Block], i: usize) -> (usize, u8) {
    if i >= bs.len() { return (bs.len(), 0); }
    let l = lvl(&bs[i]);
    if has_kids(bs, i) {
        if bs[i].folded { (sub_end(bs, i), l) } else { (i + 1, (l + 1).min(LEVEL_MAX)) }
    } else { (i + 1, l) }
}

pub fn blocks_from(v: &Value) -> Vec<Block> {
    let mut b: Vec<Block> = v.as_array().map(|a| a.iter().map(Block::from_json).collect()).unwrap_or_default();
    if b.is_empty() { b.push(Block::new("p", "")); }
    b
}

/// The list's numbers ("1.", "2." …) for numbered items, "" for the rest.
/// Each nesting level counts on its own: a deeper item starts at 1, and a
/// shallower one ends the deeper counts under it.
pub fn numbers(blocks: &[Block]) -> Vec<String> {
    let mut n = [0usize; LEVEL_MAX as usize + 1];
    blocks.iter().map(|b| {
        let l = lvl(b) as usize;
        // Anything else ends the counts at its depth and deeper (a nested
        // paragraph under "1." lets the list go on at "2.").
        if !listy(&b.kind) { for d in n.iter_mut().skip(l) { *d = 0; } return String::new(); }
        for d in n.iter_mut().skip(l + 1) { *d = 0; }
        if b.kind == "number" { n[l] += 1; format!("{}.", n[l]) } else { n[l] = 0; String::new() }
    }).collect()
}

/// Blocks as Markdown (toMarkdown()), consecutive numbered items numbered.
pub fn to_markdown(blocks: &[Block]) -> String {
    let mut out: Vec<String> = vec![];
    let nums = numbers(blocks);
    for (bi, b) in blocks.iter().enumerate() {
        let t = if matches!(b.kind.as_str(), "code" | "table" | "divider") { String::new() } else { src_md(&b.text) };
        let rest = |s: &str, pad: &str| s.replace('\n', &format!("\n{pad}"));
        out.push(match b.kind.as_str() {
            "h1" => format!("# {t}"),
            "h2" => format!("## {t}"),
            "h3" => format!("### {t}"),
            "todo" | "bullet" | "number" => {
                // Nested items indent by their parent's marker width.
                let ind = "  ".repeat(b.level as usize);
                let (m, pad) = match b.kind.as_str() {
                    "todo" => (format!("- [{}] ", if b.checked { "x" } else { " " }), "  ".to_string()),
                    "bullet" => ("- ".to_string(), "  ".to_string()),
                    _ => (format!("{} ", nums[bi]), " ".repeat(nums[bi].len() + 1)),
                };
                format!("{ind}{m}{}", rest(&t, &format!("{ind}{pad}")))
            }
            "quote" => format!("> {}", t.replace('\n', "\n> ")),
            "divider" => "---".into(),
            "code" => format!("```{}\n{}\n```", if b.lang == "plain" { "" } else { &b.lang }, b.text),
            "table" => {
                let rows: Vec<Vec<String>> = b.rows.iter().map(|r| r.iter().map(|c| src_md(c).replace('\n', " ").replace('|', "\\|")).collect()).collect();
                if rows.is_empty() { continue; }
                let line = |r: &Vec<String>| format!("| {} |", r.join(" | "));
                let mut l = vec![line(&rows[0]), line(&rows[0].iter().map(|_| "---".to_string()).collect())];
                l.extend(rows[1..].iter().map(line));
                l.join("\n")
            }
            // A nested paragraph indents two spaces a level, as a list item.
            "p" if b.level > 0 => { let ind = "  ".repeat(lvl(b) as usize); format!("{ind}{}", rest(&t, &ind)) }
            _ => t,
        });
    }
    let mut res = String::new();
    for (i, o) in out.iter().enumerate() {
        if i > 0 {
            let tight = listy(&blocks[i].kind) && listy(&blocks[i - 1].kind);
            res.push_str(if tight { "\n" } else { "\n\n" });
        }
        res.push_str(o);
    }
    res
}

// ─── Typing rules ───

#[derive(Debug, PartialEq)]
pub enum Shortcut { To(&'static str, bool), Divider, Code(String) }

/// Markdown-style shortcuts typed at the start of a block (shortcuts()).
pub fn shortcut(kind: &str, src: &str) -> Option<Shortcut> {
    let t = src.replace('\u{a0}', " ");
    let rules: &[(&str, &'static str, bool)] = &[("# ", "h1", false), ("## ", "h2", false), ("### ", "h3", false), ("- ", "bullet", false), ("* ", "bullet", false), ("\\* ", "bullet", false),
        ("1. ", "number", false), ("1) ", "number", false), ("[] ", "todo", false), ("[ ] ", "todo", false), ("\\[] ", "todo", false), ("\\[ ] ", "todo", false),
        ("[x] ", "todo", true), ("[X] ", "todo", true), ("\\[x] ", "todo", true), ("\\[X] ", "todo", true), ("> ", "quote", false)];
    for (pat, k, ch) in rules { if t == *pat { return Some(Shortcut::To(k, *ch)); } }
    if kind == "p" && t == "---" { return Some(Shortcut::Divider); }
    if kind == "p" {
        let u = t.replace("\\`", "`");
        if let Some(rest) = u.strip_prefix("```") {
            if let Some(lang) = rest.strip_suffix(' ') {
                if lang.chars().all(|c| c.is_ascii_alphanumeric() || "+#._-".contains(c)) { return Some(Shortcut::Code(norm_lang(lang))); }
            }
        }
    }
    None
}

/// The query of an open slash menu, or None when it should close (follow()).
pub fn slash_query(plain: &str, slash_at: usize, caret: usize) -> Option<String> {
    let ch: Vec<char> = plain.chars().collect();
    if ch.get(slash_at) != Some(&'/') || caret <= slash_at || caret > ch.len() { return None; }
    let q: String = ch[slash_at + 1..caret].iter().collect();
    if q.chars().any(char::is_whitespace) || q.chars().count() > 20 { return None; }
    Some(q)
}

/// Whether a "/" just typed (at plain offset caret-1) opens the menu.
pub fn slash_opens(plain: &str, caret: usize) -> bool {
    let ch: Vec<char> = plain.chars().collect();
    caret >= 1 && ch.get(caret - 1) == Some(&'/') && (caret == 1 || ch.get(caret - 2).is_some_and(|c| c.is_whitespace()))
}

/// The block types a slash query shows (TYPES filtered by name or id).
pub fn slash_items(q: &str) -> Vec<&'static (&'static str, &'static str, &'static str, &'static str)> {
    let q = q.to_lowercase();
    TYPES.iter().filter(|t| q.is_empty() || t.2.to_lowercase().contains(&q) || t.0.starts_with(&q)).collect()
}

// ─── Writing code ───

/// One change to a block's code: `text` in the place of `range`, and what is
/// selected then (byte offsets).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CodeEdit { pub range: std::ops::Range<usize>, pub text: String, pub sel: (usize, usize) }

impl CodeEdit {
    pub fn apply(&self, code: &str) -> String { format!("{}{}{}", &code[..self.range.start], self.text, &code[self.range.end..]) }
}

const CODE_INDENT: &str = "  ";

/// Tab and Shift+Tab: the lines the selection touches, one step in or out.
/// None: nothing moves.
pub fn code_shift(code: &str, lo: usize, hi: usize, out: bool) -> Option<CodeEdit> {
    let (lo, hi) = (lo.min(code.len()), hi.min(code.len()));
    let from = code[..lo].rfind('\n').map_or(0, |i| i + 1);
    // (A line with only its start in the selection is not in it.)
    let last = if hi > lo && code[..hi].ends_with('\n') { hi - 1 } else { hi };
    let to = code[last..].find('\n').map_or(code.len(), |i| last + i);
    let (mut text, mut a, mut b) = (String::new(), lo, hi);
    let mut at = from;
    for (k, line) in code[from..to].split('\n').enumerate() {
        if k > 0 { text.push('\n'); }
        if out {
            let less = if line.starts_with('\t') { 1 } else { line.bytes().take(CODE_INDENT.len()).take_while(|c| *c == b' ').count() };
            text.push_str(&line[less..]);
            a -= less.min(lo.saturating_sub(at));
            b -= less.min(hi.saturating_sub(at));
        } else {
            text.push_str(CODE_INDENT);
            text.push_str(line);
            if lo >= at { a += CODE_INDENT.len(); }
            if hi >= at { b += CODE_INDENT.len(); }
        }
        at += line.len() + 1;
    }
    (text != code[from..to]).then_some(CodeEdit { range: from..to, text, sel: (a, b) })
}

fn closer(c: char) -> Option<char> { Some(match c { '(' => ')', '[' => ']', '{' => '}', '\'' | '"' | '`' => c, _ => return None }) }

/// A bracket or quote typed into code: it comes with its other half, goes round
/// what is selected, or steps over the other half that already stands there.
/// None: it is typed as any letter.
pub fn code_typed(code: &str, lo: usize, hi: usize, c: char) -> Option<CodeEdit> {
    let (lo, hi) = (lo.min(code.len()), hi.min(code.len()));
    let (before, after) = (code[..lo].chars().next_back(), code[hi..].chars().next());
    let n = c.len_utf8();
    let over = || Some(CodeEdit { range: lo..lo, text: String::new(), sel: (lo + n, lo + n) });
    if let Some(close) = closer(c) {
        if lo < hi { return Some(CodeEdit { range: lo..hi, text: format!("{c}{}{close}", &code[lo..hi]), sel: (lo + n, hi + n) }); }
        let room = after.is_none_or(|a| a.is_whitespace() || ")]}:;>,".contains(a));
        if close == c {
            // Inside a word's own quote (it's) it stands alone; at the end of a string it is stepped over.
            let line = &code[code[..lo].rfind('\n').map_or(0, |i| i + 1)..lo];
            if after == Some(c) { return if line.matches(c).count() % 2 == 1 { over() } else { None }; }
            if !room || before.is_some_and(|b| b.is_alphanumeric() || b == '_' || b == c) || line.matches(c).count() % 2 == 1 { return None; }
        }
        return room.then(|| CodeEdit { range: lo..lo, text: format!("{c}{close}"), sel: (lo + n, lo + n) });
    }
    let open = match c { ')' => '(', ']' => '[', '}' => '{', _ => return None };
    // Another one would close nothing.
    (lo == hi && after == Some(c) && code.matches(open).count() <= code.matches(c).count()).then(over).flatten()
}

/// Backspace between two halves with nothing in them takes both.
pub fn code_unpair(code: &str, at: usize) -> Option<CodeEdit> {
    let (b, a) = (code.get(..at)?.chars().next_back()?, code[at..].chars().next()?);
    (closer(b) == Some(a)).then(|| CodeEdit { range: at - b.len_utf8()..at + a.len_utf8(), text: String::new(), sel: (at - b.len_utf8(), at - b.len_utf8()) })
}

// ─── Code languages (the web's CM.langs) ───

pub const LANGS: &[(&str, &str)] = &[
    ("plain", "Plain text"), ("bash", "Shell"), ("javascript", "JavaScript"), ("typescript", "TypeScript"), ("jsx", "JSX"), ("tsx", "TSX"), ("json", "JSON"), ("html", "HTML"), ("css", "CSS"), ("markdown", "Markdown"), ("python", "Python"), ("go", "Go"), ("rust", "Rust"), ("java", "Java"), ("kotlin", "Kotlin"), ("csharp", "C#"), ("scala", "Scala"), ("c", "C"), ("cpp", "C++"), ("swift", "Swift"), ("ruby", "Ruby"), ("php", "PHP"), ("lua", "Lua"), ("sql", "SQL"), ("yaml", "YAML"), ("toml", "TOML"), ("ini", "INI / .env"), ("xml", "XML"), ("dockerfile", "Dockerfile"), ("powershell", "PowerShell"), ("diff", "Diff"), ("vue", "Vue"),
];

/// Every other name a language goes by (CM.langs' aliases).
const ALIASES: &[(&str, &str)] = &[
    ("text", "plain"), ("txt", "plain"), ("plaintext", "plain"), ("sh", "bash"), ("shell", "bash"), ("zsh", "bash"), ("console", "bash"), ("js", "javascript"), ("mjs", "javascript"), ("cjs", "javascript"), ("node", "javascript"), ("ts", "typescript"), ("mts", "typescript"), ("cts", "typescript"), ("jsonl", "json"), ("json5", "json"), ("htm", "html"), ("svelte", "html"), ("scss", "css"), ("less", "css"), ("md", "markdown"), ("mdx", "markdown"), ("py", "python"), ("pyw", "python"), ("python3", "python"), ("golang", "go"), ("rs", "rust"), ("kt", "kotlin"), ("kts", "kotlin"), ("cs", "csharp"), ("c#", "csharp"), ("h", "c"), ("cxx", "cpp"), ("cc", "cpp"), ("hpp", "cpp"), ("c++", "cpp"), ("rb", "ruby"), ("psql", "sql"), ("mysql", "sql"), ("yml", "yaml"), ("env", "ini"), ("properties", "ini"), ("conf", "ini"), ("cfg", "ini"), ("svg", "xml"), ("xsl", "xml"), ("xsd", "xml"), ("plist", "xml"), ("docker", "dockerfile"), ("ps1", "powershell"), ("psm1", "powershell"), ("pwsh", "powershell"), ("patch", "diff"),
];

/// A language id from whatever was written ('sh', 'ts', 'Python'…); '' is plain.
pub fn norm_lang(name: &str) -> String {
    let n = name.trim().to_lowercase();
    if n.is_empty() { return "plain".into(); }
    if let Some(l) = LANGS.iter().find(|l| l.0 == n || l.1.to_lowercase() == n) { return l.0.into(); }
    if let Some(a) = ALIASES.iter().find(|a| a.0 == n) { return a.1.into(); }
    let c: String = n.chars().filter(|c| c.is_ascii_alphanumeric() || "+#._-".contains(*c)).take(24).collect();
    if c.is_empty() { "plain".into() } else { c }
}

pub fn lang_name(id: &str) -> String {
    LANGS.iter().find(|l| l.0 == id).map(|l| l.1.to_string()).unwrap_or_else(|| if id.is_empty() || id == "plain" { "Plain text".into() } else { id.to_string() })
}

/// The languages a search shows (openLangMenu's filter).
pub fn lang_items(q: &str) -> Vec<(&'static str, &'static str)> {
    let q = q.trim().to_lowercase();
    LANGS.iter().copied().filter(|l| q.is_empty() || l.1.to_lowercase().contains(&q) || l.0.starts_with(&q)).collect()
}

/// A language for the highlighter (src/workspace/hl.rs works by file name).
pub fn hl_name(id: &str) -> String {
    if id == "dockerfile" { return "Dockerfile".into(); }
    let ext = match id { "bash" => "sh", "javascript" => "js", "typescript" => "ts", "python" => "py", "rust" => "rs", "ruby" => "rb", "markdown" => "md", "csharp" => "cs", "kotlin" => "kt", "powershell" => "ps1", "plain" => "txt", x => x };
    format!("x.{ext}")
}

// ─── Editing the plain text (the box shows the words, formatted) ───

/// Runs after the box's words changed to `new`: the part that differs from
/// the old words (by common start and end) is replaced, and typed text takes
/// the style of the character before it (the one after at the start), as a
/// contenteditable does.
pub fn edit_runs(runs: &[Run], new: &str) -> Vec<Run> {
    let old: Vec<char> = plain(runs).chars().collect();
    let nw: Vec<char> = new.chars().collect();
    let mut p = 0;
    while p < old.len() && p < nw.len() && old[p] == nw[p] { p += 1; }
    let mut s = 0;
    while s < old.len() - p && s < nw.len() - p && old[old.len() - 1 - s] == nw[nw.len() - 1 - s] { s += 1; }
    let ins: String = nw[p..nw.len() - s].iter().collect();
    let (left, rest) = split_runs(runs, p);
    let (_, right) = split_runs(&rest, old.len() - s - p);
    let st = left.last().or(right.first()).map(|r| r.st.clone()).unwrap_or_default();
    norm(left.into_iter().chain(std::iter::once(Run { text: ins, st })).chain(right).collect())
}

/// A source byte offset as a byte offset of its plain words.
pub fn src_to_box(src: &str, byte: usize) -> usize {
    let k = src_to_plain_at(src, byte);
    let p = src_plain(src);
    p.char_indices().nth(k).map(|x| x.0).unwrap_or(p.len())
}

/// A byte offset of the plain words as a source byte offset.
pub fn box_to_src(src: &str, byte: usize) -> usize {
    let (runs, map) = src_to_runs_map(src);
    let p = plain(&runs);
    let k = p.get(..byte.min(p.len())).map(|t| t.chars().count()).unwrap_or_else(|| p.char_indices().take_while(|x| x.0 < byte).count());
    // The ends are the source's ends (before an opening mark, after a closing one).
    if k == 0 { return 0; }
    if byte >= p.len() { return src.len(); }
    plain_to_src_at(&map, k)
}

// ─── Inline edits on runs (format bar, Ctrl+B…) ───

/// Split runs at a plain offset.
pub fn split_runs(runs: &[Run], at: usize) -> (Vec<Run>, Vec<Run>) {
    let (mut a, mut b) = (vec![], vec![]);
    let mut k = 0;
    for r in runs {
        let n = r.text.chars().count();
        if k + n <= at { a.push(r.clone()); } else if k >= at { b.push(r.clone()); } else {
            let cut = r.text.char_indices().nth(at - k).map(|x| x.0).unwrap_or(r.text.len());
            a.push(Run { text: r.text[..cut].into(), st: r.st.clone() });
            b.push(Run { text: r.text[cut..].into(), st: r.st.clone() });
        }
        k += n;
    }
    (norm(a), norm(b))
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Mark { B, I, U, S, Code }

fn has(st: &Sty, m: Mark) -> bool { match m { Mark::B => st.b, Mark::I => st.i, Mark::U => st.u, Mark::S => st.s, Mark::Code => st.code } }
fn set(st: &mut Sty, m: Mark, v: bool) { match m { Mark::B => st.b = v, Mark::I => st.i = v, Mark::U => st.u = v, Mark::S => st.s = v, Mark::Code => st.code = v } }

/// Apply `f` to the runs between plain offsets a..b.
fn on_range(runs: &[Run], a: usize, b: usize, f: &mut dyn FnMut(&mut Sty)) -> Vec<Run> {
    let (l, rest) = split_runs(runs, a);
    let (mut m, r) = split_runs(&rest, b - a);
    for x in m.iter_mut() { f(&mut x.st); }
    norm(l.into_iter().chain(m).chain(r).collect())
}

/// Toggle a mark over a..b: off when all of it has it, else on.
pub fn toggle(runs: &[Run], a: usize, b: usize, m: Mark) -> Vec<Run> {
    let (a, b) = (a.min(b), a.max(b));
    if a == b { return runs.to_vec(); }
    let (_, rest) = split_runs(runs, a);
    let (mid, _) = split_runs(&rest, b - a);
    let all = !mid.is_empty() && mid.iter().all(|r| has(&r.st, m));
    on_range(runs, a, b, &mut |st| set(st, m, !all))
}

/// Link a..b to `href` (None: unlink).
pub fn link(runs: &[Run], a: usize, b: usize, href: Option<String>) -> Vec<Run> {
    let (a, b) = (a.min(b), a.max(b));
    on_range(runs, a, b, &mut |st| st.href = href.clone())
}

/// The link address under a..b, if any (the link input's starting value).
pub fn link_at(runs: &[Run], a: usize, b: usize) -> String {
    let (a, b) = (a.min(b), a.max(b));
    let mut k = 0;
    for r in runs {
        let n = r.text.chars().count();
        if k < b.max(a + 1) && k + n > a { if let Some(h) = &r.st.href { return h.clone(); } }
        k += n;
    }
    String::new()
}

/// The URL as the link input applies it (an address without a scheme gets https://).
pub fn fix_url(u: &str) -> String {
    let u = u.trim();
    let l = u.to_ascii_lowercase();
    if l.starts_with("http://") || l.starts_with("https://") || l.starts_with("mailto:") { u.to_string() } else { format!("https://{}", u.trim_start_matches('/')) }
}

pub fn is_url(s: &str) -> bool { let t = s.trim(); (t.starts_with("http://") || t.starts_with("https://")) && !t.contains(char::is_whitespace) && t.len() > 8 }

/// Plain text as runs with its URLs as links (linkifyText()).
pub fn linkify(text: &str) -> Vec<Run> {
    let mut out = vec![];
    let mut rest = text;
    while let Some(p) = rest.find("http://").into_iter().chain(rest.find("https://")).min() {
        let ok_start = p == 0 || !rest[..p].chars().last().is_some_and(|c| c.is_alphanumeric());
        let end = rest[p..].find(|c: char| c.is_whitespace() || c == '<').map(|e| p + e).unwrap_or(rest.len());
        let mut u = &rest[p..end];
        while let Some(c) = u.chars().last() { if ".,;:!?)]'\"".contains(c) { u = &u[..u.len() - c.len_utf8()]; } else { break; } }
        if !ok_start || u.len() <= 8 {
            out.push(Run { text: rest[..p + 4].into(), st: Sty::default() });
            rest = &rest[p + 4..];
            continue;
        }
        out.push(Run { text: rest[..p].into(), st: Sty::default() });
        out.push(Run { text: u.into(), st: Sty { href: Some(u.into()), ..Default::default() } });
        rest = &rest[p + u.len()..];
    }
    out.push(Run { text: rest.into(), st: Sty::default() });
    norm(out)
}

// ─── The page list ───

/// The web's ago(): just now, 5m ago, 3h ago, 2d ago.
pub fn ago(now: f64, then: f64) -> String {
    if then <= 0.0 { return String::new(); }
    let s = (now - then).max(0.0);
    if s < 60.0 { "just now".into() } else if s < 3600.0 { format!("{}m ago", (s / 60.0) as i64) } else if s < 86400.0 { format!("{}h ago", (s / 3600.0) as i64) } else { format!("{}d ago", (s / 86400.0) as i64) }
}

/// The pages shown: pages or trash, matching the search, newest first as the server sends.
pub fn filter(pages: &[Value], trash: Option<bool>, q: &str) -> Vec<Value> {
    let q = q.trim().to_lowercase();
    pages.iter().filter(|p| {
        let del = p.get("deleted").and_then(|d| d.as_bool()).unwrap_or(false);
        if let Some(t) = trash { if t != del { return false; } }
        let s = |k: &str| p.get(k).and_then(|x| x.as_str()).unwrap_or("").to_lowercase();
        q.is_empty() || s("title").contains(&q) || s("preview").contains(&q)
    }).cloned().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn html_round_trip() {
        let h = "Hi <strong>bold <em>both</em></strong> and <a href=\"https://x.io/a\" target=\"_blank\">link</a><br>next &amp; <code>c*d</code>";
        let src = html_to_src(h);
        assert_eq!(src, "Hi **bold *both*** and [link](https://x.io/a)\nnext & `c*d`");
        let back = src_to_html(&src);
        assert_eq!(html_to_src(&back), src);
        assert!(back.contains("<strong>bold <em>both</em></strong>"));
        assert!(back.contains("<br>"));
    }

    #[test]
    fn literals_are_escaped() {
        let r = vec![Run { text: "2*3 = [x] a\\b __init__".into(), st: Sty::default() }];
        let s = runs_to_src(&r);
        assert_eq!(src_to_runs(&s), r);
        assert_eq!(src_plain("a \\*b\\*"), "a *b*");
    }

    #[test]
    fn unclosed_marks_stay_text() {
        assert_eq!(src_plain("**bo"), "**bo");
        assert_eq!(src_to_runs("a * b *").len(), 1);
        assert_eq!(src_to_html("~~gone~~ __u__"), "<s>gone</s> <u>u</u>");
        // a link that is not http stays text
        assert_eq!(src_to_html("[x](javascript:alert)"), "x");
    }

    #[test]
    fn unknown_tags_unwrapped() {
        assert_eq!(html_to_src("<span style=x>a</span><script>bad()</script><div>b</div>"), "a\nb");
        assert_eq!(html_to_src("<b>x</b><i>y</i><del>z</del>"), "**x***y*~~z~~");
    }

    #[test]
    fn maps() {
        let (s, m) = runs_to_src_map(&src_to_runs("a **b** c"));
        assert_eq!(s, "a **b** c");
        assert_eq!(m, vec![0, 1, 4, 7, 8, 9]);
        assert_eq!(src_to_plain_at("a **b** c", 4), 2);
        assert_eq!(src_to_plain_at("a **b** c", 9), 5);
    }

    #[test]
    fn toggling() {
        let r = src_to_runs("hello world");
        let b = toggle(&r, 0, 5, Mark::B);
        assert_eq!(runs_to_src(&b), "**hello** world");
        assert_eq!(runs_to_src(&toggle(&b, 0, 5, Mark::B)), "hello world");
        assert_eq!(runs_to_src(&toggle(&b, 3, 8, Mark::B)), "**hello wo**rld");
        let l = link(&r, 6, 11, Some("https://a.b".into()));
        assert_eq!(runs_to_src(&l), "hello [world](https://a.b)");
        assert_eq!(link_at(&l, 7, 7), "https://a.b");
        assert_eq!(runs_to_src(&link(&l, 6, 11, None)), "hello world");
    }

    #[test]
    fn splitting() {
        let r = src_to_runs("ab **cd** ef");
        let (a, b) = split_runs(&r, 4);
        assert_eq!(runs_to_src(&a), "ab **c**");
        assert_eq!(runs_to_src(&b), "**d** ef");
    }

    #[test]
    fn markdown_export() {
        let b = vec![
            Block { kind: "h1".into(), text: "Title".into(), ..Default::default() },
            Block { kind: "todo".into(), text: "do **it**".into(), checked: true, ..Default::default() },
            Block { kind: "number".into(), text: "one".into(), ..Default::default() },
            Block { kind: "number".into(), text: "two".into(), ..Default::default() },
            Block { kind: "code".into(), text: "x = 1".into(), lang: "python".into(), ..Default::default() },
            Block { kind: "table".into(), rows: vec![vec!["a".into(), "b|c".into()], vec!["1".into(), "2".into()]], ..Default::default() },
            Block { kind: "divider".into(), ..Default::default() },
        ];
        assert_eq!(to_markdown(&b), "# Title\n\n- [x] do **it**\n1. one\n2. two\n\n```python\nx = 1\n```\n\n| a | b\\|c |\n| --- | --- |\n| 1 | 2 |\n\n---");
        assert_eq!(numbers(&b), vec!["", "", "1.", "2.", "", "", ""]);
    }

    #[test]
    fn shortcuts() {
        assert_eq!(shortcut("p", "# "), Some(Shortcut::To("h1", false)));
        assert_eq!(shortcut("p", "\\[x] "), Some(Shortcut::To("todo", true)));
        assert_eq!(shortcut("p", "- "), Some(Shortcut::To("bullet", false)));
        assert_eq!(shortcut("p", "---"), Some(Shortcut::Divider));
        assert_eq!(shortcut("h1", "---"), None);
        assert_eq!(shortcut("p", "```js "), Some(Shortcut::Code("javascript".into())));
        assert_eq!(shortcut("p", "#x"), None);
    }

    #[test]
    fn slash() {
        assert!(slash_opens("/", 1));
        assert!(slash_opens("a /", 3));
        assert!(!slash_opens("a/", 2));
        assert_eq!(slash_query("x /hea", 2, 6), Some("hea".into()));
        assert_eq!(slash_query("x /he a", 2, 7), None);
        assert_eq!(slash_items("head").len(), 3);
        assert_eq!(slash_items("to")[0].0, "todo");
    }

    #[test]
    fn json_blocks() {
        let v = json!([{ "id": "a", "type": "todo", "text": "<b>x</b>", "checked": true }, { "type": "weird", "text": "y" }, { "id": "t", "type": "table", "rows": [["<i>a</i>", "b"]], "header": true }]);
        let b = blocks_from(&v);
        assert_eq!(b[0].text, "**x**");
        assert!(b[0].checked);
        assert_eq!(b[1].kind, "p");
        assert_eq!(b[2].rows[0][0], "*a*");
        // Untouched, they go back as they came; typed in, as the web writes them.
        assert_eq!(b[0].to_json()["text"], "<b>x</b>");
        assert_eq!(b[2].to_json()["rows"][0][0], "<i>a</i>");
        assert_eq!(Block { text: "**xy**".into(), ..b[0].clone() }.to_json()["text"], "<strong>xy</strong>");
        assert!(blocks_from(&json!([])).len() == 1);
    }

    /// H14's cases: what the marks cannot hold, or would write another way.
    const HARD: [&str; 7] = [
        "a<strong> b</strong> c",                                                                                   // a mark before a space
        "run <code>a `b` c\\</code> now",                                                                           // a backtick inside code
        "<a href=\"https://x.io/a%20b\" target=\"_blank\" rel=\"noopener noreferrer\">l</a>",                         // %20 in a link
        "<a href=\"https://x.io/a%29b(c)\" target=\"_blank\" rel=\"noopener noreferrer\">l</a>",                      // %29 and a bracket in one
        "<em>a</em><strong>b</strong>",                                                                             // italics, then bold
        "<strong> </strong>x",                                                                                      // a mark on a space alone
        "<a href=\"https://x.io\" target=\"_blank\" rel=\"noopener noreferrer\"><code>a[0]</code> and ]</a>",         // brackets in a link
    ];

    #[test]
    fn an_untouched_block_goes_back_as_it_came() {
        // Also what this client would write its own way, or does not know.
        let odd = json!([{ "id": "a", "type": "p", "text": "<b>x</b>&nbsp; y", "level": 1, "later": { "k": [1] } }, { "id": "b", "type": "callout", "text": "<i> z</i>" },
            { "id": "c", "type": "code", "text": "a\tb", "lang": "plain", "wrap": false }, { "id": "d", "type": "divider", "tone": "x" }]);
        let mut sent = odd.as_array().unwrap().clone();
        sent.extend(HARD.iter().enumerate().map(|(i, h)| json!({ "id": format!("h{i}"), "type": "p", "text": h })));
        sent.push(json!({ "id": "t", "type": "table", "rows": [HARD.to_vec()], "header": false }));
        let mut b = blocks_from(&json!(sent));
        assert_eq!(b.iter().map(Block::to_json).collect::<Vec<_>>(), sent);
        // One block typed in: that one alone is written again.
        b[1].text = "z!".into();
        let now: Vec<Value> = b.iter().map(Block::to_json).collect();
        assert_eq!(now[1], json!({ "id": "b", "type": "p", "text": "z!" }));
        for (i, v) in sent.iter().enumerate().filter(|x| x.0 != 1) { assert_eq!(&now[i], v); }
        // Typed and taken back: as it came.
        let was = b[0].text.clone();
        b[0].text.push('x');
        assert_ne!(b[0].to_json(), sent[0]);
        b[0].text = was;
        assert_eq!(b[0].to_json(), sent[0]);
    }

    #[test]
    fn a_touched_block_keeps_the_words_nobody_touched() {
        for h in HARD {
            let v = json!({ "id": "a", "type": "todo", "text": h, "checked": false });
            // Ticked, moved in, another kind, copied: the words are the same.
            let b = Block { checked: true, level: 1, ..Block::from_json(&v) };
            assert_eq!(b.to_json(), json!({ "id": "a", "type": "todo", "text": h, "checked": true, "level": 1 }));
            assert_eq!(b.converted("quote").to_json()["text"], h);
            assert_eq!(Block { id: "n".into(), ..b }.to_json()["text"], h);
            // A row and a column before the cell.
            let mut t = Block::from_json(&json!({ "id": "t", "type": "table", "rows": [["x", h]], "header": false }));
            for r in t.rows.iter_mut() { r.insert(0, String::new()); }
            t.rows.insert(0, vec![String::new(); 3]);
            assert_eq!(t.to_json()["rows"], json!([["", "", ""], ["", "x", h]]));
        }
    }

    #[test]
    fn typing_beside_them_changes_nothing_else() {
        // The block is written again, from its words and marks: they still say the same.
        for h in HARD {
            let src = html_to_src(h);
            assert_eq!(src_to_html(&src), h, "{src}");
            let typed = runs_to_src(&edit_runs(&src_to_runs(&src), &format!("{}!", src_plain(&src))));
            assert_eq!(src_plain(&typed), format!("{}!", src_plain(&src)));
        }
    }

    /// Runs of every style with every mark in their words come back from the
    /// source as they went in, and each letter's place in it is right.
    #[test]
    fn the_source_says_what_the_runs_do() {
        let mut x = 7u64;
        let mut rnd = |n: u64| { x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (x >> 33) % n };
        let abc: Vec<char> = "ab *_~`[]()\\\n%\u{e9}".chars().collect();
        for _ in 0..40_000 {
            let runs = norm((0..1 + rnd(4)).map(|_| {
                let text = (0..1 + rnd(4)).map(|_| abc[rnd(abc.len() as u64) as usize]).collect();
                let href = match rnd(6) { 0 => Some("https://a.b/c(d) e%20f%29\\g".to_string()), 1 => Some("https://a.b".to_string()), _ => None };
                Run { text, st: Sty { b: rnd(3) == 0, i: rnd(3) == 0, u: rnd(4) == 0, s: rnd(4) == 0, code: rnd(4) == 0, href } }
            }).collect());
            let (src, map) = runs_to_src_map(&runs);
            let (back, map2) = src_to_runs_map(&src);
            assert_eq!(back, runs, "{src}");
            assert_eq!(map.len(), map2.len());
            assert_eq!(runs_to_src(&back), src);
        }
    }

    #[test]
    fn convert_keeps_text() {
        let p = Block { id: "x".into(), kind: "p".into(), text: "**a** *b*".into(), ..Default::default() };
        assert_eq!(p.converted("code").text, "a b");
        assert_eq!(p.converted("h2").text, "**a** *b*");
        assert_eq!(p.converted("table").rows.len(), 3);
        let c = Block { id: "x".into(), kind: "code".into(), text: "a*b".into(), ..Default::default() };
        assert_eq!(c.converted("p").text, "a\\*b");
    }

    #[test]
    fn styled_markup() {
        assert_eq!(styled("a **b**", false, false), "a \u{200b}**b**\u{200b}");
        assert_eq!(styled("", false, false), "\u{a0}");
        assert_eq!(styled("x\n\ny", false, false), "x\n\u{a0}\ny");
        assert_eq!(styled("done", true, false), "~~done~~");
        assert_eq!(styled("Head", false, true), "\u{200b}**Head**\u{200b}");
        assert!(styled("[l](https://a.b)", false, false).contains("[l](https://a.b)"));
        assert_eq!(styled_plain("a\\*"), "a\\*");
    }

    #[test]
    fn linkified() {
        let r = linkify("see https://a.io/x. ok");
        assert_eq!(runs_to_src(&r), "see [https://a.io/x](https://a.io/x). ok");
        assert!(is_url(" https://a.io/x "));
        assert_eq!(fix_url("a.io"), "https://a.io");
    }

    #[test]
    fn langs() {
        assert_eq!(norm_lang("sh"), "bash");
        assert_eq!(norm_lang("Python"), "python");
        assert_eq!(norm_lang(""), "plain");
        assert_eq!(lang_name("plain"), "Plain text");
        assert_eq!(lang_items("java").len(), 2);
    }

    #[test]
    fn list_filter_and_ago() {
        let p = vec![json!({ "id": "a", "title": "Alpha", "preview": "x" }), json!({ "id": "b", "title": "Beta", "deleted": true })];
        assert_eq!(filter(&p, Some(false), "").len(), 1);
        assert_eq!(filter(&p, Some(true), "").len(), 1);
        assert_eq!(filter(&p, Some(false), "zz").len(), 0);
        assert_eq!(ago(1000.0, 990.0), "just now");
        assert_eq!(ago(10000.0, 10000.0 - 7200.0), "2h ago");
    }

    #[test]
    fn plain_edits() {
        let runs = src_to_runs("a **bold** c");
        // Typing at the end of the bold word continues it.
        assert_eq!(runs_to_src(&edit_runs(&runs, "a bolder c")), "a **bolder** c");
        // At the start of a plain stretch, plain.
        assert_eq!(runs_to_src(&edit_runs(&runs, "xa bold c")), "xa **bold** c");
        // A deletion across styles.
        assert_eq!(runs_to_src(&edit_runs(&runs, "a bc")), "a **b**c");
        assert_eq!(runs_to_src(&edit_runs(&[], "hi")), "hi");
        // Offsets between the source and the words.
        let s = "a **bold** c";
        assert_eq!(src_to_box(s, 4), 2);
        assert_eq!(box_to_src(s, 2), 4);
        assert_eq!(box_to_src(s, 6), 10);
        assert_eq!(box_to_src(s, 8), 12);
        assert_eq!(src_to_box(s, s.len()), 8);
        assert_eq!(box_to_src("**b**", 0), 0);
        assert_eq!(box_to_src("**b**", 1), 5);
    }

    #[test]
    fn levels() {
        let mut b = vec![Block::new("number", "a"), Block::new("number", "b"), Block::new("number", "c"), Block::new("number", "d"), Block::new("bullet", "e")];
        b[1].level = 1; b[2].level = 1;
        assert_eq!(numbers(&b), vec!["1.", "1.", "2.", "2.", ""]);
        assert_eq!(to_markdown(&b), "1. a\n  1. b\n  2. c\n2. d\n- e");
        let j = b[1].to_json();
        assert_eq!(j["level"], 1);
        assert_eq!(Block::from_json(&j).level, 1);
        assert!(b[0].to_json().get("level").is_none());
        assert_eq!(b[1].converted("todo").level, 1);
        // A paragraph nests too: a list item turned into one keeps its depth.
        assert_eq!(b[1].converted("p").level, 1);
        assert_eq!(b[1].converted("h1").level, 0);
    }

    /// The tree as "text:level" (a "+" after a folded one), for the tests.
    fn tree(b: &[Block]) -> String { b.iter().map(|x| format!("{}:{}{}", x.text, x.level, if x.folded { "+" } else { "" })).collect::<Vec<_>>().join(",") }
    fn page(spec: &[(&str, &str, u8)]) -> Vec<Block> { spec.iter().map(|(k, t, l)| { let mut b = Block::new(k, t); b.level = *l; b }).collect() }

    #[test]
    fn paragraphs_nest() {
        let mut b = page(&[("p", "a", 0), ("p", "b", 0), ("h1", "H", 0), ("p", "c", 0)]);
        assert!(nest_at(&mut b, 1, false), "a paragraph nests under the one above");
        assert!(!nest_at(&mut b, 1, false), "at most one below the block above");
        assert!(!nest_at(&mut b, 3, false), "not under a heading");
        assert!(!nest_at(&mut b, 2, false), "a heading does not nest");
        assert_eq!(tree(&b), "a:0,b:1,H:0,c:0");
        let j = b[1].to_json();
        assert_eq!(j["level"], 1);
        assert_eq!(Block::from_json(&j).level, 1);
        assert!(nest_at(&mut b, 1, true));
        assert_eq!(b[1].level, 0);
        // A nested paragraph under "1." lets the list go on at "2.".
        let n = page(&[("number", "a", 0), ("p", "note", 1), ("number", "b", 0)]);
        assert_eq!(numbers(&n), vec!["1.", "", "2."]);
        assert_eq!(to_markdown(&n), "1. a\n\n  note\n\n2. b");
    }

    #[test]
    fn children_go_with_their_parent() {
        // Tab and Shift+Tab take the children along.
        let mut b = page(&[("p", "a", 0), ("p", "b", 0), ("p", "c", 1), ("p", "d", 2), ("p", "e", 0)]);
        assert_eq!(sub_end(&b, 1), 4);
        assert!(nest_at(&mut b, 1, false));
        assert_eq!(tree(&b), "a:0,b:1,c:2,d:3,e:0");
        assert!(nest_at(&mut b, 1, true));
        assert_eq!(tree(&b), "a:0,b:0,c:1,d:2,e:0");
        // Down past a level sibling with its children; up again.
        let mut b = page(&[("p", "a", 0), ("p", "a1", 1), ("p", "b", 0), ("p", "b1", 1), ("p", "c", 0)]);
        assert_eq!(move_unit(&mut b, 0, 0, false), Some(2));
        assert_eq!(tree(&b), "b:0,b1:1,a:0,a1:1,c:0");
        assert_eq!(move_unit(&mut b, 2, 2, true), Some(0));
        assert_eq!(tree(&b), "a:0,a1:1,b:0,b1:1,c:0");
        // A child moved down past its parent's end goes in under the next block, first.
        let mut b = page(&[("p", "a", 0), ("p", "a1", 1), ("p", "a2", 2), ("p", "b", 0)]);
        assert_eq!(move_unit(&mut b, 1, 1, false), Some(2));
        assert_eq!(tree(&b), "a:0,b:0,a1:1,a2:2");
        // Up past its parent: out to the parent's depth, the children with it.
        assert_eq!(move_unit(&mut b, 2, 2, true), Some(1));
        assert_eq!(tree(&b), "a:0,a1:1,a2:2,b:0");
        let mut b = page(&[("p", "a", 0), ("p", "a1", 1), ("p", "a2", 2)]);
        assert_eq!(move_unit(&mut b, 1, 1, true), Some(0));
        assert_eq!(tree(&b), "a1:0,a2:1,a:0");
        assert_eq!(move_unit(&mut b, 2, 2, false), None, "nothing below the last");
        // A selection takes its blocks' children too.
        assert_eq!(with_kids(&page(&[("p", "a", 0), ("p", "a1", 1), ("p", "b", 0)]), 0, 0), 1);
        // A new block below: the first child of a parent, after a folded one's children.
        let mut b = page(&[("p", "a", 0), ("p", "a1", 1), ("p", "b", 0)]);
        assert_eq!(below(&b, 0), (1, 1));
        assert_eq!(below(&b, 1), (2, 1));
        b[0].folded = true;
        assert_eq!(below(&b, 0), (2, 0));
    }

    #[test]
    fn folding() {
        let mut b = page(&[("p", "a", 0), ("bullet", "a1", 1), ("p", "a2", 2), ("p", "b", 0)]);
        b[0].folded = true;
        assert_eq!(hidden(&b), vec![false, true, true, false]);
        let j = b[0].to_json();
        assert_eq!(j["folded"], true);
        assert!(Block::from_json(&j).folded);
        assert!(b[3].to_json().get("folded").is_none());
        assert_eq!(shown_before(&b, 3), Some(0));
        assert_eq!(shown_after(&b, 0), Some(3));
        // Nested under a folded block, it opens.
        assert!(nest_at(&mut b, 3, false));
        assert_eq!(tree(&b), "a:0,a1:1,a2:2,b:1");
        // Moved past a folded block, a block lands after its children, not in them.
        let mut b = page(&[("p", "x", 0), ("p", "a", 0), ("p", "a1", 1)]);
        b[1].folded = true;
        assert_eq!(move_unit(&mut b, 0, 0, false), Some(2));
        assert_eq!(tree(&b), "a:0+,a1:1,x:0");
        assert_eq!(move_unit(&mut b, 2, 2, true), Some(0));
        assert_eq!(tree(&b), "x:0,a:0+,a1:1");
        // The Markdown has the folded children (folding only hides them).
        assert_eq!(to_markdown(&b), "x\n\na\n\n  a1");
    }

    #[test]
    fn ids() { let a = gen_id(); assert_eq!(a.len(), 16); assert_ne!(a, gen_id()); }

    #[test]
    fn code_lines_go_in_and_out() {
        let go = |code: &str, lo, hi, out| code_shift(code, lo, hi, out).map(|e| (e.apply(code), e.sel));
        // The caret's line, wherever the caret is in it.
        assert_eq!(go("a\nbc", 3, 3, false), Some(("a\n  bc".into(), (5, 5))));
        assert_eq!(go("a\nbc", 2, 2, false), Some(("a\n  bc".into(), (4, 4))));
        // Every line a selection touches; not one it only ends at the start of.
        assert_eq!(go("a\nb\nc", 0, 3, false), Some(("  a\n  b\nc".into(), (2, 7))));
        assert_eq!(go("a\nb\nc", 0, 2, false), Some(("  a\nb\nc".into(), (2, 4))));
        assert_eq!(go("  a\n b\n\tc", 3, 8, true), Some(("a\nb\nc".into(), (1, 4))));
        assert_eq!(go("    x", 1, 1, true), Some(("  x".into(), (0, 0))));
        assert_eq!(go("x", 0, 1, true), None);
        assert_eq!(go("", 0, 0, false), Some(("  ".into(), (2, 2))));
    }

    #[test]
    fn code_brackets_close() {
        let go = |code: &str, lo, hi, c| code_typed(code, lo, hi, c).map(|e| (e.apply(code), e.sel));
        assert_eq!(go("f", 1, 1, '('), Some(("f()".into(), (2, 2))));
        assert_eq!(go("a = ", 4, 4, '"'), Some(("a = \"\"".into(), (5, 5))));
        // Round what is selected.
        assert_eq!(go("a b", 2, 3, '['), Some(("a [b]".into(), (3, 4))));
        assert_eq!(go("a b", 2, 3, '\''), Some(("a 'b'".into(), (3, 4))));
        // Over the half that is there; not over one that closes nothing.
        assert_eq!(go("f()", 2, 2, ')'), Some(("f()".into(), (3, 3))));
        assert_eq!(go("f(()", 3, 3, ')'), None);
        assert_eq!(go("\"a\"", 2, 2, '"'), Some(("\"a\"".into(), (3, 3))));
        // Before a word, and in one, it stands alone.
        assert_eq!(go("ab", 0, 0, '('), None);
        assert_eq!(go("it", 2, 2, '\''), None);
        assert_eq!(go("x", 1, 1, 'y'), None);
        assert_eq!(code_unpair("f()", 2).map(|e| (e.apply("f()"), e.sel)), Some(("f".into(), (1, 1))));
        assert_eq!(code_unpair("f(a)", 2), None);
        assert_eq!(code_unpair("", 0), None);
    }
}
