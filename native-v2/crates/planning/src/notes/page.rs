//! The page being written: opening, reading, typing, handing over to its line
//! of saves, a change made elsewhere, and where the caret goes.

use super::*;

// ─── The editor (mountEditor) ───

pub(super) fn ed_mut<R>(s: &mut S, key: &str, f: impl FnOnce(&mut Ed) -> R) -> Option<R> {
    let i = idx(s, key)?;
    s.places[i].ed.as_mut().map(f)
}

pub(super) const NOT_LOADED: &str = "Could not load";

pub(super) fn set_save(ed: &mut Ed, state: &str, text: &str) { ed.save_state = state.into(); ed.save_text = text.into(); }

/// Page `id` of project `p`, for the person signed in.
pub(super) fn at_page(p: &str, id: &str, cx: &App) -> save::Key {
    save::Key { who: rd(cx, |s| s.me.as_ref().map(|m| m.0.clone())).unwrap_or_default(), project: p.into(), page: id.into() }
}

pub(super) fn open_editor(key: &str, id: &str, focus: bool, cx: &mut App) {
    flush(key, cx);
    drop_ed(key, cx);
    let Some(p) = rd(cx, |s| idx(s, key).map(|i| if key.is_empty() { s.tab.project.clone() } else { s.places[i].project.clone() })) else { return };
    let at = at_page(&p, id, cx);
    with(cx, |s| if let Some(i) = idx(s, key) {
        let p = &mut s.places[i];
        let mut ed = Ed { at: at.clone(), page_id: id.to_string(), ..Default::default() };
        set_save(&mut ed, "busy", "Loading…");
        p.ed = Some(ed);
        // No editor before there is a page to type on.
        p.mode = "msg".into();
        p.say = Say::Loading;
        p.fresh = focus;
        p.title_gen += 1;
        p.cur_id.clear();
    });
    // Words the server does not have yet are the page: shown now, and sent.
    let held = with(cx, |s| { let l = s.lines.line(&at); l.join(); l.held().cloned() });
    match held {
        Some(w) => {
            show_page(key, &json!({ "title": w.title, "blocks": w.blocks }), cx);
            with(cx, |s| ed_mut(s, key, |e| set_save(e, "busy", "Saving…")));
            pump(&at, false, cx);
            place_caret(key, cx);
        }
        None => load_page(key, cx),
    }
}

/// A place lets its page go (its words were handed over: `flush`).
pub(super) fn drop_ed(key: &str, cx: &mut App) {
    with(cx, |s| if let Some(ed) = idx(s, key).and_then(|i| s.places[i].ed.take()) { s.lines.leave(&ed.at); });
}

/// No page here to type on: `what` in its place.
pub(super) fn no_page(key: &str, state: &str, what: Say, cx: &mut App) {
    close_float_of(key, cx);
    with(cx, |s| {
        ed_mut(s, key, |ed| { ed.loaded = false; ed.dirty = false; ed.blocks.clear(); ed.sel = None; ed.refused = None; set_save(ed, "err", state); });
        say(s, key, "msg", what);
    });
    render(key, cx);
}

pub(super) fn load_page(key: &str, cx: &mut App) {
    let Some((at, gen_n, first)) = with(cx, |s| ed_mut(s, key, |e| { e.load_gen += 1; if !e.loaded { set_save(e, "busy", "Loading…"); } (e.at.clone(), e.load_gen, !e.loaded) })) else { return };
    if first {
        with(cx, |s| say(s, key, "msg", Say::Loading));
        render(key, cx);
    }
    let path = format!("/api/notes/page?project={}&id={}", enc(&at.project), enc(&at.page));
    let k = key.to_string();
    crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| on_loaded(&k, &at, gen_n, r.unwrap_or_else(|e| json!({ "__err": e })), cx));
}

pub(super) fn on_loaded(key: &str, at: &save::Key, gen_n: u64, d: Value, cx: &mut App) {
    let Some((loaded, dirty)) = with(cx, |s| ed_mut(s, key, |e| (e.at == *at && e.load_gen == gen_n).then_some((e.loaded, e.dirty))).flatten()) else { return };
    // Typed while a newer version was being read: it is saved on the version
    // it was typed on, and a clash makes a copy.
    if loaded && (dirty || rd(cx, |s| s.lines.get(at).is_some_and(|l| l.unsaved()))) { return; }
    if let Some(e) = d.get("__err").and_then(|e| e.as_str()) {
        // A page already here stays (and a toast says the read failed);
        // without one the place itself says it, once (B5).
        if loaded { toast_error(cx, &format!("Could not read the page again: {}", crundi_core::reach::reason_of(e))); } else { no_page(key, NOT_LOADED, Say::NotLoaded(e.to_string()), cx); }
        return;
    }
    // A read that left before a save which is in by now (B3): older than
    // what is shown, it is not put back.
    if loaded && d["page"]["version"].as_i64().is_some_and(|v| rd(cx, |s| s.lines.get(at).is_some_and(|l| v < l.base()))) { return; }
    if !truthy(&d["ok"]) {
        let e = jstr(&d, "error");
        no_page(key, if e.is_empty() { "Not found" } else { &e }, Say::Gone(if e.is_empty() { "This page could not be opened.".into() } else { e.clone() }), cx);
        // A pane whose page is gone goes back to its picker (onMissing).
        if !key.is_empty() { switch_to_picker(key, cx); }
        return;
    }
    let page = &d["page"];
    if page.get("deleted").and_then(|x| x.as_bool()).unwrap_or(false) { no_page(key, "In the trash", Say::Trashed, cx); return; }
    with(cx, |s| s.lines.line(at).loaded(page["version"].as_i64().unwrap_or(1)));
    show_page(key, page, cx);
    place_caret(key, cx);
}

/// A page just made has the caret in its title.
pub(super) fn place_caret(key: &str, cx: &mut App) {
    if !with(cx, |s| idx(s, key).map(|i| std::mem::take(&mut s.places[i].fresh)).unwrap_or(false)) { return; }
    if with(cx, |s| ed_mut(s, key, |e| e.title.is_empty()).unwrap_or(true)) { focus_title(key, cx); } else { focus_first(key, cx); }
}

pub(super) fn show_page(key: &str, page: &Value, cx: &mut App) {
    let title = jstr(page, "title");
    let blocks = doc::blocks_from(&page["blocks"]);
    with(cx, |s| {
        if let Some(i) = idx(s, key) {
            let p = &mut s.places[i];
            p.mode = "editor".into();
            p.say = Say::Nothing;
            p.title_gen += 1;
            if let Some(ed) = p.ed.as_mut() {
                ed.title = title.clone();
                ed.blocks = blocks;
                ed.loaded = true;
                ed.dirty = false;
                ed.sel = None;
                ed.refused = None;
                set_save(ed, "ok", "Saved");
            }
        }
    });
    on_title(key, &title, cx);
    render(key, cx);
}

/// The page's title changed (the pane header, the tab's list).
pub(super) fn on_title(key: &str, title: &str, cx: &mut App) {
    let id = with(cx, |s| idx(s, key).and_then(|i| { s.places[i].title = title.to_string(); s.places[i].ed.as_ref().map(|e| e.page_id.clone()) }));
    if key.is_empty() {
        if let Some(id) = id { with(cx, |s| if let Some(p) = s.tab.pages.iter_mut().find(|p| s_id(p) == id) { p["title"] = json!(title); }); render("", cx); }
    } else if let Some(id) = id {
        save_pane(key, Some((&id, title)), cx);
    }
}

/// Something on the page changed: save it soon (changed()).
pub(super) fn changed(key: &str, cx: &mut App) {
    let gen_n = with(cx, |s| ed_mut(s, key, |e| {
        if !e.loaded { return None; }
        e.dirty = true;
        // (What was refused stays over the page until it is saved.)
        let new = e.save_text != "Saving…";
        set_save(e, "busy", "Saving…");
        e.save_gen += 1;
        Some((e.save_gen, new))
    }).flatten());
    let Some((gen_n, new)) = gen_n else { return };
    if new { render_state(key, cx); }
    schedule_save(key, gen_n, 700, cx);
}

pub(super) fn schedule_save(key: &str, gen_n: u64, ms: u64, cx: &mut App) {
    let k = key.to_string();
    after(cx, ms, move |cx| {
        if with(cx, |s| ed_mut(s, &k, |e| e.save_gen == gen_n).unwrap_or(false)) { flush(&k, cx); }
    });
}

/// Hand what was typed to the page's line (it is not sent yet).
pub(super) fn hand_over(key: &str, cx: &mut App) -> Option<save::Key> {
    with(cx, |s| {
        let (at, w) = ed_mut(s, key, |e| {
            if !e.dirty || !e.loaded { return None; }
            e.dirty = false;
            e.save_gen += 1;
            Some((e.at.clone(), save::Words { title: e.title.trim().to_string(), blocks: e.blocks.iter().map(|b| b.to_json()).collect() }))
        }).flatten()?;
        s.lines.line(&at).hand(w);
        Some(at)
    })
}

/// Save now what waits (typing settled, closing a pane, switching pages).
/// The editor may go: the line has the words.
pub(super) fn flush(key: &str, cx: &mut App) { if let Some(at) = hand_over(key, cx) { pump(&at, false, cx); } }

/// A save from elsewhere: reload when nothing here is unsaved.
pub(super) fn remote_change(key: &str, info: &Value, cx: &mut App) {
    let me = with(cx, |s| s.client_id.clone());
    // Restored elsewhere: the place comes back to life (A7).
    if jstr(info, "action") == "restore" && jstr(info, "by") != me {
        // (Called for each place: this one opens it again, with what it held.)
        let id = s_id(info);
        if with(cx, |s| ed_mut(s, key, |e| e.page_id == id).unwrap_or(false)) { open_editor(key, &id, false, cx); }
        return;
    }
    let reload = with(cx, |s| ed_mut(s, key, |e| {
        if s_id(info) != e.page_id || jstr(info, "by") == me || e.dirty { return None; }
        let gone = matches!(jstr(info, "action").as_str(), "delete" | "purge");
        Some((e.at.clone(), gone))
    }).flatten().is_some_and(|(at, gone)| {
        let Some(l) = s.lines.get(&at) else { return true };
        !l.unsaved() && (gone || info.get("version").and_then(|v| v.as_i64()).is_none_or(|v| v > l.base()))
    }));
    if reload { load_page(key, cx); }
}

// ─── Focus ───

pub(super) fn request_focus(key: &str, id: &str, r: i32, c: i32, a: usize, b: usize, cx: &mut App) { focus_req(key, id, r, c, a, b, false, cx) }

/// A held drag-selection let go (tsel_end): the box takes its range and,
/// as the web's mouseup runs maybeFormatBar, the format bar opens over it.
pub(super) fn request_focus_sel(key: &str, id: &str, r: i32, c: i32, a: usize, b: usize, cx: &mut App) { focus_req(key, id, r, c, a, b, true, cx) }

#[allow(clippy::too_many_arguments)]
pub(super) fn focus_req(key: &str, id: &str, r: i32, c: i32, a: usize, b: usize, fmt: bool, cx: &mut App) {
    with(cx, |s| if let Some(i) = idx(s, key) { let p = &mut s.places[i]; p.focus = (id.to_string(), r, c, a as i32, b as i32); p.focus_gen += 1; p.focus_fmt = fmt; if let Some(e) = p.ed.as_mut() { e.spot = Some((id.to_string(), r, c, a, b)); } });
    render(key, cx);
}

pub(super) fn block_of<'a>(ed: &'a Ed, id: &str) -> Option<(usize, &'a Block)> { ed.blocks.iter().enumerate().find(|(_, b)| b.id == id) }

/// Put the caret in a block: at its start, its end, or a plain offset.
#[derive(Clone, Copy)]
pub(super) enum At { Start, End, Plain(usize) }

pub(super) fn focus_block(key: &str, id: &str, at: At, cx: &mut App) {
    let t = with(cx, |s| ed_mut(s, key, |e| block_of(e, id).map(|(_, b)| b.clone())).flatten());
    let Some(b) = t else { return };
    match b.kind.as_str() {
        "divider" => request_focus(key, id, -1, -1, 0, 0, cx),
        "table" => {
            let (r, c) = match at { At::End => (b.rows.len().saturating_sub(1), b.rows.last().map(|r| r.len().saturating_sub(1)).unwrap_or(0)), _ => (0, 0) };
            let src = b.rows.get(r).and_then(|x| x.get(c)).cloned().unwrap_or_default();
            let o = if matches!(at, At::End) { src.len() } else { 0 };
            request_focus(key, id, r as i32, c as i32, o, o, cx);
        }
        "code" => { let o = if matches!(at, At::Start) { 0 } else { b.text.len() }; request_focus(key, id, -1, -1, o, o, cx); }
        _ => {
            let o = match at {
                At::Start => 0,
                At::End => b.text.len(),
                At::Plain(k) => { let (_, map) = doc::runs_to_src_map(&doc::src_to_runs(&b.text)); doc::plain_to_src_at(&map, k) }
            };
            request_focus(key, id, -1, -1, o, o, cx);
        }
    }
}

pub(super) fn focus_title(key: &str, cx: &mut App) {
    let n = with(cx, |s| ed_mut(s, key, |e| e.title.len()).unwrap_or(0));
    request_focus(key, "title", -1, -1, n, n, cx);
}

/// The whole page as Markdown, its title as the first heading.
pub(super) fn page_md(key: &str, cx: &mut App) -> String {
    with(cx, |s| ed_mut(s, key, |e| {
        let (t, body) = (e.title.trim(), doc::to_markdown(&e.blocks));
        if t.is_empty() { body } else { format!("# {t}\n\n{body}") }
    })).unwrap_or_default()
}

pub(super) fn focus_first(key: &str, cx: &mut App) {
    if let Some(id) = with(cx, |s| ed_mut(s, key, |e| e.blocks.first().map(|b| b.id.clone())).flatten()) { focus_block(key, &id, At::End, cx); }
}

pub(super) fn hint_select_all(cx: &mut App) {
    let go = with(cx, |s| { let ok = s.hint_at.is_none_or(|t| t.elapsed() >= Duration::from_secs(8)); if ok { s.hint_at = Some(Instant::now()); } ok });
    if go { toast(cx, &format!("{m}+A selects this block\u{2019}s text. {m}+Shift+A selects the whole page.", m = if cfg!(target_os = "macos") { "Cmd" } else { "Ctrl" })); }
}
