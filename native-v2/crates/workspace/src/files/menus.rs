//! Files' menus and what they ask: New file, Delete.

use super::*;

/// What is wrong with a new file's name: one name in the folder, never a
/// path (the server says the same, and refuses a name that is taken).
pub fn new_file_name_error(name: &str) -> Option<&'static str> {
    if name.is_empty() { return Some("Enter a name"); }
    crundi_core::files::bad_name(name)
}

/// Where a row's New file goes: inside a folder; beside a file (a search
/// lists files from other folders, so its own folder is taken from its path).
pub fn new_file_dir(path: &str, is_dir: bool, here: &str, searching: bool) -> String {
    if is_dir { return path.to_string(); }
    if !searching { return here.to_string(); }
    match path.rfind(['/', '\\']) { Some(0) => path[..1].to_string(), Some(i) => path[..i].to_string(), None => here.to_string() }
}

/// POST /api/files/create's answer: the new file's path, or the toast's words.
/// An older server has no such route (its catch-all 404 "Not found").
pub fn create_answer(r: Result<Value, crundi_core::api::ApiError>) -> Result<String, String> {
    use crundi_core::api::ApiError;
    match r {
        Ok(v) if v.get("ok").is_some_and(truthy) => Ok(s(&v, "path")),
        Ok(v) => Err(format!("New file failed: {}", err_of(&v, "unknown"))),
        Err(ApiError::Status(404, m)) if m == "Not found" => Err("New file is not supported by this server".into()),
        Err(ApiError::Status(_, m)) if !m.is_empty() => Err(format!("New file failed: {m}")),
        Err(e) => Err(format!("New file failed: {e}")),
    }
}

/// The row menu's items (openFileMenu). `fm`: the file manager's name when
/// the server runs here; `clip`: how many are waiting to be pasted.
pub fn row_menu_items(dir: bool, name: &str, fm: Option<&str>, clip: Option<usize>, inside: bool) -> Vec<w::MenuEntry> {
    let mut items = vec![w::MenuEntry::new("open", "Open").icon(if dir { IconName::Folder } else { IconName::File })];
    if !dir && crundi_core::files::is_source_picture(name) { items.push(w::MenuEntry::new("source", "Edit the source").icon(IconName::Pencil)); }
    items.push(w::MenuEntry::new("new-file", "New file").icon(IconName::Plus).sep());
    if let Some(fm) = fm {
        if !dir { items.push(w::MenuEntry::new("ext", "Open externally").icon(IconName::ExternalLink).sep()); }
        let it = w::MenuEntry::new(if dir { "shell-open" } else { "reveal" }, if dir { format!("Open in {fm}") } else { format!("Reveal in {fm}") }).icon(IconName::Folder);
        items.push(if dir { it.sep() } else { it });
    }
    items.push(w::MenuEntry::new("cut", "Cut").icon(IconName::Scissors).sep());
    items.push(w::MenuEntry::new("copy", "Copy").icon(IconName::Copy));
    if let Some(n) = clip {
        let what = if n == 1 { String::new() } else { format!(" {n} items") };
        if dir { items.push(w::MenuEntry::new("paste-into", format!("Paste{what} inside \u{201c}{name}\u{201d}")).icon(IconName::Clipboard)); }
        if inside { items.push(w::MenuEntry::new("paste-here", format!("Paste{what}{}", if dir { " in the current folder" } else { " here" })).icon(IconName::Clipboard)); }
    }
    items.push(w::MenuEntry::new("path", "Copy path").icon(IconName::Copy).sep());
    if !dir { items.push(w::MenuEntry::new("download", "Download").icon(IconName::Download)); }
    items.push(w::MenuEntry::new("delete", "Delete").icon(IconName::Trash).danger().sep());
    items
}

/// The menu on the list's empty space: the folder on show.
pub fn space_menu_items(clip: Option<usize>) -> Vec<w::MenuEntry> {
    let mut items = vec![w::MenuEntry::new("new-file", "New file").icon(IconName::Plus)];
    if let Some(n) = clip { items.push(w::MenuEntry::new("paste-here", format!("Paste{} here", if n == 1 { String::new() } else { format!(" {n} items") })).icon(IconName::Clipboard).sep()); }
    items
}

impl FilesView {
    /// The row menu (openFileMenu), at a window point.
    pub fn menu(&mut self, path: &str, at: Point<Pixels>, cx: &mut Context<Self>) {
        if self.parent.as_deref() == Some(path) && self.results.is_none() { return; }
        self.selected = path.to_string();
        let dir = self.is_dir(path);
        let name = base_name(path);
        let clip = self.clip.as_ref().filter(|_| self.clip_here(cx)).map(|c| c.paths.len());
        let here = self.path.clone();
        let fm = self.shell.as_ref().map(|sh| s(sh, "fileManager"));
        let items = row_menu_items(dir, &name, fm.as_deref(), clip, self.inside);
        let new_in = new_file_dir(path, dir, &here, self.results.is_some());
        let p = path.to_string();
        let me = cx.entity().downgrade();
        w::menu_at(cx, at, items, move |id, window, cx| {
            let p = p.clone();
            let here = here.clone();
            let _ = me.update(cx, |f, cx| match id.as_str() {
                "open" => f.open(&p, cx),
                "new-file" => f.new_file(new_in.clone(), window, cx),
                "source" => wins::open_source(&crundi_shell::project(cx), &p, cx),
                "ext" | "shell-open" => f.shell_act("open", &p, cx),
                "reveal" => f.shell_act("reveal", &p, cx),
                "cut" => f.set_clip("cut", &p, cx),
                "copy" => f.set_clip("copy", &p, cx),
                "paste-into" => f.paste(&p, cx),
                "paste-here" => f.paste(&here, cx),
                "path" => f.copy_path(&p, cx),
                "download" => download(&p, cx),
                "delete" => f.delete(&p, window, cx),
                _ => {}
            });
        });
        self.derive(cx);
    }

    /// Right-click on the list but not on a row (a full folder has the bar's "+" too).
    pub fn space_menu(&mut self, at: Point<Pixels>, cx: &mut Context<Self>) {
        if !self.inside { return; }
        let clip = self.clip.as_ref().filter(|_| self.clip_here(cx)).map(|c| c.paths.len());
        let me = cx.entity().downgrade();
        w::menu_at(cx, at, space_menu_items(clip), move |id, window, cx| {
            let _ = me.update(cx, |f, cx| match id.as_str() {
                "new-file" => { let d = f.path.clone(); f.new_file(d, window, cx) }
                "paste-here" => f.paste_here(cx),
                _ => {}
            });
        });
    }

    /// New file: its name asked, an empty file made in `dir` (never over one
    /// that is there: /api/files/create), then opened in the editor.
    pub fn new_file(&mut self, dir: String, window: &mut Window, cx: &mut Context<Self>) {
        let me = cx.entity().downgrade();
        let a = w::Ask { title: "New file".into(), message: "File name".into(), ok: "Create".into(), prompt: Some(String::new()), ..Default::default() };
        w::ask(window, cx, a, move |v, _, cx| {
            let Some(raw) = v else { return };
            let name = raw.trim().to_string();
            if let Some(e) = new_file_name_error(&name) { return toast(cx, format!("New file failed: {e}"), w::Toast::Error); }
            let _ = me.update(cx, |f, cx| f.create(dir.clone(), name, cx));
        });
    }

    pub(super) fn create(&mut self, dir: String, name: String, cx: &mut Context<Self>) {
        if dir == self.path && self.entries.iter().any(|e| s(e, "name") == name) {
            return toast(cx, format!("New file failed: \u{201c}{name}\u{201d} already exists"), w::Toast::Error);
        }
        let project = crundi_shell::project(cx);
        let Some(api) = crundi_shell::api(cx) else { return };
        let me = cx.entity().downgrade();
        let body = json!({ "project": project, "dir": dir, "name": name });
        crundi_shell::run(cx, move || api.post("/api/files/create", &body), move |r, cx| {
            match create_answer(r) {
                Ok(path) => { toast(cx, format!("Created {name}"), w::Toast::Success); wins::open_file(&project, &path, cx); }
                Err(e) => toast(cx, e, w::Toast::Error),
            }
            let _ = me.update(cx, |f, cx| f.load(None, cx));
        });
    }

    pub(super) fn shell_act(&mut self, act: &str, p: &str, cx: &mut Context<Self>) {
        let body = json!({ "project": crundi_shell::project(cx), "file": p, "act": act });
        crundi_shell::call(cx, move |api| api.post("/api/files/shell", &body), |r, cx| match r {
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(false) => toast(cx, err_of(&v, "Could not do that"), w::Toast::Error),
            Err(e) => toast(cx, e, w::Toast::Error),
            _ => {}
        });
    }

    pub(super) fn copy_path(&mut self, p: &str, cx: &mut Context<Self>) {
        cx.write_to_clipboard(ClipboardItem::new_string(p.to_string()));
        self.copied = p.to_string();
        cx.set_global(crate::Copied(p.to_string()));
        toast(cx, "Path copied".into(), w::Toast::Info);
    }

    /// Delete asks first; the folder on show reloads.
    pub(super) fn delete(&mut self, p: &str, window: &mut Window, cx: &mut Context<Self>) {
        let name = base_name(p);
        let p = p.to_string();
        let me = cx.entity().downgrade();
        // Open with text not saved: said (the web's note; review 18).
        let project = crundi_shell::project(cx);
        let unsaved = wins::unsaved_under(&project, std::slice::from_ref(&p), cx);
        let note = match unsaved.len() { 0 => String::new(), 1 => format!("\n\n{} is open with changes that are not saved.", unsaved[0]), _ => format!("\n\n{} are open with changes that are not saved.", unsaved.join(", ")) };
        let c = w::Confirm { title: "Delete".into(), message: format!("Delete \"{name}\"?\n\nThis permanently removes it from disk and cannot be undone.{note}").into(), ok: "Delete".into(), danger: true };
        w::confirm(window, cx, c, move |_, cx| {
            let body = json!({ "project": project, "file": p });
            let (me, name, project, p) = (me.clone(), name.clone(), project.clone(), p.clone());
            crundi_shell::call(cx, move |api| api.post("/api/files/delete", &body), move |r, cx| {
                match r {
                    Ok(v) if v.get("ok").is_some_and(truthy) => { wins::deleted(&project, &[p], cx); toast(cx, format!("Deleted {name}"), w::Toast::Success) }
                    Ok(v) => toast(cx, format!("Delete failed: {}", err_of(&v, "unknown")), w::Toast::Error),
                    Err(e) => toast(cx, format!("Delete failed: {e}"), w::Toast::Error),
                }
                let _ = me.update(cx, |f, cx| f.load(None, cx));
            });
        });
    }
}
