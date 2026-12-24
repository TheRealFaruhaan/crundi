//! Factories (4.7): the factory editor (tools/factory-flow/src/Editor.jsx,
//! Palette, Inspector, Roster, CrTemplate). The factory stays the source of
//! truth: every change edits its JSON (undo and redo keep copies, typing
//! in one field coalesces), the canvas is drawn from it, and it is saved
//! 1.2 s after the last change (Ctrl+S at once; Saved / Unsaved / Saving… /
//! Changed elsewhere with Reload / Not saved with Retry).
//!
//! As the web, the factory is checked here as it changes (valid.rs, the
//! server's validateFactory), so its issues show at once; the Dry run walks
//! the flow with the server's engine (engine.rs) without Claude; typing "/"
//! in a question, a prompt, the description or a persona offers the skills.
//! What is drawn (factories/store.rs): `EditView` places the bar, the palette, the
//! canvas and the pane, each a view of its own: moving the canvas or a step
//! draws the canvas, a name typed draws the pane, the bar and that step.
//!
//! Narrow (the web's phone): no palette; Add, Edit, Team, Issues and Dry run
//! are a bar at the bottom, each opening its pane as a sheet over the canvas.
//!
//! | module | what |
//! |---|---|
//! | store | the factory open, its changes, undo and redo, what the views show |
//! | save | saving, leaving, a sign-in that ends |
//! | bar, left | the bar on top; the people and the steps to add |
//! | side_factory, side_person, side_node, side_edge | what the side edits |
//! | issues, dry | the issues; the Dry run |
//! | data | the persona templates and the change request form of a new factory |

mod bar;
mod data;
mod dry;
mod issues;
mod left;
mod save;
#[cfg(test)]
pub(super) mod save_tests;
mod side_edge;
mod side_factory;
mod side_node;
mod side_person;
mod store;
#[cfg(test)]
mod typing_tests;

use super::model::{self, arr, b, n, s, Rect};
use super::parts::{self, btn, field, note, sub, Check, CrSec, Edge, Issue, Node, Opt, Out, Person};
use super::store::{self as area, Leaf, Part, Shared};
use super::{act as fact, edit_field};
use crundi_core::{api::{Api, ApiError}, flow::{edit::{self as rules, Edit, Pick}, live}};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{collections::{HashMap, HashSet}, rc::Rc};
use {bar::*, dry::*, issues::*, left::*, save::*, side_edge::*, side_factory::*, side_node::*, side_person::*, store::*};

pub use save::Unsaved;
pub(super) use save::{leave, left_words, on_signed_in, on_signed_out, save, unsaved, unsaved_all};
pub(super) use store::{blank, open, publish, reset_quiet, EditStore};

pub(super) fn on_act(a: &str, x: &str, y: &str, cx: &mut App) -> bool {
    match a {
        "cv-zoom-in" | "cv-zoom-out" | "cv-fit" if x != "v" => control(cx, a.trim_start_matches("cv-")),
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
        "node-click" if a(0) != "v" => { node_down(cx, &a(1)); node_up(&a(1), false, cx); true }
        "node-move" => { node_down(cx, &a(0)); let z = zoom(cx); node_drag(cx, &a(0), a(1).parse::<f32>().unwrap_or(0.0) * z, a(2).parse::<f32>().unwrap_or(0.0) * z); node_up(&a(0), true, cx); true }
        "connect" => connect_ids(&a(0), &a(1), &a(2), cx),
        "edge-click" => { edge_click(cx, &a(0)); true }
        "key" => { key(&a(0), cx); true }
        "pane" if a(0) != "v" => { pane_click(cx); true }
        // The '/' skills menu: type into a skill field (question, prompt,
        // description, persona), then pick one of what it offers (by name, or the one the keys are on).
        "slash" => parts::slash_type(&format!("ed|{}", a(0)), &a(1), window, cx),
        "slash-pick" => { let k = parts::pwith(cx, |p| p.slash.as_ref().map(|m| m.key.clone())).unwrap_or_default(); let nm = a(0); parts::slash_pick(&k, (!nm.is_empty()).then_some(nm.as_str()), window, cx) }
        _ => return None,
    };
    Some(json!({ "ok": ok }))
}

/// The editor's part of the area's state.
pub(super) fn state(out: &mut Value, cx: &mut App) { out["editor"] = props(cx); }

pub fn zoom(cx: &mut App) -> f32 { with(cx, |e| e.z) }

pub fn size(cx: &mut App, w: f32, h: f32) {
    let first = with(cx, |e| { let f = !e.fitted; e.cw = w; e.ch = h; f && e.state == "ok" });
    if first { render_model(cx); }
}

pub fn pan(cx: &mut App, dx: f32, dy: f32) { with(cx, |e| { e.px += dx; e.py += dy; }); push_ed(cx); }

pub fn zoom_at(cx: &mut App, d: f32, mx: f32, my: f32) {
    with(cx, |e| { let z2 = (e.z * (d * 0.0025).exp()).clamp(0.15, 2.0); e.px = mx - (mx - e.px) * z2 / e.z; e.py = my - (my - e.py) * z2 / e.z; e.z = z2; });
    push_ed(cx);
}

pub fn control(cx: &mut App, k: &str) {
    with(cx, |e| {
        let (cx, cy) = (e.cw / 2.0, e.ch / 2.0);
        if k == "fit" {
            if let Some(bx) = model::union(&e.rects.values().copied().collect::<Vec<_>>()) { let (z, px, py) = model::fit(bx, e.cw, e.ch, 0.15, 0.15, 1.0); e.z = z; e.px = px; e.py = py; }
        } else {
            let z2 = if k == "zoom-in" { (e.z * 1.2).min(2.0) } else { (e.z / 1.2).max(0.15) };
            e.px = cx - (cx - e.px) * z2 / e.z; e.py = cy - (cy - e.py) * z2 / e.z; e.z = z2;
        }
    });
    push_ed(cx);
}

pub fn mini(cx: &mut App, fx: f32, fy: f32) { with(cx, |e| { e.px = e.cw / 2.0 - fx * e.z; e.py = e.ch / 2.0 - fy * e.z; }); push_ed(cx); }

pub(super) fn select(cx: &mut App, kind: &str, id: &str) {
    with(cx, |e| { e.sel = Some((kind.to_string(), id.to_string())); e.tab = "edit".into(); });
    render_model(cx);
}

pub fn node_down(cx: &mut App, id: &str) {
    let pos = with(cx, |e| arr(&e.f, "nodes").iter().find(|x| s(x, "id") == id).map(|x| (n(&x["position"], "x"), n(&x["position"], "y"))));
    let Some((x, y)) = pos else { return };
    with(cx, |e| { e.drag = Some((id.to_string(), x, y, e.f.clone(), false)); });
    select(cx, "node", id);
}

pub fn node_drag(cx: &mut App, id: &str, dx: f32, dy: f32) {
    let ok = with(cx, |e| {
        let z = e.z as f64;
        let Some((did, x0, y0, _, _)) = e.drag.clone() else { return false };
        if did != id { return false; }
        let (nx, ny) = (((x0 + dx as f64 / z) / 16.0).round() * 16.0, ((y0 + dy as f64 / z) / 16.0).round() * 16.0);
        if let Some(nodes) = e.f["nodes"].as_array_mut() { if let Some(nd) = nodes.iter_mut().find(|x| s(x, "id") == id) { rules::put_at(nd, nx, ny); } }
        if let Some(d) = e.drag.as_mut() { d.4 = true; }
        true
    });
    if ok { render_model(cx); }
}

pub fn node_up(_id: &str, moved: bool, cx: &mut App) {
    let changed = with(cx, |e| {
        let Some((_, _, _, snap, did)) = e.drag.take() else { return false };
        if !(moved && did) || snap == e.f { return false; }
        e.past.push(snap); if e.past.len() > 100 { e.past.remove(0); } e.future.clear(); e.touched(); e.last_key.clear();
        true
    });
    if changed { schedule_save(cx); render_model(cx); }
}

pub(super) fn flow_of(cx: &mut App, x: f32, y: f32) -> (f32, f32) { with(cx, |e| ((x - e.px) / e.z, (y - e.py) / e.z)) }

pub fn handle_drag(cx: &mut App, node: &str, h: &str, x: f32, y: f32) {
    let (tx, ty) = flow_of(cx, x, y);
    let path = with(cx, |e| {
        let r = e.rects.get(node)?;
        let (sx, sy) = model::out_point(r, e.outs.get(node).map(|v| v.as_slice()).unwrap_or(&[]), h);
        Some(model::bezier(sx, sy, tx, ty, h == "note").0)
    });
    if let Some(p) = path { with(cx, |e| e.conn = Some(p)); push_ed(cx); }
}

pub fn handle_up(node: &str, h: &str, x: f32, y: f32, cx: &mut App) {
    let (fx, fy) = flow_of(cx, x, y);
    let target = with(cx, |e| {
        e.conn = None;
        let pad = 30.0 / e.z;
        e.rects.iter().filter(|(id, _)| id.as_str() != node).find(|(_, r)| fx >= r.x - pad && fx <= r.x + r.w + pad && fy >= r.y - pad && fy <= r.y + r.h + pad).map(|(id, _)| id.clone())
    });
    push_ed(cx);
    if let Some(t) = target { connect_ids(node, h, &t, cx); }
}

/// onConnect(): a valid connection is added; one that closes a loop gets a limit.
pub fn connect_ids(src: &str, h: &str, tgt: &str, cx: &mut App) -> bool {
    change(Edit::Connect { source: src.into(), handle: h.into(), target: tgt.into() }, cx).is_some()
}

/// A change by the canvas's rules (core's `flow::edit`): one step to undo, and its words. None: it was not done (and
/// said why); else what it made.
pub(super) fn change(what: Edit, cx: &mut App) -> Option<Option<Pick>> {
    // (Whether this server runs a Finish on into its parent's branch is not known here: as one that does not.)
    match with(cx, |e| (e.open && e.state == "ok" && e.run.is_none()).then(|| rules::apply(&e.f, &what, false)))? {
        Err(why) => { if !why.is_empty() { flash(&why, cx); } None }
        Ok(done) => {
            mutate("", cx, move |f| *f = done.factory);
            if let Some(t) = done.say { flash(t, cx); }
            Some(done.select)
        }
    }
}

pub fn edge_click(cx: &mut App, id: &str) { select(cx, "edge", id); }

pub fn pane_click(cx: &mut App) {
    // The phone's sheet closes too.
    if with(cx, |e| { let was = e.sel.is_some() || (e.phone && !e.tab.is_empty()); e.sel = None; if e.phone { e.tab.clear(); } was }) { render_model(cx); }
}

pub fn key(k: &str, cx: &mut App) {
    if k != "delete" || with(cx, |e| e.run.is_some()) { return; }
    let sel = with(cx, |e| e.sel.clone());
    let Some((kind, id)) = sel else { return };
    if change(if kind == "node" { Edit::DeleteNode(id) } else { Edit::DeleteEdge(id) }, cx).is_some() { with(cx, |e| e.sel = None); render_model(cx); }
}

/// addAt(): a new step at a point of the canvas (the middle of the view when none).
pub(super) fn add_at(kind: &str, at: Option<(f32, f32)>, cx: &mut App) {
    let (fx, fy) = match at { Some((x, y)) => flow_of(cx, x, y), None => { let (cw, ch) = with(cx, |e| (e.cw, e.ch)); flow_of(cx, cw / 2.0, ch / 2.0) } };
    let Some(Some(Pick::Node(id))) = change(Edit::Add { kind: kind.into(), x: fx.into(), y: fy.into() }, cx) else { return };
    with(cx, |e| {
        e.sel = Some(("node".into(), id.clone()));
        if kind == "employee:" { e.roster_add_to = Some(id.clone()); e.roster_sel = None; e.tab = "team".into(); } else { e.tab = if e.phone { String::new() } else { "edit".into() }; }
    });
    render_model(cx);
}

pub(super) fn tidy(cx: &mut App) {
    change(Edit::Tidy, cx);
    control(cx, "fit");
}

pub fn e_act(a: &str, x: &str, y: &str, cx: &mut App) {
    match a {
        "e-back" => leave(cx, crate::factories::close_sub),
        // Retry sends it whatever changed; Ctrl+S ("key") only what did.
        "e-save" => { if x != "key" { with(cx, |e| if e.state == "ok" { e.dirty = true; }); } save_now(cx, |_, _| {}); }
        "e-reload" => reload(cx),
        "e-undo" => undo(cx),
        "e-redo" => redo(cx),
        "e-tidy" => if with(cx, |e| e.run.is_none()) { tidy(cx) },
        "e-dry-start" => dry_start(cx),
        "e-dry-end" => { with(cx, |e| { e.run = None; e.dry_log.clear(); e.dry_err.clear(); e.dry_answers.clear(); e.dry_notes.clear(); }); render_model(cx); }
        "e-dry-handoff" => dry_send(x, y, cx),
        "e-dry-answer" => dry_answer(x, y, cx),
        "e-dry-reply" => dry_reply(x, y, cx),
        "e-dry-wait" => dry_wait(x, y, cx),
        "e-dry-same" => { with(cx, |e| e.dry_same = !e.dry_same); render_model(cx); }
        "e-settings" => { with(cx, |e| { e.sel = None; e.tab = "edit".into(); }); render_model(cx); }
        "e-tab" => { with(cx, |e| e.tab = x.to_string()); render_model(cx); }
        "e-add" => add_at(x, None, cx),
        "e-add-at" => {
            let p: Vec<f32> = y.split(',').map(|v| v.trim().parse::<f32>().unwrap_or(-1.0)).collect();
            let (px, py) = (p.first().copied().unwrap_or(-1.0), p.get(1).copied().unwrap_or(-1.0));
            let (cw, ch) = with(cx, |e| (e.cw, e.ch));
            if px >= 0.0 && py >= 0.0 && px <= cw && py <= ch { add_at(x, Some((px, py)), cx); }
        }
        "e-delete" => key("delete", cx),
        "e-person" => {
            let id = if x.is_empty() { with(cx, |e| e.sel.clone().and_then(|(k, id)| if k == "node" { arr(&e.f, "nodes").iter().find(|n2| s(n2, "id") == id).map(|n2| s(n2, "employeeId")) } else { None })).unwrap_or_default() } else { x.to_string() };
            with(cx, |e| { e.roster_sel = Some(id); e.tab = "team".into(); });
            render_model(cx);
        }
        "e-team" => { with(cx, |e| { e.roster_sel = None; e.roster_add_to = None; }); render_model(cx); }
        "e-add-person" => add_person(x, cx),
        "e-remove-person" => remove_person(cx),
        "e-issue" => pick_issue(cx, x),
        "e-cr-open" => with(cx, |e| e.cr_open = !e.cr_open),
        "e-more" => with(cx, |e| e.more_open = !e.more_open),
        _ => {}
    }
}

/// The number typed, whole ("7.5": 8, "80%": 80); None: empty, or no number.
pub(in crate::factories) fn typed(v: &str) -> Option<i64> { v.trim().trim_end_matches('%').trim_end().parse::<f64>().ok().filter(|x| x.is_finite()).map(|x| x.round() as i64) }

/// A number box's value: with no number in it, what it is without one; else inside its range.
pub(super) fn number(k: &str, v: &str) -> Option<i64> {
    let (lo, hi, none) = match k {
        "minutes" => (1, 10080, 1), "every" => (15, 3600, 60), "timeout" => (1, 10080, 60), "rounds" => (0, 100, 0),
        "max-handoffs" => (1, 10000, 1), "max-minutes" => (1, 10080, 1), "l5h" | "lweek" => (50, 100, 100), "lpar" => (0, 20, 0), "lone" => (0, 100, 0),
        "tick" => (0, 1440, 0),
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

/// A field of the pane changed (Inspector.jsx's set()).
pub fn e_edit(k: &str, v: &str, cx: &mut App) {
    // The Dry run's notes (not the factory).
    if let Some(nk) = k.strip_prefix("dry-note:") { with(cx, |e| { e.dry_notes.insert(nk.to_string(), json!(v)); }); return; }
    let (sel, roster_sel, tab) = with(cx, |e| (e.sel.clone(), e.roster_sel.clone(), e.tab.clone()));
    let v2 = v.to_string();
    if tab == "team" {
        let Some(pid) = roster_sel else { return };
        let key = format!("{k}:{pid}");
        let pid2 = pid.clone();
        let k2 = k.to_string();
        mutate(if ["p-name", "persona", "pinned", "allow", "deny"].contains(&k) { key.as_str() } else { "" }, cx, move |f| {
            set_person(f, &pid2, &k2, &v2);
        });
        return;
    }
    match sel {
        Some((kind, id)) if kind == "node" => {
            let id2 = id.clone();
            if k == "who" {
                let i: usize = v.parse().unwrap_or(0);
                let emps: Vec<String> = with(cx, |e| arr(&e.f, "roster").iter().filter(|r| s(r, "id") != "manager").map(|r| s(r, "id")).collect());
                if i == emps.len() + 1 { with(cx, |e| { e.roster_add_to = Some(id.clone()); e.roster_sel = None; e.tab = "team".into(); }); render_model(cx); return; }
                let eid = if i == 0 { String::new() } else { emps.get(i - 1).cloned().unwrap_or_default() };
                mutate("", cx, move |f| { if let Some(nd) = node_mut(f, &id2) { nd["employeeId"] = json!(eid); } });
                return;
            }
            let text = ["label", "question", "prompt", "minutes", "wat", "command", "every", "what", "timeout"].contains(&k) || k.ends_with("-label") || k.contains("-label:");
            let key = format!("{k}:{id}");
            let k2 = k.to_string();
            mutate(if text { key.as_str() } else { "" }, cx, move |f| {
                set_node(f, &id2, &k2, &v2);
            });
        }
        Some((_, id)) => {
            let id2 = id.clone();
            let key = format!("{k}:{id}");
            let k2 = k.to_string();
            mutate(if k == "require-note" { "" } else { key.as_str() }, cx, move |f| {
                set_edge(f, &id2, &k2, &v2);
            });
        }
        None => edit_settings(k, v, cx),
    }
}

pub(super) fn node_mut<'a>(f: &'a mut Value, id: &str) -> Option<&'a mut Value> { f["nodes"].as_array_mut().and_then(|a| a.iter_mut().find(|x| s(x, "id") == id)) }

pub fn props(cx: &mut App) -> Value {
    let fx_slash = parts::pwith(cx, |p| p.slash.as_ref().map(|m| json!({ "field": m.key.trim_start_matches("ed|"), "items": m.items.iter().map(|x| x.0.clone()).collect::<Vec<_>>(), "at": m.at })).unwrap_or(Value::Null));
    let toast = w::toast_text(cx).to_string();
    let mut out = with(cx, |e| {
        let ed = &e.ed;
        json!({
            "state": ed.state, "error": ed.error, "name": ed.name, "save": ed.save, "saveLabel": ed.save_label, "draft": ed.draft,
            "canUndo": ed.can_undo, "canRedo": ed.can_redo, "tab": ed.tab, "issuesLabel": ed.issues_label, "zoom": e.z, "conn": ed.conn,
            "slash": fx_slash.clone(),
            "id": e.id, "sel": e.sel.clone().map(|x| format!("{}:{}", x.0, x.1)).unwrap_or_default(),
            "nodes": e.nodes.iter().map(|n2| json!({ "id": n2.id, "kind": n2.kind, "title": n2.title, "body": n2.body, "x": n2.x, "y": n2.y, "sel": n2.sel, "badge": n2.badge, "outs": n2.outs.iter().map(|o| json!({ "id": o.id, "label": o.label })).collect::<Vec<_>>() })).collect::<Vec<_>>(),
            "edges": e.edges.iter().map(|x| json!({ "id": x.id, "tone": x.tone, "label": x.label, "sel": x.sel })).collect::<Vec<_>>(),
            "people": e.people.iter().map(|p| p.label.clone()).collect::<Vec<_>>(),
            "pane": e.insp.as_ref().map(|d| json!({ "mode": d.mode, "kindLabel": d.kind_label, "label": d.label, "name": d.name, "issues": d.issues.iter().map(|i| i.message.clone()).collect::<Vec<_>>(),
                "people": d.people.iter().map(|p| p.name.clone()).collect::<Vec<_>>(), "dkind": d.dkind_i, "options": d.options.iter().map(|o| o.label.clone()).collect::<Vec<_>>(), "rounds": d.rounds,
                "issuesTitle": d.issues_title, "persona": d.persona, "edgeDesc": d.edge_desc })).unwrap_or(Value::Null),
        })
    });
    // The editor's word (a loop's limit): the shared toast's, while it shows.
    out["toast"] = json!(toast);
    out["dry"] = dry_props(cx);
    out
}

pub(super) fn calls() -> Rc<parts::CanvasCalls> {
    Rc::new(parts::CanvasCalls {
        size: Box::new(|w, h, cx| size(cx, w, h)),
        pan: Box::new(|dx, dy, cx| pan(cx, dx, dy)),
        zoom: Box::new(|d, x, y, cx| zoom_at(cx, d, x, y)),
        control: Box::new(|k, cx| control(cx, k)),
        mini: Box::new(|x, y, cx| mini(cx, x, y)),
        pane: Box::new(|cx| pane_click(cx)),
        node_down: Box::new(|id, cx| node_down(cx, id)),
        node_drag: Box::new(|id, dx, dy, cx| node_drag(cx, id, dx, dy)),
        node_up: Box::new(|id, moved, cx| node_up(id, moved, cx)),
        handle_drag: Box::new(|nd, h, x, y, cx| handle_drag(cx, nd, h, x, y)),
        handle_up: Box::new(|nd, h, x, y, cx| handle_up(nd, h, x, y, cx)),
        edge: Box::new(|id, cx| edge_click(cx, id)),
        key: Box::new(|k, cx| key(k, cx)),
    })
}

pub(super) fn a(what: &'static str, x: String) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static { move |_, _, cx| fact(what, &x, "", cx) }

pub(super) fn a0(what: &'static str) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static { a(what, String::new()) }

/// An edit of the pane: the field's key and value.
pub(super) fn set(k: &str, v: &str, cx: &mut App) { edit_field("ed", k, v, cx); }

pub(super) fn tick(id: impl Into<ElementId>, label: &str, on: bool, enabled: bool, k: String) -> impl IntoElement {
    let c = w::check(id, label.to_string(), on, move |v, _, cx| set(&k, if *v { "1" } else { "0" }, cx));
    gpui_component::Disableable::disabled(c, !enabled)
}

pub(super) fn pick(id: impl Into<ElementId>, items: Vec<String>, on: usize, k: &'static str) -> impl IntoElement {
    w::dropdown_of(id, items.into_iter().map(SharedString::from).collect(), on, false, true, move |i, _, cx| set(k, &i.to_string(), cx))
}

/// A choice by its text, not its place: (value, label), the one on show.
pub(super) fn pick_text(id: impl Into<ElementId>, items: Vec<(String, String)>, on: &str, k: &'static str) -> impl IntoElement {
    let i = items.iter().position(|x| x.0 == on).unwrap_or(0);
    let (values, labels): (Vec<String>, Vec<SharedString>) = items.into_iter().map(|(v, l)| (v, SharedString::from(l))).unzip();
    w::dropdown_of(id, labels, i, false, true, move |i, _, cx| if let Some(v) = values.get(i) { set(k, v, cx) })
}

/// What a pane is drawn with: the fields, and what the pane shows.
pub(super) struct Draw<'a> { p: &'a mut parts::P, s: &'a Side }

impl Draw<'_> {
    /// A note typed in the Dry run.
    fn dry_note(&self, k: &str) -> String { self.s.dry.as_ref().and_then(|d| d.notes.get(k)).and_then(|v| v.as_str()).unwrap_or("").to_string() }
}

pub(super) fn line(k: &str, v: &str, ph: &str, mono: bool, fx: &mut Draw, window: &mut Window, cx: &mut Context<parts::P>) -> AnyElement {
    let k2 = k.to_string();
    if let Some(f) = tidied(k) { parts::tidy(fx.p, &format!("ed|{k}"), f); }
    parts::line(fx.p, &format!("ed|{k}"), v, ph, mono, false, parts::Commit::Change, window, cx, move |t, cx| set(&k2, &t, cx))
}

pub(super) fn area(k: &str, v: &str, ph: &str, rows: usize, mono: bool, fx: &mut Draw, window: &mut Window, cx: &mut Context<parts::P>) -> AnyElement {
    let k2 = k.to_string();
    if let Some(f) = tidied(k) { parts::tidy(fx.p, &format!("ed|{k}"), f); }
    parts::area(fx.p, &format!("ed|{k}"), v, ph, rows, mono, window, cx, move |t, cx| set(&k2, &t, cx))
}

/// A SkillText: "/" offers the machine's skills; the skills it names under it.
pub(super) fn skill_text(k: &str, v: &str, ph: &str, rows: usize, mentions: &[Check], fx: &mut Draw, window: &mut Window, cx: &mut Context<parts::P>) -> Div {
    let k2 = k.to_string();
    let skills: Vec<(String, String)> = fx.s.known.to_vec();
    div().flex().flex_col().gap(T::SP_4)
        .child(parts::skill_area(fx.p, &format!("ed|{k}"), v, ph, rows, skills, window, cx, move |t, cx| set(&k2, &t, cx)))
        .child(parts::mentions(mentions))
}

/// The pane's title row (.ff-pane-title): back, the words, delete.
pub(super) fn pane_title(text: &str, back: bool, del: bool, del_tip: &'static str, on_del: &'static str) -> Div {
    div().flex().items_center().gap(T::SP_8)
        .when(back, |d| d.child(w::icon_button("e-team-back", IconName::ArrowLeft, "Back to the team").on_click(a0("e-team"))))
        .child(div().flex_1().min_w_0().truncate().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).child(text.to_string()))
        .when(del, |d| d.child(w::icon_button("e-del", IconName::Trash, del_tip).on_click(a0(on_del))))
}

pub(super) fn checks(key: &'static str, items: &[Check]) -> Div {
    let mut d = div().flex().flex_col().gap(T::SP_6);
    for (i, c) in items.iter().enumerate() {
        d = d.child(tick((key, i), &format!("{}{}", c.label, if c.sub.is_empty() { String::new() } else { format!(" · {}", c.sub) }), c.on, c.enabled, format!("{key}:{}", c.id)));
    }
    d
}

/// The editor: layout, placing its parts' views. One for each factory opened.
pub struct EditView {
    pub store: Entity<EditStore>,
    frame: Entity<Part<Frame>>,
    fields: Entity<parts::P>,
    top: Entity<Leaf<Top>>,
    palette: Entity<Leaf<Shared<Vec<Opt>>>>,
    doc: Entity<Leaf<parts::Canvas>>,
    sel: Entity<Leaf<Side>>,
    foot: Entity<Leaf<Foot>>,
    _sub: Subscription,
}

impl EditView {
    pub fn new(store: &Entity<EditStore>, cx: &mut App) -> Entity<EditView> {
        let (p, f) = (store.read(cx).parts.clone(), area::handles(cx).fields);
        let store = store.clone();
        let (top, palette, doc) = (Leaf::new("factory-ed-bar", &p.top, &f, top_view, cx), Leaf::new("factory-ed-palette", &p.palette, &f, palette_view, cx), Leaf::new("factory-ed-canvas", &p.doc, &f, doc_view, cx));
        let (sel, foot) = (Leaf::new("factory-ed-pane", &p.sel, &f, side_view, cx), Leaf::new("factory-ed-foot", &p.foot, &f, foot_view, cx));
        cx.new(|cx| EditView { store, _sub: cx.observe(&p.frame, |_, _, cx| cx.notify()), frame: p.frame, fields: f, top, palette, doc, sel, foot })
    }
}

impl Render for EditView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let f = self.frame.read(cx).get();
        if f.state == "loading" || f.state.is_empty() { return div().p(T::SP_24).child(note("note", "Loading…")).into_any_element(); }
        if f.state == "error" {
            return div().flex().flex_col().p(T::SP_24).gap(T::SP_10).child(note("note", f.error.clone()))
                .child(div().child(btn("e-back-err", "Back", None, "", true, false).on_click(a0("e-back")))).into_any_element();
        }
        let canvas_box = div().relative().flex().flex_1().min_w_0()
            .on_drop(|d: &PalDrag, window, cx| {
                let (x, y) = { let o = parts::bounds_in(cx, "cv-e").map(|b| b.origin).unwrap_or_default(); let m = window.mouse_position(); (f32::from(m.x - o.x), f32::from(m.y - o.y)) };
                fact("e-add-at", &d.kind, &format!("{x},{y}"), cx);
            })
            .child(Leaf::full(&self.doc));
        let row = div().flex().flex_1().min_h_0();
        let row = if f.phone {
            // The pane as a sheet over the canvas, or the bar of tabs under it.
            // (Uncached: it is as high as what it shows, up to a share of the canvas.)
            row.child(canvas_box.when(f.sheet, |d| d.child(self.sel.clone())))
        } else {
            row.child(div().flex_none().h_full().w(T::FACTORIES_LEFT).child(Leaf::full(&self.palette))).child(canvas_box)
                .child(div().flex_none().h_full().w(T::FACTORIES_RIGHT).child(Leaf::full(&self.sel)))
        };
        div().relative().flex().flex_col().size_full().min_h_0()
            .child(parts::probe(self.fields.clone(), "fx-ed", |_, _| {}))
            .on_key_down(|e, _, cx| {
                let m = e.keystroke.modifiers;
                if !(m.control || m.platform) { return; }
                match e.keystroke.key.as_str() {
                    "s" => { fact("e-save", "key", "", cx); cx.stop_propagation(); }
                    "z" => { fact(if m.shift { "e-redo" } else { "e-undo" }, "", "", cx); cx.stop_propagation(); }
                    "y" => { fact("e-redo", "", "", cx); cx.stop_propagation(); }
                    _ => {}
                }
            })
            .child(Leaf::row(&self.top, T::CONTROL + T::SP_10)).child(row)
            .when(f.phone && !f.sheet, |d| d.child(Leaf::fit(&self.foot, cx)))
            .into_any_element()
    }
}

pub(super) fn doc_view(c: &parts::Canvas, p: &mut parts::P, window: &mut Window, cx: &mut Context<parts::P>) -> AnyElement {
    let st = cx.entity();
    parts::canvas_view(p, st, c, calls(), window, cx)
}

/// .ff-tabs: (Add on a phone,) Edit, Team, Issues (Fix n), Dry run: their
/// keys, icons and words.
pub(super) fn tab_list(phone: bool, issues: &str) -> Vec<(&'static str, IconName, String)> {
    let mut ids: Vec<(&'static str, IconName, String)> = vec![];
    if phone { ids.push(("add", IconName::Plus, "Add".into())); }
    ids.push(("edit", IconName::SlidersHorizontal, "Edit".into()));
    ids.push(("team", IconName::Users, "Team".into()));
    ids.push(("issues", IconName::TriangleAlert, issues.to_string()));
    ids.push(("dry", IconName::Route, "Dry run".into()));
    ids
}

/// The tabs' strip; `on` the one picked, `words` on every one of them.
pub(super) fn tab_strip(id: &'static str, ids: &[(&'static str, IconName, String)], on: Option<usize>, words: bool, bad: bool) -> impl IntoElement {
    let segs = ids.iter().enumerate().map(|(i, t)| w::SegTab { icon: Some(t.1), label: if words || Some(i) == on { t.2.clone().into() } else { SharedString::default() }, ..Default::default() }).collect::<Vec<_>>();
    let marked: Vec<bool> = ids.iter().map(|t| t.0 == "issues" && bad).collect();
    let keys: Vec<&'static str> = ids.iter().map(|t| t.0).collect();
    w::seg_tabs_marked(id, segs, on.unwrap_or(usize::MAX), &marked, move |i: usize, _: &mut Window, cx: &mut App| fact("e-tab", keys.get(i).copied().unwrap_or("edit"), "", cx))
}

pub(super) fn side_view(u: &Side, p: &mut parts::P, window: &mut Window, cx: &mut Context<parts::P>) -> AnyElement {
    let phone = u.phone;
    let ids = tab_list(phone, &u.issues_label);
    let on = ids.iter().position(|t| t.0 == u.tab).or_else(|| ids.iter().position(|t| t.0 == "edit")).unwrap_or(0);
    let tabs = div().flex().flex_none().items_center().gap(T::SP_6).p(T::SP_6).border_b_1().border_color(T::border())
        .child(div().flex_1().min_w_0().child(tab_strip("e-tab", &ids, Some(on), !phone, u.issues_bad)))
        .when(phone, |d| d.child(w::icon_button("e-sheet-x", IconName::X, "Close").on_click(|_, _, cx| fact("e-tab", "", "", cx))));
    let pane = div().id("e-pane").flex().flex_col().flex_1().min_h_0().overflow_y_scroll().p(T::SP_12).gap(T::SP_10);
    let fx = &mut Draw { p, s: u };
    let pane = if u.tab == "add" { pane.children(palette(&u.people)) } else { match u.insp.as_deref() {
        Some(d) => match d.mode.as_str() {
            "node" => node_insp(d, pane, fx, window, cx),
            "edge" => edge_insp(d, pane, fx, window, cx),
            "team" => team_insp(d, pane),
            "person" => person_insp(d, pane, fx, window, cx),
            "issues" => issues_insp(d, pane),
            "dry" => dry_insp(d, pane, fx, window, cx),
            _ => settings_insp(d, pane, fx, window, cx),
        },
        None => pane,
    } };
    let right = div().flex().flex_col().bg(T::bg_secondary()).child(tabs).child(pane);
    if !phone { return right.size_full().border_l_1().border_color(T::border()).into_any_element(); }
    right.absolute().left_0().right_0().bottom_0().max_h(relative(T::FACTORIES_CANVAS_SHARE)).border_t_1().border_color(T::border()).rounded_t(T::R_CARD).shadow_lg()
        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation()).on_scroll(|_, _, cx| cx.stop_propagation()).into_any_element()
}

#[cfg(test)]
mod tests {
    use super::{arr, json, model, node_mut, s, save_body, set_edge, set_node, set_person, set_setting, Value};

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
            assert!(model::model_options(&m).iter().any(|x| x.0 == m) && model::effort_options(&e).iter().any(|x| x.0 == e));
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

/// A factory open with no server (redraw_tests.rs).
#[cfg(test)]
pub(crate) mod test {
    use super::{area, render_model, show_edit, with, Value, E};
    use gpui::App;
    pub fn factory(cx: &mut App) -> Value { with(cx, |e| e.f.clone()) }
    /// The skills "/" offers.
    pub fn skills(names: &[&str], cx: &mut App) { with(cx, |e| e.known.put(names.iter().map(|x| (x.to_string(), String::new())).collect())); crate::factories::publish(cx); }
    /// The names the "/" list on the pane was last told to show.
    pub fn slash(cx: &mut App) -> Vec<String> { area::handles(cx).edit.read(cx).parts.sel.read(cx).get().slash.iter().flat_map(|m| m.items.iter().map(|x| x.0.clone())).collect() }
    pub fn open(f: Value, cx: &mut App) {
        show_edit(E { open: true, id: "f1".into(), f, z: 1.0, tab: "edit".into(), save: "saved".into(), state: "ok".into(), gn: 1, ..Default::default() }, cx);
        render_model(cx);
        crate::factories::publish(cx);
    }
}
