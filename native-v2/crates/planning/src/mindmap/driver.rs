//! What the test driver does on the map and reads of it.

use super::*;
use crundi_shell::Stores;
use crundi_theme::T;
use gpui::*;
use serde_json::{json, Value};

pub(super) fn row_json(r: &Row) -> Value {
    // Key by key (one json! of all of them reaches the macro's recursion limit).
    let pairs: Vec<(&str, Value)> = vec![("id", json!(r.id)), ("kind", json!(r.kind)), ("parent", json!(r.parent)), ("x", json!(r.x)), ("y", json!(r.y)), ("h", json!(r.h)),
        ("text", json!(r.text)), ("root", json!(r.root)), ("linked", json!(r.linked)), ("scoped", json!(r.scoped)), ("pending", json!(r.pending)), ("unsaved", json!(r.unsaved)),
        ("chip", json!(r.chip)), ("chipText", json!(r.chip_text)), ("todo", json!(r.todo)), ("notes", json!(r.notes)), ("kids", json!(r.kids)), ("collapsed", json!(r.collapsed)),
        ("hit", json!(r.hit)), ("dim", json!(r.dim)), ("hidden", json!(r.hidden)), ("lifted", json!(r.lifted)), ("target", json!(r.target)), ("flash", json!(r.flash))];
    Value::Object(pairs.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
}

/// The driver's "planning:<name>" actions (the Slint client's names).
pub fn test_ui(_: &Stores, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    if !name.starts_with("mindmap-") { return None; }
    ensure(window, cx);
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let id_of = |text: &str, cx: &mut App| with(cx, |s| s.nodes.iter().find(|n| n.text == text).map(|n| n.id.clone())).unwrap_or_default();
    Some(match name {
        "mindmap-act" => { act(&a(0), &a(1), window, cx); json!({ "ok": true }) }
        "mindmap-reload" => { load(cx); json!({ "ok": true }) }
        "mindmap-load-path" => { load_from(&a(0), cx); json!({ "ok": true }) }
        "mindmap-search" => { set_search(&a(0), window, cx); json!({ "ok": true }) }
        "mindmap-click" => { let id = id_of(&a(0), cx); node_click(&id, 1, window, cx); json!({ "ok": true, "id": id }) }
        "mindmap-detail" => { let id = id_of(&a(0), cx); open_detail(&id, window, cx); json!({ "ok": true, "id": id }) }
        "mindmap-select" => { let id = id_of(&a(0), cx); select(&id, true, window, cx); json!({ "ok": true, "id": id }) }
        "mindmap-canvas-press" => { canvas_press(window, cx); json!({ "ok": true }) }
        "mindmap-d-act" => { d_act(&a(0), window, cx); json!({ "ok": true }) }
        "mindmap-d-text" => { let e = with(cx, |s| s.ui.as_ref().map(|u| u.d_text.clone())); set_area(e, &a(0), window, cx); json!({ "ok": true }) }
        "mindmap-d-note" => {
            let i: usize = a(0).parse().unwrap_or(0);
            let e = with(cx, |s| { if let Some(n) = s.d_notes.get_mut(i) { *n = a(1); } s.ui.as_ref().and_then(|u| u.d_notes.get(i).cloned()) });
            set_area(e, &a(1), window, cx);
            json!({ "ok": true })
        }
        "mindmap-l-act" => { l_act(&a(0), &a(1), &a(2), window, cx); json!({ "ok": true }) }
        "mindmap-l-search" => { let e = with(cx, |s| s.ui.as_ref().map(|u| u.l_search.clone())); set_line(e, &a(0), window, cx); link_list(cx); json!({ "ok": true }) }
        "mindmap-h-toggle" => { h_toggle(a(0).parse().unwrap_or(0), cx); json!({ "ok": true }) }
        "mindmap-h-act" => { h_act(&a(0), window, cx); json!({ "ok": true }) }
        "mindmap-zoom" => { let (vw, vh) = with(cx, |s| (s.view_w, s.view_h)); set_zoom(a(0).parse().unwrap_or(1.0), vw / 2.0, vh / 2.0, window, cx); json!({ "ok": true }) }
        "mindmap-wheel" => { wheel_zoom(a(0).parse().unwrap_or(0.0), a(1).parse().unwrap_or(0.0), a(2).parse().unwrap_or(0.0), window, cx); json!({ "ok": true }) }
        // The canvas's place is measured as it is drawn (every frame here).
        "mindmap-measure" => json!({ "ok": true }),
        // Pan by (dx, dy) canvas pixels (+: further right, further down).
        "mindmap-all-div" => { let on = a(0) == "true"; with(cx, |s| s.all_div = on); redraw(cx); json!({ "ok": true }) }
        // What the map's own hit test finds at a window point (F260).
        "mindmap-hit" => { let (x, y) = (a(0).parse().unwrap_or(0.0), a(1).parse().unwrap_or(0.0)); json!({ "hit": super::hit_name(x, y, cx) }) }
        "mindmap-pan" => { scroll_by(-a(0).parse().unwrap_or(0.0), -a(1).parse().unwrap_or(0.0), cx); json!({ "ok": true }) }
        "mindmap-flash" => { let id = id_of(&a(0), cx); flash_node(&id, a(1) == "true", window, cx); json!({ "ok": true }) }
        _ => return None,
    })
}

/// This screen's state for the driver (planningArea.mindmap; native-gpui's names).
pub fn state(_: &Stores, _window: &mut Window, cx: &mut App) -> Value {
    let (dt, et, d_text, l_q) = (draft_text(cx), edit_text(cx), cx.try_global::<Handle>().map(|h| h.0.read(cx)).and_then(|s| s.ui.as_ref()).map(|u| u.d_text.read(cx).value().to_string()).unwrap_or_default(),
        cx.try_global::<Handle>().map(|h| h.0.read(cx)).and_then(|s| s.ui.as_ref()).map(|u| u.l_search.read(cx).value().to_string()).unwrap_or_default());
    let _ = l_q;
    let help_rows: Vec<Value> = help::rows().into_iter().enumerate().map(|(i, r)| match r {
        help::Row::Head(h) => json!({ "head": h, "text": "", "dia": false, "open": false }),
        help::Row::Item { text, dia, .. } => json!({ "head": "", "text": text, "dia": dia.is_some(), "open": cx.try_global::<Handle>().map(|h| h.0.read(cx)).and_then(|s| s.h_open.get(i).copied()).unwrap_or(false) }),
    }).collect();
    let Some(s) = cx.try_global::<Handle>().map(|h| h.0.read(cx)) else { return json!({}) };
    let drawn: Vec<String> = s.drawn.borrow().clone();
    let (z, (sx, sy)) = (s.zoom, { let p = s.pan().read(cx); (-p.x, -p.y) });
    let nw = dims().node;
    // Each box in window coordinates (for a real drag in the test).
    let nodes: Vec<Value> = s.rows.iter().map(|r| {
        let mut v = row_json(r);
        let top = (r.y - r.h / 2.0).max(f32::from(T::SP_4));
        v["box"] = json!({ "x": s.canvas_x + sx + r.x * z, "y": s.canvas_y + sy + top * z, "w": nw * z, "h": r.h * z });
        v
    }).collect();
    let draft = s.draft.as_ref().map(|d| json!({ "parent": d.parent, "after": d.after, "on": s.draft_on, "text": dt }));
    let edit = s.edit.as_ref().map(|e| json!({ "id": e, "on": s.edit_on, "text": et }));
    let ring = if s.ring_on { json!({ "warn": s.ring_warn, "msg": s.ring_msg }) } else { Value::Null };
    let detail = if s.d_open {
        let pairs: Vec<(&str, Value)> = vec![("id", json!(s.detail)), ("title", json!(s.d_title)), ("linkKind", json!(s.d_link_kind)), ("linkMain", json!(s.d_link_main)), ("linkText", json!(s.d_link_text)),
            ("linkSt", json!(s.d_link_st)), ("linkLabel", json!(s.d_link_label)), ("notes", json!(s.d_view_notes)), ("editing", json!(s.d_editing)), ("text", json!(d_text)), ("editNotes", json!(s.d_notes)), ("thumbs", json!(s.d_thumbs.len()))];
        Value::Object(pairs.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
    } else { Value::Null };
    let rows: Vec<Value> = s.l_rows.iter().map(|r| json!({ "task": r.task, "todo": r.todo, "text": r.text, "status": r.status, "done": r.done })).collect();
    let names: Vec<String> = s.l_names.iter().map(|t| t.to_string()).collect();
    let link = if s.l_open { json!({ "names": names, "sel": s.l_sel, "locked": s.l_locked, "lockedText": s.l_locked_text, "scope": s.l_scope_label, "loading": s.l_loading, "rows": rows }) } else { Value::Null };
    let help = if s.h_shown { json!({ "all": s.h_all, "rows": help_rows }) } else { Value::Null };
    let chips: Vec<Value> = s.chips.iter().map(|c| json!({ "key": c.key, "label": c.label, "off": c.off })).collect();
    let mut m = serde_json::Map::new();
    let mut put = |k: &str, v: Value| { m.insert(k.to_string(), v); };
    put("state", json!(s.state)); put("error", json!(s.error)); put("search", json!(s.search));
    put("bar", json!(s.bar)); put("hiddenCount", json!(s.hidden_count)); put("chips", json!(chips));
    put("nodes", json!(nodes)); put("edges", json!(s.edges)); put("baseW", json!(s.base_w)); put("baseH", json!(s.base_h));
    put("zoom", json!(z)); put("scroll", json!([sx, sy])); put("view", json!([s.view_w, s.view_h])); put("canvas", json!([s.canvas_x, s.canvas_y]));
    put("draft", json!(draft)); put("edit", json!(edit));
    put("sel", json!(s.sel)); put("anchor", json!(s.anchor)); put("saving", json!(s.saving));
    put("collapsed", json!(s.collapsed.iter().collect::<Vec<_>>())); put("hidden", json!(s.hidden.iter().collect::<Vec<_>>()));
    put("ring", ring); put("hover", s.hover.as_ref().map(|h| json!(h.id)).unwrap_or(Value::Null));
    // (x, y: the clone's top-left in the window, drawn over every pane.)
    put("drag", if s.drag_id.is_empty() { Value::Null } else { json!({ "id": s.drag_id, "x": s.drag_wx - s.grab_x * s.zoom, "y": s.drag_wy - s.grab_y * s.zoom }) });
    put("detail", detail); put("link", link); put("help", help);
    put("dialogOpen", json!(s.d_open || s.l_open || s.h_shown));
    put("relayouts", json!(s.relayouts));
    // The ideas the map drew in its last frame (it draws only those on screen).
    put("drawn", json!(drawn));
    put("drags", json!(s.drags));
    put("lastPress", s.last_press.borrow().as_ref().map(|(x, y, h)| json!({ "x": x, "y": y, "hit": h })).unwrap_or(Value::Null));
    Value::Object(m)
}
