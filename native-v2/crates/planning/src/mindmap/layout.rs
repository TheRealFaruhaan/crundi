//! The map laid out for one place: every idea's box from its words, its place
//! in the tree, what it shows; the place's scroll and zoom.

use super::{sizes::*, *};
use crate::util::truthy;
use crundi_theme::{Ico, T};
use gpui::*;
use std::{collections::HashMap, time::Instant};
use tree::{Kind, Node, Target};

/// What a tag on an idea is about, for its colours.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) enum Tone { #[default] Plain, Link, Bad, Above }

/// A tag on an idea: its card or subtask, its project, its notes, "Not saved".
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Tag {
    pub(super) icon: Ico,
    pub(super) tone: Tone,
    pub(super) text: String,
    pub(super) tip: String,
    /// "Not saved": a press tries again.
    pub(super) press: bool,
}

/// A box on the canvas as drawn: `kind` "node", "ghost" (the "add idea" under
/// `parent`), "draft" or "drop"; `x` its left and `y` its middle, unscaled;
/// `w` and `h` its size, its edge counted.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Row {
    pub(super) id: String,
    pub(super) kind: &'static str,
    pub(super) parent: String,
    pub(super) x: f32,
    pub(super) y: f32,
    pub(super) w: f32,
    pub(super) h: f32,
    pub(super) text: String,
    pub(super) root: bool,
    /// Its card or subtask is finished.
    pub(super) done: bool,
    pub(super) sending: bool,
    /// Why its words are not saved ("" for none); its first tag says so.
    pub(super) unsaved: String,
    pub(super) tags: Vec<Tag>,
    pub(super) kids: usize,
    pub(super) collapsed: bool,
    pub(super) hit: bool,
    pub(super) dim: bool,
    pub(super) sel: bool,
    pub(super) open: bool,
    pub(super) del: bool,
    pub(super) lifted: bool,
    pub(super) target: bool,
    pub(super) flash: bool,
}

/// "1 idea", "3 ideas".
pub(super) fn plural(n: usize, one: &str) -> String { format!("{n} {one}{}", if n == 1 { "" } else { "s" }) }

/// A card's column in words.
pub(super) fn status(s: &str) -> &str { match s { "backlog" => "Backlog", "todo" => "To do", "in_progress" => "In progress", "done" => "Done", s => s } }

/// A card or a subtask in words, one in the trash too.
pub(super) fn link_words(i: &serde_json::Value, names: &Names) -> String {
    let gone = truthy(&i["deleted"]);
    if s_of(i, "kind") == "todo" {
        return format!("Subtask {}: {} \u{b7} in {}{}", if truthy(&i["done"]) { "done" } else { "open" }, s_of(i, "text"), s_of(i, "taskTitle"), if gone { ", deleted" } else { "" });
    }
    let p = s_of(i, "project");
    format!("Kanban: {} \u{b7} {} [{}{}]", if p.is_empty() { p } else { names.of(&p) }, s_of(i, "title"), status(&s_of(i, "status")), if gone { ", deleted" } else { "" })
}

/// The projects' names by alias: people never see the alias.
#[derive(Default)]
pub(super) struct Names(HashMap<String, String>);
impl Names {
    pub(super) fn now(cx: &App) -> Names {
        Names(crundi_shell::stores(cx).projects.read(cx).list.iter().filter(|p| !p.name.is_empty()).map(|p| (p.alias.clone(), p.name.clone())).collect())
    }
    pub(super) fn of(&self, alias: &str) -> String { if alias.is_empty() { "General".into() } else { self.0.get(alias).cloned().unwrap_or_else(|| alias.to_string()) } }
}

/// The tag of an idea whose words are not saved.
pub(super) const UNSAVED: &str = "Not saved";

/// An idea's tags, in the web's order: "Not saved" first.
pub(super) fn tags(n: &Node, names: &Names) -> Vec<Tag> {
    let i = &n.info;
    let first = |l: [String; 3]| l.into_iter().find(|x| !x.is_empty()).unwrap_or_default();
    let mut out = vec![];
    let mut tag = |icon, tone, text: String, tip: String| out.push(Tag { icon, tone, press: icon == Ico::Refresh, text, tip });
    if !n.unsaved.is_empty() { tag(Ico::Refresh, Tone::Bad, UNSAVED.into(), format!("Not saved: {}. Press to try again.", n.unsaved)); }
    if n.linked {
        if i.is_null() || truthy(&i["missing"]) { tag(Ico::Unlink, Tone::Bad, "removed".into(), "Linked item no longer exists".into()); }
        else if truthy(&i["deleted"]) { tag(Ico::Unlink, Tone::Bad, "removed".into(), link_words(i, names)); }
        else if s_of(i, "kind") == "todo" {
            let t = first([s_of(i, "text"), s_of(i, "taskTitle"), "subtask".into()]);
            tag(if truthy(&i["done"]) { Ico::CheckSquare } else { Ico::Square }, Tone::Link, tree::trunc(&t, 20), format!("Subtask: {} \u{b7} in {}", s_of(i, "text"), s_of(i, "taskTitle")));
        } else {
            let p = s_of(i, "project");
            let t = first([s_of(i, "title"), if p.is_empty() { p } else { names.of(&p) }, "task".into()]);
            tag(Ico::Kanban, Tone::Link, tree::trunc(&t, 20), link_words(i, names));
        }
    } else if !n.project.is_empty() {
        let p = names.of(&n.project);
        tag(Ico::Folder, Tone::Plain, tree::trunc(&p, 18), format!("Scoped to project \u{201c}{p}\u{201d} (no task linked)"));
    } else if !n.eff.is_empty() {
        let p = names.of(&n.eff);
        tag(Ico::Indent, Tone::Above, tree::trunc(&p, 16), format!("In project \u{201c}{p}\u{201d} (from the idea above)"));
    }
    if !n.notes.is_empty() { tag(Ico::FileText, Tone::Plain, n.notes.len().to_string(), plural(n.notes.len(), "note")); }
    out
}

/// The room for an idea's words, unscaled.
pub(super) const INNER: f32 = NODE - 2. * (EDGE + IN_X);

/// An idea's height before it is drawn (unscaled), from its words as they
/// wrap (three lines at most) and its tags: the map lays out every idea, and
/// draws (and so measures) only those on screen.
fn estimate(text: &str, root: bool, tags: &[String], cx: &App) -> f32 {
    let font = Font { family: T::SANS.into(), weight: if root { T::W_500 } else { T::W_400 }, ..crundi_theme::ui_font() };
    let mut wrapper = cx.text_system().line_wrapper(font, px(TEXT));
    let mut lines = 0usize;
    for para in text.split('\n') {
        lines += 1 + wrapper.wrap_line(&[LineFragment::text(para)], px(INNER), IndentAdjustment::NoIndent).count();
        if lines >= LINES { break; }
    }
    // Its tags wrap; a mono letter is .6 of its size.
    let (mut rows, mut x) = (0, f32::MAX);
    for t in tags {
        let w = (2. * (EDGE + TAG_X) + TAG_IC + TAG_GAP + t.chars().count() as f32 * TAG_TEXT * 0.6).min(INNER);
        if x + TAG_SP + w > INNER { rows += 1; x = w; } else { x += TAG_SP + w; }
    }
    2. * (EDGE + IN_Y) + lines.clamp(1, LINES) as f32 * (TEXT * LH).round() + rows as f32 * (TAG_SP + TAG_IC + 2. * (EDGE + TAG_Y))
}

fn dims() -> tree::Dims { tree::Dims { col: COL, node: NODE, ghost: add_width(), pad: PAD, gap: GAP, min_h: MIN_H } }

/// About how wide the "add idea" box is (its words are always the same).
pub(super) fn add_width() -> f32 { 2. * (EDGE + ADD_X) + ADD_IC + ADD_GAP + 49. }

fn row_of(p: &tree::Placed, s: &M, q: &str, by: &HashMap<&str, &Node>, tags: &HashMap<String, Vec<Tag>>, names: &Names) -> Row {
    let kind = match p.kind { Kind::Node => "node", Kind::Ghost => "ghost", Kind::Draft => "draft", Kind::Drop => "drop" };
    let mut r = Row {
        id: p.id.clone(), kind, parent: p.parent.clone().unwrap_or_default(), x: p.x, y: p.y, w: p.w, h: p.h, root: p.root, kids: p.kids, collapsed: s.collapsed.contains(&p.id),
        dim: p.kind == Kind::Ghost && !q.is_empty(),
        ..Default::default()
    };
    if let Some(n) = by.get(p.id.as_str()) {
        r.text = n.text.clone();
        r.done = tree::finished(n);
        r.sending = on_its_way(n);
        r.unsaved = n.unsaved.clone();
        r.tags = tags.get(&n.id).cloned().unwrap_or_default();
        if !q.is_empty() { r.hit = tree::matches(n, q, |k| names.of(k)); r.dim = !r.hit; }
    }
    r
}

/// The marks on the ideas that no new layout is needed for: chosen, open,
/// about to be deleted, in the hand, where it would land.
fn mark(m: &mut M, cx: &App) {
    let open = m.detail.as_ref().map(|d| d.read(cx).id.clone()).unwrap_or_default();
    let on = |id: &str, r: &Row| !id.is_empty() && r.id == id;
    let target = match &m.target { Some(Target::Child(t)) => t.clone(), _ => String::new() };
    let mut rows = std::mem::take(&mut m.rows);
    for r in rows.iter_mut().filter(|r| r.kind == "node") {
        (r.sel, r.open, r.del, r.lifted, r.target, r.flash) = (on(&m.sel, r), on(&open, r), on(&m.del_armed, r), on(&m.drag_id, r), on(&target, r), on(&m.flash, r));
    }
    m.rows = rows;
}

/// Those marks changed: drawn again, nothing laid out.
pub(super) fn marked(at: &At, cx: &mut App) { at.update(cx, |m, cx| { mark(m, cx); cx.notify(); }); }

/// Lay the map out again; what moved glides to its new place.
pub(super) fn render(at: &At, window: &mut Window, cx: &mut App) { lay_out(at, true, window, cx) }
/// The same at once: a first look, a height as drawn.
pub(super) fn render_still(at: &At, window: &mut Window, cx: &mut App) { lay_out(at, false, window, cx) }

fn lay_out(at: &At, glide: bool, window: &mut Window, cx: &mut App) {
    lost_edit(at, window, cx);
    let names = Names::now(cx);
    // Every idea has a height before it is drawn (an estimate from its
    // words; the drawn ones correct it as they paint: `measured`).
    let all: HashMap<String, Vec<Tag>> = of(cx, |d| d.nodes.iter().map(|n| (n.id.clone(), tags(n, &names))).collect());
    let todo: Vec<(String, String, bool, Vec<String>, u64)> = with(at, cx, |s| s.d.nodes.iter().filter_map(|n| {
        let words: Vec<String> = all[&n.id].iter().map(|t| t.text.clone()).collect();
        let sig = { use std::hash::{Hash, Hasher}; let mut h = std::collections::hash_map::DefaultHasher::new(); (&n.text, n.parent.is_none(), &words).hash(&mut h); h.finish() };
        (s.m.est_sig.get(&n.id) != Some(&sig)).then(|| (n.id.clone(), n.text.clone(), n.parent.is_none(), words, sig))
    }).collect());
    let est: Vec<(String, f32, u64)> = todo.iter().map(|(id, t, root, tags, sig)| (id.clone(), estimate(t, *root, tags, cx), *sig)).collect();
    let still = cx.reduce_motion();
    let typed = !draft_text(at, cx).trim().is_empty();
    let d = dims();
    let (open_now, first) = with(at, cx, |s| {
        for (id, h, sig) in est {
            s.m.heights.entry(format!("{}{id}", tree::ADD)).or_insert(ADD_H);
            s.m.heights.insert(id.clone(), h);
            s.m.est_sig.insert(id, sig);
        }
        let Here { m, d: data } = s;
        let was: HashMap<String, (f32, f32)> = m.rows.iter().filter(|r| r.kind != "drop").map(|r| (r.id.clone(), place_now(m, r))).collect();
        let mut lay = tree::layout(&data.nodes, &mut m.collapsed, &m.hide, m.draft.as_ref(), m.drop.as_ref(), &m.heights, &d);
        if lay.draft_lost {
            // The idea it went under was deleted elsewhere: what is typed
            // stays, in a box at the top (H10); an empty box just goes.
            m.draft = typed.then(|| tree::Draft { parent: None, after: None });
            lay = tree::layout(&data.nodes, &mut m.collapsed, &m.hide, m.draft.as_ref(), m.drop.as_ref(), &m.heights, &d);
        }
        let q = m.query.trim().to_lowercase();
        let by: HashMap<&str, &Node> = data.nodes.iter().map(|n| (n.id.as_str(), n)).collect();
        let on = tree::shown(&data.nodes, &m.hide);
        m.out = data.nodes.len() - on.len();
        m.found = if q.is_empty() { 0 } else { data.nodes.iter().filter(|n| on.contains(n.id.as_str()) && tree::matches(n, &q, |k| names.of(k))).count() };
        m.projects = tree::project_keys(&data.nodes, |k| names.of(k)).into_iter().map(|k| Project { name: names.of(&k), off: m.hide.projects.contains(&k), key: k }).collect();
        m.seen = data.rev;
        let rows: Vec<Row> = lay.items.iter().map(|p| row_of(p, m, &q, &by, &all, &names)).collect();
        m.stale = false;
        m.lay_gen += 1;
        (m.base_w, m.base_h) = (lay.w, lay.h);
        (m.lay, m.rows) = (lay, rows);
        // What moved, and is on the screen, goes there once.
        if !still && glide && m.zoom_init && m.drag_id.is_empty() {
            let from: HashMap<String, (f32, f32)> = m.rows.iter().filter_map(|r| was.get(&r.id).filter(|w| (w.0 - r.x).abs() > 0.5 || (w.1 - r.y).abs() > 0.5).map(|w| (r.id.clone(), *w))).collect();
            m.glide = (!from.is_empty()).then(|| Glide { at: Instant::now(), from });
        } else if !m.drag_id.is_empty() || still { m.glide = None; }
        // The first time it shows: the whole height where it still reads, its
        // first idea in the middle.
        let empty = m.lay.items.is_empty();
        let mut first = None;
        if !m.zoom_init && m.view_h > 0. && !empty {
            let room = m.view_h - FIT_IN;
            m.zoom = if m.lay.h > room { (room / m.lay.h).max(ZOOM_READS) } else { 1. };
            m.zoom_init = true;
            first = m.lay.items.iter().find(|p| p.root).map(|p| p.y * m.zoom - m.view_h / 2.);
        }
        let had = std::mem::replace(&mut m.draft_on, m.lay.get(tree::DRAFT).is_some());
        (m.draft_on && !had, first)
    });
    if open_now { focus_draft(at, window, cx); }
    // (As a browser: the scroll stays inside a map that became smaller.)
    let (sx, sy) = scroll_now(at, cx);
    match first { Some(y) => set_scroll(at, 0., y, cx), None => set_scroll(at, sx, sy, cx) }
    keep_detail(at, window, cx);
    marked(at, cx);
}

/// Where an idea is drawn now: on its way, while it glides.
pub(super) fn place_now(m: &M, r: &Row) -> (f32, f32) {
    let Some(g) = &m.glide else { return (r.x, r.y) };
    let Some(f) = g.from.get(&r.id) else { return (r.x, r.y) };
    let t = (g.at.elapsed().as_secs_f32() / T::ENTER.as_secs_f32()).min(1.);
    let k = T::ease(t);
    (f.0 + (r.x - f.0) * k, f.1 + (r.y - f.1) * k)
}
/// Is something still on its way?
pub(super) fn gliding(m: &M) -> bool { m.glide.as_ref().is_some_and(|g| g.at.elapsed() < T::ENTER) }

/// An idea's height as drawn (unscaled): a change lays the map out again
/// (once, after this frame's reports).
pub(super) fn measured(at: &At, id: &str, h: f32, cx: &mut App) {
    let again = at.update(cx, |m, _| {
        let old = m.heights.get(id).copied().unwrap_or(-1.);
        // (A box's height moves by a pixel as pixel snapping places it: not a change.)
        if (old - h).abs() <= 1. / m.zoom.max(0.1) + 0.25 { return false; }
        m.heights.insert(id.to_string(), h);
        if std::mem::replace(&mut m.relayout, true) { return false; }
        m.relayouts += 1;
        log::debug!("mindmap: {id} measured {h} (estimate or last {old})");
        true
    });
    if again { soon(at, cx, |at, window, cx| { at.update(cx, |m, _| m.relayout = false); render_still(at, window, cx); }); }
}

/// The canvas's place and size as drawn (window coordinates).
pub(super) fn canvas_measured(at: &At, b: Bounds<Pixels>, cx: &mut App) {
    let (x, y, vw, vh) = (f32::from(b.origin.x), f32::from(b.origin.y), f32::from(b.size.width), f32::from(b.size.height));
    let (changed, first) = at.update(cx, |m, _| {
        let changed = (m.view_w - vw).abs() > 0.5 || (m.view_h - vh).abs() > 0.5;
        (m.canvas_x, m.canvas_y, m.view_w, m.view_h) = (x, y, vw, vh);
        (changed, !m.zoom_init)
    });
    if !changed { return; }
    soon(at, cx, move |at, window, cx| if first { render_still(at, window, cx) } else { let (x, y) = scroll_now(at, cx); set_scroll(at, x, y, cx); redraw(at, cx); });
}

// ─── Scroll and zoom ───

/// How far the map is scrolled, in canvas pixels.
pub(super) fn scroll_now(at: &At, cx: &App) -> (f32, f32) { let p = at.read(cx).pan.read(cx); (p.x, p.y) }

pub(crate) fn set_scroll(at: &At, x: f32, y: f32, cx: &mut App) {
    let (x, y, pan) = { let m = at.read(cx); (x.clamp(0., (m.base_w * m.zoom - m.view_w).max(0.)), y.clamp(0., (m.base_h * m.zoom - m.view_h).max(0.)), m.pan()) };
    pan.update(cx, |p, cx| if p.x != x || p.y != y { (p.x, p.y) = (x, y); cx.notify(); });
}

/// Bring an idea comfortably into view, and only as far as needed.
pub(super) fn scroll_to(at: &At, id: &str, cx: &mut App) {
    let (sx, sy) = scroll_now(at, cx);
    let Some((x, y)) = ({ let m = at.read(cx); m.lay.get(id).filter(|_| m.view_w > 0. && m.view_h > 0.).map(|p| {
        let z = m.zoom;
        let near = |s: f32, view: f32, a: f32, b: f32| if a - NEAR < s { a - NEAR } else if b + NEAR > s + view { b + NEAR - view } else { s };
        (near(sx, m.view_w, p.x * z, (p.x + p.w) * z), near(sy, m.view_h, (p.y - p.h / 2.) * z, (p.y + p.h / 2.) * z))
    }) }) else { return };
    set_scroll(at, x, y, cx);
}

/// The first idea that matches, brought into view when none of them is.
pub(super) fn go_to_match(at: &At, cx: &mut App) {
    let (sx, sy) = scroll_now(at, cx);
    let id = {
        let m = at.read(cx);
        if m.query.trim().is_empty() { return; }
        let z = m.zoom;
        let mut hits: Vec<&Row> = m.rows.iter().filter(|r| r.hit).collect();
        let seen = |r: &&Row| r.x * z >= sx && (r.x + r.w) * z <= sx + m.view_w && (r.y - r.h / 2.) * z >= sy && (r.y + r.h / 2.) * z <= sy + m.view_h;
        if hits.iter().any(seen) { return; }
        hits.sort_by(|a, b| a.y.total_cmp(&b.y).then(a.x.total_cmp(&b.x)));
        hits.first().map(|r| r.id.clone())
    };
    if let Some(id) = id { scroll_to(at, &id, cx); }
}

/// A wheel (or a touchpad's swipe) over the map, as GPUI gives its delta
/// (up is +): it scrolls both ways, as the web's overflow: auto canvas.
pub(crate) fn scroll_by(at: &At, dx: f32, dy: f32, cx: &mut App) {
    let (x, y) = scroll_now(at, cx);
    set_scroll(at, x - dx, y - dy, cx);
}

/// Zoom to `z` keeping the point (px, py) of the canvas's view still.
pub(super) fn set_zoom(at: &At, z: f32, px: f32, py: f32, cx: &mut App) {
    let (sx, sy) = scroll_now(at, cx);
    let (was, z) = at.update(cx, |m, _| { let was = m.zoom.max(0.01); m.zoom = z.clamp(ZOOM_MIN, ZOOM_MAX); m.zoom_init = true; (was, m.zoom) });
    if was == z { return; }
    let k = z / was;
    set_scroll(at, (px + sx) * k - px, (py + sy) * k - py, cx);
    redraw(at, cx);
}

/// The buttons, and Ctrl with + or −: about the middle of the canvas.
pub(super) fn zoom_step(at: &At, plus: bool, cx: &mut App) {
    let (z, vw, vh) = { let m = at.read(cx); (m.zoom, m.view_w, m.view_h) };
    set_zoom(at, z * if plus { ZOOM_STEP } else { 1. / ZOOM_STEP }, vw / 2., vh / 2., cx);
}

/// The whole map, as large as it fits (never larger than it is).
pub(super) fn fit(at: &At, cx: &mut App) {
    at.update(cx, |m, cx| {
        if m.base_w <= 0. || m.view_w <= 0. { return; }
        m.zoom = ((m.view_w - FIT_IN) / m.base_w).min((m.view_h - FIT_IN) / m.base_h).clamp(ZOOM_MIN, 1.);
        m.zoom_init = true;
        cx.notify();
    });
    set_scroll(at, 0., 0., cx);
}

/// Ctrl and the wheel: zoom about the pointer (`delta` up is +; the point
/// in the canvas's view).
pub(super) fn wheel_zoom(at: &At, delta: f32, px: f32, py: f32, cx: &mut App) {
    let k = if delta.abs() < 40. { 0.006 } else { 0.0012 };
    let z = at.read(cx).zoom;
    set_zoom(at, z * (delta * k).clamp(-0.2, 0.2).exp(), px, py, cx);
}

/// A pinch (`delta` 0.1: 10% larger) zooms about its point.
pub(crate) fn pinch_zoom(at: &At, delta: f32, px: f32, py: f32, cx: &mut App) {
    let z = at.read(cx).zoom;
    set_zoom(at, z * (1. + delta).max(0.05), px, py, cx);
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use serde_json::json;

    fn names() -> Names { Names([("demo".to_string(), "Demo app".to_string())].into()) }
    fn said(n: &Node) -> Vec<(String, String)> { tags(n, &names()).into_iter().map(|t| (t.text, t.tip)).collect() }

    #[test]
    fn an_ideas_tags_say_what_the_webs_do() {
        let mut n = Node { id: "a".into(), text: "A".into(), eff: "demo".into(), ..Default::default() };
        assert_eq!(said(&n), [("Demo app".into(), "In project \u{201c}Demo app\u{201d} (from the idea above)".into())]);
        n.project = "demo".into();
        n.notes = vec!["one".into(), "two".into()];
        assert_eq!(said(&n), [("Demo app".into(), "Scoped to project \u{201c}Demo app\u{201d} (no task linked)".into()), ("2".into(), "2 notes".into())]);
        n.notes.clear();
        n.linked = true;
        n.info = json!({ "kind": "task", "project": "demo", "title": "Fix the search when it is empty", "status": "in_progress" });
        assert_eq!(said(&n), [("Fix the search when\u{2026}".into(), "Kanban: Demo app \u{b7} Fix the search when it is empty [In progress]".into())]);
        n.info = json!({ "kind": "todo", "text": "Write it", "taskTitle": "Docs", "done": true });
        assert_eq!(said(&n), [("Write it".into(), "Subtask: Write it \u{b7} in Docs".into())]);
        // A card in the trash, or gone for good: "removed" (H10).
        n.info["deleted"] = json!(true);
        assert_eq!(said(&n), [("removed".into(), "Subtask done: Write it \u{b7} in Docs, deleted".into())]);
        n.info = json!({ "missing": true });
        n.unsaved = "The disk is full".into();
        assert_eq!(said(&n), [("Not saved".into(), "Not saved: The disk is full. Press to try again.".into()), ("removed".into(), "Linked item no longer exists".into())]);
    }
}
