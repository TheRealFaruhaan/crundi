//! A widget's files: its pictures, what it hands over and what it is given.
//! All of them come from and go to the widget's own addresses
//! (`/api/widgets/file`, `/api/widgets/upload`) with the sign-in, never from
//! this PC's disk and never to another server.

use super::widget::Live;
use crundi_core::api::{Api, ApiError};
use crundi_native_widgets::{Done, Export, Upload, UploadId};
use gpui::*;
use serde_json::{json, Value};
use std::{path::{Path, PathBuf}, sync::{atomic::{AtomicBool, AtomicU64, Ordering::Relaxed}, Arc}, time::Duration};

/// The most of one file that is read into memory (a picture, a sound).
pub const MOST: u64 = 64 * 1024 * 1024;
/// How often what is under way is looked at.
const EVERY: Duration = Duration::from_millis(120);

/// How much of it went, and whether it is not wanted any more.
#[derive(Clone, Default)]
pub struct Way { done: Arc<AtomicU64>, of: Arc<AtomicU64>, off: Arc<AtomicBool> }
impl Way {
    pub fn stop(&self) { self.off.store(true, Relaxed); }
    pub fn stopped(&self) -> bool { self.off.load(Relaxed) }
    fn at(&self) -> (u64, u64) { (self.done.load(Relaxed), self.of.load(Relaxed)) }
    fn set(&self, done: u64, of: u64) { self.of.store(of, Relaxed); self.done.store(done, Relaxed); }
    fn share(&self) -> f32 { let (d, of) = self.at(); if of == 0 { 0. } else { (d as f64 / of as f64) as f32 } }
}

/// The whole of a file of the server's, or why not ("" : it could not be fetched).
pub fn read(api: &Api, url: &str, off: &AtomicBool) -> Result<Vec<u8>, String> {
    let (mut all, mut large) = (vec![], false);
    let r = api.get_stream(url, &mut |b, of| {
        large = of > MOST || (all.len() + b.len()) as u64 > MOST;
        if large || off.load(Relaxed) { return false; }
        all.extend_from_slice(b);
        true
    });
    match r {
        _ if large => Err(format!("it is larger than {} MB", MOST / 1024 / 1024)),
        Ok((200, _)) => Ok(all),
        Ok((_, text)) => Err(words(&text)),
        Err(e) => Err(crundi_core::reach::reason(&e)),
    }
}

/// The whole of what is at an https address, fetched without our sign-in.
pub fn read_web(url: &str, off: &AtomicBool) -> Result<Vec<u8>, String> {
    use std::io::Read as _;
    // (A test's server is on this machine and has no certificate.)
    let https = !cfg!(test);
    if https && !url.starts_with("https://") { return Err("only https addresses play".into()); }
    let agent: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false).https_only(https).timeout_global(Some(Duration::from_secs(60))).build().into();
    let mut r = agent.get(url).call().map_err(|e| { log::warn!("a widget's sound: {e}"); String::new() })?;
    if r.status().as_u16() != 200 { return Err(String::new()); }
    let (mut rd, mut all, mut buf) = (r.body_mut().with_config().limit(u64::MAX).reader(), vec![], vec![0; 64 * 1024]);
    loop {
        let n = rd.read(&mut buf).map_err(|_| String::new())?;
        if n == 0 || off.load(Relaxed) { return Ok(all); }
        all.extend_from_slice(&buf[..n]);
        if all.len() as u64 > MOST { return Err(format!("it is larger than {} MB", MOST / 1024 / 1024)); }
    }
}

/// How large a file of the server's is: its answer's head says it, the rest is not read.
pub fn size(api: &Api, url: &str) -> Option<u64> {
    let mut of = 0;
    api.get_stream(url, &mut |_, n| { of = n; false }).ok()?;
    Some(of).filter(|n| *n > 0)
}

/// The server's words in an answer, "" for none.
fn words(text: &str) -> String { serde_json::from_str::<Value>(text).map(|v| super::super::s(&v, "error")).unwrap_or_default() }

// ─── Pictures ───

/// The longest side a picture is kept at: GPUI takes one point in many of a
/// larger one, which breaks its lines.
const SIDE: u32 = 1600;

/// A picture of a widget. `turn`: which reading of the widget asked for it.
#[derive(Clone, PartialEq, Eq, Hash)]
pub struct Pic { pub url: String, pub ext: String, pub turn: u64 }

pub struct Pictures;
impl Asset for Pictures {
    type Source = Pic;
    type Output = Result<Arc<RenderImage>, ImageCacheError>;
    fn load(from: Pic, cx: &mut App) -> impl std::future::Future<Output = Self::Output> + Send + 'static {
        let (api, svg) = (crundi_shell::api(cx), cx.svg_renderer());
        async move {
            let none = |w: String| ImageCacheError::Asset(w.into());
            let bytes = read(&api.ok_or_else(|| none(String::new()))?, &from.url, &AtomicBool::new(false)).map_err(none)?;
            picture(bytes, &from.ext, svg).map(Arc::new).ok_or_else(|| none("not a picture".into()))
        }
    }
}

impl Pic {
    /// It as an `img` takes it: read when it is first drawn, and the view
    /// that drew it drawn again when it is here.
    pub fn source(self) -> ImageSource { ImageSource::Custom(Arc::new(move |window, cx| window.use_asset::<Pictures>(&self, cx))) }
    /// Not shown any more.
    pub fn forget(&self, cx: &mut App) {
        let was = cx.fetch_asset::<Pictures>(self);
        cx.remove_asset::<Pictures>(self);
        if let Some(Ok(i)) = was { cx.drop_image(i, None); }
    }
}

/// A picture's file, the right way up and not larger than it has to be.
fn picture(b: Vec<u8>, ext: &str, svg: SvgRenderer) -> Option<RenderImage> {
    use image::{DynamicImage, ImageDecoder, ImageReader};
    let f = match crundi_shell::viewer::format_of(&b, ext)? {
        ImageFormat::Png => image::ImageFormat::Png,
        ImageFormat::Jpeg => image::ImageFormat::Jpeg,
        ImageFormat::Webp => image::ImageFormat::WebP,
        // One that moves keeps its frames.
        _ => return Arc::into_inner(crundi_shell::viewer::decode(b, ext, svg)?.image),
    };
    let mut d = ImageReader::with_format(std::io::Cursor::new(b), f).into_decoder().ok()?;
    let way = d.orientation().ok();
    let mut i = DynamicImage::from_decoder(d).ok()?;
    if let Some(o) = way { i.apply_orientation(o); }
    let mut i = i.into_rgba8();
    let (w, h) = i.dimensions();
    if w.max(h) > SIDE {
        let by = |x: u32| ((x as f64 * SIDE as f64 / w.max(h) as f64).round() as u32).max(1);
        i = image::imageops::thumbnail(&i, by(w), by(h));
    }
    for px in i.pixels_mut() { px.0.swap(0, 2); }
    Some(RenderImage::new(vec![image::Frame::new(i)]))
}

// ─── Downloads ───

/// A download, as the copies show it under the widget.
#[derive(Clone, Debug, PartialEq)]
pub struct Down { pub n: u64, pub name: SharedString, pub at: DownAt }
#[derive(Clone, Debug, PartialEq)]
pub enum DownAt { /** So much of so much (0: not known). */ Going(u64, u64), Saved(PathBuf) }

/// "Downloading a.zip: 1.2 MB of 3.4 MB".
pub fn going_words(name: &str, done: u64, of: u64) -> String {
    let size = |n: u64| crundi_core::files::size(n as i64);
    if of > 0 { format!("Downloading {name}: {} of {}", size(done.min(of)), size(of)) } else { format!("Downloading {name}: {}", size(done)) }
}

/// Where to, in the system's own dialog.
fn ask_where(name: &str) -> Option<PathBuf> {
    crundi_core::driver::take_pick().or_else(|| rfd::FileDialog::new().set_title(format!("Save {name}")).set_file_name(name).save_file())
}

/// Written beside its place first, and under its name only when it is whole.
fn put(to: &Path, fill: impl FnOnce(&mut std::fs::File) -> Result<(), String>) -> Result<(), String> {
    let said = |e: std::io::Error| format!("it could not be written here: {e}");
    let name = to.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let part = to.with_file_name(format!("{name}.crundi-part"));
    let mut f = std::fs::File::create(&part).map_err(said)?;
    let r = fill(&mut f).and_then(|_| f.sync_all().map_err(said));
    drop(f);
    let r = r.and_then(|_| std::fs::rename(&part, to).map_err(said));
    if r.is_err() { let _ = std::fs::remove_file(&part); }
    r
}

fn bring(api: &Api, url: &str, to: &Path, way: &Way) -> Result<(), String> {
    use std::io::Write as _;
    put(to, |f| {
        let (mut done, mut bad) = (0, None);
        let r = api.get_stream(url, &mut |b, of| {
            if way.stopped() { return false; }
            if let Err(e) = f.write_all(b) { bad = Some(e); return false; }
            done += b.len() as u64;
            way.set(done, of);
            true
        });
        match r {
            _ if way.stopped() => Err("it was stopped".into()),
            _ if bad.is_some() => Err(format!("it could not be written here: {}", bad.unwrap_or_else(|| std::io::Error::other("")))),
            Ok((200, _)) => Ok(()),
            Ok((_, text)) => Err(Some(words(&text)).filter(|w| !w.is_empty()).unwrap_or_else(|| "it could not be fetched".into())),
            Err(e) => Err(crundi_core::reach::reason(&e)),
        }
    })
}

/// The person left the dialog: neither saved nor broken, and the one is told as the other.
pub const NOWHERE: &str = "no place was chosen for it";

impl Live {
    /// Ask where, then save it there.
    pub fn download(&self, name: String, from: Export, done: Done, cx: &mut App) {
        let (me, ask) = (self.me(), name.clone());
        crundi_shell::run(cx, move || ask_where(&ask), move |to, cx| {
            let Some(me) = me.upgrade().filter(|m| !m.over()) else { return };
            match to { Some(to) => me.save(name, from, to, done, cx), None => done(Err(NOWHERE.into()), cx) }
        });
    }

    fn save(&self, name: String, from: Export, to: PathBuf, done: Done, cx: &mut App) {
        let Some(api) = crundi_shell::api(cx) else { return };
        let (n, way) = self.begin(cx);
        let (me, on, w) = (self.me(), to.clone(), way.clone());
        let work: Box<dyn FnOnce() -> Result<(), String> + Send> = match from {
            Export::File(f) => { let url = self.file_url(&f, true); Box::new(move || bring(&api, &url, &on, &w)) }
            Export::Made(b) => { let b = b.to_vec(); Box::new(move || put(&on, |f| std::io::Write::write_all(f, &b).map_err(|e| format!("it could not be written here: {e}")))) }
        };
        let said: SharedString = name.into();
        let (at, line) = (way.clone(), said.clone());
        // Its line shows once it takes a while, and changes only with its words.
        let looks = std::cell::Cell::new(0);
        self.watch(n, move |live, cx| {
            let (d, of) = at.at();
            if at.stopped() || looks.replace(looks.get() + 1) < 3 { return; }
            live.show_down(Some(Down { n, name: line.clone(), at: DownAt::Going(d, of) }), cx);
        }, cx);
        crundi_shell::run(cx, work, move |r, cx| {
            let Some(me) = me.upgrade().filter(|m| m.finish(n)) else { return };
            // One line at a time: the last download's.
            me.show_down(r.is_ok().then(|| Down { n, name: said.clone(), at: DownAt::Saved(to.clone()) }), cx);
            if r.is_ok() { me.forget_down(n, cx); }
            done(r.map(|_| Value::Null), cx)
        });
    }

    // ─── Uploads ───

    pub fn send(&self, f: Upload, cx: &mut App) -> UploadId {
        let (Some(api), true) = (crundi_shell::api(cx), self.rate(cx)) else {
            cx.defer(move |cx| (f.done)(Err(super::widget::SLOW_DOWN.into()), cx));
            return UploadId(0);
        };
        let (n, way) = self.begin(cx);
        let Upload { name, mime, bytes, progress, done } = f;
        let (body, bytes) = (self.names(), bytes.to_vec());
        let (at, was) = (way.clone(), std::cell::Cell::new(0.));
        let progress = std::rc::Rc::new(progress);
        let told = progress.clone();
        // The last bit is the server's keeping of it.
        self.watch(n, move |_, cx| { let p = at.share().min(0.99); if p != was.replace(p) { told(p, cx); } }, cx);
        let me = self.me();
        crundi_shell::run(cx, move || up(&api, body, &name, &mime, bytes, &way), move |r, cx| {
            // Stopped, or the widget is over: nothing is told.
            let Some(_) = me.upgrade().filter(|m| m.finish(n)) else { return };
            if matches!(r, Err(ApiError::SignedOut)) { return signed_out(cx); }
            let r = r.map_err(|e| crundi_core::reach::reason(&e)).and_then(|r| r);
            if r.is_ok() { progress(1., cx); }
            done(r, cx)
        });
        UploadId(n)
    }

    /// Look at what is under way, until it is over.
    fn watch(&self, n: u64, look: impl Fn(&Live, &mut App) + 'static, cx: &mut App) {
        let me = self.me();
        let t = cx.spawn(async move |cx: &mut AsyncApp| loop {
            cx.background_executor().timer(EVERY).await;
            if !cx.update(|cx| match me.upgrade().filter(|m| m.goes(n)) { Some(m) => { look(&m, cx); true } None => false }) { return; }
        });
        t.detach();
    }
}

/// What `crundi_shell::call` does when the sign-in is over.
pub fn signed_out(cx: &mut App) {
    let s = crundi_shell::stores(cx);
    s.session.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx));
}

/// Stopped in the middle of its request: the request is let go of there, and
/// the server never has the whole file.
struct Off;

/// One file to the widget. The outer failure is the sign-in's or the link's.
pub(super) fn up(api: &Api, mut body: Value, name: &str, mime: &str, bytes: Vec<u8>, way: &Way) -> Result<Result<Value, String>, ApiError> {
    use base64::Engine as _;
    body["name"] = name.into();
    body["mime"] = if mime.is_empty() { "application/octet-stream" } else { mime }.into();
    body["data"] = base64::engine::general_purpose::STANDARD.encode(&bytes).into();
    drop(bytes);
    let body = serde_json::to_vec(&body).unwrap_or_default();
    if way.stopped() { return Ok(Err(String::new())); }
    let w = way.clone();
    let sent = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| api.post_with_progress("/api/widgets/upload", &body, &move |done, of| {
        if w.stopped() { std::panic::resume_unwind(Box::new(Off)); }
        w.set(done, of);
    })));
    let (status, text) = match sent { Ok(r) => r?, Err(e) if e.is::<Off>() => return Ok(Err(String::new())), Err(e) => std::panic::resume_unwind(e) };
    Ok(kept(status, &text))
}

/// What the server says of an upload (the web's `nativeUpload`).
fn kept(status: u16, text: &str) -> Result<Value, String> {
    if status == 0 { return Err(crundi_core::reach::REASON.into()); }
    let v = serde_json::from_str::<Value>(text).ok().filter(Value::is_object).unwrap_or_else(|| json!({}));
    if v["ok"] == true { return Ok(v); }
    Err(Some(super::super::s(&v, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| format!("the server did not keep it ({status})")))
}

/// Files to choose, in the system's own dialog.
pub fn pick(many: bool, endings: &[String]) -> Vec<PathBuf> {
    if let Some(p) = crundi_core::driver::take_pick() { return vec![p]; }
    let mut d = rfd::FileDialog::new();
    if !endings.is_empty() { d = d.add_filter("Files", endings); }
    if many { d.pick_files().unwrap_or_default() } else { d.pick_file().into_iter().collect() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn what_the_server_says_of_an_upload() {
        assert_eq!(kept(200, r#"{"ok":true,"file":{"ref":"files/1-a.txt"}}"#).unwrap()["file"]["ref"], "files/1-a.txt");
        assert_eq!(kept(413, r#"{"ok":false,"error":"it is larger than 60 MB"}"#), Err("it is larger than 60 MB".into()));
        assert_eq!(kept(502, "<html>"), Err("the server did not keep it (502)".into()));
        assert_eq!(kept(0, ""), Err("the server cannot be reached".into()));
    }

    #[test]
    fn how_far_a_download_is() {
        assert_eq!(going_words("a.zip", 2048, 4096), "Downloading a.zip: 2.0 KB of 4.0 KB");
        assert_eq!(going_words("a.zip", 2048, 0), "Downloading a.zip: 2.0 KB");
    }

    #[test]
    fn a_file_is_there_whole_or_not_at_all() {
        let d = std::env::temp_dir().join(format!("crundi-nw-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let to = d.join("a.txt");
        std::fs::write(&to, "before").unwrap();
        assert_eq!(put(&to, |f| { std::io::Write::write_all(f, b"ha").unwrap(); Err("no".into()) }), Err("no".into()));
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "before");
        assert_eq!(put(&to, |f| std::io::Write::write_all(f, b"all of it").map_err(|e| e.to_string())), Ok(()));
        assert_eq!((std::fs::read_to_string(&to).unwrap().as_str(), std::fs::read_dir(&d).unwrap().count()), ("all of it", 1));
        std::fs::remove_dir_all(&d).unwrap();
    }
}
