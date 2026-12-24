//! Files moved and copied (F5), sent up and brought down (F6; docs/build/redesign-8-4a.md section 12). A move or a copy
//! is one request; uploads and downloads go one after another, each with its share, Cancel, and Retry when it failed:
//! one that fails stays and does not hold up the rest. All of it is the store's, so it goes on when the tab is left or
//! another project is opened (each has its own). A file with a taken name is asked about, once for all of them.

use super::{store::*, *};
use crundi_core::files as rules;
use std::path::{Path, PathBuf};
use std::sync::{atomic::{AtomicBool, AtomicU64, Ordering::Relaxed}, Arc};

/// How often a line under way is drawn again, and only when its share is another.
const EVERY: Duration = Duration::from_millis(120);
/// A server takes this many of a move or a copy at a time.
const AT_ONCE: usize = 200;

#[derive(Clone, Debug, PartialEq)]
pub enum State { Wait, Run, /** Its name is taken: asked about when the rest is there. */ Met, Failed(String) }

/// One thing under way: how much of it, and whether it was called off.
#[derive(Clone, Default)]
pub struct Way { done: Arc<AtomicU64>, of: Arc<AtomicU64>, off: Arc<AtomicBool> }
impl Way {
    pub fn share(&self) -> f32 { let of = self.of.load(Relaxed); if of == 0 { 0. } else { (self.done.load(Relaxed) as f32 / of as f32).min(1.) } }
    fn set(&self, done: u64, of: u64) { self.of.store(of, Relaxed); self.done.store(done, Relaxed); }
}

pub struct Up { pub id: u64, pub project: String, pub dir: String, pub file: PathBuf, pub name: String, pub size: i64, pub over: bool, pub state: State, pub way: Way }
pub struct Down { pub id: u64, pub project: String, pub path: String, pub name: String, pub size: i64, pub to: PathBuf, pub state: State, pub way: Way }

/// "1.2 MB of 3.4 MB, 2 more after it"; the last of it sent: "Saving".
pub fn share_words(share: f32, size: i64, left: usize) -> String {
    let n = if share >= 1. { "Saving".to_string() } else { format!("{} of {}", rules::size((size as f64 * share as f64).round() as i64), rules::size(size)) };
    if left > 0 { format!("{n}, {left} more after it") } else { n }
}

fn name_of(p: &Path) -> String { p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "file".into()) }

/// The reason alone of "Could not upload x: why", with a capital.
fn why_of(line: String) -> String {
    let t = line.split_once(": ").map(|(_, w)| w.to_string()).unwrap_or(line);
    let mut c = t.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

/// Under the test driver only (CRUNDI_TEST_UPLOAD_KBPS): so slow that a suite can see a small file go.
fn slow() -> Option<f64> { crundi_core::driver::port()?; std::env::var("CRUNDI_TEST_UPLOAD_KBPS").ok()?.parse().ok().filter(|k| *k > 0.) }
fn hold(from: std::time::Instant, done: u64, off: &AtomicBool) {
    let Some(kb) = slow() else { return };
    let at = Duration::from_secs_f64(done as f64 / 1024. / kb);
    while from.elapsed() < at && !off.load(Relaxed) { std::thread::sleep(Duration::from_millis(10)); }
}

/// Called off in the middle of its request: the request is let go of there, and the server never has the whole file.
struct Off;
fn unless_off<T>(work: impl FnOnce() -> T) -> Option<T> {
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(work)) { Ok(v) => Some(v), Err(e) if e.is::<Off>() => None, Err(e) => std::panic::resume_unwind(e) }
}

/// What came of one upload.
#[derive(Debug, PartialEq)]
enum Sent { There, Taken, Refused(Value) }

/// The answer to an upload: its status and its text.
fn sent(status: u16, text: &str) -> Sent {
    let v: Value = serde_json::from_str(text).unwrap_or(Value::Null);
    if (200..300).contains(&status) && v.get("ok").is_some_and(truthy) { return Sent::There; }
    if s(&v, "code") == "exists" { return Sent::Taken; }
    Sent::Refused(json!({ "status": status, "message": s(&v, "error"), "offline": status == 0, "answered": status != 0 }))
}

impl FilesStore {
    // ─── Cut, copy, paste, drop (F5) ───

    pub fn set_clip(&mut self, cut: bool, paths: Vec<String>, cx: &mut Context<Self>) {
        if paths.is_empty() { return; }
        self.clip = Some(Clip { cut, project: self.project.clone(), paths });
        self.choose(vec![], false, cx);
        cx.emit(Part::Choice);
        cx.emit(Part::Transfers);
    }
    pub fn forget_clip(&mut self, cx: &mut Context<Self>) { if self.clip.take().is_some() { cx.emit(Part::Choice); cx.emit(Part::Transfers); } }

    /// Once, whatever comes of it.
    pub fn paste(&mut self, to: String, cx: &mut Context<Self>) {
        if self.clip_here().is_none() { return; }
        let Some(c) = self.clip.take() else { return };
        cx.emit(Part::Choice);
        cx.emit(Part::Transfers);
        self.transfer(c.cut, c.paths, to, cx);
    }

    pub fn transfer(&mut self, cut: bool, paths: Vec<String>, to: String, cx: &mut Context<Self>) {
        let (project, op) = (self.project.clone(), if cut { "move" } else { "copy" });
        let Some(api) = crundi_shell::api(cx) else { return };
        let me = cx.entity().downgrade();
        let body = { let (project, to) = (project.clone(), to.clone()); move |items: &[String]| json!({ "project": project, "op": op, "items": items, "to": to }) };
        crundi_shell::run(cx, move || paths.chunks(AT_ONCE).map(|c| match api.post("/api/files/transfer", &body(c)) { Ok(v) => v, Err(e) => json!({ "ok": false, "error": refused(e).1 }) }).collect::<Vec<_>>(), move |answers, cx| {
            let list = |v: &Value, k: &str| v.get(k).and_then(|x| x.as_array()).cloned().unwrap_or_default();
            let done: Vec<Value> = answers.iter().flat_map(|a| list(a, "done")).collect();
            let bad: Vec<String> = answers.iter().flat_map(|a| {
                let f = list(a, "failed");
                if f.is_empty() && !a.get("ok").is_some_and(truthy) { return vec![err_of(a, &format!("It could not be {}", if cut { "moved" } else { "copied" }))]; }
                f.iter().map(|f| format!("{}: {}", base_name(&s(f, "from")), s(f, "error"))).collect()
            }).collect();
            // Moved: what is open on it, and the texts kept for it, follow.
            if cut { for d in &done { follow(&project, &s(d, "from"), &s(d, "to"), cx); } }
            let _ = me.update(cx, |f, cx| {
                if !done.is_empty() { toast(cx, moved_words(cut, &done, &f.said(&to)), w::Toast::Success); }
                if !bad.is_empty() { toast(cx, few(&bad), w::Toast::Error); }
                if f.project == project { f.refresh(cx); f.touched(&project, &to, cx); }
            });
        });
    }

    /// Rows dropped on a folder: which of the two, since a drop does not say.
    pub fn drop_on(&mut self, paths: Vec<String>, to: String, name: &str, at: Point<Pixels>, cx: &mut Context<Self>) {
        if !self.may_drop(&paths, &to) { return; }
        let rows = vec![w::MenuRow::item("move", format!("Move to \u{201c}{name}\u{201d}")).icon(IconName::Scissors), w::MenuRow::item("copy", format!("Copy to \u{201c}{name}\u{201d}")).icon(IconName::Copy), w::MenuRow::item("cancel", "Cancel").icon(IconName::X).sep()];
        let me = cx.entity().downgrade();
        w::open_menu(cx, w::Placement::At(at), rows, w::MenuOpts::default(), move |id, _, cx| {
            let _ = me.update(cx, |f, cx| match id.as_str() {
                "move" => { f.choose(vec![], false, cx); f.transfer(true, paths.clone(), to.clone(), cx) }
                "copy" => f.transfer(false, paths.clone(), to.clone(), cx),
                _ => {}
            });
        });
    }
    /// Not into themselves, and not where all of them are already.
    pub fn may_drop(&self, paths: &[String], to: &str) -> bool {
        self.inside() && !paths.is_empty() && !to.is_empty() && !paths.iter().any(|p| rules::under(p, to)) && !paths.iter().all(|p| rules::same(rules::parent_of(p), to))
    }

    // ─── Uploads (F6) ───

    /// The system's picker, then into `dir`.
    pub fn pick_upload(&mut self, dir: String, cx: &mut Context<Self>) {
        if dir.is_empty() || !self.inside() { return; }
        let me = cx.entity().downgrade();
        let project = self.project.clone();
        crundi_shell::run(cx, || crundi_core::driver::take_pick().map(|p| vec![p]).or_else(|| rfd::FileDialog::new().pick_files()).unwrap_or_default(), move |files, cx| {
            let _ = me.update(cx, |f, cx| if f.project == project { f.add_files(files, dir, cx) });
        });
    }

    /// Files for a folder. It is listed first, whatever is on screen: it may never have been unfolded, or have changed
    /// since. A server with files-guard says it again for one made in between; before another, a folder that cannot be
    /// listed gets nothing.
    pub fn add_files(&mut self, files: Vec<PathBuf>, dir: String, cx: &mut Context<Self>) {
        let Some(api) = crundi_shell::api(cx) else { return };
        if files.is_empty() || self.project.is_empty() { return; }
        let (project, me, said) = (self.project.clone(), cx.entity().downgrade(), self.said(&dir));
        let guard = crundi_shell::caps::has(cx, "files-guard") == Some(true);
        let url = format!("/api/files/list?project={}&dir={}", crate::enc(&project), crate::enc(&dir));
        crundi_shell::run(cx, move || {
            let (dirs, files): (Vec<_>, Vec<_>) = files.into_iter().partition(|p| p.is_dir());
            let files: Vec<(PathBuf, i64)> = files.into_iter().map(|p| { let n = std::fs::metadata(&p).map(|m| m.len() as i64).unwrap_or(0); (p, n) }).collect();
            let there = if files.is_empty() { Ok(vec![]) } else { answered(api.get(&url)).map(|v| if v.get("fellBack").is_some_and(truthy) { vec![] } else { v.get("entries").and_then(|e| e.as_array()).map(|l| l.iter().filter(|e| s(e, "type") != "dir").map(|e| s(e, "name")).collect()).unwrap_or_default() }) };
            (dirs, files, there)
        }, move |(dirs, files, there), cx| {
            if !dirs.is_empty() { toast(cx, format!("A folder cannot be uploaded: {}", dirs.iter().map(|d| name_of(d)).collect::<Vec<_>>().join(", ")), w::Toast::Error); }
            if files.is_empty() { return; }
            let there: Vec<String> = match there {
                Ok(l) => l,
                Err(_) if guard => vec![],
                Err(e) => return toast(cx, format!("Nothing uploaded: {said} could not be read. {}", plain(&e.1, &dir)).trim_end().to_string(), w::Toast::Error),
            };
            // A Windows server's names are the same in capitals.
            let win = dir.contains('\\') && !dir.contains('/');
            let key = |n: &str| if win { n.to_lowercase() } else { n.to_string() };
            let taken: Vec<String> = there.iter().map(|n| key(n)).collect();
            let (over, free): (Vec<_>, Vec<_>) = files.into_iter().partition(|(p, _)| taken.contains(&key(&name_of(p))));
            if over.is_empty() { let _ = me.update(cx, |f, cx| f.queue(&project, &dir, vec![], free, cx)); return; }
            let names: Vec<(String, i64)> = over.iter().map(|(p, n)| (name_of(p), *n)).collect();
            ask_over(names, &said, !free.is_empty(), cx, move |yes, cx| {
                let (over, free) = (over.clone(), free.clone());
                let _ = me.update(cx, |f, cx| match yes { Over::Yes => f.queue(&project, &dir, over, free, cx), Over::LeaveOut => f.queue(&project, &dir, vec![], free, cx), Over::No => {} });
            });
        });
    }

    fn queue(&mut self, project: &str, dir: &str, over: Vec<(PathBuf, i64)>, free: Vec<(PathBuf, i64)>, cx: &mut Context<Self>) {
        for (over, (file, size)) in over.into_iter().map(|f| (true, f)).chain(free.into_iter().map(|f| (false, f))) {
            self.n += 1;
            self.ups.push(Up { id: self.n, project: project.into(), dir: dir.into(), name: name_of(&file), file, size, over, state: State::Wait, way: Way::default() });
        }
        cx.emit(Part::Transfers);
        self.next_up(vec![], cx);
    }

    /// The next one that waits; when none does, those whose names were taken are asked about.
    fn next_up(&mut self, did: Vec<(String, String, String)>, cx: &mut Context<Self>) {
        if self.upping { return; }
        let guard = crundi_shell::caps::has(cx, "files-guard") == Some(true);
        let Some(api) = crundi_shell::api(cx) else { self.upping = false; return };
        let Some(u) = self.ups.iter_mut().find(|u| u.state == State::Wait) else { return self.ups_through(did, cx) };
        self.upping = true;
        (u.state, u.way) = (State::Run, Way::default());
        let (id, project, dir, name, file, over, way) = (u.id, u.project.clone(), u.dir.clone(), u.name.clone(), u.file.clone(), u.over, u.way.clone());
        cx.emit(Part::Transfers);
        self.watch(way.clone(), cx);
        let me = cx.entity().downgrade();
        let to = (project.clone(), dir.clone(), name.clone());
        crundi_shell::run(cx, move || unless_off(|| send_up(&api, &project, &dir, &name, &file, over, guard, &way)), move |r, cx| {
            if let Some(Err(crundi_core::api::ApiError::SignedOut)) = &r { crate::signed_out(cx); }
            let _ = me.update(cx, |f, cx| f.up_done(id, to, r, did, cx));
        });
    }

    fn up_done(&mut self, id: u64, to: (String, String, String), r: Option<Result<Sent, crundi_core::api::ApiError>>, mut did: Vec<(String, String, String)>, cx: &mut Context<Self>) {
        self.upping = false;
        if let Some(i) = self.ups.iter().position(|u| u.id == id) {
            let why = |e: &Value| State::Failed(why_of(crundi_core::upload_error::line(&to.2, e)));
            match r {
                Some(Ok(Sent::There)) => { self.ups.remove(i); self.touched(&to.0, &to.1, cx); did.push(to); }
                Some(Ok(Sent::Taken)) => self.ups[i].state = State::Met,
                Some(Ok(Sent::Refused(e))) => self.ups[i].state = why(&e),
                Some(Err(e)) => { let (status, words) = refused(e); self.ups[i].state = why(&json!({ "status": status, "message": words, "answered": true })); }
                None => { self.ups.remove(i); }
            }
        }
        cx.emit(Part::Transfers);
        if self.ups.iter().any(|u| u.state == State::Wait) { self.next_up(did, cx) } else { self.ups_through(did, cx) }
    }

    fn ups_through(&mut self, did: Vec<(String, String, String)>, cx: &mut Context<Self>) {
        if let Some(d) = did.first() {
            let what = if did.len() == 1 { d.2.clone() } else { plural(did.len(), "file") };
            let to = if did.iter().all(|x| x.0 == d.0 && rules::same(&x.1, &d.1)) { format!(" to {}", if d.0 == self.project { self.said(&d.1) } else { rules::said_folder(&wins::root_of(&d.0, cx), &d.1) }) } else { String::new() };
            toast(cx, format!("Uploaded {what}{to}"), w::Toast::Success);
        }
        let met: Vec<(u64, String, i64, String)> = self.ups.iter().filter(|u| u.state == State::Met).map(|u| (u.id, u.name.clone(), u.size, u.dir.clone())).collect();
        if met.is_empty() { return; }
        let said = if met.iter().all(|m| rules::same(&m.3, &met[0].3)) { self.said(&met[0].3) } else { String::new() };
        let me = cx.entity().downgrade();
        ask_over(met.iter().map(|m| (m.1.clone(), m.2)).collect(), &said, false, cx, move |yes, cx| {
            let ids: Vec<u64> = met.iter().map(|m| m.0).collect();
            let _ = me.update(cx, |f, cx| {
                if yes == Over::Yes { for u in f.ups.iter_mut().filter(|u| ids.contains(&u.id)) { (u.over, u.state) = (true, State::Wait); } } else { f.ups.retain(|u| !ids.contains(&u.id)); }
                cx.emit(Part::Transfers);
                f.next_up(vec![], cx);
            });
        });
    }

    /// Cancel: the one under way and those after it.
    pub fn ups_off(&mut self, cx: &mut Context<Self>) {
        self.ups.retain(|u| { let on = matches!(u.state, State::Wait | State::Run); if on { u.way.off.store(true, Relaxed); } !on });
        cx.emit(Part::Transfers);
    }
    pub fn up_again(&mut self, id: u64, cx: &mut Context<Self>) { if let Some(u) = self.ups.iter_mut().find(|u| u.id == id) { u.state = State::Wait; } cx.emit(Part::Transfers); self.next_up(vec![], cx); }
    pub fn up_forget(&mut self, id: u64, cx: &mut Context<Self>) { self.ups.retain(|u| u.id != id); cx.emit(Part::Transfers); }

    // ─── Downloads (F6) ───

    /// Where to: one file by the save dialog, several into one folder. Then one after another.
    pub fn download(&mut self, project: String, files: Vec<(String, i64)>, cx: &mut Context<Self>) {
        if files.is_empty() { return; }
        let me = cx.entity().downgrade();
        crundi_shell::run(cx, move || {
            let name = |p: &str| { let b = base_name(p); if b.is_empty() { "download".to_string() } else { b } };
            let pick = crundi_core::driver::take_pick();
            if files.len() == 1 {
                let n = name(&files[0].0);
                let to = pick.or_else(|| rfd::FileDialog::new().set_title(format!("Save {n}")).set_file_name(&n).save_file())?;
                return Some(vec![(files[0].clone(), n, to)]);
            }
            let dir = pick.or_else(|| rfd::FileDialog::new().set_title(format!("Save {} files", files.len())).pick_folder())?;
            let mut out: Vec<((String, i64), String, PathBuf)> = vec![];
            for f in files {
                let n = name(&f.0);
                let to = free_name(&dir, &n, |p| p.exists() || out.iter().any(|o| o.2 == p));
                out.push((f, n, to));
            }
            Some(out)
        }, move |picked, cx| {
            let Some(picked) = picked else { return };
            let _ = me.update(cx, |f, cx| {
                for ((path, size), name, to) in picked { f.n += 1; f.downs.push(Down { id: f.n, project: project.clone(), path, name, size, to, state: State::Wait, way: Way::default() }); }
                cx.emit(Part::Transfers);
                f.next_down(vec![], cx);
            });
        });
    }

    fn next_down(&mut self, did: Vec<String>, cx: &mut Context<Self>) {
        if self.downing { return; }
        let Some(api) = crundi_shell::api(cx) else { return };
        let Some(d) = self.downs.iter_mut().find(|d| d.state == State::Wait) else {
            if let Some(n) = did.first() { toast(cx, format!("Saved {}", if did.len() == 1 { n.clone() } else { plural(did.len(), "file") }), w::Toast::Success); }
            return;
        };
        self.downing = true;
        (d.state, d.way) = (State::Run, Way::default());
        d.way.set(0, d.size.max(0) as u64);
        let (id, to, way, name) = (d.id, d.to.clone(), d.way.clone(), d.name.clone());
        let url = format!("/api/files/download?project={}&file={}", crate::enc(&d.project), crate::enc(&d.path));
        cx.emit(Part::Transfers);
        self.watch(way.clone(), cx);
        let me = cx.entity().downgrade();
        crundi_shell::run(cx, move || bring(&api, &url, &to, &way), move |r, cx| {
            if let Err(crundi_core::api::ApiError::SignedOut) = &r { crate::signed_out(cx); }
            let _ = me.update(cx, |f, cx| {
                f.downing = false;
                let mut did = did;
                if let Some(i) = f.downs.iter().position(|d| d.id == id) {
                    match r { Ok(true) => { f.downs.remove(i); did.push(name); } Ok(false) => { f.downs.remove(i); } Err(e) => { let w = refused(e).1; f.downs[i].state = State::Failed(if w.is_empty() { "It could not be downloaded".into() } else { w }); } }
                }
                cx.emit(Part::Transfers);
                f.next_down(did, cx);
            });
        });
    }
    pub fn downs_off(&mut self, cx: &mut Context<Self>) {
        self.downs.retain(|d| { let on = matches!(d.state, State::Wait | State::Run); if on { d.way.off.store(true, Relaxed); } !on });
        cx.emit(Part::Transfers);
    }
    pub fn down_again(&mut self, id: u64, cx: &mut Context<Self>) { if let Some(d) = self.downs.iter_mut().find(|d| d.id == id) { d.state = State::Wait; } cx.emit(Part::Transfers); self.next_down(vec![], cx); }
    pub fn down_forget(&mut self, id: u64, cx: &mut Context<Self>) { self.downs.retain(|d| d.id != id); cx.emit(Part::Transfers); }

    /// While one is under way its line is drawn as its share grows; it ends with it.
    fn watch(&self, way: Way, cx: &mut Context<Self>) {
        cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| {
            let mut was = way.share();
            loop {
                cx.background_executor().timer(EVERY).await;
                let now = way.share();
                let on = this.update(cx, |f, cx| {
                    let on = f.ups.iter().any(|u| u.state == State::Run && Arc::ptr_eq(&u.way.off, &way.off)) || f.downs.iter().any(|d| d.state == State::Run && Arc::ptr_eq(&d.way.off, &way.off));
                    if on && now != was { cx.emit(Part::Transfers); }
                    on
                }).unwrap_or(false);
                if !on { return; }
                was = now;
            }
        }).detach();
    }
}

/// "Moved 3 items to src. 1 renamed: that name was taken".
fn moved_words(cut: bool, done: &[Value], to: &str) -> String {
    let ren: Vec<&Value> = done.iter().filter(|d| d.get("renamed").is_some_and(truthy)).collect();
    let what = if done.len() == 1 { base_name(&s(&done[0], "from")) } else { format!("{} items", done.len()) };
    let ren = match ren.len() {
        0 => String::new(),
        _ if done.len() == 1 => format!(". Renamed to {}: that name was taken", s(ren[0], "name")),
        1 => ". 1 renamed: that name was taken".into(),
        n => format!(". {n} renamed: those names were taken"),
    };
    format!("{} {what} to {to}{ren}", if cut { "Moved" } else { "Copied" })
}

/// What stood at `from` in `project` stands at `to`: open files, chosen rows, a cut mark and unfolded folders follow.
pub fn follow(project: &str, from: &str, to: &str, cx: &mut App) {
    if from.is_empty() || to.is_empty() { return; }
    wins::follow(project, from, to, cx);
    if let Some(st) = store(cx) { st.update(cx, |f, cx| f.follow(project, from, to, cx)); }
}

/// Download from anywhere (an open file's tools).
pub fn download(project: &str, path: &str, size: i64, cx: &mut App) {
    let project = project.to_string();
    let path = path.to_string();
    crate::with_window(cx, move |window, cx| ensure(window, cx).read(cx).store.clone().update(cx, |f, cx| f.download(project, vec![(path, size)], cx)));
}

/// A name in `dir` nothing has: "a.txt", "a (2).txt".
fn free_name(dir: &Path, name: &str, taken: impl Fn(&Path) -> bool) -> PathBuf {
    let (stem, ext) = match name.rfind('.') { Some(i) if i > 0 => name.split_at(i), _ => (name, "") };
    (1..).map(|n| dir.join(if n == 1 { name.to_string() } else { format!("{stem} ({n}){ext}") })).find(|p| !taken(p)).unwrap_or_else(|| dir.join(name))
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Over { Yes, LeaveOut, No }

/// An upload takes the place of a file of the same name: asked, once, for all of them. `more`: others go up beside them.
fn ask_over(files: Vec<(String, i64)>, to: &str, more: bool, cx: &mut App, then: impl Fn(Over, &mut App) + 'static) {
    let one = files.len() == 1;
    let title = if one { format!("Replace \u{201c}{}\u{201d}?", files[0].0) } else { format!("Replace {} files?", files.len()) };
    let mut body = format!("{} in {} already. What is there now is lost.", if one { "A file with that name is" } else { "Files with those names are" }, if to.is_empty() { "their folders" } else { to });
    if !one {
        for (n, z) in files.iter().take(8) { body.push_str(&format!("\n{n}  {}", rules::size(*z))); }
        if files.len() > 8 { body.push_str(&format!("\nand {} more", files.len() - 8)); }
    }
    crate::with_window(cx, move |window, cx| {
        if more { w::ask_buttons(window, cx, &title, &body, &["Replace", "Leave out", "Cancel"], 1, 2, move |i, _, cx| then(match i { 0 => Over::Yes, 1 => Over::LeaveOut, _ => Over::No }, cx)); }
        else { w::ask_confirm(window, cx, w::Ask { title: title.into(), message: body.into(), ok: "Replace".into(), danger: true, ..Default::default() }, move |yes, _, cx| then(if yes { Over::Yes } else { Over::No }, cx)); }
    });
}

/// One file to its folder, off the screen's thread. Never over another without the word for it (`over`), where the
/// server can say so.
#[allow(clippy::too_many_arguments)]
fn send_up(api: &crundi_core::api::Api, project: &str, dir: &str, name: &str, file: &Path, over: bool, guard: bool, way: &Way) -> Result<Sent, crundi_core::api::ApiError> {
    use base64::Engine;
    let bytes = match std::fs::read(file) { Ok(b) => b, Err(_) => return Ok(Sent::Refused(json!({ "message": "It could not be read", "answered": true }))) };
    // An empty file has no bytes to send: an older server makes it, or empties the one that is there.
    let (path, body) = if bytes.is_empty() && !guard {
        if over { ("/api/files/write", json!({ "project": project, "file": rules::join(dir, name), "content": "" })) } else { ("/api/files/create", json!({ "project": project, "dir": dir, "name": name })) }
    } else {
        let mut b = json!({ "project": project, "dir": dir, "name": name, "data": base64::engine::general_purpose::STANDARD.encode(&bytes) });
        if guard && !over { b["fresh"] = json!(true); }
        ("/api/files/upload", b)
    };
    drop(bytes);
    let body = serde_json::to_vec(&body).unwrap_or_default();
    // Called off while it was read and made ready (a large file takes a while): nothing is sent.
    if way.off.load(Relaxed) { std::panic::resume_unwind(Box::new(Off)); }
    let (way, from) = (way.clone(), std::time::Instant::now());
    let (status, text) = api.post_with_progress(path, &body, &move |done, of| {
        hold(from, done, &way.off);
        if way.off.load(Relaxed) { std::panic::resume_unwind(Box::new(Off)); }
        way.set(done, of);
    })?;
    Ok(sent(status, &text))
}

/// One file to its place on this PC: beside it first, and there under its name only when it is whole. False: called off.
fn bring(api: &crundi_core::api::Api, url: &str, to: &Path, way: &Way) -> Result<bool, crundi_core::api::ApiError> {
    use std::io::Write;
    let said = |e: std::io::Error| crundi_core::api::ApiError::Status(200, format!("It could not be written here: {e}"));
    let part = to.with_file_name(format!("{}.crundi-part", name_of(to)));
    let mut f = std::fs::File::create(&part).map_err(said)?;
    let (mut done, mut bad, from, size) = (0u64, None, std::time::Instant::now(), way.of.load(Relaxed));
    let r = api.get_stream(url, &mut |bytes, total| {
        if way.off.load(Relaxed) { return false; }
        if let Err(e) = f.write_all(bytes) { bad = Some(e); return false; }
        done += bytes.len() as u64;
        way.set(done, if total > 0 { total } else { size });
        hold(from, done, &way.off);
        true
    });
    let whole = f.flush().and_then(|_| f.sync_all());
    drop(f);
    let end = match r {
        _ if way.off.load(Relaxed) => Ok(false),
        _ if bad.is_some() => Err(said(bad.unwrap_or_else(|| std::io::Error::other("")))),
        Ok((200, _)) => whole.and_then(|_| std::fs::rename(&part, to)).map(|_| true).map_err(said),
        Ok((status, text)) => Err(crundi_core::api::ApiError::Status(status, serde_json::from_str::<Value>(&text).map(|v| s(&v, "error")).ok().filter(|e| !e.is_empty()).unwrap_or_else(|| if status == 404 { "It is not there".into() } else { "It could not be downloaded".into() }))),
        Err(e) => Err(e),
    };
    if !matches!(end, Ok(true)) { let _ = std::fs::remove_file(&part); }
    end
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn an_uploads_answer() {
        assert_eq!(sent(200, r#"{"ok":true,"path":"/p/a"}"#), Sent::There);
        assert_eq!(sent(409, r#"{"ok":false,"code":"exists","error":"a is already here"}"#), Sent::Taken);
        let why = |status, text: &str| match sent(status, text) { Sent::Refused(e) => why_of(crundi_core::upload_error::line("a.txt", &e)), x => panic!("{x:?}") };
        assert_eq!(why(409, r#"{"ok":false,"code":"folder","error":"a.txt is a folder here."}"#), "A.txt is a folder here");
        assert!(!why(502, "<html>").contains("html") && !why(0, "").is_empty());
    }

    #[test]
    fn shares_and_names() {
        assert_eq!([share_words(0.5, 4096, 0), share_words(1., 4096, 0), share_words(0., 100, 2)], ["2.0 KB of 4.0 KB", "Saving", "0 B of 100 B, 2 more after it"]);
        let d = Path::new("/d");
        let t = |p: &Path| ["/d/a.txt", "/d/a (2).txt", "/d/.env"].iter().any(|x| Path::new(x) == p);
        assert_eq!([free_name(d, "b.txt", t), free_name(d, "a.txt", t), free_name(d, ".env", t)], [d.join("b.txt"), d.join("a (3).txt"), d.join(".env (2)")]);
    }

    #[test]
    fn what_a_move_did() {
        let d = |n: &str, r: bool| json!({ "from": format!("/p/{n}"), "to": format!("/p/x/{n}"), "name": format!("{n} copy"), "renamed": r });
        assert_eq!(moved_words(true, &[d("a", false)], "x"), "Moved a to x");
        assert_eq!(moved_words(false, &[d("a", true)], "x"), "Copied a to x. Renamed to a copy: that name was taken");
        assert_eq!(moved_words(true, &[d("a", true), d("b", true), d("c", false)], "x"), "Moved 3 items to x. 2 renamed: those names were taken");
    }

    #[test]
    fn called_off_lets_go_in_the_middle() {
        assert_eq!(unless_off(|| 3), Some(3));
        assert_eq!(unless_off(|| -> i32 { std::panic::resume_unwind(Box::new(Off)) }), None);
    }
}
