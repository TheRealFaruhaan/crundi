//! What a window's text goes through (docs/build/redesign-8-4a.md section
//! 12, "Not saved" and "Changed on disk"; the web's save, mayClose, recheck
//! and drawBands in app/vendor/crundi-files.js):
//!
//! - closing asks while something is not saved: Save and close, Discard,
//!   Cancel;
//! - a save never writes over a newer file without asking (files/doc.rs);
//! - a file is looked at again when its window comes to the front, when it is
//!   opened again and when Crundi's window is come back to, never on a clock:
//!   taken in when nothing was typed, else said over the text;
//! - text not saved is kept on this PC half a second after a key, at quit
//!   and at sign-out (files/kept.rs), and is open again with its project.
//!
//! Every dialog's answer runs after the press that gave it (`cx.defer`): it
//! changes the layer, which may be drawing or answering the press itself.

use super::{layer, open::{ask_git, as_source, show_editor}, FileWin, Host, WinLayer};
use crate::{files::{base_name, doc::{self, Disk, Doc, Fault, Http, Question, Save, Server, Step}, kept::{self, Kept}}, signed_out, toast};
use crundi_theme::Ico;
use crundi_widgets as w;
use gpui::*;
use std::{path::PathBuf, time::Duration};

const KEEP_EVERY: Duration = Duration::from_millis(500);
const SAVED_FOR: Duration = Duration::from_millis(1500);

/// The texts kept over a restart: whose, where, and those whose project was
/// not opened yet.
/// `unread`: the kept file could not be read at sign-in, so nothing is written over it until it can be (review 6).
/// `lost`: the names of the files whose text the last keeping could not keep (1d: the question at quit says so).
pub(super) struct Keep { pub who: String, pub at: PathBuf, pub waiting: Vec<Kept>, due: bool, turn: u64, unread: bool, pub lost: Vec<String> }
impl Default for Keep { fn default() -> Self { Keep { who: String::new(), at: kept::file(), waiting: vec![], due: false, turn: 0, unread: false, lost: vec![] } } }

/// What the question at quit says of texts that could not be kept (1d, B12's way of saying it).
pub fn lost_words(names: &[String]) -> Option<String> {
    match names {
        [] => None,
        [one] => Some(format!("{one} could not be saved: its changes would be lost.")),
        [one, rest @ ..] => Some(format!("{one} and {} could not be saved: their changes would be lost.", if rest.len() == 1 { "1 more file".to_string() } else { format!("{} more files", rest.len()) })),
    }
}

/// The text typed before a restart, over what is on disk now. The doc, and
/// the text to put in its editor (None: it is what the file holds by now).
pub(super) fn over(now: Doc, k: Kept) -> (Doc, Option<String>) {
    if now.text() == k.text { return (now, None); }
    if now.disk == k.disk { return (now, Some(k.text)); }
    // Another file on disk by now: the text stays over the one it was typed over, so a save asks.
    let mut d = Doc::new(k.disk, k.rev);
    d.changed = true;
    (d, Some(k.text))
}

/// An answer on the layer, once the press that gave it is over.
fn answer(cx: &mut App, f: impl FnOnce(&mut WinLayer, &mut Context<WinLayer>) + 'static) {
    cx.defer(move |cx| if let Some(l) = layer(cx) { l.update(cx, f); });
}

/// Yes or Cancel, in today's dialog.
fn ask(cx: &mut App, q: Question, then: impl Fn(bool, &mut WinLayer, &mut Context<WinLayer>) + Clone + 'static) {
    crate::with_window(cx, move |window, cx| {
        let a = w::Ask { title: q.title.into(), message: q.body.into(), ok: q.ok.into(), danger: q.danger, ..Default::default() };
        w::ask_confirm(window, cx, a, move |yes, _, cx| { let then = then.clone(); answer(cx, move |l, cx| then(yes, l, cx)); });
    });
}

impl FileWin {
    /// Save's word now.
    pub fn word(&self) -> String { if self.doc.as_ref().is_some_and(|d| d.saving) { "Saving…".into() } else { self.save_label.clone() } }
    fn name(&self) -> String { base_name(&self.file) }
}

impl WinLayer {
    /// The text changed (a key, the driver). Redraws only when "not saved" goes on or off.
    pub(super) fn typed(&mut self, id: u32, cx: &mut Context<Self>) {
        let Some(wn) = self.find(id) else { return };
        if wn.text.is_none() { return; }
        let t = wn.value(cx);
        // Typed on after a save: its "Saved ✓" goes (review 15).
        let word = wn.save_label != "Save" && { wn.save_label = "Save".into(); true };
        let Some(d) = &mut wn.doc else { return };
        let turned = d.typed(&t);
        if d.dirty || turned { self.keep_soon(cx); }
        if turned || word { self.told(id, cx); }
    }

    // ─── Saving ───

    /// Save (its button, Ctrl+S). The text stays whatever comes of it.
    pub fn save(&mut self, id: u32, cx: &mut Context<Self>) {
        let Some(wn) = self.find(id) else { return };
        if wn.text.is_none() { return; }
        let t = wn.value(cx);
        let Some(s) = wn.doc.as_mut().and_then(|d| d.start(&t)) else { return };
        self.told(id, cx);
        self.send(id, s, cx);
    }

    fn send(&mut self, id: u32, s: Save, cx: &mut Context<Self>) {
        let Some(wn) = self.wins.iter().find(|w| w.id == id) else { return };
        let (project, file) = (wn.project.clone(), wn.file.clone());
        let Some(api) = crundi_shell::api(cx) else { return self.stepped(id, s, Step::Failed(Fault::Said("you are signed out".into())), cx) };
        let me = cx.entity().downgrade();
        crundi_shell::run(cx, move || { let r = doc::save(&Http { api: &api, project: &project, file: &file }, &s); (s, r) }, move |(s, r), cx| {
            let ended = r == Step::Failed(Fault::SignedOut);
            let _ = me.update(cx, |l, cx| l.stepped(id, s, r, cx));
            if ended { signed_out(cx); }
        });
    }

    /// What came of a save.
    pub(super) fn stepped(&mut self, id: u32, s: Save, r: Step, cx: &mut Context<Self>) {
        let Some(wn) = self.find(id) else { return };
        let (now, name) = (wn.value(cx), wn.name());
        let (project, file) = (wn.project.clone(), wn.file.clone());
        let Some(d) = &mut wn.doc else { return };
        match r {
            Step::Saved { rev } => {
                d.wrote(&s, rev, &now);
                let (more, turn) = (d.dirty, d.turn);
                // (Typed on meanwhile: still "Save".)
                wn.save_label = if more { "Save".into() } else { "Saved ✓".into() };
                wn.size = s.bytes() as i64;
                toast(cx, format!("Saved {name}"), w::Toast::Success);
                self.keep_soon(cx);
                // Its folder shows its new size; Git may have it as changed now.
                cx.defer(move |cx| {
                    for st in crate::files::store::stores_of(&project, cx) { st.update(cx, |f, cx| f.touched(&project, crundi_core::files::parent_of(&file), cx)); }
                    ask_git(id, cx);
                });
                // Closing: what was typed while it saved is saved too.
                if self.find(id).is_some_and(|w| w.close_after) { if more { self.save(id, cx) } else { return self.close(id, cx); } }
                else if self.find(id).is_some_and(|w| w.picture_after) { if more { self.save(id, cx) } else { cx.defer(move |cx| as_source(id, false, cx)); } }
                cx.spawn(async move |this: WeakEntity<WinLayer>, cx: &mut AsyncApp| {
                    cx.background_executor().timer(SAVED_FOR).await;
                    // Only its own word: a later save's is that one's to take away.
                    let _ = this.update(cx, |l, cx| if let Some(wn) = l.find(id).filter(|w| w.doc.as_ref().is_some_and(|d| d.turn == turn) && w.save_label != "Save") { wn.save_label = "Save".into(); l.told(id, cx); });
                }).detach();
            }
            Step::Ask(disk) => {
                ask(cx, doc::question(&name, &disk), move |yes, l, cx| {
                    let (mut s, disk) = (s.clone(), disk.clone());
                    if yes { s.agreed = Some(disk); return l.send(id, s, cx); }
                    let Some(wn) = l.find(id) else { return };
                    (wn.close_after, wn.picture_after) = (false, false);
                    let Some(d) = &mut wn.doc else { return };
                    let why = d.declined(&disk);
                    l.told(id, cx);
                    toast(cx, why.into(), w::Toast::Info);
                });
            }
            Step::Failed(f) => {
                let why = match f { Fault::Said(e) => e, Fault::SignedOut => "your sign-in ended".into() };
                d.refused(why.clone());
                (wn.close_after, wn.picture_after) = (false, false);
                toast(cx, format!("Save failed: {why}"), w::Toast::Error);
            }
        }
        self.told(id, cx);
    }

    // ─── Closing ───

    /// Close a window (Esc, its Close, the driver): text that is not saved is asked about first.
    pub fn ask_close(&mut self, id: u32, cx: &mut Context<Self>) {
        let Some(wn) = self.find(id) else { return };
        if !wn.dirty() { return self.close(id, cx); }
        let body = format!("{} has changes that are not saved.", wn.name());
        crate::with_window(cx, move |window, cx| w::ask_buttons_danger(window, cx, "Discard your changes?", &body, &["Save and close", "Discard", "Cancel"], 0, 2, Some(1), move |i, _, cx| answer(cx, move |l, cx| match i {
            0 => {
                let Some(wn) = l.find(id) else { return };
                if !wn.dirty() { return l.close(id, cx); }
                // (A save already on its way closes it when it is through.)
                wn.close_after = true;
                l.save(id, cx);
            }
            1 => l.close(id, cx),
            _ => {}
        })));
    }

    /// An SVG's picture again: its source's text that is not saved is asked about first.
    pub fn ask_picture(&mut self, id: u32, cx: &mut Context<Self>) {
        let Some(wn) = self.find(id) else { return };
        if !wn.dirty() { return cx.defer(move |cx| as_source(id, false, cx)); }
        let body = format!("{} has changes that are not saved.", wn.name());
        crate::with_window(cx, move |window, cx| w::ask_buttons_danger(window, cx, "Discard your changes?", &body, &["Save", "Discard", "Cancel"], 0, 2, Some(1), move |i, _, cx| answer(cx, move |l, cx| match i {
            0 => { if let Some(wn) = l.find(id) { wn.picture_after = true; } l.save(id, cx); }
            1 => { if let Some(d) = l.find(id).and_then(|w| w.doc.as_mut()) { d.dirty = false; } l.keep_soon(cx); cx.defer(move |cx| as_source(id, false, cx)); }
            _ => {}
        })));
    }

    // ─── Changed on disk ───

    /// Look at the file again: it is shown again.
    pub fn recheck(&mut self, id: u32, cx: &mut Context<Self>) {
        let Some(wn) = self.wins.iter().find(|w| w.id == id) else { return };
        let Some(d) = wn.doc.as_ref().filter(|d| !d.saving && wn.text.is_some()) else { return };
        let turn = d.turn;
        // A look that fails says nothing: the save looks again.
        self.look(id, cx, move |l, now, cx| if let Ok(now) = now { l.seen(id, now, turn, cx); });
    }

    pub(super) fn recheck_all(&mut self, cx: &mut Context<Self>) {
        for id in self.wins.iter().filter(|w| w.doc.is_some()).map(|w| w.id).collect::<Vec<_>>() { self.recheck(id, cx); }
    }

    fn look(&mut self, id: u32, cx: &mut Context<Self>, then: impl FnOnce(&mut WinLayer, Result<Disk, Fault>, &mut Context<WinLayer>) + 'static) {
        let Some((project, file)) = self.wins.iter().find(|w| w.id == id).map(|w| (w.project.clone(), w.file.clone())) else { return };
        let Some(api) = crundi_shell::api(cx) else { return };
        let me = cx.entity().downgrade();
        crundi_shell::run(cx, move || Http { api: &api, project: &project, file: &file }.read(), move |r, cx| {
            if r == Err(Fault::SignedOut) { return signed_out(cx); }
            let _ = me.update(cx, |l, cx| then(l, r, cx));
        });
    }

    pub(super) fn seen(&mut self, id: u32, now: Disk, turn: u64, cx: &mut Context<Self>) {
        let Some(d) = self.find(id).and_then(|w| w.doc.as_mut()) else { return };
        let (take, turned) = d.seen(now, turn);
        if let Some((content, rev)) = take { return self.take_in(id, content, rev, cx); }
        if turned { self.told(id, cx); }
    }

    /// The text on disk takes the editor's place; what was on show stays on show.
    fn take_in(&mut self, id: u32, content: String, rev: String, cx: &mut Context<Self>) {
        let Some(wn) = self.find(id) else { return };
        let (Some(d), Some(st)) = (&mut wn.doc, wn.text.clone()) else { return };
        let was = d.dirty;
        d.take(content, rev);
        let (text, turn) = (d.text().to_string(), d.turn);
        if was { self.keep_soon(cx); }
        self.told(id, cx);
        let me = cx.entity().downgrade();
        crate::with_window(cx, move |window, cx| {
            // Taken in again meanwhile: that one's text is the newer.
            if !me.read_with(cx, |l, _| l.wins.iter().any(|w| w.id == id && w.doc.as_ref().is_some_and(|d| d.turn == turn))).unwrap_or(false) { return; }
            st.update(cx, |st, cx| {
                let (at, caret) = (st.scroll_offset(), st.cursor_position());
                // The caret back where it was, only in an editor that had the keys: putting it there gives them
                // (review 1), and the next words meant for the chat would go into the file.
                let had = st.focus_handle(cx).is_focused(window);
                st.set_value(text, window, cx);
                if had { st.set_cursor_position(caret, window, cx); }
                st.set_scroll_offset(at, cx);
            });
        });
    }

    /// "Read it again": the text on disk in place of what was typed, asked first.
    pub fn ask_read_again(&mut self, id: u32, cx: &mut Context<Self>) {
        let Some(wn) = self.find(id) else { return };
        // Nothing typed: it is only read again.
        if !wn.dirty() && !wn.doc.as_ref().is_some_and(|d| d.gone || d.changed) { return cx.defer(move |cx| super::read(id, cx)); }
        let body = format!("The text on disk takes the place of yours in {}.", wn.name());
        ask(cx, Question { title: "Discard your changes?".into(), body, ok: "Discard", danger: true }, move |yes, l, cx| {
            if !yes { return; }
            // The text goes only once the other one is here.
            l.look(id, cx, move |l, now, cx| match now {
                Ok(Disk::Is { content, rev }) => l.take_in(id, content, rev, cx),
                Ok(Disk::Gone) => { if let Some(d) = l.find(id).and_then(|w| w.doc.as_mut()) { (d.gone, d.changed) = (true, false); } l.told(id, cx); }
                Ok(Disk::TooLarge { .. }) => toast(cx, "It is larger than 1 MB.".into(), w::Toast::Error),
                Err(Fault::Said(e)) => toast(cx, format!("Error: {e}"), w::Toast::Error),
                Err(Fault::SignedOut) => {}
            });
        });
    }

    /// "Keep mine": no more is said of it until the file is looked at again (a save asks all the same).
    pub fn keep_mine(&mut self, id: u32, cx: &mut Context<Self>) {
        if let Some(d) = self.find(id).and_then(|w| w.doc.as_mut()) { d.changed = false; self.told(id, cx); }
    }

    /// What is said over the text: gone, changed on disk, not saved and why, read only here.
    pub fn bands(&self, wn: &FileWin, me: &Entity<WinLayer>) -> Vec<AnyElement> {
        let (Some(d), id) = (&wn.doc, wn.id) else { return vec![] };
        let act = |k: &'static str, label: &'static str, main: bool, off: bool, f: fn(&mut WinLayer, u32, &mut Context<WinLayer>)| {
            let me = me.clone();
            w::disabled(w::small_button(k, label, None, if main { w::Kind::Default } else { w::Kind::Ghost }), off).on_click(move |_, _, cx| me.update(cx, |l, cx| f(l, id, cx)))
        };
        let band = |k: &'static str, tone: &'static str, words: String| w::foot_band(k, Ico::AlertCircle, words).slim().tone(tone);
        let mut out = vec![];
        if d.gone {
            out.push(band("gone", "warn", format!("{} is no longer on disk", wn.name()))
                .action(act("win-put-back", "Save to put it back", true, !d.can_save(), |l, id, cx| l.save(id, cx)))
                .action(act("win-gone-x", "Close", false, false, |l, id, cx| l.ask_close(id, cx))).into_any_element());
        } else if d.changed {
            out.push(band("changed", "warn", "It changed on disk since you opened it".into())
                .action(act("win-reread", "Read it again", true, false, |l, id, cx| l.ask_read_again(id, cx)))
                .action(act("win-mine", "Keep mine", false, false, |l, id, cx| l.keep_mine(id, cx))).into_any_element());
        }
        if !d.failed.is_empty() { out.push(band("failed", "bad", format!("Not saved: {}", d.failed)).action(act("win-again", "Try again", true, !d.can_save(), |l, id, cx| l.save(id, cx))).into_any_element()); }
        // Read only here (1e): said, nothing to press.
        if let Some(lock) = d.locked() { out.push(band("locked", "", lock.words().into()).into_any_element()); }
        out
    }

    // ─── Kept over a restart ───

    /// What is to be kept now: the texts not saved, and those not open again yet.
    fn unsaved(&self, cx: &App) -> Vec<Kept> {
        let open = self.wins.iter().filter_map(|w| {
            // A kept text on its way into its editor is still kept (review 9).
            if w.text.is_none() { return w.pending.clone(); }
            let d = w.doc.as_ref().filter(|_| w.dirty())?;
            Some(Kept { project: w.project.clone(), path: w.file.clone(), source: w.source, disk: d.disk.clone(), rev: d.rev.clone(), text: w.value(cx) })
        });
        self.keep.waiting.iter().cloned().chain(open).collect()
    }

    /// At most twice a second while something is typed, off the UI thread.
    pub(super) fn keep_soon(&mut self, cx: &mut Context<Self>) {
        if self.keep.due || self.keep.who.is_empty() { return; }
        self.keep.due = true;
        cx.spawn(async move |this: WeakEntity<WinLayer>, cx: &mut AsyncApp| {
            cx.background_executor().timer(KEEP_EVERY).await;
            let _ = this.update(cx, |l, cx| {
                if !std::mem::take(&mut l.keep.due) { return; }
                if !l.read_kept() { return; }
                let list = l.unsaved(cx);
                l.keep.turn += 1;
                let (at, who, turn) = (l.keep.at.clone(), l.keep.who.clone(), l.keep.turn);
                let names: Vec<String> = list.iter().map(|k| base_name(&k.path)).collect();
                let me = cx.entity().downgrade();
                crundi_shell::run(cx, move || kept::save(&at, &who, &list, turn), move |r, cx| {
                    if let Err(e) = &r { log::warn!("files: unsaved text not kept: {e}") }
                    let _ = me.update(cx, |l, _| l.keep.lost = if r.is_ok() { vec![] } else { names });
                });
            });
        }).detach();
    }

    /// At once: the app closes, or the person signs out.
    /// True when it is kept; else `keep.lost` names what is not.
    pub fn keep_now(&mut self, cx: &mut Context<Self>) -> bool {
        if self.keep.who.is_empty() { return true; }
        self.keep.due = false;
        let list = self.unsaved(cx);
        self.keep.lost.clear();
        let r = if self.read_kept() {
            self.keep.turn += 1;
            kept::save(&self.keep.at, &self.keep.who, &list, self.keep.turn)
        } else { Err(std::io::Error::other("the kept file could not be read")) };
        if let Err(e) = r {
            log::warn!("files: unsaved text not kept: {e}");
            // (Nothing to keep, nothing lost.)
            self.keep.lost = list.iter().map(|k| base_name(&k.path)).collect();
        }
        self.keep.lost.is_empty()
    }

    /// The kept file read, if it could not be at sign-in: false while it still cannot be (nothing is written then).
    fn read_kept(&mut self) -> bool {
        if !self.keep.unread { return true; }
        match self.load_kept() {
            Ok(list) => { self.keep.unread = false; self.keep.waiting.extend(list); true }
            Err(_) => false,
        }
    }

    /// His texts, and an older client's for this server when he is its owner (review 4).
    fn load_kept(&self) -> std::io::Result<Vec<Kept>> {
        let legacy = self.keep.who.split_once('\n').filter(|(_, who)| *who == "owner").map(|(base, _)| base.to_string());
        kept::load_for(&self.keep.at, &self.keep.who, legacy.as_deref())
    }

    /// Somebody signed in. The same person: the windows are as they were. Another, or another server: theirs are kept
    /// for them and close here.
    pub fn signed_in(&mut self, cx: &mut Context<Self>) {
        // Whose: the server and who really signed in (review 4: never the last saved name).
        let who = crundi_shell::stores(cx).session.read(cx).person();
        if who.is_empty() { return; }
        self.belongs_to(who, cx);
    }

    pub(super) fn belongs_to(&mut self, who: String, cx: &mut Context<Self>) {
        if self.keep.who == who { return; }
        self.keep_now(cx);
        if !self.keep.who.is_empty() {
            self.wins.clear();
            self.at.clear();
            (self.arrange, self.grab, self.zone) = (false, None, None);
            cx.emit(super::Said::Tabs { show: false });
            cx.notify();
        }
        self.keep.who = who;
        self.keep.lost.clear();
        match self.load_kept() {
            Ok(list) => (self.keep.waiting, self.keep.unread) = (list, false),
            Err(e) => { log::warn!("files: the kept texts could not be read: {e}"); (self.keep.waiting, self.keep.unread) = (vec![], true); }
        }
    }

    /// The text kept for a file, for the window that opens it.
    /// (`root`: the project's folder, for a text kept under a path from it.)
    pub(super) fn take_kept(&mut self, project: &str, file: &str, root: &str) -> Option<Kept> {
        let i = self.keep.waiting.iter().position(|k| k.project == project && crundi_core::files::same(&super::open::full_path(root, &k.path), file))?;
        Some(self.keep.waiting.remove(i))
    }

    /// A project was opened: its files that were not saved are open again. (Each stays kept until its window is there.)
    pub fn reopen(&mut self, project: &str, cx: &mut Context<Self>) {
        let mine: Vec<Kept> = self.keep.waiting.iter().filter(|k| k.project == project).cloned().collect();
        let Some(api) = crundi_shell::api(cx).filter(|_| !mine.is_empty()) else { return };
        let me = cx.entity().downgrade();
        crundi_shell::run(cx, move || mine.into_iter().map(|k| { let r = Http { api: &api, project: &k.project, file: &k.path }.read(); (k, r) }).collect::<Vec<_>>(), move |found, cx| {
            if found.iter().any(|(_, r)| *r == Err(Fault::SignedOut)) { return signed_out(cx); }
            let mut names = vec![];
            for (k, now) in found {
                // Opened by hand meanwhile: it came with its text.
                let Some(k) = me.update(cx, |l, _| l.take_kept(&k.project, &k.path, "")).ok().flatten() else { continue };
                if back(k.clone(), now, cx) { names.push(base_name(&k.path)); }
            }
            // The kept list as it is now, without a file that holds its text already.
            let _ = me.update(cx, |l, cx| l.keep_soon(cx));
            if !names.is_empty() { toast(cx, kept::said(&names), w::Toast::Info); }
        });
    }
}

/// Open a kept text again, in a tab of Files, over what a look at its file found. False: the file holds it by now.
fn back(k: Kept, now: Result<Disk, Fault>, cx: &mut App) -> bool {
    let was = || Doc::new(k.disk.clone(), k.rev.clone());
    let doc = match now {
        Ok(Disk::Is { content, rev }) => { let d = Doc::new(content, rev); if d.text() == k.text { return false; } d }
        Ok(Disk::Gone) => { let mut d = was(); d.gone = true; d }
        Ok(Disk::TooLarge { .. }) => { let mut d = was(); d.changed = true; d }
        // Not known now: a save looks for itself.
        Err(_) => was(),
    };
    let (project, path, source) = (k.project.clone(), k.path.clone(), k.source);
    show_editor(Host::Tab, &project, &path, source, doc, Some(k), false, cx);
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    // (gpui's own `test`, from `super::*`, would take its place.)
    use core::prelude::v1::test;
    use gpui::{TestAppContext, VisualTestContext};
    use std::{cell::Cell, rc::Rc};

    struct Root { layer: AnyView, asks: AnyView }
    impl Render for Root {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size_full().child(self.layer.clone()).child(self.asks.clone()) }
    }

    /// A window with the layer in it; what is kept goes to a file of the test's own.
    fn start<'a>(name: &str, cx: &'a mut TestAppContext) -> (Entity<WinLayer>, PathBuf, &'a mut VisualTestContext) {
        let at = std::env::temp_dir().join(format!("crundi-wins-{name}-{}", std::process::id())).join("kept.json");
        let _ = std::fs::remove_dir_all(at.parent().unwrap());
        let l = cx.update(|cx| {
            gpui_component::init(cx);
            crundi_theme::init(cx);
            w::init(cx);
            crundi_shell::init(cx);
            super::super::init(cx);
            layer(cx).unwrap()
        });
        l.update(cx, |l, _| { l.keep.at = at.clone(); l.keep.who = "me".into(); });
        let l2 = l.clone();
        let (_, cx) = cx.add_window_view(move |_, cx| Root { layer: l2.into(), asks: w::ask_layer(cx) });
        cx.update(|window, _| window.activate_window());
        cx.run_until_parked();
        (l, at, cx)
    }

    fn edit(file: &str, disk: &str, typed: Option<&str>, l: &Entity<WinLayer>, cx: &mut VisualTestContext) -> u32 {
        cx.update(|_, cx| show_editor(Host::Win, "p", file, false, Doc::new(disk.into(), "r1".into()), None, true, cx));
        cx.run_until_parked();
        let id = l.read_with(cx, |l, _| l.front_id().unwrap());
        if let Some(t) = typed { cx.update(|window, cx| l.update(cx, |l, cx| l.set_text(id, t, window, cx))); cx.run_until_parked(); }
        id
    }
    fn text(l: &Entity<WinLayer>, id: u32, cx: &mut VisualTestContext) -> Option<String> { l.read_with(cx, |l, cx| l.wins.iter().find(|w| w.id == id).map(|w| w.value(cx))) }
    fn asked(cx: &mut VisualTestContext) -> String { cx.update(|_, cx| w::ask_props(cx)["title"].as_str().unwrap_or("").to_string()) }
    fn pick(b: &str, cx: &mut VisualTestContext) { assert!(cx.update(|window, cx| w::ask_pick(b, window, cx)), "no {b}"); cx.run_until_parked(); }
    fn yes(ok: bool, cx: &mut VisualTestContext) { assert!(cx.update(|window, cx| w::ask_answer(ok, None, window, cx)), "nothing asked"); cx.run_until_parked(); }
    fn close(l: &Entity<WinLayer>, id: u32, cx: &mut VisualTestContext) { cx.update(|_, cx| l.update(cx, |l, cx| l.ask_close(id, cx))); cx.run_until_parked(); }
    fn begin(l: &Entity<WinLayer>, id: u32, cx: &mut VisualTestContext) -> Save {
        l.update(cx, |l, cx| { let wn = l.find(id).unwrap(); let t = wn.value(cx); wn.doc.as_mut().unwrap().start(&t).unwrap() })
    }
    fn came(l: &Entity<WinLayer>, id: u32, s: &Save, r: Step, cx: &mut VisualTestContext) { cx.update(|_, cx| l.update(cx, |l, cx| l.stepped(id, s.clone(), r, cx))); cx.run_until_parked(); }

    #[gpui::test]
    fn closing_asks_only_while_something_is_not_saved(cx: &mut TestAppContext) {
        let (l, _, cx) = start("close", cx);
        let a = edit("a.md", "one\n", None, &l, cx);
        close(&l, a, cx);
        assert_eq!((text(&l, a, cx), asked(cx)), (None, String::new()), "nothing typed: closed, nothing asked");

        let b = edit("b.md", "one\n", Some("two\n"), &l, cx);
        close(&l, b, cx);
        assert_eq!(asked(cx), "Discard your changes?");
        pick("Cancel", cx);
        assert_eq!(text(&l, b, cx).as_deref(), Some("two\n"), "Cancel keeps the window and its text");
        close(&l, b, cx);
        pick("Discard", cx);
        assert_eq!(text(&l, b, cx), None);

        // Typed back to what is on disk: nothing to ask.
        let c = edit("c.md", "one\n", Some("two\n"), &l, cx);
        cx.update(|window, cx| l.update(cx, |l, cx| l.set_text(c, "one\n", window, cx)));
        close(&l, c, cx);
        assert_eq!((text(&l, c, cx), asked(cx)), (None, String::new()));
    }

    #[gpui::test]
    fn esc_asks_too(cx: &mut TestAppContext) {
        let (l, _, cx) = start("esc", cx);
        // Signed in to a server that is not there.
        cx.update(|_, cx| crundi_shell::stores(cx).session.update(cx, |s, _| s.api = Some(crundi_core::api::Api::new("http://127.0.0.1:1", crundi_core::api::Tokens { access: String::new(), refresh: String::new(), expires_at: std::time::Instant::now() + Duration::from_secs(3600) }, |_| {}))));
        let id = edit("a.md", "one\n", Some("two\n"), &l, cx);
        cx.simulate_keystrokes("escape");
        assert_eq!((asked(cx).as_str(), text(&l, id, cx).as_deref()), ("Discard your changes?", Some("two\n")));
        // Esc again is the dialog's: it answers Cancel.
        cx.simulate_keystrokes("escape");
        assert_eq!((asked(cx).as_str(), text(&l, id, cx).as_deref()), ("", Some("two\n")));
        // A save that cannot reach the server keeps the text.
        cx.simulate_keystrokes("ctrl-s");
        assert!(l.read_with(cx, |l, _| { let d = l.wins[0].doc.as_ref().unwrap(); d.dirty && !d.saving && !d.failed.is_empty() }));
        cx.update(|window, cx| l.update(cx, |l, cx| l.set_text(id, "one\n", window, cx)));
        cx.simulate_keystrokes("escape");
        assert_eq!(text(&l, id, cx), None, "nothing to save: closed");
    }

    #[gpui::test]
    fn save_and_close_closes_only_once_it_is_saved(cx: &mut TestAppContext) {
        let (l, _, cx) = start("saveclose", cx);
        let id = edit("a.md", "one\n", Some("two\n"), &l, cx);
        close(&l, id, cx);
        // Signed out here, so the save fails: the window and its text stay, and it says why.
        pick("Save and close", cx);
        assert_eq!(text(&l, id, cx).as_deref(), Some("two\n"));
        assert!(l.read_with(cx, |l, _| { let w = &l.wins[0]; w.dirty() && !w.close_after && !w.doc.as_ref().unwrap().failed.is_empty() }));

        let s = begin(&l, id, cx);
        l.update(cx, |l, _| l.find(id).unwrap().close_after = true);
        came(&l, id, &s, Step::Saved { rev: "r2".into() }, cx);
        assert_eq!(text(&l, id, cx), None);
    }

    #[gpui::test]
    fn a_newer_file_is_asked_about(cx: &mut TestAppContext) {
        let (l, _, cx) = start("newer", cx);
        let id = edit("a.md", "one\n", Some("mine\n"), &l, cx);
        let s = begin(&l, id, cx);
        came(&l, id, &s, Step::Ask(Disk::Is { content: "theirs\n".into(), rev: "r2".into() }), cx);
        assert_eq!(asked(cx), "Save over a newer a.md?");
        yes(false, cx);
        assert_eq!(text(&l, id, cx).as_deref(), Some("mine\n"));
        assert!(l.read_with(cx, |l, _| { let d = l.wins[0].doc.as_ref().unwrap(); d.dirty && !d.saving && d.changed }));
    }

    #[gpui::test]
    fn a_look_takes_in_or_says_or_does_nothing(cx: &mut TestAppContext) {
        let (l, _, cx) = start("look", cx);
        let id = edit("a.md", "one\n", None, &l, cx);
        let n = Rc::new(Cell::new(0));
        let n2 = n.clone();
        let _s = cx.update(|_, cx| cx.observe(&l, move |_, _| n2.set(n2.get() + 1)));
        let look = |c: &str, r: &str, late: bool, cx: &mut VisualTestContext| {
            cx.update(|_, cx| l.update(cx, |l, cx| { let t = l.wins[0].doc.as_ref().unwrap().turn - late as u64; l.seen(id, Disk::Is { content: c.into(), rev: r.into() }, t, cx) }));
            cx.run_until_parked();
        };
        look("one\n", "r1", false, cx);
        assert_eq!(n.get(), 0, "the same file notifies nobody");
        look("two\n", "r2", false, cx);
        assert_eq!(text(&l, id, cx).as_deref(), Some("two\n"), "nothing typed: taken in");
        look("one\n", "r1", true, cx);
        assert_eq!(text(&l, id, cx).as_deref(), Some("two\n"), "an answer asked for before that is late");
        cx.update(|window, cx| l.update(cx, |l, cx| l.set_text(id, "mine\n", window, cx)));
        look("three\n", "r3", false, cx);
        assert_eq!(text(&l, id, cx).as_deref(), Some("mine\n"), "typed: said over the text, which stays");
        assert!(l.read_with(cx, |l, _| l.wins[0].doc.as_ref().unwrap().changed));
    }

    fn doc_of(l: &Entity<WinLayer>, id: u32, cx: &mut VisualTestContext) -> Doc { l.read_with(cx, |l, _| l.wins.iter().find(|w| w.id == id).unwrap().doc.clone().unwrap()) }
    fn word(l: &Entity<WinLayer>, id: u32, cx: &mut VisualTestContext) -> String { l.read_with(cx, |l, _| l.wins.iter().find(|w| w.id == id).unwrap().word()) }
    fn project_at(root: &str, cx: &mut VisualTestContext) {
        cx.update(|_, cx| crundi_shell::stores(cx).projects.update(cx, |p, cx| p.set_projects(vec![serde_json::json!({ "alias": "p", "path": root })], cx)));
    }

    /// Review 1: a file taken in again (changed on disk, nothing typed) leaves the keys where they were.
    #[gpui::test]
    fn taking_in_leaves_the_keys_where_they_are(cx: &mut TestAppContext) {
        let (l, _, cx) = start("keys", cx);
        let id = edit("a.md", "one\n", None, &l, cx);
        let st = l.read_with(cx, |l, _| l.wins[0].text.clone().unwrap());
        assert!(cx.update(|window, cx| st.read(cx).focus_handle(cx).is_focused(window)), "opened: it has them");
        cx.update(|window, cx| window.blur(cx));
        let t = doc_of(&l, id, cx).turn;
        cx.update(|_, cx| l.update(cx, |l, cx| l.seen(id, Disk::Is { content: "two\n".into(), rev: "r2".into() }, t, cx)));
        cx.run_until_parked();
        assert_eq!(text(&l, id, cx).as_deref(), Some("two\n"));
        assert!(!cx.update(|window, cx| st.read(cx).focus_handle(cx).is_focused(window)), "the keys did not jump into the file");
    }

    /// Review 5: a file is one window by its path from the project's folder, or the whole one.
    #[gpui::test]
    fn one_file_one_window(cx: &mut TestAppContext) {
        let (l, _, cx) = start("one", cx);
        project_at("/home/p/site", cx);
        edit("docs/a.md", "one\n", None, &l, cx);
        assert_eq!(l.read_with(cx, |l, _| l.wins[0].file.clone()), "/home/p/site/docs/a.md");
        assert!(l.read_with(cx, |l, _| l.file_id("p", "/home/p/site/docs/a.md").is_some() && l.file_id("p", "\\home\\p\\site\\docs\\a.md").is_some()));
        assert_eq!(full_path_of("/home/p/site", "/x/b.md"), "/x/b.md");
    }
    fn full_path_of(root: &str, f: &str) -> String { super::super::open::full_path(root, f) }

    /// Review 9: a kept text on its way into its editor is still kept. Review 10: one that is what the file holds is
    /// not said to come back.
    #[gpui::test]
    fn a_kept_text_is_kept_until_its_editor_has_it(cx: &mut TestAppContext) {
        let (l, _, cx) = start("pending", cx);
        let k = Kept { project: "p".into(), path: "a.md".into(), source: false, disk: "one\n".into(), rev: "r1".into(), text: "mine\n".into() };
        let (back, kept) = cx.update(|_, cx| {
            let back = show_editor(Host::Win, "p", "a.md", false, Doc::new("one\n".into(), "r1".into()), Some(k.clone()), false, cx);
            (back, l.read(cx).unsaved(cx))
        });
        assert!(back);
        assert_eq!(kept, [k.clone()], "before the editor is made");
        cx.run_until_parked();
        assert_eq!(l.read_with(cx, |l, cx| l.unsaved(cx)).len(), 1, "and after, from the editor");
        assert!(!cx.update(|_, cx| show_editor(Host::Win, "p", "b.md", false, Doc::new("mine\n".into(), "r".into()), Some(Kept { path: "b.md".into(), ..k.clone() }), false, cx)), "what the file holds by now");
    }

    /// Review 15: typing takes "Saved ✓" away; a first save's timer leaves the second's word alone.
    #[gpui::test]
    fn saved_is_said_only_while_it_is_so(cx: &mut TestAppContext) {
        let (l, _, cx) = start("word", cx);
        let id = edit("a.md", "one\n", Some("two\n"), &l, cx);
        let s = begin(&l, id, cx);
        came(&l, id, &s, Step::Saved { rev: "r2".into() }, cx);
        assert_eq!(word(&l, id, cx), "Saved ✓");
        cx.update(|window, cx| l.update(cx, |l, cx| l.set_text(id, "three\n", window, cx)));
        assert_eq!(word(&l, id, cx), "Save", "typed on");
        cx.executor().advance_clock(Duration::from_millis(1000));
        let s = begin(&l, id, cx);
        came(&l, id, &s, Step::Saved { rev: "r3".into() }, cx);
        cx.executor().advance_clock(Duration::from_millis(600));
        cx.run_until_parked();
        assert_eq!(word(&l, id, cx), "Saved ✓", "the first save's timer is not the second's");
        cx.executor().advance_clock(Duration::from_millis(1000));
        cx.run_until_parked();
        assert_eq!(word(&l, id, cx), "Save");
    }

    /// Review 18 and 1f: deleted, a window with text not saved says so and the others close; moved, they follow.
    #[gpui::test]
    fn a_delete_and_a_move_in_files(cx: &mut TestAppContext) {
        let (l, _, cx) = start("moved", cx);
        project_at("/p", cx);
        let a = edit("/p/d/a.md", "one\n", Some("mine\n"), &l, cx);
        let b = edit("/p/d/b.md", "one\n", None, &l, cx);
        let c = edit("/p/c.md", "one\n", None, &l, cx);
        assert_eq!(cx.update(|_, cx| super::super::unsaved_under("p", &["/p/d".into()], cx)), ["a.md"]);
        cx.update(|_, cx| super::super::follow("p", "/p/d", "/p/e", cx));
        assert_eq!(l.read_with(cx, |l, _| l.wins.iter().map(|w| w.file.clone()).collect::<Vec<_>>()), ["/p/e/a.md", "/p/e/b.md", "/p/c.md"]);
        cx.update(|_, cx| super::super::deleted("p", &["/p/e".into()], cx));
        assert_eq!((text(&l, a, cx).as_deref(), text(&l, b, cx), text(&l, c, cx).is_some()), (Some("mine\n"), None, true));
        assert!(doc_of(&l, a, cx).gone);
    }

    /// 1e: a file read only here: its editor takes no typing, Save is never there, the band says why.
    #[gpui::test]
    fn a_file_read_only_here(cx: &mut TestAppContext) {
        let (l, _, cx) = start("ro", cx);
        let id = edit("a.md", "caf\u{fffd}\n", None, &l, cx);
        let st = l.read_with(cx, |l, _| l.wins[0].text.clone().unwrap());
        assert!(!cx.update(|_, cx| st.read(cx).is_editable()));
        assert_eq!((doc_of(&l, id, cx).locked(), doc_of(&l, id, cx).can_save()), (Some(doc::Lock::NotUtf8), false));
        project_at("/p", cx);
        let out = edit("/elsewhere/b.md", "b\n", None, &l, cx);
        assert_eq!(doc_of(&l, out, cx).locked(), Some(doc::Lock::Outside));
    }

    /// 1d: what could not be kept is named for the question at quit; what was kept, nothing.
    #[gpui::test]
    fn what_is_not_kept_is_said(cx: &mut TestAppContext) {
        let (l, at, cx) = start("lost", cx);
        edit("a.md", "one\n", Some("mine\n"), &l, cx);
        assert!(l.update(cx, |l, cx| l.keep_now(cx)));
        assert_eq!(lost_words(&l.read_with(cx, |l, _| l.keep.lost.clone())), None);
        // The kept file's place is a folder now: it cannot be written.
        let _ = std::fs::remove_file(&at);
        std::fs::create_dir_all(&at).unwrap();
        assert!(!l.update(cx, |l, cx| l.keep_now(cx)));
        assert_eq!(lost_words(&l.read_with(cx, |l, _| l.keep.lost.clone())).as_deref(), Some("a.md could not be saved: its changes would be lost."));
        assert_eq!(lost_words(&["a".into(), "b".into(), "c".into()]).as_deref(), Some("a and 2 more files could not be saved: their changes would be lost."));
        let _ = std::fs::remove_dir_all(at.parent().unwrap());
    }

    /// Review 4: whose the texts are is the session's person (the server and who signed in), never a saved name.
    #[gpui::test]
    fn the_texts_are_the_persons(cx: &mut TestAppContext) {
        let (l, _, cx) = start("person", cx);
        let api = crundi_core::api::Api::new("http://127.0.0.1:1", crundi_core::api::Tokens { access: String::new(), refresh: String::new(), expires_at: std::time::Instant::now() + Duration::from_secs(3600) }, |_| {});
        cx.update(|_, cx| crundi_shell::stores(cx).session.update(cx, |s, _| { s.api = Some(api); s.who = "collab:Ann".into(); s.username = "farhan".into(); }));
        l.update(cx, |l, cx| l.signed_in(cx));
        assert_eq!(l.read_with(cx, |l, _| l.keep.who.clone()), "http://127.0.0.1:1\ncollab:Ann");
    }

    /// Review 20: Esc with a menu open over a window closes the menu, not the window.
    #[gpui::test]
    fn esc_with_a_menu_open_closes_the_menu(cx: &mut TestAppContext) {
        let (l, _, cx) = start("menu", cx);
        let api = crundi_core::api::Api::new("http://127.0.0.1:1", crundi_core::api::Tokens { access: String::new(), refresh: String::new(), expires_at: std::time::Instant::now() + Duration::from_secs(3600) }, |_| {});
        cx.update(|_, cx| crundi_shell::stores(cx).session.update(cx, |s, _| s.api = Some(api)));
        let id = edit("a.md", "one\n", None, &l, cx);
        cx.update(|_, cx| w::menu_at(cx, point(px(10.), px(10.)), vec![w::MenuEntry::new("x", "X")], |_, _, _| {}));
        cx.run_until_parked();
        cx.simulate_keystrokes("escape");
        assert!(cx.update(|_, cx| w::menu_props(cx).is_null()), "the menu closed");
        assert_eq!(text(&l, id, cx).as_deref(), Some("one\n"), "the window stays");
    }

    #[gpui::test]
    fn text_is_kept_and_comes_back(cx: &mut TestAppContext) {
        let (l, at, cx) = start("kept", cx);
        let id = edit("a.md", "one\r\n", Some("mine\n"), &l, cx);
        assert!(kept::load(&at, "me").unwrap().is_empty(), "not at every key");
        l.update(cx, |l, cx| l.keep_now(cx));
        let k = kept::load(&at, "me").unwrap();
        assert_eq!((k.len(), k[0].text.as_str(), k[0].disk.as_str()), (1, "mine\n", "one\r\n"));

        // Somebody else signs in: not shown the text, which is still kept.
        l.update(cx, |l, cx| l.belongs_to("other".into(), cx));
        assert_eq!(text(&l, id, cx), None);
        l.update(cx, |l, cx| l.belongs_to("me".into(), cx));
        let k = l.update(cx, |l, _| l.take_kept("p", "a.md", "")).expect("kept");

        // Over the same file it is only not saved; over another one that is said too.
        for (disk, changed) in [("one\r\n", false), ("theirs\r\n", true)] {
            cx.update(|_, cx| assert!(back(k.clone(), Ok(Disk::Is { content: disk.into(), rev: "r2".into() }), cx)));
            cx.run_until_parked();
            let id = l.read_with(cx, |l, _| l.at("p").unwrap());
            assert_eq!(text(&l, id, cx).as_deref(), Some("mine\n"));
            assert_eq!(l.read_with(cx, |l, _| { let d = l.wins.last().unwrap().doc.as_ref().unwrap(); (d.dirty, d.changed) }), (true, changed));
            l.update(cx, |l, cx| l.close(id, cx));
        }
        assert!(!cx.update(|_, cx| back(k.clone(), Ok(Disk::Is { content: "mine\n".into(), rev: "r3".into() }), cx)), "the file holds it by now");

        // Discarded and nothing else open: nothing is kept any more.
        l.update(cx, |l, cx| l.keep_now(cx));
        assert!(!at.exists());
        let _ = std::fs::remove_dir_all(at.parent().unwrap());
    }
}
