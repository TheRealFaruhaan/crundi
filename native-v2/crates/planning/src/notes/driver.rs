//! For the test driver: the `planning:notes-*` actions and what it reads.

use super::*;

// ─── For the test driver ───

/// Block i's id on a place.
pub(super) fn bid(key: &str, i: i32, cx: &mut App) -> String {
    rd(cx, |s| idx(s, key).and_then(|x| s.places[x].ed.as_ref()).and_then(|e| e.blocks.get(i.max(0) as usize).map(|b| b.id.clone()))).unwrap_or_default()
}

/// The driver's "planning:notes-*" actions (native-gpui's names), and
/// "add-pane notes" (a new Notes pane, as "+" → Notes).
pub fn test_ui(_: &Stores, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let n = |i: usize| a(i).parse::<i32>().unwrap_or(0);
    if name == "add-pane" && a(0) == "notes" { add_pane(cx); return Some(json!({ "ok": true })); }
    if !name.starts_with("notes-") { return None; }
    Some(match name {
        "notes-attach" => { attach(&a(0), cx); json!({ "ok": true }) }
        "notes-new" => { new_page(&a(0), cx); json!({ "ok": true }) }
        "notes-pick" => { pick(&a(0), &a(1), cx); json!({ "ok": true }) }
        // Retry on a list that could not be read (the tab's: "").
        "notes-retry" => { retry_list(&a(0), cx); json!({ "ok": true }) }
        "notes-pages" => { switch_to_picker(&a(0), cx); json!({ "ok": true }) }
        "notes-search" => { search(&a(0), &a(1), cx); json!({ "ok": true }) }
        "notes-view" => { set_view(&a(0), cx); json!({ "ok": true }) }
        "notes-font" => { set_font(n(0), cx); json!({ "ok": true }) }
        "notes-title" => { title_edited(&a(0), &a(1), cx); json!({ "ok": true }) }
        // Type into block i: its whole new source and the caret (byte) after it.
        "notes-type" => { let k = a(0); let id = bid(&k, n(1), cx); let t = a(2); let c = if a(3).is_empty() { t.len() as i32 } else { n(3) }; edited(&k, &id, &t, c, cx); json!({ "ok": true, "id": id }) }
        "notes-key" => { let k = a(0); let id = bid(&k, n(1), cx); let r = text_key(&k, &id, &a(2), n(3), n(4), a(5) != "false", a(6) != "false", cx); json!({ "ok": true, "handled": r }) }
        "notes-cell" => { let k = a(0); let id = bid(&k, n(1), cx); cell_edited(&k, &id, n(2), n(3), &a(4), cx); json!({ "ok": true }) }
        "notes-cell-key" => { let k = a(0); let id = bid(&k, n(1), cx); let r = cell_key(&k, &id, n(2), n(3), &a(4), n(5), n(6), cx); json!({ "ok": true, "handled": r }) }
        "notes-table" => { let k = a(0); let id = bid(&k, n(1), cx); table_act(&k, &id, &a(2), cx); json!({ "ok": true }) }
        "notes-check" => { let k = a(0); let id = bid(&k, n(1), cx); let v = a(2) == "true"; edit_block(&k, &id, cx, |b| b.checked = v); json!({ "ok": true }) }
        // The fold beside block i: its children hidden or shown.
        "notes-fold" => { let k = a(0); let id = bid(&k, n(1), cx); toggle_fold(&k, &id, cx); json!({ "ok": true }) }
        "notes-grip" => { let k = a(0); let id = bid(&k, n(1), cx); block_menu(&k, &id, w::Placement::At(point(px(300.), px(300.))), false, cx); json!({ "ok": true }) }
        "notes-add-below" => { let k = a(0); let id = bid(&k, n(1), cx); add_below(&k, &id, None, cx); json!({ "ok": true }) }
        "notes-code" => { let k = a(0); let id = bid(&k, n(1), cx); code_act(&k, &id, &a(2), 600.0, 300.0, cx); json!({ "ok": true }) }
        // A row of what floats, or of the shared menu that is open.
        "notes-menu-pick" => {
            let want = a(0);
            let here = rd(cx, |s| s.menu.open.then(|| s.menu_ids.iter().position(|x| *x == want)).flatten());
            let ok = match here { Some(i) => { float_pick(i as i32, cx); true } None => w::menu_pick(&want, window, cx) };
            json!({ "ok": ok })
        }
        "notes-menu-key" => { json!({ "ok": true, "handled": menu_key(&a(0), cx) }) }
        "notes-menu-query" => { menu_query(&a(0), cx); json!({ "ok": true }) }
        "notes-menu-close" => { close_float(cx); w::menu_close(window, cx); json!({ "ok": true }) }
        "notes-fmt" => { let k = a(0); let id = bid(&k, n(1), cx); with(cx, |s| s.caret_xy = (500.0, 300.0)); open_fmt(&k, &id, -1, -1, n(2) as usize, n(3) as usize, false, cx); json!({ "ok": true }) }
        "notes-fmt-act" => { fmt_act(&a(0), cx); json!({ "ok": true }) }
        "notes-link" => { link_apply(&a(0), cx); json!({ "ok": true }) }
        "notes-select" => { let k = a(0); let x = bid(&k, n(1), cx); let y = bid(&k, n(2), cx); set_sel(&k, &x, &y, cx); json!({ "ok": true }) }
        "notes-sel-act" => { sel_act(&a(0), &a(1), cx); json!({ "ok": true }) }
        "notes-sel-key" => { json!({ "ok": true, "handled": sel_key(&a(0), &a(1), cx) }) }
        "notes-move" => {
            // Move block i before block j (the grip's drag, done directly).
            let k = a(0); let id = bid(&k, n(1), cx);
            let to = n(2) as usize;
            with(cx, |s| s.drag = Some(Drag { key: k.clone(), ids: vec![id], spot: Some((to, true)) }));
            drag_end(true, cx);
            json!({ "ok": true })
        }
        "notes-item-menu" => { item_menu(&a(0), 400.0, 300.0, cx); json!({ "ok": true }) }
        "notes-trash" => { if a(0) == "restore" { restore(&a(1), cx); } else { ask_purge(&a(1), window, cx); } json!({ "ok": true }) }
        // The page's "…" (its bar's), and a page's own pane.
        "notes-page-menu" => { page_menu(w::Placement::At(point(px(900.), px(60.))), false, cx); json!({ "ok": true }) }
        "notes-open-pane" => { open_in_pane(&a(0), cx); json!({ "ok": true }) }
        // One at a time: the page, or the list.
        "notes-page-open" => { set_open(a(0) == "true", cx); json!({ "ok": true }) }
        "notes-save-again" => { save_again(&a(0), cx); json!({ "ok": true }) }
        // Quitting as far as its question (nothing quits: a toast says it would).
        "notes-before-quit" => { before_quit(cx, |cx| toast(cx, "Quits now")); json!({ "ok": true }) }
        "notes-flush" => { flush(&a(0), cx); json!({ "ok": true }) }
        "notes-reload" => { tab_reload(cx); let keys: Vec<String> = rd(cx, |s| s.places.iter().filter(|p| !p.key.is_empty() && p.ed.is_none()).map(|p| p.key.clone()).collect()); for k in keys { reload_picker(&k, cx); } json!({ "ok": true }) }
        // (Its pane's head has always had its tools here.)
        "notes-hosted" => json!({ "ok": true }),
        _ => return None,
    })
}

/// planningArea.notes for the driver (native-gpui's names).
pub fn state(_: &Stores, _window: &mut Window, cx: &mut App) -> Value {
    let s = store(cx);
    let s = s.read(cx);
    let places: Vec<Value> = s.places.iter().filter_map(|p| place_row(s, &p.key)).map(|p| json!({
        "key": p.key, "mode": p.mode, "msg": p.say.words(), "pageId": p.page_id, "title": p.title,
        "save": p.save_state, "saveText": p.save_text, "refused": p.refused, "selCount": p.sel_count,
        "focus": p.focus.0, "focusA": p.focus.3, "focusB": p.focus.4, "curId": p.cur_id, "drop": p.drop_y.is_some(),
        "headTitle": pane_title_in(s, &p.key),
        "blocks": p.blocks.iter().map(|r| json!({ "id": r.b.id, "kind": r.b.kind, "src": if r.b.kind == "table" || r.b.kind == "divider" { String::new() } else { r.b.text.clone() }, "num": r.num, "checked": r.b.checked,
            "lang": doc::lang_name(&doc::norm_lang(&r.b.lang)), "wrap": r.b.wrap, "header": r.b.header, "sel": r.sel, "menuOpen": r.menu_open,
            "rows": r.b.rows, "level": r.b.level, "folded": r.b.folded, "kids": r.kids })).collect::<Vec<_>>(),
        "items": p.items.iter().map(|i| json!({ "id": i.id, "title": i.title, "at": i.at, "busy": i.busy, "preview": i.preview })).collect::<Vec<_>>(),
        "listMsg": p.bare.as_ref().map(|b| b.words()).unwrap_or_default(), "newBusy": p.new_busy, "listErr": list_err_words(&p.list_err, p.list_again),
    })).collect();
    // Where things are (window px): each block's box and "+", the page's box.
    let places: Vec<Value> = places.into_iter().map(|mut v| {
        let key = v["key"].as_str().unwrap_or("").to_string();
        if let Some(pl) = s.places.iter().find(|p| p.key == key) {
            v["boxes"] = json!(pl.boxes.iter().map(|b| json!({ "id": b.0, "y": b.1, "h": b.2 })).collect::<Vec<_>>());
            v["plus"] = json!(pl.plus.iter().map(|b| json!({ "id": b.0, "x": b.1, "y": b.2 })).collect::<Vec<_>>());
            v["pageBox"] = json!({ "x": pl.page_box.0, "y": pl.page_box.1, "w": pl.page_box.2, "h": pl.page_box.3 });
        }
        if let Some(view) = s.views.get(&key) { v["edit"] = view.read(cx).edit_state(cx); }
        v
    }).collect();
    let (items, bare) = tab_list(s);
    let tab_err_words = { let (e, again) = tab_err(s); list_err_words(&e, again) };
    let tab_page = s.places.iter().find(|p| p.key.is_empty()).and_then(|p| p.ed.as_ref().map(|e| {
        let l = s.lines.get(&e.at);
        json!({ "blocks": e.blocks.iter().map(|b| b.to_json()).collect::<Vec<_>>(), "dirty": e.dirty || l.is_some_and(|l| l.unsaved()), "version": l.map(|l| l.base()).unwrap_or(0) })
    })).unwrap_or(Value::Null);
    let float = match &s.float {
        Some(Float::Slash { .. }) => "slash", Some(Float::Block { .. }) => "block", Some(Float::Lang { .. }) => "lang", Some(Float::Fmt { link: true, .. }) => "link", Some(Float::Fmt { .. }) => "fmt", None => "",
    };
    let m = &s.menu;
    json!({
        "ready": s.ready, "scale": scale_of(s), "font": s.font,
        "tab": { "project": s.tab_project, "view": s.tab.view, "open": s.tab.open, "current": s.tab.current, "wide": s.tab.wide, "small": s.tab.small, "pageOpen": s.tab.page_open, "search": s.tab.search, "trash": trash_count(s),
            "items": items.iter().map(|i| json!({ "id": i.id, "title": i.title, "at": i.at, "tip": i.tip, "busy": i.busy, "waits": i.waits, "cur": i.cur, "preview": i.preview })).collect::<Vec<_>>(),
            "listMsg": bare.map(|b| b.words()).unwrap_or_default(), "newBusy": s.tab.new_busy, "listErr": tab_err_words },
        "places": places,
        "tabPage": tab_page,
        // Pages with words the server does not have (typed and not handed over: "dirty").
        "unsaved": s.me.as_ref().map(|m| s.lines.unsaved(&m.0).iter().map(|l| json!({ "project": l.key.project, "page": l.key.page, "title": l.held().map(|w| w.title.clone()), "offline": l.offline() })).collect::<Vec<_>>()).unwrap_or_default(),
        "float": float,
        "menu": if m.open { json!({ "x": m.x, "y": m.y, "label": m.label, "act": m.act, "query": m.query, "queryOn": m.query_on, "empty": m.empty,
            "items": m.items.iter().map(|i| json!({ "id": i.id, "name": i.name, "d": i.d, "check": i.check })).collect::<Vec<_>>() }) } else { Value::Null },
        "fmt": if s.fmt.open { json!({ "link": s.fmt.link, "value": s.fmt.link_value, "hasLink": s.fmt.has_link, "x": s.fmt.x, "y": s.fmt.y }) } else { Value::Null },
        "drag": s.drag.is_some(),
        // A drag-select under way in a block's words; where a dragged
        // reference would be typed in.
        "tsel": s.tsel.as_ref().map(|t| json!({ "key": t.key, "id": t.id, "a": t.a, "b": t.b })),
        "dropSpot": s.dspot.as_ref().map(|d| json!({ "key": d.key, "id": d.id, "r": d.r, "c": d.c, "at": d.at })),
        // The text this screen last copied (the driver has no clipboard state).
        "clipboard": s.clipboard,
    })
}
