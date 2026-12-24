//! Scheduled messages (2.10, specs/scheduled-messages.md): the form's rules
//! (its default time, what each trigger says, what Schedule checks) and how
//! the list reads. Pure; the app (src/app.rs) talks to the server.

use chrono::{DateTime, Duration, Local, NaiveDateTime, SecondsFormat, TimeZone, Timelike, Utc};
use serde_json::Value;

/// The time field's format (as the web's datetime-local shows it, en-US).
const FIELD: &str = "%m/%d/%Y, %I:%M %p";

/// The time field when the panel opens: now + 30 minutes, seconds dropped.
pub fn default_at(now: DateTime<Local>) -> String {
    let t = now + Duration::minutes(30);
    t.with_second(0).unwrap_or(t).format(FIELD).to_string()
}

/// The field's text as a moment (local time); None when it can't be read.
pub fn parse_at(text: &str) -> Option<DateTime<Local>> {
    let t = text.trim();
    for f in [FIELD, "%m/%d/%Y %I:%M %p", "%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M"] {
        if let Ok(n) = NaiveDateTime::parse_from_str(t, f) { return Local.from_local_datetime(&n).earliest(); }
    }
    None
}

/// A date and time picked in the two popups, as the field's text.
pub fn picked(year: i32, month: u32, day: u32, hour: u32, minute: u32) -> Option<String> {
    let n = chrono::NaiveDate::from_ymd_opt(year, month, day)?.and_hms_opt(hour, minute, 0)?;
    Some(Local.from_local_datetime(&n).earliest()?.format(FIELD).to_string())
}

/// The note a trigger shows while it is chosen.
pub fn trigger_note(trigger: &str) -> &'static str {
    match trigger {
        "turn-end" => "Sends as soon as the current turn finishes. If nothing is running, it waits for the next turn to end.",
        "limit-reset" => "Sends when the rolling 5-hour usage window rolls over.",
        _ => "",
    }
}

/// Schedule pressed: the request's trigger, or the note that says why not.
pub fn check(text: &str, trigger: &str, at: &str) -> Result<Value, &'static str> {
    if text.trim().is_empty() { return Err("Write a message first."); }
    if trigger == "time" {
        let Some(t) = parse_at(at) else { return Err("Pick a time.") };
        return Ok(serde_json::json!({ "type": "time", "at": t.with_timezone(&Utc).to_rfc3339_opts(SecondsFormat::Millis, true) }));
    }
    Ok(serde_json::json!({ "type": trigger }))
}

/// An item's when-label (the web's trigLabel): the time in local
/// toLocaleString form, or what it waits for.
pub fn when_label(item: &Value) -> String {
    let t = item.pointer("/trigger/type").and_then(|v| v.as_str()).unwrap_or("");
    match t {
        "time" => item.pointer("/trigger/at").and_then(|v| v.as_str())
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|d| d.with_timezone(&Local).format("%-m/%-d/%Y, %-I:%M:%S %p").to_string())
            .unwrap_or_default(),
        "turn-end" => "when the turn ends".into(),
        "limit-reset" => "when the 5h window resets".into(),
        o => o.into(),
    }
}

// ─── Send later (redesign-8-2.md 9.3; the web's laterMenu, openPick, whenWords, editScheduled) ───

use crate::models::{Act, Item, Menu, Row};

fn hhmm<Tz: TimeZone>(d: &DateTime<Tz>) -> String { format!("{:02}:{:02}", d.hour(), d.minute()) }

/// A local wall time on `now`'s day plus `days`, as a moment (None in a gap of a clock change).
fn wall<Tz: TimeZone>(now: &DateTime<Tz>, days: i64, h: u32, m: u32) -> Option<DateTime<Tz>> {
    let d = now.date_naive() + Duration::days(days);
    now.timezone().from_local_datetime(&d.and_hms_opt(h, m, 0)?).earliest()
}

/// A moment as the trigger's `at` (UTC, milliseconds).
pub fn iso<Tz: TimeZone>(d: &DateTime<Tz>) -> String { d.with_timezone(&Utc).to_rfc3339_opts(SecondsFormat::Millis, true) }

/// The time trigger for a moment.
pub fn at_trigger<Tz: TimeZone>(d: &DateTime<Tz>) -> Value { serde_json::json!({ "type": "time", "at": iso(d) }) }

/// What the menu knows: the field is empty, the chat runs, the limit warmer
/// is on (None until asked), a scheduled message is being edited.
pub struct Later { pub empty: bool, pub live: bool, pub warm: Option<bool>, pub editing: bool }

/// Send later's menu from Send's chevron: In 1 hour, Tonight, Tomorrow
/// morning, Pick a date and time…, then When this turn ends and When the
/// usage limit resets; each unavailable with its reason.
pub fn later_menu<Tz: TimeZone>(now: &DateTime<Tz>, l: &Later) -> Menu {
    let why = if l.empty { "Write a message first" } else if !l.live { "This chat has ended" } else { "" };
    let hour = now.clone() + Duration::hours(1);
    let tonight = wall(now, 0, 22, 0);
    let morning = wall(now, 1, 9, 0);
    let past = tonight.as_ref().is_none_or(|t| now >= t);
    let item = |title: &str, value: Option<String>, off: bool, desc: &str, act: Act| Row::Item(Item {
        title: title.into(), value_mono: value.is_some(), value, off, desc: desc.into(), act, ..Default::default()
    });
    let rows = vec![
        item("In 1 hour", Some(hhmm(&hour)), !why.is_empty(), why, Act::Later(at_trigger(&hour))),
        item("Tonight", Some("22:00".into()), !why.is_empty() || past, if !why.is_empty() { why } else if past { "Already past 22:00" } else { "" },
            tonight.map(|t| Act::Later(at_trigger(&t))).unwrap_or(Act::None)),
        item("Tomorrow morning", Some("09:00".into()), !why.is_empty(), why, morning.map(|t| Act::Later(at_trigger(&t))).unwrap_or(Act::None)),
        item("Pick a date and time\u{2026}", None, !why.is_empty(), why, Act::Pick),
        Row::Sep,
        item("When this turn ends", None, !why.is_empty(), why, Act::Later(serde_json::json!({ "type": "turn-end" }))),
        item("When the usage limit resets", None, !why.is_empty() || l.warm == Some(false),
            if !why.is_empty() { why } else if l.warm == Some(false) { "Needs the limit warmer, which is off. Turn it on in Settings" } else { "" },
            Act::Later(serde_json::json!({ "type": "limit-reset" }))),
    ];
    Menu { title: "Send later".into(), desc: if l.editing { "It replaces the scheduled message you are editing".into() } else { String::new() }, tick_end: false, rows }
}

/// The picker's first value: a round moment half an hour ahead
/// ("YYYY-MM-DDTHH:MM", minutes up to the next five), and its least day.
pub fn pick_default<Tz: TimeZone>(now: &DateTime<Tz>) -> (String, String) {
    let soon = now.clone() + Duration::minutes(30);
    let m = soon.minute().div_ceil(5) * 5;
    let base = soon.with_second(0).and_then(|d| d.with_nanosecond(0)).and_then(|d| d.with_minute(0)).unwrap_or(soon);
    let t = base + Duration::minutes(m as i64);
    (format!("{}T{}", t.date_naive().format("%Y-%m-%d"), hhmm(&t)), now.date_naive().format("%Y-%m-%d").to_string())
}

/// The picker's Schedule: the trigger, or the error and its field.
pub fn pick_check<Tz: TimeZone>(v: &str, now: &DateTime<Tz>) -> Result<Value, &'static str> {
    let n = NaiveDateTime::parse_from_str(v.trim(), "%Y-%m-%dT%H:%M").ok();
    let Some(at) = n.and_then(|n| now.timezone().from_local_datetime(&n).earliest()) else { return Err("Pick a date and a time") };
    if at.timestamp_millis() < now.timestamp_millis() - 60_000 { return Err("That time has already passed"); }
    Ok(at_trigger(&at))
}

/// When a message goes: "16:42" today, "tomorrow 09:00", "Mon 14 Dec 09:00";
/// or the trigger's words.
pub fn when_words<Tz: TimeZone>(item: &Value, now: &DateTime<Tz>) -> String {
    match item.pointer("/trigger/type").and_then(|v| v.as_str()).unwrap_or("") {
        "turn-end" => return "when this turn ends".into(),
        "limit-reset" => return "when the limit resets".into(),
        _ => {}
    }
    let Some(at) = item.pointer("/trigger/at").and_then(|v| v.as_str()).and_then(|s| DateTime::parse_from_rfc3339(s).ok()) else { return String::new() };
    let at = at.with_timezone(&now.timezone());
    let days = (at.date_naive() - now.date_naive()).num_days();
    match days {
        0 => hhmm(&at),
        1 => format!("tomorrow {}", hhmm(&at)),
        _ => format!("{} {}", crate::days::label(&now.timezone(), at.timestamp_millis(), now.timestamp_millis()), hhmm(&at)),
    }
}

/// This chat's rows: at most three, and how many more ("and 2 more").
pub fn rows(items: &[Value]) -> (&[Value], usize) {
    let n = items.len().min(3);
    (&items[..n], items.len() - n)
}

/// "and 2 more".
pub fn more_words(n: usize) -> String { format!("and {n} more") }

/// The one wake-up: at the next timed message's moment (it is sent then and
/// its row goes), 3 s after, at least 1 s away; None with no timed message.
pub fn next_wake(items: &[Value], now_ms: i64) -> Option<u64> {
    let next = items.iter().filter(|it| it.pointer("/trigger/type").and_then(|v| v.as_str()) == Some("time"))
        .filter_map(|it| it.pointer("/trigger/at").and_then(|v| v.as_str()).and_then(|s| DateTime::parse_from_rfc3339(s).ok()))
        .map(|d| d.timestamp_millis()).min()?;
    Some((next - now_ms + 3000).clamp(1000, 2_147_000_000) as u64)
}

/// The project's list: a row's second line ("next · " on the first).
pub fn list_sub(i: usize, item: &Value) -> String {
    let chat = match item.get("chat") {
        Some(c) if c.get("title").and_then(|t| t.as_str()).is_some_and(|t| !t.is_empty()) => c["title"].as_str().unwrap().to_string(),
        Some(c) if !c.is_null() && c != &Value::Bool(false) => "A chat of this project".into(),
        _ => "Any chat of this project".into(),
    };
    format!("{}{chat}", if i == 0 { "next \u{00b7} " } else { "" })
}

/// A scheduled message being edited: its id and text, and the draft that
/// was in the field (it comes back when the edit is over and the field is empty).
#[derive(Debug, Clone, PartialEq)]
pub struct Edit { pub id: String, pub text: String, pub draft: String }

/// Edit pressed: the field's text (its own), and the edit. The draft kept
/// aside is the one of an edit already under way, else what the field held
/// (unless it is this message's text).
pub fn edit_begin(field: &str, under_way: Option<&Edit>, id: &str, text: &str) -> (String, Edit) {
    let cur = field.trim_end();
    let draft = match under_way { Some(e) => e.draft.clone(), None => if cur != text { cur.to_string() } else { String::new() } };
    (text.to_string(), Edit { id: id.into(), text: text.into(), draft })
}

/// How an edit ends.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum EditEnd { Sent, Scheduled, Emptied }

/// What ending an edit does: the old copy to cancel (sent now, or replaced
/// by its new time; never when the field was only emptied), and the draft
/// to put back when the field is empty. Never sent twice: a plain Send
/// cancels the old copy, a new time replaces it, emptying keeps it.
pub fn edit_end(e: &Edit, how: EditEnd, field_empty: bool) -> (Option<String>, Option<String>) {
    let cancel = matches!(how, EditEnd::Sent | EditEnd::Scheduled).then(|| e.id.clone()).filter(|i| !i.is_empty());
    let restore = (!e.draft.is_empty() && field_empty).then(|| e.draft.clone());
    (cancel, restore)
}

/// Schedule what is in the field: the body, or the alert's words.
pub fn schedule_body(text: &str, project: &str, chat: &str, trigger: &Value) -> Result<Value, &'static str> {
    let t = text.trim_end();
    if t.trim().is_empty() { return Err("Write a message first"); }
    if project.is_empty() { return Err("Could not schedule it: this chat has no project"); }
    Ok(serde_json::json!({ "project": project, "text": t, "trigger": trigger, "chat": chat }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_form() {
        let now = Local.with_ymd_and_hms(2026, 11, 14, 11, 21, 40).unwrap();
        assert_eq!(default_at(now), "11/14/2026, 11:51 AM");
        assert_eq!(parse_at("11/14/2026, 3:30 PM").map(|d| (d.hour(), d.minute())), Some((15, 30)));
        assert_eq!(parse_at("11/14/2026, 03:30 PM").map(|d| d.hour()), Some(15));
        assert!(parse_at("").is_none() && parse_at("soon").is_none());
        assert_eq!(picked(2026, 11, 15, 9, 0).as_deref(), Some("11/15/2026, 09:00 AM"));
        assert_eq!(check("  ", "time", "11/14/2026, 3:30 PM"), Err("Write a message first."));
        assert_eq!(check("hi", "time", ""), Err("Pick a time."));
        assert_eq!(check("hi", "turn-end", ""), Ok(serde_json::json!({ "type": "turn-end" })));
        let t = check("hi", "time", "11/14/2026, 3:30 PM").unwrap();
        assert!(t["at"].as_str().unwrap().ends_with(":30:00.000Z"));
        assert_eq!(trigger_note("time"), "");
        assert!(trigger_note("limit-reset").starts_with("Sends when the rolling 5-hour"));
    }

    #[test]
    fn list_labels() {
        assert_eq!(when_label(&serde_json::json!({ "trigger": { "type": "turn-end" } })), "when the turn ends");
        assert_eq!(when_label(&serde_json::json!({ "trigger": { "type": "limit-reset" } })), "when the 5h window resets");
        assert_eq!(when_label(&serde_json::json!({ "trigger": { "type": "later" } })), "later");
        let at = Local.with_ymd_and_hms(2026, 11, 14, 15, 30, 0).unwrap().with_timezone(&Utc).to_rfc3339();
        assert_eq!(when_label(&serde_json::json!({ "trigger": { "type": "time", "at": at } })), "11/14/2026, 3:30:00 PM");
    }

    // ─── Send later ───

    fn at(y: i32, mo: u32, d: u32, h: u32, mi: u32) -> DateTime<chrono::FixedOffset> {
        chrono::FixedOffset::east_opt(5 * 3600).unwrap().with_ymd_and_hms(y, mo, d, h, mi, 0).unwrap()
    }

    fn titles(m: &Menu) -> Vec<(String, Option<String>, bool, String)> {
        m.items().iter().map(|i| (i.title.clone(), i.value.clone(), i.off, i.desc.clone())).collect()
    }

    #[test]
    fn later_times_and_reasons() {
        let now = at(2026, 12, 24, 16, 42);
        let m = later_menu(&now, &Later { empty: false, live: true, warm: None, editing: false });
        let t = titles(&m);
        assert_eq!(t[0], ("In 1 hour".into(), Some("17:42".into()), false, String::new()));
        assert_eq!(t[1].0, "Tonight");
        assert!(!t[1].2);
        assert_eq!(t[2].1.as_deref(), Some("09:00"));
        assert_eq!(t[3].0, "Pick a date and time\u{2026}");
        assert_eq!(t[5].0, "When the usage limit resets");
        assert!(!t[5].2, "the warmer not asked yet: nothing greyed");
        let Act::Later(tr) = &m.items()[2].act else { panic!() };
        assert_eq!(tr["at"], "2026-12-25T04:00:00.000Z");
        let Act::Later(tr) = &m.items()[1].act else { panic!() };
        assert_eq!(tr["at"], "2026-12-24T17:00:00.000Z");
        assert_eq!(m.items()[4].act, Act::Later(serde_json::json!({ "type": "turn-end" })));
        // After 22:00, with the warmer off.
        let late = at(2026, 12, 24, 22, 5);
        let t = titles(&later_menu(&late, &Later { empty: false, live: true, warm: Some(false), editing: true }));
        assert_eq!((t[1].2, t[1].3.as_str()), (true, "Already past 22:00"));
        assert_eq!((t[5].2, t[5].3.as_str()), (true, "Needs the limit warmer, which is off. Turn it on in Settings"));
        assert_eq!(later_menu(&late, &Later { empty: false, live: true, warm: None, editing: true }).desc, "It replaces the scheduled message you are editing");
        // Empty field, ended chat: every row says why.
        assert!(titles(&later_menu(&now, &Later { empty: true, live: true, warm: None, editing: false })).iter().all(|r| r.2 && r.3 == "Write a message first"));
        assert!(titles(&later_menu(&now, &Later { empty: false, live: false, warm: None, editing: false })).iter().all(|r| r.2 && r.3 == "This chat has ended"));
    }

    #[test]
    fn the_picker() {
        assert_eq!(pick_default(&at(2026, 12, 24, 16, 42)), ("2026-12-24T17:15".into(), "2026-12-24".into()));
        assert_eq!(pick_default(&at(2026, 12, 24, 23, 40)).0, "2026-12-25T00:10");
        assert_eq!(pick_default(&at(2026, 12, 24, 10, 30)).0, "2026-12-24T11:00");
        let now = at(2026, 12, 24, 16, 42);
        assert_eq!(pick_check("2026-12-24T18:00", &now).unwrap()["at"], "2026-12-24T13:00:00.000Z");
        assert_eq!(pick_check("2026-12-24T16:00", &now), Err("That time has already passed"));
        assert_eq!(pick_check("", &now), Err("Pick a date and a time"));
    }

    #[test]
    fn when_words_and_rows() {
        let now = at(2026, 12, 24, 16, 42);
        let it = |at: &str| serde_json::json!({ "trigger": { "type": "time", "at": at } });
        assert_eq!(when_words(&it("2026-12-24T13:00:00.000Z"), &now), "18:00");
        assert_eq!(when_words(&it("2026-12-25T04:00:00.000Z"), &now), "tomorrow 09:00");
        assert_eq!(when_words(&it("2026-12-28T04:00:00.000Z"), &now), "Mon 28 Dec 09:00");
        assert_eq!(when_words(&serde_json::json!({ "trigger": { "type": "turn-end" } }), &now), "when this turn ends");
        assert_eq!(when_words(&serde_json::json!({ "trigger": { "type": "limit-reset" } }), &now), "when the limit resets");
        let five: Vec<Value> = (0..5).map(|i| serde_json::json!({ "id": i })).collect();
        let (shown, more) = rows(&five);
        assert_eq!((shown.len(), more, more_words(more)), (3, 2, "and 2 more".into()));
        assert_eq!(rows(&five[..2]).1, 0);
        assert_eq!(list_sub(0, &serde_json::json!({ "chat": { "title": "Night market" } })), "next \u{00b7} Night market");
        assert_eq!(list_sub(1, &serde_json::json!({ "chat": { "id": "x" } })), "A chat of this project");
        assert_eq!(list_sub(1, &serde_json::json!({})), "Any chat of this project");
    }

    #[test]
    fn one_wake_at_the_next_moment() {
        let now = at(2026, 12, 24, 16, 42).timestamp_millis();
        let items = vec![
            serde_json::json!({ "trigger": { "type": "turn-end" } }),
            serde_json::json!({ "trigger": { "type": "time", "at": "2026-12-24T13:00:00.000Z" } }),
            serde_json::json!({ "trigger": { "type": "time", "at": "2026-12-24T12:00:00.000Z" } }),
        ];
        assert_eq!(next_wake(&items, now), Some(18 * 60_000 + 3000));
        assert_eq!(next_wake(&items[..1], now), None, "no timed message: no timer");
        assert_eq!(next_wake(&[serde_json::json!({ "trigger": { "type": "time", "at": "2026-12-24T11:00:00.000Z" } })], now), Some(1000));
    }

    #[test]
    fn an_edit_never_sends_twice() {
        // Edit with a draft in the field: the field holds the message alone, the draft aside.
        let (field, e) = edit_begin("half a thought  ", None, "s1", "Deploy it");
        assert_eq!((field.as_str(), e.draft.as_str()), ("Deploy it", "half a thought"));
        // A second Edit while one is under way keeps the first draft.
        let (_, e2) = edit_begin("Deploy it", Some(&e), "s2", "Other");
        assert_eq!(e2.draft, "half a thought");
        // Sent now: the old copy is cancelled, so it never goes twice; the draft comes back.
        assert_eq!(edit_end(&e, EditEnd::Sent, true), (Some("s1".into()), Some("half a thought".into())));
        // A new time: the old copy is cancelled once the new one is saved.
        assert_eq!(edit_end(&e, EditEnd::Scheduled, true).0, Some("s1".into()));
        // Emptied: the edit is dropped and the old copy stays.
        assert_eq!(edit_end(&e, EditEnd::Emptied, true), (None, Some("half a thought".into())));
        // The field not empty: nothing is put over what is there.
        assert_eq!(edit_end(&e, EditEnd::Sent, false).1, None);
        // Editing with its own text in the field: no draft.
        assert_eq!(edit_begin("Deploy it", None, "s1", "Deploy it").1.draft, "");
    }

    #[test]
    fn the_schedule_body() {
        let tr = serde_json::json!({ "type": "turn-end" });
        assert_eq!(schedule_body("  ", "p", "c", &tr), Err("Write a message first"));
        assert_eq!(schedule_body("hi", "", "c", &tr), Err("Could not schedule it: this chat has no project"));
        assert_eq!(schedule_body("hi  ", "p", "c", &tr).unwrap()["text"], "hi");
    }
}
