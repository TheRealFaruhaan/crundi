//! How a file opens (the web's open, openEntry and load in app/vendor/crundi-files.js): once, wherever it is; read at
//! once, with what it is said to be on its way (loading, too large, not text, not there), and what follows it when it is
//! renamed, moved or deleted in Files.

use super::{add, layer, FileWin, Host, Said, Shown, WinLayer};
use crate::{files::{self, base_name, doc::{self, Disk, Doc, Fault}, doc_view::doc_line, git_link, kept::Kept, store as st}, signed_out, toast};
use crundi_core::files::{self as rules, ext_of, kind, Kind};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::sync::Arc;

/// How it is asked for.
#[derive(Clone, Copy)]
struct How {
    /// In a tab beside the list (Files' own rows); else in a window, unless Files is in sight and has it in a tab.
    tab: bool,
    /// In a window all the same.
    apart: bool,
    /// An SVG's source, not its picture.
    source: bool,
    /// To type in, also where a file opens to be read first.
    edit: bool,
    /// From 1.
    line: Option<usize>,
    size: i64,
}
const LINK: How = How { tab: false, apart: false, source: false, edit: false, line: None, size: -1 };

/// From a chat's link, a memory, Git: in a window, or its tab where that is in sight.
pub fn open_file(project: &str, file: &str, cx: &mut App) { open(project, file, LINK, cx); }
/// The same, at a line of it.
pub fn open_line(project: &str, file: &str, line: Option<usize>, cx: &mut App) { open(project, file, How { line, ..LINK }, cx); }
/// An SVG's text.
pub fn open_source(project: &str, file: &str, cx: &mut App) { open(project, file, How { source: true, ..LINK }, cx); }
/// From a row of Files: beside the list.
pub fn open_tab(project: &str, file: &str, source: bool, size: i64, cx: &mut App) { open(project, file, How { tab: true, source, edit: source, size, ..LINK }, cx); }
/// A file just made: for typing in.
pub fn open_tab_to_edit(project: &str, file: &str, cx: &mut App) { open(project, file, How { tab: true, edit: true, size: 0, ..LINK }, cx); }
/// "Open in a window".
pub fn open_window(project: &str, file: &str, cx: &mut App) { open(project, file, How { apart: true, ..LINK }, cx); }

fn open(project: &str, file: &str, how: How, cx: &mut App) {
    let Some(l) = layer(cx) else { return };
    // One file, one path: from the project's folder, as the web's open (review 5: a row's path and a chat's link).
    let file = full_path(&root_of(project, cx), file);
    if let Some(id) = l.read(cx).file_id(project, &file) {
        let Some((host, source)) = l.read(cx).get(id).map(|w| (w.host, w.source)) else { return };
        let sight = files::on_show(cx).as_deref() == Some(project);
        l.update(cx, |l, cx| {
            match (host, how.tab || (sight && !how.apart)) {
                (Host::Tab, true) => l.choose(id, cx),
                (Host::Tab, false) => { l.undock(id, cx); l.recheck(id, cx); }
                // Come to the front, it is looked at again; already there, it is looked at now (once: review 17).
                _ if l.front_id() == Some(id) => l.recheck(id, cx),
                _ => l.front(id, cx),
            }
            if let Some(w) = l.find(id) { w.line = how.line; w.edit |= how.edit; }
        });
        if how.source && !source { return as_source(id, true, cx); }
        if let Some(n) = how.line { to_line(id, n, cx); }
        return give_keys(id, cx);
    }
    if crundi_shell::api(cx).is_none() { return; }
    git_link::load(project, false, cx);
    // In a narrow Files a file opens to be read, with Edit in its head.
    let edit = how.edit || !how.tab || st::store(cx).is_none_or(|s| s.read(cx).wide);
    let Some(id) = add("edit", if how.tab { Host::Tab } else { Host::Win }, project, &file, cx) else { return };
    l.update(cx, |l, _| if let Some(w) = l.find(id) { (w.source, w.edit, w.line, w.size, w.keys) = (how.source, edit, how.line, how.size, true); });
    read(id, cx);
}

/// The keys to its text, when it is there and can be typed in.
pub(crate) fn give_keys(id: u32, cx: &mut App) {
    crate::with_window(cx, move |window, cx| {
        let Some(l) = layer(cx) else { return };
        let Some(t) = l.read(cx).get(id).filter(|w| w.edit && w.editable()).and_then(|w| w.text.clone()) else { return };
        t.update(cx, |t, cx| t.focus(window, cx));
    });
}

/// A line (from 1) in the middle of what is seen, the caret on it.
fn to_line(id: u32, n: usize, cx: &mut App) {
    crate::with_window(cx, move |window, cx| {
        let Some(t) = layer(cx).and_then(|l| l.read(cx).get(id).and_then(|w| w.text.clone())) else { return };
        doc_line(&t, n, window, cx);
    });
}

/// Its source in place of its picture (`on`), or the other way.
pub(crate) fn as_source(id: u32, on: bool, cx: &mut App) {
    let Some(l) = layer(cx) else { return };
    l.update(cx, |l, _| if let Some(w) = l.find(id) { (w.source, w.edit, w.keys) = (on, true, on); });
    read(id, cx);
}

/// Out of a window, into the Files tab, which is shown.
pub fn dock(id: u32, cx: &mut App) {
    let Some(l) = layer(cx) else { return };
    let Some(p) = l.read(cx).get(id).map(|w| w.project.clone()) else { return };
    if p != crundi_shell::project(cx) { return; }
    l.update(cx, |l, cx| l.dock(id, cx));
    if files::on_show(cx).is_none() { crundi_shell::stores(cx).nav.update(cx, |n, cx| n.show_tab("files", cx)); }
    give_keys(id, cx);
}

fn binary_words(size: i64) -> String { format!("It looks like a binary file{}.", if size >= 0 { format!(", {}", rules::size(size)) } else { String::new() }) }

/// What a reading found.
enum Got { Text(Disk), Bytes(ImageFormat, Vec<u8>), Page(String), Cannot(String), Gone(String), Failed(Fault) }

/// Read it (again): its text, its picture, or its page. What it held before goes.
pub(crate) fn read(id: u32, cx: &mut App) {
    let (Some(l), Some(api)) = (layer(cx), crundi_shell::api(cx)) else { return };
    let Some((project, file, size, seq, how)) = l.update(cx, |l, cx| {
        let wn = l.find(id)?;
        wn.seq += 1;
        let how = if wn.source { Kind::Text } else { kind(&wn.file) };
        (wn.shown, wn.kind) = (Shown::Loading, if how == Kind::Text { "edit" } else { "view" });
        (wn.doc, wn.text, wn.zoom, wn.page) = (None, None, None, None);
        let out = (wn.project.clone(), wn.file.clone(), wn.size, wn.seq, how);
        l.told(id, cx);
        Some(out)
    }) else { return };
    let (p2, f2) = (project.clone(), file.clone());
    crundi_shell::run(cx, move || {
        let (p, f) = (crate::enc(&p2), crate::enc(&f2));
        // The size of a file opened by its path alone (a chat's link), for the words that say why it is not shown.
        let known = |n: i64| if n >= 0 { n } else { api.get(&format!("/api/files/resolve?project={p}&path={f}")).ok().and_then(|v| v.get("size").and_then(|n| n.as_i64())).unwrap_or(-1) };
        if how == Kind::Text {
            if rules::is_binary(&f2) { let n = known(size); return (Got::Cannot(binary_words(n)), n); }
            let r = api.get(&format!("/api/files/read?project={p}&file={f}"));
            let said = r.as_ref().ok().and_then(|v| v.get("size")).and_then(|n| n.as_i64()).unwrap_or(size);
            return match doc::disk_of(r) {
                Ok(Disk::TooLarge { .. }) => { let n = known(said); (Got::Cannot(format!("It is larger than 1 MB{}.", if n >= 0 { format!(": {}", rules::size(n)) } else { String::new() })), n) }
                Ok(Disk::Gone) => (Got::Gone(rules::norm(&f2)), said),
                Ok(Disk::Is { content, .. }) if content.chars().take(8000).any(|c| c == '\0') => { let n = known(said); (Got::Cannot(binary_words(n)), n) }
                Ok(d) => (Got::Text(d), said),
                Err(e) => (Got::Failed(e), said),
            };
        }
        let link = match st::answered(api.post("/api/files/download-link", &json!({ "project": p2, "file": f2 }))) {
            Ok(v) => format!("{}?inline=1", v.get("url").and_then(Value::as_str).unwrap_or("")),
            Err(e) if e.0 == 401 => return (Got::Failed(Fault::SignedOut), size),
            Err(e) if e.1.to_lowercase().contains("not found") => return (Got::Gone(rules::norm(&f2)), size),
            Err(e) => return (Got::Failed(Fault::Said(e.1)), size),
        };
        // A PDF (and an AVIF, which the renderer cannot decode) is a page.
        let format = match ext_of(&f2).as_str() { "jpg" | "jpeg" => ImageFormat::Jpeg, "gif" => ImageFormat::Gif, "webp" => ImageFormat::Webp, "svg" => ImageFormat::Svg, "bmp" => ImageFormat::Bmp, "ico" => ImageFormat::Ico, _ => ImageFormat::Png };
        if how == Kind::Pdf || ext_of(&f2) == "avif" { return (Got::Page(format!("{}{link}", api.base().trim_end_matches('/'))), size); }
        match api.get_bytes(&link) {
            Ok((200, b)) => { let n = b.len() as i64; (Got::Bytes(format, b), n) }
            Ok((n, _)) => (Got::Failed(Fault::Said(format!("The server gave no proper answer ({n})"))), size),
            Err(e) => (Got::Failed(Fault::Said(e.to_string())), size),
        }
    }, move |(got, size), cx| came(id, seq, project, file, got, size, cx));
}

fn came(id: u32, seq: u64, project: String, file: String, got: Got, size: i64, cx: &mut App) {
    let Some(l) = layer(cx) else { return };
    // Closed, or read again, meanwhile.
    if !l.update(cx, |l, _| l.find(id).filter(|w| w.seq == seq).map(|w| w.size = size).is_some()) { return; }
    let say = |s: Shown, cx: &mut App| l.update(cx, |l, cx| { if let Some(w) = l.find(id) { w.shown = s; } l.told(id, cx); });
    match got {
        Got::Text(Disk::Is { content, rev }) => {
            // What was typed in it before a restart comes with it; said only when it is not what the file holds by now,
            // and the kept list without it either way (review 10).
            let root = root_of(&project, cx);
            let kept = l.update(cx, |l, _| l.take_kept(&project, &file, &root));
            let took = kept.is_some();
            if put_text(id, Doc::new(content, rev), kept, cx) { toast(cx, files::kept::said(&[base_name(&file)]), w::Toast::Info); }
            if took { l.update(cx, |l, cx| l.keep_soon(cx)); }
            ask_git(id, cx);
        }
        Got::Text(_) => {}
        Got::Bytes(format, b) => {
            let svg = format == ImageFormat::Svg;
            let Ok(pic) = Arc::new(Image::from_bytes(format, b)).to_image_data(cx.svg_renderer()) else { return say(Shown::Cannot(format!("It is not a picture Crundi can draw{}.", if size >= 0 { format!(", {}", rules::size(size)) } else { String::new() })), cx) };
            // A drawing is made at more pixels than it says it is.
            let own = svg.then(|| { let s = pic.size(0); let k = SMOOTH_SVG_SCALE_FACTOR; (i32::from(s.width) as f32 / k, i32::from(s.height) as f32 / k) });
            let zoom = cx.new(|cx| { let mut z = w::ZoomView::new(cx).pad(T::S_6); z.set(Some(pic), base_name(&file), cx); z.own_size(own, cx); z });
            l.update(cx, |l, _| if let Some(w) = l.find(id) { w.zoom = Some(zoom); });
            say(Shown::Picture, cx);
            ask_git(id, cx);
        }
        Got::Page(u) => { l.update(cx, |l, _| if let Some(w) = l.find(id) { w.page = Some(u); }); say(Shown::Page, cx); ask_git(id, cx); }
        Got::Cannot(why) => say(Shown::Cannot(why), cx),
        Got::Gone(why) => say(Shown::Gone(why), cx),
        Got::Failed(Fault::Said(why)) => say(Shown::Failed(why), cx),
        Got::Failed(Fault::SignedOut) => { say(Shown::Failed("your sign-in ended".into()), cx); signed_out(cx); }
    }
}

/// Whether Git has it as changed (its menu's "Open in Git"): when it is opened and after a save.
pub(super) fn ask_git(id: u32, cx: &mut App) {
    let Some((project, file)) = layer(cx).and_then(|l| l.read(cx).get(id).map(|w| (w.project.clone(), w.file.clone()))) else { return };
    git_link::changed(&project, &file, cx, move |on, cx| if let Some(l) = layer(cx) { l.update(cx, |l, cx| if let Some(w) = l.find(id).filter(|w| w.in_git != on) { w.in_git = on; l.told(id, cx); }) });
}

/// The project's folder ("" when it is not known).
pub(crate) fn root_of(project: &str, cx: &App) -> String {
    crundi_shell::stores(cx).projects.read(cx).path_of(project).trim_end_matches(['/', '\\']).to_string()
}

/// A file's path from the project's folder; one that is absolute already, or with no folder known, as it is.
pub(crate) fn full_path(root: &str, file: &str) -> String {
    if root.is_empty() || rules::is_absolute(file) { file.to_string() } else { rules::join(root, file.trim_start_matches(['/', '\\'])) }
}

/// What stood at `from` in `project` stands at `to` now (a rename or a move in Files: 1f): the open files, and the texts
/// kept for them, follow.
pub fn follow(project: &str, from: &str, to: &str, cx: &mut App) {
    let Some(l) = layer(cx) else { return };
    l.update(cx, |l, cx| {
        let (mut n, mut tabs, mut told) = (0, false, vec![]);
        for wn in l.wins.iter_mut().filter(|w| w.project == project && w.is_file()) {
            if let Some(q) = rules::moved(&wn.file, from, to) {
                if q != wn.file { wn.file = q; n += 1; tabs |= wn.host == Host::Tab; told.push(wn.id); }
                if let Some(d) = &mut wn.doc { d.gone = false; }
            }
        }
        n += rules::follow(l.keep.waiting.iter_mut().filter(|k| k.project == project).map(|k| &mut k.path), from, to);
        for id in told { l.told(id, cx); }
        if tabs { cx.emit(Said::Tabs { show: false }); }
        if n > 0 { l.keep_soon(cx); cx.notify(); }
    });
}

/// The names of the files open under these paths with text that is not saved (the delete question's note).
pub fn unsaved_under(project: &str, paths: &[String], cx: &App) -> Vec<String> {
    layer(cx).map(|l| l.read(cx).wins.iter().filter(|w| w.project == project && w.dirty() && paths.iter().any(|p| rules::under(p, &w.file))).map(|w| base_name(&w.file)).collect()).unwrap_or_default()
}

/// These paths were deleted (review 18): a file with text not saved says it is no longer on disk; the others close.
pub fn deleted(project: &str, paths: &[String], cx: &mut App) {
    let Some(l) = layer(cx) else { return };
    l.update(cx, |l, cx| {
        let on = |w: &FileWin| w.project == project && w.is_file() && paths.iter().any(|p| rules::under(p, &w.file));
        let close: Vec<u32> = l.wins.iter().filter(|w| on(w) && !w.dirty()).map(|w| w.id).collect();
        let stay: Vec<u32> = l.wins.iter().filter(|w| on(w) && w.dirty()).map(|w| w.id).collect();
        for id in stay { if let Some(d) = l.find(id).and_then(|w| w.doc.as_mut()) { (d.gone, d.changed) = (true, false); } l.told(id, cx); }
        for id in close { l.close(id, cx); }
    });
}

/// A file's text in a new window or tab; `kept`: with the text typed before a restart, over what is on disk now (`doc`).
/// True when a kept text came back into it (it was not what the file holds by now).
pub(super) fn show_editor(host: Host, project: &str, file: &str, source: bool, doc: Doc, kept: Option<Kept>, focus: bool, cx: &mut App) -> bool {
    let file = full_path(&root_of(project, cx), file);
    let (Some(l), Some(id)) = (layer(cx), add("edit", host, project, &file, cx)) else { return false };
    l.update(cx, |l, _| if let Some(wn) = l.find(id) { (wn.source, wn.keys) = (source, focus); });
    put_text(id, doc, kept, cx)
}

/// The text of an open file into its editor, which is made now.
fn put_text(id: u32, doc: Doc, kept: Option<Kept>, cx: &mut App) -> bool {
    let Some(l) = layer(cx) else { return false };
    let Some((project, file)) = l.read(cx).get(id).map(|w| (w.project.clone(), w.file.clone())) else { return false };
    let root = root_of(&project, cx);
    let (mut doc, typed, pending) = match kept { Some(k) => { let (d, t) = super::edit::over(doc, k.clone()); let p = t.is_some().then_some(k); (d, t, p) } None => (doc, None, None) };
    // Outside the project: read only here (1e).
    doc.outside(&root, &file);
    let back = typed.is_some();
    // (At once, so that a second one of the same file finds it; the kept text held until the editor has it.)
    let keys = l.update(cx, |l, cx| {
        let keys = l.find(id).is_some_and(|wn| { (wn.doc, wn.shown, wn.pending) = (Some(doc), Shown::Text, pending); wn.edit |= back; std::mem::take(&mut wn.keys) });
        l.told(id, cx);
        keys
    });
    crate::with_window(cx, move |window, cx| {
        let Some((text, line, edit)) = l.read(cx).get(id).and_then(|w| Some((w.doc.as_ref()?.text().to_string(), w.line, w.edit))) else { return };
        // Undo goes back to the file as it is on disk.
        let st = cx.new(|cx| {
            let mut st = w::code_text(&file, "", false, window, cx).searchable(false);
            st.set_value(text, window, cx);
            if let Some(t) = typed { st.replace_all(t, window, cx); }
            st
        });
        let l2 = l.clone();
        cx.subscribe(&st, move |_, e: &w::InputEvent, cx| if let w::InputEvent::Change = e { l2.update(cx, |l, cx| l.typed(id, cx)) }).detach();
        l.update(cx, |l, cx| { if let Some(wn) = l.find(id) { (wn.text, wn.pending, wn.line) = (Some(st.clone()), None, None); } l.typed(id, cx); l.told(id, cx); cx.notify(); });
        if let Some(n) = line { doc_line(&st, n, window, cx); }
        // The editor takes the keys (the web focuses it), unless something was opened over it meanwhile.
        if keys && edit && !w::modal_open(cx) && w::menu_props(cx).is_null() && w::ask_props(cx).is_null() { st.update(cx, |st, cx| st.focus(window, cx)); }
    });
    back
}

impl WinLayer {
    /// Where a file is open. (One file by any of its spellings: review 5.)
    pub fn file_id(&self, project: &str, file: &str) -> Option<u32> { self.wins.iter().find(|w| w.is_file() && w.project == project && rules::same(&w.file, file)).map(|w| w.id) }
}
