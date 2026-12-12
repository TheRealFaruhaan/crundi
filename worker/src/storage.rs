//! What Crundi keeps on this PC, and cleaning it up (`storage.scan`,
//! `storage.clean`; specs/workers-protocol.md, "Storage").
//!
//! Only what Crundi itself made under the work folder is ever looked at or
//! removed. The copies are known by their NAMES, as chats.rs and jobs.rs
//! make them, at the top level of the work folder:
//!
//!   `<project>`               the shared git clone (jobs check out in it,
//!                             git chats are worktrees of it)   `clone:<project>`
//!   `<project>@copy`          the jobs' copy of a non-git project `jobs:<project>`
//!   `<project>@<chat>`        a git chat's worktree              `chat:<chat>`
//!   `<project>@copy-<chat>`   a copy chat's folder               `chat:<chat>`
//!
//! and its own files are in `.crundi-chats/` and `.crundi-jobs/`. Anything
//! else in the work folder is not Crundi's: not measured, never removed.
//!
//! The files the server sent a chat (give.rs: `.crundi-chats/<chat>.files/`)
//! are counted with that chat's copy (`given` says how much of it they are)
//! and go with it. They are never "work": they came from the server.
//!
//! A cleanup names copies by those ids, never by a path: the folder removed
//! is always one this module found itself, directly in the work folder, and
//! a symlink is removed as a link, never followed.
//!
//! Sizes are file lengths (what a listing shows), not disk blocks.

use crate::bring::CACHE_DIRS;
use crate::jobs::valid_name;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// A scan stops after this many files and folders, or this long, and says
/// `partial: true`.
pub const SCAN_MAX_ENTRIES: u64 = 400_000;
pub const SCAN_MAX_MS: u64 = 20_000;
/// A temporary file younger than this may belong to something under way.
const TEMP_MIN_AGE_MS: u64 = 10 * 60 * 1000;
/// A copy chat of an older PC app: how much of it is read to compare its
/// files with what it began with, before the answer is "unknown".
const COMPARE_MAX_BYTES: u64 = 256 * 1024 * 1024;
/// `git status` in a huge tree: how long before the answer is "unknown".
const GIT_STATUS_MS: u64 = 5_000;
/// The worker's own file in a copy folder (jobfiles.rs): it is rewritten by
/// pulls, so it says nothing about the chat's work.
const MANIFEST_CACHE: &str = crate::jobfiles::MANIFEST_CACHE;

pub struct Limits {
    pub max_entries: u64,
    pub max_ms: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Limits { max_entries: SCAN_MAX_ENTRIES, max_ms: SCAN_MAX_MS }
    }
}

/// What is in use right now: the folders a running chat, terminal or job
/// has, and the ids of chats and jobs that are being prepared or run.
#[derive(Default, Clone)]
pub struct InUse {
    pub dirs: Vec<PathBuf>,
    pub chats: Vec<String>,
    pub jobs: Vec<String>,
}

/// A folder Crundi made in the work folder.
#[derive(Clone, Debug, PartialEq)]
pub struct Copy {
    pub id: String,
    /// "chat" | "clone" | "jobs"
    pub kind: &'static str,
    pub project: String,
    /// The chat's id (kind "chat"), else "".
    pub chat: String,
    /// "git" | "copy"
    pub source: &'static str,
    pub path: PathBuf,
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn mtime_ms(md: &std::fs::Metadata) -> u64 {
    md.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn is_cache_name(name: &str) -> bool {
    CACHE_DIRS.contains(&name) || name.ends_with(".egg-info")
}

/// A link of any kind (a symlink; on Windows a junction or other reparse
/// point too): never followed, never measured.
fn is_link(md: &std::fs::Metadata) -> bool {
    if md.file_type().is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if md.file_attributes() & 0x400 != 0 {
            return true;
        }
    }
    false
}

/// Where the note of a chat's last complete pull is kept (chats.rs writes it).
pub fn pulled_path(work_dir: &Path, chat: &str) -> PathBuf {
    work_dir.join(".crundi-chats").join(format!("{chat}.pulled.json"))
}

fn chat_file(work_dir: &Path, chat: &str, ext: &str) -> PathBuf {
    work_dir.join(".crundi-chats").join(format!("{chat}.{ext}"))
}

/// A folder `<project>@<chat>` whose `.git` is gone (a removal that stopped
/// half-way) is still that chat's when the chat's own record says so.
fn meta_says_git(work_dir: &Path, chat: &str, project: &str) -> bool {
    read_json(&chat_file(work_dir, chat, "json")).is_some_and(|m| m.get("source").and_then(Value::as_str) == Some("git") && m.get("project").and_then(Value::as_str) == Some(project))
}

/// The copies in the work folder, by name. Top level only; a link there is
/// not Crundi's.
pub fn copies(work_dir: &Path) -> Vec<Copy> {
    let mut out = Vec::new();
    let Ok(rd) = std::fs::read_dir(work_dir) else { return out };
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let path = e.path();
        let Ok(md) = std::fs::symlink_metadata(&path) else { continue };
        if is_link(&md) || !md.is_dir() {
            continue;
        }
        let copy = match name.rsplit_once('@') {
            Some((project, rest)) if valid_name(project) => {
                if rest == "copy" {
                    Some(Copy { id: format!("jobs:{project}"), kind: "jobs", project: project.into(), chat: String::new(), source: "copy", path })
                } else if let Some(chat) = rest.strip_prefix("copy-").filter(|c| valid_name(c)) {
                    Some(Copy { id: format!("chat:{chat}"), kind: "chat", project: project.into(), chat: chat.into(), source: "copy", path })
                } else if valid_name(rest) && (path.join(".git").exists() || meta_says_git(work_dir, rest, project)) {
                    Some(Copy { id: format!("chat:{rest}"), kind: "chat", project: project.into(), chat: rest.into(), source: "git", path })
                } else {
                    None
                }
            }
            None if valid_name(&name) && path.join(".git").exists() => {
                Some(Copy { id: format!("clone:{name}"), kind: "clone", project: name.clone(), chat: String::new(), source: "git", path })
            }
            _ => None,
        };
        if let Some(c) = copy {
            out.push(c);
        }
    }
    out.sort_by(|a, b| (a.project.as_str(), a.kind, a.id.as_str()).cmp(&(b.project.as_str(), b.kind, b.id.as_str())));
    out
}

/// The bound of one scan, shared by every folder it walks.
struct Walk {
    entries: u64,
    max_entries: u64,
    deadline: Instant,
    partial: bool,
}

impl Walk {
    fn new(l: &Limits) -> Walk {
        Walk { entries: 0, max_entries: l.max_entries, deadline: Instant::now() + Duration::from_millis(l.max_ms), partial: false }
    }

    /// Count one more entry; false when the scan has to stop.
    fn step(&mut self) -> bool {
        if self.partial {
            return false;
        }
        self.entries += 1;
        if self.entries > self.max_entries || (self.entries % 512 == 0 && Instant::now() >= self.deadline) {
            self.partial = true;
            return false;
        }
        true
    }
}

#[derive(Default, Clone, Debug)]
pub struct Size {
    pub bytes: u64,
    pub files: u64,
    /// Of `bytes`: what is in cache folders (CACHE_DIRS) that are not the
    /// project's own, at any depth. It can be made again.
    pub cache_bytes: u64,
    /// The newest change outside caches, `.git` and the worker's own file (ms).
    pub newest: u64,
    /// The cache folders found, topmost only (relative, `/` between parts).
    pub caches: Vec<String>,
    /// The state of everything that is not a cache: see `print()`.
    print_sum: u128,
    print_n: u64,
    /// Every file and link that is not in a cache: (path, length, change time
    /// in ns, and for a link where it points). Only kept when asked for
    /// (`Ctx::list`).
    pub list: Vec<(String, u64, u128, Option<String>)>,
}

impl Size {
    /// One line that stands for every file and link outside the caches: its
    /// path, its length, its change time and (on unix) its mode, which is
    /// where git keeps "may be run". Two prints are equal only when no such
    /// file was added, removed, renamed, written or given another mode (a
    /// file written with the same length AND the same change time is the
    /// one thing it cannot see). The order files are met in does not matter.
    pub fn print(&self) -> String {
        format!("{:x}-{:032x}", self.print_n, self.print_sum)
    }

    fn note(&mut self, rel: &str, len: u64, mtime: u128, mode: u32, link: Option<&str>) {
        let mut h = Sha256::new();
        h.update(rel.as_bytes());
        h.update([0u8]);
        h.update(len.to_le_bytes());
        h.update(mtime.to_le_bytes());
        h.update(mode.to_le_bytes());
        if let Some(t) = link {
            h.update([1u8]);
            h.update(t.as_bytes());
        }
        let d = h.finalize();
        let mut b = [0u8; 16];
        b.copy_from_slice(&d[..16]);
        self.print_sum = self.print_sum.wrapping_add(u128::from_le_bytes(b));
        self.print_n += 1;
    }
}

/// The permission bits (unix); nothing elsewhere.
fn mode_of(md: &std::fs::Metadata) -> u32 {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        md.permissions().mode() & 0o7777
    }
    #[cfg(not(unix))]
    {
        let _ = md;
        0
    }
}

fn mtime_ns(md: &std::fs::Metadata) -> u128 {
    md.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_nanos()).unwrap_or(0)
}

/// The folders with a cache NAME that the project itself has files in (git
/// tracks something under them, or they came with the copy). Those are the
/// project's: their files are work like any other, and they are never
/// cleared. bring.rs draws the same line for what a pull leaves behind.
enum Owned {
    /// Nobody can say (git could not be asked, nothing lists what the copy
    /// began with): every such folder counts as the project's.
    All,
    None,
    Dirs(HashSet<String>),
}

impl Owned {
    fn has(&self, rel: &str) -> bool {
        match self {
            Owned::All => true,
            Owned::None => false,
            Owned::Dirs(d) => d.contains(&rel.to_lowercase()),
        }
    }
}

fn cache_ancestors(path: &str, into: &mut HashSet<String>) {
    let parts: Vec<&str> = path.split('/').collect();
    for i in 0..parts.len().saturating_sub(1) {
        // Without regard to case: on Windows and macOS `Build` in git's list
        // and `build` on disk are one folder, and taking a folder for the
        // project's when it is not only keeps it from being cleared.
        if is_cache_name(&parts[i].to_lowercase()) {
            into.insert(parts[..=i].join("/").to_lowercase());
        }
    }
}

fn owned_dirs(work_dir: &Path, c: &Copy) -> Owned {
    let mut set = HashSet::new();
    if c.source == "git" {
        let Some(out) = git_out(&c.path, &["ls-files", "-z"], GIT_STATUS_MS) else { return Owned::All };
        for f in out.split(|b| *b == 0).filter(|f| !f.is_empty()) {
            cache_ancestors(&String::from_utf8_lossy(f), &mut set);
        }
        return Owned::Dirs(set);
    }
    if c.kind != "chat" {
        return Owned::None;
    }
    match read_json(&chat_file(work_dir, &c.chat, "base.json")) {
        Some(Value::Object(m)) => {
            for k in m.keys() {
                cache_ancestors(k, &mut set);
            }
            Owned::Dirs(set)
        }
        _ => Owned::All,
    }
}

/// How a folder is walked.
struct Ctx<'a> {
    owned: &'a Owned,
    /// Go into the cache folders too (to size them). Without it they are
    /// only named: enough for a state print.
    sizes: bool,
    /// Keep `Size::list`.
    list: bool,
}

/// Measure a folder: file lengths, links never followed and not counted in
/// the size (a link outside the caches is part of the state print: git
/// keeps links, and a new one is work).
fn measure(dir: &Path, rel: &str, in_cache: bool, in_git: bool, cx: &Ctx, w: &mut Walk, out: &mut Size) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        if !w.step() {
            return;
        }
        let path = e.path();
        let Ok(md) = std::fs::symlink_metadata(&path) else { continue };
        let name = e.file_name().to_string_lossy().into_owned();
        let child = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
        if is_link(&md) {
            if !in_cache && !in_git {
                let target = std::fs::read_link(&path).map(|t| t.to_string_lossy().into_owned()).unwrap_or_default();
                out.note(&child, 0, mtime_ns(&md), 0, Some(&target));
                if cx.list {
                    out.list.push((child, target.len() as u64, mtime_ns(&md), Some(target)));
                }
            }
            continue;
        }
        if md.is_dir() {
            let cache = !in_cache && !in_git && is_cache_name(&name) && !cx.owned.has(&child);
            if cache {
                out.caches.push(child.clone());
                if !cx.sizes {
                    continue;
                }
            }
            measure(&path, &child, in_cache || cache, in_git || name == ".git", cx, w, out);
        } else {
            let len = md.len();
            out.bytes += len;
            out.files += 1;
            if in_cache {
                out.cache_bytes += len;
            } else if !in_git && name != MANIFEST_CACHE && name != ".git" {
                out.newest = out.newest.max(mtime_ms(&md));
                out.note(&child, len, mtime_ns(&md), mode_of(&md), None);
                if cx.list {
                    out.list.push((child, len, mtime_ns(&md), None));
                }
            }
        }
    }
}

/// Measure one copy: its sizes, its caches and its state print.
fn measure_copy(work_dir: &Path, c: &Copy, sizes: bool, w: &mut Walk) -> (Size, Owned) {
    let owned = owned_dirs(work_dir, c);
    let mut size = Size::default();
    // The list is only compared where nothing better says what the folder held.
    let list = c.kind == "chat" && c.source == "copy" && !has_print(&read_json(&pulled_path(work_dir, &c.chat)));
    measure(&c.path, "", false, false, &Ctx { owned: &owned, sizes, list }, w, &mut size);
    (size, owned)
}

fn has_print(note: &Option<Value>) -> bool {
    note.as_ref().and_then(|n| n.get("print")).and_then(Value::as_str).is_some_and(|p| !p.is_empty())
}

/// The state of a chat's folder now, for the note of a pull (chats.rs):
/// `(print, commit)`. None when the folder is not there or could not be
/// walked to its end within the scan's bounds (then nothing is noted, and
/// the folder counts as "may hold work").
pub fn state_of(work_dir: &Path, chat: &str) -> Option<(String, String)> {
    let c = copies(work_dir).into_iter().find(|c| c.kind == "chat" && c.chat == chat)?;
    let mut w = Walk::new(&Limits::default());
    let (size, _) = measure_copy(work_dir, &c, false, &mut w);
    if w.partial {
        return None;
    }
    let head = if c.source == "git" {
        let o = git_out(&c.path, &["rev-parse", "HEAD"], GIT_STATUS_MS)?;
        String::from_utf8_lossy(&o).trim().to_string()
    } else {
        String::new()
    };
    Some((size.print(), head))
}

/// Where the state of a project's jobs' copy is noted when the server has
/// just brought it up to date (jobs.rs).
pub fn jobs_copy_note(work_dir: &Path, project: &str) -> PathBuf {
    work_dir.join(".crundi-jobs").join(format!("{project}.copy.json"))
}

/// Note the state of the jobs' copy of `project` as the server just made it.
pub fn note_jobs_copy(work_dir: &Path, project: &str) {
    let Some(c) = copies(work_dir).into_iter().find(|c| c.kind == "jobs" && c.project == project) else { return };
    let mut w = Walk::new(&Limits::default());
    let (size, _) = measure_copy(work_dir, &c, false, &mut w);
    let p = jobs_copy_note(work_dir, project);
    if w.partial {
        let _ = std::fs::remove_file(p);
        return;
    }
    let _ = std::fs::create_dir_all(work_dir.join(".crundi-jobs"));
    let _ = std::fs::write(p, json!({"at": now_ms(), "print": size.print()}).to_string());
}

/// Run git in `dir`, giving up after `ms`. None: git is not there, failed, or
/// took too long.
fn git_out(dir: &Path, args: &[&str], ms: u64) -> Option<Vec<u8>> {
    let git = crate::util::find_program("git")?;
    let mut c = std::process::Command::new(git);
    c.args(args)
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let mut child = c.spawn().ok()?;
    let mut stdout = child.stdout.take()?;
    let reader = std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = std::io::Read::read_to_end(&mut stdout, &mut buf);
        buf
    });
    let end = Instant::now() + Duration::from_millis(ms);
    loop {
        match child.try_wait() {
            Ok(Some(st)) => {
                let out = reader.join().ok()?;
                return st.success().then_some(out);
            }
            Ok(None) if Instant::now() < end => std::thread::sleep(Duration::from_millis(15)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = reader.join();
                return None;
            }
        }
    }
}

fn read_json(p: &Path) -> Option<Value> {
    serde_json::from_slice(&std::fs::read(p).ok()?).ok()
}

/// Does the copy hold work that the server does not have? ("yes" | "no" |
/// "unknown", why, and a git chat's commit.) Unknown counts as "may hold work".
///
/// A chat's folder: chats.rs notes its state (`<chat>.pulled.json`: the
/// state print, the commit, how many chosen paths stayed here) when the
/// folder is made, and again each time the SERVER says it has taken a pull
/// in (`chat.pulled`). The folder holds no work when it is in exactly that
/// state: the same commit, and no file outside the caches added, removed,
/// renamed or written since. File dates alone decide nothing.
///
/// With no such note (a chat made by an older PC app): a git chat still at
/// the commit it began at with nothing uncommitted, or a copy chat whose
/// files are those it began with, never had any work.
///
/// The shared clone: git is asked (changed files, commits that are on no
/// branch the server or GitHub gave it). The jobs' copy: its state when the
/// server last brought it up to date (jobs.rs notes it).
fn work_of(work_dir: &Path, c: &Copy, size: &Size, owned: &Owned, partial: bool) -> (&'static str, String, String) {
    if partial {
        return ("unknown", "the scan stopped before it had seen all of this folder".into(), String::new());
    }
    if c.kind == "clone" {
        let Some(st) = git_out(&c.path, &["status", "--porcelain", "--untracked-files=normal"], GIT_STATUS_MS) else {
            return ("unknown", "git could not be asked about this folder".into(), String::new());
        };
        // A clone that only chats use is made with `--no-checkout` (jobs.rs)
        // and never has files of its own: git then lists every file of the
        // project as removed, which is no work. In such a clone (no index,
        // or nothing in its folder but `.git`) a file that is merely gone
        // is passed over; anything else git lists is work, a change or a
        // new file that was staged included.
        let no_checkout = !c.path.join(".git").join("index").exists()
            || std::fs::read_dir(&c.path).map(|rd| rd.flatten().all(|e| e.file_name() == ".git")).unwrap_or(false);
        if status_has_work(&st, owned, no_checkout) {
            return ("yes", "files were made or changed in the clone itself".into(), String::new());
        }
        // A stash is work that is nowhere else, unless it is one of the
        // worker's own: `chat.sync` keeps what it resets as "crundi-sync
        // <req>", a backup of work the server already has (chats.rs).
        match git_out(&c.path, &["stash", "list", "--format=%gs"], GIT_STATUS_MS) {
            Some(o) if String::from_utf8_lossy(&o).lines().all(|l| l.trim().is_empty() || stash_is_the_workers(l)) => {}
            Some(_) => return ("yes", "a stash was made here that is nowhere else".into(), String::new()),
            None => return ("unknown", "git could not be asked about this folder".into(), String::new()),
        }
        // Commits on its HEAD, or on a branch on this PC, that neither
        // GitHub nor the server gave it. The branch of a chat that still
        // has its folder (`pc/<chat>`) is judged with that chat, not here;
        // one whose chat's folder is gone, or that was made by hand under
        // that name, has nobody else to speak for it and counts.
        let mut args: Vec<String> = ["rev-list", "-n", "1", "HEAD"].iter().map(|a| a.to_string()).collect();
        args.extend(copies(work_dir).into_iter().filter(|o| o.kind == "chat" && o.source == "git" && o.project == c.project).map(|o| format!("--exclude=pc/{}", o.chat)));
        args.extend(["--branches", "--not", "--remotes", "--glob=refs/crundi-bundle/*"].iter().map(|a| a.to_string()));
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        return match git_out(&c.path, &args, GIT_STATUS_MS) {
            Some(o) if o.iter().all(|b| b.is_ascii_whitespace()) => ("no", String::new(), String::new()),
            Some(_) => ("yes", "commits were made on this PC, on the clone's own branch or one made here, that neither the server nor GitHub has".into(), String::new()),
            None => ("unknown", "git could not be asked about this folder".into(), String::new()),
        };
    }
    if c.kind == "jobs" {
        return match read_json(&jobs_copy_note(work_dir, &c.project)).and_then(|n| n.get("print").and_then(Value::as_str).map(str::to_string)) {
            Some(p) if p == size.print() => ("no", String::new(), String::new()),
            Some(_) => ("yes", "files were made or changed here since the server last copied the project".into(), String::new()),
            None => ("unknown", "nothing says what this folder held when the server last copied the project".into(), String::new()),
        };
    }
    let note = read_json(&pulled_path(work_dir, &c.chat));
    let head = if c.source == "git" {
        match git_out(&c.path, &["rev-parse", "HEAD"], GIT_STATUS_MS).map(|o| String::from_utf8_lossy(&o).trim().to_string()).filter(|h| !h.is_empty()) {
            Some(h) => h,
            None => return ("unknown", "git could not be asked about this folder".into(), String::new()),
        }
    } else {
        String::new()
    };
    if has_print(&note) {
        let n = note.unwrap_or(Value::Null);
        let since = if n.get("start").and_then(Value::as_bool) == Some(true) { "since the chat began" } else { "since the server last took its work in" };
        if n.get("left").and_then(Value::as_u64).unwrap_or(0) > 0 {
            return ("yes", "files were left on this PC when its work was last brought back".into(), head);
        }
        if c.source == "git" && n.get("head").and_then(Value::as_str) != Some(head.as_str()) {
            return ("yes", format!("commits were made {since}"), head);
        }
        if n.get("print").and_then(Value::as_str) != Some(size.print().as_str()) {
            return ("yes", format!("files were changed, added or removed {since}"), head);
        }
        return ("no", String::new(), head);
    }
    if c.source == "git" {
        let base = read_json(&chat_file(work_dir, &c.chat, "json")).and_then(|m| m.get("base").and_then(Value::as_str).map(str::to_string)).unwrap_or_default();
        if base != head {
            return ("yes", "commits that were never brought back".into(), head);
        }
        return match git_out(&c.path, &["status", "--porcelain", "--untracked-files=normal"], GIT_STATUS_MS) {
            Some(o) if !status_has_work(&o, owned, false) => ("no", String::new(), head),
            Some(_) => ("yes", "changes that were never brought back".into(), head),
            None => ("unknown", "git status took too long here".into(), head),
        };
    }
    // A copy chat of an older PC app: against the list of what it began with.
    let base_path = chat_file(work_dir, &c.chat, "base.json");
    let (Some(Value::Object(base)), Ok(md)) = (read_json(&base_path), std::fs::metadata(&base_path)) else {
        return ("unknown", "nothing says what this folder held when its chat began".into(), String::new());
    };
    let began = mtime_ms(&md);
    // What the worker last hashed here (jobfiles.rs): a file that still has
    // that length and change time need not be read again.
    let hashed = read_json(&c.path.join(MANIFEST_CACHE)).and_then(|m| m.get("files").cloned()).unwrap_or(Value::Null);
    let mut seen = 0usize;
    let mut read = 0u64;
    for (rel, len, mt, link) in &size.list {
        let Some(b) = base.get(rel) else {
            return ("yes", "files were added that were never brought back".into(), String::new());
        };
        seen += 1;
        if b.get(0).and_then(Value::as_u64) != Some(*len) || (*mt / 1_000_000) as u64 > began {
            return ("yes", "files were changed that were never brought back".into(), String::new());
        }
        // The same length and no newer date: its content decides (a file
        // put back with an old date, by an archive or `cp -p`).
        let known = hashed.get(rel).filter(|h| h.get(0).and_then(Value::as_u64) == Some(*len) && h.get(1).and_then(Value::as_u64).map(u128::from) == Some(*mt));
        let sha = match (link, known.and_then(|h| h.get(2)).and_then(Value::as_str)) {
            (Some(target), _) => format!("{:x}", Sha256::digest(target.as_bytes())),
            (None, Some(h)) => h.to_string(),
            (None, None) => {
                read += *len;
                if read > COMPARE_MAX_BYTES {
                    return ("unknown", "there is too much here to compare with what its chat began with".into(), String::new());
                }
                match crate::jobfiles::sha256_file(&join_rel(&c.path, rel)) {
                    Ok(h) => h,
                    Err(_) => return ("unknown", "a file here could not be read to compare it".into(), String::new()),
                }
            }
        };
        if b.get(1).and_then(Value::as_str) != Some(sha.as_str()) {
            return ("yes", "files were changed that were never brought back".into(), String::new());
        }
    }
    if seen < base.len() {
        return ("yes", "files it began with are gone, and that was never brought back".into(), String::new());
    }
    ("no", String::new(), String::new())
}

/// Does `git status --porcelain` list anything that is work? An untracked
/// cache folder that is not the project's own (node_modules, target: what a
/// pull leaves on the PC) is not; anything else is, a file in a cache-named
/// folder the project has files in included. `no_checkout`: a clone with
/// no checkout, where every tracked file reads as removed.
fn status_has_work(out: &[u8], owned: &Owned, no_checkout: bool) -> bool {
    String::from_utf8_lossy(out).lines().any(|l| {
        let l = l.trim_end();
        if l.len() < 4 {
            return false;
        }
        let (st, path) = l.split_at(3);
        let path = path.trim_matches('"');
        // Only a file that is merely gone ("D " with no index, " D" with
        // one): a line that says more (a staged change "MD", a staged new
        // file "AD", a rename) is work.
        if no_checkout && (st == "D  " || st == " D ") {
            return false;
        }
        if st.starts_with("??") {
            if let Some(prefix) = crate::bring::cache_prefix(path) {
                if !owned.has(prefix.trim_end_matches('/')) {
                    return false;
                }
            }
        }
        true
    })
}

/// Does this stash line (`git stash list --format=%gs`: "On <branch>:
/// <message>") name one of the worker's own stashes?
fn stash_is_the_workers(line: &str) -> bool {
    line.split_once(": ").is_some_and(|(_, message)| message.starts_with("crundi-sync"))
}

/// A path as the file system has it. What is not there (a folder that was
/// removed) is resolved up to its nearest parent that is, and the rest is put
/// back, so it still reads as inside the folder it was in.
fn real_path(p: &Path) -> PathBuf {
    let mut rest: Vec<std::ffi::OsString> = Vec::new();
    let mut cur = p.to_path_buf();
    loop {
        if let Ok(real) = std::fs::canonicalize(&cur) {
            let mut out = crate::info::plain_path(&real);
            for part in rest.iter().rev() {
                out.push(part);
            }
            return out;
        }
        match (cur.file_name().map(|n| n.to_os_string()), cur.parent().map(Path::to_path_buf)) {
            (Some(name), Some(parent)) if !parent.as_os_str().is_empty() => {
                rest.push(name);
                cur = parent;
            }
            _ => return p.to_path_buf(),
        }
    }
}

/// Is `dir` the folder `root`, or inside it? Both are resolved first: a
/// terminal's folder is named by the server and may spell the same place
/// another way (a link in the path, Windows' `\\?\` form). On Windows, where
/// names compare without their case, so do these.
fn under(dir: &Path, root: &Path) -> bool {
    let (d, r) = (real_path(dir), real_path(root));
    #[cfg(windows)]
    let (d, r) = (PathBuf::from(d.to_string_lossy().to_lowercase()), PathBuf::from(r.to_string_lossy().to_lowercase()));
    d == r || d.starts_with(&r)
}

/// `rel` (its parts joined by `/`, as this module keeps them) under `base`,
/// part by part: a Windows path in its `\\?\` form takes no `/`.
fn join_rel(base: &Path, rel: &str) -> PathBuf {
    rel.split('/').filter(|p| !p.is_empty()).fold(base.to_path_buf(), |p, part| p.join(part))
}

/// Is the copy in use? A running chat, terminal or job has its folder (or
/// one inside it), its chat is being prepared, or (the shared clone) a chat
/// that is running is a worktree of it.
fn in_use(c: &Copy, all: &[Copy], u: &InUse) -> bool {
    if c.kind == "chat" && u.chats.iter().any(|x| x == &c.chat) {
        return true;
    }
    if u.dirs.iter().any(|d| under(d, &c.path)) {
        return true;
    }
    c.kind == "clone" && all.iter().any(|o| o.kind == "chat" && o.source == "git" && o.project == c.project && in_use(o, &[], u))
}

/// The worker's own files: `(id, what, files)`. Records of chats that still
/// have a folder are not in it (they go with the folder).
fn temp_lines(work_dir: &Path, copies: &[Copy], u: &InUse) -> Vec<(&'static str, &'static str, Vec<PathBuf>)> {
    let mut pieces = Vec::new();
    let mut spools = Vec::new();
    let mut records = Vec::new();
    let mut given = Vec::new();
    let mut jobs = Vec::new();
    let has_copy = |chat: &str| copies.iter().any(|c| c.chat == chat);
    let busy_chat = |stem: &str| u.chats.iter().any(|c| stem == c || stem.starts_with(&format!("{c}-")) || stem.starts_with(&format!("{c}.")));
    if let Ok(rd) = std::fs::read_dir(work_dir.join(".crundi-chats")) {
        for e in rd.flatten() {
            let path = e.path();
            let Ok(md) = std::fs::symlink_metadata(&path) else { continue };
            let name = e.file_name().to_string_lossy().into_owned();
            let stem = name.split('.').next().unwrap_or("").to_string();
            // What the server sent a chat whose folder is gone (with a folder, it is counted with it).
            if md.is_dir() && !is_link(&md) && name == format!("{stem}.files") {
                if !busy_chat(&stem) && !has_copy(&stem) {
                    given.push(path);
                }
                continue;
            }
            if is_link(&md) || !md.is_file() {
                continue;
            }
            if busy_chat(&stem) {
                continue;
            }
            let ext = name.rsplit('.').next().unwrap_or("");
            if matches!(ext, "bundle" | "tar" | "paths") {
                pieces.push(path);
            } else if ext == "json" && !name.ends_with(".mcp.json") {
                if !has_copy(&stem) {
                    records.push(path);
                }
            } else {
                spools.push(path);
            }
        }
    }
    if let Ok(rd) = std::fs::read_dir(work_dir.join(".crundi-jobs")) {
        for e in rd.flatten() {
            let path = e.path();
            let Ok(md) = std::fs::symlink_metadata(&path) else { continue };
            if is_link(&md) || !md.is_file() {
                continue;
            }
            let name = e.file_name().to_string_lossy().into_owned();
            let stem = name.split('.').next().unwrap_or("");
            if u.jobs.iter().any(|j| j == stem) {
                continue;
            }
            // The note of a jobs' copy that is still there goes with the copy.
            if let Some(project) = name.strip_suffix(".copy.json") {
                if copies.iter().any(|c| c.kind == "jobs" && c.project == project) {
                    continue;
                }
            }
            jobs.push(path);
        }
    }
    vec![
        ("temp:pieces", "bundles and tars of pulls and uploads", pieces),
        ("temp:spools", "output spools and tool settings of chats that have ended", spools),
        ("temp:records", "records of chats whose folder is gone", records),
        ("temp:given", "files the server sent to chats whose folder is gone", given),
        ("temp:jobs", "logs, results and received files of jobs that have ended", jobs),
    ]
}

fn sum_files(files: &[PathBuf]) -> (u64, u64) {
    fn add(p: &Path, depth: u32, b: &mut u64, n: &mut u64) {
        let Ok(md) = std::fs::symlink_metadata(p) else { return };
        // A folder (what the server sent a chat): the files in it.
        if md.is_dir() && !is_link(&md) {
            if depth < 8 {
                for e in std::fs::read_dir(p).into_iter().flatten().flatten() {
                    add(&e.path(), depth + 1, b, n);
                }
            }
            return;
        }
        *b += md.len();
        *n += 1;
    }
    let (mut b, mut n) = (0, 0);
    for p in files {
        add(p, 0, &mut b, &mut n);
    }
    (b, n)
}

/// The storage report (see the module's head and specs/workers-protocol.md).
pub fn scan(work_dir: &Path, u: &InUse, limits: &Limits) -> Value {
    let started = Instant::now();
    let all = copies(work_dir);
    let mut w = Walk::new(limits);
    let mut total = 0u64;
    let mut rows = Vec::new();
    for c in &all {
        let (size, owned) = measure_copy(work_dir, c, true, &mut w);
        // Cut short here, or before it was reached: what is known of it is not all of it.
        let cut = w.partial;
        // Only cache folders that are not the project's own are caches (measure).
        let (clearable, cache_dirs) = (size.cache_bytes, size.caches.clone());
        let (work, why, head) = work_of(work_dir, c, &size, &owned, cut);
        let used_at = if size.newest > 0 { size.newest } else { std::fs::metadata(&c.path).map(|m| mtime_ms(&m)).unwrap_or(0) };
        // What the server sent this chat is part of what the chat keeps here.
        let (given, given_files) = if c.kind == "chat" { crate::give::measure(work_dir, &c.chat) } else { (0, 0) };
        total += size.bytes + given;
        let mut row = json!({
            "id": c.id, "kind": c.kind, "project": c.project, "source": c.source,
            "folder": c.path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
            "bytes": size.bytes + given, "files": size.files + given_files, "cacheBytes": clearable, "caches": cache_dirs,
            "usedAt": used_at, "inUse": in_use(c, &all, u), "work": work,
        });
        if given > 0 {
            row["given"] = json!(given);
        }
        if !c.chat.is_empty() {
            row["chat"] = json!(c.chat);
        }
        if !why.is_empty() {
            row["why"] = json!(why);
        }
        if !head.is_empty() {
            row["head"] = json!(head);
        }
        if c.kind == "clone" {
            row["chats"] = json!(all.iter().filter(|o| o.kind == "chat" && o.source == "git" && o.project == c.project).count());
        }
        if cut {
            row["partial"] = json!(true);
        }
        rows.push(row);
    }
    let mut temp = Vec::new();
    for (id, what, files) in temp_lines(work_dir, &all, u) {
        let (bytes, n) = sum_files(&files);
        total += bytes;
        temp.push(json!({"id": id, "what": what, "bytes": bytes, "files": n}));
    }
    let (free, disk_total) = crate::info::disk_bytes(work_dir);
    json!({
        "at": now_ms(),
        "tookMs": started.elapsed().as_millis() as u64,
        "sizes": "length",
        "workDir": work_dir.display().to_string(),
        "disk": {"free": free, "total": disk_total},
        "total": total,
        "partial": w.partial,
        "copies": rows,
        "temp": temp,
    })
}

/// What a removal did.
#[derive(Default, Debug)]
pub struct Removed {
    pub freed: u64,
    pub files: u64,
    /// What could not be removed (the first few), and how many in all.
    pub errors: Vec<String>,
    pub failed: u64,
}

impl Removed {
    fn fail(&mut self, p: &Path, e: &std::io::Error) {
        self.failed += 1;
        if self.errors.len() < 10 {
            self.errors.push(format!("{}: {e}", p.display()));
        }
    }
}

fn make_writable(p: &Path, md: &std::fs::Metadata) {
    let mut perm = md.permissions();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        perm.set_mode(perm.mode() | 0o700);
    }
    #[cfg(not(unix))]
    {
        #[allow(clippy::permissions_set_readonly_false)]
        perm.set_readonly(false);
    }
    let _ = std::fs::set_permissions(p, perm);
}

/// Tests: files that cannot be removed, as one held open on Windows cannot
/// (nothing on Linux refuses its owner an unlink).
static HELD: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

#[doc(hidden)]
pub fn hold_for_tests(p: Option<&Path>) {
    let mut h = HELD.lock().unwrap();
    match p {
        Some(p) => h.push(p.to_path_buf()),
        None => h.clear(),
    }
}

fn is_held(p: &Path) -> bool {
    HELD.lock().unwrap().iter().any(|h| h == p)
}

fn remove_one(p: &Path) -> std::io::Result<()> {
    if is_held(p) {
        return Err(std::io::Error::new(std::io::ErrorKind::PermissionDenied, "the file is in use"));
    }
    std::fs::remove_file(p)
}

/// Chats whose folder is being removed right now: chats.rs starts no chat
/// and no pull in one (it asks `is_removing` after it has made the chat or
/// the pull known, and the cleanup asks what is in use after it has marked
/// the chat here, so one of the two always sees the other).
static REMOVING: Mutex<Vec<(PathBuf, String)>> = Mutex::new(Vec::new());

pub fn is_removing(work_dir: &Path, chat: &str) -> bool {
    REMOVING.lock().unwrap().iter().any(|(w, c)| w == work_dir && c == chat)
}

struct RemovingMark(PathBuf, String);

impl RemovingMark {
    fn new(work_dir: &Path, chat: &str) -> RemovingMark {
        REMOVING.lock().unwrap().push((work_dir.to_path_buf(), chat.to_string()));
        RemovingMark(work_dir.to_path_buf(), chat.to_string())
    }
}

impl Drop for RemovingMark {
    fn drop(&mut self) {
        let mut r = REMOVING.lock().unwrap();
        if let Some(i) = r.iter().position(|(w, c)| w == &self.0 && c == &self.1) {
            r.remove(i);
        }
    }
}

/// Remove a file or a whole folder. A link is removed as a link, never
/// followed. A read-only file (git's objects are, on Windows) is made
/// writable and removed. What cannot be removed (a file held open) is noted
/// and the rest goes on.
pub fn remove_tree(p: &Path, out: &mut Removed) {
    let md = match std::fs::symlink_metadata(p) {
        Ok(md) => md,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return,
        Err(e) => return out.fail(p, &e),
    };
    if is_link(&md) {
        // A link to a folder is a folder entry on Windows, a file entry elsewhere.
        if std::fs::remove_file(p).is_err() {
            if let Err(e) = std::fs::remove_dir(p) {
                out.fail(p, &e);
            }
        }
        return;
    }
    if md.is_dir() {
        let rd = match std::fs::read_dir(p) {
            Ok(rd) => rd,
            Err(_) => {
                make_writable(p, &md);
                match std::fs::read_dir(p) {
                    Ok(rd) => rd,
                    Err(e) => return out.fail(p, &e),
                }
            }
        };
        // `.git` goes last: a removal that stops half-way (a file held open)
        // leaves a folder that still says what it is, and can be tried again.
        let mut last = None;
        for e in rd.flatten() {
            if e.file_name() == ".git" {
                last = Some(e.path());
            } else {
                remove_tree(&e.path(), out);
            }
        }
        if let Some(git) = last {
            if out.failed == 0 {
                remove_tree(&git, out);
            } else {
                return;
            }
        }
        if std::fs::remove_dir(p).is_err() {
            make_writable(p, &md);
            if let Err(e) = std::fs::remove_dir(p) {
                // Not an error of its own when something inside already could not go.
                if out.failed == 0 || e.kind() != std::io::ErrorKind::DirectoryNotEmpty {
                    out.fail(p, &e);
                }
            }
        }
        return;
    }
    let len = md.len();
    let gone = match remove_one(p) {
        Ok(()) => Ok(()),
        Err(_) if is_held(p) => remove_one(p),
        Err(_) => {
            make_writable(p, &md);
            if let Some(parent) = p.parent() {
                if let Ok(pm) = std::fs::metadata(parent) {
                    make_writable(parent, &pm);
                }
            }
            std::fs::remove_file(p)
        }
    };
    match gone {
        Ok(()) => {
            out.freed += len;
            out.files += 1;
        }
        Err(e) => out.fail(p, &e),
    }
}

fn strings(v: &Value, key: &str) -> Vec<String> {
    v.get(key).and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).collect()).unwrap_or_default()
}

/// One item's answer.
fn result(id: &str, action: &str, r: &Removed) -> Value {
    let mut v = json!({"id": id, "action": action, "ok": r.failed == 0, "freed": r.freed, "files": r.files});
    if r.failed > 0 {
        v["failed"] = json!(r.failed);
        v["errors"] = json!(r.errors);
    }
    v
}

fn in_use_text(held: &[String], c: &Copy) -> &'static str {
    if held.contains(&c.id) {
        "The server says this folder is in use: a chat that is running, a factory run that is still going, or a job. End that first."
    } else {
        "A chat, terminal or job is using this folder. End it first."
    }
}

fn refused(id: &str, action: &str, reason: &str, text: &str) -> Value {
    json!({"id": id, "action": action, "ok": false, "freed": 0, "refused": reason, "error": text})
}

/// Forget what git and the worker keep about a chat whose folder is gone.
fn forget_chat(work_dir: &Path, c: &Copy, out: &mut Removed) {
    if c.source == "git" {
        let clone = work_dir.join(&c.project);
        if clone.join(".git").exists() {
            let _ = git_out(&clone, &["worktree", "prune"], GIT_STATUS_MS);
            let _ = git_out(&clone, &["branch", "-D", &format!("pc/{}", c.chat)], GIT_STATUS_MS);
        }
    }
    for ext in ["json", "base.json", "pulled.json", "mcp.json"] {
        remove_tree(&chat_file(work_dir, &c.chat, ext), out);
    }
    // What the server sent the chat goes with its folder.
    remove_tree(&crate::give::files_dir(work_dir, &c.chat), out);
}

/// Carry out a cleanup. `req` (all optional):
///
///   copies: [ids]          remove these copies
///   confirm: [ids]         of those, the ones the person confirmed by name:
///                          work that was not brought back goes with them
///   pulled: [chat ids]     chats whose work the SERVER has (it vouches;
///                          heeded only for a chat this PC has no note of)
///   inUse: [copy ids]      in use on the server's word (a chat that is
///                          live there, a factory run that holds it, a job)
///   work: [chat ids]       the server does NOT have their work (its last
///                          pull could not be taken in)
///   known: [chat ids]      every chat the server has a record of on this
///                          PC; a chat copy that is not in it may hold work
///                          nobody can vouch for (when the list is given)
///   stale: { days, over: [chat ids] }
///                          every chat copy not in use, with no work left,
///                          that was not used for `days` days (when given)
///                          and whose chat is in `over` (when given)
///   caches: { copies: [ids] | all: true, own: true }
///                          clear the cache folders inside these copies (or
///                          every copy not in use), and the worker's own
///                          temporary files
///
/// A copy in use is always refused: its chat or job is ended first (by the
/// server), then it can go. `in_use_now` is asked afresh for every copy. Returns `{ results: [...], freed }`; `each` is
/// told every result as it is made.
pub fn clean(work_dir: &Path, in_use_now: &dyn Fn() -> InUse, req: &Value, each: &mut dyn FnMut(&Value)) -> Value {
    let all = copies(work_dir);
    let confirm = strings(req, "confirm");
    let pulled = strings(req, "pulled");
    let held = strings(req, "inUse");
    let not_here = strings(req, "work");
    let known = req.get("known").filter(|k| k.is_array()).map(|_| strings(req, "known"));
    let limits = Limits::default();
    // In use here, or on the server's word (its own copy, or for the shared
    // clone a chat that is a worktree of it).
    let busy_now = |c: &Copy| -> bool {
        held.contains(&c.id)
            || (c.kind == "clone" && all.iter().any(|o| o.kind == "chat" && o.source == "git" && o.project == c.project && held.contains(&o.id)))
            || in_use(c, &all, &in_use_now())
    };
    let mut results: Vec<Value> = Vec::new();
    let mut push = |v: Value, results: &mut Vec<Value>| {
        each(&v);
        results.push(v);
    };
    // The state of a copy, measured now (never taken from an older report).
    let state = |c: &Copy| -> (bool, &'static str, String) {
        let mut w = Walk::new(&limits);
        let (size, owned) = measure_copy(work_dir, c, false, &mut w);
        let (mut work, mut why, _) = work_of(work_dir, c, &size, &owned, w.partial);
        // What only the server knows outweighs a "no" (or an "unknown") here.
        if c.kind == "chat" && not_here.contains(&c.chat) {
            (work, why) = ("yes", "the server could not take its work in the last time it was brought back".into());
        } else if c.kind == "chat" && work != "yes" && known.as_ref().is_some_and(|k| !k.contains(&c.chat)) {
            (work, why) = ("unknown", "the server has no record of this chat, so nobody can say its work was brought back".into());
        }
        // Asked again for every copy, after it was measured: a chat that
        // started while earlier ones were being removed is seen.
        (busy_now(c), work, why)
    };
    let remove_copy = |c: &Copy, confirmed: bool, vouched: bool| -> Value {
        // Still exactly a folder of ours, directly in the work folder.
        let direct = c.path.parent() == Some(work_dir) && std::fs::symlink_metadata(&c.path).map(|m| m.is_dir() && !is_link(&m)).unwrap_or(false);
        if !direct {
            return refused(&c.id, "delete", "not-found", "That folder is not there any more.");
        }
        // Marked before it is asked whether it is in use: see REMOVING.
        let _mark = (c.kind == "chat").then(|| RemovingMark::new(work_dir, &c.chat));
        let (busy, work, why) = state(c);
        if busy {
            return refused(&c.id, "delete", "in-use", in_use_text(&held, c));
        }
        // (A chat's folder this same cleanup has just removed no longer counts.)
        if c.kind == "clone" && all.iter().any(|o| o.kind == "chat" && o.source == "git" && o.project == c.project && o.path.exists()) {
            return refused(&c.id, "delete", "has-chats", "Chats still have folders made from this clone. Remove those first.");
        }
        // The server's word counts only where this PC has no note of its own
        // (a chat pulled by an older PC app): what it saw change since its
        // last pull is not outweighed by it.
        let vouched = vouched && !pulled_path(work_dir, &c.chat).exists() && !not_here.contains(&c.chat);
        if work != "no" && !confirmed && !vouched {
            let reason = if work == "yes" { "work" } else { "work-unknown" };
            let text = if work == "yes" { format!("It holds work that was not brought back ({why}).") } else { format!("It may hold work that was not brought back ({why}).") };
            return refused(&c.id, "delete", reason, &text);
        }
        let mut r = Removed::default();
        remove_tree(&c.path, &mut r);
        if r.failed == 0 && c.kind == "chat" {
            let mut meta = Removed::default();
            forget_chat(work_dir, c, &mut meta);
            r.freed += meta.freed;
        }
        if r.failed == 0 && c.kind == "jobs" {
            let mut meta = Removed::default();
            remove_tree(&jobs_copy_note(work_dir, &c.project), &mut meta);
            r.freed += meta.freed;
        }
        result(&c.id, "delete", &r)
    };

    // 1. Copies named.
    for id in strings(req, "copies") {
        let v = match all.iter().find(|c| c.id == id) {
            Some(c) => remove_copy(c, confirm.contains(&id), !c.chat.is_empty() && pulled.contains(&c.chat)),
            None => refused(&id, "delete", "not-found", "This PC has no such copy."),
        };
        push(v, &mut results);
    }
    // 2. Everything finished or stale.
    if let Some(st) = req.get("stale").filter(|s| s.is_object()) {
        let days = st.get("days").and_then(Value::as_f64).filter(|d| *d > 0.0);
        let over = st.get("over").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).collect::<Vec<_>>());
        let done: Vec<String> = results.iter().filter_map(|r| r["id"].as_str().map(str::to_string)).collect();
        for c in all.iter().filter(|c| c.kind == "chat" && !done.contains(&c.id)) {
            if over.as_ref().is_some_and(|o| !o.contains(&c.chat)) {
                continue;
            }
            if let Some(d) = days {
                let mut w = Walk::new(&limits);
                let (size, _) = measure_copy(work_dir, c, false, &mut w);
                let used = if size.newest > 0 { size.newest } else { std::fs::metadata(&c.path).map(|m| mtime_ms(&m)).unwrap_or(u64::MAX) };
                if used.saturating_add((d * 86_400_000.0) as u64) > now_ms() {
                    continue;
                }
            }
            // Never by confirmation: what is in use or holds work is left, and said.
            let v = remove_copy(c, false, pulled.contains(&c.chat));
            push(v, &mut results);
        }
    }
    // 3. Caches.
    if let Some(cs) = req.get("caches").filter(|c| c.is_object()) {
        let named = strings(cs, "copies");
        let every = cs.get("all").and_then(Value::as_bool) == Some(true);
        for id in named.iter().filter(|id| !all.iter().any(|c| &c.id == *id)) {
            push(refused(id, "caches", "not-found", "This PC has no such copy."), &mut results);
        }
        for c in all.iter().filter(|c| every || named.contains(&c.id)) {
            if !c.path.exists() {
                continue;
            }
            let _mark = (c.kind == "chat").then(|| RemovingMark::new(work_dir, &c.chat));
            if busy_now(c) {
                if named.contains(&c.id) {
                    push(refused(&c.id, "caches", "in-use", in_use_text(&held, c)), &mut results);
                }
                continue;
            }
            // Only the folders the walk calls caches: never one the project has files in.
            let mut w = Walk::new(&limits);
            let (size, _) = measure_copy(work_dir, c, false, &mut w);
            let mut r = Removed::default();
            for rel in &size.caches {
                remove_tree(&join_rel(&c.path, rel), &mut r);
            }
            if r.freed > 0 || r.failed > 0 || named.contains(&c.id) {
                push(result(&c.id, "caches", &r), &mut results);
            }
        }
        if cs.get("own").and_then(Value::as_bool) == Some(true) {
            let now = now_ms();
            for (id, _, files) in temp_lines(work_dir, &copies(work_dir), &in_use_now()) {
                let mut r = Removed::default();
                for f in files {
                    // Something under way may still be writing it.
                    let young = std::fs::symlink_metadata(&f).map(|m| now.saturating_sub(mtime_ms(&m)) < TEMP_MIN_AGE_MS).unwrap_or(true);
                    // (What the server sent a chat whose folder is gone: no chat is there to be given more.)
                    if !young || id == "temp:records" || id == "temp:given" {
                        remove_tree(&f, &mut r);
                    }
                }
                push(result(id, "temp", &r), &mut results);
            }
        }
    }
    let freed: u64 = results.iter().filter_map(|r| r["freed"].as_u64()).sum();
    let (free, total) = crate::info::disk_bytes(work_dir);
    json!({"results": results, "freed": freed, "disk": {"free": free, "total": total}})
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fresh folder of this test's own, removed in every outcome.
    struct Tmp(PathBuf);

    impl Tmp {
        fn new(name: &str) -> Tmp {
            let p = std::env::temp_dir().join(format!("cw-storage-unit-{name}-{}", crate::util::random_hex(6)));
            std::fs::create_dir_all(&p).unwrap();
            Tmp(p)
        }
    }

    impl Drop for Tmp {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn join_rel_goes_part_by_part() {
        let base = Path::new("base");
        assert_eq!(join_rel(base, "a/b/c.txt"), base.join("a").join("b").join("c.txt"));
        assert_eq!(join_rel(base, "node_modules"), base.join("node_modules"));
        assert_eq!(join_rel(base, "a//b/"), base.join("a").join("b"));
        assert_eq!(join_rel(base, ""), base.to_path_buf());
    }

    #[test]
    fn a_cache_named_folder_the_project_has_files_in_is_known_whatever_its_case() {
        let mut dirs = HashSet::new();
        for tracked in ["web/Build/x/app.js", "Out/x.txt", "src/main.rs", "build"] {
            cache_ancestors(tracked, &mut dirs);
        }
        let owned = Owned::Dirs(dirs);
        assert!(owned.has("web/build") && owned.has("web/Build") && owned.has("out") && owned.has("OUT"));
        // A FILE named like a cache is no folder; other folders are not in it; nor is what lies deeper.
        assert!(!owned.has("build") && !owned.has("src") && !owned.has("web") && !owned.has("web/build/x"));
        assert!(Owned::All.has("anything") && !Owned::None.has("build"));
    }

    #[test]
    fn stashes_of_the_worker_are_told_from_a_persons() {
        assert!(stash_is_the_workers("On pc/c1: crundi-sync s0123abcd"));
        assert!(!stash_is_the_workers("WIP on main: 1a2b3c4 first"));
        assert!(!stash_is_the_workers("On main: my crundi-sync notes"));
        assert!(!stash_is_the_workers("crundi-sync"));
    }

    #[test]
    fn a_clone_without_a_checkout_passes_over_only_files_that_are_merely_gone() {
        let none = Owned::Dirs(HashSet::new());
        assert!(!status_has_work(b"D  a.txt\nD  build/k.txt\n", &none, true), "no index: every file reads as removed");
        assert!(!status_has_work(b" D a.txt\n D b.txt\n", &none, true), "an index, and nothing in the folder");
        for line in ["MD a.txt", "AD new.txt", "M  a.txt", "A  new.txt", "R  a.txt -> b.txt", "?? left.txt", "AM x.txt"] {
            assert!(status_has_work(format!(" D other.txt\n{line}\n").as_bytes(), &none, true), "{line} is work");
        }
        // With a checkout a removed file is a change like any other.
        assert!(status_has_work(b" D a.txt\n", &none, false) && status_has_work(b"D  a.txt\n", &none, false));
    }

    #[test]
    fn under_knows_a_folder_inside_another() {
        let t = Tmp::new("under");
        let copy = t.0.join("copy");
        std::fs::create_dir_all(copy.join("sub")).unwrap();
        assert!(under(&copy.join("sub"), &copy) && under(&copy, &copy));
        assert!(!under(&copy, &copy.join("sub")));
        assert!(!under(&t.0.join("copy-2"), &copy), "a name that only begins the same is another folder");
        // A folder that is gone still counts as inside the copy it was in.
        assert!(under(&copy.join("gone").join("deeper"), &copy));
    }

    #[cfg(unix)]
    #[test]
    fn under_resolves_a_link_in_the_path() {
        let t = Tmp::new("link");
        std::fs::create_dir_all(t.0.join("real").join("copy").join("sub")).unwrap();
        std::os::unix::fs::symlink(t.0.join("real"), t.0.join("via")).unwrap();
        assert!(under(&t.0.join("via").join("copy").join("sub"), &t.0.join("real").join("copy")));
        assert!(under(&t.0.join("real").join("copy").join("sub"), &t.0.join("via").join("copy")));
        // Also a folder that was removed, reached through the link.
        assert!(under(&t.0.join("via").join("copy").join("removed"), &t.0.join("real").join("copy")));
        assert!(!under(&t.0.join("via").join("other"), &t.0.join("real").join("copy")));
    }

    #[cfg(windows)]
    #[test]
    fn under_compares_without_case_on_windows() {
        let t = Tmp::new("case");
        std::fs::create_dir_all(t.0.join("Copy").join("Sub")).unwrap();
        let upper = PathBuf::from(t.0.to_string_lossy().to_uppercase());
        let lower = PathBuf::from(t.0.to_string_lossy().to_lowercase());
        assert!(under(&upper.join("COPY").join("SUB"), &lower.join("copy")));
        assert!(under(&upper.join("COPY").join("gone"), &lower.join("copy")));
        assert!(!under(&upper.join("COPY2"), &lower.join("copy")));
    }
}
