//! What the page parts share: a line of words with mono figures in it
//! (`Words`, the web's `textParts`), a press by mouse and keys with its
//! hover, press and focus looks, and those looks held still for the gallery
//! (`Show`, the web's `is-hover`, `is-focus` and `is-active`).

use crundi_theme::T;
use gpui::*;
use std::rc::Rc;

/// What a press does.
pub type Act = Rc<dyn Fn(&mut Window, &mut App)>;

/// A closure as an `Act`.
pub fn act(f: impl Fn(&mut Window, &mut App) + 'static) -> Act { Rc::new(f) }

/// How a part is drawn: as it is (`Live`), or held in a state the pointer or
/// the keys would give it (the gallery beside `/dev/style`).
#[derive(Clone, Copy, PartialEq, Eq, Default, Debug)]
pub enum Show { #[default] Live, Hover, Focus, Press }

/// A Crundi icon at a size: the one of `icon.rs`.
pub use crate::icon::ico;

/// A line of words: plain ones, and figures in Geist Mono between them.
#[derive(Clone, Default, PartialEq, Eq, Debug)]
pub struct Words { text: String, mono: Vec<std::ops::Range<usize>> }

/// `words("412 events, ").mono("3").text(" left")`.
pub fn words(t: impl AsRef<str>) -> Words { Words::default().text(t) }
/// A line that is one figure.
pub fn mono(t: impl AsRef<str>) -> Words { Words::default().mono(t) }

impl Words {
    pub fn text(mut self, t: impl AsRef<str>) -> Self { self.text.push_str(t.as_ref()); self }
    pub fn mono(mut self, t: impl AsRef<str>) -> Self {
        let from = self.text.len();
        self.text.push_str(t.as_ref());
        if self.text.len() > from { self.mono.push(from..self.text.len()); }
        self
    }
    pub fn is_empty(&self) -> bool { self.text.is_empty() }
    fn all_mono(&self) -> bool { !self.text.is_empty() && self.mono.iter().map(|r| r.len()).sum::<usize>() == self.text.len() }
    /// The words alone (a tip, an accessible name).
    pub fn plain(&self) -> SharedString { self.text.clone().into() }
    /// In pieces, each the text's own face or mono (`true`), in order; none empty.
    pub fn pieces(&self) -> Vec<(SharedString, bool)> {
        let mut out = Vec::new();
        let mut at = 0;
        for r in &self.mono {
            if r.start > at { out.push((SharedString::from(self.text[at..r.start].to_string()), false)); }
            out.push((SharedString::from(self.text[r.clone()].to_string()), true));
            at = r.end;
        }
        if at < self.text.len() { out.push((SharedString::from(self.text[at..].to_string()), false)); }
        out
    }
    /// The element: its figures in `mono` (none: the text's own colour).
    pub fn el(&self, mono: Option<Hsla>) -> StyledText {
        // GPUI gives a run the family only when the run lies wholly in the
        // range, and never splits a run for it: the highlights (a colour, or
        // none) cut the runs at the figures, so the family takes.
        StyledText::new(self.text.clone()).with_font_family_overrides(self.mono.iter().map(|r| (r.clone(), SharedString::new_static(T::MONO_DS))))
            .with_highlights(self.mono.iter().map(|r| (r.clone(), HighlightStyle { color: mono, ..Default::default() })))
    }
}

impl From<&str> for Words { fn from(t: &str) -> Self { words(t) } }
impl From<String> for Words { fn from(t: String) -> Self { words(t) } }
impl From<SharedString> for Words { fn from(t: SharedString) -> Self { words(t.as_ref()) } }

/// The focus ring inside a box (`outline-offset: -2px`): the rows'.
pub(crate) fn ring_in() -> Vec<BoxShadow> {
    vec![BoxShadow { color: T::accent(), offset: point(px(0.), px(0.)), blur_radius: px(0.), spread_radius: T::S_05, inset: true }]
}

/// How a part answers the pointer and the keys.
/// `lit`: its words' colour under the pointer, where that changes.
pub(crate) struct Feel { pub hover: Hsla, pub press: Hsla, pub show: Show, pub lit: Option<Hsla> }

/// `d` as something to press: the pointer's and the keys' looks (the ring
/// inside), Tab, Enter and Space; with no `on` it is only drawn (held in its
/// `show`).
pub(crate) fn pressed(d: Stateful<Div>, feel: Feel, on: Option<Act>) -> Stateful<Div> {
    let Feel { hover, press, show, lit } = feel;
    let d = match show { Show::Hover => d.bg(hover), Show::Press => d.bg(press), Show::Focus => d.shadow(ring_in()), Show::Live => d };
    let Some(on) = on else { return d };
    d.cursor_pointer().tab_index(0).role(Role::Button)
        .hover(move |s| match lit { Some(c) => s.bg(hover).text_color(c), None => s.bg(hover) }).active(move |s| s.bg(press)).focus_visible(|s| s.shadow(ring_in()))
        .on_click(move |_, w, cx| on(w, cx))
}

/// The ring 2 px out from a control with no fill (`outline-offset: 2px`),
/// over its `ground`: a shadow under the whole box shows through one with no
/// fill, so the focused box takes its ground's colour.
pub(crate) fn ring_on(s: StyleRefinement, ground: Hsla) -> StyleRefinement { s.bg(ground).shadow(ring_out(ground)) }

/// The two shadows of that ring, the accent first: GPUI draws a later shadow
/// over an earlier one, so the ground's 2 px gap comes last.
pub(crate) fn ring_out(ground: Hsla) -> Vec<BoxShadow> { crate::looks::ring(ground) }

/// The 24 button of a row with its icon whole (the shared one leaves the
/// kit's padding, which squeezes an icon wider than 8).
pub(crate) fn row_ib(key: impl Into<ElementId>, icon: crundi_theme::IconName, tip: impl Into<SharedString>) -> gpui_component::button::Button { crate::row_icon_button(key, icon, tip).px_0() }

/// The colour a tone's words, icon or line takes ("ok", "warn", "bad"), or `or`.
pub(crate) fn tone(t: &str, or: Hsla) -> Hsla { match t { "ok" => T::ok(), "warn" => T::warn(), "bad" => T::bad(), _ => or } }

/// A colour at a share of itself (CSS `color-mix(in srgb, c N%, transparent)`).
pub(crate) fn at(c: Hsla, share: f32) -> Hsla { Hsla { a: c.a * share, ..c } }

/// A line that may be cut, with the whole of it as its tip (the web's
/// `title`); over it the row's own tip gives way, so its own is the kit's, as
/// a button's (`tip::inner` hides every `w::tip` there). `id`: one of its row's.
pub(crate) fn whole_tip(line: Div, id: &'static str, t: SharedString) -> Stateful<Div> {
    crate::tip::inner(line.id(id).tooltip(move |window, cx| gpui_component::tooltip::Tooltip::new(t.clone()).max_w(T::ASK_W).build(window, cx)))
}

/// Words in their line. GPUI measures where to cut by the line's own font,
/// so a line that is all mono says so: else it is clipped with no ellipsis.
pub(crate) fn words_in(line: Stateful<Div>, w: &Words) -> Stateful<Div> { if w.all_mono() { line.font_family(T::MONO_DS) } else { line }.child(w.el(None)) }

/// A line at the size, one line with an ellipsis.
pub(crate) fn one_line(d: Div, size: Pixels) -> Div { d.min_w_0().truncate().text_size(size).line_height(relative(T::LH)) }

#[cfg(test)]
mod tests {
    use super::*;

    #[core::prelude::v1::test]
    fn a_line_of_words_keeps_its_figures_apart() {
        let w = words("412 events, ").mono("3").text(" left").mono("");
        assert_eq!(w.plain().as_ref(), "412 events, 3 left");
        assert_eq!(w.mono, vec![12..13]);
        assert!(words("").mono("").is_empty());
        assert!(!w.all_mono() && mono("npm").mono(" run").all_mono() && !words("").all_mono());
        assert_eq!(Words::from("é").mono("12").mono, vec![2..4]);
        let p = |w: &Words| w.pieces().into_iter().map(|(t, m)| (t.to_string(), m)).collect::<Vec<_>>();
        assert_eq!(p(&w), [("412 events, ".into(), false), ("3".into(), true), (" left".into(), false)]);
        assert_eq!(p(&mono("npm").mono(" run")), [("npm".into(), true), (" run".into(), true)]);
    }
}
