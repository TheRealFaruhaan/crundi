//! DS › A notice that stays (`.ds-alert--bad`, `--warn`, `--info`, `--done`;
//! `CrundiDS.notice`, `failed`, `notLoaded`): the tone's icon 14, all of its
//! words 12.5, one small button, and × when it can be sent away; 6 by 8,
//! radius 8, on the tone's dim fill. `brief`: the line over a field
//! (`.ds-alert`), its words two lines at most.
//!
//! `not_loaded` says why a list or a page is not there, or could not be read
//! again, with Retry; a server too old to have it is an empty state, not a
//! failure.

use crate::part::{ico, tone, Act};
use crate::sizes::*;
use crate::{small_button, Kind};
use crundi_theme::{Ico, IconName, T};
use gpui::{prelude::FluentBuilder as _, *};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Tone { Bad, Warn, Info, Done }

impl Tone {
    /// Its fill, its icon's colour, its words' colour and its icon.
    pub(crate) fn look(self) -> (Hsla, Hsla, Hsla, Ico) {
        match self {
            Tone::Bad => (T::bad_dim(), tone("bad", T::t2()), T::t1(), Ico::AlertTriangle),
            Tone::Warn => (T::warn_dim(), tone("warn", T::t2()), T::t1(), Ico::AlertTriangle),
            Tone::Info => (T::bg3(), T::t2(), T::t2(), Ico::Info),
            Tone::Done => (T::bg2(), tone("ok", T::t2()), T::t1(), Ico::Check),
        }
    }
}

pub fn notice(key: impl Into<ElementId>, tone: Tone, text: impl Into<SharedString>) -> Notice {
    Notice { key: key.into(), tone, text: text.into(), icon: None, act: None, busy: false, close: None, brief: false, fit: false }
}

#[derive(IntoElement)]
pub struct Notice { key: ElementId, tone: Tone, text: SharedString, icon: Option<Ico>, act: Option<(SharedString, Option<IconName>, Act)>, busy: bool, close: Option<Act>, brief: bool, fit: bool }

impl Notice {
    /// Another icon than the tone's.
    pub fn icon(mut self, i: Ico) -> Self { self.icon = Some(i); self }
    /// Its one small button.
    pub fn action(mut self, label: impl Into<SharedString>, icon: Option<IconName>, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.act = Some((label.into(), icon, crate::part::act(f))); self }
    /// The button's work is running: it spins and takes no press.
    pub fn busy(mut self, on: bool) -> Self { self.busy = on; self }
    /// × at the end, "Dismiss".
    pub fn close(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.close = Some(crate::part::act(f)); self }
    /// Two lines at most, the rest cut (a line over a field).
    pub fn brief(mut self) -> Self { self.brief = true; self }
    /// As wide as its words (and its button), up to the room it has: the web's
    /// alert in a centred place (`.wf-empty`, an empty state), not the whole width.
    pub fn fit(mut self) -> Self { self.fit = true; self }
}

impl RenderOnce for Notice {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let Notice { key, tone, text, icon, act, busy, close, brief, fit } = self;
        let (fill, ic_fg, fg, ic) = tone.look();
        div().id(key).role(if tone == Tone::Bad { Role::Alert } else { Role::Status }).aria_label(text.clone())
            .map(|d| if fit { d.max_w_full() } else { d.w_full() }).min_w_0().flex().items_center().gap(T::S_2).py(ROW_PY).px(T::S_2).rounded(T::R_CTL).bg(fill)
            .child(div().flex_none().flex().text_color(ic_fg).child(ico(icon.unwrap_or(ic), T::IC)))
            .child(div().map(|d| if fit { d.flex_initial() } else { d.flex_1() }).min_w_0().text_size(T::TX_DESC).line_height(relative(1.45)).text_color(fg).when(brief, |d| d.line_clamp(2).text_ellipsis()).child(text))
            .when_some(act, |d, (label, icon, f)| d.child(if busy { crate::busy("act", label, Kind::Default, crate::Ctl::Small) } else { small_button("act", label, icon, Kind::Default).on_click(move |_, w, cx| f(w, cx)) }))
            .when_some(close, |d, f| d.child(crate::part::row_ib("close", IconName::X, "Dismiss").text_color(T::t2()).on_click(move |_, w, cx| f(w, cx))))
    }
}

/// That did not work, and Retry when it can be tried again (`CrundiDS.failed`).
pub fn failed(key: impl Into<ElementId>, text: impl Into<SharedString>, retry: Option<Act>) -> Notice {
    let text: SharedString = text.into();
    let n = notice(key, Tone::Bad, if text.is_empty() { "That did not work".into() } else { text });
    match retry { Some(f) => n.action("Retry", Some(IconName::RefreshCw), move |w, cx| f(w, cx)), None => n }
}

/// Why a read did not bring anything.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum LoadError {
    /// The server has no such route: it is older than this client.
    Missing,
    /// It refused, or was not reached: its words.
    Said(SharedString),
}

impl LoadError {
    /// From an answer (`CrundiDS.answer`): its status, and the `error` it
    /// gave ("" for none). 405, or 404 with nothing said or the words every
    /// unknown address gets, is a route the server does not have.
    pub fn of(status: u16, error: &str) -> LoadError {
        if status == 405 || (status == 404 && (error.is_empty() || error == "Not found")) { return LoadError::Missing; }
        LoadError::Said(if error.is_empty() { format!("The server gave no proper answer ({status})").into() } else { error.to_string().into() })
    }
}

/// The words of `not_loaded` for a failure: "Could not load the notes: …".
pub fn not_loaded_words(what: &str, why: &str, again: bool) -> String {
    let why = why.trim();
    format!("Could not {} {what}{}{why}", if again { "refresh" } else { "load" }, if why.is_empty() { "" } else { ": " })
}

/// A list or a page that did not load (`CrundiDS.notLoaded`): `what` as in
/// "the notes", why, and Retry.
pub fn not_loaded(key: impl Into<ElementId>, what: impl Into<SharedString>, err: &LoadError, retry: Option<Act>) -> NotLoaded {
    NotLoaded { key: key.into(), what: what.into(), name: "".into(), icon: None, err: err.clone(), retry, again: false, fit: false }
}

#[derive(IntoElement)]
pub struct NotLoaded { key: ElementId, what: SharedString, name: SharedString, icon: Option<Ico>, err: LoadError, retry: Option<Act>, again: bool, fit: bool }

impl NotLoaded {
    /// What a server too old for it does not support, where that is other
    /// words than `what`: "notes", "this chat's plan".
    pub fn name(mut self, n: impl Into<SharedString>) -> Self { self.name = n.into(); self }
    /// The screen's own icon, over those words.
    pub fn icon(mut self, i: Ico) -> Self { self.icon = Some(i); self }
    /// Something of it is on screen already: the words are "Could not refresh
    /// …" and the line goes over it.
    pub fn again(mut self, on: bool) -> Self { self.again = on; self }
    /// Its line as wide as its words (`Notice::fit`), where it stands alone in the middle of its place.
    pub fn fit(mut self) -> Self { self.fit = true; self }
    /// The words of a server that does not have it.
    fn missing(&self) -> String { format!("This server does not support {}", if self.name.is_empty() { &self.what } else { &self.name }) }
}

impl RenderOnce for NotLoaded {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        match &self.err {
            LoadError::Missing => { let e = crate::empty_state(self.missing()).body("Update the server to use it."); match self.icon { Some(i) => e.icon(i), None => e }.into_any_element() }
            LoadError::Said(why) => { let n = failed(self.key, not_loaded_words(&self.what, why, self.again), self.retry); if self.fit { n.fit() } else { n }.into_any_element() }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[core::prelude::v1::test]
    fn the_tones_are_the_fixtures() {
        let f = crate::sizes::tests::fixture("page-components");
        let a = &f["alert"];
        let colour = |n: &str| match n { "badDim" => T::bad_dim(), "warnDim" => T::warn_dim(), "bg3" => T::bg3(), "bg2" => T::bg2(), "bad" => T::bad(), "warn" => T::warn(), "ok" => T::ok(), "t1" => T::t1(), "t2" => T::t2(), x => panic!("{x}") };
        for (k, t) in [("bad", Tone::Bad), ("warn", Tone::Warn), ("info", Tone::Info), ("done", Tone::Done)] {
            let (fill, ic, words, icon) = t.look();
            assert_eq!(fill, colour(a["fill"][k].as_str().unwrap()), "{k} fill");
            assert_eq!(ic, colour(a["iconColor"][k].as_str().unwrap()), "{k} icon");
            assert_eq!(words, colour(a["textColor"][k].as_str().unwrap()), "{k} words");
            assert_eq!(icon.name(), a["iconName"][k].as_str().unwrap());
        }
    }

    #[core::prelude::v1::test]
    fn why_it_did_not_load() {
        assert_eq!(LoadError::of(404, ""), LoadError::Missing);
        assert_eq!(LoadError::of(404, "Not found"), LoadError::Missing);
        assert_eq!(LoadError::of(405, "x"), LoadError::Missing);
        assert_eq!(LoadError::of(404, "No such note"), LoadError::Said("No such note".into()));
        assert_eq!(LoadError::of(502, ""), LoadError::Said("The server gave no proper answer (502)".into()));
        assert_eq!(not_loaded_words("the notes", " It is asleep ", false), "Could not load the notes: It is asleep");
        assert_eq!(not_loaded_words("the notes", "", true), "Could not refresh the notes");
        let n = |name: &'static str| not_loaded("k", "the notes", &LoadError::Missing, None).name(name).missing();
        assert_eq!((n("notes"), n("")), ("This server does not support notes".into(), "This server does not support the notes".into()));
    }
}
