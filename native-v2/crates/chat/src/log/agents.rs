//! 2.18: agent rows and the agent panel (the web's toolNode agent row,
//! syncBadge, openAgentList, toggleAgentPanel).
//!
//! The chat's records are `conv.agents` (with `conv.agent_msgs`, each
//! agent's own transcript); their wording is crundi_core::agents'. Their
//! counts are in the chat's header (8.1: head.rs, Agents and Background
//! commands, each opening its list as a popover); a list row or the log's
//! agent row opens one record's panel (its prompt, summary and transcript;
//! a command: its own tool row, open), a sheet over the log. Dismissing is
//! at once here, then POST …/dismiss-agents.

use super::LogView;
use crundi_core::{agents, chat::Shown};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

#[derive(Default)]
pub struct View {
    /// The open panel: (toolUseId, opened from the header's list: the back link).
    pub panel: Option<(String, bool)>,
    pub panel_scroll: ScrollHandle,
    panel_n: usize,
}

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }

/// A record's state: running | failed | done.
pub fn state_of(a: &Value) -> &'static str { if agents::running(a) { "running" } else if s(a, "status") == "failed" { "failed" } else { "done" } }

/// The badges: (count, any running, tooltip) for the commands and the agents.
pub fn badges(list: &[Value]) -> ((usize, bool, String), (usize, bool, String)) {
    let shown: Vec<&Value> = list.iter().filter(|a| agents::shown(a)).collect();
    let one = |task: bool| {
        let l: Vec<&&Value> = shown.iter().filter(|a| agents::is_task(a) == task).collect();
        let run = l.iter().filter(|a| agents::running(a)).count();
        (l.len(), run > 0, agents::tooltip(task, l.len(), run))
    };
    (one(true), one(false))
}

pub(crate) fn list_of(list: &[Value], task: bool) -> Vec<Value> {
    let l: Vec<Value> = list.iter().filter(|a| agents::shown(a) && agents::is_task(a) == task).cloned().collect();
    agents::sorted(&l)
}

/// The driver's "agent-badge": the header's list (again: closed).
pub fn badge_click(v: &mut LogView, task: bool, cx: &mut Context<LogView>) {
    v.ui.agents.panel = None;
    cx.notify();
    let chat = v.chat(cx);
    crate::head::open_agents(&chat, task, None, None, cx);
}

/// A list row: its panel with the back link; the log's agent row: its panel
/// without one (again: closed).
pub fn open(v: &mut LogView, tid: &str, from_list: bool, cx: &mut Context<LogView>) {
    let same = v.ui.agents.panel.as_ref().is_some_and(|(t, _)| t == tid);
    crate::head::pops(cx).update(cx, |p, cx| p.close(cx));
    v.ui.agents.panel = if same && !from_list { None } else { Some((tid.to_string(), from_list)) };
    v.ui.agents.panel_n = 0;
    cx.notify();
}

pub fn back(v: &mut LogView, cx: &mut Context<LogView>) {
    let task = v.ui.agents.panel.as_ref().and_then(|(t, _)| v.store.read(cx).conv.agents.iter().find(|a| s(a, "toolUseId") == *t).map(agents::is_task)).unwrap_or(false);
    v.ui.agents.panel = None;
    cx.notify();
    let chat = v.chat(cx);
    crate::head::open_agents(&chat, task, None, None, cx);
}

pub fn close(v: &mut LogView, cx: &mut Context<LogView>) {
    v.ui.agents.panel = None;
    cx.notify();
    crate::head::pops(cx).update(cx, |p, cx| p.close(cx));
}

/// Dismiss some (a row's ×, Dismiss all): at once here, then POST
/// …/dismiss-agents. The header's list closes when its last one goes (its watch).
pub fn dismiss(v: &mut LogView, ids: Vec<String>, cx: &mut Context<LogView>) {
    if ids.is_empty() { return; }
    for id in &ids { super::shared::local(&v.store, json!({ "type": "agent", "agent": { "toolUseId": id, "dismissed": true } }), cx); }
    cx.notify();
    let path = format!("/api/ui-sessions/{}/dismiss-agents", v.chat(cx));
    let body = json!({ "toolUseIds": ids });
    crundi_shell::call(cx, move |api| api.post(&path, &body), |r, cx| {
        if let Err(e) = r { if e == "Not supported by this server" { if let Some(w) = cx.active_window() { let _ = w.update(cx, |_, window, cx| w::toast(window, cx, "Dismissing is not supported by this server", w::Toast::Error)); } } }
    });
}

pub fn dismiss_all(v: &mut LogView, task: bool, cx: &mut Context<LogView>) {
    let ids: Vec<String> = v.store.read(cx).conv.agents.iter().filter(|a| agents::shown(a) && agents::is_task(a) == task).map(|a| s(a, "toolUseId")).collect();
    dismiss(v, ids, cx);
}

/// The counts and what is open, as the driver sees them (the header's list
/// counts as this chat's sheet "agents" or "commands").
pub fn state(v: &LogView, cx: &App) -> Value {
    let st = v.store.read(cx);
    let ((cn, cr, ct), (an, ar, at)) = badges(&st.conv.agents);
    let mut d = json!({ "agents": an, "agentsRunning": ar, "commands": cn, "commandsRunning": cr, "agTip": at, "cmdTip": ct, "sheet": "", "title": "", "rows": [] });
    let pop = crate::head::pops_props(cx);
    if pop.get("chat").and_then(|c| c.as_str()) == Some(st.id.as_str()) && matches!(pop.get("open").and_then(|o| o.as_str()), Some("agents" | "commands")) {
        d["sheet"] = pop["open"].clone();
        d["rows"] = pop["rows"].clone();
    } else if let Some((tid, _)) = &v.ui.agents.panel {
        if let Some(a) = st.conv.agents.iter().find(|a| s(a, "toolUseId") == *tid) {
            d["sheet"] = json!("panel");
            d["title"] = json!(agents::label(a));
            d["sub"] = json!(agents::panel_sub(a));
            d["entries"] = json!(panel_entries(st, tid).len());
        }
    }
    d
}

pub fn act(name: &str, args: &[String], v: &mut LogView, cx: &mut Context<LogView>) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    match name {
        "agent-badge" => badge_click(v, a(0) == "commands", cx),
        "agent-open" => open(v, &a(0), a(1) == "list", cx),
        "agent-back" => back(v, cx),
        "agent-close" => close(v, cx),
        "agent-dismiss" => dismiss(v, vec![a(0)], cx),
        "agent-dismiss-all" => dismiss_all(v, a(0) == "commands", cx),
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

/// A call that started a sub-agent (.cc-agentrow): the state, the type, the
/// description, "transcript ›" opening its panel.
pub fn row(v: &mut LogView, e: &Shown, fs: f32, cx: &mut Context<LogView>) -> Option<AnyElement> {
    let a = v.store.read(cx).conv.agents.iter().find(|a| s(a, "toolUseId") == e.tool_use_id && !agents::is_task(a)).cloned()?;
    let st = state_of(&a);
    let tid = e.tool_use_id.clone();
    let t = s(&a, "subagentType");
    // The web's agent row: its description as the verb, its kind, "Transcript ›".
    let kind = if t.is_empty() { "Agent".to_string() } else { t };
    let desc = super::tools::one_line(&s(&a, "description"));
    let me = cx.entity().downgrade();
    let mut r = w::tool_row(SharedString::from(format!("ag-row-{}", e.id)), crundi_theme::Ico::Network, if desc.is_empty() { kind.clone() } else { desc })
        .arg(kind).go("Transcript").fs(fs)
        .on(move |_, cx| { let tid = tid.clone(); let _ = me.update(cx, |v, cx| open(v, &tid, false, cx)); });
    if st == "running" { r = r.busy(true); }
    Some(div().id(SharedString::from(format!("ag-rw-{}", e.id))).tooltip(w::tooltip("Open this agent\u{2019}s transcript")).child(r).into_any_element())
}

/// The panel's entries: a command's own tool row from the chat, else the agent's transcript.
fn panel_entries(st: &crate::store::ChatStore, tid: &str) -> Vec<Shown> {
    let task = st.conv.agents.iter().find(|a| s(a, "toolUseId") == tid).is_some_and(agents::is_task);
    let raw: Vec<Value> = if task { st.conv.entries.iter().filter(|e| s(e, "toolUseId") == tid).cloned().collect() } else { st.conv.agent_msgs.get(tid).cloned().unwrap_or_default() };
    raw.iter().filter_map(Shown::of).collect()
}

/// The panel's head (the web's .cc-agpanel-head, at least 48): (‹ Agents),
/// the title 13/500 over its line 12 `t2`, ×.
fn head(back_link: Option<&'static str>, title: String, sub: String, fs: f32, cx: &mut Context<LogView>) -> Div {
    div().flex().flex_none().items_center().gap(T::S_2).min_h(T::H_ROW).pt(T::S_1).pb(T::S_1).pl(T::S_3).pr(T::S_2).border_b_1().border_color(T::line())
        .when_some(back_link, |d, b| d.child(w::small_button("ag-back", b, Some(IconName::ChevronLeft), w::Kind::Ghost)
            .tooltip("Back to the list").on_click(cx.listener(|v, _, _, cx| back(v, cx)))))
        .child(div().flex_1().min_w_0().flex().flex_col().line_height(relative(T::LH))
            .child(div().truncate().text_size(T::TX * fs).font_weight(T::W_500).text_color(T::t1()).child(title))
            .child(div().truncate().text_size(T::TX_META * fs).text_color(T::t2()).child(sub)))
        .child(w::icon_button("ag-close", IconName::X, "Close").on_click(cx.listener(|v, _, _, cx| close(v, cx))))
}

/// One entry of a panel's transcript, as the log draws it.
fn entry_el(v: &mut LogView, e: &Shown, task: bool, fs: f32, cx: &mut Context<LogView>) -> Option<AnyElement> {
    let line = || div().flex_1().h(px(1.)).bg(T::line());
    Some(match e.kind {
        "user" => {
            // Folded when long, as in the log (long.rs).
            let text = SharedString::from(e.text.clone());
            let words = super::long::fold(v, &format!("agp-{}", e.id), None, text.clone(), None, super::long::plain(&text), fs, false, cx);
            div().flex().justify_end().child(div().max_w(relative(0.85)).px(T::S_3).py(T::S_2)
                .rounded_tl(T::R_CARD).rounded_tr(T::R_CARD).rounded_bl(T::R_CARD).rounded_br(T::S_1).bg(T::bg3())
                .text_size(T::TX * fs).line_height(relative(T::LH)).text_color(T::t1()).child(words)).into_any_element()
        }
        "assistant" => {
            let b = v.ui.md.blocks(&format!("agp-{}", e.id), &e.text);
            div().flex().flex_col().children(super::md::draw(&b, fs, T::t1())).into_any_element()
        }
        "tool" => {
            // A command's own row, open; an agent's calls open as in the log.
            let open = (task && !v.ui.shut.contains(&e.id)) || super::tools::is_open(v, e, cx);
            super::tools::step(v, e, open, e.status == "running", fs, cx).into_any_element()
        }
        "thinking" if !e.text.is_empty() => div().pl(T::S_3).border_l_1().border_color(T::line_2()).text_size(T::TX_DESC * fs).line_height(relative(T::LH)).text_color(T::t2()).child(e.text.clone()).into_any_element(),
        "error" => super::prose::error_box(fs).child(e.text.clone()).into_any_element(),
        "notice" => div().w_full().text_center().text_size(T::TX_DESC * fs).line_height(relative(T::LH)).text_color(T::t3()).child(e.text.clone()).into_any_element(),
        "result" if e.error => super::prose::error_box(fs).child(if e.text.is_empty() { "Error".to_string() } else { e.text.clone() }).into_any_element(),
        "result" => div().w_full().flex().items_center().gap(T::S_3).whitespace_nowrap().font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3())
            .child(line()).child(e.detail.clone()).child(line()).into_any_element(),
        _ => return None,
    })
}

/// Over the log (the web's .cc-agpanel: from 48 in at the left to the
/// right edge, the whole height, a `line_2` edge on its left): the open
/// panel (None: none).
pub fn sheet(v: &mut LogView, _window: &mut Window, cx: &mut Context<LogView>) -> Option<AnyElement> {
    let fs = v.fs();
    let frame = || div().id("ag-sheet").occlude().absolute().top_0().bottom_0().right_0().left(T::S_6 * 2.).flex().flex_col().overflow_hidden()
        .border_l_1().border_color(T::line_2()).bg(T::bg1()).shadow(T::shadow_float())
        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation());
    let (tid, from_list) = v.ui.agents.panel.clone()?;
    let a = v.store.read(cx).conv.agents.iter().find(|a| s(a, "toolUseId") == tid).cloned()?;
    let task = agents::is_task(&a);
    let entries = panel_entries(v.store.read(cx), &tid);
    // New entries: to the end when the reader was near it.
    if entries.len() != v.ui.agents.panel_n {
        let h = &v.ui.agents.panel_scroll;
        let near = f32::from(h.max_offset().y) + f32::from(h.offset().y) < 40.;
        if v.ui.agents.panel_n == 0 || near { v.ui.agents.panel_scroll.scroll_to_bottom(); }
        v.ui.agents.panel_n = entries.len();
    }
    let els: Vec<AnyElement> = entries.iter().filter_map(|e| entry_el(v, e, task, fs, cx)).collect();
    let prompt = s(&a, "prompt");
    let summary = s(&a, "summary");
    let sum: Vec<AnyElement> = if summary.is_empty() { vec![] } else { let b = v.ui.md.blocks(&format!("agsum-{tid}"), &summary); super::md::draw(&b, fs, T::t1()) };
    let back = from_list.then_some(if task { "Commands" } else { "Agents" });
    let empty = els.is_empty().then(|| agents::empty_text(&a));
    Some(frame()
        .child(head(back, agents::label(&a), agents::panel_sub(&a), fs, cx))
        .child(div().id("ag-panel").flex_1().min_w_0().min_h_0().overflow_y_scroll().track_scroll(&v.ui.agents.panel_scroll)
            .child(div().flex().flex_col().gap(T::S_1).px(T::S_4).py(T::S_3)
                .when(!prompt.is_empty(), |d| d.child(div().id("ag-prompt").mb(T::S_2).max_h(T::COMPOSER_MAX).overflow_y_scroll().px(T::S_3).py(T::S_2)
                    .rounded(T::R_CTL).bg(T::bg2()).border_1().border_color(T::line())
                    .text_size(T::TX_DESC * fs).line_height(relative(T::LH)).text_color(T::t2()).child(prompt)))
                .children(sum)
                .children(els)
                .when_some(empty, |d, t| d.child(div().text_size(T::TX_DESC * fs).text_color(T::t3()).child(t)))))
        .into_any_element())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn badges_count_shown_records_by_kind() {
        let l = vec![
            json!({ "toolUseId": "a", "kind": "agent", "status": "running" }),
            json!({ "toolUseId": "t", "kind": "task", "status": "completed" }),
            json!({ "toolUseId": "x", "kind": "agent", "status": "completed", "dismissed": true }),
        ];
        let ((cn, cr, _), (an, ar, at)) = badges(&l);
        assert_eq!((cn, cr, an, ar), (1, false, 1, true));
        assert_eq!(at, "1 agent, 1 running — click to see it");
    }
}
