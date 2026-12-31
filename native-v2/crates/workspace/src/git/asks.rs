//! Git's acts, and their questions (G16; the web's `doAct` and the flows after
//! it, app/vendor/crundi-git.js).
//!
//! - One path for every act (`run`): do it; when the server says that it loses
//!   work it answers with a preview and a token, and only a yes to that
//!   question, in the server's own words, does it. What changed since asks
//!   again in the same dialog.
//! - An act whose question holds a choice (Reset's three modes, "On origin
//!   too") asks for the preview first (`choose`), and again for each choice.
//! - A dialog (`Sheet`) is one view for all of them: what is said, the fields,
//!   the answers. A question starts on Cancel, a form in its first field. Esc
//!   and a press outside close it, but not while it works.
//! - What failed is given to whoever shows it (`At::failed`); with nobody there
//!   it is said here, with git's own words and its way on where the web has one.
//! - An answer that comes after the person went to another project or repository
//!   opens nothing over that one (`At::here`); how an act ended is then said
//!   with the name of where it was.

use super::{
    acts::{plural, Do, Now},
    graph::Says,
    sizes as S,
    store::{online, Ask, Fail, GitStore, Kind, News, Refs},
};
use crundi_core::git_graph::GraphRow;
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::FocusTrapElement as _;
use serde_json::{json, Value};
use std::{cell::RefCell, collections::{HashMap, HashSet}, rc::Rc};

/// Where an act is done, and who hears of it.
#[derive(Clone)]
pub struct At {
    pub store: Entity<GitStore>,
    pub repo: String,
    /// What was pressed: a list an act opens stands under it.
    pub place: Bounds<Pixels>,
    /// What another screen does (a comparison, a file's history, the conflicts).
    pub pass: Rc<dyn Fn(Says, &mut Window, &mut App)>,
    /// Shows a failure (the band over the changes); nobody: it is said here.
    pub failed: Option<Rc<dyn Fn(Failure, &mut App)>>,
    /// Whether the screen it was asked from still shows this repository. (Its project is compared here.)
    pub shows: Rc<dyn Fn(&App) -> bool>,
    /// What stands under the bar of a screen that has the whole width (the bands: `.gt-bands`).
    pub under: Option<AnyView>,
}

impl At {
    pub fn now(&self, cx: &App) -> Now { Now::of(self.store.read(cx), &self.repo) }
    fn pass(&self, s: Says, cx: &mut App) { let p = self.pass.clone(); crate::with_window(cx, move |window, cx| p(s, window, cx)); }
    fn same_project(&self, cx: &App) -> bool { super::seen::project_shown(&self.store.read(cx).project, cx) }
    /// What is asked here is still what is on show.
    pub fn here(&self, cx: &App) -> bool { self.same_project(cx) && (self.shows)(cx) }
    /// Its project, and its repository when it is not the project's own.
    fn name(&self, cx: &App) -> String {
        let s = self.store.read(cx);
        let repo = if self.repo.is_empty() { "" } else { s.repo(&self.repo).map_or(self.repo.as_str(), |r| &r.name) };
        [s.project.as_str(), repo].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(", ")
    }
    /// How something ended, with where that was when something else is on show.
    fn says(&self, words: String, cx: &App) -> String { if self.here(cx) { words } else { format!("{}: {words}", self.name(cx)) } }
    /// The person went elsewhere before `what` was done: that is said, and it is not done.
    fn left(&self, what: &str, cx: &mut App) -> bool {
        if self.here(cx) { return false; }
        crate::toast(cx, format!("{} was not done: {} is no longer on show", what.trim_end_matches(['?', '…']), self.name(cx)), w::Toast::Info);
        true
    }
}

/// An act in words (the web's ACT_WORDS).
pub fn act_words(act: &str) -> &str {
    match act {
        "push" => "Push", "pull" => "Pull", "fetch" => "Fetch", "merge" => "Merge", "rebase" => "Rebase", "cherry-pick" => "Cherry-pick", "revert" => "Revert", "reset" => "Reset", "checkout" => "Check out",
        "discard" => "Discard", "abort" => "Abort", "skip" => "Skip", "stash-save" => "Stash", "stash-apply" => "Apply the stash", "stash-pop" => "Pop the stash", "stash-drop" => "Drop the stash",
        "stash-branch" => "New branch from the stash", "branch-create" => "New branch", "branch-delete" => "Delete the branch", "branch-rename" => "Rename", "upstream" => "Upstream", "tag-create" => "New tag",
        "commit" => "Commit", "amend" => "Amend", "stage" => "Stage", "unstage" => "Unstage", "lines" => "The chosen lines", "resolve" => "Mark resolved", "unresolve" => "Put the conflict back", "continue" => "Continue",
        "tag-push" => "Push the tag", "tag-delete" => "Delete the tag", "remote-branch-delete" => "Delete on the remote", a => a,
    }
}

/// What failed, in the server's words, and what can be done about it.
#[derive(Clone)]
pub struct Failure { pub repo: String, pub act: &'static str, pub fail: Fail, pub ways: Vec<Way> }
/// A way on. `retry`: the same again.
#[derive(Clone)]
pub struct Way { pub label: String, pub danger: bool, pub retry: bool, pub go: Rc<dyn Fn(&mut App)> }
pub type Then = Rc<dyn Fn(&Result<Value, Fail>, &mut App)>;
/// The same act again; what is given hears how that went, besides whoever heard of the first.
pub type Redo = Rc<dyn Fn(Option<Then>, &mut App)>;
/// Ends an act: its answer, once no question is left.
type Done = Rc<dyn Fn(&At, Result<Value, Fail>, &mut App)>;
/// A preview as a question, for the arguments it is of.
type Draw = Rc<dyn Fn(&Value, &Value) -> Question>;

fn both(a: Option<Then>, b: Option<Then>) -> Option<Then> { match (a, b) { (Some(a), Some(b)) => Some(Rc::new(move |r, cx| { a(r, cx); b(r, cx) })), (a, b) => a.or(b) } }

thread_local! {
    /// The acts under way, by name and repository: a second press does nothing.
    static BUSY: RefCell<HashSet<String>> = RefCell::default();
    static LAST: RefCell<WeakEntity<Sheet>> = RefCell::new(WeakEntity::new_invalid());
    /// The operations started here, until they end.
    static MINE: RefCell<HashMap<String, Subscription>> = RefCell::default();
}
pub struct Held(String);
impl Held { pub fn take(key: String) -> Option<Held> { BUSY.with(|b| b.borrow_mut().insert(key.clone())).then_some(Held(key)) } }
impl Drop for Held { fn drop(&mut self) { let _ = BUSY.try_with(|b| b.borrow_mut().remove(&self.0)); } }

/// Whether an act of this name is under way in the repository.
pub fn busy(act: &str, at: &At, cx: &App) -> bool { BUSY.with(|b| b.borrow().contains(&key(act, at, cx))) }
pub fn key(act: &str, at: &At, cx: &App) -> String { format!("{act}:{}:{}", at.store.read(cx).project, at.repo) }

// ─── Doing it ───

/// Do `act`; `then` hears how it went once it ended.
pub fn run(at: &At, act: &'static str, args: Value, cx: &mut App) { run_then(at, act, args, None, cx) }
pub fn run_then(at: &At, act: &'static str, args: Value, then: Option<Then>, cx: &mut App) {
    let Some(held) = Held::take(key(act, at, cx)) else { return };
    let me = at.clone();
    let redo: Redo = { let (at, args, then) = (at.clone(), args.clone(), then.clone()); Rc::new(move |more, cx| run_then(&at, act, args.clone(), both(then.clone(), more), cx)) };
    let body = args.clone();
    GitStore::act(&at.store, &at.repo, act, &args, cx, move |r, cx| {
        drop(held);
        match r {
            Err(f) if asks(&f) => {
                if me.left(act_words(act), cx) { return; }
                let done: Done = Rc::new(move |at, r, cx| settle(at, act, r, Some(redo.clone()), then.clone(), cx));
                ask_first(&me, act, body, &f.answer["preview"], f.code == "stale", vec![], plain(), done, cx)
            }
            // A part stashed: where it waits is said with it, in the answer's words or its operation's at the end.
            r => settle_as(&me, act, r, Some(redo), then, act == "stash-save" && body.get("what").is_some(), cx),
        }
    });
}
/// What stashes a part (`git-stash-parts`): `what`, and `files` when only some; no message (the server names it), never
/// `untracked` (the changes take theirs with them).
pub fn stash_part(staged: bool, files: &[String]) -> Value {
    let mut b = json!({ "what": if staged { "staged" } else { "unstaged" } });
    if !files.is_empty() { b["files"] = json!(files); }
    b
}
/// A part's stash said: the server's words, and where they wait.
pub fn stash_said(said: &str) -> String { format!("{}. Stashes… brings them back", said.trim_end_matches('.')) }
fn asks(f: &Fail) -> bool { matches!(f.code.as_str(), "confirm" | "stale") && f.answer["preview"].is_object() }
fn plain() -> Draw { Rc::new(|_, p| asked(p)) }
/// The server's words for what was done.
fn said_of(v: &Value) -> Option<String> { [&v["said"], &v["op"]["said"]].into_iter().filter_map(Value::as_str).find(|s| !s.is_empty()).map(str::to_string) }

/// How it went: its words, its operation followed to its end, its failure and the way on.
pub fn settle(at: &At, act: &'static str, r: Result<Value, Fail>, redo: Option<Redo>, then: Option<Then>, cx: &mut App) { settle_as(at, act, r, redo, then, false, cx) }
/// `parted`: a part was stashed, and "Stashes… brings them back" goes with its words.
fn settle_as(at: &At, act: &'static str, r: Result<Value, Fail>, redo: Option<Redo>, then: Option<Then>, parted: bool, cx: &mut App) {
    let end = move |at: &At, r: Result<Value, Fail>, cx: &mut App| {
        match &r {
            Ok(v) => if let Some(s) = said_of(v) { let s = at.says(if parted { stash_said(&s) } else { s }, cx); crate::toast(cx, s, w::Toast::Success); },
            Err(f) => failed(at, act, f, redo.clone(), cx),
        }
        if let Some(t) = &then { t(&r, cx); }
    };
    let id = r.as_ref().ok().and_then(|v| v["op"]["id"].as_str()).unwrap_or("").to_string();
    // (The store has it: how it stands now, an event of its may have come first.)
    let ended = |s: &GitStore, id: &str| match s.ops.iter().find(|o| o.id == id) {
        // The server started again, or another sign-in did: how it ended is not known, so it is not said to be done.
        None => Some(Err(Fail::new("unknown", ""))),
        Some(o) if o.runs() => None,
        Some(o) if o.state == "done" => Some(Ok(json!({ "ok": true, "said": o.said }))),
        Some(o) if o.state == "cancelled" => Some(Err(Fail::new("cancelled", if o.said.is_empty() { "Cancelled" } else { &o.said }))),
        Some(o) => Some(Err(o.error.clone().unwrap_or_else(|| Fail::new("git", FAILED)))),
    };
    if id.is_empty() || r.is_err() { return end(at, r, cx); }
    if let Some(r) = ended(at.store.read(cx), &id) { return end(at, r, cx); }
    let (me, i, end) = (at.clone(), id.clone(), RefCell::new(Some(end)));
    let sub = cx.subscribe(&at.store, move |s, n: &News, cx| {
        // (A store that starts afresh tells of its repositories alone.)
        if !(n.kind == Kind::Ops && n.repo == me.repo || n.kind == Kind::Repos && n.repo.is_empty()) { return; }
        let Some(r) = ended(s.read(cx), &i) else { return };
        let Some(end) = end.borrow_mut().take() else { return };
        let (me, i) = (me.clone(), i.clone());
        cx.defer(move |cx| { drop(MINE.with(|m| m.borrow_mut().remove(&i))); end(&me, r, cx); });
    });
    MINE.with(|m| m.borrow_mut().insert(id, sub));
}

const FAILED: &str = "Git could not do it";
/// After "Stash them, then try again": where the changes are now, with how the second try went.
const STASHED: &str = "Your changes wait in the stash: Stashes… brings them back";
fn stashed(at: &At) -> Then {
    let at = at.clone();
    Rc::new(move |r, cx| {
        let how = match r { Ok(v) => said_of(v).unwrap_or_default(), Err(f) if f.code == "signed-out" => return, Err(f) => f.error.clone() };
        let words = if how.is_empty() { STASHED.to_string() } else { format!("{}. {STASHED}", how.trim_end_matches('.')) };
        // (One toast is on show at a time: this one says both.)
        crate::toast(cx, at.says(words, cx), if r.is_ok() { w::Toast::Success } else { w::Toast::Info });
    })
}

/// The ways on after a failure, by its code. `redo`: none where the same again is no way on.
fn ways(at: &At, f: &Fail, redo: Option<&Redo>, cx: &App) -> Vec<Way> {
    let way = |label: String, danger: bool, go: Rc<dyn Fn(&mut App)>| Way { label, danger, retry: false, go };
    let act = |act: &'static str, args: Value| -> Rc<dyn Fn(&mut App)> { let at = at.clone(); Rc::new(move |cx| run(&at, act, args.clone(), cx)) };
    let n = at.now(cx);
    let (branch, remote) = (n.branch().to_string(), n.remote().unwrap_or("").to_string());
    match f.code.as_str() {
        "non-fast-forward" => vec![way("Pull".into(), false, act("pull", json!({}))), way("Force push…".into(), true, act("push", json!({ "force": true })))],
        "no-upstream" if !branch.is_empty() && !remote.is_empty() => vec![way(format!("Push and track {remote}/{branch}"), false, act("push", json!({ "setUpstream": true })))],
        "other-name" => {
            let or = |k: &str, d: &str| f.answer[k].as_str().filter(|s| !s.is_empty()).unwrap_or(d).to_string();
            let (r, b) = (or("remote", if remote.is_empty() { "origin" } else { &remote }), or("branch", &branch));
            if b.is_empty() { return vec![]; }
            vec![way(format!("Push to {r}/{b} and track it"), false, act("push", json!({ "remote": r, "branch": b, "setUpstream": true })))]
        }
        "diverged" => { let at = at.clone(); vec![way("Merge or rebase…".into(), false, Rc::new(move |cx| pull_how(&at, cx)))] }
        "dirty" => redo.map(|redo| {
            let (at, redo) = (at.clone(), redo.clone());
            way("Stash them, then try again".into(), false, Rc::new(move |cx| {
                let (redo, after) = (redo.clone(), stashed(&at));
                run_then(&at, "stash-save", json!({ "message": "Before trying again", "untracked": true }), Some(Rc::new(move |r, cx| if r.is_ok() { redo(Some(after.clone()), cx) })), cx);
            }))
        }).into_iter().collect(),
        "empty" => {
            let Some(d) = &n.repo.doing else { return vec![] };
            d.can_skip.then(|| way("Skip this commit…".into(), false, act("skip", json!({})))).into_iter().chain([way("Abort…".into(), true, act("abort", json!({})))]).collect()
        }
        "network" | "auth" | "timeout" | "offline" | "locked" | "busy" | "git" => redo.map(|redo| { let redo = redo.clone(); Way { label: "Try again".into(), danger: false, retry: true, go: Rc::new(move |cx| redo(None, cx)) } }).into_iter().collect(),
        _ => vec![],
    }
}

fn failed(at: &At, act: &'static str, f: &Fail, redo: Option<Redo>, cx: &mut App) {
    match f.code.as_str() {
        "signed-out" | "unknown" => return,
        "cancelled" => return crate::toast(cx, at.says(if f.error.is_empty() { "Cancelled".into() } else { f.error.clone() }, cx), w::Toast::Info),
        // A conflict is a state of the repository: its screen shows it, this one or the next there is.
        "conflict" => {
            crate::toast(cx, at.says(f.error.clone(), cx), w::Toast::Info);
            if at.here(cx) { return at.pass(Says::Do(Do::Conflicts(at.repo.clone())), cx); }
            let repo = at.repo.clone();
            return GitStore::run(&at.store, cx, move |s| s.leave_conflicts(&repo));
        }
        // Its way on names the remote: which there are is read first.
        "no-upstream" if at.now(cx).remote().is_none() => {
            let f = f.clone();
            return read_refs(at, cx, move |at, _, cx| tell(at, act, &f, redo, cx));
        }
        _ => {}
    }
    tell(at, act, f, redo, cx)
}

/// git's output as a terminal ends up showing it: a line written over (`\r`) is its last writing, and its counting of
/// objects is left out, which would stand over what matters (a hook's words come after it).
fn output(t: &str) -> String {
    let counts = |l: &str| l.contains("% (") || ["Enumerating objects:", "Delta compression using", "Total "].iter().any(|p| l.trim_start_matches("remote: ").starts_with(p));
    let lines: Vec<&str> = t.lines().map(|l| l.trim_end().rsplit('\r').find(|x| !x.trim().is_empty()).unwrap_or("").trim_end()).filter(|l| !counts(l)).collect();
    lines.join("\n").trim().to_string()
}

/// Say it: to who shows failures, else here.
fn tell(at: &At, act: &'static str, f: &Fail, redo: Option<Redo>, cx: &mut App) {
    let mut fail = f.clone();
    if fail.error.is_empty() { fail.error = FAILED.into(); }
    fail.detail = output(&fail.detail);
    // A pull or a push with nowhere to go: there is no remote, and nothing to offer.
    if fail.code == "no-upstream" && at.now(cx).remote() == Some("") { fail.error = super::acts::NO_REMOTE.into(); fail.code = "no-remote".into(); }
    let ways = ways(at, &fail, redo.as_ref(), cx);
    if let Some(f) = at.failed.clone().filter(|_| at.same_project(cx)) { return f(Failure { repo: at.repo.clone(), act, fail, ways }, cx); }
    if !at.here(cx) { return crate::toast(cx, at.says(fail.error, cx), w::Toast::Error); }
    // Nobody shows it: git's own words, the files in the way and what can be done about it make a question of it.
    if fail.code == "diverged" && let Some(first) = ways.first() { return (first.go)(cx); }
    let detail = Some(fail.detail.as_str()).filter(|d| !d.is_empty() && *d != fail.error).map(|d| Say::Git(d.to_string().into()));
    let says: Vec<Say> = files(&fail.answer["files"], 0).into_iter().chain(detail).collect();
    if says.is_empty() && ways.is_empty() { return crate::toast(cx, fail.error, w::Toast::Error); }
    let mut on = ways.into_iter();
    let (first, other) = (on.next(), on.next());
    let q = Question { title: fail.error.clone().into(), says, ok: first.as_ref().map(|w| w.label.clone()).unwrap_or_default().into(), danger: first.as_ref().is_some_and(|w| w.danger), alt: other.as_ref().map(|w| (w.label.clone().into(), w.danger)), ..Default::default() };
    let me = at.clone();
    let go = Rc::new(move |a: Answer, _: &Vals, h: Hand, cx: &mut App| {
        h.close(cx);
        let Some(w) = (if a == Answer::Alt { &other } else { &first }) else { return };
        if !me.left(&w.label, cx) { (w.go)(cx) }
    });
    open(q, go, None, cx);
}

/// The server's question, its token kept for the yes. `top`: the choice it turns on; `draw`: its words.
#[allow(clippy::too_many_arguments)]
fn ask_first(at: &At, act: &'static str, args: Value, p: &Value, stale: bool, top: Vec<Field>, draw: Draw, done: Done, cx: &mut App) {
    let q = Question { stale, top: top.clone(), ..draw(&args, p) };
    let has_top = !q.top.is_empty();
    // What is asked now: the arguments with the choice made, and the preview's token.
    let cur = Rc::new(RefCell::new((args, p["token"].clone())));
    let (me, now, d2) = (at.clone(), cur.clone(), draw.clone());
    let yes = Rc::new(move |_: Answer, _: &Vals, h: Hand, cx: &mut App| {
        if me.left(act_words(act), cx) { return h.close(cx); }
        let Some(held) = Held::take(key(act, &me, cx)) else { return h.refuse("Another git operation is running here".into(), cx) };
        let (args, token) = now.borrow().clone();
        let mut body = args.clone();
        body["token"] = token;
        let (me2, now, top, draw, done) = (me.clone(), now.clone(), top.clone(), draw.clone(), done.clone());
        GitStore::act(&me.store, &me.repo, act, &body, cx, move |r, cx| {
            drop(held);
            match r {
                Err(f) if f.code == "signed-out" => h.close(cx),
                Err(f) if asks(&f) => {
                    let p = &f.answer["preview"];
                    now.borrow_mut().1 = p["token"].clone();
                    if h.open(cx) { return h.draw(draw(&args, p), true, cx); }
                    // Its dialog is gone, and nothing was done: it is asked again.
                    if !me2.left(act_words(act), cx) { ask_first(&me2, act, args.clone(), p, true, chosen(top, &args), draw, done, cx) }
                }
                // What the tab helps with closes the question; anything else is said in it.
                Err(f) if h.open(cx) && !matches!(f.code.as_str(), "conflict" | "non-fast-forward" | "no-upstream" | "diverged" | "in-progress" | "dirty") => h.refuse(if f.error.is_empty() { FAILED.into() } else { f.error }, cx),
                r => { h.close(cx); done(&me2, r, cx) }
            }
        });
    });
    let me = at.clone();
    let turn = Rc::new(std::cell::Cell::new(0u32));
    let change = has_top.then(|| -> Change { Rc::new(move |_, v, h, cx| {
        let mine = turn.get() + 1;
        turn.set(mine);
        let mut body = cur.borrow().0.clone();
        for (k, x) in &v.0 { body[*k] = match x.as_str() { "1" => json!(true), "" => Value::Null, x => json!(x) }; }
        cur.borrow_mut().0 = body.clone();
        h.hold(true, cx);
        let (turn, cur, draw, args) = (turn.clone(), cur.clone(), d2.clone(), body.clone());
        GitStore::preview(&me.store, &me.repo, act, &body, cx, move |r, cx| {
            if turn.get() != mine { return; }
            match r {
                Ok(p) => { cur.borrow_mut().1 = p["token"].clone(); h.draw(draw(&args, &p), false, cx); }
                Err(f) if f.code == "signed-out" => h.close(cx),
                Err(f) => h.refuse_held(f.error, cx),
            }
        });
    }) });
    open(q, yes, change, cx);
}
/// The choices as they were made.
fn chosen(mut top: Vec<Field>, args: &Value) -> Vec<Field> {
    for f in &mut top { f.value = match &args[f.name] { Value::Bool(true) => "1".into(), Value::String(s) => s.clone(), _ => String::new() }; }
    top
}

/// An act whose question carries a choice: its preview first, whatever it loses.
fn choose(at: &At, act: &'static str, args: Value, top: Vec<Field>, draw: Draw, then: Option<Then>, cx: &mut App) {
    let Some(held) = Held::take(key(act, at, cx)) else { return };
    let (me, body) = (at.clone(), args.clone());
    GitStore::preview(&at.store, &at.repo, act, &args, cx, move |r, cx| {
        drop(held);
        // (Nothing was asked yet: gone elsewhere, nothing comes of it.)
        if !me.here(cx) { return; }
        let redo: Redo = { let (at, args, top, draw, then) = (me.clone(), body.clone(), top.clone(), draw.clone(), then.clone()); Rc::new(move |more, cx| choose(&at, act, args.clone(), top.clone(), draw.clone(), both(then.clone(), more), cx)) };
        match r {
            Ok(p) => ask_first(&me, act, body, &p, false, top, draw, Rc::new(move |at, r, cx| settle(at, act, r, Some(redo.clone()), then.clone(), cx)), cx),
            Err(f) => failed(&me, act, &f, Some(redo), cx),
        }
    });
}

// ─── Each act's own way ───

/// Do what a menu, a button or a key says.
pub fn go(d: Do, at: &At, window: &mut Window, cx: &mut App) {
    let s = |x: &str| if x.is_empty() { Value::Null } else { json!(x) };
    match d {
        Do::Checkout(r) => checkout(at, json!({ "ref": r }), &r.clone(), cx),
        Do::CheckoutHash { hash, name } => { let l = if name.is_empty() { hash.chars().take(7).collect() } else { name }; checkout(at, json!({ "hash": hash }), &l, cx) }
        Do::NewBranch { at: from, label } => new_branch(at, &from, &label, cx),
        Do::Rename(name) => {
            let q = Question { title: format!("Rename {name}").into(), ok: "Rename".into(), icon: Some(Ico::Pencil), fields: vec![Field::text("to", "New name", &name, "").name_of_git().mono().not(&name)], form: true, ..Default::default() };
            form(at, q, move |at, v, cx| run(at, "branch-rename", json!({ "name": name, "to": v.get("to") }), cx), cx);
        }
        Do::Upstream { branch, now } => upstream(at, branch, now, cx),
        // (Which branch it follows was not known where it was asked: that is read first.)
        Do::DeleteBranch { name, upstream } if upstream.is_empty() && at.now(cx).refs.is_none() => with_refs(at, false, "branch-delete", cx, move |at, r, cx| delete_branch(at, &name, r.branch(&name).and_then(|b| b.upstream.as_deref()).unwrap_or(""), cx)),
        Do::DeleteBranch { name, upstream } => delete_branch(at, &name, &upstream, cx),
        Do::DeleteRemote(name) => run(at, "remote-branch-delete", json!({ "name": name }), cx),
        Do::Merge { from, label, into } => merge(at, &from, &label, into, cx),
        Do::Rebase { onto, branch, .. } => run(at, "rebase", json!({ "onto": onto, "branch": branch }), cx),
        Do::CherryPick(rows) => cherry_pick(at, rows, cx),
        Do::Revert(c) => {
            let was = standing(at, cx);
            if !c.is_merge() { return still_on(at, "revert", "Revert", was, json!({ "hash": c.hash }), None, cx); }
            let hash = c.hash.clone();
            form(at, side_of(&c, "Revert"), move |at, v, cx| still_on(at, "revert", "Revert", was.clone(), json!({ "hash": hash, "parent": v.num("parent") }), None, cx), cx);
        }
        Do::Reset(c) => {
            let (b, to) = (at.now(cx).on().to_string(), c.short.clone());
            choose(at, "reset", json!({ "hash": c.hash, "mode": "mixed" }), vec![reset_modes(&b, &to)], plain(), None, cx);
        }
        Do::NewTag { at: from, label } => new_tag(at, from, label, cx),
        Do::TagPush(name) => run(at, "tag-push", json!({ "name": name }), cx),
        Do::TagDelete { name, remote } if remote.is_empty() && at.now(cx).remote().is_none() => with_refs(at, false, "tag-delete", cx, move |at, _, cx| { let r = at.now(cx).remote().unwrap_or("").to_string(); delete_tag(at, &name, &r, cx) }),
        Do::TagDelete { name, remote } => delete_tag(at, &name, &remote, cx),
        Do::Fetch { remote, prune } => run(at, "fetch", json!({ "remote": s(&remote), "prune": prune.then_some(true) }), cx),
        Do::Pull { how } => run(at, "pull", json!({ "how": s(how) }), cx),
        Do::Push(p) => run(at, "push", json!({ "remote": s(&p.remote), "branch": s(&p.branch), "setUpstream": p.track.then_some(true), "tags": p.tags.then_some(true), "force": p.force.then_some(true) }), cx),
        Do::PushTo => push_to(at, cx),
        Do::StashApply(h) => run(at, "stash-apply", json!({ "hash": h }), cx),
        Do::StashPop(h) => {
            let gone = stash_gone(at, &h);
            run_then(at, "stash-pop", json!({ "hash": h }), Some(Rc::new(move |r, cx| if r.as_ref().is_err_and(|f| f.code == "conflict") { crate::toast(cx, "The stash is kept until its conflicts are resolved".into(), w::Toast::Info) } else { gone(r, cx) })), cx)
        }
        Do::StashDrop(h) => { let gone = stash_gone(at, &h); run_then(at, "stash-drop", json!({ "hash": h }), Some(gone), cx) }
        Do::StashBranch(h) => {
            let q = Question { title: "New branch from this stash".into(), ok: "Create".into(), fields: vec![Field::text("name", "Name", "", "feature/…").name_of_git()], form: true, ..Default::default() };
            form(at, q, move |at, v, cx| {
                let (me, gone) = (at.clone(), stash_gone(at, &h));
                run_then(at, "stash-branch", json!({ "hash": h, "name": v.get("name") }), Some(Rc::new(move |r, cx| { gone(r, cx); if r.is_ok() { me.pass(Says::Changes, cx) } })), cx)
            }, cx);
        }
        Do::StashPart { staged, files } => run(at, "stash-save", stash_part(staged, &files), cx),
        Do::Discard(files) => {
            let me = at.clone();
            GitStore::known(&at.store, cx, move |ok, cx| if ok && me.store.read(cx).older() { discard_older(&me, files, cx) } else if ok { run(&me, "discard", json!({ "files": files }), cx) })
        }
        Do::Refresh => { let r = at.repo.clone(); GitStore::run(&at.store, cx, |s| { s.refresh(true); s.reread_graph(&r); if s.refs(&r).is_some_and(|x| x.held.is_some()) { s.read_refs(&r); } }) }
        Do::Copy { text, said } => { cx.write_to_clipboard(ClipboardItem::new_string(text)); w::toast(window, cx, said, w::Toast::Success); }
        Do::Remotes => super::branches::remotes(at, cx),
        Do::Tags => super::branches::tags(at, cx),
        Do::Stashes => super::stashes::open(at, window, cx),
        other => (at.pass.clone())(Says::Do(other), window, cx),
    }
}

/// The stash of this hash is no more: what shows it closes.
fn stash_gone(at: &At, hash: &str) -> Then { let (at, h) = (at.clone(), hash.to_string()); Rc::new(move |r, cx| if r.is_ok() { at.pass(Says::StashGone(h.clone()), cx) }) }

/// What an older server's Discard does, as a question (the web's olderAct). `info`: the changes it told of.
fn older_discard(files: &[String], info: Option<&Value>) -> Value {
    let all = info.and_then(|v| v["files"].as_array()).map(Vec::as_slice).unwrap_or(&[]);
    let has = |f: &String, k: &str, v: Value| all.iter().any(|x| x["file"] == **f && x[k] == v);
    let new = files.iter().filter(|f| has(f, "status", json!("untracked"))).count();
    let staged = files.iter().any(|f| has(f, "staged", json!(true)));
    let what = discarded(files);
    let body = match (files.len(), new) { (1, 0) | (_, 0) => "This cannot be undone".into(), (1, _) => "The file is new, so it is deleted".into(), (_, n) => format!("{n} of them are new and are deleted. This cannot be undone.") };
    json!({ "act": "discard", "title": format!("Discard your changes to {what}?"), "body": body, "note": if staged { "This server also throws away what is staged." } else { "" }, "confirm": "Discard", "danger": true,
        "files": files.iter().map(|f| { let x = all.iter().find(|x| x["file"] == **f).cloned().unwrap_or_default(); json!({ "file": f, "status": x["status"], "add": x["add"], "del": x["del"] }) }).collect::<Vec<_>>() })
}
fn discarded(files: &[String]) -> String { match files { [one] => one.rsplit('/').next().unwrap_or(one).to_string(), l => format!("{} files", l.len()) } }
fn discard_older(at: &At, files: Vec<String>, cx: &mut App) {
    if !at.repo.is_empty() { return failed(at, "discard", &Fail::older(), None, cx); }
    if !at.here(cx) || files.is_empty() { return; }
    let p = older_discard(&files, at.store.read(cx).info("").map(|i| &**i));
    let me = at.clone();
    open(asked(&p), Rc::new(move |_, _, h, cx| {
        if me.left("Discard", cx) { return h.close(cx); }
        let (me2, said) = (me.clone(), format!("Discarded your changes to {}", discarded(&files)));
        GitStore::discard_older(&me.store, files.clone(), cx, move |r, cx| match r {
            Err(f) if f.code != "signed-out" && h.open(cx) => h.refuse(f.error, cx),
            r => { h.close(cx); settle(&me2, "discard", r.map(|_| json!({ "said": said })), None, None, cx) }
        });
    }), None, cx);
}

/// Check out `label`; changes in the way are stashed or thrown away, as the person says.
pub fn checkout(at: &At, args: Value, label: &str, cx: &mut App) { checkout_then(at, args, label.to_string(), None, cx) }
fn checkout_then(at: &At, args: Value, label: String, then: Option<Then>, cx: &mut App) {
    let Some(held) = Held::take(key("checkout", at, cx)) else { return };
    let (me, body) = (at.clone(), args.clone());
    GitStore::act(&at.store, &at.repo, "checkout", &args, cx, move |r, cx| { drop(held); checked_out(&me, body, label, r, then, cx) });
}
/// A checkout's answer, the first one's and the one after its question.
fn checked_out(at: &At, body: Value, label: String, r: Result<Value, Fail>, then: Option<Then>, cx: &mut App) {
    match r {
        Err(f) if f.code == "dirty" => {
            if at.left(act_words("checkout"), cx) { return; }
            let q = Question {
                title: format!("Check out {label}?").into(), says: [Some(Say::Words(if f.error.is_empty() { "Your changes are in the way".into() } else { f.error.clone().into() })), files(&f.answer["files"], 0)].into_iter().flatten().collect(),
                ok: "Stash and check out".into(), alt: Some(("Discard them…".into(), true)), ..Default::default()
            };
            let me = at.clone();
            open(q, Rc::new(move |a, _, h, cx| {
                h.close(cx);
                if me.left(act_words("checkout"), cx) { return; }
                let mut b = body.clone();
                b["changes"] = json!(if a == Answer::Alt { "discard" } else { "stash" });
                checkout_then(&me, b, label.clone(), then.clone(), cx);
            }), None, cx);
        }
        Err(f) if asks(&f) => {
            if at.left(act_words("checkout"), cx) { return; }
            let args = body.clone();
            let done: Done = Rc::new(move |at, r, cx| checked_out(at, body.clone(), label.clone(), r, then.clone(), cx));
            ask_first(at, "checkout", args, &f.answer["preview"], f.code == "stale", vec![], plain(), done, cx)
        }
        r => {
            let redo: Redo = { let (at, then) = (at.clone(), then.clone()); Rc::new(move |more, cx| checkout_then(&at, body.clone(), label.clone(), both(then.clone(), more), cx)) };
            settle(at, "checkout", r, Some(redo), then, cx)
        }
    }
}

/// Pull when both sides have new commits.
fn pull_how(at: &At, cx: &mut App) {
    let n = at.now(cx);
    let up = n.upstream().to_string();
    let b = if n.branch().is_empty() { "This branch" } else { n.branch() };
    let label = format!("{b} and {} both have new commits.", if up.is_empty() { "its remote" } else { &up });
    let q = Question {
        title: format!("Pull {up}").trim_end().to_string().into(), ok: "Pull".into(), form: true,
        fields: vec![Field::tiles("how", &label, "merge", [
            ("merge", "Merge".into(), format!("Joins their {} to yours with a merge commit", plural(n.repo.behind.max(1), "new commit"))),
            ("rebase", "Rebase".into(), format!("Writes your {} again on top of theirs", plural(n.repo.ahead.max(1), "commit"))),
        ])],
        ..Default::default()
    };
    form(at, q, |at, v, cx| run(at, "pull", json!({ "how": v.get("how") }), cx), cx);
}

pub fn new_branch(at: &At, from: &str, label: &str, cx: &mut App) {
    let title = format!("New branch at {}", if label.is_empty() { from.chars().take(7).collect() } else { label.to_string() });
    let q = Question { title: title.into(), ok: "Create".into(), fields: vec![Field::text("name", "Name", "", "feature/…").name_of_git(), Field::check("checkout", "Check it out", true, "")], form: true, ..Default::default() };
    let from = from.to_string();
    form(at, q, move |at, v, cx| make_branch(at, v.get("name"), Some(from.clone()).filter(|f| !f.is_empty()), v.on("checkout"), cx), cx);
}
/// A branch of a name that is known, from another place than the one checked out.
pub fn new_branch_from(at: &At, name: String, cx: &mut App) {
    let here = at.now(cx).branch().to_string();
    let q = Question { title: format!("New branch {name}").into(), ok: "Create".into(), fields: vec![Field::text("at", "Start it at: a branch, a tag or a hash", &here, ""), Field::check("checkout", "Check it out", true, "")], form: true, ..Default::default() };
    form(at, q, move |at, v, cx| make_branch(at, name.clone(), Some(v.get("at")), v.on("checkout"), cx), cx);
}
pub fn make_branch(at: &At, name: String, from: Option<String>, checkout: bool, cx: &mut App) {
    run(at, "branch-create", json!({ "name": name, "at": from, "checkout": checkout }), cx);
}

fn delete_tag(at: &At, name: &str, remote: &str, cx: &mut App) {
    if remote.is_empty() { return run(at, "tag-delete", json!({ "name": name }), cx); }
    choose(at, "tag-delete", json!({ "name": name }), vec![Field::check("remote", &format!("On {remote} too"), false, "")], plain(), None, cx);
}
/// The server deletes the remote branch this one follows, whose name can be another: then the choice and the question name it.
fn delete_branch(at: &At, name: &str, upstream: &str, cx: &mut App) {
    let Some((remote, theirs)) = upstream.split_once('/') else { return run(at, "branch-delete", json!({ "name": name }), cx) };
    let (own, there) = (theirs == name, format!("{theirs} on {remote}"));
    let choice = if own { format!("On {remote} too") } else { format!("Also delete {there}") };
    choose(at, "branch-delete", json!({ "name": name }), vec![Field::check("remote", &choice, false, "")], delete_words(name.into(), (!own).then_some(there)), None, cx);
}
/// The server's words; one that does not name the other branch yet has it named here. `there`: "dev on origin".
fn delete_words(name: String, there: Option<String>) -> Draw {
    Rc::new(move |args, p| {
        let q = asked(p);
        match &there { Some(t) if args["remote"] == true && !q.title.contains(t.as_str()) => Question { title: format!("Delete {name} here and {t}?").into(), ..q }, _ => q }
    })
}

fn reset_modes(branch: &str, to: &str) -> Field {
    Field::tiles("mode", "", "mixed", [
        ("soft", "Keep the changes staged".into(), format!("Soft: only {branch} moves")),
        ("mixed", "Keep the changes, not staged".into(), format!("Mixed: {branch} moves and nothing is staged")),
        ("hard", "Throw the changes away".into(), format!("Hard: every file is as it was in {to}")),
    ])
}

/// A merge commit's side: which parent's line is kept (1 or 2).
fn side_of(c: &GraphRow, verb: &'static str) -> Question {
    let revert = verb == "Revert";
    let at = |i: usize| c.parents.get(i).map(|p| p.chars().take(7).collect::<String>()).unwrap_or_default();
    Question {
        title: format!("{verb} {}?", c.short).into(), ok: verb.into(), icon: Some(if revert { Ico::Undo } else { Ico::GitCherryPick }), form: true,
        fields: vec![Field::tiles("parent", &format!("A merge commit has two sides. {}", if revert { "Keep:" } else { "Copy its changes against:" }), "1", [
            ("1", "The branch it was merged into".into(), format!("First parent {}: {}", at(0), if revert { "what the merge brought in is taken out" } else { "copies what the merge brought in" })),
            ("2", "The branch that was merged".into(), format!("Second parent {}: {}", at(1), if revert { "what the other side lacked is taken out" } else { "copies what the other side lacked" })),
        ])],
        ..Default::default()
    }
}

/// The commits chosen, oldest first as they were made: by their places in the graph, which lists the newest first; one it
/// does not list (a search hides it) by its date.
pub fn oldest_first(rows: Vec<Rc<GraphRow>>, graph: &[Rc<GraphRow>]) -> Vec<String> {
    let when = |r: &GraphRow| crundi_core::time::parse_iso(&r.date).unwrap_or_default();
    let place = |r: &GraphRow| graph.iter().position(|g| g.hash == r.hash);
    let (mut out, mut rest): (Vec<_>, Vec<_>) = rows.into_iter().partition(|r| place(r).is_some());
    out.sort_by_key(|r| std::cmp::Reverse(place(r)));
    rest.sort_by(|a, b| when(a).total_cmp(&when(b)));
    for r in rest { let i = out.iter().position(|o| when(o) > when(&r)).unwrap_or(out.len()); out.insert(i, r); }
    out.into_iter().map(|r| r.hash.clone()).collect()
}
fn cherry_pick(at: &At, rows: Vec<Rc<GraphRow>>, cx: &mut App) {
    let done: Then = { let at = at.clone(); Rc::new(move |r, cx| if r.as_ref().map_or_else(|f| f.code == "conflict", |_| true) { at.pass(Says::Picked, cx) }) };
    let merge = match rows.as_slice() { [one] if one.is_merge() => Some(one.clone()), _ => None };
    let hashes = oldest_first(rows, at.store.read(cx).graph(&at.repo).map(|g| g.rows.as_slice()).unwrap_or(&[]));
    let was = standing(at, cx);
    match merge {
        Some(c) => form(at, side_of(&c, "Cherry-pick"), move |at, v, cx| still_on(at, "cherry-pick", "Cherry-pick", was.clone(), json!({ "hashes": hashes, "parent": v.num("parent") }), Some(done.clone()), cx), cx),
        None => still_on(at, "cherry-pick", "Cherry-pick", was, json!({ "hashes": hashes }), Some(done), cx),
    }
}

/// The branch checked out, as the person sees it ("HEAD" for none); None when nothing is known of it.
fn standing(at: &At, cx: &App) -> Option<String> { at.store.read(cx).repo(&at.repo).map(|_| at.now(cx).on().to_string()) }
/// Do what writes to the branch checked out, `was` when it was asked. A terminal or another chat may have checked out
/// another one since: it is read again just before, and that one is asked about.
fn still_on(at: &At, act: &'static str, verb: &'static str, was: Option<String>, args: Value, then: Option<Then>, cx: &mut App) {
    let Some(held) = Held::take(key(act, at, cx)) else { return };
    read_refs(at, cx, move |at, r, cx| {
        drop(held);
        let r = match r {
            Ok(r) => r,
            Err(f) => { let me = at.clone(); return failed(at, act, &f, Some(Rc::new(move |more, cx| still_on(&me, act, verb, was.clone(), args.clone(), both(then.clone(), more), cx))), cx); }
        };
        if at.left(verb, cx) { return; }
        let on = if r.head.detached || r.head.branch.is_empty() { "HEAD".to_string() } else { r.head.branch.clone() };
        let Some(was) = was.filter(|w| *w != on) else { return run_then(at, act, args, then, cx) };
        GitStore::run(&at.store, cx, |s| s.refresh(false));
        let say = |b: &str| if b == "HEAD" { "no branch".to_string() } else { b.to_string() };
        let to = format!("{verb} {} {on}", if act == "revert" { "on" } else { "onto" });
        let q = Question { title: format!("{to}?").into(), says: vec![Say::Words(format!("When you chose this, {} was checked out. Now it is {}.", say(&was), say(&on)).into())], ok: to.into(), ..Default::default() };
        let me = at.clone();
        // (What it is asked about is `on` now: held against the folder once more.)
        open(q, Rc::new(move |_, _, h, cx| { h.close(cx); if !me.left(verb, cx) { still_on(&me, act, verb, Some(on.clone()), args.clone(), then.clone(), cx) } }), None, cx);
    });
}

/// The branches, remotes and tags, read now: the store holds them from then on, so what is asked next knows them too.
fn read_refs(at: &At, cx: &mut App, f: impl FnOnce(&At, Result<Rc<Refs>, Fail>, &mut App) + 'static) {
    let path = at.store.read(cx).path(&Ask::Refs { repo: at.repo.clone(), load: 0 });
    let me = at.clone();
    GitStore::get(&at.store, path, cx, move |r, cx| {
        let r = r.map(|v| Rc::new(Refs::read(&v)));
        if let Ok(r) = &r { let (r, repo) = (r.clone(), me.repo.clone()); GitStore::run(&me.store, cx, move |s| s.put_refs(&repo, r)); }
        f(&me, r, cx)
    });
}
/// The same, read now (`fresh`) or as they are held, for a list or a form: gone elsewhere meanwhile, nothing comes of it.
pub fn with_refs(at: &At, fresh: bool, act: &'static str, cx: &mut App, f: impl FnOnce(&At, Rc<Refs>, &mut App) + 'static) {
    let held = at.store.read(cx).refs(&at.repo).and_then(|r| r.held.clone());
    if let Some(r) = held.filter(|_| !fresh) { return f(at, r, cx); }
    read_refs(at, cx, move |at, r, cx| match r {
        _ if !at.here(cx) => {}
        Ok(r) => f(at, r, cx),
        Err(e) => failed(at, act, &e, None, cx),
    });
}

fn new_tag(at: &At, from: String, label: String, cx: &mut App) {
    with_refs(at, false, "tag-create", cx, move |at, _, cx| {
        let remote = at.now(cx).remote().unwrap_or("").to_string();
        let mut fields = vec![Field::text("name", "Name", "", "v1.0.0").name_of_git().mono(), Field::area("message", "Message, if it should have one", "", "With a message it is an annotated tag")];
        if !remote.is_empty() { fields.push(Field::check("push", &format!("Push it to {remote}"), false, "")); }
        let short = if !label.is_empty() { label } else if from.is_empty() { "HEAD".into() } else { from.chars().take(7).collect() };
        let q = Question { title: format!("New tag at {short}").into(), ok: "Create".into(), icon: Some(Ico::Tag), fields, form: true, ..Default::default() };
        form(at, q, move |at, v, cx| run(at, "tag-create", json!({ "name": v.get("name"), "at": Some(&from).filter(|f| !f.is_empty()), "message": v.get("message"), "push": v.on("push") }), cx), cx);
    });
}

fn upstream(at: &At, branch: String, now: String, cx: &mut App) {
    with_refs(at, true, "upstream", cx, move |at, r, cx| {
        let mut opts: Vec<(String, String, String)> = r.remotes.iter().flat_map(|m| &m.branches).map(|b| (b.name.clone(), b.name.clone(), String::new())).collect();
        if opts.is_empty() { return failed(at, "upstream", &Fail::new("no-remote", super::acts::NO_REMOTE), None, cx); }
        let guess = format!("{}/{branch}", r.remotes[0].name);
        let on = if now.is_empty() { guess } else { now.clone() };
        // One that is not there is not chosen, nor is another in its place: a Save would make the branch follow that.
        let on = if opts.iter().any(|o| o.0 == on) { on } else { String::new() };
        opts.push((String::new(), "None".into(), "It follows no remote branch".into()));
        let q = Question { title: format!("Upstream of {branch}").into(), ok: "Save".into(), icon: Some(Ico::Cloud), fields: vec![Field::choice("upstream", "It follows", &on, opts, "Pull takes from it and Push sends to it; ahead and behind count against it")], form: true, ..Default::default() };
        form(at, q, move |at, v, cx| {
            let to = v.get("upstream");
            // (null is said: it follows nothing from now on.)
            if to != now { run(at, "upstream", json!({ "name": branch, "upstream": to }), cx) }
        }, cx);
    });
}

fn push_to(at: &At, cx: &mut App) {
    with_refs(at, true, "push", cx, |at, r, cx| {
        let n = at.now(cx);
        let (cur, remote) = (n.branch().to_string(), n.remote().filter(|r| !r.is_empty()).unwrap_or("origin").to_string());
        let Some(first) = r.branches.first() else { return failed(at, "push", &Fail::new("", "No branch to push"), None, cx) };
        let on = if cur.is_empty() { first.name.clone() } else { cur.clone() };
        let many = r.remotes.len() > 1;
        let mut fields = vec![];
        if many { fields.push(Field::select("remote", "Remote", &remote, r.remotes.iter().map(|m| (m.name.clone(), m.name.clone())).collect(), "")); }
        fields.extend([
            Field::choice("branch", "Branch", &on, r.branches.iter().map(|b| (b.name.clone(), b.name.clone(), b.upstream.as_ref().map_or("Not pushed yet".into(), |u| format!("Follows {u}")))).collect(), ""),
            Field::check("setUpstream", "Track it there", r.branch(&cur).is_some_and(|b| b.upstream.is_none()), "Pull and Push then go there by themselves"),
            Field::check("tags", "With the tags", false, ""),
            Field::check("force", "Force", false, "Their commits that you do not have are lost: you are asked first"),
        ]);
        let q = Question { title: if many { "Push to…".into() } else { format!("Push to {remote}").into() }, ok: "Push".into(), icon: Some(Ico::ArrowUp), fields, form: true, ..Default::default() };
        form(at, q, |at, v, cx| {
            let r = v.get("remote");
            run(at, "push", json!({ "remote": Some(&r).filter(|r| !r.is_empty()), "branch": v.get("branch"), "setUpstream": v.on("setUpstream"), "tags": v.on("tags"), "force": v.on("force") }), cx)
        }, cx);
    });
}

/// git's own message for a merge, as git would write it.
pub fn merge_message(from: &str, into: &str, remote: bool) -> String {
    let hash = (7..=40).contains(&from.len()) && from.bytes().all(|b| b.is_ascii_hexdigit());
    let plain = if hash { format!("Merge commit '{from}'") } else { format!("Merge {}branch '{from}'", if remote { "remote-tracking " } else { "" }) };
    if matches!(into, "main" | "master" | "HEAD") { plain } else { format!("{plain} into {into}") }
}

/// Merge: what comes in and what will conflict, from the server; the message; how.
fn merge(at: &At, from: &str, label: &str, into: Option<String>, cx: &mut App) {
    let (from, name) = (from.to_string(), if label.is_empty() { from.to_string() } else { label.to_string() });
    with_refs(at, false, "merge", cx, move |at, refs, cx| {
        let n = at.now(cx);
        let b = into.clone().unwrap_or_else(|| n.on().to_string());
        // (Always said, the one checked out too: another may be by the time this is done. HEAD is no branch to name.)
        let args = { let from = from.clone(); move |t: &str| if t.is_empty() || t == "HEAD" { json!({ "ref": from }) } else { json!({ "ref": from, "into": t }) } };
        let me = at.clone();
        let first = args(&b);
        GitStore::preview(&at.store, &at.repo, "merge", &first, cx, move |r, cx| {
            if !me.here(cx) { return; }
            let p = match r {
                Ok(p) => p,
                Err(f) => { let me2 = me.clone(); return failed(&me, "merge", &f, Some(Rc::new(move |_, cx| merge(&me2, &from, &name, into.clone(), cx))), cx); }
            };
            let targets = me.now(cx).targets(&from);
            let nothing = |p: &Value| p["commits"].as_array().is_none_or(|c| c.is_empty());
            if nothing(&p) && targets.len() < 2 {
                let said = ["body", "title"].iter().filter_map(|k| p[*k].as_str()).find(|s| !s.is_empty()).map_or_else(|| format!("{b} already has everything in {name}"), str::to_string);
                return crate::toast(cx, said, w::Toast::Info);
            }
            let remote = refs.remotes.iter().any(|m| m.branches.iter().any(|x| x.name == from));
            let own = { let from = from.clone(); move |t: &str| merge_message(&from, t, remote) };
            let mut fields = vec![];
            if targets.len() > 1 { fields.push(Field::select("into", "Into", &b, targets.iter().map(|t| (t.clone(), t.clone())).collect(), "")); }
            fields.extend([
                Field::area("message", "Message", &own(&b), "Used when a merge commit is made"),
                Field::check("noFf", "Always make a merge commit", false, &format!("Even when the branch could simply move up to {name}")),
                Field::check("squash", "Squash into one change", false, "The changes wait staged for one commit of your own"),
            ]);
            let word = |k: &str, or: String| p[k].as_str().filter(|s| !s.is_empty()).map_or(or, str::to_string);
            let q = Question {
                title: word("title", format!("Merge {name} into {b}")).into(), says: merge_says(&p), ok: word("confirm", "Merge".into()).into(), icon: Some(Ico::GitMerge),
                fields, form: true, wide: true, held: nothing(&p), ..Default::default()
            };
            // Another branch chosen: what comes in and what conflicts are read again for it.
            let turn = Rc::new(std::cell::Cell::new(0u32));
            let was = Rc::new(RefCell::new(b.clone()));
            let (m2, a2, o2, nm) = (me.clone(), args.clone(), own.clone(), name.clone());
            let change: Change = Rc::new(move |field, v, h, cx| {
                if field != "into" { return; }
                let mine = turn.get() + 1;
                turn.set(mine);
                let t = v.get("into");
                let before = was.replace(t.clone());
                if v.get("message").trim() == o2(&before) { h.set("message", o2(&t), cx); }
                h.reading(format!("Merge {nm} into {t}"), cx);
                let turn = turn.clone();
                GitStore::preview(&m2.store, &m2.repo, "merge", &a2(&t), cx, move |r, cx| {
                    if turn.get() != mine { return; }
                    match r { Ok(p) => h.says(merge_says(&p), p["commits"].as_array().is_none_or(|c| c.is_empty()), cx), Err(f) => h.says(vec![Say::Words(f.error.into())], true, cx) }
                });
            });
            let go = Rc::new(move |_: Answer, v: &Vals, h: Hand, cx: &mut App| {
                h.close(cx);
                if me.left(act_words("merge"), cx) { return; }
                let to = if v.has("into") { v.get("into") } else { b.clone() };
                let msg = v.get("message").trim().to_string();
                let mut body = args(&to);
                body["message"] = json!(if msg == own(&to) { "" } else { &msg });
                body["noFf"] = json!(v.on("noFf") && !v.on("squash"));
                body["squash"] = json!(v.on("squash"));
                run(&me, "merge", body, cx);
            });
            open(q, go, Some(change), cx);
        });
    });
}

// ─── The server's words ───

/// A preview as a question.
pub fn asked(p: &Value) -> Question {
    let t = |k: &str| p[k].as_str().unwrap_or("").to_string();
    let act = t("act");
    // (Only what loses something has one.)
    let danger = p["danger"].as_bool().unwrap_or(false);
    let icon = if !danger { None } else if act.ends_with("delete") || act == "stash-drop" { Some(Ico::Trash) } else if matches!(act.as_str(), "reset" | "discard") { Some(Ico::RotateCcw) } else if act == "push" { Some(Ico::ArrowUp) } else { None };
    let conflicts = p["conflicts"].as_array().map_or(0, Vec::len);
    let says = [
        words(t("body")), commits(&p["commits"], num(&p["moreCommits"])), files(&p["files"], num(&p["moreFiles"])),
        (conflicts > 0).then(|| Say::Words(if conflicts == 1 { "This file will conflict:".into() } else { "These files will conflict:".into() })), files(&p["conflicts"], 0),
        words(t("note")),
    ];
    let ok = t("confirm");
    Question { title: t("title").into(), says: says.into_iter().flatten().collect(), ok: if ok.is_empty() { "OK".into() } else { ok.into() }, icon, danger, ..Default::default() }
}
/// A merge's: the server's note heads the files that will conflict; without files it stands alone.
fn merge_says(p: &Value) -> Vec<Say> {
    let t = |k: &str| p[k].as_str().unwrap_or("").to_string();
    let c = p["conflicts"].as_array().map_or(0, Vec::len);
    let head = if c > 0 && t("note").is_empty() { if c == 1 { "This file will conflict".to_string() } else { "These files will conflict".into() } } else { t("note") };
    [words(t("body")), commits(&p["commits"], num(&p["moreCommits"])), words(head), files(&p["conflicts"], 0)].into_iter().flatten().collect()
}
fn num(v: &Value) -> usize { v.as_u64().unwrap_or(0) as usize }
fn words(s: String) -> Option<Say> { (!s.is_empty()).then(|| Say::Words(s.into())) }
fn commits(v: &Value, more: usize) -> Option<Say> {
    let l = v.as_array().filter(|l| !l.is_empty())?;
    let t = |c: &Value, k: &str| c[k].as_str().unwrap_or("").to_string();
    Some(Say::Commits(l.iter().map(|c| Commit { short: if t(c, "short").is_empty() { t(c, "hash").chars().take(7).collect() } else { t(c, "short") }.into(), subject: t(c, "subject").into(), when: super::acts::day(&t(c, "date")).into() }).collect(), more))
}
fn files(v: &Value, more: usize) -> Option<Say> { Some(Say::Lose(file_rows(v), more)).filter(|_| v.as_array().is_some_and(|l| !l.is_empty())) }
/// A refusal's or a question's files as rows (names alone, or `{ file, status, add, del }`).
pub fn file_rows(v: &Value) -> Vec<w::Lose> {
    v.as_array().into_iter().flatten().map(|f| {
        let mark = match f["status"].as_str().unwrap_or("") { "modified" => "M", "added" => "A", "deleted" => "D", "untracked" => "U", "renamed" => "R", "conflicted" => "!", _ => "" };
        w::Lose::file(mark, f["file"].as_str().or(f.as_str()).unwrap_or("").to_string(), num(&f["add"]) as u32, num(&f["del"]) as u32)
    }).collect()
}

/// Why git takes no branch or tag of this name ("" when it does, or when there is none yet).
pub fn bad_name(v: &str) -> &'static str {
    let v = v.trim();
    if v.contains(|c: char| c.is_whitespace() || "~^:?*[\\".contains(c)) || v.starts_with('-') || v.contains("..") || v.ends_with(".lock") || v.ends_with('/') { "That name will not work: spaces and ~ ^ : ? * [ \\ are not allowed" } else { "" }
}

// ─── The dialog ───

/// The commits a question is about, as `w::lose_list` draws its files: eight, then "and N more".
fn commit_list(l: &[Commit], more: usize) -> Div {
    let left = l.len().saturating_sub(8) + more;
    let small = |t: SharedString, c: Hsla| div().flex_none().text_size(T::TX_META).text_color(c).child(t);
    div().flex().flex_col().py(T::S_1).rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg0())
        .children(l.iter().take(8).enumerate().map(|(i, c)| div().flex().items_center().gap(T::S_2).min_h(T::H_SM).px(T::S_3).text_size(T::TX).line_height(relative(1.5)).text_color(T::t1())
            .child(small(c.short.clone(), T::t2()).font_family(T::MONO_DS)).child(w::tip(div().id(("git-ask-commit", i)).flex_1().min_w_0().truncate().child(c.subject.clone()), c.subject.clone())).child(small(c.when.clone(), T::t3()))))
        .when(left > 0, |d| d.child(div().py(T::S_1).px(T::S_3).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).child(format!("and {left} more"))))
}

/// Git's own words (`.gt-words`), as it printed them; long ones scroll in their place.
fn git_words(t: SharedString) -> Stateful<Div> {
    div().id("git-ask-words").max_h(S::WORDS_MAX).overflow_y_scroll().rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg1()).py(T::S_2).px(T::S_3)
        .text_size(T::TX_META).line_height(relative(1.55)).font_family(T::MONO_DS).text_color(T::t2()).child(t)
}

/// What a question says over its fields.
#[derive(Clone)]
pub enum Say { Words(SharedString), Lose(Vec<w::Lose>, usize), Commits(Vec<Commit>, usize), /** What git itself printed. */ Git(SharedString) }
/// A commit of such a list. (The shared list's rows have no place for its day.)
#[derive(Clone, Default)]
pub struct Commit { short: SharedString, subject: SharedString, when: SharedString }

#[derive(Clone, Debug, PartialEq)]
enum Is { Text { hint: SharedString, git: bool, mono: bool, not: String }, Area, Check, /** Each its value, its words and a line under them. */ Select(Vec<(String, String, String)>), Tiles(Vec<(String, String, String)>) }
/// A field: what is in it is a word ("1" and "" of a check).
#[derive(Clone, Debug, PartialEq)]
pub struct Field { name: &'static str, label: SharedString, desc: SharedString, value: String, is: Is }

impl Field {
    fn of(name: &'static str, label: &str, value: &str, desc: &str, is: Is) -> Field { Field { name, label: label.to_string().into(), desc: desc.to_string().into(), value: value.into(), is } }
    /// It must have words.
    pub fn text(name: &'static str, label: &str, value: &str, hint: &str) -> Field { Self::of(name, label, value, "", Is::Text { hint: hint.to_string().into(), git: false, mono: false, not: String::new() }) }
    /// A name git must take.
    pub fn name_of_git(mut self) -> Field { if let Is::Text { git, .. } = &mut self.is { *git = true; } self }
    pub fn mono(mut self) -> Field { if let Is::Text { mono, .. } = &mut self.is { *mono = true; } self }
    /// Another than it has now.
    fn not(mut self, now: &str) -> Field { if let Is::Text { not, .. } = &mut self.is { *not = now.into(); } self }
    pub fn area(name: &'static str, label: &str, value: &str, desc: &str) -> Field { Self::of(name, label, value, desc, Is::Area) }
    pub fn check(name: &'static str, label: &str, on: bool, desc: &str) -> Field { Self::of(name, label, if on { "1" } else { "" }, desc, Is::Check) }
    pub fn select(name: &'static str, label: &str, on: &str, opts: Vec<(String, String)>, desc: &str) -> Field { Self::choice(name, label, on, opts.into_iter().map(|(v, t)| (v, t, String::new())).collect(), desc) }
    pub fn choice(name: &'static str, label: &str, on: &str, opts: Vec<(String, String, String)>, desc: &str) -> Field { Self::of(name, label, on, desc, Is::Select(opts)) }
    fn tiles<const N: usize>(name: &'static str, label: &str, on: &str, opts: [(&str, String, String); N]) -> Field { Self::of(name, label, on, "", Is::Tiles(opts.into_iter().map(|(v, a, b)| (v.to_string(), a, b)).collect())) }

    /// Why its words do not do, "" when they do; `None`: there are none and it waits.
    fn wrong(&self, v: &str) -> Option<&'static str> {
        let Is::Text { git, not, .. } = &self.is else { return Some("") };
        let v = v.trim();
        if v.is_empty() { None } else if !not.is_empty() && v == not { Some("That is its name now") } else if *git { Some(bad_name(v)) } else { Some("") }
    }
}

/// A question or a form.
#[derive(Clone, Default)]
pub struct Question {
    pub title: SharedString,
    /// The choice the words turn on, over them.
    pub top: Vec<Field>,
    pub says: Vec<Say>,
    pub fields: Vec<Field>,
    /// "" : there is nothing to do but to close it.
    pub ok: SharedString,
    pub icon: Option<Ico>,
    pub danger: bool,
    /// Another answer beside the yes, and whether it is a danger.
    pub alt: Option<(SharedString, bool)>,
    /// It starts in its first field, and is wider.
    pub form: bool,
    pub wide: bool,
    /// The yes waits (there is nothing to merge).
    pub held: bool,
    /// It changed since it was asked.
    pub stale: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Answer { Yes, Alt }
/// What the fields hold.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Vals(Vec<(&'static str, String)>);
impl Vals {
    pub fn has(&self, name: &str) -> bool { self.0.iter().any(|v| v.0 == name) }
    pub fn get(&self, name: &str) -> String { self.0.iter().find(|v| v.0 == name).map(|v| v.1.trim().to_string()).unwrap_or_default() }
    pub fn on(&self, name: &str) -> bool { self.get(name) == "1" }
    fn num(&self, name: &str) -> u64 { self.get(name).parse().unwrap_or(1) }
}

type Submit = Rc<dyn Fn(Answer, &Vals, Hand, &mut App)>;
/// A field changed (`&'static str` its name).
type Change = Rc<dyn Fn(&'static str, &Vals, Hand, &mut App)>;

/// A dialog's own padded box, which scrolls as a whole. (The shared layer's clips at its padding, and with it the
/// ring of a button in the last row.)
pub fn card(id: &'static str) -> Stateful<Div> { div().id(id).w_full().min_h_0().max_h_full().overflow_y_scroll().pt(T::S_3).px(T::S_2).pb(T::S_4) }

/// Open it, over the window.
pub fn open(q: Question, submit: Submit, change: Option<Change>, cx: &mut App) {
    crate::with_window(cx, move |window, cx| {
        let width = if q.wide { T::FORM_W_WIDE } else if q.form { T::FORM_W } else { T::ASK_W };
        let back = window.focused(cx);
        let q_first = q.fields.first().filter(|_| q.form).map(|f| f.name);
        let sheet = cx.new(|cx| Sheet::new(q, submit, change, window, cx));
        let first = sheet.read(cx).first(cx);
        let s2 = sheet.clone();
        LAST.with(|l| *l.borrow_mut() = sheet.downgrade());
        put(sheet, width, back, window, cx);
        window.focus(&first, cx);
        // What a first field holds is chosen: a letter takes its place.
        if let Some(Input::Text(e)) = q_first.and_then(|n| s2.read(cx).boxes.get(n)) { e.clone().update(cx, |e, cx| e.select_all(window, cx)); }
    });
}
/// On the shared layer, which closes at a press outside whatever goes on in it: one that works is put back at once, as
/// Esc does not close it either. (Signed out, nothing is waited for.)
fn put(sheet: Entity<Sheet>, width: Pixels, back: Option<FocusHandle>, window: &mut Window, cx: &mut App) {
    let me = sheet.downgrade();
    w::modal_pinned(window, cx, width, sheet.into(), move |window, cx| {
        if let Some(s) = me.upgrade().filter(|s| s.read(cx).busy.is_some() && online(cx)) {
            let no = s.read(cx).no.clone();
            put(s, width, back.clone(), window, cx);
            return window.focus(&no, cx);
        }
        let _ = me.update(cx, |s, _| s.gone = true);
        if let Some(b) = &back { window.focus(b, cx); }
    });
}
/// For the driver: the question that is open, or Null.
pub fn props(cx: &App) -> Value { LAST.with(|l| l.borrow().upgrade()).filter(|s| !s.read(cx).gone).map_or(Value::Null, |s| s.read(cx).props(cx)) }
/// For the driver: the open question's yes, or the other answer beside it.
pub fn reply(alt: bool, cx: &mut App) { if let Some(s) = LAST.with(|l| l.borrow().upgrade()).filter(|s| !s.read(cx).gone) { s.update(cx, |s, cx| s.answer(if alt { Answer::Alt } else { Answer::Yes }, cx)); } }
/// A form that closes at its yes, and then does it.
pub fn form(at: &At, q: Question, done: impl Fn(&At, &Vals, &mut App) + 'static, cx: &mut App) {
    let (at, what) = (at.clone(), q.title.clone());
    open(q, Rc::new(move |_, v, h, cx| { h.close(cx); if !at.left(&what, cx) { done(&at, v, cx) } }), None, cx);
}

/// The caller's hand on the open dialog; once it is closed it does nothing.
#[derive(Clone)]
pub struct Hand(WeakEntity<Sheet>);
impl Hand {
    fn with(&self, cx: &mut App, f: impl FnOnce(&mut Sheet, &mut Context<Sheet>) + 'static) { let s = self.0.clone(); cx.defer(move |cx| { let _ = s.update(cx, |s, cx| if !s.gone { f(s, cx); cx.notify(); }); }); }
    pub fn open(&self, cx: &App) -> bool { self.0.upgrade().is_some_and(|s| !s.read(cx).gone) }
    /// Close it.
    pub fn close(&self, cx: &mut App) {
        let s = self.0.clone();
        crate::with_window(cx, move |window, cx| if s.update(cx, |s, _| { s.busy = None; !s.gone }).unwrap_or(false) { w::close_dialog(window, cx) });
    }
    /// It did not go: why, in it.
    fn refuse(&self, why: String, cx: &mut App) { self.with(cx, |s, _| { s.busy = None; s.alert = why.into(); }) }
    /// The words for this choice could not be read: no yes to it.
    fn refuse_held(&self, why: String, cx: &mut App) { self.with(cx, |s, _| { s.q.held = true; s.alert = why.into(); }) }
    /// Another question in its place; its choice and its fields stay.
    fn draw(&self, q: Question, stale: bool, cx: &mut App) {
        self.with(cx, move |s, cx| {
            // Something else may be lost now: the yes is not where the keys are.
            if stale { let f = s.no.clone(); crate::with_window(cx, move |window, cx| window.focus(&f, cx)); }
            s.busy = None;
            s.alert = if stale { w::form::STALE.into() } else { "".into() };
            s.q = Question { top: std::mem::take(&mut s.q.top), fields: std::mem::take(&mut s.q.fields), form: s.q.form, wide: s.q.wide, alt: s.q.alt.take(), ..q };
        })
    }
    fn hold(&self, on: bool, cx: &mut App) { self.with(cx, move |s, _| s.q.held = on) }
    /// Its words are on their way.
    fn reading(&self, title: String, cx: &mut App) { self.with(cx, move |s, _| { s.q.title = title.into(); s.q.held = true; s.q.says = vec![Say::Words("Reading…".into())]; }) }
    fn says(&self, says: Vec<Say>, held: bool, cx: &mut App) { self.with(cx, move |s, _| { s.q.says = says; s.q.held = held; }) }
    fn set(&self, name: &'static str, v: String, cx: &mut App) {
        let s = self.0.clone();
        crate::with_window(cx, move |window, cx| { let _ = s.update(cx, |s, cx| match s.boxes.get(name) { Some(Input::Area(e)) => e.clone().update(cx, |e, cx| e.set_value(v, window, cx)), Some(Input::Text(e)) => e.clone().update(cx, |e, cx| e.set_value(v, window, cx)), None => {} }); });
    }
}

enum Input { Text(Entity<w::InputState>), Area(Entity<w::TextareaState>) }

pub struct Sheet {
    q: Question,
    boxes: HashMap<&'static str, Input>,
    /// A choice's focus.
    foci: HashMap<&'static str, FocusHandle>,
    alert: SharedString,
    busy: Option<Answer>,
    gone: bool,
    submit: Submit,
    change: Option<Change>,
    focus: FocusHandle,
    no: FocusHandle,
    _subs: Vec<Subscription>,
}

impl Sheet {
    fn new(q: Question, submit: Submit, change: Option<Change>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let mut boxes = HashMap::new();
        let mut foci = HashMap::new();
        let mut subs = vec![];
        for f in q.top.iter().chain(&q.fields) {
            let v = f.value.clone();
            match &f.is {
                Is::Text { hint, .. } => {
                    let e = cx.new(|cx| w::InputState::new(window, cx).placeholder(hint.clone()).default_value(v));
                    subs.push(cx.subscribe_in(&e, window, |s: &mut Sheet, _, e: &w::InputEvent, _, cx| match e {
                        w::InputEvent::PressEnter { .. } => s.answer(Answer::Yes, cx),
                        w::InputEvent::Change => cx.notify(),
                        _ => {}
                    }));
                    boxes.insert(f.name, Input::Text(e));
                }
                Is::Area => { let e = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(3, 8).default_value(v)); boxes.insert(f.name, Input::Area(e)); }
                _ => { foci.insert(f.name, super::branches::stop(cx)); }
            }
        }
        let alert = if q.stale { w::form::STALE.into() } else { "".into() };
        Sheet { q, boxes, foci, alert, busy: None, gone: false, submit, change, focus: cx.focus_handle(), no: super::branches::stop(cx), _subs: subs }
    }

    /// Where the keys start: a form's first field to write in, a question's Cancel.
    fn first(&self, cx: &App) -> FocusHandle {
        if !self.q.form { return self.no.clone(); }
        // (A field to write in before one to choose from.)
        let Some(f) = self.q.fields.iter().find(|f| self.boxes.contains_key(f.name)).or(self.q.fields.first()) else { return self.no.clone() };
        match self.boxes.get(f.name) { Some(Input::Text(e)) => e.focus_handle(cx), Some(Input::Area(e)) => e.focus_handle(cx), None => self.foci.get(f.name).cloned().unwrap_or_else(|| self.focus.clone()) }
    }

    fn value(&self, f: &Field, cx: &App) -> String { match self.boxes.get(f.name) { Some(Input::Text(e)) => e.read(cx).value().to_string(), Some(Input::Area(e)) => e.read(cx).value().to_string(), None => f.value.clone() } }
    fn vals(&self, cx: &App) -> Vals { Vals(self.q.top.iter().chain(&self.q.fields).map(|f| (f.name, self.value(f, cx))).collect()) }
    /// The yes waits: for words, for better ones, or for the server's.
    fn waits(&self, cx: &App) -> bool { self.q.held || self.q.fields.iter().any(|f| f.wrong(&self.value(f, cx)) != Some("")) }

    fn answer(&mut self, a: Answer, cx: &mut Context<Self>) {
        if self.busy.is_some() || self.gone || self.q.ok.is_empty() || self.waits(cx) { return; }
        self.busy = Some(a);
        self.alert = "".into();
        let (f, v, h) = (self.submit.clone(), self.vals(cx), Hand(cx.weak_entity()));
        cx.defer(move |cx| f(a, &v, h, cx));
        cx.notify();
    }
    fn put(&mut self, name: &'static str, v: String, cx: &mut Context<Self>) {
        if self.busy.is_some() { return; }
        let Some(f) = self.q.top.iter_mut().chain(&mut self.q.fields).find(|f| f.name == name) else { return };
        if f.value == v { return; }
        f.value = v;
        cx.notify();
        if let Some(c) = self.change.clone() { let (v, h) = (self.vals(cx), Hand(cx.weak_entity())); cx.defer(move |cx| c(name, &v, h, cx)); }
    }
    fn close(&self, cx: &mut Context<Self>) { if self.busy.is_none() { Hand(cx.weak_entity()).close(cx); } }

    fn field(&self, f: &Field, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let name = f.name;
        let small = |t: SharedString, c: Hsla| div().text_size(T::TX_META).line_height(relative(1.45)).text_color(c).child(t);
        let ring = self.foci.get(name).is_some_and(|h| h.is_focused(window)) && window.last_input_was_keyboard();
        let lined = |d: Div| if f.label.is_empty() { d } else { d.child(div().mb(T::S_2).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).child(f.label.clone())) };
        let id = |i: usize| ElementId::from((SharedString::from(format!("git-ask-{name}")), i));
        match &f.is {
            Is::Text { mono, .. } => {
                let Some(Input::Text(e)) = self.boxes.get(name) else { return div().into_any_element() };
                let why = f.wrong(&e.read(cx).value()).unwrap_or("");
                lined(div().flex().flex_col()).child(w::input(e).when(*mono, |i| i.font_family(T::MONO_DS)).when(!why.is_empty(), |i| i.border_color(T::bad()))).when(!why.is_empty(), |d| d.child(small(why.into(), T::bad()).mt(T::S_2))).into_any_element()
            }
            Is::Area => {
                let Some(Input::Area(e)) = self.boxes.get(name) else { return div().into_any_element() };
                lined(div().flex().flex_col()).child(w::textarea(e).px(S::AREA_PX).py(S::AREA_PY)).when(!f.desc.is_empty(), |d| d.child(small(f.desc.clone(), T::t3()).mt(T::S_2))).into_any_element()
            }
            Is::Check => {
                let on = f.value == "1";
                let flip = cx.listener(move |s, _: &ClickEvent, _, cx| s.put(name, if on { String::new() } else { "1".into() }, cx));
                // The whole row is the control: a press, or Space on it.
                div().id(id(0)).relative().flex().flex_col().rounded(T::R_CTL).cursor_pointer().on_click(flip)
                    .when_some(self.foci.get(name), |d, h| d.track_focus(h).tab_index(0))
                    .when(ring, |d| d.child(div().absolute().top(-S::RING).left(-S::RING).right(-S::RING).bottom(-S::RING).rounded(T::R_CTL).border_2().border_color(T::accent())))
                    .child(w::check(id(1), f.label.clone(), on, |_, _, _| {}))
                    .when(!f.desc.is_empty(), |d| d.child(small(f.desc.clone(), T::t3()).mt(T::S_1).pl(T::CHECKBOX + T::S_2))).into_any_element()
            }
            Is::Select(opts) => {
                let on = opts.iter().position(|o| o.0 == f.value).unwrap_or(0);
                let vals: Rc<Vec<String>> = Rc::new(opts.iter().map(|o| o.0.clone()).collect());
                let pick = { let (me, vals) = (cx.weak_entity(), vals.clone()); move |i: usize, cx: &mut App| if let Some(v) = vals.get(i).cloned() { let _ = me.update(cx, |s, cx| s.put(name, v, cx)); } };
                // (Tab does not stop at the shared one: here it does, and the arrows choose.)
                let keys = vals;
                let p2 = pick.clone();
                let list = w::dropdown_of(id(0), opts.iter().map(|o| o.1.clone().into()).collect(), on, self.busy.is_some(), true, move |i, _, cx| p2(i, cx));
                // The shared field's own list has labels alone: where a choice has a line under it, a press opens the shared
                // menu with those. 4a: the shared select, once it takes them.
                let lines = opts.iter().any(|o| !o.2.is_empty()).then(|| {
                    let rows: Vec<w::MenuRow> = opts.iter().enumerate().map(|(i, o)| w::MenuRow::item(i.to_string(), o.1.clone()).desc(o.2.clone()).on(i == on)).collect();
                    let at = w::Anchor::of(id(102), window, cx);
                    let a2 = at.clone();
                    let opener: SharedString = id(0).to_string().into();
                    div().id(id(101)).absolute().inset_0().when(self.busy.is_none(), |d| d.cursor_pointer()).child(at.measure()).on_click(cx.listener(move |s, _: &ClickEvent, _, cx| {
                        cx.stop_propagation();
                        if s.busy.is_some() { return; }
                        let (rows, at, opener, pick) = (rows.clone(), a2.bounds(), opener.clone(), pick.clone());
                        cx.defer(move |cx| w::open_menu(cx, w::Placement::Below(at), rows, w::MenuOpts { select: true, opener: Some(opener), ..Default::default() }, move |i, _, cx| if let Ok(i) = i.parse() { pick(i, cx) }));
                    }))
                });
                let list = div().id(id(100)).relative().when_some(self.foci.get(name), |d, h| d.track_focus(h))
                    .on_key_down(cx.listener(move |s, e: &KeyDownEvent, _, cx| {
                        let to = match e.keystroke.key.as_str() { "down" => (on + 1).min(keys.len() - 1), "up" => on.saturating_sub(1), "home" => 0, "end" => keys.len() - 1, "enter" if s.q.form => { cx.stop_propagation(); return s.answer(Answer::Yes, cx) } _ => return };
                        cx.stop_propagation();
                        s.put(name, keys[to].clone(), cx);
                    }))
                    .when(ring, |d| d.child(div().absolute().top(-S::RING).left(-S::RING).right(-S::RING).bottom(-S::RING).rounded(T::R_CTL + S::RING).border_2().border_color(T::accent())))
                    .child(list).children(lines);
                lined(div().flex().flex_col()).child(list).when(!f.desc.is_empty(), |d| d.child(small(f.desc.clone(), T::t3()).mt(T::S_2))).into_any_element()
            }
            Is::Tiles(opts) => {
                let on = opts.iter().position(|o| o.0 == f.value).unwrap_or(0);
                let vals: Rc<Vec<String>> = Rc::new(opts.iter().map(|o| o.0.clone()).collect());
                let keys = vals.clone();
                // Under each other, each with its whole words (`ds-opts--col`).
                let row = div().id(id(100)).flex().flex_col().gap(T::S_2).when_some(self.foci.get(name), |d, h| d.track_focus(h).tab_index(0))
                    .on_key_down(cx.listener(move |s, e: &KeyDownEvent, _, cx| {
                        let d = match e.keystroke.key.as_str() { "right" | "down" => 1, "left" | "up" => keys.len() - 1, "enter" if s.q.form => { cx.stop_propagation(); return s.answer(Answer::Yes, cx) } _ => return };
                        cx.stop_propagation();
                        s.put(name, keys[(on + d) % keys.len()].clone(), cx);
                    }))
                    .children(opts.iter().enumerate().map(|(i, (_, title, desc))| {
                        let v = vals[i].clone();
                        div().id(id(i)).relative().min_w_0().flex().flex_col().justify_center().gap(T::S_05).min_h(S::TILE_H).py(T::S_2).px(T::S_3).rounded(T::R_CTL).border_1().cursor_pointer()
                            .border_color(if i == on { T::accent() } else { T::line_2() }).bg(if i == on { T::bg3() } else { T::bg2() }).hover(|d| d.bg(T::bg3()))
                            .when(ring && i == on, |d| d.child(div().absolute().top(-S::RING).left(-S::RING).right(-S::RING).bottom(-S::RING).rounded(T::R_CTL + S::RING).border_2().border_color(T::accent())))
                            .on_click(cx.listener(move |s, _, _, cx| s.put(name, v.clone(), cx)))
                            .child(div().text_size(T::TX).line_height(relative(1.3)).font_weight(T::W_500).text_color(T::t1()).child(title.clone()))
                            .child(div().text_size(T::TX_META).line_height(relative(1.4)).text_color(T::t2()).child(desc.clone()))
                    }));
                lined(div().flex().flex_col()).child(row).into_any_element()
            }
        }
    }

    /// For the driver.
    pub fn props(&self, cx: &App) -> Value {
        json!({ "title": self.q.title.to_string(), "ok": self.q.ok.to_string(), "alt": self.q.alt.as_ref().map(|a| a.0.to_string()), "alert": self.alert.to_string(), "busy": self.busy.is_some(), "waits": self.waits(cx), "vals": self.vals(cx).0.into_iter().collect::<HashMap<_, _>>(),
            "says": self.q.says.iter().map(|s| match s { Say::Words(t) => json!(t.to_string()), Say::Lose(l, more) => json!({ "rows": l.iter().map(|l| format!("{} {}", l.mark, l.name)).collect::<Vec<_>>(), "more": more }), Say::Commits(l, more) => json!({ "rows": l.iter().map(|l| format!("{} {}", l.short, l.subject)).collect::<Vec<_>>(), "more": more }), Say::Git(t) => json!({ "git": t.to_string() }) }).collect::<Vec<_>>() })
    }
}

impl Render for Sheet {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-ask");
        let top: Vec<_> = self.q.top.clone().iter().map(|f| self.field(f, window, cx)).collect();
        let fields: Vec<_> = self.q.fields.clone().iter().map(|f| self.field(f, window, cx)).collect();
        let (q, busy) = (&self.q, self.busy);
        let words = |t: SharedString| div().text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t2()).child(t);
        // (Over a form's fields its list keeps 12 more under it.)
        let form = q.form;
        let intro = move |d: Div| d.when(form, |d| d.mb(T::S_3));
        let says = q.says.iter().map(|s| match s { Say::Words(t) => words(t.clone()).into_any_element(), Say::Lose(l, more) => intro(w::lose_list(l, *more)).into_any_element(), Say::Commits(l, more) => intro(commit_list(l, *more)).into_any_element(), Say::Git(t) => git_words(t.clone()).into_any_element() });
        let waits = self.waits(cx);
        let button = |id: &'static str, a: Answer, label: SharedString, icon: Option<Ico>, kind: w::Kind| {
            if busy == Some(a) { return w::busy(id, label, kind, w::Ctl::Normal); }
            let b = match kind { w::Kind::Danger => w::danger(id, label), w::Kind::Primary => w::primary(id, label), _ => w::button(id, label) };
            let b = match icon { Some(i) => b.icon(gpui_component::Icon::new(i)), None => b };
            w::disabled(b, waits || busy.is_some()).on_click(cx.listener(move |s, _, _, cx| s.answer(a, cx)))
        };
        let foot = div().flex().flex_wrap().justify_end().items_center().gap(T::S_2).pt(T::S_3).px(T::S_3)
            .child(w::disabled(w::button("git-ask-no", if q.ok.is_empty() { "Close" } else { "Cancel" }), busy.is_some()).track_focus(&self.no).on_click(cx.listener(|s, _, _, cx| s.close(cx))))
            .when_some(q.alt.clone(), |d, (label, danger)| d.child(button("git-ask-alt", Answer::Alt, label, None, if danger { w::Kind::Danger } else { w::Kind::Default })))
            .when(!q.ok.is_empty(), |d| d.child(button("git-ask-ok", Answer::Yes, q.ok.clone(), q.icon.clone(), if q.danger { w::Kind::Danger } else { w::Kind::Primary })));
        let body = div().flex().flex_col().w_full()
            .child(div().px(T::S_3).py(T::S_1).text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(q.title.clone()))
            .child(div().flex().flex_col().gap(T::S_3).px(T::S_3).py(T::S_1).when(!self.alert.is_empty(), |d| d.child(w::alert_line(self.alert.clone()))).children(top).children(says).children(fields))
            .child(foot);
        card("git-ask").on_key_down(cx.listener(|s, e: &KeyDownEvent, _, cx| if e.keystroke.key == "escape" { cx.stop_propagation(); s.close(cx); })).child(body).focus_trap("git-ask-trap", &self.focus)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::store::{tests::filled, wired, Caps};
    use crate::git::diff::web::{fixture, run as web};
    use core::prelude::v1::test;

    fn text(q: &Question) -> Vec<String> {
        q.says.iter().map(|s| match s { Say::Words(w) => w.to_string(), Say::Lose(l, more) => format!("{} rows, {} {}, {more} more", l.len(), l[0].mark, l[0].name), Say::Commits(l, more) => format!("{} rows, {} {}, {more} more", l.len(), l[0].short, l[0].subject), Say::Git(t) => format!("git: {t}") }).collect()
    }

    /// The server's own words, in its order: what it does, the commits, the files, the note.
    #[test]
    fn a_preview_as_a_question() {
        let p = &fixture("preview-reset")["preview"];
        let q = asked(p);
        assert_eq!((q.title.as_ref(), q.ok.as_ref(), q.danger, q.icon.is_some()), ("Reset dev to 02d568f?", "Reset and discard", true, true));
        assert_eq!(text(&q), ["2 commits leave dev and your changes to 7 files are lost", "2 rows, ad5ed50 Ignore the helper, 0 more", "7 rows, R docs/new name.md, 0 more", "1 of these commits is on no other branch"]);
        let m = json!({ "body": "3 commits come into dev", "note": "This will conflict", "commits": [{ "hash": "0123456789", "subject": "One" }], "moreCommits": 2, "conflicts": [{ "file": "a.js", "status": "conflicted" }] });
        let q = Question { says: merge_says(&m), ..Default::default() };
        assert_eq!(text(&q), ["3 commits come into dev", "1 rows, 0123456 One, 2 more", "This will conflict", "1 rows, ! a.js, 0 more"]);
    }

    /// Which names git takes, as the web's own check has it.
    #[test]
    fn names_as_the_web_checks_them() {
        let names = ["fix/login", "a b", "a~1", "a^", "a:b", "a?", "a*", "a[b", "a\\b", "-a", "a..b", "a.lock", "a/", "a.locked", "é", " a ", "a-", "/a", "", "a\u{a0}b"];
        let path = json!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../app/vendor/crundi-git.js"));
        let js = format!(r#"input.map(eval('(' + /var NAME_CHECK = (function[\s\S]*?\}});/.exec(require('fs').readFileSync({path}, 'utf8'))[1] + ')'))"#);
        let mine: Vec<Value> = names.iter().map(|n| json!(bad_name(n))).collect();
        if let Some(w) = web(&js, &json!(names)) { assert_eq!(json!(mine), w); }
        assert_eq!((bad_name("fix/login"), bad_name("a b").is_empty()), ("", false));
    }

    #[test]
    fn what_is_said_and_in_which_order() {
        assert_eq!(merge_message("feature/x", "main", false), "Merge branch 'feature/x'");
        assert_eq!(merge_message("origin/x", "dev", true), "Merge remote-tracking branch 'origin/x' into dev");
        assert_eq!(merge_message("0123abc", "dev", false), "Merge commit '0123abc' into dev");
        let row = |h: &str| Rc::new(GraphRow { hash: h.into(), ..Default::default() });
        let graph = [row("new"), row("mid"), row("old")];
        assert_eq!(oldest_first(vec![graph[0].clone(), graph[2].clone(), graph[1].clone()], &graph), ["old", "mid", "new"]);
        // One that a search hides stands where its date puts it.
        let on = |h: &str, day: u32| Rc::new(GraphRow { hash: h.into(), date: format!("2026-01-{day:02}T09:00:00Z"), ..Default::default() });
        let graph = [on("d", 8), on("b", 4)];
        assert_eq!(oldest_first(vec![on("e", 9), graph[0].clone(), on("a", 2), on("c", 6), graph[1].clone()], &graph), ["a", "b", "c", "d", "e"]);
        let two = GraphRow { short: "abc".into(), parents: vec!["1111111aa".into(), "2222222bb".into()], ..Default::default() };
        let Is::Tiles(t) = side_of(&two, "Revert").fields.remove(0).is else { panic!() };
        assert_eq!((t[0].2.as_str(), t[1].2.as_str()), ("First parent 1111111: what the merge brought in is taken out", "Second parent 2222222: what the other side lacked is taken out"));
    }

    struct Win(AnyView);
    impl Render for Win { fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement { div().size_full().child(self.0.clone()).child(w::modal_layer(cx)).child(w::ask_layer(cx)).child(super::super::branches::layer(cx)) } }
    fn window<'a>(cx: &'a mut TestAppContext) -> (At, &'a mut VisualTestContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); w::init(cx); crundi_shell::init(cx); });
        let store = cx.update(|cx| cx.new(|_| filled(json!([]), |_| {})));
        let (_, cx) = cx.add_window_view(|_, cx| { let v = cx.new(|_| gpui::Empty); Win(v.into()) });
        cx.simulate_resize(size(px(1000.), px(700.)));
        cx.update(|window, _| window.activate_window());
        open_project("demo", cx);
        (At { store, repo: String::new(), place: Default::default(), under: None, pass: Rc::new(|_, _, _| {}), failed: None, shows: Rc::new(|_| true) }, cx)
    }
    fn sheet(cx: &mut VisualTestContext) -> Value { cx.run_until_parked(); cx.update(|_, cx| props(cx)) }

    /// A form starts in its field, holds its yes until the words do, and Esc closes it alone.
    #[gpui::test]
    fn a_form_by_the_keys(cx: &mut TestAppContext) {
        let (at, cx) = window(cx);
        let got: Rc<RefCell<Vec<Vals>>> = Rc::default();
        let g = got.clone();
        let q = || Question { title: "Rename dev".into(), ok: "Rename".into(), fields: vec![Field::text("to", "New name", "dev", "").name_of_git().not("dev"), Field::check("also", "Also", true, "")], form: true, ..Default::default() };
        let a2 = at.clone();
        cx.update(|_, cx| form(&a2, q(), move |_, v, _| g.borrow_mut().push(v.clone()), cx));
        assert_eq!((sheet(cx)["waits"].as_bool(), got.borrow().len()), (Some(true), 0));
        cx.simulate_keystrokes("enter");
        assert!(got.borrow().is_empty(), "that is its name now");
        cx.simulate_input("x");
        assert_eq!(sheet(cx)["vals"]["to"], "x");
        cx.simulate_keystrokes("enter");
        assert!(sheet(cx).is_null());
        assert_eq!((got.borrow()[0].get("to"), got.borrow()[0].on("also")), ("x".into(), true));
        cx.update(|_, cx| form(&at, q(), |_, _, _| panic!("closed, not answered"), cx));
        assert!(!sheet(cx).is_null());
        cx.simulate_keystrokes("escape");
        assert!(sheet(cx).is_null());
    }

    /// A question starts on Cancel; another in its place says that it changed, keeps the choice, and goes back to Cancel.
    #[gpui::test]
    fn a_question_that_changed(cx: &mut TestAppContext) {
        let (_, cx) = window(cx);
        let got: Rc<RefCell<Vec<(Answer, Hand)>>> = Rc::default();
        let (g, seen) = (got.clone(), Rc::new(RefCell::new(vec![])));
        let s2 = seen.clone();
        let q = Question { top: vec![reset_modes("dev", "02d568f")], ..asked(&fixture("preview-reset")["preview"]) };
        let change: Change = Rc::new(move |n, v, _, _| s2.borrow_mut().push((n, v.get(n))));
        let q2 = q.clone();
        cx.update(|_, cx| open(q2, Rc::new(move |a, _, h, _| g.borrow_mut().push((a, h))), Some(change.clone()), cx));
        assert_eq!(sheet(cx)["vals"]["mode"], "mixed");
        // (A button is pressed when the key comes up.)
        cx.simulate_keystrokes("enter");
        cx.simulate_event(KeyUpEvent { keystroke: Keystroke::parse("enter").unwrap() });
        assert!(sheet(cx).is_null() && got.borrow().is_empty(), "Enter is Cancel: nothing is lost by it");

        let g = got.clone();
        cx.update(|_, cx| open(q, Rc::new(move |a, _, h, _| g.borrow_mut().push((a, h))), Some(change), cx));
        sheet(cx);
        let s = LAST.with(|l| l.borrow().upgrade()).unwrap();
        cx.update(|window, cx| { let f = s.read(cx).foci["mode"].clone(); window.focus(&f, cx) });
        cx.simulate_keystrokes("right");
        assert_eq!((sheet(cx)["vals"]["mode"].as_str(), seen.borrow().as_slice()), (Some("hard"), [("mode", "hard".to_string())].as_slice()));
        s.update(cx, |s, cx| { s.answer(Answer::Yes, cx); s.answer(Answer::Yes, cx) });
        assert_eq!((sheet(cx)["busy"].as_bool(), got.borrow().len()), (Some(true), 1), "once");
        cx.simulate_keystrokes("escape");
        assert!(!sheet(cx).is_null(), "not while it works");
        let h = got.borrow()[0].1.clone();
        cx.update(|_, cx| h.draw(asked(&fixture("do-stale")["preview"]), true, cx));
        let now = sheet(cx);
        assert_eq!((now["title"].as_str(), now["alert"].as_str(), now["busy"].as_bool(), now["vals"]["mode"].as_str()), (Some("Discard your changes to 2 files?"), Some(w::form::STALE), Some(false), Some("hard")));
        cx.update(|window, cx| assert!(s.read(cx).no.is_focused(window)));
        cx.update(|_, cx| h.close(cx));
        assert!(sheet(cx).is_null());
        cx.update(|_, cx| h.refuse("late".into(), cx));
        assert!(sheet(cx).is_null());
    }

    /// The branches: what a word finds, a new one first, the keys over them, one in another folder not taken.
    #[gpui::test]
    fn the_branches_by_the_keys(cx: &mut TestAppContext) {
        let (at, cx) = window(cx);
        let refs = at.store.read_with(cx, |s, _| s.refs("").unwrap().held.clone().unwrap());
        cx.update(|window, cx| {
            // (No server here: nothing is asked again.)
            let v = cx.new(|cx| super::super::branches::Branches::new(at, window, cx));
            let f = v.read(cx).focus(cx);
            super::super::branches::pop(Bounds::default(), v.into(), &f, window, cx);
        });
        cx.run_until_parked();
        assert!(cx.update(|_, cx| super::super::branches::pop_open(cx)));
        cx.simulate_input("nothing like it");
        cx.simulate_keystrokes("enter");
        cx.run_until_parked();
        assert!(cx.update(|_, cx| super::super::branches::pop_open(cx)), "a name git does not take: it stays");
        cx.simulate_keystrokes("escape");
        cx.run_until_parked();
        assert!(!cx.update(|_, cx| super::super::branches::pop_open(cx)));
        assert!(refs.branches.len() > 1);
    }

    // ── with a server that the test answers for ──

    const ALL: Caps = Caps { repos: true, graph: true, commit_act: true, stash_parts: true };
    /// The window, with "demo" open and its server in the test's hands; what is said to the screen it was asked from.
    fn served<'a>(cx: &'a mut TestAppContext) -> (At, Rc<RefCell<Vec<String>>>, &'a mut VisualTestContext) {
        wired::start();
        let (mut at, cx) = window(cx);
        let said: Rc<RefCell<Vec<String>>> = Rc::default();
        let s = said.clone();
        at.pass = Rc::new(move |x, _, _| s.borrow_mut().push(format!("{x:?}")));
        (at, said, cx)
    }
    fn open_project(name: &str, cx: &mut VisualTestContext) { cx.update(|_, cx| crundi_shell::stores(cx).projects.update(cx, |p, _| p.open = name.into())); cx.run_until_parked(); }
    fn answer(what: &str, r: Value, cx: &mut VisualTestContext) -> Value {
        cx.run_until_parked();
        let r = if r["ok"] == true { Ok(r) } else { Err(fail(r)) };
        let sent = cx.update(|_, cx| wired::answer(what, ALL, Some(r), cx));
        cx.run_until_parked();
        sent
    }
    fn fail(v: Value) -> Fail { let t = |k: &str| v[k].as_str().unwrap_or("").to_string(); Fail { code: t("code"), error: t("error"), detail: t("detail"), answer: v } }
    fn act(d: Do, at: &At, cx: &mut VisualTestContext) { let at = at.clone(); cx.update(|window, cx| go(d, &at, window, cx)); cx.run_until_parked(); }
    fn press(a: Answer, cx: &mut VisualTestContext) { let s = LAST.with(|l| l.borrow().upgrade()).expect("a question"); s.update(cx, |s, cx| s.answer(a, cx)); cx.run_until_parked(); }
    fn toast(cx: &mut VisualTestContext) -> String { cx.run_until_parked(); cx.update(|_, cx| w::toast_text(cx).to_string()) }
    fn row(hash: &str) -> Rc<GraphRow> { Rc::new(GraphRow { hash: hash.into(), short: hash.into(), parents: vec!["p".into()], ..Default::default() }) }
    fn confirm(act: &str) -> Value { let mut v = fixture("do-confirm"); v["preview"]["act"] = json!(act); v }
    fn no_refs(at: &At, cx: &mut VisualTestContext) { at.store.update(cx, |s, _| *s = { let mut n = GitStore::new("demo"); (n.caps, n.list) = (s.caps, s.list.clone()); n }); }
    fn all_refs() -> Value { let mut v = fixture("refs"); v["ok"] = json!(true); v }

    /// Two projects' Git side by side in one window: what an act of one says
    /// goes to its own screen, never to the other's; one whose project is not
    /// on show is named in a toast. Which is on show is its store's project.
    #[gpui::test]
    fn two_projects_side_by_side_each_hears_its_own(cx: &mut TestAppContext) {
        let (demo, cx) = window(cx);
        let other = At { store: cx.update(|_, cx| cx.new(|_| { let mut s = filled(json!([]), |_| {}); s.project = "other".into(); s })), ..demo.clone() };
        let got: Rc<RefCell<Vec<String>>> = Rc::default();
        let sink = |name: &'static str| { let g = got.clone(); let f: Rc<dyn Fn(Failure, &mut App)> = Rc::new(move |f: Failure, _: &mut App| g.borrow_mut().push(format!("{name}: {}", f.fail.error))); Some(f) };
        let (demo, other) = (At { failed: sink("demo"), ..demo }, At { failed: sink("other"), ..other });
        let f = Fail { error: "It did not go".into(), ..Default::default() };
        cx.update(|_, cx| { tell(&demo, "push", &f, None, cx); tell(&other, "push", &f, None, cx); });
        assert_eq!(*got.borrow(), ["demo: It did not go"]);
        assert_eq!(toast(cx), "other: It did not go");
        cx.update(|_, cx| assert!(demo.here(cx) && !other.here(cx)));
        // The other project opened: the same acts, the other way round.
        open_project("other", cx);
        cx.update(|_, cx| { tell(&demo, "push", &f, None, cx); tell(&other, "push", &f, None, cx); });
        assert_eq!(*got.borrow(), ["demo: It did not go", "other: It did not go"]);
        assert_eq!(toast(cx), "demo: It did not go");
        cx.update(|_, cx| assert!(!demo.here(cx) && other.here(cx)));
    }

    /// While a yes is under way neither Esc nor a press outside closes its question, so what the server says to it is heard.
    #[gpui::test]
    fn a_press_outside_does_not_close_what_works(cx: &mut TestAppContext) {
        let (at, _, cx) = served(cx);
        act(Do::StashDrop("s1".into()), &at, cx);
        answer("/do", confirm("stash-drop"), cx);
        press(Answer::Yes, cx);
        for _ in 0..2 {
            cx.simulate_click(point(px(5.), px(5.)), Modifiers::default());
            cx.simulate_keystrokes("escape");
            assert_eq!(sheet(cx)["busy"], true, "it stays, and works on");
        }
        act(Do::StashDrop("s1".into()), &at, cx);
        assert_eq!(wired::waiting(), ["/api/git/do stash-drop"], "once");
        answer("/do", fixture("do-stale"), cx);
        assert_eq!((sheet(cx)["alert"].as_str(), sheet(cx)["busy"].as_bool()), (Some(w::form::STALE), Some(false)));
        cx.simulate_click(point(px(5.), px(5.)), Modifiers::default());
        assert!(sheet(cx).is_null(), "it works no more: a press outside is Cancel");

        // Its dialog gone all the same (another took its place), it asks again.
        act(Do::StashDrop("s1".into()), &at, cx);
        answer("/do", confirm("stash-drop"), cx);
        press(Answer::Yes, cx);
        cx.update(|_, cx| open(Question { title: "Another".into(), ..Default::default() }, Rc::new(|_, _, _, _| {}), None, cx));
        answer("/do", fixture("do-stale"), cx);
        assert_eq!((sheet(cx)["title"].as_str(), sheet(cx)["alert"].as_str()), (Some("Discard your changes to 2 files?"), Some(w::form::STALE)));

        // The sign-in ends meanwhile: nothing waits for ever.
        press(Answer::Yes, cx);
        cx.update(|_, cx| wired::answer("/do", ALL, None, cx));
        assert!(sheet(cx).is_null());
        assert!(!cx.update(|_, cx| busy("stash-drop", &at, cx)));
    }

    /// What comes after the person went to another project opens nothing there, and does nothing in the one they left.
    #[gpui::test]
    fn an_answer_for_a_project_left_meanwhile(cx: &mut TestAppContext) {
        let (at, _, cx) = served(cx);
        no_refs(&at, cx);
        let merge = || Do::Merge { from: "feature/x".into(), label: String::new(), into: None };
        act(merge(), &at, cx);
        open_project("other", cx);
        answer("/refs", all_refs(), cx);
        assert!(sheet(cx).is_null() && !wired::waiting().contains(&"/api/git/preview merge".into()), "the refs");
        open_project("demo", cx);
        act(merge(), &at, cx);
        open_project("other", cx);
        answer("/preview", json!({ "ok": true, "preview": { "title": "Merge", "commits": [{ "hash": "a" }] } }), cx);
        assert!(sheet(cx).is_null(), "the preview");
        for d in [Do::PushTo, Do::Upstream { branch: "dev".into(), now: String::new() }] {
            open_project("demo", cx);
            act(d, &at, cx);
            open_project("other", cx);
            answer("/refs", all_refs(), cx);
            assert!(sheet(cx).is_null());
        }
        open_project("demo", cx);
        act(Do::Rebase { onto: "main".into(), label: String::new(), branch: None }, &at, cx);
        open_project("other", cx);
        answer("/do", confirm("rebase"), cx);
        assert!(sheet(cx).is_null());
        assert_eq!(toast(cx), "Rebase was not done: demo is no longer on show");
        // A form left open: its yes does nothing there.
        open_project("demo", cx);
        act(Do::NewBranch { at: "abc".into(), label: String::new() }, &at, cx);
        cx.simulate_input("x");
        open_project("other", cx);
        press(Answer::Yes, cx);
        assert!(sheet(cx).is_null() && !wired::waiting().iter().any(|w| w.contains("branch-create")), "{:?}", wired::waiting());
        // Another repository of the same project.
        open_project("demo", cx);
        let at = At { shows: Rc::new(|_| false), ..at };
        act(Do::PushTo, &at, cx);
        answer("/refs", all_refs(), cx);
        assert!(sheet(cx).is_null());
        // How it ended is said with where it was; conflicts wait for the next screen of that project.
        act(Do::Pull { how: "" }, &at, cx);
        answer("/do", json!({ "ok": false, "code": "conflict", "error": "2 files are in conflict" }), cx);
        assert_eq!(toast(cx), "demo: 2 files are in conflict");
        assert_eq!(at.store.update(cx, |s, _| s.take_conflicts()), Some(String::new()));
    }

    /// An older server throws away one file at a time, after a question that says what else goes.
    #[gpui::test]
    fn discard_on_an_older_server(cx: &mut TestAppContext) {
        let (at, _, cx) = served(cx);
        let info = json!({ "ok": true, "files": [{ "file": "src/a.js", "status": "modified", "staged": false, "add": 2, "del": 1 }, { "file": "src/a.js", "status": "modified", "staged": true }, { "file": "new.txt", "status": "untracked", "staged": false }] });
        assert_eq!(older_discard(&["new.txt".into()], Some(&info))["body"], "The file is new, so it is deleted");
        cx.update(|_, cx| at.store.update(cx, |s, _| s.older_for_tests(info)));
        act(Do::Discard(vec!["src/a.js".into(), "new.txt".into()]), &at, cx);
        let q = sheet(cx);
        assert_eq!((q["title"].as_str(), q["says"][0].as_str(), q["says"][2].as_str()), (Some("Discard your changes to 2 files?"), Some("1 of them are new and are deleted. This cannot be undone."), Some("This server also throws away what is staged.")));
        press(Answer::Yes, cx);
        assert_eq!(answer("/discard", json!({ "ok": true }), cx), json!({ "project": "demo", "file": "src/a.js" }));
        assert_eq!(answer("/discard", json!({ "ok": true }), cx)["file"], "new.txt");
        assert!(sheet(cx).is_null());
        assert_eq!(toast(cx), "Discarded your changes to 2 files");
    }

    /// The branch it goes into is always said; a cherry-pick asks again when another one is checked out by now.
    #[gpui::test]
    fn the_branch_that_was_meant(cx: &mut TestAppContext) {
        let (at, said, cx) = served(cx);
        act(Do::Merge { from: "feature/x".into(), label: String::new(), into: None }, &at, cx);
        assert_eq!(answer("/preview", json!({ "ok": true, "preview": { "title": "Merge feature/x into dev", "commits": [{ "hash": "a" }] } }), cx)["into"], "dev");
        press(Answer::Yes, cx);
        assert_eq!(answer("/do", json!({ "ok": true, "said": "Merged" }), cx)["into"], "dev");

        act(Do::CherryPick(vec![row("a1")]), &at, cx);
        answer("/refs", all_refs(), cx);
        assert_eq!(answer("/do", json!({ "ok": true }), cx)["hashes"], json!(["a1"]), "it is still dev");
        assert_eq!(said.borrow().as_slice(), ["Picked"]);
        let mut moved = all_refs();
        moved["head"]["branch"] = json!("main");
        for (d, title) in [(Do::CherryPick(vec![row("a1")]), "Cherry-pick onto main?"), (Do::Revert(row("a1")), "Revert on main?")] {
            act(d, &at, cx);
            answer("/refs", moved.clone(), cx);
            assert!(!wired::waiting().iter().any(|w| w.contains("/do")));
            let q = sheet(cx);
            assert_eq!((q["title"].as_str(), q["says"][0].as_str()), (Some(title), Some("When you chose this, dev was checked out. Now it is main.")));
            press(Answer::Yes, cx);
            answer("/refs", moved.clone(), cx);
            answer("/do", json!({ "ok": true }), cx);
        }
    }

    /// A branch that is not on the remote yet follows nothing until the person says what.
    #[gpui::test]
    fn no_upstream_is_guessed(cx: &mut TestAppContext) {
        let (at, _, cx) = served(cx);
        for (branch, now, on) in [("feature/old", "", ""), ("feature/x", "", "origin/feature/x"), ("dev", "origin/dev", "origin/dev"), ("dev", "origin/gone", "")] {
            act(Do::Upstream { branch: branch.into(), now: now.into() }, &at, cx);
            answer("/refs", all_refs(), cx);
            assert_eq!(sheet(cx)["vals"]["upstream"], on, "{branch} {now}");
            cx.simulate_keystrokes("escape");
        }
    }

    /// An operation the server no longer knows is not said to be done: nothing goes on from it, and nobody waits for it.
    #[gpui::test]
    fn an_operation_nobody_knows(cx: &mut TestAppContext) {
        let (at, said, cx) = served(cx);
        let running = |id: &str| json!({ "ok": true, "op": { "id": id, "act": "cherry-pick", "state": "running" } });
        for reset in [false, true] {
            act(Do::CherryPick(vec![row("a1")]), &at, cx);
            answer("/refs", all_refs(), cx);
            answer("/do", running("g1"), cx);
            assert_eq!(MINE.with(|m| m.borrow().len()), 1);
            cx.update(|_, cx| GitStore::run(&at.store, cx, |s| if reset { let l = s.list.clone(); s.reset(); (s.caps, s.list) = (Some(ALL), l) } else { s.forget_for_tests("g1") }));
            cx.run_until_parked();
            assert_eq!((said.borrow().len(), MINE.with(|m| m.borrow().len())), (0, 0), "reset {reset}");
        }
        // One that was cancelled says so.
        act(Do::Fetch { remote: String::new(), prune: false }, &at, cx);
        answer("/do", running("g2"), cx);
        cx.update(|_, cx| GitStore::run(&at.store, cx, |s| s.track(super::super::store::Op::read(&json!({ "id": "g2", "act": "fetch", "state": "cancelled" }), ""))));
        assert_eq!(toast(cx), "Cancelled");
    }

    /// Before it is known what the server can do nothing is called unsupported: that is asked, and then the act goes.
    #[gpui::test]
    fn a_server_not_asked_yet_is_not_an_older_one(cx: &mut TestAppContext) {
        let (at, _, cx) = served(cx);
        at.store.update(cx, |s, _| s.caps = None);
        let n = cx.update(|_, cx| at.now(cx));
        assert_eq!((n.older, n.off(super::super::acts::What::Graph), n.off(super::super::acts::What::Write)), (false, None, None));
        act(Do::TagPush("v1".into()), &at, cx);
        assert_eq!(wired::waiting(), [""], "what it can do");
        answer("", json!({ "ok": true }), cx);
        assert_eq!(answer("/do", json!({ "ok": true, "said": "Pushed v1" }), cx)["act"], "tag-push");
        assert_eq!(toast(cx), "Pushed v1");
    }

    /// What a question read of the branches is known from then on: which remote there is, and what can be done about a push.
    #[gpui::test]
    fn what_was_read_is_known(cx: &mut TestAppContext) {
        let (at, _, cx) = served(cx);
        let mut refs = all_refs();
        refs["remotes"][0]["name"] = json!("upstream");
        let lone = |s: &mut GitStore| { let mut l = (**s.list.as_ref().unwrap()).clone(); l.repos[0].upstream = None; s.list = Some(Rc::new(l)); };
        no_refs(&at, cx);
        at.store.update(cx, |s, _| lone(s));
        act(Do::NewTag { at: "abc".into(), label: String::new() }, &at, cx);
        answer("/refs", refs.clone(), cx);
        assert_eq!(sheet(cx)["vals"]["push"], "", "it offers to push it");
        assert!(at.store.read_with(cx, |s, _| s.refs("").unwrap().held.is_some()));
        cx.simulate_keystrokes("escape");
        no_refs(&at, cx);
        act(Do::PushTo, &at, cx);
        answer("/refs", refs.clone(), cx);
        assert_eq!(sheet(cx)["title"], "Push to upstream");
        cx.simulate_keystrokes("escape");
        // A push with nowhere to go: the remote is read, and the way on names it.
        no_refs(&at, cx);
        act(Do::Push(Default::default()), &at, cx);
        answer("/do", json!({ "ok": false, "code": "no-upstream", "error": "dev follows nothing" }), cx);
        answer("/refs", refs.clone(), cx);
        assert_eq!(sheet(cx)["ok"], "Push and track upstream/dev");
        cx.simulate_keystrokes("escape");
        no_refs(&at, cx);
        act(Do::TagDelete { name: "v1".into(), remote: String::new() }, &at, cx);
        answer("/refs", refs, cx);
        answer("/preview", json!({ "ok": true, "preview": { "act": "tag-delete", "title": "Delete the tag v1?", "confirm": "Delete" } }), cx);
        assert_eq!(sheet(cx)["vals"]["remote"], "");
    }

    /// The remote branch that goes too is named where it is called something else.
    #[gpui::test]
    fn delete_names_the_other_branch(cx: &mut TestAppContext) {
        let (at, _, cx) = served(cx);
        let p = |title: &str| json!({ "ok": true, "preview": { "act": "branch-delete", "title": title, "body": "B", "confirm": "Delete", "danger": true, "token": "t" } });
        for (upstream, sent, title) in [("origin/dev", "Delete feature/x here and on origin?", "Delete feature/x here and dev on origin?"), ("origin/dev", "Delete feature/x and dev on origin, both?", "Delete feature/x and dev on origin, both?"), ("origin/feature/x", "Delete feature/x here and on origin?", "Delete feature/x here and on origin?")] {
            act(Do::DeleteBranch { name: "feature/x".into(), upstream: upstream.into() }, &at, cx);
            answer("/preview", p("Delete feature/x?"), cx);
            let s = LAST.with(|l| l.borrow().upgrade()).unwrap();
            assert_eq!((sheet(cx)["title"].as_str(), s.read_with(cx, |s, _| s.q.top[0].label.to_string())), (Some("Delete feature/x?"), if upstream == "origin/dev" { "Also delete dev on origin".into() } else { "On origin too".into() }));
            s.update(cx, |s, cx| s.put("remote", "1".into(), cx));
            assert_eq!(answer("/preview", p(sent), cx)["remote"], true);
            assert_eq!(sheet(cx)["title"], title);
            cx.simulate_keystrokes("escape");
        }
    }

    /// A failure nobody shows: git's own words and Try again are there; the changes put away for a second try are not lost to sight.
    #[gpui::test]
    fn a_failure_and_its_ways_on(cx: &mut TestAppContext) {
        let (at, said, cx) = served(cx);
        act(Do::TagPush("v1".into()), &at, cx);
        answer("/do", json!({ "ok": false, "code": "git", "error": "Git could not do it", "detail": "remote: the hook said no" }), cx);
        let q = sheet(cx);
        assert_eq!((q["title"].as_str(), q["ok"].as_str(), q["says"][0]["git"].as_str()), (Some("Git could not do it"), Some("Try again"), Some("remote: the hook said no")));
        press(Answer::Yes, cx);
        assert_eq!(wired::waiting(), ["/api/git/do tag-push"]);
        answer("/do", json!({ "ok": false, "code": "exists", "error": "It is there already" }), cx);
        assert!(sheet(cx).is_null());
        assert_eq!(toast(cx), "It is there already");

        for (second, words) in [(json!({ "ok": true, "said": "Pulled" }), "Pulled. "), (json!({ "ok": false, "code": "conflict", "error": "1 file is in conflict" }), "1 file is in conflict. ")] {
            act(Do::Pull { how: "" }, &at, cx);
            answer("/do", fixture("do-dirty"), cx);
            assert_eq!(sheet(cx)["ok"], "Stash them, then try again");
            press(Answer::Yes, cx);
            assert_eq!(answer("/do", json!({ "ok": true, "said": "Stashed" }), cx)["act"], "stash-save");
            assert_eq!(answer("/do", second, cx)["act"], "pull");
            assert_eq!(toast(cx), format!("{words}Your changes wait in the stash: Stashes… brings them back"));
        }
        assert_eq!(said.borrow().as_slice(), [r#"Do(Conflicts(""))"#]);

        // Somebody shows it: they are given all of it, and no question comes.
        let got: Rc<RefCell<Vec<Failure>>> = Rc::default();
        let g = got.clone();
        let at = At { failed: Some(Rc::new(move |f, _| g.borrow_mut().push(f))), ..at };
        act(Do::TagPush("v1".into()), &at, cx);
        answer("/do", json!({ "ok": false, "code": "git", "error": "No", "detail": "why" }), cx);
        assert!(sheet(cx).is_null());
        let f = got.borrow()[0].clone();
        assert_eq!((f.fail.detail.as_str(), f.ways[0].label.as_str(), f.ways[0].retry), ("why", "Try again", true));
        // Branches that could not be read: no Try again that does nothing.
        act(Do::PushTo, &at, cx);
        answer("/refs", json!({ "ok": false, "code": "git", "error": "No" }), cx);
        assert_eq!((got.borrow().len(), got.borrow()[1].ways.len()), (2, 0));
    }

    /// A part stashed: the bodies sent, the server's words and where they come back; overlap's files; empty's words.
    #[gpui::test]
    fn a_part_stashed(cx: &mut TestAppContext) {
        let (at, _, cx) = served(cx);
        act(Do::StashPart { staged: true, files: vec![] }, &at, cx);
        assert_eq!(wired::waiting(), ["/api/git/do stash-save"]);
        let sent = answer("/do", json!({ "ok": true, "said": "Stashed 3 staged files" }), cx);
        // `what` alone: no files (all of that part), no `untracked`, no message (the server names it).
        let args = |mut v: Value| { for k in ["project", "repo", "act"] { v.as_object_mut().unwrap().remove(k); } v };
        assert_eq!((sent["act"].as_str(), args(sent.clone())), (Some("stash-save"), json!({ "what": "staged" })), "{sent}");
        assert_eq!(toast(cx), "Stashed 3 staged files. Stashes… brings them back");
        act(Do::StashPart { staged: false, files: vec!["src/login.js".into()] }, &at, cx);
        let sent = answer("/do", json!({ "ok": true, "said": "Stashed src/login.js" }), cx);
        assert_eq!(args(sent.clone()), json!({ "what": "unstaged", "files": ["src/login.js"] }), "{sent}");
        assert_eq!(toast(cx), "Stashed src/login.js. Stashes… brings them back");
        // The server's words at the end of its operation, as the live server says them.
        act(Do::StashPart { staged: true, files: vec![] }, &at, cx);
        answer("/do", json!({ "ok": true, "op": { "id": "g9", "act": "stash-save", "state": "running" } }), cx);
        cx.update(|_, cx| GitStore::run(&at.store, cx, |s| s.track(super::super::store::Op::read(&json!({ "id": "g9", "act": "stash-save", "state": "done", "said": "Stashed 1 staged file" }), ""))));
        assert_eq!(toast(cx), "Stashed 1 staged file. Stashes… brings them back");
        // A plain stash, as before: the server's words alone.
        { let at = at.clone(); cx.update(|_, cx| run(&at, "stash-save", json!({ "message": "wip", "untracked": true }), cx)); }
        answer("/do", json!({ "ok": true, "said": "Stashed 2 files" }), cx);
        assert_eq!(toast(cx), "Stashed 2 files");
        // Overlap: the server's words and the files, nothing else to do about it.
        act(Do::StashPart { staged: true, files: vec!["src/a.js".into(), "b.txt".into()] }, &at, cx);
        answer("/do", json!({ "ok": false, "code": "overlap", "error": "The staged and unstaged changes of these files are on the same lines", "files": ["src/a.js", "b.txt"] }), cx);
        let q = sheet(cx);
        assert_eq!(q["title"], "The staged and unstaged changes of these files are on the same lines");
        assert_eq!(q["says"][0]["rows"], json!([" src/a.js", " b.txt"]));
        assert_eq!(q["ok"], "");
        cx.update(|window, cx| w::close_dialog(window, cx));
        cx.run_until_parked();
        // Where the Git tab shows it (its band): the same words, the files with them, no way on.
        let got: Rc<RefCell<Vec<Failure>>> = Rc::default();
        let g = got.clone();
        let shown = At { failed: Some(Rc::new(move |f, _| g.borrow_mut().push(f))), ..at.clone() };
        act(Do::StashPart { staged: false, files: vec![] }, &shown, cx);
        answer("/do", json!({ "ok": false, "code": "overlap", "error": "2 files have staged and unstaged changes on the same lines: they cannot be stashed apart", "files": ["src/a.js", "b.txt"] }), cx);
        let f = got.borrow()[0].clone();
        assert_eq!((f.fail.error.as_str(), f.ways.len()), ("2 files have staged and unstaged changes on the same lines: they cannot be stashed apart", 0));
        assert_eq!(file_rows(&f.fail.answer["files"]).iter().map(|l| l.name.to_string()).collect::<Vec<_>>(), ["src/a.js", "b.txt"]);
        // Stash-kept: the part is put away but the rest could not be put back; its words, no Try again (it would stash again).
        act(Do::StashPart { staged: true, files: vec![] }, &shown, cx);
        answer("/do", json!({ "ok": false, "code": "stash-kept", "error": "The staged files are in a stash; putting the rest back failed", "hash": "abc" }), cx);
        let f = got.borrow()[1].clone();
        assert_eq!((f.fail.error.as_str(), f.ways.len()), ("The staged files are in a stash; putting the rest back failed", 0));
        // Empty: its words in a toast.
        act(Do::StashPart { staged: false, files: vec![] }, &at, cx);
        answer("/do", json!({ "ok": false, "code": "empty", "error": "Nothing to stash" }), cx);
        assert_eq!(toast(cx), "Nothing to stash");
    }

    #[test]
    fn a_part_and_its_words() {
        assert_eq!(stash_part(true, &[]), json!({ "what": "staged" }));
        assert_eq!(stash_part(false, &["a".into()]), json!({ "what": "unstaged", "files": ["a"] }));
        assert_eq!(stash_said("Stashed src/login.js."), "Stashed src/login.js. Stashes… brings them back");
    }

    #[test]
    fn gits_output_as_a_terminal_shows_it() {
        assert_eq!(output("Enumerating objects: 52, done.\nCounting objects:   1% (1/52)\rCounting objects: 100% (52/52), done.\nTotal 5 (delta 0)\nremote: Ask first.        \nremote: Working\rremote: No tags from here.\r\nerror: failed"), "remote: Ask first.\nremote: No tags from here.\nerror: failed");
        assert_eq!((output("Counting objects: 1% (1/52)\rCounting objects: 3% ("), output("")), (String::new(), String::new()));
    }

    /// Changes in the way after the question of a checkout: its own two answers, the stash and "Discard them…".
    #[gpui::test]
    fn a_checkout_in_the_way_twice(cx: &mut TestAppContext) {
        let (at, _, cx) = served(cx);
        act(Do::Checkout("main".into()), &at, cx);
        answer("/do", confirm("checkout"), cx);
        press(Answer::Yes, cx);
        assert_eq!(answer("/do", fixture("do-dirty"), cx)["token"], "tok-1");
        let q = sheet(cx);
        assert_eq!((q["title"].as_str(), q["ok"].as_str(), q["alt"].as_str()), (Some("Check out main?"), Some("Stash and check out"), Some("Discard them…")));
        press(Answer::Alt, cx);
        assert_eq!(answer("/do", json!({ "ok": true }), cx)["changes"], "discard");
    }

    /// A stash that was popped or dropped is said to be gone, for what shows it; one kept for its conflicts is not.
    #[gpui::test]
    fn a_stash_that_is_gone(cx: &mut TestAppContext) {
        let (at, said, cx) = served(cx);
        act(Do::StashPop("s1".into()), &at, cx);
        answer("/do", json!({ "ok": true }), cx);
        act(Do::StashPop("s2".into()), &at, cx);
        answer("/do", json!({ "ok": false, "code": "conflict", "error": "x" }), cx);
        act(Do::StashDrop("s3".into()), &at, cx);
        answer("/do", json!({ "ok": true }), cx);
        assert_eq!(said.borrow().as_slice(), [r#"StashGone("s1")"#, r#"Do(Conflicts(""))"#, r#"StashGone("s3")"#]);
    }

    /// The branch under the keys stays there when a read brings it a new commit; one that is gone leaves nothing to Enter.
    #[gpui::test]
    fn the_branch_under_the_keys_stays(cx: &mut TestAppContext) {
        let (at, _, cx) = served(cx);
        let v = cx.update(|window, cx| {
            let v = cx.new(|cx| super::super::branches::Branches::new(at.clone(), window, cx));
            let f = v.read(cx).focus(cx);
            super::super::branches::pop(Bounds::default(), v.clone().into(), &f, window, cx);
            v
        });
        cx.run_until_parked();
        cx.simulate_input("feature");
        cx.simulate_keystrokes("down down down");
        let on = |v: &Entity<super::super::branches::Branches>, cx: &mut VisualTestContext| v.read_with(cx, |v, cx| { let p = v.props(cx); p["key"].as_u64().map(|k| p["rows"][k as usize].as_str().unwrap().to_string()) });
        assert_eq!(on(&v, cx).as_deref(), Some("feature/old"));
        let mut refs = all_refs();
        refs["branches"][1]["date"] = json!("2026-01-02T09:03:00Z");
        refs["branches"][1]["ahead"] = json!(3);
        let put = |refs: &Value, cx: &mut VisualTestContext| { let r = Rc::new(Refs::read(refs)); cx.update(|_, cx| GitStore::run(&at.store, cx, |s| s.put_refs("", r))); cx.run_until_parked(); };
        put(&refs, cx);
        assert_eq!(on(&v, cx).as_deref(), Some("feature/old"));
        refs["branches"].as_array_mut().unwrap().remove(1);
        put(&refs, cx);
        assert_eq!(on(&v, cx), None);
        cx.simulate_keystrokes("enter");
        cx.run_until_parked();
        assert!(wired::waiting().iter().all(|w| !w.contains("/do")), "no new branch in its place: {:?}", wired::waiting());
        put(&all_refs(), cx);
        cx.simulate_keystrokes("down down down enter");
        assert_eq!(answer("/do", json!({ "ok": true }), cx)["act"], "checkout");
    }

    /// News of all repositories redraws a nested one's branches too: how many changed files come with a new branch.
    #[gpui::test]
    fn the_branches_hear_of_every_repository(cx: &mut TestAppContext) {
        let (at, _, cx) = served(cx);
        let at = At { repo: "libs/shared".into(), ..at };
        let v = cx.update(|window, cx| cx.new(|cx| super::super::branches::Branches::new(at.clone(), window, cx)));
        let n = Rc::new(std::cell::Cell::new(0));
        let m = n.clone();
        let _sub = cx.update(|_, cx| cx.observe(&v, move |_, _| m.set(m.get() + 1)));
        cx.run_until_parked();
        at.store.update(cx, |_, cx| cx.emit(News { repo: String::new(), kind: Kind::Repos }));
        cx.run_until_parked();
        assert_eq!(n.get(), 1);
    }
}
