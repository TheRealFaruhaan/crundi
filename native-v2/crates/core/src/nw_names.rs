//! Ports safeName (app/vendor/crundi-native-widgets.js, "Captures"; the server's safeFileName in src/widget-store.js,
//! Android's NativeDownload.fileName and Capture.safeName; redesign-8-3.md 9.8, 9.9), held by
//! scripts/fixtures/native-widgets/safe-names.json, the rows the server, the web and Android pass.
//!
//! A file's name as a capture keeps it and a download saves it: letters and digits of any script, '.', '-' and '_'
//! stay, anything else becomes '_'; at most 80 UTF-16 units, a longer name cut before its extension (the last '.'
//! and at most 15 after it) so the extension stays; nothing, or only dots, is "file". The download row shows the
//! name as written; only the file saved takes this form.

/// The longest name, in UTF-16 units (as the web counts).
pub const MAX_NAME: usize = 80;

/// `s` as a file is kept or saved (safeName).
pub fn safe_name(s: &str) -> String {
    let src = if s.is_empty() { "file" } else { s };
    // \p{L} and \p{N}: std has no general category, so Alphabetic stands for the letters.
    let mut n: String = src.chars().map(|c| if c.is_alphabetic() || c.is_numeric() || matches!(c, '.' | '_' | '-') { c } else { '_' }).collect();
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
        assert_eq!(rows.len(), 10);
        // Beyond the fixture (as Android checks): a path never climbs, a long name with no extension is cut to 80.
        assert_eq!(safe_name("/../etc/passwd"), "_.._etc_passwd");
        assert_eq!(safe_name(&"z".repeat(200)).len(), MAX_NAME);
    }
}
