//! DS › Parked card and Peek strip (`.ds-pk`, `.ds-pk-strip`;
//! CrundiDS.parkedCard, CrundiDS.peekStrip). Both take the finished model
//! (`crundi_core::parked::Parked`, from the row by `parked::model`) and say
//! what was pressed; neither keeps a chat or a timer.
//!
//! The card (a `ds-card`: `bg2`, a `line` edge, radius 12, 12 in; at most 820,
//! 8 in from the pane's sides): the head is the hollow parked dot, the why
//! 13/500 `t1` (its tooltip carries the when), the when 12 `t3` (whole or
//! not at all: it gives way before the why is cut) and Peek (ghost small,
//! eye) right. Under it what was going on 12.5/1.45 `t2`, the token gauge,
//! the long conversation's note (its lead in `warn`), the actions (the
//! primary one primary, Resume with play; New session a ghost with its plus)
//! and the alert line with its Dismiss when an action failed. While an action
//! runs its button says so with its spinner and the others are off.
//!
//! By the pane's height (`height`, the web's container query): under 330 the
//! what and the note's rest go; under 210 the gauge is its cells alone, the
//! note goes, the gaps are 8, the buttons stay on one row and New session is
//! its plus alone (named by its tooltip and its name).
//!
//! The strip (while peeking, over the composer): 32 high, 12 in at the start
//! and 4 at the end, the hollow dot, the strip's words 12.5 `t2`, "Sending
//! resumes it" 12 `t3` (whole or not at all) and Hide (ghost small, eye-off).

use crate::part::{act, Act};
use crate::{IconName, Kind};
use crundi_core::gauge::model as gauge_model;
use crundi_core::parked::{Act as PkAct, Parked};
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

/// The parked dot: hollow, a 1.5 `t3` ring (`.ds-dot--parked`).
fn dot() -> Div { div().flex_none().size(T::DOT_DS).rounded_full().border(T::WAIT_RING_W).border_color(T::t3()) }

/// Words that show whole or not at all: a box one line high whose words wrap
/// out of sight when they do not fit (the web's `__when`, `__hint`).
fn whole(id: &'static str, t: impl Into<SharedString>) -> Stateful<Div> {
    div().id(id).flex_1().min_w_0().h(T::PK_LINE_H).overflow_hidden().flex().flex_wrap()
        .text_size(T::TX_META).line_height(T::PK_LINE_H).text_color(T::t3())
        .child(div().whitespace_nowrap().child(t.into()))
}

pub type OnAct = Rc<dyn Fn(PkAct, &mut Window, &mut App)>;

pub fn parked_card(id: impl Into<ElementId>, p: &Parked) -> ParkedCard {
    ParkedCard { id: id.into(), p: p.clone(), busy: None, error: None, height: 0., on_act: None, on_peek: None, on_dismiss: None }
}

#[derive(IntoElement)]
pub struct ParkedCard { id: ElementId, p: Parked, busy: Option<PkAct>, error: Option<SharedString>, height: f32, on_act: Option<OnAct>, on_peek: Option<Act>, on_dismiss: Option<Act> }

impl ParkedCard {
    /// The action that runs (its button says so, the others are off).
    pub fn busy(mut self, a: Option<PkAct>) -> Self { self.busy = a; self }
    /// Why the last action failed (the alert line; not while one runs).
    pub fn error(mut self, e: Option<impl Into<SharedString>>) -> Self { self.error = e.map(Into::into); self }
    /// The pane's height (0: not known, the card whole).
    pub fn height(mut self, h: f32) -> Self { self.height = h; self }
    pub fn on_act(mut self, f: impl Fn(PkAct, &mut Window, &mut App) + 'static) -> Self { self.on_act = Some(Rc::new(f)); self }
    pub fn on_peek(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.on_peek = Some(act(f)); self }
    pub fn on_dismiss(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.on_dismiss = Some(act(f)); self }
}

/// What a pane of `h` keeps: 0 all, 1 short (at most 329), 2 tiny (at most 209).
pub fn fold(h: f32) -> u8 { if h > 0. && h <= T::PK_FOLD_TINY { 2 } else if h > 0. && h <= T::PK_FOLD_SHORT { 1 } else { 0 } }

impl RenderOnce for ParkedCard {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let ParkedCard { id, p, busy, error, height, on_act, on_peek, on_dismiss } = self;
        let f = fold(height);
        let gap = if f == 2 { T::S_2 } else { T::S_3 };
        let why_tip: SharedString = if p.when.is_empty() { p.why.clone().into() } else { format!("{}, {}", p.why, p.when).into() };
        let peek = p.peek.then(|| {
            let b = crate::small_button("pk-peek", "Peek", Some(IconName::Eye), Kind::Ghost).tooltip("Read the conversation without resuming it");
            let b = if busy.is_some() { crate::disabled(b, true) } else { b.when_some(on_peek, |b, f| b.on_click(move |_, w, cx| f(w, cx))) };
            div().flex_none().ml_auto().child(b)
        });
        let head = div().flex().items_center().gap(T::S_2).min_w_0()
            .child(dot())
            .child(div().id("pk-why").flex_shrink_1().min_w_0().truncate().text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1())
                .tooltip(crate::tooltip(why_tip)).child(p.why.clone()))
            .when(!p.when.is_empty(), |d| d.child(whole("pk-when", p.when.clone()).ml(-T::S_05)))
            .children(peek);
        let button = |a: PkAct| {
            let key = SharedString::from(format!("pk-{}", a.key()));
            let primary = a == p.primary;
            let kind = if a == PkAct::New { Kind::Ghost } else if primary { Kind::Primary } else { Kind::Default };
            if busy == Some(a) { return crate::busy(key, a.busy(), kind, crate::Ctl::Small).into_any_element(); }
            let icon = match a { PkAct::Resume => Some(IconName::Play), PkAct::New => Some(IconName::Plus), PkAct::Compact => None };
            // Under 210, New session is its plus alone, named by its tooltip.
            let mut b = if a == PkAct::New && f == 2 {
                crate::sized(crate::look(gpui_component::button::Button::new(key), kind), None, icon, false, crate::Ctl::Small)
            } else { crate::small_button(key, a.label(), icon, kind) };
            if a == PkAct::New { b = b.tooltip(a.label()); }
            let b = if busy.is_some() { crate::disabled(b, true) } else {
                b.when_some(on_act.clone(), move |b, f| b.on_click(move |_, w, cx| f(a, w, cx)))
            };
            div().flex_none().when(f == 2 && a != PkAct::New, |d| d.flex_shrink_1().min_w_0()).child(b).into_any_element()
        };
        // New session last, as the web lays it.
        let mut acts: Vec<PkAct> = p.actions.iter().copied().filter(|a| *a != PkAct::New).collect();
        if p.actions.contains(&PkAct::New) { acts.push(PkAct::New); }
        let err = error.filter(|_| busy.is_none());
        div().id(id).role(Role::Group).aria_label(format!("Parked: {}", p.why))
            .flex().flex_col().flex_none().w_full().max_w(T::PK_MAX_W).max_h_full().mx_auto().overflow_y_scroll()
            .p(T::S_3).rounded(T::R_CARD).border_1().border_color(T::line()).bg(T::bg2()).text_color(T::t1())
            .child(head)
            .when(f == 0 && !p.what.is_empty(), |d| d.child(div().mt(T::GAP_6).text_size(T::TX_DESC).line_height(relative(1.45)).text_color(T::t2()).child(p.what.clone())))
            .when_some(p.gauge.as_ref(), |d, g| d.child(div().mt(gap).child(crate::token_gauge::gauge("pk-gauge", &gauge_model(g), f == 2))))
            // One run of words, wrapping as one: the lead in `warn`, the rest after it (gone under 330).
            .when(p.long && f < 2, |d| {
                let text = if f == 0 { format!("{}{}", p.lead, p.note) } else { p.lead.clone() };
                let lead = 0..p.lead.len();
                d.child(div().mt(T::S_2).text_size(T::TX_DESC).line_height(relative(1.45)).text_color(T::t2())
                    .child(StyledText::new(text).with_highlights([(lead, HighlightStyle { color: Some(T::warn()), ..Default::default() })])))
            })
            .child(div().flex().items_center().gap(T::S_2).mt(gap).when(f < 2, |d| d.flex_wrap()).children(acts.into_iter().map(button)))
            .when_some(err, |d, e| d.child(div().mt(T::S_2).child(crate::chat_lines::alert("pk-alert", e)
                .when_some(on_dismiss, |a, f| a.dismiss(move |w, cx| f(w, cx))))))
    }
}

pub fn peek_strip(id: impl Into<ElementId>, p: &Parked) -> PeekStrip {
    PeekStrip { id: id.into(), text: if p.strip.is_empty() { p.why.clone() } else { p.strip.clone() }.into(), on_hide: None }
}

#[derive(IntoElement)]
pub struct PeekStrip { id: ElementId, text: SharedString, on_hide: Option<Act> }

impl PeekStrip {
    /// Hide: back to the parked card.
    pub fn on_hide(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.on_hide = Some(act(f)); self }
}

impl RenderOnce for PeekStrip {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let PeekStrip { id, text, on_hide } = self;
        div().id(id).role(Role::Status).aria_label(text.clone())
            .flex().flex_none().items_center().gap(T::S_2).w_full().max_w(T::PK_MAX_W).mx_auto().h(T::PK_STRIP_H).pl(T::S_3).pr(T::S_1)
            .child(dot())
            .child(div().flex_shrink_1().min_w_0().truncate().text_size(T::TX_DESC).line_height(relative(1.45)).text_color(T::t2()).child(text))
            .child(whole("pk-hint", "Sending resumes it"))
            .child(div().flex_none().ml_auto().child(crate::small_button("pk-hide", "Hide", Some(IconName::EyeOff), Kind::Ghost).tooltip("Back to the parked card")
                .when_some(on_hide, |b, f| b.on_click(move |_, w, cx| f(w, cx)))))
    }
}

/// What is behind a parked card (`.ds-pk-log`): `content` (the transcript,
/// the terminal's last screen) at 45% with its last 48 fading to `ground`,
/// the panel's; until it is there (or with none), the still ghost lines. It
/// reads nothing: a layer over it takes the presses and hides its words from
/// Find (`find::cover`, as under a dialog); the wheel stops there, but a
/// sideways one nothing took goes on to the workbench's strip (T7, V3).
/// Nothing in it moves.
pub fn parked_behind(id: impl Into<ElementId>, content: Option<AnyElement>, ground: Hsla) -> Stateful<Div> {
    let bar = |w: f32| div().flex_none().h(T::PK_GHOST_H).w(relative(w)).rounded(T::PK_GHOST_R).bg(T::bg3());
    let inner = match content {
        Some(c) => div().absolute().size_full().flex().flex_col().opacity(T::PK_BEHIND).child(c),
        // The web's five: 92%, then every 2nd 64%, every 3rd 78%.
        None => div().absolute().size_full().child(div().flex().flex_col().gap(T::S_3).w_full().max_w(T::PK_MAX_W).mx_auto().p(T::S_4)
            .children([0.92, 0.64, 0.78, 0.64, 0.92].map(bar))),
    };
    div().id(id).relative().flex_1().min_h_0().w_full().overflow_hidden()
        .child(inner)
        .child(div().absolute().bottom_0().left_0().w_full().h(T::PK_FADE_H)
            .bg(linear_gradient(180., linear_color_stop(ground.opacity(0.), 0.), linear_color_stop(ground, 1.))))
        .child(div().id("pk-veil").absolute().size_full().block_mouse_except_scroll()
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_scroll(|e: &ScrollEvent, window, cx| if !sideways(e, window) || window.claimed_x() { cx.stop_propagation(); })
            .child(crate::find::cover()))
}

/// A sideways scroll (Shift and the wheel, or more across than down), as the workbench reads it.
fn sideways(e: &ScrollEvent, window: &Window) -> bool {
    let d = e.delta.pixel_delta(window.line_height());
    if e.modifiers.shift && d.x == px(0.) { return d.y != px(0.); }
    d.x.abs() > d.y.abs()
}

#[cfg(test)]
mod tests {
    use super::fold;

    /// The web's container queries: max-height 329 and 209.
    #[test]
    fn it_folds_by_the_panes_height() {
        assert_eq!([fold(0.), fold(330.), fold(329.5), fold(329.), fold(210.), fold(209.), fold(150.)], [0, 0, 0, 1, 1, 2, 2]);
    }
}
