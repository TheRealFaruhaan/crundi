//! Worktrees under each project (docs/worktrees.md; the server's shapes in docs/build/next-4.md B and C): what the
//! server says of them, the order and the groups every client shows, the words of a row, the folder a new one gets,
//! and when they are asked for. No GPUI: the rail, the sheet and the menus draw from this; Android holds the same
//! rules in `api/model/Worktrees.kt`, both tested on the same fixtures (`fixtures/worktrees/`).
//!
//! A worktree is reached by its alias, from the server: the folder's things (its workbench, Files, Git, opening a path,
//! the resume list, uploads, a new chat or terminal there) use it; the project's things (Kanban, mind map, notes,
//! media, schedules, secrets, widgets, factories) use the project.

use serde_json::{json, Value};
use std::collections::{HashMap, HashSet, VecDeque};

/// The server's capability: without it nothing is asked and nothing extra is shown.
pub const CAP: &str = "worktrees";
/// The live event after a create, remove, prune, a worktree's `git` event, or a chat in one ending its turn.
pub const EVENT: &str = "worktrees";
/// Status is read four at a time; one read per project at once, the rest join it.
pub const AT_ONCE: usize = 4;

fn s(v: &Value, k: &str) -> String {
    v.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}
fn opt(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(Value::as_str).filter(|x| !x.is_empty()).map(String::from)
}
fn n(v: &Value, k: &str) -> usize {
    v.get(k).and_then(Value::as_u64).unwrap_or(0) as usize
}
fn yes(v: &Value, k: &str) -> bool {
    v.get(k).and_then(Value::as_bool).unwrap_or(false)
}

// ─── Aliases ───
//
// A worktree's alias (`crundi@login-page-3fa91c`) comes from the server and is never built or taken apart here. A chat,
// terminal, notification or service keeps `project` as its project's and carries `worktree: { alias, id, branch }`
// beside it (the Director's ruling of 30 Dec, over next-4.md A).

/// The tabs that belong to the project, not the folder: opened in a worktree, they show the project's.
pub const PROJECT_TABS: &[&str] = &["kanban", "mindmap", "notes", "media", "schedules", "secrets", "widgets", "factories"];

/// A chat's, terminal's or service's worktree, as its `worktree` says it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Of {
    pub alias: String,
    pub id: String,
    pub branch: Option<String>,
}

impl Of {
    pub fn read(t: &Value) -> Option<Of> {
        let w = t.get("worktree").filter(|w| w.is_object())?;
        Some(Of { alias: s(w, "alias"), id: s(w, "id"), branch: opt(w, "branch") }).filter(|o| !o.alias.is_empty())
    }
    /// What is shown beside a chat's title in the project's list: the branch, else the id.
    pub fn tag(&self) -> &str {
        self.branch.as_deref().unwrap_or(&self.id)
    }
}

/// The folder an entry belongs to: its worktree's alias, else its project.
pub fn folder(t: &Value) -> &str {
    t.get("worktree").and_then(|w| w.get("alias")).and_then(Value::as_str).filter(|a| !a.is_empty()).unwrap_or_else(|| t.get("project").and_then(Value::as_str).unwrap_or(""))
}

/// The workbench an entry is listed in (owner 30 Dec; the Director's ruling): `open` is the folder on show and `home`
/// its project. An open worktree lists its own; a project its own chats and terminals and its worktrees' chats (not
/// their terminals), the branch beside them.
pub fn listed_in(t: &Value, open: &str, home: &str, chat: bool) -> bool {
    if open.is_empty() {
        return false;
    }
    if open != home {
        return folder(t) == open;
    }
    t.get("project").and_then(Value::as_str) == Some(open) && (chat || Of::read(t).is_none())
}

/// The project to open for the chat `t` (as listed), or None when what is open (`open`, its project `home`) shows it
/// already: a worktree's chat shows in its worktree and in its project. (An older server named it by the alias alone:
/// its project is the alias's part before the @.)
pub fn chat_home(t: &Value, open: &str, home: &str) -> Option<String> {
    if listed_in(t, open, home, true) { return None; }
    let p = t.get("project").and_then(Value::as_str).unwrap_or("");
    let p = p.split_once('@').map_or(p, |(base, _)| base);
    (!p.is_empty() && !p.eq_ignore_ascii_case(open)).then(|| p.to_string())
}

/// Which kept workbench a chat follows in (its store, stream and views kept for a switch back), or None to let it go:
/// the open one when it is listed there, else its folder if that is kept, else, a worktree's, its project if that is
/// kept (the worktree's chats show in it).
pub fn kept_in<'a>(t: &'a Value, open: &'a str, home: &str, kept: &[String]) -> Option<&'a str> {
    if listed_in(t, open, home, true) { return Some(open); }
    let f = folder(t);
    if kept.iter().any(|k| k == f) { return Some(f); }
    let parent = t.get("project").and_then(Value::as_str).filter(|p| *p != f && !p.is_empty())?;
    kept.iter().any(|k| k == parent).then_some(parent)
}

/// `projects[].worktrees` of the state: how many linked worktrees the project has (it decides the arrow); 0 from an
/// older server.
pub fn count(project: &Value) -> usize {
    n(project, "worktrees")
}

// ─── What the server says ───

/// Who made it, from where it lives.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Kind {
    Crundi,
    Hand,
    Factory,
    Collaborator,
    Worker,
}

impl Kind {
    pub fn read(s: &str) -> Kind {
        match s {
            "crundi" => Kind::Crundi,
            "factory" => Kind::Factory,
            "collaborator" => Kind::Collaborator,
            "worker" => Kind::Worker,
            _ => Kind::Hand,
        }
    }
    /// Folded into one group row per kind.
    pub fn grouped(self) -> bool {
        matches!(self, Kind::Factory | Kind::Collaborator | Kind::Worker)
    }
    /// The group's row: "Factory runs", "Collaborators", "PCs".
    pub fn group(self) -> &'static str {
        match self {
            Kind::Factory => "Factory runs",
            Kind::Collaborator => "Collaborators",
            Kind::Worker => "PCs",
            Kind::Crundi | Kind::Hand => "",
        }
    }
    /// The group's icon name (the web's ICON_PATHS): `factory`, `users`, `monitor`; a single row's is `git-branch`.
    pub fn icon(self) -> &'static str {
        match self {
            Kind::Factory => "factory",
            Kind::Collaborator => "users",
            Kind::Worker => "monitor",
            Kind::Crundi | Kind::Hand => "git-branch",
        }
    }
    /// Who made it, in the tooltip's words.
    pub fn made(self) -> &'static str {
        match self {
            Kind::Crundi => "Made in Crundi",
            Kind::Hand => "Made by hand",
            Kind::Factory => "A factory run's",
            Kind::Collaborator => "A collaborator's",
            Kind::Worker => "A worker PC's chat's",
        }
    }
}

/// Who it belongs to, as far as Crundi still knows them; `label` None when the run, person or chat is gone.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Owner {
    pub label: Option<String>,
    pub run_id: Option<String>,
    pub running: bool,
    pub chat: Option<String>,
    pub worker: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Worktree {
    pub alias: String,
    pub id: String,
    /// The branch, or the short commit of a detached one.
    pub name: String,
    pub dir: String,
    /// The folder as a person reads it (`~/…`).
    pub short: String,
    pub branch: Option<String>,
    pub head: String,
    pub detached: bool,
    pub kind: Kind,
    pub owner: Owner,
    /// Its folder is not there (git's `prunable`).
    pub gone: bool,
    /// Files changed, untracked counted; None when not read.
    pub changes: Option<usize>,
    pub ahead: usize,
    pub behind: usize,
    /// Its upstream, or the project's branch without one.
    pub against: Option<String>,
    pub locked: bool,
    pub lock_reason: Option<String>,
    /// A merge, rebase… in progress.
    pub doing: Option<String>,
    /// It is a project of its own in the list: its row opens that.
    pub project: Option<String>,
    /// Git could not read it; the others still show.
    pub error: Option<String>,
    /// A gone, detached one: commits that live only in its record (Clean up keeps it unless forced); None when the
    /// server could not tell (`null`), 0 when it says none or nothing.
    pub loose: Option<usize>,
}

impl Worktree {
    pub fn read(v: &Value) -> Worktree {
        let o = v.get("owner").cloned().unwrap_or(Value::Null);
        Worktree {
            alias: s(v, "alias"),
            id: s(v, "id"),
            name: s(v, "name"),
            dir: s(v, "dir"),
            short: opt(v, "short").unwrap_or_else(|| s(v, "dir")),
            branch: opt(v, "branch"),
            head: s(v, "head"),
            detached: yes(v, "detached"),
            kind: Kind::read(&s(v, "kind")),
            owner: Owner { label: opt(&o, "label"), run_id: opt(&o, "runId"), running: yes(&o, "running"), chat: opt(&o, "chat"), worker: opt(&o, "worker") },
            gone: s(v, "state") == "gone",
            changes: v.get("changes").and_then(Value::as_u64).map(|x| x as usize),
            ahead: n(v, "ahead"),
            behind: n(v, "behind"),
            against: opt(v, "against"),
            locked: yes(v, "locked"),
            lock_reason: opt(v, "lockReason"),
            doing: opt(v, "doing"),
            project: opt(v, "project"),
            error: opt(v, "error"),
            loose: match v.get("loose") { Some(Value::Null) => None, x => Some(x.and_then(Value::as_u64).unwrap_or(0) as usize) },
        }
    }

    /// The row's title: the branch (or short commit); in an opened group, who it belongs to ("Phase 4", "Sam",
    /// "PC · chat"), the branch when that is not known.
    pub fn title(&self, in_group: bool) -> &str {
        if in_group { self.owner.label.as_deref().unwrap_or(&self.name) } else { &self.name }
    }

    /// The row's mono words, only what applies, as the web's `lineParts`: "folder gone"; else "unreadable",
    /// "3 changed", "↑2 ↓1", the operation in progress ("merge"), with " · " between; "locked" when nothing else is said.
    pub fn marks(&self) -> String { self.marks_with(true, true) }

    /// The marks with or without ahead/behind (`ab`, kept when nothing stands before it) and the word "changed".
    fn marks_with(&self, ab: bool, word: bool) -> String {
        if self.gone {
            return "folder gone".into();
        }
        let mut out: Vec<String> = vec![];
        if self.error.is_some() {
            out.push("unreadable".into());
        }
        if let Some(c) = self.changes.filter(|c| *c > 0) {
            out.push(if word { format!("{c} changed") } else { c.to_string() });
        }
        let mut abv: Vec<String> = vec![];
        if self.ahead > 0 {
            abv.push(format!("\u{2191}{}", self.ahead));
        }
        if self.behind > 0 {
            abv.push(format!("\u{2193}{}", self.behind));
        }
        if !abv.is_empty() && (ab || out.is_empty()) {
            out.push(abv.join(" "));
        }
        if let Some(d) = self.doing.as_deref().filter(|d| !d.is_empty()) {
            out.push(d.to_string());
        }
        if self.locked && out.is_empty() {
            out.push("locked".into());
        }
        out.join(" \u{b7} ")
    }

    /// The marks a row short of room shows (next-4.md E, F80), the same on every client: all of them while the name
    /// `name_w` wide fits beside them in `room`; else ahead/behind gives way and the name is cut, down to `keep`;
    /// only then "3 changed" is "3". `width` measures marks; `gap` lies between the name and them.
    pub fn fit_marks(&self, name_w: f32, room: f32, keep: f32, gap: f32, width: impl Fn(&str) -> f32) -> String {
        let left = |m: &str| if m.is_empty() { room } else { room - width(m) - gap };
        let full = self.marks_with(true, true);
        if name_w <= left(&full) {
            return full;
        }
        let short = self.marks_with(false, true);
        if left(&short) >= name_w.min(keep) {
            return short;
        }
        self.marks_with(false, false)
    }

    /// The menu's line under its title: the words without the name the title already says.
    pub fn line(&self) -> String {
        let w = self.words();
        let head = if self.detached { format!("No branch, at {}", self.name) } else { self.name.clone() };
        w.strip_prefix(&head).map(|r| r.trim_start_matches(" \u{b7} ").to_string()).unwrap_or(w)
    }

    /// The tooltip, and the menu's one line: it in words, with who made it and where.
    /// "login-page · 3 changed files · Made in Crundi · ~/crundi-project-worktrees/crundi/login-page"
    pub fn words(&self) -> String {
        let mut p: Vec<String> = vec![];
        p.push(if self.detached { format!("No branch, at {}", self.name) } else { self.name.clone() });
        if self.gone {
            p.push("Its folder is gone".into());
        } else if let Some(e) = &self.error {
            p.push(format!("Git could not read it: {e}"));
        } else {
            match self.changes {
                Some(0) => p.push("No changes".into()),
                Some(c) => p.push(format!("{c} changed file{}", if c == 1 { "" } else { "s" })),
                None => {}
            }
            let on = self.against.as_deref().unwrap_or("its branch");
            if self.ahead > 0 {
                p.push(format!("{} commit{} ahead of {on}", self.ahead, if self.ahead == 1 { "" } else { "s" }));
            }
            if self.behind > 0 {
                p.push(format!("{} commit{} behind {on}", self.behind, if self.behind == 1 { "" } else { "s" }));
            }
            if let Some(d) = &self.doing {
                p.push(format!("A {d} is in progress"));
            }
        }
        if self.locked {
            p.push(match &self.lock_reason { Some(r) => format!("Locked: {r}"), None => "Locked".into() });
        }
        p.push(match (&self.owner.label, self.kind) {
            (Some(l), Kind::Factory) => format!("Factory run {l}{}", if self.owner.running { ", running" } else { "" }),
            (Some(l), Kind::Collaborator) => format!("{l}'s"),
            (Some(l), Kind::Worker) => l.clone(),
            (_, k) => k.made().into(),
        });
        p.push(self.short.clone());
        p.join(" \u{b7} ")
    }

    /// Merge back is offered: a branch, with commits to merge. Else why not (the row says it, as Icon… does).
    /// Merge back's refusal, if it has one. "Nothing to merge" only when `ahead` counts against the project's own branch
    /// (`base`): against the worktree's upstream it says nothing of what the project lacks, and the compare tells.
    pub fn merge_back(&self, base: Option<&str>) -> Result<(), &'static str> {
        if self.gone {
            Err(GONE)
        } else if self.detached || self.branch.is_none() {
            Err(MERGE_DETACHED)
        } else if self.ahead == 0 && base.is_some() && self.against.as_deref() == base {
            Err(MERGE_NOTHING)
        } else {
            Ok(())
        }
    }
    /// What Merge back says first when it has uncommitted changes: the merge brings only its commits.
    /// "login-page has 3 changes that are not committed: the merge brings only its commits. Commit them in the
    /// worktree first to bring them too."
    pub fn merge_note(&self) -> Option<String> {
        self.changes.filter(|c| *c > 0).map(|c| {
            let one = c == 1;
            format!("{} has {c} change{} that {} not committed: the merge brings only its commits. Commit {} in the worktree first to bring {} too.",
                self.name, if one { "" } else { "s" }, if one { "is" } else { "are" }, if one { "it" } else { "them" }, if one { "it" } else { "them" })
        })
    }
}

/// The open worktree `open` of this list's project is no longer in its list (removed elsewhere): its project opens.
/// Only a list that was read says so (an error or a list not read yet says nothing).
pub fn open_gone(list: &List, open: &str) -> bool { !list.worktrees.iter().any(|w| w.alias == open && !w.gone) }

pub const GONE: &str = "Its folder is gone: only Clean up";
pub const MERGE_DETACHED: &str = "Not on a branch: nothing to merge back";
pub const MERGE_NOTHING: &str = "No commits to merge back";
pub const FACTORY_ONLY: &str = "Only for a factory run's worktree";

/// The list of a project's worktrees.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct List {
    pub rev: String,
    pub project: String,
    /// The project is the top of a main working copy (a plain folder has no rows).
    pub repo: bool,
    pub branch: Option<String>,
    pub root: String,
    /// How many Clean up would clear.
    pub gone: usize,
    pub worktrees: Vec<Worktree>,
    /// Its rows in the order every client shows them: sorted once, when it is read (a draw only reads them).
    pub order: Vec<Row>,
}

/// An answer of `GET /api/worktrees`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Answer {
    List(List),
    /// Nothing changed since `since`.
    Same(String),
}

pub fn read(v: &Value) -> Option<Answer> {
    if !yes(v, "ok") {
        return None;
    }
    if yes(v, "same") {
        return Some(Answer::Same(s(v, "rev")));
    }
    let mut l = List {
        rev: s(v, "rev"),
        project: s(v, "project"),
        repo: yes(v, "repo"),
        branch: opt(v, "branch"),
        root: s(v, "root"),
        gone: n(v, "gone"),
        worktrees: v.get("worktrees").and_then(Value::as_array).map(|a| a.iter().map(Worktree::read).collect()).unwrap_or_default(),
        order: vec![],
    };
    l.order = order_of(&l);
    Some(Answer::List(l))
}

/// New worktree…'s picks (F101), as the web's: of the project's branches (`/api/git/refs`), the ones not checked out
/// here nor in any folder, twelve at most; none when the answer is not one.
pub fn free_branches(refs: &Value) -> Vec<String> {
    if refs.get("ok").and_then(Value::as_bool) != Some(true) { return vec![]; }
    refs.get("branches").and_then(Value::as_array).into_iter().flatten()
        .filter(|b| !b.get("current").and_then(Value::as_bool).unwrap_or(false) && b.get("worktree").is_none_or(|w| w.is_null() || w == &json!(false) || w == &json!("")))
        .filter_map(|b| b.get("name").and_then(Value::as_str).map(str::to_string)).take(12).collect()
}
/// Its path.
pub fn refs_path(project: &str) -> String { format!("/api/git/refs?project={}", enc(project)) }

/// The route: `/api/worktrees?project=<alias>[&since=<rev>]`.
pub fn path(project: &str, since: Option<&str>) -> String { path_one(project, since, None) }

/// The list's path with `worktree=<alias>`: that one is read again, the others kept (step 3: an event that names it,
/// its menu as it opens). The answer is the whole list as ever.
pub fn path_one(project: &str, since: Option<&str>, one: Option<&str>) -> String {
    let mut p = format!("/api/worktrees?project={}", enc(project));
    if let Some(r) = since.filter(|r| !r.is_empty()) {
        p.push_str(&format!("&since={}", enc(r)));
    }
    if let Some(a) = one.filter(|a| !a.is_empty()) {
        p.push_str(&format!("&worktree={}", enc(a)));
    }
    p
}

fn enc(s: &str) -> String {
    let mut o = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) { o.push(b as char) } else { o.push_str(&format!("%{b:02X}")) }
    }
    o
}

// ─── The rows, in order ───

/// One row under an expanded project.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Row {
    /// A worktree of its own row: Crundi's and by hand, and the gone ones last.
    One(usize),
    /// A group: its kind and its worktrees (indexes into the list), closed at first.
    Group { kind: Kind, members: Vec<usize> },
}

/// The order on every client (next-4.md B): Crundi's and by hand together by name, the groups (Factory runs,
/// Collaborators, PCs, each by who it belongs to), then the gone ones, whatever their kind.
/// The rows of a list as read (sorted once, at its read).
pub fn rows(l: &List) -> &[Row] { &l.order }

fn order_of(l: &List) -> Vec<Row> {
    let key = |i: &usize| l.worktrees[*i].name.to_lowercase();
    let mut own: Vec<usize> = (0..l.worktrees.len()).filter(|&i| !l.worktrees[i].gone && !l.worktrees[i].kind.grouped()).collect();
    own.sort_by_key(key);
    let mut out: Vec<Row> = own.into_iter().map(Row::One).collect();
    for kind in [Kind::Factory, Kind::Collaborator, Kind::Worker] {
        let mut members: Vec<usize> = (0..l.worktrees.len()).filter(|&i| !l.worktrees[i].gone && l.worktrees[i].kind == kind).collect();
        if members.is_empty() {
            continue;
        }
        members.sort_by_key(|i| (l.worktrees[*i].title(true).to_lowercase(), key(i)));
        out.push(Row::Group { kind, members });
    }
    let mut gone: Vec<usize> = (0..l.worktrees.len()).filter(|&i| l.worktrees[i].gone).collect();
    gone.sort_by_key(key);
    out.extend(gone.into_iter().map(Row::One));
    out
}

// ─── Changing them ───

/// `POST /api/worktrees/do`.
pub const DO: &str = "/api/worktrees/do";

pub fn create(project: &str, branch: &str, from: Option<&str>) -> Value {
    let mut b = json!({ "act": "create", "project": project, "branch": branch });
    if let Some(f) = from.filter(|f| !f.trim().is_empty()) {
        b["from"] = json!(f.trim());
    }
    b
}

/// Clean up; `force` lets a gone, detached one go with the commits only its record holds.
pub fn prune(project: &str, force: &[String]) -> Value {
    let mut b = json!({ "act": "prune", "project": project });
    // Forced, only the ones the person was shown and agreed to (step 3, F58): any other that holds commits is kept.
    if !force.is_empty() {
        b["force"] = json!(force);
    }
    b
}

/// What to do with the branch when removing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Branch {
    Keep,
    Delete,
    /// An unmerged one: only asked by its own tick.
    DeleteUnmerged,
}

/// Remove's body: `force` when something would be lost; the preview's `token` always (F70: the server then refuses
/// with 409 stale when an unmerged branch to delete moved since it was shown, or when nothing was shown at all).
pub fn remove(alias: &str, force: bool, token: Option<&str>, branch: Branch) -> Value {
    let mut b = json!({ "act": "remove", "alias": alias });
    if force { b["force"] = json!(true); }
    if let Some(t) = token.filter(|t| !t.is_empty()) { b["token"] = json!(t); }
    match branch {
        Branch::Keep => {}
        Branch::Delete => b["deleteBranch"] = json!(true),
        Branch::DeleteUnmerged => b["deleteBranch"] = json!("unmerged"),
    }
    b
}

/// The route of what Remove would do.
pub fn remove_path(alias: &str) -> String {
    format!("/api/worktrees/remove?alias={}", enc(alias))
}

/// One thing Remove would lose: a file, or an untracked folder with its file count, or a repository nested in it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Change {
    pub file: String,
    pub status: String,
    /// An untracked folder: how many files in it.
    pub files: Option<usize>,
    /// A repository nested in it (its own history goes with it).
    pub repo: bool,
    /// An operation in progress (`status` "in-progress", no file): "rebase", "merge"…
    pub doing: Option<String>,
    /// The submodule it is in (`sub`).
    pub sub: Option<String>,
}

impl Change {
    /// As the list says it, beside its letter: the path alone where the letter says it ("src/login.js"), words only
    /// where it does not: "assets/ (42 files)", "vendor/lib/ (a repository of its own)", "x (conflicted)".
    pub fn words(&self) -> String {
        if self.status == "in-progress" {
            return format!("A {} in progress", self.doing.as_deref().unwrap_or("git operation"));
        }
        let lettered = matches!(self.status.as_str(), "modified" | "added" | "deleted" | "renamed" | "copied" | "untracked" | "type-changed");
        let mut said: Vec<String> = vec![];
        if self.repo { said.push("a repository of its own".into()); }
        else if let Some(n) = self.files { said.push(format!("{n} file{}", if n == 1 { "" } else { "s" })); }
        else if !lettered { said.push(self.status.clone()); }
        if let Some(m) = &self.sub { said.push(format!("in {m}")); }
        if said.is_empty() { self.file.clone() } else { format!("{} ({})", self.file, said.join(", ")) }
    }
}

/// Bytes as the remove list says them: "120 MB".
pub fn size_words(b: u64) -> String {
    const K: f64 = 1024.0;
    let f = b as f64;
    if f < K { format!("{b} B") } else if f < K * K { format!("{:.0} KB", f / K) } else if f < K * K * K { format!("{:.0} MB", f / K / K) } else { format!("{:.1} GB", f / K / K / K) }
}

/// What Remove would do (`GET /api/worktrees/remove`, and a `stale` answer's new list).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Plan {
    pub can: bool,
    pub code: Option<String>,
    pub reason: Option<String>,
    /// Uncommitted, untracked (folders with their file count), nested repositories, an operation in progress.
    pub changes: Vec<Change>,
    /// Build output that goes with it (`node_modules/`, `target/`): (folder, bytes). Needs no force.
    pub builds: Vec<(String, u64)>,
    pub more_changes: usize,
    /// What git ignores and Remove would delete with it (`.env`), as the list says each: a folder with its files and
    /// size (`ignoredFolders`), "dist/ (ignored, 42 files, 6 KB)".
    pub ignored: Vec<String>,
    /// Commits of a detached one that nothing holds: (short, subject).
    pub loose: Vec<(String, String)>,
    /// Those not listed (`moreLoose`).
    pub more_loose: usize,
    pub closed: usize,
    /// What runs in it and stops a remove (`busy` [{kind, id, title}]), as the web lists it: "Terminal Shell".
    pub busy: Vec<String>,
    pub services: Vec<String>,
    pub branch: Option<String>,
    pub merged: bool,
    pub into: Option<String>,
    /// Commits of its branch not in the project's: None when the server could not tell (`null`).
    pub unmerged: Option<usize>,
    pub token: String,
}

impl Plan {
    pub fn read(v: &Value) -> Plan {
        let arr = |k: &str| v.get(k).and_then(Value::as_array).cloned().unwrap_or_default();
        Plan {
            can: yes(v, "can"),
            code: opt(v, "code"),
            reason: opt(v, "reason"),
            changes: arr("changes").iter().map(|c| Change { file: s(c, "file"), status: s(c, "status"), files: c.get("files").and_then(Value::as_u64).map(|x| x as usize), repo: yes(c, "repo"), doing: opt(c, "doing"), sub: opt(c, "sub") }).collect(),
            // A program run in it (kind "process"): "Program bash (pid 4242)".
            busy: arr("busy").iter().map(|b| (s(b, "kind"), Some(s(b, "title")).filter(|t| !t.is_empty()).unwrap_or_else(|| s(b, "id"))))
                .map(|(k, t)| busy_name(&k, &t)).collect(),
            // The server's `skipped` [{file, bytes, capped?}].
            builds: arr("skipped").iter().map(|b| (s(b, "file"), b.get("bytes").and_then(Value::as_u64).unwrap_or(0))).collect(),
            more_changes: n(v, "moreChanges") + n(v, "moreIgnored") + n(v, "moreLoose"),
            ignored: { let folders = arr("ignoredFolders"); arr("ignored").iter().filter_map(|x| x.as_str()).map(|f| ignored_words(f, folders.iter().find(|d| s(d, "file") == f))).collect() },
            loose: arr("loose").iter().map(|c| (s(c, "short"), match opt(c, "sub") { Some(m) => format!("{} (in {m})", s(c, "subject")), None => s(c, "subject") })).collect(),
            more_loose: n(v, "moreLoose"),
            closed: n(v, "closed"),
            services: arr("services").iter().filter_map(|x| x.as_str().map(String::from)).collect(),
            branch: opt(v, "branch"),
            merged: yes(v, "merged"),
            into: opt(v, "into"),
            unmerged: v.get("unmerged").and_then(Value::as_u64).map(|x| x as usize),
            token: s(v, "token"),
        }
    }
    /// Something would be lost: Remove then needs `force` with this list's token.
    pub fn loses(&self) -> bool {
        !self.changes.is_empty() || self.more_changes > 0 || !self.ignored.is_empty() || !self.loose.is_empty()
    }
    /// The branch's tick: offered when there is a branch; on for a merged one, off for an unmerged one.
    pub fn branch_tick(&self) -> Option<(String, bool)> {
        let b = self.branch.as_ref()?;
        let into = self.into.as_deref().unwrap_or("the project's branch");
        Some(if self.merged {
            (format!("Also delete the branch {b} (merged into {into})"), true)
        } else {
            (format!("Also delete the branch {b}: {} not merged into {into}", match self.unmerged { None => "commits".to_string(), Some(1) => "1 commit".to_string(), Some(k) => format!("{k} commits") }), false)
        })
    }
    /// The body of Remove, with the person's choice for the branch.
    pub fn body(&self, alias: &str, delete_branch: bool) -> Value {
        let branch = match (delete_branch, self.merged) {
            (false, _) => Branch::Keep,
            (true, true) => Branch::Delete,
            (true, false) => Branch::DeleteUnmerged,
        };
        remove(alias, self.loses(), Some(self.token.as_str()), branch)
    }
}

/// An ignored file or folder as Remove's list says it: "x (ignored)", a folder "dist/ (ignored, 42 files, 6 KB)"
/// ("more than 42 files" when the count stopped there).
fn ignored_words(f: &str, folder: Option<&Value>) -> String {
    let Some(d) = folder else { return format!("{f} (ignored)") };
    let k = n(d, "files");
    let files = format!("{}{k} file{}", if yes(d, "capped") { "more than " } else { "" }, if k == 1 { "" } else { "s" });
    format!("{f} (ignored, {files}, {})", size_words(d.get("bytes").and_then(Value::as_u64).unwrap_or(0)))
}

/// What Clean up's answer says (`cleared`, `kept` [{alias, name, loose}], `closed`, `services`), as the web's
/// `cleanedWords`, and whether all went: "Forgot 2 gone worktrees, with 1 closed chat and its service web; kept fix-x,
/// which alone holds commits". An older server's bare `ok`: "Cleaned up".
pub fn prune_words(v: &Value) -> (String, bool) {
    let count = |k: &str| v.get(k).map_or(0, |x| x.as_u64().map(|n| n as usize).or_else(|| x.as_array().map(Vec::len)).unwrap_or(0));
    let kept: Vec<&Value> = v.get("kept").and_then(Value::as_array).map(|k| k.iter().collect()).unwrap_or_default();
    if v.get("cleared").is_none() && kept.is_empty() {
        return ("Cleaned up".into(), true);
    }
    let (n, k) = (count("cleared"), kept.len());
    let plural = |n: usize, w: &str| format!("{n} {w}{}", if n == 1 { "" } else { "s" });
    // A kept one with loose null: git could not count its commits, so it may hold some.
    let maybe = kept.iter().any(|x| x.get("loose").is_none_or(Value::is_null));
    let holds = if maybe { "may alone hold" } else if k == 1 { "alone holds" } else { "alone hold" };
    let mut with: Vec<String> = vec![];
    if count("closed") > 0 { with.push(plural(count("closed"), "closed chat")); }
    let services: Vec<String> = v.get("services").and_then(Value::as_array).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from).or_else(|| x.get("name").and_then(Value::as_str).map(String::from))).collect()).unwrap_or_default();
    match services.len() { 0 => {}, 1 => with.push(format!("its service {}", services[0])), m => with.push(plural(m, "service")) }
    let said = if n > 0 { format!("Forgot {}{}", plural(n, "gone worktree"), if with.is_empty() { String::new() } else { format!(", with {}", with.join(" and ")) }) } else { String::new() };
    let one = kept.first().and_then(|x| x.get("name")).and_then(Value::as_str).filter(|s| k == 1 && !s.is_empty());
    let kept_w = if k > 0 { format!("{}{}, which {holds} commits{}", if n > 0 { "kept " } else { "Kept " }, one.map(String::from).unwrap_or_else(|| plural(k, "worktree")), if n > 0 { "" } else { ": Clean up asks about it next time" }) } else { String::new() };
    let out = match (said.is_empty(), kept_w.is_empty()) { (false, false) => format!("{said}; {kept_w}"), (false, true) => said, (true, false) => kept_w, (true, true) => "Nothing to clean up".into() };
    (out, k == 0)
}

impl Worktree {
    /// Gone, and alone holding commits (`loose` > 0), or detached with them not counted (git could not): Clean up
    /// asks about it before it is forgotten, as the web's cleanUp `holding`.
    pub fn holds_alone(&self) -> bool {
        self.gone && (self.loose.is_some_and(|k| k > 0) || (self.loose.is_none() && self.detached))
    }
    /// What it alone holds, for Clean up's list: "3 commits", "commits git could not count".
    pub fn held_words(&self) -> String {
        match self.loose { Some(k) if k > 0 => loose_words(Some(k)), _ => "commits git could not count".into() }
    }
}

/// Clean up's question for a project (F85, the web's cleanUp): `gone`, the gone ones it forgets (a locked one stays);
/// `holding`, those of them that alone hold commits. None holding: no question. One: its own question
/// (wt_menu's). More: one question listing them all.
#[derive(Clone, Debug, Default)]
pub struct CleanUp { pub gone: Vec<Worktree>, pub holding: Vec<Worktree> }

impl CleanUp {
    pub fn of(list: &[Worktree]) -> CleanUp {
        let gone: Vec<Worktree> = list.iter().filter(|t| t.gone && !t.locked).cloned().collect();
        let holding = gone.iter().filter(|t| t.holds_alone()).cloned().collect();
        CleanUp { gone, holding }
    }
    /// "Clean up 3 worktrees?"
    pub fn title(&self) -> String {
        let n = self.gone.len();
        format!("Clean up {n} worktree{}?", if n == 1 { "" } else { "s" })
    }
    /// The web's words: "Their folders are gone. 2 of them were detached and alone hold 5 commits, which would be
    /// lost."; with one not counted "5 commits or more", none counted "may alone hold commits git could not count".
    pub fn words(&self) -> String {
        let h = &self.holding;
        let lose: usize = h.iter().filter_map(|t| t.loose).sum();
        let not_counted = h.iter().filter(|t| t.loose.is_none()).count();
        let c = |n: usize| format!("{n} commit{}", if n == 1 { "" } else { "s" });
        let what = if lose > 0 && not_counted > 0 { format!("{} or more", c(lose)) } else if lose > 0 { c(lose) } else { "commits git could not count".into() };
        let who = if h.len() == 1 {
            format!("{} was detached and {}", h[0].name, if lose > 0 { "alone holds " } else { "may alone hold " })
        } else {
            format!("{} of them {} detached and {}", h.len(), if h.len() == 1 { "was" } else { "were" }, if lose > 0 { "alone hold " } else { "may alone hold " })
        };
        format!("Their folders are gone. {who}{what}, which would be lost.")
    }
    /// The aliases Clean up and lose them forgets with the rest (the ones listed, F58).
    pub fn force(&self) -> Vec<String> { self.holding.iter().map(|t| t.alias.clone()).collect() }
}

/// Whether the worktree `alias` can still be used, as its project's list `l` says (F71, F76): false when the list was
/// read and holds it no more, or holds it with its folder gone; true while the list is not read (nothing known).
pub fn usable(l: Option<&List>, alias: &str) -> bool {
    match l { None => true, Some(l) => l.worktrees.iter().any(|w| w.alias == alias && !w.gone) }
}

/// Remove's words for what is lost (F75), as the web's `loseWords`: `files`, rows of files that would go (changes and
/// ignored ones); `commits`, commits only it holds. None: nothing is lost (the caller says so its own way).
pub fn lose_words(files: usize, commits: usize) -> Option<String> {
    let c = |n: usize| format!("{n} commit{}", if n == 1 { "" } else { "s" });
    match (files > 0, commits) {
        (true, 0) => Some("Its changes are lost: they are in no commit.".into()),
        (true, 1) => Some("Its changes are lost, they are in no commit, and so is 1 commit no branch holds.".into()),
        (true, n) => Some(format!("Its changes are lost, they are in no commit, and so are {} no branch holds.", c(n))),
        (false, 0) => None,
        (false, 1) => Some("A commit no branch holds is lost with it.".into()),
        (false, n) => Some(format!("{} no branch holds are lost with it.", c(n))),
    }
}

/// A thing that stops a Remove as the list says it (`busy` {kind, id, title}), as the web's `busyName`: "Terminal
/// Shell", but "Chat (new)", never "Chat Chat (new)": the kind word goes when the title already starts with it.
pub fn busy_name(kind: &str, title: &str) -> String {
    let k = match kind { "service" => "Service", "terminal" => "Terminal", "process" => "Program", _ => "Chat" };
    if title.to_lowercase().starts_with(&k.to_lowercase()) { title.to_string() } else { format!("{k} {title}") }
}

/// A server's sentence as the dialog says it: its first letter up, a full stop at its end.
pub fn sentence(s: &str) -> String {
    let t = s.trim();
    let mut c = t.chars();
    let Some(f) = c.next() else { return String::new() };
    let mut out: String = f.to_uppercase().chain(c).collect();
    if !out.ends_with(['.', '!', '?', ')']) { out.push('.'); }
    out
}

/** The toast after a Remove: ", and its branch" when the answer says `branchDeleted` (false or missing: it was kept);
with `opened`, the project that opened because the worktree was open here (F28). */
pub fn removed_words(name: &str, branch: bool, opened: Option<&str>) -> String {
    let b = if branch { ", and its branch" } else { "" };
    match opened { Some(p) => format!("Removed {name}{b}: {p} is open"), None => format!("Removed {name}{b}") }
}

/// Commits only a gone record holds: "3 commits"; unknown, "commits that may be in no branch".
pub fn loose_words(n: Option<usize>) -> String {
    match n { None => "commits that may be in no branch".into(), Some(k) => format!("{k} commit{}", if k == 1 { "" } else { "s" }) }
}

/// A refused Remove (`stale`, `confirm`, `unmerged`, 409) carries what it would do now, as its `preview`.
pub fn stale_plan(v: &Value) -> Option<Plan> {
    v.get("preview").filter(|p| p.is_object()).map(Plan::read)
}

// ─── The folder a new one gets (next-4.md C) ───

const DEVICES: &[&str] = &["con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9"];

/// New worktree's folder line while the branch is typed: where it goes by the folder rule (C), and when that folder is
/// known to be there, that the server takes the next free name.
pub fn folder_line(root: &str, branch: &str, taken: &[String]) -> String {
    let name = folder_name(branch.trim());
    let at = format!("{}/{name}", root.trim_end_matches('/'));
    if taken.iter().any(|t| t.eq_ignore_ascii_case(&name)) { format!("{at}, or the next free name") } else { at }
}

/// The folder's name for a branch: outside `[A-Za-z0-9._-]` as `-`, runs of `-` one, `.` and `-` off both ends, 60
/// at most, a Windows device name with `-1` after it, `worktree` when nothing is left.
pub fn folder_name(branch: &str) -> String {
    let mut o = String::new();
    for c in branch.chars() {
        let c = if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' { c } else { '-' };
        if c == '-' && o.ends_with('-') {
            continue;
        }
        o.push(c);
    }
    let mut t: String = o.trim_matches(|c| c == '.' || c == '-').chars().take(60).collect();
    t = t.trim_matches(|c| c == '.' || c == '-').to_string();
    if t.is_empty() {
        return "worktree".into();
    }
    let stem = t.split('.').next().unwrap_or("").to_lowercase();
    if DEVICES.contains(&stem.as_str()) {
        t.push_str("-1");
    }
    t
}

/// The folder it will get, as New worktree… shows it: the root, and the name with `-2`, `-3`… after it when one of
/// `taken` (the folders' and records' names there, letter case aside) has it.
pub fn folder_for(root: &str, branch: &str, taken: &[String]) -> String {
    let base = folder_name(branch);
    let taken: HashSet<String> = taken.iter().map(|t| t.to_lowercase()).collect();
    let mut name = base.clone();
    let mut k = 2;
    while taken.contains(&name.to_lowercase()) {
        name = format!("{base}-{k}");
        k += 1;
    }
    format!("{}/{name}", root.trim_end_matches('/'))
}

/// The names already taken under the root, from the list: the folder names of the worktrees that live in it.
pub fn taken(l: &List) -> Vec<String> {
    let root = l.root.trim_end_matches('/');
    l.worktrees
        .iter()
        .filter_map(|w| w.short.trim_end_matches('/').rsplit_once('/').filter(|(dir, _)| *dir == root).map(|(_, name)| name.to_string()))
        .collect()
}

// ─── When to ask ───

/// What the rows on screen need, per project: asked when they come on screen (expanded, sheet or menu opened),
/// when an event comes while they are shown, and when the window comes back. Never on a timer. Four reads at
/// once, one per project; a project asked again while its read is out is read once more after it.
/// A read to send: whose, and the route.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ask {
    pub project: String,
    pub path: String,
}

#[derive(Debug, Default)]
pub struct Asker {
    /// How many places show each project's rows (the list, the narrow rail's menu, the sheet, the top bar's).
    shown: HashMap<String, usize>,
    out: HashSet<String>,
    queue: VecDeque<String>,
    again: HashSet<String>,
    /// What the next read of each asks for: None every row, else the worktrees named (one alone: `worktree=`).
    wants: HashMap<String, Option<std::collections::BTreeSet<String>>>,
    pub lists: HashMap<String, List>,
    /// Why the last read of each failed (shown in place of the rows; asked again on the next reason).
    pub errors: HashMap<String, String>,
    /// Worktrees this client removed or found gone: never named in a read again (F97); their project's whole list is.
    gone: HashSet<String>,
}

impl Asker {
    /// Rows of `project` came on screen (`on`) or left it. The paths to ask now.
    pub fn show(&mut self, project: &str, on: bool) -> Vec<Ask> {
        let c = self.shown.entry(project.to_string()).or_default();
        if on {
            *c += 1;
            if *c == 1 {
                return self.want(project, None);
            }
        } else {
            *c = c.saturating_sub(1);
            if *c == 0 {
                self.shown.remove(project);
                self.queue.retain(|p| p != project);
                self.again.remove(project);
                self.wants.remove(project);
            }
        }
        vec![]
    }
    pub fn shown(&self, project: &str) -> bool {
        self.shown.contains_key(project)
    }
    /// The `worktrees` event { project, rev, worktree? }: read again if shown and the rev is not the one held; only
    /// `worktree` when it names one (during a read: after it, F48).
    pub fn event(&mut self, project: &str, rev: &str, worktree: Option<&str>) -> Vec<Ask> {
        if !self.shown(project) || (!self.out.contains(project) && self.lists.get(project).is_some_and(|l| !rev.is_empty() && l.rev == rev)) {
            return vec![];
        }
        self.want(project, worktree.filter(|w| !w.is_empty()))
    }
    /// A worktree's menu opens: that one is read again (its line and Merge back's reason fresh, F50).
    pub fn one(&mut self, project: &str, alias: &str) -> Vec<Ask> {
        if !self.lists.contains_key(project) {
            return vec![];
        }
        self.want(project, Some(alias))
    }
    /// The window came back: every project shown is asked (quietly: `since` its rev).
    pub fn back(&mut self) -> Vec<Ask> {
        let mut shown: Vec<String> = self.shown.keys().cloned().collect();
        shown.sort();
        shown.iter().flat_map(|p| self.want(p, None)).collect()
    }
    /// `alias` was removed here, or found gone: a read names it no more (the server's event of its removal included).
    pub fn gone(&mut self, alias: &str) { self.gone.insert(alias.to_string()); }
    fn want(&mut self, p: &str, only: Option<&str>) -> Vec<Ask> {
        let only = only.filter(|a| !self.gone.contains(*a));
        match (self.wants.get_mut(p), only) {
            (_, None) => { self.wants.insert(p.to_string(), None); }
            (Some(Some(set)), Some(a)) => { set.insert(a.to_string()); }
            (Some(None), Some(_)) => {}
            (None, Some(a)) => { self.wants.insert(p.to_string(), Some([a.to_string()].into())); }
        }
        if self.out.contains(p) {
            self.again.insert(p.to_string());
            return vec![];
        }
        if !self.queue.iter().any(|q| q == p) {
            self.queue.push_back(p.to_string());
        }
        self.pump()
    }
    fn pump(&mut self) -> Vec<Ask> {
        let mut go = vec![];
        while self.out.len() < AT_ONCE {
            let Some(p) = self.queue.pop_front() else { break };
            self.out.insert(p.clone());
            // One worktree named, and a list to keep the others of: that one; else every row.
            let held = self.lists.get(&p).map(|l| l.rev.clone());
            let one = match self.wants.remove(&p) { Some(Some(set)) if set.len() == 1 && held.is_some() => set.into_iter().next().filter(|a| !self.gone.contains(a)), _ => None };
            let path = path_one(&p, held.as_deref(), one.as_deref());
            go.push(Ask { project: p, path });
        }
        go
    }
    /// A read's answer (None: it failed, with why). True when what is shown changed; and the paths to ask next.
    pub fn took(&mut self, project: &str, r: Result<Value, String>) -> (bool, Vec<Ask>) {
        self.out.remove(project);
        let changed = match r {
            Ok(v) => match read(&v) {
                Some(Answer::List(l)) => {
                    let new = self.lists.get(project) != Some(&l) || self.errors.contains_key(project);
                    self.errors.remove(project);
                    self.lists.insert(project.to_string(), l);
                    new
                }
                Some(Answer::Same(_)) => self.errors.remove(project).is_some(),
                None => {
                    let e = s(&v, "error");
                    self.errors.insert(project.to_string(), if e.is_empty() { "The worktrees could not be read".into() } else { e }) .is_none()
                }
            },
            Err(e) => self.errors.insert(project.to_string(), e).is_none(),
        };
        let mut next = vec![];
        // Asked during the read (an event, a menu, a change from here): read again after it, for what was asked (F48).
        if self.again.remove(project) && (self.shown(project) || self.wants.contains_key(project)) {
            if !self.queue.iter().any(|q| q == project) {
                self.queue.push_back(project.to_string());
            }
        } else {
            self.wants.remove(project);
        }
        next.extend(self.pump());
        (changed, next)
    }
    /// Signed out, or another server: nothing held.
    pub fn reset(&mut self) {
        *self = Asker { shown: std::mem::take(&mut self.shown), ..Default::default() };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fx(name: &str) -> Value {
        let p = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures/worktrees").join(format!("{name}.json"));
        serde_json::from_str(&std::fs::read_to_string(p).unwrap().replace("\r\n", "\n")).unwrap()
    }
    fn list(name: &str) -> List {
        match read(&fx(name)) { Some(Answer::List(l)) => l, x => panic!("{x:?}") }
    }

    #[test]
    fn where_an_entry_belongs() {
        let st = fx("state");
        let t = st["terminals"].as_array().unwrap();
        assert_eq!(Of::read(&t[0]).unwrap(), Of { alias: "crundi@login-page-3fa91c".into(), id: "login-page".into(), branch: Some("login-page".into()) });
        assert_eq!(Of::read(&t[1]), None);
        assert_eq!(Of::read(&t[2]).unwrap().tag(), "fix/upload-size");
        assert_eq!((folder(&t[0]), folder(&t[1])), ("crundi@login-page-3fa91c", "crundi"));
        // The project's workbench: its own, and its worktrees' chats; a worktree's: its own only.
        assert!(listed_in(&t[0], "crundi", "crundi", true) && listed_in(&t[1], "crundi", "crundi", true));
        assert!(!listed_in(&t[2], "crundi", "crundi", false), "a worktree's terminal: only in the worktree");
        assert!(listed_in(&t[2], "crundi@upload-77e0a1", "crundi", false));
        assert!(listed_in(&t[0], "crundi@login-page-3fa91c", "crundi", true) && !listed_in(&t[1], "crundi@login-page-3fa91c", "crundi", true));
        assert!(!listed_in(&t[0], "dhivo", "dhivo", true) && !listed_in(&t[0], "", "", true));
        let p = st["projects"].as_array().unwrap();
        assert_eq!(p.iter().map(count).collect::<Vec<_>>(), [8, 0, 0], "an older server's project: none");
    }

    #[test]
    fn the_list_in_the_order_every_client_shows() {
        let l = list("list");
        assert_eq!((l.rev.as_str(), l.branch.as_deref(), l.gone, l.worktrees.len()), ("w-7", Some("dev"), 1, 8));
        let r = rows(&l);
        let names: Vec<String> = r.iter().map(|x| match x { Row::One(i) => l.worktrees[*i].name.clone(), Row::Group { kind, members } => format!("{} {}", kind.group(), members.len()) }).collect();
        assert_eq!(names, ["fix/upload-size", "login-page", "Factory runs 1", "Collaborators 1", "PCs 3", "old-idea"], "the drawing's order");
        let Row::Group { members, .. } = &r[4] else { panic!() };
        let titles: Vec<&str> = members.iter().map(|i| l.worktrees[*i].title(true)).collect();
        assert_eq!(titles, ["farhan-RP-15 · Android tablet", "farhan-RP-15 · Fix the rail", "worker/gone"], "a chat that is gone: its branch");
        let w = |name: &str| l.worktrees.iter().find(|w| w.name == name).unwrap();
        assert_eq!(w("login-page").marks(), "3 changed");
        assert_eq!(w("fix/upload-size").marks(), "\u{2191}2");
        assert_eq!(w("old-idea").marks(), "folder gone");
        assert_eq!(w("collab/sam").marks(), "\u{2193}3");
        assert_eq!(w("login-page").words(), "login-page \u{b7} 3 changed files \u{b7} Made in Crundi \u{b7} ~/crundi-project-worktrees/crundi/login-page");
        assert_eq!(w("factory/run_mya2").words(), "factory/run_mya2 \u{b7} 5 changed files \u{b7} 1 commit ahead of dev \u{b7} Factory run Phase 4: worktrees, running \u{b7} ~/crundi-factory-worktrees/crundi/run_mya2");
        assert_eq!(w("old-idea").words(), "old-idea \u{b7} Its folder is gone \u{b7} Made in Crundi \u{b7} ~/crundi-project-worktrees/crundi/old-idea");
        assert_eq!(w("fix/upload-size").merge_back(Some("dev")), Ok(()));
        // login-page counts ahead against its own upstream: 0 there says nothing of dev, the compare tells (F32).
        let lp = w("login-page");
        assert_eq!((lp.ahead, lp.against.as_deref()), (0, Some("origin/login-page")));
        assert_eq!(lp.merge_back(Some("dev")), Ok(()));
        let even = Worktree::read(&json!({ "alias": "a@x", "name": "x", "branch": "x", "ahead": 0, "against": "dev" }));
        assert_eq!(even.merge_back(Some("dev")), Err(MERGE_NOTHING), "nothing ahead of the project's branch");
        assert_eq!(even.merge_back(None), Ok(()), "the project's branch not known: the compare tells");
        assert_eq!(w("old-idea").merge_back(Some("dev")), Err(GONE));
        assert_eq!(w("login-page").merge_note().unwrap(), "login-page has 3 changes that are not committed: the merge brings only its commits. Commit them in the worktree first to bring them too.");
    }

    /// F85: Clean up asks once for a project, as the web's cleanUp: none holding, no question; the listed ones forced.
    #[test]
    fn clean_up_asks_once_for_all_that_hold_commits() {
        let r = |v: Value| Worktree::read(&v);
        let rows = vec![
            r(json!({ "alias": "p@a", "name": "a", "state": "gone", "detached": true, "loose": 2 })),
            r(json!({ "alias": "p@b", "name": "b", "state": "gone", "detached": true, "loose": 1 })),
            r(json!({ "alias": "p@c", "name": "c", "state": "gone", "branch": "c", "loose": 0 })),
            // On a branch, not counted: its commits are on the branch; not asked about (the web's `unknown` is detached only).
            r(json!({ "alias": "p@d", "name": "d", "state": "gone", "branch": "d", "loose": null })),
            r(json!({ "alias": "p@e", "name": "e", "state": "gone", "detached": true, "loose": 4, "locked": true })),
            r(json!({ "alias": "p@f", "name": "f", "branch": "f" })),
        ];
        let c = CleanUp::of(&rows);
        assert_eq!(c.gone.iter().map(|t| t.name.as_str()).collect::<Vec<_>>(), ["a", "b", "c", "d"], "a locked one stays");
        assert_eq!(c.force(), ["p@a", "p@b"]);
        assert_eq!(c.title(), "Clean up 4 worktrees?");
        assert_eq!(c.words(), "Their folders are gone. 2 of them were detached and alone hold 3 commits, which would be lost.");
        assert_eq!(c.holding.iter().map(Worktree::held_words).collect::<Vec<_>>(), ["2 commits", "1 commit"]);
        // One not counted: "or more"; none counted: "may alone hold".
        let x = r(json!({ "alias": "p@x", "name": "x", "state": "gone", "detached": true, "loose": null }));
        let c2 = CleanUp::of(&[rows[0].clone(), x.clone()]);
        assert_eq!(c2.words(), "Their folders are gone. 2 of them were detached and alone hold 2 commits or more, which would be lost.");
        assert_eq!(x.held_words(), "commits git could not count");
        let c3 = CleanUp::of(&[x.clone(), r(json!({ "alias": "p@y", "name": "y", "state": "gone", "detached": true, "loose": null }))]);
        assert_eq!(c3.words(), "Their folders are gone. 2 of them were detached and may alone hold commits git could not count, which would be lost.");
        assert_eq!(CleanUp::of(&[x]).words(), "Their folders are gone. x was detached and may alone hold commits git could not count, which would be lost.");
        assert!(CleanUp::of(&rows[2..4]).holding.is_empty(), "none holding: no question");
    }

    #[test]
    fn the_odd_ones() {
        let l = list("odd");
        assert_eq!(l.branch, None, "the project detached");
        let w = |id: &str| l.worktrees.iter().find(|w| w.id == id).unwrap();
        let d = w("try-3f9a2c");
        assert_eq!((d.detached, d.changes, d.locked, d.marks().as_str()), (true, None, true, "merge"), "locked and merging: the merge is said, as the web");
        assert_eq!(d.words(), "No branch, at 3f9a2c1 \u{b7} A merge is in progress \u{b7} Locked: on a USB disk \u{b7} Made by hand \u{b7} /tmp/try");
        assert_eq!(d.merge_back(Some("dev")), Err(MERGE_DETACHED));
        assert_eq!(w("api").project.as_deref(), Some("api"));
        assert_eq!(w("broken").words(), "broken \u{b7} Git could not read it: fatal: bad object HEAD \u{b7} Made by hand \u{b7} ~/w/broken");
        assert_eq!(w("Ünïcode-1a2b3c").marks(), "12 changed \u{b7} \u{2191}4 \u{2193}1");
        assert_eq!(read(&fx("same")), Some(Answer::Same("w-7".into())));
        assert_eq!(read(&json!({ "ok": false, "error": "x" })), None);
    }

    #[test]
    fn a_row_short_of_room_and_the_menu_line() {
        let l = match read(&fx("list")).unwrap() { Answer::List(l) => l, _ => unreachable!() };
        let w = |n: &str| l.worktrees.iter().find(|w| w.name == n).unwrap().clone();
        // Short of room (F80): ahead/behind goes first, then the name is cut down to 64, only then "3 changed" is "3".
        // Widths here: 1 a letter.
        let len = |m: &str| m.chars().count() as f32;
        let mut t = w("login-page");
        t.ahead = 1;
        let fit = |t: &Worktree, name: f32, room: f32| t.fit_marks(name, room, 64., 8., len);
        assert_eq!(t.marks(), "3 changed \u{b7} \u{2191}1");
        assert_eq!(fit(&t, 100., 200.), "3 changed \u{b7} \u{2191}1", "room for all");
        assert_eq!(fit(&t, 100., 120.), "3 changed", "ahead/behind first; the name whole");
        assert_eq!(fit(&t, 100., 90.), "3 changed", "the name cut, to 73");
        assert_eq!(fit(&t, 100., 72.), "3", "the name would be under 64: the word goes");
        assert_eq!(fit(&t, 40., 56.), "3", "a short name keeps its own width before the word goes");
        assert_eq!(fit(&t, 40., 57.), "3 changed");
        // Ahead/behind alone stays: nothing stands before it (the web's lineParts).
        assert_eq!(fit(&w("fix/upload-size"), 100., 50.), "\u{2191}2");
        assert_eq!(fit(&w("old-idea"), 100., 10.), "folder gone");
        // F80: locked, and an operation in progress after the changes, as the web's ("1 changed · merge").
        let mut m = w("login-page");
        (m.changes, m.doing, m.ahead) = (Some(1), Some("merge".into()), 2);
        assert_eq!(m.marks(), "1 changed \u{b7} \u{2191}2 \u{b7} merge");
        assert_eq!(fit(&m, 100., 120.), "1 changed \u{b7} merge");
        assert_eq!(fit(&m, 100., 80.), "1 \u{b7} merge");
        let mut k = w("login-page");
        (k.changes, k.locked) = (None, true);
        assert_eq!(k.marks(), "locked");
        k.changes = Some(2);
        assert_eq!(k.marks(), "2 changed", "locked is said when nothing else is");
        k.error = Some("bad".into());
        assert_eq!(k.marks(), "unreadable \u{b7} 2 changed");
        // The menu's line does not say the title again.
        let u = w("fix/upload-size");
        assert!(u.words().starts_with("fix/upload-size \u{b7} "));
        assert_eq!(u.line(), u.words()["fix/upload-size \u{b7} ".len()..]);
        // New worktree's folder line, as it is typed; "or the next free name" only for a folder known to be there.
        assert_eq!(folder_line("~/crundi-project-worktrees/harbour", "feat/Login page", &[]), "~/crundi-project-worktrees/harbour/feat-Login-page");
        assert_eq!(folder_line("~/w/harbour/", "login-page", &["login-page".into()]), "~/w/harbour/login-page, or the next free name");
    }

    #[test]
    fn a_remove_of_the_one_open_says_its_project_opened() {
        assert_eq!(removed_words("login-page", false, None), "Removed login-page");
        assert_eq!(removed_words("login-page", false, Some("Harbour")), "Removed login-page: Harbour is open");
        assert_eq!(removed_words("login-page", true, None), "Removed login-page, and its branch", "branchDeleted: said; false or missing: not");
    }

    #[test]
    fn clean_up_says_what_went_and_what_stayed() {
        assert_eq!(prune_words(&json!({ "ok": true })), ("Cleaned up".to_string(), true), "an older server's answer");
        assert_eq!(prune_words(&json!({ "cleared": [], "kept": [] })).0, "Nothing to clean up");
        // As the web's cleanedWords (Director, step 3).
        assert_eq!(prune_words(&json!({ "cleared": ["a", "b"], "closed": 1, "services": ["web"], "kept": [{ "alias": "p@x", "name": "fix-x", "loose": 2 }] })),
            ("Forgot 2 gone worktrees, with 1 closed chat and its service web; kept fix-x, which alone holds commits".to_string(), false));
        assert_eq!(prune_words(&json!({ "cleared": ["a"], "closed": 2, "services": ["web", "api"] })).0, "Forgot 1 gone worktree, with 2 closed chats and 2 services");
        let (w, all) = prune_words(&json!({ "cleared": [], "kept": [{ "alias": "a@x", "name": "old-idea", "loose": 3 }, { "alias": "a@y", "name": "", "loose": null }] }));
        assert_eq!((w.as_str(), all), ("Kept 2 worktrees, which may alone hold commits: Clean up asks about it next time", false));
        let gone = |l: Value| Worktree::read(&json!({ "alias": "a", "state": "gone", "detached": true, "loose": l }));
        assert_eq!((gone(json!(2)).loose, gone(Value::Null).loose), (Some(2), None));
        assert_eq!(Worktree::read(&json!({ "alias": "a" })).loose, Some(0), "not said: none");
    }

    #[test]
    fn a_chat_opens_where_it_shows() {
        let wt = json!({ "id": "c1", "project": "trees", "worktree": { "alias": "trees@login-page-1", "branch": "login-page" } });
        assert_eq!(chat_home(&wt, "quiet", "quiet").as_deref(), Some("trees"), "another open: its project");
        assert_eq!(chat_home(&wt, "trees", "trees"), None, "its project open: shown there");
        assert_eq!(chat_home(&wt, "trees@login-page-1", "trees"), None, "its worktree open: stays");
        assert_eq!(chat_home(&wt, "trees@other-2", "trees").as_deref(), Some("trees"), "another worktree open: its project");
        assert_eq!(chat_home(&json!({ "id": "c2", "project": "trees@login-page-1" }), "quiet", "quiet").as_deref(), Some("trees"), "an older server's alias");
        assert_eq!(chat_home(&json!({ "id": "c3", "project": "quiet" }), "quiet", "quiet"), None);
        // A worktree's terminal shows in it alone; its chat in its project's too (the parked and the preset's order).
        let term = json!({ "id": "t1", "kind": "terminal", "project": "trees", "worktree": { "alias": "trees@login-page-1" } });
        assert!(!listed_in(&term, "trees", "trees", false) && listed_in(&term, "trees@login-page-1", "trees", false));
        assert!(listed_in(&wt, "trees", "trees", true));
    }

    #[test]
    fn a_worktrees_chat_is_kept_with_its_project() {
        use serde_json::json;
        let wt = json!({ "id": "c1", "project": "trees", "worktree": { "alias": "trees@login-page-1", "branch": "login-page" } });
        let kept = vec!["trees".to_string(), "quiet".to_string()];
        assert_eq!(kept_in(&wt, "trees", "trees", &kept), Some("trees"), "its project open: shown there");
        assert_eq!(kept_in(&wt, "quiet", "quiet", &kept), Some("trees"), "another open, its project kept: kept with it, not let go");
        assert_eq!(kept_in(&wt, "trees@login-page-1", "trees", &kept), Some("trees@login-page-1"), "its worktree open");
        assert_eq!(kept_in(&wt, "quiet", "quiet", &["quiet".to_string()]), None, "neither kept: let go");
        let old = json!({ "id": "c2", "project": "trees@login-page-1" });
        assert_eq!(kept_in(&old, "quiet", "quiet", &kept), None, "an older server's: its alias alone, not kept");
        let own = json!({ "id": "c3", "project": "trees" });
        assert_eq!(kept_in(&own, "quiet", "quiet", &kept), Some("trees"));
    }

    #[test]
    fn an_open_worktree_removed_elsewhere() {
        let l = list("list");
        let there = l.worktrees[0].alias.clone();
        assert!(!open_gone(&l, &there), "still listed");
        assert!(open_gone(&l, "crundi@removed-000000"), "not in its list any more");
        let gone = l.worktrees.iter().find(|w| w.gone).expect("the fixture has a gone one");
        assert!(open_gone(&l, &gone.alias), "its folder gone: as good as removed");
    }

    #[test]
    fn usable_while_listed_with_its_folder() {
        let l = list("list");
        let there = l.worktrees.iter().find(|w| !w.gone).unwrap().alias.clone();
        let gone = l.worktrees.iter().find(|w| w.gone).unwrap().alias.clone();
        assert!(usable(Some(&l), &there));
        assert!(!usable(Some(&l), &gone), "its folder gone");
        assert!(!usable(Some(&l), "crundi@removed-000000"), "not listed");
        assert!(usable(None, "crundi@anything"), "nothing known before the list is read");
        assert_eq!(sentence("fix the login page runs in it. Close it first"), "Fix the login page runs in it. Close it first.");
        assert_eq!(sentence(" Done. "), "Done.");
        assert_eq!(sentence("(not there)"), "(not there)");
        assert_eq!(sentence(""), "");
    }

    #[test]
    fn what_remove_would_do() {
        let p = Plan::read(&fx("remove-dirty"));
        assert!(p.can && p.loses());
        assert_eq!((p.changes.len(), p.ignored.clone(), p.closed, p.services.clone()), (5, vec![".env (ignored)".to_string()], 2, vec!["login-dev".to_string()]));
        assert_eq!(p.changes.iter().map(Change::words).collect::<Vec<_>>(), ["A rebase in progress", "src/login.js", "notes.txt", "assets/ (42 files)", "vendor/lib/ (a repository of its own)"]);
        // A status the letter does not say keeps its word.
        assert_eq!(Change { file: "x".into(), status: "conflicted".into(), ..Default::default() }.words(), "x (conflicted)");
        assert_eq!(p.builds.iter().map(|(n, b)| format!("{n} {}", size_words(*b))).collect::<Vec<_>>(), ["node_modules/ 120 MB"]);
        assert_eq!(p.branch_tick().unwrap(), ("Also delete the branch login-page: 3 commits not merged into dev".into(), false));
        assert_eq!(p.body("crundi@login-page", false), json!({ "act": "remove", "alias": "crundi@login-page", "force": true, "token": "t-1" }));
        assert_eq!(p.body("crundi@login-page", true)["deleteBranch"], json!("unmerged"));
        let c = Plan::read(&fx("remove-clean"));
        assert!(!c.loses(), "build output alone needs no force");
        assert_eq!(c.builds.len(), 1);
        assert_eq!(c.branch_tick().unwrap(), ("Also delete the branch fix/upload-size (merged into dev)".into(), true));
        assert_eq!(c.body("crundi@upload", true), json!({ "act": "remove", "alias": "crundi@upload", "token": "t-2", "deleteBranch": true }), "nothing to lose: no force, its token all the same");
        // F70: only an unmerged branch at stake: the token goes, so a commit made since the dialog opened is refused (409 stale).
        let u = Plan { can: true, branch: Some("spike".into()), merged: false, unmerged: Some(1), token: "t-3".into(), ..Default::default() };
        assert_eq!(u.body("crundi@spike", true), json!({ "act": "remove", "alias": "crundi@spike", "token": "t-3", "deleteBranch": "unmerged" }));
        let r = Plan::read(&fx("remove-refused"));
        assert_eq!((r.can, r.code.as_deref(), r.reason.as_deref()), (false, Some("busy"), Some("Fix the login page runs in it. Close it first")));
        assert_eq!(r.busy, ["Chat Fix the login page"]);
        let d = Plan::read(&fx("remove-detached"));
        assert!(d.loses() && d.branch_tick().is_none());
        assert_eq!(d.loose, [("3f9a2c1".to_string(), "Try a faster parser".to_string())]);
        // The server's later fields (next-4.md, Step 2): a submodule, an ignored folder counted, a program running.
        let more = Plan::read(&json!({ "can": true, "token": "t", "changes": [{ "file": "lib/x.c", "status": "modified", "sub": "vendor/lib" }, { "file": "out/", "status": "untracked", "files": 3, "sub": "vendor/lib" }],
            "ignored": [".env", "dist/", "cache/"], "ignoredFolders": [{ "file": "dist/", "files": 42, "bytes": 6144 }, { "file": "cache/", "files": 5000, "bytes": 3 * 1024 * 1024, "capped": true }],
            "loose": [{ "short": "abc1234", "subject": "Fix it", "sub": "vendor/lib" }] }));
        assert_eq!(more.changes.iter().map(Change::words).collect::<Vec<_>>(), ["lib/x.c (in vendor/lib)", "out/ (3 files, in vendor/lib)"]);
        assert_eq!(more.ignored, [".env (ignored)", "dist/ (ignored, 42 files, 6 KB)", "cache/ (ignored, more than 5000 files, 3 MB)"]);
        assert_eq!(more.loose, [("abc1234".to_string(), "Fix it (in vendor/lib)".to_string())]);
        let unknown = Plan::read(&json!({ "can": true, "branch": "spike", "merged": false, "into": "dev", "unmerged": null }));
        assert_eq!(unknown.branch_tick().unwrap().0, "Also delete the branch spike: commits not merged into dev", "unknown: no number");
        let busy = Plan::read(&json!({ "can": false, "busy": [{ "kind": "process", "id": "4242", "title": "bash (pid 4242)" }, { "kind": "chat", "id": "c", "title": "Fix it" }] }));
        assert_eq!(busy.busy, ["Program bash (pid 4242)", "Chat Fix it"]);
        // The kind word once (Director, step 3): "Chat (new)", "Terminal Shell".
        assert_eq!((busy_name("chat", "Chat (new)"), busy_name("terminal", "Shell"), busy_name("terminal", "terminal 2")), ("Chat (new)".into(), "Terminal Shell".into(), "terminal 2".into()));
        // What is lost, as the web's loseWords with the Director's "so is 1".
        assert_eq!(lose_words(2, 0).as_deref(), Some("Its changes are lost: they are in no commit."));
        assert_eq!(lose_words(1, 1).as_deref(), Some("Its changes are lost, they are in no commit, and so is 1 commit no branch holds."));
        assert_eq!(lose_words(1, 2).as_deref(), Some("Its changes are lost, they are in no commit, and so are 2 commits no branch holds."));
        assert_eq!(lose_words(0, 1).as_deref(), Some("A commit no branch holds is lost with it."));
        assert_eq!(lose_words(0, 3).as_deref(), Some("3 commits no branch holds are lost with it."));
        assert_eq!(lose_words(0, 0), None);
        let s = stale_plan(&fx("stale")).unwrap();
        assert_eq!((s.token.as_str(), s.changes.len()), ("t-5", 2), "a stale answer carries the new list");
        assert_eq!(create("crundi", "login-page", Some(" ")), json!({ "act": "create", "project": "crundi", "branch": "login-page" }));
        assert_eq!(create("crundi", "x", Some("dev"))["from"], json!("dev"));
        assert_eq!(prune("crundi", &[]), json!({ "act": "prune", "project": "crundi" }));
        assert_eq!(prune("crundi", &["crundi@old".into()])["force"], json!(["crundi@old"]), "the ones agreed to, never true");
        assert_eq!(remove_path("crundi@login-page"), "/api/worktrees/remove?alias=crundi%40login-page");
    }

    #[test]
    fn the_folder_a_new_one_gets() {
        assert_eq!(folder_name("login-page"), "login-page");
        assert_eq!(folder_name("a/b"), "a-b");
        assert_eq!(folder_name("feat//x  y"), "feat-x-y");
        assert_eq!(folder_name("..-weird-.."), "weird");
        assert_eq!(folder_name("fix/ünï code"), "fix-n-code");
        assert_eq!(folder_name("CON"), "CON-1");
        assert_eq!(folder_name("lpt1.txt"), "lpt1.txt-1");
        assert_eq!(folder_name("///"), "worktree");
        assert_eq!(folder_name(&"x".repeat(80)).len(), 60);
        let root = "~/crundi-project-worktrees/crundi";
        assert_eq!(folder_for(root, "a/b", &["A-B".into()]), "~/crundi-project-worktrees/crundi/a-b-2", "letter case aside");
        assert_eq!(folder_for(root, "a-b", &["a-b".into(), "a-b-2".into()]), "~/crundi-project-worktrees/crundi/a-b-3");
        assert_eq!(taken(&list("list")), ["old-idea", "login-page"]);
    }

    fn paths(a: Vec<Ask>) -> Vec<String> { a.into_iter().map(|x| x.path).collect() }

    #[test]
    fn asked_only_while_shown_four_at_once_and_once_more_after_a_change() {
        let mut a = Asker::default();
        assert!(a.event("crundi", "w-1", None).is_empty(), "not shown: nothing asked");
        assert_eq!(paths(a.show("crundi", true)), ["/api/worktrees?project=crundi"]);
        assert!(a.show("crundi", true).is_empty(), "shown in a second place: no second read");
        assert!(a.event("crundi", "w-8", None).is_empty(), "out: joins it");
        let (changed, next) = a.took("crundi", Ok(fx("list")));
        assert!(changed);
        assert_eq!(paths(next), ["/api/worktrees?project=crundi&since=w-7"], "the change while it was out: once more");
        let (changed, next) = a.took("crundi", Ok(fx("same")));
        assert!(!changed && next.is_empty());
        assert!(a.event("crundi", "w-7", None).is_empty(), "the rev held");
        // Six projects opened at once: four go, the rest wait for one to end.
        let mut b = Asker::default();
        let mut sent = vec![];
        for p in ["a", "b", "c", "d", "e", "f"] { sent.extend(b.show(p, true)); }
        assert_eq!(sent.len(), 4);
        let (_, next) = b.took("a", Err("offline".into()));
        assert_eq!(paths(next), ["/api/worktrees?project=e"]);
        assert_eq!(b.errors.get("a").map(String::as_str), Some("offline"));
        // One that leaves the screen before its turn is not asked.
        b.show("f", false);
        let (_, next) = b.took("b", Ok(fx("list")));
        assert!(next.is_empty());
        // The window back: every project shown, quietly.
        b.show("c", false); b.show("d", false); b.show("e", false);
        b.took("c", Ok(fx("same"))); b.took("d", Ok(fx("same"))); b.took("e", Ok(fx("same")));
        assert_eq!(paths(b.back()), ["/api/worktrees?project=a", "/api/worktrees?project=b&since=w-7"]);
    }

    /// Step 3: an event that names a worktree, or its menu opening, reads that one; two named, or the project itself,
    /// every row; one asked during a read is read after it, never dropped (F48), even with the rev the read brought.
    #[test]
    fn one_worktree_read_again_and_nothing_dropped() {
        let mut a = Asker::default();
        a.show("crundi", true);
        a.took("crundi", Ok(fx("list")));
        assert_eq!(paths(a.event("crundi", "w-8", Some("crundi@login-page"))), ["/api/worktrees?project=crundi&since=w-7&worktree=crundi%40login-page"]);
        // Two more during that read: every row after it.
        assert!(a.event("crundi", "w-9", Some("crundi@a")).is_empty());
        assert!(a.event("crundi", "w-9", Some("crundi@b")).is_empty());
        let (_, next) = a.took("crundi", Ok(fx("same")));
        assert_eq!(paths(next), ["/api/worktrees?project=crundi&since=w-7"]);
        // One during a read whose answer has its rev: still read after it.
        assert!(a.event("crundi", "w-7", Some("crundi@c")).is_empty(), "out: after it");
        let (_, next) = a.took("crundi", Ok(fx("same")));
        assert_eq!(paths(next), ["/api/worktrees?project=crundi&since=w-7&worktree=crundi%40c"]);
        a.took("crundi", Ok(fx("same")));
        // A menu opens: that one; with nothing read yet, nothing (its rows read first).
        assert_eq!(paths(a.one("crundi", "crundi@d")), ["/api/worktrees?project=crundi&since=w-7&worktree=crundi%40d"]);
        a.took("crundi", Ok(fx("same")));
        assert!(a.one("other", "other@x").is_empty());
        // F101: the picks, the web's rule.
        let refs = json!({ "ok": true, "branches": [{ "name": "dev", "current": true }, { "name": "login-page", "worktree": { "path": "/w/login" } }, { "name": "gone-folder", "worktree": null }, { "name": "spike" }] });
        assert_eq!(free_branches(&refs), ["gone-folder", "spike"]);
        assert!(free_branches(&json!({ "ok": false })).is_empty());
        let many = json!({ "ok": true, "branches": (0..20).map(|i| json!({ "name": format!("b{i}") })).collect::<Vec<_>>() });
        assert_eq!(free_branches(&many).len(), 12);
        assert_eq!(refs_path("a@b c"), "/api/git/refs?project=a%40b%20c");
        // F97: one removed here or found gone is never named again, not by its removal's event, nor by one waiting.
        a.gone("crundi@d");
        assert_eq!(paths(a.event("crundi", "w-10", Some("crundi@d"))), ["/api/worktrees?project=crundi&since=w-7"]);
        assert!(a.event("crundi", "w-11", Some("crundi@e")).is_empty(), "out: after it");
        a.gone("crundi@e");
        assert_eq!(paths(a.took("crundi", Ok(fx("same"))).1), ["/api/worktrees?project=crundi&since=w-7"]);
        a.took("crundi", Ok(fx("same")));
        // The project itself changed (no name): every row.
        assert_eq!(paths(a.event("crundi", "w-10", None)), ["/api/worktrees?project=crundi&since=w-7"]);
    }
}
