//! `file`: chosen in the system's dialog, dropped on the field or pasted in
//! it. Its kind and its size are checked before anything of it is read.

use super::bytes;
use crate::eval::{n, s};
use crate::host::Pick;
use crate::inputs::FieldM;
use crate::leaf::Leaf;
use crundi_core::nw_names::safe_name;
use crundi_core::upload_error;
use crundi_theme::{Ico, T};
use crundi_widgets::{Ctl, Kind};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::rc::Rc;

const MB: u64 = 1024 * 1024;
/// The most a file may weigh, and a video.
const MOST: u64 = 20 * MB;
const MOST_VIDEO: u64 = 60 * MB;

/// What a name's ending says it is (`FILE_MIME`, src/widget-store.js), and
/// under it the pictures, sounds and films the server keeps with no name for.
const KINDS: &[(&str, &str)] = &[
    ("png", "image/png"), ("jpg", "image/jpeg"), ("jpeg", "image/jpeg"), ("gif", "image/gif"), ("webp", "image/webp"), ("svg", "image/svg+xml"), ("bmp", "image/bmp"), ("ico", "image/x-icon"), ("avif", "image/avif"),
    ("mp3", "audio/mpeg"), ("m4a", "audio/mp4"), ("aac", "audio/aac"), ("ogg", "audio/ogg"), ("oga", "audio/ogg"), ("opus", "audio/ogg"), ("wav", "audio/wav"), ("flac", "audio/flac"),
    ("mp4", "video/mp4"), ("m4v", "video/mp4"), ("mov", "video/quicktime"), ("webm", "video/webm"), ("mkv", "video/x-matroska"),
    ("pdf", "application/pdf"), ("json", "application/json"), ("jsonl", "application/x-ndjson"), ("csv", "text/csv"), ("tsv", "text/tab-separated-values"),
    ("txt", "text/plain"), ("log", "text/plain"), ("md", "text/markdown"), ("html", "text/html"), ("htm", "text/html"), ("xml", "application/xml"),
    ("zip", "application/zip"), ("gz", "application/gzip"), ("tar", "application/x-tar"), ("db", "application/vnd.sqlite3"), ("sqlite", "application/vnd.sqlite3"),
    ("heic", "image/heic"), ("heif", "image/heif"), ("tif", "image/tiff"), ("tiff", "image/tiff"), ("aiff", "audio/aiff"), ("wma", "audio/x-ms-wma"), ("avi", "video/x-msvideo"), ("wmv", "video/x-ms-wmv"),
];
fn mime_of(name: &str) -> Option<&'static str> {
    let end = name.rsplit_once('.')?.1.to_lowercase();
    KINDS.iter().find(|k| k.0 == end).map(|k| k.1)
}

/// The words of an `accept`: ".pdf", "image/*", "application/zip".
fn words(accept: &str) -> impl Iterator<Item = String> + '_ { accept.split(',').map(|a| a.trim().to_lowercase()).filter(|a| !a.is_empty()) }
fn says(word: &str, mime: &str) -> bool { word == "*/*" || word == "*" || word == mime || word.strip_suffix("/*").is_some_and(|k| mime.split('/').next() == Some(k)) }

/// Whether a file of this name is of a kind the field takes. What `accept`
/// names and no ending here stands for is taken at the person's word.
fn accept_check(accept: &str, name: &str) -> bool {
    let (low, mime) = (name.to_lowercase(), mime_of(name));
    let mut any = false;
    for a in words(accept) {
        any = true;
        let fits = if a.starts_with('.') { low.ends_with(&a) } else {
            match mime { Some(m) => says(&a, m), None => says(&a, "") || !KINDS.iter().any(|k| says(&a, k.1)) }
        };
        if fits { return true; }
    }
    !any
}
/// The endings the dialog offers; none: it offers all.
fn endings(accept: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for a in words(accept) {
        let of: Vec<String> = match a.strip_prefix('.') { Some(e) => vec![e.to_string()], None => KINDS.iter().filter(|k| says(&a, k.1)).map(|k| k.0.to_string()).collect() };
        if of.is_empty() || a == "*/*" || a == "*" { return vec![]; }
        for e in of { if !out.contains(&e) { out.push(e); } }
    }
    out
}

/// What a field takes.
#[derive(Clone)]
struct Rules { accept: String, most: u64 }
impl Rules {
    fn of(m: &FieldM) -> Rules { Rules { accept: s(&m.p, "accept").unwrap_or_default().into(), most: n(&m.p, "maxSize").filter(|m| *m > 0.).map_or(MOST, |m| MOST.min(m as u64)) } }
    /// Why a file of this name and size is not taken.
    fn refuses(&self, name: &str, mime: &str, size: u64) -> Option<String> {
        if !accept_check(&self.accept, name) { return Some("it is not a kind this takes".into()); }
        let most = if mime.starts_with("video/") { MOST_VIDEO } else { self.most };
        (size > most).then(|| format!("it is larger than {}", if most % MB == 0 { format!("{} MB", most / MB) } else { bytes(most as f64) }))
    }
}

/// What was read of one, or its name and why not.
type Read = Result<(String, String, Vec<u8>), (String, String)>;
fn read(m: &Rules, path: &Path) -> Read {
    let name = safe_name(&path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
    let mime = mime_of(&name).unwrap_or("application/octet-stream");
    let no = |why: &str| Err((name.clone(), why.to_string()));
    let Ok(meta) = std::fs::metadata(path) else { return no("it could not be read") };
    if meta.is_dir() { return no("it is a folder"); }
    if let Some(why) = m.refuses(&name, mime, meta.len()) { return no(&why); }
    let Ok(bytes) = std::fs::read(path) else { return no("it could not be read") };
    // It may have grown since.
    if let Some(why) = m.refuses(&name, mime, bytes.len() as u64) { return no(&why); }
    Ok((name, mime.into(), bytes))
}

impl Leaf {
    /// The button, and the files under it.
    pub(super) fn draw_file(&mut self, m: &Rc<FieldM>, _: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let Some(f) = self.field.as_ref() else { return div().into_any_element() };
        let focus = f.focus.clone();
        let choose = crate::button::face("choose", &"Choose a file".into(), Ico::from_name("paperclip"), Kind::Default, Ctl::Small, false, m.off).track_focus(&focus).on_click(cx.listener(|me, _: &ClickEvent, _, cx| me.choose_file(cx)));
        let files = self.files(m.off, cx);
        div().id("file").w_full().flex().flex_col().items_start().gap(T::S_2).rounded(T::R_CTL).child(choose).children(files)
            .when(!m.off, |d| d
                .drag_over::<ExternalPaths>(|s, _, _, _| s.bg(T::bg_hover()).shadow(crate::look::inner_ring()))
                .on_drop(cx.listener(|me, p: &ExternalPaths, _, cx| { cx.stop_propagation(); me.take_files(p.paths().to_vec(), cx); }))
                .on_key_down(cx.listener(|me, e: &KeyDownEvent, _, cx| if e.keystroke.modifiers.secondary(cx) && e.keystroke.key == "v" && !e.keystroke.modifiers.shift && !e.keystroke.modifiers.alt && me.paste(cx) { cx.stop_propagation(); })))
            .into_any_element()
    }

    fn choose_file(&mut self, cx: &mut Context<Self>) {
        let Some(m) = self.meta() else { return };
        let (host, me) = (self.host(), cx.weak_entity());
        let done = Box::new(move |paths: Vec<PathBuf>, cx: &mut App| cx.defer(move |cx| { me.update(cx, |me, cx| me.take_files(paths, cx)).ok(); }));
        cx.defer(move |cx| host.pick(Pick { many: m.many(), endings: endings(&Rules::of(&m).accept), done }, cx));
    }

    /// Files or a picture from the clipboard. Whether there was one.
    fn paste(&mut self, cx: &mut Context<Self>) -> bool {
        let Some(item) = cx.read_from_clipboard() else { return false };
        let (mut paths, mut pics) = (vec![], vec![]);
        for e in item.entries() {
            match e { ClipboardEntry::ExternalPaths(p) => paths.extend(p.paths().iter().cloned()), ClipboardEntry::Image(i) => pics.push(i.clone()), ClipboardEntry::String(_) => {} }
        }
        // A copied file brings its picture along: the file is meant.
        if !paths.is_empty() { self.take_files(paths, cx); return true; }
        let (Some(m), Some(i)) = (self.meta(), pics.into_iter().next()) else { return false };
        let mime = i.format.mime_type();
        let name = format!("image.{}", KINDS.iter().find(|k| k.1 == mime).map_or("png", |k| k.0));
        match Rules::of(&m).refuses(&name, mime, i.bytes.len() as u64) {
            Some(why) => self.refuse(vec![(name, why)], cx),
            None => { self.refuse(vec![], cx); self.give(name, mime.into(), i.bytes.clone(), cx); }
        }
        true
    }

    pub(super) fn refuse(&mut self, all: Vec<(String, String)>, cx: &mut Context<Self>) {
        let Some(c) = self.cap() else { return };
        c.refused = all.into_iter().map(|(name, why)| upload_error::line(&name, &Value::from(why)).into()).collect();
        self.changed(cx);
    }

    /// Check these and read those that are right, one after the other and
    /// off the frame.
    fn take_files(&mut self, mut paths: Vec<PathBuf>, cx: &mut Context<Self>) {
        let Some(m) = self.meta().filter(|m| !m.off) else { return };
        if !m.many() { paths.truncate(1); }
        if paths.is_empty() { return; }
        self.refuse(vec![], cx);
        // What is wrong with the one before goes with the next choice.
        if let Some(f) = self.field.as_mut() { f.error = None; }
        let rules = Rules::of(&m);
        cx.spawn(async move |me, cx| {
            let mut bad = vec![];
            for p in paths {
                let r = rules.clone();
                let got = cx.background_spawn(async move { read(&r, &p) }).await;
                let on = me.update(cx, |me, cx| match got { Ok((name, mime, bytes)) => me.give(name, mime, bytes, cx), Err(b) => { bad.push(b); me.refuse(bad.clone(), cx); } });
                if on.is_err() { return; }
            }
        }).detach();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn the_kinds_a_field_takes() {
        for (a, name, ok) in [
            ("", "x.exe", true), (".pdf,.txt,image/*", "A.PDF", true), (".pdf,.txt,image/*", "photo.heic", true), (".pdf,.txt,image/*", "a.zip", false), (".pdf,.txt,image/*", "x.exe", false), (".pdf", "pdf", false),
            ("application/zip", "a.zip", true), ("application/x-odd", "a.odd", true), ("application/x-odd", "a.zip", false), ("*/*", "x", true), ("video/*, ", "a.mov", true), (" , ", "x", true),
        ] { assert_eq!(accept_check(a, name), ok, "{a} {name}"); }
        assert_eq!(endings(".pdf,application/zip"), ["pdf", "zip"]);
        assert!(endings("image/*").contains(&"jpeg".to_string()));
        for all in ["", "*/*", ".pdf,application/x-odd"] { assert!(endings(all).is_empty(), "{all}"); }
    }

    #[test]
    fn the_size_a_field_takes() {
        let r = |most: u64| Rules { accept: String::new(), most };
        assert_eq!(r(5 * MB).refuses("a.txt", "text/plain", 5 * MB), None);
        assert_eq!(r(5 * MB).refuses("a.txt", "text/plain", 5 * MB + 1).as_deref(), Some("it is larger than 5 MB"));
        assert_eq!(r(1536 * 1024).refuses("a.txt", "text/plain", 2 * MB).as_deref(), Some("it is larger than 1.5 MB"));
        assert_eq!(r(300 * 1024).refuses("a.txt", "text/plain", MB).as_deref(), Some("it is larger than 300 KB"));
        assert_eq!(r(MB).refuses("a.mp4", "video/mp4", 60 * MB), None, "a video has its own");
        assert_eq!(r(MB).refuses("a.mp4", "video/mp4", 61 * MB).as_deref(), Some("it is larger than 60 MB"));
    }
}
