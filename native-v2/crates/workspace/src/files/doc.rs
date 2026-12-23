//! An open file (docs/build/redesign-8-4a.md section 12, "Not saved" and
//! "Changed on disk"; the web's load, save, mayWrite and recheck in
//! app/vendor/crundi-files.js): its text as it was read, what was typed, what
//! is known of the file on disk, and a save that never writes over a newer
//! file without asking. No GPUI here: the windows (wins/edit.rs) hold a `Doc`
//! and run its steps off the UI thread.

use crundi_core::{api::{Api, ApiError}, files::{base_name, to_lf, LineEnds}};
use serde_json::{json, Value};

/// What a look at the file on disk found.
#[derive(Clone, Debug, PartialEq)]
pub enum Disk {
    Is { content: String, rev: String },
    /// Over 1 MB: it is there, it cannot be read here.
    TooLarge { rev: String },
    Gone,
}

/// Why a step did not come through.
#[derive(Clone, Debug, PartialEq)]
pub enum Fault { SignedOut, Said(String) }

#[derive(Clone, Debug, PartialEq)]
pub enum Wrote { Done { rev: String }, Stale }

/// The file on the server. (A trait, so the tests can be the server.)
pub trait Server {
    /// The server compares and writes in one go (capability `files-guard`).
    fn guarded(&self) -> bool;
    fn read(&self) -> Result<Disk, Fault>;
    /// `base`: the rev the text came from ("none": only a new file); None before a server that has no guard.
    fn write(&self, content: &str, base: Option<&str>) -> Result<Wrote, Fault>;
}

/// The real one. Its calls block: off the UI thread only.
pub struct Http<'a> { pub api: &'a Api, pub project: &'a str, pub file: &'a str }

fn str_of(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }
fn is_ok(v: &Value) -> bool { v.get("ok").and_then(|o| o.as_bool()).unwrap_or(false) }
fn fault(e: ApiError) -> Fault { match e { ApiError::SignedOut => Fault::SignedOut, e => Fault::Said(e.to_string()) } }

/// GET /api/files/read's answer.
pub fn disk_of(r: Result<Value, ApiError>) -> Result<Disk, Fault> {
    match r {
        Ok(v) if is_ok(&v) => Ok(Disk::Is { content: str_of(&v, "content"), rev: str_of(&v, "rev") }),
        Ok(v) => {
            let e = str_of(&v, "error");
            if str_of(&v, "code") == "too-large" || e.to_lowercase().contains("too large") { return Ok(Disk::TooLarge { rev: str_of(&v, "rev") }); }
            Err(Fault::Said(if e.is_empty() { "The server gave no answer".into() } else { e }))
        }
        // The file is not there. (A project that is not there says so, and says nothing of the file.)
        Err(ApiError::Status(404, m)) if m != "Project not found" => Ok(Disk::Gone),
        Err(ApiError::Status(404, m)) => Err(Fault::Said(m)),
        Err(e) => Err(fault(e)),
    }
}

/// POST /api/files/write's answer. Every 409 is the guard's: stale or gone, and the look that follows says which.
pub fn wrote_of(r: Result<Value, ApiError>) -> Result<Wrote, Fault> {
    let said = |m: String| Fault::Said(match m.as_str() { "" => "The server refused it".into(), "Invalid path" => "It is outside this project".into(), _ => m });
    match r {
        Ok(v) if is_ok(&v) => Ok(Wrote::Done { rev: str_of(&v, "rev") }),
        Ok(v) => Err(said(str_of(&v, "error"))),
        Err(ApiError::Status(409, _)) => Ok(Wrote::Stale),
        Err(ApiError::Status(_, m)) if !m.is_empty() => Err(said(m)),
        Err(e) => Err(fault(e)),
    }
}

impl Server for Http<'_> {
    fn guarded(&self) -> bool { crate::caps::has(self.api, "files-guard") }
    fn read(&self) -> Result<Disk, Fault> {
        disk_of(self.api.get(&format!("/api/files/read?project={}&file={}", crate::enc(self.project), crate::enc(self.file))))
    }
    fn write(&self, content: &str, base: Option<&str>) -> Result<Wrote, Fault> {
        let mut b = json!({ "project": self.project, "file": self.file, "content": content });
        if let Some(base) = base { b["base"] = json!(base); }
        wrote_of(self.api.post("/api/files/write", &b))
    }
}

/// A save on its way: what is written, and what it was typed over.
#[derive(Clone, Debug)]
pub struct Save {
    text: String,
    ends: LineEnds,
    content: String,
    disk: String,
    rev: String,
    gone: bool,
    /// What the person agreed to write over (and nothing newer).
    pub agreed: Option<Disk>,
}

/// What came of it.
#[derive(Clone, Debug, PartialEq)]
pub enum Step {
    Saved { rev: String },
    /// The file on disk is not the one the text was typed over: the person is asked (`question`).
    Ask(Disk),
    Failed(Fault),
}

/// Whether the text may be put over what is on disk now: the rev it is put over, or None to ask.
fn may_write(s: &Save, now: &Disk) -> Option<String> {
    if s.agreed.as_ref() == Some(now) || (*now == Disk::Gone && s.gone) || matches!(now, Disk::Is { content, .. } if *content == s.content || *content == s.disk) {
        return Some(base_of(now));
    }
    None
}
fn base_of(d: &Disk) -> String { match d { Disk::Is { rev, .. } | Disk::TooLarge { rev } => rev.clone(), Disk::Gone => "none".into() } }

/// Save (blocking). A server with the guard compares and writes in one go; before one without it the file is read again
/// and compared first. A look that fails stops the save.
pub fn save(srv: &dyn Server, s: &Save) -> Step {
    let look = || srv.read().map_err(|f| match f { Fault::Said(e) => Fault::Said(format!("the file on disk could not be checked. {e}")), f => f });
    let agreed = s.agreed.as_ref().map(base_of);
    let known = agreed.or_else(|| if s.gone { Some("none".into()) } else { Some(s.rev.clone()) }).filter(|r| !r.is_empty());
    let guarded = srv.guarded() && known.is_some();
    let mut base = known;
    if !guarded {
        match look() {
            Ok(now) => if may_write(s, &now).is_none() { return Step::Ask(now) },
            Err(f) => return Step::Failed(f),
        }
        base = None;
    }
    // Written again and again by somebody else: a few turns, then the person is told.
    for _ in 0..4 {
        match srv.write(&s.content, base.as_deref()) {
            Ok(Wrote::Done { rev }) => return Step::Saved { rev },
            Ok(Wrote::Stale) => match look() {
                Ok(now) => match may_write(s, &now) { Some(b) => base = Some(b).filter(|b| !b.is_empty()), None => return Step::Ask(now) },
                Err(f) => return Step::Failed(f),
            },
            Err(f) => return Step::Failed(f),
        }
    }
    Step::Failed(Fault::Said("the file on disk keeps changing".into()))
}

/// A dialog's words.
#[derive(Clone, Debug, PartialEq)]
pub struct Question { pub title: String, pub body: String, pub ok: &'static str, pub danger: bool }

/// Asked before a save writes over what is on disk now.
pub fn question(file: &str, now: &Disk) -> Question {
    let name = base_name(file);
    let over = |body: &str| Question { title: format!("Save over a newer {name}?"), body: body.into(), ok: "Save over it", danger: true };
    match now {
        Disk::Gone => Question { title: format!("Put {name} back?"), body: "It was deleted on disk since you opened it. Saving makes it again.".into(), ok: "Save", danger: false },
        Disk::TooLarge { .. } => over("It changed on disk since you opened it, and it is too large to look at here. Saving puts your text in its place."),
        Disk::Is { .. } => over("It changed on disk since you opened it. Saving puts your text in its place."),
    }
}

/// An open file's text and what is known of the one on disk.
#[derive(Clone, Debug, Default)]
pub struct Doc {
    /// The text as it was read or last saved, its lines ending in "\n".
    saved: String,
    saved_ends: LineEnds,
    /// The same as the server has it, and the server's name for it ("" from an older server).
    pub disk: String,
    pub rev: String,
    ends: LineEnds,
    /// The text last seen: only where the lines end in more than one way.
    last: String,
    pub dirty: bool,
    pub saving: bool,
    /// The file is no longer on disk.
    pub gone: bool,
    /// The one on disk is another, and this text has changes of its own.
    pub changed: bool,
    pub failed: String,
    /// Moves on when the text on disk is taken in or written: an answer asked for before then is late.
    pub turn: u64,
}

impl Doc {
    pub fn new(content: String, rev: String) -> Doc { let mut d = Doc::default(); d.take(content, rev); d }

    /// The text to put in the editor.
    pub fn text(&self) -> &str { &self.saved }

    /// What is on disk now is the text, with nothing typed.
    pub fn take(&mut self, content: String, rev: String) {
        self.saved = to_lf(&content);
        self.saved_ends = LineEnds::of(&content);
        self.ends = self.saved_ends.clone();
        self.last = if self.ends.each.is_some() { self.saved.clone() } else { String::new() };
        (self.disk, self.rev) = (content, rev);
        (self.dirty, self.saving, self.gone, self.changed) = (false, false, false, false);
        self.failed.clear();
        self.turn += 1;
    }

    /// The editor's text changed. True when "not saved" went on or off.
    pub fn typed(&mut self, text: &str) -> bool {
        let dirty = text != self.saved;
        if self.ends.each.is_some() || self.saved_ends.each.is_some() {
            self.ends = if dirty { self.ends.over(&self.last, text) } else { self.saved_ends.clone() };
            self.last = text.to_string();
        }
        std::mem::replace(&mut self.dirty, dirty) != dirty
    }

    /// Save is there to press: something to save, or a file to put back.
    pub fn can_save(&self) -> bool { !self.saving && (self.dirty || self.gone) }

    /// Start a save of `text`; None when there is nothing to do or one is on its way.
    pub fn start(&mut self, text: &str) -> Option<Save> {
        if !self.can_save() { return None; }
        self.saving = true;
        self.failed.clear();
        Some(Save { text: text.to_string(), ends: self.ends.clone(), content: self.ends.put(text), disk: self.disk.clone(), rev: self.rev.clone(), gone: self.gone, agreed: None })
    }

    /// It is on disk. `now`: the editor's text, which may have moved on meanwhile.
    pub fn wrote(&mut self, s: &Save, rev: String, now: &str) {
        (self.saved, self.saved_ends) = (s.text.clone(), s.ends.clone());
        (self.disk, self.rev) = (s.content.clone(), rev);
        (self.saving, self.gone, self.changed) = (false, false, false);
        self.turn += 1;
        self.typed(now);
    }

    /// It is not: the text stays, and why is said over it.
    pub fn refused(&mut self, why: String) { self.saving = false; self.failed = why; }

    /// The person said no to writing over `now`. What is said then.
    pub fn declined(&mut self, now: &Disk) -> &'static str {
        self.saving = false;
        self.gone = *now == Disk::Gone;
        self.changed = !self.gone;
        if self.gone { "Not saved: the file is no longer on disk" } else { "Not saved: the file on disk is newer" }
    }

    /// The file was looked at again (`turn`: this doc's when it was asked). The text to take in, when nothing was typed
    /// and the one on disk is another; and whether what is said over the text changed.
    pub fn seen(&mut self, now: Disk, turn: u64) -> (Option<(String, String)>, bool) {
        if turn != self.turn || self.saving { return (None, false); }
        let was = (self.gone, self.changed);
        match now {
            Disk::Gone => self.gone = true,
            Disk::TooLarge { .. } => (self.gone, self.changed) = (false, true),
            Disk::Is { content, rev } => {
                self.gone = false;
                if content == self.disk { self.rev = rev; self.changed = false; }
                else if self.dirty { self.changed = true; }
                else { return (Some((content, rev)), true); }
            }
        }
        (None, was != (self.gone, self.changed))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    /// A server: the file on it, whether it has the guard, and what is written there just before each write.
    struct Fake { disk: RefCell<Option<String>>, guard: bool, between: RefCell<Vec<Option<&'static str>>>, down: bool, asked: RefCell<Vec<String>> }
    fn fake(disk: Option<&str>, guard: bool) -> Fake { Fake { disk: RefCell::new(disk.map(String::from)), guard, between: RefCell::default(), down: false, asked: RefCell::default() } }
    impl Fake {
        fn rev(&self, s: &str) -> String { if self.guard { format!("r{s}") } else { String::new() } }
        fn now(&self) -> Option<String> { self.disk.borrow().clone() }
        fn put(&self, s: Option<&str>) { *self.disk.borrow_mut() = s.map(String::from); }
        fn opened(&self) -> Doc { let t = self.now().unwrap(); let r = self.rev(&t); Doc::new(t, r) }
    }
    impl Server for Fake {
        fn guarded(&self) -> bool { self.guard }
        fn read(&self) -> Result<Disk, Fault> {
            self.asked.borrow_mut().push("read".into());
            if self.down { return Err(Fault::Said("no answer".into())); }
            Ok(match self.now() { None => Disk::Gone, Some(s) if s.starts_with("BIG") => Disk::TooLarge { rev: self.rev(&s) }, Some(s) => Disk::Is { rev: self.rev(&s), content: s } })
        }
        fn write(&self, content: &str, base: Option<&str>) -> Result<Wrote, Fault> {
            self.asked.borrow_mut().push(format!("write {}", base.unwrap_or("-")));
            if let Some(s) = self.between.borrow_mut().pop() { self.put(s); }
            if self.guard {
                match (base, self.now()) {
                    (Some("none"), Some(_)) => return Ok(Wrote::Stale),
                    (Some(b), None) if b != "none" => return Ok(Wrote::Stale),
                    (Some(b), Some(s)) if b != self.rev(&s) => return Ok(Wrote::Stale),
                    _ => {}
                }
            }
            self.put(Some(content));
            Ok(Wrote::Done { rev: self.rev(content) })
        }
    }

    #[test]
    fn a_save_that_meets_nothing_newer() {
        for guard in [true, false] {
            let f = fake(Some("one\r\n"), guard);
            let mut d = f.opened();
            assert!(d.start("one\n").is_none(), "nothing to save");
            assert!(d.typed("one!\n") && !d.typed("one!!\n") && d.dirty);
            let s = d.start("one!!\n").unwrap();
            assert!(d.start("one!!\n").is_none(), "one save at a time");
            let Step::Saved { rev } = save(&f, &s) else { panic!() };
            assert_eq!(f.now().as_deref(), Some("one!!\r\n"), "the file's own line ends");
            // Typed on while it was saving: still not saved.
            d.wrote(&s, rev, "one!!?\n");
            assert!(d.dirty && !d.saving);
            assert!(d.typed("one!!\n") && !d.dirty);
            assert_eq!(*f.asked.borrow(), if guard { vec!["write rone\r\n"] } else { vec!["read", "write -"] });
        }
    }

    #[test]
    fn a_newer_file_is_asked_about_and_not_written_over() {
        for guard in [true, false] {
            let f = fake(Some("one"), guard);
            let mut d = f.opened();
            d.typed("mine");
            f.put(Some("claude's"));
            let mut s = d.start("mine").unwrap();
            let Step::Ask(now) = save(&f, &s) else { panic!("guard {guard}") };
            assert_eq!(f.now().as_deref(), Some("claude's"), "guard {guard}");
            assert_eq!(question("/p/a.md", &now).title, "Save over a newer a.md?");
            // Written once more while the question was open: asked again.
            f.put(Some("claude's second"));
            s.agreed = Some(now);
            let Step::Ask(now) = save(&f, &s) else { panic!("guard {guard}") };
            assert_eq!(f.now().as_deref(), Some("claude's second"));
            // No: the text stays, and it is said.
            let mut no = d.clone();
            assert_eq!(no.declined(&now), "Not saved: the file on disk is newer");
            assert!(no.dirty && no.changed && !no.saving);
            // Yes.
            s.agreed = Some(now);
            assert!(matches!(save(&f, &s), Step::Saved { .. }));
            assert_eq!(f.now().as_deref(), Some("mine"));
        }
    }

    #[test]
    fn a_file_that_went_and_one_too_large() {
        for guard in [true, false] {
            let f = fake(Some("one"), guard);
            let mut d = f.opened();
            d.typed("mine");
            f.put(None);
            let mut s = d.start("mine").unwrap();
            assert_eq!(save(&f, &s), Step::Ask(Disk::Gone));
            assert_eq!(f.now(), None);
            s.agreed = Some(Disk::Gone);
            assert!(matches!(save(&f, &s), Step::Saved { .. }));
            // Known to be gone: Save puts it back without a question, but never over one made since.
            let mut d = Doc::new("one".into(), f.rev("one"));
            assert_eq!(d.seen(Disk::Gone, d.turn), (None, true));
            assert!(d.can_save());
            f.put(None);
            assert!(matches!(save(&f, &d.clone().start("one").unwrap()), Step::Saved { .. }));
            f.put(Some("another"));
            assert!(matches!(save(&f, &d.start("one").unwrap()), Step::Ask(Disk::Is { .. })));
            f.put(Some("BIG"));
            let mut d = Doc::new("one".into(), f.rev("one"));
            d.typed("mine");
            let mut s = d.start("mine").unwrap();
            let Step::Ask(now) = save(&f, &s) else { panic!() };
            assert!(question("a", &now).body.contains("too large"));
            s.agreed = Some(now);
            assert!(matches!(save(&f, &s), Step::Saved { .. }));
        }
    }

    #[test]
    fn the_same_change_on_disk_asks_nothing() {
        // The answer to the first save was lost: what is there is this very text.
        let f = fake(Some("mine"), true);
        let mut d = Doc::new("one".into(), "rone".into());
        d.typed("mine");
        assert!(matches!(save(&f, &d.start("mine").unwrap()), Step::Saved { .. }));
        // Written between the look and the write: the guard says so, and it is looked at again.
        let f = fake(Some("one"), true);
        let mut d = f.opened();
        d.typed("mine");
        f.between.borrow_mut().push(Some("theirs"));
        assert!(matches!(save(&f, &d.start("mine").unwrap()), Step::Ask(Disk::Is { .. })));
        assert_eq!(f.now().as_deref(), Some("theirs"));
    }

    #[test]
    fn a_look_that_fails_stops_the_save() {
        let mut f = fake(Some("one"), false);
        let mut d = f.opened();
        d.typed("mine");
        f.down = true;
        let s = d.start("mine").unwrap();
        let Step::Failed(Fault::Said(e)) = save(&f, &s) else { panic!() };
        assert_eq!(e, "the file on disk could not be checked. no answer");
        d.refused(e);
        assert!(d.dirty && !d.saving && !d.failed.is_empty() && f.now().as_deref() == Some("one"));
        // A file read before the server had the guard has no rev: it is looked at first there too.
        let f = fake(Some("theirs"), true);
        let mut d = Doc::new("one".into(), String::new());
        d.typed("mine");
        assert!(matches!(save(&f, &d.start("mine").unwrap()), Step::Ask(_)));
    }

    #[test]
    fn shown_again() {
        let is = |s: &str| Disk::Is { content: s.into(), rev: format!("r{s}") };
        let mut d = Doc::new("one".into(), "rone".into());
        assert_eq!(d.seen(is("one"), d.turn), (None, false), "a same answer changes nothing");
        assert_eq!(d.seen(is("two"), d.turn), (Some(("two".into(), "rtwo".into())), true), "taken in when nothing was typed");
        d.take("two".into(), "rtwo".into());
        assert_eq!(d.seen(is("three"), d.turn - 1), (None, false), "a late answer");
        d.typed("mine");
        assert_eq!(d.seen(is("three"), d.turn), (None, true));
        assert!(d.changed && d.dirty);
        assert_eq!(d.seen(is("three"), d.turn), (None, false));
        assert_eq!(d.seen(is("two"), d.turn), (None, true), "put back on disk");
        d.saving = true;
        assert_eq!(d.seen(Disk::Gone, d.turn), (None, false), "a save looks for itself");
    }

    #[test]
    fn answers() {
        assert_eq!(disk_of(Ok(json!({ "ok": true, "content": "a", "rev": "x" }))), Ok(Disk::Is { content: "a".into(), rev: "x".into() }));
        assert_eq!(disk_of(Ok(json!({ "ok": false, "error": "File too large (>1MB)" }))), Ok(Disk::TooLarge { rev: "".into() }));
        assert_eq!(disk_of(Err(ApiError::Status(404, "File not found".into()))), Ok(Disk::Gone));
        assert_eq!(disk_of(Err(ApiError::Status(404, "Project not found".into()))), Err(Fault::Said("Project not found".into())));
        assert_eq!(disk_of(Err(ApiError::SignedOut)), Err(Fault::SignedOut));
        assert!(matches!(disk_of(Err(ApiError::Net("x".into()))), Err(Fault::Said(_))), "no answer is not a file that went");
        assert_eq!(wrote_of(Err(ApiError::Status(409, "x".into()))), Ok(Wrote::Stale));
        assert_eq!(wrote_of(Err(ApiError::Status(403, "Invalid path".into()))), Err(Fault::Said("It is outside this project".into())));
        assert_eq!(wrote_of(Ok(json!({ "ok": false, "error": "EACCES" }))), Err(Fault::Said("EACCES".into())));
    }

    #[test]
    fn mixed_line_ends_through_typing_and_back() {
        let mut d = Doc::new("a\r\nb\nc\r\n".into(), "r".into());
        d.typed("a\nx\nb\nc\n");
        d.typed("a\nx\nb\nc\nd\n");
        assert_eq!(d.clone().start("a\nx\nb\nc\nd\n").unwrap().content, "a\r\nx\r\nb\nc\r\nd\r\n");
        d.typed("a\nb\nc\n");
        assert!(!d.dirty && d.ends == d.saved_ends);
    }
}
