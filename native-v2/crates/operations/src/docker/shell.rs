//! A container's shell: the tab's one `ShellTerm` (shell_term.rs) and its bar.
//! It lives while the tab is hidden, since what runs in it would die with it.

use super::{detail::{self, Open}, kit::s as ss, store::{self, Docker}};
use crate::shell_term::{self, ShellEnd, ShellMsgs, ShellTerm};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

/// The emulator and its cached leaves, made with the tab.
pub fn make(hub: &Entity<Docker>, window: &mut Window, cx: &mut App) {
    if hub.read(cx).shell.is_some() { return; }
    let term = cx.new(|cx| ShellTerm::new(ShellMsgs::DOCKER, "", cx));
    let views = shell_term::views(&term, window, cx);
    let sub = cx.subscribe(&term, |_, end, cx| { let said = end_words(end); if let Some(o) = detail::current(cx) { detail::upd(&o, cx, |o| o.shell_said = Some(said)); } });
    hub.update(cx, |s, _| { s.shell = Some(term); s.shell_views = Some(views); s.subs.push(sub); });
}

pub fn end_words(end: &ShellEnd) -> String {
    match end {
        ShellEnd::Exit(Some(n @ (126 | 127)), _) => format!("This image may not include a shell (exit {n})."),
        ShellEnd::Exit(n, _) => format!("The shell ended (exit {}).", n.unwrap_or(0)),
        ShellEnd::Error(e) if e.is_empty() => "Could not open a shell".into(),
        ShellEnd::Error(e) => e.clone(),
        ShellEnd::Dropped => "The connection dropped, which ended the shell.".into(),
    }
}

fn term(cx: &mut App) -> Option<Entity<ShellTerm>> { store::read(cx, |s| s.shell.clone()) }
pub fn is_open(cx: &mut App) -> bool { term(cx).is_some_and(|t| t.read(cx).is_open()) }
pub fn close(cx: &mut App) { if let Some(t) = term(cx) { t.update(cx, |t, cx| t.close(cx)); } }

/// A new one, in the open container.
pub fn open(cx: &mut App) {
    let (Some(o), Some(t)) = (detail::current(cx), term(cx)) else { return };
    let (id, live) = { let o = o.read(cx); (o.id.clone(), o.c.as_ref().is_some_and(detail::running)) };
    let on = store::read(cx, |s| s.connected);
    detail::upd(&o, cx, |o| o.shell_said = (live && !on).then(|| "No connection to the server right now.".into()));
    t.update(cx, |t, cx| {
        if t.target() != id { t.retarget(id, cx); }
        t.close(cx);
        if live && on { t.open(cx) } else { t.empty(cx) }
    });
}

pub fn input(data: &str, cx: &mut App) { if let Some(t) = term(cx) { t.read(cx).input(data, cx); } }
pub fn key(k: &str, cx: &mut App) {
    let data = match k {
        "ctrl-c" => "\u{3}".to_string(),
        "ctrl-d" => "\u{4}".to_string(),
        "ctrl-l" => "\u{c}".to_string(),
        "ctrl-z" => "\u{1a}".to_string(),
        "up" => "\u{1b}[A".to_string(),
        "down" => "\u{1b}[B".to_string(),
        _ => match k.strip_prefix("tab:") { Some(t) => format!("{t}\t"), None => return },
    };
    input(&data, cx);
}

/// The bar over it: its words, and its button ("" for none).
pub fn bar(said: Option<&str>, live: bool, name: &str) -> (String, &'static str) {
    match (said, live) {
        (Some(m), _) => (m.into(), if live { "Open again" } else { "" }),
        (None, false) => ("Start the container to open a shell in it.".into(), ""),
        (None, true) => (format!("A shell inside {name} (bash when the image has it, else sh)"), "New shell"),
    }
}

pub fn pane(o: &Open, _: &mut Window, cx: &mut App) -> AnyElement {
    let c = o.c.clone().unwrap_or_default();
    let (words, btn) = bar(o.shell_said.as_deref(), detail::running(&c), &ss(&c, "name"));
    let icon = if btn == "New shell" { IconName::RotateCcw } else { IconName::Terminal };
    let views = store::read(cx, |s| s.shell_views.as_ref().map(|v| v.element()));
    div().flex().flex_col().flex_1().min_w_0().min_h_0()
        .child(div().flex().flex_none().items_center().gap(T::S_2).min_h(T::H_ROW).pt(T::S_1).pb(T::S_1).pl(T::S_4).pr(T::S_3).border_b_1().border_color(T::line()).text_size(T::TX_DESC).line_height(relative(1.5)).text_color(T::t2())
            .child(div().flex_1().min_w_0().child(w::find::mark(words.clone())).child(words))
            .when(!btn.is_empty(), |d| d.child(w::small_button("docker-shell-again", btn, Some(icon), w::Kind::Default).flex_none().on_click(|_, _, cx| open(cx)))))
        .child(div().flex().flex_1().min_w_0().min_h_0().pt(T::S_1).pl(T::S_2).bg(T::bg0()).children(views))
        .into_any_element()
}
