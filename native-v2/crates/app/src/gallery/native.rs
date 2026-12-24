//! Native widgets (docs/build/redesign-8-3.md 9.12): the samples every
//! client draws (scripts/fixtures/native-widgets), each at 360, 560 and 960
//! wide, to lay beside the web's /dev/style#native-widgets. Their host is
//! kept in memory: nothing is saved and no server is asked.
//!
//!   ui gallery native            the first group
//!   ui gallery native:states     what the samples do not show (`state`)
//!   ui gallery native:lists      a group (GROUPS' keys)
//!   ui gallery native:table      one sample
//!   ui gallery native:table/560  the same at one width
//!   ui gallery native:live/<project>/<id>,<id>  widgets of the server signed
//!     in to, each at two places (test/operations/nativewidgets.mjs)

use crundi_native_widgets::{chip_face, ChipFace, samples::{self, Memory}, Native, Place};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::rc::Rc;

/// The page's groups, in its order.
const GROUPS: &[(&str, &str, &[&str])] = &[
    ("layout", "Layout", &["stack", "row", "grid", "split", "section", "tabs", "accordion", "card", "divider"]),
    ("content", "Content", &["text", "heading", "icon", "badge", "alert", "empty", "metric", "kv", "progress", "countdown", "log", "code", "image", "audio"]),
    ("lists", "Lists", &["list", "table", "checklist", "timeline", "calendar", "heatmap"]),
    ("inputs", "Inputs", &["input", "choice", "date", "slider", "switch", "stepper", "rating", "color", "file", "draw", "mic", "button", "download", "form"]),
    ("charts", "Charts", &["chart", "graph", "svg"]),
    ("states", "States", &["failed-rows", "own-row", "folds", "groups", "tall-rows", "long-rows", "long-words", "wide", "form-states", "sounds", "files", "files-going", "mics"]),
    ("examples", "Whole widgets", &["dashboard-sidebar", "one-line-status", "release-builds", "task-progress"]),
];
/// States the shared samples do not show, of this client's own: rows whose
/// presses fail, fields in rows, folds that open, long and wide content.
fn state(name: &str) -> Option<Value> {
    let run = json!({ "kind": "run", "name": "open" });
    let rows = |n: usize| (0..n).map(|i| json!({ "id": i, "title": format!("Release {}", i + 1), "sub": format!("Build {}", 4100 + i), "n": 97 * i % 1000, "tags": (0..if i == 20 { 4 } else { 1 }).map(|k| format!("tag {}", k + 1)).collect::<Vec<_>>() })).collect::<Vec<_>>();
    let options = json!(["One", "Two", "Three"].map(|o| json!({ "value": o, "label": o })));
    let words = |n: usize| "Words from data that go on for as long as the data does. ".repeat(n);
    let (view, data, store) = match name {
        // Press any of them: every press fails, and says so under its own row.
        "failed-rows" => (json!([
            { "type": "list", "items": "d.rows", "key": "id", "title": "{{row.title}}", "sub": "{{row.sub}}", "action": run },
            { "type": "checklist", "items": "d.rows", "key": "id", "text": "{{row.title}}", "action": run },
            { "type": "table", "items": "d.rows", "key": "id", "columns": [{ "key": "title", "label": "Release" }, { "key": "n", "label": "Files" }], "action": run },
            { "type": "graph", "nodes": "d.rows", "edges": [{ "from": 0, "to": 1 }, { "from": 1, "to": 2 }], "action": run },
        ]), json!({ "d": { "rows": rows(3) } }), json!({})),
        // Send checks the note of its own row (the rows save under one key: a
        // `bind` is one fixed key, so none has its own).
        "own-row" => (json!([{ "type": "list", "items": "d.rows", "key": "id", "action": run, "item": [{ "type": "row", "children": [
            { "type": "input", "id": "note", "label": "Note", "placeholder": "About {{row.title}}", "required": true }, { "type": "button", "label": "Send", "check": "note", "action": run },
        ] }] }]), json!({ "d": { "rows": rows(3) } }), json!({})),
        "folds" => (json!([
            { "type": "section", "title": "Shut at first", "collapsible": true, "collapsed": true, "children": [{ "type": "text", "text": words(4) }, { "type": "button", "label": "A button in it", "action": run }] },
            { "type": "accordion", "items": [{ "title": "One", "view": { "type": "text", "text": words(3) } }, { "title": "Two", "sub": "With a line under it", "open": true, "view": { "type": "text", "text": words(2) } }] },
        ]), json!({}), json!({})),
        // Tab stops once at each; the arrows go on inside it.
        "groups" => (json!([
            { "type": "tabs", "items": [{ "label": "First", "view": { "type": "text", "text": "The first" } }, { "label": "Second", "view": { "type": "text", "text": "The second" } }, { "label": "Third", "view": { "type": "text", "text": "The third" } }] },
            { "type": "choice", "label": "Pills", "bind": "store.p", "style": "pills", "options": options },
            { "type": "choice", "label": "Segments", "bind": "store.s", "style": "segmented", "options": options },
            { "type": "rating", "label": "Stars", "bind": "store.r" },
            { "type": "color", "label": "Colour", "bind": "store.c", "other": true },
            { "type": "calendar", "month": "2025-12", "select": { "bind": "store.d" } },
        ]), json!({}), json!({ "p": "Two", "s": "One", "r": 3, "c": "series-2", "d": "2025-12-10" })),
        "tall-rows" => (json!([{ "type": "table", "items": "d.rows", "key": "id", "columns": [{ "key": "title", "label": "Release", "width": 160 },
            { "key": "tags", "label": "Tags", "cell": { "type": "stack", "children": [{ "type": "text", "text": "{{row.tags.0}}" }, { "type": "text", "text": "{{row.tags.1}}", "show": "row.tags.1" }, { "type": "text", "text": "{{row.tags.2}}", "show": "row.tags.2" }] } }] }]), json!({ "d": { "rows": rows(24) } }), json!({})),
        "long-rows" => (json!([{ "type": "list", "items": "d.rows", "key": "id", "item": [{ "type": "stack", "gap": 0, "children": [{ "type": "text", "text": "{{row.title}}" }, { "type": "text", "tone": "meta", "text": "{{row.sub}}" }] }] },
            { "type": "grid", "items": "d.rows", "key": "id", "columns": 3, "item": [{ "type": "metric", "label": "{{row.title}}", "value": "row.n" }] }]), json!({ "d": { "rows": rows(300) } }), json!({})),
        // They end after 20,000 characters.
        "long-words" => (json!([{ "type": "code", "text": "{{d.lines}}" }, { "type": "text", "text": "{{d.words}}" }]), json!({ "d": { "words": words(500), "lines": (0..200).map(|i| format!("line {} of a file that does not wrap and has as many lines as it has", i + 1)).collect::<Vec<_>>().join("\n") } }), json!({})),
        // The wheel over any of these moves the page; sideways it moves them.
        "wide" => (json!([
            { "type": "table", "items": "d.rows", "narrowAs": "table", "columns": [{ "key": "title", "width": 420 }, { "key": "sub", "width": 420 }, { "key": "n", "width": 420 }] },
            { "type": "log", "lines": [words(4), words(3)] },
            { "type": "heatmap", "columns": "category", "x": "title", "y": "sub", "value": "n", "items": "d.rows" },
            { "type": "chart", "kind": "line", "items": "d.rows", "x": "title", "series": [{ "name": "Files", "y": "n" }] },
        ]), json!({ "d": { "rows": rows(12) } }), json!({})),
        "form-states" => (json!([{ "type": "form", "id": "f", "reset": true, "submit": { "label": "Send" }, "children": [
            { "type": "input", "id": "name", "label": "Name", "maxLength": 12, "required": true }, { "type": "slider", "id": "size", "label": "Size", "min": 0, "max": 100 },
        ] }, { "type": "download", "label": "Get the file", "from": { "path": "out/report.pdf" } }]), json!({}), json!({})),
        // Play any of them: none can. The last has nothing to play.
        "sounds" => (json!([
            { "type": "audio", "src": "./chime.mp3", "title": "Chime" }, { "type": "audio", "src": "./long.mp3", "title": words(3) }, { "type": "audio", "src": "./none.mp3" }, { "type": "audio", "src": "store.memo", "title": "Nothing here yet" },
        ]), json!({}), json!({})),
        // A picture, a sound, a film and a page that are kept. What is chosen
        // in "files" does not get there, in "files-going" it stops on its way.
        "files" | "files-going" => {
            let file = |n: usize, name: &str, mime: &str, size: u64| json!({ "ref": format!("files/{n}-{name}"), "name": name, "mime": mime, "size": size });
            (json!([
                { "type": "file", "id": "many", "label": "Several files", "multiple": true, "maxSize": 5_242_880 },
                { "type": "file", "id": "doc", "label": "Attach a document", "accept": ".pdf,.txt,image/*", "required": true },
                { "type": "draw", "id": "sketch", "label": "Sketch", "ratio": "3:1" },
            ]), json!({}), json!({ "many": [file(1, "sunset.png", "image/png", 48_210), file(2, "memo.m4a", "audio/mp4", 182_113), file(3, "clip.mp4", "video/mp4", 7_340_032), file(4, "a_report_with_a_name_that_is_longer_than_its_row_has_room_for.pdf", "application/pdf", 1_258_291)] }))
        }
        // Before, while it records, after, and with no microphone (`hold_mic`);
        // the last recording is one of the web's, which cannot play here.
        "mics" => {
            let memo = |n: usize, name: &str, mime: &str| json!({ "ref": format!("files/{n}-{name}"), "name": name, "mime": mime, "size": 385_068, "seconds": 12 });
            (json!([
                { "type": "mic", "id": "before", "label": "Before", "maxSeconds": 60 }, { "type": "mic", "id": "during", "label": "While it records" }, { "type": "mic", "id": "after", "label": "Recorded" },
                { "type": "mic", "id": "none", "label": "No microphone" }, { "type": "mic", "id": "web", "label": "Recorded in a browser: press Play" },
            ]), json!({}), json!({ "after": memo(1, "recording.wav", "audio/wav"), "web": memo(2, "recording.webm", "audio/webm") }))
        }
        _ => return None,
    };
    let sources: serde_json::Map<String, Value> = data.as_object()?.keys().map(|k| (k.clone(), json!({}))).collect();
    Some(json!({ "manifest": { "sources": sources, "view": view }, "data": data, "store": store }))
}
/// A state's host: what is pressed there fails, and a save takes a second.
fn host_of(name: &str, file: &Value, own: bool) -> Rc<Memory> {
    let host = Memory::sample(name, file);
    if own {
        host.keeps_failing.set(true);
        host.fail_on(match name { "form-states" => "download", "sounds" | "mics" => "sound", "files" => "upload", _ => "run" }, if name == "sounds" { "" } else if name == "mics" { "This PC cannot play this file" } else { "the server cannot be reached" });
        if name == "files-going" { host.stuck.set(Some(0.4)); }
        if name.starts_with("files") { host.keep("files/1-sunset.png", "image/png", include_bytes!("../../assets/icon-256.png").to_vec()); }
        host.delay.set(1000);
    }
    host
}
const WIDTHS: [u32; 3] = [360, 560, 960];

/// Where a widget of the server is drawn, and how wide.
const LIVE: [(Place, f32); 2] = [(Place::Cell, 360.), (Place::Tab, 560.)];

pub struct Samples { at: String, wide: Option<u32>, shown: Vec<Shown>, live: Option<(String, Vec<String>)> }
/// A sample: its copies at their widths, and its chip's face when it has one.
struct Shown { name: String, copies: Vec<(u32, Entity<Native>, Rc<Memory>)>, chip: Option<Entity<ChipFace>> }

impl Samples {
    pub fn new() -> Self { Samples { at: String::new(), wide: None, shown: vec![], live: None } }

    /// Opened by hand: the first group.
    pub fn first(&mut self, cx: &mut Context<Self>) { if self.at.is_empty() { self.show("", cx); } }

    /// A group or a sample, at one width or all three.
    pub fn show(&mut self, what: &str, cx: &mut Context<Self>) {
        self.live = what.strip_prefix("live/").and_then(|w| w.split_once('/')).map(|(p, ids)| (p.to_string(), ids.split(',').map(str::to_string).collect()));
        if self.live.is_some() { self.shown.clear(); self.at = what.into(); return cx.notify(); }
        let (at, wide) = what.split_once('/').map_or((what, None), |(a, w)| (a, w.parse().ok()));
        let at = if at.is_empty() { GROUPS[0].0 } else { at };
        if self.at == at && self.wide == wide { return; }
        (self.at, self.wide) = (at.to_string(), wide);
        let names: Vec<&str> = GROUPS.iter().find(|g| g.0 == at).map_or_else(|| vec![at], |g| g.2.to_vec());
        self.shown = names.into_iter().filter_map(|n| {
            let example = samples::EXAMPLES.contains(&n);
            let own = state(n);
            let is_own = own.is_some();
            let file = own.or_else(|| samples::read(&format!("{}/{n}", if example { "examples" } else { "components" })))?;
            // An example stands where its manifest says; the rest on the page.
            let place = match file["manifest"]["slot"].as_str().filter(|_| example) { Some("inline") => Place::Inline, Some("cell") => Place::Cell, Some("dock") => Place::Dock, Some("chip") => Place::Pop, _ => Place::Cell };
            let copies = WIDTHS.into_iter().filter(|w| wide.is_none_or(|x| x == *w)).map(|w| {
                let host = host_of(n, &file, is_own);
                let native = host.mount(place, cx);
                if n == "mics" { samples::hold_mic(&native, "during", false, cx); samples::hold_mic(&native, "none", true, cx); }
                (w, native, host)
            }).collect();
            let chip = file["manifest"]["chip"]["view"].is_array().then(|| chip_face(Memory::sample(n, &file), cx));
            Some(Shown { name: n.to_string(), copies, chip })
        }).collect();
        cx.notify();
    }
}

impl Render for Samples {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let live = self.live.clone().map(|(project, ids)| div().w_full().flex().flex_col().gap(T::S_5).children(ids.into_iter().map(|id| {
            div().w_full().flex().flex_wrap().items_start().gap(T::S_5).children(LIVE.map(|(place, wide)| div().flex_none().w(px(wide)).bg(T::bg1()).child(crundi_operations::panels::host::body(&project, &id, place, window, cx))))
        })));
        let pick = div().flex().flex_wrap().gap(T::S_1).children(GROUPS.iter().map(|(key, title, _)| {
            w::toggle(*key, *title, self.at == *key).on_click(cx.listener(move |me, _: &ClickEvent, _, cx| me.show(key, cx)))
        }));
        div().w_full().flex().flex_col().gap(T::S_5).child(pick).children(live).children(self.shown.iter().map(|Shown { name, copies, chip }| {
            div().id(SharedString::from(name.clone())).w_full().flex().flex_col().gap(T::S_2)
                .child(div().text_size(T::TX_META).font_family(T::MONO_DS).text_color(T::t3()).child(name.clone()))
                .child(div().w_full().flex().flex_wrap().items_start().gap(T::S_5).children(copies.iter().map(|(wide, n, _)| {
                    div().flex_none().w(px(*wide as f32)).bg(T::bg1()).child(n.clone())
                })))
                // In the button the bar has for it.
                .children(chip.clone().map(|c| div().flex().child(div().flex_none().h(T::H_SM).px(T::S_2).flex().items_center().rounded(T::R_CTL).bg(T::bg2()).child(c))))
        }))
    }
}
