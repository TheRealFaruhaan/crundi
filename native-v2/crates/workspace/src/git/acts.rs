//! What can be done in a repository now, and why not (docs/build/redesign-7b.md
//! 4.3; the web's `can` and `why`): the one table, so that a button, a menu's
//! row and a key say the same. And the acts themselves, by name (`Do`): a menu
//! gives one back, git/asks.rs does it.

use super::store::{self, Branch, GitStore, Refs, Repo};
use crundi_core::{day, git_graph::{GraphRow, Worktree}};
use std::rc::Rc;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum What {
    /// What only a server with `git-graph` does.
    Graph,
    /// Needs no branch, and is safe during a merge.
    Fetch,
    /// Pull and Push.
    Sync,
    Checkout,
    Commit,
    Stage,
    /// Moves the branch: it waits for a merge or a rebase under way.
    Write,
}

/// One of the things a menu, a button or a key does.
#[derive(Clone, Debug, PartialEq)]
pub enum Do {
    Checkout(String),
    /// A commit or a tag, on no branch; `name`: what it is called ("" for its hash).
    CheckoutHash { hash: String, name: String },
    NewBranch { at: String, label: String },
    Rename(String),
    Upstream { branch: String, now: String },
    /// `upstream`: the remote branch it follows ("origin/dev"), "" for none.
    DeleteBranch { name: String, upstream: String },
    DeleteRemote(String),
    Merge { from: String, label: String, into: Option<String> },
    /// `branch`: another than the one checked out.
    Rebase { onto: String, label: String, branch: Option<String> },
    CherryPick(Vec<Rc<GraphRow>>),
    Revert(Rc<GraphRow>),
    Reset(Rc<GraphRow>),
    NewTag { at: String, label: String },
    TagPush(String),
    TagDelete { name: String, remote: String },
    Fetch { remote: String, prune: bool },
    /// `how`: "", "merge", "rebase".
    Pull { how: &'static str },
    Push(Push),
    PushTo,
    StashApply(String), StashPop(String), StashDrop(String), StashBranch(String),
    /// Stash a part (`git-stash-parts`): the staged files or the changes (untracked ones with them); `files`, only
    /// these of it (empty: all of that part).
    StashPart { staged: bool, files: Vec<String> },
    Refresh,
    Remotes, Tags,
    Copy { text: String, said: &'static str },
    /// Choose a commit for one cherry-pick with others, or take it out.
    Pick(String),
    // Other screens' (they are there when `Now::has` says so).
    Compare { from: String, to: String },
    Stashes,
    /// What to keep of the files in conflict, of this repository.
    Conflicts(String),
    OpenDiff(File), OpenConflict(File), OpenFile(File), ShowInFiles(File), History(String), Blame(String),
    Stage(Vec<String>), Unstage(Vec<String>), Discard(Vec<String>),
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Push { pub remote: String, pub branch: String, pub track: bool, pub tags: bool, pub force: bool }

/// A changed file, as its row has it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct File { pub file: String, pub from: String, pub status: String, pub staged: bool }

/// Which of the other screens are there to go to.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Has { pub open_file: bool, pub show_in_files: bool, pub pick: bool }

/// How things are in a repository at the moment something is asked of it.
#[derive(Clone, Debug, Default)]
pub struct Now {
    pub repo: Repo,
    /// None: not read yet. Then nothing is off for want of a remote.
    pub refs: Option<Rc<Refs>>,
    /// The server is known to have none of this step's routes.
    pub older: bool,
    /// An operation runs here.
    pub busy: bool,
    /// Signed in as a collaborator: she commits and stages, and nothing else is hers to do here.
    pub collab: bool,
    /// The screen is 900 wide or more.
    pub wide: bool,
    pub has: Has,
    /// The server stashes a part (`git-stash-parts`): the headings' Stash, a file's "Stash this file", the choice.
    pub parts: bool,
    /// The commits chosen for one cherry-pick.
    pub picks: Vec<Rc<GraphRow>>,
}

pub const ON_IT: &str = "This is the branch you are on";
pub const NO_BRANCH: &str = "No branch is checked out";
pub const NO_REMOTE: &str = "This repository has no remote";

impl Now {
    pub fn of(s: &GitStore, repo: &str) -> Now {
        Now {
            repo: s.repo(repo).cloned().unwrap_or_else(|| Repo { repo: repo.into(), ..Default::default() }),
            refs: s.refs(repo).and_then(|r| r.held.clone()),
            older: s.older(),
            busy: s.running(repo).is_some(),
            collab: s.collab,
            // Not for a collaborator, nor before the first commit (the web's rule): hidden there, not off.
            parts: s.caps.is_some_and(|c| c.stash_parts) && !s.collab && !s.repo(repo).is_some_and(|r| r.head.unborn),
            ..Default::default()
        }
    }

    /// Why a part cannot be stashed now: where the plain Stash is off (something under way, an act running, an
    /// older server), checkout's reason; None: it can.
    pub fn stash_off(&self) -> Option<String> {
        self.off(What::Checkout)
    }

    /// The branch checked out, "" for none.
    pub fn branch(&self) -> &str { if self.repo.head.detached { "" } else { &self.repo.head.branch } }
    /// The branch, or HEAD.
    pub fn on(&self) -> &str { match self.branch() { "" => "HEAD", b => b } }
    pub fn upstream(&self) -> &str { self.repo.upstream.as_ref().map_or("", |u| &u.0) }

    fn has_remote(&self) -> Option<bool> {
        if !self.upstream().is_empty() { return Some(true); }
        self.refs.as_ref().map(|r| !r.remotes.is_empty())
    }
    /// The remote a push goes to: Some("") when there is none, None when that is not known yet.
    pub fn remote(&self) -> Option<&str> {
        if let Some((r, _)) = self.upstream().split_once('/') { return Some(r); }
        let r = &self.refs.as_ref()?.remotes;
        Some(r.iter().find(|r| r.name == "origin").or(r.first()).map_or("", |r| &r.name))
    }

    pub fn can(&self, what: What) -> bool {
        let (r, h) = (&self.repo, &self.repo.head);
        if self.collab && !matches!(what, What::Commit | What::Stage) { return false; }
        if self.busy { return false; }
        match what {
            What::Fetch => !self.older && self.has_remote() != Some(false),
            What::Sync => r.doing.is_none() && !h.detached && !h.unborn && self.has_remote() != Some(false),
            What::Checkout => !self.older && r.doing.is_none(),
            What::Commit | What::Stage => true,
            What::Graph => !self.older,
            What::Write => !self.older && r.doing.is_none() && !h.unborn,
        }
    }

    /// Why it cannot be done ("" when nothing is to be said).
    pub fn why(&self, what: What) -> String {
        let h = &self.repo.head;
        if self.older && matches!(what, What::Graph | What::Write | What::Fetch | What::Checkout) { return "Not supported by this server".into(); }
        if self.busy { return "Another git operation is running here".into(); }
        if what == What::Graph { return String::new(); }
        if matches!(what, What::Fetch | What::Sync) && self.has_remote() == Some(false) { return NO_REMOTE.into(); }
        if what == What::Fetch { return String::new(); }
        if what == What::Write && h.unborn { return "No commits yet".into(); }
        if let Some(d) = &self.repo.doing { return format!("Finish the {} first", d.kind); }
        if what == What::Sync && h.detached { return NO_BRANCH.into(); }
        if what == What::Sync && h.unborn { return "No commits yet".into(); }
        String::new()
    }
    /// None when it can be done, else why not.
    pub fn off(&self, what: What) -> Option<String> { (!self.can(what)).then(|| self.why(what)) }

    pub fn info(&self, branch: &str) -> Option<&Branch> { self.refs.as_ref()?.branch(branch) }
    /// Where a branch is checked out, when that is not here: nothing moves, renames or deletes it from here.
    pub fn elsewhere(&self, branch: &str) -> Option<&Worktree> {
        if branch == self.branch() { return None; }
        self.info(branch).and_then(|b| b.worktree.as_ref().filter(|_| !b.current)).or_else(|| store::elsewhere(Some(&self.repo), branch))
    }

    /// The branches `from` can be merged into: the one checked out first, then those no other folder has.
    pub fn targets(&self, from: &str) -> Vec<String> {
        let here = self.on();
        let mut out: Vec<String> = Some(here).filter(|h| *h != from).map(String::from).into_iter().collect();
        out.extend(self.refs.iter().flat_map(|r| &r.branches).filter(|b| b.name != here && b.name != from && self.elsewhere(&b.name).is_none()).map(|b| b.name.clone()));
        out
    }
    /// The one a branch goes into besides the one checked out: the main one where it is there.
    pub fn merge_into(&self, from: &str) -> Option<String> {
        let t = self.targets(from);
        t.iter().find(|t| *t == "main" || *t == "master").or(t.first()).cloned()
    }

    /// When the remotes were last fetched ("" when that is not known).
    pub fn fetched(&self, now: i64) -> String {
        let at = self.refs.iter().flat_map(|r| &r.remotes).filter_map(|r| r.fetched_at.as_deref()).filter_map(crundi_core::time::parse_iso).map(|t| t as i64).max();
        at.map(|t| since(t, now)).unwrap_or_default()
    }
}

/// "n commits", "1 commit".
pub fn plural(n: usize, one: &str) -> String { format!("{n} {one}{}", if n == 1 { "" } else if one.ends_with("ch") { "es" } else { "s" }) }

/// When something was, in the lists' words (the web's `ago`): "now", "5 min", "3 h", "Yesterday", "22 Dec", "22 Dec 2024".
/// Worked out when a row is drawn: nothing here has a clock.
pub fn ago(date: &str) -> String { crundi_core::time::parse_iso(date).map(|t| ago_at(t as i64, now())).unwrap_or_default() }
pub fn now() -> i64 { crundi_core::time::now_secs() as i64 }
pub fn ago_at(t: i64, now: i64) -> String {
    let s = (now - t).max(0);
    if s < 60 { return "now".into(); }
    if s < 3600 { return format!("{} min", s / 60); }
    // (This crate has no date library: here is where the core's times are.)
    let Some(here) = crundi_core::sched::parse_at("1/1/2020, 12:00 PM").map(|d| d.timezone()) else { return String::new() };
    match crundi_core::days::days_between(&here, t * 1000, now * 1000) {
        Some(0) => format!("{} h", s / 3600),
        Some(1) => "Yesterday".into(),
        _ => day::date_text(&here, t * 1000, now * 1000, day::DateOpts { clock: false, ..Default::default() }),
    }
}
/// The day of a date ("22 Dec", "22 Dec 2024"), without its clock.
pub fn day(date: &str) -> String {
    let (Some(t), Some(here)) = (crundi_core::time::parse_iso(date), crundi_core::sched::parse_at("1/1/2020, 12:00 PM").map(|d| d.timezone())) else { return String::new() };
    day::date_text(&here, t as i64 * 1000, now() * 1000, day::DateOpts { clock: false, ..Default::default() })
}
/// A time in full ("22 Dec, 14:02"), for a tooltip.
pub fn long_time(date: &str) -> String {
    let (Some(t), Some(here)) = (crundi_core::time::parse_iso(date), crundi_core::sched::parse_at("1/1/2020, 12:00 PM").map(|d| d.timezone())) else { return String::new() };
    day::date_text(&here, t as i64 * 1000, now() * 1000, day::DateOpts { today: true, ..Default::default() })
}
/// The same with "ago" where it is a length of time.
pub fn since(t: i64, now: i64) -> String { let w = ago_at(t, now); if w.ends_with(" min") || w.ends_with(" h") { w + " ago" } else { w } }

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use core::prelude::v1::test;
    use crate::git::diff::web::fixture;
    use serde_json::{json, Value};

    /// The repositories the fixtures are of, each with what was read of its branches, as the menus meet them.
    pub fn states() -> Vec<(Value, Option<Value>)> {
        let all = fixture("repos-several")["repos"].as_array().unwrap().clone();
        let refs = fixture("refs");
        let mut detached = all[0].clone();
        detached["head"]["detached"] = json!(true);
        detached["upstream"] = Value::Null;
        let mut lone = all[0].clone();
        lone["upstream"] = Value::Null;
        lone["worktrees"] = json!([]);
        let mut unborn = lone.clone();
        unborn["head"]["unborn"] = json!(true);
        let no_remote = { let mut r = refs.clone(); r["remotes"] = json!([]); r["branches"][0]["upstream"] = Value::Null; r };
        let mut merging = all[0].clone();
        merging["doing"] = json!({ "kind": "merge", "label": "Merging" });
        vec![(all[0].clone(), Some(refs.clone())), (detached, Some(refs.clone())), (lone.clone(), Some(no_remote)), (lone, None), (unborn, Some(refs.clone())), (merging, Some(refs))]
    }
    pub fn now_of(repo: &Value, refs: Option<&Value>) -> Now {
        Now { repo: Repo::read(repo), refs: refs.map(|r| Rc::new(Refs::read(r))), wide: true, has: Has { open_file: true, show_in_files: true, pick: true }, ..Default::default() }
    }

    #[test]
    fn when_something_was() {
        let t = |s: &str| crundi_core::sched::parse_at(s).unwrap().timestamp();
        let now = t("12/23/2026, 3:00 PM");
        for (when, words, long) in [("12/23/2026, 2:59 PM", "1 min", "1 min ago"), ("12/23/2026, 3:00 PM", "now", "now"), ("12/23/2026, 9:30 AM", "5 h", "5 h ago"), ("12/22/2026, 11:59 PM", "Yesterday", "Yesterday"), ("12/9/2026, 8:00 AM", "9 Dec", "9 Dec"), ("12/9/2025, 8:00 AM", "9 Dec 2025", "9 Dec 2025")] {
            assert_eq!((ago_at(t(when), now).as_str(), since(t(when), now).as_str()), (words, long));
        }
        assert_eq!((plural(1, "commit"), plural(2, "branch"), ago("no date")), ("1 commit".into(), "2 branches".into(), String::new()));
    }

    #[test]
    fn where_a_branch_can_go() {
        let s = states();
        let n = now_of(&s[0].0, s[0].1.as_ref());
        assert_eq!((n.on(), n.remote(), n.upstream()), ("dev", Some("origin"), "origin/dev"));
        assert_eq!(n.elsewhere("fix/login").unwrap().place(), "../demo-fix");
        // (fix/login is checked out in another folder.)
        assert_eq!(n.targets("feature/x"), ["dev", "feature/old", "main"].into_iter().filter(|b| *b == "dev" || n.info(b).is_some()).collect::<Vec<_>>());
        assert!(!n.targets("dev").contains(&"dev".to_string()));
        assert_eq!(n.can(What::Write), true);
        let busy = Now { busy: true, ..n.clone() };
        assert_eq!((busy.can(What::Fetch), busy.why(What::Graph)), (false, "Another git operation is running here".to_string()));
        let old = Now { older: true, ..n };
        assert_eq!((old.can(What::Sync), old.off(What::Checkout)), (true, Some("Not supported by this server".into())));
        let n = now_of(&s[3].0, None);
        assert_eq!((n.remote(), n.can(What::Sync)), (None, true), "not known yet: nothing is off for it");
        let n = now_of(&s[2].0, s[2].1.as_ref());
        assert_eq!((n.remote(), n.off(What::Fetch)), (Some(""), Some(NO_REMOTE.into())));
    }
}
