//! Kanban's pure rules (the web's renderKanbanBoard, renderKanbanCard,
//! kanListSub, renderKanbanTrash, renderKanbanHistory and kanbanDropIndex):
//! the board as the server sends it, turned into what the screen shows.
//! Unit-tested.

use serde_json::Value;
use std::{collections::{BTreeSet, HashMap}, rc::Rc};

pub const STATUS_LABELS: [(&str, &str); 4] = [("backlog", "Backlog"), ("todo", "To do"), ("in_progress", "In progress"), ("done", "Done")];

/// A status's label (the key itself when unknown).
pub fn label(st: &str) -> String {
    STATUS_LABELS.iter().find(|(k, _)| *k == st).map(|(_, l)| l.to_string()).unwrap_or_else(|| st.to_string())
}

fn st(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }

/// The board's columns' statuses (the server's, or the four known ones).
pub fn statuses(board: &Value) -> Vec<String> {
    board.get("statuses").and_then(|s| s.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect::<Vec<_>>())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| STATUS_LABELS.iter().map(|(k, _)| k.to_string()).collect())
}

#[derive(Clone, Debug, PartialEq, Default)]
pub struct Todo { pub id: String, pub text: String, pub done: bool, pub media: usize }

/// The run a card's move started (capability `kanban-card-run`): its id, its
/// short name ("r7"), how it stands, the line it says, and its tone ("" under
/// way, "warn" waiting on you, "bad" failed, "over" finished or stopped).
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Run { pub id: String, pub short: String, pub status: String, pub line: String, pub tone: String }

impl Run {
    pub fn of(t: &Value) -> Option<Run> {
        let r = t.get("run")?;
        let id = st(r, "id");
        if id.is_empty() { return None; }
        let short = st(r, "short");
        Some(Run { short: if short.is_empty() { id.clone() } else { short }, status: st(r, "status"), line: st(r, "line"), tone: st(r, "tone"), id })
    }
    /// Its dot (`w::status_dot`'s tones): green under way, `t3` once over.
    pub fn dot(&self) -> &'static str { match self.tone.as_str() { "warn" => "warn", "bad" => "bad", "over" => "idle", _ => "ok" } }
    /// Its line's tone: only what wants you or failed has one.
    pub fn line_tone(&self) -> &'static str { match self.tone.as_str() { "warn" => "warn", "bad" => "bad", _ => "" } }
    /// Its state in a word, for the list (`KAN_RUN_WORD`).
    pub fn word(&self) -> &str { match self.status.as_str() { "waiting" => "waiting on you", "finishing" => "your decision", s => s } }
}

#[derive(Clone, Debug, PartialEq, Default)]
pub struct Card {
    pub id: String, pub title: String, pub desc: String, pub mm: usize, pub media: usize,
    /// No subtask, and none being added: "…" stands in the title row.
    pub compact: bool, pub adding: bool,
    pub todos: Vec<Todo>, pub done: usize, pub total: usize,
    pub run: Option<Run>,
}

/// A column: `key` names it for the folds and the drops ("col:todo",
/// "col:other"), `status` is where a card dropped on it goes.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Col { pub key: String, pub status: String, pub label: String, pub other: bool, pub cards: Vec<Rc<Card>>, pub adding: bool }

/// The fold's key of the column of cards whose status is not known.
pub const OTHER: &str = "col:other";

/// What the screen keeps across reloads.
#[derive(Default)]
pub struct Ui<'a> {
    pub adding_todo: Option<&'a str>,
    pub adding_task: Option<&'a str>,
    pub media_task: Option<&'a HashMap<String, usize>>,
    pub media_todo: Option<&'a HashMap<String, usize>>,
}

pub fn card(t: &Value, ui: &Ui) -> Card {
    let id = st(t, "id");
    let todos: Vec<Todo> = t.get("todos").and_then(|x| x.as_array()).map(|a| a.iter()
        .filter(|td| !td.get("deleted").and_then(|d| d.as_bool()).unwrap_or(false))
        .map(|td| { let tid = st(td, "id"); Todo { media: ui.media_todo.and_then(|m| m.get(&tid)).copied().unwrap_or(0), id: tid, text: st(td, "text"), done: td.get("done").and_then(|d| d.as_bool()).unwrap_or(false) } })
        .collect()).unwrap_or_default();
    let adding = ui.adding_todo == Some(id.as_str());
    Card {
        title: st(t, "title"),
        desc: st(t, "description"),
        mm: t.get("mindmapNodes").and_then(|x| x.as_array()).map(|a| a.len()).unwrap_or(0),
        media: ui.media_task.and_then(|m| m.get(&id)).copied().unwrap_or(0),
        compact: todos.is_empty() && !adding,
        adding,
        done: todos.iter().filter(|x| x.done).count(),
        total: todos.len(),
        run: Run::of(t),
        todos,
        id,
    }
}

/// The columns, then "Other" for the cards whose status is not a column
/// (they never silently disappear; dropped there, a card goes to the first
/// column).
pub fn columns(board: &Value, ui: &Ui) -> Vec<Col> {
    let sts = statuses(board);
    let tasks: Vec<&Value> = board.get("tasks").and_then(|x| x.as_array()).map(|a| a.iter().filter(|t| !t.get("deleted").and_then(|d| d.as_bool()).unwrap_or(false)).collect()).unwrap_or_default();
    let mut out: Vec<Col> = sts.iter().map(|s| Col {
        key: format!("col:{s}"), status: s.clone(), label: label(s), other: false,
        cards: tasks.iter().filter(|t| st(t, "status") == *s).map(|t| Rc::new(card(t, ui))).collect(),
        adding: ui.adding_task == Some(s.as_str()),
    }).collect();
    let orphans: Vec<Rc<Card>> = tasks.iter().filter(|t| !sts.contains(&st(t, "status"))).map(|t| Rc::new(card(t, ui))).collect();
    if !orphans.is_empty() {
        out.push(Col { key: OTHER.into(), status: sts[0].clone(), label: "Other".into(), other: true, cards: orphans, adding: false });
    }
    out
}

/// A card's second line in the List: "Subtasks 2/5 · 1 attachment · Factory
/// r7 running", or with none of them its description's first line.
pub fn list_sub(c: &Card) -> String {
    let mut bits = vec![];
    if c.total > 0 { bits.push(format!("Subtasks {}/{}", c.done, c.total)); }
    if c.media > 0 { bits.push(format!("{} attachment{}", c.media, if c.media == 1 { "" } else { "s" })); }
    if let Some(r) = &c.run { bits.push(format!("Factory {} {}", r.short, r.word()).trim_end().to_string()); }
    if bits.is_empty() { return c.desc.lines().next().unwrap_or("").to_string(); }
    bits.join(" \u{b7} ")
}

/// The folds as kept on this PC (`crundi_kanban_fold`): a JSON list of keys.
pub fn folds_of(kept: &str) -> BTreeSet<String> { serde_json::from_str::<Vec<String>>(kept).unwrap_or_default().into_iter().collect() }
pub fn folds_text(f: &BTreeSet<String>) -> String { Value::from(f.iter().cloned().collect::<Vec<_>>()).to_string() }

/// "3 days ago", "just now", then "on 12 Dec" (`kanAgo`); "" for no time.
pub fn ago<Tz: chrono::TimeZone>(tz: &Tz, at: &Value, now: i64) -> String {
    let Some(t) = crundi_core::pace::to_ms(at) else { return String::new() };
    let s = (now - t).max(0) / 1000;
    let n = |v: i64, w: &str| format!("{v} {w}{} ago", if v == 1 { "" } else { "s" });
    match s {
        0..=59 => "just now".into(),
        60..=3599 => n(s / 60, "minute"),
        3600..=86_399 => n(s / 3600, "hour"),
        86_400..=2_591_999 => n(s / 86_400, "day"),
        _ => format!("on {}", crundi_core::day::date_text(tz, t, now, crundi_core::day::DateOpts { clock: false, ..Default::default() })),
    }
}

/// A Trash row: its text, the line under it, the ids. (A History row: its
/// message, and when.)
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Row { pub text: String, pub sub: String, pub task: String, pub todo: String }

/// Deleted tasks ("Backlog · deleted 3 days ago"), and deleted subtasks of
/// any task ("in <task> · deleted …"). With the deleted ones asked for, the
/// server lists a deleted task twice: here it is one.
pub fn trash<Tz: chrono::TimeZone>(board: &Value, tz: &Tz, now: i64) -> (Vec<Row>, Vec<Row>) {
    let arr = |k: &str| board.get(k).and_then(|x| x.as_array()).cloned().unwrap_or_default();
    let when = |v: &Value| match ago(tz, &v["deletedAt"], now) { a if a.is_empty() => a, a => format!(" \u{b7} deleted {a}") };
    let deleted = arr("deletedTasks");
    let tasks_rows = deleted.iter().map(|t| Row { text: st(t, "title"), sub: format!("{}{}", label(&st(t, "status")), when(t)), task: st(t, "id"), todo: String::new() }).collect();
    let (mut todos, mut seen) = (vec![], std::collections::HashSet::new());
    for t in arr("tasks").iter().chain(deleted.iter()) {
        if !seen.insert(st(t, "id")) { continue; }
        for td in t.get("todos").and_then(|x| x.as_array()).into_iter().flatten() {
            if td.get("deleted").and_then(|d| d.as_bool()).unwrap_or(false) {
                todos.push(Row { text: st(td, "text"), sub: format!("in {}{}", st(t, "title"), when(td)), task: st(t, "id"), todo: st(td, "id") });
            }
        }
    }
    (tasks_rows, todos)
}

/// The history, newest first: the message, and when (`CrundiDS.dateText`).
pub fn history<Tz: chrono::TimeZone>(board: &Value, tz: &Tz, now: i64) -> Vec<Row> {
    let mut h: Vec<Row> = board.get("history").and_then(|x| x.as_array()).map(|a| a.iter()
        .map(|e| Row { text: st(e, "message"), sub: crundi_core::day::date_text_of(tz, &e["ts"], now, Default::default()), ..Default::default() }).collect()).unwrap_or_default();
    h.reverse();
    h
}

/// A box on the window (x, y, w, h).
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Box4 { pub x: f32, pub y: f32, pub w: f32, pub h: f32 }

impl Box4 {
    pub fn has(&self, x: f32, y: f32) -> bool { x >= self.x && x < self.x + self.w && y >= self.y && y < self.y + self.h }
}

/// Where a dragged card would land: the column (`key`), the status and place
/// it goes to, and the card the line goes before ("" at the end). A folded
/// column takes it with no place of its own (`index` none): at its end.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Target { pub key: String, pub status: String, pub index: Option<usize>, pub before: String }

/// The target at (x, y), by the column's whole order (a list draws only the
/// cards on screen, so only those have boxes): the index among its other
/// cards, the first whose middle is below the pointer; a card past the drawn
/// ones, below the viewport, counts as below.
pub fn drop_target_in(cols: &[Rc<Col>], col_boxes: &[(String, Box4)], cards: &[(String, String, Box4)], folded: impl Fn(&str) -> bool, dragged: &str, x: f32, y: f32) -> Option<Target> {
    let (key, _) = col_boxes.iter().find(|(_, b)| b.has(x, y))?;
    let col = cols.iter().find(|c| c.key == *key)?;
    let to = |index, before: &str| Some(Target { key: key.clone(), status: col.status.clone(), index, before: before.into() });
    if folded(key) { return to(None, ""); }
    let others: Vec<&Rc<Card>> = col.cards.iter().filter(|c| c.id != dragged).collect();
    let mut seen = false;
    for (i, c) in others.iter().enumerate() {
        match cards.iter().find(|(k, id, _)| k == key && *id == c.id) {
            Some((_, _, b)) => { seen = true; if y < b.y + b.h / 2.0 { return to(Some(i), &c.id); } }
            None => if seen { return to(Some(i), &c.id); },
        }
    }
    to(Some(others.len()), "")
}

/// Media items grouped by their link: (by task id, by todo id) counts and
/// lists (the web's loadKanbanMedia).
pub fn media_groups(items: &[Value]) -> (HashMap<String, Vec<Value>>, HashMap<String, Vec<Value>>) {
    let mut by_task: HashMap<String, Vec<Value>> = HashMap::new();
    let mut by_todo: HashMap<String, Vec<Value>> = HashMap::new();
    for it in items {
        let Some(l) = it.get("link") else { continue };
        match l.get("type").and_then(|t| t.as_str()) {
            Some("task") => by_task.entry(st(l, "taskId")).or_default().push(it.clone()),
            Some("todo") => by_todo.entry(st(l, "todoId")).or_default().push(it.clone()),
            _ => {}
        }
    }
    (by_task, by_todo)
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use serde_json::json;

    fn board() -> Value {
        json!({
            "statuses": ["backlog", "todo", "in_progress", "done"],
            "tasks": [
                { "id": "a", "title": "A", "status": "backlog", "todos": [{ "id": "t1", "text": "one", "done": true }, { "id": "t2", "text": "two", "done": false }, { "id": "t3", "text": "gone", "deleted": true }], "mindmapNodes": [{}, {}] },
                { "id": "b", "title": "B", "status": "backlog", "description": "desc\nmore" },
                { "id": "c", "title": "C", "status": "weird" }
            ],
            "deletedTasks": [{ "id": "d", "title": "D", "status": "in_progress", "deletedAt": "2026-11-12T11:30:00Z", "todos": [{ "id": "t9", "text": "x", "deleted": true }] }],
            "history": [{ "ts": "2026-11-15T10:00:00Z", "message": "first" }, { "ts": "2026-11-15T11:00:00Z", "message": "second" }]
        })
    }
    const NOW: i64 = 1_794_744_000_000; // 2026-11-15T12:00:00Z

    fn cols(b: &Value) -> Vec<Rc<Col>> { columns(b, &Ui::default()).into_iter().map(Rc::new).collect() }

    #[test]
    fn columns_cards_and_the_orphans() {
        let b = board();
        let mt: HashMap<String, usize> = [("a".to_string(), 3)].into();
        let ui = Ui { adding_task: Some("todo"), media_task: Some(&mt), ..Default::default() };
        let cols = columns(&b, &ui);
        assert_eq!(cols.iter().map(|c| c.label.as_str()).collect::<Vec<_>>(), ["Backlog", "To do", "In progress", "Done", "Other"]);
        assert_eq!(cols[0].cards.len(), 2);
        let a = &cols[0].cards[0];
        assert_eq!((a.done, a.total, a.mm, a.media, a.compact), (1, 2, 2, 3, false));
        assert!(cols[0].cards[1].compact);
        assert!(cols[1].adding && !cols[0].adding);
        // A status the board does not have: shown last, and what is dropped there goes to the first column.
        assert!(cols[4].other && cols[4].key == OTHER && cols[4].status == "backlog" && cols[4].cards[0].id == "c");
        assert_eq!(columns(&json!({ "tasks": [] }), &ui).len(), 4, "a board with no statuses has the four known ones, and no Other");
    }

    #[test]
    fn adding_a_subtask_opens_the_card() {
        let b = board();
        let ui = Ui { adding_todo: Some("b"), ..Default::default() };
        let c = &columns(&b, &ui)[0].cards[1];
        assert!(c.adding && !c.compact);
    }

    #[test]
    fn a_card_carries_its_run() {
        let f: Value = serde_json::from_str(include_str!("../../../../../scripts/fixtures/factory-view/kanban-tasks.json")).unwrap();
        let runs: Vec<Option<Run>> = f["tasks"].as_array().unwrap().iter().map(Run::of).collect();
        let said = |i: usize| { let r = runs[i].as_ref().unwrap(); (r.short.as_str(), r.dot(), r.line_tone(), r.word().to_string()) };
        assert_eq!(said(0), ("r7", "ok", "", "running".into()));
        assert_eq!(said(1), ("r5", "warn", "warn", "your decision".into()));
        assert_eq!(said(2), ("r6", "bad", "bad", "crashed".into()));
        assert!(runs[3].is_none());
        assert_eq!(runs[0].as_ref().unwrap().line, "Web shell finished, Web tester working");
        let over = Run { tone: "over".into(), ..Default::default() };
        assert_eq!((over.dot(), over.line_tone()), ("idle", ""));
    }

    #[test]
    fn the_lists_second_line() {
        let mut c = Card { desc: "First line\nsecond".into(), ..Default::default() };
        assert_eq!(list_sub(&c), "First line");
        c.media = 1;
        assert_eq!(list_sub(&c), "1 attachment");
        (c.media, c.done, c.total) = (2, 2, 5);
        c.run = Some(Run { id: "run_x".into(), short: "r7".into(), status: "waiting".into(), ..Default::default() });
        assert_eq!(list_sub(&c), "Subtasks 2/5 \u{b7} 2 attachments \u{b7} Factory r7 waiting on you");
        c = Card { run: Some(Run { id: "run_x".into(), short: "r7".into(), ..Default::default() }), ..Default::default() };
        assert_eq!(list_sub(&c), "Factory r7");
        assert_eq!(list_sub(&Card::default()), "");
    }

    #[test]
    fn folds_as_the_web_keeps_them() {
        let f = folds_of(r#"["trash:subs","col:done"]"#);
        assert!(f.contains("col:done") && f.contains("trash:subs") && f.len() == 2);
        assert_eq!(folds_text(&f), r#"["col:done","trash:subs"]"#);
        assert!(folds_of("").is_empty() && folds_of("nonsense").is_empty());
    }

    #[test]
    fn trash_and_history() {
        let utc = chrono::Utc;
        let mut b = board();
        let (t, td) = trash(&b, &utc, NOW);
        assert_eq!(t, vec![Row { text: "D".into(), sub: "In progress \u{b7} deleted 3 days ago".into(), task: "d".into(), todo: "".into() }]);
        assert_eq!(td.iter().map(|r| (r.text.as_str(), r.sub.as_str())).collect::<Vec<_>>(), [("gone", "in A"), ("x", "in D")]);
        // With the deleted ones asked for, D is among the tasks too: its subtask is said once.
        let d = b["deletedTasks"][0].clone();
        b["tasks"].as_array_mut().unwrap().push(d);
        assert_eq!(trash(&b, &utc, NOW).1.len(), 2);
        let h = history(&board(), &utc, NOW);
        assert_eq!((h[0].text.as_str(), h[0].sub.as_str()), ("second", "11:00"));
        assert_eq!(history(&board(), &utc, NOW + 86_400_000)[0].sub, "15 Nov, 11:00");
    }

    #[test]
    fn how_long_ago() {
        let a = |secs: i64| ago(&chrono::Utc, &json!(NOW - secs * 1000), NOW);
        assert_eq!([a(5), a(60), a(300), a(3600), a(7200), a(86_400), a(3 * 86_400), a(40 * 86_400)],
            ["just now", "1 minute ago", "5 minutes ago", "1 hour ago", "2 hours ago", "1 day ago", "3 days ago", "on 6 Oct"]);
        assert_eq!(ago(&chrono::Utc, &Value::Null, NOW), "");
    }

    #[test]
    fn drops_by_the_whole_order() {
        let b = board();
        let cs = cols(&b);
        let bx = |x: f32, y: f32, w: f32, h: f32| Box4 { x, y, w, h };
        let cb = vec![("col:backlog".to_string(), bx(0., 0., 100., 500.)), ("col:todo".to_string(), bx(110., 0., 100., 500.)), (OTHER.to_string(), bx(220., 0., 100., 500.))];
        let open = |_: &str| false;
        let at = |cards: &[(String, String, Box4)], id: &str, x: f32, y: f32| drop_target_in(&cs, &cb, cards, open, id, x, y).map(|t| (t.key, t.status, t.index, t.before));
        let t = |k: &str, s: &str, i: usize, b: &str| Some((k.to_string(), s.to_string(), Some(i), b.to_string()));
        let two = vec![("col:backlog".to_string(), "a".to_string(), bx(0., 40., 100., 60.)), ("col:backlog".to_string(), "b".to_string(), bx(0., 110., 100., 60.))];
        assert_eq!(at(&two, "a", 50., 20.), t("col:backlog", "backlog", 0, "b"));
        assert_eq!(at(&two, "a", 50., 400.), t("col:backlog", "backlog", 1, ""));
        assert_eq!(at(&two, "x", 50., 60.), t("col:backlog", "backlog", 0, "a"));
        assert_eq!(at(&two, "a", 150., 10.), t("col:todo", "todo", 0, ""));
        assert_eq!(at(&two, "a", 250., 10.), t(OTHER, "backlog", 1, ""), "on Other: the first column");
        assert_eq!(at(&two, "a", 500., 10.), None);
        // Only "b" is drawn (a scrolled list): above its middle lands before it, at index 1.
        let one = vec![("col:backlog".to_string(), "b".to_string(), bx(0., 100., 100., 60.))];
        assert_eq!(at(&one, "x", 50., 110.), t("col:backlog", "backlog", 1, "b"));
        assert_eq!(at(&one, "x", 50., 400.), t("col:backlog", "backlog", 2, ""));
        // A folded column takes it, with no place.
        assert_eq!(drop_target_in(&cs, &cb, &two, |k| k == "col:backlog", "x", 50., 10.), Some(Target { key: "col:backlog".into(), status: "backlog".into(), index: None, before: "".into() }));
    }

    #[test]
    fn media() {
        let items = vec![json!({ "id": "m1", "link": { "type": "task", "taskId": "a" } }), json!({ "id": "m2", "link": { "type": "todo", "taskId": "a", "todoId": "t1" } }), json!({ "id": "m3" })];
        let (t, td) = media_groups(&items);
        assert_eq!(t["a"].len(), 1);
        assert_eq!(td["t1"].len(), 1);
    }
}
