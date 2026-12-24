//! 2.14 and 8.2: a step of the turn (the web's toolNode, chat-log.css's
//! .cc-trow): one 28 row per call (w::tool_row): the tool's icon, its verb,
//! what it was given and what came of it ("+18 −4", "12 lines", "exit 1");
//! running, a spinner and its clock; a call that waits on the person has
//! neither. Pressed, its detail opens under it (.cc-tdetail): an Edit, a
//! MultiEdit or a Write as its line diff (w::diff_view, "Show all 1,204
//! lines" past 400), the to-do list, a command, else its input, the result
//! under a line. The newest to-do list is open until the reader closes it.
//! A batch Claude Code summed up in one line folds behind that line (the
//! web's toolGroupHead: "2 failed · 6 tools", a spinner while one runs);
//! what a folded call showed stays in sight. A call that started a
//! sub-agent is its agent's row (agents.rs), never folded. Steps one after
//! another sit together; the entries around them are 12 apart.
//!
//! Each call is its own row (the store's): folding a group or opening a
//! step measures its rows again in this log only (`LogView::toggle`).

use super::LogView;
use crate::store::Row;
use crundi_core::{chat::Shown, tools};
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

/// The head's summary on one line (the web's HTML collapses whitespace).
pub fn one_line(t: &str) -> String { t.split_whitespace().collect::<Vec<_>>().join(" ") }

/// "N tools" / "1 tool".
pub fn count_label(n: usize) -> String { tools::plural(n, "tool", "tools") }

/// A call's status mark: the spinner while running, else a dot (red: failed).
pub fn mark(running: bool, failed: bool, fs: f32) -> AnyElement { w::call_mark(running, failed, fs) }

/// A folded group's call other than its first: no row at all (the web's display:none).
fn folded(v: &LogView, e: &Shown) -> bool {
    !e.group.is_empty() && !e.group_summary.is_empty() && e.group != e.id && !v.open.contains(&format!("g:{}", e.group))
}

/// A question's own card is the step: its AskUserQuestion row would say it
/// twice, so it is not drawn while the card is in the log (`ui.asked`, days.rs).
pub(crate) fn asked(v: &LogView, e: &Shown) -> bool {
    e.kind == "tool" && !e.tool_use_id.is_empty() && v.ui.asked.contains(&e.tool_use_id) && e.raw.get("name").and_then(|x| x.as_str()) == Some("AskUserQuestion")
}

/// A call with no row at all: folded away, or its question's card says it.
pub(crate) fn hidden(v: &LogView, e: &Shown) -> bool { folded(v, e) || asked(v, e) }

/// The next row that is drawn after `ix` is a tool's: a run of steps sits together (no gap).
fn next_is_tool(v: &LogView, ix: usize, cx: &App) -> bool {
    let s = v.store.read(cx);
    s.rows.iter().skip(ix + 1).find(|r| !(r.shown.kind == "tool" && hidden(v, &r.shown))).is_some_and(|r| r.shown.kind == "tool")
}

/// A call's row: its agent's row, its group's head (and row while open),
/// its row, or nothing (a folded group's call). Steps one after another sit
/// together; the last of a run has the entries' 12 under it.
pub fn row(v: &mut LogView, ix: usize, r: &Row, fs: f32, pad: (Pixels, Pixels), window: &mut Window, cx: &mut Context<LogView>) -> AnyElement {
    let e = r.shown.clone();
    if asked(v, &e) { return div().into_any_element(); }
    let below = if next_is_tool(v, ix, cx) { px(0.) } else { pad.1 };
    let wrap = |el: AnyElement| div().w_full().px(T::S_4).pt(pad.0).pb(below).child(el).into_any_element();
    if v.store.read(cx).log.agent_rows.contains(&e.id) {
        if let Some(el) = super::agents::row(v, &e, fs, cx) { return wrap(el); }
    }
    if !e.group.is_empty() && !e.group_summary.is_empty() {
        let open = v.open.contains(&format!("g:{}", e.group));
        let head = (e.group == e.id).then(|| group_head(v, &e, open, fs, cx));
        // Folded: what a call showed (a picture, a player) stays in sight.
        let body = if open { Some(card(v, &e, fs, window, cx)) } else { extra(v, &e, fs, window, cx).map(|(el, _)| el) };
        if head.is_none() && body.is_none() { return div().into_any_element(); }
        return wrap(div().flex().flex_col().children(head).children(body).into_any_element());
    }
    wrap(card(v, &e, fs, window, cx))
}

/// The group's head (.cc-trow.cc-tgroup): its chevron (a spinner while one
/// of its calls runs), the summary, "2 failed · 6 tools".
fn group_head(v: &mut LogView, e: &Shown, open: bool, fs: f32, cx: &mut Context<LogView>) -> AnyElement {
    let s = v.store.read(cx);
    let ms: Vec<&Value> = s.log.groups.get(&e.group).map(|m| m.iter().filter_map(|id| s.conv.position(id).map(|p| &s.conv.entries[p])).collect()).unwrap_or_default();
    let n = ms.len().max(1);
    let running = ms.iter().any(|m| m.get("status").and_then(|x| x.as_str()) == Some("running") && !waits_on_you(v, m, cx)) || (ms.is_empty() && e.status == "running");
    let failed = ms.iter().filter(|m| m.get("isError").and_then(|x| x.as_bool()).unwrap_or(false)).count();
    let key = format!("g:{}", e.group);
    let me = cx.entity().downgrade();
    let mut runs = Vec::new();
    if failed > 0 { runs.push((SharedString::from(format!("{failed} failed")), T::bad())); runs.push((" \u{b7} ".into(), T::t3())); }
    runs.push((count_label(n).into(), T::t3()));
    div().child(w::tool_row(SharedString::from(format!("tg-{}", e.group)), Ico::ChevronRight, "").group(open).busy(running).sans().arg(one_line(&e.group_summary)).result_runs(runs).fs(fs)
        .on(move |_, cx| { let k = key.clone(); let _ = me.update(cx, |v, cx| v.toggle(&k, cx)); }))
        .id(SharedString::from(format!("tgw-{}", e.group)))
        .tooltip(w::tooltip(if open { "Fold these tool calls" } else { "Show each tool call" }))
        .into_any_element()
}

/// A call waits on the person (its question or plan is the step, its
/// permission card is open, a homepool request's card waits): no spinner, no clock.
fn waits_on_you(v: &LogView, m: &Value, cx: &App) -> bool {
    let name = m.get("name").and_then(|x| x.as_str()).unwrap_or("");
    if name == "AskUserQuestion" || name == "ExitPlanMode" { return true; }
    let s = v.store.read(cx);
    if tools::is_homepool(name) && s.head.read(cx).0.waiting_on.as_ref().is_some_and(|w| w.kind == "homepool") { return true; }
    let id = m.get("toolUseId").and_then(|x| x.as_str()).unwrap_or("");
    !id.is_empty() && s.conv.entries.iter().rev().take(400).any(|p| p.get("kind").and_then(|k| k.as_str()) == Some("permission")
        && p.get("toolUseId").and_then(|k| k.as_str()) == Some(id) && p.get("status").and_then(|k| k.as_str()) == Some("pending"))
}

/// The newest TodoWrite is open until the reader closes it; any other call
/// opens when the reader opens it.
pub(crate) fn is_open(v: &LogView, e: &Shown, cx: &App) -> bool {
    if v.ui.shut.contains(&e.id) { return false; }
    if v.open.contains(&e.id) { return true; }
    e.title == "TodoWrite" && !e.id.starts_with("local-") && v.store.read(cx).rows.iter().rev().find(|r| r.shown.kind == "tool" && r.shown.title == "TodoWrite").is_some_and(|r| r.id == e.id)
}

/// The reader opens or closes a call: their choice stays.
pub(crate) fn flip(v: &mut LogView, id: &str, open_now: bool, cx: &mut Context<LogView>) {
    if open_now { v.open.remove(id); v.ui.shut.insert(id.to_string()); } else { v.ui.shut.remove(id); v.open.insert(id.to_string()); }
    v.remeasure(id, cx);
    cx.notify();
}

/// When a running call began: its entry's time, else when this log first saw it.
fn since(v: &mut LogView, e: &Shown) -> i64 {
    if let Some(at) = e.at { return at as i64; }
    *v.ui.seen_run.entry(e.id.clone()).or_insert_with(|| chrono::Utc::now().timestamp_millis())
}

/// One call's row (and its detail while open), and what it showed under it.
pub fn card(v: &mut LogView, e: &Shown, fs: f32, window: &mut Window, cx: &mut Context<LogView>) -> AnyElement {
    let open = is_open(v, e, cx);
    let raw = v.store.read(cx).conv.position(&e.id).map(|p| v.store.read(cx).conv.entries[p].clone()).unwrap_or(Value::Null);
    let running = e.status == "running" && !waits_on_you(v, &raw, cx);
    let col = step(v, e, open, running, fs, cx);
    let under = extra(v, e, fs, window, cx);
    let shots = super::cards::shots_row(v, e, cx);
    // A widget's card starts on the message text's left edge, not the row's indent (widgets.css, .wf-card--inline in .cc-tmedia).
    col.children(under.map(|(u, widget)| div().py(T::S_1).pl(T::S_3).child(if widget { div().ml(-T::S_3).child(u).into_any_element() } else { u })))
        .children(shots).into_any_element()
}

/// What a call showed under it (the web's toolExtra, in `.cc-tmedia`): its
/// pictures, players and files, or the widget it opened inline.
fn extra(v: &mut LogView, e: &Shown, fs: f32, window: &mut Window, cx: &mut Context<LogView>) -> Option<(AnyElement, bool)> {
    if let Some(m) = super::media::under(v, e, fs, window, cx) { return Some((m, false)); }
    let raw = v.store.read(cx).conv.position(&e.id).map(|p| v.store.read(cx).conv.entries[p].clone())?;
    let chat = v.chat(cx);
    let project = crate::project_of_chat(&chat, cx);
    let card = crate::widgets::under(&chat, &project, &raw, window, cx)?;
    // (So a change of the widgets' store draws this log again.)
    v.ui.widgets = true;
    Some((card, true))
}

/// A call's row and, open, its detail (the log's and an agent's transcript's).
pub fn step(v: &mut LogView, e: &Shown, open: bool, running: bool, fs: f32, cx: &mut Context<LogView>) -> Div {
    let k = e.id.clone();
    let me = cx.entity().downgrade();
    let mut tr = w::tool_row(SharedString::from(format!("th-{}", e.id)), Ico::from_name(tools::icon(&e.title)).unwrap_or(Ico::Zap), tools::verb(&e.title))
        .arg(e.detail.clone()).failed(e.error).fs(fs)
        .on(move |_, cx| { let k = k.clone(); let _ = me.update(cx, |v, cx| flip(v, &k, open, cx)); });
    if running { tr = tr.running(since(v, e)); } else {
        match &e.res {
            Some(tools::Res::Words(t, bad)) => tr = tr.result_runs(vec![(t.clone().into(), if *bad { T::bad() } else { T::t3() })]),
            Some(tools::Res::Counts { add, del }) => {
                let mut runs = vec![(SharedString::from(format!("+{add}")), T::ok())];
                if let Some(d) = del { runs.push((" ".into(), T::t3())); runs.push((format!("\u{2212}{d}").into(), T::bad())); }
                tr = tr.result_runs(runs);
            }
            None => {}
        }
    }
    let col = div().flex().flex_col().min_w_0().child(tr);
    if open { col.child(detail(v, e, fs, cx)) } else { col }
}

/// The text of a detail: mono 12, its lines kept, wrapping.
fn mono_text(t: &str, color: Hsla, fs: f32) -> Div {
    div().w_full().font_family(T::MONO_DS).text_size(T::TX_META * fs).line_height(relative(T::LH)).text_color(color).child(t.to_string())
}

/// A to-do (.cc-todo): its box (ticked `ok` when done, a play mark `t2` now, `t3` waiting), its words.
fn todo_row(text: &str, state: &str, fs: f32) -> Div {
    let (ic, ic_c, c) = match state { "completed" => (Ico::CheckSquare, T::ok(), T::t3()), "in_progress" => (Ico::Play, T::t2(), T::t1()), _ => (Ico::Square, T::t3(), T::t1()) };
    div().flex().gap(T::S_2).items_start().text_size(T::TX * fs).line_height(relative(T::LH)).text_color(c)
        .child(div().flex_none().h(T::TX * fs * T::LH).flex().items_center().text_color(ic_c).child(w::part::ico(ic, T::IC_ROW)))
        .child(div().flex_1().min_w_0().child(text.to_string()))
}

/// What an opened call was given and gave back (.cc-tdetail, on `bg2`): a
/// change as its line diff (Show all past 400 lines), the to-do list, a
/// command and its description, else its input; the result under a line
/// (`bad` when it failed; a change's only when it failed).
pub fn detail(v: &mut LogView, e: &Shown, fs: f32, cx: &mut Context<LogView>) -> Stateful<Div> {
    let mut b = div().id(SharedString::from(format!("tb-{}", e.id))).mt(T::S_05).mb(T::S_1).ml(T::S_3).py(T::S_2).px(T::S_3).rounded(T::R_CTL).bg(T::bg2())
        .flex().flex_col().gap(T::S_2).min_w_0();
    let scroll = |id: &str, d: Div| div().id(SharedString::from(id.to_string())).max_h(T::TDETAIL_MAX_H).overflow_y_scroll().child(d);
    let mut change = false;
    b = match &e.body {
        tools::Body::Change { path, edits } => {
            change = true;
            let all = v.ui.diff_all.contains(&e.id);
            let d = tools::change_diff(edits, if all { Some(usize::MAX) } else { None });
            let (k, me) = (e.id.clone(), cx.entity().downgrade());
            b.child(w::diff_view(SharedString::from(format!("td-{}", e.id)), path.clone(), &d)
                .on_all(move |_, cx| { let k = k.clone(); let _ = me.update(cx, |v, cx| { v.ui.diff_all.insert(k.clone()); v.remeasure(&k, cx); cx.notify(); }); }))
        }
        tools::Body::Todos(items) => b.child(div().flex().flex_col().gap(T::S_05).children(items.iter().map(|(t, st)| todo_row(t, st, fs)))),
        tools::Body::Bash { command, description } => b.child(scroll(&format!("ti-{}", e.id), div().flex().flex_col()
            .child(mono_text(&tools::expand_tabs(command), T::t1(), fs))
            .when(!description.is_empty(), |d| d.child(div().mt(T::S_1).text_size(T::TX_META * fs).line_height(relative(T::LH)).text_color(T::t3()).child(description.clone()))))),
        tools::Body::Json => b.child(scroll(&format!("ti-{}", e.id), mono_text(&e.args, T::t2(), fs))),
    };
    let todos = matches!(e.body, tools::Body::Todos(_));
    if !e.text.is_empty() && !(change && !e.error) && !todos {
        b = b.child(scroll(&format!("to-{}", e.id), mono_text(&e.text, if e.error { T::bad() } else { T::t3() }, fs).pt(T::S_2).border_t_1().border_color(T::line())));
    }
    b
}

/// A body's kind name ("bash" | "write" | "diff" | "todos" | "json").
pub fn kind_of(b: &tools::Body) -> &'static str {
    match b { tools::Body::Bash { .. } => "bash", tools::Body::Change { edits, .. } if edits.len() == 1 && edits[0].0.is_empty() => "write", tools::Body::Change { .. } => "diff", tools::Body::Todos(_) => "todos", tools::Body::Json => "json" }
}

/// A call as the driver sees it.
pub fn card_json(e: &Shown, open: bool) -> Value {
    json!({ "id": e.id, "name": e.title, "summary": e.detail, "status": e.status, "error": e.error, "open": open, "body": kind_of(&e.body), "result": e.text,
        "group": e.group, "groupSummary": e.group_summary, "verb": tools::verb(&e.title), "icon": tools::icon(&e.title),
        "res": match &e.res { Some(tools::Res::Words(t, _)) => t.clone(), Some(tools::Res::Counts { add, del }) => match del { Some(d) => format!("+{add} \u{2212}{d}"), None => format!("+{add}") }, None => String::new() } })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn wording() {
        assert_eq!(count_label(1), "1 tool");
        assert_eq!(count_label(3), "3 tools");
        assert_eq!(one_line("ls\n -la"), "ls -la");
    }
}
