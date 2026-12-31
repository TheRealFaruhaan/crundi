//! What the start form knows, and what its buttons do (`startForm`): the
//! project and the factory, the change request made of the factory's own
//! sections with its draft kept per factory, the files that go with it,
//! what the project says before a start, and the start itself.

use super::super::{list, answers::{self, arr, b, s}, secrets::{self, Lock}, store::{self, Said, Shared}, words::plural};
use super::{boxes::{Boxes, Typed}, frame::Sheet, Then};
use super::super::store::prefs;
use crate::util::enc;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Map, Value};
use std::path::PathBuf;

pub const MAX_FILES: usize = 10;
pub const MAX_BYTES: u64 = 25 * 1024 * 1024;
pub const TITLE_MAX: usize = 120;
/// "When the work is done", as the server names it.
pub const MERGE: [&str; 3] = ["", "ask", "auto"];

/// A file that goes with the change request.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Attached {
    pub path: PathBuf,
    pub name: String,
    /// Why it could not go ("" when nothing is wrong with it).
    pub error: String,
    /// Where the server has it, in which project: it is not sent twice.
    pub sent: Option<(String, String)>,
}
impl Attached {
    pub fn is_image(&self) -> bool { let n = self.name.to_lowercase(); [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg"].iter().any(|e| n.ends_with(e)) }
}

/// What stands over the button.
#[derive(Clone, PartialEq, Debug)]
pub enum Say {
    Bad(String),
    Warn(String),
    /// A line under the one before it.
    More(String),
    /// A run is going here already: which one.
    Going(String, String),
    /// The project does not have these skills: Start anyway.
    Anyway(String),
    /// The owner has to approve it.
    Sent,
}

pub struct Form {
    /// None: the column's. Else the dialog's, and what comes after the start.
    then: Option<Then>,
    pub(super) boxes: Boxes,
    pub(super) project: String,
    /// The project was chosen here: it no longer follows the one on show.
    chosen: bool,
    pub(super) projects: Vec<(String, String)>,
    pub(super) factories: Option<Shared<Vec<Value>>>,
    /// Why there are none.
    pub(super) failed: String,
    pub(super) factory: String,
    /// The factory asked for, until the list is there.
    want: String,
    pub(super) merge: usize,
    pub(super) files: Vec<Attached>,
    /// The files that were not taken, each with why.
    pub(super) refused: Vec<String>,
    /// What the project says of a start now (None: not known yet).
    pub(super) pre: Option<Value>,
    pre_turn: u64,
    /// The project's runs as they were when it was asked.
    pre_of: String,
    /// What came of the last try, over what the project says.
    said: Vec<Say>,
    /// The field that is wrong.
    pub(super) wrong: String,
    /// What it is doing ("" nothing).
    pub(super) work: String,
    held: Option<Value>,
    /// "Recover by itself" is being changed to this.
    pub(super) recover: Option<bool>,
    draft_turn: u64,
    gone: bool,
    pub(super) trap: FocusHandle,
    pub(super) scroll: ScrollHandle,
    /// The wrong field has still to be scrolled to.
    pub(super) seek: bool,
    _projects: Option<Subscription>,
}

impl Typed for Form {
    fn boxes(&mut self) -> &mut Boxes { &mut self.boxes }
    fn typed(&mut self, key: &str, cx: &mut Context<Self>) {
        if key == "title" {
            let t = self.boxes.text(key, cx);
            if t.chars().count() > TITLE_MAX { self.boxes.put(key, t.chars().take(TITLE_MAX).collect::<String>(), cx); }
        }
        if self.wrong == key { self.wrong.clear(); }
        self.keep_soon(cx);
    }
}

impl Sheet for Form {
    fn keys(&self) -> FocusHandle { self.trap.clone() }
    fn busy(&self) -> bool { !self.work.is_empty() }
    fn gone(&mut self, cx: &mut Context<Self>) {
        self.keep(cx);
        self.gone = true;
        let me = cx.entity();
        cx.defer(move |cx| super::forms(cx, |d| if d.dialog.as_ref() == Some(&me) { d.dialog = None }));
    }
}

fn key(factory: &str) -> String { format!("crundi.factoryCr.{factory}") }
/// The draft kept of a factory's change request.
fn draft(factory: &str) -> Option<Value> { serde_json::from_str(&prefs::get(&key(factory))).ok().filter(|v: &Value| v.is_object()) }

/// What the project says, as lines over the button.
pub fn of_project(pre: &Value) -> Vec<Say> {
    if let Some(a) = pre.get("active").filter(|a| a.is_object()) {
        return vec![Say::Going(format!("A factory is already {} here (\"{}\"). One at a time per project.", if s(a, "status") == "crashed" { "waiting to be recovered" } else { "running" }, s(a, "factoryName")), s(a, "id"))];
    }
    if !b(pre, "ok") { let e = s(pre, "error"); return vec![Say::Bad(if e.is_empty() { "Could not check the project".into() } else { e })]; }
    if b(pre, "dirty") { return vec![Say::Warn(format!("You have uncommitted changes. The run starts from the last commit on {}, so it will not see them.", s(pre, "branch")))]; }
    vec![]
}

/// What a refused start says; the field it is about, when it is one of the form's.
pub fn of_refusal(why: &str, r: &Value) -> Result<Vec<Say>, String> {
    let field = s(r, "field");
    if field == "secrets" { return Ok(vec![Say::Bad(format!("{} Press Start to type it again.", if why.is_empty() { "A secret could not be unlocked." } else { why }))]); }
    if !field.is_empty() && field != "attachments" { return Err(field); }
    if r.get("missingSkills").is_some_and(|x| x.is_array()) { return Ok(vec![Say::Anyway(answers::missing_skills_text(&arr(r, "missingSkills").iter().filter_map(|x| x.as_str().map(String::from)).collect::<Vec<_>>()))]); }
    let mut out = vec![Say::Bad(if why.is_empty() { "It could not start".into() } else { why.to_string() })];
    out.extend(arr(r, "errors").iter().take(5).map(|e| Say::More(s(e, "message"))));
    Ok(out)
}

/// Whether one more file is taken: why not.
pub fn takes(have: usize, name: &str, size: u64) -> Result<(), String> {
    if have >= MAX_FILES { return Err(format!("{name}: up to {MAX_FILES} attachments")); }
    if size > MAX_BYTES { return Err(format!("{name} is over 25 MB")); }
    Ok(())
}

/// The hint in a section's box.
pub fn section_hint(sec: &Value) -> String {
    let hint = s(sec, "hint");
    if b(sec, "list") && !hint.to_lowercase().contains("per line") { format!("{hint}\nOne per line") } else { hint }
}
pub fn sec_key(sec: &Value) -> String { format!("sec:{}", s(sec, "id")) }

impl Form {
    pub fn new(then: Option<Then>, project: &str, factory: &str, cx: &mut Context<Self>) -> Form {
        let mut f = Form {
            then, boxes: Boxes::default(), project: project.to_string(), chosen: !project.is_empty(), projects: vec![], factories: None, failed: String::new(), factory: String::new(), want: factory.to_string(),
            merge: 0, files: vec![], refused: vec![], pre: None, pre_turn: 0, pre_of: String::new(), said: vec![], wrong: String::new(), work: String::new(), held: None, recover: None, draft_turn: 0, gone: false,
            trap: cx.focus_handle(), scroll: ScrollHandle::new(), seek: false, _projects: None,
        };
        f.follow(cx);
        f
    }
    pub fn in_dialog(&self) -> bool { self.then.is_some() }

    /// The projects, and the one on show, as the shell has them now.
    fn follow(&mut self, cx: &mut Context<Self>) {
        let Some(projects) = crundi_shell::try_stores(cx).map(|s| s.projects) else { return };
        if self._projects.is_none() { self._projects = Some(cx.observe(&projects, |f, _, cx| f.follow(cx))); }
        let list: Vec<(String, String)> = projects.read(cx).list.iter().map(|p| (p.alias.clone(), if p.name.is_empty() { p.alias.clone() } else { p.name.clone() })).collect();
        let open = projects.read(cx).open_parent().to_string();
        let is = if self.chosen { self.project.clone() } else if open.is_empty() { list.first().map(|p| p.0.clone()).unwrap_or_default() } else { open };
        // (As the shell writes it: a project's name may come in other capitals.)
        let is = list.iter().find(|p| p.0.eq_ignore_ascii_case(&is)).map(|p| p.0.clone()).unwrap_or(is);
        if list == self.projects && is == self.project { return; }
        let other = is != self.project;
        (self.projects, self.project) = (list, is);
        if other { self.said.clear(); self.pre = None; self.check(cx); }
        cx.notify();
    }

    /// Signed out: as at first. (What was typed is in its draft.)
    pub fn reset(&mut self, cx: &mut Context<Self>) {
        self.keep(cx);
        *self = Form { _projects: self._projects.take(), pre_turn: self.pre_turn + 1, draft_turn: self.draft_turn + 1, ..Form::new(self.then, "", "", cx) };
        cx.notify();
    }

    pub fn current(&self) -> Option<&Value> { self.factories.as_ref()?.iter().find(|f| s(f, "id") == self.factory) }
    pub fn template(&self) -> Vec<Value> { self.current().map(|f| arr(f, "crTemplate").to_vec()).unwrap_or_default() }
    pub fn departments(&self) -> String { match self.current().and_then(|f| f.get("departments")).and_then(|d| d.as_array()).map(|d| d.len()) { None => String::new(), Some(0) => "No departments".into(), Some(k) => plural(k as u64, "department", "departments") } }
    /// The factory's "recover by itself"; None where the server does not say.
    pub fn recovers(&self) -> Option<bool> { self.recover.or_else(|| self.current()?.get("autoRecover")?.as_bool()) }
    pub fn branch(&self) -> String { match &self.pre { None => "…".into(), Some(p) => s(p, "branch") } }
    pub fn info(&self) -> Vec<Say> { if self.said.is_empty() { self.pre.as_ref().map(of_project).unwrap_or_default() } else { self.said.clone() } }
    pub fn can_go(&self) -> bool {
        self.work.is_empty() && self.current().is_some_and(|f| b(f, "runnable")) && self.pre.as_ref().is_some_and(|p| b(p, "ok") && !p.get("active").is_some_and(|a| a.is_object()))
    }

    // ─── The lists ───

    /// The factories as they are now; and whether a run began or ended in the project.
    pub fn take_lists(&mut self, cx: &mut Context<Self>) {
        let (list, runs) = { let l = store::handles(cx).lists.read(cx); (l.factories.clone(), l.runs.clone()) };
        let failed = if list.is_none() { store::with(cx, |f| f.tab.failed.factories.clone()) } else { String::new() };
        if list != self.factories || failed != self.failed {
            (self.factories, self.failed) = (list, failed);
            self.settle(cx);
            cx.notify();
        }
        // (Its runs, and how each stands: only then has the project something else to say.)
        let going: String = runs.iter().flat_map(|r| r.iter()).filter(|r| s(r, "project").eq_ignore_ascii_case(&self.project)).map(|r| format!("{} {};", s(r, "id"), s(r, "status"))).collect();
        if self.pre.is_none() || going != self.pre_of { self.pre_of = going; self.check(cx); }
    }

    /// The one that is chosen, or the one asked for, or the first that can run.
    fn settle(&mut self, cx: &mut Context<Self>) {
        let Some(list) = self.factories.clone() else { return };
        let runs = |id: &str| list.iter().any(|f| s(f, "id") == id && b(f, "runnable"));
        let is = [std::mem::take(&mut self.want), self.factory.clone()].into_iter().find(|id| runs(id)).or_else(|| list.iter().find(|f| b(f, "runnable")).map(|f| s(f, "id"))).unwrap_or_default();
        if is != self.factory { self.turn_to(is, cx); }
    }

    /// Another factory: its own draft, or what matches of what was typed.
    fn turn_to(&mut self, id: String, cx: &mut Context<Self>) {
        let was = self.values(cx);
        let any = !self.factory.is_empty();
        self.keep(cx);
        let old = self.template();
        self.factory = id;
        self.held = None;
        let mine = draft(&self.factory);
        let (title, from) = match &mine { Some(d) => (Some(s(d, "title")).filter(|t| !t.is_empty()).unwrap_or_else(|| s(&was, "title")), d), None => (s(&was, "title"), &was) };
        self.boxes.put("title", title, cx);
        for sec in &old { self.boxes.forget(&sec_key(sec)); }
        for sec in self.template() {
            let id = s(&sec, "id");
            let v = [s(&from["sections"], &id), s(&was["sections"], &id)].into_iter().find(|v| !v.is_empty()).unwrap_or_default();
            self.boxes.put(&sec_key(&sec), v, cx);
        }
        // The files that are still where they were.
        if let Some(d) = mine.filter(|d| any || !arr(d, "files").is_empty()) {
            self.files = arr(&d, "files").iter().filter_map(|p| p.as_str()).map(PathBuf::from).filter(|p| p.is_file()).map(attached).collect();
            self.refused.clear();
        }
    }

    pub fn pick_factory(&mut self, id: &str, cx: &mut Context<Self>) {
        if self.busy() { return; }
        // Not read yet: it is chosen when the list is there. A draft is not to be chosen.
        if self.factories.is_none() { self.want = id.to_string(); return; }
        if id == self.factory || !self.factories.iter().flat_map(|l| l.iter()).any(|f| s(f, "id") == id && b(f, "runnable")) { return; }
        self.turn_to(id.to_string(), cx);
        self.said.clear();
        self.wrong.clear();
        cx.notify();
    }
    pub fn pick_project(&mut self, i: usize, cx: &mut Context<Self>) {
        let Some(p) = self.projects.get(i).map(|p| p.0.clone()).filter(|p| *p != self.project && !self.busy()) else { return };
        (self.project, self.chosen, self.pre) = (p, true, None);
        self.said.clear();
        self.pre_of.clear();
        self.check(cx);
        cx.notify();
    }
    pub fn pick_merge(&mut self, i: usize, cx: &mut Context<Self>) { self.merge = i.min(2); cx.notify(); }

    /// The keys to the first box that has nothing yet.
    pub fn first_box(&mut self, cx: &mut Context<Self>) {
        let to = if self.boxes.text("title", cx).is_empty() { "title".to_string() } else { self.template().first().map(sec_key).unwrap_or_else(|| "title".into()) };
        self.boxes.focus(&to);
        self.scroll.set_offset(point(px(0.), px(0.)));
        cx.notify();
    }

    // ─── What the project says ───

    /// Asked quietly: what is shown stays until the answer, and an equal one is no news.
    pub fn check(&mut self, cx: &mut Context<Self>) {
        self.pre_turn += 1;
        if self.project.is_empty() || crundi_shell::api(cx).is_none() { return; }
        let (turn, me, at) = (self.pre_turn, cx.weak_entity(), format!("/api/factory-runs/precheck?project={}", enc(&self.project)));
        cx.defer(move |cx| crundi_shell::call(cx, move |api| api.get(&at), move |r, cx| { let _ = me.update(cx, |f, cx| if f.pre_turn == turn {
            let is = r.unwrap_or_else(|e| json!({ "ok": false, "error": e }));
            if f.pre.as_ref() != Some(&is) { f.pre = Some(is); cx.notify(); }
        }); }));
    }

    // ─── The change request ───

    fn values(&self, cx: &App) -> Value {
        let sections: Map<String, Value> = self.template().iter().map(|sec| (s(sec, "id"), json!(self.boxes.text(&sec_key(sec), cx)))).collect();
        json!({ "title": self.boxes.text("title", cx), "sections": sections })
    }
    fn keep_soon(&mut self, cx: &mut Context<Self>) {
        self.draft_turn += 1;
        let turn = self.draft_turn;
        cx.spawn(async move |me, cx| {
            cx.background_executor().timer(std::time::Duration::from_millis(250)).await;
            let _ = me.update(cx, |f, cx| if f.draft_turn == turn { f.keep(cx) });
        }).detach();
    }
    /// The draft of this factory, on this PC: nothing typed is lost by leaving.
    fn keep(&mut self, cx: &App) {
        self.draft_turn += 1;
        if self.factory.is_empty() || self.gone { return; }
        let mut v = self.values(cx);
        let none = s(&v, "title").is_empty() && self.files.is_empty() && v["sections"].as_object().is_none_or(|o| o.values().all(|x| x.as_str() == Some("")));
        if !self.files.is_empty() { v["files"] = json!(self.files.iter().map(|f| f.path.to_string_lossy()).collect::<Vec<_>>()); }
        let (at, is) = (key(&self.factory), if none { String::new() } else { v.to_string() });
        if prefs::get(&at) != is { prefs::set(&at, &is); }
    }
    fn empty(&mut self, cx: &mut Context<Self>) {
        self.boxes.put("title", "", cx);
        for sec in self.template() { self.boxes.put(&sec_key(&sec), "", cx); }
        self.files.clear();
        self.refused.clear();
        self.wrong.clear();
        self.said.clear();
        self.keep(cx);
        cx.notify();
    }
    pub fn clear(&mut self, cx: &mut Context<Self>) {
        if self.busy() { return; }
        let v = self.values(cx);
        let any = !s(&v, "title").is_empty() || !self.files.is_empty() || v["sections"].as_object().is_some_and(|o| o.values().any(|x| x.as_str() != Some("")));
        let me = cx.weak_entity();
        let go = move |cx: &mut App| { let _ = me.update(cx, |f, cx| { f.empty(cx); f.boxes.focus("title"); }); };
        if !any { return cx.defer(go); }
        cx.defer(move |cx| list::ask(cx, "Clear the change request?".into(), "The title, the sections and the attachments go. The factory stays chosen.", "Clear", true, move |reply, cx| {
            let go = go.clone();
            store::window(cx, move |window, cx| { reply.done(window, cx); go(cx); });
        }));
    }

    // ─── Its files ───

    pub fn attach(&mut self, cx: &mut Context<Self>) {
        let me = cx.weak_entity();
        cx.defer(move |cx| crundi_shell::run(cx, || crundi_core::driver::take_pick().map(|p| vec![p]).or_else(|| rfd::FileDialog::new().pick_files()).unwrap_or_default(), move |paths, cx| { let _ = me.update(cx, |f, cx| f.add(paths, cx)); }));
    }
    /// Attach, a drop or a paste.
    pub fn add(&mut self, paths: Vec<PathBuf>, cx: &mut Context<Self>) {
        if paths.is_empty() || self.busy() { return; }
        self.refused.clear();
        for p in paths {
            let f = attached(p);
            if self.files.iter().any(|x| x.path == f.path) { continue; }
            let meta = std::fs::metadata(&f.path);
            let ok = if meta.as_ref().is_ok_and(|m| m.is_dir()) { Err(format!("{} is a folder", f.name)) } else { takes(self.files.len(), &f.name, meta.map(|m| m.len()).unwrap_or(0)) };
            match ok { Ok(()) => self.files.push(f), Err(why) => { store::toast(cx, &why, w::Toast::Error); self.refused.push(why); } }
        }
        self.keep(cx);
        cx.notify();
    }
    pub fn unattach(&mut self, i: usize, cx: &mut Context<Self>) { if i < self.files.len() && !self.busy() { self.files.remove(i); self.refused.clear(); self.keep(cx); cx.notify(); } }
    /// Files, or a picture (kept as pasted-<time>-<n>.png, as the web names
    /// it), become attachments; text is the box's own.
    pub fn paste(&mut self, item: &ClipboardItem, cx: &mut Context<Self>) -> bool {
        let mut paths: Vec<PathBuf> = vec![];
        for (i, e) in item.entries().iter().enumerate() {
            match e {
                ClipboardEntry::ExternalPaths(p) => paths.extend(p.paths().iter().cloned()),
                ClipboardEntry::Image(img) => {
                    let dir = std::env::temp_dir().join("crundi-factory-paste");
                    let ext = match img.format { ImageFormat::Png => "png".to_string(), f => format!("{f:?}").to_lowercase() };
                    let f = dir.join(format!("pasted-{}-{i}.{ext}", answers::now_ms() as u64));
                    if std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(&f, &img.bytes)).is_ok() { paths.push(f); }
                }
                _ => {}
            }
        }
        if paths.is_empty() { return false; }
        self.add(paths, cx);
        true
    }

    // ─── The factory's own setting ───

    /// Saved into the factory at once.
    pub fn set_recover(&mut self, on: bool, cx: &mut Context<Self>) {
        if self.recover.is_some() || self.recovers().is_none() { return; }
        self.recover = Some(on);
        cx.notify();
        let (me, id) = (cx.weak_entity(), self.factory.clone());
        cx.defer(move |cx| crundi_shell::call(cx, move |api| {
            let g = api.get(&format!("/api/factories/get?id={}", enc(&id)))?;
            if !b(&g, "ok") || !g["factory"].is_object() { return Ok(g); }
            let mut def = g["factory"].clone();
            if !def["settings"].is_object() { def["settings"] = json!({}); }
            def["settings"]["autoRecover"] = json!(on);
            let base = def["version"].clone();
            api.post("/api/factories", &json!({ "action": "save", "id": id, "definition": def, "baseVersion": base }))
        }, move |r, cx| {
            let said = store::did(store::Said::of(r), "Could not change it", cx).is_some();
            let _ = me.update(cx, |f, cx| {
                f.recover = None;
                // (Until the list is read again.)
                if said && let Some(l) = &f.factories { let mut l: Vec<Value> = l.to_vec(); if let Some(x) = l.iter_mut().find(|x| s(x, "id") == f.factory) { x["autoRecover"] = json!(on); } f.factories = Some(l.into()); }
                cx.notify();
            });
            if said { list::load(cx); }
        }));
    }

    // ─── The start ───

    fn wrong(&mut self, key: &str, why: &str, cx: &mut Context<Self>) {
        store::toast(cx, why, w::Toast::Error);
        self.wrong = key.to_string();
        self.boxes.focus(key);
        self.seek = true;
        cx.notify();
    }
    fn stop(&mut self, said: Vec<Say>, cx: &mut Context<Self>) { self.work.clear(); self.said = said; cx.notify(); }

    /// Checked, its secrets asked for, its files sent, started.
    pub fn start(&mut self, anyway: bool, cx: &mut Context<Self>) {
        if !self.can_go() { return; }
        if self.boxes.text("title", cx).trim().is_empty() { return self.wrong("title", "Give the change request a title", cx); }
        for sec in self.template() {
            let k = sec_key(&sec);
            if b(&sec, "required") && self.boxes.text(&k, cx).trim().is_empty() { return self.wrong(&k, &format!("Fill in \"{}\"", s(&sec, "label")), cx); }
        }
        self.wrong.clear();
        self.keep(cx);
        let me = cx.weak_entity();
        let (held, id) = (if anyway { self.held.clone() } else { None }, self.factory.clone());
        let secrets: Vec<String> = self.current().map(|f| arr(f, "secrets").iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
        // What the editor has of it goes to the server first: the run is of what is seen.
        cx.defer(move |cx| list::saved_first(&id, "Not started", cx, move |cx| {
            if let Some(h) = held { let _ = me.update(cx, |f, cx| f.send(anyway, Some(h), vec![], cx)); return; }
            secrets::to_unlock(secrets, cx, move |locks, cx| {
                if locks.is_empty() { let _ = me.update(cx, |f, cx| f.send(anyway, None, vec![], cx)); return; }
                let l2 = locks.clone();
                secrets::ask(locks, cx, move |got, cx| {
                    let Some(f) = me.upgrade() else { return };
                    // (The prompt stood in the form's place on the one layer.)
                    if f.read(cx).in_dialog() { let f = f.clone(); store::window(cx, move |window, cx| put_back(&f, window, cx)); }
                    let Some(pins) = got else { return };
                    f.update(cx, |f, cx| { f.held = Some(pins.clone()); f.send(anyway, Some(pins), l2, cx); });
                });
            });
        }));
    }

    fn send(&mut self, anyway: bool, pins: Option<Value>, locks: Vec<Lock>, cx: &mut Context<Self>) {
        if self.busy() { return; }
        self.said.clear();
        for f in &mut self.files { f.error.clear(); }
        self.next_file(Go { anyway, pins, locks }, cx);
    }

    /// The files one after the other, then the start.
    fn next_file(&mut self, go: Go, cx: &mut Context<Self>) {
        let project = self.project.clone();
        let Some(i) = self.files.iter().position(|f| f.sent.as_ref().is_none_or(|x| x.0 != project)) else { return self.begin(go, cx) };
        let (path, name) = (self.files[i].path.clone(), self.files[i].name.clone());
        self.work = format!("Uploading {} of {}…", i + 1, self.files.len());
        cx.notify();
        let me = cx.weak_entity();
        let p2 = project.clone();
        crundi_shell::call(cx, move |api| {
            use base64::Engine;
            let bytes = match std::fs::read(&path) { Ok(x) => x, Err(e) => return Ok(json!({ "error": e.to_string() })) };
            api.post("/api/attachments/upload", &json!({ "project": p2, "name": name, "data": base64::engine::general_purpose::STANDARD.encode(bytes) }))
        }, move |r, cx| {
            let r = Said::of(r);
            let _ = me.update(cx, |f, cx| {
                if f.busy() && f.project == project && f.files.len() > i {
                    match r {
                        Said::Ok(v) => { f.files[i].sent = Some((project, s(&v, "path"))); f.next_file(go, cx); }
                        r => {
                            let why = match r { Said::No(why, _) if !why.is_empty() => why, Said::Sent => store::SENT.to_string(), _ => "failed".into() };
                            store::toast(cx, &format!("Could not upload {}: {why}", f.files[i].name), w::Toast::Error);
                            f.files[i].error = why;
                            f.stop(vec![], cx);
                        }
                    }
                }
            });
        });
    }

    fn begin(&mut self, go: Go, cx: &mut Context<Self>) {
        self.work = "Starting…".into();
        cx.notify();
        let v = self.values(cx);
        let files: Vec<Value> = self.files.iter().filter_map(|f| f.sent.as_ref().map(|x| json!({ "path": x.1, "name": f.name }))).collect();
        let mut body = json!({ "action": "start", "project": self.project, "factoryId": self.factory, "cr": { "title": v["title"], "sections": v["sections"], "attachments": files }, "ignoreMissingSkills": go.anyway });
        if self.merge > 0 { body["mergeMode"] = json!(MERGE[self.merge]); }
        if let Some(p) = &go.pins { body["secretPins"] = p.clone(); }
        let me = cx.weak_entity();
        store::send(cx, "/api/factory-runs", body, move |r, cx| {
            let Some(f) = me.upgrade() else { return };
            if !f.read(cx).busy() { return; }
            let run = f.update(cx, |f, cx| f.answered(r, cx));
            let Some(r) = run else { return };
            let then = f.read(cx).then;
            if then.is_some() { super::close_layer(cx); }
            store::toast(cx, "Factory started", w::Toast::Success);
            match then { Some(Then::Panel) => super::super::panel_load(cx), Some(Then::None) => {}, _ => super::super::open_sub("viewer", &s(&r["run"], "id"), cx) }
            list::load(cx);
            // Unlocked with an old lock: a passphrase can take its place now, with what was just typed.
            let old = upgradable(&r, go.pins.as_ref(), &go.locks);
            if !old.is_empty() { secrets::upgrade(old, cx); }
        });
    }

    /// What the server said. Started: its answer, and the form is as new; else the form stays, and says why.
    pub fn answered(&mut self, r: Said, cx: &mut Context<Self>) -> Option<Value> {
        self.work.clear();
        cx.notify();
        match r {
            Said::Ok(v) => { self.held = None; self.empty(cx); self.check(cx); return Some(v); }
            Said::Sent => { self.held = None; self.said = vec![Say::Sent]; }
            Said::No(why, v) => {
                if s(&v, "field") == "secrets" { self.held = None; }
                match of_refusal(&why, &v) { Ok(said) => self.said = said, Err(field) => self.wrong(&if field == "title" { field } else { format!("sec:{field}") }, &why, cx) }
            }
        }
        None
    }

    // ─── The driver ───

    /// Put `v` in a field, as the person would.
    pub fn put(&mut self, k: &str, v: &str, cx: &mut Context<Self>) {
        let i: usize = v.parse().unwrap_or(0);
        match k {
            "project" => self.pick_project(i, cx),
            "factory" => { let id = self.factories.as_ref().and_then(|l| l.get(i)).map(|f| s(f, "id")).unwrap_or_default(); self.pick_factory(&id, cx) }
            "merge" => self.pick_merge(i, cx),
            "recover" => self.set_recover(v == "1", cx),
            _ => { self.boxes.put(k, v, cx); self.typed(k, cx); cx.notify(); }
        }
    }

    pub fn props(&self, cx: &App) -> Value {
        let list = self.factories.clone().unwrap_or_default();
        let info: Vec<Value> = self.info().iter().flat_map(|x| { let one = |k: &str, t: &str, id: &str| json!({ "kind": k, "text": t, "id": id }); match x {
            Say::Bad(t) => vec![one("err", t, "")], Say::Warn(t) => vec![one("warn", t, "")], Say::More(t) => vec![one("note", t, "")],
            Say::Going(t, id) => vec![one("warn", t, ""), one("open", "", id)], Say::Anyway(t) => vec![one("warn", t, ""), one("anyway", "", "")], Say::Sent => vec![one("sent", store::SENT, "")],
        } }).collect();
        json!({ "open": self.in_dialog(), "loading": self.factories.is_none() && self.failed.is_empty(), "failed": self.failed, "empty": self.factories.is_some() && list.is_empty(),
            "project": self.projects.iter().position(|p| p.0 == self.project).unwrap_or(0), "alias": self.project, "projects": self.projects.iter().map(|p| p.1.clone()).collect::<Vec<_>>(),
            "factory": list.iter().position(|f| s(f, "id") == self.factory).unwrap_or(0), "factoryId": self.factory, "factories": list.iter().map(super::draft_words).collect::<Vec<_>>(), "departments": self.departments(),
            "merge": self.merge, "recover": self.recovers(), "branch": self.branch(), "title": self.boxes.text("title", cx), "titleBad": self.wrong == "title",
            "go": if self.work.is_empty() { "Start a factory" } else { &self.work }, "goEnabled": self.can_go(), "busy": self.busy(),
            "sections": self.template().iter().map(|x| { let k = sec_key(x); json!({ "id": s(x, "id"), "label": s(x, "label"), "required": b(x, "required"), "value": self.boxes.text(&k, cx), "bad": self.wrong == k }) }).collect::<Vec<_>>(),
            "files": self.files.iter().map(|f| f.name.clone()).collect::<Vec<_>>(), "fileErrors": self.files.iter().map(|f| f.error.clone()).collect::<Vec<_>>(), "refused": self.refused, "info": info })
    }
}

/// What a start goes with.
struct Go { anyway: bool, pins: Option<Value>, locks: Vec<Lock> }

fn attached(path: PathBuf) -> Attached { Attached { name: path.file_name().map(|x| x.to_string_lossy().to_string()).unwrap_or_default(), path, ..Default::default() } }

fn put_back(f: &Entity<Form>, window: &mut Window, cx: &mut App) { super::put_up(f, crundi_theme::T::FORM_W_WIDE, None, window, cx); }

/// The secrets of an answer that still have an old lock, with the lock just typed.
fn upgradable(r: &Value, pins: Option<&Value>, locks: &[Lock]) -> Vec<(String, String, String, String)> {
    let Some(p) = pins else { return vec![] };
    arr(r, "upgradable").iter().filter_map(|x| x.as_str()).filter_map(|id| {
        let pin = s(p, id);
        if pin.is_empty() { return None; }
        let x = locks.iter().find(|l| l.id == id);
        Some((id.to_string(), x.map(|l| l.name.clone()).unwrap_or_default(), x.map(|l| if l.pass { "passphrase" } else { "pin" }.to_string()).unwrap_or_default(), pin))
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn what_the_project_says() {
        assert_eq!(of_project(&json!({ "ok": true, "branch": "dev" })), []);
        assert_eq!(of_project(&json!({ "ok": true, "branch": "dev", "dirty": true })), [Say::Warn("You have uncommitted changes. The run starts from the last commit on dev, so it will not see them.".into())]);
        assert_eq!(of_project(&json!({ "ok": false })), [Say::Bad("Could not check the project".into())]);
        assert_eq!(of_project(&json!({ "ok": true, "active": { "id": "run_1", "status": "crashed", "factoryName": "Small repair" } })), [Say::Going("A factory is already waiting to be recovered here (\"Small repair\"). One at a time per project.".into(), "run_1".into())]);
    }

    #[test]
    fn why_it_did_not_start() {
        assert_eq!(of_refusal("Give it a title", &json!({ "field": "title" })), Err("title".into()));
        assert_eq!(of_refusal("Wrong PIN.", &json!({ "field": "secrets" })), Ok(vec![Say::Bad("Wrong PIN. Press Start to type it again.".into())]));
        assert!(matches!(&of_refusal("", &json!({ "missingSkills": ["house-style"] })).unwrap()[..], [Say::Anyway(t)] if t.contains("/house-style")));
        assert_eq!(of_refusal("", &json!({ "errors": [{ "message": "No Director" }] })), Ok(vec![Say::Bad("It could not start".into()), Say::More("No Director".into())]));
        assert_eq!(of_refusal("Too many files", &json!({ "field": "attachments" })), Ok(vec![Say::Bad("Too many files".into())]));
    }

    #[test]
    fn ten_files_of_25_mb() {
        assert_eq!(takes(9, "a.png", MAX_BYTES), Ok(()));
        assert_eq!(takes(10, "a.png", 1), Err("a.png: up to 10 attachments".into()));
        assert_eq!(takes(0, "b.zip", MAX_BYTES + 1), Err("b.zip is over 25 MB".into()));
    }

    #[test]
    fn a_list_asks_for_one_per_line() {
        assert_eq!(section_hint(&json!({ "hint": "Checks", "list": true })), "Checks\nOne per line");
        assert_eq!(section_hint(&json!({ "hint": "What not to touch, one per line.", "list": true })), "What not to touch, one per line.");
        assert_eq!(section_hint(&json!({ "hint": "Why" })), "Why");
    }

    #[test]
    fn an_old_lock_is_offered_a_new_one() {
        let locks = [Lock { id: "s1".into(), name: "KEY".into(), pass: false }];
        let got = upgradable(&json!({ "upgradable": ["s1", "s2"] }), Some(&json!({ "s1": "123456" })), &locks);
        assert_eq!(got, [("s1".to_string(), "KEY".to_string(), "pin".to_string(), "123456".to_string())]);
        assert!(upgradable(&json!({ "upgradable": ["s1"] }), None, &locks).is_empty());
    }
}
