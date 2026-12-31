//! The changes (G1, G3; the web's `fileItems` and `RepoBlock`): what is in
//! conflict, what is staged, what is changed, and the commit box under them.
//! On a wide screen of several repositories each has a block of its own, with
//! its head, its files and its box; else the one that is chosen fills the list.
//!
//! - One flat list of rows, of which only those on the screen are drawn: a
//!   repository may have 5,000. New rows are put in where they differ, so the
//!   list stays where it was scrolled to.
//! - What is chosen follows its file: to Staged when it is staged, to its
//!   conflict when there is one, away when it is gone.
//! - Several files of one part can be chosen, with Ctrl or Shift: their Stage,
//!   Unstage and Discard are one.

use super::{
    acts::{plural, Do, File, Has, Now},
    asks::{self, At},
    commit::CommitBox,
    commit_view::{letter, parts, plus},
    graph::empty,
    keep, menus, sizes as S, spot,
    store::{Fail, GitStore, Kind, News, Repo},
    Spot,
};
use crundi_core::git_graph::Worktree;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::Cell, collections::{HashMap, HashSet}, rc::Rc};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Part { Conflicts, Staged, Changes }
impl Part {
    fn key(self) -> &'static str { match self { Part::Conflicts => "@c:", Part::Staged => "@s:", Part::Changes => "@u:" } }
    fn name(self) -> &'static str { match self { Part::Conflicts => "Conflicts", Part::Staged => "Staged", Part::Changes => "Changes" } }
}

/// A file as its row shows it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Entry { pub file: File, pub conflict: bool, /** Its conflict is resolved. */ pub done: bool, pub letter: String, /** "was old, dir, both changed it". */ pub place: String, pub add: u32, pub del: u32, pub submodule: bool }

#[derive(Clone, Debug, PartialEq)]
pub enum Row {
    Repo { r: Box<Repo>, open: bool },
    Part { repo: String, part: Part, n: usize, open: bool },
    File { repo: String, part: Part, f: Rc<Entry> },
    /// Its last read failed; the rows under it may be old.
    Stale { repo: String, error: String },
    NotLoaded { repo: String, error: Fail },
    Reading,
    More(usize),
    /// Nothing changed: in a block one line, else the whole list's.
    None,
    Clean { unborn: bool, short: String },
    Worktree { of: String, branch: String, place: String, dir: String },
    Box(String),
    End,
}

/// A worktree's folder: beside this one "../name", in the home "~/…", else the whole path.
pub fn short_dir(w: &Worktree, mine: &str) -> String {
    if let Some(s) = w.short.as_ref().filter(|s| !s.is_empty()) { return s.clone(); }
    let d = &w.dir;
    if let Some(i) = mine.rfind('/').filter(|i| *i > 0) && let Some(rest) = d.strip_prefix(&mine[..=i]) && !rest.contains('/') { return format!("../{rest}"); }
    for home in ["/home/", "/Users/"] {
        if let Some(rest) = d.strip_prefix(home) { return match rest.split_once('/') { Some((_, r)) => format!("~/{r}"), None => "~".into() }; }
    }
    d.clone()
}

fn entry(f: &Value, conflict: Option<String>) -> Rc<Entry> {
    let t = |k: &str| f[k].as_str().unwrap_or("").to_string();
    let (name, from) = (t("file"), t("from"));
    let mut status = t("status");
    if conflict.is_some() { status = "conflicted".into() }
    if status.is_empty() { status = match t("xy").trim() { x if x.contains('?') => "untracked", x if x.contains('A') => "added", x if x.contains('D') => "deleted", x if x.contains('R') => "renamed", _ => "modified" }.into(); }
    let submodule = f["submodule"].as_bool().unwrap_or(f["submodule"].is_object());
    let dir = parts(&name).1;
    let mut place: Vec<String> = vec![];
    if !from.is_empty() { place.push(format!("was {}", parts(&from).0)); }
    if !dir.is_empty() { place.push(dir.into()); }
    let hot = conflict.is_some();
    if let Some(c) = conflict { place.push(c); }
    let l = if submodule && !hot { "S" } else { letter(&status).0 };
    Rc::new(Entry { letter: l.into(), place: place.join(", "), add: f["add"].as_u64().unwrap_or(0) as u32, del: f["del"].as_u64().unwrap_or(0) as u32, submodule, conflict: hot, done: false,
        file: File { file: name, from, status, staged: f["staged"] == true && !hot } })
}

/// The rows of one repository. `open`: which of its parts are; `block`: one of several, under its head.
pub fn rows(s: &GitStore, repo: &str, open: impl Fn(Part) -> bool, block: bool) -> Vec<Row> {
    let Some(r) = s.repo(repo) else { return vec![] };
    let me = repo.to_string();
    let mut out = vec![];
    let Some(info) = s.info(repo) else {
        return vec![if !r.error.is_empty() { Row::NotLoaded { repo: me, error: Fail::new("git", &r.error) } } else if let Some(e) = s.info_error(repo) { Row::NotLoaded { repo: me, error: e.clone() } } else { Row::Reading }];
    };
    let error = s.info_error(repo);
    if let Some(e) = error { out.push(Row::Stale { repo: me.clone(), error: if e.error.is_empty() { "Git could not do it".into() } else { e.error.clone() } }); }
    let empty = vec![];
    let files = info["files"].as_array().unwrap_or(&empty);
    let name = |f: &Value| f["file"].as_str().unwrap_or("").to_string();
    // The conflicts as their own answer has them, when it is there (it is the newer): a file that is resolved goes from
    // the one kind to the other in one step.
    let cf = s.conflicts(repo);
    let words = |k: &str| cf.map_or_else(|| super::store::Conflicts::default().words(k), |c| c.words(k));
    let mut seen = HashSet::new();
    let mut hot = vec![];
    match cf {
        Some(c) => for x in &c.files {
            if !seen.insert(x.file.clone()) { continue; }
            let mut f = files.iter().find(|y| name(y) == x.file).cloned().unwrap_or_else(|| json!({ "file": x.file }));
            let kind = if x.kind.is_empty() { f["conflict"].as_str().unwrap_or("").to_string() } else { x.kind.clone() };
            f["staged"] = json!(false);
            hot.push(entry(&f, Some(words(&kind))));
        },
        None => for f in files.iter().filter(|f| f["status"] == "conflicted") { if seen.insert(name(f)) { hot.push(entry(f, Some(words(f["conflict"].as_str().unwrap_or(""))))); } },
    }
    let n = hot.len();
    for file in cf.iter().flat_map(|c| &c.resolved).filter(|f| !seen.contains(*f)) {
        let dir = parts(file).1;
        hot.push(Rc::new(Entry { file: File { file: file.clone(), status: "modified".into(), ..Default::default() }, conflict: true, done: true, place: if dir.is_empty() { "resolved".into() } else { format!("{dir}, resolved") }, ..Default::default() }));
    }
    let nothing = files.is_empty() && hot.is_empty();
    let mut part = |p: Part, n: usize, list: Vec<Rc<Entry>>| {
        if list.is_empty() { return; }
        let on = open(p);
        out.push(Row::Part { repo: me.clone(), part: p, n, open: on });
        if on { out.extend(list.into_iter().map(|f| Row::File { repo: me.clone(), part: p, f })); }
    };
    part(Part::Conflicts, n, hot);
    for (p, on) in [(Part::Staged, true), (Part::Changes, false)] {
        let l: Vec<_> = files.iter().filter(|f| (f["staged"] == true) == on && !seen.contains(f["file"].as_str().unwrap_or("")) && f["status"] != "conflicted").map(|f| entry(f, None)).collect();
        part(p, l.len(), l);
    }
    if let Some(n) = info["more"].as_u64().filter(|n| *n > 0) { out.push(Row::More(n as usize)); }
    if nothing {
        // (While a newer state is being read, a merge that just stopped say, never "No changes".)
        if error.is_none() && s.behind(repo) && (r.counts.files > 0 || r.doing.is_some()) { out.push(Row::Reading) }
        else if block { out.push(Row::None) }
        else { out.push(Row::Clean { unborn: r.head.unborn, short: r.head.short.clone() }) }
    }
    out.extend(r.worktrees.iter().map(|(b, t)| Row::Worktree { of: r.name.clone(), branch: if b.is_empty() { t.name.clone() } else { b.clone() }, place: short_dir(t, &r.dir), dir: t.dir.clone() }));
    out
}

/// What is chosen, beside the list.
#[derive(Clone, Debug, PartialEq)]
pub struct Sel { pub repo: String, pub file: File, pub conflict: bool }

/// Where a choice is after the changes were read again: its file in the other list, its conflict, or nowhere.
pub fn follow(sel: &Sel, s: &GitStore) -> Option<Sel> {
    let Some(info) = s.info(&sel.repo) else { return Some(sel.clone()) };
    let empty = vec![];
    let files = info["files"].as_array().unwrap_or(&empty);
    let cf = s.conflicts(&sel.repo);
    let mine = |f: &&Value| f["file"] == *sel.file.file;
    let hot = cf.is_some_and(|c| c.files.iter().any(|x| x.file == sel.file.file)) || files.iter().filter(mine).any(|f| f["status"] == "conflicted");
    if sel.conflict {
        let kept = s.repo(&sel.repo).is_some_and(|r| r.doing.is_some()) && cf.is_some_and(|c| c.resolved.contains(&sel.file.file));
        return (hot || kept).then(|| sel.clone());
    }
    if hot { return Some(Sel { conflict: true, file: File { status: "conflicted".into(), staged: false, ..sel.file.clone() }, repo: sel.repo.clone() }); }
    let f = files.iter().filter(mine).find(|f| (f["staged"] == true) == sel.file.staged).or_else(|| files.iter().find(mine))?;
    Some(Sel { file: entry(f, None).file.clone(), ..sel.clone() })
}
/// What a wide screen shows before anything was chosen: a conflict, else what is staged, else the first change.
pub fn first(s: &GitStore, repo: &str) -> Option<Sel> {
    let files = s.info(repo)?["files"].as_array()?.clone();
    let conflict = s.conflicts(repo).and_then(|c| c.files.first()).map(|c| c.file.clone()).or_else(|| files.iter().find(|f| f["status"] == "conflicted").and_then(|f| f["file"].as_str()).map(str::to_string));
    if let Some(file) = conflict { return Some(Sel { repo: repo.into(), conflict: true, file: File { file, status: "conflicted".into(), ..Default::default() } }); }
    let f = files.iter().find(|f| f["staged"] == true).or(files.first())?;
    Some(Sel { repo: repo.into(), conflict: false, file: entry(f, None).file.clone() })
}

/// Stage or unstage whole files. One that is in conflict takes git's markers with it: never without asking.
pub fn write_files(at: &At, on: bool, files: Vec<String>, then: Option<asks::Then>, cx: &mut App) {
    if files.is_empty() { return; }
    let s = at.store.read(cx);
    let hot: Vec<String> = if !on { vec![] } else { files.iter().filter(|f| s.conflicts(&at.repo).is_some_and(|c| c.files.iter().any(|x| x.file == **f)) || s.info(&at.repo).and_then(|v| v["files"].as_array()).into_iter().flatten().any(|x| x["file"] == ***f && x["status"] == "conflicted")).cloned().collect() };
    if hot.is_empty() { return write_now(at, on, files, then, cx); }
    let what = match &hot[..] { [one] => parts(one).0.to_string(), l => plural(l.len(), "file") };
    let q = asks::asked(&json!({ "act": "stage", "title": format!("Stage {what} with its conflict markers?"), "body": "It is still in conflict. Staged as it is, the lines <<<<<<<, ======= and >>>>>>> go into the commit.", "confirm": "Stage it anyway" }));
    let at = at.clone();
    asks::open(q, Rc::new(move |_, _, h, cx| { h.close(cx); write_now(&at, on, files.clone(), then.clone(), cx) }), None, cx);
}
fn write_now(at: &At, on: bool, files: Vec<String>, then: Option<asks::Then>, cx: &mut App) {
    let act = if on { "stage" } else { "unstage" };
    let Some(held) = asks::Held::take(format!("{}:{}", asks::key(act, at, cx), files.join("\n"))) else { return };
    let (me, f2, t2) = (at.clone(), files.clone(), then.clone());
    let redo: asks::Redo = Rc::new(move |_, cx| write_now(&me, on, f2.clone(), t2.clone(), cx));
    let me = at.clone();
    GitStore::stage(&at.store, &at.repo, &files, on, cx, move |r, cx| {
        drop(held);
        let r = r.map_err(|f| if f.error.is_empty() || f.error == "Git could not do it" { Fail { error: format!("Git could not {act} it"), ..f } } else { f });
        asks::settle(&me, act, r, Some(redo), then, cx)
    });
}

/// What the list says to the screen around it.
#[derive(Clone, Debug, PartialEq)]
pub enum Say {
    /// Something was chosen by hand: a narrow screen opens it.
    Chose,
    /// The choice moved by itself, or went.
    Moved,
    /// Another repository is chosen.
    Repo,
    Graph,
}

pub struct Changes {
    store: Entity<GitStore>,
    at: Rc<dyn Fn(&str) -> At>,
    repo: String,
    sel: Option<Sel>,
    wide: bool,
    has: Has,
    rows: Vec<Row>,
    list: ListState,
    boxes: HashMap<String, Entity<CommitBox>>,
    /// Shown open once: a press in another repository never folds it under the pointer.
    seen: HashSet<String>,
    cursor: Option<String>,
    hover: Option<String>,
    /// Several of one part.
    picks: Option<(String, Part, Vec<String>)>,
    anchor: Option<String>,
    pub focus: FocusHandle,
    width: Pixels,
    _subs: Vec<Subscription>,
}
impl EventEmitter<Say> for Changes {}

/// What a row is known by, from one reading to the next.
fn key(r: &Row) -> String {
    match r {
        Row::Repo { r, .. } => format!("r:{}", r.repo),
        Row::Part { repo, part, .. } => format!("h{}{repo}", part.key()),
        Row::File { repo, part, f } => format!("f{}{repo}:{}", part.key(), f.file.file),
        _ => String::new(),
    }
}

impl Changes {
    pub fn new(store: Entity<GitStore>, repo: &str, at: Rc<dyn Fn(&str) -> At>, has: Has, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let subs = vec![cx.subscribe_in(&store, window, |c: &mut Changes, _, n: &News, window, cx| if matches!(n.kind, Kind::Repos | Kind::Changes) { c.look(window, cx) })];
        let mut c = Changes { store, at, repo: repo.into(), sel: None, wide: false, has, rows: vec![], list: ListState::new(0, ListAlignment::Top, px(200.)), boxes: HashMap::new(), seen: HashSet::new(), cursor: None, hover: None, picks: None, anchor: None,
            focus: cx.focus_handle().tab_index(0).tab_stop(true), width: S::LIST, _subs: subs };
        c.look(window, cx);
        c
    }
    pub fn repo(&self) -> &str { &self.repo }
    pub fn sel(&self) -> Option<&Sel> { self.sel.as_ref() }
    pub fn commit_box(&self, repo: &str) -> Option<&Entity<CommitBox>> { self.boxes.get(repo) }
    /// More than one repository, each in a block of its own.
    fn blocks(&self, cx: &App) -> bool { self.wide && self.store.read(cx).list.as_ref().is_some_and(|l| l.repos.len() > 1) }
    pub fn set_wide(&mut self, on: bool, window: &mut Window, cx: &mut Context<Self>) { if self.wide != on { self.wide = on; self.look(window, cx); cx.notify(); } }
    pub fn set_repo(&mut self, repo: &str, window: &mut Window, cx: &mut Context<Self>) {
        if self.repo == repo { return; }
        self.repo = repo.into();
        self.sel = None;
        self.picks = None;
        cx.emit(Say::Repo);
        self.look(window, cx);
        cx.notify();
    }
    /// Show this file's changes, or its conflict.
    pub fn choose(&mut self, repo: &str, file: File, conflict: bool, window: &mut Window, cx: &mut Context<Self>) {
        let part = if conflict { Part::Conflicts } else if file.staged { Part::Staged } else { Part::Changes };
        self.cursor = Some(format!("f{}{repo}:{}", part.key(), file.file));
        self.anchor = self.cursor.clone();
        self.picks = None;
        if self.repo != repo { self.repo = repo.into(); cx.emit(Say::Repo); }
        self.sel = Some(Sel { repo: repo.into(), file, conflict });
        cx.emit(Say::Chose);
        self.look(window, cx);
        cx.notify();
    }
    /// Nothing is chosen any more (a narrow screen went back to its list).
    pub fn leave(&mut self, cx: &mut Context<Self>) { if self.sel.take().is_some() { cx.notify(); } }

    /// The rows as the store has them now.
    fn look(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let blocks = self.blocks(cx);
        let project = self.store.read(cx).project.clone();
        let repos: Vec<Repo> = self.store.read(cx).list.as_ref().map(|l| l.repos.clone()).unwrap_or_default();
        if !repos.is_empty() && !repos.iter().any(|r| r.repo == self.repo) { self.repo = repos[0].repo.clone(); self.sel = None; self.picks = None; cx.emit(Say::Repo); }
        let shown: Vec<Repo> = if blocks { repos } else { repos.into_iter().filter(|r| r.repo == self.repo).collect() };
        let (mut out, mut want) = (vec![], vec![]);
        for r in shown {
            let name = r.repo.clone();
            let open = !blocks || r.error.is_empty() && keep::fold(&project, &format!("r:{name}"), cx).unwrap_or_else(|| self.seen.contains(&name) || r.counts.files > 0 || name == self.repo);
            if open && blocks { self.seen.insert(name.clone()); }
            if blocks { out.push(Row::Repo { r: Box::new(r), open }); }
            if !open { continue; }
            want.push(name.clone());
            let folds = [Part::Conflicts, Part::Staged, Part::Changes].map(|p| keep::fold(&project, &format!("{}{name}", p.key()), cx).unwrap_or(true));
            out.extend(rows(self.store.read(cx), &name, |p| folds[p as usize], blocks));
            if !self.boxes.contains_key(&name) {
                let at = (self.at)(&name);
                let b = cx.new(|cx| CommitBox::new(at, blocks, window, cx));
                self.boxes.insert(name.clone(), b);
            }
            self.boxes[&name].update(cx, |b, cx| if b.in_block != blocks { b.in_block = blocks; cx.notify() });
            if blocks { out.push(Row::Box(name)); }
        }
        if !blocks { out.push(Row::End); }
        self.put(out, cx);
        let store = self.store.clone();
        cx.defer(move |cx| GitStore::run(&store, cx, |s| for r in &want { s.want(r, true) }));
        // The choice follows its file.
        let s = self.store.read(cx);
        let now = match &self.sel { Some(x) => follow(x, s), None if self.wide => first(s, &self.repo), None => None };
        if now != self.sel {
            // (A file that is resolved, or that went, is followed by the next one a wide screen would show.)
            let now = if now.is_none() && self.wide { first(s, &self.repo) } else { now };
            self.sel = now;
            cx.emit(Say::Moved);
            cx.notify();
        }
        if let Some((repo, part, files)) = &mut self.picks {
            let have: HashSet<&str> = self.rows.iter().filter_map(|r| match r { Row::File { repo: r, part: p, f } if r == repo && p == part => Some(&*f.file.file), _ => None }).collect();
            let n = files.len();
            files.retain(|f| have.contains(&**f));
            if files.len() != n { cx.notify(); }
            if files.is_empty() { self.picks = None; }
        }
    }
    /// Rows that differ are put in their place; the list keeps where it is.
    fn put(&mut self, rows: Vec<Row>, cx: &mut Context<Self>) {
        if self.rows == rows { return; }
        let (old, n) = (self.rows.len(), rows.len());
        let head = self.rows.iter().zip(&rows).take_while(|(a, b)| a == b).count();
        let tail = self.rows[head..].iter().rev().zip(rows[head..].iter().rev()).take_while(|(a, b)| a == b).count();
        self.list.splice(head..old - tail, n - tail - head);
        self.rows = rows;
        cx.notify();
    }

    // ── What is done ──
    fn act(&mut self, repo: &str, d: Do, place: Bounds<Pixels>, window: &mut Window, cx: &mut Context<Self>) {
        let mut at = (self.at)(repo);
        at.place = place;
        window.defer(cx, move |window, cx| asks::go(d, &at, window, cx));
    }
    fn write(&mut self, repo: &str, on: bool, files: Vec<String>, more: usize, cx: &mut Context<Self>) {
        let at = (self.at)(repo);
        let said = format!("Staged the {} listed; {more} more are not shown, so not staged", plural(files.len(), "file"));
        let then: Option<asks::Then> = (more > 0 && on).then(|| Rc::new(move |r: &Result<Value, Fail>, cx: &mut App| if r.is_ok() { crate::toast(cx, said.clone(), w::Toast::Success) }) as _);
        self.picks = None;
        cx.defer(move |cx| write_files(&at, on, files, then, cx));
        cx.notify();
    }
    fn files_of(&self, repo: &str, staged: bool, cx: &App) -> (Vec<String>, usize) {
        let s = self.store.read(cx);
        let Some(v) = s.info(repo) else { return (vec![], 0) };
        let hot = s.conflicts(repo);
        (v["files"].as_array().into_iter().flatten().filter(|f| (f["staged"] == true) == staged && f["status"] != "conflicted").filter_map(|f| f["file"].as_str()).filter(|f| !hot.is_some_and(|c| c.files.iter().any(|x| x.file == *f))).map(str::to_string).collect(), v["more"].as_u64().unwrap_or(0) as usize)
    }
    pub fn stage_all(&mut self, repo: &str, on: bool, cx: &mut Context<Self>) { let (f, more) = self.files_of(repo, !on, cx); self.write(repo, on, f, more, cx) }
    pub fn discard_all(&mut self, repo: &str, window: &mut Window, cx: &mut Context<Self>) {
        let (f, more) = self.files_of(repo, false, cx);
        if f.is_empty() { return; }
        if more > 0 { let t = format!("Only the {} listed are asked about; {more} more are not shown", plural(f.len(), "file")); w::toast(window, cx, t, w::Toast::Info); }
        self.act(repo, Do::Discard(f), Default::default(), window, cx)
    }
    fn toggle(&mut self, what: String, open: bool, window: &mut Window, cx: &mut Context<Self>) {
        let project = self.store.read(cx).project.clone();
        keep::set_fold(&project, &what, open, cx);
        self.look(window, cx);
        cx.notify();
    }
    /// A press on a repository's head: it is chosen and opened; the one that is chosen folds.
    fn go_repo(&mut self, repo: &str, open: bool, window: &mut Window, cx: &mut Context<Self>) {
        if self.repo != repo { self.set_repo(repo, window, cx); return self.toggle(format!("r:{repo}"), true, window, cx); }
        self.toggle(format!("r:{repo}"), !open, window, cx)
    }
    /// The files chosen together, or this one alone.
    fn with_picks(&self, repo: &str, part: Part, file: &str) -> Vec<String> { match &self.picks { Some((r, p, l)) if r == repo && *p == part && l.iter().any(|f| f == file) => l.clone(), _ => vec![file.into()] } }

    /// Ctrl takes one in or out, Shift takes all up to it; else it is opened.
    fn press(&mut self, i: usize, ctrl: bool, shift: bool, window: &mut Window, cx: &mut Context<Self>) {
        let Some(me) = self.rows.get(i).map(key) else { return };
        let Some(Row::File { repo, part, f }) = self.rows.get(i).cloned() else { return };
        let can = part != Part::Conflicts;
        if can && shift {
            let from = self.anchor.as_ref().and_then(|a| self.rows.iter().position(|r| key(r) == *a)).filter(|a| matches!(&self.rows[*a], Row::File { repo: r, part: p, .. } if *r == repo && *p == part)).unwrap_or(i);
            let l: Vec<String> = self.rows[from.min(i)..=from.max(i)].iter().filter_map(|r| match r { Row::File { f, .. } => Some(f.file.file.clone()), _ => None }).collect();
            self.anchor = Some(key(&self.rows[from]));
            self.picks = Some((repo, part, l));
        } else if can && ctrl {
            let mut l = match self.picks.take() { Some((r, p, l)) if r == repo && p == part => l, _ => match &self.sel { Some(s) if s.repo == repo && !s.conflict && s.file.staged == f.file.staged && s.file.file != f.file.file => vec![s.file.file.clone()], _ => vec![] } };
            match l.iter().position(|x| *x == f.file.file) { Some(j) => { l.remove(j); } None => l.push(f.file.file.clone()) }
            self.picks = (!l.is_empty()).then_some((repo, part, l));
            self.anchor = Some(me.clone());
        } else { return self.choose(&repo, f.file.clone(), f.conflict, window, cx); }
        self.cursor = Some(me);
        cx.notify();
    }

    fn at_cursor(&self) -> Option<usize> { let c = self.cursor.as_ref()?; self.rows.iter().position(|r| key(r) == *c) }
    fn on_key(&mut self, e: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        // (A key in a commit box is the box's.)
        if !self.focus.is_focused(window) { return; }
        let k = &e.keystroke;
        let m = &k.modifiers;
        let now = self.at_cursor();
        let menu = w::is_menu_key(k);
        if !menu && (m.alt || m.platform || m.control && k.key != "a") { return; }
        let stop = |i: usize| !key(&self.rows[i]).is_empty();
        match k.key.as_str() {
            "up" | "down" => {
                let to = if k.key.as_str() == "down" { (now.map_or(0, |i| i + 1)..self.rows.len()).find(|i| stop(*i)) } else { (0..now.unwrap_or(self.rows.len())).rev().find(|i| stop(*i)) };
                let Some(to) = to else { return cx.stop_propagation() };
                self.list.scroll_to_reveal_item(to);
                if m.shift && matches!(self.rows[to], Row::File { .. }) {
                    if self.picks.is_none() { self.anchor = self.cursor.clone(); }
                    self.press(to, false, true, window, cx)
                }
                self.cursor = Some(key(&self.rows[to]));
                cx.notify();
            }
            "a" if m.control => if let Some(Row::File { repo, part, .. }) = now.map(|i| self.rows[i].clone()) && part != Part::Conflicts {
                let l = self.rows.iter().filter_map(|r| match r { Row::File { repo: r, part: p, f } if *r == repo && *p == part => Some(f.file.file.clone()), _ => None }).collect();
                self.picks = Some((repo, part, l));
                cx.notify();
            },
            "enter" | "space" | "left" | "right" if !menu => match now.map(|i| (i, self.rows[i].clone())) {
                Some((i, Row::File { .. })) if matches!(k.key.as_str(), "enter" | "space") => self.press(i, false, false, window, cx),
                Some((_, Row::Part { repo, part, open, .. })) if k.key.as_str() != "left" || open => self.toggle(format!("{}{repo}", part.key()), if k.key.as_str() == "right" { true } else { !open }, window, cx),
                Some((_, Row::Repo { r, open })) if k.key.as_str() != "left" || open => self.go_repo(&r.repo, open && k.key.as_str() != "right", window, cx),
                _ => return,
            },
            "escape" if self.picks.is_some() => { self.picks = None; cx.notify(); }
            _ if menu => if let Some(i) = now { let at = self.list.bounds_for_item(i).unwrap_or_default(); self.menu(i, w::Placement::At(at.bottom_left()), true, cx) },
            _ => return,
        }
        cx.stop_propagation();
    }

    /// A file's menu; of several chosen together, what can be done to all of them.
    /// For the driver: where a file's row stands in the window; none where it is not on screen.
    pub fn box_of(&self, file: &str, staged: bool) -> Option<[f32; 4]> {
        let i = self.rows.iter().position(|r| matches!(r, Row::File { f, .. } if f.file.file == file && f.file.staged == staged))?;
        let b = self.list.bounds_for_item(i)?.intersect(&self.list.viewport_bounds());
        (b.size.height > px(0.)).then(|| [b.origin.x, b.origin.y, b.size.width, b.size.height].map(f32::from))
    }
    /// For the driver: the menu of a file's row.
    pub fn menu_of(&mut self, file: &str, staged: bool, cx: &mut Context<Self>) {
        let Some(i) = self.rows.iter().position(|r| matches!(r, Row::File { f, .. } if f.file.file == file && f.file.staged == staged)) else { return };
        let at = self.list.bounds_for_item(i).unwrap_or_default();
        self.menu(i, w::Placement::At(at.center()), false, cx)
    }
    fn menu(&mut self, i: usize, place: w::Placement, keyboard: bool, cx: &mut Context<Self>) {
        let Some(Row::File { repo, part, f }) = self.rows.get(i).cloned() else { return };
        if f.done { return; }
        self.cursor = Some(key(&self.rows[i]));
        cx.notify();
        let mut now = Now::of(self.store.read(cx), &repo);
        now.has = self.has;
        now.wide = self.wide;
        let l = self.with_picks(&repo, part, &f.file.file);
        // A submodule's own changes are not stashed apart (the web's rule).
        if f.submodule && !f.file.staged { now.parts = false; }
        let items = if l.len() > 1 { menus::files(&l, part == Part::Staged) } else { menus::file(&f.file, &now) };
        let me = cx.weak_entity();
        let place_of = match &place { w::Placement::At(p) => Bounds { origin: *p, size: Default::default() }, w::Placement::BelowEnd(b) => *b, _ => Default::default() };
        menus::open(items, None, place, w::MenuOpts { keyboard, ..Default::default() }, cx, move |d, window, cx| {
            let _ = me.update(cx, |c, cx| match d {
                Do::Stage(l) => c.write(&repo, true, l, 0, cx),
                Do::Unstage(l) => c.write(&repo, false, l, 0, cx),
                d => c.act(&repo, d, place_of, window, cx),
            });
        });
    }

    // ── What is drawn ──
    fn ring(r: Pixels) -> Div { div().absolute().inset_0().rounded(r).border_2().border_color(T::accent()) }
    fn bar() -> Div { div().absolute().left_0().top(S::SEL_INSET).bottom(S::SEL_INSET).w(S::SEL_W).rounded(px(1.)).bg(T::accent()) }

    fn head(&self, r: &Repo, open: bool, ring: bool, cx: &mut Context<Self>) -> AnyElement {
        let (repo, id) = (r.repo.clone(), r.repo.clone());
        let line = |d: Div| if open { d } else { d.border_b_1().border_color(T::line()) };
        let name = if r.name.is_empty() { r.repo.clone() } else { r.name.clone() };
        let go = div().id(SharedString::from(format!("git-repo-{id}"))).flex().flex_1().min_w_0().h_full().items_center().gap(T::S_2).cursor_pointer().aria_expanded(open);
        if !r.error.is_empty() {
            return line(div().w_full()).child(div().relative().h(S::REPO).w_full().flex().items_center().pl(T::S_3).pr(T::S_2)
                .child(go.child(div().flex_none().text_color(T::bad()).child(w::ico(Ico::AlertCircle, T::IC))).child(div().flex_none().font_weight(T::W_500).child(name)).child(div().min_w_0().truncate().text_size(T::TX_META).text_color(T::t3()).child(r.error.clone())))).into_any_element();
        }
        let n = r.counts.files;
        let sel = r.repo == self.repo;
        let act = |me: &mut Self, d: Do, e: &ClickEvent, repo: &str, window: &mut Window, cx: &mut Context<Self>| me.act(repo, d, Bounds { origin: e.position(), size: Default::default() }, window, cx);
        let (r1, r2, r3) = (repo.clone(), repo.clone(), repo.clone());
        let at: Spot = Rc::new(Cell::default());
        let branch = if r.head.detached { r.head.short.clone() } else { r.head.branch.clone() };
        let b2 = at.clone();
        let button = super::button(SharedString::from(format!("git-repo-branch-{id}")), super::Face { icon: Some(if r.head.detached { Ico::GitCommit } else { Ico::GitBranch }), faint: true, words: branch.into(), mono: r.head.detached, max: Some(S::REPO_BRANCH), ..Default::default() }, w::Kind::Ghost).tooltip("Switch branch")
            .on_click(cx.listener(move |c, _, window, cx| { if c.repo != r3 { c.set_repo(&r3, window, cx); } let mut at = (c.at)(&r3); at.place = b2.get(); window.defer(cx, move |window, cx| super::branches::open(&at, window, cx)); }));
        line(div().w_full()).child(div().relative().h(S::REPO).w_full().flex().items_center().gap(T::S_05).pl(T::S_3).pr(T::S_2).when(sel, |d| d.bg(T::bg2()).child(Self::bar())).when(ring, |d| d.child(Self::ring(px(0.))))
            .child(go.on_click(cx.listener(move |c, _, window, cx| { window.focus(&c.focus, cx); c.cursor = Some(format!("r:{repo}")); c.go_repo(&repo, open, window, cx) }))
                .child(div().flex_none().text_color(T::t3()).child(w::ico(if open { Ico::ChevronDown } else { Ico::ChevronRight }, T::IC_CHEV)))
                .child(div().flex_none().font_weight(T::W_500).child(name.clone()))
                .when(r.kind == "submodule", |d| d.child(w::tip(div().id("sub").child(w::tag("submodule", "")), "A submodule")))
                .when_some(r.doing.as_ref(), |d, x| d.child(w::tip(div().id("doing").flex_none().text_color(T::warn()).child(w::ico(Ico::AlertTriangle, S::LETTER_IC)), if x.label.is_empty() { "Under way".to_string() } else { x.label.clone() })))
                .child(div().min_w_0().truncate().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(if r.repo != name { r.repo.clone() } else { String::new() })))
            .when(n > 0, |d| d.child(w::tip(div().id("n").flex_none().min_w(S::REPO_COUNT).mr(T::S_1).text_right().font_family(T::MONO_DS).text_size(T::TX_META).child(n.to_string()), plural(n as usize, "changed file"))))
            .when(r.behind > 0, |d| d.child(w::icon_count(SharedString::from(format!("git-repo-pull-{id}")), IconName::ArrowDown, r.behind as usize, "Pull", false).on_click(cx.listener(move |c, e, window, cx| act(c, Do::Pull { how: "" }, e, &r1, window, cx)))))
            .when(r.ahead > 0, |d| d.child(w::icon_count(SharedString::from(format!("git-repo-push-{id}")), IconName::ArrowUp, r.ahead as usize, "Push", false).on_click(cx.listener(move |c, e, window, cx| act(c, Do::Push(Default::default()), e, &r2, window, cx)))))
            .child(spot(&at, button))).into_any_element()
    }

    fn part(&self, repo: &str, part: Part, n: usize, open: bool, ring: bool, cx: &mut Context<Self>) -> AnyElement {
        let id = |k: &str| SharedString::from(format!("git-{k}-{repo}"));
        let what = format!("{}{repo}", part.key());
        let me = cx.weak_entity();
        let s = w::sect(id(part.name()), part.name()).n(if n > 0 { n.to_string() } else { String::new() }).folds(open, move |window, cx| { let _ = me.update(cx, |c, cx| c.toggle(what.clone(), !open, window, cx)); });
        let r = repo.to_string();
        let (r2, r3) = (r.clone(), r.clone());
        // Stash the part (`git-stash-parts`): at once, no question; off with the reason where the plain Stash is.
        let now = Now::of(self.store.read(cx), repo);
        let staged = part == Part::Staged;
        let stash = now.parts.then(|| {
            let off = now.stash_off();
            let b = w::disabled(w::row_icon_button(id(if staged { "stash-staged" } else { "stash-changes" }), IconName::Archive, if staged { "Stash the staged files" } else { "Stash these changes" }), off.is_some())
                .on_click(cx.listener(move |c, _, window, cx| c.act(&r3, Do::StashPart { staged, files: vec![] }, Default::default(), window, cx)));
            match off.filter(|o| !o.is_empty()) { Some(o) => b.tooltip(o), None => b }
        });
        let s = match part {
            Part::Conflicts => s,
            Part::Staged => s.right(div().pr(T::S_1).flex().gap(T::S_05).children(stash).child(w::row_icon_button(id("unstage-all"), IconName::Minus, "Unstage all").on_click(cx.listener(move |c, _, _, cx| c.stage_all(&r, false, cx))))),
            Part::Changes => s.right(div().pr(T::S_1).flex().gap(T::S_05).children(stash).child(w::row_icon_button(id("discard-all"), IconName::RotateCcw, "Discard all…").on_click(cx.listener(move |c, _, window, cx| c.discard_all(&r, window, cx))))
                .child(w::row_icon_button(id("stage-all"), IconName::Plus, "Stage all").on_click(cx.listener(move |c, _, _, cx| c.stage_all(&r2, true, cx))))),
        };
        // (`.gt-sect`: no space under it.)
        div().w_full().px(T::S_2).child(div().relative().h(T::H_CTL).child(s).when(ring, |d| d.child(Self::ring(T::R_CTL)))).into_any_element()
    }

    /// A row as it is, and as it is carried when it is dragged.
    fn cells(f: &Entry) -> Div {
        let (_, ink, _) = letter(&f.file.status);
        let c = div().flex_none().w(S::BRANCH_IC_W).flex().justify_center().text_size(T::TX_META).font_weight(T::W_500).font_family(T::MONO_DS);
        div().h(S::FILE).flex().items_center().gap(T::S_2).px(T::S_2).rounded(T::R_CTL).text_size(T::TX).text_color(if f.done { T::t3() } else { T::t1() })
            .child(if f.done { c.text_color(T::ok()).child(w::ico(Ico::Check, S::LETTER_IC)) } else { c.text_color(if f.submodule { T::t2() } else { ink }).child(f.letter.clone()) })
            .child(div().min_w_0().truncate().child(parts(&f.file.file).0.to_string()))
            .child(div().flex_1().min_w_0().truncate().text_size(T::TX_META).text_color(T::t3()).child(f.place.clone()))
    }
    fn file(&self, i: usize, repo: &str, part: Part, f: &Rc<Entry>, ring: bool, cx: &mut Context<Self>) -> AnyElement {
        let me = key(&self.rows[i]);
        let sel = self.wide && self.sel.as_ref().is_some_and(|s| s.repo == repo && s.file.file == f.file.file && s.conflict == f.conflict && s.file.staged == f.file.staged);
        let picked = matches!(&self.picks, Some((r, p, l)) if r == repo && *p == part && l.contains(&f.file.file));
        let hover = self.hover.as_ref() == Some(&me);
        let abs = { let mut n = Now::default(); n.repo = self.store.read(cx).repo(repo).cloned().unwrap_or_default(); menus::path_of(&n, &f.file.file) };
        let says = if f.done { "Resolved" } else if f.submodule && !f.conflict { "Submodule moved to another commit" } else { letter(&f.file.status).2 };
        let tip = if f.conflict { format!("{}. {says}", f.file.file) } else { format!("{}. {says}. Drag it onto a terminal to insert its path", f.file.file) };
        let ghost = f.clone();
        let row = Self::cells(f).id(SharedString::from(me.clone())).relative().cursor_pointer().when(sel || picked || hover, |d| d.bg(if picked && !sel { T::bg3() } else { T::bg2() })).when(sel, |d| d.child(Self::bar())).when(ring, |d| d.child(Self::ring(T::R_CTL)));
        let row = row.child(w::find::mark(if f.file.staged && !f.conflict { format!("{}, staged", f.file.file) } else { f.file.file.clone() }));
        let row = w::drag_ref_row(row, "file", &abs, parts(&f.file.file).0.to_string(), self.width - T::S_2 * 2., move || Self::cells(&ghost).w_full().bg(T::bg2()).into_any_element());
        let k2 = me.clone();
        let row = row.on_hover(cx.listener(move |c, on: &bool, _, cx| if *on { c.hover = Some(k2.clone()); cx.notify() } else if c.hover.as_ref() == Some(&k2) { c.hover = None; cx.notify() }))
            .on_click(cx.listener(move |c, e: &ClickEvent, window, cx| { window.focus(&c.focus, cx); let m = e.modifiers(); c.press(i, m.control || m.platform, m.shift, window, cx) }))
            .on_mouse_down(MouseButton::Right, cx.listener(move |c, e: &MouseDownEvent, _, cx| { cx.stop_propagation(); c.menu(i, w::Placement::At(e.position), false, cx) }));
        let row = if !hover || f.done { row.child(plus(f.add, f.del)) } else {
            let (r, n) = (repo.to_string(), f.file.file.clone());
            let id = |k: &str| SharedString::from(format!("git-file-{k}"));
            let at: Spot = Rc::new(Cell::default());
            let a2 = at.clone();
            let (r1, n1, r2, n2) = (r.clone(), n.clone(), r.clone(), n.clone());
            // (Of several chosen together, a press on one's tool is all of theirs.)
            let acts = div().flex_none().flex().gap(T::S_05).mr(-T::S_1).text_color(T::t2()).on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation());
            let acts = match part {
                Part::Conflicts => acts,
                Part::Staged => acts.child(w::row_icon_button(id("unstage"), IconName::Minus, "Unstage").on_click(cx.listener(move |c, _, _, cx| { cx.stop_propagation(); let l = c.with_picks(&r1, part, &n1); c.write(&r1, false, l, 0, cx) }))),
                Part::Changes => acts.child(w::row_icon_button(id("discard"), IconName::RotateCcw, "Discard…").on_click(cx.listener(move |c, _, window, cx| { cx.stop_propagation(); let l = c.with_picks(&r1, part, &n1); c.act(&r1, Do::Discard(l), Default::default(), window, cx) })))
                    .child(w::row_icon_button(id("stage"), IconName::Plus, "Stage").on_click(cx.listener(move |c, _, _, cx| { cx.stop_propagation(); let l = c.with_picks(&r2, part, &n2); c.write(&r2, true, l, 0, cx) }))),
            };
            row.child(acts.child(spot(&at, w::row_icon_button(id("more"), IconName::Ellipsis, "More").on_click(cx.listener(move |c, _, window, cx| { cx.stop_propagation(); c.menu(i, w::Placement::BelowEnd(a2.get()), window.last_input_was_keyboard(), cx) })))))
        };
        div().w_full().px(T::S_2).child(w::tip(row, tip)).into_any_element()
    }

    fn item(&self, i: usize, keys: bool, cx: &mut Context<Self>) -> AnyElement {
        let Some(row) = self.rows.get(i) else { return div().into_any_element() };
        let ring = keys && self.cursor.as_ref().is_some_and(|c| *c == key(row));
        let line = |d: Div| d.w_full().px(T::S_2);
        let small = |t: String| line(div()).child(div().p(T::S_2).text_size(T::TX_META).text_color(T::t3()).child(t)).into_any_element();
        match row {
            Row::Repo { r, open } => self.head(r, *open, ring, cx),
            Row::Part { repo, part, n, open } => self.part(repo, *part, *n, *open, ring, cx),
            Row::File { repo, part, f } => self.file(i, repo, *part, f, ring, cx),
            Row::Stale { repo, error } => {
                let r = repo.clone();
                line(div()).child(div().flex().items_center().gap(T::S_2).py(T::S_2).pr(T::S_1).pl(T::S_2).border_b_1().border_color(T::line()).text_size(T::TX_DESC).text_color(T::t2())
                    .child(div().flex_none().text_color(T::bad()).child(w::ico(Ico::AlertCircle, T::IC)))
                    .child(div().flex_1().min_w_0().child(format!("Could not refresh the changes: {error}")))
                    .child(w::small_button(SharedString::from(format!("git-info-retry-{r}")), "Retry", Some(IconName::RefreshCw), w::Kind::Ghost).on_click(cx.listener(move |c, _, _, cx| c.retry(&r, cx))))).into_any_element()
            }
            Row::NotLoaded { repo, error } => { let r = repo.clone(); super::graph::failed(SharedString::from(format!("git-info-again-{r}")), "the changes", error, cx.listener(move |c, _, _, cx| c.retry(&r, cx))).into_any_element() }
            Row::Reading => line(div()).child(super::branches::reading("Reading the changes")).into_any_element(),
            Row::More(n) => small(format!("and {n} more files, not shown")),
            Row::None => small("No changes".into()),
            Row::Clean { unborn: true, .. } => div().w_full().child(empty(Ico::GitCommit, "No commits yet", w::words("Make a file, stage it and commit it."))).into_any_element(),
            Row::Clean { short, .. } => {
                let words = if short.is_empty() { w::words("Every file here is as it was in the last commit.") } else { w::words("Every file here is as it was in ").mono(short).text(".") };
                div().w_full().child(empty(Ico::Check, "No changes", words)
                    .child(w::small_button("git-open-graph", if self.store.read(cx).collab { "Open the history" } else { "Open the graph" }, None, w::Kind::Default).on_click(cx.listener(|_, _, _, cx| cx.emit(Say::Graph))))).into_any_element()
            }
            Row::Worktree { of, branch, place, dir } => line(div()).child(w::tip(div().id(SharedString::from(format!("wt-{dir}"))).flex().items_center().gap(T::S_2).h(S::FILE).mb(T::S_2).px(T::S_2).text_size(T::TX_META).text_color(T::t2())
                .child(div().flex_none().mx(px(1.)).text_color(T::t3()).child(w::ico(Ico::Layers, S::LETTER_IC)))
                // (`.gt-wt__b`: a long name gives way at 55 % and ends in "…", the place keeps the rest and loses its start; the row is never wider than the list: owner, 31 Dec.)
                .child(div().flex_none().max_w(relative(0.55)).truncate().text_color(T::t1()).font_weight(T::W_500).child(branch.clone())).child(div().flex_none().child("is open in"))
                .child(div().min_w_0().overflow_hidden().whitespace_nowrap().text_ellipsis_start().font_family(T::MONO_DS).text_color(T::t3()).child(place.clone())), format!("A linked worktree of {of}, at {dir}"))).into_any_element(),
            Row::Box(repo) => div().w_full().px(T::S_2).border_b_1().border_color(T::line()).children(self.boxes.get(repo).cloned()).into_any_element(),
            Row::End => div().h(T::S_3).into_any_element(),
        }
    }
    fn retry(&mut self, repo: &str, cx: &mut Context<Self>) { let (s, r) = (self.store.clone(), repo.to_string()); cx.defer(move |cx| GitStore::run(&s, cx, |s| s.retry_info(&r))); }

    /// Several files are chosen: how many, and what can be done to all of them.
    fn chosen(&self, cx: &mut Context<Self>) -> Option<Div> {
        let (repo, part, l) = self.picks.clone().filter(|p| p.2.len() > 1)?;
        let n = l.len();
        let (r2, l2) = (repo.clone(), l.clone());
        let staged = part == Part::Staged;
        Some(div().flex_none().flex().items_center().gap(T::S_1).min_h(S::REPO).mx(T::S_3).mb(T::S_2).pl(T::S_3).pr(T::S_1).rounded(T::R_ITEM).bg(T::bg2()).border_1().border_color(T::line_2()).text_size(T::TX_META)
            .child(div().flex_1().min_w_0().truncate().child(format!("{n} files chosen")))
            .child(w::small_button("git-picks-none", "Choose none", None, w::Kind::Ghost).on_click(cx.listener(|c, _, _, cx| { c.picks = None; cx.notify() })))
            .when(!staged, |d| d.child(w::small_button("git-picks-discard", "Discard…", None, w::Kind::Ghost).on_click(cx.listener(move |c, _, window, cx| c.act(&r2, Do::Discard(l2.clone()), Default::default(), window, cx)))))
            .child(w::small_button("git-picks-go", if staged { "Unstage" } else { "Stage" }, None, w::Kind::Default).on_click(cx.listener(move |c, _, _, cx| c.write(&repo, !staged, l.clone(), 0, cx)))))
    }

    pub fn props(&self, cx: &App) -> Value {
        json!({ "repo": self.repo, "blocks": self.blocks(cx), "sel": self.sel.as_ref().map(|s| json!({ "repo": s.repo, "file": s.file.file, "staged": s.file.staged, "conflict": s.conflict })), "cursor": self.cursor,
            "picks": self.picks.as_ref().map(|p| p.2.clone()), "text": self.boxes.get(&self.repo).map(|b| b.read(cx).text().to_string()),
            "rows": self.rows.iter().map(|r| match r {
                Row::File { repo, part, f } => json!({ "k": part.name(), "repo": repo, "file": f.file.file, "letter": f.letter, "place": f.place, "add": f.add, "del": f.del, "done": f.done }),
                Row::Repo { r, open } => json!({ "k": "repo", "repo": r.repo, "open": open }), Row::Part { repo, part, n, open } => json!({ "k": "part", "repo": repo, "part": part.name(), "n": n, "open": open }),
                Row::Stale { error, .. } => json!({ "k": "stale", "error": error }), Row::NotLoaded { error, .. } => json!({ "k": "failed", "error": error.error }), Row::Reading => json!({ "k": "reading" }), Row::More(n) => json!({ "k": "more", "n": n }),
                Row::None | Row::Clean { .. } => json!({ "k": "clean" }), Row::Worktree { branch, place, .. } => json!({ "k": "worktree", "branch": branch, "place": place }), Row::Box(r) => json!({ "k": "box", "repo": r }), Row::End => json!({ "k": "end" }),
            }).collect::<Vec<_>>() })
    }
}

impl Render for Changes {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-changes");
        let keys = self.focus.is_focused(window) && window.last_input_was_keyboard();
        let me = cx.weak_entity();
        let m2 = me.clone();
        let measure = canvas(move |b, _, cx| { let me = me.clone(); cx.defer(move |cx| { let _ = me.update(cx, |c, _| c.width = b.size.width); }); }, |_, _, _, _| {}).absolute().inset_0();
        let rows = list(self.list.clone(), move |i, _, cx| m2.update(cx, |c, cx| c.item(i, keys, cx)).unwrap_or_else(|_| div().into_any_element())).size_full();
        let blocks = self.blocks(cx);
        // Nothing but "No changes": in the middle of the room, as `.gt-empty` grows in the web's list.
        let lone = self.rows.iter().position(|r| matches!(r, Row::Clean { .. })).filter(|_| self.rows.iter().all(|r| matches!(r, Row::Clean { .. } | Row::End)));
        let rows = match lone { Some(i) => div().size_full().flex().flex_col().justify_center().child(self.item(i, keys, cx)).into_any_element(), None => rows.into_any_element() };
        // (`.gt-list` has 4 over it; a list of several repositories nothing.)
        div().id("git-changes").relative().size_full().min_w_0().flex().flex_col().text_size(T::TX).text_color(T::t1()).child(measure)
            .child(div().id("git-changes-list").track_focus(&self.focus).on_key_down(cx.listener(Self::on_key)).flex_1().min_h_0().when(!blocks, |d| d.pt(T::S_1)).child(rows))
            .children(self.chosen(cx))
            .when(!blocks, |d| d.children(self.boxes.get(&self.repo).cloned()))
    }
}

#[cfg(test)]
#[allow(dead_code)]
#[path = "../../../testkit/src/overlap.rs"]
mod overlap;

#[cfg(test)]
mod tests {
    use super::{super::store::{tests::filled, wired, Caps}, overlap, *};
    use core::prelude::v1::test;

    fn info() -> Value {
        json!({ "ok": true, "files": [
            { "file": "src/a.js", "staged": true, "status": "modified", "add": 3, "del": 1 }, { "file": "src/a.js", "staged": false, "status": "modified" },
            { "file": "b.js", "from": "old/b.js", "staged": false, "status": "renamed" }, { "file": "c.js", "staged": false, "status": "untracked" }, { "file": "lib/x.js", "staged": false, "status": "conflicted", "conflict": "deleted-by-us" }], "more": 4 })
    }
    fn say(r: &[Row]) -> Vec<String> {
        r.iter().map(|r| match r { Row::Part { part, n, .. } => format!("{} {n}", part.name()), Row::File { f, .. } => format!("{} {} [{}]", f.letter, f.file.file, f.place), Row::More(n) => format!("more {n}"), Row::Worktree { branch, place, .. } => format!("{branch} {place}"), r => format!("{r:?}").split([' ', '{']).next().unwrap().to_string() }).collect()
    }

    #[test]
    fn the_rows_of_a_repository() {
        let mut s = filled(json!([]), |r| { r["worktrees"] = json!([]); r["rev"] = json!("9"); });
        assert_eq!(rows(&s, "", |_| true, false), [Row::Reading]);
        s.set_info_for_tests("", info());
        assert_eq!(say(&rows(&s, "", |p| p != Part::Staged, false)), ["Conflicts 1", "! lib/x.js [lib, deleted on one side]", "Staged 1", "Changes 3", "M src/a.js [src]", "R b.js [was b.js]", "U c.js []", "more 4"]);
        // Its own answer says more: the side's name, and what is resolved.
        s.set_conflicts_for_tests("", json!({ "files": [{ "file": "lib/x.js", "kind": "deleted-by-us" }], "resolved": ["src/a.js"], "sides": { "a": { "label": "main" } } }));
        assert_eq!(say(&rows(&s, "", |_| true, false))[..3], ["Conflicts 1", "! lib/x.js [lib, deleted in main]", " src/a.js [src, resolved]"]);
        s.set_conflicts_for_tests("", Value::Null);
        s.set_info_for_tests("", json!({ "files": [] }));
        assert!(matches!(rows(&s, "", |_| true, false)[0], Row::Reading | Row::Clean { .. }));
    }

    #[test]
    fn a_choice_follows_its_file() {
        let mut s = filled(json!([]), |_| {});
        s.set_info_for_tests("", info());
        let sel = |f: &str, staged, conflict| Sel { repo: "".into(), conflict, file: File { file: f.into(), staged, ..Default::default() } };
        let to = |s: &GitStore, x: Sel| follow(&x, s).map(|x| (x.file.file, x.file.staged, x.conflict));
        assert_eq!(first(&s, "").map(|x| (x.file.file, x.conflict)), Some(("lib/x.js".into(), true)));
        assert_eq!(to(&s, sel("src/a.js", true, false)), Some(("src/a.js".into(), true, false)));
        assert_eq!(to(&s, sel("c.js", true, false)), Some(("c.js".into(), false, false)), "it was unstaged");
        assert_eq!(to(&s, sel("lib/x.js", false, false)), Some(("lib/x.js".into(), false, true)), "its conflict was put back");
        assert_eq!(to(&s, sel("gone.js", false, false)), None);
        assert_eq!(to(&s, sel("c.js", false, true)), None, "it is in conflict no more, and nothing is under way");
    }

    #[test]
    fn where_a_worktree_is() {
        let w = |dir: &str| short_dir(&Worktree { dir: dir.into(), ..Default::default() }, "/srv/code/app");
        assert_eq!((w("/srv/code/app-fix"), w("/home/ann/fix"), w("/srv/code/a/b")), ("../app-fix".into(), "~/fix".into(), "/srv/code/a/b".into()));
    }

    /// The owner's try (31 Dec): a branch of 198 letters open in another folder took the whole row and pushed
    /// "is open in" and the place out of it. As on the web: the name takes at most 55 % and ends in "…",
    /// "is open in" stays whole, the place keeps the rest (its start cut), and nothing goes past the row.
    #[gpui::test]
    fn a_long_branch_open_elsewhere_gives_way(cx: &mut TestAppContext) {
        wired::start();
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); w::init(cx); crundi_shell::init(cx); });
        let long = "very-long-branch-name-".repeat(9);
        let l2 = long.clone();
        let store = cx.update(|cx| cx.new(|_| {
            let mut s = filled(json!([]), |r| r["worktrees"] = json!([{ "dir": "/home/me/demo-fix", "short": "../demo-fix", "name": "demo-fix", "branch": l2, "current": false }]));
            s.set_info_for_tests("", json!({ "files": [] }));
            s
        }));
        let s2 = store.clone();
        let at: Rc<dyn Fn(&str) -> At> = Rc::new(move |r| At { store: s2.clone(), repo: r.into(), place: Default::default(), under: None, pass: Rc::new(|_, _, _| {}), failed: None, shows: Rc::new(|_| true) });
        let (_v, cx) = cx.add_window_view(|window, cx| Changes::new(store, "", at, Has::default(), window, cx));
        let wide = px(360.);
        cx.simulate_resize(size(wide, px(700.)));
        let all = overlap::texts(cx);
        let b = all.iter().find(|t| t.text == long).unwrap_or_else(|| panic!("the branch is drawn: {:?}", all.iter().map(|t| &t.text).collect::<Vec<_>>()));
        let (is, p) = (overlap::find(&all, "is open in"), overlap::find(&all, "demo-fix"));
        assert!(b.drawn.ends_with('…') && b.drawn.chars().count() < long.chars().count(), "the name is cut: {:?}", b.drawn);
        assert!(b.at.size.width <= wide * 0.55, "the name takes at most 55 %: {:?}", b.at);
        assert_eq!(is.drawn, "is open in", "the words stay whole");
        assert!(is.at.left() >= b.at.right() && p.at.left() >= is.at.right(), "name, words, place, in that order: {:?} {:?} {:?}", b.at, is.at, p.at);
        assert!(p.at.right() <= wide && p.at.size.width >= px(24.), "the place keeps the rest, inside the row: {:?}", p.at);
        assert!(overlap::crossing(&all).is_empty(), "nothing drawn over another: {:?}", overlap::crossing(&all));
        wired::stop();
    }

    #[gpui::test]
    fn several_files_by_the_keys(cx: &mut TestAppContext) {
        wired::start();
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); w::init(cx); crundi_shell::init(cx); });
        let store = cx.update(|cx| cx.new(|_| { let mut s = filled(json!([]), |_| {}); s.set_info_for_tests("", info()); s }));
        let s2 = store.clone();
        let at: Rc<dyn Fn(&str) -> At> = Rc::new(move |r| At { store: s2.clone(), repo: r.into(), place: Default::default(), under: None, pass: Rc::new(|_, _, _| {}), failed: None, shows: Rc::new(|_| true) });
        let (v, cx) = cx.add_window_view(|window, cx| Changes::new(store, "", at, Has::default(), window, cx));
        cx.update(|window, cx| { let f = v.read(cx).focus.clone(); window.focus(&f, cx); });
        let state = |cx: &mut VisualTestContext| { cx.run_until_parked(); v.read_with(cx, |v, _| (v.sel.as_ref().map(|s| s.file.file.clone()), v.picks.as_ref().map(|p| p.2.clone()))) };
        // Conflicts, lib/x.js, Staged, src/a.js, Changes, src/a.js, b.js, c.js
        cx.simulate_keystrokes("down down down down");
        assert_eq!(state(cx), (None, None), "the arrows alone open nothing");
        cx.simulate_keystrokes("enter");
        assert_eq!(state(cx).0.as_deref(), Some("src/a.js"));
        cx.simulate_keystrokes("down down shift-down");
        assert_eq!(state(cx).1, Some(vec!["src/a.js".to_string(), "b.js".into()]));
        cx.simulate_keystrokes("ctrl-a");
        assert_eq!(state(cx).1.unwrap().len(), 3);
        cx.simulate_keystrokes("escape");
        assert_eq!(state(cx).1, None, "Esc lets them go first");
        // All of Changes: one act; the file in conflict is not among them.
        cx.update(|_, cx| v.update(cx, |v, cx| v.stage_all("", true, cx)));
        cx.run_until_parked();
        let sent = cx.update(|_, cx| wired::answer("stage", Caps { repos: true, graph: true, commit_act: true, stash_parts: true }, Some(Ok(json!({ "ok": true }))), cx));
        assert_eq!(sent["files"], json!(["src/a.js", "b.js", "c.js"]));
        wired::stop();
    }
}
