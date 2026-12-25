//! How each thing on the canvas is drawn: laid out once into a `Drawn` (its boxes, its shaped words, its icons, in the
//! factory's units) and painted at any place and zoom from it. Words are shaped per zoom step of a twentieth and put at
//! their scaled places between; a line is made into triangles once and scaled. What is kept is found by what it shows
//! (`Kept`), so a new scene takes over every card and line that says and does what it did.
//!
//! The looks are the web's (tools/factory-flow/src/styles.css "The canvas", nodes.jsx), its sizes in `sizes.rs`.

use super::say::{closed_key, live_words, CardLive, ChipDot, LineLive, Live, Say, DIRECTOR};
use super::scene::{is_note, Card, Frame, Measure};
use super::sizes as z;
use crate::paint::Txt;
use crundi_core::flow::live::{one_line, Dot, Tone};
use crundi_core::flow::model::{Line, LineKind, NodeKind};
use crundi_core::flow::route::P;
use crundi_theme::{Ico, T};
use gpui::*;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::rc::Rc;

// ─── The zoom's steps ───

/// The step whose words are used at a zoom: twentieths.
pub fn step(zoom: f32) -> u32 { (zoom * 20.0).round().clamp(3.0, 40.0) as u32 }
fn of_step(s: u32) -> f32 { s as f32 / 20.0 }

// ─── What is laid out ───

/// A box: left, top, width, height.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bx { pub x: f32, pub y: f32, pub w: f32, pub h: f32 }
pub fn bx(x: f32, y: f32, w: f32, h: f32) -> Bx { Bx { x, y, w, h } }

enum Op {
    Fill { b: Bx, r: f32, c: Hsla },
    Edge { b: Bx, r: f32, w: f32, c: Hsla, dashed: bool },
    Words { t: Txt, x: f32, y: f32 },
    Icon { i: Ico, b: Bx, c: Hsla },
}

/// A thing laid out: what it draws, and what lies over the things beside it (a warning's mark, an error's card).
#[derive(Default)]
pub struct Drawn { ops: Vec<Op>, over: Vec<Op>, pub w: f32, pub h: f32 }

fn paint_ops(ops: &[Op], at: Point<Pixels>, zoom: f32, window: &mut Window, cx: &mut App) {
    let o = window.pixel_snap_point(at);
    let place = |b: &Bx| Bounds { origin: o + point(px(b.x * zoom), px(b.y * zoom)), size: size(px(b.w * zoom), px(b.h * zoom)) };
    for op in ops {
        match op {
            Op::Fill { b, r, c } => { let b = place(b); window.paint_quad(quad(b, Corners::all(px(r * zoom)).clamp_radii_for_quad_size(b.size), *c, Edges::default(), transparent_black(), BorderStyle::Solid)); }
            Op::Edge { b, r, w, c, dashed } => {
                let b = place(b);
                window.paint_quad(quad(b, Corners::all(px(r * zoom)).clamp_radii_for_quad_size(b.size), Hsla { a: 0., ..*c }, Edges::all(px((w * zoom).max(0.5))), faint(*c, w * zoom, window), if *dashed { BorderStyle::Dashed } else { BorderStyle::Solid }));
            }
            Op::Words { t, x, y } => {
                let mut p = window.pixel_snap_point(o + point(px(x * zoom), px(y * zoom)));
                let b = Bounds { origin: p, size: size(t.w, t.h) };
                for l in &t.lines { let _ = l.paint(p, t.lh, TextAlign::Left, Some(b), window, cx); p.y += l.size(t.lh).height; }
            }
            Op::Icon { i, b, c } => { let _ = window.paint_svg(place(b), gpui_kit_path(*i), None, TransformationMatrix::unit(), *c, cx); }
        }
    }
}
fn gpui_kit_path(i: Ico) -> SharedString { format!("{}{}.svg", crundi_theme::ICO_DIR, i.name()).into() }

impl Drawn {
    pub fn paint(&self, at: Point<Pixels>, zoom: f32, window: &mut Window, cx: &mut App) { paint_ops(&self.ops, at, zoom, window, cx); }
    pub fn paint_over(&self, at: Point<Pixels>, zoom: f32, window: &mut Window, cx: &mut App) { paint_ops(&self.over, at, zoom, window, cx); }
}

/// Lays a thing out: positions in the factory's units, words shaped at the zoom's step.
struct Pen<'a> { d: Drawn, step: f32, alpha: f32, words: bool, over: bool, window: &'a mut Window, cx: &'a App }

/// How words are set: size and line, weight, family.
#[derive(Clone, Copy)]
struct Set { size: f32, line: f32, medium: bool, mono: bool }
const fn set((size, line): (f32, f32), medium: bool) -> Set { Set { size, line, medium, mono: false } }
const fn mono((size, line): (f32, f32), medium: bool) -> Set { Set { size, line, medium, mono: true } }

/// Words this much too long still fit (a small size is set a little wider than its share).
const FITS: f32 = 2.0;

impl<'a> Pen<'a> {
    fn new(k: &Look, window: &'a mut Window, cx: &'a App) -> Self { Pen { d: Drawn::default(), step: of_step(k.step), alpha: 1.0, words: k.words, over: false, window, cx } }
    fn c(&self, c: Hsla) -> Hsla { Hsla { a: c.a * self.alpha, ..c } }
    fn put(&mut self, op: Op) { if self.over { self.d.over.push(op) } else { self.d.ops.push(op) } }
    fn fill(&mut self, b: Bx, r: f32, c: Hsla) { let c = self.c(c); self.put(Op::Fill { b, r, c }); }
    fn edge(&mut self, b: Bx, r: f32, w: f32, c: Hsla, dashed: bool) { let c = self.c(c); self.put(Op::Edge { b, r, w, c, dashed }); }
    fn icon(&mut self, i: Ico, x: f32, y: f32, s: f32, c: Hsla) { let c = self.c(c); self.put(Op::Icon { i, b: bx(x, y, s, s), c }); }
    fn dot(&mut self, k: DotLook, x: f32, y: f32) {
        let b = bx(x, y, z::DOT, z::DOT);
        match k { DotLook::Full(c) => self.fill(b, z::DOT / 2.0, c), DotLook::Ring => self.edge(b, z::DOT / 2.0, z::PORT_EDGE, T::t3(), false) }
    }
    /// Words on lines of `s.line` from (x, y), at most `max` wide (cut with "…"), on `lines` lines. Answers how wide and
    /// how high they are.
    #[allow(clippy::too_many_arguments)]
    fn text(&mut self, t: &str, s: Set, c: Hsla, x: f32, y: f32, max: Option<f32>, lines: usize) -> (f32, f32) {
        if t.is_empty() || !self.words { return (0.0, s.line); }
        let t = &*one_line(t);
        let c = self.c(c);
        let (step, w, cx) = (self.step, &mut *self.window, self.cx);
        let mut shape = |max: Option<f32>| { kept::shaped(); Txt::shape_in(if s.mono { T::MONO_DS } else { T::SANS }, t, px(s.size * step), if s.medium { T::W_500 } else { T::W_400 }, c, s.line / s.size, max.map(|m| px((m * step).max(1.0))), max.map(|_| lines), w, cx) };
        // One line is cut only if it is too long as it is set: the cut goes by each letter's own width, without the
        // kerning the card was measured with, and would take the end off words that fit.
        let whole = max.filter(|_| lines == 1).map(|m| (m, shape(None))).filter(|(m, t)| f32::from(t.w) <= (m + FITS) * step);
        let t = match whole { Some((_, t)) => t, None => shape(max) };
        let (w, n) = (f32::from(t.w) / self.step, t.lines.iter().map(|l| l.size(t.lh).height / t.lh).sum::<f32>().round().max(1.0));
        let line = f32::from(t.lh) / self.step;
        self.put(Op::Words { x, y: y + (s.line - line) / 2.0, t });
        (w, n * s.line)
    }
    /// The same, its middle at x.
    fn centred(&mut self, t: &str, s: Set, c: Hsla, x: f32, y: f32) {
        let (w, _) = self.text(t, s, c, 0.0, y, None, 1);
        let last = if self.over { self.d.over.last_mut() } else { self.d.ops.last_mut() };
        if let (true, Some(Op::Words { x: at, .. })) = (w > 0.0, last) { *at = x - w / 2.0; }
    }
}

#[derive(Clone, Copy)]
pub enum DotLook { Full(Hsla), Ring }

/// The state's dot (.ff-dot): at work green, waiting on you amber, done grey, not there yet a ring.
pub fn dot_look(d: Dot) -> DotLook {
    match d { Dot::Ok => DotLook::Full(T::ok()), Dot::Warn => DotLook::Full(T::warn()), Dot::Bad => DotLook::Full(T::bad()), Dot::Idle => DotLook::Full(T::t3()), Dot::Parked => DotLook::Ring }
}
fn chip_look(d: ChipDot) -> DotLook {
    match d { ChipDot::Live => DotLook::Full(T::ok()), ChipDot::Done => DotLook::Full(T::t3()), ChipDot::Unread => DotLook::Full(T::accent()), ChipDot::Parked => DotLook::Ring }
}
fn tone(t: Tone, plain: Hsla) -> Hsla { match t { Tone::Warn => T::warn(), Tone::Bad => T::bad(), _ => plain } }

// ─── What it is drawn from ───

/// How everything is drawn now: the zoom's step, whether words are high enough to read, whether the dots of people at
/// work are drawn by their own leaves (a run) or stand still in the card (a Dry run).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Look { pub step: u32, pub words: bool, pub moving: bool }
impl Look { pub fn at(zoom: f32, moving: bool) -> Look { Look { step: step(zoom), words: zoom * z::TITLE.0 >= z::WORDS_MIN, moving } } }

/// What a card shows: equal, it is not laid out again.
#[derive(Clone, PartialEq)]
struct CardKey { say: Rc<Say>, live: Option<CardLive>, w: u32, h: u32, look: Look }
#[derive(Clone, PartialEq)]
struct BoxKey { title: String, sub: String, branches: Vec<(String, String)>, warning: String, bad: bool, live: Option<CardLive>, h: u32, look: Look }
#[derive(Clone, PartialEq)]
struct HeadKey { title: String, sub: String, tone: Tone, w: u32, look: Look }
#[derive(Clone, PartialEq, Eq, Hash)]
struct WordsKey { words: String, tone: LineTone, chip: Option<(u8, i64)>, look: Look }

/// Whether someone is at work there, or its clock starts elsewhere, changes the card; when its clock started does not.
fn plain_clock(l: Option<&CardLive>) -> Option<CardLive> { l.map(|l| CardLive { since: l.since.map(|_| 0), ..l.clone() }) }

// ─── Cards ───

fn alpha(l: Option<&CardLive>) -> f32 { match l { Some(l) if l.not_started => z::O_IDLE, Some(l) if l.retired => z::O_RETIRED, _ => 1.0 } }

/// A step (.ff-node).
fn card(k: &Card, live: Option<&CardLive>, look: Look, window: &mut Window, cx: &App) -> Drawn {
    let mut p = Pen::new(&look, window, cx);
    let (s, w, h) = (&*k.say, k.at.rect.w as f32, k.at.rect.h as f32);
    p.alpha = alpha(live);
    let kind = &k.at.kind;
    let (dir, mgr) = (*kind == NodeKind::Director, *kind == NodeKind::Manager);
    let r = if k.small { z::SMALL_R } else { z::CARD_R };
    p.fill(bx(0.0, 0.0, w, h), r, if k.small || *kind == NodeKind::End { T::bg1() } else { T::bg2() });
    let edge = if !s.error.is_empty() { T::bad().opacity(0.7) } else if dir { T::warn().opacity(0.45) } else { T::line_2() };
    p.edge(bx(0.0, 0.0, w, h), r, 1.0, edge, *kind == NodeKind::Ask || live.is_some_and(|l| l.retired));
    let ic = if k.small { z::ICON_SMALL } else { z::ICON };
    let head = if dir { T::warn() } else if mgr { T::accent() } else if *kind == NodeKind::End { T::ok() } else { T::t3() };
    let x0 = 1.0 + z::PAD_X;
    p.icon(s.icon, x0, (h - ic) / 2.0, ic, head);
    let x = x0 + ic + z::GAP;
    let clock = live.is_some_and(|l| l.since.is_some());
    let right = match live { None => z::PAD_X, Some(_) if clock => z::PAD_CLOCK, Some(_) => z::PAD_DOT } + 1.0;
    let mut end = w - right;
    // A decision's round limit, at its right.
    let tag = live.filter(|l| !l.tag.is_empty()).map_or(&s.tag, |l| &l.tag);
    if !tag.is_empty() && p.words {
        let m = mono((z::WORDS, z::WORDS), true);
        let th = z::WORDS + 2.0 * z::TAG_PAD.1 + 2.0;
        let (tw, _) = p.text(tag, m, T::t2(), 0.0, (h - z::WORDS) / 2.0, None, 1);
        let bw = tw + 2.0 * z::TAG_PAD.0 + 2.0;
        if let Some(Op::Words { x, .. }) = p.d.ops.last_mut() { *x = end - bw + 1.0 + z::TAG_PAD.0; }
        p.edge(bx(end - bw, (h - th) / 2.0, bw, th), 4.0, 1.0, T::line_2(), false);
        end -= bw + z::GAP;
    }
    let own = live.filter(|l| !l.sub.is_empty());
    let sub = own.map_or(&s.sub, |l| &l.sub);
    let shows_sub = !k.small && !sub.is_empty();
    let block = if s.kind.is_empty() { 0.0 } else { z::KIND.1 } + z::TITLE.1 + if shows_sub { z::SUB.1 } else { 0.0 };
    let mut y = (h - block) / 2.0;
    let room = (end - x).max(8.0);
    if !s.kind.is_empty() { p.text(s.kind, set(z::KIND, true), head, x, y, Some(room), 1); y += z::KIND.1; }
    let mut tx = x;
    if live.is_some_and(|l| l.tick) { p.icon(Ico::Check, x, y + (z::TITLE.1 - z::TICK) / 2.0, z::TICK, T::t3()); tx += z::TICK + z::TICK_GAP; }
    p.text(&s.title, set(z::TITLE, true), if k.small { T::t2() } else { T::t1() }, tx, y, Some((end - tx).max(8.0)), 1);
    y += z::TITLE.1;
    if shows_sub { p.text(sub, set(z::SUB, false), tone(own.map_or(Tone::Plain, |l| l.tone), T::t3()), x, y, Some(room), 1); }
    if let Some(l) = live && !(look.moving && l.at_work()) { p.dot(dot_look(l.dot), w - 1.0 - z::STATE_AT.0 - z::DOT, 1.0 + z::STATE_AT.1); }
    // An output that leads nowhere yet says its name under its port.
    for (share, words) in &s.loose { p.centred(words, set(z::PORT_WORDS, false), T::t3(), w * share, h + z::PORT_WORDS_Y - z::PORT / 2.0); }
    if s.loose_finish && live.is_none() { p.text("Finish", set(z::PORT_WORDS, false), T::ok(), w - z::PORT / 2.0 + z::PORT_WORDS_X, (h - z::PORT_WORDS.1) / 2.0, None, 1); }
    p.over = true;
    if !s.error.is_empty() && live.is_none() {
        // Its first error, in a card of its own beside it (.ff-icard).
        let (ix, iw) = (w + z::ISSUE_GAP, z::ISSUE_W);
        let at = p.d.over.len();
        let tx = ix + 1.0 + z::ISSUE_PAD.0 + z::ISSUE_ICON + 6.0;
        let (_, th) = p.text(&s.error, set(z::ISSUE_TEXT, false), T::bad(), tx, 1.0 + z::ISSUE_PAD.1, Some(ix + iw - 1.0 - z::ISSUE_PAD.0 - tx), 12);
        p.icon(Ico::AlertCircle, ix + 1.0 + z::ISSUE_PAD.0, 2.0 + z::ISSUE_PAD.1, z::ISSUE_ICON, T::bad());
        let b = bx(ix, 0.0, iw, th + 2.0 * z::ISSUE_PAD.1 + 2.0);
        // (On the ground's own colour: a line under it does not show through its words.)
        p.fill(b, z::SMALL_R, T::bg0());
        p.fill(b, z::SMALL_R, T::bad_dim());
        p.edge(b, z::SMALL_R, 1.0, T::bad().opacity(0.5), false);
        p.d.over[at..].rotate_right(3);
    } else if s.warn && s.error.is_empty() {
        let c = z::WARN_ICON + 2.0;
        let (wx, wy) = (w + z::WARN_OUT - c, -z::WARN_OUT);
        p.fill(bx(wx, wy, c, c), c / 2.0, T::bg0());
        p.icon(Ico::AlertTriangle, wx + 1.0, wy + 1.0, z::WARN_ICON, T::warn());
    }
    p.d.w = w; p.d.h = h;
    p.d
}

/// A closed department (.ff-dept): its title line, its branches or what it is doing, its warning, its Finish.
fn dept(f: &Frame, live: Option<&CardLive>, look: Look, window: &mut Window, cx: &App) -> Drawn {
    let mut p = Pen::new(&look, window, cx);
    let (w, h) = (f.at.rect.w as f32, f.at.rect.h as f32);
    p.alpha = alpha(live);
    let edge = if f.bad { T::bad().opacity(0.55) } else if f.warn { T::warn().opacity(0.55) } else { T::accent().opacity(0.5) };
    p.fill(bx(0.0, 0.0, w, h), z::FRAME_R, T::bg0());
    p.fill(bx(0.0, 0.0, w, h), z::FRAME_R, T::accent().opacity(0.05));
    p.edge(bx(0.0, 0.0, w, h), z::FRAME_R, z::FRAME_EDGE, edge, true);
    let (x0, mut y) = (z::FRAME_EDGE + z::HEAD_AT.0, z::FRAME_EDGE + z::HEAD_AT.1);
    let end = w - z::FRAME_EDGE - z::DEPT_RIGHT;
    // Its dot, then its clock, at the end of the title line.
    let mut head_end = end - z::DEPT_GAP;
    if let Some(l) = live {
        let clock = if l.since.is_some() { CLOCK_W + z::HEAD_GAP } else { 0.0 };
        let dx = head_end - clock - z::DOT;
        if !(look.moving && l.at_work()) { p.dot(dot_look(l.dot), dx, y + (z::HEAD_TITLE.1 - z::DOT) / 2.0); }
        head_end = dx - z::DEPT_GAP;
    }
    p.icon(Ico::Crown, x0, y + (z::HEAD_TITLE.1 - z::HEAD_ICON) / 2.0, z::HEAD_ICON, T::accent());
    let tx = x0 + z::HEAD_ICON + z::HEAD_GAP;
    let (tw, _) = p.text(&f.at.title, set(z::HEAD_TITLE, true), T::accent(), tx, y, Some(head_end - tx), 1);
    let sx = tx + tw + z::DEPT_GAP;
    if head_end - sx > 24.0 { p.text(&f.at.sub, set(z::HEAD_SUB, false), T::t3(), sx, y + (z::HEAD_TITLE.1 - z::HEAD_SUB.1) / 2.0 + 0.5, Some(head_end - sx), 1); }
    p.icon(Ico::Max, w - z::TOGGLE_AT - (z::TOGGLE + z::ICON) / 2.0, z::TOGGLE_AT + (z::TOGGLE - z::ICON) / 2.0, z::ICON, T::accent());
    y += z::HEAD_TITLE.1 + z::DEPT_GAP;
    if let Some(l) = live.filter(|l| !l.sub.is_empty()) {
        let lh = 18.0;
        let mut lx = x0;
        if l.tick { p.icon(Ico::Check, lx, y + (lh - z::TICK) / 2.0, z::TICK, T::t3()); lx += z::TICK; } else { p.dot(dot_look(l.dot), lx, y + (lh - z::DOT) / 2.0); lx += z::DOT; }
        p.text(&l.sub, set((z::HEAD_SUB.0, lh), false), tone(l.tone, T::t2()), lx + z::DEPT_GAP, y, Some(end - lx - z::DEPT_GAP), 1);
    } else {
        let mut cx_ = x0;
        for (id, name) in &f.branches {
            let round = live.and_then(|l| l.rounds.iter().find(|r| r.0 == *id)).map(|r| format!("r{}", r.1));
            let at = p.d.ops.len();
            let (nw, _) = p.text(name, set((z::HEAD_SUB.0, z::CHIP_H), false), T::t2(), 0.0, y, None, 1);
            let rw = round.map(|t| { let (rw, _) = p.text(&t, mono((z::HEAD_SUB.0, z::CHIP_H), false), T::t3(), 0.0, y, None, 1); rw + z::CHIP_GAP }).unwrap_or(0.0);
            let cw = 2.0 + 2.0 * z::CHIP_PAD + z::ICON_SMALL + z::CHIP_GAP + nw + rw;
            if cx_ > x0 && cx_ + cw > end { cx_ = x0; y += z::CHIP_H + z::DEPT_GAP; for o in &mut p.d.ops[at..] { if let Op::Words { y: oy, .. } = o { *oy += z::CHIP_H + z::DEPT_GAP; } } }
            let ix = cx_ + 1.0 + z::CHIP_PAD;
            let mut wx = ix + z::ICON_SMALL + z::CHIP_GAP;
            for o in &mut p.d.ops[at..] { if let Op::Words { x, .. } = o { *x = wx; wx += nw + z::CHIP_GAP; } }
            p.icon(Ico::Branch, ix, y + (z::CHIP_H - z::ICON_SMALL) / 2.0, z::ICON_SMALL, T::t3());
            p.edge(bx(cx_, y, cw, z::CHIP_H), z::CHIP_R, 1.0, T::line_2(), false);
            cx_ += cw + z::DEPT_GAP;
        }
        if !f.at.warning.is_empty() {
            y += z::CHIP_H + z::DEPT_GAP;
            let c = if f.at.warning_error { T::bad() } else { T::warn() };
            p.icon(if f.at.warning_error { Ico::AlertCircle } else { Ico::AlertTriangle }, x0, y + 1.0, z::HEAD_ICON, c);
            p.text(&f.at.warning, set(z::HEAD_SUB, false), c, x0 + z::HEAD_ICON + z::HEAD_GAP, y, Some(end - x0 - z::HEAD_ICON - z::HEAD_GAP), 1);
        }
    }
    let (fw, _) = p.text("Finish", set(z::HEAD_SUB, false), T::ok(), 0.0, (h - z::HEAD_SUB.1) / 2.0, None, 1);
    if fw > 0.0 && let Some(Op::Words { x, .. }) = p.d.ops.last_mut() { *x = w - z::DEPT_FINISH - fw; }
    p.d.w = w; p.d.h = h;
    p.d
}

/// Room for a clock ("1:06:30") at the end of a closed department's title line.
pub const CLOCK_W: f32 = 48.0;

/// Where a card's moving dot is, from its corner, and where its clock's right end and middle are.
pub fn state_at(w: f32, closed: bool) -> ((f32, f32), (f32, f32)) {
    if closed {
        let (end, y) = (w - z::FRAME_EDGE - z::DEPT_RIGHT - z::DEPT_GAP, z::FRAME_EDGE + z::HEAD_AT.1 + z::HEAD_TITLE.1 / 2.0);
        return ((end - CLOCK_W - z::HEAD_GAP - z::DOT, y - z::DOT / 2.0), (end, y));
    }
    let (r, y) = (w - 1.0 - z::STATE_AT.0, 1.0 + z::STATE_AT.1);
    ((r - z::DOT, y), (r, y + z::DOT + z::STATE_GAP + z::CLOCK.1 / 2.0))
}

/// An open frame's title and its line (.ff-frame-head); the Director's in amber, without a crown or a toggle.
fn frame_head(f: &Frame, sub: &str, t: Tone, look: Look, window: &mut Window, cx: &App) -> Drawn {
    let mut p = Pen::new(&look, window, cx);
    let (x0, y) = (z::FRAME_EDGE + z::HEAD_AT.0, z::FRAME_EDGE + z::HEAD_AT.1);
    let w = f.at.rect.w as f32;
    let room = w - x0 - z::HEAD_RIGHT;
    let mut x = x0;
    let c = if f.at.director { T::warn() } else { T::accent() };
    if !f.at.director {
        p.icon(Ico::Crown, x, y + (z::HEAD_TITLE.1 - z::HEAD_ICON) / 2.0, z::HEAD_ICON, c);
        x += z::HEAD_ICON + z::HEAD_GAP;
        p.icon(Ico::Min, w - z::TOGGLE_AT - (z::TOGGLE + z::ICON) / 2.0, z::TOGGLE_AT + (z::TOGGLE - z::ICON) / 2.0, z::ICON, c);
    }
    p.text(&f.at.title, set(z::HEAD_TITLE, true), c, x, y, Some(room - (x - x0)), 1);
    p.text(sub, set(z::HEAD_SUB, false), tone(t, T::t3()), x0, y + z::HEAD_TITLE.1 + 2.0, Some(room), 1);
    p.d
}

// ─── Lines ───

/// A line's colour, by what comes first: chosen, wrong, the way to the work now, a return, a Finish, a note, taken.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum LineTone { Sel, Bad, Hot, Return, Finish, Note, Used, Flow }

pub fn line_tone(l: &Line, live: Option<&LineLive>, bad: bool) -> LineTone {
    if bad { LineTone::Bad } else if live.is_some_and(|x| x.hot) { LineTone::Hot } else {
        match l.kind {
            LineKind::Return => LineTone::Return,
            LineKind::Finish => LineTone::Finish,
            LineKind::Note => LineTone::Note,
            _ if live.is_some_and(|x| x.used) => LineTone::Used,
            _ => LineTone::Flow,
        }
    }
}

impl LineTone {
    pub fn stroke(self) -> Hsla {
        match self {
            LineTone::Sel | LineTone::Return => T::accent(),
            LineTone::Bad => T::bad().opacity(0.7),
            LineTone::Hot | LineTone::Finish => T::ok(),
            LineTone::Note => T::warn(),
            LineTone::Used => T::t3(),
            LineTone::Flow => T::line_2(),
        }
    }
    /// Its words, and their edge.
    fn words(self) -> (Hsla, Hsla) {
        match self {
            LineTone::Sel => (T::t1(), T::accent()),
            LineTone::Bad => (T::bad(), T::bad().opacity(0.5)),
            LineTone::Flow => (T::t2(), T::line_2()),
            t => { let c = t.stroke(); (c, c.opacity(0.5)) }
        }
    }
}

/// The words on a line (.ff-elabel): on their own ground, so the line does not run through them.
fn words(k: &WordsKey, window: &mut Window, cx: &App) -> Drawn {
    let mut p = Pen::new(&k.look, window, cx);
    let (c, edge) = k.tone.words();
    let h = crundi_core::flow::words::WORDS_H as f32;
    let mut x = 1.0 + z::WORDS_PAD;
    if let Some((d, _)) = k.chip { p.dot(chip_look(CHIPS[d as usize]), x, (h - z::DOT) / 2.0); x += z::DOT + z::WORDS_GAP; }
    let (w, _) = p.text(&k.words, set((z::WORDS, h), false), c, x, 0.0, None, 1);
    // (Too small to read: as wide as core reckons them.)
    x += if w > 0.0 { w } else { k.words.chars().count() as f32 * 6.2 };
    if let Some((_, n)) = k.chip.filter(|c| c.1 > 0) { x += z::WORDS_GAP; let (w, _) = p.text(&format!("r{n}"), mono((z::WORDS, h), false), T::t3(), x, 0.0, None, 1); x += w.max(8.0); }
    let b = bx(0.0, 0.0, x + z::WORDS_PAD + 1.0, h);
    p.fill(b, z::WORDS_R, T::bg1());
    p.edge(b, z::WORDS_R, 1.0, edge, false);
    p.d.w = b.w; p.d.h = h;
    p.d.ops.rotate_right(2);
    p.d
}
const CHIPS: [ChipDot; 4] = [ChipDot::Live, ChipDot::Done, ChipDot::Unread, ChipDot::Parked];

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Dash { None, Note, Job }

/// A line's path in the factory's units: corners of 6, its dashes, its arrow's head at the end.
pub fn line_path(pts: &[P], dash: Dash, width: f32) -> Option<Path<Pixels>> {
    kept::pathed();
    if pts.len() < 2 { return None; }
    let at = |q: &P| (q.x as f32, q.y as f32);
    let pt = |(x, y): (f32, f32)| point(px(x), px(y));
    let mut b = PathBuilder::stroke(px(width));
    match dash { Dash::None => {} Dash::Note => b = b.dash_array(&[px(z::DASH_NOTE.0), px(z::DASH_NOTE.1)]), Dash::Job => b = b.dash_array(&[px(z::DASH_JOB.0), px(z::DASH_JOB.1)]) }
    b.move_to(pt(at(&pts[0])));
    for w in pts.windows(3) {
        let (a, m, c) = (at(&w[0]), at(&w[1]), at(&w[2]));
        let (la, lc) = ((a.0 - m.0).hypot(a.1 - m.1), (c.0 - m.0).hypot(c.1 - m.1));
        let r = z::CORNER.min(la / 2.0).min(lc / 2.0);
        if r < 0.1 { b.line_to(pt(m)); continue; }
        let to = |q: (f32, f32), l: f32| (m.0 + (q.0 - m.0) / l * r, m.1 + (q.1 - m.1) / l * r);
        b.line_to(pt(to(a, la)));
        b.curve_to(pt(to(c, lc)), pt(m));
    }
    let end = at(&pts[pts.len() - 1]);
    b.line_to(pt(end));
    let mut path = b.build().ok()?;
    // The arrow's head, along its last run.
    let from = pts.iter().rev().map(at).find(|q| (q.0 - end.0).hypot(q.1 - end.1) > 0.5)?;
    let l = (end.0 - from.0).hypot(end.1 - from.1);
    let (ux, uy) = ((end.0 - from.0) / l, (end.1 - from.1) / l);
    let (back, side) = (9.0 * z::ARROW, 4.0 * z::ARROW);
    let mut a = PathBuilder::fill();
    a.add_polygon(&[pt((end.0 - ux * back - uy * side, end.1 - uy * back + ux * side)), pt(end), pt((end.0 - ux * back + uy * side, end.1 - uy * back - ux * side))], true);
    if let Ok(a) = a.build() { path.bounds = path.bounds.union(&a.bounds); path.vertices.extend(a.vertices); }
    Some(path)
}

/// An edge thinner than a pixel is drawn one wide: fainter by as much, as a browser has it.
pub fn faint(c: Hsla, w: f32, window: &Window) -> Hsla { c.opacity((w * window.scale_factor().max(1.0)).min(1.0)) }

/// How wide a line is drawn at a zoom, in the factory's units, and what is left of its colour. Under a pixel, parts of a
/// line would fall between two: it is made a pixel wide or a little more, in few steps, so that a zoom makes few paths.
pub fn line_width(zoom: f32, window: &Window) -> (f32, f32) {
    let one = 1.0 / (zoom * window.scale_factor().max(1.0)).max(0.01);
    let mut w = z::LINE_W;
    while w < one { w *= 1.5; }
    (w, z::LINE_W / w)
}

/// A path at a place and zoom.
pub fn paint_path(p: &Path<Pixels>, at: Point<Pixels>, zoom: f32, c: Hsla, window: &mut Window) {
    let mut p = p.clone();
    for v in &mut p.vertices { v.xy_position = point(v.xy_position.x * zoom, v.xy_position.y * zoom) + at; }
    p.bounds = Bounds { origin: point(p.bounds.origin.x * zoom, p.bounds.origin.y * zoom) + at, size: size(p.bounds.size.width * zoom, p.bounds.size.height * zoom) };
    window.paint_path(p, c);
}

// ─── What is kept ───

/// The cards, heads, words and paths laid out so far, by what they show. Each card keeps its last few zoom steps, so a
/// zoom there and back shapes nothing.
#[derive(Default)]
pub struct Kept {
    cards: HashMap<String, Vec<(CardKey, Rc<Drawn>)>>,
    boxes: HashMap<String, Vec<(BoxKey, Rc<Drawn>)>>,
    heads: HashMap<String, Vec<(HeadKey, Rc<Drawn>)>>,
    words: HashMap<WordsKey, Rc<Drawn>>,
    paths: HashMap<u64, Option<Rc<Path<Pixels>>>>,
}
const STEPS_KEPT: usize = 4;
const LINES_KEPT: usize = 4000;

fn take<K: PartialEq>(list: &mut Vec<(K, Rc<Drawn>)>, k: K, make: impl FnOnce() -> Drawn) -> Rc<Drawn> {
    if let Some(i) = list.iter().position(|(h, _)| *h == k) { let d = list.remove(i); let r = d.1.clone(); list.push(d); return r; }
    if list.len() >= STEPS_KEPT { list.remove(0); }
    let d = Rc::new(make());
    list.push((k, d.clone()));
    d
}

impl Kept {
    pub fn card(&mut self, c: &Card, live: Option<&CardLive>, look: Look, window: &mut Window, cx: &App) -> Rc<Drawn> {
        let live = plain_clock(live);
        let k = CardKey { say: c.say.clone(), live: live.clone(), w: c.at.rect.w as u32, h: c.at.rect.h as u32, look };
        take(self.cards.entry(c.at.id.clone()).or_default(), k, || { kept::carded(); card(c, live.as_ref(), look, window, cx) })
    }
    pub fn dept(&mut self, f: &Frame, live: Option<&CardLive>, look: Look, window: &mut Window, cx: &App) -> Rc<Drawn> {
        let live = plain_clock(live);
        let k = BoxKey { title: f.at.title.clone(), sub: f.at.sub.clone(), branches: f.branches.clone(), warning: f.at.warning.clone(), bad: f.at.warning_error, live: live.clone(), h: f.at.rect.h as u32, look };
        take(self.boxes.entry(f.at.id.clone()).or_default(), k, || { kept::carded(); dept(f, live.as_ref(), look, window, cx) })
    }
    pub fn head(&mut self, f: &Frame, live: &Live, look: Look, window: &mut Window, cx: &App) -> Rc<Drawn> {
        let id = if f.at.director { DIRECTOR } else { &f.at.id };
        let (sub, t) = live.frames.get(id).filter(|l| !l.0.is_empty()).map_or((f.at.sub.as_str(), Tone::Plain), |l| (l.0.as_str(), l.1));
        let k = HeadKey { title: f.at.title.clone(), sub: sub.to_string(), tone: t, w: f.at.rect.w as u32, look };
        take(self.heads.entry(id.to_string()).or_default(), k, || frame_head(f, sub, t, look, window, cx))
    }
    pub fn words(&mut self, l: &Line, live: Option<&LineLive>, tone: LineTone, look: Look, window: &mut Window, cx: &App) -> Option<Rc<Drawn>> {
        let chip = live.and_then(|x| x.chip).map(|(d, n)| (CHIPS.iter().position(|c| *c == d).unwrap_or(0) as u8, n));
        let words = live_words(&l.words, live);
        if words.is_empty() && chip.is_none() { return None; }
        Some(self.pill(words, tone, chip, look, window, cx))
    }
    fn pill(&mut self, w: String, tone: LineTone, chip: Option<(u8, i64)>, look: Look, window: &mut Window, cx: &App) -> Rc<Drawn> {
        let k = WordsKey { words: w, tone, chip, look };
        if self.words.len() > LINES_KEPT { self.words.clear(); }
        if let Some(d) = self.words.get(&k) { return d.clone(); }
        let d = Rc::new(words(&k, window, cx));
        self.words.insert(k, d.clone());
        d
    }
    /// The word on a job's line.
    pub fn job(&mut self, look: Look, window: &mut Window, cx: &App) -> Rc<Drawn> { self.pill("Job".into(), LineTone::Return, None, look, window, cx) }
    /// A line's path, by its points: one that did not move is not made again, whatever else is new.
    pub fn path(&mut self, pts: &[P], dash: Dash, width: f32) -> Option<Rc<Path<Pixels>>> {
        let mut h = std::hash::DefaultHasher::new();
        for q in pts { (q.x.to_bits(), q.y.to_bits()).hash(&mut h); }
        (dash, width.to_bits()).hash(&mut h);
        if self.paths.len() > LINES_KEPT { self.paths.clear(); }
        self.paths.entry(h.finish()).or_insert_with(|| line_path(pts, dash, width).map(Rc::new)).clone()
    }
    pub fn line(&mut self, l: &Line, width: f32) -> Option<Rc<Path<Pixels>>> { self.path(&l.points, if is_note(l) { Dash::Note } else { Dash::None }, width) }
}

/// A card's live state: its own, or its closed box's.
pub fn box_live<'a>(live: &'a Live, id: &str) -> Option<&'a CardLive> { live.cards.get(&closed_key(id)) }

/// How much was laid out (for the tests: what a pan, a zoom or a run's news costs).
pub mod kept {
    use std::cell::Cell;
    #[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
    pub struct Made { pub cards: usize, pub texts: usize, pub paths: usize }
    thread_local! { static MADE: Cell<Made> = const { Cell::new(Made { cards: 0, texts: 0, paths: 0 }) }; }
    fn add(f: impl FnOnce(&mut Made)) { MADE.with(|m| { let mut v = m.get(); f(&mut v); m.set(v); }); }
    pub(super) fn carded() { add(|m| m.cards += 1); }
    pub(super) fn shaped() { add(|m| m.texts += 1); }
    pub(super) fn pathed() { add(|m| m.paths += 1); }
    /// Since the last look.
    #[cfg(test)]
    pub fn take() -> Made { MADE.with(|m| m.replace(Made::default())) }
}

// ─── Measuring ───

/// Words' widths at zoom 1, each measured once.
#[derive(Default)]
pub struct Ruler { had: HashMap<(String, u32, bool, bool), f64>, text: Option<Rc<WindowTextSystem>> }
pub struct Measured<'a> { pub ruler: &'a mut Ruler, pub cx: &'a App }

impl Measure for Measured<'_> {
    fn width(&mut self, text: &str, size: f32, medium: bool, mono: bool) -> f64 {
        if text.is_empty() { return 0.0; }
        let k = (text.to_string(), size.to_bits(), medium, mono);
        if let Some(w) = self.ruler.had.get(&k) { return *w; }
        let sys = self.ruler.text.get_or_insert_with(|| Rc::new(WindowTextSystem::new(self.cx.text_system().clone())));
        let font = Font { family: if mono { T::MONO_DS } else { T::SANS }.into(), weight: if medium { T::W_500 } else { T::W_400 }, ..crundi_theme::ui_font() };
        let one = one_line(text);
        let run = TextRun { len: one.len(), font, color: T::t1(), background_color: None, underline: None, strikethrough: None };
        let w = f32::from(sys.layout_line(&one, px(size), &[run], None).width) as f64;
        if self.ruler.had.len() > LINES_KEPT { self.ruler.had.clear(); }
        self.ruler.had.insert(k, w);
        w
    }
}
