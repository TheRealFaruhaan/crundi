//! What is known of a project's git (docs/build/redesign-8-4a.md 3.2; the
//! web's "The data layer" in app/vendor/crundi-git.js): its repositories, the
//! `info` of each on view, their refs and stashes, the pages of their graphs,
//! and the operations that run.
//!
//! - One `GitStore` for a project (`of`), kept while other projects are open:
//!   what it knew is on show at once on the way back.
//! - It asks while a screen holds it (`show`), by the rules of git/poll.rs.
//!   The operations that run are asked for every 1.5 s, and only those.
//! - It tells by repository and by kind (`News`). An answer equal to what is
//!   held tells nobody; one that came too late (another project's turn,
//!   another search of the graph) changes nothing.
//!
//! The rules have no server in them: `asks` holds the calls to send, `took`
//! an answer, `news` what to tell. `pump` is the part that sends.

use super::poll::{Asker, Next, EVERY};
use crundi_core::{api::{Api, ApiError, ApiResult}, git_graph::{GraphRow, RefMark, Worktree}};
use gpui::*;
use serde_json::{json, Map, Value};
use std::{collections::HashMap, rc::Rc, time::Duration};

/// An operation that runs is asked for this often.
pub const OP_EVERY: Duration = Duration::from_millis(1500);
/// A page of the graph, the most rows one answer has, and how many pages a quiet read asks for besides the first.
pub const PAGE: usize = 100;
const MOST: usize = 300;
const PAGES: usize = 8;
/// The web's OLDER.
pub const OLDER: &str = "This server does not support it yet. Update the server to use it";

fn text(v: &Value, k: &str) -> String { v[k].as_str().unwrap_or("").to_string() }
fn yes(v: &Value, k: &str) -> bool { v[k].as_bool().unwrap_or(false) }
fn num(v: &Value, k: &str) -> usize { v[k].as_u64().unwrap_or(0) as usize }
fn list<T>(v: &Value, k: &str, f: impl Fn(&Value) -> T) -> Vec<T> { v[k].as_array().map(|a| a.iter().map(f).collect()).unwrap_or_default() }

/// Why something was refused, in the server's words.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Fail {
    pub code: String,
    pub error: String,
    pub detail: String,
    /// The whole answer: a preview, the files in the way, the refs that are gone.
    pub answer: Value,
}

impl Fail {
    pub fn new(code: &str, error: &str) -> Fail { Fail { code: code.into(), error: error.into(), ..Default::default() } }
    pub fn older() -> Fail { Fail::new("unsupported-server", OLDER) }
    /// What a collaborator is not asked for (the server's words when it refuses her).
    pub fn collab() -> Fail { Fail::new("forbidden", "Not available to collaborator access.") }
    /// The sign-in ended before the answer came: nobody is told of it.
    pub fn late() -> Fail { Fail::new("signed-out", "") }
    pub fn offline() -> Fail { Fail::new("offline", "The server cannot be reached. Check the connection and try again.") }
    fn read(v: Value) -> Fail {
        let code = match v["code"].as_str() { Some(c) => c, None => "git" };
        let error = match v["error"].as_str() { Some(e) if !e.is_empty() => e, _ => "Git could not do it" };
        // A worktree whose main repository is gone (card cfe17c00): the server's words, and the path it names with them.
        let (detail, path) = (text(&v, "detail"), text(&v, "path"));
        let detail = if detail.is_empty() && code == "main-gone" && !path.is_empty() && !error.contains(&path) { path } else { detail };
        Fail { code: code.into(), error: error.into(), detail, answer: v }
    }
}

pub type Answer = Result<Value, Fail>;

/// The server's answer, or why there is none. None: the sign-in ended.
pub fn read(r: ApiResult) -> Option<Answer> {
    Some(match r {
        Ok(v) if yes(&v, "ok") => Ok(v),
        Ok(v) => Err(Fail::read(v)),
        Err(ApiError::SignedOut) => return None,
        // (An older server answers a route it has not with these words; a missing project is said in others.)
        Err(ApiError::Status(404, m)) if m.is_empty() || m.eq_ignore_ascii_case("not found") => Err(Fail::older()),
        Err(ApiError::Status(404, m)) => Err(Fail::new("no-project", &m)),
        Err(ApiError::Status(403, m)) => Err(Fail::new("forbidden", if m.is_empty() { "Git could not do it" } else { &m })),
        Err(ApiError::Status(n, m)) => Err(Fail { detail: if m.is_empty() { format!("The server answered {n}") } else { m }, ..Fail::new("git", "Git could not do it") }),
        Err(ApiError::Net(_)) => Err(Fail::offline()),
    })
}

/// What the server can do (redesign-8-4a.md 3.1).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Caps {
    pub repos: bool, pub graph: bool, pub commit_act: bool,
    /// `git-stash-parts`: stash-save takes `what` (staged, unstaged) and `files`; an older server would stash everything.
    pub stash_parts: bool,
}

impl Caps {
    pub fn of(list: &[String]) -> Caps { let has = |n: &str| list.iter().any(|c| c == n); Caps { repos: has("git-repos"), graph: has("git-graph"), commit_act: has("git-commit-act"), stash_parts: has("git-stash-parts") } }
    /// What the shell knows of the server; asked for here (blocking) while it does not know yet. None: not reached.
    fn read(known: Option<Caps>, api: &Api) -> Option<Caps> {
        known.or_else(|| {
            let h = crundi_core::api::handshake(api.base()).ok()?;
            Some(Caps::of(&h.pointer("/server/capabilities").and_then(Value::as_array).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect::<Vec<_>>()).unwrap_or_default()))
        })
    }
}

// ─── What the server says ───

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Head { pub branch: String, pub detached: bool, pub hash: String, pub short: String, pub unborn: bool }

impl Head {
    fn read(v: &Value) -> Head { Head { branch: text(v, "branch"), detached: yes(v, "detached"), hash: text(v, "hash"), short: text(v, "short"), unborn: yes(v, "unborn") } }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Counts { pub files: usize, pub staged: usize, pub unstaged: usize, pub untracked: usize, pub conflicted: usize }

/// A merge, rebase, cherry-pick or revert under way.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Doing {
    /// merge, rebase, cherry-pick, revert; `conflicts`: files in conflict with nothing under way (a stash applied).
    pub kind: String,
    pub label: String, pub step: usize, pub of: usize, pub can_skip: bool,
    /// What git will write as the commit's message.
    pub message: String,
}

/// A side of a conflict: the branch or commit it is of.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct SideOf { pub label: String, pub sub: String, pub yours: bool }
impl SideOf { pub fn read(v: &Value) -> SideOf { SideOf { label: text(v, "label"), sub: text(v, "sub"), yours: yes(v, "yours") } } }
/// A file in conflict, and in which way ("deleted-by-us").
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ConflictFile { pub file: String, pub kind: String, pub binary: bool, pub submodule: bool, pub hunks: usize }
/// What `/api/git/conflicts` says.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Conflicts { pub files: Vec<ConflictFile>, pub resolved: Vec<String>, pub a: SideOf, pub b: SideOf, pub can_continue: Option<bool> }
impl Conflicts {
    fn read(v: &Value) -> Conflicts {
        Conflicts {
            files: list(v, "files", |f| ConflictFile { file: text(f, "file"), kind: text(f, "kind"), binary: yes(f, "binary"), submodule: yes(f, "submodule"), hunks: num(f, "hunks") }),
            resolved: list(v, "resolved", |f| f.as_str().unwrap_or("").to_string()),
            a: SideOf::read(&v["sides"]["a"]), b: SideOf::read(&v["sides"]["b"]), can_continue: v["canContinue"].as_bool(),
        }
    }
    /// How a file is in conflict: "deleted in main", "both changed it".
    pub fn words(&self, kind: &str) -> String {
        let side = |verb: &str, s: &SideOf| if s.label.is_empty() { format!("{verb} on one side") } else { format!("{verb} in {}", s.label) };
        match kind {
            "both-added" => "both added it".into(), "both-deleted" => "both deleted it".into(),
            "deleted-by-us" => side("deleted", &self.a), "deleted-by-them" => side("deleted", &self.b),
            "added-by-us" => side("added", &self.a), "added-by-them" => side("added", &self.b),
            _ => "both changed it".into(),
        }
    }
}

/// A repository of the project, as `/api/git/repos` lists it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Repo {
    /// Its folder from the project's ("" for the project's own).
    pub repo: String,
    pub name: String,
    /// What the repository button says: its name, or, when two share it, the shortest end of the path that tells them
    /// apart (`work/api`). The server's, else worked out by `labelled` (card cfe17c00).
    pub label: String,
    pub dir: String,
    pub kind: String,
    pub above: bool,
    pub linked_to: Option<Value>,
    pub rev: String,
    pub head: Head,
    /// The branch it follows, and whether that is gone from the remote.
    pub upstream: Option<(String, bool)>,
    pub ahead: usize,
    pub behind: usize,
    pub counts: Counts,
    /// None: an older server does not say.
    pub stashes: Option<usize>,
    pub doing: Option<Doing>,
    /// The other worktrees: the branch checked out in each, and where.
    pub worktrees: Vec<(String, Worktree)>,
    /// It could not be read.
    pub error: String,
}

fn worktree(v: &Value) -> Worktree { Worktree { dir: text(v, "dir"), name: text(v, "name"), short: v["short"].as_str().map(String::from) } }

impl Repo {
    pub(super) fn read(v: &Value) -> Repo {
        let c = &v["counts"];
        let d = &v["doing"];
        Repo {
            repo: text(v, "repo"), name: text(v, "name"), label: text(v, "label"), dir: text(v, "dir"), kind: text(v, "kind"), above: yes(v, "above"),
            linked_to: Some(v["linkedTo"].clone()).filter(|x| !x.is_null()),
            rev: text(v, "rev"),
            head: Head::read(&v["head"]),
            upstream: v["upstream"]["name"].as_str().map(|n| (n.to_string(), yes(&v["upstream"], "gone"))),
            ahead: num(v, "ahead"), behind: num(v, "behind"),
            counts: Counts { files: num(c, "files"), staged: num(c, "staged"), unstaged: num(c, "unstaged"), untracked: num(c, "untracked"), conflicted: num(c, "conflicted") },
            stashes: v["stashes"].as_u64().map(|n| n as usize),
            doing: d.is_object().then(|| Doing { kind: text(d, "kind"), label: text(d, "label"), step: num(d, "step"), of: num(d, "of"), can_skip: yes(d, "canSkip"), message: text(d, "message") }),
            worktrees: list(v, "worktrees", |w| (if yes(w, "current") { String::new() } else { text(w, "branch") }, worktree(w))).into_iter().filter(|(b, _)| !b.is_empty()).collect(),
            error: text(v, "error"),
        }
    }

    /// The one repository of an older server, from its `info`.
    fn older(project: &str, v: &Value) -> Repo {
        let branch = text(v, "branch");
        let detached = branch == "HEAD";
        let mut c = Counts::default();
        let mut seen = std::collections::HashSet::new();
        for f in v["files"].as_array().into_iter().flatten() {
            if seen.insert(text(f, "file")) { c.files += 1; }
            if text(f, "status") == "untracked" { c.untracked += 1 } else if yes(f, "staged") { c.staged += 1 } else { c.unstaged += 1 }
            let xy = text(f, "xy");
            if xy.contains('U') || xy == "AA" || xy == "DD" { c.conflicted += 1; }
        }
        Repo {
            name: project.into(), kind: "root".into(),
            head: Head { branch: if detached { String::new() } else { branch }, detached, ..Default::default() },
            ahead: num(v, "ahead"), behind: num(v, "behind"), counts: c, ..Default::default()
        }
    }

    /// What is drawn of it: all but the rev.
    fn drawn(&self) -> Repo { Repo { rev: String::new(), ..self.clone() } }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Branch {
    pub name: String, pub hash: String, pub short: String, pub subject: String, pub date: String,
    pub current: bool,
    pub upstream: Option<String>,
    /// What it follows is no longer on the remote.
    pub gone: bool,
    pub ahead: usize, pub behind: usize,
    pub merged: bool,
    pub worktree: Option<Worktree>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct RemoteBranch { pub name: String, pub hash: String, pub short: String, pub subject: String, pub date: String, pub local: Option<String> }

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Remote { pub name: String, pub url: String, pub fetched_at: Option<String>, pub branches: Vec<RemoteBranch> }

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Tag { pub name: String, pub hash: String, pub short: String, pub annotated: bool, pub message: String, pub date: String }

/// Every branch, remote and tag of a repository.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Refs { pub head: Head, pub branches: Vec<Branch>, pub remotes: Vec<Remote>, pub tags: Vec<Tag> }

impl Refs {
    pub fn read(v: &Value) -> Refs {
        let opt = |v: &Value, k: &str| v[k].as_str().map(String::from);
        Refs {
            head: Head::read(&v["head"]),
            branches: list(v, "branches", |b| Branch {
                name: text(b, "name"), hash: text(b, "hash"), short: text(b, "short"), subject: text(b, "subject"), date: text(b, "date"),
                current: yes(b, "current"), upstream: opt(b, "upstream"), gone: yes(b, "gone"), ahead: num(b, "ahead"), behind: num(b, "behind"), merged: yes(b, "merged"),
                worktree: b["worktree"].is_object().then(|| worktree(&b["worktree"])),
            }),
            remotes: list(v, "remotes", |r| Remote {
                name: text(r, "name"), url: text(r, "url"), fetched_at: opt(r, "fetchedAt"),
                branches: list(r, "branches", |b| RemoteBranch { name: text(b, "name"), hash: text(b, "hash"), short: text(b, "short"), subject: text(b, "subject"), date: text(b, "date"), local: opt(b, "local") }),
            }),
            tags: list(v, "tags", |t| Tag { name: text(t, "name"), hash: text(t, "hash"), short: text(t, "short"), annotated: yes(t, "annotated"), message: text(t, "message"), date: text(t, "date") }),
        }
    }
    pub fn branch(&self, name: &str) -> Option<&Branch> { self.branches.iter().find(|b| b.name == name) }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Stash { pub hash: String, pub message: String, pub branch: String, pub date: String, pub files: usize }

impl Stash {
    pub fn read(v: &Value) -> Vec<Stash> { list(v, "stashes", |s| Stash { hash: text(s, "hash"), message: text(s, "message"), branch: text(s, "branch"), date: text(s, "date"), files: num(s, "files") }) }
}

/// Something git is doing, or did.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Op {
    pub id: String, pub act: String, pub repo: String, pub title: String,
    /// "running", "done", "failed", "cancelled".
    pub state: String,
    pub line: String,
    pub pct: Option<u64>,
    pub can_cancel: bool,
    pub said: String,
    pub result: Value,
    pub error: Option<Fail>,
}

impl Op {
    pub fn read(v: &Value, repo: &str) -> Op {
        Op {
            id: text(v, "id"), act: text(v, "act"), repo: v["repo"].as_str().unwrap_or(repo).into(), title: text(v, "title"), state: text(v, "state"), line: text(v, "line"),
            pct: v["pct"].as_u64(), can_cancel: yes(v, "canCancel"), said: text(v, "said"), result: v["result"].clone(),
            error: v["error"].is_object().then(|| Fail::read(v["error"].clone())),
        }
    }
    pub fn runs(&self) -> bool { self.state == "running" }
}

// ─── What is kept ───

/// Something read when it is asked for: what is held, and why the last read failed.
#[derive(Clone, Debug)]
pub struct Read<T> { pub held: Option<Rc<T>>, pub error: Option<Fail>, pub reading: bool, load: u64 }
impl<T> Default for Read<T> { fn default() -> Self { Read { held: None, error: None, reading: false, load: 0 } } }

impl<T: PartialEq> Read<T> {
    /// A read's answer. True: it says something new.
    fn took(&mut self, load: u64, r: Result<T, Fail>) -> bool {
        if load != self.load { return false; }
        self.reading = false;
        match r {
            Ok(v) => {
                let new = self.error.take().is_some() || self.held.as_deref() != Some(&v);
                if self.held.as_deref() != Some(&v) { self.held = Some(Rc::new(v)); }
                new
            }
            Err(f) => { let new = self.error.as_ref() != Some(&f); self.error = Some(f); new }
        }
    }
}

/// The labels an older server does not give, by its rule (docs/build/next-4.md D): a name that no other repository of the
/// list has is the label; two that share one get the shortest end of their folder's path that no other of that name ends in.
pub fn labelled(mut repos: Vec<Repo>) -> Vec<Repo> {
    let shown = |r: &Repo| if r.name.is_empty() { r.repo.clone() } else { r.name.clone() };
    let parts = |r: &Repo| -> Vec<String> { let p = if r.dir.is_empty() { &r.repo } else { &r.dir }; p.split(['/', '\\']).filter(|x| !x.is_empty()).map(String::from).collect() };
    let names: Vec<String> = repos.iter().map(shown).collect();
    let paths: Vec<Vec<String>> = repos.iter().map(parts).collect();
    let end = |p: &[String], k: usize| p[p.len().saturating_sub(k)..].join("/");
    for (i, r) in repos.iter_mut().enumerate() {
        if !r.label.is_empty() { continue; }
        let others: Vec<usize> = (0..names.len()).filter(|&j| j != i && names[j] == names[i]).collect();
        if others.is_empty() { continue; }
        let p = &paths[i];
        r.label = (1..=p.len()).find(|&k| others.iter().all(|&j| end(&paths[j], k) != end(p, k))).map_or_else(|| end(p, p.len()), |k| end(p, k));
    }
    repos
}

/// A repository's graph as far as it was read.
#[derive(Clone, Debug, Default)]
pub struct Graph {
    /// Only these branches (None: all).
    pub refs: Option<Vec<String>>,
    pub search: String,
    pub rows: Rc<Vec<Rc<GraphRow>>>,
    cursor: Option<String>,
    /// There are no older commits.
    pub done: bool,
    /// A page is on its way; `quiet`: what is drawn is read again, with nothing said of it.
    pub loading: bool,
    pub quiet: bool,
    /// A search's answer, or an older server's: no lanes.
    pub flat: bool,
    pub older: bool,
    pub error: Option<Fail>,
    pub rev: String,
    /// The repository moved since.
    pub stale: bool,
    /// Whether it was ever answered.
    pub read: bool,
    /// A search, a filter or a reset: an answer from before it is dropped.
    load: u64,
    dropped: bool,
    want_more: bool,
}

impl Graph {
    /// New rows in the place of the old: one that is as it was stays the same one, so what was laid out for it stays too.
    fn splice(&mut self, rows: Vec<GraphRow>) {
        let old: HashMap<&str, &Rc<GraphRow>> = self.rows.iter().map(|r| (r.hash.as_str(), r)).collect();
        let new = rows.into_iter().map(|r| match old.get(r.hash.as_str()) { Some(o) if ***o == r => Rc::clone(o), _ => Rc::new(r) }).collect();
        self.rows = Rc::new(new);
    }
    fn add(&mut self, rows: Vec<GraphRow>) { let all = self.rows.iter().cloned().chain(rows.into_iter().map(Rc::new)).collect(); self.rows = Rc::new(all); }
}

#[derive(Default)]
struct Place {
    info: Option<Rc<Value>>,
    /// The repository's rev its info was read at.
    info_rev: String,
    info_error: Option<Fail>,
    /// The rev its read failed at: not asked for again until that moves, or Try again.
    held: Option<String>,
    reading: bool,
    wanted: bool,
    graph: Graph,
    refs: Read<Refs>,
    stashes: Read<Vec<Stash>>,
    conflicts: Read<Conflicts>,
    /// The repository's rev the conflicts were asked for at.
    conflicts_rev: String,
}

/// The repositories of the project.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Repos { pub rev: String, pub truncated: bool, pub older: bool, pub repos: Vec<Repo> }

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Kind {
    /// The repositories: which there are, and what is said of each.
    Repos,
    /// A repository's changes (`info`).
    Changes,
    Graph,
    Refs,
    Stashes,
    Ops,
    /// It moved: what is on show of it and was read apart (a commit, a comparison) may be old.
    Moved,
    /// An act was sent: what is said of the ones before it is old.
    Began,
    /// An act stopped on conflicts and the screen it was asked from is gone: `take_conflicts` says where.
    Conflicts,
}

/// What changed, and of which repository.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct News { pub repo: String, pub kind: Kind }

/// A question for the server, and what its answer is for.
#[derive(Clone, Debug, PartialEq)]
pub enum Ask {
    Caps,
    Repos { since: String, fresh: bool },
    /// An older server's repositories: its one info.
    Older,
    Info { repo: String, rev: String, since: String },
    Graph { repo: String, load: u64, page: Page, limit: usize, cursor: Option<String> },
    Refs { repo: String, load: u64 },
    Stashes { repo: String, load: u64 },
    Conflicts { repo: String, load: u64 },
    Op { id: String },
}

/// Which read of the graph it is.
#[derive(Clone, Debug, PartialEq)]
pub enum Page {
    First,
    Next,
    /// The first pages again, after a next page said that the branches moved.
    Again,
    /// Read again quietly; `want` rows were there. The pages after the first bring what came before them.
    Quiet { want: usize },
    More { want: usize, left: usize, before: Vec<GraphRow>, flat: bool, rev: String },
}

pub struct GitStore {
    pub project: String,
    /// None until the server was asked.
    pub caps: Option<Caps>,
    /// Signed in as a collaborator (the state's role): her own branch, read and committed through her own routes; the
    /// owner's (the graph, the branches, stashes, conflicts, acts) are never asked (the web's `collab()`).
    pub collab: bool,
    pub list: Option<Rc<Repos>>,
    /// Nothing could be read; or the list on show could not be asked for again.
    pub error: Option<Fail>,
    pub stale: Option<Fail>,
    places: HashMap<String, Place>,
    /// In the order they started.
    pub ops: Vec<Op>,
    asker: Asker,
    /// The turn of the question about the repositories; and this sign-in's, which every other answer is held to.
    asked: u64,
    turn: u64,
    fresh: bool,
    /// The repositories wait for what the server can do.
    waits: bool,
    timer: Option<Task<()>>,
    op_timer: Option<Task<()>>,
    asking_ops: Vec<String>,
    /// Whose conflicts wait to be shown.
    conflicts: Option<String>,
    asks: Vec<Ask>,
    news: Vec<News>,
    _session: Option<(Subscription, Subscription, Subscription)>,
}

impl EventEmitter<News> for GitStore {}

impl GitStore {
    pub fn new(project: &str) -> GitStore {
        GitStore { project: project.into(), caps: None, collab: false, list: None, error: None, stale: None, places: Default::default(), ops: vec![], asker: Default::default(), asked: 0, turn: 0, fresh: false, waits: false, timer: None, op_timer: None, asking_ops: vec![], conflicts: None, asks: vec![], news: vec![], _session: None }
    }

    fn tell(&mut self, repo: &str, kind: Kind) { let n = News { repo: repo.into(), kind }; if !self.news.contains(&n) { self.news.push(n); } }
    fn place(&mut self, repo: &str) -> &mut Place { self.places.entry(repo.to_string()).or_default() }

    // ── what is read from it ──

    pub fn repo(&self, repo: &str) -> Option<&Repo> { self.list.as_ref()?.repos.iter().find(|r| r.repo == repo) }
    pub fn info(&self, repo: &str) -> Option<&Rc<Value>> { self.places.get(repo)?.info.as_ref() }
    pub fn info_error(&self, repo: &str) -> Option<&Fail> { self.places.get(repo)?.info_error.as_ref() }
    pub fn graph(&self, repo: &str) -> Option<&Graph> { self.places.get(repo).map(|p| &p.graph) }
    pub fn refs(&self, repo: &str) -> Option<&Read<Refs>> { self.places.get(repo).map(|p| &p.refs) }
    pub fn stashes(&self, repo: &str) -> Option<&Read<Vec<Stash>>> { self.places.get(repo).map(|p| &p.stashes) }
    /// The files in conflict, read while there are any or something is under way.
    pub fn conflicts(&self, repo: &str) -> Option<&Rc<Conflicts>> { self.places.get(repo)?.conflicts.held.as_ref() }
    /// The changes on show are of an earlier state than the list tells of.
    pub fn behind(&self, repo: &str) -> bool { self.places.get(repo).zip(self.repo(repo)).is_some_and(|(p, r)| !self.older() && p.info_rev != r.rev) }
    pub fn running(&self, repo: &str) -> Option<&Op> { self.ops.iter().find(|o| o.runs() && o.repo == repo) }

    pub fn has_graph(&self) -> bool { self.caps.is_some_and(|c| c.graph) }
    /// The owner's newer routes are asked here: the server has them and this is not a collaborator.
    pub fn full(&self) -> bool { self.has_graph() && !self.collab }
    /// The history is read as a plain log (an older server's, or a collaborator's own branch).
    fn flat_log(&self) -> bool { self.caps.is_some_and(|c| !c.graph || self.collab) }
    /// The server is known to have none of the newer routes. (Not asked yet is not that.)
    pub fn older(&self) -> bool { self.caps.is_some_and(|c| !c.graph) }

    /// An act stopped on conflicts here, and nobody is there to show them: the next screen of this project does.
    pub fn leave_conflicts(&mut self, repo: &str) { self.conflicts = Some(repo.into()); self.tell(repo, Kind::Conflicts); }
    pub fn take_conflicts(&mut self) -> Option<String> { self.conflicts.take() }

    // ── the repositories ──

    /// Ask for the repositories. `fresh`: what the server holds of them too.
    pub fn refresh(&mut self, fresh: bool) {
        self.timer = None;
        if self.project.is_empty() { return; }
        let Some(turn) = self.asker.start() else { self.fresh |= fresh; return };
        self.asked = turn;
        self.ask_repos(fresh);
    }
    fn ask_repos(&mut self, fresh: bool) {
        self.asks.push(match self.caps {
            None => { self.fresh |= fresh; self.waits = true; Ask::Caps }
            Some(c) if c.repos => Ask::Repos { since: self.list.as_ref().filter(|_| !fresh).map(|l| l.rev.clone()).unwrap_or_default(), fresh },
            Some(_) => Ask::Older,
        });
    }

    /// The question is answered: ask once more, or in 8 s.
    fn ended(&mut self) -> Next {
        let next = self.asker.ended(self.asked).unwrap_or(Next::Nothing);
        if next == Next::Ask { let f = std::mem::take(&mut self.fresh); self.refresh(f); return Next::Nothing; }
        next
    }

    fn took_repos(&mut self, r: Answer, fresh: bool) {
        let v = match r {
            Err(f) if f.code == "unsupported-server" => { self.asks.push(Ask::Older); return; }
            Err(f) => {
                // What is on show stays, and why it may be old is said over it.
                if self.list.is_none() || f.code == "not-a-repo" || f.code == "no-project" {
                    self.stale = None;
                    if self.error.as_ref() != Some(&f) { self.error = Some(f); self.list = None; self.tell("", Kind::Repos); }
                } else if self.stale.as_ref() != Some(&f) { self.stale = Some(f); self.tell("", Kind::Repos); }
                return;
            }
            Ok(v) => v,
        };
        if self.stale.take().is_some() { self.tell("", Kind::Repos); }
        if fresh { for p in self.places.values_mut().filter(|p| p.info_error.is_some()) { p.held = None; p.info_rev.clear(); } }
        if yes(&v, "same") { return self.read_behind(); }
        let new = Repos { rev: text(&v, "rev"), truncated: yes(&v, "truncated"), older: false, repos: labelled(list(&v, "repos", Repo::read)) };
        let ops: Vec<Op> = v["repos"].as_array().into_iter().flatten().filter(|r| r["op"].is_object()).map(|r| Op::read(&r["op"], &text(r, "repo"))).collect();
        self.put_list(new);
        // An operation the list no longer shows ended while nobody looked, or the server started again: it is asked.
        let gone: Vec<String> = self.ops.iter().filter(|o| o.runs() && !ops.iter().any(|x| x.id == o.id)).map(|o| o.id.clone()).collect();
        for id in gone { self.ask_op(&id); }
        for o in ops { self.track(o); }
        self.read_behind();
    }

    fn put_list(&mut self, new: Repos) {
        let old = self.list.take();
        let drawn = |l: &Repos| (l.truncated, l.older, l.repos.iter().map(Repo::drawn).collect::<Vec<_>>());
        let changed = self.error.take().is_some() || old.as_ref().is_none_or(|o| drawn(o) != drawn(&new));
        let moved: Vec<String> = new.repos.iter().filter(|r| old.as_ref().and_then(|o| o.repos.iter().find(|x| x.repo == r.repo)).is_none_or(|o| o.rev != r.rev || new.older)).map(|r| r.repo.clone()).collect();
        for r in &moved {
            let p = self.place(r);
            // Read again when it is on view (its screen asks); until then it is known to be old. A read on its way was
            // asked before this: it is old too, and its answer asks once more (card 312160ec).
            if p.graph.read || p.graph.loading { p.graph.stale = true; }
        }
        self.places.retain(|k, _| new.repos.iter().any(|r| r.repo == *k));
        if let [only] = &new.repos[..] { let r = only.repo.clone(); self.place(&r).wanted = true; }
        self.list = Some(Rc::new(new));
        if changed { self.tell("", Kind::Repos); }
        if old.is_some() { for r in moved { self.tell(&r, Kind::Moved); } }
    }

    fn took_older(&mut self, r: Answer) {
        let v = match r {
            Ok(v) => v,
            Err(f) => {
                let f = if matches!(f.code.as_str(), "offline" | "no-project" | "unsupported-server") { f } else { Fail { detail: f.error, ..Fail::new("not-a-repo", "Not a git repository") } };
                if f.code == "offline" && self.list.is_some() { if self.stale.as_ref() != Some(&f) { self.stale = Some(f); self.tell("", Kind::Repos); } return; }
                if self.error.as_ref() != Some(&f) { self.error = Some(f); self.list = None; self.places.clear(); self.tell("", Kind::Repos); }
                return;
            }
        };
        if self.stale.take().is_some() { self.tell("", Kind::Repos); }
        // Compared: equal is the same as `same`.
        if self.error.is_none() && self.info("").is_some_and(|i| **i == v) { return; }
        let one = Repo::older(&self.project, &v);
        self.put_list(Repos { older: true, repos: vec![one], ..Default::default() });
        self.place("").info = Some(Rc::new(v));
        self.tell("", Kind::Changes);
    }

    // ── a repository's info ──

    /// A repository is on view (its changes are drawn), or no more.
    pub fn want(&mut self, repo: &str, on: bool) {
        if self.place(repo).wanted == on { return; }
        self.place(repo).wanted = on;
        if on { self.read_behind(); }
    }

    /// Every repository on view whose info is of another rev is read; one whose read failed at this very rev is not.
    fn read_behind(&mut self) {
        let Some(l) = self.list.clone() else { return };
        if l.older { return; }
        for r in &l.repos {
            let p = self.place(&r.repo);
            if r.error.is_empty() && p.wanted { self.read_conflicts(r); }
            let p = self.place(&r.repo);
            if !r.error.is_empty() || p.reading || !p.wanted || p.held.as_ref() == Some(&r.rev) || (p.info.is_some() && p.info_rev == r.rev) { continue; }
            p.reading = true;
            let since = if p.info.is_some() { p.info_rev.clone() } else { String::new() };
            self.asks.push(Ask::Info { repo: r.repo.clone(), rev: r.rev.clone(), since });
        }
    }

    /// The files in conflict, once for each state of the repository; none are kept once nothing is in conflict or under way.
    fn read_conflicts(&mut self, r: &Repo) {
        let on = self.full() && (r.doing.is_some() || r.counts.conflicted > 0);
        let p = self.place(&r.repo);
        if !on {
            p.conflicts_rev.clear();
            if p.conflicts.held.is_some() { p.conflicts = Read { load: p.conflicts.load + 1, ..Default::default() }; self.tell(&r.repo, Kind::Changes); }
            return;
        }
        if p.conflicts_rev == r.rev { return; }
        p.conflicts_rev = r.rev.clone();
        p.conflicts.load += 1;
        let load = p.conflicts.load;
        self.asks.push(Ask::Conflicts { repo: r.repo.clone(), load });
    }

    fn took_info(&mut self, repo: &str, rev: &str, r: Answer) {
        let p = self.place(repo);
        p.reading = false;
        let new = match r {
            Err(f) => { p.held = Some(rev.into()); let new = p.info_error.as_ref() != Some(&f); p.info_error = Some(f); new }
            Ok(v) => {
                p.held = None;
                p.info_rev = rev.into();
                let was = p.info_error.take().is_some();
                let new = !yes(&v, "same") && p.info.as_deref() != Some(&v);
                if new { p.info = Some(Rc::new(v)); }
                was || new
            }
        };
        if new { self.tell(repo, Kind::Changes); }
        // It moved once more while it was read.
        self.read_behind();
    }

    /// Try again.
    pub fn retry_info(&mut self, repo: &str) {
        let p = self.place(repo);
        p.held = None; p.info_rev.clear(); p.wanted = true;
        if p.info_error.take().is_some() { self.tell(repo, Kind::Changes); }
        self.read_behind();
    }

    // ── branches, tags, stashes ──

    /// Read the branches, remotes and tags (what is held stays on show meanwhile).
    pub fn read_refs(&mut self, repo: &str) {
        let (caps, collab) = (self.caps, self.collab);
        let p = self.place(repo);
        p.refs.load += 1;
        let load = p.refs.load;
        if caps.is_some_and(|c| !c.graph) || collab { if p.refs.took(load, Err(if collab { Fail::collab() } else { Fail::older() })) { self.tell(repo, Kind::Refs); } return; }
        p.refs.reading = true;
        self.asks.push(Ask::Refs { repo: repo.into(), load });
    }
    /// What a question read of them for itself is what is known of them now.
    pub fn put_refs(&mut self, repo: &str, r: Rc<Refs>) {
        let p = &mut self.place(repo).refs;
        let same = p.held.as_ref() == Some(&r);
        if p.error.take().is_none() && same { return; }
        if !same { p.held = Some(r); }
        self.tell(repo, Kind::Refs);
    }
    pub fn read_stashes(&mut self, repo: &str) {
        let (caps, collab) = (self.caps, self.collab);
        let p = self.place(repo);
        p.stashes.load += 1;
        let load = p.stashes.load;
        if caps.is_some_and(|c| !c.graph) || collab { if p.stashes.took(load, Err(if collab { Fail::collab() } else { Fail::older() })) { self.tell(repo, Kind::Stashes); } return; }
        p.stashes.reading = true;
        self.asks.push(Ask::Stashes { repo: repo.into(), load });
    }

    // ── the graph ──

    /// It is on view: read when it never was, or moved since.
    pub fn see_graph(&mut self, repo: &str) {
        let g = &self.place(repo).graph;
        if g.loading || (g.error.is_some() && !g.stale) { return; }
        if !g.read { self.load(repo, Page::First, PAGE, None) } else if g.stale { self.reread_graph(repo) }
    }

    fn load(&mut self, repo: &str, page: Page, limit: usize, cursor: Option<String>) {
        let g = &mut self.place(repo).graph;
        g.loading = true;
        g.quiet = matches!(page, Page::Quiet { .. } | Page::More { .. });
        g.want_more = false;
        // What is drawn is read from the top: the moves before this are in its answer, the ones after it are not (card
        // 312160ec: cleared when asked, never when answered, as the web's "old").
        if matches!(page, Page::First | Page::Again | Page::Quiet { .. }) { g.stale = false; }
        let load = g.load;
        self.asks.push(Ask::Graph { repo: repo.into(), load, page, limit, cursor });
    }

    /// The next page. None is asked for while one is on its way, or the last failed (Try again).
    pub fn more_graph(&mut self, repo: &str) {
        let g = &mut self.place(repo).graph;
        if g.loading { g.want_more = g.quiet; return; }
        if g.done || g.error.is_some() || g.rows.is_empty() { return; }
        let c = g.cursor.clone();
        self.load(repo, Page::Next, PAGE, c);
    }

    /// Another search, or other branches: from the top.
    pub fn search_graph(&mut self, repo: &str, search: &str) {
        if self.place(repo).graph.search == search { return; }
        self.place(repo).graph.search = search.into();
        self.reset_graph(repo, false);
    }
    pub fn filter_graph(&mut self, repo: &str, refs: Option<Vec<String>>) {
        let g = &mut self.place(repo).graph;
        let refs = refs.filter(|r| !r.is_empty());
        if g.refs == refs { return; }
        (g.refs, g.dropped) = (refs, false);
        self.reset_graph(repo, false);
    }
    fn reset_graph(&mut self, repo: &str, keep: bool) {
        let g = &mut self.place(repo).graph;
        g.load += 1;
        g.cursor = None; g.done = false; g.error = None;
        if !keep { g.rows = Rc::default(); g.read = false; }
        self.load(repo, Page::First, PAGE, None);
        self.tell(repo, Kind::Graph);
    }

    /// Read again after the repository moved: as many rows as were there, quietly.
    pub fn reread_graph(&mut self, repo: &str) {
        let old = self.flat_log();
        let g = &mut self.place(repo).graph;
        if g.rows.is_empty() || old { g.stale = false; return self.reset_graph(repo, true); }
        g.load += 1;
        let want = g.rows.len();
        self.load(repo, Page::Quiet { want }, want.clamp(PAGE, MOST), None);
    }

    /// Try again: the next page where there are rows, else the first.
    pub fn retry_graph(&mut self, repo: &str) {
        let g = &mut self.place(repo).graph;
        if g.error.take().is_none() { return; }
        if g.rows.is_empty() || g.cursor.is_none() { return self.reset_graph(repo, true); }
        self.more_graph(repo);
        self.tell(repo, Kind::Graph);
    }

    fn took_graph(&mut self, repo: &str, load: u64, page: Page, r: Answer) {
        let old = self.flat_log();
        let g = &mut self.place(repo).graph;
        if load != g.load { return; }
        let v = match r {
            Ok(v) => v,
            Err(f) if f.code == "stale" && page == Page::Next => {
                let limit = g.rows.len().clamp(PAGE, MOST);
                return self.load(repo, Page::Again, limit, None);
            }
            Err(f) if f.code == "not-found" && g.refs.is_some() && !g.dropped && page != Page::Next => {
                // A branch of the filter is gone: the filter drops it, and it is asked again once.
                let gone: Vec<String> = list(&f.answer, "refs", |x| x.as_str().unwrap_or("").to_string());
                let left: Vec<String> = g.refs.iter().flatten().filter(|r| !gone.contains(r)).cloned().collect();
                g.refs = if gone.is_empty() || left.is_empty() { None } else { Some(left) };
                g.dropped = true;
                return self.load(repo, Page::First, PAGE, None);
            }
            Err(f) => {
                if let Page::More { before, flat, rev, .. } = page { return self.put_graph(repo, before, flat, rev, None); }
                (g.loading, g.quiet) = (false, false);
                g.error = Some(f);
                self.tell(repo, Kind::Graph);
                return self.moved_meanwhile(repo);
            }
        };
        if old {
            let rows: Vec<GraphRow> = list(&v, "commits", |c| {
                let mut c = c.clone();
                // Git's own words for the marks, "HEAD -> dev, origin/dev".
                if let Some(s) = c["refs"].as_str() { c["refs"] = s.split(',').map(str::trim).filter(|s| !s.is_empty()).collect(); }
                GraphRow::from_json(&c)
            });
            g.older = true; g.flat = true;
            if page == Page::Next { g.add(rows) } else { g.splice(rows) }
            g.done = !yes(&v, "more");
            (g.loading, g.quiet, g.read, g.error) = (false, false, true, None);
            self.tell(repo, Kind::Graph);
            return self.moved_meanwhile(repo);
        }
        let rows = list(&v, "rows", GraphRow::from_json);
        let cursor = v["cursor"].as_str().map(String::from);
        let (flat, rev) = (yes(&v, "flat"), text(&v, "rev"));
        match page {
            Page::First | Page::Again => self.put_graph(repo, rows, flat, rev, cursor),
            Page::Next => {
                g.add(rows);
                g.rev = rev; g.done = cursor.is_none(); g.cursor = cursor;
                (g.loading, g.quiet, g.error) = (false, false, None);
                self.tell(repo, Kind::Graph);
                self.moved_meanwhile(repo)
            }
            Page::Quiet { want } => {
                let same = g.rows.len() >= rows.len() && flat == g.flat && rows.iter().zip(g.rows.iter()).all(|(a, b)| *a == **b) && (cursor.is_some() || g.rows.len() == rows.len());
                if same {
                    // Nothing drawn moved. A page the view wanted meanwhile is asked for now.
                    g.rev = rev;
                    (g.loading, g.quiet) = (false, false);
                    let told = g.error.take().is_some();
                    let (more, moved) = (std::mem::take(&mut g.want_more), g.stale);
                    if told { self.tell(repo, Kind::Graph); }
                    if moved { return self.moved_meanwhile(repo); }
                    if more { self.more_graph(repo); }
                    return;
                }
                self.quiet_more(repo, rows, want, PAGES, flat, rev, cursor)
            }
            Page::More { want, left, mut before, flat, rev } => { before.extend(rows); self.quiet_more(repo, before, want, left, flat, rev, cursor) }
        }
    }

    /// Up to as many rows as were there, a few pages at most.
    #[allow(clippy::too_many_arguments)]
    fn quiet_more(&mut self, repo: &str, rows: Vec<GraphRow>, want: usize, left: usize, flat: bool, rev: String, cursor: Option<String>) {
        if cursor.is_none() || rows.len() >= want || left == 0 { return self.put_graph(repo, rows, flat, rev, cursor); }
        let limit = (want - rows.len()).min(MOST);
        self.load(repo, Page::More { want, left: left - 1, before: rows, flat, rev }, limit, cursor);
    }

    fn put_graph(&mut self, repo: &str, rows: Vec<GraphRow>, flat: bool, rev: String, cursor: Option<String>) {
        let g = &mut self.place(repo).graph;
        g.splice(rows);
        g.flat = flat; g.rev = rev; g.done = cursor.is_none(); g.cursor = cursor;
        (g.loading, g.quiet, g.dropped, g.read, g.older, g.error) = (false, false, false, true, false, None);
        self.tell(repo, Kind::Graph);
        self.moved_meanwhile(repo);
    }

    /// A read ended (answered or failed) and the repository moved after it was asked: it was on view then, so it is read
    /// once more, quietly. Its own answer clears nothing, so one more change while that is out leads to one more again.
    fn moved_meanwhile(&mut self, repo: &str) {
        let g = &self.place(repo).graph;
        if g.stale && !g.loading { self.reread_graph(repo); }
    }

    // ── operations ──

    /// How an operation is now (the list's, an act's answer, a "git-op" event).
    pub fn track(&mut self, op: Op) {
        if op.id.is_empty() { return; }
        let repo = op.repo.clone();
        let ended = match self.ops.iter_mut().find(|o| o.id == op.id) {
            // One that ended never runs again: a late "running" is dropped.
            Some(was) if *was == op || (!was.runs() && op.runs()) => return,
            Some(was) => { let ended = was.runs() && !op.runs(); *was = op; ended }
            None => {
                // (Those that ended before the last few are of no more use.)
                while self.ops.len() >= 20 { match self.ops.iter().position(|o| !o.runs()) { Some(i) => { self.ops.remove(i); } None => break } }
                self.ops.push(op);
                false
            }
        };
        self.tell(&repo, Kind::Ops);
        if ended { self.refresh(false); }
    }
    fn ask_op(&mut self, id: &str) { if !self.asking_ops.iter().any(|x| x == id) { self.asking_ops.push(id.into()); self.asks.push(Ask::Op { id: id.into() }); } }

    /// Every one that runs is asked for.
    fn ask_ops(&mut self) {
        if !self.full() { return; }
        let ids: Vec<String> = self.ops.iter().filter(|o| o.runs()).map(|o| o.id.clone()).collect();
        for id in ids { self.ask_op(&id); }
    }
    fn took_op(&mut self, id: &str, r: Answer) {
        self.asking_ops.retain(|x| x != id);
        let repo = self.ops.iter().find(|o| o.id == id).map(|o| o.repo.clone()).unwrap_or_default();
        match r {
            Ok(v) => if v["op"].is_object() { self.track(Op::read(&v["op"], &repo)); },
            // The server does not know it (it started again): the list says how things are now.
            Err(f) if f.code == "not-found" || f.code == "unsupported-server" => {
                let n = self.ops.len();
                self.ops.retain(|o| o.id != id || !o.runs());
                if self.ops.len() != n { self.tell(&repo, Kind::Ops); self.refresh(true); }
            }
            Err(_) => {}
        }
    }

    // ── a question and its answer ──

    /// Where a question goes. (`repo` is said only where the server knows of several.)
    pub fn path(&self, ask: &Ask) -> String {
        let q = |route: &str, repo: &str, more: &[(&str, String)]| self.route(route, repo, more);
        match ask {
            Ask::Caps => String::new(),
            Ask::Repos { since, fresh } => q("repos", "", &[("since", since.clone()), ("fresh", if *fresh { "1".into() } else { String::new() })]),
            Ask::Older => q("info", "", &[]),
            Ask::Info { repo, since, .. } => q("info", repo, &[("since", since.clone())]),
            Ask::Graph { repo, page, limit, cursor, .. } => {
                let g = self.graph(repo);
                if self.flat_log() || !self.has_graph() { return q("log", repo, &[("limit", "50".into()), ("skip", if *page == Page::Next { g.map_or(0, |g| g.rows.len()) } else { 0 }.to_string())]); }
                let refs = g.and_then(|g| g.refs.as_ref()).map(|r| r.join(",")).unwrap_or_default();
                q("graph", repo, &[("limit", limit.to_string()), ("cursor", cursor.clone().unwrap_or_default()), ("refs", refs), ("q", g.map(|g| g.search.clone()).unwrap_or_default())])
            }
            Ask::Refs { repo, .. } => q("refs", repo, &[]),
            Ask::Stashes { repo, .. } => q("stash", repo, &[]),
            Ask::Conflicts { repo, .. } => q("conflicts", repo, &[]),
            Ask::Op { id } => q("op", "", &[("id", id.clone())]),
        }
    }
    /// `/api/git/<route>` with the project, the repository and what else is not empty.
    pub fn route(&self, route: &str, repo: &str, more: &[(&str, String)]) -> String {
        let mut p = format!("/api/git/{route}?project={}", crate::enc(&self.project));
        if !repo.is_empty() && self.caps.is_none_or(|c| c.repos) { p += &format!("&repo={}", crate::enc(repo)); }
        for (k, v) in more.iter().filter(|(_, v)| !v.is_empty()) { p += &format!("&{k}={}", crate::enc(v)); }
        p
    }

    /// An answer. `turn`: when it was asked for.
    pub fn took(&mut self, turn: u64, ask: Ask, r: Answer) -> Next {
        if turn != self.turn { return Next::Nothing; }
        match ask {
            // Not reached: whatever waited for it hears that.
            Ask::Caps if self.caps.is_none() => {
                let Err(f) = r else { return Next::Nothing };
                for a in std::mem::take(&mut self.asks) { self.took(turn, a, Err(f.clone())); }
                if std::mem::take(&mut self.waits) { self.took_repos(Err(f), false); return self.ended(); }
            }
            Ask::Caps => if std::mem::take(&mut self.waits) { let f = std::mem::take(&mut self.fresh); self.ask_repos(f); },
            Ask::Repos { fresh, .. } => { self.took_repos(r, fresh); if !self.asks.contains(&Ask::Older) { return self.ended(); } }
            Ask::Older => { self.took_older(r); return self.ended(); }
            Ask::Info { repo, rev, .. } => self.took_info(&repo, &rev, r),
            Ask::Graph { repo, load, page, .. } => self.took_graph(&repo, load, page, r),
            Ask::Refs { repo, load } => if self.place(&repo).refs.took(load, r.map(|v| Refs::read(&v))) { self.tell(&repo, Kind::Refs) },
            Ask::Stashes { repo, load } => if self.place(&repo).stashes.took(load, r.map(|v| Stash::read(&v))) { self.tell(&repo, Kind::Stashes) },
            Ask::Conflicts { repo, load } => {
                let p = self.place(&repo);
                // (Not read: asked for again when the repository moves, or is read again.)
                if r.is_err() && p.conflicts.load == load { p.conflicts_rev.clear(); }
                if p.conflicts.took(load, r.map(|v| Conflicts::read(&v))) { self.tell(&repo, Kind::Changes) }
            }
            Ask::Op { id } => self.took_op(&id, r),
        }
        Next::Nothing
    }

    /// Signed out, or signed in elsewhere: what was asked for comes too late.
    pub fn reset(&mut self) {
        let new = GitStore::new(&self.project);
        let old = std::mem::replace(self, new);
        (self.asker, self.asked, self.turn, self._session, self.collab) = (old.asker, old.asked, old.turn + 1, old._session, old.collab);
        self.asker.reset();
        self.tell("", Kind::Repos);
    }
}

// ─── The part that sends ───

/// Somebody is signed in, so there is a server to ask.
pub fn online(cx: &App) -> bool {
    #[cfg(test)]
    if wired::on() { return true; }
    crundi_shell::api(cx).is_some()
}
/// One question to the server ("" asks only what it can do), off the UI thread: what it can do, and its answer (None:
/// the sign-in ended).
fn wire(cx: &mut App, path: String, body: Option<Value>, done: impl FnOnce(Option<Caps>, Option<Answer>, &mut App) + 'static) {
    #[cfg(test)]
    if wired::on() { return wired::put(path, body, Box::new(done)); }
    let Some(api) = crundi_shell::api(cx) else { return };
    let known = crundi_shell::caps::list(cx).map(|l| Caps::of(&l));
    crundi_shell::run(cx, move || {
        // (Not reached is not a server that can do nothing.)
        let Some(caps) = Caps::read(known, &api) else { return (None, Some(Err(Fail::offline()))) };
        // (An act is read raw: its refusals may come with a status of their own and the whole answer, `overlap`'s files.)
        (Some(caps), if path.is_empty() { Some(Ok(Value::Null)) } else { read(match body { Some(b) => raw(api.send_raw("POST", &path, "application/json", b.to_string().as_bytes())), None => api.get(&path) }) })
    }, move |(caps, r), cx| done(caps, r, cx));
}

/// A raw answer as the API reads one, except that a refusal of the git routes' own (a 400 or 409 with its `code`:
/// `empty`, `overlap` and its files, `stale`) is kept whole, for `read` to make a `Fail` of it with all it says.
fn raw(r: ApiResult<(u16, String)>) -> ApiResult {
    let (status, text) = r?;
    if status == 0 { return Err(ApiError::Net("The server did not answer".into())); }
    let v = crundi_core::json::parse(text.as_bytes()).unwrap_or(Value::Null);
    if (200..300).contains(&status) { return Ok(v); }
    if crundi_core::outdated::is_refusal(status, &v) { crundi_core::outdated::seen(&v); }
    if v["ok"] == false && v["code"].as_str().is_some_and(|c| !c.is_empty()) && status != 401 && status != 403 && status != 404 { return Ok(v); }
    Err(ApiError::Status(status, v["error"].as_str().unwrap_or("").to_string()))
}

/// The tests' server: what is asked waits here until the test answers it, in the order it likes.
#[cfg(test)]
pub mod wired {
    use super::*;
    type Done = Box<dyn FnOnce(Option<Caps>, Option<Answer>, &mut App)>;
    pub struct Sent { pub path: String, pub body: Value, done: Done }
    thread_local! { static WIRE: std::cell::RefCell<Option<Vec<Sent>>> = const { std::cell::RefCell::new(None) }; }

    pub fn start() { WIRE.with(|w| *w.borrow_mut() = Some(vec![])); }
    pub fn stop() { WIRE.with(|w| *w.borrow_mut() = None); }
    pub fn on() -> bool { WIRE.with(|w| w.borrow().is_some()) }
    pub fn put(path: String, body: Option<Value>, done: Done) { WIRE.with(|w| w.borrow_mut().as_mut().unwrap().push(Sent { path, body: body.unwrap_or_default(), done })); }
    /// What waits for an answer, as "path act".
    pub fn waiting() -> Vec<String> { WIRE.with(|w| w.borrow().iter().flatten().map(|s| format!("{} {}", s.path.split('?').next().unwrap(), s.body["act"].as_str().unwrap_or("")).trim().to_string()).collect()) }
    /// Answer the first question whose path has `what` in it; gives back what was sent with it. None: the sign-in ended.
    pub fn answer(what: &str, caps: Caps, r: Option<Answer>, cx: &mut App) -> Value {
        let s = WIRE.with(|w| { let mut w = w.borrow_mut(); let w = w.as_mut().unwrap(); let i = w.iter().position(|s| s.path.contains(what)).unwrap_or_else(|| panic!("nothing asked of {what}")); w.remove(i) });
        (s.done)(Some(caps), r, cx);
        s.body
    }
}

#[derive(Default)]
struct Kept(Vec<Entity<GitStore>>);
impl Global for Kept {}
/// So many projects' stores are kept.
const KEEP: usize = 6;

/// A project's store.
pub fn of(project: &str, cx: &mut App) -> Entity<GitStore> {
    let kept = std::mem::take(&mut cx.default_global::<Kept>().0);
    let (mut own, mut rest): (Vec<_>, Vec<_>) = kept.into_iter().partition(|s| s.read(cx).project == project);
    let s = own.pop().unwrap_or_else(|| cx.new(|cx| {
        let session = crundi_shell::stores(cx).session;
        let sub = cx.observe(&session, |s: &mut GitStore, _, cx| if crundi_shell::api(cx).is_none() && s.caps.is_some() { s.reset(); s.pump(cx); });
        // It came back as another version: what it can do now is what counts.
        let caps = crundi_shell::caps::entity(cx);
        let can = cx.observe(&caps, |s: &mut GitStore, _, cx| {
            let Some(new) = crundi_shell::caps::list(cx).map(|l| Caps::of(&l)) else { return };
            if s.caps.is_none_or(|c| c == new) { return; }
            s.reset();
            s.caps = Some(new);
            if s.asker.shown { s.refresh(true); }
            s.pump(cx);
        });
        // Who is signed in: a collaborator's store asks her routes only.
        let projects = crundi_shell::stores(cx).projects;
        let role = cx.observe(&projects, |s: &mut GitStore, p, cx| {
            let c = p.read(cx).collaborator();
            if c == s.collab { return; }
            s.reset();
            s.collab = c;
            if s.asker.shown { s.refresh(true); }
            s.pump(cx);
        });
        let collab = projects.read(cx).collaborator();
        GitStore { _session: Some((sub, can, role)), collab, ..GitStore::new(project) }
    }));
    rest.push(s.clone());
    if rest.len() > KEEP { rest.remove(0); }
    cx.default_global::<Kept>().0 = rest;
    s
}
/// Every store there is (a sign-out empties them, an event finds its project's).
pub fn all(cx: &App) -> Vec<Entity<GitStore>> { cx.try_global::<Kept>().map(|k| k.0.clone()).unwrap_or_default() }

impl GitStore {
    /// Do something with it, then send what it asks and tell what changed.
    pub fn run(this: &Entity<Self>, cx: &mut App, f: impl FnOnce(&mut Self)) {
        this.update(cx, |s, cx| { f(s); s.pump(cx) });
    }

    /// Whether a screen of it is on show and Crundi's window the active one. Nothing is asked by itself otherwise.
    pub fn show(this: &Entity<Self>, shown: bool, active: bool, cx: &mut App) {
        this.update(cx, |s, cx| {
            let was = s.asker.polls();
            let next = s.asker.see(shown, active);
            if !s.asker.polls() { s.timer = None; s.op_timer = None; }
            if next == Next::Ask { s.refresh(false); }
            if s.asker.polls() && !was { s.ask_ops(); }
            s.pump(cx);
        });
    }

    fn pump(&mut self, cx: &mut Context<Self>) {
        if !self.asks.is_empty() && !online(cx) { self.reset(); }
        for n in std::mem::take(&mut self.news) { cx.emit(n); }
        // What a question looks like hangs on what the server can do: that is asked for first.
        let asks = if self.caps.is_some() { std::mem::take(&mut self.asks) } else {
            let (first, wait): (Vec<_>, Vec<_>) = std::mem::take(&mut self.asks).into_iter().partition(|a| *a == Ask::Caps);
            self.asks = wait;
            if first.is_empty() && !self.asks.is_empty() && !self.waits { vec![Ask::Caps] } else { first }
        };
        let turn = self.turn;
        for ask in asks {
            let (path, me) = (self.path(&ask), cx.entity().downgrade());
            wire(cx, path, None, move |caps, r, cx| {
                let Some(r) = r else { return crate::signed_out(cx) };
                let _ = me.update(cx, |s, cx| {
                    if caps.is_some() { s.caps = caps; }
                    if s.took(turn, ask, r) == Next::Arm { s.arm(cx); }
                    s.pump(cx);
                });
            });
        }
        self.arm_ops(cx);
    }
    fn arm(&mut self, cx: &mut Context<Self>) {
        self.timer = Some(cx.spawn(async move |this: WeakEntity<GitStore>, cx: &mut AsyncApp| {
            cx.background_executor().timer(EVERY).await;
            let _ = this.update(cx, |s, cx| { if let Some(t) = s.timer.take() { t.detach(); } s.refresh(false); s.pump(cx); });
        }));
    }
    fn arm_ops(&mut self, cx: &mut Context<Self>) {
        if self.op_timer.is_some() || !self.asker.polls() || !self.asking_ops.is_empty() || !self.ops.iter().any(Op::runs) { return; }
        self.op_timer = Some(cx.spawn(async move |this: WeakEntity<GitStore>, cx: &mut AsyncApp| {
            cx.background_executor().timer(OP_EVERY).await;
            let _ = this.update(cx, |s, cx| { if let Some(t) = s.op_timer.take() { t.detach(); } s.ask_ops(); s.pump(cx); });
        }));
    }

    /// A read of the screens' own (a commit, a comparison): `path` from `route`. One that comes too late is not told.
    pub fn get(this: &Entity<Self>, path: String, cx: &mut App, done: impl FnOnce(Answer, &mut App) + 'static) { Self::send(this, path, None, cx, move |r, cx| if let Some(r) = r { done(r, cx) }) }

    /// `done` always hears: None when the sign-in ended meanwhile, or another began.
    fn send(this: &Entity<Self>, path: String, body: Option<Value>, cx: &mut App, done: impl FnOnce(Option<Answer>, &mut App) + 'static) {
        if !online(cx) { return done(None, cx); }
        let (turn, me) = (this.read(cx).turn, this.downgrade());
        wire(cx, path, body, move |caps, r, cx| {
            if r.is_none() { crate::signed_out(cx); }
            let r = r.filter(|_| me.upgrade().is_some_and(|s| s.read(cx).turn == turn));
            if r.is_some() { let _ = me.update(cx, |s, _| { if s.caps.is_none() { s.caps = caps; } }); }
            done(r, cx);
        });
    }
    /// The same for what a question waits on: it hears that it came too late as `Fail::late`.
    fn say(this: &Entity<Self>, path: &str, body: Value, cx: &mut App, done: impl FnOnce(Answer, &mut App) + 'static) {
        Self::send(this, path.into(), Some(body), cx, move |r, cx| done(r.unwrap_or_else(|| Err(Fail::late())), cx));
    }

    /// Once it is known what the server can do: now, or after asking it. False: the sign-in ended meanwhile.
    pub fn known(this: &Entity<Self>, cx: &mut App, then: impl FnOnce(bool, &mut App) + 'static) {
        if this.read(cx).caps.is_some() { return then(true, cx); }
        Self::send(this, String::new(), None, cx, move |r, cx| then(r.is_some(), cx));
    }

    /// `{ project, repo, act, …args }`.
    pub fn body(&self, repo: &str, act: &str, args: &Value) -> Value {
        let mut b = Map::new();
        b.insert("project".into(), json!(self.project));
        if !repo.is_empty() && self.caps.is_none_or(|c| c.repos) { b.insert("repo".into(), json!(repo)); }
        b.insert("act".into(), json!(act));
        for (k, v) in args.as_object().into_iter().flatten().filter(|(_, v)| !v.is_null()) { b.insert(k.clone(), v.clone()); }
        Value::Object(b)
    }

    /// Do it (`POST /api/git/do`). The operation it starts is followed; what it moved is asked for.
    pub fn act(this: &Entity<Self>, repo: &str, act: &str, args: &Value, cx: &mut App, done: impl FnOnce(Answer, &mut App) + 'static) {
        let (me, repo, act, args) = (this.clone(), repo.to_string(), act.to_string(), args.clone());
        Self::known(this, cx, move |ok, cx| {
            if !ok { return done(Err(Fail::late()), cx); }
            let s = me.read(cx);
            let old = s.older();
            // An older server pushes and pulls, and no more than that. (What is not said, or said to be off, asks nothing of it.)
            let plain = || args.as_object().is_none_or(|a| a.values().all(|v| v.is_null() || *v == json!(false)));
            let (path, body) = if !old { ("/api/git/do".to_string(), s.body(&repo, &act, &args)) }
                else if repo.is_empty() && matches!(act.as_str(), "push" | "pull") && plain() { (format!("/api/git/{act}"), json!({ "project": s.project })) }
                else { return done(Err(Fail::older()), cx) };
            me.update(cx, |_, cx| cx.emit(News { repo: repo.clone(), kind: Kind::Began }));
            let said = if act == "push" { "Pushed" } else { "Pulled" };
            let store = me.clone();
            Self::say(&store, &path, body, cx, move |r, cx| {
                let r = if old { r.map(|v| json!({ "ok": true, "op": { "id": "", "state": "done", "said": said, "result": v } })) } else { r };
                Self::run(&me, cx, |s| {
                    match &r { Ok(v) if v["op"].is_object() => s.track(Op::read(&v["op"], &repo)), _ => {} }
                    if r.as_ref().map_or_else(|f| f.code == "conflict", |_| true) { s.refresh(false); }
                });
                done(r, cx);
            });
        });
    }

    /// An older server throws changes away one file at a time (`POST /api/git/discard`); it stops at the first it cannot.
    pub fn discard_older(this: &Entity<Self>, files: Vec<String>, cx: &mut App, done: impl FnOnce(Answer, &mut App) + 'static) {
        fn next(me: Entity<GitStore>, mut files: std::vec::IntoIter<String>, last: Answer, done: Box<dyn FnOnce(Answer, &mut App)>, cx: &mut App) {
            let Some(file) = files.next().filter(|_| last.is_ok()) else {
                GitStore::run(&me, cx, |s| s.refresh(false));
                return done(last, cx);
            };
            let body = json!({ "project": me.read(cx).project, "file": file });
            GitStore::say(&me.clone(), "/api/git/discard", body, cx, move |r, cx| next(me, files, r, done, cx));
        }
        next(this.clone(), files.into_iter(), Ok(Value::Null), Box::new(done), cx);
    }

    /// `{ project, repo, …more }`, for the routes that are not `do`.
    fn plain(&self, repo: &str, more: Value) -> Value { let mut b = self.body(repo, "", &more); if let Some(m) = b.as_object_mut() { m.remove("act"); } b }
    /// One of today's writes (`stage`, `unstage`, `stageHunk`, `commit`): every server has them. What it moved is asked for.
    fn write(this: &Entity<Self>, route: &'static str, repo: &str, more: Value, cx: &mut App, done: impl FnOnce(Answer, &mut App) + 'static) {
        let (me, repo) = (this.clone(), repo.to_string());
        Self::known(this, cx, move |ok, cx| {
            if !ok { return done(Err(Fail::late()), cx); }
            let s = me.read(cx);
            // (An older server knows the project's own repository alone.)
            if !repo.is_empty() && s.caps.is_some_and(|c| !c.repos) { return done(Err(Fail::older()), cx); }
            let (path, body, store) = (format!("/api/git/{route}"), s.plain(&repo, more), me.clone());
            me.update(cx, |_, cx| cx.emit(News { repo: repo.clone(), kind: Kind::Began }));
            Self::say(&store, &path, body, cx, move |r, cx| {
                Self::run(&me, cx, |s| {
                    if let Ok(v) = &r && v["op"].is_object() { s.track(Op::read(&v["op"], &repo)); }
                    if r.is_ok() { s.refresh(false); }
                });
                done(r, cx);
            });
        });
    }
    /// Stage files, or take them out again.
    pub fn stage(this: &Entity<Self>, repo: &str, files: &[String], on: bool, cx: &mut App, done: impl FnOnce(Answer, &mut App) + 'static) {
        Self::write(this, if on { "stage" } else { "unstage" }, repo, json!({ "files": files }), cx, done)
    }
    /// An older server's Stage of a change or of lines.
    pub fn stage_patch(this: &Entity<Self>, patch: String, cx: &mut App, done: impl FnOnce(Answer, &mut App) + 'static) { Self::write(this, "stageHunk", "", json!({ "patch": patch }), cx, done) }
    /// A commit, on a server without the act for it.
    pub fn commit(this: &Entity<Self>, repo: &str, message: &str, cx: &mut App, done: impl FnOnce(Answer, &mut App) + 'static) { Self::write(this, "commit", repo, json!({ "message": message }), cx, done) }

    /// What it would do and lose (`POST /api/git/preview`): the answer's preview.
    pub fn preview(this: &Entity<Self>, repo: &str, act: &str, args: &Value, cx: &mut App, done: impl FnOnce(Answer, &mut App) + 'static) {
        let (me, repo, act, args) = (this.clone(), repo.to_string(), act.to_string(), args.clone());
        Self::known(this, cx, move |ok, cx| {
            if !ok { return done(Err(Fail::late()), cx); }
            if me.read(cx).older() { return done(Err(Fail::older()), cx); }
            let body = me.read(cx).body(&repo, &act, &args);
            Self::say(&me, "/api/git/preview", body, cx, move |r, cx| done(r.map(|v| v["preview"].clone()), cx));
        });
    }

    pub fn cancel(this: &Entity<Self>, id: &str, cx: &mut App, done: impl FnOnce(Answer, &mut App) + 'static) {
        let body = json!({ "project": this.read(cx).project, "id": id });
        let me = this.clone();
        Self::say(this, "/api/git/cancel", body, cx, move |r, cx| { Self::run(&me, cx, |s| s.ask_ops()); done(r, cx) });
    }
}

/// One of the server's events, "git" or "git-op": the store of its project hears it.
pub fn event(name: &str, v: &Value, cx: &mut App) {
    let project = text(v, "project");
    let Some(s) = all(cx).into_iter().find(|s| s.read(cx).project == project) else { return };
    let repo = text(v, "repo");
    match name {
        // (Not on show: it asks when it is. The rev it has already is no news.)
        "git" => {
            let st = s.read(cx);
            if !st.asker.polls() || st.repo(&repo).is_some_and(|r| !r.rev.is_empty() && r.rev == text(v, "rev")) { return; }
            GitStore::run(&s, cx, |s| s.refresh(false));
        }
        "git-op" if v["op"].is_object() => GitStore::run(&s, cx, |s| s.track(Op::read(&v["op"], &repo))),
        _ => {}
    }
}

/// The marks of a branch: whether it is checked out in another worktree.
pub fn elsewhere<'a>(repo: Option<&'a Repo>, branch: &str) -> Option<&'a Worktree> { repo?.worktrees.iter().find(|(b, _)| b == branch).map(|(_, w)| w) }
/// The same of a mark in the graph, whose own word comes first.
pub fn mark_elsewhere<'a>(repo: Option<&'a Repo>, m: &'a RefMark) -> Option<&'a Worktree> {
    if m.kind != crundi_core::git_graph::MarkKind::Branch || m.current { return None; }
    m.worktree.as_ref().or_else(|| elsewhere(repo, &m.name))
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use core::prelude::v1::test;
    use crate::git::diff::web::fixture;

    /// An act's refusal with a status of its own is kept whole: `overlap` with its files, `empty` with its words;
    /// what is not the git routes' own (no code, a sign-in's, an older server's 404) is read as before.
    #[test]
    fn a_refusal_with_its_own_status() {
        let got = |status: u16, body: &str| read(raw(Ok((status, body.to_string()))));
        let overlap = got(409, r#"{"ok":false,"error":"src/app.js has staged and unstaged changes on the same lines: they cannot be stashed apart","code":"overlap","detail":"","files":["src/app.js"]}"#).unwrap().unwrap_err();
        assert_eq!((overlap.code.as_str(), overlap.error.as_str(), &overlap.answer["files"]), ("overlap", "src/app.js has staged and unstaged changes on the same lines: they cannot be stashed apart", &json!(["src/app.js"])));
        let empty = got(400, r#"{"ok":false,"error":"There are no changes to stash.","code":"empty"}"#).unwrap().unwrap_err();
        assert_eq!((empty.code.as_str(), empty.error.as_str()), ("empty", "There are no changes to stash."));
        assert_eq!(got(200, r#"{"ok":true,"said":"Stashed"}"#).unwrap().unwrap()["said"], "Stashed");
        assert_eq!(got(404, r#"{"error":"Not found"}"#).unwrap().unwrap_err().code, Fail::older().code);
        let f = got(500, r#"{"error":"Internal error"}"#).unwrap().unwrap_err();
        assert_eq!((f.code.as_str(), f.detail.as_str()), ("git", "Internal error"));
        assert_eq!(got(403, r#"{"ok":false,"code":"x","error":"Not yours"}"#).unwrap().unwrap_err().code, "forbidden");
        assert_eq!(got(0, "").unwrap().unwrap_err().code, Fail::offline().code);
    }

    /// A store whose server has everything, with a list on show.
    fn store(list: Value) -> GitStore {
        let mut s = GitStore::new("demo");
        s.caps = Some(Caps { repos: true, graph: true, commit_act: true, stash_parts: true });
        s.asker.see(true, true);
        s.refresh(false);
        assert_eq!(s.asks, [Ask::Repos { since: String::new(), fresh: false }]);
        give(&mut s, Ok(list));
        s
    }
    /// The first question asked gets this answer.
    fn give(s: &mut GitStore, r: Answer) -> Next { let (a, t) = (s.asks.remove(0), s.turn); s.took(t, a, r) }
    /// A store that has read everything of its first repository, its graph `rows`; `repo` changes that repository first.
    pub fn filled(rows: Value, repo: impl FnOnce(&mut Value)) -> GitStore {
        let mut list = fixture("repos-several");
        repo(&mut list["repos"][0]);
        let mut s = store(list);
        s.see_graph("");
        give(&mut s, Ok(json!({ "ok": true, "rev": "g", "cursor": null, "rows": rows })));
        s.read_refs("");
        give(&mut s, Ok(fixture("refs")));
        s.read_stashes("");
        give(&mut s, Ok(fixture("stash")));
        assert!(s.asks.is_empty());
        told(&mut s);
        s
    }
    impl GitStore {
        /// It turns out to be an older server's, with these changes.
        pub fn older_for_tests(&mut self, info: Value) { self.caps = Some(Caps::default()); self.took_older(Ok(info)); told(self); }
        pub fn ticks_for_tests(&self) -> bool { self.timer.is_some() }
        pub fn set_info_for_tests(&mut self, repo: &str, v: Value) { self.place(repo).info = Some(Rc::new(v)); }
        pub fn set_conflicts_for_tests(&mut self, repo: &str, v: Value) { self.place(repo).conflicts.held = v.is_object().then(|| Rc::new(Conflicts::read(&v))); }
        /// The branches were not read yet.
        pub fn forget_refs_for_tests(&mut self) { for p in self.places.values_mut() { p.refs = Read::default(); } }
        /// The server started again: it does not know this one.
        pub fn forget_for_tests(&mut self, id: &str) { self.took_op(id, Err(Fail::new("not-found", "x"))); }
    }
    #[test]
    fn a_server_not_reached_is_not_an_old_one() {
        let mut s = GitStore::new("demo");
        s.asker.see(true, true);
        s.refresh(false);
        s.want("", true);
        s.read_refs("");
        assert_eq!(s.asks[0], Ask::Caps);
        assert_eq!(give(&mut s, Err(Fail::offline())), Next::Arm, "it asks again in 8 s, and not before");
        assert!(s.asks.is_empty() && s.caps.is_none() && !s.older());
        assert_eq!(s.error, Some(Fail::offline()));
        assert!(!s.refs("").unwrap().reading);
        s.refresh(false);
        assert_eq!(s.asks, [Ask::Caps]);
    }

    /// The graph read again.
    pub fn again(s: &mut GitStore, rows: Value) { s.reread_graph(""); give(s, Ok(json!({ "ok": true, "rev": "h", "cursor": null, "rows": rows }))); }
    fn told(s: &mut GitStore) -> Vec<(String, Kind)> { std::mem::take(&mut s.news).into_iter().map(|n| (n.repo, n.kind)).collect() }
    fn page(names: &[&str], cursor: Option<&str>) -> Value {
        json!({ "ok": true, "rev": "g", "cursor": cursor, "rows": names.iter().map(|n| json!({ "hash": n, "short": n, "subject": n, "parents": [], "lane": 0, "color": 0, "lines": [] })).collect::<Vec<_>>() })
    }
    fn hashes(s: &GitStore) -> Vec<&str> { s.graph("").unwrap().rows.iter().map(|r| r.hash.as_str()).collect() }

    #[test]
    fn the_list_and_the_info_on_view() {
        let mut s = store(fixture("repos-several"));
        assert_eq!(told(&mut s), [("".into(), Kind::Repos)], "the first list: nothing moved, it is new");
        let r = s.repo("").unwrap();
        assert_eq!((r.head.branch.as_str(), r.ahead, r.stashes, r.upstream.clone()), ("dev", 4, Some(1), Some(("origin/dev".into(), false))));
        assert_eq!(elsewhere(Some(r), "fix/login").map(|w| w.place()), Some("../demo-fix"));
        assert!(s.asks.is_empty(), "none is on view");
        s.want("", true);
        assert_eq!(s.asks, [Ask::Info { repo: "".into(), rev: "rev-2".into(), since: "".into() }]);
        s.want("", true);
        assert_eq!(s.asks.len(), 1);
        give(&mut s, Ok(fixture("info-mixed")));
        assert_eq!(told(&mut s), [("".into(), Kind::Changes)]);
        // The same answer of the server's, and an equal one: nobody is told.
        s.refresh(false);
        assert_eq!(s.asks, [Ask::Repos { since: "rev-1".into(), fresh: false }]);
        assert_eq!(give(&mut s, Ok(fixture("repos-same"))), Next::Arm);
        assert!(s.asks.is_empty() && told(&mut s).is_empty());
        // A rev alone that moved: the info is read, and when that is equal too there is no news of it.
        let mut l = fixture("repos-several");
        l["repos"][0]["rev"] = json!("rev-9");
        s.refresh(false);
        give(&mut s, Ok(l));
        assert_eq!(told(&mut s), [("".into(), Kind::Moved)]);
        assert_eq!(s.asks, [Ask::Info { repo: "".into(), rev: "rev-9".into(), since: "rev-2".into() }]);
        give(&mut s, Ok(fixture("info-mixed")));
        assert!(told(&mut s).is_empty());
    }

    #[test]
    fn a_failure_is_said_over_what_was_there() {
        let mut s = store(fixture("repos-one"));
        // (The only repository is on view by itself.)
        give(&mut s, Err(Fail::new("git", "Git could not do it")));
        assert_eq!(told(&mut s), [("".into(), Kind::Repos), ("".into(), Kind::Changes)]);
        s.refresh(false);
        give(&mut s, Ok(fixture("repos-same")));
        assert!(s.asks.is_empty(), "not asked again at that rev");
        s.retry_info("");
        assert_eq!((told(&mut s).len(), s.asks.len()), (1, 1));
        give(&mut s, Ok(fixture("info-mixed")));
        told(&mut s);
        let down = Fail::new("offline", "The server cannot be reached");
        for n in [1, 0] {
            s.refresh(false);
            give(&mut s, Err(down.clone()));
            assert_eq!(told(&mut s).len(), n, "said once");
        }
        assert!(s.list.is_some() && s.stale.is_some() && s.error.is_none());
        s.refresh(false);
        give(&mut s, Ok(fixture("repos-same")));
        assert!(s.stale.is_none() && told(&mut s).len() == 1);
        // No git here any more: the list goes.
        s.refresh(false);
        give(&mut s, Err(Fail::new("not-a-repo", "Not a git repository")));
        assert!(s.list.is_none() && s.error.as_ref().unwrap().code == "not-a-repo");
    }

    #[test]
    fn an_answer_that_comes_too_late_changes_nothing() {
        let mut s = GitStore::new("demo");
        s.refresh(false);
        assert_eq!(s.asks, [Ask::Caps]);
        let (a, t) = (s.asks.remove(0), s.turn);
        s.reset();
        told(&mut s);
        assert_eq!(s.took(t, a, Ok(Value::Null)), Next::Nothing);
        assert!(s.asks.is_empty() && told(&mut s).is_empty());
        // The branches read twice: only the last answer counts.
        let mut s = store(fixture("repos-one"));
        s.asks.clear();
        s.read_refs("");
        s.read_refs("");
        told(&mut s);
        give(&mut s, Ok(json!({ "ok": true })));
        assert!(s.refs("").unwrap().held.is_none() && told(&mut s).is_empty());
        give(&mut s, Ok(fixture("refs")));
        assert_eq!(told(&mut s), [("".into(), Kind::Refs)]);
        let r = s.refs("").unwrap().held.clone().unwrap();
        assert_eq!((r.branches.len(), r.remotes[0].branches.len(), r.tags.len()), (r.branches.len(), 2, 2));
        assert_eq!(r.branch("fix/login").unwrap().worktree.as_ref().unwrap().place(), "../demo-fix");
        s.read_refs("");
        give(&mut s, Ok(fixture("refs")));
        assert!(told(&mut s).is_empty(), "equal");
        s.read_stashes("");
        give(&mut s, Ok(fixture("stash")));
        assert_eq!(s.stashes("").unwrap().held.as_ref().unwrap()[0].message, "Before the rewrite");
    }

    #[test]
    fn the_graph_in_pages() {
        let mut s = store(fixture("repos-one"));
        s.asks.clear();
        s.see_graph("");
        s.see_graph("");
        assert_eq!(s.asks.len(), 1);
        assert_eq!(s.path(&s.asks[0]), "/api/git/graph?project=demo&limit=100");
        give(&mut s, Ok(page(&["a", "b"], Some("c1"))));
        s.more_graph("");
        s.more_graph("");
        assert_eq!((s.asks.len(), s.path(&s.asks[0])), (1, "/api/git/graph?project=demo&limit=100&cursor=c1".to_string()));
        // The branches moved under the next page: the first pages again.
        give(&mut s, Err(Fail::read(fixture("graph-stale"))));
        assert!(matches!(&s.asks[0], Ask::Graph { page: Page::Again, cursor: None, .. }));
        give(&mut s, Ok(page(&["z", "a"], Some("c2"))));
        assert_eq!(hashes(&s), ["z", "a"]);
        // A page that failed is not asked for by scrolling; Try again asks for it.
        s.more_graph("");
        give(&mut s, Err(Fail::new("offline", "x")));
        s.more_graph("");
        assert!(s.asks.is_empty() && s.graph("").unwrap().error.is_some());
        s.retry_graph("");
        give(&mut s, Ok(page(&["b"], None)));
        assert_eq!((hashes(&s), s.graph("").unwrap().done), (vec!["z", "a", "b"], true));
        // Another search: what was asked for before it is dropped.
        s.search_graph("", "x y");
        s.search_graph("", "x");
        assert_eq!(s.path(&s.asks[1]), "/api/git/graph?project=demo&limit=100&q=x");
        told(&mut s);
        give(&mut s, Ok(page(&["old"], None)));
        assert!(told(&mut s).is_empty() && hashes(&s).is_empty());
        give(&mut s, Ok(page(&["new"], None)));
        assert_eq!(hashes(&s), ["new"]);
        // A branch of the filter is gone.
        s.filter_graph("", Some(vec!["dev".into(), "gone".into()]));
        assert_eq!(s.path(&s.asks[0]), "/api/git/graph?project=demo&limit=100&refs=dev%2Cgone&q=x");
        give(&mut s, Err(Fail::read(json!({ "ok": false, "code": "not-found", "error": "gone", "refs": ["gone"] }))));
        assert_eq!(s.graph("").unwrap().refs, Some(vec!["dev".into()]));
        give(&mut s, Err(Fail::read(json!({ "ok": false, "code": "not-found", "error": "gone", "refs": ["dev"] }))));
        assert!(s.asks.is_empty() && s.graph("").unwrap().error.is_some(), "once");
    }

    #[test]
    fn the_graph_read_again_quietly() {
        let mut s = store(fixture("repos-one"));
        s.asks.clear();
        s.see_graph("");
        give(&mut s, Ok(page(&["a", "b"], Some("c"))));
        told(&mut s);
        let keep = s.graph("").unwrap().rows[0].clone();
        let mut l = fixture("repos-one");
        l["repos"][0]["rev"] = json!("rev-3");
        s.refresh(false);
        give(&mut s, Ok(l));
        s.asks.clear();
        assert!(s.graph("").unwrap().stale);
        told(&mut s);
        s.see_graph("");
        assert!(s.graph("").unwrap().quiet && told(&mut s).is_empty());
        s.more_graph("");
        give(&mut s, Ok(page(&["a", "b"], Some("c"))));
        assert!(told(&mut s).is_empty(), "nothing drawn moved");
        assert!(matches!(&s.asks[0], Ask::Graph { page: Page::Next, .. }), "the page the view wanted meanwhile");
        give(&mut s, Ok(page(&["d"], None)));
        told(&mut s);
        // A new commit: a row on top, and the others are the ones that were there.
        s.reread_graph("");
        give(&mut s, Ok(page(&["n", "a"], Some("c"))));
        assert!(matches!(&s.asks[0], Ask::Graph { page: Page::More { want: 3, .. }, limit: 1, .. }));
        assert!(told(&mut s).is_empty(), "not before all of it is there");
        give(&mut s, Ok(page(&["b"], Some("e"))));
        assert_eq!(told(&mut s), [("".into(), Kind::Graph)]);
        assert_eq!(hashes(&s), ["n", "a", "b"]);
        assert!(Rc::ptr_eq(&keep, &s.graph("").unwrap().rows[1]));
    }

    /// The repository moves to `rev` (the list says so); the graph's question on its way is taken out first and given back.
    fn moved_under(s: &mut GitStore, rev: &str) -> Ask {
        let i = s.asks.iter().position(|a| matches!(a, Ask::Graph { .. })).expect("a read of the graph on its way");
        let ask = s.asks.remove(i);
        let mut l = fixture("repos-one");
        l["repos"][0]["rev"] = json!(rev);
        s.refresh(false);
        let at = s.asks.iter().position(|a| matches!(a, Ask::Repos { .. })).unwrap();
        let r = s.asks.remove(at);
        let t = s.turn;
        s.took(t, r, Ok(l));
        s.asks.retain(|a| matches!(a, Ask::Graph { .. }));
        ask
    }
    fn graph_asks(s: &GitStore) -> Vec<&Page> { s.asks.iter().filter_map(|a| if let Ask::Graph { page, .. } = a { Some(page) } else { None }).collect() }

    /// A store whose graph was read once, rows n, a, b; nothing on its way.
    fn read_once() -> GitStore {
        let mut s = store(fixture("repos-one"));
        s.asks.clear();
        s.see_graph("");
        give(&mut s, Ok(page(&["n", "a", "b"], None)));
        assert!(s.asks.is_empty());
        s
    }

    // Card 312160ec: a change while the graph is read leads to one more read, whether the read was the first, a quiet one,
    // a page of more rows of a quiet one, or ended in an error; and only one.

    #[test]
    fn a_change_while_the_first_read_is_out() {
        let mut s = store(fixture("repos-one"));
        s.asks.clear();
        s.see_graph("");
        let ask = moved_under(&mut s, "rev-moved");
        s.see_graph("");
        assert!(graph_asks(&s).is_empty(), "one at a time");
        let t = s.turn;
        s.took(t, ask, Ok(page(&["a", "b"], None)));
        assert_eq!(graph_asks(&s), [&Page::Quiet { want: 2 }], "once more");
        give(&mut s, Ok(page(&["n", "a", "b"], None)));
        assert!(s.asks.is_empty() && !s.graph("").unwrap().stale, "and no more");
        assert_eq!(hashes(&s), ["n", "a", "b"]);
    }

    #[test]
    fn a_change_while_a_quiet_read_is_out() {
        let mut s = read_once();
        moved_under_idle(&mut s, "rev-3");
        s.see_graph("");
        let ask = moved_under(&mut s, "rev-4");
        let t = s.turn;
        s.took(t, ask, Ok(page(&["n", "a", "b"], None)));
        assert_eq!(graph_asks(&s).len(), 1, "once more");
        give(&mut s, Ok(page(&["m", "n", "a", "b"], None)));
        assert!(s.asks.is_empty() && !s.graph("").unwrap().stale);
        assert_eq!(hashes(&s), ["m", "n", "a", "b"]);
    }

    #[test]
    fn a_change_while_a_page_of_more_rows_is_out() {
        let mut s = read_once();
        moved_under_idle(&mut s, "rev-5");
        s.see_graph("");
        give(&mut s, Ok(page(&["x", "n"], Some("c"))));
        assert!(matches!(graph_asks(&s)[..], [Page::More { .. }]));
        let ask = moved_under(&mut s, "rev-6");
        let t = s.turn;
        s.took(t, ask, Ok(page(&["a", "b"], None)));
        assert_eq!(graph_asks(&s).len(), 1, "once more");
        give(&mut s, Ok(page(&["y", "x", "n", "a", "b"], None)));
        assert!(s.asks.is_empty());
        assert_eq!(hashes(&s), ["y", "x", "n", "a", "b"]);
    }

    #[test]
    fn a_change_while_a_read_that_fails_is_out() {
        let mut s = read_once();
        moved_under_idle(&mut s, "rev-7");
        s.see_graph("");
        let ask = moved_under(&mut s, "rev-8");
        let t = s.turn;
        s.took(t, ask, Err(Fail::new("offline", "x")));
        assert_eq!(graph_asks(&s).len(), 1, "once more");
        give(&mut s, Err(Fail::new("offline", "x")));
        assert!(s.asks.is_empty() && s.graph("").unwrap().error.is_some());
        s.see_graph("");
        assert!(s.asks.is_empty(), "an error stays until the next change or Try again");
        // A failed page of more rows: what was read before it is drawn, and the change still reads once more.
        moved_under_idle(&mut s, "rev-9");
        s.see_graph("");
        give(&mut s, Ok(page(&["x", "n"], Some("c"))));
        let ask = moved_under(&mut s, "rev-10");
        let t = s.turn;
        s.took(t, ask, Err(Fail::new("offline", "x")));
        assert_eq!(graph_asks(&s).len(), 1, "a failed page of more rows: once more");
    }

    /// It moves while nothing of the graph is on its way.
    fn moved_under_idle(s: &mut GitStore, rev: &str) {
        let mut l = fixture("repos-one");
        l["repos"][0]["rev"] = json!(rev);
        s.refresh(false);
        give(s, Ok(l));
        s.asks.clear();
        assert!(s.graph("").unwrap().stale);
    }

    /// Card cfe17c00 (2): the button tells two repositories of the same name apart; the server's label wins.
    #[test]
    fn two_repositories_of_one_name_get_the_end_of_their_paths() {
        let r = |repo: &str, name: &str, dir: &str, label: &str| Repo { repo: repo.into(), name: name.into(), dir: dir.into(), label: label.into(), ..Default::default() };
        let got = |l: Vec<Repo>| labelled(l).into_iter().map(|r| r.label).collect::<Vec<_>>();
        assert_eq!(got(vec![r("", "crundi", "/p/crundi", ""), r("work/api", "api", "/p/crundi/work/api", ""), r("old/api", "api", "/p/crundi/old/api", "")]), ["", "work/api", "old/api"], "a name of its own needs no label");
        assert_eq!(got(vec![r("a/x/api", "api", "/p/a/x/api", ""), r("b/x/api", "api", "/p/b/x/api", ""), r("c/api", "api", "/p/c/api", "")]), ["a/x/api", "b/x/api", "c/api"], "each as short as it can be");
        assert_eq!(got(vec![r("w\\api", "api", "C:\\w\\api", ""), r("v\\api", "api", "C:\\v\\api", "")]), ["w/api", "v/api"], "Windows paths");
        assert_eq!(got(vec![r("w/api", "api", "", "mine"), r("v/api", "api", "", "")]), ["mine", "v/api"], "the server's label wins; without dir, the repo's path");
        // The repos route reads it.
        let mut s = store(json!({ "ok": true, "rev": "r", "repos": [{ "repo": "a/api", "name": "api", "dir": "/x/a/api", "label": "from server" }, { "repo": "b/api", "name": "api", "dir": "/x/b/api" }] }));
        let _ = told(&mut s);
        assert_eq!((s.repo("a/api").unwrap().label.as_str(), s.repo("b/api").unwrap().label.as_str()), ("from server", "b/api"));
    }

    /// Card cfe17c00 (1): a worktree whose main repository is gone is said in the server's words, with the path.
    #[test]
    fn a_worktree_whose_repository_is_gone_says_so() {
        let gone = json!({ "ok": false, "code": "main-gone", "error": "The repository this worktree belongs to is gone", "path": "/home/o/old/crundi" });
        let mut s = GitStore::new("demo");
        s.caps = Some(Caps { repos: true, graph: true, commit_act: true, stash_parts: true });
        s.asker.see(true, true);
        s.refresh(false);
        give(&mut s, Err(Fail::read(gone.clone())));
        let e = s.error.clone().unwrap();
        assert_eq!((e.code.as_str(), e.error.as_str(), e.detail.as_str()), ("main-gone", "The repository this worktree belongs to is gone", "/home/o/old/crundi"));
        // Words that hold the path already, or a detail of its own: nothing added.
        assert_eq!(Fail::read(json!({ "ok": false, "code": "main-gone", "error": "Gone: /x", "path": "/x" })).detail, "");
        assert_eq!(Fail::read(json!({ "ok": false, "code": "main-gone", "error": "Gone", "detail": "d", "path": "/x" })).detail, "d");
    }

    #[test]
    fn what_runs() {
        let mut s = store(fixture("repos-one"));
        s.asks.clear();
        told(&mut s);
        let op = |f: &str| Op::read(&fixture(f)["op"], "");
        s.track(op("op-running"));
        s.track(op("op-running"));
        assert_eq!(told(&mut s), [("".into(), Kind::Ops)]);
        assert_eq!(s.running("").unwrap().title, "Fetching origin");
        // The list has it no more: it is asked how it ended.
        s.refresh(true);
        give(&mut s, Ok(fixture("repos-one")));
        assert_eq!(s.asks.iter().filter(|a| **a == Ask::Op { id: "g_1".into() }).count(), 1);
        s.asks.retain(|a| matches!(a, Ask::Op { .. }));
        give(&mut s, Ok(fixture("op-failed")));
        assert_eq!(told(&mut s), [("".into(), Kind::Ops)]);
        let o = &s.ops[0];
        assert_eq!((o.runs(), o.error.as_ref().unwrap().code.as_str()), (false, "network"));
        assert_eq!(s.asks, [Ask::Repos { since: "rev-1".into(), fresh: false }], "it moved something");
        // It never runs again.
        s.track(op("op-running"));
        assert!(!s.ops[0].runs() && told(&mut s).is_empty());
    }

    #[test]
    fn a_server_without_git_says_so() {
        let mut s = GitStore::new("demo");
        s.refresh(false);
        s.caps = Some(Caps::default());
        give(&mut s, Ok(Value::Null));
        // Its info answers 404 "Not found" too (the route is not there): the server's, not the folder's.
        give(&mut s, Err(Fail::older()));
        assert!(s.list.is_none() && s.error.as_ref().unwrap().code == "unsupported-server");
    }

    #[test]
    fn an_older_server() {
        let mut s = GitStore::new("demo");
        s.refresh(false);
        s.caps = Some(Caps::default());
        give(&mut s, Ok(Value::Null));
        assert_eq!((s.path(&s.asks[0]), s.asks.len()), ("/api/git/info?project=demo".to_string(), 1));
        let v = json!({ "ok": true, "branch": "main", "ahead": 1, "files": [{ "file": "a", "status": "modified", "staged": true, "xy": "M " }, { "file": "a", "status": "modified", "staged": false, "xy": " M" }] });
        give(&mut s, Ok(v.clone()));
        let r = s.repo("").unwrap();
        assert_eq!((r.head.branch.as_str(), r.counts, r.stashes), ("main", Counts { files: 1, staged: 1, unstaged: 1, ..Default::default() }, None));
        told(&mut s);
        s.refresh(false);
        give(&mut s, Ok(v));
        assert!(told(&mut s).is_empty());
        s.see_graph("");
        assert_eq!(s.path(&s.asks[0]), "/api/git/log?project=demo&limit=50&skip=0");
        give(&mut s, Ok(json!({ "ok": true, "more": false, "commits": [{ "hash": "abcdefgh", "refs": "HEAD -> main, tag: v1", "subject": "s" }] })));
        let g = s.graph("").unwrap();
        assert_eq!((g.flat, g.done, g.rows[0].refs.len(), g.rows[0].refs[0].current), (true, true, 2, true));
        s.read_refs("");
        assert_eq!(s.refs("").unwrap().error.as_ref().unwrap().error, OLDER);
    }

    /// An older server's Push and Pull: what is not asked for (null, off) is not a reason to refuse them.
    #[gpui::test]
    fn push_and_pull_on_an_older_server(cx: &mut TestAppContext) {
        wired::start();
        let s = cx.update(|cx| cx.new(|_| { let mut s = GitStore::new("demo"); s.caps = Some(Caps::default()); s }));
        let got: Rc<std::cell::RefCell<Vec<Answer>>> = Rc::default();
        let act = |act: &str, args: Value| { let g = got.clone(); cx.update(|cx| GitStore::act(&s, "", act, &args, cx, move |r, _| g.borrow_mut().push(r))); wired::waiting() };
        assert_eq!(act("push", json!({ "remote": null, "branch": null, "setUpstream": null, "force": false })), ["/api/git/push"]);
        assert_eq!(act("pull", json!({ "how": null })), ["/api/git/push", "/api/git/pull"]);
        assert_eq!(act("push", json!({ "force": true })).len(), 2);
        assert_eq!(got.borrow().as_slice(), [Err(Fail::older())]);
    }

    #[test]
    fn a_collaborator_reads_her_own_branch_only() {
        let mut s = store(fixture("repos-one"));
        s.asks.clear();
        s.collab = true;
        // Her history is her branch's log, in pages of 50; the owner's graph, branches and stashes are never asked.
        s.see_graph("");
        assert_eq!(s.path(&s.asks[0]), "/api/git/log?project=demo&limit=50&skip=0");
        s.asks.clear();
        s.read_refs("");
        s.read_stashes("");
        assert!(s.asks.is_empty(), "nothing asked of the owner's routes");
        assert_eq!(s.refs("").and_then(|r| r.error.as_ref()).map(|f| f.code.as_str()), Some("forbidden"));
        assert!(!s.full() && s.has_graph() && !s.older(), "the server has them; she is not an older server's client");
        // Signed out and in again: still hers.
        s.reset();
        assert!(s.collab);
    }
}
