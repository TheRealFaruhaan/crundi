//! Ports CrundiDS.lineDiff (app/vendor/crundi-ds.js, "A line diff"; redesign-3.md D22), held by
//! scripts/fixtures/chat-diff.json, the cases the web and Android pass.
//!
//! The lines of an Edit's old string against its new one (a Write's against nothing). Line ends are \n, \r\n or
//! \r; one at the very end makes no empty last line; "" is no lines. The common head and tail are the same
//! lines; between them the longest common subsequence of whole lines, walked from the start: on a tie a removal
//! comes before an addition. Where the part between is over a million cells (its two lengths multiplied) it is
//! all removed, then all added. `add` and `del` count the whole diff; `lines` holds the first `max` of it (400 by
//! default), `more` how many are left out.

/// The lines shown before "Show all", the web's default.
pub const MAX_LINES: usize = 400;
/// The most cells of the table worked out; past it, all removed then all added.
const CELLS: usize = 1_000_000;

/// One line: the same in both, only in the old (`Del`), only in the new (`Add`).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind { Same, Del, Add }

impl Kind {
    /// The web's `k`: " ", "-" or "+".
    pub fn sign(self) -> char { match self { Kind::Same => ' ', Kind::Del => '-', Kind::Add => '+' } }
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Line { pub kind: Kind, pub text: String }

#[derive(Clone, PartialEq, Eq, Debug, Default)]
pub struct Diff {
    /// The first `max` lines.
    pub lines: Vec<Line>,
    pub add: usize,
    pub del: usize,
    /// Lines in the whole diff.
    pub total: usize,
    /// Lines left out of `lines`.
    pub more: usize,
}

impl Diff {
    /// The header's "+18 −4" (U+2212 for the minus, as the web writes it).
    pub fn counts(&self) -> String { format!("+{} \u{2212}{}", self.add, self.del) }
}

fn split(s: &str) -> Vec<&str> {
    if s.is_empty() { return Vec::new(); }
    let mut out = Vec::new();
    let b = s.as_bytes();
    let (mut i, mut start) = (0, 0);
    while i < b.len() {
        match b[i] {
            b'\n' => { out.push(&s[start..i]); i += 1; start = i; }
            b'\r' => { out.push(&s[start..i]); i += if b.get(i + 1) == Some(&b'\n') { 2 } else { 1 }; start = i; }
            _ => i += 1,
        }
    }
    // A last line with no end; an end at the very end makes no empty line.
    if start < b.len() { out.push(&s[start..]); }
    out
}

/// `a` against `b`, the first `max` lines kept (`None`: 400).
pub fn line_diff(a: &str, b: &str, max: Option<usize>) -> Diff {
    let max = max.unwrap_or(MAX_LINES);
    let (a, b) = (split(a), split(b));
    let mut head = 0;
    while head < a.len() && head < b.len() && a[head] == b[head] { head += 1; }
    let mut tail = 0;
    while tail < a.len() - head && tail < b.len() - head && a[a.len() - 1 - tail] == b[b.len() - 1 - tail] { tail += 1; }
    let mut out: Vec<(Kind, &str)> = a[..head].iter().map(|t| (Kind::Same, *t)).collect();
    let (x, y) = (&a[head..a.len() - tail], &b[head..b.len() - tail]);
    let (n, m) = (x.len(), y.len());
    let (mut i, mut j) = (0, 0);
    if n > 0 && m > 0 && n.saturating_mul(m) <= CELLS {
        // l[r][c]: the longest common run of x[r..] and y[c..], one flat table (n + 1) × (m + 1).
        let w = m + 1;
        let mut l = vec![0u32; (n + 1) * w];
        for r in (0..n).rev() {
            for c in (0..m).rev() {
                l[r * w + c] = if x[r] == y[c] { l[(r + 1) * w + c + 1] + 1 } else { l[(r + 1) * w + c].max(l[r * w + c + 1]) };
            }
        }
        while i < n && j < m {
            if x[i] == y[j] { out.push((Kind::Same, x[i])); i += 1; j += 1; }
            else if l[(i + 1) * w + j] >= l[i * w + j + 1] { out.push((Kind::Del, x[i])); i += 1; }
            else { out.push((Kind::Add, y[j])); j += 1; }
        }
    }
    out.extend(x[i..].iter().map(|t| (Kind::Del, *t)));
    out.extend(y[j..].iter().map(|t| (Kind::Add, *t)));
    out.extend(a[a.len() - tail..].iter().map(|t| (Kind::Same, *t)));
    let add = out.iter().filter(|l| l.0 == Kind::Add).count();
    let del = out.iter().filter(|l| l.0 == Kind::Del).count();
    let total = out.len();
    let lines: Vec<Line> = out.into_iter().take(max).map(|(kind, t)| Line { kind, text: t.to_string() }).collect();
    let more = total - lines.len();
    Diff { lines, add, del, total, more }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::json;

    #[test]
    fn chat_diff_fixture() {
        let f = json("chat-diff.json");
        let cases = f["cases"].as_array().expect("cases");
        assert!(cases.len() >= 17);
        for c in cases {
            let name = c["name"].as_str().unwrap_or("?");
            let max = c.get("max").and_then(|m| m.as_u64()).map(|m| m as usize);
            let d = line_diff(c["a"].as_str().unwrap(), c["b"].as_str().unwrap(), max);
            let want: Vec<(String, String)> = c["lines"].as_array().unwrap().iter().map(|l| (l["k"].as_str().unwrap().to_string(), l["t"].as_str().unwrap().to_string())).collect();
            let got: Vec<(String, String)> = d.lines.iter().map(|l| (l.kind.sign().to_string(), l.text.clone())).collect();
            assert_eq!(got, want, "{name}: lines");
            assert_eq!(d.add as u64, c["add"].as_u64().unwrap(), "{name}: add");
            assert_eq!(d.del as u64, c["del"].as_u64().unwrap(), "{name}: del");
            assert_eq!(d.total as u64, c["total"].as_u64().unwrap(), "{name}: total");
            assert_eq!(d.more as u64, c["more"].as_u64().unwrap(), "{name}: more");
        }
    }

    #[test]
    fn the_counts_read_as_the_webs() {
        assert_eq!(line_diff("a\nb\n", "a\nc\nd\n", None).counts(), "+2 \u{2212}1");
    }
}
