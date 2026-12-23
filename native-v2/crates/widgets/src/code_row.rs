//! A line of code in a diff, a blame or a conflict (`.gd-l`), painted by one
//! element: its numbers, its sign, its text in Geist Mono 12 with the
//! syntax's colours, and the changed words. Rows are 20 high; in a panel
//! (`compact`) a long line breaks where the width ends and takes as many
//! rows as it needs, and in the open the caller scrolls to its end. What is
//! laid out is kept by its number in a `CodeCache` while its line, its look
//! and (compact) its width stay the same, so scrolling only paints.

use crate::{part::at, sizes::*};
use crundi_theme::T;
use gpui::*;
use std::{cell::{Cell, RefCell}, collections::HashMap, ops::Range, rc::Rc};

/// What a line is: as it was, added, removed, nothing on this side (the
/// hatched filler of two panes), or a remark ("No newline at the end").
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum CodeKind { #[default] Same, Add, Del, None, Note }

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

/// A tab's text as spaces to the next stop of 4, with the ranges moved along.
pub(crate) fn untab(text: &str, ranges: &mut [Range<usize>]) -> String {
    if !text.contains(['\t', '\r', '\n']) { return text.to_string(); }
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
    for r in ranges { *r = to[r.start.min(text.len())]..to[r.end.min(text.len())]; }
    out
}

/// A row of a laid out line: its text, and where its changed words stand.
pub struct Piece { line: ShapedLine, words: Vec<(Pixels, Pixels)> }
pub struct Laid { rows: Vec<Piece>, w: Pixels }

/// The laid out lines of one list, by the caller's number for each.
#[derive(Clone, Default)]
pub struct CodeCache(Rc<RefCell<HashMap<usize, (Rc<CodeLine>, CodeLook, Option<Pixels>, Rc<Laid>)>>>);

/// More than a window shows: past it the cache starts again.
const KEEP: usize = 600;

impl CodeCache {
    /// Everything laid out again (another file, another font).
    pub fn clear(&self) { self.0.borrow_mut().clear(); }
    pub fn len(&self) -> usize { self.0.borrow().len() }
    pub fn is_empty(&self) -> bool { self.0.borrow().is_empty() }

    fn laid(&self, key: usize, line: &Rc<CodeLine>, look: CodeLook, wrap: Option<Pixels>, window: &mut Window) -> Rc<Laid> {
        if let Some((l, k, w, laid)) = self.0.borrow().get(&key) && *k == look && *w == wrap && (Rc::ptr_eq(l, line) || l == line) { return laid.clone(); }
        let laid = Rc::new(lay(line, wrap, window));
        let mut m = self.0.borrow_mut();
        if m.len() >= KEEP { m.clear(); }
        m.insert(key, (line.clone(), look, wrap, laid.clone()));
        laid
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

type OnNumber = Rc<dyn Fn(&MouseDownEvent, &mut Window, &mut App)>;

/// The line drawn. `key`: its number in its list (the cache's).
pub fn code_row(key: usize, line: Rc<CodeLine>, look: CodeLook, cache: &CodeCache) -> CodeRow {
    CodeRow { key, line, look, cache: cache.clone(), picked: false, on_number: None, over: Default::default() }
}

pub struct CodeRow { key: usize, line: Rc<CodeLine>, look: CodeLook, cache: CodeCache, picked: bool, on_number: Option<OnNumber>, over: Rc<Cell<bool>> }

impl CodeRow {
    /// Among the lines picked for a message or a stage.
    pub fn picked(mut self, on: bool) -> Self { self.picked = on; self }
    /// A press on its numbers (with Shift, the caller picks up to here).
    pub fn on_number(mut self, f: impl Fn(&MouseDownEvent, &mut Window, &mut App) + 'static) -> Self { self.on_number = Some(Rc::new(f)); self }
}

impl IntoElement for CodeRow { type Element = Self; fn into_element(self) -> Self { self } }

impl Element for CodeRow {
    type RequestLayoutState = ();
    type PrepaintState = (Rc<Laid>, Option<Hitbox>);

    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> { None }

    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, ()) {
        let mut style = Style::default();
        style.size.width = relative(1.).into();
        style.flex_shrink = 0.;
        let (x, pad) = (self.look.code_x(self.line.numbers.len()), self.look.pads().1);
        if !self.look.compact {
            let laid = self.cache.laid(self.key, &self.line, self.look, None, window);
            style.min_size.width = (x + laid.w + pad).into();
            style.size.height = CODE_ROW.into();
            return (window.request_layout(style, [], cx), ());
        }
        let (key, line, look, cache) = (self.key, self.line.clone(), self.look, self.cache.clone());
        (window.request_measured_layout(style, move |known, avail, window, _| {
            let w = known.width.unwrap_or(match avail.width { AvailableSpace::Definite(w) => w, _ => px(0.) });
            let rows = if w > px(0.) { cache.laid(key, &line, look, Some((w - x - pad).max(px(1.))), window).rows.len() } else { 1 };
            size(w, CODE_ROW * rows as f32)
        }), ())
    }

    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, b: Bounds<Pixels>, _: &mut (), window: &mut Window, _: &mut App) -> Self::PrepaintState {
        let (x, pad) = (self.look.code_x(self.line.numbers.len()), self.look.pads().1);
        let laid = self.cache.laid(self.key, &self.line, self.look, self.look.compact.then(|| (b.size.width - x - pad).max(px(1.))), window);
        let hit = self.on_number.is_some().then(|| window.insert_hitbox(Bounds::new(b.origin, size(self.look.number_w() * self.line.numbers.len() as f32, b.size.height)), HitboxBehavior::Normal));
        (laid, hit)
    }

    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, b: Bounds<Pixels>, _: &mut (), (laid, hit): &mut Self::PrepaintState, window: &mut Window, cx: &mut App) {
        let tone = match self.line.kind { CodeKind::Add => Some(T::ok()), CodeKind::Del => Some(T::bad()), _ => None };
        if let Some(c) = tone { window.paint_quad(fill(b, at(c, CODE_LINE))); }
        if self.line.kind == CodeKind::None { window.paint_quad(fill(b, pattern_slash(at(T::line(), 0.5), 1., 5.))); }

        // The numbers, their fill first: picked, or under the pointer.
        let (n, no_w) = (self.line.numbers.len() as f32, self.look.number_w());
        let numbers = Bounds::new(b.origin, size(no_w * n, b.size.height));
        let over = hit.as_ref().is_some_and(|h| h.is_hovered(window));
        self.over.set(over);
        if self.picked {
            window.paint_quad(fill(numbers, at(T::accent(), CODE_PICK)));
            window.paint_quad(fill(Bounds::new(b.origin, size(SEL_W, b.size.height)), T::accent()));
        } else if over { window.paint_quad(fill(numbers, T::bg3())); }
        let quiet = if self.picked || over { T::t1() } else { T::t3() };
        let right = if self.look.compact { T::S_2 / 2. } else { T::S_2 };
        for (i, no) in self.line.numbers.iter().enumerate() {
            let Some(no) = no else { continue };
            let t = no.to_string();
            let run = mono_run(t.len(), quiet);
            let l = window.text_system().shape_line(t.into(), T::TX_META, &[run], None);
            let _ = l.paint(point(b.left() + no_w * (i + 1) as f32 - right - l.width(), b.top()), CODE_ROW, TextAlign::Left, None, window, cx);
        }
        if let (false, Some(c)) = (self.look.pane, tone) {
            let t = if self.line.kind == CodeKind::Add { "+" } else { "-" };
            let l = window.text_system().shape_line(t.into(), T::TX_META, &[mono_run(1, c)], None);
            let _ = l.paint(point(b.left() + no_w * n + (self.look.sign_w() - l.width()) / 2., b.top()), CODE_ROW, TextAlign::Left, None, window, cx);
        }
        let x = b.left() + self.look.code_x(self.line.numbers.len());
        for (i, p) in laid.rows.iter().enumerate() {
            let y = b.top() + CODE_ROW * i as f32;
            if let Some(c) = tone { for (from, to) in &p.words { window.paint_quad(fill(Bounds::new(point(x + *from, y), size(*to - *from, CODE_ROW)), at(c, CODE_WORD)).corner_radii(R_MARK)); } }
            let _ = p.line.paint(point(x, y), CODE_ROW, TextAlign::Left, None, window, cx);
        }

        let (Some(hit), Some(on)) = (hit.clone(), self.on_number.clone()) else { return };
        window.set_cursor_style(CursorStyle::PointingHand, &hit);
        // The view draws again only as the pointer comes to the numbers or leaves them.
        let (view, was, h) = (window.current_view(), self.over.clone(), hit.clone());
        window.on_mouse_event(move |_: &MouseMoveEvent, phase, window, cx| {
            if phase == DispatchPhase::Bubble && h.is_hovered(window) != was.get() { was.set(!was.get()); cx.notify(view); }
        });
        window.on_mouse_event(move |e: &MouseDownEvent, phase, window, cx| {
            if phase == DispatchPhase::Bubble && e.button == MouseButton::Left && hit.is_hovered(window) { cx.stop_propagation(); on(e, window, cx); }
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

    struct Rows(Vec<Rc<CodeLine>>, CodeLook, CodeCache, Pixels, Rc<Cell<usize>>);
    impl Render for Rows {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let said = self.4.clone();
            div().w(self.3).children(self.0.iter().enumerate().map(|(i, l)| { let said = said.clone(); code_row(i, l.clone(), self.1, &self.2).on_number(move |_, _, _| said.set(i + 1)) }))
        }
    }

    #[gpui::test]
    fn a_long_line_breaks_in_a_panel_and_is_kept(cx: &mut TestAppContext) {
        let look = CodeLook { digits: 2, pane: false, compact: true };
        let lines = vec![Rc::new(CodeLine::new(CodeKind::Add, vec![None, Some(7)], "x".repeat(200)).words(vec![10..190])), Rc::new(CodeLine::new(CodeKind::Same, vec![Some(8), Some(8)], ""))];
        let said = Rc::new(Cell::new(0));
        let (v, cx) = cx.add_window_view(|_, _| Rows(lines, look, Default::default(), px(300.), said.clone()));
        let rows = |cx: &mut VisualTestContext| v.read_with(cx, |v, _| (v.2.0.borrow()[&0].3.rows.len(), v.2.0.borrow()[&0].3.rows.iter().map(|p| p.line.len()).sum::<usize>(), v.2.0.borrow()[&1].3.rows.len()));
        let (n, len, empty) = rows(cx);
        assert!(n > 1, "{n} rows");
        // Nothing is lost at a break, and an empty line is a row.
        assert_eq!((len, empty), (200, 1));
        // The second row's numbers stand under all the rows of the first.
        cx.simulate_click(point(px(10.), CODE_ROW * n as f32 + px(5.)), Modifiers::default());
        assert_eq!(said.get(), 2);
        let first = v.read_with(cx, |v, _| v.2.0.borrow()[&0].3.clone());
        v.update(cx, |_, cx| cx.notify());
        cx.run_until_parked();
        assert!(Rc::ptr_eq(&first, &v.read_with(cx, |v, _| v.2.0.borrow()[&0].3.clone())), "laid out again with nothing changed");
        v.update(cx, |v, cx| { v.3 = px(500.); cx.notify(); });
        cx.run_until_parked();
        assert!(rows(cx).0 < n);
    }
}
