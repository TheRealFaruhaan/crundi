//! "Bring changes back" (chat.pull): what a pull would bring, and what stays
//! behind. Pure parts; the pull itself is in chats.rs.
//!
//! - A **preview** lists the uncommitted and untracked files of a git chat,
//!   or the files a copy chat changed, each with its size, folded so that it
//!   stays a list a person can read (`fold_rows`).
//! - A **cache** is a folder whose name says it can be made again
//!   (`CACHE_DIRS`): shown as ONE row however many files it holds, and left on
//!   the PC unless it is asked for. Only files the PC made count: a file the
//!   project has (tracked by git, or one that came with the copy) is the
//!   project's work wherever it lies, `build/installer.nsh` included. It is
//!   listed as a file and comes unless the person unticked it.
//! - What **stays behind** is decided by the server (`Leave`): the paths the
//!   person unticked, the caches when it says so, minus the ones they asked
//!   for anyway.
//!
//! Paths are relative to the chat's folder, with `/` between parts. A folder
//! is written with a trailing `/` and stands for everything under it.

use serde_json::{json, Value};
use std::collections::BTreeMap;

/// Folders that are build output, dependencies or caches, at any depth: what
/// a pull leaves on the PC unless told otherwise. The one list (also in
/// specs/workers-protocol.md). A name ending in `.egg-info` counts too.
pub const CACHE_DIRS: &[&str] = &[
    "__pycache__",
    "node_modules",
    "target",
    "build",
    "dist",
    "out",
    ".gradle",
    ".venv",
    "venv",
    ".cache",
    ".next",
    ".nuxt",
    ".svelte-kit",
    ".turbo",
    ".parcel-cache",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    ".tox",
    ".eggs",
];

/// At most this many rows in a preview; what is past it is summed up as `more`.
pub const PREVIEW_ROWS: usize = 1000;
/// With more rows than that, a top-level folder holding more than this many
/// changed files becomes one row.
pub const FOLD_ABOVE: usize = 20;
/// Room for pathspecs on one git command line. Windows allows 32,767
/// characters for the whole line; this leaves a wide margin for the rest of it.
pub const PATHSPEC_BUDGET: usize = 24_000;

fn is_cache_name(name: &str) -> bool {
    CACHE_DIRS.contains(&name) || name.ends_with(".egg-info")
}

/// The cache folder a path is in, as a prefix with a trailing `/`
/// (`web/node_modules/` for `web/node_modules/x/y.js`); None when it is in none.
/// The path's own last part is a file's name, never taken for a folder.
pub fn cache_prefix(path: &str) -> Option<String> {
    let parts: Vec<&str> = path.split('/').collect();
    let dirs = if path.ends_with('/') { parts.len() } else { parts.len().saturating_sub(1) };
    for (i, p) in parts.iter().take(dirs).enumerate() {
        if is_cache_name(p) {
            return Some(format!("{}/", parts[..=i].join("/")));
        }
    }
    None
}

/// Does `entry` (a file path, or a folder with a trailing `/`) cover `path`?
fn covers(entry: &str, path: &str) -> bool {
    if entry.is_empty() {
        return false;
    }
    if let Some(dir) = entry.strip_suffix('/') {
        return path == dir || path.starts_with(entry);
    }
    path == entry
}

/// What a pull leaves on the PC.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Leave {
    /// Paths (files, or folders with a trailing `/`) to leave.
    pub leave: Vec<String>,
    /// Caches are left too...
    pub caches: bool,
    /// ...except these, which were asked for.
    pub take: Vec<String>,
}

impl Leave {
    /// From a `chat.pull` message: `leave`, `take` (lists of paths) and `leaveCaches`.
    pub fn from_msg(v: &Value) -> Leave {
        let list = |k: &str| -> Vec<String> {
            v.get(k)
                .and_then(Value::as_array)
                .map(|a| a.iter().filter_map(Value::as_str).map(clean).filter(|p| !p.is_empty()).take(5000).collect())
                .unwrap_or_default()
        };
        Leave { leave: list("leave"), take: list("take"), caches: v.get("leaveCaches").and_then(Value::as_bool).unwrap_or(false) }
    }

    pub fn is_empty(&self) -> bool {
        self.leave.is_empty() && !self.caches
    }

    /// Is this path left on the PC? `tracked`: the project has the file
    /// (git tracks it, or it came with the copy). Such a file stays only when
    /// it was unticked; it is never left for lying in a folder named like a cache.
    pub fn skips(&self, path: &str, tracked: bool) -> bool {
        if self.leave.iter().any(|e| covers(e, path)) {
            return true;
        }
        if !self.caches || tracked {
            return false;
        }
        match cache_prefix(path) {
            // Asked for: the cache folder itself, a folder above it, or this very file.
            Some(prefix) => !self.take.iter().any(|t| covers(t, path) || t == &prefix),
            None => false,
        }
    }
}

/// A path as the lists use it: `/` between parts, no leading `./` or `/`.
fn clean(p: &str) -> String {
    let p = p.replace('\\', "/");
    let p = p.trim();
    let p = p.strip_prefix("./").unwrap_or(p);
    p.trim_start_matches('/').to_string()
}

/// One changed file: what a pull would bring (or, for `removed`, take away).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub path: String,
    pub size: u64,
    /// "added" | "changed" | "removed"
    pub status: &'static str,
    /// The project has this file: git tracks it (anything but `??`), or it
    /// came with the copy. Only a file that is NOT tracked can be a cache.
    pub tracked: bool,
}

/// The uncommitted work of a git chat, split for the diff: the paths that
/// come, and the TRACKED ones that stay behind. An untracked file that stays
/// is in neither: it is kept out by not being added, and needs no exclude.
pub fn split_changes(entries: &[Entry], leave: &Leave) -> (Vec<String>, Vec<String>) {
    let (mut come, mut left) = (Vec::new(), Vec::new());
    for e in entries {
        if !leave.skips(&e.path, e.tracked) {
            come.push(e.path.clone());
        } else if e.tracked && !left.contains(&e.path) {
            left.push(e.path.clone());
        }
    }
    (come, left)
}

/// The pathspecs of the `git diff` calls that give the uncommitted work
/// without what stays behind: one list per call, their outputs joined.
///
/// - Nothing tracked stays: one call with no pathspec.
/// - A few stay: one call, everything but them (`. :(exclude,literal)<path>`).
/// - More than fit on a command line (`budget` characters): no exclude list
///   at all. The files that DO come are named instead (`:(literal)<path>`),
///   over as many calls as it takes, each within the budget. Nothing is
///   dropped and nothing left behind is sent, however long the lists are.
pub fn diff_pathspecs(come: &[String], left: &[String], budget: usize) -> Vec<Vec<String>> {
    if left.is_empty() {
        return vec![Vec::new()];
    }
    // Each argument, with the quotes and the space a command line puts around it.
    let cost = |a: &String| a.len() + 3;
    let excludes: Vec<String> = left.iter().map(|p| format!(":(exclude,literal){p}")).collect();
    if excludes.iter().map(cost).sum::<usize>() + 4 <= budget {
        let mut one = vec![".".to_string()];
        one.extend(excludes);
        return vec![one];
    }
    let mut calls: Vec<Vec<String>> = Vec::new();
    let (mut cur, mut used) = (Vec::new(), 0usize);
    for p in come {
        let a = format!(":(literal){p}");
        if !cur.is_empty() && used + cost(&a) > budget {
            calls.push(std::mem::take(&mut cur));
            used = 0;
        }
        used += cost(&a);
        cur.push(a);
    }
    if !cur.is_empty() {
        calls.push(cur);
    }
    calls
}

/// The entries of `git status --porcelain=v1 -z --untracked-files=all`.
/// Sizes are left at 0 (the caller looks at the files).
pub fn parse_status(out: &[u8]) -> Vec<Entry> {
    let mut entries = Vec::new();
    let mut fields = out.split(|b| *b == 0).filter(|f| !f.is_empty());
    while let Some(f) = fields.next() {
        if f.len() < 4 {
            continue;
        }
        let (x, y) = (f[0] as char, f[1] as char);
        let path = String::from_utf8_lossy(&f[3..]).into_owned();
        if x == 'R' || x == 'C' || y == 'R' || y == 'C' {
            // A rename: the next field is where it was.
            let from = fields.next().map(|o| String::from_utf8_lossy(o).into_owned());
            entries.push(Entry { path, size: 0, status: "added", tracked: true });
            if x == 'R' || y == 'R' {
                if let Some(from) = from {
                    entries.push(Entry { path: from, size: 0, status: "removed", tracked: true });
                }
            }
            continue;
        }
        let status = if x == '?' || x == 'A' {
            "added"
        } else if x == 'D' || y == 'D' {
            "removed"
        } else {
            "changed"
        };
        // `??` is the one status git gives a file it does not track.
        entries.push(Entry { path, size: 0, status, tracked: x != '?' });
    }
    entries
}

/// The rows of a preview and what did not fit: `(rows, more)`, where `more`
/// is `{files, bytes}` or null.
///
/// A cache folder is one row (`dir`, `cache`, `files`, `size`) holding the
/// files in it that the project does not have; one it does have (`tracked`)
/// is a row of its own, like any other file. With more
/// than `cap` rows, a top-level folder with more than `FOLD_ABOVE` changed
/// files becomes one row; what is still past `cap` (smallest last) is summed
/// up in `more`: it comes with the pull, it is only not listed.
pub fn fold_rows(entries: &[Entry], cap: usize) -> (Vec<Value>, Value) {
    #[derive(Default)]
    struct Dir {
        files: u64,
        size: u64,
        added: bool,
        other: bool,
    }
    let mut caches: BTreeMap<String, Dir> = BTreeMap::new();
    let mut plain: Vec<&Entry> = Vec::new();
    for e in entries {
        match cache_prefix(&e.path).filter(|_| !e.tracked) {
            Some(prefix) => {
                let d = caches.entry(prefix).or_default();
                d.files += 1;
                d.size += e.size;
                if e.status == "added" {
                    d.added = true;
                } else {
                    d.other = true;
                }
            }
            None => plain.push(e),
        }
    }
    let dir_row = |path: &str, d: &Dir, cache: bool| {
        let mut r = json!({"path": path, "dir": true, "files": d.files, "size": d.size,
            "status": if d.added && !d.other { "added" } else { "changed" }});
        if cache {
            r["cache"] = json!(true);
        }
        r
    };
    let mut rows: Vec<Value> = caches.iter().map(|(p, d)| dir_row(p, d, true)).collect();
    let file_row = |e: &Entry| json!({"path": e.path, "size": e.size, "status": e.status});
    if rows.len() + plain.len() <= cap {
        rows.extend(plain.iter().map(|e| file_row(e)));
    } else {
        // Too long to read: the big top-level folders become one row each.
        let mut tops: BTreeMap<String, (Dir, Vec<&Entry>)> = BTreeMap::new();
        let mut loose: Vec<&Entry> = Vec::new();
        for e in plain {
            match e.path.split_once('/') {
                Some((top, _)) => {
                    let t = tops.entry(format!("{top}/")).or_default();
                    t.0.files += 1;
                    t.0.size += e.size;
                    if e.status == "added" {
                        t.0.added = true;
                    } else {
                        t.0.other = true;
                    }
                    t.1.push(e);
                }
                None => loose.push(e),
            }
        }
        for (path, (d, files)) in tops {
            if files.len() > FOLD_ABOVE {
                rows.push(dir_row(&path, &d, false));
            } else {
                loose.extend(files);
            }
        }
        rows.extend(loose.iter().map(|e| file_row(e)));
    }
    let size_of = |r: &Value| r.get("size").and_then(Value::as_u64).unwrap_or(0);
    let files_of = |r: &Value| r.get("files").and_then(Value::as_u64).unwrap_or(1);
    let mut more = Value::Null;
    if rows.len() > cap {
        // The largest are the ones worth seeing.
        rows.sort_by_key(|r| std::cmp::Reverse(size_of(r)));
        let rest = rows.split_off(cap);
        more = json!({"files": rest.iter().map(files_of).sum::<u64>(), "bytes": rest.iter().map(size_of).sum::<u64>()});
    }
    rows.sort_by(|a, b| a["path"].as_str().unwrap_or("").cmp(b["path"].as_str().unwrap_or("")));
    (rows, more)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A file the PC made (untracked), or, for "changed" and "removed", one the project has.
    fn e(path: &str, size: u64, status: &'static str) -> Entry {
        Entry { path: path.into(), size, status, tracked: status != "added" }
    }

    #[test]
    fn a_cache_is_a_folder_by_its_name_at_any_depth() {
        assert_eq!(cache_prefix("node_modules/x/y.js").as_deref(), Some("node_modules/"));
        assert_eq!(cache_prefix("web/node_modules/x/y.js").as_deref(), Some("web/node_modules/"));
        assert_eq!(cache_prefix("src/__pycache__/a.pyc").as_deref(), Some("src/__pycache__/"));
        assert_eq!(cache_prefix("pkg/my_tool.egg-info/PKG-INFO").as_deref(), Some("pkg/my_tool.egg-info/"));
        assert_eq!(cache_prefix(".venv/").as_deref(), Some(".venv/"));
        // A FILE with such a name is a file; so is a name that merely looks alike.
        assert_eq!(cache_prefix("docs/build"), None);
        assert_eq!(cache_prefix("src/targets/a.rs"), None);
        assert_eq!(cache_prefix("notes.txt"), None);
    }

    #[test]
    fn what_stays_behind() {
        let l = Leave::from_msg(&json!({"leave": ["big.deb", "./media/", "x\\y.bin", 7, ""], "leaveCaches": true, "take": ["web/node_modules/"]}));
        assert_eq!(l.leave, ["big.deb", "media/", "x/y.bin"]);
        // What was unticked: the file, the folder and all in it.
        assert!(l.skips("big.deb", false) && l.skips("media/a/b.mov", false) && l.skips("media", false) && l.skips("x/y.bin", false));
        assert!(!l.skips("big.deb.sig", false) && !l.skips("media.txt", false) && !l.skips("src/main.rs", false));
        // Caches stay, except the one asked for.
        assert!(l.skips("node_modules/a.js", false) && l.skips("api/.venv/bin/python", false));
        assert!(!l.skips("web/node_modules/a.js", false));
        // A file the project has is no cache, whatever its folder is called...
        assert!(!l.skips("build/installer.nsh", true) && !l.skips("dist/bundle.js", true) && !l.skips("node_modules/a.js", true));
        // ...while one the PC made there is; and what was unticked stays, tracked or not.
        assert!(l.skips("build/app.exe", false) && l.skips("dist/bundle.js.map", false));
        assert!(l.skips("big.deb", true) && l.skips("media/a/b.mov", true));
        // Without the word, a cache is a folder like any other.
        let plain = Leave::from_msg(&json!({"leave": ["a.txt"]}));
        assert!(!plain.caches && !plain.skips("node_modules/a.js", false) && plain.skips("a.txt", false));
        assert!(Leave::from_msg(&json!({})).is_empty() && !Leave::from_msg(&json!({"leaveCaches": true})).is_empty());
    }

    #[test]
    fn git_status_is_read_entry_by_entry() {
        let out = b"?? new.txt\0 M src/a b.rs\0D  gone.rs\0A  staged.rs\0R  now.rs\0was.rs\0?? .cache/x\0";
        let got = parse_status(out);
        let list: Vec<(&str, &str)> = got.iter().map(|x| (x.path.as_str(), x.status)).collect();
        assert_eq!(
            list,
            [("new.txt", "added"), ("src/a b.rs", "changed"), ("gone.rs", "removed"), ("staged.rs", "added"),
             ("now.rs", "added"), ("was.rs", "removed"), (".cache/x", "added")]
        );
        // Only `??` is a file git does not track.
        let untracked: Vec<&str> = got.iter().filter(|x| !x.tracked).map(|x| x.path.as_str()).collect();
        assert_eq!(untracked, ["new.txt", ".cache/x"]);
        assert!(parse_status(b"").is_empty());
    }

    #[test]
    fn a_tracked_file_in_a_folder_named_like_a_cache_is_the_projects_work() {
        // This repository tracks build/installer.nsh; a project may track dist/bundle.js.
        let out = b" M build/installer.nsh\0 M dist/bundle.js\0?? dist/bundle.js.map\0?? build/app.exe\0?? node_modules/p/i.js\0 D target/kept.toml\0";
        let mut entries = parse_status(out);
        for x in entries.iter_mut() {
            x.size = 10;
        }
        let (rows, more) = fold_rows(&entries, PREVIEW_ROWS);
        assert!(more.is_null());
        let got: Vec<(&str, bool, u64)> = rows.iter().map(|r| (r["path"].as_str().unwrap(), r["cache"] == true, r["files"].as_u64().unwrap_or(0))).collect();
        assert_eq!(
            got,
            [("build/", true, 1), ("build/installer.nsh", false, 0), ("dist/", true, 1), ("dist/bundle.js", false, 0),
             ("node_modules/", true, 1), ("target/kept.toml", false, 0)],
            "the edited tracked files are rows of their own; the cache rows hold only what the PC made"
        );
        // The automatic pull (caches left, nothing unticked): every tracked edit comes.
        let auto = Leave::from_msg(&json!({"leave": [], "leaveCaches": true, "take": []}));
        let (come, left) = split_changes(&entries, &auto);
        assert_eq!(come, ["build/installer.nsh", "dist/bundle.js", "target/kept.toml"]);
        assert!(left.is_empty(), "and nothing needs excluding from the diff: {left:?}");
    }

    #[test]
    fn the_diff_never_outgrows_a_command_line() {
        let auto = Leave::from_msg(&json!({"leave": ["src/secret.rs"], "leaveCaches": true}));
        // 1,500 files in a node_modules git does not ignore, and one tracked file unticked.
        let mut entries: Vec<Entry> = (0..1500).map(|i| e(&format!("web/node_modules/some-package-{i:04}/lib/index.js"), 1, "added")).collect();
        entries.push(e("src/secret.rs", 1, "changed"));
        entries.push(e("src/main.rs", 1, "changed"));
        entries.push(e("notes.txt", 1, "added"));
        let (come, left) = split_changes(&entries, &auto);
        assert_eq!(come, ["src/main.rs", "notes.txt"]);
        assert_eq!(left, ["src/secret.rs"], "untracked files that stay need no exclude: they are never added");
        let calls = diff_pathspecs(&come, &left, PATHSPEC_BUDGET);
        assert_eq!(calls, [vec![".".to_string(), ":(exclude,literal)src/secret.rs".to_string()]]);

        // Nothing tracked stays: the plain diff.
        assert_eq!(diff_pathspecs(&come, &[], PATHSPEC_BUDGET), [Vec::<String>::new()]);

        // 2,000 tracked files unticked one by one (or a folder of them): too long to exclude.
        let left: Vec<String> = (0..2000).map(|i| format!("docs/reference/generated/page-{i:04}.md")).collect();
        let come: Vec<String> = (0..3000).map(|i| format!("src/modules/feature-{i:04}/implementation.rs")).collect();
        let calls = diff_pathspecs(&come, &left, PATHSPEC_BUDGET);
        assert!(calls.len() > 1, "{}", calls.len());
        let line = |c: &Vec<String>| c.iter().map(|a| a.len() + 3).sum::<usize>() + "git diff --binary HEAD -- ".len();
        assert!(calls.iter().all(|c| line(c) < 32_767 && line(c) <= PATHSPEC_BUDGET + 30), "every call fits Windows' 32,767 characters");
        let named: Vec<String> = calls.iter().flatten().map(|a| a.strip_prefix(":(literal)").expect("only files that come are named").to_string()).collect();
        assert_eq!(named, come, "each file that comes is named once, in order; none that stays is");
        // Nothing comes and too much stays: no call at all.
        assert!(diff_pathspecs(&[], &left, PATHSPEC_BUDGET).is_empty());
    }

    #[test]
    fn a_preview_is_a_list_a_person_can_read() {
        // A cache folder is one row, however much is in it.
        let mut entries = vec![e("notes.txt", 10, "changed"), e("big.deb", 141 * 1024 * 1024, "added")];
        for i in 0..5000 {
            entries.push(e(&format!("node_modules/p{i}/index.js"), 100, "added"));
        }
        let (rows, more) = fold_rows(&entries, PREVIEW_ROWS);
        assert!(more.is_null());
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[1], json!({"path": "node_modules/", "dir": true, "cache": true, "files": 5000, "size": 500000, "status": "added"}));
        assert_eq!(rows[0]["path"], "big.deb");
        assert_eq!(rows[2], json!({"path": "notes.txt", "size": 10, "status": "changed"}));

        // A long list: the big top-level folders become one row; small ones and loose files stay.
        let mut many = vec![e("readme.md", 5, "changed")];
        for i in 0..3000 {
            many.push(e(&format!("assets/img{i}.png"), 1000, "added"));
        }
        for i in 0..5 {
            many.push(e(&format!("src/m{i}.rs"), 50, "changed"));
        }
        let (rows, more) = fold_rows(&many, PREVIEW_ROWS);
        assert!(more.is_null());
        let paths: Vec<&str> = rows.iter().map(|r| r["path"].as_str().unwrap()).collect();
        assert_eq!(paths, ["assets/", "readme.md", "src/m0.rs", "src/m1.rs", "src/m2.rs", "src/m3.rs", "src/m4.rs"]);
        assert_eq!(rows[0], json!({"path": "assets/", "dir": true, "files": 3000, "size": 3_000_000, "status": "added"}));

        // Still too long: the smallest are summed up, not listed.
        let loose: Vec<Entry> = (0..30).map(|i| e(&format!("f{i:02}.txt"), i as u64, "added")).collect();
        let (rows, more) = fold_rows(&loose, 10);
        assert_eq!(rows.len(), 10);
        assert_eq!(rows[0]["path"], "f20.txt");
        assert_eq!(more, json!({"files": 20, "bytes": (0..20u64).sum::<u64>()}));
    }
}
