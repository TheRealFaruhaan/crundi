//! Files' menus (F3, F4) and what they ask: New file, New folder, Rename, Delete. A menu's rows are made when it opens
//! and are pure; the same acts stand in the row's "…", its right click, the keys and the foot.

use super::{git_link::{self, GitView}, store::*, *};
use crundi_core::files as rules;

/// Said where a server is too old for an act (the act stays, greyed).
pub const NOT_HERE: &str = "Not supported by this server";

/// What a row's menu depends on.
#[derive(Clone, Debug, Default)]
pub struct About {
    pub inside: bool,
    /// The server's file manager, when it runs here.
    pub manager: Option<String>,
    /// How many wait to be put somewhere.
    pub clip: Option<usize>,
    /// Rename and New folder: false on a server without them.
    pub rename: bool,
    pub git: bool,
}

fn item(id: &str, label: impl Into<SharedString>, icon: IconName) -> w::MenuRow { w::MenuRow::item(id, label).icon(icon) }
fn may(r: w::MenuRow, can: bool) -> w::MenuRow { if can { r } else { r.unavailable(NOT_HERE) } }
/// A separator before the first of `rows`.
fn group(out: &mut Vec<w::MenuRow>, rows: Vec<w::MenuRow>) { for (i, r) in rows.into_iter().enumerate() { out.push(if i == 0 { r.sep() } else { r }); } }
fn items(n: usize) -> String { if n == 1 { String::new() } else { format!(" {n} items") } }

/// One row's menu.
pub fn row_items(e: &Entry, a: &About) -> Vec<w::MenuRow> {
    let mut out = vec![w::MenuRow::title(e.name.clone()), item("open", "Open", if e.is_dir { IconName::Folder } else { IconName::File })];
    if !e.is_dir { out.push(item("window", "Open in a window", IconName::Square)); }
    if !e.is_dir && rules::is_source_picture(&e.name) { out.push(item("source", "Edit the source", IconName::Pencil)); }
    out.push(item("select", "Select", IconName::SquareCheck));
    let mut g = vec![];
    if a.inside {
        g.push(item("cut", "Cut", IconName::Scissors).key("Ctrl X"));
        g.push(item("copy", "Copy", IconName::Copy).key("Ctrl C"));
        if let Some(n) = a.clip {
            if e.is_dir { g.push(item("paste-in", format!("Paste{} inside \u{201c}{}\u{201d}", items(n), e.name), IconName::Clipboard)); }
            g.push(item("paste", format!("Paste{} here", items(n)), IconName::Clipboard));
        }
    }
    g.push(item("path", "Copy the path", IconName::Copy));
    if a.inside { g.push(may(item("rename", "Rename\u{2026}", IconName::Pencil).key("F2"), a.rename)); }
    group(&mut out, g);
    if a.git && !e.is_dir { group(&mut out, vec![item("history", "File history", IconName::Clock), item("blame", "Blame", IconName::User)]); }
    let mut g = vec![];
    if a.inside { g.push(item("new-file", "New file", IconName::Plus)); g.push(may(item("new-folder", "New folder", IconName::Folder), a.rename)); }
    if !e.is_dir { g.push(item("download", "Download", IconName::Download)); }
    group(&mut out, g);
    if let Some(m) = &a.manager {
        let mut g = vec![];
        if !e.is_dir { g.push(item("ext", "Open externally", IconName::ExternalLink)); }
        g.push(item(if e.is_dir { "ext" } else { "reveal" }, format!("{} in {m}", if e.is_dir { "Open" } else { "Reveal" }), IconName::Folder));
        group(&mut out, g);
    }
    if a.inside { group(&mut out, vec![item("delete", "Delete\u{2026}", IconName::Trash).danger()]); }
    out
}

/// The menu of several chosen rows.
pub fn many_items(n: usize, files: usize, a: &About) -> Vec<w::MenuRow> {
    let mut out = vec![w::MenuRow::title(format!("{n} selected"))];
    if a.inside { out.push(item("cut", "Cut", IconName::Scissors).key("Ctrl X")); out.push(item("copy", "Copy", IconName::Copy).key("Ctrl C")); }
    out.push(item("path", "Copy the paths", IconName::Copy));
    if files > 0 { group(&mut out, vec![item("download", if files == 1 { "Download".to_string() } else { format!("Download {files} files") }, IconName::Download)]); }
    if a.inside { group(&mut out, vec![item("delete", "Delete\u{2026}", IconName::Trash).danger()]); }
    out
}

/// The menu on the list's empty space: the folder on show, `said`.
pub fn space_items(said: &str, a: &About) -> Vec<w::MenuRow> {
    let mut out = vec![w::MenuRow::title(said.to_string()), item("new-file", "New file", IconName::Plus), may(item("new-folder", "New folder", IconName::Folder), a.rename)];
    if let Some(n) = a.clip { group(&mut out, vec![item("paste", format!("Paste{} here", items(n)), IconName::Clipboard)]); }
    out
}

impl FilesStore {
    pub fn about(&self, path: &str, cx: &App) -> About {
        About {
            inside: self.inside(), manager: self.dir.as_ref().and_then(|d| d.manager.clone()), clip: self.clip_here().map(|c| c.paths.len()),
            rename: crundi_shell::caps::has(cx, "files-rename") != Some(false), git: git_link::can(&self.project, path, cx),
        }
    }
    fn many(&self, path: &str) -> bool { self.sel.len() > 1 && self.is_on(path) }

    /// A row's menu, or that of the chosen ones it is one of.
    pub fn menu_rows(&mut self, path: &str, cx: &mut Context<Self>) -> Vec<w::MenuRow> {
        let Some(e) = self.entry(path) else { return vec![] };
        let a = self.about(path, cx);
        if self.many(path) { let c = self.chosen(); return many_items(c.len(), c.iter().filter(|e| !e.is_dir).count(), &a); }
        if !self.pick { self.pick_one(path, cx); }
        row_items(&e, &a)
    }
    pub fn space_rows(&self, cx: &App) -> Vec<w::MenuRow> {
        // Outside the project, and over a search, there is nothing to make here.
        let Some(d) = self.dir.as_ref().filter(|d| d.inside && self.found.is_none() && self.lost.is_none()) else { return vec![] };
        space_items(&self.said(&d.path), &self.about(&d.path, cx))
    }
}

/// What a menu's row does, on the row at `path` (or the chosen ones it is one of).
pub fn run(st: &Entity<FilesStore>, id: &str, path: &str, window: &mut Window, cx: &mut App) {
    let (project, of, many, e, beside, here) = {
        let f = st.read(cx);
        let e = f.entry(path);
        // In a folder; on a file, beside it.
        let beside = match &e { Some(e) if e.is_dir => e.path.clone(), _ => rules::parent_of(path).to_string() };
        let here = if f.found.is_some() { f.dir.as_ref().map(|d| d.path.clone()).unwrap_or_default() } else { rules::parent_of(path).to_string() };
        (f.project.clone(), f.acting(path), f.many(path), e, beside, here)
    };
    let paths: Vec<String> = of.iter().map(|e| e.path.clone()).collect();
    match id {
        "open" => if let Some(e) = e { open_entry(st, &e, true, false, cx) },
        "window" => wins::open_window(&project, path, cx),
        "source" => if let Some(e) = e { open_entry(st, &e, false, true, cx) },
        "select" => st.update(cx, |f, cx| f.select(path, cx)),
        "cut" | "copy" => st.update(cx, |f, cx| f.set_clip(id == "cut", paths, cx)),
        "paste-in" => st.update(cx, |f, cx| f.paste(path.to_string(), cx)),
        "paste" => st.update(cx, |f, cx| f.paste(here, cx)),
        "path" => copy_paths(&project, &paths, cx),
        "rename" => if let Some(e) = e { rename(st, e, window, cx) },
        "history" => git_link::go(&project, path, GitView::History, cx),
        "blame" => git_link::go(&project, path, GitView::Blame, cx),
        "new-file" => create(st, false, beside, window, cx),
        "new-folder" => create(st, true, beside, window, cx),
        "download" => {
            let files = of.iter().filter(|e| !e.is_dir).map(|e| (e.path.clone(), e.size)).collect();
            st.update(cx, |f, cx| { if many { f.choose(vec![], false, cx); } f.download(project, files, cx) });
        }
        "ext" => shell_act("open", &project, path, cx),
        "reveal" => shell_act("reveal", &project, path, cx),
        "delete" => remove(st, of, window, cx),
        _ => {}
    }
}

/// What the empty space's menu does.
pub fn run_space(st: &Entity<FilesStore>, id: &str, window: &mut Window, cx: &mut App) {
    let Some(here) = st.read(cx).dir.as_ref().map(|d| d.path.clone()) else { return };
    match id { "new-file" => create(st, false, here, window, cx), "new-folder" => create(st, true, here, window, cx), "paste" => st.update(cx, |f, cx| f.paste(here, cx)), _ => {} }
}

/// Open a row: a folder unfolds in the tree (`into`: is gone into), a file is a tab beside the list.
pub fn open_entry(st: &Entity<FilesStore>, e: &Entry, into: bool, source: bool, cx: &mut App) {
    if e.is_dir { return st.update(cx, |f, cx| if f.tree() && !into { f.fold(&e.path, None, cx) } else { f.go(e.path.clone(), cx) }); }
    let project = st.read(cx).project.clone();
    wins::open_tab(&project, &e.path, source, e.size, cx);
}

/// The whole paths, one under the other.
pub fn copy_paths(project: &str, paths: &[String], cx: &mut App) {
    let root = wins::root_of(project, cx);
    let t = paths.iter().map(|p| wins::full_path(&root, p)).collect::<Vec<_>>().join("\n");
    crate::note_copy(cx, t.clone());
    w::copy_text(t, &if paths.len() == 1 { "Path copied".to_string() } else { format!("{} paths copied", paths.len()) }, cx);
}

/// The server's own desktop opens it, or shows where it is.
pub fn shell_act(act: &str, project: &str, path: &str, cx: &mut App) {
    let body = json!({ "project": project, "file": path, "act": act });
    crundi_shell::call(cx, move |api| api.post("/api/files/shell", &body), |r, cx| match r {
        Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(false) => toast(cx, err_of(&v, "That did not work"), w::Toast::Error),
        Err(e) => toast(cx, e, w::Toast::Error),
        _ => {}
    });
}

/// What is wrong with a name typed, before the server is asked. `was`: the name it has now.
pub fn name_error(name: &str, was: &str, taken: &[String]) -> Option<String> {
    if name.is_empty() { return Some("Enter a name".into()); }
    if let Some(e) = rules::bad_name(name) { return Some(e.into()); }
    // Only its capitals changed: its own name is not in the way.
    (name != was && name.to_lowercase() != was.to_lowercase() && taken.iter().any(|t| t == name)).then(|| format!("{name} is already here"))
}

/// The words of a refusal under the name's field.
fn refusal(e: &Refused, what: &str) -> String { if missing(e) { format!("{what} is not supported by this server") } else if e.1.is_empty() { "That did not work".into() } else { e.1.clone() } }

/// New file, New folder (F3): the name asked, never over one that is there; what was typed stays with why it was refused.
pub fn create(st: &Entity<FilesStore>, folder: bool, dir: String, window: &mut Window, cx: &mut App) {
    let (project, taken, said) = { let f = st.read(cx); (f.project.clone(), f.names_in(&dir), f.said(&dir)) };
    let what = if folder { "New folder" } else { "New file" };
    let form = w::Form { title: format!("{what} in {said}").into(), ok: "Create".into(), fields: vec![w::FormField::new("name", "Name", "").placeholder(if folder { "" } else { "name.js" }).required()], ..Default::default() };
    let st = st.clone();
    w::form(window, cx, form, move |values, reply, _, cx| {
        let name = values.first().map(|v| v.1.trim().to_string()).unwrap_or_default();
        if let Some(e) = name_error(&name, "", &taken) { return reply.refused(e, Some("name"), cx); }
        let Some(api) = crundi_shell::api(cx) else { return reply.refused("You are signed out", None, cx) };
        let body = json!({ "project": project, "dir": dir, "name": name });
        let (st, project, dir) = (st.clone(), project.clone(), dir.clone());
        crundi_shell::run(cx, move || answered(api.post(if folder { "/api/files/mkdir" } else { "/api/files/create" }, &body)), move |r, cx| match r {
            Err(e) => reply.refused(refusal(&e, what), Some("name"), cx),
            Ok(v) => {
                let path = match s(&v, "path") { p if p.is_empty() => rules::join(&dir, &name), p => p };
                crate::with_window(cx, move |window, cx| {
                    reply.done(window, cx);
                    if st.read(cx).project != project { return; }
                    toast(cx, format!("Created {}", base_name(&path)), w::Toast::Success);
                    st.update(cx, |f, cx| f.made(&dir, &path, cx));
                    // An empty file is for typing in.
                    if !folder { wins::open_tab_to_edit(&project, &path, cx); }
                });
            }
        });
    }, |_, _, _| {});
}

/// Rename (F3): open files, the choice, a cut mark and unfolded folders follow.
pub fn rename(st: &Entity<FilesStore>, e: Entry, window: &mut Window, cx: &mut App) {
    if crundi_shell::caps::has(cx, "files-rename") == Some(false) { return toast(cx, "Rename is not supported by this server".into(), w::Toast::Info); }
    let dir = rules::parent_of(&e.path).to_string();
    let (project, taken) = { let f = st.read(cx); (f.project.clone(), f.names_in(&dir)) };
    let form = w::Form { title: format!("Rename {}", e.name).into(), ok: "Rename".into(), fields: vec![w::FormField::new("name", "Name", e.name.clone()).required()], ..Default::default() };
    let st = st.clone();
    w::form(window, cx, form, move |values, reply, window, cx| {
        let name = values.first().map(|v| v.1.trim().to_string()).unwrap_or_default();
        if name == e.name { return reply.done(window, cx); }
        if let Some(why) = name_error(&name, &e.name, &taken) { return reply.refused(why, Some("name"), cx); }
        let Some(api) = crundi_shell::api(cx) else { return reply.refused("You are signed out", None, cx) };
        let body = json!({ "project": project, "file": e.path, "name": name });
        let (st, project, from, dir) = (st.clone(), project.clone(), e.path.clone(), dir.clone());
        crundi_shell::run(cx, move || answered(api.post("/api/files/rename", &body)), move |r, cx| match r {
            Err(e) => reply.refused(refusal(&e, "Rename"), Some("name"), cx),
            Ok(v) => {
                let to = match s(&v, "path") { p if p.is_empty() => rules::join(&dir, &name), p => p };
                crate::with_window(cx, move |window, cx| {
                    reply.done(window, cx);
                    transfers::follow(&project, &from, &to, cx);
                    toast(cx, format!("Renamed to {}", base_name(&to)), w::Toast::Success);
                    st.update(cx, |f, cx| if f.project == project { f.refresh(cx) });
                });
            }
        });
    }, |_, _, _| {});
}

/// The question before a delete: its title and its words.
pub fn delete_words(rows: &[Entry], unsaved: &[String]) -> (String, String) {
    let (one, dirs) = (if rows.len() == 1 { rows.first() } else { None }, rows.iter().filter(|e| e.is_dir).count());
    let files = rows.len() - dirs;
    let title = match one { Some(e) => format!("Delete \u{201c}{}\u{201d}?", e.name), None => format!("Delete {}{}{}?", if files > 0 { plural(files, "file") } else { String::new() }, if files > 0 && dirs > 0 { " and " } else { "" }, if dirs > 0 { plural(dirs, "folder") } else { String::new() }) };
    let mut body = format!("This permanently removes {} from disk and cannot be undone.", if one.is_some() { "it" } else { "them" });
    if one.is_some() && dirs > 0 { body.push_str(" It is a folder: everything in it goes too."); } else if dirs > 0 { body.push_str(&format!(" Everything in the {} goes too.", if dirs == 1 { "folder" } else { "folders" })); }
    if !unsaved.is_empty() { body.push_str(&format!("\n\n{} {} open with changes that are not saved.", unsaved.join(", "), if unsaved.len() == 1 { "is" } else { "are" })); }
    (title, body)
}

/// Delete asks first; those that could not be deleted are named, with why.
pub fn remove(st: &Entity<FilesStore>, rows: Vec<Entry>, window: &mut Window, cx: &mut App) {
    if rows.is_empty() { return; }
    let project = st.read(cx).project.clone();
    let unsaved = wins::unsaved_under(&project, &rows.iter().map(|e| e.path.clone()).collect::<Vec<_>>(), cx);
    let (title, body) = delete_words(&rows, &unsaved);
    let root = st.read(cx).root().to_string();
    let lose = if rows.len() == 1 { vec![] } else { rows.iter().map(|e| w::Lose::file("", rules::rel(&root, &e.path), 0, 0)).collect() };
    let form = w::Form { title: title.into(), intro: body.into(), ok: "Delete".into(), danger: true, lose, ..Default::default() };
    let st = st.clone();
    w::form(window, cx, form, move |_, reply, _, cx| {
        let Some(api) = crundi_shell::api(cx) else { return reply.refused("You are signed out", None, cx) };
        let (rows, project, st, p2) = (rows.clone(), project.clone(), st.clone(), project.clone());
        crundi_shell::run(cx, move || {
            let (mut gone, mut bad) = (vec![], vec![]);
            for e in rows {
                match answered(api.post("/api/files/delete", &json!({ "project": p2, "file": e.path }))) {
                    Ok(_) => gone.push(e),
                    // It is not there: that is what was asked for.
                    Err(r) if r.0 == 404 && r.1 == "Not found" => gone.push(e),
                    Err(r) => bad.push(format!("{}: {}", e.name, if r.1.is_empty() { "refused" } else { &r.1 })),
                }
            }
            (gone, bad)
        }, move |(gone, bad), cx| {
            if gone.is_empty() && bad.len() == 1 { return reply.refused(bad[0].clone(), None, cx); }
            crate::with_window(cx, move |window, cx| {
                reply.done(window, cx);
                let paths: Vec<String> = gone.iter().map(|e| e.path.clone()).collect();
                wins::deleted(&project, &paths, cx);
                if !gone.is_empty() { toast(cx, format!("Deleted {}", if gone.len() == 1 { gone[0].name.clone() } else { format!("{} items", gone.len()) }), w::Toast::Success); }
                if !bad.is_empty() { toast(cx, format!("Not deleted. {}", few(&bad)), w::Toast::Error); }
                st.update(cx, |f, cx| f.went(&project, &paths, cx));
            });
        });
    }, |_, _, _| {});
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn e(name: &str, is_dir: bool) -> Entry { Entry { name: name.into(), path: format!("/p/{name}"), is_dir, size: 1, dir: String::new() } }
    fn ids(l: &[w::MenuRow]) -> String { l.iter().map(|r| format!("{}{}{}", if r.sep { "| " } else { "" }, if r.id.is_empty() { "#" } else { &r.id }, if r.off { "-" } else { "" })).collect::<Vec<_>>().join(" ") }

    #[test]
    fn a_rows_menu() {
        let a = About { inside: true, manager: None, clip: None, rename: true, git: false };
        assert_eq!(ids(&row_items(&e("a.js", false), &a)), "# open window select | cut copy path rename | new-file new-folder download | delete");
        assert_eq!(ids(&row_items(&e("src", true), &About { clip: Some(2), manager: Some("Explorer".into()), rename: false, ..a.clone() })), "# open select | cut copy paste-in paste path rename- | new-file new-folder- | ext | delete");
        assert_eq!(ids(&row_items(&e("x.svg", false), &About { git: true, manager: Some("Finder".into()), ..a.clone() })), "# open window source select | cut copy path rename | history blame | new-file new-folder download | ext reveal | delete");
        // Outside the project nothing is changed.
        assert_eq!(ids(&row_items(&e("a.js", false), &About { inside: false, ..a.clone() })), "# open window select | path | download");
        assert_eq!(ids(&many_items(3, 2, &a)), "# cut copy path | download | delete");
        assert_eq!(ids(&many_items(2, 0, &About { inside: false, ..a.clone() })), "# path");
        assert_eq!(ids(&space_items("p", &About { clip: Some(1), rename: false, ..a })), "# new-file new-folder- | paste");
    }

    #[test]
    fn names_that_are_refused() {
        let taken = ["a.js".to_string(), "README.md".into()];
        assert_eq!(name_error("b.js", "a.js", &taken), None);
        assert_eq!(name_error("a.js", "", &taken).as_deref(), Some("a.js is already here"));
        assert_eq!(name_error("readme.md", "README.md", &taken), None, "its capitals alone");
        assert!(name_error("", "", &taken).is_some() && name_error("a/b", "", &taken).is_some() && name_error("..", "", &taken).is_some());
        assert_eq!(refusal(&(404, "Not found".into()), "Rename"), "Rename is not supported by this server");
        assert_eq!(refusal(&(409, "x is already here".into()), "Rename"), "x is already here");
    }

    #[test]
    fn what_a_delete_says() {
        let (t, b) = delete_words(&[e("src", true)], &["a.js".into()]);
        assert_eq!(t, "Delete \u{201c}src\u{201d}?");
        assert!(b.contains("everything in it goes too") && b.ends_with("a.js is open with changes that are not saved."));
        let (t, b) = delete_words(&[e("src", true), e("a", false), e("b", false)], &[]);
        assert_eq!(t, "Delete 2 files and 1 folder?");
        assert!(b.contains("removes them") && b.ends_with("Everything in the folder goes too."));
    }
}
