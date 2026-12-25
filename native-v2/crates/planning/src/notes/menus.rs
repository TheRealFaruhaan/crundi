//! What floats over a page: the "/" menu, a block's menu, the languages and the
//! format bar.

use super::*;
use crundi_theme::IconName as I;

// ─── The "/" menu and the languages (drawn here: float_view.rs) ───

pub(super) fn show_menu(x: f32, y: f32, label: &str, items: Vec<Mi>, act: i32, query: Option<&str>, empty: String, cx: &mut App) {
    with(cx, |s| {
        s.menu_ids = items.iter().map(|i| i.id.clone()).collect();
        let m = &mut s.menu;
        m.x = x;
        m.y = y;
        m.label = label.into();
        m.items = items;
        m.act = act;
        m.query = query.unwrap_or("").into();
        if !m.query_on && query.is_some() { m.gen_n += 1; }
        m.query_on = query.is_some();
        m.empty = empty;
        m.open = true;
    });
    render_float(cx);
}

/// Whatever floats over a page goes (a menu of the shared kind too).
pub(super) fn close_float(cx: &mut App) {
    let f = with(cx, |s| { s.menu.open = false; s.menu.query_on = false; s.fmt.open = false; s.fmt.link = false; s.float.take() });
    let Some(f) = f else { return };
    if matches!(f, Float::Block { .. }) { cx.defer(|cx| if let Some(w) = cx.active_window() { let _ = w.update(cx, |_, window, cx| w::menu_close(window, cx)); }); }
    render(f.key(), cx);
}

pub(super) fn close_float_of(key: &str, cx: &mut App) {
    let mine = with(cx, |s| s.float.as_ref().is_some_and(|f| f.key() == key));
    if mine { close_float(cx); }
}

fn nothing(q: &str) -> String { format!("Nothing matches \u{201c}{q}\u{201d}") }

/// The slash menu ("/" typed, or the + button): turn into, or add.
pub(super) fn open_slash(key: &str, id: &str, start: Option<usize>, cx: &mut App) {
    close_float(cx);
    with(cx, |s| { s.float = Some(Float::Slash { key: key.into(), id: id.into(), start, query: String::new() }); s.menu.act = 0; });
    draw_slash(cx);
}

pub(super) fn draw_slash(cx: &mut App) {
    let Some(Float::Slash { query, .. }) = with(cx, |s| s.float.clone()) else { return };
    let rows: Vec<Mi> = doc::slash_items(&query).iter().map(|t| Mi { id: t.0.into(), name: t.2.into(), d: t.3.into(), check: false }).collect();
    let label = if query.is_empty() { "Turn this into, or add".to_string() } else { format!("Blocks matching \u{201c}{query}\u{201d}") };
    let (x, y) = with(cx, |s| s.caret_xy);
    let line = f32::from(sizes::TEXT) * sizes::LH_TEXT * rd(cx, scale_of);
    let act = with(cx, |s| s.menu.act).min(rows.len() as i32 - 1);
    show_menu(x, y + line + sizes::MENU_GAP, &label, rows, act, None, nothing(&query), cx);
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

// ─── The block's menu, the page's, a row's (the shared menu) ───

/// The icon of a kind of block in a menu (the kit's set has none for a
/// heading, a numbered list, a quote or a table: the nearest it has).
fn kind_icon(t: &str) -> I {
    // (The web's TYPES icons: the headings have none, so "type".)
    match t { "todo" => I::SquareCheck, "bullet" => I::List, "number" => I::ListOrdered, "quote" => I::Quote, "code" => I::CodeXml, "table" => I::Table, "divider" => I::Minus, _ => I::Type }
}

/// The project's chats, for "Send to a chat": each one's id, name, and whether it is parked
/// (it takes no words until it is resumed, as with a drop).
fn chats(p: &str, cx: &App) -> Vec<(String, String, bool)> {
    let panes = |t: &&Value| match jstr(t, "kind").as_str() { "ui" => true, "parked" => t.get("paneKind").and_then(|k| k.as_str()).unwrap_or("ui") == "ui", _ => false };
    crundi_shell::stores(cx).projects.read(cx).terminals.iter().filter(panes).filter(|t| jstr(t, "project").eq_ignore_ascii_case(p))
        .map(|t| (jstr(t, "id"), { let n = jstr(t, "title"); if n.trim().is_empty() { "Chat".into() } else { n } }, jstr(t, "kind") == "parked")).collect()
}

/// What can be done with a block, from its grip.
pub(super) fn block_rows(key: &str, id: &str, cx: &mut App) -> Vec<w::MenuRow> {
    use w::MenuRow as M;
    let Some(b) = cur_block(key, id, cx) else { return vec![] };
    let ctrl = |k: &str| format!("{}+{k}", if cfg!(target_os = "macos") { "Cmd" } else { "Ctrl" });
    let mut rows = vec![M::title("Block")];
    for t in doc::TYPES.iter().filter(|t| t.0 != b.kind) {
        let mut name = t.2.to_string();
        name[..1].make_ascii_lowercase();
        rows.push(M::item(format!("to:{}", t.0), format!("Turn into {name}")).icon(kind_icon(t.0)));
    }
    rows.push(M::item("up", "Move up").icon(I::ArrowUp).key("Alt+\u{2191}").sep());
    rows.push(M::item("down", "Move down").icon(I::ArrowDown).key("Alt+\u{2193}"));
    if doc::nesty(&b.kind) {
        // (Tried on a copy: a greyed one says why.)
        let can_in = with(cx, |s| ed_mut(s, key, |e| { let mut bs = e.blocks.clone(); bs.iter().position(|x| x.id == id).is_some_and(|i| doc::nest_at(&mut bs, i, false)) }).unwrap_or(false));
        let (inn, out) = (M::item("in", "Indent").icon(I::ListIndentIncrease).key("Tab"), M::item("out", "Outdent").icon(I::ListIndentDecrease).key("Shift+Tab"));
        rows.push(if can_in { inn } else { w::cannot(inn, "Nothing above it to go under") });
        rows.push(if b.level > 0 { out } else { w::cannot(out, "It is not nested") });
    }
    rows.push(M::item("dup", "Duplicate").icon(I::Copy).key(ctrl("D")));
    rows.push(M::item("copy", "Copy as Markdown").icon(I::Clipboard));
    let p = rd(cx, |s| if key.is_empty() { s.tab.project.clone() } else { idx(s, key).map(|i| s.places[i].project.clone()).unwrap_or_default() });
    let (send, list) = (M::item("send", "Send to a chat").icon(I::Send), chats(&p, cx));
    rows.push(if list.is_empty() { w::cannot(send, "This project has no chat open") } else {
        send.more([M::title("Send to a chat"), M::note("It goes into the chat's message box, to send from there.")].into_iter()
            .chain(list.into_iter().map(|(id, name, parked)| { let r = M::item(format!("chat:{id}"), name).icon(I::MessageSquare); if parked { w::cannot(r, "Resume this pane first") } else { r } })).collect())
    });
    rows.push(M::item("del", "Delete").icon(I::Trash).danger().key(ctrl("Shift+K")).sep());
    rows
}

/// The grip's menu. Its block's handles stay while it is open.
pub(super) fn block_menu(key: &str, id: &str, at: w::Placement, keyboard: bool, cx: &mut App) {
    close_float(cx);
    let rows = block_rows(key, id, cx);
    if rows.is_empty() { return; }
    let (k, i) = (key.to_string(), id.to_string());
    with(cx, |s| s.float = Some(Float::Block { key: k.clone(), id: i.clone() }));
    render(key, cx);
    let (kc, ic) = (k.clone(), i.clone());
    // (After what closed the last menu, which is on its way.)
    cx.defer(move |cx| w::open_menu(cx, at, rows, w::MenuOpts { keyboard, closed: Some(Rc::new(move |_, cx| {
        if with(cx, |s| s.float.take_if(|f| matches!(f, Float::Block { key, id } if *key == kc && *id == ic)).is_some()) { render(&kc, cx); }
    })), ..Default::default() }, move |what, window, cx| match what.strip_prefix("chat:") {
        Some(chat) => send_block(&k, &i, chat, window, cx),
        None => block_menu_do(&k, &i, &what, cx),
    }));
}

/// The block (its children with it) as Markdown into a chat's message box: the
/// workbench shows that chat, and nothing is sent.
fn send_block(key: &str, id: &str, chat: &str, window: &mut Window, cx: &mut App) {
    let Some((_, _, md)) = drag_what(key, id, cx) else { return };
    send_md(md, chat, window, cx);
}

/// The selected blocks as Markdown into a chat's message box, the chat chosen
/// from a menu under the selection bar's send button (the web's .nt-selbar).
pub(super) fn send_sel(key: &str, at: w::Placement, keyboard: bool, cx: &mut App) {
    match sel_send_rows(key, cx) {
        Err(why) => util::toast(cx, why, w::Toast::Info),
        Ok((md, rows)) => w::open_menu(cx, at, rows, w::MenuOpts { keyboard, ..Default::default() }, move |what, window, cx| if let Some(chat) = what.strip_prefix("chat:") { send_md(md.clone(), chat, window, cx); }),
    }
}

/// The selection's Markdown and the chats to send it to, or why there is nothing to choose.
pub(super) fn sel_send_rows(key: &str, cx: &mut App) -> Result<(String, Vec<w::MenuRow>), &'static str> {
    use w::MenuRow as M;
    let md = doc::to_markdown(&selected(key, cx));
    if md.trim().is_empty() { return Err("Nothing to send: it is empty"); }
    let p = rd(cx, |s| if key.is_empty() { s.tab.project.clone() } else { idx(s, key).map(|i| s.places[i].project.clone()).unwrap_or_default() });
    let list = chats(&p, cx);
    if list.is_empty() { return Err("This project has no chat open"); }
    Ok((md, [M::title("Send to a chat"), M::note("It goes into the chat's message box, to send from there.")].into_iter()
        .chain(list.into_iter().map(|(id, name, parked)| { let r = M::item(format!("chat:{id}"), name).icon(I::MessageSquare); if parked { w::cannot(r, "Resume this pane first") } else { r } })).collect()))
}

fn send_md(md: String, chat: &str, window: &mut Window, cx: &mut App) {
    let pane = format!("live:{chat}");
    crate::place(cx, &pane);
    let stores = crundi_shell::stores(cx);
    stores.nav.update(cx, |n, cx| n.show_tab("workbench", cx));
    if let Some(wb) = crundi_workbench::workbench(cx) { wb.update(cx, |w, cx| w.focus_key(&pane, cx)); }
    // (A chat that was not on the workbench is made by its first frame there.)
    window.on_next_frame(move |window, cx| if !crundi_chat::send_to_chat(&md, None, window, cx) { copy(&md, cx); toast_error(cx, "That chat is not here. It was copied instead."); });
}

/// What can be done with the page on show, from its bar.
pub(super) fn page_rows(cx: &App) -> Vec<w::MenuRow> {
    use w::MenuRow as M;
    let Some(small) = rd(cx, |s| idx(s, "").and_then(|i| s.places[i].ed.as_ref()).map(|_| s.tab.small)) else { return vec![] };
    let mut rows = vec![M::item("copy", "Copy as Markdown").icon(I::Clipboard)];
    // (Its bar has no room for the text size.)
    if small { rows.push(M::item("smaller", "Smaller text").icon(I::Minus).sep()); rows.push(M::item("larger", "Larger text").icon(I::Plus)); }
    rows.push(M::item("reset", "Reset text size").icon(I::RotateCcw));
    rows.push(M::item("trash", "Move to trash").icon(I::Trash).danger().sep());
    rows
}

pub(super) fn page_do(what: &str, cx: &mut App) {
    match what {
        "copy" => { let md = page_md("", cx); copy_md(&md, cx); }
        "smaller" | "larger" | "reset" => set_font(match what { "smaller" => -1, "larger" => 1, _ => 0 }, cx),
        "trash" => if let Some((p, id)) = rd(cx, |s| s.tab.current.clone().map(|c| (s.tab.project.clone(), c))) { trash_page(&p, &id, cx); },
        _ => {}
    }
}

pub(super) fn page_menu(at: w::Placement, keyboard: bool, cx: &mut App) {
    let rows = page_rows(cx);
    if rows.is_empty() { return; }
    close_float(cx);
    w::open_menu(cx, at, rows, w::MenuOpts { keyboard, opener: Some("nt-more".into()), ..Default::default() }, |what, _, cx| page_do(&what, cx));
}

/// A row's "…" in the tab's list.
pub(super) fn page_row_menu(it: &Item) -> w::RowMenu {
    let (a, b) = (it.id.clone(), it.id.clone());
    w::row_menu(ElementId::Name(format!("nt-row-{}", it.id).into()), &it.title, move |cx| item_rows(&a, cx), move |what, _, cx| item_do(&b, &what, cx)).tip(format!("More for {}", it.title))
}

pub(super) fn block_menu_do(key: &str, id: &str, what: &str, cx: &mut App) {
    if let Some(t) = what.strip_prefix("to:") { convert(key, id, t, false, None, cx); focus_block(key, id, At::End, cx); return; }
    match what {
        "up" | "down" => {
            // With its children (doc::move_unit).
            if let Some(i) = pos_of(key, id, cx) { move_range(key, i, i, what == "up", cx); }
        }
        "in" | "out" => { nest(key, id, what == "out", cx); focus_block(key, id, At::End, cx); }
        "dup" => {
            // The caret goes into the copy, where it was in the block.
            let spot = with(cx, |s| ed_mut(s, key, |e| e.spot.clone()).flatten()).filter(|s| s.0 == id);
            let Some(i) = pos_of(key, id, cx) else { return };
            let Some(n) = dup_range(key, i, i, cx).into_iter().next() else { return };
            match spot { Some((_, r, c, a, b)) => request_focus(key, &n, r, c, a, b, cx), None => focus_block(key, &n, At::End, cx) }
        }
        "copy" => if let Some((_, _, md)) = drag_what(key, id, cx) { copy_md(&md, cx); },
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

/// Row `i` of the "/" menu or the languages.
pub(super) fn float_pick(i: i32, cx: &mut App) {
    let Some(id) = with(cx, |s| s.menu_ids.get(i.max(0) as usize).cloned()) else { return };
    match with(cx, |s| s.float.clone()) {
        Some(Float::Slash { .. }) => choose_slash(&id, cx),
        Some(Float::Lang { key, id: bid, .. }) => {
            close_float(cx);
            edit_block(&key, &bid, cx, |b| b.lang = if id == "plain" { String::new() } else { id.clone() });
            focus_block(&key, &bid, At::End, cx);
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
        "enter" | "tab" => { if n > 0 { float_pick(act.max(0), cx); } true }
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
/// `span`: the selection's start (x, y) and its end's x, when laid out.
#[allow(clippy::too_many_arguments)]
pub(super) fn sel_moved(key: &str, id: &str, a: i32, c: i32, x: f32, y: f32, span: Option<(f32, f32, f32)>, cx: &mut App) {
    with(cx, |s| s.caret_xy = (x, y));
    let (a, c) = (a.max(0) as usize, c.max(0) as usize);
    let (r, cc) = with(cx, |s| ed_mut(s, key, |e| if cur_block_kind(e, id) == "table" { (e.cell.0 as i32, e.cell.1 as i32) } else { (-1, -1) }).unwrap_or((-1, -1)));
    with(cx, |s| ed_mut(s, key, |e| e.spot = Some((id.to_string(), r, cc, a, c))));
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
