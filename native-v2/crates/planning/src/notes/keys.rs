//! The keys: in a block's words, a cell, a divider, the title and the
//! selected blocks.

use super::*;

pub(super) fn title_key(key: &str, name: &str, cx: &mut App) -> bool {
    match name {
        // Into the first block, at its start (the web's title keys).
        "enter" | "down" => {
            if let Some(id) = with(cx, |s| ed_mut(s, key, |e| e.blocks.first().map(|b| b.id.clone())).flatten()) { focus_block(key, &id, At::Start, cx); }
            true
        }
        "ctrl-a" => { hint_select_all(cx); false }
        "ctrl-shift-a" => { select_all(key, cx); true }
        _ => false,
    }
}

#[allow(clippy::too_many_arguments)]
pub(super) fn text_key(key: &str, id: &str, name: &str, anchor: i32, caret: i32, first: bool, last: bool, cx: &mut App) -> bool {
    // The slash menu takes its keys first.
    if let Some(Float::Slash { key: k, id: bid, .. }) = with(cx, |s| s.float.clone()) {
        if k == key && bid == id && matches!(name, "up" | "down" | "enter" | "tab" | "escape") { return menu_key(name, cx); }
    }
    let Some(b) = cur_block(key, id, cx) else { return false };
    let (a, c) = (anchor.max(0) as usize, caret.max(0) as usize);
    let collapsed = a == c;
    match name {
        "ctrl-shift-a" => { select_all(key, cx); return true; }
        "ctrl-a" => { if b.kind != "code" { hint_select_all(cx); } return false; }
        _ => {}
    }
    if let Some(h) = block_key(key, id, -1, -1, name, a, c, cx) { return h; }
    let (prev, next) = neighbours(key, id, cx);
    if b.kind == "code" {
        return match name {
            "tab" | "shift-tab" => {
                if let Some(e) = doc::code_shift(&b.text, a.min(c), a.max(c), name == "shift-tab") {
                    set_text(key, id, e.apply(&b.text), cx);
                    changed(key, cx);
                    render(key, cx);
                    request_focus(key, id, -1, -1, e.sel.0, e.sel.1, cx);
                }
                true
            }
            "shift-enter" | "ctrl-enter" => { let n = insert_after(key, Some(id), Block::new("p", ""), cx); focus_block(key, &n, At::Start, cx); true }
            "backspace" if b.text.is_empty() => { convert(key, id, "p", false, None, cx); focus_block(key, id, At::Start, cx); true }
            "up" if first && collapsed => { if let Some(p) = prev { focus_block(key, &p.id, At::End, cx); true } else { false } }
            "down" if last && collapsed => {
                match next { Some(n) => focus_block(key, &n.id, At::Start, cx), None => { let n = insert_after(key, Some(id), Block::new("p", ""), cx); focus_block(key, &n, At::Start, cx); } }
                true
            }
            "shift-up" if first && collapsed && prev.is_some() => { set_sel(key, id, &prev.unwrap().id, cx); true }
            "shift-down" if last && collapsed && next.is_some() => { set_sel(key, id, &next.unwrap().id, cx); true }
            _ => false,
        };
    }
    match name {
        "shift-up" if first && collapsed && prev.is_some() => { set_sel(key, id, &prev.unwrap().id, cx); true }
        "shift-down" if last && collapsed && next.is_some() => { set_sel(key, id, &next.unwrap().id, cx); true }
        "ctrl-b" => { mark(key, id, -1, -1, a, c, Mark::B, cx); true }
        "ctrl-i" => { mark(key, id, -1, -1, a, c, Mark::I, cx); true }
        "ctrl-u" => { mark(key, id, -1, -1, a, c, Mark::U, cx); true }
        "ctrl-e" => { mark(key, id, -1, -1, a, c, Mark::Code, cx); true }
        "ctrl-shift-s" => { mark(key, id, -1, -1, a, c, Mark::S, cx); true }
        "ctrl-k" => { open_fmt(key, id, -1, -1, a, c, true, cx); true }
        "ctrl-v" => paste(key, id, -1, -1, a, c, cx),
        "tab" | "shift-tab" if doc::nesty(&b.kind) => { close_float(cx); nest(key, id, name == "shift-tab", cx); true }
        // Elsewhere Tab types no tab into the words (the web's leaves the line).
        "tab" | "shift-tab" => true,
        "enter" => {
            close_float(cx);
            if doc::nesty(&b.kind) && b.level > 0 && doc::src_plain(&b.text).trim().is_empty() {
                // An empty nested block steps out one level (its children with it).
                nest(key, id, true, cx);
                return true;
            }
            if doc::listy(&b.kind) && doc::src_plain(&b.text).trim().is_empty() {
                // An empty list item ends the list.
                convert(key, id, "p", false, None, cx);
                focus_block(key, id, At::Start, cx);
                return true;
            }
            let runs = doc::src_to_runs(&b.text);
            let (lo, hi) = (doc::src_to_plain_at(&b.text, a.min(c)), doc::src_to_plain_at(&b.text, a.max(c)));
            let (left, rest) = doc::split_runs(&runs, lo);
            let (_, right) = doc::split_runs(&rest, hi - lo);
            set_text(key, id, doc::runs_to_src(&left), cx);
            let kind = if doc::listy(&b.kind) { b.kind.as_str() } else { "p" };
            // A list goes on at the same level; under a parent, first among
            // its children; after a folded block, past its children.
            let nb = Block { id: doc::gen_id(), kind: kind.into(), text: doc::runs_to_src(&right), ..Default::default() };
            let n = insert_below(key, id, nb, cx);
            focus_block(key, &n, At::Start, cx);
            true
        }
        "backspace" if collapsed && c == 0 => {
            // At the start of a nested paragraph: one level out first.
            if b.kind == "p" && b.level > 0 { nest(key, id, true, cx); return true; }
            if b.kind != "p" { convert(key, id, "p", false, None, cx); focus_block(key, id, At::Start, cx); return true; }
            let Some(p) = prev else { return false };
            if p.kind == "divider" { with(cx, |s| ed_mut(s, key, |e| remove_block(e, &p.id))); changed(key, cx); render(key, cx); return true; }
            if doc::texty(&p.kind) {
                let len = doc::src_plain(&p.text).chars().count();
                let joined = doc::norm(doc::src_to_runs(&p.text).into_iter().chain(doc::src_to_runs(&b.text)).collect());
                set_text(key, &p.id, doc::runs_to_src(&joined), cx);
                with(cx, |s| ed_mut(s, key, |e| remove_block(e, id)));
                changed(key, cx);
                render(key, cx);
                focus_block(key, &p.id, At::Plain(len), cx);
            } else if doc::src_plain(&b.text).is_empty() {
                with(cx, |s| ed_mut(s, key, |e| remove_block(e, id)));
                changed(key, cx);
                render(key, cx);
                focus_block(key, &p.id, At::End, cx);
            } else {
                focus_block(key, &p.id, At::End, cx);
            }
            true
        }
        "delete" if collapsed && c >= b.text.len() => {
            let Some(n) = next.filter(|n| doc::texty(&n.kind)) else { return false };
            let len = doc::src_plain(&b.text).chars().count();
            let joined = doc::norm(doc::src_to_runs(&b.text).into_iter().chain(doc::src_to_runs(&n.text)).collect());
            set_text(key, id, doc::runs_to_src(&joined), cx);
            with(cx, |s| ed_mut(s, key, |e| remove_block(e, &n.id)));
            changed(key, cx);
            render(key, cx);
            focus_block(key, id, At::Plain(len), cx);
            true
        }
        "up" if first => { if let Some(p) = prev { focus_block(key, &p.id, At::End, cx); true } else { false } }
        "down" if last => { if let Some(n) = next { focus_block(key, &n.id, At::Start, cx); true } else { false } }
        "escape" => { close_float(cx); false }
        _ => false,
    }
}

// ─── Block keys (the owner's: Alt+Up/Down, Ctrl+D, Ctrl+Shift+K, Tab) ───

/// Blocks lo..=hi one place up or down (Alt+Up / Alt+Down): the block past
/// the range moves to its other side. False at the page's edge.
pub(super) fn move_range(key: &str, lo: usize, hi: usize, up: bool, cx: &mut App) -> bool {
    // The blocks go with their children (doc::move_unit).
    let ok = with(cx, |s| ed_mut(s, key, |e| doc::move_unit(&mut e.blocks, lo, hi, up).is_some()).unwrap_or(false));
    if ok { changed(key, cx); render(key, cx); }
    ok
}

/// Copies of blocks lo..=hi after them (Ctrl+D); the copies' ids.
pub(super) fn dup_range(key: &str, lo: usize, hi: usize, cx: &mut App) -> Vec<String> {
    let ids = with(cx, |s| ed_mut(s, key, |e| {
        if hi >= e.blocks.len() || lo > hi { return vec![]; }
        // Their children are copied with them.
        let hi = doc::with_kids(&e.blocks, lo, hi);
        let copies: Vec<Block> = e.blocks[lo..=hi].iter().map(|b| Block { id: doc::gen_id(), ..b.clone() }).collect();
        let ids = copies.iter().map(|b| b.id.clone()).collect();
        for (k, b) in copies.into_iter().enumerate() { e.blocks.insert(hi + 1 + k, b); }
        ids
    }).unwrap_or_default());
    if !ids.is_empty() { changed(key, cx); render(key, cx); }
    ids
}

pub(super) fn pos_of(key: &str, id: &str, cx: &mut App) -> Option<usize> { with(cx, |s| ed_mut(s, key, |e| e.blocks.iter().position(|b| b.id == id)).flatten()) }

/// The keys every block takes, whatever its kind, with the caret in it
/// (r, c: its cell; a, b: the caret, as source offsets): moved, duplicated
/// (the caret into the copy, at the same place), deleted.
#[allow(clippy::too_many_arguments)]
pub(super) fn block_key(key: &str, id: &str, r: i32, c: i32, name: &str, a: usize, b: usize, cx: &mut App) -> Option<bool> {
    match name {
        "alt-up" | "alt-down" => {
            let i = pos_of(key, id, cx)?;
            close_float(cx);
            if move_range(key, i, i, name == "alt-up", cx) { request_focus(key, id, r, c, a, b, cx); }
            Some(true)
        }
        "ctrl-d" => {
            let i = pos_of(key, id, cx)?;
            close_float(cx);
            if let Some(n) = dup_range(key, i, i, cx).first() { request_focus(key, n, r, c, a, b, cx); }
            Some(true)
        }
        "ctrl-shift-k" => { close_float(cx); block_menu_do(key, id, "del", cx); Some(true) }
        _ => None,
    }
}

/// Tab / Shift+Tab on a paragraph or list item: it and its children one
/// level deeper (at most one below the block shown above it, when that
/// nests) or one level out (doc::nest_at).
pub(super) fn nest(key: &str, id: &str, out: bool, cx: &mut App) {
    let ok = with(cx, |s| ed_mut(s, key, |e| e.blocks.iter().position(|b| b.id == id).is_some_and(|i| doc::nest_at(&mut e.blocks, i, out))).unwrap_or(false));
    if ok { changed(key, cx); render(key, cx); }
}

pub(super) fn divider_key(key: &str, id: &str, name: &str, cx: &mut App) -> bool {
    if let Some(h) = block_key(key, id, -1, -1, name, 0, 0, cx) { return h; }
    let (prev, next) = neighbours(key, id, cx);
    match name {
        "backspace" | "delete" => {
            with(cx, |s| ed_mut(s, key, |e| remove_block(e, id)));
            changed(key, cx);
            render(key, cx);
            if let Some(p) = prev.or(next) { focus_block(key, &p.id, At::End, cx); }
            true
        }
        "enter" => { let n = insert_after(key, Some(id), Block::new("p", ""), cx); focus_block(key, &n, At::Start, cx); true }
        "up" => { if let Some(p) = prev { focus_block(key, &p.id, At::End, cx); true } else { false } }
        "down" => { if let Some(n) = next { focus_block(key, &n.id, At::Start, cx); true } else { false } }
        "ctrl-shift-a" => { select_all(key, cx); true }
        _ => false,
    }
}

pub(super) fn focused(key: &str, id: &str, r: i32, c: i32, cx: &mut App) {
    let pressing = with(cx, |s| s.press.is_some());
    with(cx, |s| ed_mut(s, key, |e| {
        e.focus = Some(id.to_string());
        if r >= 0 { e.cell = (r as usize, c as usize); }
        // Back to typing in a block ends a block selection.
        if e.sel.is_some() && !pressing && id != "__sel" { e.sel = None; }
    }));
    let is_table = cur_block(key, id, cx).is_some_and(|b| b.kind == "table");
    with(cx, |s| if let Some(i) = idx(s, key) { s.places[i].focus_n += 1; s.places[i].cur_id = if is_table { id.to_string() } else { String::new() }; });
    render(key, cx);
}

pub(super) fn blur(key: &str, id: &str, cx: &mut App) {
    let close = matches!(&with(cx, |s| s.float.clone()), Some(Float::Fmt { key: k, id: i, link: false, .. }) if k == key && i == id);
    if close { close_float(cx); }
    // The table's buttons go with its focus (a press on them keeps it; a
    // move to another of its cells sets it again).
    let n = with(cx, |s| idx(s, key).map(|i| s.places[i].focus_n)).unwrap_or(0);
    let (k, i) = (key.to_string(), id.to_string());
    after(cx, 200, move |cx| {
        let gone = with(cx, |s| idx(s, &k).map(|x| { let p = &mut s.places[x]; if p.focus_n == n && p.cur_id == i { p.cur_id.clear(); true } else { false } }).unwrap_or(false));
        if gone { render(&k, cx); }
    });
}

#[allow(clippy::too_many_arguments)]
pub(super) fn cell_key(key: &str, id: &str, r: i32, c: i32, name: &str, a: i32, cc: i32, cx: &mut App) -> bool {
    let Some(b) = cur_block(key, id, cx) else { return false };
    let (ru, cu) = (r.max(0) as usize, c.max(0) as usize);
    let cols = b.rows.first().map(|x| x.len()).unwrap_or(1);
    let (a, cc) = (a.max(0) as usize, cc.max(0) as usize);
    if let Some(h) = block_key(key, id, r, c, name, a, cc, cx) { return h; }
    match name {
        "tab" | "shift-tab" => {
            let flat = ru * cols + cu;
            if name == "tab" {
                if flat + 1 >= b.rows.len() * cols { table_act(key, id, "add-row", cx); return true; }
                let n = flat + 1;
                focus_cell_end(key, id, n / cols, n % cols, cx);
            } else if flat > 0 {
                let n = flat - 1;
                focus_cell_end(key, id, n / cols, n % cols, cx);
            }
            true
        }
        "enter" => {
            if ru + 1 < b.rows.len() { focus_cell_end(key, id, ru + 1, cu, cx); } else { let n = insert_after(key, Some(id), Block::new("p", ""), cx); focus_block(key, &n, At::Start, cx); }
            true
        }
        "ctrl-b" => { mark(key, id, r, c, a, cc, Mark::B, cx); true }
        "ctrl-i" => { mark(key, id, r, c, a, cc, Mark::I, cx); true }
        "ctrl-u" => { mark(key, id, r, c, a, cc, Mark::U, cx); true }
        "ctrl-e" => { mark(key, id, r, c, a, cc, Mark::Code, cx); true }
        "ctrl-shift-s" => { mark(key, id, r, c, a, cc, Mark::S, cx); true }
        "ctrl-k" => { open_fmt(key, id, r, c, a, cc, true, cx); true }
        "ctrl-v" => paste(key, id, r, c, a, cc, cx),
        "ctrl-shift-a" => { select_all(key, cx); true }
        _ => false,
    }
}

/// Keys while blocks are selected.
pub(super) fn sel_key(key: &str, name: &str, cx: &mut App) -> bool {
    let Some((sa, sf)) = with(cx, |s| ed_mut(s, key, |e| e.sel.clone()).flatten()) else { return false };
    let ids: Vec<String> = with(cx, |s| ed_mut(s, key, |e| { let hid = doc::hidden(&e.blocks); e.blocks.iter().enumerate().filter(|(k, _)| !hid[*k]).map(|(_, b)| b.id.clone()).collect() }).unwrap_or_default());
    match name {
        "escape" => { clear_sel(key, cx); focus_block(key, &sf, At::End, cx); true }
        "backspace" | "delete" => { delete_selected(key, cx); true }
        "ctrl-c" => { copy_md(&doc::to_markdown(&selected(key, cx)), cx); true }
        "ctrl-a" | "ctrl-shift-a" => { select_all(key, cx); true }
        "ctrl-shift-k" => { delete_selected(key, cx); true }
        "alt-up" | "alt-down" => {
            // The selection moves as one, and stays selected.
            if let Some((lo, hi)) = with(cx, |s| ed_mut(s, key, |e| sel_range(e)).flatten()) { move_range(key, lo, hi, name == "alt-up", cx); }
            true
        }
        "ctrl-d" => {
            // The copies, after the selection, are selected.
            if let Some((lo, hi)) = with(cx, |s| ed_mut(s, key, |e| sel_range(e)).flatten()) {
                let n = dup_range(key, lo, hi, cx);
                if let (Some(f), Some(l)) = (n.first(), n.last()) { set_sel(key, f, l, cx); }
            }
            true
        }
        "shift-up" | "shift-down" => {
            let k = ids.iter().position(|i| *i == sf).unwrap_or(0) as i64 + if name == "shift-up" { -1 } else { 1 };
            if k >= 0 && (k as usize) < ids.len() { set_sel(key, &sa, &ids[k as usize], cx); }
            true
        }
        "up" | "down" => {
            let sel = selected(key, cx);
            let t = if name == "up" { sel.first() } else { sel.last() }.map(|b| b.id.clone());
            clear_sel(key, cx);
            if let Some(t) = t { focus_block(key, &t, if name == "up" { At::Start } else { At::End }, cx); }
            true
        }
        "enter" => { clear_sel(key, cx); focus_block(key, &sf, At::End, cx); true }
        _ => false,
    }
}
