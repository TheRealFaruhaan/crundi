//! Uploads: a queue with a place for each file, set when the files are chosen
//! (another project may be open by the time it is a file's turn, or when a
//! failed one is tried again). One file goes at a time; those for one place
//! in a row are one lot, said once when they are up. What did not go up is
//! said by place, until it is tried again or sent away.

use super::*;
use crundi_core::api::ApiError;
use std::{collections::VecDeque, path::PathBuf};

/// Where files go: a project ("" for none), and what they are linked to.
#[derive(Clone, Default, Debug, PartialEq)]
pub struct Place { pub project: String, pub link: Option<Value> }

#[derive(Clone, PartialEq, Debug)]
pub struct Job { pub path: PathBuf, pub to: Place }

/// What did not go up to one place.
#[derive(Clone, PartialEq, Debug)]
pub struct Fails { pub to: Place, pub files: Vec<(PathBuf, String)> }

/// A lot that is through: how many went up, how many did not.
#[derive(Clone, PartialEq, Debug)]
pub struct Lot { pub done: usize, pub failed: Vec<(PathBuf, String)>, pub to: Place }

#[derive(Default)]
pub struct Queue { wait: VecDeque<Job>, now: Option<Job>, at: usize, lot: Option<Lot>, pub fails: Vec<Fails> }

pub fn file_name(p: &std::path::Path) -> String { p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "file".into()) }

impl Queue {
    pub fn busy(&self) -> bool { self.now.is_some() }

    pub fn add(&mut self, files: Vec<PathBuf>, to: &Place) { self.wait.extend(files.into_iter().map(|path| Job { path, to: to.clone() })); }

    /// The next file to send, and the lot that ended before it. (None, _): nothing is left.
    pub fn next(&mut self) -> (Option<Job>, Option<Lot>) {
        self.now = self.wait.pop_front();
        let ends = self.lot.is_some() && self.now.as_ref().map(|j| &j.to) != self.lot.as_ref().map(|l| &l.to);
        let lot = if ends { self.lot.take() } else { None };
        match &self.now {
            Some(j) => { self.at += 1; if self.lot.is_none() { self.lot = Some(Lot { done: 0, failed: vec![], to: j.to.clone() }); } }
            None => self.at = 0,
        }
        (self.now.clone(), lot)
    }

    /// The one on its way ended.
    pub fn ended(&mut self, r: Result<(), String>) {
        let (Some(j), Some(l)) = (self.now.take(), self.lot.as_mut()) else { return };
        match r { Ok(()) => l.done += 1, Err(e) => l.failed.push((j.path, e)) }
    }

    /// Everything still waiting goes (signed out).
    pub fn stop(&mut self) { let fails = std::mem::take(&mut self.fails); *self = Queue { fails, ..Default::default() }; }

    /// "Uploading 2 of 5 to Atlas, the open project": where it goes in words
    /// as it is now (`place`: the open project may have changed since).
    pub fn words(&self, place: impl Fn(&Place) -> String) -> Option<String> { self.now.as_ref().map(|j| format!("Uploading {} of {}{}", self.at, self.at + self.wait.len(), place(&j.to))) }

    /// Said by place: what failed there before and was not tried again is in it.
    pub fn failed(&mut self, to: Place, files: Vec<(PathBuf, String)>) {
        if files.is_empty() { return; }
        match self.fails.iter_mut().find(|f| f.to == to) { Some(f) => { f.files.extend(files); f.to = to; } None => self.fails.push(Fails { to, files }) }
    }

    /// Sent away.
    pub fn drop_fails(&mut self, to: &Place) -> Option<Fails> { let i = self.fails.iter().position(|f| f.to == *to)?; Some(self.fails.remove(i)) }

    /// Tried again, where they were meant to go.
    pub fn retry(&mut self, to: &Place) { if let Some(f) = self.drop_fails(to) { let to = f.to; self.add(f.files.into_iter().map(|(p, _)| p).collect(), &to); } }
}

impl Fails {
    pub fn words(&self) -> String {
        let (p, why) = &self.files[0];
        if self.files.len() == 1 { format!("Could not upload {}: {why}", file_name(p)) } else { format!("Could not upload {}: {}, {why}", plural(self.files.len(), "file"), file_name(p)) }
    }
}

/// The uploads of one view. It lives until they are through, also when the
/// dialog they were started in is closed.
pub struct Uploads { pub q: Queue, view: WeakEntity<MediaView>, changed: Option<Rc<dyn Fn(&mut App)>> }

impl Uploads {
    pub fn new(view: WeakEntity<MediaView>, changed: Option<Rc<dyn Fn(&mut App)>>) -> Self { Uploads { q: Queue::default(), view, changed } }

    pub fn send(&mut self, files: Vec<PathBuf>, to: &Place, cx: &mut Context<Self>) {
        if files.is_empty() { return; }
        self.q.add(files, to);
        self.go(cx);
    }
    pub fn retry(&mut self, to: &Place, cx: &mut Context<Self>) { self.q.retry(to); self.go(cx); }
    pub fn dismiss(&mut self, to: &Place, cx: &mut Context<Self>) { self.q.drop_fails(to); cx.notify(); }

    fn go(&mut self, cx: &mut Context<Self>) {
        cx.notify();
        if !self.q.busy() { self.step(cx); }
    }

    fn step(&mut self, cx: &mut Context<Self>) {
        cx.notify();
        let (job, lot) = self.q.next();
        if let Some(l) = lot { self.through(l, cx); }
        let Some(job) = job else { return };
        let Some(api) = crundi_shell::api(cx) else { return self.q.stop() };
        // (Its own hold on itself, until the last one is through.)
        let me = cx.entity();
        crundi_shell::run(cx, move || {
            use base64::Engine;
            let bytes = std::fs::read(&job.path).map_err(|_| ApiError::Net("It could not be read".into()))?;
            let mut body = json!({ "name": file_name(&job.path), "data": base64::engine::general_purpose::STANDARD.encode(bytes) });
            if let Some(l) = &job.to.link { body["link"] = l.clone(); }
            if !job.to.project.is_empty() { body["project"] = json!(job.to.project); }
            api.post("/api/media/upload", &body)
        }, move |r, cx| {
            let r = match r {
                Err(ApiError::SignedOut) => { me.update(cx, |u, cx| { u.q.stop(); cx.notify(); }); return crate::signed_out(cx); }
                Ok(v) if v.get("ok").is_some_and(truthy) => Ok(()),
                Ok(v) => { let e = s(&v, "error"); Err(if e.is_empty() { "The server said no".into() } else { e }) }
                Err(ApiError::Status(code, e)) => Err(if e.is_empty() { format!("The server gave no proper answer ({code})") } else { e }),
                Err(ApiError::Net(e)) if e == "It could not be read" => Err(e),
                Err(_) => Err("The server did not answer".into()),
            };
            me.update(cx, |u, cx| { u.q.ended(r); u.step(cx); });
        });
    }

    /// A lot is through: said once, and what failed is kept by its place.
    fn through(&mut self, l: Lot, cx: &mut Context<Self>) {
        if l.done > 0 {
            toast(cx, format!("Uploaded {}", plural(l.done, "file")), w::Toast::Success);
            if let Some(f) = self.changed.clone() { cx.defer(move |cx| f(cx)); }
            cx.defer(store::moved);
        }
        if l.failed.is_empty() { return; }
        // Nobody would see it by its place.
        if self.view.upgrade().is_none() { return toast(cx, format!("Could not upload {}", plural(l.failed.len(), "file")), w::Toast::Error); }
        self.q.failed(l.to, l.failed);
    }
}

impl MediaView {
    /// Where an upload goes now: the card or idea shown alone, else the open project.
    pub(super) fn place(&self, _cx: &App) -> Place {
        if self.target.is_some() { return Place { project: self.upload_project.clone().unwrap_or_default(), link: self.upload_link.clone() }; }
        Place { project: self.project.clone(), link: None }
    }

    /// Where an upload would go now, in words (the Upload button's tip, a drop's line).
    pub(super) fn place_words(&self, cx: &App) -> String { self.where_words(&self.place(cx), cx) }

    /// Where `to` is, in words, as this view is now: " to Harbour" while
    /// another project is open, " to Atlas, the open project" while all are shown.
    pub(super) fn where_words(&self, to: &Place, cx: &App) -> String {
        // (The web's whereWords, asked each time the line is drawn: said when
        // the list shows every project, or when the upload goes to a project
        // other than the open one.)
        if self.target.is_some() { return String::new(); }
        let here = to.project == crundi_shell::project(cx);
        if here && !self.all() { return String::new(); }
        if to.project.is_empty() { return ", in no project".into(); }
        let st = crundi_shell::stores(cx);
        let p = st.projects.read(cx);
        let name = p.list.iter().find(|p| p.alias == to.project).map(|p| p.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| to.project.clone());
        place_words_of(&name, here)
    }

    /// Upload: the system's dialog, several at once.
    pub fn upload(&mut self, cx: &mut Context<Self>) {
        let (to, up) = (self.place(cx), self.up.clone());
        crundi_shell::run(cx, || crundi_core::driver::take_pick().map(|p| vec![p]).or_else(|| rfd::FileDialog::new().pick_files()).unwrap_or_default(),
            move |files, cx| up.update(cx, |u, cx| u.send(files, &to, cx)));
    }

    /// Files dropped on it.
    pub fn dropped(&mut self, files: Vec<PathBuf>, cx: &mut Context<Self>) {
        let to = self.place(cx);
        self.up.update(cx, |u, cx| u.send(files, &to, cx));
    }

    /// What is said over the tiles: the upload, what did not go up, a refresh that failed.
    pub(super) fn notices(&self, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let up = self.up.read(cx);
        let mut out = vec![];
        if let Some(t) = up.q.words(|p| self.where_words(p, cx)) { out.push(w::notice("media-uploading", w::Tone::Info, t).icon(Ico::Upload).into_any_element()); }
        for (i, f) in self.fails(up).enumerate() {
            let (u1, u2, t1, t2) = (self.up.clone(), self.up.clone(), f.to.clone(), f.to.clone());
            out.push(w::notice(("media-failed", i), w::Tone::Bad, f.words())
                .action("Retry", Some(IconName::RefreshCw), move |_, cx| { let (u, t) = (u1.clone(), t1.clone()); cx.defer(move |cx| u.update(cx, |u, cx| u.retry(&t, cx))); })
                .close(move |_, cx| { let (u, t) = (u2.clone(), t2.clone()); cx.defer(move |cx| u.update(cx, |u, cx| u.dismiss(&t, cx))); }).into_any_element());
        }
        let st = self.store.read(cx);
        if let (Some(e), true) = (&st.err, st.items.is_some()) { out.push(w::not_loaded("media-again", "the media", e, Some(self.retry())).name("media").again(true).into_any_element()); }
        out
    }

    /// What failed is said where it was meant to go: every place's in a dialog and while all projects are shown.
    pub(super) fn fails<'a>(&'a self, up: &'a Uploads) -> impl Iterator<Item = &'a Fails> {
        let every = self.target.is_some() || self.all();
        up.q.fails.iter().filter(move |f| every || f.to.project == self.project)
    }

    pub(super) fn retry(&self) -> w::Act {
        let st = self.store.downgrade();
        w::act(move |_, cx| { let st = st.clone(); cx.defer(move |cx| { let _ = st.update(cx, |s, cx| s.load(cx)); }) })
    }
}

/// " to Harbour", or " to Harbour, the open project" (the web's whereWords).
fn place_words_of(name: &str, here: bool) -> String { format!(" to {name}{}", if here { ", the open project" } else { "" }) }

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn to(project: &str) -> Place { Place { project: project.into(), link: None } }
    /// As a view on "one" says it (all projects shown, "two" another's).
    fn said(p: &Place) -> String { if p.project == "one" { " to One, the open project".into() } else { String::new() } }
    fn paths(n: &[&str]) -> Vec<PathBuf> { n.iter().map(|n| PathBuf::from(format!("/x/{n}"))).collect() }
    /// The next one's name and the lot that ended.
    fn next(q: &mut Queue) -> (String, Option<(usize, usize, String)>) {
        let (j, l) = q.next();
        (j.map(|j| file_name(&j.path)).unwrap_or_default(), l.map(|l| (l.done, l.failed.len(), l.to.project)))
    }

    #[test]
    fn another_project_is_named() {
        // The web's whereWords: another project by its name; the open one says so.
        assert_eq!(place_words_of("Harbour", false), " to Harbour");
        assert_eq!(place_words_of("Atlas", true), " to Atlas, the open project");
    }

    #[test]
    fn files_go_one_by_one_by_place() {
        let (one, two) = (to("one"), to("two"));
        let mut q = Queue::default();
        q.add(paths(&["a", "b"]), &one);
        assert_eq!((next(&mut q), q.words(said).unwrap()), (("a".into(), None), "Uploading 1 of 2 to One, the open project".into()));
        // More are chosen while the first is on its way, for another place: the count goes on.
        q.add(paths(&["c"]), &two);
        assert_eq!(q.words(said).unwrap(), "Uploading 1 of 3 to One, the open project");
        q.ended(Ok(()));
        assert_eq!((next(&mut q), q.words(said).unwrap()), (("b".into(), None), "Uploading 2 of 3 to One, the open project".into()));
        q.ended(Err("Too large".into()));
        // The first place's are through: said before the second's starts.
        assert_eq!((next(&mut q), q.words(said).unwrap()), (("c".into(), Some((1, 1, "one".into()))), "Uploading 3 of 3".into()));
        q.ended(Ok(()));
        assert_eq!((next(&mut q), q.words(said), q.busy()), (("".into(), Some((1, 0, "two".into()))), None, false));
        // A new lot counts from one.
        q.add(paths(&["d"]), &two);
        next(&mut q);
        assert_eq!(q.words(said).unwrap(), "Uploading 1 of 1");
    }

    #[test]
    fn what_failed_is_one_alert_a_place_and_goes_back_there() {
        let (one, two) = (to("one"), to("two"));
        let f = |n: &str, e: &str| (PathBuf::from(format!("/x/{n}")), e.to_string());
        let mut q = Queue::default();
        q.failed(one.clone(), vec![f("a", "Too large")]);
        assert_eq!(q.fails[0].words(), "Could not upload a: Too large");
        q.failed(two.clone(), vec![f("b", "No")]);
        q.failed(one.clone(), vec![f("c", "No")]);
        assert_eq!(q.fails.iter().map(Fails::words).collect::<Vec<_>>(), ["Could not upload 2 files: a, Too large", "Could not upload b: No"]);
        q.retry(&one);
        assert_eq!((next(&mut q).0, q.words(|_| String::new()).unwrap(), q.fails.len()), ("a".into(), "Uploading 1 of 2".into(), 1));
        q.drop_fails(&two);
        assert!(q.fails.is_empty());
        q.ended(Ok(()));
        let (j, _) = q.next();
        assert_eq!(j.unwrap().to, one, "to the place it was meant for");
        // A card's is another place than its project's.
        assert_ne!(one, Place { link: Some(json!({ "type": "task", "taskId": "t" })), ..one.clone() });
    }
}
