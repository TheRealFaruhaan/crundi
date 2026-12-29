//! The lines that stand over a chat's composer (redesign-8-2.md 3.6; ds.css
//! phase 3): what it waits on, the alert line and the recorder; and a chat's
//! own icon. Each takes finished values (words, levels, a time), never a chat.
//!
//! - `wait_line` (DS › What it waits on, `.ds-wait`): a button the
//!   composer's width, 28 high, no fill: the `warn` dot (6) in a 16 ring of
//!   `warn` at 40%, the words 14/500 `warn` on one line, a command or a time
//!   in them mono 13 (`code`: the chat's 12, `.cc-wait`), the line cut with
//!   an ellipsis in its last piece that has room to give (a long command's).
//!   Hover and press underline the words.
//! - `alert` (DS › Alert line, `.ds-alert`): alert-triangle 14 `bad`, the words
//!   12.5/1.45 `t1` (two lines at most), an optional small button (Retry, its
//!   spinner while it runs), Dismiss (a 24 row icon button); `bad_dim`,
//!   radius 8, 6 by 8, read out as it shows.
//! - `recorder` (DS › Recorder, `.ds-rec`): in the field's place, 40 high: a
//!   still 8 `bad` dot, the time mono 12 `t1` (m:ss, the one clock), five bars
//!   2 wide drawn 4 to 16 high by their levels (0.25 to 1, given on a change
//!   of level only), what was heard so far 13 `t2` on one line with its end
//!   in view, then Cancel (ghost small) and Done (default small). In the
//!   composer (`in_composer`, `.cc-recbox`): the words follow the bars, as
//!   wide as they are up to the room left, Cancel and Done at the right;
//!   `idle` (nothing heard yet, a status in their place) in `t3`; a hold slid
//!   onto Cancel (`cancelling`) draws the bars `bad` and Cancel `bad` on
//!   `bad_dim`; `cancel_at` measures Cancel (the slide's target).
//! - `chat_icon(name, color, size)` (DS › Chat icons, `.ds-chic`): the set's
//!   icon by its name at 13, 15 or 20, in the words' own colour, or one of
//!   the six tints when a colour was chosen; nothing for a name the set does
//!   not draw.

use crate::part::{act, ico, pressed, words_in, Act, Feel, Show, Words};
use crate::{Kind, IconName};
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};

// ─── What it waits on ───

pub fn wait_line(id: impl Into<ElementId>, words: impl Into<Words>) -> WaitLine {
    WaitLine { id: id.into(), words: words.into(), show: Show::Live, on: None, code: T::TX, inset: T::S_1 }
}

#[derive(IntoElement)]
pub struct WaitLine { id: ElementId, words: Words, show: Show, on: Option<Act>, code: Pixels, inset: Pixels }

impl WaitLine {
    /// Goes to the thing itself (the card, the plan, the PC, the usage).
    pub fn on(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.on = Some(act(f)); self }
    pub fn show(mut self, s: Show) -> Self { self.show = s; self }
    /// The size of its mono pieces (13, the DS's; the chat's 12).
    pub fn code(mut self, size: Pixels) -> Self { self.code = size; self }
    /// Its room each side of the ring and the words (4, the DS's `.ds-wait`;
    /// the chat's 8, `.cc-wait`).
    pub fn inset(mut self, x: Pixels) -> Self { self.inset = x; self }
}

impl RenderOnce for WaitLine {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let WaitLine { id, words, show, on, code, inset } = self;
        let name = words.plain();
        let lit = matches!(show, Show::Hover | Show::Press);
        // A line of one size draws as one text; mono at its own size, the
        // pieces side by side (a text's runs take no size of their own): the
        // words keep their room and a command gives its own, cut with "…".
        let pieces = words.pieces();
        let line = if pieces.iter().any(|(_, m)| *m) && code != T::TX_TITLE {
            let last_mono = pieces.iter().rposition(|(_, m)| *m);
            div().id("words").flex().items_center().flex_shrink_1().min_w_0().overflow_hidden().whitespace_nowrap()
                .text_size(T::TX_TITLE).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::warn())
                .when(lit, |d| d.underline())
                .children(pieces.into_iter().enumerate().map(move |(i, (t, m))| {
                    let p = div().min_w_0().truncate();
                    let p = if m { p.font_family(T::MONO_DS).text_size(code) } else { p };
                    if Some(i) == last_mono { p.flex_shrink_1() } else { p.flex_none() }.child(t)
                }))
        } else {
            words_in(div().id("words").flex_shrink_1().min_w_0().truncate().text_size(T::TX_TITLE).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::warn())
                .when(lit, |d| d.underline()), &words)
        };
        let d = div().id(id).flex().items_center().gap(T::S_2).w_full().min_w_0().h(T::H_SM).px(inset).rounded(T::R_CTL)
            .aria_label(name.clone()).child(crate::find::mark(name))
            .child(div().flex().flex_none().items_center().justify_center().size(T::WAIT_RING).rounded_full().border(T::WAIT_RING_W).border_color(T::warn_40())
                .child(crate::status_dot("warn", false)))
            .child(line);
        // No fill of its own: the ring is the focus's; hover underlines.
        let d = pressed(d, Feel { hover: gpui::transparent_black(), press: gpui::transparent_black(), show, lit: None }, on);
        d.when(show == Show::Focus, |d| d.relative().child(crate::looks::ring_box(T::R_CTL)))
    }
}

// ─── Alert line ───

pub fn alert(id: impl Into<ElementId>, text: impl Into<SharedString>) -> AlertLine {
    AlertLine { id: id.into(), text: text.into(), act: None, busy: None, dismiss: None }
}

#[derive(IntoElement)]
pub struct AlertLine { id: ElementId, text: SharedString, act: Option<(SharedString, Act)>, busy: Option<SharedString>, dismiss: Option<Act> }

impl AlertLine {
    /// Its one action (Retry), a small default button.
    pub fn act(mut self, label: impl Into<SharedString>, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.act = Some((label.into(), act(f))); self }
    /// The action runs: its spinner and these words ("Retrying…").
    pub fn busy(mut self, words: impl Into<SharedString>) -> Self { self.busy = Some(words.into()); self }
    /// Dismiss (the row icon button at its end).
    pub fn dismiss(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.dismiss = Some(act(f)); self }
}

impl RenderOnce for AlertLine {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let AlertLine { id, text, act, busy, dismiss } = self;
        div().id(id).role(Role::Alert).aria_label(text.clone()).flex().items_center().gap(T::S_2).min_w_0().py(T::GAP_6).px(T::S_2)
            .rounded(T::R_CTL).bg(T::bad_dim())
            .child(div().flex().flex_none().text_color(T::bad()).child(ico(Ico::AlertTriangle, T::IC)))
            .child(div().flex_1().min_w_0().text_size(T::TX_DESC).line_height(relative(1.45)).text_color(T::t1()).line_clamp(2).text_ellipsis().child(text))
            .when_some(act, |d, (label, f)| d.child(match busy {
                Some(words) => crate::busy("act", words, Kind::Default, crate::Ctl::Small).into_any_element(),
                None => crate::small_button("act", label, None, Kind::Default).on_click(move |_, w, cx| f(w, cx)).into_any_element(),
            }))
            .when_some(dismiss, |d, f| d.child(div().flex_none().text_color(T::t2()).child(crate::part::row_ib("dismiss", IconName::X, "Dismiss").on_click(move |_, w, cx| f(w, cx)))))
    }
}

// ─── Recorder ───

pub fn recorder(id: impl Into<ElementId>, since: i64) -> Recorder {
    Recorder { id: id.into(), since, still: None, levels: [0.25; 5], words: SharedString::default(), cancel: None, done: None,
        composer: false, idle: false, cancelling: false, done_off: false, cancel_at: None }
}

#[derive(IntoElement)]
pub struct Recorder {
    id: ElementId, since: i64, still: Option<i64>, levels: [f32; 5], words: SharedString, cancel: Option<Act>, done: Option<Act>,
    composer: bool, idle: bool, cancelling: bool, done_off: bool, cancel_at: Option<crate::Anchor>,
}

impl Recorder {
    /// The five bars' levels, 0.25 (silent) to 1.
    pub fn levels(mut self, l: [f32; 5]) -> Self { self.levels = l; self }
    /// What was heard so far.
    pub fn words(mut self, w: impl Into<SharedString>) -> Self { self.words = w.into(); self }
    /// A time held still (the gallery): ms recorded.
    pub fn still(mut self, ms: i64) -> Self { self.still = Some(ms); self }
    pub fn cancel(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.cancel = Some(act(f)); self }
    pub fn done(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.done = Some(act(f)); self }
    /// In the composer's box: the words follow the bars, the buttons at the right.
    pub fn in_composer(mut self) -> Self { self.composer = true; self }
    /// Nothing heard yet: the words (a status) in `t3`.
    pub fn idle(mut self, on: bool) -> Self { self.idle = on; self }
    /// A hold slid onto Cancel: letting go drops it.
    pub fn cancelling(mut self, on: bool) -> Self { self.cancelling = on; self }
    /// Done off (what was heard is being sent).
    pub fn done_off(mut self, on: bool) -> Self { self.done_off = on; self }
    /// Where Cancel is drawn.
    pub fn cancel_at(mut self, a: &crate::Anchor) -> Self { self.cancel_at = Some(a.clone()); self }
}

impl RenderOnce for Recorder {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let Recorder { id, since, still, levels, words, cancel, done, composer, idle, cancelling, done_off, cancel_at } = self;
        let ink = if cancelling { T::bad() } else { T::t2() };
        let bar = |lv: f32| div().flex_none().w(T::REC_BAR_W).h(T::REC_BAR_H * lv.clamp(0.25, 1.)).rounded(T::REC_BAR_W / 2.).bg(ink);
        let cancel_b = crate::small_button("rec-cancel", "Cancel", None, Kind::Ghost)
            .when(cancelling, |b| b.bg(T::bad_dim()).text_color(T::bad()))
            .when_some(cancel, |b, f| b.on_click(move |_, w, cx| f(w, cx)));
        div().id(id).flex().items_center().gap(T::S_2).min_w_0().h(T::H_FIELD).aria_label("Recording")
            .child(div().flex_none().size(T::REC_DOT).rounded_full().bg(T::bad()))
            .child(div().flex_none().min_w(T::MONO_4CH).font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(1.)).text_color(T::t1())
                .map(|d| match still { Some(ms) => d.child(crate::elapsed::clock(ms)), None => d.child(crate::elapsed("rec-t", since)) }))
            .child(div().flex().flex_none().items_center().gap(T::S_05).h(T::REC_BAR_H).children(levels.into_iter().map(bar)))
            // Its end in view: the line laid from the right, its start cut away.
            .child(div().min_w_0().overflow_hidden().flex().justify_end().whitespace_nowrap().text_size(T::TX).line_height(relative(T::LH))
                .text_color(if idle { T::t3() } else { T::t2() })
                .map(|d| if composer { d.flex_shrink_1() } else { d.flex_1() })
                .child(div().flex_none().child(words)))
            .child(div().relative().flex_none().when(composer, |d| d.ml_auto()).child(cancel_b).when_some(cancel_at, |d, a| d.child(a.measure())))
            .child(gpui_component::Disableable::disabled(crate::small_button("rec-done", "Done", None, Kind::Default), done_off).when_some(done.filter(|_| !done_off), |b, f| b.on_click(move |_, w, cx| f(w, cx))))
    }
}

// ─── Chat icon ───

/// A chat's own icon at 13, 15 (a header; any other size) or 20; `color`
/// one of the six tints by name or value, else the words' own colour.
/// Nothing for no name, or one the set does not draw.
pub fn chat_icon(name: &str, color: &str, size: u8) -> AnyElement {
    let Some(i) = Ico::from_name(name) else { return div().into_any_element() };
    let px = match size { 13 => T::CHIC_13, 20 => T::CHIC_20, _ => T::CHIC_15 };
    div().flex().flex_none().items_center().justify_center().size(px)
        .when_some(T::tint(color), |d, c| d.text_color(c))
        .child(ico(i, px)).into_any_element()
}

#[cfg(test)]
mod tests {
    use crundi_theme::{Ico, T};

    /// The six tints by name or value; anything else is the words' colour.
    #[test]
    fn tints_and_names() {
        assert!(T::tint("indigo").is_some() && T::tint("#38BDF8").is_some() && T::tint("slate").is_some());
        assert!(T::tint("red").is_none() && T::tint("").is_none());
        assert_eq!(Ico::from_name("terminal"), Some(Ico::Terminal));
        assert_eq!(Ico::from_name("no-such-icon"), None);
    }
}
