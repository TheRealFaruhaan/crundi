//! A line of code in a diff, a blame or a conflict (`.gd-l`), painted by one
//! element: its numbers, its sign, its text in Geist Mono 12 with the
//! syntax's colours, and the changed words. Rows are 20 high; in a panel
//! (`compact`) a long line breaks where the width ends and takes as many
//! rows as it needs. In the open the numbers and the sign stand still and the
//! text moves under them, all rows (and both panes) together.
//!
//! - `CodeArea`: what the rows of a list share: what is laid out (kept while a
//!   line, its look and, compact, its width stay the same, so scrolling only
//!   paints), how far the text is moved, and the selection.
//! - `code_area(&area, rows, line)`: the list's box: select and copy (the
//!   words only, never the numbers or the sign), the sideways wheel, ← → and
//!   the bar.
//! - `code_row(key, line, look, &area)`: a row. `on_number`: a press on its
//!   numbers and the rows passed while it is held.

use crate::{part::at, ref_drag::Scroller, sizes::*};
use gpui::prelude::FluentBuilder as _;
use crundi_theme::T;
use gpui::*;
use std::{cell::{Cell, RefCell}, collections::HashMap, ops::Range, rc::Rc};

/// What a line is: as it was, added, removed, nothing on this side (the
/// hatched filler of two panes), or a remark ("No newline at the end").
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum CodeKind { #[default] Same, Add, Del, Gap, Note }

/// A line: its numbers (one in a pane of two, two in one pane; `None` leaves
/// the column empty), its text, the syntax's colours and the changed words
/// (byte ranges of the text).
#[derive(Clone, PartialEq, Debug, Default)]
pub struct CodeLine { pub kind: CodeKind, pub numbers: Vec<Option<u32>>, pub text: String, pub colors: Vec<(Range<usize>, Hsla)>, pub words: Vec<Range<usize>> }

impl CodeLine {
    pub fn new(kind: CodeKind, numbers: impl Into<Vec<Option<u32>>>, text: impl Into<String>) -> Self { CodeLine { kind, numbers: numbers.into(), text: text.into(), ..Default::default() } }
    pub fn colors(mut self, c: Vec<(Range<usize>, Hsla)>) -> Self { self.colors = c; self }
    pub fn words(mut self, w: Vec<Range<usize>>) -> Self { self.words = w; self }
}

/// How the lines of one file are drawn: the digits of its longest number,
/// one of two panes (no sign), a panel's narrow one.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct CodeLook { pub digits: usize, pub pane: bool, pub compact: bool }

impl CodeLook {
    /// The column of a number (`--gd-no`; compact `max(32, digits + 8)`).
    pub fn number_w(&self) -> Pixels {
        let d = T::TX_META * (CH_MONO * self.digits.max(1) as f32);
        if self.compact { (d + T::S_2).max(CODE_NO_COMPACT) } else { d + T::S_4 }
    }
    fn sign_w(&self) -> Pixels { if self.pane { px(0.) } else if self.compact { CODE_SIGN_COMPACT } else { CODE_SIGN } }
    /// Before the text and after it.
    fn pads(&self) -> (Pixels, Pixels) { if self.compact { (px(0.), T::S_3) } else { (if self.pane { T::S_3 } else { T::S_2 }, T::S_6) } }
    fn code_x(&self, numbers: usize) -> Pixels { self.number_w() * numbers as f32 + self.sign_w() + self.pads().0 }
    /// The width a line of `chars` columns wants (the longest one's is the
    /// scrolled width of the file).
    pub fn width(&self, numbers: usize, chars: usize) -> Pixels { self.code_x(numbers) + T::TX_META * (CH_MONO * chars as f32) + self.pads().1 }
}

/// The text as it is drawn (a tab as spaces to the next stop of 4, no line
/// ends), and where each byte of it went.
fn stops(text: &str) -> (String, Vec<usize>) {
    let mut out = String::with_capacity(text.len() + 16);
    let mut col = 0;
    let mut to = vec![0; text.len() + 1];
    for (i, c) in text.char_indices() {
        to[i..i + c.len_utf8()].fill(out.len());
        match c {
            '\t' => { let n = CODE_TAB - col % CODE_TAB; out.extend(std::iter::repeat_n(' ', n)); col += n; }
            '\r' | '\n' => {}
            c => { out.push(c); col += 1; }
        }
    }
    to[text.len()] = out.len();
    (out, to)
}

/// A tab's text as spaces to the next stop of 4, with the ranges moved along.
pub(crate) fn untab(text: &str, ranges: &mut [Range<usize>]) -> String {
    if !text.contains(['\t', '\r', '\n']) { return text.to_string(); }
    let (out, to) = stops(text);
    for r in ranges { *r = to[r.start.min(text.len())]..to[r.end.min(text.len())]; }
    out
}

/// A row of a laid out line: its text, and where its changed words stand.
pub struct Piece { line: ShapedLine, words: Vec<(Pixels, Pixels)> }
pub struct Laid { rows: Vec<Piece>, w: Pixels }

/// The laid out lines of one list, by their side and the caller's number for
/// each.
#[derive(Default)]
struct CodeCache(RefCell<HashMap<(usize, usize), Kept>>);
struct Kept { line: Rc<CodeLine>, look: CodeLook, wrap: Option<Pixels>, laid: Rc<Laid> }

/// More than a window shows: past it the cache starts again.
const KEEP: usize = 600;

impl CodeCache {
    /// The line laid out, and whether other words stood at its number before.
    fn laid(&self, key: (usize, usize), line: &Rc<CodeLine>, look: CodeLook, wrap: Option<Pixels>, window: &mut Window) -> (Rc<Laid>, bool) {
        let mut other = false;
        if let Some(k) = self.0.borrow().get(&key) {
            let same = Rc::ptr_eq(&k.line, line) || k.line == *line;
            if same && k.look == look && k.wrap == wrap { return (k.laid.clone(), false); }
            other = !same && k.line.text != line.text;
        }
        let laid = Rc::new(lay(line, wrap, window));
        let mut m = self.0.borrow_mut();
        if m.len() >= KEEP { m.clear(); }
        m.insert(key, Kept { line: line.clone(), look, wrap, laid: laid.clone() });
        (laid, other)
    }
}

fn mono_run(len: usize, color: Hsla) -> TextRun { TextRun { len, font: font(T::MONO_DS), color, background_color: None, underline: None, strikethrough: None } }

/// The line's text shaped, broken at `wrap` (anywhere, `word-break: break-all`).
fn lay(line: &CodeLine, wrap: Option<Pixels>, window: &mut Window) -> Laid {
    let mut ranges: Vec<Range<usize>> = line.colors.iter().map(|c| c.0.clone()).chain(line.words.iter().cloned()).collect();
    let text = untab(&line.text, &mut ranges);
    let words = ranges.split_off(line.colors.len());
    let base = match line.kind { CodeKind::Add | CodeKind::Del => T::t1(), CodeKind::Note => T::t3(), _ => T::t2() };
    let mut runs = vec![];
    let mut from = 0;
    for (r, (_, c)) in ranges.iter().zip(&line.colors) {
        if r.start < from || r.end <= r.start || r.end > text.len() { continue; }
        if r.start > from { runs.push(mono_run(r.start - from, base)); }
        runs.push(mono_run(r.len(), *c));
        from = r.end;
    }
    if from < text.len() { runs.push(mono_run(text.len() - from, base)); }
    if line.kind == CodeKind::Note { for r in &mut runs { r.font = font(T::SANS); } }
    let mut rest = window.text_system().shape_line(text.clone().into(), T::TX_META, &runs, None);
    let w = rest.width();
    let mut rows = vec![];
    let mut off = 0;
    loop {
        let len = rest.len();
        let cut = wrap.filter(|w| rest.width() > *w).and_then(|w| rest.index_for_x(w)).map(|ix| {
            // At least one character a row, however narrow.
            let first = text[off..].chars().next().map_or(1, char::len_utf8);
            ix.max(first)
        }).filter(|ix| *ix < len);
        let (head, tail) = match cut { Some(ix) => { let (a, b) = rest.split_at(ix); (a, Some(b)) } None => (rest, None) };
        let end = off + cut.unwrap_or(len);
        let on = words.iter().filter_map(|r| {
            let (a, b) = (r.start.max(off), r.end.min(end));
            (a < b).then(|| (head.x_for_index(a - off), head.x_for_index(b - off)))
        }).collect();
        rows.push(Piece { line: head, words: on });
        off = end;
        match tail { Some(t) => rest = t, None => break }
    }
    Laid { rows, w }
}

/// What is told of a press on the numbers: it went down on one (`index`:
/// which of the row's), it came to this row with the button held, and it was
/// let go (told once, by whichever row hears it first).
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum NumberPress { Down { index: usize, modifiers: Modifiers }, Over, Up }

type OnNumber = Rc<dyn Fn(NumberPress, &mut Window, &mut App)>;

/// The line drawn, in an `area`. `key`: its number in its list, from the top.
pub fn code_row(key: usize, line: Rc<CodeLine>, look: CodeLook, area: &CodeArea) -> CodeRow {
    CodeRow { side: 0, key, line, look, area: area.clone(), picked: false, on_number: None }
}

pub struct CodeRow { side: usize, key: usize, line: Rc<CodeLine>, look: CodeLook, area: CodeArea, picked: bool, on_number: Option<OnNumber> }

impl CodeRow {
    /// Of two panes, the second (1): a selection stays in the one it began in.
    pub fn side(mut self, side: usize) -> Self { self.side = side; self }
    /// Among the lines picked for a message or a stage.
    pub fn picked(mut self, on: bool) -> Self { self.picked = on; self }
    /// A press on its numbers, and the rows it passes while it is held.
    pub fn on_number(mut self, f: impl Fn(NumberPress, &mut Window, &mut App) + 'static) -> Self { self.on_number = Some(Rc::new(f)); self }

    fn numbers_w(&self) -> Pixels { self.look.number_w() * self.line.numbers.len() as f32 }
    fn laid(&self, wrap: Option<Pixels>, window: &mut Window) -> Rc<Laid> {
        let (laid, other) = self.area.0.cache.laid((self.side, self.key), &self.line, self.look, wrap, window);
        // Other words under a selection: it would cover what nobody chose.
        if other { self.area.lost(self.side, self.key); }
        laid
    }
}

impl IntoElement for CodeRow { type Element = Self; fn into_element(self) -> Self { self } }

/// A row as it stands on the window, for the pointer.
#[derive(Clone)]
struct Stands { side: usize, key: usize, line: Rc<CodeLine>, laid: Rc<Laid>, b: Bounds<Pixels>, text_x: Pixels }

impl Stands {
    /// The byte of the line under a point, text scrolled by `off`.
    fn byte(&self, p: Point<Pixels>, off: Pixels) -> usize {
        let row = (((p.y - self.b.top()) / CODE_ROW).max(0.) as usize).min(self.laid.rows.len() - 1);
        let from: usize = self.laid.rows[..row].iter().map(|r| r.line.len()).sum();
        let drawn = from + self.laid.rows[row].line.closest_index_for_x((p.x - self.text_x + off).max(px(0.)));
        let t = &self.line.text;
        if !t.contains(['\t', '\r', '\n']) { return drawn.min(t.len()); }
        let to = stops(t).1;
        t.char_indices().map(|(i, _)| i).chain([t.len()]).min_by_key(|i| to[*i].abs_diff(drawn)).unwrap_or(0)
    }
    /// The selection's end for a pointer at `p`: in this row, or (a header or
    /// nothing under it) at the end of the last row above it.
    fn reach(&self, p: Point<Pixels>, end: Place, off: Pixels) -> Place {
        if p.y >= self.b.top() && p.y < self.b.bottom() { return (self.key, self.byte(p, off)); }
        if p.y >= self.b.bottom() && end.0 < self.key { return (self.key, whole(&self.line.text)); }
        if p.y < self.b.top() && end.0 > self.key { return (self.key, 0); }
        end
    }
}

/// The length of a line without its line end.
fn whole(t: &str) -> usize { t.trim_end_matches(['\r', '\n']).len() }

impl Element for CodeRow {
    type RequestLayoutState = ();
    type PrepaintState = (Rc<Laid>, Option<Hitbox>, Hitbox);

    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> { None }

    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, ()) {
        let mut style = Style::default();
        style.size.width = relative(1.).into();
        style.flex_shrink = 0.;
        if !self.look.compact {
            style.size.height = CODE_ROW.into();
            return (window.request_layout(style, [], cx), ());
        }
        let me = CodeRow { area: self.area.clone(), line: self.line.clone(), on_number: None, ..*self };
        let (x, pad) = (self.look.code_x(self.line.numbers.len()), self.look.pads().1);
        (window.request_measured_layout(style, move |known, avail, window, _| {
            let w = known.width.unwrap_or(match avail.width { AvailableSpace::Definite(w) => w, _ => px(0.) });
            let rows = if w > px(0.) { me.laid(Some((w - x - pad).max(px(1.))), window).rows.len() } else { 1 };
            size(w, CODE_ROW * rows as f32)
        }), ())
    }

    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, b: Bounds<Pixels>, _: &mut (), window: &mut Window, cx: &mut App) -> Self::PrepaintState {
        let (x, (before, after)) = (self.look.code_x(self.line.numbers.len()), self.look.pads());
        let laid = self.laid(self.look.compact.then(|| (b.size.width - x - after).max(px(1.))), window);
        let area = self.area.0.clone();
        area.view.set(Some(window.current_view()));
        if self.look.compact { area.long.set(px(0.)); area.off.set(px(0.)); } else {
            let room = b.size.width - (x - before);
            area.room.set(if self.side == 0 { room } else { room.min(area.room.get()) });
            area.long.set(area.long.get().max(before + laid.w + after));
        }
        // The list scrolled under a pointer held past its edge.
        let row = self.stands(b, &laid);
        if area.held.get() && let Some(p) = area.edge_at.get() {
            if let Some(mut s) = area.sel.get() && s.side == self.side { s.b = row.reach(area.inside(p), s.b, area.off()); area.sel.set(Some(s)); }
        }
        if let (Some(p), Some(on), Some(at)) = (area.edge_at.get(), &self.on_number, area.pick.get()) && at != (self.side, self.key) && b.contains(&area.inside(p)) {
            area.pick.set(Some((self.side, self.key)));
            let on = on.clone();
            window.defer(cx, move |window, cx| on(NumberPress::Over, window, cx));
        }
        let hit = self.on_number.is_some().then(|| window.insert_hitbox(Bounds::new(b.origin, size(self.numbers_w(), b.size.height)), HitboxBehavior::Normal));
        let from = self.numbers_w() + self.look.sign_w();
        let text = window.insert_hitbox(Bounds::new(point(b.left() + from, b.top()), size((b.size.width - from).max(px(0.)), b.size.height)), HitboxBehavior::Normal);
        (laid, hit, text)
    }

    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, b: Bounds<Pixels>, _: &mut (), (laid, hit, text): &mut Self::PrepaintState, window: &mut Window, cx: &mut App) {
        let tone = match self.line.kind { CodeKind::Add => Some(T::ok()), CodeKind::Del => Some(T::bad()), _ => None };
        if let Some(c) = tone { window.paint_quad(fill(b, at(c, CODE_LINE))); }
        if self.line.kind == CodeKind::Gap { window.paint_quad(fill(b, pattern_slash(at(T::line(), 0.5), 1., 5.))); }

        // The numbers, their fill first: picked, or the one under the pointer.
        let (n, no_w) = (self.line.numbers.len(), self.look.number_w());
        let numbers = Bounds::new(b.origin, size(self.numbers_w(), b.size.height));
        let left = b.left();
        let which = move |h: &Hitbox, window: &Window| h.is_hovered(window).then(|| (((window.mouse_position().x - left) / no_w).max(0.) as usize).min(n.saturating_sub(1)));
        let over = hit.as_ref().and_then(|h| which(h, window));
        if self.picked {
            window.paint_quad(fill(numbers, at(T::accent(), CODE_PICK)));
            window.paint_quad(fill(Bounds::new(b.origin, size(SEL_W, b.size.height)), T::accent()));
        } else if let Some(i) = over { window.paint_quad(fill(Bounds::new(point(left + no_w * i as f32, b.top()), size(no_w, b.size.height)), T::bg3())); }
        let right = if self.look.compact { T::S_2 / 2. } else { T::S_2 };
        for (i, no) in self.line.numbers.iter().enumerate() {
            let Some(no) = no else { continue };
            let t = no.to_string();
            let run = mono_run(t.len(), if self.picked || over == Some(i) { T::t1() } else { T::t3() });
            let l = window.text_system().shape_line(t.into(), T::TX_META, &[run], None);
            let _ = l.paint(point(left + no_w * (i + 1) as f32 - right - l.width(), b.top()), CODE_ROW, TextAlign::Left, None, window, cx);
        }
        if let (false, Some(c)) = (self.look.pane, tone) {
            let t = if self.line.kind == CodeKind::Add { "+" } else { "\u{2212}" };
            let l = window.text_system().shape_line(t.into(), T::TX_META, &[mono_run(t.len(), c)], None);
            let _ = l.paint(point(left + self.numbers_w() + (self.look.sign_w() - l.width()) / 2., b.top()), CODE_ROW, TextAlign::Left, None, window, cx);
        }

        // The text, under the still numbers: moved by the area's offset and cut after them.
        let row = self.stands(b, laid);
        let area = self.area.0.clone();
        let x = row.text_x - area.off();
        let sel = self.area.on(self.side, self.key, &self.line.text).filter(|_| area.focus.is_focused(window));
        window.with_content_mask(Some(ContentMask { bounds: text.bounds }), |window| {
            let mut from = 0;
            for (i, p) in laid.rows.iter().enumerate() {
                let y = b.top() + CODE_ROW * i as f32;
                let band = |a: Pixels, z: Pixels| Bounds::new(point(x + a, y), size(z - a, CODE_ROW));
                if let Some(c) = tone { for (a, z) in &p.words { window.paint_quad(fill(band(*a, *z), at(c, CODE_WORD)).corner_radii(R_MARK)); } }
                let to = from + p.line.len();
                if let Some((s, open)) = &sel {
                    let (a, z) = (s.start.max(from), s.end.min(to));
                    if a < z { window.paint_quad(fill(band(p.line.x_for_index(a - from), p.line.x_for_index(z - from)), T::selection())); }
                    // An empty line in the middle shows it is in it.
                    else if *open && to == 0 { window.paint_quad(fill(band(px(0.), T::TX_META * CH_MONO), T::selection())); }
                }
                let _ = p.line.paint(point(x, y), CODE_ROW, TextAlign::Left, None, window, cx);
                from = to;
            }
        });

        // Its words are selected by the pointer.
        if self.line.kind != CodeKind::Gap { window.set_cursor_style(CursorStyle::IBeam, text); }
        let (a, r, h) = (area.clone(), row.clone(), text.clone());
        window.on_mouse_event(move |e: &MouseDownEvent, phase, window, cx| {
            if phase != DispatchPhase::Bubble || e.button != MouseButton::Left || !h.is_hovered(window) { return; }
            let i = r.byte(e.position, a.off());
            let t = &r.line.text;
            let (from, to) = match e.click_count { 1 => (i, i), 2 => { let w = crate::sel_text::word_at(t, i); (w.start, w.end) } _ => (0, whole(t)) };
            a.sel.set(Some(Sel { side: r.side, a: (r.key, from), b: (r.key, to) }));
            a.held.set(true);
            a.focus.focus(window, cx);
            // Its keys stay: the view under it would take them by the same press.
            window.prevent_default();
            a.draw(cx);
        });
        let (a, r) = (area.clone(), row);
        window.on_mouse_event(move |e: &MouseMoveEvent, phase, _, cx| {
            if phase != DispatchPhase::Bubble || !a.held.get() || e.pressed_button != Some(MouseButton::Left) { return; }
            let Some(mut s) = a.sel.get().filter(|s| s.side == r.side) else { return };
            let end = r.reach(a.inside(e.position), s.b, a.off());
            if end != s.b { s.b = end; a.sel.set(Some(s)); a.draw(cx); }
        });
        let a = area.clone();
        window.on_mouse_event(move |_: &MouseUpEvent, phase, _, _| if phase == DispatchPhase::Capture { a.held.set(false); a.stop(); });

        let (Some(hit), Some(on)) = (hit.clone(), self.on_number.clone()) else { return };
        window.set_cursor_style(CursorStyle::PointingHand, &hit);
        // The view draws again only as the pointer comes to a number or leaves it.
        let (view, h, me) = (window.current_view(), hit.clone(), (self.side, self.key));
        let was = Cell::new(over);
        let (a, told) = (area.clone(), on.clone());
        window.on_mouse_event(move |e: &MouseMoveEvent, phase, window, cx| {
            if phase != DispatchPhase::Bubble { return; }
            let now = which(&h, window);
            if now != was.get() { was.set(now); cx.notify(view); }
            if e.pressed_button == Some(MouseButton::Left) && a.pick.get().is_some_and(|at| at != me) && b.contains(&a.inside(e.position)) {
                a.pick.set(Some(me));
                told(NumberPress::Over, window, cx);
            }
        });
        let (a, told) = (area.clone(), on.clone());
        window.on_mouse_event(move |e: &MouseDownEvent, phase, window, cx| {
            if phase != DispatchPhase::Bubble || e.button != MouseButton::Left { return; }
            let Some(index) = which(&hit, window) else { return };
            cx.stop_propagation();
            a.pick.set(Some(me));
            told(NumberPress::Down { index, modifiers: e.modifiers }, window, cx);
        });
        window.on_mouse_event(move |e: &MouseUpEvent, phase, window, cx| {
            if phase == DispatchPhase::Capture && e.button == MouseButton::Left && area.pick.take().is_some() { area.stop(); on(NumberPress::Up, window, cx); }
        });
    }
}

impl CodeRow {
    fn stands(&self, b: Bounds<Pixels>, laid: &Rc<Laid>) -> Stands {
        Stands { side: self.side, key: self.key, line: self.line.clone(), laid: laid.clone(), b, text_x: b.left() + self.look.code_x(self.line.numbers.len()) }
    }
}

/// A place in the lines: which, and the byte in it.
type Place = (usize, usize);
#[derive(Clone, Copy, PartialEq, Debug)]
struct Sel { side: usize, a: Place, b: Place }

struct Area {
    cache: CodeCache,
    focus: FocusHandle,
    /// How far the text is moved, the room it has after the numbers, and what
    /// the longest line wants of it.
    off: Cell<Pixels>, room: Cell<Pixels>, long: Cell<Pixels>,
    bounds: Cell<Bounds<Pixels>>,
    view: Cell<Option<EntityId>>,
    sel: Cell<Option<Sel>>,
    /// The words are being selected; the row whose numbers were last passed.
    held: Cell<bool>, pick: Cell<Option<(usize, usize)>>,
    /// The pointer while it is held past an edge, and the ticks that go on.
    edge_at: Cell<Option<Point<Pixels>>>, edge: RefCell<Option<Task<()>>>,
    list: RefCell<Option<Scroller>>,
}

/// What the rows of one list share: what is laid out, how far their text is
/// moved under the numbers, and the selection. Kept by the view that draws
/// the list; both panes of a file are rows of one.
#[derive(Clone)]
pub struct CodeArea(Rc<Area>);

/// The text moves this far a tick, past a side.
const EDGE_X: Pixels = px(24.);
/// And this far by an arrow key.
const KEY_X: Pixels = px(40.);

impl Area {
    fn range(&self) -> Pixels { (self.long.get() - self.room.get()).max(px(0.)) }
    fn off(&self) -> Pixels { self.off.get().min(self.range()) }
    fn draw(&self, cx: &mut App) { if let Some(v) = self.view.get() { cx.notify(v); } }
    fn stop(&self) { self.edge_at.set(None); *self.edge.borrow_mut() = None; }
    /// The nearest point in the list's box (all of it where no box is drawn).
    fn inside(&self, p: Point<Pixels>) -> Point<Pixels> {
        let b = self.bounds.get();
        if b.size.width <= px(2.) || b.size.height <= px(2.) { return p; }
        point(p.x.clamp(b.left(), b.right() - px(1.)), p.y.clamp(b.top(), b.bottom() - px(1.)))
    }
    fn go_x(&self, to: Pixels, cx: &mut App) -> bool {
        let to = to.clamp(px(0.), self.range());
        if to == self.off() { return false; }
        self.off.set(to);
        self.draw(cx);
        true
    }
    /// A tick past an edge: the list and the text move on. False at the end.
    fn edge_tick(&self, cx: &mut App) -> bool {
        let Some(p) = self.edge_at.get().filter(|_| self.held.get() || self.pick.get().is_some()) else { return false };
        let b = self.bounds.get();
        let mut moved = false;
        if (p.y < b.top() || p.y >= b.bottom()) && let Some(s) = self.list.borrow().as_ref() {
            moved = crate::edge_step(s, b, self.inside(p), false, true).1;
        }
        if self.held.get() {
            if p.x < b.left() { moved |= self.go_x(self.off() - EDGE_X, cx); } else if p.x >= b.right() { moved |= self.go_x(self.off() + EDGE_X, cx); }
        }
        if moved { self.draw(cx); }
        moved
    }
}

impl CodeArea {
    pub fn new(cx: &mut App) -> Self {
        CodeArea(Rc::new(Area {
            cache: Default::default(), focus: cx.focus_handle().tab_stop(false), off: Cell::new(px(0.)), room: Cell::new(px(0.)), long: Cell::new(px(0.)), bounds: Default::default(), view: Cell::new(None),
            sel: Cell::new(None), held: Cell::new(false), pick: Cell::new(None), edge_at: Cell::new(None), edge: RefCell::new(None), list: RefCell::new(None),
        }))
    }
    /// Another file: nothing laid out, nothing selected, back at the left.
    pub fn clear(&self) {
        let a = &self.0;
        a.cache.0.borrow_mut().clear();
        a.sel.set(None);
        a.off.set(px(0.));
        a.long.set(px(0.));
    }
    pub fn focus_handle(&self) -> FocusHandle { self.0.focus.clone() }
    /// How far the text is moved to the left.
    pub fn offset(&self) -> Pixels { self.0.off() }

    fn picked(&self) -> Option<(usize, Place, Place)> { self.0.sel.get().filter(|s| s.a != s.b).map(|s| (s.side, s.a.min(s.b), s.a.max(s.b))) }
    /// The words at `(side, key)` are others now.
    fn lost(&self, side: usize, key: usize) { if self.picked().is_some_and(|(s, a, b)| s == side && (a.0..=b.0).contains(&key)) { self.0.sel.set(None); } }
    /// What is selected of a line, in its drawn bytes, and whether it goes on after it.
    fn on(&self, side: usize, key: usize, t: &str) -> Option<(Range<usize>, bool)> {
        let (s, a, b) = self.picked()?;
        if s != side || !(a.0..=b.0).contains(&key) { return None; }
        let mut r = [if key == a.0 { a.1 } else { 0 }..if key == b.0 { b.1 } else { whole(t) }];
        untab(t, &mut r);
        let [r] = r;
        Some((r, key != b.0))
    }
    /// The words selected, as the file has them (tabs are tabs).
    pub fn selected(&self, line: impl Fn(usize, usize) -> Option<Rc<CodeLine>>) -> String {
        let Some((side, a, b)) = self.picked() else { return String::new() };
        (a.0..=b.0).filter_map(|k| {
            let l = line(side, k).filter(|l| l.kind != CodeKind::Gap)?;
            let end = whole(&l.text);
            let r = if k == a.0 { a.1.min(end) } else { 0 }..if k == b.0 { b.1.min(end) } else { end };
            Some(l.text.get(r).unwrap_or_default().to_string())
        }).collect::<Vec<_>>().join("\n")
    }
}

type LineAt = Rc<dyn Fn(usize, usize) -> Option<Rc<CodeLine>>>;

/// The list of an area's rows. `rows`: how many keys it has; `line`: the line
/// at a side and a key (none for a header between them), for what is copied
/// though it is not drawn. Drag selects, twice a word, three times a line;
/// ctrl-C or cmd-C copies, ctrl-A takes all; ← → and a sideways wheel move the
/// text, whose bar stands at the bottom while a line is longer than the room.
pub fn code_area(area: &CodeArea, rows: usize, line: impl Fn(usize, usize) -> Option<Rc<CodeLine>> + 'static) -> CodeBox {
    CodeBox { area: area.clone(), rows, line: Rc::new(line), child: None, fill: false }
}

#[derive(IntoElement)]
pub struct CodeBox { area: CodeArea, rows: usize, line: LineAt, child: Option<AnyElement>, fill: bool }

impl CodeBox {
    /// The rows: a `uniform_list`, a `list`, or a few of them.
    pub fn child(mut self, c: impl IntoElement) -> Self { self.child = Some(c.into_any_element()); self }
    /// All the height it has (a list that scrolls itself).
    pub fn fill(mut self) -> Self { self.fill = true; self }
    /// What scrolls the rows: a drag held past the top or the bottom goes on.
    pub fn scroller(self, s: Scroller) -> Self { *self.area.0.list.borrow_mut() = Some(s); self }
    /// The columns of the file's longest line, so that the bar knows its whole
    /// length before that line was drawn.
    pub fn longest(self, look: CodeLook, chars: usize) -> Self {
        let (a, (before, after)) = (&self.area.0, look.pads());
        if !look.compact { a.long.set(a.long.get().max(before + T::TX_META * (CH_MONO * chars as f32) + after)); }
        self
    }
}

impl RenderOnce for CodeBox {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let CodeBox { area, rows, line, child, fill } = self;
        let a = area.clone();
        let keys = move |e: &KeyDownEvent, _: &mut Window, cx: &mut App| {
            let (k, m) = (e.keystroke.key.as_str(), &e.keystroke.modifiers);
            if (m.control || m.platform) && !m.alt && !m.shift {
                match k {
                    "c" => { let t = a.selected(|s, k| line(s, k)); if !t.is_empty() { cx.stop_propagation(); cx.write_to_clipboard(ClipboardItem::new_string(t)); } }
                    "a" => {
                        let side = a.0.sel.get().map_or(0, |s| s.side);
                        let Some(last) = (0..rows).rev().find_map(|k| line(side, k).map(|l| (k, whole(&l.text)))) else { return };
                        cx.stop_propagation();
                        a.0.sel.set(Some(Sel { side, a: (0, 0), b: last }));
                        a.0.draw(cx);
                    }
                    _ => {}
                }
                return;
            }
            let by = match k { "left" if !m.modified() => -KEY_X, "right" if !m.modified() => KEY_X, _ => return };
            if a.0.go_x(a.0.off() + by, cx) { cx.stop_propagation(); }
        };
        div().track_focus(&area.0.focus).relative().w_full().min_w_0().map(|d| if fill { d.h_full().min_h_0() } else { d }).on_key_down(keys)
            .child(Body { area, child: child.unwrap_or_else(|| div().into_any_element()), fill, foot: false })
    }
}

/// The rows, and over them the bar of the text; it hears the wheel and a
/// pointer held past an edge.
struct Body { area: CodeArea, child: AnyElement, fill: bool, foot: bool }
impl IntoElement for Body { type Element = Self; fn into_element(self) -> Self { self } }

impl Element for Body {
    type RequestLayoutState = ();
    type PrepaintState = (Hitbox, Option<AnyElement>);
    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, ()) {
        let mut style = Style { display: Display::Flex, flex_direction: FlexDirection::Column, ..Default::default() };
        style.size.width = relative(1.).into();
        style.min_size.width = px(0.).into();
        // Room for the bar under the last row (a list that fills its place has it over them, as any).
        self.foot = !self.fill && self.area.0.long.get() > self.area.0.room.get() + px(1.);
        if self.foot { style.padding.bottom = T::S_2.into(); }
        if self.fill { style.size.height = relative(1.).into(); style.min_size.height = px(0.).into(); }
        let child = self.child.request_layout(window, cx);
        (window.request_layout(style, [child], cx), ())
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, b: Bounds<Pixels>, _: &mut (), window: &mut Window, cx: &mut App) -> Self::PrepaintState {
        let a = self.area.0.clone();
        a.bounds.set(b);
        let hit = window.insert_hitbox(b, HitboxBehavior::Normal);
        self.child.prepaint(window, cx);
        a.off.set(a.off());
        let a2 = a.clone();
        let (view, all) = (a.room.get(), a.long.get());
        // The rows were measured only now: once more, with or without that room.
        if !self.fill && self.foot != (all > view + px(1.)) { let v = window.current_view(); window.on_next_frame(move |_, cx| cx.notify(v)); }
        let bar = crate::scrollbar("code-x", false, view.into(), all.into(), a.off().into(), px(0.), window, cx, move |to, _, cx| { a2.go_x(px(to), cx); }).map(|bar| {
            // Under the text alone: the numbers stand still.
            let w = view.min(b.size.width);
            let mut e = div().relative().w(w).h(b.size.height).child(bar).into_any_element();
            e.layout_as_root(size(AvailableSpace::Definite(w), AvailableSpace::Definite(b.size.height)), window, cx);
            e.prepaint_at(point(b.right() - w, b.top()), window, cx);
            e
        });
        (hit, bar)
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, _: Bounds<Pixels>, _: &mut (), (hit, bar): &mut Self::PrepaintState, window: &mut Window, cx: &mut App) {
        self.child.paint(window, cx);
        if let Some(bar) = bar { bar.paint(window, cx); }
        let (a, h) = (self.area.0.clone(), hit.clone());
        window.on_mouse_event(move |e: &ScrollEvent, phase, window, cx| {
            if phase != DispatchPhase::Bubble || !h.should_handle_scroll(window) { return; }
            let mut d = e.delta.pixel_delta(CODE_ROW * 2.);
            if e.modifiers.shift && d.x == px(0.) { d = point(d.y, px(0.)); }
            // Sideways it is the text's; up and down it is the list's.
            if d.x.abs() > d.y.abs() && a.go_x(a.off() - d.x, cx) { cx.stop_propagation(); }
        });
        let a = self.area.0.clone();
        window.on_mouse_event(move |e: &MouseMoveEvent, phase, _, cx| {
            if phase != DispatchPhase::Capture || e.pressed_button != Some(MouseButton::Left) || !(a.held.get() || a.pick.get().is_some()) { return; }
            if a.bounds.get().contains(&e.position) { a.stop(); return; }
            a.edge_at.set(Some(e.position));
            if a.edge.borrow().is_some() { return; }
            let me = Rc::downgrade(&a);
            *a.edge.borrow_mut() = Some(cx.spawn(async move |cx: &mut AsyncApp| {
                loop {
                    cx.background_executor().timer(crate::log_view::DRAG_TICK).await;
                    let Some(a) = me.upgrade() else { return };
                    // At its end there is nothing more to reach: the next move starts it again.
                    if !cx.update(|cx| a.edge_tick(cx)) { break; }
                }
                if let Some(a) = me.upgrade() { a.edge_at.set(None); *a.edge.borrow_mut() = None; }
            }));
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn tabs_stop_every_four_and_the_words_move_along() {
        let mut r = vec![1..3, 5..6];
        assert_eq!(untab("\tab\tc\r\n", &mut r), "    ab  c");
        assert_eq!(r, vec![4..6, 9..9]);
        let mut r = vec![0..1];
        assert_eq!(untab("a\té\t|", &mut r), "a   é   |");
        assert_eq!(r, vec![0..1]);
    }

    #[test]
    fn the_columns_are_the_webs() {
        let l = CodeLook { digits: 3, pane: false, compact: false };
        assert!((f32::from(l.number_w()) - 37.6).abs() < 0.01);
        assert!((f32::from(l.code_x(2)) - (75.2 + 24. + 8.)).abs() < 0.01);
        assert_eq!(CodeLook { compact: true, ..l }.number_w(), px(32.));
        assert!((f32::from(CodeLook { digits: 5, compact: true, ..l }.number_w()) - 44.).abs() < 0.01);
        assert!((f32::from(CodeLook { pane: true, ..l }.code_x(1)) - 49.6).abs() < 0.01);
    }

    /// A list of lines, and what was told of its numbers.
    struct Rows { lines: Vec<Rc<CodeLine>>, look: CodeLook, area: CodeArea, w: Pixels, told: Rc<RefCell<Vec<(usize, NumberPress)>>> }
    impl Rows {
        fn new(lines: Vec<CodeLine>, look: CodeLook, w: Pixels, cx: &mut Context<Self>) -> Self { Rows { lines: lines.into_iter().map(Rc::new).collect(), look, area: CodeArea::new(cx), w, told: Default::default() } }
        fn copied(&self) -> String { self.area.selected(|_, k| self.lines.get(k).cloned()) }
    }
    impl Render for Rows {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let lines = self.lines.clone();
            div().w(self.w).child(code_area(&self.area, self.lines.len(), move |_, k| lines.get(k).cloned()).child(div().children(self.lines.iter().enumerate().map(|(i, l)| {
                let told = self.told.clone();
                code_row(i, l.clone(), self.look, &self.area).on_number(move |p, _, _| told.borrow_mut().push((i, p)))
            }))))
        }
    }
    const WIDE: CodeLook = CodeLook { digits: 2, pane: false, compact: false };
    fn same(n: u32, t: &str) -> CodeLine { CodeLine::new(CodeKind::Same, vec![Some(n), Some(n)], t) }
    fn hold(cx: &mut VisualTestContext, p: Point<Pixels>) { cx.simulate_mouse_move(p, Some(MouseButton::Left), Modifiers::default()); }

    #[gpui::test]
    fn a_long_line_breaks_in_a_panel_and_is_kept(cx: &mut TestAppContext) {
        let look = CodeLook { compact: true, ..WIDE };
        let lines = vec![CodeLine::new(CodeKind::Add, vec![None, Some(7)], "x".repeat(200)).words(vec![10..190]), same(8, "")];
        let (v, cx) = cx.add_window_view(|_, cx| Rows::new(lines, look, px(300.), cx));
        let laid = |cx: &mut VisualTestContext, k: usize| v.read_with(cx, |v, _| v.area.0.cache.0.borrow()[&(0, k)].laid.clone());
        let first = laid(cx, 0);
        let n = first.rows.len();
        assert!(n > 1, "{n} rows");
        // Nothing is lost at a break, and an empty line is a row.
        assert_eq!((first.rows.iter().map(|p| p.line.len()).sum::<usize>(), laid(cx, 1).rows.len()), (200, 1));
        // The second row's numbers stand under all the rows of the first.
        cx.simulate_click(point(px(10.), CODE_ROW * n as f32 + px(5.)), Modifiers::default());
        v.read_with(cx, |v, _| assert_eq!(*v.told.borrow(), [(1, NumberPress::Down { index: 0, modifiers: Modifiers::default() }), (0, NumberPress::Up)]));
        v.update(cx, |_, cx| cx.notify());
        cx.run_until_parked();
        assert!(Rc::ptr_eq(&first, &laid(cx, 0)), "laid out again with nothing changed");
        v.update(cx, |v, cx| { v.w = px(500.); cx.notify(); });
        cx.run_until_parked();
        assert!(laid(cx, 0).rows.len() < n);
    }

    #[gpui::test]
    fn the_words_are_selected_and_copied_as_the_file_has_them(cx: &mut TestAppContext) {
        let gap = CodeLine::new(CodeKind::Gap, vec![None, None], "");
        let (v, cx) = cx.add_window_view(|_, cx| Rows::new(vec![same(1, "\tlet a = 1;\n"), gap, same(2, ""), same(3, "}\r\n")], WIDE, px(600.), cx));
        let (x, ch) = (WIDE.code_x(2), v.read_with(cx, |v, _| v.area.0.cache.0.borrow()[&(0, 0)].laid.rows[0].line.x_for_index(1)));
        // From after "let " (a tab is four wide) to past the last row.
        cx.simulate_mouse_down(point(x + ch * 8.1, px(5.)), MouseButton::Left, Modifiers::default());
        hold(cx, point(x + ch * 9., CODE_ROW * 2. + px(5.)));
        v.read_with(cx, |v, _| assert_eq!(v.copied(), "a = 1;\n"));
        hold(cx, point(px(4.), CODE_ROW * 5.));
        cx.simulate_mouse_up(point(px(4.), CODE_ROW * 5.), MouseButton::Left, Modifiers::default());
        cx.simulate_keystrokes("ctrl-c");
        assert_eq!(cx.read_from_clipboard().and_then(|c| c.text()).as_deref(), Some("a = 1;\n\n"));
        cx.simulate_keystrokes("ctrl-a");
        v.read_with(cx, |v, _| assert_eq!(v.copied(), "\tlet a = 1;\n\n}"));
        // A press on the numbers selects no words, and other words lose the selection.
        v.read_with(cx, |v, _| assert!(v.told.borrow().is_empty()));
        v.update(cx, |v, cx| { v.lines[3] = Rc::new(same(3, "return")); cx.notify(); });
        cx.run_until_parked();
        v.read_with(cx, |v, _| assert_eq!(v.copied(), ""));
    }

    #[gpui::test]
    fn the_text_moves_under_still_numbers(cx: &mut TestAppContext) {
        let (v, cx) = cx.add_window_view(|_, cx| Rows::new(vec![same(1, &"x".repeat(100)), same(2, "short")], WIDE, px(300.), cx));
        cx.simulate_event(ScrollEvent { position: point(px(200.), px(5.)), delta: ScrollDelta::Pixels(point(px(-60.), px(0.))), ..Default::default() });
        v.read_with(cx, |v, _| assert_eq!(v.area.offset(), px(60.)));
        // Its numbers are where they were, and are what a press there reaches.
        cx.simulate_click(point(px(5.), CODE_ROW + px(5.)), Modifiers::default());
        v.read_with(cx, |v, _| assert!(matches!(v.told.borrow()[0], (1, NumberPress::Down { index: 0, .. }))));
        // To the end of the longest line and no further.
        cx.simulate_event(ScrollEvent { position: point(px(200.), px(5.)), delta: ScrollDelta::Pixels(point(px(-9000.), px(0.))), ..Default::default() });
        v.read_with(cx, |v, _| {
            let long = v.area.0.cache.0.borrow()[&(0, 0)].laid.w;
            assert!((f32::from(v.area.offset()) - f32::from(WIDE.code_x(2) + long + T::S_6 - px(300.))).abs() < 0.1);
        });
    }

    #[gpui::test]
    fn the_rows_a_held_press_passes_are_told(cx: &mut TestAppContext) {
        let (v, cx) = cx.add_window_view(|_, cx| Rows::new((1..5).map(|n| same(n, "line")).collect(), WIDE, px(300.), cx));
        let at = |k: usize| point(WIDE.number_w() * 1.5, CODE_ROW * k as f32 + px(5.));
        cx.simulate_mouse_down(at(0), MouseButton::Left, Modifiers::default());
        hold(cx, at(0));
        hold(cx, at(1));
        hold(cx, at(3));
        cx.simulate_mouse_up(at(3), MouseButton::Left, Modifiers::default());
        // Not held: nothing is told.
        cx.simulate_mouse_move(at(2), None, Modifiers::default());
        v.read_with(cx, |v, _| assert_eq!(*v.told.borrow(), [(0, NumberPress::Down { index: 1, modifiers: Modifiers::default() }), (1, NumberPress::Over), (3, NumberPress::Over), (0, NumberPress::Up)]));
    }
}
