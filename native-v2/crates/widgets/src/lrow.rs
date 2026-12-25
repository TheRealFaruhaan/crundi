//! DS › List row, two lines (`.ds-lrow`, `CrundiDS.lrow`): a factory, a run,
//! an earlier run. The lead (a 6 dot or a 14 icon) centred on both lines, the
//! name 13/500 with its mono id 8 after it and a note after that, one line
//! under it 12 `t2`, and at the right two lines 12 `t3` with the figures mono
//! `t2`. 44 high at least, 6 by 8, radius 8. The chosen one, in a list whose
//! detail shows beside it: `bg2` and a 2 px `accent` bar inside the left
//! edge. Rows of a long list go in a `uniform_list` (their heights are one:
//! 49.5 with a line under the name).

use crate::part::{ico, one_line, pressed, tone, whole_tip, words_in, Act, Feel, Show, Words};
use crate::sizes::*;
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};

/// A line at a row's right: words, or something drawn (a figure with its
/// line, a time that counts).
pub enum RtLine { Words(Words), El(AnyElement) }
impl RtLine {
    /// The time since then, counting (ms since 1970): mono, `t2`.
    pub fn since(ms: i64) -> Self { RtLine::El(div().font_family(T::MONO_DS).text_color(T::t2()).child(crate::elapsed("since", ms)).into_any_element()) }
    /// Words after a time, a time after words.
    pub fn both(a: impl Into<RtLine>, b: impl Into<RtLine>) -> Self { RtLine::El(div().flex().items_center().child(a.into().el(T::t2())).child(b.into().el(T::t2())).into_any_element()) }
    fn is_empty(&self) -> bool { matches!(self, RtLine::Words(w) if w.is_empty()) }
    fn el(self, figures: Hsla) -> AnyElement { match self { RtLine::Words(w) => div().child(w.el(Some(figures))).into_any_element(), RtLine::El(e) => e } }
}
impl Default for RtLine { fn default() -> Self { RtLine::Words(Words::default()) } }
impl From<AnyElement> for RtLine { fn from(e: AnyElement) -> Self { RtLine::El(e) } }
impl<T: Into<Words>> From<T> for RtLine { fn from(w: T) -> Self { RtLine::Words(w.into()) } }

/// `lrow("run-412", "Release night").id("ci-12").sub("…").rt("0:42", "3 of 8").on(…)`.
pub fn lrow(key: impl Into<ElementId>, name: impl Into<SharedString>) -> LRow {
    LRow { key: key.into(), name: name.into(), id: "".into(), note: "".into(), sub: Words::default(), sub_tone: "", rt: Default::default(),
        dot: None, icon: None, sel: false, quiet: false, off: false, show: Show::Live, on: None, tip: "".into(), keys: None, mono: false }
}

#[derive(IntoElement)]
pub struct LRow {
    key: ElementId, name: SharedString, id: SharedString, note: SharedString, sub: Words, sub_tone: &'static str, rt: [RtLine; 2],
    dot: Option<(&'static str, bool)>, icon: Option<Ico>, sel: bool, quiet: bool, off: bool, show: Show, on: Option<Act>, tip: SharedString, keys: Option<FocusHandle>,
    mono: bool,
}

impl LRow {
    /// Its id, in mono after the name: always whole (the note gives way first, then the name).
    pub fn id(mut self, id: impl Into<SharedString>) -> Self { self.id = id.into(); self }
    /// Its name is a command or a path: mono 12.5 and regular (the web's `.ds-mono` name, `.wk-job__cmd`).
    pub fn mono(mut self, on: bool) -> Self { self.mono = on; self }
    /// Words after the name, `t2` (a run's change request).
    pub fn note(mut self, t: impl Into<SharedString>) -> Self { self.note = t.into(); self }
    /// The line under the name.
    pub fn sub(mut self, l: impl Into<Words>) -> Self { self.sub = l.into(); self }
    /// That line's tone: "warn" or "bad".
    pub fn sub_tone(mut self, t: &'static str) -> Self { self.sub_tone = t; self }
    /// The two lines at the right (an element: `.into_any_element()`, or `RtLine::since`).
    pub fn rt(mut self, one: impl Into<RtLine>, two: impl Into<RtLine>) -> Self { self.rt = [one.into(), two.into()]; self }
    /// The lead's dot (`status_dot`'s tones, and "unread"); `live`: it breathes.
    pub fn dot(mut self, tone: &'static str, live: bool) -> Self { self.dot = Some((tone, live)); self }
    /// An icon in the dot's place.
    pub fn icon(mut self, i: Ico) -> Self { self.icon = Some(i); self }
    /// The chosen one, beside its detail (never while the list stands alone).
    pub fn sel(mut self, on: bool) -> Self { self.sel = on; self }
    /// Over: its line `t3`.
    pub fn quiet(mut self, on: bool) -> Self { self.quiet = on; self }
    /// Off: all of it `t3`.
    pub fn off(mut self, on: bool) -> Self { self.off = on; self }
    pub fn show(mut self, s: Show) -> Self { self.show = s; self }
    /// Its tip ("" for none).
    pub fn tip(mut self, t: impl Into<SharedString>) -> Self { self.tip = t.into(); self }
    /// The row the keys come back to when its detail closes (`Cols::back_to`).
    pub fn keys(mut self, h: &FocusHandle) -> Self { self.keys = Some(h.clone().tab_stop(true).tab_index(0)); self }
    /// What a press does (none: the row is only read).
    pub fn on(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.on = Some(crate::part::act(f)); self }
}

/// A status dot, the web's unread one with them.
pub(crate) fn dot(t: &str, live: bool) -> AnyElement {
    if t == "unread" { return div().flex_none().size(T::DOT_DS).rounded_full().bg(T::accent()).into_any_element(); }
    crate::status_dot(t, live && t == "ok")
}

impl RenderOnce for LRow {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let LRow { key, name, id, note, sub, sub_tone, rt, dot: d, icon, sel, quiet, off, show, on, tip, keys, mono } = self;
        let live = on.is_some();
        let (fg, fg2) = if off { (T::t3(), T::t3()) } else { (T::t1(), T::t2()) };
        // Over or off, a tone is no longer news.
        let sub_fg = if off || quiet { T::t3() } else { tone(sub_tone, T::t2()) };
        let row = div().id(key).relative().w_full().flex().items_center().gap(T::S_3).min_h(T::LROW_H).py(ROW_PY).px(T::S_2).rounded(T::R_CTL)
            .text_color(fg).text_size(T::TX).line_height(relative(T::LH))
            .when(sel, |d| d.bg(T::bg2()).aria_selected(true));
        let row = pressed(row, Feel { hover: T::bg2(), press: T::bg3(), show, lit: None }, on).when(live, |d| d.aria_label(name.clone())).when_some(keys, |d, h| d.track_focus(&h));
        crate::tip(row, tip)
            .child(crate::find::mark(name.clone()))
            .child(div().flex_none().w(LROW_LEAD).flex().items_center().justify_center().text_color(T::t3())
                .map(|e| match (icon, d) { (Some(i), _) => e.child(ico(i, T::IC)), (_, Some((t, l))) => e.child(dot(t, l)), _ => e }))
            .child(div().flex_1().min_w_0().flex().flex_col()
                .child(div().flex().items_baseline().min_w_0()
                    .child(div().flex_shrink(1.).min_w_0().truncate().map(|d| if mono { d.font_family(T::MONO_DS).text_size(T::TX_DESC).font_weight(T::W_400) } else { d.font_weight(T::W_500) }).child(name))
                    .when(!id.is_empty(), |d| d.child(div().flex_none().ml(T::S_2).font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(id)))
                    .when(!note.is_empty(), |d| d.child(div().flex_shrink(1000.).min_w_0().truncate().ml(T::S_2).text_color(T::t2()).child(note))))
                .when(!sub.is_empty(), |d| d.child(words_in(whole_tip(one_line(div(), T::TX_META), "sub", sub.plain()).text_color(sub_fg), &sub))))
            .when(rt.iter().any(|l| !l.is_empty()), |d| d.child(div().flex_none().flex().flex_col().items_end().text_size(T::TX_META).text_color(T::t3()).whitespace_nowrap()
                .children(rt.into_iter().filter(|l| !l.is_empty()).map(|l| l.el(fg2)))))
            .when(sel, |d| d.child(div().absolute().left_0().top(ROW_PY).bottom(ROW_PY).w(SEL_W).rounded(R_LINE).bg(T::accent())))
    }
}
