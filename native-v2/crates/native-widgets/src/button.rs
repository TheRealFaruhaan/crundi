//! The button (docs/design-system.md, "Native widgets: the components"):
//! the design system's own, its words turned to "Saving…" while its
//! actions run.

use crate::eval::{one_of, s, Eval};
use crate::leaf::Hand;
use crate::look;
use crate::model::Env;
use crundi_core::nw_layout;
use crundi_theme::{Ico, T};
use crundi_widgets::{self as w, Ctl, Kind};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::{button::Button, Icon};
use serde_json::Value;

#[derive(Clone, Debug, PartialEq)]
pub struct Btn { pub label: SharedString, icon: Option<Ico>, kind: Kind, small: bool, off: bool, block: Option<Value>, pub align: &'static str }

impl Btn {
    pub fn read(p: &Value, ev: &Eval, env: Env) -> Btn {
        Btn {
            label: ev.text(p.get("label")), icon: s(p, "icon").and_then(Ico::from_name), kind: kind(s(p, "variant"), env.quiet),
            small: s(p, "size") == Some("sm") || (p.get("size").is_none() && env.quiet), off: p.get("disabled").is_some_and(|c| ev.cond(c)),
            block: p.get("block").cloned(), align: one_of(p, "align", &["start", "center", "end"]),
        }
    }
    /// As wide as the box it stands in.
    pub fn wide(&self, room: f32) -> bool { nw_layout::resolve(self.block.as_ref(), nw_layout::width_class(room as f64)) == Some(&Value::Bool(true)) }
    pub fn draw(&self, hand: &Hand) -> AnyElement {
        let b = face("go", &self.label, self.icon, self.kind, if self.small { Ctl::Small } else { Ctl::Normal }, hand.busy(None), self.off).max_w_full().when(self.wide(hand.base), |b| b.w_full());
        // A disabled or a busy button takes no press (the kit's own rule).
        b.on_click(hand.press(None)).into_any_element()
    }
}

fn kind(variant: Option<&str>, quiet: bool) -> Kind {
    match variant { Some("primary") => Kind::Primary, Some("default") => Kind::Default, Some("ghost") => Kind::Ghost, Some("danger") => Kind::Danger, _ if quiet => Kind::Ghost, _ => Kind::Default }
}

/// A button's face: at rest, busy (its -ing word), or off (40%).
pub fn face(id: impl Into<ElementId>, label: &SharedString, icon: Option<Ico>, kind: Kind, ctl: Ctl, busy: bool, off: bool) -> Button {
    if busy { return look::own(w::busy(id, busy_label(label), kind, ctl)); }
    let b = w::look(Button::new(id), kind);
    // The kit's sizing takes the kit's icon names; ours go before the words by hand.
    let b = match (ctl, icon) {
        (Ctl::Small, Some(i)) => b.rounded(T::BTN_RADIUS).flex_none().h(T::BTN_H_SM).px(T::BTN_PAD_X_SM).gap(T::BTN_GAP)
            .child(w::find::mark(label.clone())).child(Icon::new(i).size(T::BTN_ICON))
            .child(div().min_w_0().truncate().text_size(T::BTN_TEXT_SM).font_weight(T::BTN_WEIGHT).child(label.clone())),
        (_, Some(i)) => w::sized(b, Some(label.clone()), None, false, ctl).icon(Icon::new(i)),
        _ => w::sized(b, Some(label.clone()), None, false, ctl),
    };
    look::own(w::disabled(b, off))
}

/// An alert's or an empty state's small button.
pub fn act(label: SharedString, icon: Option<Ico>, hand: &Hand) -> Button {
    face("act", &label, icon, Kind::Default, Ctl::Small, hand.busy(None), false).on_click(hand.press(None))
}

/// The verbs whose last consonant doubles: a list, as the web's and
/// Android's, never a guess.
const DOUBLED: [&str; 18] = ["run", "stop", "get", "set", "put", "plan", "ship", "drop", "chat", "log", "tag", "submit", "commit", "begin", "admit", "permit", "forget", "upset"];

/// A busy button's words: its first word's -ing form ("Send" to "Sending…").
pub fn busy_label(label: &str) -> SharedString {
    let w = label.trim().split(' ').next().unwrap_or_default();
    if w.is_empty() { return "Working…".into(); }
    let low = w.to_lowercase();
    let cut = |n: usize| w.chars().take(w.chars().count() - n).collect::<String>();
    let ing = if DOUBLED.contains(&low.as_str()) { format!("{w}{}ing", w.chars().last().unwrap_or_default()) }
        else if low.ends_with("ie") { format!("{}ying", cut(2)) }
        else if low.ends_with('e') && !low.ends_with("ee") && low.chars().count() > 2 { format!("{}ing", cut(1)) }
        else { format!("{w}ing") };
    format!("{ing}…").into()
}

/// The gap a small button keeps from what is before it.
pub const GAP: Pixels = T::S_1;

#[cfg(test)]
mod tests {
    use super::busy_label;

    #[test]
    fn busy_words() {
        for (a, b) in [("Send", "Sending…"), ("Save report", "Saving…"), ("Run", "Running…"), ("See all", "Seeing…"), ("Tie", "Tying…"), ("", "Working…"), ("Submit", "Submitting…"), ("Be", "Being…")] {
            assert_eq!(busy_label(a).as_ref(), b);
        }
    }
}
