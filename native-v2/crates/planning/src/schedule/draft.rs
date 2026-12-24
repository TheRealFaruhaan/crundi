//! A schedule as its page holds it: the server's object with its changes on
//! it, what is wrong with it, and what Save sends of it. It stays JSON, so a
//! field this client does not know stays in it. Drawing only reads it.

use super::rules::{self, Choice, GONE};
use chrono::TimeZone;
use crundi_core::sched_words;
use serde_json::{json, Value};
use std::rc::Rc;

/// A field as text ("" missing).
pub fn ss(v: &Value, k: &str) -> String {
    match v.get(k) {
        Some(Value::String(x)) => x.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn merge(base: Value, over: &Value) -> Value {
    let mut b = base;
    if let (Some(bo), Some(o)) = (b.as_object_mut(), over.as_object()) {
        for (k, v) in o { bo.insert(k.clone(), v.clone()); }
    }
    b
}

/// The services of every project, as far as the list has loaded.
#[derive(Clone, PartialEq, Default, Debug)]
pub enum Services { #[default] Loading, Failed, Here(Rc<Vec<Value>>) }

/// What its selects choose from: every project ({ alias, name, path }) and
/// every service ({ key, name, alias }).
#[derive(Clone, PartialEq, Default, Debug)]
pub struct Lists { pub projects: Rc<Vec<Value>>, pub services: Services }

impl Lists {
    /// A project, whatever the case its name is written in.
    pub fn project(&self, alias: &str) -> Option<&Value> { self.projects.iter().find(|p| ss(p, "alias").eq_ignore_ascii_case(alias)) }
    pub fn project_name(&self, alias: &str) -> String {
        self.project(alias).map(|p| { let n = ss(p, "name"); if n.is_empty() { ss(p, "alias") } else { n } }).unwrap_or_else(|| alias.into())
    }
    pub fn services_of(&self, project: &str) -> Vec<&Value> {
        let Services::Here(l) = &self.services else { return vec![] };
        l.iter().filter(|x| ss(x, "alias").eq_ignore_ascii_case(project)).collect()
    }
}

/// The project's board, for a condition on a card.
#[derive(Clone, PartialEq, Default, Debug)]
pub enum Board { #[default] Loading, Failed(String), Here(Value) }

impl Board {
    pub fn get(&self) -> Option<&Value> { if let Board::Here(b) = self { Some(b) } else { None } }
    fn tasks(&self) -> &[Value] { self.get().and_then(|b| b["tasks"].as_array()).map_or(&[], Vec::as_slice) }
}

/// What a reason stands under, in the page's order.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Field { Name, Project, Days, Date, Time, Cond(usize), Prompt, Command, Service }

impl Field {
    /// Its name for the driver.
    pub fn key(self) -> String {
        match self { Field::Cond(i) => format!("c{i}"), f => format!("{f:?}").to_lowercase() }
    }
}

/// The selects of a card's condition: its card, its subtask (when it has
/// any), its status.
pub struct CardChoice { pub card: Choice, pub todo: Option<Choice>, pub status: Choice }

pub struct Draft {
    pub v: Value,
    /// As it was opened, or last saved.
    base: Value,
    /// "Start a new one": Save makes it a new conversation.
    pub fresh: bool,
}

impl Draft {
    pub fn new(project: &str) -> Self { Self::with(rules::default_schedule(project)) }

    /// A schedule of the list, with every field there. Its values stay as
    /// they are: what a select does not know it shows by its own name.
    pub fn of(s: &Value) -> Self {
        let def = rules::default_schedule(&ss(s, "project"));
        let mut v = s.clone();
        for k in ["action", "webhook"] { v[k] = merge(def[k].clone(), &s[k]); }
        v["when"] = merge(def["when"].clone(), &rules::when_of(s));
        v["conditions"] = json!(rules::conditions(s));
        Self::with(v)
    }

    fn with(v: Value) -> Self { Draft { base: v.clone(), v, fresh: false } }

    pub fn id(&self) -> String { ss(&self.v, "id") }
    pub fn name(&self) -> String { ss(&self.v, "name") }
    pub fn project(&self) -> String { ss(&self.v, "project") }
    pub fn first_project(&self) -> String { ss(&self.base, "project") }
    pub fn action(&self, k: &str) -> String { ss(&self.v["action"], k) }
    pub fn when(&self, k: &str) -> String { ss(&self.v["when"], k) }
    pub fn hook(&self, k: &str) -> String { ss(&self.v["webhook"], k) }
    pub fn enabled(&self) -> bool { self.v["enabled"].as_bool().unwrap_or(false) }
    pub fn called(&self) -> bool { self.when("mode") == "webhook" }
    pub fn signed(&self) -> bool { self.hook("auth") == "signature" }
    pub fn conds(&self) -> &[Value] { self.v["conditions"].as_array().map_or(&[], Vec::as_slice) }
    pub fn has_day(&self, d: i64) -> bool { self.v["when"]["days"].as_array().is_some_and(|a| a.iter().any(|x| x.as_i64() == Some(d))) }
    pub fn dirty(&self) -> bool { self.v != self.base }

    // ─── Its changes ───

    /// The words of a text box, by the driver's names.
    pub fn type_in(&mut self, field: &str, v: &str) {
        let (part, k) = match field {
            "name" => { self.v["name"] = json!(v); return; }
            "session-id" => ("action", "sessionId"),
            "sig-header" => ("webhook", "signatureHeader"),
            "ts-header" => ("webhook", "timestampHeader"),
            "idem" => ("webhook", "idempotency"),
            "date" | "time" => ("when", field),
            "prompt" | "command" | "cwd" => ("action", field),
            _ => return,
        };
        self.v[part][k] = json!(v);
    }

    /// A segment. A called one runs a chat or a service only.
    pub fn seg(&mut self, group: &str, v: &str, l: &Lists) {
        match group {
            "whenmode" => {
                self.v["when"]["mode"] = json!(v);
                if v == "webhook" && !["chat", "service"].contains(&self.action("kind").as_str()) { self.v["action"]["kind"] = json!("chat"); }
            }
            "hookauth" => self.v["webhook"]["auth"] = json!(v),
            "kind" => { self.v["action"]["kind"] = json!(v); self.first_service(l); }
            // The two of a conversation: an answer to "a new one" goes with it.
            "session" => { self.v["action"]["session"] = json!(v); self.fresh = false; }
            g => self.v["action"][g] = json!(v),
        }
    }

    pub fn day(&mut self, d: i64) {
        let mut days: Vec<i64> = self.v["when"]["days"].as_array().map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default();
        if let Some(p) = days.iter().position(|x| *x == d) { days.remove(p); } else { days.push(d); days.sort(); }
        self.v["when"]["days"] = json!(days);
    }

    /// Another project: its first service; the conditions stay.
    pub fn set_project(&mut self, p: &str, l: &Lists) {
        self.v["project"] = json!(p);
        self.v["action"]["serviceKey"] = json!("");
        self.first_service(l);
    }

    /// The project's first service, where it names none.
    pub fn first_service(&mut self, l: &Lists) {
        if !self.action("serviceKey").is_empty() { return; }
        if let Some(s) = l.services_of(&self.project()).first() { self.v["action"]["serviceKey"] = s["key"].clone(); }
    }

    /// The same, as it opens: that is no change of the person's.
    pub fn opened(&mut self, l: &Lists) { self.first_service(l); self.base = self.v.clone(); }

    pub fn add_cond(&mut self, kind: &str, board: &Board) {
        let first = rules::statuses(board.get()).first().cloned().unwrap_or_default();
        let c = rules::new_cond(kind, if board.get().is_some() { &first } else { "todo" });
        if let Some(a) = self.v["conditions"].as_array_mut() { a.push(c); }
    }

    pub fn remove_cond(&mut self, i: usize) {
        if let Some(a) = self.v["conditions"].as_array_mut().filter(|a| i < a.len()) { a.remove(i); }
    }

    /// A condition's number, as typed: "" while it is none.
    pub fn cond_number(&mut self, i: usize, words: &str) {
        let n = words.trim().parse::<f64>().ok().filter(|n| n.is_finite());
        let v = n.map(|n| if n.fract() == 0. && n.abs() < 1e15 { json!(n as i64) } else { json!(n) }).unwrap_or(json!(""));
        if let Some(c) = self.v["conditions"].get_mut(i) { c["value"] = v; }
    }

    /// A condition's select: another card or subtask starts at the board's
    /// first status, or "done" for a subtask.
    pub fn cond_pick(&mut self, i: usize, field: &str, v: &str, board: &Board) {
        let first = rules::statuses(board.get()).first().cloned().unwrap_or_default();
        let Some(c) = self.v["conditions"].get_mut(i) else { return };
        match field {
            "task" if board.get().is_some() && v != ss(c, "taskId") => { c["taskId"] = json!(v); c["todoId"] = json!(""); c["status"] = json!(first); }
            "todo" if board.get().is_some() && v != ss(c, "todoId") => { c["todoId"] = json!(v); c["status"] = json!(if v.is_empty() { first } else { "done".into() }); }
            "op" | "status" => c[field] = json!(v),
            _ => {}
        }
    }

    // ─── Its selects ───

    pub fn projects(&self, l: &Lists) -> Choice {
        let p = self.project();
        if l.projects.is_empty() { return Choice::only(&p, if p.is_empty() { "No projects" } else { &p }); }
        // (The server writes a project's name in small letters.)
        let own = l.project(&p).map(|x| ss(x, "alias")).unwrap_or(p);
        Choice::of(own.is_empty().then_some(("Pick a project", true)), l.projects.iter().map(|x| { let a = ss(x, "alias"); let n = l.project_name(&a); (a, n) }), &own, GONE)
    }

    pub fn models(&self) -> Choice { let m = self.action("model"); Choice::of(Some(("Default", false)), rules::MODELS.map(|x| (x.into(), x.into())), &m, &m) }
    pub fn efforts(&self) -> Choice { let e = self.action("effort"); Choice::of(Some(("Default", false)), rules::EFFORTS.map(|x| (x.into(), x.into())), &e, &e) }

    pub fn services(&self, l: &Lists) -> Choice {
        let key = self.action("serviceKey");
        if !matches!(l.services, Services::Here(_)) {
            // It cannot be told whether it is still there: by its own name.
            let own = key.rsplit(':').next().unwrap_or("");
            return Choice::only(&key, if !own.is_empty() { own } else if l.services == Services::Failed { "The services did not load" } else { "Loading the services…" });
        }
        let mine = l.services_of(&self.project());
        if mine.is_empty() && key.is_empty() { return Choice::only("", "No services for this project"); }
        Choice::of(key.is_empty().then_some(("Pick a service", true)), mine.iter().map(|x| (ss(x, "key"), ss(x, "name"))), &key, GONE)
    }

    pub fn card(&self, c: &Value, board: &Board) -> CardChoice {
        let (task, todo, st) = (ss(c, "taskId"), ss(c, "todoId"), ss(c, "status"));
        let untitled = |t: String| if t.is_empty() { "Untitled".to_string() } else { t };
        let found = board.tasks().iter().find(|t| ss(t, "id") == task);
        let todos: Vec<(String, String)> = found.and_then(|t| t["todos"].as_array()).into_iter().flatten().map(|x| (ss(x, "id"), untitled(ss(x, "text")))).collect();
        let list: Vec<(String, String)> = if todo.is_empty() { rules::statuses(board.get()).into_iter().map(|k| { let l = rules::label(&k); (k, l) }).collect() }
            else { vec![("done".into(), "done".into()), ("pending".into(), "not done".into())] };
        CardChoice {
            card: match board {
                Board::Loading => Choice::only(&task, "Loading the board…"),
                Board::Failed(_) => Choice::only(&task, "The board did not load"),
                Board::Here(_) => Choice::of(Some(("Pick a card", true)), board.tasks().iter().map(|t| (ss(t, "id"), untitled(ss(t, "title")))), &task, GONE),
            },
            todo: (found.is_some() && (!todos.is_empty() || !todo.is_empty())).then(|| Choice::of(Some(("The whole card", false)), todos, &todo, GONE)),
            status: Choice::of(st.is_empty().then_some(("Pick a status", true)), list, &st, &rules::label(&st)),
        }
    }

    // ─── Saving ───

    /// Everything that keeps it from being saved (the web's `check()`), in
    /// the page's order. What has not loaded cannot be told.
    pub fn check<Tz: TimeZone>(&self, l: &Lists, board: &Board, tz: &Tz, now: i64) -> Vec<(Field, &'static str)> {
        let mut e = vec![];
        let empty = |v: String| v.trim().is_empty();
        if empty(self.name()) { e.push((Field::Name, "Give the schedule a name")); }
        if self.project().is_empty() { e.push((Field::Project, "Pick a project")); }
        else if !l.projects.is_empty() && l.project(&self.project()).is_none() { e.push((Field::Project, "This project is no longer there: pick another")); }
        let w = &self.v["when"];
        let (mode, no_date) = (ss(w, "mode"), ss(w, "date").is_empty());
        if mode == "recurring" && w["days"].as_array().is_none_or(Vec::is_empty) { e.push((Field::Days, "Pick at least one day")); }
        if mode == "once" && no_date { e.push((Field::Date, "Pick a date for the one-time run")); }
        if mode != "webhook" && ss(w, "time").is_empty() { e.push((Field::Time, "Set a time")); }
        // Off, it can be kept as it is: it is not waiting for that time.
        else if mode == "once" && !no_date && self.enabled() && sched_words::past(tz, w, now) { e.push((Field::Time, "That is past: pick a later time")); }
        for (i, c) in self.conds().iter().enumerate() { if let Some(why) = self.check_cond(c, board) { e.push((Field::Cond(i), why)); } }
        match self.action("kind").as_str() {
            "agent" if empty(self.action("prompt")) => e.push((Field::Prompt, "The agent needs a prompt")),
            "chat" if empty(self.action("prompt")) => e.push((Field::Prompt, "The chat needs a prompt")),
            "command" if empty(self.action("command")) => e.push((Field::Command, "Enter a command")),
            "service" => {
                let key = self.action("serviceKey");
                if key.is_empty() { e.push((Field::Service, "Pick a service")); }
                else if matches!(l.services, Services::Here(_)) && !l.services_of(&self.project()).iter().any(|s| ss(s, "key") == key) { e.push((Field::Service, "This service is no longer there: pick another")); }
            }
            _ => {}
        }
        e
    }

    fn check_cond(&self, c: &Value, board: &Board) -> Option<&'static str> {
        if c["type"] != "kanban" { return c["value"].as_str().is_some_and(|v| v.trim().parse::<f64>().is_err()).then_some("Give a number"); }
        let (task, todo) = (ss(c, "taskId"), ss(c, "todoId"));
        if task.is_empty() { return Some("Pick a card"); }
        board.get()?;
        let Some(t) = board.tasks().iter().find(|t| ss(t, "id") == task) else { return Some("This card is no longer there: pick another") };
        if !todo.is_empty() && !t["todos"].as_array().is_some_and(|a| a.iter().any(|x| ss(x, "id") == todo)) { return Some("This subtask is no longer there: pick another"); }
        ss(c, "status").is_empty().then_some("Pick a status for the card")
    }

    /// What Save sends. The zone is where the time was written: the server
    /// may be in another country, and 09:00 means nine o'clock here.
    pub fn payload(&self, tz: &str) -> Value {
        let v = &self.v;
        json!({ "name": self.name().trim(), "project": v["project"], "enabled": v["enabled"], "tz": tz, "action": v["action"], "when": v["when"], "conditions": v["conditions"], "webhook": v["webhook"] })
    }

    /// Its conversation is made after the save: it has none, or a new one is asked for.
    pub fn needs_chat(&self) -> bool { self.action("kind") == "chat" && self.action("session") == "resume" && (self.fresh || self.action("sessionId").is_empty()) }

    /// `sent` (the draft as Save was pressed) is saved: that is what it is
    /// compared with now; what was typed since is a change. `saved` is the
    /// server's: its id, its key and its secret.
    pub fn saved(&mut self, sent: Value, saved: &Value) {
        self.base = sent;
        for v in [&mut self.v, &mut self.base] {
            if saved["id"].is_string() { v["id"] = saved["id"].clone(); }
        }
        self.keyed(&saved["webhook"]);
    }

    /// The server's key and secret are its own: they come with an answer.
    pub fn keyed(&mut self, hook: &Value) {
        for v in [&mut self.v, &mut self.base] {
            for k in ["key", "secret"] { if hook[k].is_string() { v["webhook"][k] = hook[k].clone(); } }
        }
    }

    /// Its conversation is made.
    pub fn provisioned(&mut self, session: &str) {
        for v in [&mut self.v, &mut self.base] { v["action"]["sessionId"] = json!(session); }
        self.fresh = false;
    }

    /// The owner was sent it as it is: nothing waits here to be saved.
    pub fn handed_over(&mut self, sent: Value) { self.base = sent; }
}

#[cfg(test)]
mod tests {
    // Names, not a glob: a glob would pull gpui's `test` macro over std's.
    use super::{Board, Draft, Field, Lists, Services};
    use chrono::{TimeZone, Utc};
    use serde_json::{json, Value};
    use std::rc::Rc;

    fn lists() -> Lists { Lists { projects: Rc::new(vec![json!({ "alias": "demo", "name": "Demo" }), json!({ "alias": "other" })]), services: Services::Here(Rc::new(vec![json!({ "key": "demo:web", "name": "web", "alias": "demo" })])) } }
    fn board() -> Board { Board::Here(json!({ "statuses": ["todo", "done"], "tasks": [{ "id": "t1", "title": "Ship it", "todos": [{ "id": "d1", "text": "Tests pass" }] }] })) }
    fn now() -> i64 { Utc.with_ymd_and_hms(2026, 12, 24, 10, 0, 0).unwrap().timestamp_millis() }
    fn wrong(d: &Draft, l: &Lists, b: &Board) -> Vec<(String, &'static str)> { d.check(l, b, &Utc, now()).into_iter().map(|(f, w)| (f.key(), w)).collect() }
    fn of(v: Value) -> Draft { let mut d = Draft::new("demo"); d.type_in("name", "One"); d.type_in("prompt", "Go"); for (k, x) in v.as_object().unwrap() { d.v[k] = x.clone(); } d }

    // A6: what can never come true is not saved (the web's check()).
    #[test]
    fn what_can_never_be_met_is_refused() {
        let (l, b) = (lists(), board());
        let past = vec![("time".to_string(), "That is past: pick a later time")];
        let mut d = of(json!({ "when": { "mode": "once", "time": "09:00", "date": "2026-12-24", "days": [] } }));
        assert_eq!(wrong(&d, &l, &b), past);
        d.type_in("time", "09:59");
        assert_eq!(wrong(&d, &l, &b), vec![], "a minute's grace");
        d.type_in("time", "09:58");
        assert_eq!(wrong(&d, &l, &b), past);
        d.v["enabled"] = json!(false);
        assert_eq!(wrong(&d, &l, &b), vec![], "off, it is not waiting for that time");
        d.v["enabled"] = json!(true);
        d.type_in("date", "2026-12-25");
        d.v["conditions"] = json!([{ "type": "usage", "metric": "5h", "op": "below", "value": "" }, { "type": "terminals", "op": "below", "value": "2.5" }, { "type": "kanban", "taskId": "", "todoId": "", "status": "todo" }]);
        assert_eq!(wrong(&d, &l, &b), vec![("c0".into(), "Give a number"), ("c2".into(), "Pick a card")]);
        d.cond_number(0, "abc");
        assert_eq!(wrong(&d, &l, &b)[0], ("c0".into(), "Give a number"));
        d.cond_number(0, "40");
        assert_eq!((wrong(&d, &l, &b).len(), &d.conds()[0]["value"]), (1, &json!(40)));
    }

    #[test]
    fn every_reason_at_once_in_the_pages_order() {
        let (l, b) = (lists(), board());
        let mut d = Draft::new("");
        d.v["when"] = json!({ "mode": "once", "time": "", "date": "", "days": [] });
        d.add_cond("kanban", &b);
        let keys = |d: &Draft| wrong(d, &l, &b).into_iter().map(|x| x.0).collect::<Vec<_>>();
        assert_eq!(keys(&d), ["name", "project", "date", "time", "c0", "prompt"]);
        d.v["when"] = json!({ "mode": "recurring", "time": "09:00", "days": [] });
        d.v["action"]["kind"] = json!("command");
        assert_eq!(keys(&d), ["name", "project", "days", "c0", "command"]);
        d.v["action"]["kind"] = json!("service");
        assert_eq!(wrong(&d, &l, &b).last(), Some(&("service".into(), "Pick a service")));
        // A called one has no time, and runs a chat or a service.
        d.v["action"]["kind"] = json!("agent");
        d.seg("whenmode", "webhook", &l);
        assert_eq!((keys(&d), d.action("kind")), (vec!["name".to_string(), "project".into(), "c0".into(), "prompt".into()], "chat".into()));
        assert_eq!(wrong(&d, &l, &b).last().unwrap().1, "The chat needs a prompt");
    }

    // H11: what is gone is asked for again; what has not loaded cannot be told.
    #[test]
    fn what_is_gone_is_shown_and_asked_for() {
        let l = lists();
        let mut d = of(json!({ "conditions": [{ "type": "kanban", "taskId": "gone", "todoId": "", "status": "review" }, { "type": "kanban", "taskId": "t1", "todoId": "gone", "status": "done" }] }));
        d.v["action"] = json!({ "kind": "service", "serviceKey": "demo:old", "model": "opus-9" });
        let was = d.v.clone();
        let words = wrong(&d, &l, &board()).into_iter().map(|x| x.1).collect::<Vec<_>>();
        assert_eq!(words, ["This card is no longer there: pick another", "This subtask is no longer there: pick another", "This service is no longer there: pick another"]);
        let on = |c: super::Choice| c.words[c.on].clone();
        assert_eq!((on(d.services(&l)), on(d.models())), ("No longer there".into(), "opus-9".into()));
        let c = d.card(&d.conds()[0], &board());
        assert_eq!((on(c.card), c.todo.is_none(), on(c.status)), ("No longer there".into(), true, "review".into()));
        assert_eq!(on(d.card(&d.conds()[1], &board()).todo.unwrap()), "No longer there");
        for b in [Board::Loading, Board::Failed("The disk is full".into())] {
            assert_eq!(wrong(&d, &Lists { services: Services::Loading, ..l.clone() }, &b), vec![]);
            assert!(on(d.card(&d.conds()[0], &b).card).contains("board"));
        }
        // No service list: its own name; no project list: its own too.
        let none = |services| Lists { projects: Rc::default(), services };
        assert_eq!((on(d.services(&none(Services::Loading))), on(d.projects(&none(Services::Failed)))), ("old".into(), "demo".into()));
        assert_eq!(wrong(&d, &none(Services::Failed), &Board::Loading), vec![], "no list: it cannot be told");
        assert_eq!(d.v, was, "reading it changes nothing");
        d.v["action"]["serviceKey"] = json!("");
        assert_eq!(on(d.services(&none(Services::Loading))), "Loading the services…");
        assert_eq!(on(d.services(&none(Services::Failed))), "The services did not load");
        d.v["project"] = json!("left");
        assert_eq!(wrong(&d, &l, &Board::Loading)[0].1, "This project is no longer there: pick another");
    }

    // What a client of another day added stays with the server.
    #[test]
    fn what_it_does_not_know_stays() {
        let d = Draft::of(&json!({ "id": "s1", "name": "N", "project": "demo", "enabled": true, "retries": 3, "action": { "kind": "agent", "voice": "low" }, "when": { "mode": "recurring", "days": [1], "time": "09:00", "every": 2 }, "conditions": [{ "type": "moon" }] }));
        let p = d.payload("Asia/Karachi");
        assert_eq!((&p["action"]["voice"], &p["when"]["every"], &p["conditions"], &p["tz"]), (&json!("low"), &json!(2), &json!([{ "type": "moon" }]), &json!("Asia/Karachi")));
        assert!(p.get("retries").is_none(), "not sent: the server keeps it");
        assert_eq!(d.v["retries"], 3);
        assert!(!d.dirty());
    }

    #[test]
    fn a_new_conversation_is_asked_for_by_save() {
        let l = lists();
        let mut d = of(json!({}));
        d.seg("kind", "chat", &l);
        assert!(!d.needs_chat());
        d.seg("session", "resume", &l);
        assert!(d.needs_chat(), "it has none yet");
        d.provisioned("a1b2");
        assert!(!d.needs_chat());
        d.fresh = true;
        assert!(d.needs_chat());
        d.seg("session", "new", &l);
        assert!(!d.needs_chat() && !d.fresh);
    }

    #[test]
    fn what_was_typed_since_is_a_change() {
        let mut d = of(json!({}));
        let sent = d.v.clone();
        d.saved(sent.clone(), &json!({ "id": "n1", "webhook": { "key": "K", "secret": "S" } }));
        assert_eq!((d.dirty(), d.id(), d.hook("key")), (false, "n1".into(), "K".into()));
        let sent = d.v.clone();
        d.type_in("name", "Two");
        d.saved(sent, &json!({ "id": "n1" }));
        assert!(d.dirty());
        assert_eq!(Field::Cond(2).key(), "c2");
    }
}
