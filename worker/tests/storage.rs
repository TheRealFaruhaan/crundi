//! The storage report and the cleanup (storage.rs), on a fixture work
//! folder: two projects, a git chat's worktree, a copy chat, the jobs' copy,
//! cache folders, temporary files, links that point outside. The work folder
//! is always a fresh temp folder; nothing here is ever pointed at a real one.
#![cfg(unix)]

use crundi_worker::storage::{self, InUse, Limits};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

struct Fx {
    root: PathBuf,
    work: PathBuf,
    outside: PathBuf,
    commit: String,
}

impl Drop for Fx {
    fn drop(&mut self) {
        // Read-only folders and files are part of the fixture. (A test that
        // failed while it held a file must not leave its folder behind.)
        storage::hold_for_tests(None);
        let mut r = storage::Removed::default();
        storage::remove_tree(&self.root, &mut r);
    }
}

fn git(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=main", "-c", "commit.gpgsign=false"])
        .args(args)
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()
        .expect("git runs");
    assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

/// The hash jobfiles.rs keeps of a file `write` made.
fn sha_of(len: usize) -> String {
    use sha2::{Digest, Sha256};
    format!("{:x}", Sha256::digest(vec![b'x'; len]))
}

fn write(p: &Path, len: usize) {
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, vec![b'x'; len]).unwrap();
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis() as u64
}

fn set_mtime(p: &Path, ms: u64) {
    let f = std::fs::File::options().write(true).open(p).unwrap();
    f.set_modified(UNIX_EPOCH + Duration::from_millis(ms)).unwrap();
}

/// File lengths under a path, links neither followed nor counted (the test's own count).
fn len_of(p: &Path) -> u64 {
    let md = std::fs::symlink_metadata(p).unwrap();
    if md.file_type().is_symlink() {
        0
    } else if md.is_dir() {
        std::fs::read_dir(p).unwrap().map(|e| len_of(&e.unwrap().path())).sum()
    } else {
        md.len()
    }
}

fn fixture(name: &str) -> Fx {
    let root = std::env::temp_dir().join(format!("cw-storage-{name}-{}", crundi_worker::util::random_hex(6)));
    let work = root.join("work");
    let outside = root.join("outside");
    std::fs::create_dir_all(work.join(".crundi-chats")).unwrap();
    std::fs::create_dir_all(work.join(".crundi-jobs")).unwrap();
    // Outside the work folder: must never be measured or touched. (A sparse megabyte.)
    write(&outside.join("keep.txt"), 10);
    std::fs::File::create(outside.join("big.bin")).unwrap().set_len(1_000_000).unwrap();

    // Project alpha: the shared clone, with a cache-named folder the project itself has.
    let alpha = work.join("alpha");
    std::fs::create_dir_all(&alpha).unwrap();
    git(&alpha, &["init", "-q"]);
    write(&alpha.join("a.txt"), 2000);
    write(&alpha.join("build/keep.txt"), 150);
    git(&alpha, &["add", "."]);
    git(&alpha, &["commit", "-q", "-m", "first"]);
    let commit = git(&alpha, &["rev-parse", "HEAD"]);
    // (As jobs.rs leaves it: the commit the server gave is under a ref of its own.)
    git(&alpha, &["update-ref", "refs/crundi-bundle/last", &commit]);
    // A git chat: a worktree of it, on its own branch, with a cache folder it made and a link out.
    let c1 = work.join("alpha@c1");
    git(&alpha, &["worktree", "add", "-q", "-b", "pc/c1", c1.to_str().unwrap(), &commit]);
    write(&c1.join("target/t.bin"), 1000);
    // (The link is the fixture's, not the chat's work: git is told to pass it by.)
    std::fs::write(alpha.join(".git/info/exclude"), "outlink\n").unwrap();
    std::os::unix::fs::symlink(&outside, c1.join("outlink")).unwrap();
    std::fs::write(work.join(".crundi-chats/c1.json"), json!({"project": "alpha", "source": "git", "dir": c1, "branch": "pc/c1", "base": commit}).to_string()).unwrap();

    // Project beta: a copy chat (with a cache it made and one that came with the project), and the jobs' copy.
    let c2 = work.join("beta@copy-c2");
    write(&c2.join("src/main.js"), 3000);
    write(&c2.join("dist/app.js"), 600);
    write(&c2.join("node_modules/dep/index.js"), 4096);
    std::fs::write(work.join(".crundi-chats/c2.json"), json!({"project": "beta", "source": "copy", "dir": c2}).to_string()).unwrap();
    std::fs::write(work.join(".crundi-chats/c2.base.json"), json!({"src/main.js": [3000, sha_of(3000)], "dist/app.js": [600, sha_of(600)]}).to_string()).unwrap();
    let jobs = work.join("beta@copy");
    write(&jobs.join("data.txt"), 500);
    write(&jobs.join("ro/locked.txt"), 77);
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(jobs.join("ro/locked.txt"), std::fs::Permissions::from_mode(0o444)).unwrap();
        std::fs::set_permissions(jobs.join("ro"), std::fs::Permissions::from_mode(0o555)).unwrap();
    }

    // (As jobs.rs leaves it: the copy's state when the server last brought it up to date.)
    storage::note_jobs_copy(&work, "beta");

    // The worker's own temporary files (old ones: nothing is under way).
    let hour_ago = now_ms() - 3_600_000;
    write(&work.join(".crundi-chats/c9-ab12.bundle"), 700);
    set_mtime(&work.join(".crundi-chats/c9-ab12.bundle"), hour_ago);
    write(&work.join(".crundi-jobs/j1.log"), 300);
    set_mtime(&work.join(".crundi-jobs/j1.log"), hour_ago);

    // Not Crundi's: a folder of the person's, and a link at the top level.
    write(&work.join("notes/readme.txt"), 5000);
    std::os::unix::fs::symlink(&outside, work.join("gamma")).unwrap();
    Fx { root, work, outside, commit }
}

fn copy<'a>(report: &'a Value, id: &str) -> &'a Value {
    report["copies"].as_array().unwrap().iter().find(|c| c["id"] == id).unwrap_or_else(|| panic!("no copy {id} in {report}"))
}

fn scan(fx: &Fx, u: &InUse) -> Value {
    storage::scan(&fx.work, u, &Limits::default())
}

fn clean(fx: &Fx, u: &InUse, req: Value) -> Vec<Value> {
    let mut told = Vec::new();
    let done = storage::clean(&fx.work, &|| u.clone(), &req, &mut |r| told.push(r.clone()));
    let results = done["results"].as_array().unwrap().clone();
    assert_eq!(told, results, "every result is told as it is made");
    assert_eq!(done["freed"].as_u64().unwrap(), results.iter().map(|r| r["freed"].as_u64().unwrap()).sum::<u64>());
    results
}

/// What chats.rs writes when the server says it has taken a pull in (and when
/// a chat's folder is made): the state of the folder as it is now.
fn note_state(fx: &Fx, chat: &str, left: u64) {
    let (print, head) = storage::state_of(&fx.work, chat).expect("the folder can be walked");
    std::fs::write(storage::pulled_path(&fx.work, chat), json!({"at": now_ms(), "head": head, "left": left, "print": print}).to_string()).unwrap();
}

fn outside_untouched(fx: &Fx) {
    assert_eq!(std::fs::read(fx.outside.join("keep.txt")).unwrap().len(), 10);
    assert_eq!(std::fs::metadata(fx.outside.join("big.bin")).unwrap().len(), 1_000_000);
    assert_eq!(std::fs::read(fx.work.join("notes/readme.txt")).unwrap().len(), 5000, "a folder that is not Crundi's stays");
    assert!(std::fs::symlink_metadata(fx.work.join("gamma")).unwrap().file_type().is_symlink(), "a link that is not Crundi's stays");
}

#[test]
fn the_report_lists_what_crundi_made_with_sizes_kinds_and_states() {
    let fx = fixture("report");
    let r = scan(&fx, &InUse::default());
    assert_eq!(r["sizes"], "length");
    assert_eq!(r["partial"], false);
    assert!(r["disk"]["free"].as_u64().unwrap() <= r["disk"]["total"].as_u64().unwrap());
    let ids: Vec<&str> = r["copies"].as_array().unwrap().iter().map(|c| c["id"].as_str().unwrap()).collect();
    assert_eq!(ids, ["chat:c1", "clone:alpha", "chat:c2", "jobs:beta"], "by project; nothing that is not Crundi's (notes, the link gamma)");

    let c1 = copy(&r, "chat:c1");
    assert_eq!((c1["kind"].as_str(), c1["project"].as_str(), c1["source"].as_str(), c1["chat"].as_str()), (Some("chat"), Some("alpha"), Some("git"), Some("c1")));
    assert_eq!(c1["bytes"].as_u64().unwrap(), len_of(&fx.work.join("alpha@c1")), "the link out is neither followed nor counted");
    assert_eq!(c1["cacheBytes"], 1000, "the cache it made (target), not the one the project has (build)");
    assert_eq!(c1["caches"], json!(["target"]));
    assert_eq!((c1["work"].as_str(), c1["inUse"].as_bool()), (Some("no"), Some(false)), "at the commit it began at, only a cache untracked: {c1}");
    assert_eq!(c1["head"], fx.commit);

    let clone = copy(&r, "clone:alpha");
    assert_eq!((clone["kind"].as_str(), clone["source"].as_str(), clone["chats"].as_u64(), clone["work"].as_str()), (Some("clone"), Some("git"), Some(1), Some("no")));
    assert_eq!(clone["bytes"].as_u64().unwrap(), len_of(&fx.work.join("alpha")));

    let c2 = copy(&r, "chat:c2");
    assert_eq!((c2["kind"].as_str(), c2["project"].as_str(), c2["source"].as_str()), (Some("chat"), Some("beta"), Some("copy")));
    assert_eq!(c2["bytes"], 3000 + 600 + 4096);
    assert_eq!(c2["cacheBytes"], 4096, "node_modules; dist came with the project, so it is not a cache to clear");
    assert_eq!(c2["caches"], json!(["node_modules"]));
    assert_eq!(c2["work"], "no", "nothing newer than what it held when the chat began: {c2}");
    let jobs = copy(&r, "jobs:beta");
    assert_eq!((jobs["kind"].as_str(), jobs["source"].as_str(), jobs["bytes"].as_u64(), jobs["work"].as_str()), (Some("jobs"), Some("copy"), Some(577), Some("no")));

    let temp = |id: &str| r["temp"].as_array().unwrap().iter().find(|t| t["id"] == id).unwrap().clone();
    assert_eq!((temp("temp:pieces")["bytes"].as_u64(), temp("temp:jobs")["bytes"].as_u64()), (Some(700), Some(300)));
    assert_eq!(temp("temp:records")["files"], 0, "records of chats that still have a folder go with the folder");
    let sum: u64 = r["copies"].as_array().unwrap().iter().chain(r["temp"].as_array().unwrap()).map(|x| x["bytes"].as_u64().unwrap()).sum();
    assert_eq!(r["total"].as_u64().unwrap(), sum);
    assert!(sum < 1_000_000, "the megabyte outside the work folder is not in it");
    outside_untouched(&fx);
}

#[test]
fn work_not_brought_back_and_in_use() {
    let fx = fixture("work");
    let (c1, c2) = (fx.work.join("alpha@c1"), fx.work.join("beta@copy-c2"));
    let work = |id: &str| copy(&scan(&fx, &InUse::default()), id)["work"].as_str().unwrap().to_string();

    let month_ago = now_ms() - 30 * 86_400_000;

    // A git chat of a PC app that notes nothing: a change that was never brought back.
    std::fs::write(c1.join("a.txt"), "changed").unwrap();
    assert_eq!(work("chat:c1"), "yes");
    // The server took a pull in: the state the folder had is noted (chats.rs, on `chat.pulled`).
    note_state(&fx, "c1", 0);
    assert_eq!(work("chat:c1"), "no");
    // From there, each of these is work, whatever the files' dates say:
    // a file that may now be run (its mode is all that changed: git keeps that);
    {
        use std::os::unix::fs::PermissionsExt;
        let at = std::fs::metadata(c1.join("a.txt")).unwrap().modified().unwrap();
        std::fs::set_permissions(c1.join("a.txt"), std::fs::Permissions::from_mode(0o755)).unwrap();
        assert_eq!(std::fs::metadata(c1.join("a.txt")).unwrap().modified().unwrap(), at, "its length and change time are as they were");
        assert_eq!(work("chat:c1"), "yes", "chmod +x on a tracked file");
        note_state(&fx, "c1", 0);
        assert_eq!(work("chat:c1"), "no");
    }
    // a file the project has in a cache-NAMED folder, edited;
    std::fs::write(c1.join("build/keep.txt"), "edited").unwrap();
    assert_eq!(work("chat:c1"), "yes", "build/keep.txt is the project's");
    note_state(&fx, "c1", 0);
    // a new file that arrives with an old date (unzip, tar x, cp -p);
    write(&c1.join("docs/old.txt"), 5);
    set_mtime(&c1.join("docs/old.txt"), month_ago);
    assert_eq!(work("chat:c1"), "yes", "a new file with an old date");
    note_state(&fx, "c1", 0);
    assert_eq!(work("chat:c1"), "no");
    // a file renamed;
    std::fs::rename(c1.join("docs/old.txt"), c1.join("docs/older.txt")).unwrap();
    assert_eq!(work("chat:c1"), "yes", "a rename");
    note_state(&fx, "c1", 0);
    // a file removed;
    std::fs::remove_file(c1.join("a.txt")).unwrap();
    let r = scan(&fx, &InUse::default());
    assert_eq!(copy(&r, "chat:c1")["work"], "yes", "a file removed");
    assert!(copy(&r, "chat:c1")["why"].as_str().unwrap().contains("changed, added or removed"), "{r}");
    note_state(&fx, "c1", 0);
    // a new link.
    std::os::unix::fs::symlink("docs", c1.join("docs-link")).unwrap();
    assert_eq!(work("chat:c1"), "yes", "a link");
    note_state(&fx, "c1", 0);
    // What is made in a cache the project does not have is not work.
    write(&c1.join("target/more.bin"), 99);
    assert_eq!(work("chat:c1"), "no");
    // A pull that left chosen files here: they are work that was not brought back.
    note_state(&fx, "c1", 2);
    let r = scan(&fx, &InUse::default());
    assert_eq!(copy(&r, "chat:c1")["work"], "yes");
    assert!(copy(&r, "chat:c1")["why"].as_str().unwrap().contains("left on this PC"), "{r}");
    note_state(&fx, "c1", 0);
    assert_eq!(work("chat:c1"), "no");
    // A commit after it.
    git(&c1, &["add", "-A"]);
    git(&c1, &["commit", "-q", "-m", "more"]);
    let r = scan(&fx, &InUse::default());
    assert_eq!(copy(&r, "chat:c1")["work"], "yes");
    assert!(copy(&r, "chat:c1")["why"].as_str().unwrap().contains("commits"), "{r}");

    // A copy chat of a PC app that notes nothing: against what it began with.
    let base = std::fs::metadata(fx.work.join(".crundi-chats/c2.base.json")).unwrap().modified().unwrap().duration_since(UNIX_EPOCH).unwrap().as_millis() as u64;
    assert_eq!(work("chat:c2"), "no");
    // A file that came with the copy, in a cache-named folder, edited.
    write(&c2.join("dist/app.js"), 601);
    set_mtime(&c2.join("dist/app.js"), base - 5000);
    assert_eq!(work("chat:c2"), "yes", "dist/app.js came with the copy");
    write(&c2.join("dist/app.js"), 600);
    assert_eq!(work("chat:c2"), "yes", "written since the chat began");
    set_mtime(&c2.join("dist/app.js"), base - 5000);
    assert_eq!(work("chat:c2"), "no");
    // A file rewritten with the same length and an old date: its content is compared.
    std::fs::write(c2.join("src/main.js"), vec![b'y'; 3000]).unwrap();
    set_mtime(&c2.join("src/main.js"), month_ago);
    let r = scan(&fx, &InUse::default());
    assert_eq!(copy(&r, "chat:c2")["work"], "yes", "the same length, an older date, other content: {r}");
    write(&c2.join("src/main.js"), 3000);
    set_mtime(&c2.join("src/main.js"), month_ago);
    assert_eq!(work("chat:c2"), "no", "the content it began with, whatever its date");
    // A new file, with an old date.
    write(&c2.join("src/new.js"), 10);
    set_mtime(&c2.join("src/new.js"), month_ago);
    assert_eq!(work("chat:c2"), "yes", "a new file with an old date");
    std::fs::remove_file(c2.join("src/new.js")).unwrap();
    assert_eq!(work("chat:c2"), "no");
    // A file it began with, removed.
    std::fs::rename(c2.join("src/main.js"), fx.root.join("main.js.away")).unwrap();
    assert_eq!(work("chat:c2"), "yes", "a file removed");
    std::fs::rename(fx.root.join("main.js.away"), c2.join("src/main.js")).unwrap();
    assert_eq!(work("chat:c2"), "no");
    // A change inside a cache folder is not work.
    set_mtime(&c2.join("node_modules/dep/index.js"), base + 9000);
    assert_eq!(work("chat:c2"), "no");
    // With a note (today's PC app): the same, by the state the server has.
    note_state(&fx, "c2", 0);
    assert_eq!(work("chat:c2"), "no");
    write(&c2.join("src/new.js"), 10);
    set_mtime(&c2.join("src/new.js"), month_ago);
    assert_eq!(work("chat:c2"), "yes");
    note_state(&fx, "c2", 0);
    assert_eq!(work("chat:c2"), "no", "brought back since");
    std::fs::remove_file(c2.join("dist/app.js")).unwrap();
    assert_eq!(work("chat:c2"), "yes", "a file of the project removed");
    // Nothing says what it began with: unknown, which counts as "may hold work".
    std::fs::remove_file(storage::pulled_path(&fx.work, "c2")).unwrap();
    std::fs::remove_file(fx.work.join(".crundi-chats/c2.base.json")).unwrap();
    assert_eq!(work("chat:c2"), "unknown");

    // The jobs' copy: what a job or a terminal made there since the server last copied the project.
    assert_eq!(work("jobs:beta"), "no");
    write(&fx.work.join("beta@copy/made-here.txt"), 20);
    assert_eq!(work("jobs:beta"), "yes");
    std::fs::remove_file(fx.work.join("beta@copy/made-here.txt")).unwrap();
    assert_eq!(work("jobs:beta"), "no");
    std::fs::remove_file(storage::jobs_copy_note(&fx.work, "beta")).unwrap();
    assert_eq!(work("jobs:beta"), "unknown");
    // The shared clone: git is asked.
    let alpha = fx.work.join("alpha");
    assert_eq!(work("clone:alpha"), "no");
    // A stash made there is work that is nowhere else; the worker's own (what a sync set aside,
    // which the server has) is not.
    std::fs::write(alpha.join("a.txt"), "set aside by a sync").unwrap();
    git(&alpha, &["stash", "push", "-q", "-m", "crundi-sync s1"]);
    assert_eq!(work("clone:alpha"), "no", "the worker's own stash");
    std::fs::write(alpha.join("a.txt"), "set aside by a person").unwrap();
    git(&alpha, &["stash", "push", "-q"]);
    let r = scan(&fx, &InUse::default());
    assert_eq!(copy(&r, "clone:alpha")["work"], "yes", "a person's stash: {r}");
    assert!(copy(&r, "clone:alpha")["why"].as_str().unwrap().contains("stash"), "{r}");
    let r = clean(&fx, &InUse::default(), json!({"copies": ["clone:alpha"]}));
    assert!(matches!(r[0]["refused"].as_str(), Some("work") | Some("has-chats") | Some("in-use")), "never removed unconfirmed: {r:?}");
    git(&alpha, &["stash", "drop", "-q"]);
    assert_eq!(work("clone:alpha"), "no");
    std::fs::write(alpha.join("a.txt"), "edited in the clone").unwrap();
    assert_eq!(work("clone:alpha"), "yes");
    git(&alpha, &["commit", "-q", "-a", "-m", "made here"]);
    let r = scan(&fx, &InUse::default());
    assert_eq!(copy(&r, "clone:alpha")["work"], "yes");
    assert!(copy(&r, "clone:alpha")["why"].as_str().unwrap().contains("commits"), "{r}");

        // In use: the chat's own folder, and the clone a running git chat is a worktree of.
    let r = scan(&fx, &InUse { chats: vec!["c1".into()], ..InUse::default() });
    assert_eq!((copy(&r, "chat:c1")["inUse"].as_bool(), copy(&r, "clone:alpha")["inUse"].as_bool(), copy(&r, "chat:c2")["inUse"].as_bool()), (Some(true), Some(true), Some(false)));
    // A job or terminal in a folder inside a copy.
    let r = scan(&fx, &InUse { dirs: vec![fx.work.join("beta@copy").join("ro")], ..InUse::default() });
    assert_eq!((copy(&r, "jobs:beta")["inUse"].as_bool(), copy(&r, "chat:c2")["inUse"].as_bool()), (Some(true), Some(false)));
}

#[test]
fn a_bounded_scan_says_partial() {
    let fx = fixture("partial");
    let r = storage::scan(&fx.work, &InUse::default(), &Limits { max_entries: 3, max_ms: 20_000 });
    assert_eq!(r["partial"], true);
    let cut: Vec<&Value> = r["copies"].as_array().unwrap().iter().filter(|c| c["partial"] == true).collect();
    assert!(!cut.is_empty(), "{r}");
    assert!(r["copies"].as_array().unwrap().iter().filter(|c| c["kind"] == "chat" && c["partial"] == true).all(|c| c["work"] == "unknown"), "a chat's folder that was not seen whole may hold work: {r}");
    let r = storage::scan(&fx.work, &InUse::default(), &Limits { max_entries: 1_000_000, max_ms: 20_000 });
    assert_eq!(r["partial"], false);
}

#[test]
fn cleanup_removes_what_was_chosen_and_refuses_the_rest() {
    let fx = fixture("clean");
    let (c1, c2) = (fx.work.join("alpha@c1"), fx.work.join("beta@copy-c2"));

    // In use: refused, whatever was confirmed.
    let busy = InUse { chats: vec!["c2".into()], ..InUse::default() };
    let r = clean(&fx, &busy, json!({"copies": ["chat:c2"], "confirm": ["chat:c2"]}));
    assert_eq!((r[0]["ok"].as_bool(), r[0]["refused"].as_str(), r[0]["freed"].as_u64()), (Some(false), Some("in-use"), Some(0)));
    assert!(c2.is_dir());

    // What only the server knows holds here too, for a named copy, for "stale" and for caches.
    let held = json!(["chat:c1"]);
    let r = clean(&fx, &InUse::default(), json!({"copies": ["chat:c1", "clone:alpha"], "confirm": ["chat:c1", "clone:alpha"], "inUse": held, "caches": {"copies": ["chat:c1"]}}));
    assert_eq!(r.iter().map(|x| (x["id"].as_str().unwrap(), x["action"].as_str().unwrap(), x["refused"].as_str().unwrap_or(""))).collect::<Vec<_>>(),
        [("chat:c1", "delete", "in-use"), ("clone:alpha", "delete", "in-use"), ("chat:c1", "caches", "in-use")], "in use on the server's word, whatever was confirmed: {r:?}");
    assert!(r[0]["error"].as_str().unwrap().contains("The server says"), "{r:?}");
    let r = clean(&fx, &InUse::default(), json!({"stale": {"over": ["c1"]}, "caches": {"all": true}, "inUse": held}));
    assert_eq!(r.iter().map(|x| (x["id"].as_str().unwrap(), x["refused"].as_str().unwrap_or(""))).collect::<Vec<_>>(), [("chat:c1", "in-use"), ("chat:c2", "")], "stale says it; \"all\" caches pass it by: {r:?}");
    assert!(c1.join("target/t.bin").is_file() && !c2.join("node_modules").exists());
    write(&c2.join("node_modules/dep/index.js"), 4096);
    // Its work is not on the server (the last pull could not be taken in), though this PC saw nothing.
    for req in [json!({"copies": ["chat:c1"], "work": ["c1"], "pulled": ["c1"]}), json!({"stale": {"days": 0.000001, "over": ["c1"]}, "work": ["c1"], "pulled": ["c1"]})] {
        let r = clean(&fx, &InUse::default(), req);
        assert_eq!((r.len(), r[0]["refused"].as_str()), (1, Some("work")), "{r:?}");
        assert!(r[0]["error"].as_str().unwrap().contains("server could not take"), "{r:?}");
    }
    // A chat the server has no record of: nobody can say its work was brought back.
    for req in [json!({"copies": ["chat:c1"], "known": ["c2"]}), json!({"stale": {"over": ["c1"]}, "known": []})] {
        let r = clean(&fx, &InUse::default(), req);
        assert_eq!((r.len(), r[0]["refused"].as_str()), (1, Some("work-unknown")), "{r:?}");
    }
    assert!(c1.is_dir() && c1.join("a.txt").is_file());

    // A crafted id is not a path: nothing matches it, nothing outside is touched.
    let crafted = json!(["chat:../outside", "clone:..", "chat:c1/../../outside", "jobs:../..", "../outside", "", "clone:notes", "chat:gamma", format!("clone:{}", fx.outside.display())]);
    let r = clean(&fx, &InUse::default(), json!({"copies": crafted, "confirm": crafted, "caches": {"copies": crafted}}));
    assert!(r.iter().all(|x| x["refused"] == "not-found" && x["freed"] == 0), "{r:?}");
    outside_untouched(&fx);
    assert!(c1.is_dir() && c2.is_dir());

    // Work that was not brought back: refused, then removed when confirmed by name.
    let base = std::fs::metadata(fx.work.join(".crundi-chats/c2.base.json")).unwrap().modified().unwrap().duration_since(UNIX_EPOCH).unwrap().as_millis() as u64;
    write(&c2.join("src/new.js"), 10);
    set_mtime(&c2.join("src/new.js"), base + 5000);
    let r = clean(&fx, &InUse::default(), json!({"copies": ["chat:c2"]}));
    assert_eq!((r[0]["ok"].as_bool(), r[0]["refused"].as_str()), (Some(false), Some("work")), "{r:?}");
    let r = clean(&fx, &InUse::default(), json!({"copies": ["chat:c2"], "confirm": ["chat:c1"]}));
    assert_eq!(r[0]["refused"], "work", "a confirmation is for one copy, by name");
    let held = len_of(&c2);
    let r = clean(&fx, &InUse::default(), json!({"copies": ["chat:c2"], "confirm": ["chat:c2"]}));
    assert_eq!((r[0]["ok"].as_bool(), r[0]["action"].as_str()), (Some(true), Some("delete")), "{r:?}");
    assert!(r[0]["freed"].as_u64().unwrap() >= held, "it frees what it held (and its records)");
    assert!(!c2.exists() && !fx.work.join(".crundi-chats/c2.json").exists() && !fx.work.join(".crundi-chats/c2.base.json").exists());

    // The clone cannot go while a chat's worktree is made from it.
    let r = clean(&fx, &InUse::default(), json!({"copies": ["clone:alpha"], "confirm": ["clone:alpha"]}));
    assert_eq!(r[0]["refused"], "has-chats");
    // The git chat (no work): its folder, its branch and its records go; the link out is removed as a link.
    let held = len_of(&c1);
    let r = clean(&fx, &InUse::default(), json!({"copies": ["chat:c1"]}));
    assert_eq!(r[0]["ok"], true, "{r:?}");
    assert!(r[0]["freed"].as_u64().unwrap() >= held);
    assert!(!c1.exists() && !fx.work.join(".crundi-chats/c1.json").exists());
    assert_eq!(git(&fx.work.join("alpha"), &["branch", "--list", "pc/c1"]), "");
    assert_eq!(git(&fx.work.join("alpha"), &["worktree", "list", "--porcelain"]).matches("worktree ").count(), 1);
    outside_untouched(&fx);
    // Now the clone (git's objects are read-only files), and the jobs' copy (a read-only file in a read-only folder).
    let held = len_of(&fx.work.join("alpha")) + len_of(&fx.work.join("beta@copy"));
    let r = clean(&fx, &InUse::default(), json!({"copies": ["clone:alpha", "jobs:beta"]}));
    assert!(r.iter().all(|x| x["ok"] == true), "{r:?}");
    assert!(r.iter().map(|x| x["freed"].as_u64().unwrap()).sum::<u64>() >= held, "what they held (and the note of the jobs' copy)");
    assert!(!storage::jobs_copy_note(&fx.work, "beta").exists());
    assert!(!fx.work.join("alpha").exists() && !fx.work.join("beta@copy").exists());
    // Asked again: it is not there.
    let r = clean(&fx, &InUse::default(), json!({"copies": ["jobs:beta"]}));
    assert_eq!(r[0]["refused"], "not-found");
    outside_untouched(&fx);
}

#[test]
fn stale_copies_caches_and_temporary_files() {
    let fx = fixture("stale");
    let (c1, c2) = (fx.work.join("alpha@c1"), fx.work.join("beta@copy-c2"));

    // Caches only: the cache folders go, the work stays; a cache the project has stays too.
    let r = clean(&fx, &InUse::default(), json!({"caches": {"copies": ["chat:c2", "chat:c1"]}}));
    assert_eq!(r.iter().map(|x| (x["id"].as_str().unwrap(), x["action"].as_str().unwrap(), x["freed"].as_u64().unwrap())).collect::<Vec<_>>(), [("chat:c1", "caches", 1000), ("chat:c2", "caches", 4096)]);
    assert!(!c2.join("node_modules").exists() && c2.join("src/main.js").is_file() && c2.join("dist/app.js").is_file());
    assert!(!c1.join("target").exists() && c1.join("build/keep.txt").is_file() && c1.join("a.txt").is_file());
    // In use: a named copy's caches are refused; "all" passes it by.
    write(&c2.join("node_modules/dep/index.js"), 4096);
    let busy = InUse { chats: vec!["c2".into()], ..InUse::default() };
    let r = clean(&fx, &busy, json!({"caches": {"copies": ["chat:c2"]}}));
    assert_eq!(r[0]["refused"], "in-use");
    let r = clean(&fx, &busy, json!({"caches": {"all": true}}));
    assert!(r.iter().all(|x| x["id"] != "chat:c2"), "{r:?}");
    assert!(c2.join("node_modules/dep/index.js").is_file());

    // The worker's own temporary files: old ones go, one that may be under way stays.
    write(&fx.work.join(".crundi-chats/c8-0001.tar"), 50);
    let r = clean(&fx, &InUse::default(), json!({"caches": {"own": true}}));
    let freed = |id: &str| r.iter().find(|x| x["id"] == id).unwrap()["freed"].as_u64().unwrap();
    assert_eq!((freed("temp:pieces"), freed("temp:jobs")), (700, 300));
    assert!(fx.work.join(".crundi-chats/c8-0001.tar").is_file() && !fx.work.join(".crundi-chats/c9-ab12.bundle").exists());
    assert!(fx.work.join(".crundi-chats/c1.json").is_file(), "the record of a chat that has its folder is not a temporary file");

    // Stale by age: only what was not used for that long, and never what holds work.
    let old = now_ms() - 10 * 86_400_000;
    for f in ["src/main.js", "dist/app.js", "node_modules/dep/index.js"] {
        set_mtime(&c2.join(f), old);
    }
    let r = clean(&fx, &InUse::default(), json!({"stale": {"days": 7}}));
    assert_eq!(r.iter().map(|x| (x["id"].as_str().unwrap(), x["ok"].as_bool().unwrap())).collect::<Vec<_>>(), [("chat:c2", true)], "c1 was used today: {r:?}");
    assert!(!c2.exists() && c1.is_dir());
    // Finished chats the server names: one with work left is refused and said, never removed by "stale".
    std::fs::write(c1.join("a.txt"), "work").unwrap();
    let r = clean(&fx, &InUse::default(), json!({"stale": {"over": []}}));
    assert!(r.is_empty(), "no chat is over: nothing is touched");
    let r = clean(&fx, &InUse::default(), json!({"stale": {"over": ["c1"]}, "confirm": ["chat:c1"]}));
    assert_eq!((r[0]["id"].as_str(), r[0]["refused"].as_str()), (Some("chat:c1"), Some("work")));
    assert!(c1.is_dir());
    // The PC's own note (the server took an earlier state in) and a change since: the server's word does not outweigh that.
    note_state(&fx, "c1", 0);
    std::fs::write(c1.join("a.txt"), "more work").unwrap();
    let r = clean(&fx, &InUse::default(), json!({"stale": {"over": ["c1"]}, "pulled": ["c1"]}));
    assert_eq!(r[0]["refused"], "work", "{r:?}");
    assert!(c1.is_dir());
    std::fs::remove_file(storage::pulled_path(&fx.work, "c1")).unwrap();
    // No note here (a chat pulled by an older PC app) and the server has its work (it vouches): then it goes.
    let r = clean(&fx, &InUse::default(), json!({"stale": {"over": ["c1"]}, "pulled": ["c1"]}));
    assert_eq!(r[0]["ok"], true, "{r:?}");
    assert!(!c1.exists());
    outside_untouched(&fx);
}

#[test]
fn the_clone_of_a_project_only_chats_use_holds_no_work() {
    let fx = fixture("nocheckout");
    // "GitHub", and the clone as jobs.rs makes it for a project no job has run in: no checkout.
    let origin = fx.root.join("origin-delta");
    std::fs::create_dir_all(&origin).unwrap();
    git(&origin, &["init", "-q"]);
    write(&origin.join("main.txt"), 400);
    write(&origin.join("build/kept.txt"), 40);
    git(&origin, &["add", "."]);
    git(&origin, &["commit", "-q", "-m", "first"]);
    git(&fx.work, &["clone", "-q", "--no-checkout", origin.to_str().unwrap(), "delta"]);
    let delta = fx.work.join("delta");
    let entries: Vec<String> = std::fs::read_dir(&delta).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    assert_eq!(entries, [".git"], "the clone's folder holds nothing but .git");
    assert!(git(&delta, &["status", "--porcelain"]).contains("main.txt"), "and git lists every file of the project as removed");
    let head = git(&delta, &["rev-parse", "HEAD"]);
    // A chat: a worktree of it.
    let c5 = fx.work.join("delta@c5");
    git(&delta, &["worktree", "add", "-q", "-b", "pc/c5", c5.to_str().unwrap(), &head]);
    std::fs::write(fx.work.join(".crundi-chats/c5.json"), json!({"project": "delta", "source": "git", "dir": c5, "branch": "pc/c5", "base": head}).to_string()).unwrap();
    note_state(&fx, "c5", 0);
    let work = |id: &str| {
        let r = scan(&fx, &InUse::default());
        (copy(&r, id)["work"].as_str().unwrap().to_string(), copy(&r, id)["why"].as_str().unwrap_or("").to_string())
    };
    assert_eq!(work("clone:delta").0, "no", "nothing was made in it");
    assert_eq!(work("chat:c5").0, "no");
    // A file that really is in the clone's folder is work.
    write(&delta.join("left-here.txt"), 5);
    assert_eq!(work("clone:delta").0, "yes");
    std::fs::remove_file(delta.join("left-here.txt")).unwrap();
    assert_eq!(work("clone:delta").0, "no");
    // A commit on the chat's own branch is the chat's work, not the clone's.
    write(&c5.join("new.txt"), 30);
    git(&c5, &["add", "-A"]);
    git(&c5, &["commit", "-q", "-m", "the chat's"]);
    assert_eq!((work("chat:c5").0.as_str(), work("clone:delta").0.as_str()), ("yes", "no"));
    note_state(&fx, "c5", 0);
    // A chat with a commit that was never brought back, whose folder someone deleted by hand: the
    // chat is no longer listed, its branch still holds the commit, and now the clone speaks for it.
    let c6 = fx.work.join("delta@c6");
    git(&delta, &["worktree", "add", "-q", "-b", "pc/c6", c6.to_str().unwrap(), &head]);
    std::fs::write(fx.work.join(".crundi-chats/c6.json"), json!({"project": "delta", "source": "git", "dir": c6, "branch": "pc/c6", "base": head}).to_string()).unwrap();
    write(&c6.join("only-here.txt"), 25);
    git(&c6, &["add", "-A"]);
    git(&c6, &["commit", "-q", "-m", "never brought back"]);
    assert_eq!((work("chat:c6").0.as_str(), work("clone:delta").0.as_str()), ("yes", "no"), "while its folder is there the chat answers for its branch");
    std::fs::remove_dir_all(&c6).unwrap();
    std::fs::remove_file(fx.work.join(".crundi-chats/c6.json")).unwrap();
    let r = scan(&fx, &InUse::default());
    assert!(r["copies"].as_array().unwrap().iter().all(|x| x["id"] != "chat:c6"), "{r}");
    assert_eq!(copy(&r, "clone:delta")["work"], "yes", "pc/c6 holds a commit nobody else has: {r}");
    let r = clean(&fx, &InUse::default(), json!({"copies": ["clone:delta"]}));
    assert!(r[0]["ok"] == false && delta.join(".git").is_dir(), "the clone is not removed with it: {r:?}");
    git(&delta, &["worktree", "prune"]);
    git(&delta, &["branch", "-q", "-D", "pc/c6"]);
    assert_eq!(work("clone:delta").0, "no");
    // Commits on a branch made in the chat's folder, then back to its own branch: the folder is as
    // the server has it, and the commits are in the clone, which says so.
    git(&c5, &["checkout", "-q", "-b", "side"]);
    write(&c5.join("side.txt"), 30);
    git(&c5, &["add", "-A"]);
    git(&c5, &["commit", "-q", "-m", "on the side"]);
    git(&c5, &["checkout", "-q", "pc/c5"]);
    assert_eq!(work("chat:c5").0, "no");
    let (w, why) = work("clone:delta");
    assert_eq!(w, "yes");
    assert!(why.contains("one made here"), "{why}");
    // The chat's folder may go; the clone, with those commits, only when confirmed.
    let r = clean(&fx, &InUse::default(), json!({"copies": ["chat:c5", "clone:delta"]}));
    assert_eq!((r[0]["ok"].as_bool(), r[1]["refused"].as_str()), (Some(true), Some("work")), "{r:?}");
    assert!(!c5.exists() && delta.join(".git").is_dir());
    // A branch made by hand under a chat's kind of name is nobody's chat: it counts too.
    git(&delta, &["branch", "pc/handmade", "side"]);
    git(&delta, &["branch", "-q", "-D", "side"]);
    assert_eq!(work("clone:delta").0, "yes", "pc/handmade holds the commits");
    let r = clean(&fx, &InUse::default(), json!({"copies": ["clone:delta"]}));
    assert_eq!(r[0]["refused"], "work", "{r:?}");
    git(&delta, &["branch", "-q", "-D", "pc/handmade"]);
    assert_eq!(work("clone:delta").0, "no");
    // A job's checkout, a change and a NEW file staged, then every file removed: the folder holds
    // only .git again, but what was staged is work.
    git(&delta, &["checkout", "-q", "-B", "crundi/job", &head]);
    std::fs::write(delta.join("main.txt"), "edited").unwrap();
    write(&delta.join("onlyindex.txt"), 12);
    git(&delta, &["add", "main.txt", "onlyindex.txt"]);
    for e in std::fs::read_dir(&delta).unwrap().map(|e| e.unwrap()).filter(|e| e.file_name() != ".git") {
        if e.path().is_dir() { std::fs::remove_dir_all(e.path()).unwrap() } else { std::fs::remove_file(e.path()).unwrap() }
    }
    let st = git(&delta, &["status", "--porcelain"]);
    assert!(st.contains("MD main.txt") && st.contains("AD onlyindex.txt"), "{st}");
    assert_eq!(work("clone:delta").0, "yes", "a staged change and a staged new file: {st}");
    let r = clean(&fx, &InUse::default(), json!({"copies": ["clone:delta"]}));
    assert_eq!(r[0]["refused"], "work", "{r:?}");
    // Nothing staged any more: every file is merely gone, as in a clone that never had a checkout.
    git(&delta, &["reset", "-q"]);
    assert!(git(&delta, &["status", "--porcelain"]).lines().all(|l| l.trim_start().starts_with("D ")));
    assert_eq!(work("clone:delta").0, "no");
    let r = clean(&fx, &InUse::default(), json!({"copies": ["clone:delta"]}));
    assert_eq!(r[0]["ok"], true, "{r:?}");
    assert!(!delta.exists());
    outside_untouched(&fx);
}

#[test]
fn a_removal_that_stops_half_way_can_be_seen_and_tried_again() {
    let fx = fixture("held");
    let c1 = fx.work.join("alpha@c1");
    // A file that cannot be removed, as one held open on Windows cannot.
    storage::hold_for_tests(Some(&c1.join("a.txt")));
    let r = clean(&fx, &InUse::default(), json!({"copies": ["chat:c1"]}));
    assert_eq!((r[0]["ok"].as_bool(), r[0]["failed"].as_u64()), (Some(false), Some(1)), "{r:?}");
    assert!(r[0]["errors"][0].as_str().unwrap().contains("a.txt"), "the file is named: {r:?}");
    assert!(r[0]["freed"].as_u64().unwrap() >= 1000, "the rest went on: {r:?}");
    assert!(c1.join("a.txt").is_file() && !c1.join("target").exists() && !c1.join("build").exists());
    // What is left still says what it is: `.git` goes last, and the chat's records stay.
    assert!(c1.join(".git").exists() && fx.work.join(".crundi-chats/c1.json").is_file());
    let rep = scan(&fx, &InUse::default());
    assert_eq!(copy(&rep, "chat:c1")["bytes"].as_u64().unwrap(), len_of(&c1), "it is still in the report, with what is left (the file and .git)");
    assert_eq!(copy(&rep, "chat:c1")["work"], "yes", "and it is not taken for a folder with nothing in it: {rep}");
    assert_eq!(copy(&rep, "clone:alpha")["chats"], 1);
    // Even with `.git` gone (removed by hand), the chat's own record says whose folder it is.
    std::fs::remove_file(c1.join(".git")).unwrap();
    let rep = scan(&fx, &InUse::default());
    assert_eq!(copy(&rep, "chat:c1")["bytes"], 2000);
    assert_eq!(copy(&rep, "chat:c1")["work"], "unknown", "{rep}");
    let r = clean(&fx, &InUse::default(), json!({"copies": ["chat:c1"]}));
    assert_eq!(r[0]["refused"], "work-unknown", "{r:?}");
    // The file is let go: tried again (confirmed), it goes, with its records.
    storage::hold_for_tests(None);
    let r = clean(&fx, &InUse::default(), json!({"copies": ["chat:c1"], "confirm": ["chat:c1"]}));
    assert_eq!(r[0]["ok"], true, "{r:?}");
    assert!(!c1.exists() && !fx.work.join(".crundi-chats/c1.json").exists() && !storage::is_removing(&fx.work, "c1"));
    outside_untouched(&fx);
}

// ─── Over the link ───
mod over_the_link {
    use super::*;
    use crundi_worker::config::Config;
    use crundi_worker::link::{self, LinkOptions, Outcome};
    use futures_util::{SinkExt, StreamExt};
    use tokio::net::TcpListener;
    use tokio_tungstenite::tungstenite::Message;

    /// The next frame of that type.
    async fn next(ty: &str, ws: &mut tokio_tungstenite::WebSocketStream<tokio::net::TcpStream>) -> Value {
        loop {
            let m = tokio::time::timeout(Duration::from_secs(30), ws.next()).await.expect("a frame in time").expect("link open").unwrap();
            if let Message::Text(t) = m {
                let v: Value = serde_json::from_str(t.as_str()).unwrap();
                if v["type"] == ty {
                    return v;
                }
            }
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn the_worker_announces_storage_and_answers_a_scan_and_a_clean() {
        let fx = fixture("link");
        let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://127.0.0.1:{}", l.local_addr().unwrap().port());
        let cfg = Config { server: Some(url), id: Some("w0123456789".into()), key: Some("cw_w0123456789.c2VjcmV0c2VjcmV0".into()), name: Some("pc".into()), work_dir: fx.work.clone(), ..Config::default() };
        let mut o = LinkOptions::new("headless", Some(fx.root.join("config.json")));
        o.backoff_base = Duration::from_millis(50);
        let h = link::spawn(cfg, o);
        let (s, _) = tokio::time::timeout(Duration::from_secs(20), l.accept()).await.unwrap().unwrap();
        let mut ws = tokio_tungstenite::accept_async(s).await.unwrap();
        let hello = next("hello", &mut ws).await;
        assert!(hello["caps"].as_array().unwrap().iter().any(|c| c == "storage"));
        ws.send(Message::text(json!({"type": "welcome", "proto": 1, "id": "w0123456789", "name": "pc", "server": {"version": "9"}, "caps": ["terminal", "pause", "jobs", "chats"], "settings": {"allowChats": true, "allowCommands": true, "paused": false}}).to_string())).await.unwrap();

        ws.send(Message::text(json!({"type": "storage.scan", "req": "r1"}).to_string())).await.unwrap();
        let rep = next("storage.report", &mut ws).await;
        assert_eq!(rep["req"], "r1");
        assert_eq!(copy(&rep["report"], "chat:c2")["bytes"], 3000 + 600 + 4096);
        assert_eq!(rep["report"]["partial"], false);

        ws.send(Message::text(json!({"type": "storage.clean", "req": "r2", "copies": ["chat:c2", "chat:nope"]}).to_string())).await.unwrap();
        let one = next("storage.progress", &mut ws).await;
        assert_eq!((one["req"].as_str(), one["result"]["id"].as_str(), one["result"]["ok"].as_bool()), (Some("r2"), Some("chat:c2"), Some(true)));
        let done = next("storage.cleaned", &mut ws).await;
        assert_eq!(done["req"], "r2");
        assert_eq!(done["results"].as_array().unwrap().len(), 2);
        assert_eq!(done["results"][1]["refused"], "not-found");
        assert!(done["freed"].as_u64().unwrap() >= 7696);
        assert!(!fx.work.join("beta@copy-c2").exists());
        outside_untouched(&fx);

        // A cleanup asked for while a scan runs takes its turn after it; it is not turned away.
        ws.send(Message::text(json!({"type": "storage.scan", "req": "r3"}).to_string())).await.unwrap();
        ws.send(Message::text(json!({"type": "storage.clean", "req": "r4", "caches": {"own": true}}).to_string())).await.unwrap();
        let (mut report, mut cleaned) = (false, false);
        while !(report && cleaned) {
            let m = tokio::time::timeout(Duration::from_secs(60), ws.next()).await.expect("a frame in time").expect("link open").unwrap();
            let Ok(v) = serde_json::from_str::<Value>(m.to_text().unwrap_or("")) else { continue };
            assert_ne!(v["type"], "storage.busy", "{v}");
            report |= v["type"] == "storage.report" && v["req"] == "r3";
            cleaned |= v["type"] == "storage.cleaned" && v["req"] == "r4";
        }
        outside_untouched(&fx);

        h.ctrl.send(link::Control::Quit).unwrap();
        assert_eq!(h.task.await.unwrap(), Outcome::Quit);
    }
}

// ---- what the server sent a chat (give.rs): counted with the chat's copy, never work, gone with it ----

#[test]
fn files_the_server_sent_a_chat_are_counted_with_its_copy_are_not_work_and_go_with_it() {
    let fx = fixture("given");
    let u = InUse::default();
    // Both chats begin with nothing left to bring back.
    note_state(&fx, "c1", 0);
    note_state(&fx, "c2", 0);
    let before = scan(&fx, &u);
    let (b1, f1) = (copy(&before, "chat:c1")["bytes"].as_u64().unwrap(), copy(&before, "chat:c1")["files"].as_u64().unwrap());
    assert_eq!(copy(&before, "chat:c1")["work"], "no", "{before}");
    assert_eq!(copy(&before, "chat:c2")["work"], "no", "{before}");
    assert!(copy(&before, "chat:c1").get("given").is_none());

    // The server sends each chat a file (a media item, a job's artifacts): beside the chat's folder.
    let g1 = crundi_worker::give::files_dir(&fx.work, "c1");
    assert_eq!(g1, fx.work.join(".crundi-chats/c1.files"));
    write(&g1.join("00aa11bb/report.pdf"), 9000);
    write(&g1.join("22cc33dd/art.tar.gz"), 1000);
    write(&crundi_worker::give::files_dir(&fx.work, "c2").join("44ee55ff/photo.png"), 2500);
    // ...and one for a chat whose folder is gone already.
    write(&crundi_worker::give::files_dir(&fx.work, "c7").join("66aa77bb/old.bin"), 400);

    let after = scan(&fx, &u);
    let c1 = copy(&after, "chat:c1");
    // In the storage figures: part of what that chat keeps on this PC.
    assert_eq!((c1["bytes"].as_u64(), c1["files"].as_u64(), c1["given"].as_u64()), (Some(b1 + 10_000), Some(f1 + 2), Some(10_000)), "{c1}");
    assert_eq!(copy(&after, "chat:c2")["given"], 2500);
    assert_eq!(after["total"].as_u64().unwrap(), before["total"].as_u64().unwrap() + 10_000 + 2500 + 400, "the total has them, the orphan too");
    // Not work: nothing of it is "not brought back", for a git chat or a copy chat.
    assert_eq!((c1["work"].as_str(), copy(&after, "chat:c2")["work"].as_str()), (Some("no"), Some("no")), "{after}");
    assert_eq!(storage::state_of(&fx.work, "c1"), storage::state_of(&fx.work, "c1"));
    let given_line = after["temp"].as_array().unwrap().iter().find(|t| t["id"] == "temp:given").expect("a line for chats whose folder is gone");
    assert_eq!((given_line["bytes"].as_u64(), given_line["files"].as_u64()), (Some(400), Some(1)), "{given_line}");
    // (The pieces line still counts files only: a folder is not a piece.)
    assert_eq!(after["temp"].as_array().unwrap().iter().find(|t| t["id"] == "temp:pieces").unwrap()["bytes"], 700);

    // "Everything finished": the chat's folder goes without anyone confirming, and what it was sent goes with it.
    let r = clean(&fx, &u, json!({"stale": {"over": ["c1"]}}));
    let done = r.iter().find(|x| x["id"] == "chat:c1").unwrap();
    assert_eq!(done["ok"], true, "{done}");
    assert!(done["freed"].as_u64().unwrap() >= b1 + 10_000, "what is freed counts the files it was sent: {done}");
    assert!(!g1.exists() && !fx.work.join("alpha@c1").exists());
    // The other chat's are untouched.
    assert_eq!(std::fs::read(fx.work.join(".crundi-chats/c2.files/44ee55ff/photo.png")).unwrap().len(), 2500);
    // The worker's own temporary files: the orphan's folder goes with them.
    let r = clean(&fx, &u, json!({"caches": {"own": true}}));
    let t = r.iter().find(|x| x["id"] == "temp:given").unwrap();
    assert_eq!((t["ok"].as_bool(), t["freed"].as_u64()), (Some(true), Some(400)), "{t}");
    assert!(!fx.work.join(".crundi-chats/c7.files").exists());
    assert!(fx.work.join(".crundi-chats/c2.files").exists(), "a chat that still has its folder keeps what it was sent");
    outside_untouched(&fx);
}
