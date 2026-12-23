//! Words that can be selected and copied (the web's `user-select: text`): a
//! value one would paste somewhere (`kv`), wrapped at the width it is given.
//! Drag to select, twice for a word, three times for all of it; ctrl-C or
//! cmd-C copies. The selection is drawn while it has the keys, so there is
//! one at a time. Not a Tab stop, as on the web.

use crundi_theme::T;
use gpui::*;
use std::{cell::{Cell, RefCell}, ops::Range, rc::Rc};

pub fn sel_text(key: impl Into<ElementId>, text: impl Into<SharedString>) -> SelText {
    SelText { key: key.into(), text: text.into(), font: T::UI_FONT, size: T::TX_DESC, lh: T::LH, color: T::t1() }
}

#[derive(IntoElement)]
pub struct SelText { key: ElementId, text: SharedString, font: &'static str, size: Pixels, lh: f32, color: Hsla }

impl SelText {
    pub fn mono(mut self) -> Self { self.font = T::MONO_DS; self }
    pub fn size(mut self, s: Pixels) -> Self { self.size = s; self }
    pub fn color(mut self, c: Hsla) -> Self { self.color = c; self }
}

struct Sel { focus: FocusHandle, text: RefCell<SharedString>, from: Cell<usize>, to: Cell<usize>, held: Cell<bool>, at: RefCell<Option<Shaped>> }
struct Shaped { lines: Vec<WrappedLine>, starts: Vec<usize>, lh: Pixels, origin: Point<Pixels> }

/// The word round `at` in `t`.
pub(crate) fn word_at(t: &str, at: usize) -> Range<usize> {
    let at = at.min(t.len());
    let is = |c: char| c.is_alphanumeric() || c == '_';
    let kind = t[at..].chars().next().or_else(|| t[..at].chars().next_back()).map(is).unwrap_or(false);
    let from = t[..at].char_indices().rev().take_while(|(_, c)| is(*c) == kind && !c.is_whitespace()).last().map(|(i, _)| i).unwrap_or(at);
    let to = t[at..].char_indices().find(|(_, c)| is(*c) != kind || c.is_whitespace()).map(|(i, _)| at + i).unwrap_or(t.len());
    from..to
}

impl Shaped {
    fn index(&self, p: Point<Pixels>) -> usize {
        let mut y = self.origin.y;
        for (i, l) in self.lines.iter().enumerate() {
            let h = l.size(self.lh).height;
            if p.y < y + h || i + 1 == self.lines.len() {
                let rel = point((p.x - self.origin.x).max(px(0.)), (p.y - y).clamp(px(0.), (h - px(1.)).max(px(0.))));
                return self.starts[i] + match l.closest_index_for_position(rel, self.lh) { Ok(n) | Err(n) => n };
            }
            y += h;
        }
        0
    }
    /// The boxes of a selection.
    fn boxes(&self, sel: Range<usize>, width: Pixels) -> Vec<Bounds<Pixels>> {
        let (mut y, mut out) = (self.origin.y, vec![]);
        for (l, start) in self.lines.iter().zip(&self.starts) {
            let h = l.size(self.lh).height;
            let (a, b) = (sel.start.clamp(*start, start + l.len()) - start, sel.end.clamp(*start, start + l.len()) - start);
            if a < b && let (Some(p), Some(q)) = (l.position_for_index(a, self.lh), l.position_for_index(b, self.lh)) {
                let mut row = p.y;
                while row <= q.y {
                    let x0 = if row == p.y { p.x } else { px(0.) };
                    let x1 = if row == q.y { q.x } else { width };
                    out.push(Bounds { origin: point(self.origin.x + x0, y + row), size: size(x1 - x0, self.lh) });
                    row += self.lh;
                }
            }
            y += h;
        }
        out
    }
}

fn run(font: &'static str, len: usize, color: Hsla) -> TextRun {
    let font = if font == T::MONO_DS { crundi_theme::mono_font() } else { crundi_theme::ui_font() };
    TextRun { len, font, color, background_color: None, underline: None, strikethrough: None }
}

impl RenderOnce for SelText {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let SelText { key, text, font, size, lh, color } = self;
        let st = window.with_global_id(key.clone(), |gid, window| window.with_element_state::<Rc<Sel>, _>(gid, |s, _| {
            let s = s.unwrap_or_else(|| Rc::new(Sel { focus: cx.focus_handle().tab_stop(false), text: RefCell::new(text.clone()), from: Cell::new(0), to: Cell::new(0), held: Cell::new(false), at: RefCell::new(None) }));
            (s.clone(), s)
        }));
        // Other words: the places chosen would cover letters nobody chose.
        if *st.text.borrow() != text { *st.text.borrow_mut() = text.clone(); st.from.set(0); st.to.set(0); st.held.set(false); }
        let view = window.current_view();
        let copy = { let (st, text) = (st.clone(), text.clone()); move |e: &KeyDownEvent, _: &mut Window, cx: &mut App| {
            let (k, m) = (&e.keystroke, &e.keystroke.modifiers);
            if !(m.control || m.platform) || m.alt || m.shift { return; }
            match k.key.as_str() {
                "c" => {
                    let (a, b) = (st.from.get().min(st.to.get()), st.from.get().max(st.to.get()));
                    if let Some(t) = text.get(a..b).filter(|t| !t.is_empty()) { cx.stop_propagation(); cx.write_to_clipboard(ClipboardItem::new_string(t.to_string())); }
                }
                "a" => { cx.stop_propagation(); st.from.set(0); st.to.set(text.len()); cx.notify(view); }
                _ => {}
            }
        } };
        div().id(key).track_focus(&st.focus).min_w_0().cursor_text().on_key_down(copy).child(Body { st, text, font, size, lh, color })
    }
}

struct Body { st: Rc<Sel>, text: SharedString, font: &'static str, size: Pixels, lh: f32, color: Hsla }

impl Body {
    fn shape(&self, width: Option<Pixels>, window: &mut Window) -> (Vec<WrappedLine>, Vec<usize>) {
        let lines: Vec<WrappedLine> = window.text_system().shape_text(self.text.clone(), self.size, &[run(self.font, self.text.len(), self.color)], width, None).map(|l| l.into_iter().collect()).unwrap_or_default();
        let mut at = 0;
        let starts = lines.iter().map(|l| { let s = at; at += l.len() + 1; s }).collect();
        (lines, starts)
    }
}

impl IntoElement for Body { type Element = Self; fn into_element(self) -> Self { self } }

impl Element for Body {
    type RequestLayoutState = ();
    type PrepaintState = Hitbox;
    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static core::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, _: &mut App) -> (LayoutId, ()) {
        let me = Body { st: self.st.clone(), text: self.text.clone(), ..*self };
        let id = window.request_measured_layout(Style::default(), move |known, avail, window, _| {
            let w = known.width.or(match avail.width { AvailableSpace::Definite(w) => Some(w), _ => None });
            let lh = window.pixel_snap(me.size * me.lh);
            let (lines, _) = me.shape(w, window);
            let (mut sw, mut sh) = (px(0.), px(0.));
            for l in &lines { let s = l.size(lh); sw = sw.max(s.width).ceil(); sh += s.height; }
            size(sw, sh)
        });
        (id, ())
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, bounds: Bounds<Pixels>, _: &mut (), window: &mut Window, _: &mut App) -> Hitbox {
        let (lines, starts) = self.shape(Some(bounds.size.width), window);
        let lh = window.pixel_snap(self.size * self.lh);
        *self.st.at.borrow_mut() = Some(Shaped { lines, starts, lh, origin: bounds.origin });
        window.insert_hitbox(bounds, HitboxBehavior::Normal)
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, bounds: Bounds<Pixels>, _: &mut (), hit: &mut Hitbox, window: &mut Window, cx: &mut App) {
        let st = self.st.clone();
        if let Some(s) = st.at.borrow().as_ref() {
            let sel = st.from.get().min(st.to.get())..st.from.get().max(st.to.get());
            if !sel.is_empty() && st.focus.is_focused(window) {
                for b in s.boxes(sel, bounds.size.width) { window.paint_quad(fill(b, T::selection())); }
            }
            let mut o = bounds.origin;
            for l in &s.lines { let _ = l.paint(o, s.lh, TextAlign::Left, Some(bounds), window, cx); o.y += l.size(s.lh).height; }
        }
        // The pointer: down, drag and up; each move that changes the selection draws the view again.
        let view = window.current_view();
        let (hit, text) = (hit.clone(), self.text.clone());
        let s = st.clone();
        window.on_mouse_event(move |e: &MouseDownEvent, phase, window, cx| {
            if phase != DispatchPhase::Bubble || e.button != MouseButton::Left || !hit.is_hovered(window) { return; }
            let Some(i) = s.at.borrow().as_ref().map(|x| x.index(e.position)) else { return };
            let r = match e.click_count { 1 => i..i, 2 => word_at(&text, i), _ => 0..text.len() };
            s.from.set(r.start);
            s.to.set(r.end);
            s.held.set(true);
            cx.notify(view);
        });
        let s = st.clone();
        window.on_mouse_event(move |e: &MouseMoveEvent, phase, _, cx| {
            if phase != DispatchPhase::Bubble || !s.held.get() || e.pressed_button != Some(MouseButton::Left) { return; }
            let Some(i) = s.at.borrow().as_ref().map(|x| x.index(e.position)) else { return };
            if i != s.to.get() { s.to.set(i); cx.notify(view); }
        });
        let s = st;
        window.on_mouse_event(move |_: &MouseUpEvent, phase, _, _| if phase == DispatchPhase::Capture { s.held.set(false); });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    struct Value(SharedString);
    impl Render for Value { fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().w(px(400.)).child(sel_text("v", self.0.clone()).mono()) } }

    #[gpui::test]
    fn other_words_are_not_selected(cx: &mut TestAppContext) {
        let (v, cx) = cx.add_window_view(|_, _| Value("http://localhost:4780".into()));
        let copied = |cx: &mut VisualTestContext| { cx.write_to_clipboard(ClipboardItem::new_string("-".into())); cx.simulate_keystrokes("ctrl-c"); cx.read_from_clipboard().and_then(|c| c.text()).unwrap() };
        let at = point(px(90.), px(5.));
        for n in [1, 2] { cx.simulate_event(MouseDownEvent { position: at, button: MouseButton::Left, click_count: n, modifiers: Modifiers::default(), first_mouse: false }); cx.simulate_mouse_up(at, MouseButton::Left, Modifiers::default()); }
        assert_eq!(copied(cx), "localhost");
        // The same words again keep it, others lose it.
        v.update(cx, |_, cx| cx.notify());
        cx.run_until_parked();
        assert_eq!(copied(cx), "localhost");
        v.update(cx, |v, cx| { v.0 = "The database is not running".into(); cx.notify(); });
        cx.run_until_parked();
        assert_eq!(copied(cx), "-");
    }

    #[test]
    fn a_word_round_a_point() {
        let t = "http://localhost:4780 up é_1";
        assert_eq!(&t[word_at(t, 9)], "localhost");
        assert_eq!(&t[word_at(t, 0)], "http");
        assert_eq!(&t[word_at(t, 5)], "://");
        assert_eq!(&t[word_at(t, t.len())], "é_1");
        assert_eq!(word_at("", 0), 0..0);
    }
}
