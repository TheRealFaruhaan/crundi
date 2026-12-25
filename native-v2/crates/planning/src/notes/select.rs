//! Blocks chosen, words chosen by dragging, and blocks dragged to another place.

use super::*;

/// The press in a block's words: the drag-select starts there.
pub(crate) fn tsel_start(t: TSel, cx: &mut App) { with(cx, |s| s.tsel = Some(t)); }

/// The pointer moved with the press held in the words: the selection's end.
pub(crate) fn tsel_move(key: &str, id: &str, r: i32, c: i32, at: usize, cx: &mut App) {
    let changed = with(cx, |s| match s.tsel.as_mut() {
        // Gone onto other blocks, the press selects blocks (blk_over), not words.
        Some(_) if s.press.as_ref().is_some_and(|p| p.2) => { s.tsel = None; true }
        Some(t) if t.key == key && t.id == id && t.r == r && t.c == c && t.b != at => { t.b = at; true }
        _ => false,
    });
    if changed { render(key, cx); }
}

/// The press let go: what it selected, if it moved (and clears it).
pub(crate) fn tsel_end(key: &str, cx: &mut App) -> Option<TSel> {
    let t = with(cx, |s| s.tsel.take());
    if t.as_ref().is_some_and(|t| t.a != t.b) { render(key, cx); }
    t.filter(|t| t.key == key)
}

/// The pointer, with something in hand, over a block's words (`spot`) or
/// off them (None): the caret follows it (the web's dropPreview).
pub(crate) fn drop_over(key: &str, id: &str, r: i32, c: i32, spot: Option<(usize, Option<usize>)>, cx: &mut App) {
    let changed = with(cx, |s| {
        let mine = s.dspot.as_ref().is_some_and(|d| d.key == key && d.id == id && d.r == r && d.c == c);
        match spot {
            Some((at, ix)) => {
                let n = DropSpot { key: key.into(), id: id.into(), r, c, at, ix };
                if s.dspot.as_ref() == Some(&n) { false } else { s.dspot = Some(n); true }
            }
            None if mine => { s.dspot = None; true }
            None => false,
        }
    });
    if changed { render(key, cx); }
}

// ─── Block selection ───

pub(super) fn sel_range(e: &Ed) -> Option<(usize, usize)> {
    let (a, f) = e.sel.as_ref()?;
    let i = e.blocks.iter().position(|b| &b.id == a)?;
    let j = e.blocks.iter().position(|b| &b.id == f)?;
    // A selected block's children are selected with it.
    Some((i.min(j), doc::with_kids(&e.blocks, i.min(j), i.max(j))))
}

pub(super) fn set_sel(key: &str, a: &str, f: &str, cx: &mut App) {
    close_float(cx);
    with(cx, |s| ed_mut(s, key, |e| e.sel = Some((a.to_string(), f.to_string()))));
    request_focus(key, "__sel", -1, -1, 0, 0, cx);
}

pub(super) fn clear_sel(key: &str, cx: &mut App) {
    with(cx, |s| ed_mut(s, key, |e| e.sel = None));
    render(key, cx);
}

pub(super) fn selected(key: &str, cx: &mut App) -> Vec<Block> {
    with(cx, |s| ed_mut(s, key, |e| sel_range(e).map(|(lo, hi)| e.blocks[lo..=hi].to_vec()).unwrap_or_default()).unwrap_or_default())
}

pub(super) fn select_all(key: &str, cx: &mut App) {
    let ends = with(cx, |s| ed_mut(s, key, |e| (e.blocks.first().map(|b| b.id.clone()), e.blocks.last().map(|b| b.id.clone()))).unwrap_or((None, None)));
    if let (Some(a), Some(b)) = ends { set_sel(key, &a, &b, cx); }
}

pub(super) fn copy(text: &str, cx: &mut App) {
    cx.write_to_clipboard(ClipboardItem::new_string(text.to_string()));
    with(cx, |s| s.clipboard = text.to_string());
}

pub(super) fn copy_md(md: &str, cx: &mut App) { if md.is_empty() { return; } copy(md, cx); toast(cx, "Copied as Markdown"); }

pub(super) fn delete_selected(key: &str, cx: &mut App) {
    let r = with(cx, |s| ed_mut(s, key, |e| {
        let (lo, hi) = sel_range(e)?;
        e.blocks.drain(lo..=hi);
        e.sel = None;
        if e.blocks.is_empty() { e.blocks.push(Block::new("p", "")); }
        let before = lo.checked_sub(1).map(|i| e.blocks[i].id.clone());
        Some(match before { Some(b) => (b, true), None => (e.blocks[lo.min(e.blocks.len() - 1)].id.clone(), false) })
    }).flatten());
    let Some((id, end)) = r else { return };
    changed(key, cx);
    render(key, cx);
    focus_block(key, &id, if end { At::End } else { At::Start }, cx);
}

pub(super) fn sel_act(key: &str, a: &str, cx: &mut App) {
    match a {
        "copy" => copy_md(&doc::to_markdown(&selected(key, cx)), cx),
        "all" => select_all(key, cx),
        "delete" => delete_selected(key, cx),
        "clear" => clear_sel(key, cx),
        _ => {}
    }
}

/// A press in a block's margin (Shift: select from the caret's block).
/// Blocks are selected on this place's page.
pub(super) fn has_sel(key: &str, cx: &mut App) -> bool { with(cx, |s| ed_mut(s, key, |e| e.sel.is_some()).unwrap_or(false)) }

pub(super) fn blk_press(key: &str, id: &str, shift: bool, cx: &mut App) {
    if shift {
        let from = with(cx, |s| ed_mut(s, key, |e| e.sel.as_ref().map(|x| x.0.clone()).or_else(|| e.focus.clone())).flatten());
        if let Some(f) = from.filter(|f| f != id && f != "title") { set_sel(key, &f, id, cx); return; }
    }
    if with(cx, |s| ed_mut(s, key, |e| e.sel.is_some()).unwrap_or(false)) { clear_sel(key, cx); }
    with(cx, |s| s.press = Some((key.to_string(), id.to_string(), false)));
}

/// Dragging from a margin across blocks selects them.
pub(super) fn blk_over(key: &str, y: f32, cx: &mut App) {
    let Some((k, from, moved)) = with(cx, |s| s.press.clone()) else { return };
    if k != key { return; }
    let under = with(cx, |s| idx(s, key).and_then(|i| s.places[i].boxes.iter().find(|b| y >= b.1 && y < b.1 + b.2).map(|b| b.0.clone())));
    let Some(under) = under else { return };
    if under != from || moved {
        if with(cx, |s| s.tsel.take().is_some()) { render(key, cx); }
        let again = moved && with(cx, |s| ed_mut(s, key, |e| e.sel.as_ref().is_some_and(|x| x.1 == under)).unwrap_or(false));
        with(cx, |s| s.press = Some((k, from.clone(), true)));
        if !again { set_sel(key, &from, &under, cx); }
    }
}

// ─── Dragging blocks within the page to move them ───

/// What a grip drags: the place, the blocks, their Markdown.
pub(super) fn drag_what(key: &str, id: &str, cx: &mut App) -> Option<(String, Vec<String>, String)> {
    Some(if key == "__fmt" {
        // The format bar's grip: the selected text.
        match with(cx, |s| s.float.clone()) {
            Some(Float::Fmt { key, id, r, c, a, b, .. }) => {
                let src = src_of(&key, &id, r, c, cx).unwrap_or_default();
                let (pa, pb) = (doc::src_to_plain_at(&src, a.min(b)), doc::src_to_plain_at(&src, a.max(b)));
                let (_, rest) = doc::split_runs(&doc::src_to_runs(&src), pa);
                let (mid, _) = doc::split_runs(&rest, pb - pa);
                (key, vec![], doc::runs_md(&mid).trim().to_string())
            }
            _ => return None,
        }
    } else if id.is_empty() {
        let sel = selected(key, cx);
        (key.to_string(), sel.iter().map(|b| b.id.clone()).collect(), doc::to_markdown(&sel))
    } else {
        let sel = selected(key, cx);
        if sel.len() > 1 && sel.iter().any(|b| b.id == id) {
            (key.to_string(), sel.iter().map(|b| b.id.clone()).collect(), doc::to_markdown(&sel))
        } else {
            // The block with its children.
            let b = with(cx, |s| ed_mut(s, key, |e| e.blocks.iter().position(|b| b.id == id).map(|i| e.blocks[i..doc::sub_end(&e.blocks, i)].to_vec())).flatten()).unwrap_or_default();
            (key.to_string(), b.iter().map(|b| b.id.clone()).collect(), doc::to_markdown(&b))
        }
    })
}

pub(super) fn label_of(text: &str) -> String { text.lines().find(|l| !l.trim().is_empty()).unwrap_or("").chars().take(60).collect::<String>() }

/// A grip's drag (the shared drag layer's reference, "note": its Markdown):
/// a chat's box or a terminal takes the Markdown as it is; a page of these
/// notes moves the blocks.
pub(crate) fn drag_payload(key: &str, id: &str, cx: &mut App) -> Option<w::RefDrag> {
    let (_, _, text) = drag_what(key, id, cx)?;
    let label = label_of(&text);
    Some(w::RefDrag::new("note", &text, label))
}

/// The drag begins: the blocks in hand (a drop on a page moves them).
pub(super) fn drag_start(key: &str, id: &str, cx: &mut App) {
    let Some((k, ids, text)) = drag_what(key, id, cx) else { return };
    let label = label_of(&text);
    with(cx, |s| { s.drag = Some(Drag { key: k, ids, spot: None }); s.drag_label = label; });
}

/// The place whose blocks are in hand.
pub(crate) fn drag_key(cx: &App) -> Option<String> { cx.try_global::<Handle>().and_then(|h| h.0.read(cx).drag.as_ref().map(|d| d.key.clone())) }

/// A reference from another panel (a file, a task, an idea…) dropped on a
/// page: its text goes in under the block at the pointer (the web's
/// dropText), and a toast says so.
/// Dropped on a page: typed in where the caret was shown (the web's
/// dropText: a space before it after a word, one after it), the caret
/// after it. Off any block's words, nothing goes in.
pub(crate) fn drop_text(key: &str, text: &str, cx: &mut App) {
    let spot = with(cx, |s| s.dspot.take());
    if spot.is_some() { render(key, cx); }
    let Some(sp) = spot.filter(|d| d.key == key) else { return };
    if text.is_empty() { return; }
    let Some(src) = src_of(key, &sp.id, sp.r, sp.c, cx) else { return };
    let code = sp.r < 0 && cur_block(key, &sp.id, cx).is_some_and(|b| b.kind == "code");
    if code {
        let mut at = sp.at.min(src.len());
        while !src.is_char_boundary(at) { at -= 1; }
        let pad = src[..at].chars().last().is_some_and(|c| !c.is_whitespace());
        let ins = format!("{}{text} ", if pad { " " } else { "" });
        put_src(key, &sp.id, sp.r, sp.c, format!("{}{ins}{}", &src[..at], &src[at..]), cx);
        changed(key, cx);
        render(key, cx);
        request_focus(key, &sp.id, sp.r, sp.c, at + ins.len(), at + ins.len(), cx);
    } else {
        let runs = doc::src_to_runs(&src);
        let pa = doc::src_to_plain_at(&src, sp.at);
        let pad = pa > 0 && doc::plain(&runs).chars().nth(pa - 1).is_some_and(|c| !c.is_whitespace());
        let ins = format!("{}{text} ", if pad { " " } else { "" });
        let (l, rt) = doc::split_runs(&runs, pa);
        // Typed as keyboard input: it takes the words' style before it (not a link).
        let st = l.last().map(|r| doc::Sty { href: None, ..r.st.clone() }).unwrap_or_default();
        let n = ins.chars().count();
        let all = doc::norm(l.into_iter().chain(std::iter::once(Run { text: ins, st })).chain(rt).collect());
        rewrite(key, &sp.id, sp.r, sp.c, all, pa + n, pa + n, cx);
    }
    toast(cx, "Added to the note");
}

/// The pointer moved with a block in hand: where it would land (window px).
pub(super) fn drag_move(_x: f32, y: f32, cx: &mut App) {
    let Some(d) = with(cx, |s| s.drag.clone()) else { return };
    let key = d.key.clone();
    let spot = with(cx, |s| idx(s, &key).and_then(|i| {
        let p = &s.places[i];
        let ed = p.ed.as_ref()?;
        if d.ids.is_empty() { return None; }
        // The blocks shown (a folded block's children have no place of their own).
        let hid = doc::hidden(&ed.blocks);
        let order: Vec<(usize, &(String, f32, f32))> = ed.blocks.iter().enumerate().filter(|(k, b)| !hid[*k] && !d.ids.contains(&b.id)).filter_map(|(k, b)| p.boxes.iter().find(|x| x.0 == b.id).map(|x| (k, x))).collect();
        if order.is_empty() { return None; }
        let mut spot = (order[order.len() - 1].0, false, order[order.len() - 1].1 .1 + order[order.len() - 1].1 .2);
        for (k, b) in &order { if y < b.1 + b.2 / 2.0 { spot = (*k, true, b.1); break; } }
        Some(spot)
    }));
    let old = with(cx, |s| idx(s, &key).and_then(|i| s.places[i].drop_y));
    with(cx, |s| {
        if let Some(dd) = s.drag.as_mut() { dd.spot = spot.map(|x| (x.0, x.1)); }
        if let Some(i) = idx(s, &key) { s.places[i].drop_y = spot.map(|x| x.2); }
    });
    if old != spot.map(|x| x.2) { render(&key, cx); }
}

pub(super) fn drag_end(commit: bool, cx: &mut App) {
    let Some(d) = with(cx, |s| s.drag.take()) else { return };
    with(cx, |s| if let Some(i) = idx(s, &d.key) { s.places[i].drop_y = None; });
    render(&d.key, cx);
    if !commit { return; }
    if let Some((k, before)) = d.spot {
        let anchor = with(cx, |s| ed_mut(s, &d.key, |e| e.blocks.get(k).map(|b| b.id.clone())).flatten());
        with(cx, |s| ed_mut(s, &d.key, |e| {
            let moving: Vec<Block> = e.blocks.iter().filter(|b| d.ids.contains(&b.id)).cloned().collect();
            e.blocks.retain(|b| !d.ids.contains(&b.id));
            // After a block: past its children too when it is folded.
            let at = anchor.and_then(|a| e.blocks.iter().position(|b| b.id == a)).map(|i| if before { i } else if e.blocks[i].folded { doc::sub_end(&e.blocks, i) } else { i + 1 }).unwrap_or(e.blocks.len());
            let n = moving.len();
            for (j, b) in moving.into_iter().enumerate() { e.blocks.insert(at + j, b); }
            doc::settle(&mut e.blocks, at, n);
        }));
        changed(&d.key, cx);
        render(&d.key, cx);
    }
    // (A chat's box or a terminal took the Markdown itself: the shared drag layer.)
}
