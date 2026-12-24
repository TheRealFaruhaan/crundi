//! 2.7: attach (the web's .cc-attach, the paste and drop handlers, .cc-up):
//! the paperclip and the system's file picker, files dropped from the
//! system on the chat (their own paths when the server is on this machine,
//! else uploaded), a pasted picture (image.png) or copied file, the upload
//! bar (the name, the share sent, "N%" then "saving"), and the server's path
//! put into the message at the caret (POST /api/attachments/upload). The
//! rules are crundi_core::attach's.

use super::Composer;
use crundi_core::attach as rules;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// A chat's uploads (9.4): a row per file by its own id; a failed file's
/// bytes kept for the alert line's Retry while that line shows.
pub type State = crundi_core::uploads::Uploads<Vec<u8>>;

/// The attach button (DS › Icon button): always usable, as the web's (each
/// file has its own row).
pub fn button(_c: &mut Composer, cx: &mut Context<Composer>) -> AnyElement {
    w::icon_button("attach", IconName::Paperclip, "Attach a file").on_click(cx.listener(|this, _, _, cx| pick(this, cx))).into_any_element()
}

/// The upload rows (`cc-up`): the name, its bar (2 parts to the name's 1),
/// "N%" then "saving" in mono.
pub fn rows(c: &Composer) -> Option<AnyElement> {
    if c.attach.rows.is_empty() { return None; }
    Some(div().flex().flex_col().gap(T::S_1).min_w_0().children(c.attach.rows.iter().map(|u| {
        div().flex().items_center().gap(T::S_2).min_w_0().h(T::H_PILL).px(T::S_3)
            // (The name as wide as its words, then a third of what is left; the bar two thirds: the web's flex 1 1 auto and 2 1 0.)
            .child(div().flex_auto().min_w_0().truncate().text_size(T::TX_META).text_color(T::t2()).child(u.name.clone()))
            .child(div().flex_basis(relative(0.)).min_w(px(40.)).map(|mut d| { d.style().flex_grow = Some(2.); d }).h(px(4.)).rounded(px(2.)).bg(T::bg3()).overflow_hidden()
                .child(div().h_full().w(relative(u.frac())).rounded(px(2.)).bg(T::t2())))
            .child(div().flex_none().min_w(px(30.)).flex().justify_end().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(u.label()))
    })).into_any_element())
}

/// The attach button: the system's file picker (one file, any type), off
/// the UI thread; the picked file always uploads. The driver answers the
/// picker (its "pick-next").
pub fn pick(_c: &mut Composer, cx: &mut Context<Composer>) {
    let me = cx.entity();
    crundi_shell::run(cx, || crundi_core::driver::take_pick().or_else(|| rfd::FileDialog::new().pick_file()), move |p, cx| {
        if let Some(p) = p { upload_file(&me, &p, cx); }
    });
}

/// Upload a file from disk to the chat's project.
pub fn upload_file(c: &Entity<Composer>, path: &Path, cx: &mut App) {
    let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "file".into());
    match std::fs::read(path) {
        Ok(bytes) => upload(c, name, bytes, cx),
        Err(e) => { let line = crundi_core::upload_error::line(&name, &json!({ "message": e.to_string(), "answered": true })); c.update(cx, |c, cx| c.store.update(cx, |s, cx| s.alert(line, None, cx))); }
    }
}

/// A failed upload: its row goes, the alert line says why, Retry keeps the bytes.
fn failed(c: &WeakEntity<Composer>, id: Option<String>, name: &str, bytes: Vec<u8>, err: Value, cx: &mut App) {
    let line = crundi_core::upload_error::line(name, &err);
    let _ = c.update(cx, |c, cx| {
        let id = match id { Some(id) => { c.attach.failed(&id, bytes); id } None => c.attach.failed_early(name, bytes) };
        c.store.update(cx, |s, cx| s.alert(line, Some(crate::store::Retry::Upload(id)), cx));
        cx.notify();
    });
}

/// Retry from the alert line: the same file again (its bytes taken).
pub fn retry(c: &mut Composer, id: &str, cx: &mut Context<Composer>) {
    let Some((name, bytes)) = c.attach.take(id) else { return };
    c.store.update(cx, |s, cx| s.clear_alert(cx));
    let me = cx.entity();
    cx.defer(move |cx| upload(&me, name, bytes, cx));
}

/// Upload bytes as `name`: its row, the upload off the UI thread (its
/// progress read back every 100 ms while it runs, drawn in whole percents),
/// then the path at the caret and the alert line cleared, or the alert line.
pub fn upload(c: &Entity<Composer>, name: String, bytes: Vec<u8>, cx: &mut App) {
    let weak = c.downgrade();
    let project = { let id = c.read(cx).id.clone(); super::drafts::alias_of(cx, &id) };
    if project.is_empty() { return failed(&weak, None, &name, bytes, json!({ "code": "no-project" }), cx); }
    let Some(api) = crundi_shell::api(cx) else { return };
    let id = c.update(cx, |c, cx| { let id = c.attach.start(&name); cx.notify(); id });
    let prog = Arc::new(Mutex::new((0u64, 0u64, false)));
    let p2 = prog.clone();
    {
        let (prog, weak, id) = (prog.clone(), weak.clone(), id.clone());
        cx.spawn(async move |cx: &mut AsyncApp| loop {
            cx.background_executor().timer(Duration::from_millis(100)).await;
            let (sent, total, done) = *prog.lock().unwrap();
            if done { break; }
            let (weak, id) = (weak.clone(), id.clone());
            let _ = cx.update(move |cx| { let _ = weak.update(cx, |c, cx| if total > 0 && c.attach.progress(&id, sent as f64 / total as f64) { cx.notify(); }); });
        }).detach();
    }
    let keep = bytes.clone();
    crundi_shell::run(cx, move || {
        use base64::Engine;
        let body = serde_json::to_vec(&json!({ "project": project, "name": name.clone(), "data": base64::engine::general_purpose::STANDARD.encode(&bytes) })).unwrap_or_default();
        // Under the test driver only, CRUNDI_TEST_UPLOAD_KBPS slows the
        // upload to that rate, so a test can watch the bar with a small file;
        // CRUNDI_TEST_UPLOAD_FAIL=<name> answers that file's upload with a 500.
        if test_fail(&name) { return (name, Ok((500u16, r#"{"ok":false,"error":"Disk full."}"#.to_string()))); }
        let rate = test_upload_rate();
        let started = std::time::Instant::now();
        let progress = move |sent: u64, total: u64| {
            { let mut g = p2.lock().unwrap(); g.0 = sent; g.1 = total; }
            if let Some(bps) = rate {
                let due = std::time::Duration::from_secs_f64(sent as f64 / bps);
                if let Some(wait) = due.checked_sub(started.elapsed()) { std::thread::sleep(wait); }
            }
        };
        let r = api.post_with_progress("/api/attachments/upload", &body, &progress);
        prog.lock().unwrap().2 = true;
        (name, r)
    }, move |(name, r), cx| {
        if let Err(crundi_core::api::ApiError::SignedOut) = r {
            let s = crundi_shell::stores(cx);
            return s.session.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx));
        }
        let (status, body) = match r { Ok(x) => x, Err(_) => (0, String::new()) };
        let v: Option<Value> = serde_json::from_str(&body).ok();
        match v.as_ref().filter(|v| v.get("ok").and_then(|o| o.as_bool()) == Some(true)) {
            Some(v) => {
                let path = v.get("path").and_then(|p| p.as_str()).unwrap_or("").to_string();
                let _ = weak.update(cx, |c, cx| { c.attach.finished(&id); c.store.update(cx, |s, cx| s.clear_alert(cx)); cx.notify(); });
                if let Some(e) = weak.upgrade() { if !path.is_empty() { insert_text(&e, &path, cx); } }
                // The finished row stays a moment: vanishing at once only flickers.
                let (w2, id2) = (weak.clone(), id.clone());
                super::after(cx, crundi_core::uploads::LINGER_MS, move |cx| { let _ = w2.update(cx, |c, cx| if c.attach.gone(&id2) { cx.notify(); }); });
            }
            None => {
                let err = if status == 0 { json!({ "message": "network error" }) }
                    else { json!({ "status": status, "message": v.as_ref().and_then(|v| v.get("error")).and_then(|e| e.as_str()).unwrap_or(""), "answered": true }) };
                failed(&weak, Some(id), &name, keep, err, cx);
            }
        }
    });
}

/// The test driver's failing upload (CRUNDI_TEST_UPLOAD_FAIL=<file name>).
fn test_fail(name: &str) -> bool {
    std::env::var("CRUNDI_TEST_PORT").is_ok() && std::env::var("CRUNDI_TEST_UPLOAD_FAIL").is_ok_and(|n| n == name)
}

/// Text (a path) into the box at its caret, replacing a selection, spaced
/// as the web's; the box takes the focus with the caret after it.
pub fn insert_text(c: &Entity<Composer>, path: &str, cx: &mut App) {
    let input = c.read(cx).input.clone();
    let path = path.to_string();
    super::in_window(cx, move |window, cx| input.update(cx, |st, cx| {
        let text = st.value().to_string();
        let r = st.selected_range();
        let (new, caret) = rules::insert_path(&text, r.start, r.end, &path);
        st.set_value(new, window, cx);
        st.set_selected_range(caret..caret, cx);
        st.focus(window, cx);
    }));
    // (set_value does not say it changed: the draft follows here.)
    let c = c.clone();
    cx.defer(move |cx| c.update(cx, |c, cx| c.text_edited(cx)));
}

/// Text into the box at the caret, replacing a selection, as typed (Shift+Insert).
fn put_text(c: &mut Composer, text: &str, window: &mut Window, cx: &mut Context<Composer>) {
    c.input.update(cx, |st, cx| {
        let cur = st.value().to_string();
        let r = st.selected_range();
        let fix = |i: usize| { let mut i = i.min(cur.len()); while !cur.is_char_boundary(i) { i -= 1; } i };
        let (a, b) = (fix(r.start.min(r.end)), fix(r.start.max(r.end)));
        st.set_value(format!("{}{}{}", &cur[..a], text, &cur[b..]), window, cx);
        st.set_selected_range(a + text.len()..a + text.len(), cx);
    });
    c.text_edited(cx);
}

/// Files dropped on a chat: on this machine, their own paths go in (one
/// insertion, a toast); otherwise each uploads. `upload_anyway`: as on a
/// remote server (the driver's).
pub fn drop_files(c: &Entity<Composer>, paths: Vec<PathBuf>, upload_anyway: bool, cx: &mut App) {
    if paths.is_empty() { return; }
    let local = crundi_shell::api(cx).is_some_and(|a| rules::is_local(a.base()));
    if local && !upload_anyway {
        let joined = paths.iter().map(|p| p.to_string_lossy().to_string()).collect::<Vec<_>>().join(" ");
        insert_text(c, &joined, cx);
        super::toast(cx, &rules::added_toast(paths.len()), false);
    } else {
        for p in paths { upload_file(c, &p, cx); }
    }
}

/// The box's paste: a picture uploads as image.png, a copied file uploads;
/// anything else is the ordinary paste.
pub fn paste_handler(cx: &mut Context<Composer>) -> impl Fn(&ClipboardItem, &mut Window, &mut App) -> bool + 'static {
    let me = cx.entity().downgrade();
    move |item, _, cx| {
        let Some(c) = me.upgrade() else { return false };
        for e in item.entries() {
            match e {
                ClipboardEntry::ExternalPaths(p) => { if let Some(f) = p.paths().first().cloned() { upload_file(&c, &f, cx); return true; } }
                ClipboardEntry::Image(img) => {
                    let name = match img.format { ImageFormat::Png => "image.png".to_string(), f => format!("image.{}", format!("{f:?}").to_lowercase()) };
                    upload(&c, name, img.bytes.clone(), cx);
                    return true;
                }
                _ => {}
            }
        }
        false
    }
}

/// Shift+Insert in the box: the clipboard's text at the caret (the box
/// pastes on Ctrl+V only). True when it took the key.
pub fn shift_insert(c: &mut Composer, ev: &KeyDownEvent, window: &mut Window, cx: &mut Context<Composer>) -> bool {
    let k = &ev.keystroke;
    if k.key != "insert" || !k.modifiers.shift || k.modifiers.control { return false; }
    if let Some(t) = cx.read_from_clipboard().and_then(|i| i.text()) { put_text(c, &t, window, cx); }
    true
}

// ─── The test driver ───

pub fn test_ui(c: &mut Composer, name: &str, args: &[String], window: &mut Window, cx: &mut Context<Composer>) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let me = cx.entity();
    let all = || args.iter().filter(|x| !x.is_empty()).cloned().collect::<Vec<_>>();
    match name {
        "attach-button" => pick(c, cx),
        // A file as if pasted (a copied file).
        "paste-file" => { let p = a(0); cx.defer(move |cx| upload_file(&me, Path::new(&p), cx)); }
        "paste-image" => match std::fs::read(a(0)) {
            Ok(b) => cx.defer(move |cx| upload(&me, "image.png".into(), b, cx)),
            Err(e) => return Some(json!({ "ok": false, "error": e.to_string() })),
        },
        // Dropped on this chat ("upload" first: as on a remote server).
        "drop-files" => {
            let v = all();
            let force = v.first().is_some_and(|x| x == "upload");
            let paths: Vec<PathBuf> = v.into_iter().filter(|x| x != "upload").map(PathBuf::from).collect();
            cx.defer(move |cx| drop_files(&me, paths, force, cx));
        }
        // The caret (and selection) in the box, byte offsets.
        "composer-caret" => {
            let at: usize = a(0).parse().unwrap_or(0);
            let to: usize = a(1).parse().unwrap_or(at);
            c.input.update(cx, |st, cx| { let n = st.value().len(); st.focus(window, cx); st.set_selected_range(at.min(to).min(n)..at.max(to).min(n), cx); });
        }
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

pub fn state(c: &Composer, _cx: &App) -> Value {
    let u = &c.attach;
    json!({ "uploads": u.rows.iter().map(|r| json!({ "id": r.id, "name": r.name, "label": r.label(), "done": r.done })).collect::<Vec<_>>(), "upHeld": u.holding() })
}

/// The test's upload rate in bytes a second (CRUNDI_TEST_UPLOAD_KBPS), only
/// with the test driver on (CRUNDI_TEST_PORT); None otherwise.
fn test_upload_rate() -> Option<f64> {
    std::env::var("CRUNDI_TEST_PORT").ok()?;
    let kbps: f64 = std::env::var("CRUNDI_TEST_UPLOAD_KBPS").ok()?.parse().ok()?;
    (kbps > 0.0).then_some(kbps * 1024.0)
}
