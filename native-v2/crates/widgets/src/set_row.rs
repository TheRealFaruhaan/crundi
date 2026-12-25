//! DS › Setting row (`.ds-set`, `CrundiDS.set`), a row of a list card: the
//! label 13/500, under it a line 12.5 `t2` only where the label does not say
//! enough, and at the right its control: a switch, a field 200 wide (a date
//! and time 240), a
//! button, or a value 13 `t2`; with a chevron the row itself opens something
//! (`go`). 48 at least with the card's hairline, 8 by 12. What went wrong is under all of the row, 12
//! `bad`. `stack`: the control under the words, as wide as the row. `note`: a
//! few words 12 `t3` on the name's line. `clip`: words that are not ours (a
//! skill's, a server's), two lines and then an ellipsis; longer than that, a
//! press or Enter opens them.

use crate::part::{ico, one_line, pressed, Act, Feel, Show};
use crate::{list_card::{CardLine, Ends}, sizes::*};
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};

pub fn set_row(key: impl Into<ElementId>, label: impl Into<SharedString>) -> SetRow {
    SetRow { key: key.into(), label: label.into(), desc: "".into(), clip: false, error: "".into(), note: "".into(), value: None, control: None, field: None, stack: false, off: false, show: Show::Live, go: None, press: None, tip: "".into(), ends: Ends::default() }
}

#[derive(IntoElement)]
pub struct SetRow {
    key: ElementId, label: SharedString, desc: SharedString, clip: bool, error: SharedString, note: SharedString, value: Option<SharedString>, control: Option<AnyElement>, field: Option<Pixels>, stack: bool, off: bool,
    show: Show, go: Option<Act>, press: Option<Act>, tip: SharedString, ends: Ends,
}

impl SetRow {
    /// The line under the label ("" for none).
    pub fn desc(mut self, t: impl Into<SharedString>) -> Self { self.desc = t.into(); self }
    /// Two lines of it, then a press opens the rest.
    pub fn clip(mut self) -> Self { self.clip = true; self }
    /// What went wrong ("" for none).
    pub fn error(mut self, t: impl Into<SharedString>) -> Self { self.error = t.into(); self }
    /// A few words on the name's line, the line under it over the whole row.
    pub fn note(mut self, t: impl Into<SharedString>) -> Self { self.note = t.into(); self }
    pub fn value(mut self, t: impl Into<SharedString>) -> Self { self.value = Some(t.into()); self }
    /// A switch or a button, as wide as it is.
    pub fn control(mut self, e: impl IntoElement) -> Self { self.control = Some(e.into_any_element()); self }
    /// A select or a text box: 200 wide (stacked: the row's width).
    pub fn field(mut self, e: impl IntoElement) -> Self { self.field = Some(T::SET_CTL_W); self.control(e) }
    /// A date and time: 240 wide.
    pub fn field_datetime(mut self, e: impl IntoElement) -> Self { self.field = Some(SET_DATE_W); self.control(e) }
    pub fn stack(mut self) -> Self { self.stack = true; self }
    /// Its words at 40% (the control takes its own `disabled`).
    pub fn off(mut self, on: bool) -> Self { self.off = on; self }
    pub fn show(mut self, s: Show) -> Self { self.show = s; self }
    pub fn tip(mut self, t: impl Into<SharedString>) -> Self { self.tip = t.into(); self }
    /// The row opens a page.
    pub fn go(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.go = Some(crate::part::act(f)); self }
    /// A press on its name presses its switch, or puts the keys in its field.
    pub fn press(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.press = Some(crate::part::act(f)); self }
}

impl CardLine for SetRow { fn line(mut self, ends: Ends) -> AnyElement { self.ends = ends; self.into_any_element() } }

impl RenderOnce for SetRow {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let SetRow { key, label, desc, clip, error, note, value, control, field, stack, off, show, go, press, tip, ends } = self;
        let opens = go.is_some();
        let noted = !note.is_empty() && !stack;
        let about = |d: Div| d.text_size(T::TX_DESC).line_height(relative(T::LH)).text_color(T::t2());
        let desc_el = (!desc.is_empty()).then(|| if clip && !opens { clip_text("desc", desc).into_any_element() } else { about(div()).when(clip && opens, |d| d.line_clamp(2).text_ellipsis()).child(desc).into_any_element() });
        let name = div().id("name").min_w_0().font_weight(T::W_500).child(crate::find::mark(label.clone())).child(label.clone())
            .when_some(press.filter(|_| !off), |d, f| d.on_click(move |_, w, cx| f(w, cx)));
        let has_side = control.is_some() || opens || noted || value.is_some();
        let side = div().flex_none().flex().items_center().gap(T::S_2).min_w_0().when(stack, |d| d.w_full().flex_wrap())
            .map(|d| if noted { d.child(div().text_size(T::TX_META).text_color(T::t3()).whitespace_nowrap().child(note)) }
                else { d.children(value.map(|v| one_line(div(), T::TX).max_w(SET_VALUE_MAX).text_color(T::t2()).child(v))) })
            .when_some(control, |d, c| d.child(match field { Some(_) if stack => div().flex_1().min_w(SET_STACK_W).child(c), Some(w) => div().flex_none().w(w).child(c), None => div().flex_none().child(c) }))
            .when(opens, |d| d.child(div().flex_none().flex().text_color(T::t3()).child(ico(Ico::ChevronRight, T::IC))));
        let error = (!error.is_empty()).then(|| div().id("error").role(Role::Alert).aria_label(error.clone()).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::bad()).child(error));
        let words = div().flex_1().min_w_0().flex().flex_col().gap(T::S_05).when(off && !opens, |d| d.opacity(T::O_OFF)).child(name);
        let row = div().id(key).relative().w_full().flex().flex_col().justify_center().flex_grow_1().flex_shrink_0().min_h(T::H_ROW - px(1.)).px(T::S_3).py(if stack { T::S_3 } else { T::S_2 }).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1())
            .when(off && opens, |d| d.opacity(T::O_OFF));
        let row = pressed(ends.round(row), Feel { hover: T::bg3(), press: T::bg3(), show, lit: None }, go.filter(|_| !off)).when(opens, |d| d.aria_label(label));
        let row = crate::tip(row, tip);
        if stack { return row.gap(T::S_2).child(words.children(desc_el).children(error)).when(has_side, |d| d.child(side)); }
        if noted { return row.gap(T::S_05).child(div().flex().items_center().gap(T::S_4).child(words).child(side)).children(desc_el).children(error); }
        // What went wrong stands 4 closer than the row's gap.
        row.gap(T::S_1).child(div().flex().items_center().gap(T::S_4).child(words.children(desc_el)).when(has_side, |d| d.child(side))).children(error)
    }
}

/// Words of two lines at most that a press opens and folds (`clip`): a button
/// only while they are longer than that, told when their box is laid out,
/// never by a clock.
fn clip_text(key: &'static str, text: SharedString) -> Clip { Clip { key, text } }

#[derive(IntoElement)]
struct Clip { key: &'static str, text: SharedString }

#[derive(Default)]
struct Clipped { open: bool, more: bool }

impl RenderOnce for Clip {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let st = window.use_keyed_state(self.key, cx, |_, _| Clipped::default());
        let (open, more) = { let s = st.read(cx); (s.open, s.more) };
        let (s1, s2, text) = (st.clone(), st, self.text.clone());
        let measure = canvas(move |b, window, cx| {
            let run = TextRun { len: text.len(), font: crundi_theme::ui_font(), color: T::t2(), background_color: None, underline: None, strikethrough: None };
            let rows: usize = window.text_system().shape_text(text.clone(), T::TX_DESC, &[run], Some(b.size.width), None).map(|l| l.iter().map(|l| l.wrap_boundaries().len() + 1).sum()).unwrap_or(1);
            let more = rows > 2;
            if s1.read(cx).more != more { let s1 = s1.clone(); cx.defer(move |cx| s1.update(cx, |s, cx| { s.more = more; if !more { s.open = false; } cx.notify(); })); }
        }, |_, _, _, _| {}).absolute().inset_0();
        div().id(self.key).relative().min_w_0().rounded(T::R_KEY).text_size(T::TX_DESC).line_height(relative(T::LH)).text_color(T::t2())
            .when(more, |d| d.cursor_pointer().tab_index(0).role(Role::Button).aria_expanded(open).aria_label(self.text.clone()).focus_visible(|s| crate::part::ring_on(s, T::bg2()))
                .on_click(move |_, _, cx| s2.update(cx, |s, cx| { s.open = !s.open; cx.notify(); })))
            .child(measure)
            .child(div().min_w_0().when(!open, |d| d.line_clamp(2).text_ellipsis()).child(self.text))
    }
}
