//! A container's shell: the tab's one `ShellTerm` (shell_term.rs) and its bar.

use super::*;
use crate::shell_term::{ShellEnd, ShellMsgs, ShellTerm};

impl Docker {
    /// The shell's emulator (one for the tab, made on first use).
    pub(super) fn shell_made(&mut self, cx: &mut Context<Self>) -> Entity<ShellTerm> {
        if let Some(t) = &self.shell { return t.clone(); }
        let t = cx.new(|cx| ShellTerm::new(ShellMsgs::DOCKER, "", cx));
        self.subs.push(cx.subscribe(&t, |s, _, end, cx| {
            if let Some(d) = s.detail.as_mut() { d.shell_msg = Some(end_words(end)); cx.notify(); }
        }));
        self.shell = Some(t.clone());
        t
    }
}

fn end_words(end: &ShellEnd) -> String {
    match end {
        ShellEnd::Exit(Some(n @ (126 | 127)), _) => format!("This image may not include a shell (exit {n})."),
        ShellEnd::Exit(n, _) => format!("The shell ended (exit {}).", n.unwrap_or(0)),
        ShellEnd::Error(e) => eo(e, "Could not open a shell"),
        ShellEnd::Dropped => "The connection dropped, which ended the shell.".into(),
    }
}

/// It, told of its container.
fn shell_term(id: &str, cx: &mut App) -> Entity<ShellTerm> {
    let t = ent(cx).update(cx, |s, cx| s.shell_made(cx));
    if t.read(cx).target() != id { t.update(cx, |t, cx| t.retarget(id, cx)); }
    t
}

pub(super) fn open_shell(cx: &mut App) {
    let Some((id, live)) = rd(cx, |s| s.detail.as_ref().map(|d| (d.id.clone(), running(&d.data["container"])))) else { return };
    upd(cx, |s| s.detail.as_mut().unwrap().shell_msg = None);
    let t = shell_term(&id, cx);
    t.update(cx, |t, cx| { t.close(cx); t.empty(cx); });
    if !live { return; }
    if !rd(cx, |s| s.connected) {
        upd(cx, |s| s.detail.as_mut().unwrap().shell_msg = Some("No connection to the server right now.".into()));
        return;
    }
    t.update(cx, |t, cx| t.open(cx));
}

pub(super) fn close_shell(cx: &mut App) { if let Some(t) = rd(cx, |s| s.shell.clone()) { t.update(cx, |t, cx| t.close(cx)); } }

pub(super) fn shell_open(cx: &mut App) -> bool { rd(cx, |s| s.shell.clone()).is_some_and(|t| t.read(cx).is_open()) }

pub(super) fn shell_input(data: &str, cx: &mut App) {
    if let Some(t) = rd(cx, |s| s.shell.clone()) { t.read(cx).input(data, cx); }
}

pub(super) fn shell_key(k: &str, cx: &mut App) {
    let data = match k {
        "ctrl-c" => "\u{3}".to_string(),
        "ctrl-d" => "\u{4}".to_string(),
        "ctrl-l" => "\u{c}".to_string(),
        "ctrl-z" => "\u{1a}".to_string(),
        "up" => "\u{1b}[A".to_string(),
        "down" => "\u{1b}[B".to_string(),
        _ => match k.strip_prefix("tab:") { Some(t) => format!("{t}\t"), None => return },
    };
    shell_input(&data, cx);
}

/// The shell's bar and button: (words, "New shell" / "Open again" / "").
pub(super) fn shell_bar(d: &Detail) -> (String, &'static str) {
    let live = running(&d.data["container"]);
    match (&d.shell_msg, live) {
        (Some(m), r) => (m.clone(), if r { "Open again" } else { "" }),
        (None, false) => ("Start the container to open a shell in it.".to_string(), ""),
        (None, true) => (format!("A shell inside {} (bash when the image has it, else sh)", ss(&d.data["container"], "name")), "New shell"),
    }
}

/// The bar's words, with the container's name in bold (the web's `<b>`).
pub(super) fn bar_text(bar: String, name: String) -> StyledText {
    const LEAD: &str = "A shell inside ";
    let hl = (!name.is_empty() && bar.starts_with(LEAD) && bar[LEAD.len()..].starts_with(&name))
        .then(|| (LEAD.len()..LEAD.len() + name.len(), HighlightStyle { font_weight: Some(T::W_BOLD), ..Default::default() }));
    StyledText::new(bar).with_highlights(hl)
}

impl Docker {
    pub(super) fn render_shell(&self, d: &Detail) -> Div {
        let (bar, btn) = shell_bar(d);
        div().flex().flex_col().flex_1().min_w_0().min_h_0()
            .child(div().flex().flex_none().items_center().gap(T::SP_8).px(T::SP_12).h(T::CONTROL + T::SP_8).border_b_1().border_color(T::border_subtle())
                .child(div().flex_1().min_w_0().truncate().text_size(T::TEXT_12).text_color(T::text_secondary()).child(bar_text(bar, ss(&d.data["container"], "name"))))
                .when(!btn.is_empty(), |x| x.child(w::button("dk-shell-again", btn).icon(if btn == "New shell" { IconName::RotateCcw } else { IconName::Terminal }).on_click(|_, _, cx| open_shell(cx)))))
            // The terminal (xterm.js in the web): the screen and its cursor,
            // cached leaves: output redraws them, never this tab.
            .children(self.shell_views.as_ref().map(|v| v.element()))
    }
}
