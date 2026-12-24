//! The map laid out: every idea's box from its words, its place in the tree,
//! what it shows; the map's scroll and zoom.

use super::*;
use crate::util::{in_window, truthy};
use crundi_theme::T;
use gpui::*;
use std::collections::HashMap;
use tree::{Kind, Node, Target};

/// A box on the canvas as drawn (the Slint client's PlanningMmNode): `kind`
/// "node", "ghost" (the "add idea" under `parent`), "draft" or "drop"; `x`
/// its left and `y` its middle, unscaled; `h` its height.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Row {
    pub(super) id: String,
    pub(super) kind: &'static str,
    pub(super) parent: String,
    pub(super) x: f32,
    pub(super) y: f32,
    pub(super) h: f32,
    pub(super) text: String,
    pub(super) root: bool,
    pub(super) linked: bool,
    pub(super) scoped: bool,
    pub(super) pending: bool,
    /// Why its words are not saved ("" for none): the "Not saved" tag's title.
    pub(super) unsaved: String,
    pub(super) chip: String,
    pub(super) chip_text: String,
    pub(super) chip_tip: String,
    pub(super) todo: i32,
    pub(super) notes: usize,
    pub(super) kids: bool,
    pub(super) collapsed: bool,
    pub(super) hit: bool,
    pub(super) dim: bool,
    pub(super) hidden: bool,
    pub(super) lifted: bool,
    pub(super) target: bool,
    pub(super) flash: bool,
}

/// The layout's sizes, from the theme.
/// An idea's height before it is drawn (unscaled), from its words as the
/// card wraps them (two lines at most) and its chips: the map lays out every
/// idea, and draws (and so measures) only those on screen.
/// `chips`: 0 none, 1 a row of chips, 2 one with an inherited chip (its
/// dashed border is 1 px more each side).
pub(super) fn estimate(text: &str, chips: u8, cx: &App) -> f32 {
    let font = Font { family: T::UI_FONT.into(), weight: T::W_SEMIBOLD, ..crundi_theme::ui_font() };
    let mut wrapper = cx.text_system().line_wrapper(font, T::TEXT_13);
    let wrap = T::MINDMAP_NODE - (T::SP_10 + px(1.)) * 2. - px(2.);
    let mut lines = 0usize;
    for para in text.split('\n') {
        lines += 1 + wrapper.wrap_line(&[LineFragment::text(para)], wrap, IndentAdjustment::NoIndent).count();
        if lines >= 2 { break; }
    }
    // As drawn and measured: the card's padding box (its border is outside
    // it), each line of words at its line height rounded to whole pixels.
    let lh = (f32::from(T::TEXT_13) * T::LH_UI).round();
    // A chip's row: its words' line (the text's φ, snapped), its 1 px
    // padding (an inherited one's dashed border is 1 px more each side).
    let chip = if chips == 2 { 2. } else { 0. } + if chips > 0 { f32::from(T::SP_6) + (f32::from(T::TEXT_11) * crate::paint::PHI).round().max(f32::from(T::ICON_SM)) + 2. } else { 0. };
    f32::from(T::SP_8) * 2. + lines.clamp(1, 2) as f32 * lh + chip
}

pub(super) fn dims() -> tree::Dims {
    tree::Dims { col: f32::from(T::MINDMAP_COL), node: f32::from(T::MINDMAP_NODE), pad: f32::from(T::SP_24), gap: f32::from(T::SP_16), min_h: f32::from(T::SP_48) }
}

pub(super) fn project_names(cx: &App) -> HashMap<String, String> {
    crundi_shell::stores(cx).projects.read(cx).list.iter().map(|p| (p.alias.clone(), if p.name.is_empty() { p.alias.clone() } else { p.name.clone() })).collect()
}

pub(super) fn name_of(names: &HashMap<String, String>, alias: &str) -> String { names.get(alias).cloned().unwrap_or_else(|| alias.to_string()) }

/// An idea's chip (the web's nodeHtml): its link, its project, or the
/// project it is in through its parent.
pub(super) fn chip(n: &Node, names: &HashMap<String, String>) -> (String, String, String, i32) {
    let i = &n.info;
    if n.linked {
        if !i.is_null() && !truthy(&i["missing"]) {
            if s_of(i, "kind") == "todo" {
                let t = [s_of(i, "text"), s_of(i, "taskTitle"), "subtask".into()].into_iter().find(|x| !x.is_empty()).unwrap_or_default();
                return ("link".into(), tree::trunc(&t, 20), String::new(), if truthy(&i["done"]) { 2 } else { 1 });
            }
            let t = [s_of(i, "title"), s_of(i, "project"), "task".into()].into_iter().find(|x| !x.is_empty()).unwrap_or_default();
            return ("link".into(), tree::trunc(&t, 20), String::new(), 0);
        }
        return ("missing".into(), "removed".into(), String::new(), 0);
    }
    if !n.project.is_empty() { return ("scope".into(), tree::trunc(&name_of(names, &n.project), 18), String::new(), 0); }
    if !n.eff.is_empty() {
        let nm = name_of(names, &n.eff);
        return ("inherited".into(), format!("\u{21b3} {}", tree::trunc(&nm, 16)), format!("In {nm} (inherited from parent)"), 0);
    }
    (String::new(), String::new(), String::new(), 0)
}

pub(super) fn row_of(p: &tree::Placed, s: &M, q: &str, names: &HashMap<String, String>) -> Row {
    let n = s.nodes.iter().find(|n| n.id == p.id);
    let kind = match p.kind { Kind::Node => "node", Kind::Ghost => "ghost", Kind::Draft => "draft", Kind::Drop => "drop" };
    let mut r = Row {
        id: p.id.clone(), kind, parent: p.parent.clone().unwrap_or_default(),
        x: p.x, y: p.y, h: p.h, root: p.root, kids: p.kids, collapsed: s.collapsed.contains(&p.id),
        hidden: p.kind == Kind::Ghost && !q.is_empty(),
        ..Default::default()
    };
    if let Some(n) = n {
        let (c, ct, tip, todo) = chip(n, names);
        r.text = n.text.clone();
        r.linked = n.linked;
        r.scoped = !n.linked && !n.project.is_empty();
        r.pending = n.pending;
        r.unsaved = n.unsaved.clone();
        r.chip = c; r.chip_text = ct; r.chip_tip = tip; r.todo = todo;
        r.notes = n.notes.len();
        if !q.is_empty() { let hit = tree::matches(n, q); r.hit = hit; r.dim = !hit; }
        r.lifted = s.drag_id == p.id;
        r.target = matches!(&s.target, Some(Target::Child(t)) if *t == p.id);
        r.flash = s.flash == p.id;
    }
    r
}

/// Lay the map out again.
pub(super) fn render(window: &mut Window, cx: &mut App) {
    let names = project_names(cx);
    // Every idea has a height before it is drawn (an estimate from its
    // words; the drawn ones correct it as they paint: `measured`).
    let todo: Vec<(String, String, u8, u64)> = with(cx, |s| s.nodes.iter().filter_map(|n| {
        let inherited = !n.linked && n.project.is_empty() && !n.eff.is_empty();
        let chips = if inherited { 2 } else if n.linked || !n.project.is_empty() || !n.notes.is_empty() || !n.unsaved.is_empty() { 1 } else { 0 };
        let sig = { use std::hash::{Hash, Hasher}; let mut h = std::collections::hash_map::DefaultHasher::new(); n.text.hash(&mut h); chips.hash(&mut h); h.finish() };
        (s.est_sig.get(&n.id) != Some(&sig)).then(|| (n.id.clone(), n.text.clone(), chips, sig))
    }).collect());
    if !todo.is_empty() {
        let est: Vec<(String, f32, u64)> = todo.iter().map(|(id, t, c, sig)| (id.clone(), estimate(t, *c, cx), *sig)).collect();
        // Each idea's "add idea" box too (its padding box: sp-40 less its border).
        let ghost = f32::from(T::SP_40) - 2.;
        with(cx, |s| for (id, h, sig) in est {
            s.heights.entry(format!("{}{id}", tree::ADD)).or_insert(ghost);
            s.heights.insert(id.clone(), h);
            s.est_sig.insert(id, sig);
        });
    }
    let d = dims();
    let typed = !draft_text(cx).trim().is_empty();
    let (closed, open_now) = with(cx, |s| {
        let mut collapsed = std::mem::take(&mut s.collapsed);
        let mut lay = tree::layout(&s.nodes, &mut collapsed, &s.hidden, s.draft.as_ref(), s.drop.as_ref(), &s.heights, &d);
        if lay.draft_lost {
            // The idea it went under was deleted elsewhere: what is typed
            // stays, in a box at the top (H10); an empty box just goes.
            s.draft = typed.then(|| tree::Draft { parent: None, after: None });
            lay = tree::layout(&s.nodes, &mut collapsed, &s.hidden, s.draft.as_ref(), s.drop.as_ref(), &s.heights, &d);
        }
        s.collapsed = collapsed;
        let q = s.search.trim().to_lowercase();
        s.rows = lay.items.iter().map(|p| row_of(p, s, &q, &names)).collect();
        let keys = tree::project_keys(&s.nodes);
        s.chips = keys.iter().map(|k| Chip { key: k.clone(), label: if k.is_empty() { "General".into() } else { name_of(&names, k) }, off: s.hidden.contains(k) }).collect();
        s.edges = lay.edges.clone();
        s.lay_gen += 1;
        s.base_w = lay.w;
        s.base_h = lay.h;
        s.lay = lay;
        let empty = s.nodes.is_empty() && s.draft.is_none();
        if s.loaded { s.state = if empty { "empty" } else { "ok" }.into(); }
        s.bar = !s.chips.is_empty();
        s.hidden_count = s.chips.iter().filter(|c| c.off).count();
        // The first time it shows: fit it to the canvas's height.
        if !s.zoom_init && s.view_h > 0.0 && !empty && !s.heights.is_empty() {
            let avail = s.view_h - d.gap;
            s.zoom = if s.lay.h > avail { (avail / s.lay.h).max(0.25) } else { 1.0 };
            s.zoom_init = true;
        }
        // The box being typed in, where its idea will sit.
        let (mut closed, mut open_now) = (false, false);
        match s.lay.get(tree::DRAFT).cloned() {
            Some(p) => { s.draft_x = p.x; s.draft_y = p.y; if !s.draft_on { s.draft_on = true; open_now = true; } }
            None => { if s.draft_on { s.draft_on = false; closed = true; } }
        }
        place_ring(s);
        // The ideas opened up follow their place.
        let find = |id: &str, rows: &[Row]| rows.iter().find(|r| r.id == id && r.kind == "node").cloned();
        if let Some(h) = s.hover.clone() { s.hover = find(&h.id, &s.rows); }
        if let Some(e) = s.edit.clone() { match find(&e, &s.rows) { Some(r) => s.edit_node = Some(r), None => { s.edit = None; s.edit_on = false; s.edit_node = None; } } }
        (closed, open_now)
    });
    if open_now { focus_draft(window, cx); }
    if closed && with(cx, |s| s.edit.is_none()) { focus_canvas(window, cx); }
    redraw(cx);
}

/// The ring on the idea the keyboard is on.
pub(super) fn place_ring(s: &mut M) {
    let p = if s.sel.is_empty() { None } else { s.lay.get(&s.sel).filter(|p| p.kind == Kind::Node).cloned() };
    match p {
        Some(p) => { s.ring_x = p.x; s.ring_y = p.y; s.ring_h = p.h; s.ring_on = true; }
        None => { s.ring_on = false; s.ring_warn = false; }
    }
}

/// An idea's height as drawn (the draw's report, unscaled): a change lays
/// the map out again (once, after this frame's reports).
pub(super) fn measured(id: &str, h: f32, cx: &mut App) {
    let changed = with(cx, |s| {
        let z = s.zoom.max(0.1);
        let old = s.heights.get(id).copied().unwrap_or(-1.0);
        // (A box's height moves by a pixel as pixel snapping places it: not a change.)
        if (old - h).abs() <= 1.0 / z + 0.25 { return false; }
        s.heights.insert(id.to_string(), h);
        if s.relayout { return false; }
        s.relayout = true;
        s.relayouts += 1;
        log::debug!("mindmap: {id} measured {h} (estimate or last {old})");
        true
    });
    if changed { cx.defer(|cx| in_window(cx, |window, cx| { with(cx, |s| s.relayout = false); render(window, cx); })); }
}

/// The canvas's place and size as drawn (window coordinates).
pub(super) fn canvas_measured(b: Bounds<Pixels>, cx: &mut App) {
    let (x, y, vw, vh) = (f32::from(b.origin.x), f32::from(b.origin.y), f32::from(b.size.width), f32::from(b.size.height));
    let first = with(cx, |s| {
        let changed = (s.view_w - vw).abs() > 0.5 || (s.view_h - vh).abs() > 0.5;
        s.canvas_x = x; s.canvas_y = y; s.view_w = vw; s.view_h = vh;
        changed && !s.zoom_init
    });
    if first { cx.defer(|cx| in_window(cx, render)); }
}

pub(super) fn scroll_now(cx: &App) -> (f32, f32) {
    let p = store(cx).read(cx).pan().read(cx);
    (-p.x, -p.y)
}

/// Bring an idea comfortably into view, and only as far as needed.
pub(super) fn scroll_to(id: &str, cx: &mut App) {
    let Some(p) = with(cx, |s| s.lay.get(id).cloned()) else { return };
    let (z, vw, vh) = with(cx, |s| (s.zoom, s.view_w, s.view_h));
    let (m, nw) = (f32::from(T::MINDMAP_SCROLL_MARGIN), dims().node);
    if vw <= 0.0 || vh <= 0.0 { return; }
    let (x0, x1) = (p.x * z, p.x * z + nw * z);
    let (yc, hh) = (p.y * z, p.h * z / 2.0);
    let (sx, sy) = scroll_now(cx);
    let (mut sl, mut st) = (-sx, -sy);
    if x0 - m < sl { sl = x0 - m; } else if x1 + m > sl + vw { sl = x1 + m - vw; }
    if yc - hh - m < st { st = yc - hh - m; } else if yc + hh + m > st + vh { st = yc + hh + m - vh; }
    set_scroll(sl, st, cx);
}

pub(crate) fn set_scroll(sl: f32, st: f32, cx: &mut App) {
    let (x, y, pan) = with(cx, |s| {
        let z = s.zoom;
        let cw = s.view_w.max(s.base_w * z);
        let ch = s.view_h.max(s.base_h * z);
        (sl.clamp(0.0, (cw - s.view_w).max(0.0)), st.clamp(0.0, (ch - s.view_h).max(0.0)), s.pan())
    });
    pan.update(cx, |p, cx| if p.x != x || p.y != y { p.x = x; p.y = y; cx.notify(); });
}

/// A wheel (or a touchpad's swipe) over the map, as GPUI gives its delta
/// (up is +): it scrolls both ways, as the web's overflow: auto canvas.
pub(crate) fn scroll_by(dx: f32, dy: f32, cx: &mut App) {
    let (sx, sy) = scroll_now(cx);
    set_scroll(-sx - dx, -sy - dy, cx);
}

/// Ctrl and + or −: zoom about the middle of the canvas.
pub(super) fn zoom_step(plus: bool, window: &mut Window, cx: &mut App) {
    let (z, vw, vh) = with(cx, |s| (s.zoom, s.view_w, s.view_h));
    set_zoom(z * if plus { 1.2 } else { 1.0 / 1.2 }, vw / 2.0, vh / 2.0, window, cx);
}

/// What the map shows changed: the views that show it (they observe the
/// store) draw again, nothing else.
pub(crate) fn redraw(cx: &mut App) { store(cx).update(cx, |_, cx| cx.notify()); }

/// Ctrl and the wheel: zoom about the pointer (`delta` up is +; `px`, `py`
/// in the canvas's view).
pub(super) fn wheel_zoom(delta: f32, px_: f32, py_: f32, window: &mut Window, cx: &mut App) {
    let dy = -delta;
    let k = if dy.abs() < 40.0 { 0.006 } else { 0.0012 };
    let step = (-dy * k).clamp(-0.2, 0.2);
    let z = with(cx, |s| s.zoom);
    set_zoom(z * step.exp(), px_, py_, window, cx);
}

/// A pinch (`delta` 0.1: 10% larger) zooms about the point (`px`, `py` in the canvas's view).
pub(crate) fn pinch_zoom(delta: f32, px_: f32, py_: f32, window: &mut Window, cx: &mut App) {
    let z = with(cx, |s| s.zoom);
    set_zoom(z * (1.0 + delta).max(0.05), px_, py_, window, cx);
}

/// Zoom to `z` keeping the point (cx, cy) of the canvas's view still.
pub(super) fn set_zoom(z: f32, cx_: f32, cy_: f32, _window: &mut Window, cx: &mut App) {
    let (sx, sy) = scroll_now(cx);
    let prev = with(cx, |s| s.zoom.max(0.01));
    let z = z.clamp(0.15, 3.0);
    let (ox, oy) = (cx_ - sx, cy_ - sy);
    let r = z / prev;
    with(cx, |s| { s.zoom = z; s.zoom_init = true; });
    set_scroll(ox * r - cx_, oy * r - cy_, cx);
    redraw(cx);
}
