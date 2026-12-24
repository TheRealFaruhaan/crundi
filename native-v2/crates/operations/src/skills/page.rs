//! Settings, Skills (docs/build/redesign-8-4b.md 16.3; the web's
//! crundi-settings-store.js, `id: 'skills'`): a view of the folders Claude
//! Code reads skills from. The list by scope (list.rs), then a skill, then one
//! of its files, each a step further in. What talks with the server is in
//! store.rs. A step comes on show once it was read; an answer to an earlier
//! step is let go.

use super::{common as c, kit::{self, arr, n, s, t, Held, Hold}, list, sheet, sizes, store};
use crate::settings::{frame, pages::PageView};
use crundi_theme::{Ico, T};
use crundi_widgets::{self as w, IconName};
use gpui::*;
use serde_json::{json, Value};

/// A skill: where it is, and its name.
#[derive(Clone, PartialEq, Debug)]
pub struct Id { pub scope: String, pub name: String }
impl Id {
    pub fn of(v: &Value) -> Id { Id { scope: s(v, "scope"), name: s(v, "name") } }
    pub fn query(&self, path: &str) -> String { c::query(&[("scope", &self.scope), ("name", &self.name), ("path", path)]) }
}

/// The file on show.
pub struct File { pub path: String, pub was: String, pub text: Option<Entity<w::TextareaState>>, pub edit: bool, pub large: bool, _sub: Option<Subscription> }

pub struct Skills {
    pub hold: Hold,
    /// `/api/skills`.
    pub data: Value,
    /// The account's are folded away until asked for.
    pub synced: bool,
    /// Where the last one was added.
    pub target: String,
    /// The skill on show, with `/api/skills/detail` of it.
    pub at: Option<(Id, Value)>,
    pub file: Option<File>,
    pub saving: bool,
    /// The step asked for last.
    pub turn: u64,
    scroll: ScrollHandle,
}

impl Skills {
    fn new() -> Self { Skills { hold: Hold::new("the skills"), data: Value::Null, synced: false, target: "global".into(), at: None, file: None, saving: false, turn: 0, scroll: ScrollHandle::new() } }
    /// (id, label) of every place a skill can be in.
    pub fn scopes(&self) -> Vec<(String, SharedString)> { arr(&self.data, "scopes").iter().map(|x| (s(x, "id"), s(x, "label").into())).collect() }
    pub fn scope_name(&self, id: &str) -> String {
        if id == "synced" { return "your Claude account".into(); }
        arr(&self.data, "scopes").iter().find(|x| s(x, "id") == id).map(|x| s(x, "label")).unwrap_or_else(|| id.into())
    }
    pub fn find(&self, id: &Id) -> Option<&Value> { arr(&self.data, "skills").into_iter().find(|x| Id::of(x) == *id) }
    pub fn upload_limit(&self) -> f64 { Some(n(&self.data["limits"], "upload")).filter(|l| *l > 0.).unwrap_or(52_428_800.) }
    /// The files of the skill on show.
    pub fn files(&self) -> Vec<String> { self.at.iter().flat_map(|a| arr(&a.1, "files")).map(|f| s(f, "path")).collect() }
    pub fn typed(&self, cx: &App) -> Option<String> { self.file.as_ref().and_then(|f| f.text.as_ref()).map(|e| e.read(cx).value().to_string()) }
    pub fn dirty(&self, cx: &App) -> bool { self.file.as_ref().is_some_and(|f| f.edit && self.typed(cx).is_some_and(|t| t != f.was)) }
    /// Another list: the place to add to may be gone.
    pub fn take(&mut self, v: Value) -> bool {
        let new = self.data != v;
        self.data = v;
        if !self.scopes().iter().any(|x| x.0 == self.target) { self.target = "global".into(); }
        new
    }
    /// A step: the list (None), a skill, or a file of it.
    pub fn show(&mut self, to: Option<(Id, Value)>, file: Option<Value>, window: &mut Window, cx: &mut Context<Self>) {
        self.at = to.filter(|a| self.find(&a.0).is_some());
        self.file = file.filter(|_| self.at.is_some()).map(|f| {
            let (was, edit) = (s(&f, "text"), !t(&f, "binary") && !t(&f, "readOnly"));
            let text = (!t(&f, "binary")).then(|| cx.new(|cx| { let mut e = w::TextareaState::new(window, cx); e.set_soft_wrap(false, window, cx); e.set_value(was.clone(), window, cx); e }));
            // What was typed is told apart by the box's own words: a line ending it reads otherwise is no change.
            let was = text.as_ref().map(|e| e.read(cx).value().to_string()).unwrap_or(was);
            let _sub = text.as_ref().map(|e| cx.subscribe(e, |_, _, e: &w::InputEvent, cx| if matches!(e, w::InputEvent::Change) { cx.notify() }));
            File { path: s(&f, "path"), was, text, edit, large: t(&f, "tooLarge"), _sub }
        });
        self.saving = false;
        self.scroll = ScrollHandle::new();
        cx.notify();
    }
    fn origin(&self) -> (bool, bool, bool) {
        let Some(sk) = self.at.as_ref().and_then(|a| self.find(&a.0)) else { return (true, false, false) };
        (t(sk, "readOnly"), sk["source"].is_object(), matches!(sk["origin"].as_str(), Some("user" | "linked")))
    }
}

/// This server can install from a link (one that says nothing of it is asked).
pub fn links(cx: &App) -> bool { crundi_shell::caps::has(cx, "skills-install-link") != Some(false) }

/// The bar's words and buttons are the frame's to draw.
pub fn frame_changed(cx: &mut App) { cx.defer(|cx| frame::ent(cx).update(cx, |_, cx| cx.notify())); }

impl Held for Skills {
    fn hold(&self) -> &Hold { &self.hold }
    fn hold_mut(&mut self) -> &mut Hold { &mut self.hold }
    /// `skill <name or scope, a new line, name>`, `file <path>`, `synced`, `add upload|new|link`;
    /// of a skill `more copy|move|rename|download|delete`, `update`, `new-file`, `add-file`;
    /// of a file `save-file`, `download-file`, `delete-file`.
    fn choose(me: &Entity<Self>, name: &str, v: &str, window: &mut Window, cx: &mut App) -> bool {
        if !me.read(cx).hold.ready() { return false; }
        let at = me.read(cx).at.as_ref().map(|a| a.0.clone());
        let ro = me.read(cx).origin().0;
        match (name, at) {
            ("skill", _) => {
                let p = me.read(cx);
                let id = match v.split_once('\n') { Some((a, b)) => Some(Id { scope: a.into(), name: b.into() }).filter(|i| p.find(i).is_some()), None => arr(&p.data, "skills").into_iter().find(|x| s(x, "name") == v).map(Id::of) };
                let Some(id) = id else { return false };
                store::step(me, false, Some((id, None)), cx);
            }
            ("synced", _) => me.update(cx, |p, cx| { p.synced = !p.synced; cx.notify(); }),
            ("add", _) => match v { "upload" => store::from_file(me, window, cx), "new" => store::fresh(me, window, cx), "link" if links(cx) => store::from_link(me, window, cx), _ => return false },
            ("file", Some(id)) if me.read(cx).files().iter().any(|f| f == v) => store::step(me, false, Some((id, Some(v.into()))), cx),
            ("more", Some(id)) => match v {
                "copy" => store::transfer_ask(me, id, false, window, cx),
                "move" if !ro => store::transfer_ask(me, id, true, window, cx),
                "rename" if !ro => store::rename(me, id, window, cx),
                "download" => c::download(cx, format!("/api/skills/download?{}", id.query("")), format!("{}.zip", id.name)),
                "delete" if me.read(cx).origin().2 => store::delete(me, id, window, cx),
                _ => return false,
            },
            ("update", Some(id)) if !ro && me.read(cx).origin().1 && links(cx) => store::update(me, id, window, cx),
            ("new-file", Some(id)) if !ro => store::new_file(me, id, window, cx),
            ("add-file", Some(id)) if !ro => store::add_file(me, id, cx),
            (what, Some(id)) => {
                let Some((path, edit)) = me.read(cx).file.as_ref().map(|f| (f.path.clone(), f.edit)) else { return false };
                match what {
                    "save-file" if edit => store::save_file(me, id, path, cx),
                    "download-file" => c::download(cx, format!("/api/skills/file-download?{}", id.query(&path)), path.rsplit('/').next().unwrap_or(&path).to_string()),
                    "delete-file" if !ro && path != "SKILL.md" => store::delete_file(me, id, path, window, cx),
                    _ => return false,
                }
            }
            _ => return false,
        }
        true
    }
}

/// A press from the frame's bar or foot.
fn press(me: &Entity<Skills>, name: &'static str, v: &str) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static {
    let (me, v) = (me.clone(), v.to_string());
    move |_, window, cx| { let (me, v) = (me.clone(), v.clone()); window.defer(cx, move |window, cx| { Skills::choose(&me, name, &v, window, cx); }); }
}

impl Skills {
    fn skill(&self, page: w::ViewPage, sk: &Value, d: &Value, cx: &Context<Self>) -> w::ViewPage {
        let mut head = vec![];
        if !s(sk, "problem").is_empty() { head.push(w::notice("skill-problem", w::Tone::Warn, s(sk, "problem")).into_any_element()); }
        if !s(d, "readOnlyReason").is_empty() { head.push(w::notice("skill-read-only", w::Tone::Info, s(d, "readOnlyReason")).icon(Ico::Lock).into_any_element()); }
        let mut page = head.into_iter().fold(page, |p, e| p.section(e));
        if !s(sk, "description").is_empty() { page = page.section(kit::words(s(sk, "description"))); }
        if sk["source"].is_object() { page = page.section(w::list_card().block(w::kv("skill-from", from(&sk["source"])))); }
        let mut card = w::list_card();
        for (i, f) in arr(d, "files").into_iter().enumerate() { card = card.row(w::set_row(("file", i), s(f, "path")).value(kit::bytes(n(f, "size"))).go(kit::act(cx, "file", s(f, "path")))); }
        let mut part = kit::part("st-files", "Files").child(card).words(left_out(d));
        if !t(sk, "readOnly") {
            part = part.right(kit::ctls().child(kit::button(self, cx, "new-file", "New", w::Kind::Default, true, Some(IconName::Plus), false)).child(kit::button(self, cx, "add-file", "Upload", w::Kind::Default, true, Some(IconName::Upload), false)));
        }
        page.section(part)
    }
}

/// "Only the first 200 are listed. 2 links in this folder are not shown."
fn left_out(d: &Value) -> String {
    let links = n(d, "skippedLinks") as usize;
    let first = if t(d, "more") { format!("Only the first {} are listed.", arr(d, "files").len()) } else { String::new() };
    let links = if links > 0 { format!("{} not shown.", kit::many(links, "link in this folder is", "links in this folder are")) } else { String::new() };
    [first, links].into_iter().filter(|t| !t.is_empty()).collect::<Vec<_>>().join(" ")
}

/// Where it came from.
fn from(src: &Value) -> Vec<w::Kv> {
    let (repo, path, url, commit) = (s(src, "repo"), s(src, "path"), s(src, "url"), s(src, "commit"));
    let mut l = vec![w::kv_row("From", if path.is_empty() { repo.clone() } else { format!("{repo}/{path}") }).copy_of(if url.is_empty() { format!("https://github.com/{repo}") } else { url })];
    if !s(src, "ref").is_empty() { l.push(w::kv_row("Branch or tag", s(src, "ref"))); }
    if !commit.is_empty() { l.push(w::kv_row("Commit", commit.chars().take(7).collect::<String>()).copy_of(commit)); }
    if t(src, "installedAt") { l.push(w::kv_row("Installed", kit::day(&src["installedAt"])).words()); }
    l
}

impl Render for Skills {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-skills");
        let me = cx.weak_entity();
        if let Some(e) = kit::waiting(self, Ico::Book, move |_, cx| if let Some(me) = me.upgrade() { store::load(&me, cx) }) { return w::view_page("settings-skills-page").form().scroll(&self.hold.scroll).section(e); }
        if let Some(f) = &self.file {
            let page = w::view_page("settings-skill-file").form().scroll(&self.scroll);
            let Some(e) = &f.text else { return page.section(w::empty_state(if f.large { "Too large to open here" } else { "Not a text file" }).icon(Ico::File).body("Download it to look at it.")); };
            // 4a: the shared text area's 12 come on top of the kit's own insets (12 and 8); the web's text stands 12 in.
            let h = sizes::CODE_H.min(window.viewport_size().height * sizes::CODE_PART);
            return page.section(w::textarea(e).px_0().py(T::S_1).font_family(T::MONO_DS).line_height(relative(sizes::CODE_LH)).h(h).readonly(!f.edit).aria_label(f.path.clone()));
        }
        if let Some((sk, d)) = self.at.as_ref().and_then(|(id, d)| Some((self.find(id)?, d))) { return self.skill(w::view_page("settings-skill").form().scroll(&self.scroll), sk, d, cx); }
        list::view(self, w::view_page("settings-skills-page").form().scroll(&self.hold.scroll), cx)
    }
}

pub fn make(cx: &mut App) -> Box<dyn PageView> { Box::new(View(cx.new(|_| Skills::new()))) }

struct View(Entity<Skills>);
impl PageView for View {
    fn view(&self) -> AnyView { self.0.clone().into() }
    fn opened(&self, cx: &mut App) { if self.0.read(cx).hold.stale() && self.0.read(cx).at.is_none() { store::load(&self.0, cx); } }
    fn dirty(&self, cx: &App) -> bool { self.0.read(cx).dirty(cx) }
    fn save(&self, window: &mut Window, cx: &mut App) { Skills::choose(&self.0, "save-file", "", window, cx); }
    // The next time it starts at the list.
    fn left(&self, cx: &mut App) { self.0.update(cx, |p, _| { p.turn += 1; p.at = None; p.file = None; }); }
    fn stale(&self, cx: &mut App) { self.0.update(cx, |p, _| p.hold.old()); }
    fn step(&self, cx: &App) -> Option<SharedString> {
        let p = self.0.read(cx);
        let id = &p.at.as_ref()?.0;
        Some(match &p.file { Some(f) => format!("{}/{}", id.name, f.path), None => id.name.clone() }.into())
    }
    fn up(&self, window: &mut Window, cx: &mut App) {
        let me = self.0.clone();
        let p = me.read(cx);
        let to = p.file.as_ref().and(p.at.as_ref()).map(|a| (a.0.clone(), None));
        let unsaved = p.dirty(cx);
        w::leave_if(unsaved, window, cx, w::act(move |_, cx| match &to {
            // A file: its skill, read again (its size may be another now).
            Some(to) => store::step(&me, true, Some(to.clone()), cx),
            None => { me.update(cx, |p, cx| { p.turn += 1; p.at = None; cx.notify(); }); frame_changed(cx); }
        }));
    }
    fn tools(&self, window: &mut Window, cx: &mut App) -> Vec<AnyElement> {
        let me = &self.0;
        let p = me.read(cx);
        if !p.hold.ready() { return vec![]; }
        let (ro, src, mine) = p.origin();
        if let Some(f) = &p.file {
            let bin = (!ro && f.path != "SKILL.md").then(|| w::icon_button("skill-file-bin", IconName::Trash, "Delete this file").on_click(press(me, "delete-file", "")).into_any_element());
            return [Some(w::icon_button("skill-file-get", IconName::Download, "Download").on_click(press(me, "download-file", "")).into_any_element()), bin].into_iter().flatten().collect();
        }
        let link = links(cx);
        let Some(id) = p.at.as_ref().map(|a| a.0.clone()) else {
            let me = me.clone();
            return vec![kit::opens("skills-add", move |a| w::primary_icon("skills-add", IconName::Plus, "Add").on_click(move |e, _, cx| {
                let item = |id: &str, label: &'static str, icon| w::MenuRow::item(id, label).icon(icon);
                let from = item("link", "Install from a link", IconName::GitBranch);
                let rows = vec![w::MenuRow::title("Add a skill"), item("upload", "Upload", IconName::Upload), item("new", "New", IconName::Plus), if link { from } else { from.unavailable("This server does not support it yet") }];
                let me = me.clone();
                kit::menu(&a, e.is_keyboard(), rows, cx, move |v, window, cx| { Skills::choose(&me, "add", &v, window, cx); });
            }).into_any_element(), window, cx).into_any_element()];
        };
        let mut l = vec![];
        if !ro && src && link { l.push(w::sized(w::look(gpui_component::button::Button::new("skill-update"), w::Kind::Default), Some("Update".into()), Some(IconName::RefreshCw), false, w::Ctl::Normal).on_click(press(me, "update", "")).into_any_element()); }
        let me = me.clone();
        l.push(kit::opens("skill-more", move |a| w::icon_button("skill-more", IconName::Ellipsis, format!("More for {}", id.name)).on_click(move |e, _, cx| {
            let item = |id: &str, label: &'static str, icon| w::MenuRow::item(id, label).icon(icon);
            let mut rows = vec![w::MenuRow::title(id.name.clone()), item("copy", "Copy to\u{2026}", IconName::Copy)];
            if !ro { rows.extend([item("move", "Move to\u{2026}", IconName::ArrowLeftRight), item("rename", "Rename\u{2026}", IconName::Pencil)]); }
            rows.push(item("download", "Download", IconName::Download));
            if mine { rows.push(item("delete", "Delete", IconName::Trash).danger().sep()); }
            let me = me.clone();
            kit::menu(&a, e.is_keyboard(), rows, cx, move |v, window, cx| { Skills::choose(&me, "more", &v, window, cx); });
        }).into_any_element(), window, cx).into_any_element());
        l
    }
    fn foot(&self, _: &mut Window, cx: &mut App) -> Vec<AnyElement> {
        let p = self.0.read(cx);
        if !p.file.as_ref().is_some_and(|f| f.edit) { return vec![]; }
        vec![if p.saving { w::busy("skill-file-save", "Save", w::Kind::Primary, w::Ctl::Normal).into_any_element() } else { w::primary("skill-file-save", "Save").on_click(press(&self.0, "save-file", "")).into_any_element() }]
    }
    fn act(&self, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> bool {
        let a = |i: usize| args.get(i).map(String::as_str).unwrap_or("");
        match name {
            "form" => sheet::drive(a(0), a(1), window, cx),
            "field" if a(0) == "text" => {
                let Some(e) = self.0.read(cx).file.as_ref().and_then(|f| f.text.clone()) else { return false };
                let v = a(1).to_string();
                e.update(cx, |e, cx| e.set_value(v, window, cx));
                self.0.update(cx, |_, cx| cx.notify());
                true
            }
            _ => Skills::choose(&self.0, name, a(0), window, cx),
        }
    }
    fn state(&self, cx: &App) -> Value {
        let p = self.0.read(cx);
        json!({ "state": p.hold.word(), "hold": p.hold.state(), "scopes": p.scopes().iter().map(|x| x.0.clone()).collect::<Vec<_>>(), "target": p.target, "rows": list::rows(p), "synced": p.synced, "links": links(cx),
            "open": p.at.as_ref().map(|a| json!({ "scope": a.0.scope, "name": a.0.name })), "files": p.files(), "source": p.origin().1,
            "file": p.file.as_ref().map(|f| json!({ "path": f.path, "text": p.typed(cx), "edit": f.edit, "dirty": p.dirty(cx) })), "saving": p.saving, "form": sheet::state(cx) })
    }
}

#[cfg(test)]
#[path = "page_tests.rs"]
mod tests;
