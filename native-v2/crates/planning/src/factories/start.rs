//! Starting a factory (10.1): the form with its change request (a draft kept
//! per factory, attachments uploaded at Start, the project's precheck, missing
//! skills and Start anyway), and the one view of the dialogs that are open
//! (`Open`: the form, a trigger, the PIN box, a new lock).

use super::model::{self, arr, b, n, s};
use super::parts::{self, btn, field, note, prefs, FileChip, Sec, P};
use super::secrets::{self, ask_pins, upgrade};
use super::store::{self, Leaf, Part};
use super::triggers;
use super::{act as fact, edit_field, with as fwith};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{collections::HashMap, path::PathBuf, rc::Rc};

#[derive(Default, Clone, Copy, PartialEq)]
pub enum Then { #[default] None, Viewer, Panel }
pub struct StartOpts { pub project: String, pub factory: String, pub then: Then }

#[derive(Default)]
struct St {
    open: bool,
    loading: bool,
    empty: bool,
    then: Then,
    projects: Vec<(String, String)>,
    factories: Vec<Value>,
    factory_labels: Vec<String>,
    /// The drafts: shown, not pickable (the web's disabled options).
    factory_off: Vec<bool>,
    project_i: usize,
    factory_i: usize,
    merge_i: usize,
    title: String,
    sections: HashMap<String, String>,
    template: Vec<Value>,
    rows: Vec<Sec>,
    files: Vec<PathBuf>,
    pre: Option<Value>,
    info: Vec<(String, String, String)>,
    go_label: String,
    go_enabled: bool,
    title_bad: bool,
    bad: String,
    held: Option<Value>,
    to_unlock: Vec<Value>,
    gn: u64,
    save_gen: u64,
    /// An ask for the keys in the title (its number; 0: none).
    focus: u64,
}
#[derive(Default)]
pub struct D { st: St, pub(super) pin: secrets::Pin, pub(super) up: secrets::Up, pub(super) tr: triggers::Tr, pub(super) pin_then: Option<secrets::PinThen>, asks: u64 }

pub(super) fn with<R>(cx: &mut App, f: impl FnOnce(&mut D) -> R) -> R { store::handles(cx).dialogs.update(cx, |d, _| f(d)) }

const MAX_ATTACH: usize = 10;
const MAX_BYTES: u64 = 25 * 1024 * 1024;
pub(super) const MERGE: [&str; 3] = ["", "ask", "auto"];
/// One of these is open (the pointer goes to it only).
pub fn modal_open(cx: &mut App) -> bool { with(cx, |d| d.st.open || d.tr.open || d.pin.open || d.up.open) || fwith(cx, |f| f.chat_open) }

pub fn close_all(cx: &mut App) {
    // (Dropped once the entity is let go: what waited for a PIN may hold anything.)
    let old = with(cx, |d| { let asks = d.asks; std::mem::replace(d, D { asks, ..Default::default() }) });
    drop(old);
    fwith(cx, |f| { f.chat_open = false; f.chat = None; });
}

// ─── Start a factory ───

fn draft_key(fid: &str) -> String { format!("crundi.factoryCr.{fid}") }
fn read_draft(fid: &str) -> Option<Value> { serde_json::from_str(&prefs::get(&draft_key(fid))).ok().filter(|v: &Value| v.is_object()) }
fn save_draft(fid: &str, v: &Value) { if !fid.is_empty() { prefs::set(&draft_key(fid), &v.to_string()); } }
fn drop_draft(fid: &str) { prefs::set(&draft_key(fid), ""); }
/// The start form in the Factories tab, for a project ("": the open one) and
/// a factory ("": the first that can run); the run's screen after.
pub(super) fn form(project: &str, factory: &str, cx: &mut App) { open(project, factory, Then::Viewer, cx); }

/// The start form over what is on show; `then`: what comes after the start.
pub(super) fn open(project: &str, factory: &str, then: Then, cx: &mut App) {
    open_start(StartOpts { project: project.to_string(), factory: factory.to_string(), then }, cx);
}

pub fn open_start(o: StartOpts, cx: &mut App) {
    let projects: Vec<(String, String)> = crundi_shell::stores(cx).projects.read(cx).list.iter().map(|p| (p.alias.clone(), if p.name.is_empty() { p.alias.clone() } else { p.name.clone() })).collect();
    let project = if !o.project.is_empty() { o.project.clone() } else { let c = crundi_shell::project(cx); if !c.is_empty() { c } else { projects.first().map(|p| p.0.clone()).unwrap_or_default() } };
    let pi = projects.iter().position(|p| p.0.eq_ignore_ascii_case(&project)).unwrap_or(0);
    parts::pwith(cx, |p| parts::forget(p, "start|"));
    let gn = with(cx, |d| { let g2 = d.st.gn + 1; d.asks += 1; d.st = St { open: true, loading: true, then: o.then, projects: projects.clone(), project_i: pi, go_label: "Start".into(), gn: g2, focus: d.asks, ..Default::default() }; g2 });
    let want = o.factory.clone();
    parts::get(cx, "/api/factories".into(), move |lib, cx| {
        if with(cx, |d| d.st.gn != gn || !d.st.open) { return; }
        let list = arr(&lib, "factories").to_vec();
        if list.is_empty() { with(cx, |d| { d.st.loading = false; d.st.empty = true; }); return; }
        let fi = list.iter().position(|f| s(f, "id") == want && !want.is_empty()).or_else(|| list.iter().position(|f| b(f, "runnable"))).unwrap_or(0);
        let labels: Vec<String> = list.iter().map(|f| format!("{}{}", s(f, "name"), if b(f, "runnable") { String::new() } else { format!(" (draft: {} to fix)", n(f, "errorCount") as i64) })).collect();
        with(cx, |d| { d.st.factories = list.clone(); d.st.factory_i = fi; d.st.factory_labels = labels; d.st.factory_off = list.iter().map(|f| !b(f, "runnable")).collect(); });
        render_sections(cx, None);
        with(cx, |d| { d.st.loading = false; d.st.empty = false; });
        precheck(cx);
    });
}

fn cur_factory(cx: &mut App) -> Option<Value> { with(cx, |d| d.st.factories.get(d.st.factory_i).cloned()) }
fn fid(cx: &mut App) -> String { cur_factory(cx).map(|f| s(&f, "id")).unwrap_or_default() }
fn values(cx: &mut App) -> Value { with(cx, |d| json!({ "title": d.st.title, "sections": d.st.sections })) }

/// renderSections(): the factory's CR template; values from `keep`, else its draft.
fn render_sections(cx: &mut App, keep: Option<Value>) {
    let f = cur_factory(cx).unwrap_or(Value::Null);
    let template = arr(&f, "crTemplate").to_vec();
    let draft = keep.clone().or_else(|| read_draft(&s(&f, "id"))).unwrap_or(json!({ "title": "", "sections": {} }));
    with(cx, |d| {
        if keep.is_none() { let t = s(&draft, "title"); if !t.is_empty() { d.st.title = t; } } else { d.st.title = s(&draft, "title").or_keep(&d.st.title); }
        let old = std::mem::take(&mut d.st.sections);
        for sec in &template {
            let id = s(sec, "id");
            let v = draft.get("sections").and_then(|x| x.get(&id)).and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map(String::from).or_else(|| old.get(&id).cloned()).unwrap_or_default();
            d.st.sections.insert(id, v);
        }
        d.st.template = template.clone();
    });
    refresh_rows(cx);
}

trait OrKeep { fn or_keep(self, old: &str) -> String; }
impl OrKeep for String { fn or_keep(self, old: &str) -> String { if self.is_empty() && !old.is_empty() { old.to_string() } else { self } } }

fn refresh_rows(cx: &mut App) {
    with(cx, |d| {
        d.st.rows = d.st.template.iter().map(|sec| {
            let list = b(sec, "list");
            let hint = s(sec, "hint");
            let per_line = hint.to_lowercase().contains("per line");
            Sec { id: s(sec, "id"), label: s(sec, "label"), hint: format!("{hint}{}", if list && !per_line { "\nOne per line." } else { "" }), required: b(sec, "required"),
                rows: if list { 3 } else { 2 }, value: d.st.sections.get(&s(sec, "id")).cloned().unwrap_or_default(), bad: d.st.bad == s(sec, "id") }
        }).collect();
    });
}

fn precheck(cx: &mut App) {
    let project = with(cx, |d| { d.st.info.clear(); d.st.go_enabled = false; d.st.projects.get(d.st.project_i).map(|p| p.0.clone()).unwrap_or_default() });
    let gn = with(cx, |d| d.st.gn);
    parts::get(cx, format!("/api/factory-runs/precheck?project={}", parts::enc(&project)), move |pre, cx| {
        if with(cx, |d| d.st.gn != gn) { return; }
        let pre = if pre.get("ok").is_none() && pre.get("active").is_none() { json!({ "ok": false, "error": "Could not check the project." }) } else { pre };
        let lines = model::precheck_lines(&pre);
        let ok = b(&pre, "ok") && !pre.get("active").map(|a| a.is_object()).unwrap_or(false);
        with(cx, |d| { d.st.info = lines.into_iter().map(|(k, t)| if k == "open" { ("open".to_string(), String::new(), t) } else { (k, t, String::new()) }).collect(); d.st.pre = Some(pre); d.st.go_enabled = ok && !d.st.factories.is_empty(); });
    });
}

fn schedule_draft(cx: &mut App) {
    let gn = with(cx, |d| { d.st.save_gen += 1; d.st.save_gen });
    parts::after(cx, 250, move |cx| { if with(cx, |d| d.st.save_gen == gn && d.st.open) { save_draft(&fid(cx), &values(cx)); } });
}

fn field_error(id: &str, msg: &str, cx: &mut App) {
    parts::toast_error(cx, msg);
    with(cx, |d| { if id == "title" { d.st.title_bad = true; d.asks += 1; d.st.focus = d.asks; } else { d.st.bad = id.to_string(); } });
    refresh_rows(cx);
    let gn = with(cx, |d| d.st.gn);
    parts::after(cx, 2500, move |cx| { if with(cx, |d| d.st.gn == gn) { with(cx, |d| { d.st.title_bad = false; d.st.bad.clear(); }); refresh_rows(cx); } });
}

/// start(): check, ask the secrets' PINs, upload, start.
fn start(anyway: bool, cx: &mut App) {
    let (title, template, sections) = with(cx, |d| (d.st.title.clone(), d.st.template.clone(), d.st.sections.clone()));
    if title.trim().is_empty() { field_error("title", "Give the change request a title.", cx); return; }
    for sec in &template {
        if b(sec, "required") && sections.get(&s(sec, "id")).map(|v| v.trim().is_empty()).unwrap_or(true) { field_error(&s(sec, "id"), &format!("Fill in \"{}\".", s(sec, "label")), cx); return; }
    }
    let held = with(cx, |d| if anyway { d.st.held.clone() } else { None });
    if let Some(pins) = held { start2(anyway, Some(pins), cx); return; }
    let f = cur_factory(cx).unwrap_or(Value::Null);
    let ids: Vec<String> = arr(&f, "secrets").iter().filter_map(|x| x.as_str().map(String::from)).collect();
    if ids.is_empty() { start2(anyway, None, cx); return; }
    parts::caps(cx, move |caps, cx| {
        if !caps.iter().any(|c| c == "factory-secrets") { start2(anyway, None, cx); return; }
        parts::get(cx, "/api/secrets".into(), move |d2, cx| {
            let known = arr(&d2, "secrets").to_vec();
            let list: Vec<Value> = ids.iter().filter_map(|id| known.iter().find(|x| s(x, "id") == *id)).map(|x| json!({ "id": s(x, "id"), "name": s(x, "name"), "lock": if s(x, "lock") == "passphrase" { "passphrase" } else { "pin" } })).collect();
            if list.is_empty() { start2(anyway, None, cx); return; }
            with(cx, |d| d.st.to_unlock = list.clone());
            ask_pins(cx, list, move |got, cx| {
                let Some(pins) = got else { return };
                with(cx, |d| d.st.held = Some(pins.clone()));
                start2(anyway, Some(pins), cx);
            });
        });
    });
}

fn start2(anyway: bool, pins: Option<Value>, cx: &mut App) {
    let (project, fid2, files, mm, title, sections) = with(cx, |d| (d.st.projects.get(d.st.project_i).map(|p| p.0.clone()).unwrap_or_default(), d.st.factories.get(d.st.factory_i).map(|f| s(f, "id")).unwrap_or_default(), d.st.files.clone(), MERGE[d.st.merge_i.min(2)].to_string(), d.st.title.clone(), d.st.sections.clone()));
    with(cx, |d| { d.st.go_enabled = false; d.st.go_label = if files.is_empty() { "Starting…".into() } else { format!("Uploading 1/{}…", files.len()) }; });
    let gn = with(cx, |d| d.st.gn);
    let pins2 = pins.clone();
    let project2 = project.clone();
    crundi_shell::call(cx, move |api| {
        use base64::Engine;
        let mut atts = vec![];
        for p in files.iter() {
            let name = p.file_name().map(|x| x.to_string_lossy().to_string()).unwrap_or_default();
            let up = std::fs::read(p).map_err(|e| format!("Could not read {name}: {e}")).and_then(|bytes| api.post("/api/attachments/upload", &json!({ "project": project2, "name": name, "data": base64::engine::general_purpose::STANDARD.encode(bytes) })).map_err(|e| e.to_string()));
            match up {
                Ok(r) if b(&r, "ok") => atts.push(json!({ "path": s(&r, "path"), "name": name })),
                Ok(r) => return Ok(json!({ "upload": name, "error": parts::err_text(&r, "failed") })),
                Err(e) => return Ok(json!({ "upload": name, "error": e })),
            }
        }
        let mut body = json!({ "action": "start", "project": project2, "factoryId": fid2, "cr": { "title": title, "sections": sections, "attachments": atts }, "ignoreMissingSkills": anyway });
        if !mm.is_empty() { body["mergeMode"] = json!(mm); }
        if let Some(p) = pins2 { body["secretPins"] = p; }
        match api.post("/api/factory-runs", &body) { Ok(r) => Ok(r), Err(e) => Ok(json!({ "ok": false, "error": e.to_string() })) }
    }, move |r, cx| {
        let r = r.unwrap_or_else(|e| json!({ "ok": false, "error": e }));
        super::publish(cx);
        if with(cx, |d| d.st.gn != gn) { return; }
        with(cx, |d| { d.st.go_label = "Start".into(); d.st.go_enabled = true; });
        if !s(&r, "upload").is_empty() { parts::toast_error(cx, &format!("Could not upload {}: {}", s(&r, "upload"), s(&r, "error"))); return; }
        if b(&r, "ok") || s(&r, "field") == "secrets" { with(cx, |d| d.st.held = None); }
        if b(&r, "ok") {
            let (fid3, then) = with(cx, |d| (d.st.factories.get(d.st.factory_i).map(|f| s(f, "id")).unwrap_or_default(), d.st.then));
            drop_draft(&fid3);
            close_start(cx);
            parts::toast_ok(cx, "Factory started.");
            let run_id = s(&r["run"], "id");
            match then { Then::Viewer => super::open_sub("viewer", &run_id, cx), Then::Panel => super::panel_load(cx), Then::None => {} }
            // Secrets unlocked with an old lock: offer to set a passphrase now,
            // with what was just typed (the run keeps working: the server moves
            // its kept lock to the new one).
            if let (Some(p), Some(ids)) = (pins.as_ref(), r.get("upgradable").and_then(|x| x.as_array())) {
                let known = with(cx, |d| d.st.to_unlock.clone());
                let q: Vec<(String, String, String, String)> = ids.iter().filter_map(|x| x.as_str()).filter_map(|id| {
                    let pin = s(p, id);
                    if pin.is_empty() { return None; }
                    let x = known.iter().find(|k| s(k, "id") == id);
                    Some((id.to_string(), x.map(|k| s(k, "name")).unwrap_or_default(), x.map(|k| s(k, "lock")).unwrap_or_default(), pin))
                }).collect();
                if !q.is_empty() { upgrade(q, cx); }
            }
            return;
        }
        if s(&r, "field") == "secrets" { with(cx, |d| d.st.info = vec![("err".into(), format!("{} Press Start to type it again.", parts::err_text(&r, "A secret could not be unlocked.")), String::new())]); return; }
        let field = s(&r, "field");
        if !field.is_empty() && field != "attachments" { field_error(&field, &s(&r, "error"), cx); return; }
        if let Some(ms) = r.get("missingSkills").and_then(|x| x.as_array()) {
            let names: Vec<String> = ms.iter().filter_map(|x| x.as_str().map(String::from)).collect();
            with(cx, |d| d.st.info = vec![("warn".into(), model::missing_skills_text(&names), String::new()), ("anyway".into(), String::new(), String::new())]);
            return;
        }
        with(cx, |d| {
            d.st.info = vec![("err".into(), parts::err_text(&r, "It could not start."), String::new())];
            for e in arr(&r, "errors").iter().take(5) { d.st.info.push(("note".into(), format!("· {}", s(e, "message")), String::new())); }
        });
    });
}

fn close_start(cx: &mut App) { with(cx, |d| { d.st.open = false; d.st.gn += 1; }); }

fn attach(cx: &mut App) {
    crundi_shell::run(cx, || crundi_core::driver::take_pick().map(|p| vec![p]).or_else(|| rfd::FileDialog::new().pick_files()).unwrap_or_default(), add_files);
}

/// Files for the change request (Attach, a drop, a paste): the web's addFiles.
fn add_files(paths: Vec<PathBuf>, cx: &mut App) {
    for p in paths {
        if with(cx, |d| d.st.files.len() >= MAX_ATTACH) { parts::toast_error(cx, &format!("Up to {MAX_ATTACH} attachments.")); break; }
        let size = std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
        if size > MAX_BYTES { parts::toast_error(cx, &format!("{} is over 25 MB.", p.file_name().map(|x| x.to_string_lossy().to_string()).unwrap_or_default())); continue; }
        with(cx, |d| d.st.files.push(p));
    }
    super::publish(cx);
}

/// A paste in the change request: copied files, or a picture (saved as
/// pasted-<time>-<n>.png, as the web names it), become attachments; text is
/// the box's own paste.
fn paste_files(item: &ClipboardItem, cx: &mut App) -> bool {
    let mut paths: Vec<PathBuf> = vec![];
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    for (i, e) in item.entries().iter().enumerate() {
        match e {
            ClipboardEntry::ExternalPaths(p) => paths.extend(p.paths().iter().cloned()),
            ClipboardEntry::Image(img) => {
                let dir = std::env::temp_dir().join("crundi-factory-paste");
                let ext = match img.format { ImageFormat::Png => "png".to_string(), f => format!("{f:?}").to_lowercase() };
                let f = dir.join(format!("pasted-{stamp}-{i}.{ext}"));
                if std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(&f, &img.bytes)).is_ok() { paths.push(f); }
            }
            _ => {}
        }
    }
    if paths.is_empty() { return false; }
    add_files(paths, cx);
    true
}

// ─── The buttons and fields ───

pub(super) fn on_act(a: &str, x: &str, _: &str, cx: &mut App) -> bool {
    match a {
        // Start one (the head) or a card's Start: the run's graph after.
        "start-one" => form("", x, cx),
        "st-close" => close_start(cx),
        "st-go" => start(x == "anyway", cx),
        "st-attach" => attach(cx),
        "st-unattach" => { let i: usize = x.parse().unwrap_or(usize::MAX); with(cx, |d| if i < d.st.files.len() { d.st.files.remove(i); }); }
        "st-clear" => {
            let typed = with(cx, |d| !d.st.title.is_empty() || d.st.sections.values().any(|v| !v.is_empty()));
            let go = |cx: &mut App| {
                with(cx, |d| { d.st.title.clear(); for v in d.st.sections.values_mut() { v.clear(); } d.st.files.clear(); });
                drop_draft(&fid(cx));
                render_sections(cx, Some(json!({ "title": "", "sections": {} })));
                with(cx, |d| d.st.title.clear());
            };
            if typed { parts::confirm(cx, "Clear form", "Clear the change request?", "Clear", false, move |ok, cx| if ok { go(cx) }); } else { go(cx); }
        }
        "st-open-active" => { close_start(cx); super::open_run_in_tab(x, cx); }
        _ if a.starts_with("pin-") => secrets::act(a, cx),
        _ => return a.starts_with("st-"),
    }
    true
}

pub(super) fn on_edit(form: &str, k: &str, v: &str, cx: &mut App) -> bool {
    match form {
        "start" => match k {
            "project" => { let i: usize = v.parse().unwrap_or(0); with(cx, |d| d.st.project_i = i); precheck(cx); }
            "factory" => {
                let i: usize = v.parse().unwrap_or(0);
                // A draft factory cannot be picked (a disabled option).
                if !with(cx, |d| d.st.factories.get(i).map(|f| b(f, "runnable")).unwrap_or(false)) { return true; }
                let last = fid(cx);
                if !last.is_empty() { save_draft(&last, &values(cx)); }
                with(cx, |d| d.st.factory_i = i);
                let mine = read_draft(&fid(cx));
                let keep = if mine.is_some() { None } else { Some(values(cx)) };
                render_sections(cx, keep);
                let ok = with(cx, |d| d.st.pre.as_ref().map(|p| b(p, "ok") && !p.get("active").map(|a| a.is_object()).unwrap_or(false)).unwrap_or(false));
                with(cx, |d| d.st.go_enabled = ok);
            }
            "merge" => with(cx, |d| d.st.merge_i = v.parse().unwrap_or(0)),
            "title" => { with(cx, |d| d.st.title = v.chars().take(120).collect()); schedule_draft(cx); }
            x if x.starts_with("sec:") => { with(cx, |d| { d.st.sections.insert(x[4..].to_string(), v.to_string()); }); refresh_rows(cx); schedule_draft(cx); }
            _ => {}
        },
        "pin" => secrets::edit(k, v, cx),
        _ => return false,
    }
    true
}

/// The driver's "factories-<name>" actions of the form.
pub(super) fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    match name {
        // A picture on the clipboard (a 1x1 PNG), for a paste into the change
        // request; the field named (start|title, say) gets the keys.
        "clip-image" => {
            if let Some(k) = args.first().filter(|k| !k.is_empty()) { parts::focus_key(k, window, cx); }
            const PNG: &[u8] = &[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0xf8, 0xcf, 0xc0, 0xf0, 0x1f, 0, 0x05, 0, 0x01, 0xff, 0x89, 0x99, 0x3d, 0x1d, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
            cx.write_to_clipboard(ClipboardItem::new_image(&Image::from_bytes(ImageFormat::Png, PNG.to_vec())));
            Some(json!({ "ok": true }))
        }
        _ => None,
    }
}

/// The dialogs, for the driver (the trigger's among them).
pub(super) fn state(out: &mut Value, cx: &mut App) { out["dialogs"] = props(cx); }

pub fn props(cx: &mut App) -> Value {
    with(cx, |d| {
        let up_hint = { let w2 = secrets::up_why(&d.up.a, &d.up.b); if w2.is_empty() { format!("{}.", secrets::RULE) } else { w2 } };
        let st = &d.st;
        let tr = &d.tr;
        let c = &tr.cur;
        json!({
            "start": { "open": st.open, "loading": st.loading, "empty": st.empty, "project": st.project_i, "factory": st.factory_i, "merge": st.merge_i, "title": st.title, "titleBad": st.title_bad,
                "go": st.go_label, "goEnabled": st.go_enabled, "projects": st.projects.iter().map(|p| p.1.clone()).collect::<Vec<_>>(), "factories": st.factory_labels,
                "sections": st.rows.iter().map(|x| json!({ "id": x.id, "label": x.label, "required": x.required, "value": x.value, "bad": x.bad })).collect::<Vec<_>>(),
                "files": st.files.iter().map(|p| p.file_name().map(|x| x.to_string_lossy().to_string()).unwrap_or_default()).collect::<Vec<_>>(),
                "info": st.info.iter().map(|(k, t, id)| json!({ "kind": k, "text": t, "id": id })).collect::<Vec<_>>() },
            "pin": { "open": d.pin.open, "name": d.pin.name, "step": d.pin.step, "err": d.pin.err, "pass": d.pin.pass },
            "upgrade": { "open": d.up.open, "name": d.up.queue.first().map(|x| x.1.clone()).unwrap_or_default(), "err": d.up.err, "hint": up_hint, "ready": secrets::passphrase_ok(&d.up.a) && d.up.a == d.up.b },
            "trigger": { "open": tr.open, "loading": tr.loading, "empty": tr.empty, "title": tr.title, "editing": tr.saved.is_some(), "name": s(c, "name"),
                "kind": triggers::KINDS.iter().position(|k| *k == s(c, "kind")).unwrap_or(0), "crTitle": s(&c["cr"], "title"), "crHead": model::trigger_cr_head(&s(c, "kind")),
                "busy": triggers::BUSY.iter().position(|m| *m == s(c, "ifBusy")).unwrap_or(1), "enabled": c.get("enabled").map(|x| x != &json!(false)).unwrap_or(true),
                "hook": tr.hook.is_some(), "hookUrl": tr.hook.as_ref().map(|h| h.url.clone()).unwrap_or_default(),
                "sections": tr.rows.iter().map(|x| json!({ "id": x.id, "value": tr.sections.get(&x.id).cloned().unwrap_or_default() })).collect::<Vec<_>>(),
                "preview": tr.preview.iter().map(|x| x.text.clone()).collect::<Vec<_>>(), "history": tr.history.len() },
        })
    })
}

// ─── Drawing ───

pub(super) fn modal(id: &'static str, width: Pixels, close: &'static str, title: &str, body: Vec<AnyElement>, p: &mut P, window: &mut Window, cx: &mut Context<P>) -> AnyElement {
    let (focus, scroll) = p.dialog(id, cx);
    let m = w::Modal {
        id, width, focus, scroll,
        on_close: Rc::new(move |_, cx| fact(close, "", "", cx)),
        on_key: Rc::new(move |e: &KeyDownEvent, _, cx| if e.keystroke.key == "escape" { fact(close, "", "", cx) }),
    };
    // A dialog with no title (the PIN box, the lock's update) draws its own head.
    let mut kids = if title.is_empty() { vec![] } else { vec![w::modal_head(match close { "st-close" => "st-x", "tr-close" => "tr-x", "chat-close" => "chat-x", _ => "pin-x" }, title.to_string(), false, move |_, _, cx| fact(close, "", "", cx)).into_any_element()] };
    kids.push(div().flex().flex_col().gap(T::SP_12).px(T::SP_10).pb(T::SP_10).children(body).into_any_element());
    w::overlay_modal(m, window, kids).into_any_element()
}

pub(super) fn set(form: &'static str, k: &str, v: &str, cx: &mut App) { edit_field(form, k, v, cx); }
pub(super) fn sel(id: impl Into<ElementId>, form: &'static str, k: &'static str, items: Vec<String>, on: usize) -> impl IntoElement {
    w::dropdown_of(id, items.into_iter().map(SharedString::from).collect(), on, false, true, move |i, _, cx| set(form, k, &i.to_string(), cx))
}
pub(super) fn pair(stack: bool, a: impl IntoElement, b: impl IntoElement) -> Div {
    if stack { div().flex().flex_col().gap(T::SP_10).child(a).child(b) } else { div().flex().gap(T::SP_10).child(div().flex_1().min_w_0().child(a)).child(div().flex_1().min_w_0().child(b)) }
}

/// Start a factory, as it stands.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct StartForm {
    loading: bool, empty: bool, projects: Vec<String>, factories: Vec<String>, off: Vec<bool>, project_i: usize, factory_i: usize, merge_i: usize,
    title: String, title_bad: bool, rows: Vec<Sec>, files: Vec<PathBuf>, info: Vec<(String, String, String)>, go_label: String, go_enabled: bool, focus: u64,
}
/// The dialogs that are open, each as it stands.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Open { trigger: Option<triggers::TriggerForm>, start: Option<StartForm>, pin: Option<secrets::PinForm>, lock: Option<secrets::LockForm> }
impl Open { pub fn any(&self) -> bool { self.trigger.is_some() || self.start.is_some() || self.pin.is_some() || self.lock.is_some() } }
/// Put in what the dialogs look like now. (Is one open?)
pub(super) fn publish_dialogs(cx: &mut App) -> bool {
    let h = store::handles(cx);
    let d = h.dialogs.read(cx);
    let (st, tr) = (&d.st, &d.tr);
    let open = Open {
        trigger: tr.open.then(|| triggers::TriggerForm { loading: tr.loading, empty: tr.empty, title: tr.title.clone(), cur: tr.cur.clone(), factories: tr.factories.clone(), rows: tr.rows.clone(), preview: tr.preview.clone(),
            history: tr.history.clone(), sample_open: tr.sample_open, history_open: tr.history_open, hook: tr.hook.clone(), editing: tr.saved.is_some() }),
        start: st.open.then(|| StartForm { loading: st.loading, empty: st.empty, projects: st.projects.iter().map(|p| p.1.clone()).collect(), factories: st.factory_labels.clone(), off: st.factory_off.clone(),
            project_i: st.project_i, factory_i: st.factory_i, merge_i: st.merge_i, title: st.title.clone(), title_bad: st.title_bad, rows: st.rows.clone(), files: st.files.clone(), info: st.info.clone(),
            go_label: st.go_label.clone(), go_enabled: st.go_enabled, focus: st.focus }),
        pin: d.pin.open.then(|| secrets::PinForm { name: d.pin.name.clone(), step: d.pin.step.clone(), sub: d.pin.sub.clone(), pass: d.pin.pass, value: d.pin.value.clone(), err: d.pin.err.clone(), busy: d.pin.busy }),
        lock: d.up.open.then(|| { let x = d.up.queue.first().cloned().unwrap_or_default(); secrets::LockForm { name: x.1, lock: x.2, a: d.up.a.clone(), b: d.up.b.clone(), err: d.up.err.clone(), busy: d.up.busy } }),
    };
    let on = open.any();
    Part::set(&h.shown.dialogs, open, cx);
    on
}
/// The dialogs that are open, drawn over the window: placed by the area's `Screen`.
pub(super) fn dialogs(cx: &mut App) -> AnyView {
    let h = store::handles(cx);
    Leaf::new("factory-dialogs", &h.shown.dialogs, &h.fields, dialogs_view, cx).into()
}

/// Every dialog of the screen that is open, drawn over the window.
pub fn dialogs_view(o: &Open, p: &mut P, window: &mut Window, cx: &mut Context<P>) -> AnyElement {
    let mut out = vec![];
    if let Some(x) = &o.trigger { out.push(triggers::trigger_dialog(x, p, window, cx)); }
    if let Some(x) = &o.start { out.push(start_dialog(x, p, window, cx)); }
    if let Some(x) = &o.pin { out.push(secrets::pin_dialog(x, p, window, cx)); }
    if let Some(x) = &o.lock { out.push(secrets::upgrade_dialog(x, p, window, cx)); }
    div().size_full().children(out).into_any_element()
}
fn start_dialog(x: &StartForm, p: &mut P, window: &mut Window, cx: &mut Context<P>) -> AnyElement {
    let focus = p.asked("fx-start", x.focus);
    let (loading, empty, projects, factories, pi, fi, mi, title_bad) = (x.loading, x.empty, x.projects.clone(), x.factories.clone(), x.project_i, x.factory_i, x.merge_i, x.title_bad);
    let (off, title, rows, files, info, go_label, go_enabled) = (&x.off, &x.title, &x.rows, &x.files, &x.info, &x.go_label, x.go_enabled);
    let stack = window.viewport_size().width < T::FACTORIES_PAIR_STACK;
    let mut body: Vec<AnyElement> = vec![];
    if loading { body.push(note("note", "Loading…").into_any_element()); }
    else if empty {
        body.push(note("note", "There are no factories yet. Create one in the Factories tab first.").into_any_element());
        body.push(div().flex().justify_end().child(btn("st-close-e", "Close", None, "ghost", true, false).on_click(|_, _, cx| fact("st-close", "", "", cx))).into_any_element());
    } else {
        body.push(pair(stack, field("Project", "", "", sel("st-project", "start", "project", projects, pi)), field("Factory", "", "", w::dropdown_off("st-factory", factories.into_iter().map(SharedString::from).collect(), off, fi, false, true, |i, _, cx| set("start", "factory", &i.to_string(), cx)))).into_any_element());
        // .fx-cr: the change request.
        // A paste in any of its fields: files and pictures attach.
        parts::on_paste(p, "start|", |item, _, cx| paste_files(item, cx));
        let title_box = parts::line(p, "start|title", title, "One line: what should change", false, false, parts::Commit::Change, window, cx, |v, cx| set("start", "title", &v, cx));
        if focus { parts::focus(p, "start|title", window, cx); }
        let mut cr = div().flex().flex_col().gap(T::SP_10).p(T::SP_12).rounded(T::R_CARD).border_1().border_color(T::border()).bg(T::bg())
            .child(div().flex().flex_col().gap(T::SP_2)
                .child(div().text_size(T::TEXT_13).font_weight(T::W_BOLD).child("Change request"))
                .child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child("The Manager gets all of it; every step gets the title, goal and the checks for done, and can open the rest.")))
            .child(field("Title", "required", "", div().rounded(T::R_CONTROL).when(title_bad, |d| d.border_2().border_color(T::red())).child(title_box)));
        for sec in rows {
            let k = format!("sec:{}", sec.id);
            let ta = parts::area(p, &format!("start|{k}"), &sec.value, &sec.hint, sec.rows as usize, false, window, cx, move |v, cx| set("start", &k, &v, cx));
            cr = cr.child(field(&sec.label, if sec.required { "required" } else { "" }, "", div().rounded(T::R_CONTROL).when(sec.bad, |d| d.border_2().border_color(T::red())).child(ta)));
        }
        let mut att = div().flex().flex_wrap().items_center().gap(T::SP_6).child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child("Attachments"));
        for (i, f) in files.iter().enumerate() {
            let nm = f.file_name().map(|x| x.to_string_lossy().to_string()).unwrap_or_default();
            let chip = FileChip { image: [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg"].iter().any(|e| nm.to_lowercase().ends_with(e)), name: nm };
            let is = i.to_string();
            // .fx-chip: the file's icon, its name, its ×.
            att = att.child(w::chip(if chip.image { IconName::Image } else { IconName::File }, chip.name.clone(), false)
                .child(w::icon_button(("st-unattach", i), IconName::X, "Remove").on_click(move |_, _, cx| fact("st-unattach", &is, "", cx))));
        }
        att = att.child(btn("st-attach", "Attach", Some(IconName::Paperclip), "", true, false).on_click(|_, _, cx| fact("st-attach", "", "", cx)));
        cr = cr.child(div().flex().flex_col().gap(T::SP_6).child(att).child(div().text_size(T::TEXT_11).text_color(T::text_secondary()).child("Screenshots, mockups, specs, logs. Drop or paste them here too.")))
            // Files dropped on the change request attach (.fx-cr.drop: the
            // accent border while they are over it).
            .drag_over::<ExternalPaths>(|st, _, _, _| st.border_color(T::accent()).bg(T::bg_hover()))
            .on_drop(|p: &ExternalPaths, _, cx| { add_files(p.paths().to_vec(), cx); cx.stop_propagation(); });
        body.push(cr.into_any_element());
        body.push(field("When the work is done", "", "", sel("st-merge", "start", "merge", vec!["As the factory says".into(), "Show me first, I decide".into(), "Merge automatically (with Undo)".into()], mi)).into_any_element());
        for (i, (k, t, id)) in info.iter().enumerate() {
            let el = match k.as_str() {
                "open" => { let id = id.clone(); div().child(btn(("st-open", i), "Open it", Some(IconName::Route), "", true, false).on_click(move |_, _, cx| fact("st-open-active", &id, "", cx))).into_any_element() }
                "anyway" => div().child(btn(("st-anyway", i), "Start anyway", Some(IconName::Play), "", true, false).on_click(|_, _, cx| fact("st-go", "anyway", "", cx))).into_any_element(),
                _ => note(k, t.clone()).into_any_element(),
            };
            body.push(el);
        }
        body.push(div().flex().items_center().gap(T::SP_8)
            .child(btn("st-clear", "Clear form", None, "ghost", true, false).on_click(|_, _, cx| fact("st-clear", "", "", cx)))
            .child(div().flex_1())
            .child(btn("st-cancel", "Cancel", None, "ghost", true, false).on_click(|_, _, cx| fact("st-close", "", "", cx)))
            .child(btn("st-go", go_label, Some(IconName::Play), "primary", go_enabled, false).on_click(|_, _, cx| fact("st-go", "", "", cx))).into_any_element());
    }
    modal("fx-start", T::FACTORIES_MODAL_WIDE, "st-close", "Start a factory", body, p, window, cx)
}
#[cfg(test)]
mod tests {
    use super::*;
    use super::secrets::{LockForm, PinForm};
    use super::triggers::{Hook, TriggerForm};
    use core::prelude::v1::test;

    #[test]
    fn what_is_written_out_of_a_form_has_no_secret() {
        let k = "k3y-never-shown";
        let hook = Hook { url: format!("https://x/{k}"), signed: true, secret: k.into(), curl: k.into(), hint: "Sign it".into(), ..Default::default() };
        let open = Open {
            trigger: Some(TriggerForm { title: "Trigger".into(), cur: json!({ "secret": k, "key": k }), hook: Some(hook), ..Default::default() }),
            start: Some(StartForm::default()),
            pin: Some(PinForm { name: "DEPLOY".into(), value: k.into(), ..Default::default() }),
            lock: Some(LockForm { name: "DEPLOY".into(), a: k.into(), b: k.into(), ..Default::default() }),
        };
        let t = format!("{open:?}");
        assert!(!t.contains(k) && t.contains("DEPLOY") && t.contains("Sign it"), "{t}");
    }
}