//! The terminal on a PC (`drawTerm`, `openTerm`): one for the tab. The server
//! ends it with the connection, and then it says so; a new one is a press away.

use super::{kit::meta, sizes, store::{self, Store}};
use crate::{services::kit, shell_term::{ShellEnd, ShellMsgs, ShellTerm, ShellViews}};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::Value;

/// The PC it is on (None: none is open), what its bar says, and the shell.
#[derive(Default)]
pub struct Term { pub pc: Option<String>, pub said: SharedString, pub shell: Option<(Entity<ShellTerm>, Subscription)> }

const OPEN: &str = "A shell on the PC";

fn ended(end: &ShellEnd) -> String {
    match end {
        ShellEnd::Exit(_, said) | ShellEnd::Error(said) if !said.is_empty() => said.clone(),
        ShellEnd::Exit(Some(n), _) => format!("The shell ended (exit {n})."),
        ShellEnd::Exit(None, _) | ShellEnd::Dropped => "The shell ended.".into(),
        ShellEnd::Error(_) => "Could not open a terminal.".into(),
    }
}

/// The tab's shell, made on first use.
fn shell(cx: &mut App) -> Entity<ShellTerm> {
    if let Some(t) = store::read(cx, |s| s.term.shell.as_ref().map(|t| t.0.clone())) { return t; }
    let t = cx.new(|cx| ShellTerm::new(ShellMsgs::WORKER, "", cx));
    let sub = cx.subscribe(&t, |_, end, cx| { let words = ended(end); store::upd(cx, |s, _| s.term.said = words.into()); });
    store::quiet(cx, |s| s.term.shell = Some((t.clone(), sub)));
    t
}

/// A new one on this PC; the one that was open is closed.
pub fn open(id: &str, cx: &mut App) {
    let t = shell(cx);
    t.update(cx, |t, cx| t.retarget(id, cx));
    let down = store::read(cx, |s| s.down);
    store::upd(cx, |s, _| {
        (s.term.pc, s.to_term) = (Some(id.into()), true);
        s.term.said = if down { "No connection to the server right now." } else { OPEN }.into();
    });
    if !down { t.update(cx, |t, cx| t.open(cx)); }
}

/// Closed here and on the PC: another PC was chosen, its key is gone, or it was asked to.
pub fn close(cx: &mut App) {
    if store::read(cx, |s| s.term.pc.is_none()) { return; }
    if let Some(t) = store::read(cx, |s| s.term.shell.as_ref().map(|t| t.0.clone())) { t.update(cx, |t, cx| { t.close(cx); t.empty(cx); }); }
    store::upd(cx, |s, _| (s.term.pc, s.term.said) = (None, "".into()));
}

/// The link came back: the server ended its shells with the old one.
pub fn dropped(cx: &mut App) { if let Some(t) = store::read(cx, |s| s.term.shell.as_ref().map(|t| t.0.clone())) { t.update(cx, |t, cx| t.dropped(cx)); } }

/// Keys for the shell (the driver's).
pub fn type_in(data: &str, cx: &mut App) { if let Some(t) = store::read(cx, |s| s.term.shell.as_ref().map(|t| t.0.clone())) { t.read(cx).input(data, cx); } }

/// A message on /ws. True when it was the terminal's.
pub fn take(ty: &str, m: &Value, cx: &mut App) -> bool {
    store::read(cx, |s| s.term.shell.as_ref().map(|t| t.0.clone())).is_some_and(|t| t.update(cx, |t, cx| t.take(ty, m, cx)))
}

/// The section: its buttons, then the shell under its bar.
pub fn section(s: &Store, pc: &Value, views: Option<&ShellViews>) -> Div {
    let id = kit::s(pc, "id");
    let on = s.term.pc.as_ref() == Some(&id);
    let right = if kit::t(pc, "online") {
        div().flex().items_center().gap(T::S_05)
            .child(w::small_button("workers-term", if on { "New terminal" } else { "Open a terminal" }, Some(IconName::Terminal), w::Kind::Ghost).on_click(move |_, _, cx| open(&id, cx)))
            .children(on.then(|| w::small_button("workers-term-close", "Close", Some(IconName::X), w::Kind::Ghost).on_click(|_, _, cx| close(cx))))
    } else { div().text_size(T::TX_META).text_color(T::t3()).child("When the PC is online") };
    let d = super::kit::section(w::sect("workers-term-head", "Terminal").right(right));
    if !on { return d.child(meta("A shell on the PC, in its work folder: sign in to GitHub there (gh auth login), install a tool, look around.")); }
    d.child(div().mt(T::S_2).flex().flex_col().rounded(T::R_CTL).border_1().border_color(T::line_2()).bg(T::bg0()).overflow_hidden()
        .child(div().flex_none().py(sizes::PAD_6).px(T::S_3).border_b_1().border_color(T::line()).bg(T::bg1()).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(w::find::mark(s.term.said.clone())).child(s.term.said.clone()))
        .child(div().flex().h(sizes::TERM_H).p(T::S_1).children(views.map(|v| v.element()))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn how_it_ended_in_words() {
        assert_eq!(ended(&ShellEnd::Dropped), "The shell ended.");
        assert_eq!(ended(&ShellEnd::Exit(Some(3), "".into())), "The shell ended (exit 3).");
        assert_eq!(ended(&ShellEnd::Exit(None, "The PC disconnected.".into())), "The PC disconnected.");
        assert_eq!((ended(&ShellEnd::Error("At most 8 terminals on one PC.".into())), ended(&ShellEnd::Error("".into()))), ("At most 8 terminals on one PC.".into(), "Could not open a terminal.".into()));
    }
}
