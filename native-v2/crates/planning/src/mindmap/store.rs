//! The map's state and what the server has of it: loading, saving one idea at
//! a time, what was refused and is sent again.

use super::*;
use crate::util::{in_window, truthy};
use crundi_widgets as w;
use gpui::*;
use save::Turn;
use serde_json::{json, Value};
use std::{collections::{HashMap, HashSet, VecDeque}, sync::Arc, time::Instant};
use tree::{Draft, DropAt, Layout, Node, Target};

#[derive(Clone, Debug, Default)]
pub(super) struct Chip { pub(super) key: String, pub(super) label: String, pub(super) off: bool }

/// A press on an idea, not yet a click or a drag (window coordinates).
#[derive(Clone)]
pub(super) struct Press { pub(super) id: String, pub(super) x: f32, pub(super) y: f32, pub(super) moved: bool }

/// The text boxes and focus places, made once the window is there.
pub(super) struct Ui {
    pub(super) draft: Entity<w::TextareaState>,
    pub(super) edit: Entity<w::TextareaState>,
    pub(super) search: Entity<w::InputState>,
    pub(super) d_text: Entity<w::TextareaState>,
    pub(super) d_notes: Vec<Entity<w::TextareaState>>,
    pub(super) l_search: Entity<w::InputState>,
    pub(super) canvas: FocusHandle,
    pub(super) d_focus: FocusHandle,
    pub(super) l_focus: FocusHandle,
    pub(super) h_focus: FocusHandle,
    pub(super) subs: Vec<Subscription>,
}

#[derive(Default)]
pub struct M {
    pub(super) nodes: Vec<Node>,
    pub(super) loaded: bool,
    pub(super) collapsed: HashSet<String>,
    pub(super) hidden: HashSet<String>,
    pub(super) search: String,
    pub(super) saved_collapsed: Option<HashSet<String>>,
    pub(super) zoom_init: bool,
    pub(super) heights: HashMap<String, f32>,
    /// Bumped each time the map is laid out (the views' caches key on it).
    pub(crate) lay_gen: u64,
    /// How many times a drawn idea's height differed from its estimate and
    /// laid the map out again (for the driver).
    pub(super) relayouts: u64,
    /// What each idea's height estimate was made from (its words, its chips).
    pub(super) est_sig: HashMap<String, u64>,
    pub(super) lay: Layout,
    pub(super) draft: Option<Draft>,
    pub(super) edit: Option<String>,
    // Bumped when a box opens (a late "lost the keys" from the one before is old news).
    pub(super) draft_gen: u64,
    pub(super) edit_gen: u64,
    pub(super) sel: String,
    pub(super) anchor: String,
    pub(super) del_armed: String,
    pub(super) del_gen: u64,
    // A drag: where it would land, the place shown open, and the one wanted
    // (held a moment before the map makes room for it).
    pub(super) drop: Option<DropAt>,
    pub(super) target: Option<Target>,
    pub(super) want: String,
    pub(super) want_gen: u64,
    pub(super) last_drag: Option<Instant>,
    pub(super) click_gen: u64,
    pub(super) press: Option<Press>,
    // Ideas typed and on their way to the server, saved one after another.
    pub(super) saving: usize,
    pub(super) reload_wanted: bool,
    pub(super) tmp_seq: u64,
    /// The new ideas (their temporary ids) waiting for their turn.
    pub(super) queue: VecDeque<String>,
    /// Words the server refused for the ideas it has, by id.
    pub(super) kept: HashMap<String, Kept>,
    /// How many times each idea's words were sent (a late answer to older ones says nothing).
    pub(super) sent: HashMap<String, u64>,
    /// An idea's words on their way, one save at a time per idea (B8): the
    /// newest words typed meanwhile wait here (None: nothing waits).
    pub(super) text_busy: HashMap<String, Option<String>>,
    /// The new idea being sent now (its temporary id).
    pub(super) flying: Option<String>,
    /// Who is signed in (the server, the person), as Notes keys its lines.
    pub(super) me: String,
    /// What each person typed that the server did not take before his
    /// sign-in ended (B7): sent when he is signed in again.
    pub(super) held: HashMap<String, Held>,
    /// Held words came back with a sign-in: sent once the map has loaded.
    pub(super) send_held: bool,
    pub(super) busy: bool,
    pub(super) load_gen: u64,
    pub(super) relayout: bool,
    pub(super) flash: String,
    pub(super) flash_gen: u64,
    // What the screen shows (the Slint global's properties).
    pub(super) state: String,
    pub(super) error: String,
    pub(super) bar: bool,
    pub(super) chips: Vec<Chip>,
    pub(super) hidden_count: usize,
    pub(super) rows: Vec<Row>,
    pub(super) edges: String,
    pub(super) base_w: f32,
    pub(super) base_h: f32,
    pub(super) zoom: f32,
    pub(super) pan: Option<Entity<Pan>>,
    pub(super) view_w: f32,
    pub(super) view_h: f32,
    /// The canvas's top left in the window.
    pub(super) canvas_x: f32,
    pub(super) canvas_y: f32,
    pub(super) draft_on: bool,
    pub(super) draft_x: f32,
    pub(super) draft_y: f32,
    pub(super) edit_on: bool,
    pub(super) edit_node: Option<Row>,
    pub(super) ring_on: bool,
    pub(super) ring_x: f32,
    pub(super) ring_y: f32,
    pub(super) ring_h: f32,
    pub(super) ring_warn: bool,
    pub(super) ring_msg: String,
    pub(super) hover: Option<Row>,
    pub(super) drag_id: String,
    pub(super) drag_x: f32,
    pub(super) drag_y: f32,
    pub(super) grab_x: f32,
    pub(super) grab_y: f32,
    pub(super) drag_text: String,
    /// The pointer in the window while dragging (the clone follows it
    /// at the window's level, over any pane).
    pub(super) drag_wx: f32,
    pub(super) drag_wy: f32,
    // The idea dialog.
    pub(super) detail: Option<String>,
    pub(super) d_open: bool,
    pub(super) d_editing: bool,
    /// Its Save is on its way.
    pub(super) d_saving: bool,
    /// The editor's words as it opened (to tell whether anything was typed).
    pub(super) d_was: (String, Vec<String>),
    /// Bumped as it opens (a late answer is about the one before).
    pub(super) d_gen: u64,
    pub(super) d_title: String,
    pub(super) d_link_kind: String,
    pub(super) d_link_main: String,
    pub(super) d_link_text: String,
    pub(super) d_link_st: String,
    pub(super) d_link_todo: i32,
    pub(super) d_link_label: String,
    pub(super) d_view_notes: Vec<String>,
    pub(super) d_notes: Vec<String>,
    pub(super) d_media: Vec<Value>,
    pub(super) d_thumbs: Vec<Thumb>,
    pub(super) pics: HashMap<String, Option<Arc<Image>>>,
    // The link picker.
    pub(super) link_id: String,
    pub(super) l_open: bool,
    pub(super) l_keys: Vec<String>,
    pub(super) l_names: Vec<SharedString>,
    pub(super) l_sel: usize,
    pub(super) l_locked: bool,
    pub(super) l_locked_text: String,
    pub(super) l_scope_label: String,
    pub(super) l_loading: bool,
    pub(super) l_rows: Vec<LinkRow>,
    pub(super) l_board: Value,
    pub(super) l_gen: u64,
    // The shortcut sheet: shown, which rows are open, all of them.
    pub(super) h_shown: bool,
    pub(super) h_open: Vec<bool>,
    pub(super) h_all: bool,
    pub(super) ui: Option<Ui>,
    /// The driver's "mindmap-all-div": every idea drawn as its div (to
    /// check that an idea at rest looks the same as its div).
    pub(crate) all_div: bool,
    /// The ideas the map drew in its last frame (for the driver).
    pub(crate) drawn: std::rc::Rc<std::cell::RefCell<Vec<String>>>,
    /// The last press the map took (window point, what its hit test said),
    /// for the driver (F260).
    pub(crate) last_press: std::rc::Rc<std::cell::RefCell<Option<(f32, f32, String)>>>,
    /// How many drags of an idea have started (for the driver, F260).
    pub(super) drags: u32,
}

impl M {
    /// The pan's entity (made with the store).
    pub(crate) fn pan(&self) -> Entity<Pan> { self.pan.clone().expect("the map's pan") }
}

/// One person's words the server did not take when his sign-in ended: the
/// new ideas, and the words over ideas it has.
#[derive(Clone, Debug, Default)]
pub(super) struct Held { pub(super) ideas: Vec<Node>, pub(super) kept: HashMap<String, Kept> }

/// The store's handle (handlers only; a view holds the handle).
pub(super) struct Handle(pub(super) Entity<M>);

impl Global for Handle {}

pub(crate) fn store(cx: &App) -> Entity<M> { cx.global::<Handle>().0.clone() }

pub(super) fn with<R>(cx: &mut App, f: impl FnOnce(&mut M) -> R) -> R { store(cx).update(cx, |s, _| f(s)) }

/// The map's pan (its scroll, in canvas pixels): its own entity, so a
/// scroll redraws the map alone.
#[derive(Default)]
pub struct Pan { pub x: f32, pub y: f32 }

pub(super) fn s_of(v: &Value, k: &str) -> String { crate::util::s(v, k) }

pub(super) fn toast_error(window: &mut Window, cx: &mut App, text: &str) { w::toast(window, cx, text.to_string(), w::Toast::Error); }

/// Why the words of a sign-in that ended are not on the server yet.
pub(super) const SIGNED_OUT: &str = "the sign-in ended before it was saved";

/// Who is signed in, as Notes keys its lines: the server and who really
/// signed in (Session::person, A1).
pub(super) fn owner(cx: &App) -> Option<String> {
    crundi_shell::api(cx)?;
    Some(crundi_shell::stores(cx).session.read(cx).person()).filter(|p| !p.is_empty())
}

/// The map again, from the server. Ideas typed a moment ago and still on
/// their way are not in what it would send back: wait for them.
pub(super) fn load(cx: &mut App) { load_from("/api/mindmap", cx); }

/// The map again (its tab or pane came into view).
pub fn reload(cx: &mut App) { if with(cx, |s| s.load_gen > 0 || s.loaded) { load(cx); } }

pub(super) fn load_from(path: &str, cx: &mut App) {
    if with(cx, |s| { if s.saving > 0 { s.reload_wanted = true; true } else { false } }) { return; }
    if with(cx, |s| s.me.is_empty()) { if let Some(me) = owner(cx) { with(cx, |s| s.me = me); } }
    let g_ = with(cx, |s| { s.load_gen += 1; s.load_gen });
    let path = path.to_string();
    crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
        if with(cx, |s| s.load_gen != g_) { return; }
        if with(cx, |s| { if s.saving > 0 { s.reload_wanted = true; true } else { false } }) { return; }
        match r {
            // A map that is there stays (an idea being typed, words not
            // saved, which are on no server): only a first load says it failed.
            r if with(cx, |s| s.loaded) && !r.as_ref().is_ok_and(|v| truthy(&v["ok"])) => {
                log::warn!("mindmap: the map was not loaded again: {}", match &r { Err(e) => e.clone(), Ok(v) => s_of(v, "error") });
            }
            Err(e) => {
                with(cx, |s| { s.loaded = false; s.error = format!("Failed to load mindmap: {e}"); s.state = "error".into(); });
                redraw(cx);
            }
            Ok(v) => {
                let nodes = if truthy(&v["ok"]) { tree::parse(&v) } else { vec![] };
                let typed = edit_text(cx);
                let rescue = with(cx, |s| {
                    let was = s.edit.as_ref().and_then(|e| s.nodes.iter().find(|n| n.id == *e)).map(|n| n.text.clone());
                    s.nodes = save::over(nodes, &s.nodes, &mut s.kept);
                    s.loaded = true;
                    let mut rescue = None;
                    if let Some(e) = s.edit.clone() {
                        if !s.nodes.iter().any(|n| n.id == e) {
                            s.edit = None;
                            // Deleted elsewhere while its words were being
                            // changed: the new words stay, a new idea at the top.
                            if was.is_some_and(|w| w.trim() != typed.trim()) && !typed.trim().is_empty() { rescue = Some(typed.clone()); }
                        }
                    }
                    if s.edit.is_none() { s.edit_on = false; }
                    rescue
                });
                in_window(cx, move |window, cx| {
                    if let Some(t) = rescue {
                        start_draft(None, None, window, cx);
                        let e = with(cx, |s| s.ui.as_ref().map(|u| u.draft.clone()));
                        set_area(e, &t, window, cx);
                    }
                    render(window, cx);
                    refresh_detail(cx);
                });
                // Words held over a sign-in that ended: sent now.
                if with(cx, |s| std::mem::take(&mut s.send_held)) { in_window(cx, send_kept); }
            }
        }
    });
}

/// Everything not on the server sent again: the refused new ideas, and the
/// words refused for ideas it has.
pub(super) fn send_kept(window: &mut Window, cx: &mut App) {
    let words: Vec<(String, String)> = with(cx, |s| s.kept.iter().map(|(id, k)| (id.clone(), k.text.clone())).collect());
    resend(window, cx);
    for (id, text) in words { save_text(&id, &text, window, cx); }
}

/// POST /api/mindmap: its answer, or why it was refused.
pub(super) fn ask(payload: Value, cx: &mut App, then: impl FnOnce(Result<Value, String>, &mut Window, &mut App) + 'static) {
    crundi_shell::call(cx, move |api| api.post("/api/mindmap", &payload), move |r, cx| {
        let r = r.and_then(|v| if truthy(&v["ok"]) { Ok(v) } else { let e = s_of(&v, "error"); Err(if e.is_empty() { "the server did not say why".into() } else { e }) });
        in_window(cx, move |window, cx| then(r, window, cx));
    });
}

pub(super) fn not_saved(why: &str, window: &mut Window, cx: &mut App) { toast_error(window, cx, &format!("Could not save the idea: {why}")); }

/// POST /api/mindmap; a refusal says so in a toast (mindmapPost).
pub(super) fn post(payload: Value, cx: &mut App, then: impl FnOnce(Value, &mut Window, &mut App) + 'static) {
    crundi_shell::call(cx, move |api| api.post("/api/mindmap", &payload), move |r, cx| {
        in_window(cx, move |window, cx| {
            let v = match r {
                Ok(v) => { if !truthy(&v["ok"]) { let e = s_of(&v, "error"); toast_error(window, cx, if e.is_empty() { "Action failed" } else { &e }); } v }
                Err(e) => { toast_error(window, cx, &format!("Action failed: {e}")); json!({ "ok": false }) }
            };
            then(v, window, cx);
        });
    });
}

/// A deletion that was refused: the new ideas that went with it are back
/// where they were (the server's own come back with the load). One still in
/// the queue is sent in its turn; one that missed its turn while it was
/// away is sent again.
pub(super) fn put_back(removed: Vec<(usize, Node)>, window: &mut Window, cx: &mut App) {
    let again = with(cx, |s| {
        let mut again = false;
        for (i, n) in removed.into_iter().filter(|(_, n)| n.pending) {
            if s.nodes.iter().any(|x| x.id == n.id) { continue; }
            let waiting = n.unsaved.is_empty() && !s.queue.contains(&n.id) && s.flying.as_deref() != Some(n.id.as_str());
            if waiting { s.saving += 1; s.queue.push_back(n.id.clone()); again = true; }
            let at = i.min(s.nodes.len());
            s.nodes.insert(at, n);
        }
        again
    });
    render(window, cx);
    if again { pump(window, cx); }
}

/// A new idea being sent: nothing can be done to it until the answer. (One
/// that was refused can be changed or deleted, and nothing else.)
pub(super) fn on_its_way(n: &Node) -> bool { n.pending && n.unsaved.is_empty() }

/// Send the next idea in the queue, one at a time. One that is not taken stays
/// on the map as "Not saved", with whatever was hung under it.
pub(super) fn pump(window: &mut Window, cx: &mut App) {
    if with(cx, |s| s.busy) { return; }
    let mut skipped = false;
    let next = loop {
        let Some(tmp) = with(cx, |s| s.queue.pop_front()) else { break None };
        match with(cx, |s| save::turn(&s.nodes, &tmp)) {
            Turn::Send { text, parent } => break Some((tmp, text, parent)),
            Turn::Above => with(cx, |s| refuse(s, &tmp, save::ABOVE)),
            Turn::Gone => {}
        }
        with(cx, |s| s.saving = s.saving.saturating_sub(1));
        skipped = true;
    };
    if skipped { render(window, cx); }
    let Some((tmp, text, parent)) = next else {
        if skipped && with(cx, |s| s.saving == 0) { all_sent(cx); }
        return;
    };
    with(cx, |s| { s.busy = true; s.flying = Some(tmp.clone()); });
    let mut body = json!({ "action": "addNode", "text": text });
    if let Some(p) = &parent { body["parentId"] = json!(p); }
    ask(body, cx, move |d, window, cx| {
        let made = d.and_then(|d| { let id = s_of(&d["node"], "id"); if id.is_empty() { Err("the server did not say why".to_string()) } else { Ok(id) } });
        // Taken after the sign-in it was sent with ended: it is not held for
        // the next one (what hangs under it goes under its new id).
        let signed_out_since = with(cx, |s| s.flying.take().as_deref() != Some(tmp.as_str()));
        if signed_out_since {
            if let Ok(id) = &made {
                with(cx, |s| for h in s.held.values_mut() {
                    if !h.ideas.iter().any(|n| n.id == tmp) { continue; }
                    h.ideas.retain(|n| n.id != tmp);
                    for n in h.ideas.iter_mut() { if n.parent.as_deref() == Some(tmp.as_str()) { n.parent = Some(id.clone()); } }
                });
            }
            return;
        }
        let new_id = match made {
            Ok(id) => id,
            Err(why) => {
                with(cx, |s| refuse(s, &tmp, &why));
                not_saved(&why, window, cx);
                saved_one(window, cx);
                return;
            }
        };
        // A new idea is added at the end of its level: if it belongs earlier, move it there.
        let (at, last) = with(cx, |s| {
            let i = s.nodes.iter().filter(|n| n.parent == parent).position(|n| n.id == tmp).unwrap_or(usize::MAX);
            save::place(&s.nodes, &tmp, parent.as_deref(), i)
        });
        let nid = new_id.clone();
        let finish = move |window: &mut Window, cx: &mut App| {
            with(cx, |s| {
                for n in s.nodes.iter_mut() {
                    if n.id == tmp { n.id = nid.clone(); n.pending = false; }
                    if n.parent.as_deref() == Some(tmp.as_str()) { n.parent = Some(nid.clone()); }
                }
                if let Some(dr) = s.draft.as_mut() {
                    if dr.parent.as_deref() == Some(tmp.as_str()) { dr.parent = Some(nid.clone()); }
                    if dr.after.as_deref() == Some(tmp.as_str()) { dr.after = Some(nid.clone()); }
                }
                if s.sel == tmp { s.sel = nid.clone(); }
                if s.anchor == tmp { s.anchor = nid.clone(); }
                if let Some(h) = s.heights.remove(&tmp) { s.heights.insert(nid.clone(), h); }
            });
            saved_one(window, cx);
        };
        if at < last { post(json!({ "action": "moveNode", "id": new_id, "parentId": parent, "index": at }), cx, move |_, window, cx| finish(window, cx)); }
        else { finish(window, cx); }
    });
}

pub(super) fn saved_one(window: &mut Window, cx: &mut App) {
    let done = with(cx, |s| { s.busy = false; s.saving = s.saving.saturating_sub(1); s.saving == 0 });
    render(window, cx);
    if done { all_sent(cx); } else { pump(window, cx); }
}

/// Nothing is on its way: the server's own copy of the map.
pub(super) fn all_sent(cx: &mut App) { with(cx, |s| s.reload_wanted = false); load(cx); }

pub(super) fn refuse(s: &mut M, id: &str, why: &str) { if let Some(n) = s.nodes.iter_mut().find(|n| n.id == id) { n.unsaved = why.to_string(); } }

/// Every new idea that was refused, sent again in order.
pub(super) fn resend(window: &mut Window, cx: &mut App) {
    with(cx, |s| for id in save::again(&s.nodes) {
        refuse(s, &id, "");
        s.saving += 1;
        s.queue.push_back(id);
    });
    render(window, cx);
    pump(window, cx);
}

/// A press on "Not saved": its words once more.
pub(super) fn retry(id: &str, window: &mut Window, cx: &mut App) {
    let Some(n) = with(cx, |s| s.nodes.iter().find(|n| n.id == id).cloned()).filter(|n| !n.unsaved.is_empty()) else { return };
    if n.pending { resend(window, cx); } else { save_text(id, &n.text, window, cx); }
}

/// An idea's words, saved. Refused, they stay on the map as "Not saved", and
/// a load lays them over what the server has. One save at a time per idea:
/// words typed while one is on its way wait for its answer, the newest only (B8).
pub(super) fn save_text(id: &str, text: &str, window: &mut Window, cx: &mut App) {
    let (id, text) = (id.to_string(), text.to_string());
    let waits = with(cx, |s| {
        refuse(s, &id, "");
        if let Some(n) = s.nodes.iter_mut().find(|n| n.id == id) { n.text = text.clone(); }
        if let Some(k) = s.kept.get_mut(&id) { k.text = text.clone(); }
        *s.sent.entry(id.clone()).or_default() += 1;
        match s.text_busy.get_mut(&id) {
            Some(w) => { *w = Some(text.clone()); true }
            None => { s.text_busy.insert(id.clone(), None); false }
        }
    });
    render(window, cx);
    if !waits { send_text(id, text, cx); }
}

/// What became of words sent for an idea.
pub(super) enum Answered { Old, Next(String), This }

pub(super) fn send_text(id: String, text: String, cx: &mut App) {
    let turn = with(cx, |s| s.sent.get(&id).copied().unwrap_or(0));
    ask(json!({ "action": "updateNode", "id": id, "text": text }), cx, move |r, window, cx| {
        let what = with(cx, |s| match s.text_busy.get_mut(&id) {
            // The sign-in it was sent with has ended (the words are held).
            None => Answered::Old,
            Some(w) => match w.take() { Some(next) => Answered::Next(next), None => { s.text_busy.remove(&id); Answered::This } },
        });
        match what {
            Answered::Old => {
                if r.is_ok() { with(cx, |s| for h in s.held.values_mut() { if h.kept.get(&id).is_some_and(|k| k.text == text) { h.kept.remove(&id); } }); }
                return;
            }
            // Newer words waited: they go now (this answer is about older ones).
            Answered::Next(next) => { send_text(id, next, cx); return; }
            Answered::This => {}
        }
        if with(cx, |s| s.sent.get(&id) != Some(&turn)) { return; }
        match r {
            Ok(_) => { with(cx, |s| s.kept.remove(&id)); }
            Err(why) => {
                with(cx, |s| if let Some(n) = s.nodes.iter_mut().find(|n| n.id == id) {
                    n.text = text.clone();
                    n.unsaved = why.clone();
                    s.kept.insert(id.clone(), Kept { text, why: why.clone() });
                });
                render(window, cx);
                not_saved(&why, window, cx);
            }
        }
        load(cx);
    });
}
