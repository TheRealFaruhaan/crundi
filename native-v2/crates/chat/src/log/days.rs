//! 8.2: the day markers (the web's syncDays, chat-log.css `.cc-day`; D17):
//! before the first shown entry of each local day, "Today", "Yesterday",
//! the weekday, a date (crundi_core::days, held by chat-days.json). An entry
//! from an older server has no time and gets none; a row that is not drawn
//! (a folded group's call, a question's AskUserQuestion row while its card
//! shows) carries none, the next one drawn does.
//!
//! Worked out over the whole log once when its rows or its folds change
//! (a history of hundreds is one pass), never on a clock; the rows whose
//! marker came or went are measured again, in this log only.

use super::LogView;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use std::collections::HashMap;

#[derive(Default)]
pub struct Days {
    /// What it was worked out for: the rows, the entries, the open folds.
    key: (usize, usize, usize),
    /// Entry id -> the marker over its first row.
    pub at: HashMap<String, SharedString>,
}

/// The markers again, when the log's rows or folds changed since.
pub fn sync(v: &mut LogView, cx: &App) {
    let s = v.store.read(cx);
    let key = (s.rows.len(), s.conv.entries.len(), v.open.len());
    if key == v.ui.days.key { return; }
    // The calls whose question has its own card (tools::asked): their rows go.
    let asked: std::collections::HashSet<String> = s.conv.entries.iter()
        .filter(|e| e.get("kind").and_then(|k| k.as_str()) == Some("question"))
        .filter_map(|e| e.get("toolUseId").and_then(|t| t.as_str()).filter(|t| !t.is_empty()).map(String::from)).collect();
    let gone: Vec<String> = if asked != v.ui.asked {
        s.rows.iter().filter(|r| r.shown.kind == "tool" && (asked.contains(&r.shown.tool_use_id) != v.ui.asked.contains(&r.shown.tool_use_id))).map(|r| r.id.clone()).collect()
    } else { vec![] };
    v.ui.asked = asked;
    let s = v.store.read(cx);
    let now = chrono::Utc::now().timestamp_millis();
    let mut at = HashMap::new();
    let mut prev = None;
    for r in s.rows.iter() {
        if r.block.as_ref().is_some_and(|b| b.ix > 0) { continue; }
        let e = &r.shown;
        let hidden = e.kind == "tool" && super::tools::hidden(v, e);
        let Some(t) = e.at.filter(|_| !hidden) else { continue };
        let day = chrono::TimeZone::timestamp_millis_opt(&chrono::Local, t as i64).earliest().map(|d| d.date_naive());
        if day.is_none() || day == prev { continue; }
        prev = day;
        let label = crundi_core::days::label(&chrono::Local, t as i64, now);
        if !label.is_empty() { at.insert(e.id.clone(), SharedString::from(label)); }
    }
    let old = std::mem::replace(&mut v.ui.days.at, at);
    v.ui.days.key = key;
    // Rows whose marker came, went or changed: their height did too.
    let changed: Vec<String> = old.iter().filter(|(k, l)| v.ui.days.at.get(*k) != Some(*l)).map(|(k, _)| k.clone())
        .chain(v.ui.days.at.iter().filter(|(k, l)| old.get(*k) != Some(*l)).map(|(k, _)| k.clone())).collect();
    for id in changed.into_iter().chain(gone) { v.remeasure(&id, cx); }
}

/// The marker over row `ix` (the first row of its entry), if it has one:
/// mono 11/500 `t3`, centred, 12 under it (at the log's top, its 16 and 12 over it).
pub fn over(v: &LogView, ix: usize, id: &str, first_row: bool) -> Option<Div> {
    if !first_row { return None; }
    let l = v.ui.days.at.get(id)?;
    Some(w::day_label(l.clone()).mt(if ix == 0 { T::S_4 + T::S_3 } else { px(0.) }).mb(T::S_3).px(T::S_4))
}
