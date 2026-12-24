//! What floats over a page: the "/" menu, a block's menu, the languages and the
//! format bar.

use super::*;

// ─── Menus ───

pub(super) fn mi(id: &str, k: &str, name: &str, d: &str, check: bool, danger: bool, sep: bool) -> Mi {
    Mi { id: id.into(), k: k.into(), name: name.into(), d: d.into(), check, danger, sep }
}

#[allow(clippy::too_many_arguments)]
pub(super) fn show_menu(x: f32, y: f32, label: &str, items: Vec<Mi>, act: i32, query_on: bool, query: &str, empty: &str, cx: &mut App) {
    with(cx, |s| {
        let m = &mut s.menu;
        m.x = x;
        m.y = y;
        m.label = label.into();
        m.items = items;
        m.act = act;
        if !query_on { m.query.clear(); } else if m.query != query { m.query = query.into(); }
        if !m.query_on && query_on { m.gen_n += 1; }
        m.query_on = query_on;
        m.empty = empty.into();
        m.open = true;
    });
    render_float(cx);
}

pub(super) fn close_float(cx: &mut App) {
    let k = with(cx, |s| { s.menu.open = false; s.menu.query_on = false; s.fmt.open = false; s.fmt.link = false; s.float.take().map(|f| f.key().to_string()) });
    if let Some(k) = k { render(&k, cx); }
}

pub(super) fn close_float_of(key: &str, cx: &mut App) {
    let mine = with(cx, |s| s.float.as_ref().is_some_and(|f| f.key() == key));
    if mine { close_float(cx); }
}

/// The slash menu ("/" typed, or the + button): turn into, or add.
pub(super) fn open_slash(key: &str, id: &str, start: Option<usize>, cx: &mut App) {
    close_float(cx);
    with(cx, |s| { s.float = Some(Float::Slash { key: key.into(), id: id.into(), start, query: String::new() }); s.menu.act = 0; });
    draw_slash(cx);
}

pub(super) fn draw_slash(cx: &mut App) {
    let Some(Float::Slash { query, .. }) = with(cx, |s| s.float.clone()) else { return };
    let items = doc::slash_items(&query);
    with(cx, |s| s.menu_ids = items.iter().map(|t| t.0.to_string()).collect());
    let rows: Vec<Mi> = items.iter().map(|t| mi(t.0, t.1, t.2, t.3, false, false, false)).collect();
    let label = if query.is_empty() { "Turn this into, or add".to_string() } else { format!("Blocks matching \u{201c}{query}\u{201d}") };
    let (x, y) = with(cx, |s| s.caret_xy);
    let line = f32::from(crundi_theme::T::TEXT_15) * rd(cx, scale_of);
    let act = with(cx, |s| s.menu.act).clamp(0, (rows.len() as i32 - 1).max(0));
    show_menu(x, y + line * 1.6 + 6.0, &label, rows, if items.is_empty() { -1 } else { act }, false, "", "No such block", cx);
}

pub(super) fn choose_slash(t: &str, cx: &mut App) {
    let Some(Float::Slash { key, id, start, query }) = with(cx, |s| s.float.clone()) else { return };
    close_float(cx);
    // Drop the "/query" that was typed, then convert (or add below when this block has text).
    if let (Some(st), Some(b)) = (start, cur_block(&key, &id, cx)) {
        let runs = doc::src_to_runs(&b.text);
        let plain: Vec<char> = doc::plain(&runs).chars().collect();
        let cut: Vec<char> = format!("/{query}").chars().collect();
        if plain.len() >= st + cut.len() && plain[st..st + cut.len()] == cut[..] {
            let (l, rest) = doc::split_runs(&runs, st);
            let (_, r) = doc::split_runs(&rest, cut.len());
            set_text(&key, &id, doc::runs_to_src(&doc::norm(l.into_iter().chain(r).collect())), cx);
        }
    }
    let Some(b) = cur_block(&key, &id, cx) else { return };
    let has_text = !doc::src_plain(&b.text).trim().is_empty();
    let target = if has_text && doc::texty(&b.kind) { insert_after(&key, Some(&id), Block::new("p", ""), cx) } else { id.clone() };
    convert(&key, &target, t, false, None, cx);
    if t == "divider" { let n = insert_after(&key, Some(&target), Block::new("p", ""), cx); focus_block(&key, &n, At::Start, cx); }
    else { focus_block(&key, &target, if t == "table" { At::Start } else { At::End }, cx); }
}

/// The grip's menu: Turn into, Move up, Move down, Duplicate, Delete.
pub(super) fn block_menu(key: &str, id: &str, x: f32, y: f32, cx: &mut App) {
    close_float(cx);
    let Some(b) = cur_block(key, id, cx) else { return };
    let mut items = vec![];
    let mut ids = vec![];
    for t in doc::TYPES.iter().filter(|t| t.0 != b.kind) { items.push(mi(t.0, t.1, t.2, "", false, false, false)); ids.push(format!("to:{}", t.0)); }
    items.push(mi("up", "\u{2191}", "Move up", "", false, false, true)); ids.push("up".into());
    items.push(mi("down", "\u{2193}", "Move down", "", false, false, false)); ids.push("down".into());
    items.push(mi("dup", "\u{2398}", "Duplicate", "", false, false, false)); ids.push("dup".into());
    items.push(mi("del", "\u{2715}", "Delete", "", false, true, false)); ids.push("del".into());
    with(cx, |s| { s.float = Some(Float::Block { key: key.into(), id: id.into() }); s.menu_ids = ids; });
    show_menu(x, y, "Turn into", items, -1, false, "", "", cx);
}

pub(super) fn block_menu_do(key: &str, id: &str, what: &str, cx: &mut App) {
    if let Some(t) = what.strip_prefix("to:") { convert(key, id, t, false, None, cx); focus_block(key, id, At::End, cx); return; }
    match what {
        "up" | "down" => {
            // With its children (doc::move_unit).
            if let Some(i) = pos_of(key, id, cx) { move_range(key, i, i, what == "up", cx); }
        }
        "dup" => {
            let Some(i) = pos_of(key, id, cx) else { return };
            if let Some(n) = dup_range(key, i, i, cx).first() { focus_block(key, n, At::End, cx); }
        }
        "del" => {
            let (prev, next) = with(cx, |s| ed_mut(s, key, |e| {
                // Focus goes to the block shown above, or the one after its children.
                let i = e.blocks.iter().position(|b| b.id == id)?;
                let end = doc::sub_end(&e.blocks, i);
                Some((doc::shown_before(&e.blocks, i).map(|j| e.blocks[j].clone()), e.blocks.get(end).cloned()))
            }).flatten()).unwrap_or((None, None));
            with(cx, |s| ed_mut(s, key, |e| remove_unit(e, id)));
            changed(key, cx);
            render(key, cx);
            if let Some(p) = prev.or(next) { focus_block(key, &p.id, At::End, cx); }
        }
        _ => {}
    }
}

pub(super) fn menu_pick(i: i32, cx: &mut App) {
    let f = with(cx, |s| s.float.clone());
    let id = with(cx, |s| s.menu_ids.get(i.max(0) as usize).cloned());
    let Some(id) = id else { return };
    match f {
        Some(Float::Slash { .. }) => choose_slash(&id, cx),
        Some(Float::Block { key, id: bid }) => { close_float(cx); block_menu_do(&key, &bid, &id, cx); }
        Some(Float::Lang { key, id: bid, .. }) => {
            close_float(cx);
            edit_block(&key, &bid, cx, |b| b.lang = if id == "plain" { String::new() } else { id.clone() });
            focus_block(&key, &bid, At::End, cx);
        }
        Some(Float::Item { id: pid }) => {
            close_float(cx);
            if id == "trash" {
                let p = rd(cx, |s| s.tab.project.clone());
                trash_page(&p, &pid, cx);
            }
        }
        _ => close_float(cx),
    }
}

pub(super) fn menu_query(q: &str, cx: &mut App) {
    if let Some(Float::Lang { key, id, .. }) = with(cx, |s| s.float.clone()) {
        with(cx, |s| { s.float = Some(Float::Lang { key, id, query: q.to_string() }); s.menu.query = q.to_string(); });
        draw_lang(-1.0, 0.0, cx);
    }
}

pub(super) fn menu_key(name: &str, cx: &mut App) -> bool {
    let n = with(cx, |s| s.menu_ids.len()) as i32;
    let act = with(cx, |s| s.menu.act);
    match name {
        "down" => { with(cx, |s| s.menu.act = (act + 1).min(n - 1).max(0)); render_float(cx); true }
        "up" => { with(cx, |s| s.menu.act = (act - 1).max(0)); render_float(cx); true }
        "enter" | "tab" => { if n > 0 { menu_pick(act.max(0), cx); } true }
        "escape" => {
            let f = with(cx, |s| s.float.clone());
            close_float(cx);
            if let Some(Float::Lang { key, id, .. }) = f { focus_block(&key, &id, At::End, cx); }
            true
        }
        _ => false,
    }
}

// ─── The format bar ───

/// The caret or selection moved in a block (x, y: the caret, window px).
#[allow(clippy::too_many_arguments)]
/// `span`: the selection's start (x, y) and its end's x, when laid out.
pub(super) fn sel_moved(key: &str, id: &str, a: i32, c: i32, x: f32, y: f32, span: Option<(f32, f32, f32)>, cx: &mut App) {
    with(cx, |s| s.caret_xy = (x, y));
    let (a, c) = (a.max(0) as usize, c.max(0) as usize);
    let (r, cc) = with(cx, |s| ed_mut(s, key, |e| if cur_block_kind(e, id) == "table" { (e.cell.0 as i32, e.cell.1 as i32) } else { (-1, -1) }).unwrap_or((-1, -1)));
    let kind = cur_block(key, id, cx).map(|b| b.kind).unwrap_or_default();
    if kind == "code" { return; }
    let fl = with(cx, |s| s.float.clone());
    if a != c {
        // Over the selection's middle, its top (the web's showFormatBar).
        if !matches!(fl, Some(Float::Fmt { link: true, .. })) {
            // The bar's place is known before it opens, so its first frame is there.
            with(cx, |s| {
                let (mx, my) = match span { Some((sx, sy, ex)) => ((sx + ex) / 2., sy), None => { let (ax, ay) = s.sel_anchor; ((ax + x) / 2., ay.min(y)) } };
                s.caret_xy = (mx, my); s.fmt.x = mx; s.fmt.y = my;
            });
            open_fmt(key, id, r, cc, a, c, false, cx);
            with(cx, |s| s.caret_xy = (x, y));
        }
    } else {
        with(cx, |s| s.sel_anchor = (x, y));
        if matches!(fl, Some(Float::Fmt { link: false, .. })) { close_float(cx); }
    }
}

pub(super) fn cur_block_kind(e: &Ed, id: &str) -> String { block_of(e, id).map(|(_, b)| b.kind.clone()).unwrap_or_default() }

#[allow(clippy::too_many_arguments)]
pub(super) fn open_fmt(key: &str, id: &str, r: i32, c: i32, a: usize, b: usize, link: bool, cx: &mut App) {
    let keep_menu = matches!(with(cx, |s| s.float.clone()), Some(Float::Fmt { .. }));
    if !keep_menu { close_float(cx); }
    with(cx, |s| s.float = Some(Float::Fmt { key: key.into(), id: id.into(), r, c, a, b, link }));
    let href = src_of(key, id, r, c, cx).map(|src| { let (pa, pb) = (doc::src_to_plain_at(&src, a.min(b)), doc::src_to_plain_at(&src, a.max(b))); doc::link_at(&doc::src_to_runs(&src), pa, pb) }).unwrap_or_default();
    with(cx, |s| {
        let (x, y) = s.caret_xy;
        let f = &mut s.fmt;
        if !f.open { f.x = x; f.y = y; }
        f.link = link;
        f.link_value = href.clone();
        f.has_link = !href.is_empty();
        f.gen_n += 1;
        f.open = true;
    });
    render(key, cx);
}

pub(super) fn fmt_act(a: &str, cx: &mut App) {
    let Some(Float::Fmt { key, id, r, c, a: sa, b: sb, .. }) = with(cx, |s| s.float.clone()) else { return };
    let m = match a { "bold" => Some(Mark::B), "italic" => Some(Mark::I), "underline" => Some(Mark::U), "strike" => Some(Mark::S), "code" => Some(Mark::Code), _ => None };
    if let Some(m) = m { mark(&key, &id, r, c, sa, sb, m, cx); return; }
    match a {
        "link" => open_fmt(&key, &id, r, c, sa, sb, true, cx),
        "copy" => {
            let src = src_of(&key, &id, r, c, cx).unwrap_or_default();
            let (pa, pb) = (doc::src_to_plain_at(&src, sa.min(sb)), doc::src_to_plain_at(&src, sa.max(sb)));
            let (_, rest) = doc::split_runs(&doc::src_to_runs(&src), pa);
            let (mid, _) = doc::split_runs(&rest, pb - pa);
            copy_md(doc::runs_md(&mid).trim(), cx);
        }
        "all" => select_all(&key, cx),
        _ => {}
    }
}

pub(super) fn link_apply(url: &str, cx: &mut App) {
    let Some(Float::Fmt { key, id, r, c, a, b, .. }) = with(cx, |s| s.float.clone()) else { return };
    close_float(cx);
    let Some(src) = src_of(&key, &id, r, c, cx) else { return };
    let (pa, pb) = (doc::src_to_plain_at(&src, a.min(b)), doc::src_to_plain_at(&src, a.max(b)));
    let runs = doc::src_to_runs(&src);
    let href = (!url.trim().is_empty()).then(|| doc::fix_url(url));
    // A collapsed caret inside a link: the whole link.
    let (pa, pb) = if pa == pb { link_span(&runs, pa).unwrap_or((pa, pb)) } else { (pa, pb) };
    if pa == pb { request_focus(&key, &id, r, c, a, b, cx); return; }
    rewrite(&key, &id, r, c, doc::link(&runs, pa, pb, href), pa, pb, cx);
}

pub(super) fn link_cancel(cx: &mut App) {
    let f = with(cx, |s| s.float.clone());
    close_float(cx);
    if let Some(Float::Fmt { key, id, r, c, a, b, .. }) = f { request_focus(&key, &id, r, c, a, b, cx); }
}

pub(super) fn link_span(runs: &[Run], at: usize) -> Option<(usize, usize)> {
    let mut k = 0;
    for r in runs {
        let n = r.text.chars().count();
        if r.st.href.is_some() && at >= k && at <= k + n { return Some((k, k + n)); }
        k += n;
    }
    None
}

pub(super) fn open_link(u: &str, cx: &mut App) {
    if !(u.starts_with("http://") || u.starts_with("https://") || u.starts_with("mailto:")) { return; }
    if std::env::var_os("CRUNDI_TEST_PORT").is_some() { return; }
    cx.open_url(u);
}
