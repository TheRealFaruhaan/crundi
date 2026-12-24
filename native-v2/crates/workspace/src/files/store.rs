//! What Files holds of a project (docs/build/redesign-8-4a.md 3.2, `FilesStore`): the folder on show, the folders
//! unfolded in the tree, the search, the rows made from them (once, when one of them changes), which rows are chosen
//! and what waits to be put somewhere. What goes up and comes down is transfers.rs's, on the same store.
//!
//! It tells each part of the screen apart (`Part`), so that a chosen row draws the list and its foot, and a byte
//! uploaded only the foot. A same answer from the server tells nobody. Nothing here is on a clock.

use super::*;
use crundi_core::{api::ApiError, files as rules};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::rc::Rc;

/// What changed.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Part { Folder, Choice, Transfers }

#[derive(Clone, Debug, PartialEq)]
pub struct Entry { pub name: String, pub path: String, pub is_dir: bool, pub size: i64, /** A search's: its folder, from the project's. */ pub dir: String }

impl Entry {
    fn of(v: &Value) -> Entry {
        let rel = s(v, "rel");
        Entry { name: s(v, "name"), path: s(v, "path"), is_dir: s(v, "type") == "dir", size: v.get("size").and_then(|n| n.as_i64()).unwrap_or(-1), dir: rel.rfind('/').map(|i| rel[..i].to_string()).unwrap_or_default() }
    }
}

/// The folder on show, as the server said it.
#[derive(Clone, Debug, PartialEq)]
pub struct Dir { pub path: String, pub root: String, pub parent: Option<String>, pub inside: bool, pub entries: Vec<Entry>, pub crumbs: Vec<rules::Crumb>, /** The file manager of a server that runs here. */ pub manager: Option<String> }

/// What is in a folder unfolded in the tree, or why it could not be read.
#[derive(Clone, Debug, PartialEq)]
pub enum Kid { Has(Vec<Entry>), Failed(String) }

#[derive(Clone, Debug, PartialEq)]
pub struct Found { pub q: String, pub entries: Vec<Entry>, pub more: bool, pub ignored: bool, pub err: Option<w::LoadError> }

/// A row of the list or the tree.
#[derive(Clone, Debug, PartialEq)]
pub enum Row { Up(String), Entry { e: Entry, level: usize, open: bool }, Note { text: String, level: usize } }

impl Row {
    pub fn path(&self) -> Option<&str> { match self { Row::Up(p) => Some(p), Row::Entry { e, .. } => Some(&e.path), Row::Note { .. } => None } }
    pub fn entry(&self) -> Option<&Entry> { match self { Row::Entry { e, .. } => Some(e), _ => None } }
    fn level(&self) -> usize { match self { Row::Entry { level, .. } | Row::Note { level, .. } => *level, Row::Up(_) => 0 } }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Clip { pub cut: bool, pub project: String, pub paths: Vec<String> }

/// What Files showed of a project left: its folder, what was unfolded in it and where the keys were.
pub struct Place { dir: Option<Dir>, kids: HashMap<String, Kid>, open: BTreeMap<String, String>, cur: String, file: bool }

/// A request's failure: its status (0: no answer) and its words.
pub type Refused = (u16, String);

pub fn refused(e: ApiError) -> Refused {
    match e { ApiError::Status(c, m) => (c, m), ApiError::SignedOut => (401, "your sign-in ended".into()), e => (0, e.to_string()) }
}

/// Node's own words for the two refusals a disk gives, as a person would say them.
pub fn plain(words: &str, path: &str) -> String {
    let at = rules::norm(path);
    let at = if at.is_empty() { String::new() } else { format!(": {at}") };
    if words.starts_with("EACCES") || words.starts_with("EPERM") { format!("Permission denied{at}") } else if words.starts_with("ENOENT") { format!("It is not there{at}") } else { words.to_string() }
}

/// An answer: `ok` true, or why not.
pub fn answered(r: Result<Value, ApiError>) -> Result<Value, Refused> {
    match r { Ok(v) if v.get("ok").is_some_and(truthy) => Ok(v), Ok(v) => Err((200, s(&v, "error"))), Err(e) => Err(refused(e)) }
}

/// A route this server does not have (its catch-all's words).
pub fn missing(e: &Refused) -> bool { e.0 == 404 && (e.1.is_empty() || e.1 == "Not found") }

pub fn plural(n: usize, one: &str) -> String { format!("{n} {one}{}", if n == 1 { "" } else { "s" }) }

/// The first three, and how many more.
pub fn few(l: &[String]) -> String { format!("{}{}", l.iter().take(3).cloned().collect::<Vec<_>>().join(". "), if l.len() > 3 { format!(". And {} more", l.len() - 3) } else { String::new() }) }

pub struct FilesStore {
    pub project: String,
    /// It follows the project open in the main window (the tab's); a panel's
    /// stays with its own (redesign-8-windows 6.1).
    pub follows: bool,
    /// The project's folder, as the client's own list has it (the server's own once it answered).
    root: String,
    /// The screen is wide enough for a file beside the list (view.rs says it), and the tree is asked for.
    pub wide: bool,
    pub as_tree: bool,
    /// One place at a time in a narrow screen: the file, or the list.
    pub file_side: bool,
    pub dir: Option<Dir>,
    /// The folder asked for and not answered yet; each ask's number.
    asking: Option<String>,
    seq: u64,
    pub busy: bool,
    /// The folder asked for could not be read: which, and why.
    pub lost: Option<(String, w::LoadError)>,
    /// The folder on show, asked again, could not be read.
    pub stale: Option<String>,
    pub kids: HashMap<String, Kid>,
    pub open: BTreeMap<String, String>,
    pub q: String,
    q_turn: u64,
    pub found: Option<Found>,
    pub rows: Rc<Vec<Row>>,
    pub sel: Vec<String>,
    on: HashSet<String>,
    /// Several are being chosen (Select, Ctrl): an empty choice stays one.
    pub pick: bool,
    anchor: String,
    pub cur: String,
    pub clip: Option<Clip>,
    pub ups: Vec<transfers::Up>,
    pub upping: bool,
    pub downs: Vec<transfers::Down>,
    pub downing: bool,
    pub n: u64,
}

impl EventEmitter<Part> for FilesStore {}

/// The store, for what comes from outside a view (a dialog's answer, a menu's pick).
pub fn store(cx: &App) -> Option<Entity<FilesStore>> { super::on_screen(cx).map(|v| v.read(cx).store.clone()) }
/// Every Files store of a project (the tab's when it shows it, and its panel's).
pub fn stores_of(project: &str, cx: &App) -> Vec<Entity<FilesStore>> { super::all(cx).into_iter().map(|v| v.read(cx).store.clone()).filter(|s| s.read(cx).project == project).collect() }

impl FilesStore {
    pub fn new(project: String) -> Self {
        FilesStore {
            project, follows: true, root: String::new(), wide: false, as_tree: super::prefs::view() != "list", file_side: false, dir: None, asking: None, seq: 0, busy: false, lost: None, stale: None, kids: HashMap::new(), open: BTreeMap::new(),
            q: String::new(), q_turn: 0, found: None, rows: Rc::new(vec![]), sel: vec![], on: HashSet::new(), pick: false, anchor: String::new(), cur: String::new(), clip: None, ups: vec![], upping: false, downs: vec![], downing: false, n: 0,
        }
    }

    // ─── What is so now ───

    pub fn root(&self) -> &str { self.dir.as_ref().map(|d| d.root.as_str()).filter(|r| !r.is_empty()).unwrap_or(&self.root) }
    pub fn inside(&self) -> bool { self.dir.as_ref().is_some_and(|d| d.inside) }
    /// A tree beside the open files: not while a search is on show, nor in a narrow screen.
    pub fn tree(&self) -> bool { self.wide && self.as_tree && self.found.is_none() }
    pub fn is_on(&self, path: &str) -> bool { self.on.contains(path) }
    pub fn is_cut(&self, path: &str) -> bool { self.clip.as_ref().is_some_and(|c| c.cut && c.project == self.project && c.paths.iter().any(|p| rules::under(p, path))) }
    pub fn clip_here(&self) -> Option<&Clip> { self.clip.as_ref().filter(|c| c.project == self.project && !c.paths.is_empty()) }
    pub fn chosen(&self) -> Vec<Entry> { self.rows.iter().filter_map(Row::entry).filter(|e| self.on.contains(&e.path)).cloned().collect() }
    pub fn all_on(&self) -> bool { let n = self.rows.iter().filter(|r| r.entry().is_some()).count(); n > 0 && self.sel.len() >= n }
    pub fn said(&self, dir: &str) -> String { rules::said_folder(self.root(), dir) }
    pub fn entry(&self, path: &str) -> Option<Entry> { self.rows.iter().filter_map(Row::entry).find(|e| e.path == path).cloned() }
    /// The names in a folder that is on show or unfolded.
    pub fn names_in(&self, dir: &str) -> Vec<String> {
        let l = match &self.dir { Some(d) if rules::same(&d.path, dir) => Some(&d.entries), _ => match self.kids.get(&rules::norm(dir)) { Some(Kid::Has(l)) => Some(l), _ => None } };
        l.map(|l| l.iter().map(|e| e.name.clone()).collect()).unwrap_or_default()
    }
    /// Where New file, Upload and Paste put things: the folder on show; in a tree the chosen folder, or the chosen file's.
    pub fn target(&self) -> String {
        let Some(d) = &self.dir else { return String::new() };
        if self.tree() && self.sel.len() == 1 { if let Some(e) = self.entry(&self.sel[0]) { return if e.is_dir { e.path } else { rules::parent_of(&e.path).to_string() }; } }
        d.path.clone()
    }
    /// What an act on a row is about: the chosen rows when it is one of several, else that row.
    pub fn acting(&self, path: &str) -> Vec<Entry> { if self.sel.len() > 1 && self.on.contains(path) { self.chosen() } else { self.entry(path).into_iter().collect() } }

    // ─── The rows ───

    fn rows_now(&self) -> Vec<Row> {
        let mut out = vec![];
        if let Some((lost, _)) = &self.lost {
            let above = rules::parent_of(lost);
            if !above.is_empty() && above != lost { out.push(Row::Up(above.into())); }
            return out;
        }
        let Some(d) = &self.dir else { return out };
        if let Some(f) = &self.found { return f.entries.iter().map(|e| Row::Entry { e: e.clone(), level: 0, open: false }).collect(); }
        if self.tree() { self.walk(&d.entries, 0, &mut out); return out; }
        if let Some(p) = &d.parent { out.push(Row::Up(p.clone())); }
        out.extend(d.entries.iter().map(|e| Row::Entry { e: Entry { dir: String::new(), ..e.clone() }, level: 0, open: false }));
        out
    }

    fn walk(&self, list: &[Entry], level: usize, out: &mut Vec<Row>) {
        for e in list {
            let k = rules::norm(&e.path);
            let open = e.is_dir && self.open.contains_key(&k);
            out.push(Row::Entry { e: e.clone(), level, open });
            // (A link that goes round in a circle has a longer path each time: the open folders end it.)
            if open {
                match self.kids.get(&k) {
                    Some(Kid::Failed(why)) => out.push(Row::Note { text: why.clone(), level: level + 1 }),
                    Some(Kid::Has(l)) if l.is_empty() => out.push(Row::Note { text: "Empty".into(), level: level + 1 }),
                    Some(Kid::Has(l)) => self.walk(l, level + 1, out),
                    None => {}
                }
            }
        }
    }

    /// The rows again, after what they are made of changed.
    pub fn derive(&mut self, cx: &mut Context<Self>) {
        let rows = self.rows_now();
        let paths: HashSet<&str> = rows.iter().filter_map(Row::path).collect();
        if !paths.contains(self.cur.as_str()) { self.cur = self.sel.first().filter(|p| paths.contains(p.as_str())).cloned().or_else(|| rows.iter().find_map(|r| r.path().map(String::from))).unwrap_or_default(); }
        if *self.rows != rows { self.rows = Rc::new(rows); }
        cx.emit(Part::Folder);
        cx.notify();
    }

    // ─── Folders ───

    /// The project's own folder path, as the client's list has it.
    fn take_project(&mut self, cx: &App) {
        if self.follows { self.project = crundi_shell::project(cx); }
        self.root = wins::root_of(&self.project, cx);
    }

    /// The project changed (redesign-8-2.md 7.4): the folder of the one left is put away, the new one's drawn at once as
    /// it was, then read again. What goes up and comes down goes on: it has its own project.
    /// A panel's store is its own project's: it stays.
    pub fn switched(&mut self, kept: &crundi_shell::keep::Kept<Place>, cx: &mut Context<Self>) {
        if !self.follows { return; }
        let left = std::mem::take(&mut self.project);
        if !left.is_empty() && self.dir.is_some() { kept.put(&left, Place { dir: self.dir.take(), kids: std::mem::take(&mut self.kids), open: std::mem::take(&mut self.open), cur: std::mem::take(&mut self.cur), file: self.file_side }); }
        self.clear(cx);
        if let Some(p) = kept.take(&self.project) { (self.dir, self.kids, self.open, self.cur, self.file_side) = (p.dir, p.kids, p.open, p.cur, p.file); }
        self.derive(cx);
        cx.emit(Part::Choice);
        cx.emit(Part::Transfers);
    }

    pub fn clear(&mut self, cx: &mut Context<Self>) {
        self.take_project(cx);
        (self.dir, self.asking, self.lost, self.stale, self.found) = (None, None, None, None, None);
        self.kids.clear(); self.open.clear(); self.q.clear(); self.cur.clear(); self.anchor.clear();
        self.seq += 1; self.q_turn += 1; self.busy = false; self.file_side = false;
        self.set_choice(vec![], false);
        self.derive(cx);
    }

    /// Shown, or Refresh: the folder on show is read again, the search too, and the file on show looked at.
    pub fn refresh(&mut self, cx: &mut Context<Self>) {
        if (self.follows && self.project != crundi_shell::project(cx)) || self.root.is_empty() { self.take_project(cx); }
        if self.project.is_empty() { return self.derive(cx); }
        if self.found.is_some() { self.run_search(cx); }
        // Asked for already and not answered yet: once is enough.
        let p = self.asking.clone().unwrap_or_else(|| self.dir.as_ref().map(|d| d.path.clone()).unwrap_or_default());
        if self.asking.is_none() || self.asking.as_ref() != Some(&p) || self.dir.is_none() { self.load(p, cx); }
    }

    /// To a folder: the search and the choice go.
    pub fn go(&mut self, path: String, cx: &mut Context<Self>) {
        self.drop_search();
        self.set_choice(vec![], false);
        self.file_side = false;
        self.busy = true;
        self.load(path, cx);
        cx.emit(Part::Choice);
        cx.emit(Part::Folder);
    }
    pub fn up(&mut self, cx: &mut Context<Self>) { if let Some(p) = self.dir.as_ref().and_then(|d| d.parent.clone()) { self.go(p, cx); } }

    /// GET /api/files/list. The folder asked for last is shown, whichever answers last.
    pub fn load(&mut self, path: String, cx: &mut Context<Self>) {
        let Some(api) = crundi_shell::api(cx) else { return };
        self.seq += 1;
        let (seq, project) = (self.seq, self.project.clone());
        self.asking = Some(path.clone());
        let url = format!("/api/files/list?project={}&dir={}", crate::enc(&project), crate::enc(&path));
        let me = cx.entity().downgrade();
        crundi_shell::run(cx, move || api.get(&url), move |r, cx| {
            if matches!(r, Err(ApiError::SignedOut)) { return crate::signed_out(cx); }
            let _ = me.update(cx, |f, cx| if f.seq == seq && f.project == project { f.loaded(path, answered(r), cx) });
        });
    }

    /// The answer. The same as what is on show tells nobody.
    pub(super) fn loaded(&mut self, path: String, r: Result<Value, Refused>, cx: &mut Context<Self>) {
        self.asking = None;
        let was_busy = std::mem::take(&mut self.busy);
        let v = match r {
            Ok(v) => v,
            Err(e) => {
                let why = match plain(&e.1, &path) { w if w.is_empty() => "It could not be read".to_string(), w => w };
                // The folder on show, asked again: what is there stays, and it is said over it.
                let again = self.lost.is_none() && self.dir.as_ref().is_some_and(|d| path.is_empty() || rules::same(&d.path, &path));
                if again { if self.stale.as_ref() != Some(&why) || was_busy { self.stale = Some(why); self.derive(cx); } return; }
                self.stale = None;
                self.lost = Some((if path.is_empty() { self.root().to_string() } else { path }, if missing(&e) { w::LoadError::Missing } else { w::LoadError::Said(why.into()) }));
                return self.derive(cx);
            }
        };
        let confined = crundi_shell::stores(cx).projects.read(cx).collaborator();
        let (here, root) = (s(&v, "path"), s(&v, "root"));
        let list = |k: &str| v.get(k).and_then(|e| e.as_array()).cloned().unwrap_or_default();
        let dir = Dir {
            // Who works in their own copy never leaves it.
            parent: v.get("parent").and_then(|p| p.as_str()).filter(|p| !p.is_empty() && !(confined && rules::same(&here, &root))).map(String::from),
            inside: v.get("inside").is_none_or(truthy), entries: list("entries").iter().map(Entry::of).collect(),
            crumbs: list("crumbs").iter().map(|c| rules::Crumb { name: s(c, "name"), path: s(c, "path") }).collect(),
            manager: v.pointer("/localShell/fileManager").and_then(|m| m.as_str()).map(String::from), path: here, root,
        };
        if v.get("fellBack").is_some_and(truthy) { let b = base_name(&dir.path); toast(cx, format!("That folder no longer exists. Showing {} instead", if b.is_empty() { &dir.path } else { &b }), w::Toast::Info); }
        let moved = self.dir.as_ref().is_none_or(|d| !rules::same(&d.path, &dir.path));
        let same = self.dir.as_ref() == Some(&dir) && self.lost.is_none() && self.stale.is_none() && !was_busy;
        if moved { let here = dir.path.clone(); let sel = std::mem::take(&mut self.sel).into_iter().filter(|p| rules::under(&here, p)).collect(); self.set_choice(sel, false); }
        (self.lost, self.stale, self.dir) = (None, None, Some(dir));
        if !same { self.derive(cx); if moved { cx.emit(Part::Choice); } }
        if self.tree() { self.load_kids(cx); }
    }

    /// The folders unfolded in the tree, each asked again; one that is gone folds.
    pub fn load_kids(&mut self, cx: &mut Context<Self>) {
        let Some(here) = self.dir.as_ref().map(|d| d.path.clone()) else { return };
        for p in self.open.values().filter(|p| rules::under(&here, p)).cloned().collect::<Vec<_>>() { self.kid(p, cx); }
    }

    fn kid(&mut self, path: String, cx: &mut Context<Self>) {
        let Some(api) = crundi_shell::api(cx) else { return };
        let (seq, project, k) = (self.seq, self.project.clone(), rules::norm(&path));
        let url = format!("/api/files/list?project={}&dir={}", crate::enc(&project), crate::enc(&path));
        let me = cx.entity().downgrade();
        crundi_shell::run(cx, move || api.get(&url), move |r, cx| {
            if matches!(r, Err(ApiError::SignedOut)) { return crate::signed_out(cx); }
            let _ = me.update(cx, |f, cx| if f.seq == seq && f.project == project && f.open.contains_key(&k) { f.kid_loaded(k, path, answered(r), cx) });
        });
    }

    pub(super) fn kid_loaded(&mut self, k: String, path: String, r: Result<Value, Refused>, cx: &mut Context<Self>) {
        let kid = match r {
            Ok(v) if v.get("fellBack").is_some_and(truthy) => { self.open.remove(&k); self.kids.remove(&k); return self.derive(cx); }
            Ok(v) => Kid::Has(v.get("entries").and_then(|e| e.as_array()).map(|l| l.iter().map(Entry::of).collect()).unwrap_or_default()),
            Err(e) => Kid::Failed(match plain(&e.1, &path) { w if w.is_empty() => "It could not be read".into(), w => w }),
        };
        if self.kids.get(&k) == Some(&kid) { return; }
        self.kids.insert(k, kid);
        self.derive(cx);
    }

    /// Unfold or fold a folder of the tree. Unfolded, it is read (again).
    pub fn fold(&mut self, path: &str, on: Option<bool>, cx: &mut Context<Self>) {
        let k = rules::norm(path);
        if !on.unwrap_or(!self.open.contains_key(&k)) { self.open.remove(&k); return self.derive(cx); }
        self.open.insert(k, path.to_string());
        self.derive(cx);
        self.kid(path.to_string(), cx);
    }

    /// Tree or list, kept on this PC.
    pub fn set_tree(&mut self, on: bool, cx: &mut Context<Self>) {
        if self.as_tree == on { return; }
        self.as_tree = on;
        super::prefs::set_view(if on { "tree" } else { "list" }, cx);
        self.derive(cx);
        if self.tree() { self.load_kids(cx); }
    }

    /// The screen became wide or narrow.
    pub fn set_wide(&mut self, on: bool, cx: &mut Context<Self>) {
        if self.wide == on { return; }
        self.wide = on;
        self.derive(cx);
        cx.emit(Part::Transfers);
        if self.tree() { self.load_kids(cx); }
    }

    /// In a narrow screen: the file, or the list.
    pub fn set_file_side(&mut self, on: bool, cx: &mut Context<Self>) { if self.file_side != on { self.file_side = on; cx.emit(Part::Folder); cx.notify(); } }

    /// A folder whose content changed by something done here (a file saved in it, one uploaded to it).
    pub fn touched(&mut self, project: &str, dir: &str, cx: &mut Context<Self>) {
        if project != self.project { return; }
        if self.dir.as_ref().is_some_and(|d| rules::same(&d.path, dir)) || self.kids.contains_key(&rules::norm(dir)) || self.found.is_some() { self.refresh(cx); }
    }

    // ─── Search (F2) ───

    fn drop_search(&mut self) { self.q.clear(); self.found = None; self.q_turn += 1; }

    /// The words of the search, 220 ms after the last key. Emptied, the folder is there again.
    pub fn search(&mut self, q: &str, cx: &mut Context<Self>) {
        if self.q == q { return; }
        self.q = q.to_string();
        self.q_turn += 1;
        if q.is_empty() {
            if self.found.take().is_some() { self.set_choice(vec![], false); self.derive(cx); cx.emit(Part::Choice); if self.tree() { self.load_kids(cx); } }
            return;
        }
        let turn = self.q_turn;
        cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| {
            cx.background_executor().timer(Duration::from_millis(220)).await;
            let _ = this.update(cx, |f, cx| if f.q_turn == turn { f.run_search(cx) });
        }).detach();
    }

    pub fn run_search(&mut self, cx: &mut Context<Self>) {
        let Some(api) = crundi_shell::api(cx) else { return };
        let (q, project) = (self.q.clone(), self.project.clone());
        if q.is_empty() { return; }
        let url = format!("/api/files/search?project={}&q={}", crate::enc(&project), crate::enc(&q));
        let me = cx.entity().downgrade();
        crundi_shell::run(cx, move || api.get(&url), move |r, cx| {
            if matches!(r, Err(ApiError::SignedOut)) { return crate::signed_out(cx); }
            // Typed on, or cleared, meanwhile: not this one's.
            let _ = me.update(cx, |f, cx| if f.q == q && f.project == project { f.searched(q, answered(r), cx) });
        });
    }

    pub(super) fn searched(&mut self, q: String, r: Result<Value, Refused>, cx: &mut Context<Self>) {
        let now = match r {
            Ok(v) => Found { q, entries: v.get("entries").and_then(|e| e.as_array()).map(|l| l.iter().map(Entry::of).collect()).unwrap_or_default(), more: v.get("truncated").is_some_and(truthy), ignored: v.get("gitignoreApplied").is_some_and(truthy), err: None },
            Err(e) => Found { q, entries: vec![], more: false, ignored: false, err: Some(if missing(&e) { w::LoadError::Missing } else { w::LoadError::Said(if e.1.is_empty() { "It could not be searched".into() } else { e.1.into() }) }) },
        };
        if self.found.as_ref() == Some(&now) { return; }
        if self.found.as_ref().is_none_or(|f| f.q != now.q) { self.set_choice(vec![], false); cx.emit(Part::Choice); }
        self.found = Some(now);
        self.derive(cx);
    }

    // ─── Which rows are chosen ───

    fn set_choice(&mut self, sel: Vec<String>, pick: bool) { self.on = sel.iter().cloned().collect(); (self.sel, self.pick) = (sel, pick); }
    pub fn choose(&mut self, sel: Vec<String>, pick: bool, cx: &mut Context<Self>) {
        if self.sel == sel && self.pick == pick { return; }
        self.set_choice(sel, pick);
        cx.emit(Part::Choice);
        cx.notify();
    }
    /// A press on a row: it alone.
    pub fn pick_one(&mut self, path: &str, cx: &mut Context<Self>) {
        let moved = self.cur != path;
        (self.anchor, self.cur) = (path.into(), path.into());
        self.choose(vec![path.into()], false, cx);
        if moved { cx.emit(Part::Choice); }
    }
    pub fn toggle(&mut self, path: &str, cx: &mut Context<Self>) {
        let mut sel = self.sel.clone();
        match sel.iter().position(|p| p == path) { Some(i) => { sel.remove(i); } None => sel.push(path.into()) }
        (self.anchor, self.cur) = (path.into(), path.into());
        let pick = sel.len() > 1 || (self.pick && !sel.is_empty());
        self.choose(sel, pick, cx);
    }
    /// From the row last chosen to this one.
    pub fn range(&mut self, path: &str, cx: &mut Context<Self>) {
        let keys: Vec<&str> = self.rows.iter().filter_map(Row::entry).map(|e| e.path.as_str()).collect();
        let Some(b) = keys.iter().position(|p| *p == path) else { return };
        let a = keys.iter().position(|p| *p == self.anchor).unwrap_or(b);
        let sel: Vec<String> = keys[a.min(b)..=a.max(b)].iter().map(|p| p.to_string()).collect();
        self.cur = path.into();
        let pick = sel.len() > 1;
        self.choose(sel, pick, cx);
    }
    pub fn choose_all(&mut self, cx: &mut Context<Self>) { let all = self.rows.iter().filter_map(Row::entry).map(|e| e.path.clone()).collect(); self.choose(all, true, cx); }
    /// Select, in a row's menu: chosen, and those chosen after it are added.
    pub fn select(&mut self, path: &str, cx: &mut Context<Self>) {
        self.anchor = path.into();
        let mut sel = if self.pick { self.sel.clone() } else { vec![] };
        if !sel.iter().any(|p| p == path) { sel.push(path.into()); }
        self.choose(sel, true, cx);
    }
    /// The keys go to the row at `i`; with Shift the rows up to it are chosen.
    pub fn go_row(&mut self, i: usize, shift: bool, cx: &mut Context<Self>) {
        let Some(r) = self.rows.get(i).cloned() else { return };
        let Some(p) = r.path().map(String::from) else { return };
        if shift && r.entry().is_some() { if self.anchor.is_empty() { self.anchor = self.cur.clone(); } return self.range(&p, cx); }
        (self.anchor, self.cur) = (p.clone(), p.clone());
        self.set_choice(if r.entry().is_some() { vec![p] } else { vec![] }, false);
        cx.emit(Part::Choice);
    }
    pub fn at(&self) -> Option<usize> { self.rows.iter().position(|r| r.path() == Some(self.cur.as_str())) }
    /// The next row the keys can stand on, that way.
    pub fn step(&self, from: usize, by: isize) -> Option<usize> {
        let mut i = from as isize + by;
        while let Some(r) = usize::try_from(i).ok().and_then(|i| self.rows.get(i)) { if r.path().is_some() { return Some(i as usize); } i += by; }
        None
    }
    /// The folder a tree's row stands in.
    pub fn above(&self, i: usize) -> Option<usize> { let lv = self.rows.get(i)?.level(); (0..i).rev().find(|j| self.rows[*j].level() < lv && self.rows[*j].path().is_some()) }

    /// What stood at a path stands at another now: the chosen rows, a cut mark and the unfolded folders follow (the open
    /// files are the layer's).
    pub fn follow(&mut self, project: &str, from: &str, to: &str, cx: &mut Context<Self>) {
        if let Some(c) = self.clip.as_mut().filter(|c| c.project == project) { rules::follow(&mut c.paths, from, to); }
        if project != self.project { return; }
        rules::follow(&mut self.sel, from, to);
        self.on = self.sel.iter().cloned().collect();
        rules::follow([&mut self.cur, &mut self.anchor], from, to);
        self.open = std::mem::take(&mut self.open).into_values().map(|p| { let q = rules::moved(&p, from, to).unwrap_or(p); (rules::norm(&q), q) }).collect();
        self.kids = std::mem::take(&mut self.kids).into_iter().map(|(k, mut v)| {
            if let (true, Kid::Has(l)) = (rules::under(from, &k), &mut v) { rules::follow(l.iter_mut().map(|e| &mut e.path), from, to); }
            (rules::moved(&k, from, to).map(|q| rules::norm(&q)).unwrap_or(k), v)
        }).collect();
        if let Some(d) = &mut self.dir { rules::follow([&mut d.path], from, to); }
        cx.emit(Part::Choice);
    }

    /// These went: they are chosen, and wait to be put somewhere, no more.
    pub fn went(&mut self, project: &str, gone: &[String], cx: &mut Context<Self>) {
        let left = |p: &String| !gone.iter().any(|g| rules::under(g, p));
        if let Some(c) = self.clip.as_mut().filter(|c| c.project == project) { c.paths.retain(left); if c.paths.is_empty() { self.clip = None; } }
        if project != self.project { return; }
        let sel: Vec<String> = self.sel.iter().filter(|p| left(p)).cloned().collect();
        let pick = self.pick && !sel.is_empty();
        self.set_choice(sel, pick);
        cx.emit(Part::Choice);
        cx.emit(Part::Transfers);
        self.refresh(cx);
    }

    /// A new file or folder, chosen where it is.
    pub fn made(&mut self, dir: &str, path: &str, cx: &mut Context<Self>) {
        if self.tree() && !self.dir.as_ref().is_some_and(|d| rules::same(&d.path, dir)) { self.open.insert(rules::norm(dir), dir.into()); }
        self.set_choice(vec![path.into()], false);
        (self.anchor, self.cur) = (path.into(), path.into());
        self.drop_search();
        cx.emit(Part::Choice);
        self.derive(cx);
        self.cur = path.into();
        self.refresh(cx);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use gpui::TestAppContext;

    fn list(path: &str, names: &[&str]) -> Value {
        json!({ "ok": true, "path": path, "root": "/p", "parent": "/", "inside": true, "crumbs": [{ "name": "p", "path": "/p" }],
            "entries": names.iter().map(|n| { let d = n.ends_with('/'); let n = n.trim_end_matches('/'); json!({ "name": n, "path": format!("{path}/{n}"), "type": if d { "dir" } else { "file" }, "size": 12 }) }).collect::<Vec<_>>() })
    }
    fn start(cx: &mut TestAppContext) -> Entity<FilesStore> {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); w::init(cx); crundi_shell::init(cx); });
        let st = cx.new(|_| { let mut f = FilesStore::new("p".into()); (f.root, f.wide, f.as_tree) = ("/p".into(), true, true); f });
        st.update(cx, |f, cx| f.loaded("".into(), Ok(list("/p", &["src/", "docs/", "a.js", "b.js", "c.js"])), cx));
        st
    }
    fn names(f: &FilesStore) -> String {
        f.rows.iter().map(|r| match r { Row::Up(_) => "..".to_string(), Row::Entry { e, level, .. } => format!("{}{}", "-".repeat(*level), e.name), Row::Note { text, level } => format!("{}({text})", "-".repeat(*level)) }).collect::<Vec<_>>().join(" ")
    }

    /// W-C: a panel's store keeps its project while the open one moves; the tab's follows.
    #[gpui::test]
    fn a_panels_store_keeps_its_project(cx: &mut TestAppContext) {
        let tab = start(cx);
        let panel = cx.new(|_| { let mut f = FilesStore::new("q".into()); f.follows = false; f });
        let st = cx.update(|cx| crundi_shell::stores(cx));
        cx.update(|cx| st.projects.update(cx, |p, _| p.open = "r".into()));
        let kept = cx.update(|cx| crundi_shell::keep::Kept::new(cx));
        for f in [&tab, &panel] { f.update(cx, |f, cx| { f.switched(&kept, cx); f.clear(cx); }); }
        assert_eq!((tab.read_with(cx, |f, _| f.project.clone()), panel.read_with(cx, |f, _| f.project.clone())), ("r".into(), "q".into()));
    }

    #[gpui::test]
    fn a_row_unfolds_into_one_list(cx: &mut TestAppContext) {
        let st = start(cx);
        st.update(cx, |f, cx| {
            assert_eq!(names(f), "src docs a.js b.js c.js", "a tree has no row that goes up");
            f.fold("/p/src", None, cx);
            f.kid_loaded("/p/src".into(), "/p/src".into(), Ok(list("/p/src", &["lib/", "x.js"])), cx);
            f.fold("/p/src/lib", Some(true), cx);
            f.kid_loaded("/p/src/lib".into(), "/p/src/lib".into(), Ok(list("/p/src/lib", &[])), cx);
            f.fold("/p/docs", None, cx);
            f.kid_loaded("/p/docs".into(), "/p/docs".into(), Err((500, "EACCES: permission denied".into())), cx);
            assert_eq!(names(f), "src -lib --(Empty) -x.js docs -(Permission denied: /p/docs) a.js b.js c.js");
            // The keys pass the rows that are only words, and go out to the folder.
            assert_eq!((f.step(1, 1), f.above(3), f.above(0), f.step(0, -1)), (Some(3), Some(0), None, None));
            f.fold("/p/src", None, cx);
            assert_eq!(names(f), "src docs -(Permission denied: /p/docs) a.js b.js c.js");
            f.set_wide(false, cx);
            assert_eq!(names(f), ".. src docs a.js b.js c.js", "narrow: a list, with the row that goes up");
        });
    }

    #[gpui::test]
    fn a_same_answer_tells_nobody_and_a_failed_one_keeps_what_is_there(cx: &mut TestAppContext) {
        let st = start(cx);
        let n = Rc::new(std::cell::Cell::new(0));
        let n2 = n.clone();
        let _s = cx.update(|cx| cx.subscribe(&st, move |_, _: &Part, _| n2.set(n2.get() + 1)));
        st.update(cx, |f, cx| f.loaded("/p".into(), Ok(list("/p", &["src/", "docs/", "a.js", "b.js", "c.js"])), cx));
        assert_eq!(n.get(), 0);
        st.update(cx, |f, cx| f.loaded("/p".into(), Err((500, "EIO".into())), cx));
        st.read_with(cx, |f, _| assert_eq!((f.stale.as_deref(), f.rows.len()), (Some("EIO"), 5)));
        // Another folder that cannot be read is said in its place, with the way out.
        st.update(cx, |f, cx| f.loaded("/p/no".into(), Err((404, "Not found".into())), cx));
        st.read_with(cx, |f, _| { assert_eq!(f.lost.as_ref().map(|l| l.1.clone()), Some(w::LoadError::Missing)); assert_eq!(names(f), ".."); });
        st.update(cx, |f, cx| f.loaded("".into(), Ok(list("/p", &["a.js"])), cx));
        st.read_with(cx, |f, _| assert!(f.lost.is_none() && names(f) == "a.js"));
    }

    #[gpui::test]
    fn several_are_chosen(cx: &mut TestAppContext) {
        let st = start(cx);
        st.update(cx, |f, cx| {
            f.pick_one("/p/docs", cx);
            f.range("/p/b.js", cx);
            assert_eq!((f.sel.len(), f.pick), (3, true));
            f.toggle("/p/docs", cx);
            f.toggle("/p/src", cx);
            assert_eq!(f.chosen().iter().map(|e| e.name.as_str()).collect::<Vec<_>>(), ["src", "a.js", "b.js"], "in the order they stand in");
            assert_eq!((f.acting("/p/a.js").len(), f.acting("/p/c.js").len()), (3, 1));
            f.pick_one("/p/src", cx);
            assert_eq!((f.pick, f.target().as_str()), (false, "/p/src"), "in a tree a chosen folder takes what is new");
            f.pick_one("/p/a.js", cx);
            assert_eq!(f.target(), "/p");
            f.go_row(1, false, cx);
            f.go_row(3, true, cx);
            assert_eq!(f.sel.len(), 3);
            f.choose_all(cx);
            assert!(f.all_on());
        });
    }

    #[gpui::test]
    fn a_rename_is_followed_and_what_went_is_let_go(cx: &mut TestAppContext) {
        let st = start(cx);
        st.update(cx, |f, cx| {
            f.fold("/p/src", None, cx);
            f.kid_loaded("/p/src".into(), "/p/src".into(), Ok(list("/p/src", &["x.js"])), cx);
            f.pick_one("/p/src/x.js", cx);
            f.clip = Some(Clip { cut: true, project: "p".into(), paths: vec!["/p/src/x.js".into(), "/p/a.js".into()] });
            f.follow("p", "/p/src", "/p/lib", cx);
            assert_eq!((f.sel.clone(), f.cur.as_str()), (vec!["/p/lib/x.js".to_string()], "/p/lib/x.js"));
            assert!(f.open.contains_key("/p/lib") && f.kids.contains_key("/p/lib") && f.is_cut("/p/lib/x.js"));
            f.follow("another", "/p/lib", "/p/no", cx);
            assert_eq!(f.cur, "/p/lib/x.js", "another project's");
            f.went("p", &["/p/lib".into()], cx);
            assert_eq!((f.sel.len(), f.clip.as_ref().unwrap().paths.clone()), (0, vec!["/p/a.js".to_string()]));
            f.went("p", &["/p/a.js".into()], cx);
            assert!(f.clip.is_none());
        });
    }

    #[gpui::test]
    fn a_late_search_is_dropped(cx: &mut TestAppContext) {
        let st = start(cx);
        st.update(cx, |f, cx| {
            f.search("app", cx);
            f.searched("app".into(), Ok(json!({ "ok": true, "truncated": true, "gitignoreApplied": true, "entries": [{ "name": "app.js", "path": "/p/src/app.js", "rel": "src/app.js", "type": "file", "size": 3 }] })), cx);
            assert_eq!(f.rows[0].entry().map(|e| e.dir.as_str()), Some("src"));
            f.search("", cx);
            assert!(f.found.is_none() && names(f).starts_with("src"));
        });
    }

    #[test]
    fn words() {
        assert_eq!((plain("EPERM: x", "C:\\p\\"), plain("ENOENT", ""), plain("Odd", "/p")), ("Permission denied: C:/p".into(), "It is not there".into(), "Odd".into()));
        assert_eq!(few(&["a".into(), "b".into(), "c".into(), "d".into()]), "a. b. c. And 1 more");
        assert_eq!((plural(1, "file"), plural(2, "folder")), ("1 file".into(), "2 folders".into()));
        assert!(missing(&(404, "Not found".into())) && !missing(&(404, "No such file".into())));
    }
}
