//! The factory editor (docs/build/redesign-8-4a.md 7 and 8; the web's tools/factory-flow/src/Editor.jsx). The factory
//! stays the source of truth, as JSON: every change edits one field in it, so what this client does not know is kept.
//!
//! `EditStore` owns the factory open, its version, what the server said of it, the save and a conflict. The canvas
//! (factories/canvas) and the panels change it through one `Source`, which holds the 100 steps to undo; every change is
//! saved 1.2 s after the last one (Ctrl+S at once). What it cannot run for is the server's word at its last save.
//!
//! What is drawn: `EditView` places the bar, the left column, the canvas and the side panel, each a cached view of its
//! own part: a step moved draws the canvas alone, a name typed draws the panel, the bar, the team and that step.
//!
//! | module | what |
//! |---|---|
//! | store | the factory open, its changes, what is chosen, what the views show |
//! | save | saving, leaving, a sign-in that ends |
//! | view | where the parts are placed; the keys |
//! | bar, left | the bar on top; what can be added, and the team |
//! | side | the side panel: which one, its head, the pieces they are made of |
//! | side_factory, side_person, side_node, side_edge | what the side edits |
//! | issues, dry | the issues; the Dry run |
//! | fields | the text boxes and the "/" menu |
//! | data | the persona templates, the presets and the change request form of a new factory |

mod bar;
mod data;
mod dry;
mod fields;
mod issues;
mod left;
mod save;
#[cfg(test)]
pub(super) mod save_tests;
mod side;
mod side_edge;
mod side_factory;
mod side_node;
mod side_person;
mod sizes;
mod store;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod typing_tests;
mod view;

use super::canvas::{rendered, CanvasEvent, CanvasView, Edited, Mode, Source};
use super::store::{self as area, Part, Shared};
use super::{act as fact, edit_field};
use crate::util::{enc, s};
use crundi_core::{api::{Api, ApiError}, flow::{edit::{self as rules, Edit, Pick}, live, team, tree}};
use crundi_shell::caps;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{collections::{BTreeSet, HashSet}, rc::Rc, sync::Arc, time::Duration};
use {bar::*, dry::*, fields::*, issues::*, left::*, save::*, side::*, side_edge::*, side_factory::*, side_node::*, side_person::*, sizes as z, store::*};

pub use save::Unsaved;
pub(super) use save::{leave, left_words, on_signed_in, on_signed_out, save, unsaved, unsaved_all};
pub(super) use store::{blank, open, publish, reset_quiet, EditStore};
pub(super) use view::EditView;

// ─── Small helpers ───

pub(super) fn b(v: &Value, k: &str) -> bool { v.get(k).and_then(Value::as_bool).unwrap_or(false) }
pub(super) fn arr<'a>(v: &'a Value, k: &str) -> &'a [Value] { v.get(k).and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]) }
/// A whole number under `k`; 0 when there is none.
pub(super) fn int(v: &Value, k: &str) -> i64 { v.get(k).and_then(|x| x.as_i64().or_else(|| x.as_f64().map(|f| f as i64))).unwrap_or(0) }
pub(super) fn str_list(v: &Value) -> Vec<String> { v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default() }
/// Why an answer is a refusal.
pub(super) fn said(r: &Value, fallback: &str) -> String { let e = s(r, "error"); if e.is_empty() { fallback.into() } else { e } }
/// In a list or out of it; what else is in the list, of whatever kind, stays where it is.
pub(super) fn toggle(l: &mut Value, x: &str, on: bool) {
    if !l.is_array() { *l = json!([]); }
    let Some(l) = l.as_array_mut() else { return };
    let has = l.iter().any(|y| y.as_str() == Some(x));
    if on && !has { l.push(json!(x)); } else if !on { l.retain(|y| y.as_str() != Some(x)); }
}

/// A GET; `done` gets the answer, or { ok: false, error } when it failed, and what it changed is shown after.
pub(super) fn get(cx: &mut App, path: String, done: impl FnOnce(Value, &mut App) + 'static) {
    crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| { done(r.unwrap_or_else(|e| json!({ "ok": false, "error": e })), cx); crate::factories::publish(cx); });
}
/// A POST; the same.
pub(super) fn post(cx: &mut App, path: &'static str, body: Value, done: impl FnOnce(Value, &mut App) + 'static) {
    crundi_shell::call(cx, move |api| api.post(path, &body), move |r, cx| { done(r.unwrap_or_else(|e| json!({ "ok": false, "error": e })), cx); crate::factories::publish(cx); });
}
/// After `ms`, on the UI thread.
pub(super) fn after(cx: &mut App, ms: u64, f: impl FnOnce(&mut App) + 'static) {
    cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(Duration::from_millis(ms)).await;
        let _ = cx.update(|cx| { f(cx); crate::factories::publish(cx); });
    }).detach();
}
/// With the window, once whoever is in its update is out of it.
pub(super) fn with_window(cx: &mut App, f: impl FnOnce(&mut Window, &mut App) + 'static) { cx.defer(move |cx| { crate::util::in_window(cx, f); crate::factories::publish(cx); }); }

/// A question; `yes` when it is answered so.
pub(super) fn confirm(title: String, message: &str, ok: &'static str, danger: bool, cx: &mut App, yes: impl FnOnce(&mut App) + 'static) {
    let a = w::Ask { title: title.into(), message: message.to_string().into(), ok: ok.into(), danger, prompt: None, placeholder: "".into() };
    let yes = std::cell::RefCell::new(Some(yes));
    with_window(cx, move |window, cx| w::ask_confirm(window, cx, a, move |ok, _, cx| { if ok && let Some(f) = yes.borrow_mut().take() { f(cx); } crate::factories::publish(cx); }));
}

/// What a press does, for a control's callback.
pub(super) fn a(what: &'static str, x: impl Into<String>) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static { let x = x.into(); move |_, _, cx| fact(what, &x, "", cx) }
/// A field's key and its value.
pub(super) fn set(k: &str, v: &str, cx: &mut App) { edit_field("ed", k, v, cx); }

/// What this server can do. None: not known, which is not "no".
#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub struct Can { pub branches: Option<bool>, pub onward: Option<bool>, pub compact: Option<bool>, pub dry: Option<bool> }
impl Can {
    pub fn now(cx: &App) -> Can { let h = |k: &str| caps::has(cx, k); Can { branches: h("factory-branches"), onward: h("factory-finish-onward"), compact: h("factory-autocompact"), dry: h("factory-dry-run") } }
    /// Managers and their branches: only a server known to be without them takes them away.
    pub fn branch(&self) -> bool { self.branches != Some(false) }
}
pub(super) const UNSUPPORTED: &str = "Not supported by this server";

// ─── The hooks ───

pub(super) fn on_act(a: &str, x: &str, y: &str, cx: &mut App) -> bool {
    match a {
        "cv-zoom-in" | "cv-zoom-out" | "cv-fit" if x != "v" => { on_canvas(cx, |c, cx| match a { "cv-zoom-in" => c.zoom_by(z::ZOOM_BY, cx), "cv-zoom-out" => c.zoom_by(1.0 / z::ZOOM_BY, cx), _ => c.fit(true, cx) }); }
        _ if a.starts_with("e-") => e_act(a, x, y, cx),
        _ => return false,
    }
    true
}

pub(super) fn on_edit(form: &str, k: &str, v: &str, cx: &mut App) -> bool {
    if form != "ed" { return false; }
    e_edit(k, v, cx);
    true
}

/// The driver's "factories-<name>" actions of the editor.
pub(super) fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let ok = match name {
        "node-click" if a(0) != "v" => { select(Some(Sel::Node(a(1))), cx); true }
        "node-move" => {
            let at = with(cx, |e| tree::node(&e.f, &a(0)).map(tree::position));
            let by = |i: usize| a(i).parse::<f64>().unwrap_or(0.0);
            at.is_some_and(|(x, y)| edit(Edit::Move { id: a(0), x: rules::snap(x + by(1)), y: rules::snap(y + by(2)) }, cx))
        }
        "connect" => connect_ids(&a(0), &a(1), &a(2), cx),
        "edge-click" => { select(Some(Sel::Edge(a(0))), cx); true }
        "key" => { key(&a(0), cx); true }
        "pane" if a(0) != "v" => { select(None, cx); true }
        // The "/" menu: type into a box that has it (question, prompt, description, persona), then pick one of what it
        // offers (by name, or the one the keys are on).
        "slash" => slash_type(&a(0), &a(1), window, cx),
        "slash-pick" => { let k = of(cx, |p| p.slash.as_ref().map(|m| m.key.clone())).unwrap_or_default(); let nm = a(0); slash_pick(&k, (!nm.is_empty()).then_some(nm.as_str()), window, cx) }
        // Where a step or its port is in the window, for the pointer.
        "node-at" => { let p = flow_view(cx).and_then(|c| c.read(cx).place_of(&a(0), &a(1), cx)); return Some(json!({ "ok": p.is_some(), "x": p.map(|p| f32::from(p.x)), "y": p.map(|p| f32::from(p.y)) })); }
        _ => return None,
    };
    Some(json!({ "ok": ok }))
}

/// The editor's part of the area's state.
pub(super) fn state(out: &mut Value, cx: &mut App) { out["editor"] = props(cx); }

// ─── What the canvas does for the bar, the left column and the keys ───

/// A change by the canvas's rules, with its words and its choice. False: it was not done (and said why).
pub(super) fn edit(what: Edit, cx: &mut App) -> bool { let ok = on_canvas(cx, |c, cx| c.edit(what, cx)).unwrap_or(false); changed(cx); ok }

/// A valid connection is added; one that closes a loop gets a limit.
pub fn connect_ids(src: &str, h: &str, tgt: &str, cx: &mut App) -> bool { edit(Edit::Connect { source: src.into(), handle: h.into(), target: tgt.into() }, cx) }

/// A step of a kind at a place of the window (dropped there), or in the middle of the view.
pub(super) fn add(kind: &str, at: Option<Point<Pixels>>, cx: &mut App) {
    if !on_canvas(cx, |c, cx| c.add(kind, at, cx)).unwrap_or(false) { return; }
    changed(cx);
    added(kind, cx);
}

pub fn key(k: &str, cx: &mut App) {
    match k {
        "delete" if with(cx, |e| e.dry.is_some()) => flash(HELD, cx),
        "delete" => if let Some(p) = flow_view(cx).and_then(|c| c.read(cx).selected(cx)) { on_canvas(cx, |c, cx| c.delete(p, cx)); changed(cx); },
        "escape" => { esc(cx); }
        _ => {}
    }
}

/// Esc closes one thing: what stands in the side, then the choice. False: neither was there.
pub(super) fn esc(cx: &mut App) -> bool {
    let (side, sel) = with(cx, |e| (e.side, e.sel.is_some()));
    if side != InSide::None { with(cx, |e| { e.side = InSide::None; e.add_to = None; }); } else if sel { select(None, cx); } else { return false; }
    true
}

/// What changes the factory: refused while a dry run is on (whatever asks: a button, a key, the driver).
const CHANGES: [&str; 17] = ["e-undo", "e-redo", "e-tidy", "e-add", "e-add-at", "e-delete", "e-add-person", "e-seat", "e-remove-person", "e-role", "e-make-manager",
    "e-reports", "e-branch-add", "e-branch-remove", "e-branch-rename", "e-finish-to", "e-note"];

fn e_act(a: &str, x: &str, y: &str, cx: &mut App) {
    // (A seat picked from the Team without a step opens that person: not a change.)
    let seats = a != "e-seat" || with(cx, |e| e.side == InSide::Team && e.add_to.is_some());
    if CHANGES.contains(&a) && seats && with(cx, |e| e.dry.is_some()) { flash(HELD, cx); return; }
    match a {
        "e-back" => leave(cx, crate::factories::close_sub),
        // Its runs are a page of the tab.
        "e-runs" => leave(cx, |cx| { crate::factories::close_sub(cx); crate::factories::list::set_view("runs", cx); }),
        // Retry sends it whatever changed; Ctrl+S ("key") only what did.
        "e-save" => { if x != "key" { with(cx, |e| if e.state == "ok" { e.dirty = true; }); } save_now(cx, |_, _| {}); }
        "e-reload" => reload(cx),
        "e-undo" => undo(cx),
        "e-redo" => redo(cx),
        "e-tidy" => { on_canvas(cx, |c, cx| c.tidy(cx)); changed(cx); }
        "e-fold-all" => { on_canvas(cx, |c, cx| c.fold_all(x == "close", cx)); }
        "e-start" => start(cx),
        "e-export" => export(cx),
        "e-copy" => duplicate(cx),
        "e-delete-factory" => delete_factory(cx),
        "e-refused-x" => with(cx, |e| e.refused.clear()),
        "e-dry-start" => dry_start(cx),
        "e-dry-end" => dry_end(cx),
        "e-dry-handoff" => dry_send(x, y, cx),
        "e-dry-answer" => dry_answer(x, y, cx),
        "e-dry-branch" => dry_branch(x, y, cx),
        "e-dry-reply" => dry_reply(x, y, cx),
        "e-dry-wait" => dry_wait(x, y, cx),
        "e-dry-same" => with(cx, |e| if let Some(d) = &mut e.dry { d.same = !d.same; }),
        "e-settings" => view(InSide::Settings, false, cx),
        "e-close" => select(None, cx),
        // "issues" and "dry" stand in for what is chosen; "edit" is that again.
        "e-tab" => match x { "team" => with(cx, |e| e.side = InSide::Team), "issues" => view(InSide::Issues, y == "toggle", cx), "dry" => view(InSide::Dry, false, cx), _ => with(cx, |e| { e.side = InSide::None; e.add_to = None; }) },
        "e-add" => add(x, None, cx),
        // At a place of the canvas, from its corner.
        "e-add-at" => {
            let mut p = y.split(',').map(|v| v.trim().parse::<f64>().unwrap_or(-1.0));
            let (px_, py_) = (p.next().unwrap_or(-1.0), p.next().unwrap_or(-1.0));
            let Some(c) = flow_view(cx).map(|c| c.read(cx).state(cx)) else { return };
            let of = |k: &str| c[k].as_f64().unwrap_or(0.0);
            if px_ >= 0.0 && py_ >= 0.0 && px_ <= of("w") && py_ <= of("h") { add(x, Some(point(px((of("left") + px_) as f32), px((of("top") + py_) as f32))), cx); }
        }
        "e-delete" => key("delete", cx),
        "e-person" => {
            let id = if x.is_empty() { with(cx, |e| e.node().and_then(|n| tree::node(&e.f, n)).map(|n| tree::roster_of_node(Some(n)))).unwrap_or_default() } else { x.to_string() };
            if with(cx, |e| tree::person(&e.f, &id).is_some()) { person_sel(&id, cx); }
        }
        "e-team" => with(cx, |e| { e.side = InSide::Team; e.add_to = None; }),
        "e-add-person" => add_person(x, cx),
        "e-seat" => seat(x, cx),
        "e-remove-person" => remove_person(x, cx),
        "e-role" => role(x == "manager", cx),
        "e-make-manager" => make_manager(x, cx),
        "e-reports" => reports(cx),
        "e-branch-add" => branch_add(cx),
        "e-branch-remove" => { let (at, id) = (with(cx, |e| e.node().map(String::from)).unwrap_or_default(), x.to_string()); mutate("", cx, move |f| team::remove_branch(f, &at, &id)); }
        "e-branch-rename" => { with(cx, |e| e.renaming = x.to_string()); of(cx, |p| p.want(&format!("branch-name:{x}"))); }
        "e-branch-pick" => if !x.is_empty() { select(Some(Sel::Edge(x.into())), cx) },
        "e-finish-to" => finish(x, cx),
        "e-note" => if let Some(n) = with(cx, |e| e.node().map(String::from)) { connect_ids(&n, "note", x, cx); },
        "e-issue" => pick_issue(cx, x),
        "e-copy-json" => copy_json(cx),
        "e-cr-open" => flip_sect("cr", cx),
        "e-more" => flip_sect("more", cx),
        "e-sect" => flip_sect(x, cx),
        "e-shut" => with(cx, |e| { let mut l = (*e.shut).clone(); if !l.remove(x) { l.insert(x.into()); } e.shut.put(l); }),
        _ => {}
    }
}

fn flip_sect(k: &str, cx: &mut App) { with(cx, |e| { let mut l = (*e.sects).clone(); if !l.remove(k) { l.insert(k.into()); } e.sects.put(l); }); }

/// The number typed, whole ("7.5": 8, "80%": 80); None: empty, or no number.
pub(in crate::factories) fn typed(v: &str) -> Option<i64> { v.trim().trim_end_matches('%').trim_end().parse::<f64>().ok().filter(|x| x.is_finite()).map(|x| x.round() as i64) }

/// A number box's value: with no number in it, what it is without one; else inside its range.
pub(super) fn number(k: &str, v: &str) -> Option<i64> {
    let (lo, hi, none) = match k {
        "minutes" => (1, 10080, 1), "every" => (15, 3600, 60), "timeout" => (1, 10080, 60), "rounds" => (0, 100, 0),
        "max-handoffs" => (1, 10000, 1), "max-minutes" => (1, 10080, 1), "l5h" | "lweek" => (50, 100, 100), "lpar" => (0, 20, 0), "lone" => (0, 100, 0),
        "tick" => (0, 1440, 0), "pc-away" => (0, 1440, 0), "pace-ceiling" => (50, 100, 100), "pace-behind" => (0, 50, 0),
        _ => return None,
    };
    let x = typed(v).map_or(none, |x| x.clamp(lo, hi));
    Some(if k == "tick" && x > 0 { x.max(5) } else { x })
}

/// A number as its box shows it (none: empty, where 0 is none).
pub(super) fn number_text(k: &str, x: i64) -> String { if x == 0 && (k == "rounds" || k == "tick") { String::new() } else { x.to_string() } }

/// A list box's items.
pub(super) fn items(k: &str, v: &str) -> Option<Vec<String>> {
    let (sep, slash) = match k { "rules" => ('\n', false), "pinned" => (',', true), "allow" | "deny" => (',', false), _ => return None };
    Some(v.split(sep).map(|x| { let x = x.trim(); if slash { x.trim_start_matches('/') } else { x }.to_string() }).filter(|x| !x.is_empty()).collect())
}

/// Whether the model keeps something else than the text of the box `k`, and what.
pub(super) fn tidied(k: &str) -> Option<impl Fn(&str) -> String + 'static> {
    if number(k, "").is_none() && items(k, "").is_none() { return None; }
    let k = k.to_string();
    Some(move |v: &str| match number(&k, v) {
        Some(x) => number_text(&k, x),
        None => items(&k, v).unwrap_or_default().join(if k == "rules" { "\n" } else { ", " }),
    })
}

pub(super) fn set_in(f: &mut Value, path: &[&str], v: Value) { let mut cur = f; for p in &path[..path.len() - 1] { if !cur[*p].is_object() { cur[*p] = json!({}); } cur = &mut cur[*p]; } cur[path[path.len() - 1]] = v; }

/// A field of the side changed.
fn e_edit(k: &str, v: &str, cx: &mut App) {
    // The Dry run's notes (not the factory).
    if let Some(nk) = k.strip_prefix("dry-note:") { with(cx, |e| if let Some(d) = &mut e.dry { d.notes.insert(nk.to_string(), v.to_string()); }); return; }
    // Nothing of the factory changes during a dry run (the boxes are read only; this is for whatever else asks).
    if with(cx, |e| e.dry.is_some()) { return; }
    let (person, node, edge) = with(cx, |e| (e.person(), e.node().map(String::from), match &e.sel { Some(Sel::Edge(i)) => Some(i.clone()), _ => None }));
    let (k2, v2) = (k.to_string(), v.to_string());
    if let Some(id) = person && person_key(k) { mutate(&if person_typed(k) { format!("{k}:{id}") } else { String::new() }, cx, move |f| set_person(f, &id, &k2, &v2)); return; }
    if let Some(id) = node {
        if k == "who" && v.parse::<usize>().ok() == Some(with(cx, |e| employees(&e.f).len()) + 1) || k == "who-id" && v == NEW { with(cx, |e| { e.add_to = Some(id); e.side = InSide::Team; }); return; }
        mutate(&if node_typed(k) { format!("{k}:{id}") } else { String::new() }, cx, move |f| set_node(f, &id, &k2, &v2));
        return;
    }
    if let Some(id) = edge { mutate(&if k == "require-note" { String::new() } else { format!("{k}:{id}") }, cx, move |f| set_edge(f, &id, &k2, &v2)); return; }
    mutate(if setting_typed(k) { k } else { "" }, cx, move |f| set_setting(f, &k2, &v2));
}

pub(super) fn node_mut<'a>(f: &'a mut Value, id: &str) -> Option<&'a mut Value> { f.get_mut("nodes").and_then(Value::as_array_mut).and_then(|a| a.iter_mut().find(|x| tree::node_id(x) == id)) }
/// Everyone but the Director.
pub(super) fn employees(f: &Value) -> Vec<&Value> { tree::roster(f).into_iter().filter(|r| tree::node_id(r) != DIRECTOR).collect() }
pub(super) const DIRECTOR: &str = "manager";

/// What the driver reads of the editor.
pub fn props(cx: &mut App) -> Value {
    let slash = of(cx, |p| p.slash.as_ref().map(|m| json!({ "field": m.key, "items": m.items.iter().map(|x| x.0.clone()).collect::<Vec<_>>(), "at": m.at }))).unwrap_or(Value::Null);
    let toast = w::toast_text(cx).to_string();
    let (top, side, cv) = { let h = area::handles(cx); let x = h.edit.read(cx); (x.parts.top.read(cx).get(), x.parts.side.read(cx).get(), x.canvas.as_ref().map(|c| c.read(cx).state(cx)).unwrap_or(Value::Null)) };
    let mut out = with(cx, |e| {
        let ring = cv["selected"].as_str().unwrap_or("").to_string();
        let says = super::canvas::scene::says(&e.f, &e.validation);
        let at = |v: &Value, id: &str| issues_of(v, |i| of_node(i, id));
        let nodes: Vec<Value> = if e.state != "ok" { vec![] } else { tree::nodes(&e.f).into_iter().map(|n| {
            let id = tree::node_id(n);
            let say = says.get(id);
            let (x, y) = tree::position(n);
            let l = at(&e.validation, id);
            let errs = l.iter().filter(|i| i.error).count();
            json!({ "id": id, "kind": tree::node_type(n), "title": say.map(|x| x.title.clone()).unwrap_or_default(), "body": say.map(|x| x.sub.clone()).unwrap_or_default(), "x": x, "y": y, "sel": ring == id, "badge": if errs > 0 { errs } else { l.len() },
                "outs": tree::outputs_of(n).iter().map(|h| json!({ "id": h, "label": tree::handle_label(n, h) })).collect::<Vec<_>>() })
        }).collect() };
        let edges: Vec<Value> = if e.state != "ok" { vec![] } else { tree::edges(&e.f).into_iter().map(|x| {
            let (note, rounds) = (tree::edge_kind(x) == "note", tree::max_rounds(x));
            json!({ "id": tree::node_id(x), "kind": tree::edge_kind(x), "source": tree::source(x), "handle": tree::source_handle(x), "target": tree::target(x), "tone": if note { "note" } else if rounds > 0 { "loop" } else { "flow" }, "label": if note { tree::note_label(x).to_string() } else if rounds > 0 { format!("max {rounds}") } else { String::new() }, "sel": ring == tree::node_id(x) })
        }).collect() };
        json!({
            "state": e.state, "error": e.error, "name": tree::label(&json!({ "label": s(&e.f, "name") })), "save": e.save, "saveLabel": top.words(), "savedAt": e.saved_at, "draft": e.draft(),
            "canUndo": top.can_undo, "canRedo": top.can_redo, "issuesLabel": if e.draft() { format!("Fix {}", top.bad) } else { "Issues".into() }, "bad": top.bad, "warn": top.warn, "runs": e.runs,
            "tab": match e.side { InSide::Issues => "issues", InSide::Dry => "dry", InSide::Team => "team", _ if matches!(e.sel, Some(Sel::Person { .. })) => "team", _ => "edit" },
            "zoom": cv["zoom"], "conn": cv["connecting"], "canvas": cv, "slash": slash, "refused": e.refused, "why": e.why,
            "id": e.id, "sel": match &e.sel { Some(Sel::Node(i)) => format!("node:{i}"), Some(Sel::Edge(i)) => format!("edge:{i}"), Some(Sel::Person { id, .. }) => format!("person:{id}"), None => String::new() },
            "nodes": nodes, "edges": edges, "people": employees(&e.f).iter().map(|p| team::name_of(Some(p))).collect::<Vec<_>>(),
            "team": team::team_groups(&e.f).iter().map(|g| json!({ "name": g.name, "people": g.people.iter().map(|p| p.name.clone()).collect::<Vec<_>>() })).collect::<Vec<_>>(),
        })
    });
    out["pane"] = side.props();
    // The editor's word (a loop's limit): the shared toast's, while it shows.
    out["toast"] = json!(toast);
    out["dry"] = dry_props(cx);
    out
}

#[cfg(test)]
mod keeps {
    use super::{arr, json, node_mut, s, save_body, set_edge, set_node, set_person, set_setting, team, Value};

    /// A factory with what this client does not know in every place it edits.
    fn newer() -> String {
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../android/app/src/test/resources/api/factory-branched.json");
        let text = std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{}: {e}", p.display())).replace("\r\n", "\n");
        let mut f = serde_json::from_str::<Value>(&text).unwrap()["factory"].take();
        f["zNew"] = json!({ "b": [1, 2.5, null], "a": "é ✓" });
        f["settings"]["aNew"] = json!(["x"]);
        f["settings"]["gatekeeper"] = json!({ "enabled": true, "model": "fable", "patience": 3 });
        f["settings"]["presets"] = json!(["git-read", "a-newer-preset", { "key": "tests", "in": "apps/web" }]);
        let r = f["roster"].as_array_mut().unwrap();
        r[0]["model"] = json!("fable");
        r[1]["model"] = json!("claude-next-7"); r[1]["effort"] = json!("ultra"); r[1]["autocompact"] = json!(200_000); r[1]["mood"] = json!({ "z": 1, "a": 2 });
        r[1]["tools"]["mcp"] = json!(["figma"]); r[1]["tools"]["deny"] = json!(["Edit", { "tool": "Bash", "when": "night" }]);
        let nodes = f["nodes"].as_array_mut().unwrap();
        nodes.push(json!({ "id": "n_new", "type": "oracle", "oracle": { "ask": "?" }, "label": "Oracle", "position": { "x": 10.5, "y": 20, "z": 3, "pinned": true } }));
        f["edges"].as_array_mut().unwrap().push(json!({ "id": "e_new", "kind": "whisper", "source": "n_new", "sourceHandle": "out", "target": "n_new", "volume": 0.25 }));
        f.to_string()
    }
    /// Open (read), change, save (the body sent): the definition's text.
    fn saved(text: &str, change: impl FnOnce(&mut Value)) -> String {
        let mut f: Value = serde_json::from_str(text).unwrap();
        change(&mut f);
        save_body("f1", f, 3)["definition"].to_string()
    }
    /// The one place that differs, before and after.
    fn swap(text: &str, a: &str, b: &str) -> String { assert_eq!(text.matches(a).count(), 1, "{a}"); text.replace(a, b) }

    #[test]
    fn a_save_changes_nothing_but_what_was_changed() {
        let t = newer();
        assert_eq!(saved(&t, |_| {}), t);
        assert_eq!(saved(&t, |f| set_setting(f, "description", "Ships it")), swap(&t, "\"description\":\"\"", "\"description\":\"Ships it\""));
        assert_eq!(saved(&t, |f| set_setting(f, "gatekeeper", "0")), swap(&t, "{\"enabled\":true,\"model\":\"fable\"", "{\"enabled\":false,\"model\":\"fable\""));
        assert_eq!(saved(&t, |f| set_setting(f, "preset:git-read", "0")), swap(&t, "[\"git-read\",\"a-newer-preset\"", "[\"a-newer-preset\""));
        assert_eq!(saved(&t, |f| set_person(f, "lead", "persona", "Leads.")), swap(&t, "Runs mobile.", "Leads."));
        assert_eq!(saved(&t, |f| set_person(f, "lead", "can-edit", "1")), swap(&t, "[\"Edit\",{\"tool\"", "[{\"tool\""));
        assert_eq!(saved(&t, |f| set_node(f, "n_new", "label", "Seer")), swap(&t, "\"label\":\"Oracle\"", "\"label\":\"Seer\""));
        assert_eq!(saved(&t, |f| set_edge(f, "e_new", "require-note", "1")), swap(&t, "\"volume\":0.25", "\"volume\":0.25,\"requireNote\":true"));
        // A step moved: its place alone, whole numbers as the web writes them.
        assert_eq!(saved(&t, |f| crundi_core::flow::edit::put_at(node_mut(f, "n_new").unwrap(), 32.0, -16.0)), swap(&t, "{\"x\":10.5,\"y\":20,\"z\":3,\"pinned\":true}", "{\"x\":32,\"y\":-16,\"z\":3,\"pinned\":true}"));
    }

    #[test]
    fn fable_and_a_model_not_known_here_are_offered_and_kept() {
        let t = newer();
        // Another field of a person on Fable, or on a newer model, leaves the model alone.
        assert_eq!(saved(&t, |f| set_person(f, "manager", "memory", "1")).matches("\"model\":\"fable\"").count(), t.matches("\"model\":\"fable\"").count());
        assert_eq!(saved(&t, |f| set_person(f, "lead", "p-name", "Lead")), swap(&t, "\"name\":\"Mobile lead\"", "\"name\":\"Lead\""));
        // Every choice of a list gives back the value it stands for; the one on show changes nothing.
        let f: Value = serde_json::from_str(&t).unwrap();
        for p in arr(&f, "roster") {
            let (id, m, e) = (s(p, "id"), s(p, "model"), s(p, "effort"));
            assert!(team::model_options(&m).iter().any(|x| x.0 == m) && team::effort_options(&e).iter().any(|x| x.0 == e));
            assert_eq!(saved(&t, |f| { set_person(f, &id, "model", &m); set_person(f, &id, "effort", &e) }), t);
        }
        assert_eq!(saved(&t, |f| set_setting(f, "gk", "fable")), t);
        assert_eq!(saved(&t, |f| set_person(f, "lead", "model", "fable")), swap(&t, "claude-next-7", "fable"));
        assert_eq!(saved(&t, |f| set_person(f, "lead", "model", "")), swap(&t, "claude-next-7", ""));
    }

    // (A figure of 16 or 17 digits moves in its last one without serde_json's
    // `float_roundtrip`, set in the workspace's Cargo.toml.)
    #[test]
    fn numbers_keep_their_text() {
        for x in ["0.1", "123.456", "10.5", "-0.25", "1797804270000", "9007199254740991", "0.3333333333333333", "1e+21", 
            // (Of 17, as the web writes them.)
            "0.32931231385160487", "1.2283650023671424", "372.24581358378384", "15257.319223611279", "0.058622805556335325", "1.1107390929491308", "153.57160020221752", "13779.507813028342", "0.010486600575400762", "1.1837265808490722", "20.997207109374017", "18813.403609994388", "0.20893463528405198", "7.0070292633715106"] {
            let t = format!("{{\"x\":{x}}}");
            let v: Value = serde_json::from_str(&t).unwrap();
            assert_eq!(v.to_string(), t);
        }
    }
}

/// A factory open with no server.
#[cfg(test)]
pub(crate) mod test {
    use super::{area, load, of, show_edit, with, Value, E};
    use gpui::App;
    use serde_json::json;
    pub fn factory(cx: &mut App) -> Value { with(cx, |e| (*e.f).clone()) }
    /// The skills "/" offers.
    pub fn skills(names: &[&str], cx: &mut App) { with(cx, |e| e.known.put(names.iter().map(|x| (x.to_string(), String::new())).collect())); crate::factories::publish(cx); }
    /// The names the "/" list was last told to show.
    pub fn slash(cx: &mut App) -> Vec<String> {
        let told = area::handles(cx).edit.read(cx).parts.side.read(cx).get();
        assert_eq!(told.slash, of(cx, |p| p.slash.clone()));
        told.slash.iter().flat_map(|m| m.items.iter().map(|x| x.0.clone())).collect()
    }
    pub fn open(f: Value, cx: &mut App) { open_checked(f, json!({ "ok": true, "errors": [], "warnings": [] }), cx); }
    pub fn open_checked(f: Value, v: Value, cx: &mut App) {
        show_edit(E { id: "f1".into(), gn: 1, ..super::store::fresh() }, cx);
        load(&json!({ "factory": f, "validation": v }), cx);
        crate::factories::publish(cx);
    }
}
