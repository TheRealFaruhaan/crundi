//! What the server has of the map, and what it has not taken: one copy for
//! every place that shows it (the tab, a panel). Loading, saving one idea at
//! a time, what was refused and is sent again. What a place makes of it (its
//! zoom, its selection, what is typed there) is place.rs.

use super::*;
use crate::util::truthy;
use crundi_core::api::ApiError;
use crundi_widgets::{LoadError, Toast};
use gpui::*;
use save::Turn;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet, VecDeque};
use tree::Node;

/// An idea's words on their way, one save at a time (B8): the first is being
/// sent, the newest words typed since wait behind it.
pub(super) type Turns = HashMap<String, VecDeque<Job>>;

/// Words to save for an idea; `notes` too, when the details send them, and
/// who hears the answer.
pub(super) struct Job { text: String, notes: Option<Vec<String>>, then: Option<Said> }
pub(super) type Said = Box<dyn FnOnce(Result<(), String>, &mut App)>;

#[derive(Default)]
pub struct Data {
    pub(super) nodes: Vec<Node>,
    pub(super) loaded: bool,
    /// The first load is asked for.
    pub(super) asked: bool,
    /// Why the first load failed; why a map that is there could not be read again.
    pub(super) failed: Option<LoadError>,
    pub(super) again: Option<LoadError>,
    /// Bumped with every change (a place that has laid it out has nothing to do).
    pub(super) rev: u64,
    relaying: bool,
    load_gen: u64,
    // Ideas typed and on their way to the server, saved one after another.
    pub(super) saving: usize,
    reload_wanted: bool,
    /// An idea is in someone's hand: the map is read again once it is let go.
    pub(super) load_later: bool,
    pub(super) tmp_seq: u64,
    /// The new ideas (their temporary ids) waiting for their turn.
    pub(super) queue: VecDeque<String>,
    /// The new idea being sent now (its temporary id).
    flying: Option<String>,
    busy: bool,
    /// Words the server refused for the ideas it has, by id.
    pub(super) kept: HashMap<String, Kept>,
    pub(super) turns: Turns,
    /// Who is signed in (the server, the person), as Notes keys its lines.
    me: String,
    /// What each person typed that the server did not take before their
    /// sign-in ended (B7): sent when they are signed in again.
    held: HashMap<String, Held>,
    /// Held words came back with a sign-in: sent once the map has loaded.
    send_held: bool,
    /// Bumped as a sign-in ends (an answer to the one before changes nothing here).
    epoch: u64,
    /// Every place that shows the map; the tab's is kept, a panel's goes with it.
    pub(super) places: Vec<WeakEntity<M>>,
    pub(super) tab: Option<At>,
    /// The map's open dialog (Move, Link, the shortcuts), and the details
    /// that gave way to it and come back.
    pub(super) dialog: Option<Dlg>,
    pub(super) after_dialog: Option<(At, String)>,
}

/// One person's words the server did not take when their sign-in ended: the
/// new ideas, and the words over ideas it has.
#[derive(Clone, Debug, Default)]
struct Held { ideas: Vec<Node>, kept: HashMap<String, Kept> }

/// The data's handle (handlers only; a view holds the entity).
pub(super) struct Handle(pub(super) Entity<Data>);
impl Global for Handle {}

pub(super) fn data(cx: &App) -> Entity<Data> { cx.global::<Handle>().0.clone() }
/// Read it.
pub(super) fn of<R>(cx: &App, f: impl FnOnce(&Data) -> R) -> R { f(data(cx).read(cx)) }
/// Change what no place shows (what is on its way).
pub(super) fn quiet<R>(cx: &mut App, f: impl FnOnce(&mut Data) -> R) -> R { data(cx).update(cx, |d, _| f(d)) }
/// Change the map: every place that shows it lays it out again.
pub(super) fn change<R>(cx: &mut App, f: impl FnOnce(&mut Data) -> R) -> R { let r = quiet(cx, |d| { d.rev += 1; f(d) }); relay(cx); r }

pub(super) fn node(id: &str, cx: &App) -> Option<Node> { of(cx, |d| d.nodes.iter().find(|n| n.id == id).cloned()) }

pub(super) fn s_of(v: &Value, k: &str) -> String { crate::util::s(v, k) }

pub(super) fn say(cx: &mut App, text: &str) { crate::util::toast(cx, text, Toast::Error); }

/// Why the words of a sign-in that ended are not on the server yet.
const SIGNED_OUT: &str = "the sign-in ended before it was saved";
const NO_WHY: &str = "The server did not say why";

/// Who is signed in, as Notes keys its lines: the server and who really
/// signed in (Session::person, A1).
fn owner(cx: &App) -> Option<String> {
    crundi_shell::api(cx)?;
    Some(crundi_shell::stores(cx).session.read(cx).person()).filter(|p| !p.is_empty())
}

// ─── The places ───

/// The places that are there still.
pub(super) fn places(cx: &mut App) -> Vec<At> {
    quiet(cx, |d| { d.places.retain(|p| p.upgrade().is_some()); d.places.iter().filter_map(|p| p.upgrade()).collect() })
}

/// The map changed: each place on show lays it out in its own window, once
/// this event is done; one out of sight does as it is shown (`shown`).
pub(super) fn relay(cx: &mut App) {
    if quiet(cx, |d| std::mem::replace(&mut d.relaying, true)) { return; }
    cx.defer(|cx| {
        let rev = quiet(cx, |d| { d.relaying = false; d.rev });
        for at in places(cx) {
            if at.read(cx).seen == rev { continue; }
            if on_show(&at, cx) { in_place(&at, cx, render); } else { at.update(cx, |m, _| m.stale = true); }
        }
    });
}

// ─── Loading ───

/// The map again, from the server. Ideas typed a moment ago and still on
/// their way are not in what it would send back: wait for them. An idea in
/// the hand is not redrawn under it either.
pub(super) fn load(cx: &mut App) { load_from("/api/mindmap", cx); }

pub(super) fn why_not(e: ApiError) -> LoadError {
    match e {
        ApiError::Status(code, why) => LoadError::of(code, &why),
        ApiError::Net(why) if !why.is_empty() => LoadError::Said(why.into()),
        _ => LoadError::Said("The server did not answer".into()),
    }
}

fn must_wait(cx: &mut App) -> bool {
    let held = places(cx).iter().any(|p| !p.read(cx).drag_id.is_empty());
    quiet(cx, |d| { if d.saving > 0 { d.reload_wanted = true; } else if held { d.load_later = true; } d.saving > 0 || held })
}

pub(super) fn load_from(path: &str, cx: &mut App) {
    if must_wait(cx) { return; }
    let Some(api) = crundi_shell::api(cx) else { return };
    if of(cx, |d| d.me.is_empty()) { if let Some(me) = owner(cx) { quiet(cx, |d| d.me = me); } }
    let mine = quiet(cx, |d| { d.asked = true; d.load_gen += 1; d.load_gen });
    let path = path.to_string();
    crundi_shell::run(cx, move || api.get(&path), move |r, cx| {
        if of(cx, |d| d.load_gen != mine) { return; }
        let r = match r {
            // (An ended sign-in signs out, as shell::call does.)
            Err(ApiError::SignedOut) => { let s = crundi_shell::stores(cx); s.session.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx)); return; }
            Err(e) => Err(why_not(e)),
            Ok(v) if !truthy(&v["ok"]) || !v["mindmap"]["nodes"].is_array() => { let e = s_of(&v, "error"); Err(LoadError::Said(if e.is_empty() { NO_WHY.into() } else { e.into() })) }
            Ok(v) => Ok(v),
        };
        if must_wait(cx) { return; }
        match r {
            // A map that is there stays (an idea being typed, words not
            // saved, which are on no server); a line over it says so.
            Err(e) => {
                let news = quiet(cx, |d| { let w = if d.loaded { &mut d.again } else { &mut d.failed }; let news = w.as_ref() != Some(&e); *w = Some(e); if news { d.rev += 1; } news });
                if news { relay(cx); }
            }
            Ok(v) => took(tree::parse(&v), cx),
        }
    });
}

/// The server's ideas, with what it has not taken laid over them. An equal
/// answer changes nothing.
fn took(list: Vec<Node>, cx: &mut App) {
    let news = quiet(cx, |d| {
        let mut list = save::over(list, &d.nodes, &mut d.kept);
        for n in &mut list { if let Some(t) = d.turns.get(&n.id).and_then(|q| q.back()) { n.text = t.text.clone(); } }
        let news = !d.loaded || d.again.is_some() || d.failed.is_some() || list != d.nodes;
        d.nodes = list;
        (d.loaded, d.again, d.failed) = (true, None, None);
        if news { d.rev += 1; }
        news
    });
    if news { relay(cx); }
    // Words held over a sign-in that ended: sent now.
    if quiet(cx, |d| std::mem::take(&mut d.send_held)) { send_kept(cx); }
}

/// The idea that was in the hand is let go: the load that waited for it.
pub(super) fn let_go(cx: &mut App) { if quiet(cx, |d| std::mem::take(&mut d.load_later)) { cx.defer(load); } }

// ─── What the server is asked ───

/// POST /api/mindmap: its answer, or why it was refused.
pub(super) fn ask(payload: Value, cx: &mut App, then: impl FnOnce(Result<Value, String>, &mut App) + 'static) {
    crundi_shell::call(cx, move |api| api.post("/api/mindmap", &payload), move |r, cx| {
        let r = r.and_then(|v| if truthy(&v["ok"]) { Ok(v) } else { let e = s_of(&v, "error"); Err(if e.is_empty() { NO_WHY.into() } else { e }) });
        then(r.map_err(|e| if e.trim().is_empty() { "The server did not answer".into() } else { e }), cx);
    });
}

/// The same, a refusal said: "Could not move the idea: <why>".
pub(super) fn send(payload: Value, what: &'static str, cx: &mut App, then: impl FnOnce(bool, &mut App) + 'static) {
    ask(payload, cx, move |r, cx| { if let Err(why) = &r { say(cx, &format!("Could not {what}: {why}")); } then(r.is_ok(), cx); });
}

// ─── New ideas, one at a time ───

/// A new idea being sent: nothing can be done to it until the answer. (One
/// that was refused can be changed, moved or deleted.)
pub(super) fn on_its_way(n: &Node) -> bool { n.pending && n.unsaved.is_empty() }

fn refuse(d: &mut Data, id: &str, why: &str) { if let Some(n) = d.nodes.iter_mut().find(|n| n.id == id) { n.unsaved = why.to_string(); } }

/// A new idea at its place in the list, waiting for its turn.
pub(super) fn add(n: Node, after: Option<&str>, cx: &mut App) {
    change(cx, |d| {
        d.saving += 1;
        d.queue.push_back(n.id.clone());
        match after.and_then(|a| d.nodes.iter().position(|x| x.id == a)) { Some(i) => d.nodes.insert(i + 1, n), None => d.nodes.push(n) }
    });
    pump(cx);
}

/// Send the next idea in the queue, one at a time. One that is not taken stays
/// on the map as "Not saved", with whatever was hung under it.
pub(super) fn pump(cx: &mut App) {
    if of(cx, |d| d.busy) { return; }
    let mut skipped = false;
    let next = loop {
        let Some(tmp) = quiet(cx, |d| d.queue.pop_front()) else { break None };
        match of(cx, |d| save::turn(&d.nodes, &tmp)) {
            Turn::Send { text, parent } => break Some((tmp, text, parent)),
            Turn::Above => change(cx, |d| refuse(d, &tmp, save::ABOVE)),
            Turn::Gone => {}
        }
        quiet(cx, |d| d.saving = d.saving.saturating_sub(1));
        skipped = true;
    };
    let Some((tmp, text, parent)) = next else {
        if skipped && of(cx, |d| d.saving == 0) { all_sent(cx); }
        return;
    };
    let epoch = quiet(cx, |d| { d.busy = true; d.flying = Some(tmp.clone()); d.epoch });
    let mut body = json!({ "action": "addNode", "text": text });
    if let Some(p) = &parent { body["parentId"] = json!(p); }
    ask(body, cx, move |r, cx| {
        let made = r.and_then(|v| { let id = s_of(&v["node"], "id"); if id.is_empty() { Err(NO_WHY.to_string()) } else { Ok(id) } });
        // Taken after the sign-in it was sent with ended: it is not held for
        // the next one (what hangs under it goes under its new id).
        if of(cx, |d| d.epoch != epoch) {
            let Ok(id) = made else { return };
            quiet(cx, |d| for h in d.held.values_mut().filter(|h| h.ideas.iter().any(|n| n.id == tmp)) {
                h.ideas.retain(|n| n.id != tmp);
                for n in h.ideas.iter_mut().filter(|n| n.parent.as_deref() == Some(tmp.as_str())) { n.parent = Some(id.clone()); }
            });
            return;
        }
        quiet(cx, |d| d.flying = None);
        let id = match made {
            Ok(id) => id,
            Err(why) => {
                change(cx, |d| refuse(d, &tmp, &why));
                say(cx, &format!("Could not save the idea: {why}"));
                return saved_one(cx);
            }
        };
        // A new idea is added at the end of its level: if it belongs earlier, move it there.
        let (at, last) = of(cx, |d| {
            let i = d.nodes.iter().filter(|n| n.parent == parent).position(|n| n.id == tmp).unwrap_or(usize::MAX);
            save::place(&d.nodes, &tmp, parent.as_deref(), i)
        });
        let real = id.clone();
        let finish = move |cx: &mut App| {
            if of(cx, |d| d.epoch != epoch) { return; }
            change(cx, |d| for n in d.nodes.iter_mut() {
                if n.id == tmp { n.id = real.clone(); n.pending = false; }
                if n.parent.as_deref() == Some(tmp.as_str()) { n.parent = Some(real.clone()); }
            });
            for p in places(cx) { p.update(cx, |m, _| m.renamed(&tmp, &real)); }
            saved_one(cx);
        };
        if at < last { send(json!({ "action": "moveNode", "id": id, "parentId": parent, "index": at }), "put the idea in its place", cx, move |_, cx| finish(cx)); }
        else { finish(cx); }
    });
}

fn saved_one(cx: &mut App) {
    if quiet(cx, |d| { d.busy = false; d.saving = d.saving.saturating_sub(1); d.saving == 0 }) { all_sent(cx); } else { pump(cx); }
}

/// Nothing is on its way: the server's own copy of the map.
fn all_sent(cx: &mut App) { quiet(cx, |d| d.reload_wanted = false); load(cx); }

/// Every new idea that was refused, sent again in order.
pub(super) fn resend(cx: &mut App) {
    change(cx, |d| for id in save::again(&d.nodes) {
        refuse(d, &id, "");
        d.saving += 1;
        d.queue.push_back(id);
    });
    pump(cx);
}

/// A press on "Not saved": its words once more.
pub(super) fn retry(id: &str, cx: &mut App) {
    let Some(n) = node(id, cx).filter(|n| !n.unsaved.is_empty()) else { return };
    if n.pending { resend(cx); } else { save_text(id, &n.text, cx); }
}

/// Everything not on the server sent again: the refused new ideas, and the
/// words refused for ideas it has.
fn send_kept(cx: &mut App) {
    let words: Vec<(String, String)> = of(cx, |d| d.kept.iter().map(|(id, k)| (id.clone(), k.text.clone())).collect());
    resend(cx);
    for (id, text) in words { save_text(&id, &text, cx); }
}

// ─── An idea's words ───

/// An idea's words, saved. Refused, they stay on the map as "Not saved", and
/// a load lays them over what the server has.
pub(super) fn save_text(id: &str, text: &str, cx: &mut App) {
    change(cx, |d| {
        refuse(d, id, "");
        if let Some(n) = d.nodes.iter_mut().find(|n| n.id == id) { n.text = text.to_string(); }
        if let Some(k) = d.kept.get_mut(id) { k.text = text.to_string(); }
    });
    in_turn(id, Job { text: text.to_string(), notes: None, then: None }, cx);
}

/// The details' words and notes, in their turn; `then` hears the answer.
pub(super) fn save_all(id: &str, text: String, notes: Vec<String>, cx: &mut App, then: impl FnOnce(Result<(), String>, &mut App) + 'static) {
    in_turn(id, Job { text, notes: Some(notes), then: Some(Box::new(then)) }, cx);
}

/// One save at a time per idea, the newest words last. Words still waiting
/// give way to newer ones (a wait of the details' does not: its notes count).
fn in_turn(id: &str, job: Job, cx: &mut App) {
    let first = quiet(cx, |d| {
        let q = d.turns.entry(id.to_string()).or_default();
        if q.len() > 1 && q.back().is_some_and(|j| j.notes.is_none()) && job.notes.is_none() { q.pop_back(); }
        q.push_back(job);
        q.len() == 1
    });
    if first { send_turn(id.to_string(), cx); }
}

fn send_turn(id: String, cx: &mut App) {
    let Some((body, epoch)) = of(cx, |d| d.turns.get(&id).and_then(|q| q.front()).map(|j| {
        let mut b = json!({ "action": "updateNode", "id": id, "text": j.text });
        if let Some(n) = &j.notes { b["notes"] = json!(n); }
        (b, d.epoch)
    })) else { return };
    ask(body, cx, move |r, cx| {
        // The sign-in it was sent with has ended (its words are held).
        if of(cx, |d| d.epoch != epoch) {
            if r.is_ok() { quiet(cx, |d| for h in d.held.values_mut() { h.kept.remove(&id); }); }
            return;
        }
        let Some((job, more)) = quiet(cx, |d| {
            let q = d.turns.get_mut(&id)?;
            let job = q.pop_front()?;
            let more = !q.is_empty();
            if !more { d.turns.remove(&id); }
            Some((job, more))
        }) else { return };
        // Newer words waited: they go now, and theirs is the answer that counts.
        if more { send_turn(id.clone(), cx); }
        let r = r.map(|_| ());
        if let (Ok(_), Some(notes)) = (&r, &job.notes) {
            change(cx, |d| {
                d.kept.remove(&id);
                if let Some(n) = d.nodes.iter_mut().find(|n| n.id == id) { if !more { n.text = job.text.clone(); } n.notes = notes.clone(); n.unsaved.clear(); }
            });
        }
        if job.notes.is_none() && !more {
            match &r {
                Ok(_) => { quiet(cx, |d| d.kept.remove(&id)); }
                Err(why) => {
                    change(cx, |d| {
                        if let Some(n) = d.nodes.iter_mut().find(|n| n.id == id) { n.text = job.text.clone(); n.unsaved = why.clone(); }
                        d.kept.insert(id.clone(), Kept { text: job.text.clone(), why: why.clone() });
                    });
                    say(cx, &format!("Could not save the idea: {why}"));
                }
            }
        }
        let ok = r.is_ok();
        if let Some(f) = job.then { f(r, cx); }
        // (The details' refused words are theirs still: nothing changed here.)
        if !more && (ok || job.notes.is_none()) { load(cx); }
    });
}

/// Refused words thrown away: the idea reads as the server has it.
pub(super) fn forget(id: &str, cx: &mut App) { if quiet(cx, |d| d.kept.remove(id)).is_some() { load(cx); } }

// ─── Deleting and moving ───

/// An idea and all under it, off the map at once; refused, all of it is back
/// where it was, the ideas that are on no server too (A9). One that waited
/// for its turn meanwhile is sent.
pub(super) fn delete(id: &str, cx: &mut App) {
    let Some(n) = node(id, cx) else { return };
    let gone: Vec<(usize, Node)> = change(cx, |d| {
        let set = tree::subtree(&d.nodes, id);
        let r = d.nodes.iter().enumerate().filter(|(_, x)| set.contains(&x.id)).map(|(i, x)| (i, x.clone())).collect();
        d.nodes.retain(|x| !set.contains(&x.id));
        r
    });
    // (One that was not saved is on no server.)
    if n.pending { return; }
    send(json!({ "action": "deleteNode", "id": id }), "delete the idea", cx, move |ok, cx| {
        if !ok { put_back(gone, cx); }
        load(cx);
    });
}

fn put_back(gone: Vec<(usize, Node)>, cx: &mut App) {
    let again = change(cx, |d| {
        let mut again = false;
        for (i, n) in gone {
            if d.nodes.iter().any(|x| x.id == n.id) { continue; }
            if on_its_way(&n) && !d.queue.contains(&n.id) && d.flying.as_deref() != Some(n.id.as_str()) { d.saving += 1; d.queue.push_back(n.id.clone()); again = true; }
            let at = i.min(d.nodes.len());
            d.nodes.insert(at, n);
        }
        again
    });
    if again { pump(cx); }
}

/// What a deletion the server took leaves behind here: gone, all of it.
pub(super) fn deleted(id: &str, cx: &mut App) -> HashSet<String> {
    let set = of(cx, |d| tree::subtree(&d.nodes, id));
    change(cx, |d| d.nodes.retain(|n| !set.contains(&n.id)));
    load(cx);
    set
}

/// Put an idea under `parent` (None: the top level) at `index` among its
/// ideas (None: last), at once, then ask. False: it cannot go there.
pub(super) fn move_to(id: &str, parent: Option<&str>, index: Option<usize>, cx: &mut App) -> bool {
    let Some(n) = node(id, cx).filter(|n| !on_its_way(n)) else { return false };
    if parent.and_then(|p| node(p, cx)).is_some_and(|p| p.pending) { say(cx, "That idea is not saved yet"); return false; }
    let place = of(cx, |d| index.map(|i| save::place(&d.nodes, id, parent, i).0));
    if !change(cx, |d| tree::apply_move(&mut d.nodes, id, parent, index)) { return false; }
    if n.pending { resend(cx); return true; }
    let mut body = json!({ "action": "moveNode", "id": id, "parentId": parent });
    if let Some(i) = place { body["index"] = json!(i); }
    send(body, "move the idea", cx, |_, cx| load(cx));
    true
}

/// The same, asked first: the dialog hears why not, and nothing moves until
/// the server has taken it.
pub(super) fn move_asked(id: &str, parent: Option<String>, index: Option<usize>, cx: &mut App, then: impl FnOnce(Result<(), String>, &mut App) + 'static) {
    let Some(n) = node(id, cx) else { return then(Err("That idea is not on the map any more".into()), cx) };
    if n.pending { return if move_to(id, parent.as_deref(), index, cx) { then(Ok(()), cx) } else { then(Err("It cannot go there".into()), cx) }; }
    if parent.as_ref().and_then(|p| node(p, cx)).is_some_and(|p| p.pending) { return then(Err("That idea is not saved yet".into()), cx); }
    let mut body = json!({ "action": "moveNode", "id": id, "parentId": parent });
    if let Some(i) = index { body["index"] = json!(of(cx, |d| save::place(&d.nodes, id, parent.as_deref(), i).0)); }
    ask(body, cx, move |r, cx| then(r.map(|_| ()).map_err(|why| format!("Could not move the idea: {why}")), cx));
}

// ─── Signing in and out ───

/// Signed in: what this person typed before a sign-in that ended comes
/// back, and is sent once the map has loaded (B7).
pub(super) fn signed_in(cx: &mut App) -> bool {
    let me = owner(cx).unwrap_or_default();
    let back = quiet(cx, |d| { d.me = me.clone(); d.held.remove(&me) });
    let any = back.is_some();
    if let Some(h) = back { change(cx, |d| { d.nodes = h.ideas; d.kept = h.kept; d.send_held = true; }); load(cx); }
    any
}

/// Signed out: what the server has not taken stays with the person who
/// typed it, the new ideas (the one on its way too) and the words over ideas
/// it has (refused, or still on their way).
pub(super) fn signed_out(cx: &mut App) {
    change(cx, |d| {
        if !d.me.is_empty() {
            let mut ideas: Vec<Node> = d.nodes.iter().filter(|n| n.pending).cloned().collect();
            for n in &mut ideas { if n.unsaved.is_empty() { n.unsaved = SIGNED_OUT.into(); } }
            let mut kept = std::mem::take(&mut d.kept);
            for (id, mut q) in std::mem::take(&mut d.turns) {
                if let Some(j) = q.pop_back() { kept.insert(id, Kept { text: j.text, why: SIGNED_OUT.into() }); }
            }
            if !ideas.is_empty() || !kept.is_empty() { let me = std::mem::take(&mut d.me); d.held.insert(me, Held { ideas, kept }); }
        }
        let (held, places, tab, rev, relaying) = (std::mem::take(&mut d.held), std::mem::take(&mut d.places), d.tab.take(), d.rev, d.relaying);
        // (The load's number goes on: an answer to the one before finds another.)
        *d = Data { held, places, tab, rev, relaying, load_gen: d.load_gen + 1, epoch: d.epoch + 1, tmp_seq: d.tmp_seq, ..Default::default() };
    });
}
