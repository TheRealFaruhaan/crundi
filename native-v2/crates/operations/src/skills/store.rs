//! Settings, Skills: what talks with the server, and the dialogs before it.
//! An answer that asks something back (`conflict`, `needsName`, `choose`) is
//! asked of the person, and the same is sent again with what they said.

use super::{common as c, kit::{self, arr, s, strs, t, with_window}, page::{frame_changed, Id, Skills}, sheet::{self, Field, Kind, Spec, Vals}};
use crate::services::kit as net;
use crundi_core::api::{ApiError, ApiResult};
use gpui::*;
use serde_json::{json, Value};
use std::path::PathBuf;

/// The list alone, as the page is opened.
pub fn load(me: &Entity<Skills>, cx: &mut App) { kit::read(me, |api| api.get("/api/skills"), |p, v, cx| { frame_changed(cx); p.take(v) }, cx); }

/// To the list, a skill, or a file of it: read, then on show. `fresh`: the
/// list is read again too (something was changed).
pub fn step(me: &Entity<Skills>, fresh: bool, to: Option<(Id, Option<String>)>, cx: &mut App) {
    let turn = me.update(cx, |p, _| { p.turn += 1; p.turn });
    let have = me.read(cx).at.clone();
    let (me, to2) = (me.downgrade(), to.clone());
    net::go(cx, move |api| {
        let list = if fresh { Some(net::meant(api.get("/api/skills"))?) } else { None };
        let Some((id, path)) = to2 else { return Ok((list, None, None)) };
        // (A file of the skill on show: what is known of it does.)
        let detail = match have { Some((h, d)) if !fresh && h == id && path.is_some() => d, _ => net::meant(api.get(&format!("/api/skills/detail?{}", id.query(""))))? };
        let file = match path { Some(p) => Some(net::meant(api.get(&format!("/api/skills/file?{}", id.query(&p))))?), None => None };
        Ok((list, Some(detail), file))
    }, move |r, cx| {
        let Some(me) = me.upgrade().filter(|me| me.read(cx).turn == turn) else { return };
        match r {
            Ok((list, detail, file)) => with_window(cx, |window, cx| {
                me.update(cx, |p, cx| { if let Some(l) = list { p.take(l); } p.show(to.map(|t| t.0).zip(detail), file, window, cx); });
                frame_changed(cx);
            }),
            Err(e) => net::err(cx, &kit::why(&e)),
        }
    });
}

/// `post`, whatever its status says: {ok:false, error} where nothing came back.
fn ask(cx: &mut App, work: impl FnOnce(&crundi_core::api::Api) -> ApiResult + Send + 'static, done: impl FnOnce(Value, &mut App) + 'static) {
    net::go(cx, work, move |r, cx| done(r.unwrap_or_else(|e| json!({ "ok": false, "error": kit::why(&e) })), cx));
}

fn installed(me: &Entity<Skills>, d: &Value, cx: &mut App) {
    let l: Vec<Id> = arr(d, "installed").into_iter().map(Id::of).collect();
    let one = l.len() == 1;
    net::ok(cx, &format!("Installed {}. New chats have {}.", if one { l[0].name.clone() } else { format!("{} skills", l.len()) }, if one { "it" } else { "them" }));
    let dropped = strs(d, "dropped");
    if !dropped.is_empty() { net::err(cx, &format!("Left out: {}", dropped.join(", "))); }
    step(me, true, l.into_iter().next().filter(|_| one).map(|id| (id, None)), cx);
}

/// (title, words) of the question before what is there is replaced.
fn replace_words(names: &[String], place: &str) -> (String, String) {
    let many = names.len() > 1;
    (if many { format!("Replace {} skills?", names.len()) } else { format!("Replace {}?", names.first().cloned().unwrap_or_default()) },
        format!("{} already in {place}. Every file in {} is removed first.", if many { format!("{} are", names.join(", ")) } else { "It is".into() }, if many { "them" } else { "it" }))
}
fn replace(me: &Entity<Skills>, d: &Value, scope: &str, yes: impl Fn(&mut App) + 'static, cx: &mut App) {
    let (title, body) = replace_words(&strs(d, "existing"), &me.read(cx).scope_name(scope));
    with_window(cx, |window, cx| kit::ask(title, body, "Replace", true, move |_, cx| yes(cx), window, cx));
}

fn failed(d: &Value, or: &str, cx: &mut App) { let e = s(d, "error"); net::err(cx, if e.is_empty() { or } else { &e }); }

// ─── The fields ───

fn name_field(value: &str, label: &'static str) -> Field {
    Field::new("name", Kind::Text, label, value).hint("skill-name").desc("Lowercase letters, digits and hyphens.").mono().required().check(|v| if v.chars().count() > 64 { "At most 64 letters".into() } else { String::new() })
}
fn place(p: &Skills, label: &'static str, now: &str) -> Field { Field::new("to", Kind::Pick(p.scopes()), label, now) }
fn of(v: &Vals, k: &str) -> String { v.get(k).map(|v| v.trim().to_string()).unwrap_or_default() }

// ─── Adding one ───

#[derive(Clone)]
struct Up { file: PathBuf, scope: String, name: String, over: bool }

fn file_name(p: &std::path::Path) -> String { p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default() }
/// A file of this PC as it is, to `path`.
fn send_file(api: &crundi_core::api::Api, path: &str, file: &std::path::Path) -> ApiResult {
    let bytes = std::fs::read(file).map_err(|e| ApiError::Status(0, format!("Could not read the file: {e}")))?;
    c::raw(api.post_with_progress(path, &bytes, &|_, _| {}))
}

pub fn from_file(me: &Entity<Skills>, window: &mut Window, cx: &mut App) {
    let p = me.read(cx);
    let spec = Spec { title: "Upload a skill".into(), ok: "Choose a file", intro: format!("A .zip or .skill archive with one or more skills, or a single SKILL.md. Up to {}.", kit::bytes(p.upload_limit())).into(), fields: vec![place(p, "Add to", &p.target)], ..Default::default() };
    let me = me.downgrade();
    sheet::open(spec, move |v, reply, cx| {
        reply.done(cx);
        let Some(me) = me.upgrade() else { return };
        let scope = of(&v, "to");
        me.update(cx, |p, _| p.target = scope.clone());
        crundi_shell::run(cx, || c::pick_file(true), move |file, cx| {
            let Some(file) = file else { return };
            let most = me.read(cx).upload_limit();
            if std::fs::metadata(&file).is_ok_and(|m| m.len() as f64 > most) { return net::err(cx, &format!("That file is too large: the limit is {}", kit::bytes(most))); }
            send(&me, Up { file, scope, name: String::new(), over: false }, cx);
        });
    }, window, cx);
}

fn send(me: &Entity<Skills>, q: Up, cx: &mut App) {
    let path = format!("/api/skills/upload?{}", c::query(&[("scope", &q.scope), ("filename", &file_name(&q.file)), ("name", &q.name), ("overwrite", if q.over { "1" } else { "" })]));
    let (me, file) = (me.clone(), q.file.clone());
    ask(cx, move |api| send_file(api, &path, &file), move |d, cx| {
        if d["ok"] == true { return installed(&me, &d, cx); }
        let me2 = me.clone();
        if t(&d, "conflict") { let scope = q.scope.clone(); return replace(&me, &d, &scope, move |cx| send(&me2, Up { over: true, ..q.clone() }, cx), cx); }
        if t(&d, "needsName") {
            let spec = Spec { title: "Name the skill".into(), ok: "Install", intro: "The upload does not say what it is called.".into(), fields: vec![name_field("", "Name")], ..Default::default() };
            return with_window(cx, |window, cx| sheet::open(spec, move |v, reply, cx| { reply.done(cx); send(&me2, Up { name: of(&v, "name"), ..q.clone() }, cx); }, window, cx));
        }
        failed(&d, "Could not install it", cx);
    });
}

pub fn fresh(me: &Entity<Skills>, window: &mut Window, cx: &mut App) {
    let p = me.read(cx);
    let what = Field::new("description", Kind::Area(3), "What it does and when to use it", "").desc("Claude decides by this when to use it.");
    let spec = Spec { title: "New skill".into(), ok: "Create", fields: vec![name_field("", "Name"), what, place(p, "Add to", &p.target)], ..Default::default() };
    let me = me.downgrade();
    sheet::open(spec, move |v, reply, cx| {
        let Some(me) = me.upgrade() else { return };
        let scope = of(&v, "to");
        me.update(cx, |p, _| p.target = scope.clone());
        let body = json!({ "scope": scope, "name": of(&v, "name"), "description": of(&v, "description") });
        net::go(cx, move |api| api.post("/api/skills/create", &body), move |r, cx| match net::meant(r) {
            Ok(d) => { reply.done(cx); step(&me, true, Some((Id::of(&d["skill"]), Some("SKILL.md".into()))), cx); }
            Err(e) => reply.refused(kit::why(&e), cx),
        });
    }, window, cx);
}

#[derive(Clone)]
struct Link { url: String, scope: String, skill: String, all: bool, over: bool }

pub fn from_link(me: &Entity<Skills>, window: &mut Window, cx: &mut App) {
    let p = me.read(cx);
    let url = Field::new("url", Kind::Text, "Link", "").hint("https://github.com/owner/repo --skill name").mono().required();
    let spec = Spec { title: "Install from a link".into(), ok: "Install", intro: "A GitHub link, or an npx skills add line. Only the skill\u{2019}s files are copied: nothing from the repository is run.".into(), fields: vec![url, place(p, "Add to", &p.target)], ..Default::default() };
    let me = me.downgrade();
    sheet::open(spec, move |v, reply, cx| {
        reply.done(cx);
        let Some(me) = me.upgrade() else { return };
        let scope = of(&v, "to");
        me.update(cx, |p, _| p.target = scope.clone());
        fetch(&me, Link { url: of(&v, "url"), scope, skill: String::new(), all: false, over: false }, cx);
    }, window, cx);
}

fn fetch(me: &Entity<Skills>, q: Link, cx: &mut App) {
    net::info(cx, "Fetching it");
    let body = json!({ "url": q.url, "scope": q.scope, "skill": q.skill, "all": q.all, "overwrite": q.over });
    let me = me.clone();
    ask(cx, move |api| c::post_raw(api, "/api/skills/install-from-link", &body), move |d, cx| {
        if d["ok"] == true { return installed(&me, &d, cx); }
        let me2 = me.clone();
        if t(&d, "conflict") { let scope = q.scope.clone(); return replace(&me, &d, &scope, move |cx| fetch(&me2, Link { over: true, ..q.clone() }, cx), cx); }
        if t(&d, "choose") {
            let all = arr(&d, "skills");
            let mut opts: Vec<(String, SharedString, SharedString)> = vec![(String::new(), format!("All {} of them", all.len()).into(), "".into())];
            opts.extend(all.iter().map(|x| (s(x, "name"), s(x, "name").into(), s(x, "description").into())));
            let spec = Spec { title: "Which skill?".into(), ok: "Install", intro: s(&d, "error").into(), fields: vec![Field::new("skill", Kind::Radio(opts), "", "")], ..Default::default() };
            return with_window(cx, |window, cx| sheet::open(spec, move |v, reply, cx| { reply.done(cx); let skill = of(&v, "skill"); fetch(&me2, Link { all: skill.is_empty(), skill, ..q.clone() }, cx); }, window, cx));
        }
        failed(&d, "Could not install it", cx);
    });
}

// ─── A skill ───

pub fn rename(me: &Entity<Skills>, id: Id, window: &mut Window, cx: &mut App) {
    let spec = Spec { title: format!("Rename {}", id.name).into(), ok: "Rename", fields: vec![name_field(&id.name, "New name")], ..Default::default() };
    let me = me.downgrade();
    sheet::open(spec, move |v, reply, cx| {
        let (me, body) = (me.clone(), json!({ "scope": id.scope, "name": id.name, "to": of(&v, "name") }));
        net::go(cx, move |api| api.post("/api/skills/rename", &body), move |r, cx| match net::meant(r) {
            Ok(d) => { reply.done(cx); if let Some(me) = me.upgrade() { step(&me, true, Some((Id::of(&d["skill"]), None)), cx); } }
            Err(e) => reply.refused(kit::why(&e), cx),
        });
    }, window, cx);
}

/// Where a copy goes unless said otherwise: the other kind of place.
fn other(scopes: &[(String, SharedString)], from: &str) -> String {
    if from == "global" || from == "synced" { scopes.iter().find(|x| x.0 != from).map(|x| x.0.clone()).unwrap_or_else(|| "global".into()) } else { "global".into() }
}

#[derive(Clone)]
struct Move { id: Id, to: String, name: String, away: bool, over: bool }

pub fn transfer_ask(me: &Entity<Skills>, id: Id, away: bool, window: &mut Window, cx: &mut App) {
    let p = me.read(cx);
    let what = if away { "Move" } else { "Copy" };
    let spec = Spec { title: format!("{what} {}", id.name).into(), ok: what, fields: vec![place(p, "To", &other(&p.scopes(), &id.scope)), name_field(&id.name, "Under the name")], ..Default::default() };
    let me = me.downgrade();
    sheet::open(spec, move |v, reply, cx| { reply.done(cx); if let Some(me) = me.upgrade() { transfer(&me, Move { id: id.clone(), to: of(&v, "to"), name: of(&v, "name"), away, over: false }, cx); } }, window, cx);
}

fn transfer(me: &Entity<Skills>, q: Move, cx: &mut App) {
    let body = json!({ "scope": q.id.scope, "name": q.id.name, "to": q.to, "as": q.name, "move": q.away, "overwrite": q.over });
    let me = me.clone();
    ask(cx, move |api| c::post_raw(api, "/api/skills/transfer", &body), move |d, cx| {
        if d["ok"] == true {
            let id = Id::of(&d["skill"]);
            net::ok(cx, &format!("{} to {}", if q.away { "Moved" } else { "Copied" }, me.read(cx).scope_name(&id.scope)));
            return step(&me, true, Some((id, None)), cx);
        }
        if t(&d, "conflict") { let (me2, to) = (me.clone(), q.to.clone()); return replace(&me, &d, &to, move |cx| transfer(&me2, Move { over: true, ..q.clone() }, cx), cx); }
        failed(&d, "Could not do that", cx);
    });
}

pub fn update(me: &Entity<Skills>, id: Id, window: &mut Window, cx: &mut App) {
    let (me, body, id2) = (me.downgrade(), json!({ "scope": id.scope, "name": id.name }), id.clone());
    kit::sure(format!("Update {}?", id.name), "It is installed again from where it came from. Its files are replaced, with any change made here.", "Update", false, move |api| api.post("/api/skills/update-from-source", &body), move |d, cx| {
        if t(&d, "upToDate") { return net::info(cx, &format!("{} is up to date", id2.name)); }
        let commit: String = s(&d["source"], "commit").chars().take(7).collect();
        net::ok(cx, &format!("Updated {}{}. New chats have it.", id2.name, if commit.is_empty() { String::new() } else { format!(" to {commit}") }));
        if let Some(me) = me.upgrade() { step(&me, true, Some((id2.clone(), None)), cx); }
    }, window, cx);
}

pub fn delete(me: &Entity<Skills>, id: Id, window: &mut Window, cx: &mut App) {
    let (me, body) = (me.downgrade(), json!({ "scope": id.scope, "name": id.name }));
    kit::sure(format!("Delete {}?", id.name), "The skill and all its files are deleted. This cannot be undone.", "Delete", true, move |api| api.post("/api/skills/delete", &body),
        move |_, cx| if let Some(me) = me.upgrade() { step(&me, true, None, cx) }, window, cx);
}

// ─── Its files ───

pub fn new_file(me: &Entity<Skills>, id: Id, window: &mut Window, cx: &mut App) {
    let there = me.read(cx).files();
    let path = Field::new("path", Kind::Text, "Path in the skill", "").hint("reference/notes.md").mono().required().check(move |v| if there.iter().any(|f| f == v.trim()) { "There is one with this name".into() } else { String::new() });
    let me = me.downgrade();
    sheet::open(Spec { title: "New file".into(), ok: "Create", fields: vec![path], ..Default::default() }, move |v, reply, cx| {
        let (me, id, body) = (me.clone(), id.clone(), json!({ "scope": id.scope, "name": id.name, "path": of(&v, "path"), "content": "" }));
        net::go(cx, move |api| api.post("/api/skills/file", &body), move |r, cx| match net::meant(r) {
            Ok(d) => { reply.done(cx); if let Some(me) = me.upgrade() { step(&me, true, Some((id, Some(s(&d, "path")))), cx); } }
            Err(e) => reply.refused(kit::why(&e), cx),
        });
    }, window, cx);
}

pub fn add_file(me: &Entity<Skills>, id: Id, cx: &mut App) {
    let me = me.clone();
    crundi_shell::run(cx, || c::pick_file(false), move |file, cx| {
        let Some(file) = file else { return };
        let name = file_name(&file);
        let there = me.read(cx).files().contains(&name);
        let go = { let name = name.clone(); move |cx: &mut App| put_file(&me, &id, &file, &name, cx) };
        if !there { return go(cx); }
        with_window(cx, |window, cx| kit::ask(format!("Replace {name}?"), "The skill has a file with this name.", "Replace", true, move |_, cx| go(cx), window, cx));
    });
}
fn put_file(me: &Entity<Skills>, id: &Id, file: &std::path::Path, name: &str, cx: &mut App) {
    let (path, file, me, id, name) = (format!("/api/skills/file-upload?{}", id.query(name)), file.to_path_buf(), me.clone(), id.clone(), name.to_string());
    net::go(cx, move |api| send_file(api, &path, &file), move |r, cx| match net::meant(r) {
        Ok(_) => { net::ok(cx, &format!("Added {name}")); step(&me, true, Some((id, None)), cx); }
        Err(e) => net::err(cx, &kit::why(&e)),
    });
}

pub fn save_file(me: &Entity<Skills>, id: Id, path: String, cx: &mut App) {
    let p = me.read(cx);
    let Some(text) = p.typed(cx).filter(|_| !p.saving) else { return };
    let turn = p.turn;
    me.update(cx, |p, cx| { p.saving = true; cx.notify(); });
    frame_changed(cx);
    let (me, body) = (me.downgrade(), json!({ "scope": id.scope, "name": id.name, "path": path, "content": text }));
    net::go(cx, move |api| api.post("/api/skills/file", &body), move |r, cx| {
        let r = net::meant(r);
        // (Another step by now: that file's Save is over.)
        let _ = me.update(cx, |p, cx| if p.turn == turn { p.saving = false; if let (Ok(_), Some(f)) = (&r, &mut p.file) { f.was = text; } p.hold.old(); cx.notify(); });
        frame_changed(cx);
        match r { Ok(_) => net::ok(cx, "Saved"), Err(e) => net::err(cx, &format!("Not saved: {}", kit::why(&e))) }
    });
}

pub fn delete_file(me: &Entity<Skills>, id: Id, path: String, window: &mut Window, cx: &mut App) {
    let (me, body) = (me.downgrade(), json!({ "scope": id.scope, "name": id.name, "path": path }));
    kit::sure(format!("Delete {path}?"), "It is removed from the skill.", "Delete", true, move |api| api.post("/api/skills/file-delete", &body),
        move |_, cx| if let Some(me) = me.upgrade() { step(&me, true, Some((id.clone(), None)), cx) }, window, cx);
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn what_is_replaced() {
        let l = |n: &[&str]| n.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(replace_words(&l(&["tides"]), "Harbour"), ("Replace tides?".into(), "It is already in Harbour. Every file in it is removed first.".into()));
        assert_eq!(replace_words(&l(&["a", "b"]), "Harbour"), ("Replace 2 skills?".into(), "a, b are already in Harbour. Every file in them is removed first.".into()));
    }

    #[test]
    fn where_a_copy_goes() {
        let l = [("global".to_string(), "Every project".into()), ("project:a".to_string(), "A".into())];
        assert_eq!((other(&l, "global"), other(&l, "project:a"), other(&l[..1], "global")), ("project:a".into(), "global".into(), "global".into()));
    }
}
