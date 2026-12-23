//! Ports safeName (app/vendor/crundi-native-widgets.js, "Captures"; the server's safeFileName in src/widget-store.js,
//! Android's NativeDownload.fileName and Capture.safeName; redesign-8-3.md 9.8, 9.9), held by
//! scripts/fixtures/native-widgets/safe-names.json, the rows the server, the web and Android pass.
//!
//! A file's name as a capture keeps it and a download saves it: letters, their combining marks (vowel signs, accents)
//! and digits of any script, '.', '-' and '_' stay, anything else becomes '_'; at most 80 UTF-16 units, a longer name cut before its extension (the last '.'
//! and at most 15 after it) so the extension stays; nothing, or only dots, is "file". The download row shows the
//! name as written; only the file saved takes this form.

use crate::nw_marks::MARKS;

/// The longest name, in UTF-16 units (as the web counts).
pub const MAX_NAME: usize = 80;

/// Whether a name keeps `c`: \p{L}, \p{M}, \p{N}, '.', '_' or '-'. std has no general category: its Alphabetic is the
/// letters, some of the marks (all are in [`MARKS`]) and the circled and squared letters, which are symbols (\p{So}).
fn kept(c: char) -> bool {
    let symbol = matches!(c, '\u{24b6}'..='\u{24e9}' | '\u{1f130}'..='\u{1f149}' | '\u{1f150}'..='\u{1f169}' | '\u{1f170}'..='\u{1f189}');
    c.is_alphabetic() && !symbol || c.is_numeric() || matches!(c, '.' | '_' | '-') || is_mark(c)
}

/// Whether `c` is a combining mark (\p{M}).
fn is_mark(c: char) -> bool {
    let c = c as u32;
    MARKS.get(MARKS.partition_point(|r| r.1 < c)).is_some_and(|r| r.0 <= c)
}

/// `s` as a file is kept or saved (safeName).
pub fn safe_name(s: &str) -> String {
    let src = if s.is_empty() { "file" } else { s };
    let mut n: String = src.chars().map(|c| if kept(c) { c } else { '_' }).collect();
    let units = |t: &str| t.encode_utf16().count();
    if units(&n) > MAX_NAME {
        let ext = n.rfind('.').filter(|&d| d > 0 && units(&n[d..]) <= 16).map(|d| n[d..].to_string()).unwrap_or_default();
        let room = MAX_NAME - units(&ext);
        let mut used = 0;
        let head: String = n.chars().take_while(|c| {
            used += c.len_utf16();
            used <= room
        }).collect();
        n = head + &ext;
    }
    if n.chars().all(|c| c == '.') { "file".into() } else { n }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::json;

    #[test]
    fn nw_safe_names_fixture() {
        let f = json("native-widgets/safe-names.json");
        let rows = f["names"].as_array().unwrap();
        let mut wrong = Vec::new();
        for r in rows {
            let (inp, out) = (r["in"].as_str().unwrap(), r["out"].as_str().unwrap());
            let got = safe_name(inp);
            if got != out {
                wrong.push(format!("{inp:?}: want {out:?}, got {got:?}"));
            }
        }
        assert!(wrong.is_empty(), "{} of {} rows wrong:\n{}", wrong.len(), rows.len(), wrong.join("\n"));
        assert_eq!(rows.len(), 16);
        // Beyond the fixture (as Android checks): a path never climbs, a long name with no extension is cut to 80.
        assert_eq!(safe_name("/../etc/passwd"), "_.._etc_passwd");
        assert_eq!(safe_name(&"z".repeat(200)).len(), MAX_NAME);
        // A circled letter is a symbol, as the web has it; a circled digit is a number.
        assert_eq!(safe_name("\u{24b6}\u{1f170}\u{2460}.txt"), "__\u{2460}.txt");
    }

    /// The marks' table is what tools/gen-marks.mjs gives from node's own \p{M} (not looked at where there is no node).
    #[test]
    fn marks_are_what_the_script_gives() {
        assert!(MARKS.iter().all(|r| r.0 <= r.1) && MARKS.windows(2).all(|w| w[0].1 + 1 < w[1].0), "in order, apart");
        let (first, last) = (MARKS[0], MARKS[MARKS.len() - 1]);
        let at = |c: u32| is_mark(char::from_u32(c).unwrap());
        assert!(at(first.0) && at(first.1) && !at(first.0 - 1) && !at(first.1 + 1) && at(last.0) && at(last.1) && !at(last.1 + 1));
        let script = concat!(env!("CARGO_MANIFEST_DIR"), "/../../tools/gen-marks.mjs");
        match std::process::Command::new("node").arg(script).arg("--check").output() {
            Ok(o) => assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr)),
            Err(e) => eprintln!("the marks' script was not run: node: {e}"),
        }
    }
}
