//! Files cut, copied, moved, uploaded and downloaded.

use super::*;

/// Download: where to save first, then the file.
pub fn download(p: &str, cx: &mut App) {
    let name = { let b = base_name(p); if b.is_empty() { "download".to_string() } else { b } };
    let url = format!("/api/files/download?project={}&file={}", crate::enc(&crundi_shell::project(cx)), crate::enc(p));
    crate::save_url(url, name, cx);
}

impl FilesView {
    pub(super) fn set_clip(&mut self, op: &str, p: &str, cx: &mut Context<Self>) {
        self.clip = Some(Clip { op: op.into(), project: crundi_shell::project(cx), paths: vec![p.to_string()] });
        toast(cx, format!("{}{} Paste it into a folder.", base_name(p), if op == "cut" { " is ready to move." } else { " is ready to copy." }), w::Toast::Info);
        self.derive(cx);
    }

    pub fn paste_here(&mut self, cx: &mut Context<Self>) { let here = self.path.clone(); self.paste(&here, cx); }

    /// Paste once into a folder: /api/files/transfer.
    pub(super) fn paste(&mut self, to: &str, cx: &mut Context<Self>) {
        if !self.clip_here(cx) { return; }
        let Some(c) = self.clip.take() else { return };
        let op = if c.op == "cut" { "move" } else { "copy" };
        self.derive(cx);
        self.transfer(op, c.paths, to, cx);
    }

    /// /api/files/transfer: move or copy into a folder, then the list again.
    pub(super) fn transfer(&mut self, op: &'static str, paths: Vec<String>, to: &str, cx: &mut Context<Self>) {
        let project = crundi_shell::project(cx);
        let body = json!({ "project": project, "op": op, "items": paths, "to": to });
        let me = cx.entity().downgrade();
        crundi_shell::call(cx, move |api| api.post("/api/files/transfer", &body), move |r, cx| {
            match r {
                Ok(d) => {
                    let did = d.get("done").and_then(|x| x.as_array()).cloned().unwrap_or_default();
                    // Moved: the windows open on it, and the texts kept for it, follow (1f).
                    if op == "move" { for e in &did { let (from, to) = (s(e, "from"), s(e, "to")); if !from.is_empty() && !to.is_empty() { wins::follow(&project, &from, &to, cx); } } }
                    let bad = d.get("failed").and_then(|x| x.as_array()).cloned().unwrap_or_default();
                    if let Some(first) = did.first() {
                        let what = if did.len() == 1 { s(first, "name") } else { format!("{} items", did.len()) };
                        let renamed = did.len() == 1 && first.get("renamed").is_some_and(truthy);
                        toast(cx, format!("{}{}{}", if op == "move" { "Moved " } else { "Copied " }, what, if renamed { " (renamed: that name was taken)" } else { "" }), w::Toast::Success);
                    }
                    if !bad.is_empty() || d.get("ok").and_then(|o| o.as_bool()) == Some(false) {
                        let msg = bad.first().map(|b| format!("{}: {}", base_name(&s(b, "from")), s(b, "error"))).unwrap_or_else(|| err_of(&d, &format!("Could not {op}")));
                        toast(cx, msg, w::Toast::Error);
                    }
                }
                Err(e) => toast(cx, e, w::Toast::Error),
            }
            let _ = me.update(cx, |f, cx| f.load(None, cx));
        });
    }

    /// Upload: the system's picker, each file into the folder on show
    /// (/api/files/upload, base64), a toast each, then the list again.
    pub fn upload(&mut self, cx: &mut Context<Self>) {
        let dir = self.path.clone();
        self.upload_into(dir, None, cx);
    }

    /// A Files row dropped on a folder (a row, "..", or a folder in the path
    /// bar): which, since a drag does not say (filesDropMenu): Move to,
    /// Copy to, Cancel.
    pub fn drop_on_folder(&mut self, from: &str, to: &str, name: &str, at: Point<Pixels>, cx: &mut Context<Self>) {
        if from == to || !self.rows.iter().any(|r| r.path == from && !r.up) { return; }
        let items = vec![
            w::MenuEntry::new("move", format!("Move to \u{201c}{name}\u{201d}")).icon(IconName::Scissors),
            w::MenuEntry::new("copy", format!("Copy to \u{201c}{name}\u{201d}")).icon(IconName::Copy),
            w::MenuEntry::new("cancel", "Cancel").icon(IconName::X).sep(),
        ];
        let (from, to) = (from.to_string(), to.to_string());
        let me = cx.entity().downgrade();
        w::menu_at(cx, at, items, move |id, _, cx| {
            let op = match id.as_str() { "move" => "move", "copy" => "copy", _ => return };
            let _ = me.update(cx, |f, cx| f.transfer(op, vec![from.clone()], &to, cx));
        });
    }

    /// Upload `given` (else the system's picker) into `dir`.
    pub(super) fn upload_into(&mut self, dir: String, given: Option<Vec<std::path::PathBuf>>, cx: &mut Context<Self>) {
        let project = crundi_shell::project(cx);
        if project.is_empty() { return; }
        let Some(api) = crundi_shell::api(cx) else { return };
        let me = cx.entity().downgrade();
        crundi_shell::run(cx, move || {
            let paths = given.unwrap_or_else(|| crundi_core::driver::take_pick().map(|p| vec![p]).or_else(|| rfd::FileDialog::new().pick_files()).unwrap_or_default());
            paths.into_iter().map(|p| {
                use base64::Engine;
                let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "file".into());
                let r = std::fs::read(&p).map_err(|e| e.to_string()).and_then(|bytes| api.post("/api/files/upload", &json!({ "project": project, "dir": dir, "name": name, "data": base64::engine::general_purpose::STANDARD.encode(bytes) })).map_err(|e| e.to_string()));
                (name, r)
            }).collect::<Vec<_>>()
        }, move |done, cx| {
            for (name, r) in done {
                match r {
                    Ok(v) if v.get("ok").is_some_and(truthy) => toast(cx, format!("Uploaded {name}"), w::Toast::Success),
                    Ok(v) => toast(cx, format!("Upload failed: {}", err_of(&v, "unknown")), w::Toast::Error),
                    Err(e) => toast(cx, format!("Error: {e}"), w::Toast::Error),
                }
            }
            let _ = me.update(cx, |f, cx| f.load(None, cx));
        });
    }
}
