//! The samples the clients share (scripts/fixtures/native-widgets), and a
//! host kept in memory, for the gallery and the tests: it saves nothing and
//! asks no server.

use crate::host::{Action, Cam, CameraAsk, Camera, Do, Doc, Done, FileRef, Host, Pick, Place, Play, Played, Player, Track, Upload, UploadId};
use crate::runtime::Native;
use gpui::{App, AppContext as _, BackgroundExecutor, Entity, Image, ImageFormat, ImageSource, Task, WeakEntity};
use serde_json::{json, Value};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::path::PathBuf;
use std::rc::{Rc, Weak};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// The components with a sample, in the order the web's page shows them.
pub const COMPONENTS: [&str; 47] = [
    "stack", "row", "grid", "split", "section", "tabs", "accordion", "card", "divider", "text", "heading", "icon", "badge", "alert", "empty", "metric", "kv", "list", "table", "progress", "checklist",
    "timeline", "calendar", "heatmap", "countdown", "log", "code", "image", "audio", "svg", "graph", "chart", "input", "date", "choice", "slider", "switch", "stepper", "rating", "color", "file", "draw", "camera",
    "mic", "button", "download", "form",
];
/// The whole widgets.
pub const EXAMPLES: [&str; 4] = ["dashboard-sidebar", "one-line-status", "release-builds", "task-progress"];

/// A sample's file ("components/table"), read where this was built: None in
/// an installed client, which has no gallery.
pub fn read(name: &str) -> Option<Value> {
    let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../scripts/fixtures/native-widgets").join(format!("{name}.json"));
    serde_json::from_str(&std::fs::read_to_string(p).ok()?).ok()
}

/// A host in memory. What it was asked to do is kept in `asked`.
pub struct Memory {
    doc: Rc<Doc>,
    data: RefCell<Value>,
    store: RefCell<Value>,
    copies: RefCell<Vec<WeakEntity<Native>>>,
    pub asked: RefCell<Vec<Do>>,
    /// What fails, and with which words: "store", "event", "run", "prompt",
    /// "sound", "upload".
    fail: RefCell<Option<(String, String)>>,
    /// It fails every time, not once.
    pub keeps_failing: Cell<bool>,
    uploads: Cell<u64>,
    /// The files it was given, by their refs, and those on their way.
    pub files: RefCell<HashMap<String, (String, Rc<Vec<u8>>)>>,
    going: Rc<RefCell<HashMap<u64, Task<()>>>>,
    /// A file stops at this part of its way and stays there.
    pub stuck: Cell<Option<f32>>,
    /// What the person chooses next; none: the driver's answer (`take_pick`).
    pub picks: RefCell<Vec<PathBuf>>,
    /// What was asked of the last dialog.
    pub offered: RefCell<Option<(bool, Vec<String>)>>,
    /// How long a save takes to be answered, in ms.
    pub delay: Cell<u64>,
    /// The cameras asked for: what each was told to do, and how to tell the field.
    pub cams: RefCell<Vec<Rc<FakeCam>>>,
    /// The sources' revisions: none until `counts` is set.
    pub counts: Cell<bool>,
    revs: RefCell<HashMap<String, u64>>,
    /// Its first values were told.
    pub loaded: Cell<bool>,
    /// What was played, and what plays now.
    pub played: RefCell<Vec<Track>>,
    playing: Slot,
}

impl Memory {
    pub fn new(doc: Doc, data: Value, store: Value) -> Rc<Memory> {
        Rc::new(Memory { doc: Rc::new(doc), data: RefCell::new(data), store: RefCell::new(store), copies: RefCell::default(), asked: RefCell::default(), fail: RefCell::default(), keeps_failing: Cell::new(false), uploads: Cell::new(0), files: RefCell::default(), going: Rc::default(), stuck: Cell::new(None), picks: RefCell::default(), offered: RefCell::default(), delay: Cell::new(0), counts: Cell::new(false), revs: RefCell::default(), loaded: Cell::new(true), played: RefCell::default(), playing: Slot::default(), cams: RefCell::default() })
    }
    /// A sample's, at its own time in UTC.
    pub fn sample(name: &str, sample: &Value) -> Rc<Memory> {
        let mut doc = Doc::of_manifest(format!("samples/{name}"), &sample["manifest"]);
        doc.now = sample["now"].as_str().and_then(|t| chrono::DateTime::parse_from_rfc3339(t).ok()).map(|t| t.timestamp_millis());
        doc.utc = true;
        Memory::new(doc, sample.get("data").cloned().unwrap_or_else(|| json!({})), sample.get("store").cloned().unwrap_or_else(|| json!({})))
    }
    /// A copy of it.
    pub fn mount(self: &Rc<Self>, place: Place, cx: &mut App) -> Entity<Native> {
        let n = Native::new(self.clone(), place, cx);
        self.copies.borrow_mut().push(n.downgrade());
        n
    }
    /// A source's revision, from now on.
    pub fn at_rev(&self, source: &str, rev: u64) { self.revs.borrow_mut().insert(source.into(), rev); }
    /// A source's new value, told to every copy.
    pub fn push(&self, source: &str, v: Value, cx: &mut App) { self.push_at(source, v, None, cx) }
    /// The same at a revision; none: the next.
    pub fn push_at(&self, source: &str, v: Value, rev: Option<u64>, cx: &mut App) {
        self.data.borrow_mut()[source] = v;
        let rev = rev.unwrap_or_else(|| self.revs.borrow().get(source).copied().unwrap_or(0) + 1);
        self.at_rev(source, rev);
        for c in self.copies.borrow().iter() { c.update(cx, |n, cx| n.data_changed(source, cx)).ok(); }
    }
    /// A key saved by somebody else, told to every copy.
    pub fn set(&self, key: &str, v: Value, cx: &mut App) {
        self.store.borrow_mut()[key] = v;
        for c in self.copies.borrow().iter() { c.update(cx, |n, cx| n.store_changed(key, cx)).ok(); }
    }
    /// The next thing of this kind fails with these words.
    pub fn fail_on(&self, kind: &str, words: &str) { *self.fail.borrow_mut() = Some((kind.into(), words.into())); }
    fn failing(&self, kind: &str) -> Option<String> { 
        if self.keeps_failing.get() { return self.fail.borrow().as_ref().filter(|f| f.0 == kind).map(|f| f.1.clone()); }
        self.fail.borrow_mut().take_if(|f| f.0 == kind).map(|f| f.1)
    }
    /// A file it has from the start.
    pub fn keep(&self, to: &str, mime: &str, bytes: Vec<u8>) { self.files.borrow_mut().insert(to.into(), (mime.into(), Rc::new(bytes))); }
    pub fn stored(&self, key: &str) -> Option<Value> { self.store.borrow().get(key).cloned() }
}

impl Host for Memory {
    fn doc(&self) -> Rc<Doc> { self.doc.clone() }
    fn data(&self, source: &str) -> Option<Rc<Value>> {
        if source == "store" { return Some(Rc::new(self.store.borrow().clone())); }
        self.data.borrow().get(source).cloned().map(Rc::new)
    }
    fn rev(&self, source: &str) -> Option<u64> { self.counts.get().then(|| self.revs.borrow().get(source).copied().unwrap_or(0)) }
    fn loaded(&self) -> bool { self.loaded.get() }
    fn store_set(&self, key: &str, v: Value, done: Done, cx: &mut App) {
        let done: Done = match self.delay.get() {
            0 => done,
            ms => Box::new(move |out, cx| cx.spawn(async move |cx| {
                cx.background_executor().timer(std::time::Duration::from_millis(ms)).await;
                cx.update(|cx| done(out, cx));
            }).detach()),
        };
        if let Some(e) = self.failing("store") { return done(Err(e), cx); }
        self.store.borrow_mut()[key] = v;
        for c in self.copies.borrow().iter() { c.update(cx, |n, cx| n.store_changed(key, cx)).ok(); }
        done(Ok(Value::Null), cx)
    }
    fn act(&self, a: Action, cx: &mut App) {
        let kind = match &a.what { Do::Event { .. } => "event", Do::Run { .. } => "run", Do::Prompt { .. } => "prompt", Do::Download { .. } => "download", _ => "" };
        if matches!(a.what, Do::Sound { .. }) { hush(&self.playing, cx); }
        let out = self.failing(kind).map_or(Ok(Value::Null), Err);
        self.asked.borrow_mut().push(a.what);
        (a.done)(out, cx)
    }
    fn file(&self, path: &str) -> FileRef {
        let files = self.files.borrow();
        let Some((mime, bytes)) = files.get(path) else { return FileRef::default() };
        // The same picture each time: what is read of it is kept by its bytes.
        FileRef { image: ImageFormat::from_mime_type(mime).map(|f| ImageSource::Image(Arc::new(Image::from_bytes(f, bytes.to_vec())))), size: Some(bytes.len() as u64) }
    }
    fn upload(&self, f: Upload, cx: &mut App) -> UploadId {
        self.uploads.set(self.uploads.get() + 1);
        let n = self.uploads.get();
        let to = format!("files/{n}-{}", f.name);
        let (fails, stuck, going) = (self.failing("upload"), self.stuck.get(), self.going.clone());
        let out = fails.map_or_else(|| Ok(json!({ "ref": to, "name": f.name, "size": f.bytes.len(), "mime": f.mime, "at": self.doc.now.unwrap_or(0) })), Err);
        if out.is_ok() && stuck.is_none() { self.files.borrow_mut().insert(to, (f.mime.clone(), f.bytes.clone())); }
        self.going.borrow_mut().insert(n, cx.spawn(async move |cx| {
            for i in 1..=UPLOAD.1 {
                cx.background_executor().timer(UPLOAD.0).await;
                let part = i as f32 / UPLOAD.1 as f32;
                if let Some(s) = stuck.filter(|s| part >= *s) { cx.update(|cx| (f.progress)(s, cx)); return; }
                cx.update(|cx| (f.progress)(part, cx));
            }
            let me = going.borrow_mut().remove(&n);
            cx.update(|cx| (f.done)(out, cx));
            drop(me);
        }));
        UploadId(n)
    }
    fn stop_upload(&self, id: UploadId, _: &mut App) { self.going.borrow_mut().remove(&id.0); }
    fn pick(&self, p: Pick, cx: &mut App) {
        *self.offered.borrow_mut() = Some((p.many, p.endings));
        let mut all = self.picks.take();
        if all.is_empty() { all.extend(crundi_core::driver::take_pick()); }
        (p.done)(all, cx)
    }
    fn camera(&self, ask: CameraAsk, cx: &mut App) -> Option<Rc<dyn Camera>> {
        let c = Rc::new(FakeCam { view: cx.new(|_| Blank).into(), shutters: Cell::new(0), told: ask.told, video: ask.video });
        self.cams.borrow_mut().push(c.clone());
        Some(c)
    }
    fn play(&self, p: Play, cx: &mut App) -> Rc<dyn Player> {
        self.played.borrow_mut().push(p.track);
        hush(&self.playing, cx);
        // As the client's host: a browser's recording has no decoder.
        let cannot = matches!(self.played.borrow().last(), Some(Track::File(r)) if r.ends_with(".webm")).then(|| "This PC cannot play this file".to_string());
        let tone = Rc::new_cyclic(|me| Tone { me: me.clone(), clock: cx.background_executor().clone(), at: Cell::new(0.), since: Cell::new(None), looped: p.looped, told: p.told, ends: RefCell::default(), slot: self.playing.clone() });
        if let Some(e) = self.failing("sound").or(cannot) { (tone.told)(Played::Failed(e), cx); return tone; }
        (tone.told)(Played::Length(TONE), cx);
        tone.play(cx);
        tone
    }
}

/// The `mic` field `id` as it looks while it records, or once no microphone
/// was found (`refused`). None is asked.
pub fn hold_mic(n: &Entity<Native>, id: &str, refused: bool, cx: &mut App) {
    let l = n.read(cx).leaf_of(id, "");
    if let Some(l) = l { l.update(cx, |l, cx| l.hold_mic(refused, cx)); }
}

/// A camera with no page: what it was told, and what it tells the field.
pub struct FakeCam { view: gpui::AnyView, pub shutters: Cell<u32>, pub told: Rc<dyn Fn(Cam, &mut App)>, pub video: bool }
impl Camera for FakeCam {
    fn view(&self) -> gpui::AnyView { self.view.clone() }
    fn shutter(&self, _: &mut App) { self.shutters.set(self.shutters.get() + 1); }
}
impl FakeCam {
    /// Its page is let go: the field holds it no more, only the host's list
    /// and `others` handles of the test.
    pub fn gone(self: &Rc<Self>, others: usize) -> bool { Rc::strong_count(self) == 1 + others }
}
struct Blank;
impl gpui::Render for Blank { fn render(&mut self, _: &mut gpui::Window, _: &mut gpui::Context<Self>) -> impl gpui::IntoElement { gpui::div() } }

/// The `camera` field `id` as it looks once no camera was found. None is asked.
pub fn hold_camera(n: &Entity<Native>, id: &str, cx: &mut App) {
    let l = n.read(cx).leaf_of(id, "");
    if let Some(l) = l { l.update(cx, |l, cx| l.hold_camera(cx)); }
}

/// A file goes in so many steps of so long.
const UPLOAD: (Duration, u32) = (Duration::from_millis(60), 5);
/// How long every sound here is, in seconds.
pub const TONE: f64 = 64.;
/// The sound that plays, one at a time.
type Slot = Rc<RefCell<Weak<Tone>>>;
/// What plays stops for another sound, and says so.
fn hush(slot: &Slot, cx: &mut App) {
    let was = slot.take();
    if let Some(t) = was.upgrade().filter(|t| t.since.get().is_some()) { t.pause(cx); (t.told)(Played::Paused, cx); }
}
/// A sound nobody hears: it only keeps its place.
struct Tone { me: Weak<Tone>, clock: BackgroundExecutor, at: Cell<f64>, since: Cell<Option<Instant>>, looped: bool, told: Rc<dyn Fn(Played, &mut App)>, ends: RefCell<Option<Task<()>>>, slot: Slot }
impl Player for Tone {
    fn play(&self, cx: &mut App) {
        self.at.set(self.at());
        self.since.set(None);
        hush(&self.slot, cx);
        *self.slot.borrow_mut() = self.me.clone();
        self.since.set(Some(self.clock.now()));
        if self.looped { return; }
        let (me, left) = (self.me.clone(), Duration::from_secs_f64((TONE - self.at.get()).max(0.)));
        *self.ends.borrow_mut() = Some(cx.spawn(async move |cx| {
            cx.background_executor().timer(left).await;
            let Some(me) = me.upgrade() else { return };
            me.at.set(TONE);
            me.since.set(None);
            cx.update(|cx| (me.told)(Played::Ended, cx));
        }));
    }
    fn pause(&self, _: &mut App) {
        self.at.set(self.at());
        self.since.set(None);
        self.ends.borrow_mut().take();
    }
    fn seek(&self, seconds: f64, cx: &mut App) {
        let on = self.since.take().is_some();
        self.at.set(seconds.clamp(0., TONE));
        if on { self.play(cx); }
    }
    fn at(&self) -> f64 {
        let at = self.at.get() + self.since.get().map_or(0., |s| (self.clock.now() - s).as_secs_f64());
        if self.looped { at % TONE } else { at.min(TONE) }
    }
}
