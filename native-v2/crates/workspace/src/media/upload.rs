//! Upload: the picker, and the files to the server.

use super::*;

impl MediaView {
    /// Upload: the picker, each to /api/media/upload in this project (base64), one toast, the list again.
    pub fn upload(&mut self, cx: &mut Context<Self>) {
        let project = crundi_shell::project(cx);
        let Some(api) = crundi_shell::api(cx) else { return };
        let me = cx.entity().downgrade();
        crundi_shell::run(cx, move || {
            use base64::Engine;
            let paths = crundi_core::driver::take_pick().map(|p| vec![p]).or_else(|| rfd::FileDialog::new().pick_files()).unwrap_or_default();
            let (mut ok, mut errs) = (0, vec![]);
            for p in paths {
                let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "file".into());
                let bytes = match std::fs::read(&p) { Ok(b) => b, Err(e) => { errs.push(format!("Upload error: {e}")); continue } };
                let mut body = json!({ "name": name, "data": base64::engine::general_purpose::STANDARD.encode(bytes) });
                if !project.is_empty() { body["project"] = json!(project); }
                match api.post("/api/media/upload", &body) {
                    Ok(v) if v.get("ok").is_some_and(truthy) => ok += 1,
                    Ok(v) => errs.push({ let e = s(&v, "error"); if e.is_empty() { "Upload failed".into() } else { e } }),
                    Err(e) => errs.push(format!("Upload error: {e}")),
                }
            }
            (ok, errs)
        }, move |(ok, errs), cx| {
            for e in errs { toast(cx, e, w::Toast::Error); }
            if ok > 0 { toast(cx, format!("Uploaded {ok} file{}", if ok == 1 { "" } else { "s" }), w::Toast::Success); }
            let _ = me.update(cx, |m, cx| m.load(cx));
        });
    }
}
