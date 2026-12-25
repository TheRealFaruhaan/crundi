//! "Widget" for a widget, "panel" for a workbench panel only
//! (`redesign-8-3.md` 8.6; the web's `scripts/test-widget-words.mjs`).
//!
//! Every string literal of the client's crates is read (comments are not
//! text), and every "panel" or "panels" said as a word must be one of the
//! workbench's own (or the browser's engine panel) listed below for its
//! file. Code names built on it ("panel:widget:@x", "panels-refresh", the
//! tab's id "panels") are not words and are not counted. A new "panel" for
//! a widget fails here, with the file and the line.

use std::path::{Path, PathBuf};

/// The workbench's own uses (and the browser engine's panels), by file
/// (under `crates/`): a hit is allowed when its literal holds one of these.
const ALLOW: &[(&str, &[&str])] = &[
    ("app/src/gallery/chat.rs", &["in a panel header"]),
    ("app/src/gallery/parts.rs", &["In a panel; a long line breaks"]),
    ("app/src/gallery.rs", &["Panel frame and header", "every panel kind", "the panel's sheet", "by the panel's width", "the panel's menu"]),
    ("browser-host/src/views.rs", &["no browser in this panel yet"]),
    ("core/src/flow/live.rs", &["Panel dev"]),
    ("core/src/flow/replay.rs", &["Panel dev"]),
    ("core/src/flow/team.rs", &["The branch Panels never comes back."]),
    ("core/src/git_graph.rs", &["\"panel\":{", "panel step"]),
    ("core/src/panel_windows.rs", &["a panel no longer there is dropped"]),
    ("core/src/jump.rs", &["Jump to a panel, card or chat", "atlas chat panel"]),
    ("desktop/src/cru_dock.rs", &["Dock as a side panel"]),
    ("desktop/src/cru_ui.rs", &["Fold the panel", "Close the panel"]),
    ("planning/src/factories/canvas/tests.rs", &["after Lead (Panel)", "Fix the panel now"]),
    ("planning/src/factories/editor/side_factory.rs", &["in the Team panel"]),
    ("planning/src/factories/panel.rs", &["no panel"]),
    ("shell/src/jump.rs", &["Jump to a panel, card or chat"]),
    ("shell/src/session.rs", &["the browser panel is being served"]),
    ("shell/src/signin.rs", &["the browser panel opens here"]),
    ("shell/src/top.rs", &["Jump to a panel, card or chat"]),
    ("webview/src/client.rs", &["panel {i}"]),
    ("webview/src/engine.rs", &["] panel {", "its panel {i} now shows", "] key panel {", "no browser in this panel yet"]),
    ("workspace/src/git/menus.rs", &["'panel'"]),
];

/// The string literals of a Rust source: (line, text as written).
pub(crate) fn literals(src: &str) -> Vec<(usize, String)> {
    let b: Vec<char> = src.chars().collect();
    let (mut out, mut i, mut line, n) = (Vec::new(), 0usize, 1usize, b.len());
    let at = |j: usize| if j < n { b[j] } else { '\0' };
    while i < n {
        let c = b[i];
        if c == '\n' { line += 1; i += 1; continue; }
        if c == '/' && at(i + 1) == '/' { while i < n && b[i] != '\n' { i += 1; } continue; }
        if c == '/' && at(i + 1) == '*' {
            i += 2;
            while i < n && !(b[i] == '*' && at(i + 1) == '/') { if b[i] == '\n' { line += 1; } i += 1; }
            i += 2;
            continue;
        }
        // A char literal ('a', '\n', '"') or a lifetime ('a).
        if c == '\'' {
            if at(i + 1) == '\\' { let mut j = i + 2; while j < n && b[j] != '\'' { j += 1; } i = j + 1; continue; }
            if at(i + 2) == '\'' { i += 3; continue; }
            i += 1;
            continue;
        }
        let word_before = i > 0 && (b[i - 1].is_alphanumeric() || b[i - 1] == '_');
        // r"…", r#"…"#, br"…".
        let raw_at = if c == 'r' && !word_before { Some(i + 1) } else if c == 'b' && at(i + 1) == 'r' && !word_before { Some(i + 2) } else { None };
        if let Some(mut j) = raw_at {
            let mut hashes = 0;
            while at(j) == '#' { hashes += 1; j += 1; }
            if at(j) == '"' {
                let start = j + 1;
                let mut k = start;
                loop {
                    if k >= n { break; }
                    if b[k] == '"' && (0..hashes).all(|h| at(k + 1 + h) == '#') { break; }
                    k += 1;
                }
                let s: String = b[start..k.min(n)].iter().collect();
                out.push((line, s.clone()));
                line += s.matches('\n').count();
                i = k + 1 + hashes;
                continue;
            }
        }
        if c == '"' {
            let mut j = i + 1;
            let mut s = String::new();
            while j < n && b[j] != '"' {
                if b[j] == '\\' { s.push(b[j]); s.push(at(j + 1)); j += 2; continue; }
                s.push(b[j]);
                j += 1;
            }
            out.push((line, s.clone()));
            line += s.matches('\n').count();
            i = j + 1;
            continue;
        }
        i += 1;
    }
    out
}

/// The words "panel" and "panels" in a literal (not a code name: no letter,
/// digit, `_ - : . / # | @` beside it, and not the whole literal).
pub(crate) fn panel_words(s: &str) -> usize {
    if s.eq_ignore_ascii_case("panel") || s.eq_ignore_ascii_case("panels") { return 0; }
    let lower = s.to_lowercase();
    let code = |c: Option<char>| c.is_some_and(|c| c.is_alphanumeric() || "_-:./#|@".contains(c));
    let mut count = 0;
    let mut from = 0;
    while let Some(k) = lower[from..].find("panel") {
        let at = from + k;
        let mut end = at + "panel".len();
        if lower[end..].starts_with('s') { end += 1; }
        let before = lower[..at].chars().next_back();
        let after = lower[end..].chars().next();
        if !code(before) && !code(after) { count += 1; }
        from = end;
    }
    count
}

fn sources(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() { sources(&p, out); } else if p.extension().is_some_and(|x| x == "rs") { out.push(p); }
    }
}

#[::core::prelude::v1::test]
fn the_literals_are_read_as_rust_reads_them() {
    let src = "let a = \"Close panel\"; // a panel in a comment\n/* panel */ let b = 'x'; let c = r#\"say \"panel\" here\"#;\nfn f<'a>() { g(\"x\\\"panel\\\"\") }";
    let l = literals(src);
    let texts: Vec<&str> = l.iter().map(|(_, s)| s.as_str()).collect();
    assert_eq!(texts, vec!["Close panel", "say \"panel\" here", "x\\\"panel\\\""]);
    assert_eq!(l[1].0, 2);
    assert_eq!(panel_words("Close panel"), 1);
    assert_eq!(panel_words("No panels yet"), 1);
    assert_eq!(panel_words("panel:widget:@x"), 0);
    assert_eq!(panel_words("panels-refresh"), 0);
    assert_eq!(panel_words("panels"), 0);
    assert_eq!(panel_words("ph-panel-more"), 0);
    assert_eq!(panel_words("Widgets"), 0);
}

/// Every "panel" the client says is a workbench panel; the widget screens
/// (`operations/src/panels*`) say none.
#[::core::prelude::v1::test]
fn widget_not_panel() {
    let crates = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let mut files = vec![];
    if let Ok(rd) = std::fs::read_dir(&crates) {
        for e in rd.flatten() { sources(&e.path().join("src"), &mut files); }
    }
    files.sort();
    assert!(files.len() > 100, "the client's sources were not found under {}", crates.display());
    let mut bad = vec![];
    for f in &files {
        let rel = f.strip_prefix(&crates).unwrap_or(f).to_string_lossy().replace('\\', "/");
        // The workbench's own crate: a panel there is always a workbench panel.
        if rel == "operations/src/panels/words.rs" || rel.starts_with("workbench/src/") { continue; }
        let Ok(src) = std::fs::read_to_string(f) else { continue };
        let allow: &[&str] = ALLOW.iter().find(|(p, _)| *p == rel).map(|(_, a)| *a).unwrap_or(&[]);
        for (line, s) in literals(&src.replace("\r\n", "\n")) {
            if panel_words(&s) == 0 { continue; }
            if allow.iter().any(|a| s.contains(a)) { continue; }
            bad.push(format!("{rel}:{line}: \"{}\"", s.chars().take(100).collect::<String>()));
        }
    }
    assert!(bad.is_empty(), "\"panel\" said for something that is not a workbench panel (a widget is a widget; a workbench panel's words go in ALLOW):\n{}", bad.join("\n"));
}
