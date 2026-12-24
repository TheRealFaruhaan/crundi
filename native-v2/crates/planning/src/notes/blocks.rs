//! What is done to a page's blocks: their words, their kind, code and tables.

use super::*;

// ─── Block edits ───

/// Change a block in place (the checkbox, a table cell).
pub(super) fn edit_block(key: &str, id: &str, cx: &mut App, f: impl FnOnce(&mut Block)) {
    let ok = with(cx, |s| ed_mut(s, key, |e| e.blocks.iter_mut().find(|b| b.id == id).map(f).is_some()).unwrap_or(false));
    if ok { changed(key, cx); render(key, cx); }
}

pub(super) fn insert_after(key: &str, after: Option<&str>, b: Block, cx: &mut App) -> String {
    let id = b.id.clone();
    with(cx, |s| ed_mut(s, key, |e| {
        let at = after.and_then(|a| e.blocks.iter().position(|x| x.id == a)).map(|i| i + 1).unwrap_or(e.blocks.len());
        e.blocks.insert(at, b);
    }));
    changed(key, cx);
    render(key, cx);
    id
}

pub(super) fn insert_at(key: &str, at: usize, b: Block, cx: &mut App) -> String {
    let id = b.id.clone();
    with(cx, |s| ed_mut(s, key, |e| { let at = at.min(e.blocks.len()); e.blocks.insert(at, b); }));
    changed(key, cx);
    render(key, cx);
    id
}

/// A new block below block `id` (Enter, the "+"): the first child of a
/// parent, after a folded block's children, else right after it, level with
/// it (doc::below); what does not nest sits at the left.
pub(super) fn insert_below(key: &str, id: &str, mut b: Block, cx: &mut App) -> String {
    let spot = with(cx, |s| ed_mut(s, key, |e| e.blocks.iter().position(|x| x.id == id).map(|i| doc::below(&e.blocks, i))).flatten());
    let Some((at, level)) = spot else { return insert_after(key, Some(id), b, cx) };
    b.level = if doc::nesty(&b.kind) { level } else { 0 };
    insert_at(key, at, b, cx)
}

/// Fold or open block `id`'s children (the fold beside it).
pub(crate) fn toggle_fold(key: &str, id: &str, cx: &mut App) {
    let ok = with(cx, |s| ed_mut(s, key, |e| {
        let i = e.blocks.iter().position(|b| b.id == id)?;
        if !doc::has_kids(&e.blocks, i) && !e.blocks[i].folded { return None; }
        e.blocks[i].folded = !e.blocks[i].folded;
        let hid = doc::hidden(&e.blocks);
        // A selection in what folds away goes; the caret goes to the parent.
        if e.sel.as_ref().is_some_and(|(a, f)| e.blocks.iter().enumerate().any(|(k, b)| hid[k] && (&b.id == a || &b.id == f))) { e.sel = None; }
        Some(e.focus.as_ref().is_some_and(|f| e.blocks.iter().enumerate().any(|(k, b)| hid[k] && b.id == *f)))
    }).flatten());
    let Some(caret) = ok else { return };
    changed(key, cx);
    render(key, cx);
    if caret { close_float_of(key, cx); focus_block(key, id, At::End, cx); }
}

/// Block `id` with its children removed (the menu's Delete, Ctrl+Shift+K).
pub(super) fn remove_unit(e: &mut Ed, id: &str) {
    if let Some(i) = e.blocks.iter().position(|b| b.id == id) {
        let end = doc::sub_end(&e.blocks, i);
        e.blocks.drain(i..end);
    }
    if e.blocks.is_empty() { e.blocks.push(Block::new("p", "")); }
}

pub(super) fn remove_block(e: &mut Ed, id: &str) {
    e.blocks.retain(|b| b.id != id);
    if e.blocks.is_empty() { e.blocks.push(Block::new("p", "")); }
}

/// Turn a block into another type (convert()), with extra settings.
pub(super) fn convert(key: &str, id: &str, kind: &str, checked: bool, lang: Option<String>, cx: &mut App) {
    with(cx, |s| ed_mut(s, key, |e| if let Some(b) = e.blocks.iter_mut().find(|b| b.id == id) {
        let mut nb = b.converted(kind);
        if checked { nb.checked = true; }
        if let Some(l) = lang { nb.lang = l; nb.text.clear(); }
        *b = nb;
    }));
    changed(key, cx);
    render(key, cx);
}

pub(super) fn neighbours(key: &str, id: &str, cx: &mut App) -> (Option<Block>, Option<Block>) {
    with(cx, |s| ed_mut(s, key, |e| {
        // The blocks shown around it (a folded block's children are skipped).
        let i = e.blocks.iter().position(|b| b.id == id);
        match i { Some(i) => (doc::shown_before(&e.blocks, i).map(|j| e.blocks[j].clone()), doc::shown_after(&e.blocks, i).map(|j| e.blocks[j].clone())), None => (None, None) }
    }).unwrap_or((None, None)))
}

pub(super) fn cur_block(key: &str, id: &str, cx: &mut App) -> Option<Block> { with(cx, |s| ed_mut(s, key, |e| block_of(e, id).map(|(_, b)| b.clone())).flatten()) }

pub(super) fn set_text(key: &str, id: &str, text: String, cx: &mut App) {
    with(cx, |s| ed_mut(s, key, |e| if let Some(b) = e.blocks.iter_mut().find(|b| b.id == id) { b.text = text; }));
}

pub(super) fn title_edited(key: &str, t: &str, cx: &mut App) {
    // The title is one line: a pasted line break becomes a space.
    let clean = if t.contains(['\n', '\r']) { t.split_whitespace().collect::<Vec<_>>().join(" ") } else { t.to_string() };
    let reset = clean != t;
    if !with(cx, |s| ed_mut(s, key, |e| e.loaded).unwrap_or(false)) { return; }
    with(cx, |s| { ed_mut(s, key, |e| e.title = clean.clone()); if reset { if let Some(i) = idx(s, key) { s.places[i].title_gen += 1; } } });
    on_title(key, clean.trim(), cx);
    changed(key, cx);
    render(key, cx);
}

pub(super) fn edited(key: &str, id: &str, text: &str, caret: i32, cx: &mut App) {
    let Some(b) = cur_block(key, id, cx) else { return };
    if matches!(&with(cx, |s| s.float.clone()), Some(Float::Fmt { link: false, .. })) { close_float(cx); }
    set_text(key, id, text.to_string(), cx);
    if b.kind == "code" { changed(key, cx); render(key, cx); return; }
    // Markdown-style shortcuts at the start of a block.
    if let Some(sc) = doc::shortcut(&b.kind, text) {
        close_float(cx);
        match sc {
            doc::Shortcut::To(k, ch) => { set_text(key, id, String::new(), cx); convert(key, id, k, ch, None, cx); focus_block(key, id, At::Start, cx); }
            doc::Shortcut::Divider => {
                set_text(key, id, String::new(), cx);
                convert(key, id, "divider", false, None, cx);
                let nid = insert_after(key, Some(id), Block::new("p", ""), cx);
                focus_block(key, &nid, At::Start, cx);
            }
            doc::Shortcut::Code(lang) => { convert(key, id, "code", false, Some(lang), cx); focus_block(key, id, At::Start, cx); }
        }
        return;
    }
    changed(key, cx);
    render(key, cx);
    // The slash menu: follow it, or open it on a "/" typed at the start or after a space.
    let plain = doc::src_plain(text);
    let cp = doc::src_to_plain_at(text, caret.max(0) as usize);
    let fl = with(cx, |s| s.float.clone());
    match fl {
        Some(Float::Slash { key: k, id: bid, start, .. }) if k == key && bid == id => {
            match start.and_then(|st| doc::slash_query(&plain, st, cp).map(|q| (st, q))) {
                Some((st, q)) => { with(cx, |s| s.float = Some(Float::Slash { key: k, id: bid, start: Some(st), query: q })); draw_slash(cx); }
                None => if start.is_some() { close_float(cx); },
            }
        }
        _ => if doc::slash_opens(&plain, cp) { open_slash(key, id, Some(cp - 1), cx); },
    }
}

/// A block's (or cell's) source.
pub(super) fn src_of(key: &str, id: &str, r: i32, c: i32, cx: &mut App) -> Option<String> {
    let b = cur_block(key, id, cx)?;
    if r >= 0 { b.rows.get(r as usize).and_then(|x| x.get(c as usize)).cloned() } else { Some(b.text) }
}

pub(super) fn put_src(key: &str, id: &str, r: i32, c: i32, src: String, cx: &mut App) {
    with(cx, |s| ed_mut(s, key, |e| if let Some(b) = e.blocks.iter_mut().find(|b| b.id == id) {
        if r >= 0 { if let Some(cell) = b.rows.get_mut(r as usize).and_then(|x| x.get_mut(c as usize)) { *cell = src; } } else { b.text = src; }
    }));
}

/// Rewrite a block's (or cell's) runs, keeping the plain range selected.
#[allow(clippy::too_many_arguments)]
pub(super) fn rewrite(key: &str, id: &str, r: i32, c: i32, runs: Vec<Run>, pa: usize, pb: usize, cx: &mut App) {
    let (src, map) = doc::runs_to_src_map(&runs);
    put_src(key, id, r, c, src, cx);
    changed(key, cx);
    render(key, cx);
    request_focus(key, id, r, c, doc::plain_to_src_at(&map, pa), doc::plain_to_src_at(&map, pb), cx);
}

#[allow(clippy::too_many_arguments)]
pub(super) fn mark(key: &str, id: &str, r: i32, c: i32, a: usize, b: usize, m: Mark, cx: &mut App) {
    let Some(src) = src_of(key, id, r, c, cx) else { return };
    let (pa, pb) = (doc::src_to_plain_at(&src, a.min(b)), doc::src_to_plain_at(&src, a.max(b)));
    if pa == pb { return; }
    let runs = doc::toggle(&doc::src_to_runs(&src), pa, pb, m);
    rewrite(key, id, r, c, runs, pa, pb, cx);
    // The format bar stays on the same selection.
    if let Some(Float::Fmt { key: k, id: i2, r: r2, c: c2, .. }) = with(cx, |s| s.float.clone()) {
        if k == key && i2 == id && r2 == r && c2 == c {
            let (_, map) = doc::runs_to_src_map(&doc::src_to_runs(&src_of(key, id, r, c, cx).unwrap_or_default()));
            with(cx, |s| if let Some(Float::Fmt { a, b, .. }) = s.float.as_mut() { *a = doc::plain_to_src_at(&map, pa); *b = doc::plain_to_src_at(&map, pb); });
        }
    }
}

/// Ctrl+V: plain text, URLs as links; a URL over selected text links it;
/// several lines become several blocks (pasteInto()).
#[allow(clippy::too_many_arguments)]
pub(super) fn paste(key: &str, id: &str, r: i32, c: i32, a: usize, b: usize, cx: &mut App) -> bool {
    let Some(text) = cx.read_from_clipboard().and_then(|c| c.text()) else { return false };
    let Some(src) = src_of(key, id, r, c, cx) else { return false };
    if matches!(&with(cx, |s| s.float.clone()), Some(Float::Fmt { .. })) { close_float(cx); }
    let (pa, pb) = (doc::src_to_plain_at(&src, a.min(b)), doc::src_to_plain_at(&src, a.max(b)));
    let runs = doc::src_to_runs(&src);
    if doc::is_url(&text) && pa != pb {
        rewrite(key, id, r, c, doc::link(&runs, pa, pb, Some(text.trim().to_string())), pb, pb, cx);
        return true;
    }
    let text = text.replace("\r\n", "\n").replace('\r', "\n");
    let (left, rest) = doc::split_runs(&runs, pa);
    let (_, right) = doc::split_runs(&rest, pb - pa);
    let lines: Vec<&str> = text.split('\n').collect();
    if r >= 0 || lines.len() == 1 {
        let ins = doc::linkify(&text);
        let n = doc::plain(&ins).chars().count();
        let all = doc::norm(left.into_iter().chain(ins).chain(right).collect());
        rewrite(key, id, r, c, all, pa + n, pa + n, cx);
        return true;
    }
    // The first line joins this block; the rest become paragraphs after it.
    let first = doc::norm(left.into_iter().chain(doc::linkify(lines[0])).collect());
    put_src(key, id, r, c, doc::runs_to_src(&first), cx);
    let mut last = id.to_string();
    for (i, l) in lines.iter().enumerate().skip(1) {
        let mut rr = doc::linkify(l);
        if i == lines.len() - 1 { rr.extend(right.clone()); }
        let nb = Block { id: doc::gen_id(), kind: "p".into(), text: doc::runs_to_src(&doc::norm(rr)), ..Default::default() };
        last = insert_after(key, Some(&last), nb, cx);
    }
    changed(key, cx);
    render(key, cx);
    focus_block(key, &last, At::End, cx);
    true
}

/// The "+" in a block's margin: a new line under it, and the slash menu
/// there (`at`: the "+" button's place; the line goes where the block ends).
pub(crate) fn add_below(key: &str, id: &str, at: Option<(f32, f32)>, cx: &mut App) {
    // Where the new line will be: under this block, its words' left edge
    // (the "+" sits in the margin, its width to the left of the words).
    let place = with(cx, |s| idx(s, key).map(|i| {
        let p = &s.places[i];
        let bottom = p.boxes.iter().find(|b| b.0 == id).map(|b| b.1 + b.2).unwrap_or(p.page_box.1 + f32::from(sizes::GUTTER_X));
        let x = p.plus.iter().find(|b| b.0 == id).map(|b| b.1 + f32::from(sizes::GUTTER_X - sizes::HANDLE / 2.)).or(at.map(|a| a.0)).unwrap_or(p.page_box.0 + f32::from(sizes::PAGE_PL));
        (x, bottom)
    }));
    let n = insert_below(key, id, Block::new("p", ""), cx);
    focus_block(key, &n, At::End, cx);
    if let Some(p) = place { with(cx, |s| s.caret_xy = p); }
    open_slash(key, &n, None, cx);
}

pub(super) fn tail(key: &str, cx: &mut App) {
    if !with(cx, |s| ed_mut(s, key, |e| e.loaded).unwrap_or(false)) { return; }
    let last = with(cx, |s| ed_mut(s, key, |e| e.blocks.last().cloned()).flatten());
    match last {
        Some(b) if b.kind == "p" && b.text.is_empty() => focus_block(key, &b.id, At::End, cx),
        _ => { let n = insert_after(key, last.as_ref().map(|b| b.id.as_str()), Block::new("p", ""), cx); focus_block(key, &n, At::Start, cx); }
    }
}

// ─── Code blocks ───

pub(super) fn code_act(key: &str, id: &str, a: &str, x: f32, y: f32, cx: &mut App) {
    let Some(b) = cur_block(key, id, cx) else { return };
    match a {
        "wrap" => { edit_block(key, id, cx, |b| b.wrap = !b.wrap); }
        "copy" => { copy(&b.text, cx); toast(cx, "Code copied"); }
        "lang" => {
            close_float(cx);
            with(cx, |s| { s.float = Some(Float::Lang { key: key.into(), id: id.into(), query: String::new() }); s.menu.query.clear(); s.menu.gen_n += 1; });
            draw_lang(x, y, cx);
        }
        _ => {}
    }
}

pub(super) fn draw_lang(x: f32, y: f32, cx: &mut App) {
    let Some(Float::Lang { key, id, query }) = with(cx, |s| s.float.clone()) else { return };
    let cur = cur_block(&key, &id, cx).map(|b| doc::norm_lang(&b.lang)).unwrap_or_else(|| "plain".into());
    let rows: Vec<Mi> = doc::lang_items(&query).iter().map(|l| Mi { id: l.0.into(), name: l.1.into(), d: String::new(), check: l.0 == cur }).collect();
    let act = if query.is_empty() { rows.iter().position(|r| r.check).unwrap_or(0) as i32 } else { 0 };
    let (x, y) = if x < 0.0 { with(cx, |s| (s.menu.x, s.menu.y)) } else { (x, y) };
    show_menu(x, y, "", rows, act, Some(&query), format!("Nothing matches \u{201c}{}\u{201d}", query.trim()), cx);
}

// ─── Tables ───

pub(super) fn cell_edited(key: &str, id: &str, r: i32, c: i32, t: &str, cx: &mut App) {
    if matches!(&with(cx, |s| s.float.clone()), Some(Float::Fmt { link: false, .. })) { close_float(cx); }
    put_src(key, id, r, c, t.to_string(), cx);
    changed(key, cx);
    render(key, cx);
}

pub(super) fn focus_cell_end(key: &str, id: &str, r: usize, c: usize, cx: &mut App) {
    let n = cur_block(key, id, cx).and_then(|b| b.rows.get(r).and_then(|x| x.get(c)).map(|s| s.len())).unwrap_or(0);
    request_focus(key, id, r as i32, c as i32, n, n, cx);
}

pub(super) fn table_act(key: &str, id: &str, a: &str, cx: &mut App) {
    let Some(b) = cur_block(key, id, cx) else { return };
    let cols = b.rows.first().map(|x| x.len()).unwrap_or(2);
    let focused_here = with(cx, |s| ed_mut(s, key, |e| e.focus.as_deref() == Some(id)).unwrap_or(false));
    let (cr, cc) = with(cx, |s| ed_mut(s, key, |e| e.cell).unwrap_or((0, 0)));
    match a {
        "add-row" => {
            edit_block(key, id, cx, |b| b.rows.push(vec![String::new(); cols]));
            let n = b.rows.len();
            request_focus(key, id, n as i32, 0, 0, 0, cx);
        }
        "add-col" => {
            if cols >= 20 { toast_error(cx, "A table can have up to 20 columns here"); return; }
            edit_block(key, id, cx, |b| for r in b.rows.iter_mut() { r.push(String::new()); });
        }
        "del-row" => {
            if b.rows.len() <= 1 { return; }
            let i = if focused_here && cr < b.rows.len() { cr } else { b.rows.len() - 1 };
            edit_block(key, id, cx, |b| { b.rows.remove(i); });
        }
        "del-col" => {
            if cols <= 1 { return; }
            let i = if focused_here && cc < cols { cc } else { cols - 1 };
            edit_block(key, id, cx, |b| for r in b.rows.iter_mut() { if i < r.len() { r.remove(i); } });
        }
        "header" => { edit_block(key, id, cx, |b| b.header = !b.header); }
        _ => {}
    }
}
