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
//!   it is said here, with its way on where the web has one.

use super::{
    acts::{plural, Do, Now},
    graph::Says,
    sizes as S,
    store::{Ask, Fail, GitStore, Kind, News, Refs},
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
}

impl At {
    pub fn now(&self, cx: &App) -> Now { Now::of(self.store.read(cx), &self.repo) }
    fn pass(&self, s: Says, cx: &mut App) { let p = self.pass.clone(); crate::with_window(cx, move |window, cx| p(s, window, cx)); }
}

/// What failed, in the server's words, and what can be done about it.
#[derive(Clone)]
pub struct Failure { pub repo: String, pub act: &'static str, pub fail: Fail, pub ways: Vec<Way> }
/// A way on. `retry`: the same again.
#[derive(Clone)]
pub struct Way { pub label: String, pub danger: bool, pub retry: bool, pub go: Rc<dyn Fn(&mut App)> }
type Then = Rc<dyn Fn(&Result<Value, Fail>, &mut App)>;
type Redo = Rc<dyn Fn(&mut App)>;

thread_local! {
    /// The acts under way, by name and repository: a second press does nothing.
    static BUSY: RefCell<HashSet<String>> = RefCell::default();
    /// The operations started here, until they end.
    static LAST: RefCell<WeakEntity<Sheet>> = RefCell::new(WeakEntity::new_invalid());
    static MINE: RefCell<HashMap<String, Subscription>> = RefCell::default();
}
struct Held(String);
impl Held { fn take(key: String) -> Option<Held> { BUSY.with(|b| b.borrow_mut().insert(key.clone())).then_some(Held(key)) } }
impl Drop for Held { fn drop(&mut self) { let _ = BUSY.try_with(|b| b.borrow_mut().remove(&self.0)); } }

/// Whether an act of this name is under way in the repository.
pub fn busy(act: &str, at: &At, cx: &App) -> bool { BUSY.with(|b| b.borrow().contains(&key(act, at, cx))) }
fn key(act: &str, at: &At, cx: &App) -> String { format!("{act}:{}:{}", at.store.read(cx).project, at.repo) }

// ─── Doing it ───

/// Do `act`; `then` hears how it went once it ended.
pub fn run(at: &At, act: &'static str, args: Value, cx: &mut App) { run_then(at, act, args, None, cx) }
pub fn run_then(at: &At, act: &'static str, args: Value, then: Option<Then>, cx: &mut App) {
    let Some(held) = Held::take(key(act, at, cx)) else { return };
    let me = at.clone();
    let (redo_at, redo_args, redo_then) = (at.clone(), args.clone(), then.clone());
    let redo: Redo = Rc::new(move |cx| run_then(&redo_at, act, redo_args.clone(), redo_then.clone(), cx));
    let body = args.clone();
    GitStore::act(&at.store, &at.repo, act, &args, cx, move |r, cx| {
        drop(held);
        match r {
            Err(f) if asks(&f) => { let stale = f.code == "stale"; ask_first(&me, act, body, &f.answer["preview"], stale, vec![], redo, then, cx) }
            r => settle(&me, act, r, redo, then, cx),
        }
    });
}
fn asks(f: &Fail) -> bool { matches!(f.code.as_str(), "confirm" | "stale") && f.answer["preview"].is_object() }

/// How it went: its words, its operation followed to its end, its failure and the way on.
fn settle(at: &At, act: &'static str, r: Result<Value, Fail>, redo: Redo, then: Option<Then>, cx: &mut App) {
    let end = move |at: &At, r: Result<Value, Fail>, cx: &mut App| {
        match &r {
            Ok(v) => { let said = [&v["said"], &v["op"]["said"]].into_iter().filter_map(Value::as_str).find(|s| !s.is_empty()).map(str::to_string); if let Some(s) = said { crate::toast(cx, s, w::Toast::Success); } }
            Err(f) => failed(at, act, f, redo.clone(), cx),
        }
        if let Some(t) = &then { t(&r, cx); }
    };
    let id = r.as_ref().ok().and_then(|v| v["op"]["id"].as_str()).unwrap_or("").to_string();
    // (The store has it: how it stands now, an event of its may have come first.)
    let ended = |s: &GitStore, id: &str| match s.ops.iter().find(|o| o.id == id) {
        None => Some(Ok(json!({ "ok": true }))),
        Some(o) if o.runs() => None,
        Some(o) if o.state == "done" => Some(Ok(json!({ "ok": true, "said": o.said }))),
        Some(o) => Some(Err(o.error.clone().unwrap_or_else(|| Fail::new(if o.state == "cancelled" { "cancelled" } else { "git" }, "Git could not do it")))),
    };
    if id.is_empty() || r.is_err() { return end(at, r, cx); }
    if let Some(r) = ended(at.store.read(cx), &id) { return end(at, r, cx); }
    let (me, i, end) = (at.clone(), id.clone(), RefCell::new(Some(end)));
    let sub = cx.subscribe(&at.store, move |s, n: &News, cx| {
        if n.kind != Kind::Ops || n.repo != me.repo { return; }
        let Some(r) = ended(s.read(cx), &i) else { return };
        let Some(end) = end.borrow_mut().take() else { return };
        let (me, i) = (me.clone(), i.clone());
        cx.defer(move |cx| { drop(MINE.with(|m| m.borrow_mut().remove(&i))); end(&me, r, cx); });
    });
    MINE.with(|m| m.borrow_mut().insert(id, sub));
}

/// The ways on after a failure, by its code.
fn ways(at: &At, f: &Fail, redo: &Redo, cx: &App) -> Vec<Way> {
    let way = |label: String, danger: bool, go: Redo| Way { label, danger, retry: false, go };
    let act = |act: &'static str, args: Value| -> Redo { let at = at.clone(); Rc::new(move |cx| run(&at, act, args.clone(), cx)) };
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
        "dirty" => {
            let (at, redo) = (at.clone(), redo.clone());
            vec![way("Stash them, then try again".into(), false, Rc::new(move |cx| {
                let redo = redo.clone();
                run_then(&at, "stash-save", json!({ "message": "Before trying again", "untracked": true }), Some(Rc::new(move |r, cx| if r.is_ok() { redo(cx) })), cx);
            }))]
        }
        "empty" => {
            let Some(d) = &n.repo.doing else { return vec![] };
            d.can_skip.then(|| way("Skip this commit…".into(), false, act("skip", json!({})))).into_iter().chain([way("Abort…".into(), true, act("abort", json!({})))]).collect()
        }
        "network" | "auth" | "timeout" | "offline" | "locked" | "busy" | "git" => vec![Way { label: "Try again".into(), danger: false, retry: true, go: redo.clone() }],
        _ => vec![],
    }
}

fn failed(at: &At, act: &'static str, f: &Fail, redo: Redo, cx: &mut App) {
    if f.code == "cancelled" { return; }
    // A conflict is a state of the repository: its screen shows it.
    if f.code == "conflict" { crate::toast(cx, f.error.clone(), w::Toast::Info); return at.pass(Says::Do(Do::Conflicts), cx); }
    let mut fail = f.clone();
    if fail.error.is_empty() { fail.error = "Git could not do it".into(); }
    // A pull or a push with nowhere to go: there is no remote, and nothing to offer.
    if fail.code == "no-upstream" && at.now(cx).remote() == Some("") { fail.error = super::acts::NO_REMOTE.into(); fail.code = "no-remote".into(); }
    let ways = ways(at, &fail, &redo, cx);
    if let Some(f) = at.failed.clone() { return f(Failure { repo: at.repo.clone(), act, fail, ways }, cx); }
    // Nobody shows it: what can be done about it is asked, the rest is said.
    let mut on = ways.into_iter().filter(|w| !w.retry);
    let Some(first) = on.next() else { return crate::toast(cx, fail.error, w::Toast::Error) };
    if fail.code == "diverged" { return (first.go)(cx); }
    let other = on.next();
    let q = Question { title: fail.error.clone().into(), says: files(&fail.answer["files"], 0).into_iter().collect(), ok: first.label.clone().into(), danger: first.danger, alt: other.as_ref().map(|w| (w.label.clone().into(), w.danger)), ..Default::default() };
    let go = Rc::new(move |a: Answer, _: &Vals, h: Hand, cx: &mut App| {
        h.close(cx);
        match (a, &other) { (Answer::Alt, Some(o)) => (o.go)(cx), _ => (first.go)(cx) }
    });
    open(q, go, None, cx);
}

/// The server's question, its token kept for the yes. `top`: the choice it turns on.
#[allow(clippy::too_many_arguments)]
fn ask_first(at: &At, act: &'static str, args: Value, p: &Value, stale: bool, top: Vec<Field>, redo: Redo, then: Option<Then>, cx: &mut App) {
    let q = Question { stale, top, ..asked(p) };
    let has_top = !q.top.is_empty();
    // What is asked now: the arguments with the choice made, and the preview's token.
    let cur = Rc::new(RefCell::new((args, p["token"].clone())));
    let (me, now) = (at.clone(), cur.clone());
    let yes = Rc::new(move |_: Answer, _: &Vals, h: Hand, cx: &mut App| {
        let (mut body, token) = now.borrow().clone();
        body["token"] = token;
        let (me2, now, redo, then) = (me.clone(), now.clone(), redo.clone(), then.clone());
        GitStore::act(&me.store, &me.repo, act, &body, cx, move |r, cx| match r {
            Err(f) if asks(&f) => { let p = &f.answer["preview"]; now.borrow_mut().1 = p["token"].clone(); h.draw(asked(p), true, cx); }
            // What the tab helps with closes the question; anything else is said in it.
            Err(f) if h.open() && !matches!(f.code.as_str(), "conflict" | "non-fast-forward" | "no-upstream" | "diverged" | "in-progress" | "dirty") => h.refuse(if f.error.is_empty() { "Git could not do it".into() } else { f.error }, cx),
            r => { h.close(cx); settle(&me2, act, r, redo, then, cx) }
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
        let (turn, cur) = (turn.clone(), cur.clone());
        GitStore::preview(&me.store, &me.repo, act, &body, cx, move |r, cx| {
            if turn.get() != mine { return; }
            match r {
                Ok(p) => { cur.borrow_mut().1 = p["token"].clone(); h.draw(asked(&p), false, cx); }
                Err(f) => h.refuse_held(f.error, cx),
            }
        });
    }) });
    open(q, yes, change, cx);
}

/// An act whose question carries a choice: its preview first, whatever it loses.
fn choose(at: &At, act: &'static str, args: Value, top: Vec<Field>, cx: &mut App) {
    let Some(held) = Held::take(key(act, at, cx)) else { return };
    let (me, body) = (at.clone(), args.clone());
    GitStore::preview(&at.store, &at.repo, act, &args, cx, move |r, cx| {
        drop(held);
        let (a2, b2, t2) = (me.clone(), body.clone(), top.clone());
        let redo: Redo = Rc::new(move |cx| choose(&a2, act, b2.clone(), t2.clone(), cx));
        match r { Ok(p) => ask_first(&me, act, body, &p, false, top, redo, None, cx), Err(f) => failed(&me, act, &f, redo, cx) }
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
        Do::DeleteBranch { name, remote } => delete(at, "branch-delete", &name, &remote, cx),
        Do::DeleteRemote(name) => run(at, "remote-branch-delete", json!({ "name": name }), cx),
        Do::Merge { from, label, into } => merge(at, &from, &label, into, cx),
        Do::Rebase { onto, branch, .. } => run(at, "rebase", json!({ "onto": onto, "branch": branch }), cx),
        Do::CherryPick(rows) => cherry_pick(at, rows, cx),
        Do::Revert(c) => {
            if !c.is_merge() { return run(at, "revert", json!({ "hash": c.hash }), cx); }
            let hash = c.hash.clone();
            form(at, side_of(&c, "Revert"), move |at, v, cx| run(at, "revert", json!({ "hash": hash, "parent": v.num("parent") }), cx), cx);
        }
        Do::Reset(c) => {
            let (b, to) = (at.now(cx).on().to_string(), c.short.clone());
            choose(at, "reset", json!({ "hash": c.hash, "mode": "mixed" }), vec![reset_modes(&b, &to)], cx);
        }
        Do::NewTag { at: from, label } => new_tag(at, from, label, cx),
        Do::TagPush(name) => run(at, "tag-push", json!({ "name": name }), cx),
        Do::TagDelete { name, remote } => delete(at, "tag-delete", &name, &remote, cx),
        Do::Fetch { remote, prune } => run(at, "fetch", json!({ "remote": s(&remote), "prune": prune.then_some(true) }), cx),
        Do::Pull { how } => run(at, "pull", json!({ "how": s(how) }), cx),
        Do::Push(p) => run(at, "push", json!({ "remote": s(&p.remote), "branch": s(&p.branch), "setUpstream": p.track.then_some(true), "tags": p.tags.then_some(true), "force": p.force.then_some(true) }), cx),
        Do::PushTo => push_to(at, cx),
        Do::StashApply(h) => run(at, "stash-apply", json!({ "hash": h }), cx),
        Do::StashPop(h) => run_then(at, "stash-pop", json!({ "hash": h }), Some(Rc::new(|r, cx| if r.as_ref().is_err_and(|f| f.code == "conflict") { crate::toast(cx, "The stash is kept until its conflicts are resolved".into(), w::Toast::Info) })), cx),
        Do::StashDrop(h) => run(at, "stash-drop", json!({ "hash": h }), cx),
        Do::StashBranch(h) => {
            let q = Question { title: "New branch from this stash".into(), ok: "Create".into(), fields: vec![Field::text("name", "Name", "", "feature/…").name_of_git()], form: true, ..Default::default() };
            form(at, q, move |at, v, cx| {
                let me = at.clone();
                run_then(at, "stash-branch", json!({ "hash": h, "name": v.get("name") }), Some(Rc::new(move |r, cx| if r.is_ok() { me.pass(Says::Changes, cx) })), cx)
            }, cx);
        }
        Do::Discard(files) => run(at, "discard", json!({ "files": files }), cx),
        Do::Refresh => { let r = at.repo.clone(); GitStore::run(&at.store, cx, |s| { s.refresh(true); s.reread_graph(&r); if s.refs(&r).is_some_and(|x| x.held.is_some()) { s.read_refs(&r); } }) }
        Do::Copy { text, said } => { cx.write_to_clipboard(ClipboardItem::new_string(text)); w::toast(window, cx, said, w::Toast::Success); }
        Do::Remotes => super::branches::remotes(at, cx),
        Do::Tags => super::branches::tags(at, cx),
        Do::Stashes => super::stashes::open(at, window, cx),
        other => (at.pass.clone())(Says::Do(other), window, cx),
    }
}

/// Check out `label`; changes in the way are stashed or thrown away, as the person says.
pub fn checkout(at: &At, args: Value, label: &str, cx: &mut App) {
    let Some(held) = Held::take(key("checkout", at, cx)) else { return };
    let (me, body, label) = (at.clone(), args.clone(), label.to_string());
    GitStore::act(&at.store, &at.repo, "checkout", &args, cx, move |r, cx| {
        drop(held);
        let redo: Redo = { let (me, body, label) = (me.clone(), body.clone(), label.clone()); Rc::new(move |cx| checkout(&me, body.clone(), &label, cx)) };
        match r {
            Err(f) if f.code == "dirty" => {
                let q = Question {
                    title: format!("Check out {label}?").into(), says: [Some(Say::Words(if f.error.is_empty() { "Your changes are in the way".into() } else { f.error.clone().into() })), files(&f.answer["files"], 0)].into_iter().flatten().collect(),
                    ok: "Stash and check out".into(), alt: Some(("Discard them…".into(), true)), ..Default::default()
                };
                open(q, Rc::new(move |a, _, h, cx| {
                    h.close(cx);
                    let mut b = body.clone();
                    b["changes"] = json!(if a == Answer::Alt { "discard" } else { "stash" });
                    checkout(&me, b, &label, cx);
                }), None, cx);
            }
            Err(f) if asks(&f) => { let stale = f.code == "stale"; ask_first(&me, "checkout", body, &f.answer["preview"], stale, vec![], redo, None, cx) }
            r => settle(&me, "checkout", r, redo, None, cx),
        }
    });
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

fn delete(at: &At, act: &'static str, name: &str, remote: &str, cx: &mut App) {
    if remote.is_empty() { return run(at, act, json!({ "name": name }), cx); }
    choose(at, act, json!({ "name": name }), vec![Field::check("remote", &format!("On {remote} too"), false, "")], cx);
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

/// The commits chosen, oldest first as they were made (the graph lists the newest first).
pub fn oldest_first(mut rows: Vec<Rc<GraphRow>>, graph: &[Rc<GraphRow>]) -> Vec<String> {
    let place = |h: &str| graph.iter().position(|g| g.hash == h);
    rows.sort_by_key(|r| std::cmp::Reverse(place(&r.hash)));
    rows.into_iter().map(|r| r.hash.clone()).collect()
}
fn cherry_pick(at: &At, rows: Vec<Rc<GraphRow>>, cx: &mut App) {
    let done = { let at = at.clone(); move |r: &Result<Value, Fail>, cx: &mut App| if r.as_ref().map_or_else(|f| f.code == "conflict", |_| true) { at.pass(Says::Picked, cx) } };
    let merge = match rows.as_slice() { [one] if one.is_merge() => Some(one.clone()), _ => None };
    let hashes = oldest_first(rows, at.store.read(cx).graph(&at.repo).map(|g| g.rows.as_slice()).unwrap_or(&[]));
    match merge {
        Some(c) => form(at, side_of(&c, "Cherry-pick"), move |at, v, cx| run_then(at, "cherry-pick", json!({ "hashes": hashes, "parent": v.num("parent") }), Some(Rc::new(done.clone())), cx), cx),
        None => run_then(at, "cherry-pick", json!({ "hashes": hashes }), Some(Rc::new(done)), cx),
    }
}

/// The branches, remotes and tags, read now (`fresh`) or as they are held.
pub fn with_refs(at: &At, fresh: bool, act: &'static str, cx: &mut App, f: impl FnOnce(&At, Rc<Refs>, &mut App) + 'static) {
    let held = at.store.read(cx).refs(&at.repo).and_then(|r| r.held.clone());
    if let Some(r) = held.filter(|_| !fresh) { return f(at, r, cx); }
    let path = at.store.read(cx).path(&Ask::Refs { repo: at.repo.clone(), load: 0 });
    let me = at.clone();
    GitStore::get(&at.store, path, cx, move |r, cx| match r {
        Ok(v) => f(&me, Rc::new(Refs::read(&v)), cx),
        Err(e) => failed(&me, act, &e, Rc::new(|_| {}), cx),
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
        let mut opts: Vec<(String, String)> = r.remotes.iter().flat_map(|m| &m.branches).map(|b| (b.name.clone(), b.name.clone())).collect();
        if opts.is_empty() { return failed(at, "upstream", &Fail::new("no-remote", super::acts::NO_REMOTE), Rc::new(|_| {}), cx); }
        let guess = format!("{}/{branch}", r.remotes[0].name);
        let on = if now.is_empty() { guess } else { now.clone() };
        // (One that is not there cannot be shown as chosen: the first stands then, as in the web's list.)
        let on = if opts.iter().any(|o| o.0 == on) { on } else { opts[0].0.clone() };
        opts.push((String::new(), "None".into()));
        let q = Question { title: format!("Upstream of {branch}").into(), ok: "Save".into(), icon: Some(Ico::Cloud), fields: vec![Field::select("upstream", "It follows", &on, opts, "Pull takes from it and Push sends to it; ahead and behind count against it")], form: true, ..Default::default() };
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
        let Some(first) = r.branches.first() else { return failed(at, "push", &Fail::new("", "No branch to push"), Rc::new(|_| {}), cx) };
        let on = if cur.is_empty() { first.name.clone() } else { cur.clone() };
        let many = r.remotes.len() > 1;
        let mut fields = vec![];
        if many { fields.push(Field::select("remote", "Remote", &remote, r.remotes.iter().map(|m| (m.name.clone(), m.name.clone())).collect(), "")); }
        fields.extend([
            Field::select("branch", "Branch", &on, r.branches.iter().map(|b| (b.name.clone(), b.name.clone())).collect(), ""),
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
        let here = n.on().to_string();
        let b = into.clone().unwrap_or_else(|| here.clone());
        let args = { let (from, here) = (from.clone(), here.clone()); move |t: &str| if t.is_empty() || t == here { json!({ "ref": from }) } else { json!({ "ref": from, "into": t }) } };
        let me = at.clone();
        let first = args(&b);
        GitStore::preview(&at.store, &at.repo, "merge", &first, cx, move |r, cx| {
            let p = match r {
                Ok(p) => p,
                Err(f) => { let me2 = me.clone(); return failed(&me, "merge", &f, Rc::new(move |cx| merge(&me2, &from, &name, into.clone(), cx)), cx); }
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
fn asked(p: &Value) -> Question {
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
fn files(v: &Value, more: usize) -> Option<Say> {
    let l = v.as_array().filter(|l| !l.is_empty())?;
    Some(Say::Lose(l.iter().map(|f| {
        let mark = match f["status"].as_str().unwrap_or("") { "modified" => "M", "added" => "A", "deleted" => "D", "untracked" => "U", "renamed" => "R", "conflicted" => "!", _ => "" };
        w::Lose::file(mark, f["file"].as_str().or(f.as_str()).unwrap_or("").to_string(), num(&f["add"]) as u32, num(&f["del"]) as u32)
    }).collect(), more))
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
        .children(l.iter().take(8).map(|c| div().flex().items_center().gap(T::S_2).min_h(T::H_SM).px(T::S_3).text_size(T::TX).line_height(relative(1.5)).text_color(T::t1())
            .child(small(c.short.clone(), T::t2()).font_family(T::MONO_DS)).child(div().flex_1().min_w_0().truncate().child(c.subject.clone())).child(small(c.when.clone(), T::t3()))))
        .when(left > 0, |d| d.child(div().py(T::S_1).px(T::S_3).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).child(format!("and {left} more"))))
}

/// What a question says over its fields.
#[derive(Clone)]
pub enum Say { Words(SharedString), Lose(Vec<w::Lose>, usize), Commits(Vec<Commit>, usize) }
/// A commit of such a list. (The shared list's rows have no place for its day.)
#[derive(Clone, Default)]
pub struct Commit { short: SharedString, subject: SharedString, when: SharedString }

#[derive(Clone, Debug, PartialEq)]
enum Is { Text { hint: SharedString, git: bool, mono: bool, not: String }, Area, Check, Select(Vec<(String, String)>), Tiles(Vec<(String, String, String)>) }
/// A field: what is in it is a word ("1" and "" of a check).
#[derive(Clone, Debug, PartialEq)]
pub struct Field { name: &'static str, label: SharedString, desc: SharedString, value: String, is: Is }

impl Field {
    fn of(name: &'static str, label: &str, value: &str, desc: &str, is: Is) -> Field { Field { name, label: label.to_string().into(), desc: desc.to_string().into(), value: value.into(), is } }
    /// It must have words.
    pub fn text(name: &'static str, label: &str, value: &str, hint: &str) -> Field { Self::of(name, label, value, "", Is::Text { hint: hint.to_string().into(), git: false, mono: false, not: String::new() }) }
    /// A name git must take.
    pub fn name_of_git(mut self) -> Field { if let Is::Text { git, .. } = &mut self.is { *git = true; } self }
    fn mono(mut self) -> Field { if let Is::Text { mono, .. } = &mut self.is { *mono = true; } self }
    /// Another than it has now.
    fn not(mut self, now: &str) -> Field { if let Is::Text { not, .. } = &mut self.is { *not = now.into(); } self }
    pub fn area(name: &'static str, label: &str, value: &str, desc: &str) -> Field { Self::of(name, label, value, desc, Is::Area) }
    pub fn check(name: &'static str, label: &str, on: bool, desc: &str) -> Field { Self::of(name, label, if on { "1" } else { "" }, desc, Is::Check) }
    pub fn select(name: &'static str, label: &str, on: &str, opts: Vec<(String, String)>, desc: &str) -> Field { Self::of(name, label, on, desc, Is::Select(opts)) }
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
        let (layer, s2) = (sheet.downgrade(), sheet.clone());
        LAST.with(|l| *l.borrow_mut() = layer.clone());
        w::modal_pinned(window, cx, width, sheet.into(), move |window, cx| {
            let _ = layer.update(cx, |s, _| s.gone = true);
            if let Some(b) = &back { window.focus(b, cx); }
        });
        window.focus(&first, cx);
        // What a first field holds is chosen: a letter takes its place.
        if let Some(Input::Text(e)) = q_first.and_then(|n| s2.read(cx).boxes.get(n)) { e.clone().update(cx, |e, cx| e.select_all(window, cx)); }
    });
}
/// For the driver: the question that is open, or Null.
pub fn props(cx: &App) -> Value { LAST.with(|l| l.borrow().upgrade()).filter(|s| !s.read(cx).gone).map_or(Value::Null, |s| s.read(cx).props(cx)) }
/// A form that closes at its yes, and then does it.
pub fn form(at: &At, q: Question, done: impl Fn(&At, &Vals, &mut App) + 'static, cx: &mut App) {
    let at = at.clone();
    open(q, Rc::new(move |_, v, h, cx| { h.close(cx); done(&at, v, cx) }), None, cx);
}

/// The caller's hand on the open dialog; once it is closed it does nothing.
#[derive(Clone)]
pub struct Hand(WeakEntity<Sheet>);
impl Hand {
    fn with(&self, cx: &mut App, f: impl FnOnce(&mut Sheet, &mut Context<Sheet>) + 'static) { let s = self.0.clone(); cx.defer(move |cx| { let _ = s.update(cx, |s, cx| if !s.gone { f(s, cx); cx.notify(); }); }); }
    pub fn open(&self) -> bool { self.0.upgrade().is_some() }
    /// Close it.
    pub fn close(&self, cx: &mut App) {
        let s = self.0.clone();
        crate::with_window(cx, move |window, cx| if s.upgrade().is_some_and(|s| !s.read(cx).gone) { w::close_dialog(window, cx) });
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

    fn field(&self, f: &Field, window: &Window, cx: &mut Context<Self>) -> AnyElement {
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
                    .when(!f.desc.is_empty(), |d| d.child(small(f.desc.clone(), T::t3()).mt(T::S_1).pl(T::CHECKBOX + T::CHECK_GAP))).into_any_element()
            }
            Is::Select(opts) => {
                let on = opts.iter().position(|o| o.0 == f.value).unwrap_or(0);
                let (me, vals) = (cx.weak_entity(), opts.iter().map(|o| o.0.clone()).collect::<Vec<_>>());
                // (Tab does not stop at the shared one: here it does, and the arrows choose.)
                let keys: Vec<String> = opts.iter().map(|o| o.0.clone()).collect();
                let list = w::dropdown_of(id(0), opts.iter().map(|o| o.1.clone().into()).collect(), on, self.busy.is_some(), true, move |i, _, cx| { let v = vals[i].clone(); let _ = me.update(cx, |s, cx| s.put(name, v, cx)); });
                let list = div().id(id(100)).relative().when_some(self.foci.get(name), |d, h| d.track_focus(h))
                    .on_key_down(cx.listener(move |s, e: &KeyDownEvent, _, cx| {
                        let to = match e.keystroke.key.as_str() { "down" => (on + 1).min(keys.len() - 1), "up" => on.saturating_sub(1), "home" => 0, "end" => keys.len() - 1, "enter" if s.q.form => { cx.stop_propagation(); return s.answer(Answer::Yes, cx) } _ => return };
                        cx.stop_propagation();
                        s.put(name, keys[to].clone(), cx);
                    }))
                    .when(ring, |d| d.child(div().absolute().top(-S::RING).left(-S::RING).right(-S::RING).bottom(-S::RING).rounded(T::R_CTL + S::RING).border_2().border_color(T::accent())))
                    .child(list);
                lined(div().flex().flex_col()).child(list).into_any_element()
            }
            Is::Tiles(opts) => {
                let on = opts.iter().position(|o| o.0 == f.value).unwrap_or(0);
                let vals: Rc<Vec<String>> = Rc::new(opts.iter().map(|o| o.0.clone()).collect());
                let keys = vals.clone();
                // In a row where there is room for one, under each other in a question's narrow box.
                let row = div().id(id(100)).flex().when(!self.q.form, |d| d.flex_col()).gap(T::S_2).when_some(self.foci.get(name), |d, h| d.track_focus(h).tab_index(0))
                    .on_key_down(cx.listener(move |s, e: &KeyDownEvent, _, cx| {
                        let d = match e.keystroke.key.as_str() { "right" | "down" => 1, "left" | "up" => keys.len() - 1, "enter" if s.q.form => { cx.stop_propagation(); return s.answer(Answer::Yes, cx) } _ => return };
                        cx.stop_propagation();
                        s.put(name, keys[(on + d) % keys.len()].clone(), cx);
                    }))
                    .children(opts.iter().enumerate().map(|(i, (_, title, desc))| {
                        let v = vals[i].clone();
                        div().id(id(i)).relative().when(self.q.form, |d| d.flex_1()).min_w_0().flex().flex_col().justify_center().gap(T::S_05).min_h(S::TILE_H).py(T::S_2).px(T::S_3).rounded(T::R_CTL).border_1().cursor_pointer()
                            .border_color(if i == on { T::accent() } else { T::line_2() }).bg(if i == on { T::bg3() } else { T::bg2() }).hover(|d| d.bg(T::bg3()))
                            .when(ring && i == on, |d| d.child(div().absolute().top(-S::RING).left(-S::RING).right(-S::RING).bottom(-S::RING).rounded(T::R_CTL + S::RING).border_2().border_color(T::accent())))
                            .on_click(cx.listener(move |s, _, _, cx| s.put(name, v.clone(), cx)))
                            .child(div().text_size(T::TX).line_height(relative(1.3)).font_weight(T::W_500).text_color(T::t1()).truncate().child(title.clone()))
                            .child(div().text_size(T::TX_META).line_height(relative(1.4)).text_color(T::t2()).child(desc.clone()))
                    }));
                lined(div().flex().flex_col()).child(row).into_any_element()
            }
        }
    }

    /// For the driver.
    pub fn props(&self, cx: &App) -> Value {
        json!({ "title": self.q.title.to_string(), "ok": self.q.ok.to_string(), "alert": self.alert.to_string(), "busy": self.busy.is_some(), "waits": self.waits(cx), "vals": self.vals(cx).0.into_iter().collect::<HashMap<_, _>>(),
            "says": self.q.says.iter().map(|s| match s { Say::Words(t) => json!(t.to_string()), Say::Lose(l, more) => json!({ "rows": l.iter().map(|l| format!("{} {}", l.mark, l.name)).collect::<Vec<_>>(), "more": more }), Say::Commits(l, more) => json!({ "rows": l.iter().map(|l| format!("{} {}", l.short, l.subject)).collect::<Vec<_>>(), "more": more }) }).collect::<Vec<_>>() })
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
        let says = q.says.iter().map(|s| match s { Say::Words(t) => words(t.clone()).into_any_element(), Say::Lose(l, more) => intro(w::lose_list(l, *more)).into_any_element(), Say::Commits(l, more) => intro(commit_list(l, *more)).into_any_element() });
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
    use super::super::store::tests::filled;
    use crate::git::diff::web::{fixture, run as web};
    use core::prelude::v1::test;

    fn text(q: &Question) -> Vec<String> {
        q.says.iter().map(|s| match s { Say::Words(w) => w.to_string(), Say::Lose(l, more) => format!("{} rows, {} {}, {more} more", l.len(), l[0].mark, l[0].name), Say::Commits(l, more) => format!("{} rows, {} {}, {more} more", l.len(), l[0].short, l[0].subject) }).collect()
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
        cx.run_until_parked();
        (At { store, repo: String::new(), place: Default::default(), pass: Rc::new(|_, _, _| {}), failed: None }, cx)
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
}
