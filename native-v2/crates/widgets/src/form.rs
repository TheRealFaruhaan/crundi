//! DS › Question and form (`CrundiDS.ask`, `form`, `leave`; DSJ 2940, 3025,
//! 2990), drawn by the ask layer (ask.rs) with its confirm and prompt, so a
//! window has one dialog at a time:
//!
//! - a question 440 wide, a form 560, a wide one 680: `bg2`, a `line_2`
//!   edge, radius 12, the float shadow; the title 14/500, the words 12.5
//!   `t2`, 12 apart; the answers at the foot, right-aligned, 8 apart;
//! - what it is about, listed (`Lose`): files with their letter, the path in
//!   mono and their + and −, or commits with their hash and subject, on
//!   `bg0` in rows of 28; eight, then "and 12 more";
//! - busy: the pressed button spins and nothing closes the dialog;
//! - refused: the reason in an alert line over the body (or under its
//!   field), and it stays open;
//! - stale: "This changed since you were asked. Check it again", and the
//!   question drawn again in place.
//!
//! A field is words (`FormField::new`), hidden words with the eye
//! (`secret`), a PIN (`pin`: digits only, hidden), a check (`check`: the
//! 16 box and its words, a line under them), a radio group (`radio`:
//! option tiles in a column, each with a second line; Tab reaches the
//! chosen one and the arrows choose), a select (`select`: DS › Select the
//! whole width, its menu under it; Tab reaches it, Space, Enter or ↓ opens
//! it) or a text area (`area`: DS › Text area, its rows high, Enter a new
//! line). A check gives "true" or "false", a radio group and a select the
//! chosen value.
//!
//! A question starts on Cancel, so Enter never destroys anything; a form
//! starts in its first field. Every answer runs in `defer`, once the layer
//! is let go. With much typed in it (`Dirty::asks`: three changed fields, or
//! any of five or more), Esc, the scrim and Cancel ask "Leave this page?"
//! first; Stay brings it back as it was.

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

/// One field of a form.
#[derive(Clone, Default, Debug)]
pub struct FormField {
    pub name: String,
    pub label: SharedString,
    pub value: String,
    pub placeholder: SharedString,
    /// A line under it (12 `t3`).
    pub desc: SharedString,
    /// The action waits until it has words.
    pub required: bool,
    /// Its words in mono (a path, an alias: the web's `mono`).
    pub mono: bool,
    pub kind: FieldKind,
}

/// What a field is (the web's form `kind`).
#[derive(Clone, Default, Debug, PartialEq)]
pub enum FieldKind {
    #[default]
    Text,
    /// Hidden words, the eye at the end (a token, a password).
    Secret,
    /// A PIN: digits only, hidden, the eye at the end.
    Pin,
    /// The 16 box and its label; its value "true" or "false".
    Check,
    /// Option tiles, one chosen: (value, words, second line).
    Radio(Vec<(String, SharedString, SharedString)>),
    /// A select (the web's form `select`), one chosen: (value, words).
    Select(Vec<(String, SharedString)>),
    /// A text area this many rows high (the web's form `area`, `lines`).
    Area(usize),
}

impl FormField {
    pub fn new(name: &str, label: impl Into<SharedString>, value: impl Into<String>) -> Self {
        FormField { name: name.into(), label: label.into(), value: value.into(), ..Default::default() }
    }
    pub fn placeholder(mut self, p: impl Into<SharedString>) -> Self { self.placeholder = p.into(); self }
    pub fn desc(mut self, d: impl Into<SharedString>) -> Self { self.desc = d.into(); self }
    pub fn required(mut self) -> Self { self.required = true; self }
    pub fn mono(mut self) -> Self { self.mono = true; self }
    /// Hidden words with the eye.
    pub fn secret(mut self) -> Self { self.kind = FieldKind::Secret; self }
    /// A PIN field (digits only, hidden).
    pub fn pin(name: &str, label: impl Into<SharedString>) -> Self { FormField { kind: FieldKind::Pin, ..FormField::new(name, label, "") } }
    /// A check, on or off.
    pub fn check(name: &str, label: impl Into<SharedString>, on: bool) -> Self { FormField { kind: FieldKind::Check, ..FormField::new(name, label, if on { "true" } else { "false" }) } }
    /// A radio group: `options` (value, words, second line), `value` the chosen
    /// one (none of them: the first).
    pub fn radio(name: &str, label: impl Into<SharedString>, value: &str, options: &[(&str, &str, &str)]) -> Self {
        let opts: Vec<(String, SharedString, SharedString)> = options.iter().map(|(v, t, d)| (v.to_string(), SharedString::from(t.to_string()), SharedString::from(d.to_string()))).collect();
        let v = if opts.iter().any(|o| o.0 == value) { value.to_string() } else { opts.first().map(|o| o.0.clone()).unwrap_or_default() };
        FormField { kind: FieldKind::Radio(opts), ..FormField::new(name, label, v) }
    }
    /// A select: `options` (value, words), `value` the chosen one (none of
    /// them: the first).
    pub fn select(name: &str, label: impl Into<SharedString>, value: &str, options: &[(&str, &str)]) -> Self {
        let opts: Vec<(String, SharedString)> = options.iter().map(|(v, t)| (v.to_string(), SharedString::from(t.to_string()))).collect();
        let v = if opts.iter().any(|o| o.0 == value) { value.to_string() } else { opts.first().map(|o| o.0.clone()).unwrap_or_default() };
        FormField { kind: FieldKind::Select(opts), ..FormField::new(name, label, v) }
    }
    /// A text area `rows` high (at least 2).
    pub fn area(name: &str, label: impl Into<SharedString>, value: impl Into<String>, rows: usize) -> Self {
        FormField { kind: FieldKind::Area(rows.max(2)), ..FormField::new(name, label, value) }
    }
    /// Its value is words in a box (text, hidden, a PIN), not a press.
    pub fn typed(&self) -> bool { matches!(self.kind, FieldKind::Text | FieldKind::Secret | FieldKind::Pin) }
}

/// A PIN takes digits only.
pub fn pin_ok(s: &str) -> bool { s.chars().all(|c| c.is_ascii_digit()) }

/// A row of what a question is about: a file or a commit.
#[derive(Clone, Default, Debug)]
pub struct Lose {
    /// A file's letter ("M", "A", "D", "U", "R", "!"), or a commit's short hash.
    pub mark: SharedString,
    /// The path, or the commit's subject.
    pub name: SharedString,
    pub add: u32,
    pub del: u32,
    pub commit: bool,
}

impl Lose {
    pub fn file(mark: &str, path: impl Into<SharedString>, add: u32, del: u32) -> Self { Lose { mark: mark.to_string().into(), name: path.into(), add, del, commit: false } }
    pub fn commit(hash: &str, subject: impl Into<SharedString>) -> Self { Lose { mark: hash.chars().take(7).collect::<String>().into(), name: subject.into(), commit: true, ..Default::default() } }
}

/// A question or a form.
#[derive(Clone, Default)]
pub struct Form {
    pub title: SharedString,
    /// Words above the fields.
    pub intro: SharedString,
    pub fields: Vec<FormField>,
    pub lose: Vec<Lose>,
    /// More rows than listed, counted in "and N more".
    pub more: usize,
    /// The action's label ("" reads "Save" for a form, "OK" for a question).
    pub ok: SharedString,
    /// An icon before the action's label (the web's DS.form `icon`).
    pub ok_icon: Option<crundi_theme::IconName>,
    /// The same with one of Crundi's own icons (log-out, undo: the kit's set lacks them).
    pub ok_ico: Option<crundi_theme::Ico>,
    pub danger: bool,
    /// Cancel's label ("" reads "Cancel"; `leave` says "Stay").
    pub cancel: SharedString,
    /// 680 wide.
    pub wide: bool,
}

/// What the form's answer gives back, now or when its work is done.
#[derive(Clone, Copy, Debug)]
pub struct FormReply { pub(crate) n: u64 }

impl FormReply {
    /// It worked: the form closes.
    pub fn done(self, window: &mut Window, cx: &mut App) { crate::ask::form_done(self.n, window, cx); }
    /// Refused: the reason over the body (or under `field`), and it stays open.
    pub fn refused(self, reason: impl Into<SharedString>, field: Option<&str>, cx: &mut App) { crate::ask::form_refused(self.n, reason.into(), field.map(str::to_string), cx); }
    /// It changed since the person was asked: the question again, its new words.
    pub fn stale(self, title: impl Into<SharedString>, intro: impl Into<SharedString>, cx: &mut App) { crate::ask::form_stale(self.n, title.into(), intro.into(), cx); }
}

pub(crate) type Submit = Rc<dyn Fn(Vec<(String, String)>, FormReply, &mut Window, &mut App)>;

/// How much of a form's fields is changed since it opened.
pub(crate) fn dirty<'a>(fields: impl IntoIterator<Item = (&'a FormField, SharedString)>) -> crate::Dirty {
    fields.into_iter().fold(crate::Dirty::default(), |d, (f, now)| crate::Dirty { changed: d.changed + (now.as_ref() != f.value) as usize, of: d.of + 1 })
}

/// The words a stale question shows.
pub const STALE: &str = "This changed since you were asked. Check it again";

/// The alert line (`ds-alert`): an alert-circle 14 `bad`, the words 12.5
/// `t1`, on `bad_dim`, radius 8.
pub fn alert_line(text: impl Into<SharedString>) -> Div {
    div().flex().items_center().gap(T::S_2).py(px(6.)).px(T::S_2).rounded(T::R_CTL).bg(T::bad_dim())
        .child(div().flex().flex_none().text_color(T::bad()).child(crate::icon(IconName::CircleAlert, T::IC)))
        .child(div().flex_1().min_w_0().text_size(T::TX_DESC).line_height(relative(1.45)).text_color(T::t1()).line_clamp(2).child(text.into()))
}

/// The list of files or commits (`ds-lose`): eight rows, then "and N more".
pub fn lose_list(rows: &[Lose], more: usize) -> Div {
    let shown = rows.iter().take(8);
    let left = rows.len().saturating_sub(8) + more;
    div().flex().flex_col().py(T::S_1).rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg0())
        .children(shown.map(|r| {
            let mark = r.mark.clone();
            let tone = match mark.as_ref() { "A" | "U" => T::ok(), "D" => T::bad(), "!" => T::warn(), _ => T::t2() };
            div().flex().items_center().gap(T::S_2).min_h(T::H_SM).px(T::S_3).text_size(T::TX).line_height(relative(1.5)).text_color(T::t1())
                .map(|d| if r.commit {
                    d.child(div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t2()).child(mark))
                        .child(div().flex_1().min_w_0().truncate().child(r.name.clone()))
                } else {
                    d.when(!mark.is_empty(), |d| d.child(div().flex_none().w(T::S_3).font_family(T::MONO_DS).text_size(T::TX_META).text_color(tone).child(mark)))
                        .child(div().flex_1().min_w_0().truncate().font_family(T::MONO_DS).text_size(T::TX_META).child(r.name.clone()))
                        .when(r.add > 0, |d| d.child(div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::ok()).child(format!("+{}", r.add))))
                        .when(r.del > 0, |d| d.child(div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::bad()).child(format!("\u{2212}{}", r.del))))
                })
        }))
        .when(left > 0, |d| d.child(div().py(T::S_1).px(T::S_3).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).child(format!("and {left} more"))))
}

/// A paragraph of a dialog (12.5 `t2`).
pub(crate) fn para(text: SharedString) -> Div {
    div().text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t2()).child(text)
}

#[cfg(test)]
mod tests {
    use super::{dirty, FieldKind, FormField};

    #[test]
    fn a_select_keeps_a_known_value_and_an_area_two_rows() {
        let opts = [("todo", "To do"), ("doing", "Doing")];
        let s = FormField::select("col", "Column", "doing", &opts);
        assert_eq!(s.value, "doing");
        assert!(matches!(&s.kind, FieldKind::Select(o) if o.len() == 2 && o[1].1.as_ref() == "Doing"));
        assert_eq!(FormField::select("col", "Column", "gone", &opts).value, "todo", "an unknown value: the first choice");
        let a = FormField::area("notes", "Notes", "x", 1);
        assert!(matches!(a.kind, FieldKind::Area(2)));
        assert!(!a.typed() && !s.typed());
        let d = dirty([(&s, "doing".into()), (&a, "y".into())]);
        assert_eq!((d.changed, d.of), (1, 2));
    }
}
