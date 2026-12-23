//! A file's text to read and to edit (`.ds-code`): the kit's editor in
//! Geist Mono 12 with rows of 20, the syntax's colours of the theme, on the
//! ground it stands on. `tints` colour whole rows under the text (a
//! conflict's sides and its marker lines), wrapped rows with their line.

use crate::{sizes::CODE_ROW, textarea::code_state};
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::{input::{CursorBlink, Editor, EditorState}, Sizable as _};
use std::{ops::Range, rc::Rc};

/// Lines (from 0, the last not in it) on a colour, over the whole row.
#[derive(Clone, PartialEq, Debug)]
pub struct CodeTint { pub lines: Range<usize>, pub color: Hsla }

/// The editor's top padding (gpui-component's `input_py` at its small size).
const PAD_TOP: Pixels = px(2.);

/// The kit's part of how code and every field's caret look (4a, section 4):
/// `widgets::init` says it once, after the theme. The carets stand still instead of blinking: a
/// steady one starts no timer, so a focused field at rest draws nothing. The
/// numbers stand on the text's own ground.
pub(crate) fn code_ready(cx: &mut App) {
    let t = gpui_component::Theme::global_mut(cx);
    t.cursor_blink = CursorBlink::steady();
    let mut look = (*t.highlight_theme).clone();
    look.style.editor_gutter_background = Some(T::bg0());
    t.highlight_theme = std::sync::Arc::new(look);
    // The caret reads the base layer's policy: without this it kept blinking.
    gpui_component::Theme::sync_base(cx);
}

/// The state for `file`'s text: its language by its name, line numbers, and
/// long lines broken or not.
pub fn code_text(file: &str, text: impl Into<SharedString>, wrap: bool, window: &mut Window, cx: &mut Context<EditorState>) -> EditorState {
    code_state(file, window, cx).default_value(text).soft_wrap(wrap).line_number(true)
}

/// The editor over a state of `code_text`.
pub fn code_view(state: &Entity<EditorState>) -> CodeView { CodeView { state: state.clone(), tints: Rc::new(vec![]), readonly: false, label: None } }

#[derive(IntoElement)]
pub struct CodeView { state: Entity<EditorState>, tints: Rc<Vec<CodeTint>>, readonly: bool, label: Option<SharedString> }

impl CodeView {
    /// Whole rows on a colour. Made again by the caller only when a line
    /// changed (`Rc`: nothing is copied to draw).
    pub fn tints(mut self, t: Rc<Vec<CodeTint>>) -> Self { self.tints = t; self }
    pub fn readonly(mut self, on: bool) -> Self { self.readonly = on; self }
    /// What it is called ("src/main.rs").
    pub fn label(mut self, l: impl Into<SharedString>) -> Self { self.label = Some(l.into()); self }
}

/// The tinted rows inside `b`: `row_of` gives a line's rows on the screen
/// (none while it is folded away), `scroll` the text's offset (0 or less).
fn tint_rows(tints: &[CodeTint], b: Bounds<Pixels>, scroll: Pixels, row_of: impl Fn(usize) -> Option<Range<usize>>) -> Vec<(Bounds<Pixels>, Hsla)> {
    let top = b.top() + PAD_TOP + scroll;
    tints.iter().filter_map(|t| {
        let first = t.lines.clone().find_map(&row_of)?;
        let last = t.lines.clone().rev().find_map(&row_of)?;
        let (y0, y1) = (top + CODE_ROW * first.start as f32, top + CODE_ROW * last.end as f32);
        let r = Bounds::from_corners(point(b.left(), y0), point(b.right(), y1)).intersect(&b);
        (r.size.height > px(0.)).then_some((r, t.color))
    }).collect()
}

impl RenderOnce for CodeView {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let CodeView { state, tints, readonly, label } = self;
        let s = state.clone();
        div().relative().flex_1().size_full().min_w_0().min_h_0().overflow_hidden()
            .when(!tints.is_empty(), |d| d.child(canvas(|_, _, _| (), move |b, _, window, cx| {
                let st = s.read(cx);
                // This frame's scroll, clamped as the editor will clamp it.
                let y = st.prepaint_caret_geometry().map_or(st.scroll_offset().y, |g| g.scroll_offset().y);
                let map = st.display_map();
                for (r, c) in tint_rows(&tints, b, y, |l| map.buffer_line_to_display_row_range(l)) { window.paint_quad(fill(r, c)); }
            }).absolute().inset_0()))
            .child(Editor::new(&state).small().appearance(false).bordered(false).readonly(readonly).h(relative(1.)).text_size(T::TX_META).line_height(CODE_ROW).font_family(T::MONO_DS)
                .when_some(label, |e, l| e.aria_label(l)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn a_tint_covers_whole_rows_and_only_what_shows() {
        let b = Bounds::new(point(px(0.), px(100.)), size(px(300.), px(100.)));
        let t = |lines| CodeTint { lines, color: T::ok() };
        // Line 1 is wrapped into two rows; line 3 is folded away.
        let rows = |l: usize| match l { 0 => Some(0..1), 1 => Some(1..3), 2 => Some(3..4), 4 => Some(4..5), _ => None };
        let y = |v: Vec<(Bounds<Pixels>, Hsla)>| v.iter().map(|(r, _)| (f32::from(r.top()), f32::from(r.bottom()), f32::from(r.size.width))).collect::<Vec<_>>();
        assert_eq!(y(tint_rows(&[t(1..2)], b, px(0.), rows)), vec![(122., 162., 300.)]);
        assert_eq!(y(tint_rows(&[t(2..4)], b, px(0.), rows)), vec![(162., 182., 300.)]);
        assert_eq!(y(tint_rows(&[t(0..3)], b, px(-40.), rows)), vec![(100., 142., 300.)]);
        assert!(tint_rows(&[t(0..1), t(3..4), t(2..2)], b, px(-40.), rows).is_empty());
    }

    struct One(Entity<EditorState>, usize);
    impl Render for One {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            self.1 += 1;
            div().w(px(300.)).h(px(200.)).child(code_view(&self.0).tints(Rc::new(vec![CodeTint { lines: 1..2, color: T::ok() }])))
        }
    }

    #[gpui::test]
    fn the_rows_are_20_and_stand_where_the_tints_are(cx: &mut TestAppContext) {
        cx.update(|cx| { gpui_component::init(cx); code_ready(cx); });
        let (v, cx) = cx.add_window_view(|window, cx| One(cx.new(|cx| code_text("a.txt", format!("one\n{}\nthree\n", "word ".repeat(30)), true, window, cx)), 0));
        cx.run_until_parked();
        v.read_with(cx, |v, cx| {
            let s = v.0.read(cx);
            let at = |line: usize| { let from = s.text().to_string().split_inclusive('\n').take(line).map(str::len).sum::<usize>(); f32::from(s.range_to_bounds(&(from..from)).unwrap().top()) };
            let rows = s.display_map().buffer_line_to_display_row_range(1).unwrap();
            assert!(rows.len() > 1, "it wraps: {rows:?}");
            assert_eq!(at(0), f32::from(PAD_TOP));
            assert_eq!(at(1), at(0) + 20.);
            assert_eq!(at(2), at(0) + 20. * rows.end as f32);
        });
    }

    struct Field(Entity<crate::InputState>, usize);
    impl Render for Field {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { self.1 += 1; div().size_full().child(crate::input(&self.0)) }
    }

    /// As the client starts: a field with the keys in it draws nothing while nobody types.
    #[gpui::test]
    fn every_fields_caret_stands_still(cx: &mut TestAppContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crate::init(cx); });
        let (v, cx) = cx.add_window_view(|window, cx| Field(cx.new(|cx| crate::InputState::new(window, cx)), 0));
        v.update_in(cx, |v, window, cx| v.0.update(cx, |s, cx| s.focus(window, cx)));
        cx.executor().advance_clock(std::time::Duration::from_secs(1));
        cx.run_until_parked();
        let drawn = v.read_with(cx, |v, _| v.1);
        for _ in 0..6 { cx.executor().advance_clock(std::time::Duration::from_millis(500)); cx.run_until_parked(); }
        assert_eq!(v.read_with(cx, |v, _| v.1), drawn);
    }

    #[gpui::test]
    fn a_caret_at_rest_draws_nothing(cx: &mut TestAppContext) {
        cx.update(|cx| { gpui_component::init(cx); code_ready(cx); });
        let (v, cx) = cx.add_window_view(|window, cx| One(cx.new(|cx| code_text("a.txt", "one", true, window, cx)), 0));
        v.update_in(cx, |v, window, cx| v.0.update(cx, |s, cx| s.focus(window, cx)));
        cx.executor().advance_clock(std::time::Duration::from_secs(1));
        cx.run_until_parked();
        let drawn = v.read_with(cx, |v, _| v.1);
        for _ in 0..6 { cx.executor().advance_clock(std::time::Duration::from_millis(500)); cx.run_until_parked(); }
        assert_eq!(v.read_with(cx, |v, _| v.1), drawn);
    }
}
