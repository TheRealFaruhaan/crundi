//! One Download for the whole client, and Open (the web's `crundiDownload`
//! and its tray, `CrundiNotices.download`; around.css `.ar-dls`).
//!
//! [`save`] asks where in the system's own dialog, then the file streams to
//! a `.part` beside its place (crundi_core::download) with a row in the
//! tray: its name, "1.2 MB of 3.4 MB" and a line while it goes, Cancel;
//! then "Saved, 3.4 MB" with Show in folder, "Cancelled", or the failure in
//! words. [`open`] fetches the file with the sign-in into the client's
//! private folder and gives it to the system's program; a program, a
//! script or a desktop entry is never opened, only saved where the person
//! says. No session token is ever put in an address.
//!
//! The tray is one entity over the dialogs (not over the PC lock or Cru);
//! with no row it draws nothing, and while a row goes it is drawn again
//! only when its words change.

use crundi_core::download::{self as dl, Failed, Way};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{path::PathBuf, time::Duration};

/// How often a row that goes is looked at (the web's 120 ms).
const EVERY: Duration = Duration::from_millis(120);
/// How long an ended row stays: saved, failed, cancelled (the web's).
const SAVED_FOR: Duration = Duration::from_millis(4500);
const FAILED_FOR: Duration = Duration::from_millis(7000);
const CANCELLED_FOR: Duration = Duration::from_millis(1200);

/// `.ar-dls`: 108 from the top, `s-4` from the right, 320 wide (under 640:
/// `s-2` from each side). `.ar-dl`: its bottom padding 10, the icon 14, 3
/// down; the line 6 under the words.
const TRAY_TOP: Pixels = px(108.);
const TRAY_W: Pixels = px(320.);
const NARROW: Pixels = px(640.);
const ROW_PAD_B: Pixels = px(10.);
const IC: Pixels = px(14.);
const IC_TOP: Pixels = px(3.);
const LINE_TOP: Pixels = px(6.);
const LH: f32 = 1.5;

#[derive(Clone, Debug, PartialEq)]
enum St { Going, Saved, Failed, Cancelled }

struct Row {
    n: u64,
    name: SharedString,
    way: Way,
    st: St,
    /// Where it is saved (Show in folder).
    to: Option<PathBuf>,
    /// The words under the name, as last drawn.
    words: SharedString,
    end: Option<Task<()>>,
}

pub struct Tray { rows: Vec<Row>, n: u64, tick: Option<Task<()>>, opened: Option<PathBuf>, shown: Option<PathBuf> }

struct Handle(Entity<Tray>);
impl Global for Handle {}

fn tray(cx: &App) -> Option<Entity<Tray>> { cx.try_global::<Handle>().map(|h| h.0.clone()) }

/// Its layer over the window, and the private folder emptied now and at
/// the end. In an area's init (the shell takes its layers when it is
/// made); a second call changes nothing.
pub fn init(cx: &mut App) {
    if cx.has_global::<Handle>() { return; }
    std::thread::spawn(dl::clear_private);
    cx.on_app_quit(|_| { dl::clear_private(); async {} }).detach();
    tray_init(cx);
}

/// The tray alone (a unit test's: the private folder is the client's).
fn tray_init(cx: &mut App) {
    let t = cx.new(|_| Tray { rows: vec![], n: 0, tick: None, opened: None, shown: None });
    cx.set_global(Handle(t.clone()));
    crate::register_top_overlay(cx, t.into());
    crate::register(cx, crate::Area::new("downloads")
        .state(|_, _, cx| json!({ "downloads": props(cx) }))
        .test_ui(|_, name, a, _, cx| act(name, a, cx)));
}

/// "1.2 MB of 3.4 MB", "1.2 MB", "Starting".
fn going_words(way: &Way) -> String {
    let size = |n: u64| crundi_core::files::size(n as i64);
    match way.at() { (0, _) => "Starting".into(), (d, 0) => size(d), (d, of) => format!("{} of {}", size(d.min(of)), size(of)) }
}

/// Where to save `name`: the system's own dialog (the driver's pick in tests).
fn ask_where(name: &str) -> Option<PathBuf> {
    crundi_core::driver::take_pick().or_else(|| rfd::FileDialog::new().set_title(format!("Save {name}")).set_file_name(name).save_file())
}

/// Download: the server's file at `path` (an /api path), saved where the
/// person says. `size`: known beforehand (0: not known).
pub fn save(path: &str, name: &str, size: u64, cx: &mut App) {
    let (path, name) = (path.to_string(), dl::safe_name(name));
    let ask = name.clone();
    crate::run(cx, move || ask_where(&ask), move |to, cx| if let Some(to) = to { save_to(&path, &name, size, to, cx) });
}

/// The same, to a place chosen already (several into one folder).
pub fn save_to(path: &str, name: &str, size: u64, to: PathBuf, cx: &mut App) {
    let Some(api) = crate::api(cx) else { return };
    let path = path.to_string();
    save_with(name, size, to, Box::new(move |way, on| dl::fetch(&api, &path, on, way)), None, cx);
}

/// What the one who asked hears at the end: where it was saved, or why not.
pub type Then = Box<dyn FnOnce(Result<PathBuf, String>, &mut App)>;
/// The person left the dialog: neither saved nor broken.
pub const NOWHERE: &str = "no place was chosen for it";

/// Download, told at the end (a widget's `download()` waits for it).
pub fn save_then(path: &str, name: &str, size: u64, then: Then, cx: &mut App) {
    let Some(api) = crate::api(cx) else { return then(Err("you are not signed in".into()), cx) };
    let (path, name) = (path.to_string(), dl::safe_name(name));
    let ask = name.clone();
    crate::run(cx, move || ask_where(&ask), move |to, cx| match to {
        Some(to) => save_with(&name, size, to, Box::new(move |way, on| dl::fetch(&api, &path, on, way)), Some(then), cx),
        None => then(Err(NOWHERE.into()), cx),
    });
}

/// What the client made (a widget's export), saved where the person says
/// with the same row in the tray; told at the end.
pub fn save_made(bytes: Vec<u8>, name: &str, then: Then, cx: &mut App) {
    let name = dl::safe_name(name);
    let ask = name.clone();
    crate::run(cx, move || ask_where(&ask), move |to, cx| match to {
        Some(to) => { let n = bytes.len() as u64; save_with(&name, n, to, Box::new(move |way, on| dl::write(&bytes, on, way)), Some(then), cx) }
        None => then(Err(NOWHERE.into()), cx),
    });
}

type Work = Box<dyn FnOnce(&Way, &std::path::Path) -> Result<u64, Failed> + Send>;

/// A row in the tray while `work` writes the file to `to`, then its end.
/// With no tray (a window without the shell) it is saved all the same.
fn save_with(name: &str, size: u64, to: PathBuf, work: Work, then: Option<Then>, cx: &mut App) {
    let way = Way::of(size);
    let row = tray(cx).map(|t| { let n = t.update(cx, |t, cx| t.add(name, way.clone(), cx)); (t, n) });
    let (w2, on) = (way.clone(), to.clone());
    crate::run(cx, move || work(&w2, &on), move |r, cx| {
        if matches!(r, Err(Failed::SignedOut)) { signed_out(cx); }
        let told = match &r { Ok(_) => Ok(to.clone()), Err(Failed::Stopped) => Err("it was cancelled".to_string()), Err(Failed::SignedOut) => Err("your sign-in ended".to_string()), Err(Failed::Said(why)) => Err(why.clone()) };
        if let Some((t, n)) = row {
            t.update(cx, |t, cx| match r {
                Ok(bytes) => t.end(n, St::Saved, format!("Saved, {}", crundi_core::files::size(bytes as i64)), Some(to), cx),
                Err(Failed::Stopped) => t.end(n, St::Cancelled, "Cancelled".into(), None, cx),
                Err(Failed::SignedOut) => t.end(n, St::Failed, "Download failed: your sign-in ended".into(), None, cx),
                Err(Failed::Said(why)) => t.end(n, St::Failed, format!("Download failed: {why}"), None, cx),
            });
        }
        if let Some(f) = then { f(told, cx); }
    });
}

/// Open: fetched with the sign-in into the private folder, then the
/// system's program. A program or a script is saved where the person says
/// instead; it is never run.
pub fn open(path: &str, name: &str, size: u64, cx: &mut App) {
    let name = dl::safe_name(name);
    if dl::runnable(&name, b"") { return not_opened(path, &name, size, cx); }
    let Some(api) = crate::api(cx) else { return };
    let Some(t) = tray(cx) else { return };
    let (way, p) = (Way::of(size), path.to_string());
    let n = t.update(cx, |t, cx| t.add(&name, way.clone(), cx));
    let (w2, n2, path) = (way.clone(), name.clone(), path.to_string());
    crate::run(cx, move || -> Result<(PathBuf, bool), Failed> {
        let at = dl::private_place(&n2).map_err(|e| Failed::Said(format!("there is no private folder to put it in: {e}")))?;
        dl::fetch(&api, &p, &at, &w2)?;
        let runs = dl::runnable(&n2, &dl::head_of(&at));
        if runs { let _ = std::fs::remove_file(&at); }
        Ok((at, runs))
    }, move |r, cx| {
        if matches!(r, Err(Failed::SignedOut)) { signed_out(cx); }
        match r {
            Ok((_, true)) => { t.update(cx, |t, cx| t.gone(n, cx)); not_opened(&path, &name, size, cx); }
            Ok((at, false)) => {
                t.update(cx, |t, cx| { t.opened = Some(at.clone()); t.gone(n, cx); });
                // (The test driver's client opens nothing on the machine it runs on.)
                if std::env::var_os("CRUNDI_TEST_PORT").is_none() { cx.open_with_system(&at); }
            }
            Err(Failed::Stopped) => t.update(cx, |t, cx| t.end(n, St::Cancelled, "Cancelled".into(), None, cx)),
            Err(Failed::SignedOut) => t.update(cx, |t, cx| t.end(n, St::Failed, "Could not open it: your sign-in ended".into(), None, cx)),
            Err(Failed::Said(why)) => t.update(cx, |t, cx| t.end(n, St::Failed, format!("Could not open it: {why}"), None, cx)),
        }
    });
}

/// A program or a script: said, then saved where the person says.
fn not_opened(path: &str, name: &str, size: u64, cx: &mut App) {
    crate::toast(cx, format!("{name} is a program or a script: it is not opened here. Save it, then open it yourself if you trust it."), w::Toast::Info);
    save(path, name, size, cx);
}

fn signed_out(cx: &mut App) { let s = crate::stores(cx); s.session.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx)); }

impl Tray {
    fn add(&mut self, name: &str, way: Way, cx: &mut Context<Self>) -> u64 {
        self.n += 1;
        let words = going_words(&way).into();
        self.rows.push(Row { n: self.n, name: name.to_string().into(), way, st: St::Going, to: None, words, end: None });
        self.watch(cx);
        cx.notify();
        self.n
    }

    /// While a row goes: its words looked at, and drawn when they changed.
    fn watch(&mut self, cx: &mut Context<Self>) {
        if self.tick.is_some() { return; }
        self.tick = Some(cx.spawn(async move |me: WeakEntity<Tray>, cx: &mut AsyncApp| loop {
            cx.background_executor().timer(EVERY).await;
            let on = me.update(cx, |t, cx| {
                let mut changed = false;
                for r in t.rows.iter_mut().filter(|r| r.st == St::Going) {
                    let now: SharedString = going_words(&r.way).into();
                    if now != r.words { r.words = now; changed = true; }
                }
                if changed { cx.notify(); }
                let on = t.rows.iter().any(|r| r.st == St::Going);
                if !on { t.tick = None; }
                on
            }).unwrap_or(false);
            if !on { return; }
        }));
    }

    fn end(&mut self, n: u64, st: St, words: String, to: Option<PathBuf>, cx: &mut Context<Self>) {
        let Some(r) = self.rows.iter_mut().find(|r| r.n == n) else { return };
        let stay = match st { St::Saved => SAVED_FOR, St::Failed => FAILED_FOR, _ => CANCELLED_FOR };
        (r.st, r.words, r.to) = (st, words.into(), to);
        r.end = Some(cx.spawn(async move |me: WeakEntity<Tray>, cx: &mut AsyncApp| {
            cx.background_executor().timer(stay).await;
            let _ = me.update(cx, |t, cx| t.gone(n, cx));
        }));
        cx.notify();
    }

    fn gone(&mut self, n: u64, cx: &mut Context<Self>) {
        let before = self.rows.len();
        self.rows.retain(|r| r.n != n);
        if self.rows.len() != before { cx.notify(); }
    }

    /// × on a row: Cancel while it goes, else Dismiss.
    fn close(&mut self, n: u64, cx: &mut Context<Self>) {
        match self.rows.iter().find(|r| r.n == n) {
            Some(r) if r.st == St::Going => r.way.stop(),
            Some(_) => self.gone(n, cx),
            None => {}
        }
    }

    fn show(&mut self, n: u64, cx: &mut Context<Self>) {
        let Some(to) = self.rows.iter().find(|r| r.n == n).and_then(|r| r.to.clone()) else { return };
        if std::env::var_os("CRUNDI_TEST_PORT").is_none() { cx.reveal_path(&to); }
        self.shown = Some(to);
    }

    fn row(&self, r: &Row, cx: &mut Context<Self>) -> Stateful<Div> {
        let n = r.n;
        let (icon, tone) = match r.st { St::Saved => (Ico::Check, T::ok()), St::Failed => (Ico::AlertCircle, T::bad()), _ => (Ico::Download, T::t2()) };
        let x = if r.st == St::Going { "Cancel" } else { "Dismiss" };
        let line = (r.st == St::Going).then(|| r.way.share()).flatten();
        let show = (r.st == St::Saved && r.to.is_some()).then(|| w::link(SharedString::from(format!("dl-show-{n}")), "Show in folder").on_click(cx.listener(move |t, _, _, cx| t.show(n, cx))));
        div().id(SharedString::from(format!("dl-{n}"))).flex().items_start().gap(T::S_2).pt(T::S_2).pr(T::S_2).pb(ROW_PAD_B).pl(T::S_3)
            .border_1().border_color(T::line_2()).rounded(T::R_CARD).bg(T::bg2()).shadow(T::shadow_float()).occlude()
            .role(Role::Status).aria_label(format!("{}: {}", r.name, r.words))
            .child(div().flex().flex_none().mt(IC_TOP).text_color(tone).child(w::ico(icon, IC)))
            .child(div().flex().flex_col().flex_1().min_w_0()
                .child(div().truncate().text_size(T::TX).line_height(relative(LH)).font_weight(T::W_500).text_color(T::t1()).child(r.name.clone()).child(w::find::mark(r.name.clone())))
                .child(div().text_size(T::TX_META).line_height(relative(LH)).text_color(T::t2()).child(r.words.clone()).child(w::find::mark(r.words.clone())))
                .when_some(show, |d, l| d.child(div().flex().child(l)))
                .when_some(line, |d, f| d.child(div().mt(LINE_TOP).child(w::meter_line(f, None, "")))))
            .child(w::row_icon_button(SharedString::from(format!("dl-x-{n}")), IconName::X, x).on_click(cx.listener(move |t, _, _, cx| t.close(n, cx))))
    }
}

impl Render for Tray {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        if self.rows.is_empty() { return div().into_any_element(); }
        crundi_core::driver::rendered("downloads");
        let vp = window.viewport_size();
        let narrow = vp.width < NARROW;
        let x = if narrow { T::S_2 } else { vp.width - T::S_4 - TRAY_W };
        let rows: Vec<Stateful<Div>> = self.rows.iter().map(|r| self.row(r, cx)).collect();
        let list = div().flex().flex_col().gap(T::S_2).w(if narrow { vp.width - T::S_2 * 2. } else { TRAY_W }).font(crundi_theme::ui_font()).children(rows);
        // Over the dialogs and the viewer (drawn after it, at its level); the PC lock and Cru are over it.
        deferred(anchored().position(point(x, TRAY_TOP)).child(list)).with_priority(2).into_any_element()
    }
}

/// The driver's view: the rows, what was opened and shown last.
pub fn props(cx: &App) -> Value {
    let Some(t) = tray(cx) else { return Value::Null };
    let t = t.read(cx);
    json!({
        "rows": t.rows.iter().map(|r| json!({ "n": r.n, "name": r.name.to_string(), "state": format!("{:?}", r.st).to_lowercase(), "words": r.words.to_string(), "share": r.way.share() })).collect::<Vec<_>>(),
        "opened": t.opened.as_ref().map(|p| p.to_string_lossy().to_string()),
        "shown": t.shown.as_ref().map(|p| p.to_string_lossy().to_string()),
    })
}

/// The driver's: "dl-save"/"dl-open" (path, name), "dl-x" and "dl-show" (row).
fn act(name: &str, a: &[String], cx: &mut App) -> Option<Value> {
    let s = |i: usize| a.get(i).cloned().unwrap_or_default();
    let n = s(0).parse::<u64>().unwrap_or(0);
    match name {
        "dl-save" => save(&s(0), &s(1), 0, cx),
        "dl-open" => open(&s(0), &s(1), 0, cx),
        "dl-x" => { let t = tray(cx)?; t.update(cx, |t, cx| t.close(n, cx)); }
        "dl-show" => { let t = tray(cx)?; t.update(cx, |t, cx| t.show(n, cx)); }
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use crundi_core::api::{Api, Tokens};
    use gpui::TestAppContext;
    use std::io::{BufRead, BufReader, Write as _};
    use std::time::Instant;

    /// A server with one file (/f: 300 KB, slowly after the first part), and nothing else.
    fn serve() -> String {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        std::thread::spawn(move || for c in l.incoming().flatten() {
            std::thread::spawn(move || {
                let mut c = c;
                let mut r = BufReader::new(c.try_clone().unwrap());
                let mut line = String::new();
                let _ = r.read_line(&mut line);
                loop { let mut h = String::new(); if r.read_line(&mut h).is_err() || h.trim().is_empty() { break; } }
                if line.contains(" /f ") {
                    let _ = write!(c, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", 300 * 1024);
                    for i in 0..300 { if c.write_all(&[b'x'; 1024]).is_err() { return; } if i > 100 { std::thread::sleep(Duration::from_millis(5)); } }
                } else {
                    let b = r#"{"error":"Not here"}"#;
                    let _ = write!(c, "HTTP/1.1 500 Oops\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{b}", b.len());
                }
            });
        });
        base
    }

    fn start(cx: &mut TestAppContext) {
        let base = serve();
        let api = Api::new(&base, Tokens { access: "a".into(), refresh: "r".into(), expires_at: Instant::now() + Duration::from_secs(9999) }, |_| {});
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crundi_widgets::init(cx); let st = crate::init(cx); st.session.update(cx, |s, _| s.api = Some(api)); tray_init(cx); });
    }
    fn rows(cx: &mut TestAppContext) -> Vec<(String, String)> { cx.update(|cx| props(cx)["rows"].as_array().unwrap().iter().map(|r| (r["state"].as_str().unwrap().to_string(), r["words"].as_str().unwrap().to_string())).collect()) }
    /// Until its row is not going any more (the fetch is on a thread of its own).
    fn settle(cx: &mut TestAppContext) {
        for _ in 0..400 { cx.run_until_parked(); if !rows(cx).iter().any(|r| r.0 == "going") { return; } std::thread::sleep(Duration::from_millis(10)); cx.executor().advance_clock(EVERY); }
    }

    #[gpui::test]
    fn saved_through_its_part_failed_in_words_and_cancelled(cx: &mut TestAppContext) {
        cx.executor().allow_parking();
        start(cx);
        let dir = std::env::temp_dir().join(format!("crundi-dl-shell-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        cx.update(|cx| save_to("/f", "f.bin", 0, dir.join("f.bin"), cx));
        settle(cx);
        assert_eq!(rows(cx), [("saved".to_string(), "Saved, 300 KB".to_string())]);
        assert_eq!(std::fs::metadata(dir.join("f.bin")).unwrap().len(), 300 * 1024);
        assert!(!dir.join("f.bin.part").exists(), "the part is gone once it is whole");
        cx.update(|cx| save_to("/nope", "n.bin", 0, dir.join("n.bin"), cx));
        settle(cx);
        assert_eq!(rows(cx)[1], ("failed".to_string(), "Download failed: Not here".to_string()));
        assert!(!dir.join("n.bin").exists() && !dir.join("n.bin.part").exists(), "nothing is left of it");
        cx.update(|cx| save_to("/f", "c.bin", 0, dir.join("c.bin"), cx));
        cx.update(|cx| { let t = tray(cx).unwrap(); let n = t.read(cx).n; t.update(cx, |t, cx| t.close(n, cx)); });
        settle(cx);
        assert_eq!(rows(cx)[2], ("cancelled".to_string(), "Cancelled".to_string()));
        assert!(!dir.join("c.bin").exists() && !dir.join("c.bin.part").exists());
        // Each goes by itself (the saved one after 4.5 s).
        cx.executor().advance_clock(FAILED_FOR);
        cx.run_until_parked();
        assert!(rows(cx).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
