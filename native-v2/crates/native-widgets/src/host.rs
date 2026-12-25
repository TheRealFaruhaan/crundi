//! What a widget gives and takes (docs/build/redesign-8-3.md 3.4).

use gpui::{App, ImageSource};
use serde_json::Value;
use std::rc::Rc;

/// What came of something the host was asked to do: its answer, or why not
/// ("the server cannot be reached"), said as the web says it.
pub type Done = Box<dyn FnOnce(Result<Value, String>, &mut App)>;

/// A widget's document: its view and what it starts with. A host keeps one
/// and hands out the same `Rc`; a new view is a new `Native`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Doc {
    /// "<project>/<id>": copies of one widget are told by it.
    pub widget: String,
    pub title: String,
    pub icon: Option<String>,
    /// The linted view (a component) and the chip's face (an array).
    pub view: Value,
    pub chip_view: Value,
    /// What it does by itself when its data turns so: `[{ if, do }]` (`when.rs`).
    pub when: Value,
    /// The names of its sources, where they are declared: what a view reads
    /// besides is found in it.
    pub sources: Vec<String>,
    /// The starting values of the copy's own keys, and the store's defaults.
    pub state: Value,
    pub store_defaults: Value,
    pub meta: Value,
    /// `density: compact`.
    pub compact: bool,
    /// A fixed time (epoch ms) and UTC, for the samples and the tests; else
    /// the clock and the person's own zone.
    pub now: Option<i64>,
    pub utc: bool,
}

impl Doc {
    /// The document a manifest gives (its view as written: the server's lint
    /// has already filled what it fills).
    pub fn of_manifest(widget: impl Into<String>, m: &Value) -> Doc {
        let text = |k: &str| m.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
        let map = |k: &str| m.get(k).filter(|v| v.is_object()).cloned().unwrap_or_else(|| Value::Object(Default::default()));
        Doc {
            widget: widget.into(),
            title: text("title"),
            icon: m.get("icon").and_then(Value::as_str).map(str::to_string),
            view: m.get("view").cloned().unwrap_or(Value::Null),
            chip_view: m.get("chip").and_then(|c| c.get("view")).cloned().unwrap_or(Value::Null),
            when: m.get("when").cloned().unwrap_or(Value::Null),
            sources: m.get("sources").and_then(Value::as_object).map(|o| o.keys().cloned().collect()).unwrap_or_default(),
            state: map("state"),
            store_defaults: map("store"),
            meta: m.get("meta").cloned().unwrap_or(Value::Null),
            compact: text("density") == "compact",
            now: None,
            utc: false,
        }
    }

    /// The document `/api/widgets/doc` answers with (src/widget-api.js). It
    /// names no sources, and gives the parts under names of its own. A
    /// widget that could not be drawn has a null view and says why in
    /// `error`, which is the caller's to show.
    pub fn of_answer(widget: impl Into<String>, a: &Value) -> Doc {
        let w = a.get("widget").unwrap_or(&Value::Null);
        let text = |v: &Value, k: &str| v.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
        let part = |k: &str| a.get(k).cloned().unwrap_or(Value::Null);
        let map = |k: &str| a.get(k).filter(|v| v.is_object()).cloned().unwrap_or_else(|| Value::Object(Default::default()));
        Doc {
            widget: widget.into(),
            title: text(w, "title"),
            icon: Some(text(w, "icon")).filter(|i| !i.is_empty()),
            view: part("view"),
            chip_view: part("chipView"),
            when: part("when"),
            sources: vec![],
            state: map("state"),
            store_defaults: map("storeDefaults"),
            meta: w.clone(),
            compact: text(a, "density") == "compact",
            now: None,
            utc: false,
        }
    }
}

/// Where a copy is drawn: it gives the ground under it, and so what a card
/// inside looks like.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Place { Dock, Inline, Pop, Cell, Tab, Render }

/// Something the host does for a widget. `press`: the person pressed for it
/// (else a condition of the widget's asked).
pub struct Action {
    pub what: Do,
    pub press: bool,
    pub done: Done,
}

/// What it is.
#[derive(Clone, Debug, PartialEq)]
pub enum Do {
    /// Send text to the widget's chat, with the files these refs name.
    Prompt { text: String, attach: Vec<String> },
    /// Open an http or https address (checked here).
    Open { url: String },
    /// Run one of the manifest's actions (a tool, a command, a write).
    Run { name: String, params: Value },
    /// Leave a note for Claude.
    Event { name: String, payload: Value },
    /// Save a file under `name` (already a safe one).
    Download { name: String, from: Export },
    /// Bring what is at this place of the window into view (the first field
    /// that is not right yet).
    Focus { at: gpui::Bounds<gpui::Pixels> },
    /// A sound: one of the built-in ones by name, or a file; at most `seconds`.
    Sound { name: Option<String>, file: String, seconds: f64 },
    /// Say it with Cru's voice.
    Speak { text: String },
    /// Say it on the screen for a moment ("Copied").
    Toast { text: String },
}

/// What a download is made of.
#[derive(Clone, Debug, PartialEq)]
pub enum Export {
    /// A file of the widget, its uploads or its project.
    File(String),
    /// Made here from the widget's own data.
    Made(Rc<Vec<u8>>),
}

/// A file of the widget (`/api/widgets/file`): what an image is drawn from,
/// or None while there is nothing to show; and its size, when known.
#[derive(Clone, Default)]
pub struct FileRef {
    pub image: Option<ImageSource>,
    pub size: Option<u64>,
}

/// A file a field gives (`capture/`).
pub struct Upload {
    pub name: String,
    pub mime: String,
    pub bytes: Rc<Vec<u8>>,
    /// Told 0 to 1 while it goes, then what the store keeps.
    pub progress: Box<dyn Fn(f32, &mut App)>,
    pub done: Done,
}
/// Files to choose: one or several, with these endings ("pdf"; none: any).
/// `done` hears which, none when the person left it.
pub struct Pick {
    pub many: bool,
    pub endings: Vec<String>,
    pub done: Box<dyn FnOnce(Vec<std::path::PathBuf>, &mut App)>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct UploadId(pub u64);

/// What a player plays.
#[derive(Clone, Debug, PartialEq)]
pub enum Track {
    /// A file of the widget, its uploads or its project (`/api/widgets/file`).
    File(String),
    /// An https address, fetched without our sign-in.
    Web(String),
}
/// A sound to play for an `audio`: `told` hears how it goes, from any moment
/// after `play` is called.
pub struct Play {
    pub track: Track,
    /// It begins again at its end, and never ends.
    pub looped: bool,
    pub told: Rc<dyn Fn(Played, &mut App)>,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Played {
    /// How long it is, in seconds, once that is known (never, for a stream).
    Length(f64),
    /// It was paused by something else: another sound of the widget.
    Paused,
    /// It played to its end, and stands there.
    Ended,
    /// Why it cannot play ("": it could not be fetched). It is let go then.
    Failed(String),
}
/// A sound that plays or is paused. Let go, it stops, and tells nothing more.
pub trait Player {
    fn play(&self, cx: &mut App);
    fn pause(&self, cx: &mut App);
    /// To this second; `at` says so from then on.
    fn seek(&self, seconds: f64, cx: &mut App);
    /// Where it stands, in seconds. Asked four times a second while it plays
    /// and is on the screen: it answers from what it knows.
    fn at(&self) -> f64;
}

/// The camera a `camera` field asks for (docs/build/redesign-8-3.md D13,
/// 9.9): a page of the host's own in the browser host, in the field's box,
/// opened by a press only. `told` hears how it goes, from any moment after
/// `camera` is called.
pub struct CameraAsk {
    /// A clip with its sound, else a photo.
    pub video: bool,
    /// The camera that faces the person (`facing: "front"`).
    pub front: bool,
    /// The longest clip, in seconds (1 to 60).
    pub most: u32,
    pub told: Rc<dyn Fn(Cam, &mut App)>,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Cam {
    /// It shows what the camera sees.
    Live,
    /// The clip is being recorded.
    Recording,
    /// The photo, a JPEG; the camera is off again.
    Still(Rc<Vec<u8>>),
    /// The clip, with what it is and how long; the camera is off again, and
    /// the page plays the clip.
    Clip { bytes: Rc<Vec<u8>>, mime: String, seconds: u64 },
    /// No camera, or it was refused: the page's error name ("NotFoundError",
    /// "NotAllowedError" …) and its words. The camera is off.
    Refused { name: String, message: String },
}
/// The camera's page while it is open. Let go, the page goes, and with it
/// the camera and its light.
pub trait Camera {
    /// The page in its box (as wide as its parent, the height given it).
    fn view(&self) -> gpui::AnyView;
    /// The shutter: a photo, or a clip begun or ended.
    fn shutter(&self, cx: &mut App);
}

/// A widget, as Operations hands it over: one per widget, not per copy.
pub trait Host: 'static {
    fn doc(&self) -> Rc<Doc>;
    /// A source's value; None while it has none. Two names are not sources:
    /// "store" is everything saved ({ key: value }), and "error.<source>" the
    /// words of a source that failed.
    fn data(&self, source: &str) -> Option<Rc<Value>>;
    /// A source's revision, already the new one when its copies are told of
    /// a value: by it one change is known in every copy (`when.rs`). None:
    /// it has none.
    fn rev(&self, _source: &str) -> Option<u64> { None }
    /// Whether the copies have been told the widget's first values. One that
    /// is drawn before they are here answers false until then: what comes
    /// meanwhile makes no sound.
    fn loaded(&self) -> bool { true }
    /// Save a key. The copies are told with `store_changed`.
    fn store_set(&self, key: &str, v: Value, done: Done, cx: &mut App);
    fn act(&self, a: Action, cx: &mut App);
    fn file(&self, path: &str) -> FileRef;
    /// A download row's file's size: what is known of it. A host that has to
    /// ask (a path made from a row, `{{row.path}}`) asks once, then tells the
    /// copies with `Native::sizes_known`.
    fn file_size(&self, path: &str, _cx: &mut App) -> Option<u64> { self.file(path).size }
    /// Keep a file: `done` with what the server says of it (`{ ref, name,
    /// size, mime, at }`, or that in `file`), or why not.
    fn upload(&self, f: Upload, cx: &mut App) -> UploadId;
    /// It is not wanted any more: neither `progress` nor `done` is told then.
    fn stop_upload(&self, id: UploadId, cx: &mut App);
    /// Let the person choose files of theirs, in the system's own dialog.
    fn pick(&self, p: Pick, cx: &mut App);
    /// Play this at once. One sound a widget at a time: it pauses the one
    /// before (which is told), as a `Do::Sound` does.
    fn play(&self, p: Play, cx: &mut App) -> Rc<dyn Player>;
    /// The camera's page, open; None where there is no browser to show it
    /// in. It is closed when the widget ends.
    fn camera(&self, _ask: CameraAsk, _cx: &mut App) -> Option<Rc<dyn Camera>> { None }
}
