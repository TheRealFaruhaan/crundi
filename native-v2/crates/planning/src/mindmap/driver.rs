//! What the test driver does on the map and reads of it: on the place that
//! is on the screen (`front`).

use super::*;
use crundi_shell::Stores;
use gpui::*;
use serde_json::{json, Value};

fn row_json(r: &Row) -> Value {
    // Key by key (one json! of all of them reaches the macro's recursion limit).
    let pairs: Vec<(&str, Value)> = vec![("id", json!(r.id)), ("kind", json!(r.kind)), ("parent", json!(r.parent)), ("x", json!(r.x)), ("y", json!(r.y)), ("w", json!(r.w)), ("h", json!(r.h)),
        ("text", json!(r.text)), ("root", json!(r.root)), ("done", json!(r.done)), ("pending", json!(r.sending || (!r.unsaved.is_empty() && r.id.starts_with("tmp")))), ("unsaved", json!(r.unsaved)),
        ("tags", json!(r.tags.iter().map(|t| json!({ "text": t.text, "tip": t.tip, "tone": match t.tone { Tone::Plain => "", Tone::Link => "link", Tone::Bad => "bad", Tone::Above => "above" } })).collect::<Vec<_>>())),
        ("kids", json!(r.kids)), ("collapsed", json!(r.collapsed)), ("sel", json!(r.sel)), ("open", json!(r.open)), ("del", json!(r.del)),
        ("hit", json!(r.hit)), ("dim", json!(r.dim)), ("lifted", json!(r.lifted)), ("target", json!(r.target)), ("flash", json!(r.flash))];
    Value::Object(pairs.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
}

/// The driver's "planning:<name>" actions.
pub fn test_ui(_: &Stores, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let name = name.strip_prefix("mindmap-")?;
    let at = &front(window, cx);
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let n = |i: usize| a(i).parse::<f32>().unwrap_or(0.);
    let id_of = |text: &str, cx: &App| of(cx, |d| d.nodes.iter().find(|n| n.text == text).map(|n| n.id.clone())).unwrap_or_default();
    let ok = json!({ "ok": true });
    let with_id = |id: String| json!({ "ok": true, "id": id });
    let boxes = |cx: &App| detail_of(at, cx).and_then(|d| d.read(cx).boxes());
    Some(match name {
        "act" => { act(at, &a(0), &a(1), window, cx); ok }
        "reload" => { load(cx); ok }
        "load-path" => { load_from(&a(0), cx); ok }
        "search" => { let s = at.read(cx).ui.search.clone(); s.update(cx, |s, cx| s.set_value(&a(0), window, cx)); set_query(at, &a(0), window, cx); if !a(0).is_empty() { go_to_match(at, cx); } ok }
        "click" => { let id = id_of(&a(0), cx); node_click(at, &id, 1, window, cx); with_id(id) }
        "detail" => { let id = id_of(&a(0), cx); open_detail(at, &id, window, cx); with_id(id) }
        "select" => { let id = id_of(&a(0), cx); select(at, &id, true, window, cx); with_id(id) }
        "canvas-press" => { canvas_press(at, window, cx); ok }
        "d-act" => { d_act(at, &a(0), window, cx); ok }
        "d-text" => { let (t, _) = boxes(cx)?; set_area(&t, &a(0), window, cx); ok }
        "d-note" => { let (_, notes) = boxes(cx)?; set_area(notes.get(n(0) as usize)?, &a(1), window, cx); ok }
        "m-act" => { let Some(Dlg::Move(m)) = of(cx, |d| d.dialog.clone()) else { return Some(json!({ "ok": false })) }; if a(0) == "cancel" { close_dialog(window, cx); } else { m.update(cx, |m, cx| m.go(&a(0), &a(1), cx)); } ok }
        "l-act" => {
            let Some(Dlg::Link(l)) = of(cx, |d| d.dialog.clone()) else { return Some(json!({ "ok": false })) };
            match a(0).as_str() {
                "cancel" => close_dialog(window, cx),
                "scope" => l.update(cx, |l, cx| l.scope(cx)),
                "project" => l.update(cx, |l, cx| l.choose(n(1) as usize, cx)),
                _ => l.update(cx, |l, cx| l.link(&a(1), &a(2), cx)),
            }
            ok
        }
        "l-search" => { let Some(Dlg::Link(l)) = of(cx, |d| d.dialog.clone()) else { return Some(json!({ "ok": false })) }; let q = l.read(cx).search(); q.update(cx, |q, cx| q.set_value(a(0), window, cx)); l.update(cx, |l, cx| l.narrow(cx)); ok }
        "h-toggle" | "h-act" => {
            let Some(Dlg::Help(h)) = of(cx, |d| d.dialog.clone()) else { return Some(json!({ "ok": false })) };
            match (name, a(0).as_str()) { ("h-act", "all") => h.update(cx, |h, cx| h.toggle_all(cx)), ("h-act", _) => close_dialog(window, cx), // (Its place in the state's rows, the groups' names among them.)
                _ => h.update(cx, |h, cx| { let i = help::TABLE.iter().flat_map(|g| std::iter::once(None).chain(g.rows.iter().map(Some))).take(n(0) as usize).flatten().count(); h.toggle(i, cx) }) }
            ok
        }
        "zoom" => { let (w, h) = { let m = at.read(cx); (m.view_w, m.view_h) }; set_zoom(at, a(0).parse().unwrap_or(1.), w / 2., h / 2., cx); ok }
        "wheel" => { wheel_zoom(at, n(0), n(1), n(2), cx); ok }
        // The canvas's place is measured as it is drawn (every frame here).
        "measure" => ok,
        // What the map's own hit test finds at a window point (F260).
        "hit" => json!({ "hit": hit_name(at, n(0), n(1), cx) }),
        // Pan by (dx, dy) canvas pixels (+: further right, further down).
        "pan" => { scroll_by(at, -n(0), -n(1), cx); ok }
        "flash" => { let id = id_of(&a(0), cx); flash_node(&id, a(1) == "true", window, cx); ok }
        _ => return None,
    })
}

fn detail_json(d: &Details, cx: &App) -> Value {
    let (text, notes) = d.boxes().map(|(t, n)| (t.read(cx).value().to_string(), n.iter().map(|n| n.read(cx).value().to_string()).collect::<Vec<_>>())).unwrap_or_default();
    let line = d.said.line.as_ref().map(|l| json!({ "words": l.words, "open": l.open.is_some(), "bad": l.tone == Tone::Bad }));
    let (none, why) = d.says().unwrap_or_default();
    json!({ "id": d.id, "title": d.said.text, "sheet": d.sheet, "line": line, "notes": d.said.notes, "kids": d.said.kids, "unlink": d.said.unlink, "when": d.when(),
        "editing": d.editing(), "text": text, "editNotes": notes, "none": none, "why": why, "thumbs": d.strip.read(cx).names().len() })
}

/// This screen's state for the driver (planningArea.mindmap).
pub fn state(_: &Stores, window: &mut Window, cx: &mut App) -> Value {
    if cx.try_global::<Handle>().is_none() { return json!({}); }
    let at = &front(window, cx);
    if at.read(cx).stale { render_still(at, window, cx); }
    // (A map that is there is "ok", as in the other tabs.)
    let (st, dt, et) = (match state_of(at, cx) { "map" => "ok", s => s }, draft_text(at, cx), edit_text(at, cx));
    let detail = detail_of(at, cx).map(|d| detail_json(d.read(cx), cx)).unwrap_or(Value::Null);
    let dialog = of(cx, |d| d.dialog.clone());
    let (mut mv, mut link, mut help) = (Value::Null, Value::Null, Value::Null);
    match &dialog {
        Some(Dlg::Move(m)) => { let m = m.read(cx); mv = json!({ "title": m.title, "up": m.up, "down": m.down, "top": m.top, "why": m.why, "rows": m.ids(cx) }); }
        Some(Dlg::Link(l)) => {
            let l = l.read(cx);
            let rows: Vec<Value> = l.rows.iter().map(|r| json!({ "task": r.task, "todo": r.todo, "text": r.text, "status": r.status, "done": r.done })).collect();
            link = json!({ "names": l.projects.iter().map(|p| p.1.clone()).collect::<Vec<_>>(), "sel": l.on, "locked": l.locked, "lockedText": if l.locked { l.locked_words() } else { String::new() }, "scope": l.scope_words(), "loading": l.loading(), "why": l.why, "rows": rows });
        }
        Some(Dlg::Help(h)) => help = h.read(cx).state(),
        None => {}
    }
    let (saving, error, again) = of(cx, |d| (d.saving, d.failed.as_ref().map(|e| format!("{e:?}")).unwrap_or_default(), d.again.is_some()));
    let m = at.read(cx);
    let (z, (sx, sy)) = (m.zoom, { let p = m.pan.read(cx); (-p.x, -p.y) });
    // Each box in window coordinates (for a real drag in the test).
    let nodes: Vec<Value> = m.rows.iter().map(|r| {
        let mut v = row_json(r);
        // (Where it is now, on its way to its place.)
        let (rx, ry) = place_now(m, r);
        v["box"] = json!({ "x": m.canvas_x + sx + rx * z, "y": m.canvas_y + sy + f32::from(top_of(ry, px(r.h * z), z)), "w": r.w * z, "h": r.h * z });
        // Its tags and its fold as drawn (a press is on them, not near them).
        if let Some((_, l)) = m.ideas.borrow().get(&r.id) {
            let (x, y) = (m.canvas_x + sx + rx * z, m.canvas_y + sy + f32::from(top_of(ry, l.h, z)));
            let at = |b: &Bounds<Pixels>| json!({ "x": x + f32::from(b.origin.x), "y": y + f32::from(b.origin.y), "w": f32::from(b.size.width), "h": f32::from(b.size.height) });
            for (t, v) in l.tags.iter().zip(v["tags"].as_array_mut().into_iter().flatten()) { v["box"] = at(&t.0); }
            if let Some(f) = &l.fold { v["fold"] = at(f); }
        }
        v
    }).collect();
    let mut out = serde_json::Map::new();
    let mut put = |k: &str, v: Value| { out.insert(k.to_string(), v); };
    put("state", json!(st)); put("error", json!(error)); put("again", json!(again)); put("search", json!(m.query)); put("found", json!(found_words(m)));
    put("projects", json!(m.projects.iter().map(|p| json!({ "key": p.key, "name": p.name, "off": p.off })).collect::<Vec<_>>()));
    put("hiddenCount", json!(m.out)); put("finished", json!(!m.hide.finished)); put("panel", json!(m.project));
    put("nodes", json!(nodes)); put("edges", json!([m.lay.curves.len(), m.lay.dash_curves.len()])); put("baseW", json!(m.base_w)); put("baseH", json!(m.base_h));
    put("zoom", json!(z)); put("scroll", json!([sx, sy])); put("view", json!([m.view_w, m.view_h])); put("canvas", json!([m.canvas_x, m.canvas_y]));
    put("draft", json!(m.draft.as_ref().map(|d| json!({ "parent": d.parent, "after": d.after, "on": m.draft_on, "text": dt }))));
    put("edit", json!(m.edit.as_ref().map(|e| json!({ "id": e, "text": et }))));
    put("sel", json!(m.sel)); put("anchor", json!(m.anchor)); put("saving", json!(saving)); put("collapsed", json!(m.collapsed.iter().collect::<Vec<_>>()));
    put("ring", if m.sel.is_empty() { Value::Null } else { json!({ "warn": !m.del_armed.is_empty(), "msg": m.del_msg }) });
    // The idea drawn open under the pointer.
    put("hover", json!(m.opened.borrow().as_ref().map(|o| o.0.clone())));
    // (x, y: the clone's top left in the window, drawn over every pane.)
    put("drag", if m.drag_id.is_empty() { Value::Null } else { json!({ "id": m.drag_id, "x": m.drag_x - m.grab_x * z, "y": m.drag_y - m.grab_y * z }) });
    put("dialogOpen", json!(dialog.is_some())); put("gliding", json!(gliding(m)));
    put("detail", detail); put("link", link); put("move", mv); put("help", help);
    put("relayouts", json!(m.relayouts)); put("lays", json!(m.lay_gen));
    // The ideas the map drew in its last frame (it draws only those on screen).
    put("drawn", json!(m.drawn.borrow().clone())); put("drags", json!(m.drags));
    put("lastPress", m.last_press.borrow().as_ref().map(|(x, y, h)| json!({ "x": x, "y": y, "hit": h })).unwrap_or(Value::Null));
    Value::Object(out)
}
