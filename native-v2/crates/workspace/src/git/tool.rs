//! Two ends compared (G12), a file's history (G13), and who changed each line
//! of it (G14); the web's `ToolView`: a screen over the changes or the graph,
//! with its way back.
//!
//! - One read at a time counts: an answer of an earlier one is dropped.
//! - The repository moved: it is read again, and what is on the screen stays
//!   until the answer is another.
//! - A comparison's and a history's diff stands beside the list; narrow, it is
//!   over it, with a way back of its own.

use super::{
    acts::{ago, long_time, Do, Has, Now, What},
    asks::{self, At},
    branches, button,
    commit_view::{file_row, letter, parts, plus, ring, sel_bar},
    diff::{model::{Changed, Of}, pane::{DiffPane, Form, Target, Wants}},
    graph::{empty, failed},
    keep, menus, sizes as S, spot,
    store::{Fail, GitStore, Kind, News, Refs},
    windows, Face, Spot,
};
use crundi_core::git_graph::GraphRow;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::rc::Rc;

/// What is asked for.
#[derive(Clone, Debug, PartialEq)]
pub enum Show {
    /// `to` "": it is still to be chosen.
    Compare { from: String, to: String },
    History { file: String },
    /// `rev` "": as the file is now.
    Blame { file: String, rev: String },
}
impl Show {
    fn file(&self) -> &str { match self { Show::Compare { .. } => "", Show::History { file } | Show::Blame { file, .. } => file } }
}

/// What it leaves to the screen it stands in.
#[derive(Clone, Debug, PartialEq)]
pub enum Say { Back, Commit(String), /** Lines that are not committed yet: the file's own changes. */ Change(String), Do(Do) }

/// A commit of a file's history: how it changed the file, and what that was called there.
#[derive(Clone, Debug, PartialEq)]
struct Past { c: Rc<GraphRow>, f: Changed }
#[derive(Clone, Debug, PartialEq)]
struct Block { start: usize, count: usize, hash: String, short: String, author: String, date: String, subject: String, mine: bool, before: Option<(String, String)> }
#[derive(Clone, Debug, PartialEq)]
enum Data {
    Compare { base: String, ahead: Vec<Rc<GraphRow>>, behind: Vec<Rc<GraphRow>>, n: (usize, usize), files: Vec<Changed>, files_n: usize },
    History { commits: Vec<Past>, cursor: String },
    Blame { text: Rc<Vec<String>>, blocks: Vec<Block>, start: usize, lines: usize },
}

impl Data {
    fn read(show: &Show, v: &Value) -> Data {
        let t = |v: &Value, k: &str| v[k].as_str().unwrap_or("").to_string();
        let n = |v: &Value, k: &str| v[k].as_u64().unwrap_or(0) as usize;
        let rows = |k: &str| v[k].as_array().into_iter().flatten().map(|c| Rc::new(GraphRow::from_json(c))).collect::<Vec<_>>();
        match show {
            Show::Compare { .. } => {
                let files: Vec<Changed> = v["files"].as_array().into_iter().flatten().map(Changed::read).collect();
                Data::Compare { base: t(v, "base"), ahead: rows("ahead"), behind: rows("behind"), n: (n(v, "aheadCount"), n(v, "behindCount")), files_n: v["filesCount"].as_u64().map_or(files.len(), |n| n as usize), files }
            }
            Show::History { .. } => Data::History { commits: v["commits"].as_array().into_iter().flatten().map(|c| Past { c: Rc::new(GraphRow::from_json(c)), f: Changed::read(c) }).collect(), cursor: t(v, "cursor") },
            Show::Blame { .. } => Data::Blame {
                text: Rc::new(v["text"].as_array().into_iter().flatten().map(|l| l.as_str().unwrap_or("").to_string()).collect()),
                blocks: v["blocks"].as_array().into_iter().flatten().map(|b| Block { start: n(b, "start"), count: n(b, "count"), hash: t(b, "hash"), short: t(b, "short"), author: t(b, "author"), date: t(b, "date"), subject: t(b, "subject"), mine: b["uncommitted"] == true,
                    before: b["previous"]["hash"].as_str().map(|h| (h.to_string(), t(&b["previous"], "file"))) }).collect(),
                start: n(v, "start").max(1), lines: n(v, "lines"),
            },
        }
    }
    /// The same again when `new` starts it: pages read since stay.
    fn has(&self, new: &Data) -> bool {
        match (self, new) {
            (Data::History { commits: a, .. }, Data::History { commits: b, .. }) => a.len() >= b.len() && !b.is_empty() && a[..b.len()] == b[..],
            (Data::Blame { text: a, blocks: x, lines: l, .. }, Data::Blame { text: b, blocks: y, lines: m, .. }) => l == m && a.len() >= b.len() && a[..b.len()] == b[..] && x.len() >= y.len() && x[..y.len()] == y[..],
            (a, b) => a == b,
        }
    }
    /// The next page after this one.
    fn add(&mut self, new: Data) {
        match (self, new) {
            (Data::History { commits, cursor }, Data::History { commits: more, cursor: c }) => { commits.extend(more); *cursor = c; }
            (Data::Blame { text, blocks, lines, .. }, Data::Blame { text: more, blocks: b, lines: l, .. }) => { Rc::make_mut(text).extend(more.iter().cloned()); blocks.extend(b); *lines = l; }
            _ => {}
        }
    }
}

/// So many lines of a blame are read at a time.
const LINES: usize = 2000;

#[derive(Clone, Copy, Debug, PartialEq)]
enum Row { /** Which end's commits. */ Ends, Commit(usize), NoCommit, MoreCommits(usize), Files, File(usize), NoFile, MoreFiles(usize), Past(usize), Older, /** A line, and the block that starts on it. */ Line(usize, Option<usize>), Next }

fn rows(d: &Data, behind: bool) -> Vec<Row> {
    let mut out = vec![];
    match d {
        Data::Compare { ahead, behind: b, n, files, files_n, .. } => {
            let (l, n) = if behind { (b, n.1) } else { (ahead, n.0) };
            out.push(Row::Ends);
            out.extend((0..l.len()).map(Row::Commit));
            if l.is_empty() { out.push(Row::NoCommit); }
            if n > l.len() { out.push(Row::MoreCommits(n - l.len())); }
            out.push(Row::Files);
            out.extend((0..files.len()).map(Row::File));
            if files.is_empty() { out.push(Row::NoFile); }
            if *files_n > files.len() { out.push(Row::MoreFiles(files_n - files.len())); }
        }
        Data::History { commits, cursor } => { out.extend((0..commits.len()).map(Row::Past)); if !cursor.is_empty() { out.push(Row::Older); } }
        Data::Blame { text, blocks, start, lines } => {
            let mut b = 0;
            for i in 0..text.len() {
                while blocks.get(b).is_some_and(|x| x.start + x.count <= start + i) { b += 1; }
                // (The first line of a page says whose it is, though its block began before it.)
                let first = blocks.get(b).filter(|x| x.start == start + i || i == 0 && x.start < start + i);
                out.push(Row::Line(i, first.map(|_| b)));
            }
            if *lines >= start + text.len() && !text.is_empty() { out.push(Row::Next); }
        }
    }
    out
}

/// A name as it is said: a whole hash by its first seven.
pub fn ref_label(v: &str) -> String { if v.len() == 40 && v.chars().all(|c| c.is_ascii_hexdigit()) { v[..7].into() } else { v.into() } }
fn ref_icon(v: &str, refs: Option<&Refs>) -> Ico {
    if (7..=40).contains(&v.len()) && v.chars().all(|c| c.is_ascii_hexdigit()) { return Ico::GitCommit; }
    let Some(r) = refs else { return Ico::GitBranch };
    if r.tags.iter().any(|t| t.name == v) { Ico::Tag } else if r.remotes.iter().any(|m| m.branches.iter().any(|b| b.name == v)) { Ico::Cloud } else { Ico::GitBranch }
}

#[derive(Clone, Default)]
struct Spots { from: Spot, to: Spot, more: Spot }

pub struct ToolView {
    store: Entity<GitStore>,
    at: At,
    repo: String,
    pub show: Show,
    data: Option<Rc<Data>>,
    error: Option<Fail>,
    load: u64,
    /// A next page is read.
    busy: bool,
    behind: bool,
    /// The file or the commit whose diff is shown.
    pick: Option<usize>,
    narrow: bool,
    /// Narrow: the diff is over the list.
    over: bool,
    pane: Option<(Entity<DiffPane>, Subscription)>,
    rows: Vec<Row>,
    /// The row the keys are on.
    key: Option<usize>,
    list: ListState,
    area: w::CodeArea,
    spots: Spots,
    pub focus: FocusHandle,
    _sub: Subscription,
}
impl EventEmitter<Say> for ToolView {}

impl ToolView {
    pub fn new(at: At, show: Show, narrow: bool, cx: &mut Context<Self>) -> Self {
        let mut t = ToolView {
            store: at.store.clone(), repo: at.repo.clone(), show: Show::History { file: String::new() }, data: None, error: None, load: 0, busy: false, behind: false, pick: None, narrow, over: false, pane: None, rows: vec![], key: None,
            list: ListState::new(0, ListAlignment::Top, S::PAST * 6.), area: w::CodeArea::new(cx), spots: Default::default(), focus: branches::stop(cx),
            _sub: cx.subscribe(&at.store, |t: &mut ToolView, _, n: &News, cx| match n.kind { Kind::Moved if n.repo == t.repo => t.read(true, cx), Kind::Refs | Kind::Ops if n.repo == t.repo => cx.notify(), _ => {} }), at,
        };
        t.go(show, cx);
        t
    }
    /// Another comparison, history or blame in its place.
    pub fn go(&mut self, mut show: Show, cx: &mut Context<Self>) {
        if let Show::Compare { from, to } = &mut show && to.is_empty() {
            let up = self.store.read(cx).repo(&self.repo).and_then(|r| r.upstream.as_ref()).map(|u| u.0.clone()).unwrap_or_default();
            if up != *from { *to = up; }
        }
        self.show = show;
        self.read(false, cx);
    }
    pub fn set_narrow(&mut self, on: bool, cx: &mut Context<Self>) {
        if self.narrow == on { return; }
        self.narrow = on;
        self.over = false;
        self.form(cx);
        self.first(cx);
        self.list.remeasure();
        cx.notify();
    }
    fn form(&mut self, cx: &mut Context<Self>) { let f = Form { narrow: self.narrow, compact: self.narrow, tool: true, ..Default::default() }; if let Some((p, _)) = &self.pane { p.clone().update(cx, |p, cx| p.set_form(f, cx)); } }

    fn route(&self, after: Option<&Data>, cx: &App) -> Option<String> {
        let s = self.store.read(cx);
        Some(match &self.show {
            Show::Compare { from, to } if from.is_empty() || to.is_empty() => return None,
            Show::Compare { from, to } => s.route("compare", &self.repo, &[("from", from.clone()), ("to", to.clone())]),
            Show::History { file } => s.route("file-history", &self.repo, &[("file", file.clone()), ("cursor", match after { Some(Data::History { cursor, .. }) => cursor.clone(), _ => String::new() })]),
            Show::Blame { file, rev } => s.route("blame", &self.repo, &[("file", file.clone()), ("rev", rev.clone()), ("start", match after { Some(Data::Blame { start, text, .. }) => start + text.len(), _ => 1 }.to_string()), ("count", LINES.to_string())]),
        })
    }
    /// `soft`: the repository moved, and what is shown stays until it is known what it is now.
    fn read(&mut self, soft: bool, cx: &mut Context<Self>) {
        self.load += 1;
        self.busy = false;
        if !soft {
            (self.data, self.error, self.pick, self.pane, self.key, self.over) = (None, None, None, None, None, false);
            self.rows.clear();
            self.list.reset(0);
            self.area.clear();
            cx.notify();
        }
        let load = self.load;
        self.get(None, cx, move |t, r, cx| {
            if t.load != load { return; }
            match r {
                Ok(d) => {
                    let had = t.error.take().is_some();
                    if t.data.as_ref().is_some_and(|x| x.has(&d)) { if had { cx.notify(); } return; }
                    // (Which file or commit it was: the same one stays chosen, wherever it is now.)
                    let was = t.picked();
                    t.data = Some(Rc::new(d));
                    t.pick = was.and_then(|w| t.find(&w));
                    t.lay(cx);
                    t.first(cx);
                }
                Err(e) => { if t.data.is_none() { t.error = Some(e); cx.notify(); } }
            }
        });
    }
    fn get(&self, after: Option<Rc<Data>>, cx: &mut Context<Self>, then: impl FnOnce(&mut Self, Result<Data, Fail>, &mut Context<Self>) + 'static) {
        let Some(path) = self.route(after.as_deref(), cx) else { return };
        let (s, me, show) = (self.store.clone(), cx.weak_entity(), self.show.clone());
        // (Not inside this one's own update: the answer may be there at once.)
        cx.defer(move |cx| GitStore::get(&s, path, cx, move |r, cx| {
            let _ = me.update(cx, |t, cx| then(t, r.map(|v| Data::read(&show, &v)), cx));
        }));
    }
    pub fn more(&mut self, cx: &mut Context<Self>) {
        let Some(d) = self.data.clone().filter(|_| !self.busy) else { return };
        self.busy = true;
        cx.notify();
        let load = self.load;
        self.get(Some(d), cx, move |t, r, cx| {
            if t.load != load { return; }
            t.busy = false;
            cx.notify();
            match r {
                Ok(new) => { if let Some(d) = &mut t.data { Rc::make_mut(d).add(new); } t.lay(cx); }
                Err(e) if e.code == "signed-out" => {}
                Err(e) => crate::toast(cx, if e.error.is_empty() { "Git could not do it".into() } else { e.error }, w::Toast::Error),
            }
        });
    }
    fn lay(&mut self, cx: &mut Context<Self>) {
        cx.notify();
        let new = self.data.as_ref().map(|d| rows(d, self.behind)).unwrap_or_default();
        let a = self.rows.iter().zip(&new).take_while(|(a, b)| a == b).count();
        self.list.splice(a..self.rows.len(), new.len() - a);
        self.rows = new;
        self.key = self.key.filter(|k| *k < self.rows.len());
    }

    // ── What is chosen ──
    fn target(&self, i: usize) -> Option<Target> {
        let (f, of) = match (self.data.as_deref()?, &self.show) {
            (Data::Compare { files, base, .. }, Show::Compare { from, to }) => (files.get(i)?.clone(), Of::Range { from: if base.is_empty() { from.clone() } else { base.clone() }, to: to.clone() }),
            (Data::History { commits, .. }, Show::History { file }) => { let p = commits.get(i)?; let mut f = p.f.clone(); if f.file.is_empty() { f.file = file.clone(); } (f, Of::Commit { hash: p.c.hash.clone(), parent: None }) }
            _ => return None,
        };
        Some(Target { repo: self.repo.clone(), file: f.file, from: f.from.unwrap_or_default(), status: f.status, of })
    }
    /// What is chosen, by its name.
    fn picked(&self) -> Option<String> { let i = self.pick?; match self.data.as_deref()? { Data::Compare { files, .. } => files.get(i).map(|f| f.file.clone()), Data::History { commits, .. } => commits.get(i).map(|p| p.c.hash.clone()), _ => None } }
    fn find(&self, name: &str) -> Option<usize> { match self.data.as_deref()? { Data::Compare { files, .. } => files.iter().position(|f| f.file == name), Data::History { commits, .. } => commits.iter().position(|p| p.c.hash == name), _ => None } }
    /// Wide, the first one's diff is shown until another is chosen.
    fn first(&mut self, cx: &mut Context<Self>) {
        if self.narrow && !self.over { return; }
        match self.pick.or_else(|| self.target(0).map(|_| 0)) { Some(i) => self.choose(i, cx), None => { self.pick = None; self.pane = None; } }
    }
    fn choose(&mut self, i: usize, cx: &mut Context<Self>) {
        let Some(t) = self.target(i) else { return };
        self.pick = Some(i);
        cx.notify();
        if let Some((p, _)) = &self.pane { return p.clone().update(cx, |p, cx| p.open(t, cx)); }
        let (at, f) = (self.at.clone(), Form { narrow: self.narrow, compact: self.narrow, tool: true, ..Default::default() });
        let p = cx.new(|cx| DiffPane::new(at, t, f, Has::default(), cx));
        let sub = cx.subscribe(&p, |t: &mut ToolView, p, e: &Wants, cx| match e {
            Wants::Do(d) => cx.emit(Say::Do(d.clone())),
            Wants::Back => { t.back(cx); }
            Wants::Window => { let (s, x) = (t.store.clone(), p.read(cx).target.clone()); cx.defer(move |cx| windows::diff(&s, x, cx)); }
            Wants::Full => {}
        });
        self.pane = Some((p, sub));
    }
    /// The narrow diff goes first; false when there is none.
    pub fn back(&mut self, cx: &mut Context<Self>) -> bool { if !self.over { return false; } self.over = false; cx.notify(); true }

    /// What a press on a row does.
    pub fn press(&mut self, i: usize, window: &mut Window, cx: &mut Context<Self>) {
        let (Some(r), Some(d)) = (self.rows.get(i).copied(), self.data.clone()) else { return };
        self.key = Some(i);
        match (r, &*d) {
            (Row::File(k) | Row::Past(k), _) => {
                self.over = self.narrow;
                self.choose(k, cx);
                if self.over && let Some((p, _)) = &self.pane { let f = p.read(cx).focus.clone(); window.focus(&f, cx); }
            }
            (Row::Commit(k), Data::Compare { ahead, behind, .. }) => if let Some(c) = (if self.behind { behind } else { ahead }).get(k) { cx.emit(Say::Commit(c.hash.clone())) },
            (Row::Line(_, Some(b)), Data::Blame { blocks, .. }) => if let Some(b) = blocks.get(b) { cx.emit(if b.mine { Say::Change(self.show.file().into()) } else { Say::Commit(b.hash.clone()) }) },
            (Row::Older | Row::Next, _) => self.more(cx),
            _ => {}
        }
        cx.notify();
    }
    pub fn set_behind(&mut self, on: bool, cx: &mut Context<Self>) { if self.behind != on { self.behind = on; self.lay(cx); } }
    pub fn swap(&mut self, cx: &mut Context<Self>) { if let Show::Compare { from, to } = &self.show && !to.is_empty() { let s = Show::Compare { from: to.clone(), to: from.clone() }; self.go(s, cx); } }
    fn end(&mut self, first: bool, v: String, cx: &mut Context<Self>) {
        let Show::Compare { from, to } = self.show.clone() else { return };
        self.go(if first { Show::Compare { from: v, to } } else { Show::Compare { from, to: v } }, cx)
    }
    /// History or Blame of the same file.
    pub fn view(&mut self, blame: bool, cx: &mut Context<Self>) {
        let file = self.show.file().to_string();
        match (&self.show, blame) { (Show::History { .. }, true) => self.go(Show::Blame { file, rev: String::new() }, cx), (Show::Blame { .. }, false) => self.go(Show::History { file }, cx), _ => {} }
    }

    // ── The keys ──
    fn goes(&self, i: usize) -> bool { matches!(self.rows.get(i), Some(Row::Commit(_) | Row::File(_) | Row::Past(_) | Row::Older | Row::Next | Row::Line(_, Some(_)))) }
    fn on_key(&mut self, e: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        if !self.focus.is_focused(window) { return; }
        let m = e.keystroke.modifiers;
        let all: Vec<usize> = (0..self.rows.len()).filter(|i| self.goes(*i)).collect();
        let at = self.key.and_then(|k| all.iter().position(|i| *i >= k));
        let page = 10;
        let to = match e.keystroke.key.as_str() {
            "enter" | "space" if !m.modified() => { let Some(k) = self.key.filter(|k| self.goes(*k)) else { return }; cx.stop_propagation(); return self.press(k, window, cx) }
            "menu" => return self.key_menu(cx),
            "f10" if m.shift => return self.key_menu(cx),
            _ if m.modified() => return,
            "down" => at.map_or(0, |a| a + 1),
            "up" => at.map_or(0, |a| a.saturating_sub(1)),
            "pagedown" => at.map_or(0, |a| a + page),
            "pageup" => at.map_or(0, |a| a.saturating_sub(page)),
            "home" => 0,
            "end" => all.len(),
            _ => return,
        };
        cx.stop_propagation();
        let Some(k) = all.get(to.min(all.len().saturating_sub(1))).copied() else { return };
        self.key = Some(k);
        self.list.scroll_to_reveal_item(k);
        // Beside the list its diff goes along.
        if !self.narrow && let Row::File(i) | Row::Past(i) = self.rows[k] { self.choose(i, cx); }
        cx.notify();
    }
    fn key_menu(&mut self, cx: &mut Context<Self>) {
        let Some(k) = self.key else { return };
        cx.stop_propagation();
        let b = self.list.bounds_for_item(k).unwrap_or_default();
        self.menu(k, w::Placement::At(b.bottom_left()), true, cx);
    }

    // ── The menus ──
    /// A commit's, with what this screen has for it before the rest; or a blamed block's own.
    pub fn menu(&mut self, i: usize, place: w::Placement, keyboard: bool, cx: &mut Context<Self>) {
        let (Some(r), Some(d)) = (self.rows.get(i).copied(), self.data.clone()) else { return };
        let me = cx.weak_entity();
        let opts = w::MenuOpts { keyboard, ..Default::default() };
        if let (Row::Line(_, Some(b)), Data::Blame { blocks, .. }) = (r, &*d) {
            let Some(b) = blocks.get(b).filter(|b| !b.mine).cloned() else { return };
            let title = if b.subject.is_empty() { &b.short } else { &b.subject };
            let before = w::MenuRow::item("before", "Before this").icon(IconName::Clock);
            let list = vec![
                w::MenuRow::title(title.clone()),
                w::MenuRow::item("open", "Open the commit").icon(IconName::GitCommitHorizontal),
                if b.before.is_some() { before.desc(format!("Blame the file as it was before {}", b.short)) } else { before.unavailable("These lines began here") },
                w::MenuRow::item("copy", "Copy the hash").icon(IconName::Copy).value(b.short.clone()).sep(),
            ];
            cx.defer(move |cx| w::open_menu(cx, place, list, opts, move |id, _, cx| {
                let _ = me.update(cx, |t, cx| match id.as_str() {
                    "open" => cx.emit(Say::Commit(b.hash.clone())),
                    "before" => if let Some((rev, file)) = b.before.clone() { let file = if file.is_empty() { t.show.file().to_string() } else { file }; t.go(Show::Blame { file, rev }, cx) },
                    _ => cx.emit(Say::Do(Do::Copy { text: b.hash.clone(), said: "Copied the hash" })),
                });
            }));
            return;
        }
        let (c, f) = match (r, &*d) {
            (Row::Commit(k), Data::Compare { ahead, behind, .. }) => ((if self.behind { behind } else { ahead }).get(k).cloned(), None),
            (Row::Past(k), Data::History { commits, .. }) => { let p = commits.get(k); (p.map(|p| p.c.clone()), p.map(|p| p.f.clone())) }
            _ => return,
        };
        let Some(c) = c else { return };
        let items = menus::commit(&c, "", &Now::of(self.store.read(cx), &self.repo));
        let mut list = vec![w::MenuRow::title(c.subject.clone())];
        if let Some(f) = &f { let b = w::MenuRow::item("blame", "Blame at this commit").icon(IconName::User); list.push(if f.status == "deleted" { b.unavailable("The file is deleted there") } else { b }); }
        list.push(w::MenuRow::item("open", "Open the commit").icon(IconName::GitCommitHorizontal));
        list.extend(menus::rows(&items).into_iter().enumerate().map(|(i, r)| if i == 0 { r.sep() } else { r }));
        cx.defer(move |cx| w::open_menu(cx, place, list, opts, move |id, _, cx| {
            let _ = me.update(cx, |t, cx| match id.as_str() {
                "open" => cx.emit(Say::Commit(c.hash.clone())),
                "blame" => { let file = f.as_ref().map(|f| f.file.clone()).filter(|f| !f.is_empty()).unwrap_or_else(|| t.show.file().into()); t.go(Show::Blame { file, rev: c.hash.clone() }, cx) }
                i => if let Some(x) = i.parse::<usize>().ok().and_then(|i| items.get(i)) { cx.emit(Say::Do(x.act.clone())) },
            });
        }));
    }
    /// An end of the comparison: a branch, a remote's, a tag, or any name git knows.
    pub fn pick_end(&mut self, first: bool, keyboard: bool, cx: &mut Context<Self>) {
        let Show::Compare { from, to } = &self.show else { return };
        let cur = if first { from.clone() } else { to.clone() };
        let place = if first { self.spots.from.get() } else { self.spots.to.get() };
        let (at, me) = (self.at.clone(), cx.weak_entity());
        cx.defer(move |cx| asks::with_refs(&at, false, "compare", cx, move |_, r, cx| {
            let mut names: Vec<String> = vec![];
            let mut list: Vec<w::MenuRow> = vec![];
            let mut group = |title: &'static str, l: Vec<String>| {
                if l.is_empty() { return; }
                list.push(w::MenuRow::group(title));
                for n in l { list.push(w::MenuRow::item(names.len().to_string(), n.clone()).on(n == cur)); names.push(n); }
            };
            group("Branches", r.branches.iter().map(|b| b.name.clone()).collect());
            group("On the remotes", r.remotes.iter().flat_map(|m| &m.branches).map(|b| b.name.clone()).collect());
            group("Tags", r.tags.iter().map(|t| t.name.clone()).collect());
            list.push(w::MenuRow::item("other", "A hash or another name…").icon(IconName::GitCommitHorizontal).sep());
            let opener = if first { "compare-from" } else { "compare-to" };
            w::open_menu(cx, w::Placement::Below(place), list, w::MenuOpts { keyboard, opener: Some(opener.into()), ..Default::default() }, move |id, _, cx| {
                if let Some(n) = id.parse::<usize>().ok().and_then(|i| names.get(i)).cloned() { let _ = me.update(cx, |t, cx| t.end(first, n, cx)); return; }
                let q = asks::Question { title: if first { "Compare from" } else { "Compare with" }.into(), ok: "Compare".into(), fields: vec![asks::Field::text("ref", "A branch, a tag or a hash", &ref_label(&cur), "").mono()], form: true, ..Default::default() };
                let me = me.clone();
                asks::open(q, Rc::new(move |_, v, h, cx| { h.close(cx); let n = v.get("ref"); if !n.is_empty() { let _ = me.update(cx, |t, cx| t.end(first, n, cx)); } }), None, cx);
            });
        }));
    }

    /// The end a merge brings in: the one that is not the branch you are on; and why it cannot be done now, "" when it can.
    fn merge(&self, cx: &App) -> Option<(String, String, String)> {
        let Show::Compare { from, to } = &self.show else { return None };
        let n = Now::of(self.store.read(cx), &self.repo);
        let b = n.branch().to_string();
        if b.is_empty() || from.is_empty() || to.is_empty() { return None; }
        let m = if *from == b && *to != b { to } else if *to == b && *from != b { from } else { return None };
        let why = if !n.can(What::Write) { n.why(What::Write) } else {
            match self.data.as_deref() { Some(Data::Compare { n, .. }) if (if m == to { n.0 } else { n.1 }) == 0 => format!("{b} already has everything in {}", ref_label(m)), _ => String::new() }
        };
        Some((m.clone(), b, why))
    }
    fn go_merge(&self, cx: &mut Context<Self>) { if let Some((m, _, why)) = self.merge(cx) && why.is_empty() { let label = ref_label(&m); cx.emit(Say::Do(Do::Merge { from: m, label, into: None })); } }
    fn more_menu(&mut self, keyboard: bool, cx: &mut Context<Self>) {
        let place = w::Placement::BelowEnd(self.spots.more.get());
        let item = |id: &str, icon: IconName, l: String| w::MenuRow::item(id, l).icon(icon);
        let list = match &self.show {
            Show::Compare { to, .. } => {
                let swap = item("swap", IconName::ArrowLeftRight, "Swap them".into());
                let mut l = vec![if to.is_empty() { swap.unavailable("Choose what to compare with first") } else { swap }];
                if let Some((m, b, why)) = self.merge(cx) { let r = item("merge", IconName::GitMerge, format!("Merge {} into {b}…", ref_label(&m))); l.push(if why.is_empty() { r } else { r.unavailable(why) }); }
                l
            }
            _ => vec![item("open", IconName::File, "Open the file".into()), item("files", IconName::Folder, "Show in Files".into()), item("copy", IconName::Copy, "Copy the path".into()).sep()],
        };
        let me = cx.weak_entity();
        let f = super::acts::File { file: self.show.file().into(), ..Default::default() };
        let path = menus::path_of(&Now::of(self.store.read(cx), &self.repo), &f.file);
        cx.defer(move |cx| w::open_menu(cx, place, list, w::MenuOpts { keyboard, opener: Some("git-tool-more".into()), ..Default::default() }, move |id, _, cx| {
            let _ = me.update(cx, |t, cx| match id.as_str() {
                "swap" => t.swap(cx), "merge" => t.go_merge(cx),
                "open" => cx.emit(Say::Do(Do::OpenFile(f.clone()))), "files" => cx.emit(Say::Do(Do::ShowInFiles(f.clone()))),
                _ => cx.emit(Say::Do(Do::Copy { text: path.clone(), said: "Copied the path" })),
            });
        }));
    }

    // ── What is drawn ──
    fn field(&self, first: bool, cx: &mut Context<Self>) -> Div {
        let Show::Compare { from, to } = &self.show else { return div() };
        let v = if first { from } else { to };
        let refs = self.store.read(cx).refs(&self.repo).and_then(|r| r.held.clone());
        let label = if v.is_empty() { "Choose…".to_string() } else { ref_label(v) };
        let b = w::look(gpui_component::button::Button::new(if first { "compare-from" } else { "compare-to" }), w::Kind::Default).w_full().h(if self.narrow { T::H_CTL } else { S::END_H }).pl(T::S_3).pr(T::S_2).rounded(T::R_CTL)
            .tooltip(if v.is_empty() { "Choose".into() } else { label.clone() })
            .child(div().w_full().flex().items_center().gap(T::S_2).child(w::ico(ref_icon(v, refs.as_deref()), T::BTN_ICON).text_color(T::t3())).child(div().flex_1().min_w_0().truncate().text_size(T::TX).font_weight(T::W_400).child(label)).child(w::ico(Ico::ChevronDown, T::IC_CHEV).text_color(T::t3())))
            .on_click(cx.listener(move |t, _, window, cx| t.pick_end(first, window.last_input_was_keyboard(), cx)));
        spot(if first { &self.spots.from } else { &self.spots.to }, b).map(|d| if self.narrow { d.flex_1().min_w_0() } else { d.w(S::END_W).flex_shrink(1.).min_w_0() })
    }
    fn ends(&self, cx: &mut Context<Self>) -> Div {
        let none = matches!(&self.show, Show::Compare { to, .. } if to.is_empty());
        div().flex().items_center().gap(T::S_1).min_w_0().child(self.field(true, cx)).child(w::disabled(w::ico_button("compare-swap", Ico::Swap, "Swap them"), none).on_click(cx.listener(|t, _, _, cx| t.swap(cx)))).child(self.field(false, cx))
    }
    fn head(&self, cx: &mut Context<Self>) -> Div {
        let compare = matches!(self.show, Show::Compare { .. });
        let back = w::icon_button("git-tool-back", IconName::ArrowLeft, if compare && !self.narrow { "Back to the graph" } else { "Back" }).on_click(cx.listener(|_, _, _, cx| cx.emit(Say::Back)));
        let more = spot(&self.spots.more, w::icon_button("git-tool-more", IconName::Ellipsis, "More").on_click(cx.listener(|t, _, window, cx| t.more_menu(window.last_input_was_keyboard(), cx))));
        let (name, dir) = parts(self.show.file());
        let (name, dir) = (name.to_string(), dir.to_string());
        let rev = match &self.show { Show::Blame { rev, .. } if !rev.is_empty() => Some(ref_label(rev)), _ => None };
        let bar = div().flex().flex_none().items_center().gap(T::S_2).w_full().min_w_0().px(T::S_2).border_b_1().border_color(T::line()).text_size(T::TX).text_color(T::t1());
        let me = cx.weak_entity();
        let newest = move |_: &ClickEvent, _: &mut Window, cx: &mut App| { let _ = me.update(cx, |t, cx| { let file = t.show.file().to_string(); t.go(Show::Blame { file, rev: String::new() }, cx) }); };
        if self.narrow {
            let sub = rev.as_ref().map_or(dir, |r| format!("at {r}"));
            return bar.h(S::TOP).bg(T::bg1()).child(back).child(div().flex_1().min_w_0().flex().flex_col().child(div().truncate().font_weight(T::W_500).child(if compare { "Compare".to_string() } else { name }))
                    .when(!sub.is_empty(), |d| d.child(div().truncate().text_size(T::TX_META).text_color(T::t3()).child(sub))))
                .when(rev.is_some(), |d| d.child(w::icon_button("git-tool-newest", IconName::X, "Newest").on_click(newest))).child(more);
        }
        let bar = bar.h(S::SUB).bg(T::bg0()).child(back);
        if compare {
            let merge = self.merge(cx);
            return bar.child(div().flex_none().font_weight(T::W_500).child("Compare")).child(self.ends(cx)).child(div().flex_1().min_w_0())
                .when_some(merge, |d, (m, b, why)| d.when(!why.is_empty(), |d| d.child(div().min_w_0().truncate().text_size(T::TX_META).text_color(T::t3()).child(why.clone())))
                    .child(w::disabled(button("compare-merge", Face { icon: Some(Ico::GitMerge), words: format!("Merge {} into {b}…", ref_label(&m)).into(), max: Some(S::BRANCH_MAX), ..Default::default() }, w::Kind::Default), !why.is_empty()).on_click(cx.listener(|t, _, _, cx| t.go_merge(cx)))));
        }
        let me = cx.weak_entity();
        let blame = matches!(self.show, Show::Blame { .. });
        bar.child(div().min_w_0().truncate().font_weight(T::W_500).child(name)).child(div().min_w_0().truncate().text_size(T::TX_META).text_color(T::t3()).child(dir))
            .child(w::segmented("git-tool-view", &["History", "Blame"], blame as usize, move |i, _, cx| { let on = *i == 1; let _ = me.update(cx, |t, cx| t.view(on, cx)); }).flex_none().ml(T::S_2))
            .when_some(rev, |d, r| d.child(div().flex_none().flex().gap(T::S_1).ml(T::S_2).text_size(T::TX_META).text_color(T::t2()).child("At").child(div().font_family(T::MONO_DS).child(r)))
                .child(w::small_button("git-tool-newest", "Newest", None, w::Kind::Ghost).tooltip("Blame the file as it is now").on_click(newest)))
            .child(div().flex_1()).child(more)
    }
    /// Narrow: the ends, or the two views, across a row.
    fn under(&self, cx: &mut Context<Self>) -> Div {
        let row = div().flex_none().w_full().bg(T::bg1()).border_b_1().border_color(T::line());
        if matches!(self.show, Show::Compare { .. }) { return row.p(T::S_3).child(self.ends(cx)); }
        let blame = matches!(self.show, Show::Blame { .. });
        let item = |id: &'static str, l: &'static str, on: bool, cx: &mut Context<Self>| wide_seg(id, l, 0, blame == on).on_click(cx.listener(move |t, _, _, cx| t.view(on, cx)));
        row.p(T::S_2).child(w::seg::track().w_full().child(item("git-tool-history", "History", false, cx)).child(item("git-tool-blame", "Blame", true, cx)))
    }

    /// A commit's row: its words over who and when, and at its end `end`.
    fn past(&self, i: usize, c: &GraphRow, extra: Option<(&'static str, String)>, end: Div, sel: bool, keys: bool, cx: &mut Context<Self>) -> AnyElement {
        let tip = format!("{}, {}{}", c.short, long_time(&c.date), if c.author.is_empty() { String::new() } else { format!(", {}", c.author) });
        let narrow = self.narrow;
        let el = div().id(("git-tool-row", i)).relative().w_full().min_h(if narrow { S::PAST_NARROW } else { S::PAST }).py(T::S_1).px(T::S_3).flex().items_center().gap(T::S_3).cursor_pointer().text_size(T::TX).hover(|d| d.bg(T::bg2()))
            .map(|d| if narrow { d.border_b_1().border_color(T::line()) } else { d.rounded(T::R_CTL) })
            .when(sel, |d| d.bg(T::bg2()).child(sel_bar())).when(keys, |d| d.child(ring()))
            .child(div().flex_1().min_w_0().flex().flex_col().child(div().truncate().child(c.subject.clone()))
                .child(div().flex().min_w_0().text_size(T::TX_META).text_color(T::t2()).child(div().flex_none().child(format!("{}, {}", c.author, ago(&c.date))))
                    .children(extra.map(|(words, name)| div().flex().min_w_0().gap(T::S_1).child(div().flex_none().child(words)).child(div().min_w_0().truncate().font_family(T::MONO_DS).child(name))))))
            .child(end.flex_none())
            .on_click(cx.listener(move |t, _, window, cx| { window.focus(&t.focus, cx); t.press(i, window, cx) }))
            .on_mouse_down(MouseButton::Right, cx.listener(move |t, e: &MouseDownEvent, window, cx| { window.focus(&t.focus, cx); t.key = Some(i); cx.notify(); t.menu(i, w::Placement::At(e.position), false, cx) }));
        div().w_full().when(!narrow, |d| d.px(T::S_2)).child(w::tip(el, tip)).into_any_element()
    }
    fn item(&self, i: usize, keys: bool, cx: &mut Context<Self>) -> AnyElement {
        let (Some(r), Some(d)) = (self.rows.get(i).copied(), self.data.clone()) else { return div().into_any_element() };
        let keys = keys && self.key == Some(i);
        let quiet = |t: String| div().w_full().p(T::S_2).pl(T::S_4).text_size(T::TX_META).text_color(T::t3()).child(t).into_any_element();
        let next = |label: String, cx: &mut Context<Self>| div().w_full().p(T::S_2).child(if self.busy { w::busy("git-tool-next", label, w::Kind::Ghost, w::Ctl::Small).into_any_element() } else {
            w::small_button("git-tool-next", label, None, w::Kind::Ghost).when(keys, |b| b.border_color(T::accent())).on_click(cx.listener(|t, _, _, cx| t.more(cx))).into_any_element() }).into_any_element();
        match (&*d, r) {
            (Data::Compare { n, .. }, Row::Ends) => {
                let Show::Compare { from, to } = &self.show else { return div().into_any_element() };
                let (a, b) = (format!("Only in {}", ref_label(to)), format!("Only in {}", ref_label(from)));
                div().w_full().pt(T::S_2).px(T::S_3).pb(T::S_2).child(w::seg::track().w_full()
                    .child(wide_seg("compare-ahead", a, n.0, !self.behind).on_click(cx.listener(|t, _, _, cx| t.set_behind(false, cx))))
                    .child(wide_seg("compare-behind", b, n.1, self.behind).on_click(cx.listener(|t, _, _, cx| t.set_behind(true, cx))))).into_any_element()
            }
            (Data::Compare { ahead, behind, .. }, Row::Commit(k)) => {
                let Some(c) = (if self.behind { behind } else { ahead }).get(k).cloned() else { return div().into_any_element() };
                let end = div().text_size(T::TX_META).font_family(T::MONO_DS).text_color(T::t3()).child(c.short.clone());
                self.past(i, &c, None, end, false, keys, cx)
            }
            (_, Row::NoCommit) => { let Show::Compare { from, to } = &self.show else { return div().into_any_element() }; quiet(format!("No commit is only in {}", ref_label(if self.behind { from } else { to }))) }
            (_, Row::MoreCommits(n)) => quiet(format!("and {n} more, not shown")),
            (Data::Compare { files, files_n, .. }, Row::Files) => div().w_full().h(T::H_CTL).mt(T::S_2).px(T::S_4).when(self.narrow, |d| d.px(T::S_3)).flex().items_center().gap(T::S_2).text_size(T::TX_META).text_color(T::t2()).child("Files").child(div().flex_1().font_family(T::MONO_DS).text_color(T::t3()).child(files_n.to_string()))
                .child(plus(files.iter().map(|f| f.add).sum(), files.iter().map(|f| f.del).sum())).into_any_element(),
            (Data::Compare { files, .. }, Row::File(k)) => {
                let Some(f) = files.get(k) else { return div().into_any_element() };
                let el = file_row(("git-tool-row", i), f, !self.narrow && self.pick == Some(k), keys).on_click(cx.listener(move |t, _, window, cx| { window.focus(&t.focus, cx); t.press(i, window, cx) }));
                div().w_full().px(T::S_2).child(w::tip(el, format!("{}. {}", f.file, letter(&f.status).2))).into_any_element()
            }
            (_, Row::NoFile) => { let Show::Compare { to, .. } = &self.show else { return div().into_any_element() }; quiet(format!("{} changes no file since the two parted", ref_label(to))) }
            (_, Row::MoreFiles(n)) => quiet(format!("and {n} more files, not shown")),
            (Data::History { commits, .. }, Row::Past(k)) => {
                let Some(p) = commits.get(k) else { return div().into_any_element() };
                let extra = match &p.f.from { Some(from) if p.f.status == "renamed" => Some((", renamed from", from.clone())), _ if !p.f.file.is_empty() && p.f.file != self.show.file() => Some((", then named", p.f.file.clone())), _ => None };
                self.past(i, &p.c, extra, plus(p.f.add, p.f.del), !self.narrow && self.pick == Some(k), keys, cx)
            }
            (_, Row::Older) => next("Older commits".into(), cx),
            (Data::Blame { text, start, lines, .. }, Row::Next) => { let last = start + text.len() - 1; next(format!("Lines {} to {} of {lines}", last + 1, (*lines).min(last + LINES)), cx) }
            (Data::Blame { text, blocks, start, .. }, Row::Line(k, b)) => {
                let b = b.and_then(|b| blocks.get(b));
                let line = w::CodeLine::new(w::CodeKind::Same, vec![Some((start + k) as u32)], text[k].clone()).colors(vec![(0..text[k].len(), T::t1())]);
                let code = w::code_row(i, Rc::new(line), self.look(), &self.area);
                let cell = div().id(("git-tool-row", i)).flex_none().w(if self.narrow { S::BLAME_W_NARROW } else { S::BLAME_W }).flex().items_start().overflow_hidden().border_r_1().border_color(T::line()).text_size(T::TX_META).line_height(S::LINE).text_color(T::t3())
                    .map(|d| if self.narrow { d.gap(T::S_1).pl(T::S_3).pr(T::S_2) } else { d.gap(T::S_3).pl(T::S_4).pr(T::S_3) });
                let cell = match b {
                    None => cell.into_any_element(),
                    Some(b) => {
                        let (who, subject) = if b.mine { ("You", "Not committed yet") } else { (b.author.as_str(), b.subject.as_str()) };
                        let tip = if b.mine { subject.to_string() } else { format!("{}, {who}, {}: {subject}", b.short, long_time(&b.date)) };
                        w::tip(cell.relative().cursor_pointer().hover(|d| d.text_color(T::t1())).when(keys, |d| d.child(ring()))
                            .child(div().map(|d| if self.narrow { d.flex_1().min_w_0() } else { d.flex_none().w(S::BLAME_WHO) }).truncate().text_color(T::t2()).child(who.to_string()))
                            .when(!self.narrow, |d| d.child(div().flex_1().min_w_0().truncate().child(subject.to_string())))
                            .when(!b.mine, |d| d.child(div().flex_none().child(ago(&b.date))))
                            .on_click(cx.listener(move |t, _, window, cx| { window.focus(&t.focus, cx); t.press(i, window, cx) }))
                            .on_mouse_down(MouseButton::Right, cx.listener(move |t, e: &MouseDownEvent, window, cx| { window.focus(&t.focus, cx); t.key = Some(i); cx.notify(); t.menu(i, w::Placement::At(e.position), false, cx) })), tip).into_any_element()
                    }
                };
                div().w_full().relative().flex().items_stretch().child(cell).child(div().flex_1().min_w_0().child(code)).when(b.is_some() && k > 0, |d| d.child(div().absolute().top_0().left_0().right_0().h(px(1.)).bg(T::line()))).into_any_element()
            }
            _ => div().into_any_element(),
        }
    }
    fn look(&self) -> w::CodeLook { let last = match self.data.as_deref() { Some(Data::Blame { start, text, .. }) => start + text.len(), _ => 1 }; w::CodeLook { digits: last.to_string().len(), pane: !self.narrow, compact: self.narrow } }

    fn rows_el(&self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let (what, reading) = match self.show { Show::Compare { .. } => ("the comparison", "Comparing"), Show::History { .. } => ("the history", "Reading the history"), Show::Blame { .. } => ("who changed each line", "Reading who changed each line") };
        if matches!(&self.show, Show::Compare { from, to } if from.is_empty() || to.is_empty()) { return empty(Ico::GitCompare, "Choose what to compare", "Two branches, tags or commits: what each has that the other does not, and what changed.").into_any_element(); }
        if let Some(e) = &self.error { return failed("git-tool-retry", what, e, cx.listener(|t, _, _, cx| t.read(false, cx))); }
        match self.data.as_deref() {
            None => return branches::reading(reading).into_any_element(),
            Some(Data::History { commits, .. }) if commits.is_empty() => return empty(Ico::History, "No commit has this file yet", "Its history starts with the first commit that has it.").into_any_element(),
            Some(Data::Blame { text, .. }) if text.is_empty() => return empty(Ico::File, "The file is empty", "").into_any_element(),
            _ => {}
        }
        let keys = self.focus.is_focused(window) && window.last_input_was_keyboard();
        let me = cx.weak_entity();
        let l = list(self.list.clone(), move |i, _, cx| me.update(cx, |v, cx| v.item(i, keys, cx)).unwrap_or_else(|_| div().into_any_element())).size_full();
        let view = f32::from(self.list.viewport_bounds().size.height);
        let (max, off) = (f32::from(self.list.max_offset_for_scrollbar().y), -f32::from(self.list.scroll_px_offset_for_scrollbar().y));
        let (state, me) = (self.list.clone(), cx.weak_entity());
        let bar = w::scrollbar(SharedString::from(format!("git-tool-bar-{}", cx.entity_id())), true, view, view + max, off, px(0.), window, cx, move |to, _, cx| {
            state.set_offset_from_scrollbar(point(px(0.), px(-to)));
            let _ = me.update(cx, |_, cx| cx.notify());
        });
        let l = match self.data.as_deref() {
            Some(Data::Blame { text, .. }) => {
                let t = text.clone();
                let long = text.iter().map(|l| l.chars().count()).max().unwrap_or(0);
                w::code_area(&self.area, self.rows.len(), move |_, i| t.get(i).map(|t| Rc::new(w::CodeLine::new(w::CodeKind::Same, vec![], t.clone())))).fill().scroller(w::Scroller::List(self.list.clone())).longest(self.look(), long).child(l).into_any_element()
            }
            _ => div().size_full().py(T::S_1).child(l).into_any_element(),
        };
        div().relative().flex_1().min_h_0().w_full().flex().child(l).children(bar).into_any_element()
    }

    pub fn props(&self, cx: &App) -> Value {
        let (kind, extra) = match &self.show { Show::Compare { from, to } => ("compare", json!([from, to])), Show::History { file } => ("history", json!([file])), Show::Blame { file, rev } => ("blame", json!([file, rev])) };
        let data = match self.data.as_deref() {
            None => Value::Null,
            Some(Data::Compare { ahead, behind, n, files, .. }) => json!({ "ahead": ahead.iter().map(|c| c.subject.clone()).collect::<Vec<_>>(), "behind": behind.iter().map(|c| c.subject.clone()).collect::<Vec<_>>(), "counts": [n.0, n.1], "files": files.iter().map(|f| f.file.clone()).collect::<Vec<_>>() }),
            Some(Data::History { commits, cursor }) => json!({ "commits": commits.iter().map(|p| p.c.subject.clone()).collect::<Vec<_>>(), "more": !cursor.is_empty() }),
            Some(Data::Blame { text, blocks, lines, .. }) => json!({ "lines": lines, "shown": text.len(), "blocks": blocks.iter().map(|b| json!([b.start, b.count, if b.mine { "You" } else { b.author.as_str() }, b.subject])).collect::<Vec<_>>() }),
        };
        json!({ "kind": kind, "of": extra, "data": data, "error": self.error.as_ref().map(|e| e.error.clone()), "narrow": self.narrow, "over": self.over, "pick": self.picked(), "behind": self.behind, "merge": self.merge(cx).map(|m| json!([m.0, m.2])), "diff": self.pane.as_ref().map(|p| p.0.read(cx).props(cx)) })
    }
}

/// One of two across a row, its count after its words.
fn wide_seg(id: &'static str, label: impl Into<SharedString>, n: usize, on: bool) -> Stateful<Div> {
    let l: SharedString = label.into();
    w::seg::look(div().id(id), on).flex_1().min_w_0().cursor_pointer().tab_index(0).role(Role::Tab).aria_label(l.clone()).focus_visible(|s| s.border_1().border_color(T::accent())).child(div().min_w_0().truncate().child(l))
        .when(n > 0, |d| d.child(div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(n.to_string())))
}

impl Render for ToolView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-tool");
        let full = || StyleRefinement::default().size_full();
        let root = div().id("git-tool").track_focus(&self.focus).on_key_down(cx.listener(Self::on_key)).size_full().min_w_0().flex().flex_col().bg(if self.narrow { T::bg1() } else { T::bg0() }).text_color(T::t1());
        if self.over && let Some((p, _)) = &self.pane { return root.child(AnyView::from(p.clone()).cached(full())); }
        let root = root.child(self.head(cx)).when(self.narrow, |d| d.child(self.under(cx)));
        let rows = self.rows_el(window, cx);
        let ends = matches!(&self.show, Show::Compare { from, to } if !from.is_empty() && !to.is_empty());
        let two = !self.narrow && (ends || matches!(self.show, Show::History { .. })) && self.error.is_none();
        if !two {
            let foot = self.merge(cx).filter(|_| self.narrow && ends).map(|(_, b, why)| div().flex_none().w_full().pt(T::S_2).px(T::S_3).pb(T::S_3).border_t_1().border_color(T::line()).bg(T::bg1()).when(!why.is_empty(), |d| d.child(div().mb(T::S_1).text_center().text_size(T::TX_META).text_color(T::t3()).child(why.clone())))
                .child(w::disabled(button("compare-merge", Face { icon: Some(Ico::GitMerge), words: format!("Merge into {b}…").into(), ..Default::default() }, w::Kind::Default), !why.is_empty()).w_full().h(T::H_FIELD).on_click(cx.listener(|t, _, _, cx| t.go_merge(cx)))));
            return root.child(div().flex_1().min_h_0().w_full().flex().flex_col().child(rows)).children(foot);
        }
        let right = match &self.pane {
            Some((p, _)) => AnyView::from(p.clone()).cached(full()).into_any_element(),
            None => div().size_full().flex().flex_col().when(self.data.is_some(), |d| d.child(empty(Ico::GitCompare, if ends { "Choose a file" } else { "Choose a commit" }, ""))).into_any_element(),
        };
        let width = keep::entity(cx).read(cx).list(false).unwrap_or(S::LIST);
        let me = cx.weak_entity();
        root.child(div().flex_1().min_h_0().w_full().flex().child(w::split_pane("git-tool-split", width, move |_, _| div().size_full().flex().flex_col().child(rows), move |_, _| right, move |x, _, cx| { keep::set_list(false, x, cx); let _ = me.update(cx, |_, cx| cx.notify()); }).first(S::LIST).min(S::LIST_MIN).name("Resize the list").into_any_element()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::{diff::web::fixture, store::{tests::filled, wired, Caps}};
    use core::prelude::v1::test;
    use std::cell::RefCell;

    #[test]
    fn the_rows_of_each() {
        let c = Show::Compare { from: "feature/old".into(), to: "dev".into() };
        let d = Data::read(&c, &fixture("compare"));
        let Data::Compare { n, files, ahead, behind, .. } = &d else { panic!() };
        let r = rows(&d, false);
        assert_eq!((r[0], r[1], r.iter().filter(|r| matches!(r, Row::Commit(_))).count(), r.iter().filter(|r| matches!(r, Row::File(_))).count()), (Row::Ends, Row::Commit(0), ahead.len(), files.len()));
        assert_eq!(rows(&d, true).iter().filter(|r| matches!(r, Row::Commit(_))).count(), behind.len());
        assert!(n.0 >= ahead.len());
        let none = Data::Compare { base: String::new(), ahead: vec![], behind: vec![], n: (0, 0), files: vec![], files_n: 0 };
        assert_eq!(rows(&none, false), [Row::Ends, Row::NoCommit, Row::Files, Row::NoFile]);

        let h = Data::read(&Show::History { file: "src/signin.js".into() }, &fixture("file-history"));
        assert_eq!(rows(&h, false), [Row::Past(0), Row::Past(1), Row::Past(2)]);

        let b = Data::read(&Show::Blame { file: "src/a.js".into(), rev: String::new() }, &fixture("blame"));
        let r = rows(&b, false);
        assert_eq!(r[..4], [Row::Line(0, Some(0)), Row::Line(1, Some(1)), Row::Line(2, Some(2)), Row::Line(3, None)]);
        assert_eq!(r.last(), Some(&Row::Next), "there are 42 lines, 14 are here");
        // The next page goes under it, its first line saying whose it is.
        let mut all = b.clone();
        all.add(Data::Blame { text: Rc::new(vec!["x".into(); 28]), blocks: vec![Block { start: 15, count: 28, hash: "h".into(), short: "h".into(), author: "A".into(), date: String::new(), subject: "S".into(), mine: false, before: None }], start: 15, lines: 42 });
        let r = rows(&all, false);
        assert_eq!((r.len(), r[14]), (42, Row::Line(14, Some(5))));
        assert!(all.has(&b), "the first page again changes nothing");
    }

    #[test]
    fn an_end_and_its_icon() {
        let h = "5643f245a82f47b0d00902577f17e4ee14269fc7";
        assert_eq!((ref_label(h).as_str(), ref_label("feature/x").as_str()), ("5643f24", "feature/x"));
        let r = Refs::read(&fixture("refs"));
        assert_eq!([h, "dev", "origin/dev", &r.tags[0].name].map(|v| ref_icon(v, Some(&r))), [Ico::GitCommit, Ico::GitBranch, Ico::Cloud, Ico::Tag]);
    }

    struct Win(Entity<ToolView>);
    impl Render for Win { fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size_full().child(self.0.clone()) } }
    fn window<'a>(show: Show, narrow: bool, cx: &'a mut TestAppContext) -> (Entity<ToolView>, Rc<RefCell<Vec<Say>>>, &'a mut VisualTestContext) {
        wired::start();
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); w::init(cx); crundi_shell::init(cx); });
        let store = cx.update(|cx| cx.new(|_| filled(json!([]), |_| {})));
        let at = At { store, repo: String::new(), place: Default::default(), pass: Rc::new(|_, _, _| {}), failed: Some(Rc::new(|_, _| {})), shows: Rc::new(|_| true) };
        let said: Rc<RefCell<Vec<Say>>> = Rc::default();
        let (win, cx) = cx.add_window_view(|_, cx| Win(cx.new(|cx| ToolView::new(at, show, narrow, cx))));
        let t = win.read_with(cx, |w, _| w.0.clone());
        let s = said.clone();
        cx.update(|_, cx| cx.subscribe(&t, move |_, e: &Say, _| s.borrow_mut().push(e.clone())).detach());
        cx.simulate_resize(size(px(1000.), px(600.)));
        cx.run_until_parked();
        (t, said, cx)
    }
    fn answer(what: &str, r: Value, cx: &mut VisualTestContext) { cx.run_until_parked(); cx.update(|_, cx| wired::answer(what, Caps { repos: true, graph: true, commit_act: true }, Some(Ok(r)), cx)); cx.run_until_parked(); }
    fn props(t: &Entity<ToolView>, cx: &mut VisualTestContext) -> Value { cx.run_until_parked(); t.read_with(cx, |t, cx| t.props(cx)) }

    /// Wide, the first file's diff is beside the list; a late answer of an end that was changed is dropped; the ends swap.
    #[gpui::test]
    fn a_comparison(cx: &mut TestAppContext) {
        let (t, said, cx) = window(Show::Compare { from: "dev".into(), to: "fix/login".into() }, false, cx);
        t.update(cx, |t, cx| t.swap(cx));
        cx.run_until_parked();
        let mut late = fixture("compare");
        late["files"] = json!([]);
        answer("/compare?", late, cx);
        assert_eq!(props(&t, cx)["data"], Value::Null, "that was of the ends as they were");
        answer("/compare?", fixture("compare"), cx);
        let v = props(&t, cx);
        assert_eq!((&v["of"], &v["pick"], &v["diff"]["file"]), (&json!(["fix/login", "dev"]), &v["data"]["files"][0], &v["data"]["files"][0]));
        assert!(v["diff"]["of"].as_str().unwrap().starts_with("range:1c88a99..dev"));
        // (It is the one that is not checked out that comes in.)
        assert_eq!(v["merge"][0], "fix/login");
        t.update_in(cx, |t, window, cx| { t.focus.clone().focus(window, cx); t.press(1, window, cx) });
        assert_eq!(*said.borrow(), [Say::Commit("ad5ed500ec5ca3dd330eb5555b18b264c9943d0d".into())]);
    }

    /// Narrow, a commit's diff is over the list and its way back leads to the list, then out.
    #[gpui::test]
    fn a_history_where_it_is_narrow(cx: &mut TestAppContext) {
        let (t, _, cx) = window(Show::History { file: "src/signin.js".into() }, true, cx);
        answer("/file-history?", fixture("file-history"), cx);
        assert_eq!(props(&t, cx)["diff"], Value::Null, "nothing is read before it is asked for");
        t.update_in(cx, |t, window, cx| t.press(2, window, cx));
        let v = props(&t, cx);
        assert_eq!((&v["over"], &v["diff"]["file"]), (&json!(true), &json!("src/login.js")), "what it was called then");
        assert!(t.update(cx, |t, cx| t.back(cx)) && !t.update(cx, |t, cx| t.back(cx)));
        t.update(cx, |t, cx| t.view(true, cx));
        answer("/blame?", fixture("blame"), cx);
        assert_eq!(props(&t, cx)["data"]["blocks"][1], json!([2, 1, "You", ""]));
    }
}
