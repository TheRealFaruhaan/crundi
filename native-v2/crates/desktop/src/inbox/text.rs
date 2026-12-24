//! A message's words and times. The words are Markdown by the web's rules
//! (`CrundiChat.md`), drawn by `w::markdown`, which has CommonMark's: `shown`
//! says the same in those. A line's break is a break, a tag is text, and a
//! picture is only its address (nothing is fetched because of a message).

use chrono::TimeZone;
use crundi_core::day::{date_text, DateOpts};

/// How a time is written: the day alone, or with the clock.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum When { Day, Full }

/// "14:05" today; else "Yesterday", "20 Dec", "20 Dec 2025", in full with the time after it.
pub fn when<Tz: TimeZone>(tz: &Tz, at: i64, now: i64, how: When) -> String {
    if at <= 0 { return String::new(); }
    let day = |ms: i64| tz.timestamp_millis_opt(ms).earliest().map(|t| t.date_naive());
    let (Some(d), Some(today)) = (day(at), day(now)) else { return String::new() };
    let clock = date_text(tz, at, at, DateOpts::default());
    if d == today { return clock; }
    let full = how == When::Full;
    if today.pred_opt() == Some(d) { return if full { format!("Yesterday, {clock}") } else { "Yesterday".into() }; }
    date_text(tz, at, now, DateOpts { clock: full, ..Default::default() })
}

/// The mark that opens or closes a block of code: its character and length, and whether words follow it.
fn fence(line: &str) -> Option<(char, usize, bool)> {
    let l = line.trim_start_matches([' ', '\t', '>']);
    let c = l.chars().next().filter(|c| matches!(c, '`' | '~'))?;
    let n = l.chars().take_while(|x| *x == c).count();
    let rest = &l[n..];
    (n >= 3 && !(c == '`' && rest.contains('`'))).then_some((c, n, !rest.trim().is_empty()))
}

/// Markdown for `w::markdown`, out of a message's.
pub fn shown(md: &str) -> String {
    let md = md.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = md.split('\n').collect();
    let mut out = String::with_capacity(md.len() + 16);
    let mut open: Option<(char, usize)> = None;
    for (i, line) in lines.iter().enumerate() {
        if i > 0 { out.push('\n'); }
        match (open, fence(line)) {
            (Some((c, n)), Some((c2, n2, words))) if c == c2 && n2 >= n && !words => open = None,
            (Some(_), _) => {}
            // One that never closes is text, as on the web.
            (None, Some((c, n, _))) if lines[i + 1..].iter().any(|l| matches!(fence(l), Some((c2, n2, false)) if c == c2 && n2 >= n)) => open = Some((c, n)),
            (None, f) => {
                if f.is_some() { out.push('\\'); }
                inline(line, &mut out);
                // Its break is kept, where the paragraph goes on.
                if !line.trim().is_empty() && lines.get(i + 1).is_some_and(|l| !l.trim().is_empty()) { out.push_str(if line.ends_with('\\') { "" } else { "  " }); }
                continue;
            }
        }
        out.push_str(line);
    }
    out
}

/// A line's own marks: code as it is; a tag, an entity and a picture's "!" as the letters they are.
fn inline(line: &str, out: &mut String) {
    let mut rest = line;
    while let Some(c) = rest.chars().next() {
        let mut take = c.len_utf8();
        match c {
            '\\' => take += rest[1..].chars().next().map_or(0, char::len_utf8),
            '`' => {
                let n = rest.bytes().take_while(|b| *b == b'`').count();
                take = n;
                let mut at = n;
                while let Some(p) = rest[at..].find('`') {
                    let k = rest[at + p..].bytes().take_while(|b| *b == b'`').count();
                    at += p + k;
                    if k == n { take = at; break; }
                }
            }
            '<' if !link_in(rest) => out.push('\\'),
            '!' if rest.starts_with("![") => out.push('\\'),
            '&' if rest.find(';').is_some_and(|e| e > 1 && rest[1..e].bytes().all(|b| b.is_ascii_alphanumeric() || b == b'#')) => out.push('\\'),
            _ => {}
        }
        out.push_str(&rest[..take]);
        rest = &rest[take..];
    }
}

/// `<https://…>`: an address in its brackets, not a tag.
fn link_in(s: &str) -> bool {
    ["<https://", "<http://", "<mailto:"].iter().any(|p| s.starts_with(p)) && s.find('>').is_some_and(|e| !s[1..e].contains([' ', '<', '\t']))
}

/// Plain words that no rule of Markdown reads as a mark.
pub fn literal(words: &str) -> String {
    let mut out = String::with_capacity(words.len() + 8);
    for c in words.trim().chars() {
        if c.is_ascii_punctuation() { out.push('\\'); }
        out.push(if c == '\n' { ' ' } else { c });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Utc;

    #[test]
    fn a_time_stays_true() {
        let t = |y, mo, d, h, m| Utc.with_ymd_and_hms(y, mo, d, h, m, 0).unwrap().timestamp_millis();
        let now = t(2026, 12, 24, 9, 30);
        let both = |at| (when(&Utc, at, now, When::Day), when(&Utc, at, now, When::Full));
        assert_eq!(both(t(2026, 12, 24, 9, 29)), ("09:29".into(), "09:29".into()));
        assert_eq!(both(t(2026, 12, 23, 14, 5)), ("Yesterday".into(), "Yesterday, 14:05".into()));
        assert_eq!(both(t(2026, 12, 20, 14, 5)), ("20 Dec".into(), "20 Dec, 14:05".into()));
        assert_eq!(both(t(2025, 12, 20, 14, 5)), ("20 Dec 2025".into(), "20 Dec 2025, 14:05".into()));
        assert_eq!(both(0), (String::new(), String::new()));
    }

    #[test]
    fn the_words_say_the_same_in_the_other_rules() {
        assert_eq!(shown("one\r\ntwo\n\nthree"), "one  \ntwo\n\nthree");
        assert_eq!(shown("a <b>tag</b> &amp; `<i>`"), "a \\<b>tag\\</b> \\&amp; `<i>`");
        assert_eq!(shown("![x](https://a.b/c.png) and <https://a.b>"), "\\![x](https://a.b/c.png) and <https://a.b>");
        assert_eq!(shown("```js\na <b\nc\n```\nd"), "```js\na <b\nc\n```\nd");
        // One never closed is its letters; a run of marks inside code is code.
        assert_eq!(shown("```js\na"), "\\```js  \na");
        assert_eq!(shown("``a ` <b>`` <c>"), "``a ` <b>`` \\<c>");
        assert_eq!(shown("https://a.b/?x=1&y=2"), "https://a.b/?x=1&y=2");
        assert_eq!(shown("\\<b> é<"), "\\<b> é\\<");
    }

    #[test]
    fn plain_words_have_no_marks() {
        assert_eq!(literal(" 1. A *b* é\n#c "), "1\\. A \\*b\\* é \\#c");
        assert_eq!(literal("https://a.b"), "https\\:\\/\\/a\\.b");
    }
}
