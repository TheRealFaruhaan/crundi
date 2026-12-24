//! The add / edit dialog: its boxes, its picks, its save and how it is drawn.

use super::{base, called, draft::*, in_view, list::enc, projects, rules, toast_err, toast_ok, Sched};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::rc::Rc;

/// The dialog's derived parts (renderSchedModal's), from the draft.
#[derive(Default)]
pub(super) struct Dm {
    pub(super) popts: Vec<String>,
    pub(super) pi: usize,
    pub(super) cwd_hint: String,
    pub(super) svcs: Vec<String>,
    pub(super) has_services: bool,
    pub(super) si: usize,
    pub(super) rows: Vec<Row>,
    pub(super) task_opts: Vec<String>,
    pub(super) days: [bool; 7],
    pub(super) model: usize,
    pub(super) effort: usize,
    pub(super) url: String,
    pub(super) secret: String,
}

#[derive(Default, Clone)]
pub(super) struct Row {
    pub(super) kind: String,
    pub(super) title: String,
    pub(super) op: usize,
    pub(super) task: usize,
    pub(super) todo: usize,
    pub(super) todo_opts: Vec<String>,
    pub(super) status: usize,
    pub(super) status_opts: Vec<String>,
    pub(super) task_opts: Vec<String>,
}

impl Sched {
    pub(super) fn project_services(&self, project: &str) -> Vec<Value> {
        let p = project.to_lowercase();
        self.services.iter().filter(|x| ss(x, "alias").to_lowercase() == p).cloned().collect()
    }

    pub(super) fn tasks(&self) -> Vec<Value> { self.board.as_ref().and_then(|b| b["tasks"].as_array().cloned()).unwrap_or_default() }
    pub(super) fn statuses(&self) -> Vec<String> { rules::statuses(self.board.as_ref().unwrap_or(&Value::Null)) }

    /// openSchedModal: a copy of the schedule (or a new one) with every field
    /// there; its project's board first (kanban conditions), then the dialog.
    pub(super) fn open(&mut self, id: Option<String>, cx: &mut Context<Self>) {
        let cur = crundi_shell::project(cx);
        let mut draft = match &id {
            Some(id) => {
                let Some(src) = self.schedules.iter().find(|x| ss(x, "id") == *id).cloned() else { return };
                let def = rules::default_schedule(&cur);
                let mut d = src.clone();
                d["action"] = merge(def["action"].clone(), src.get("action"));
                d["when"] = merge(def["when"].clone(), rules::effective_when(&src).as_ref());
                d["conditions"] = json!(src["conditions"].as_array().map(|a| a.iter().filter(|c| ss(c, "type") != "time").cloned().collect::<Vec<_>>()).unwrap_or_default());
                d["webhook"] = merge(def["webhook"].clone(), src.get("webhook"));
                d
            }
            None => {
                let p = if !cur.is_empty() { cur.clone() } else { projects(cx).first().map(|p| ss(p, "alias")).unwrap_or_default() };
                rules::default_schedule(&p)
            }
        };
        // A comparison by default, and a service (below): drawing puts nothing in.
        for c in draft["conditions"].as_array_mut().into_iter().flatten() {
            if ["usage", "terminals"].contains(&ss(c, "type").as_str()) && ss(c, "op").is_empty() { c["op"] = json!(rules::OPS[0]); }
        }
        let project = ss(&draft, "project");
        self.draft = Some(draft);
        self.draft_no += 1;
        let no = self.draft_no;
        self.saving = false;
        self.first_service();
        self.provisioning = false;
        self.load_board(&project, cx, move |s, window, cx| {
            if s.draft.is_none() || s.draft_no != no { return; }
            s.fill(window, cx);
            s.open_flag = true;
            s.show_dialog(window, cx);
            cx.notify();
        });
    }

    /// The project's first service, where the draft names none.
    pub(super) fn first_service(&mut self) {
        let Some(d) = self.draft.as_ref().filter(|d| ss(&d["action"], "serviceKey").is_empty()) else { return };
        let Some(k) = self.project_services(&ss(d, "project")).first().map(|s| ss(s, "key")) else { return };
        if let Some(d) = self.draft.as_mut() { d["action"]["serviceKey"] = json!(k); }
    }

    pub(super) fn load_board(&mut self, project: &str, cx: &mut Context<Self>, then: impl FnOnce(&mut Sched, &mut Window, &mut Context<Sched>) + 'static) {
        let path = format!("/api/kanban?project={}", enc(project));
        self.board = None;
        self.board_err.clear();
        self.board_gen += 1;
        let asked = self.board_gen;
        crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
            in_view(cx, move |s, window, cx| {
                if s.board_gen != asked { return; }
                match r {
                    Ok(v) if truthy(&v["ok"]) && v["board"].is_object() => s.board = Some(v["board"].clone()),
                    Ok(v) => { let e = ss(&v, "error"); s.board_err = if e.is_empty() { "the server did not say why".into() } else { e }; }
                    Err(e) => s.board_err = e,
                }
                then(s, window, cx);
            });
        });
    }

    pub(super) fn close(&mut self, cx: &mut Context<Self>) {
        self.draft = None;
        self.board = None;
        self.board_err.clear();
        self.board_gen += 1;
        self.open_flag = false;
        self.provisioning = false;
        self.draft_no += 1;
        self.saving = false;
        cx.notify();
    }

    /// Close it and its place in the modal layer (Cancel, ×, a save).
    pub(super) fn close_in(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let was = self.open_flag;
        self.close(cx);
        if was && w::modal_open(cx) { w::close_dialog(window, cx); }
    }

    /// Show the dialog in the modal layer (Esc closes it).
    pub(super) fn show_dialog(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let me = cx.entity();
        let d = cx.new(|cx| Dialog { sched: me.clone(), _sub: cx.observe(&me, |_, _, cx| cx.notify()) });
        let weak = me.downgrade();
        // (Deferred: the layer closes it from inside Sched's own update too.)
        w::modal_pinned(window, cx, T::DIALOG_W_XL, d.into(), move |_, cx| { let weak = weak.clone(); cx.defer(move |cx| { let _ = weak.update(cx, |s, cx| s.close(cx)); }); });
    }

    pub(super) fn val(e: &Entity<w::InputState>, cx: &App) -> String { e.read(cx).value().to_string() }

    pub(super) fn set(e: &Entity<w::InputState>, v: &str, window: &mut Window, cx: &mut App) {
        let v = v.to_string();
        e.update(cx, |st, cx| if st.value().as_ref() != v { st.set_value(v, window, cx) });
    }

    /// captureSchedForm: what is typed on the dialog, into the draft.
    pub(super) fn capture(&mut self, cx: &App) {
        let f = &self.f;
        let vals: Vec<String> = self.cond_vals.iter().map(|e| Self::val(e, cx)).collect();
        let Some(d) = self.draft.as_mut() else { return };
        d["name"] = json!(Self::val(&f.name, cx));
        d["when"]["time"] = json!(w::time_value(&f.time, cx));
        d["when"]["date"] = json!(w::date_value(&f.date, cx));
        let a = &mut d["action"];
        a["sessionId"] = json!(Self::val(&f.session_id, cx));
        a["prompt"] = json!(f.prompt.read(cx).value().to_string());
        a["command"] = json!(Self::val(&f.command, cx));
        a["cwd"] = json!(Self::val(&f.cwd, cx));
        called::capture(f, d, cx);
        if let Some(cs) = d["conditions"].as_array_mut() {
            for (c, v) in cs.iter_mut().zip(vals) {
                let t = ss(c, "type");
                if t == "usage" || t == "terminals" {
                    c["value"] = v.trim().parse::<f64>().ok()
                        .and_then(|n| if n.fract() == 0.0 { Some(json!(n as i64)) } else { serde_json::Number::from_f64(n).map(Value::Number) })
                        .unwrap_or_else(|| json!(v));
                }
            }
        }
    }

    /// The draft onto the dialog's text boxes (renderSchedModal's values).
    pub(super) fn fill(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(d) = self.draft.clone() else { return };
        let f = &self.f;
        let wm = &d["when"];
        let a = &d["action"];
        Self::set(&f.name, &ss(&d, "name"), window, cx);
        w::set_date(&f.date, &ss(wm, "date"), window, cx);
        w::set_time(&f.time, &{ let t = ss(wm, "time"); if t.is_empty() { "09:00".to_string() } else { t } }, window, cx);
        Self::set(&f.session_id, &ss(a, "sessionId"), window, cx);
        Self::set(&f.cwd, &ss(a, "cwd"), window, cx);
        Self::set(&f.command, &ss(a, "command"), window, cx);
        let p = ss(a, "prompt");
        f.prompt.update(cx, |st, cx| if st.value().as_ref() != p { st.set_value(p, window, cx) });
        called::fill(f, &d, window, cx);
        self.sync_conds(window, cx);
    }

    /// One number box per condition, holding the draft's value.
    pub(super) fn sync_conds(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let cs = self.draft.as_ref().and_then(|d| d["conditions"].as_array().cloned()).unwrap_or_default();
        self.cond_vals.truncate(cs.len());
        while self.cond_vals.len() < cs.len() { self.cond_vals.push(w::number_state(window, cx, "", Some(0.), None, 1.)); }
        for (c, e) in cs.iter().zip(self.cond_vals.clone()) {
            let t = ss(c, "type");
            let v = if c["value"].is_null() { if t == "usage" { "50".into() } else { "1".into() } } else { ss(c, "value") };
            Self::set(&e, &v, window, cx);
        }
    }

    /// renderSchedModal: the derived parts. The draft is only read: what it
    /// holds and a list does not have is shown as "No longer there" (`save`
    /// asks for another), and a board that has not loaded says so.
    pub(super) fn model(&self, cx: &App) -> Dm {
        let projects = projects(cx);
        let tasks = self.tasks();
        let statuses = self.statuses();
        let base = base(cx);
        let Some(d) = self.draft.as_ref() else { return Dm::default() };
        let mut m = Dm::default();

        let project = ss(d, "project");
        let pi = projects.iter().position(|p| ss(p, "alias").to_lowercase() == project.to_lowercase());
        // No list yet (or none came): the draft's own project, not "No longer there".
        if projects.is_empty() && !project.is_empty() { m.popts = vec![project.clone()]; }
        else if projects.is_empty() { m.popts = vec!["No projects".into()]; } else {
            m.popts = projects.iter().map(|p| { let n = ss(p, "name"); if n.is_empty() { ss(p, "alias") } else { n } }).collect();
            m.pi = rules::or_gone(&mut m.popts, pi, &project, "\u{2014} pick project \u{2014}", rules::GONE);
        }
        m.cwd_hint = pi.map(|i| ss(&projects[i], "path")).filter(|x| !x.is_empty()).unwrap_or_else(|| "/absolute/path".into());

        let svcs = self.project_services(&project);
        let key = ss(&d["action"], "serviceKey");
        m.has_services = !svcs.is_empty();
        if self.state != "ok" {
            // The list has not loaded (or did not): it cannot be told whether
            // the service is still there, so it is shown by its own name.
            let own = key.strip_prefix(&format!("{project}:")).unwrap_or(&key).to_string();
            m.svcs = vec![if !key.is_empty() { own } else if self.state == "error" { SERVICES_FAILED.into() } else { SERVICES_WAIT.into() }];
            m.si = 0;
        } else {
            m.svcs = svcs.iter().map(|x| ss(x, "name")).collect();
            m.si = rules::or_gone(&mut m.svcs, svcs.iter().position(|x| ss(x, "key") == key), &key, if svcs.is_empty() { "No services for this project" } else { "\u{2014} pick service \u{2014}" }, rules::GONE);
        }

        m.task_opts = std::iter::once("\u{2014} pick task \u{2014}".to_string()).chain(tasks.iter().map(|t| ss(t, "title"))).collect();
        for c in d["conditions"].as_array().into_iter().flatten() {
            let t = ss(c, "type");
            match t.as_str() {
                "usage" | "terminals" => m.rows.push(Row {
                    kind: t.clone(),
                    title: if t == "terminals" { "Open terminals".into() } else if ss(c, "metric") == "week" { "Weekly usage".into() } else { "5h usage".into() },
                    op: rules::OPS.iter().position(|o| *o == ss(c, "op")).unwrap_or(0), ..Default::default()
                }),
                "kanban" => m.rows.push(self.card_row(c, &tasks, &statuses, &m.task_opts)),
                _ => m.rows.push(Row { kind: t.clone(), title: t.clone(), ..Default::default() }),
            }
        }
        let wm = &d["when"];
        for i in 0..7 { m.days[i] = wm["days"].as_array().map(|a| a.iter().any(|x| x.as_i64() == Some(i as i64))).unwrap_or(false); }
        let idx = |list: &[&str], v: &str| list.iter().position(|x| *x == v).map(|i| i + 1).unwrap_or(0);
        m.model = idx(&rules::MODELS, &ss(&d["action"], "model"));
        m.effort = idx(&rules::EFFORTS, &ss(&d["action"], "effort"));
        (m.url, m.secret) = called::url_secret(d, &base);
        m
    }

    /// A card's condition as its row shows it.
    pub(super) fn card_row(&self, c: &Value, tasks: &[Value], statuses: &[String], task_opts: &[String]) -> Row {
        let mut r = Row { kind: "kanban".into(), title: "Kanban".into(), ..Default::default() };
        let (task, todo, st) = (ss(c, "taskId"), ss(c, "todoId"), ss(c, "status"));
        if self.board.is_none() {
            // Nothing to pick from, and nothing is changed. (A press on the one that did not load asks again.)
            r.task_opts = vec![if self.board_err.is_empty() { BOARD_WAIT } else { BOARD_FAILED }.into()];
            r.todo_opts = vec![if todo.is_empty() { "whole task" } else { "a subtask" }.into()];
        } else {
            r.task_opts = task_opts.to_vec();
            let ti = tasks.iter().position(|x| ss(x, "id") == task);
            r.task = rules::or_gone(&mut r.task_opts, if task.is_empty() { Some(0) } else { ti.map(|i| i + 1) }, &task, "", rules::GONE);
            let todos: Vec<Value> = ti.and_then(|i| tasks[i]["todos"].as_array().cloned()).unwrap_or_default();
            r.todo_opts = std::iter::once("whole task".to_string()).chain(todos.iter().map(|x| ss(x, "text"))).collect();
            r.todo = rules::or_gone(&mut r.todo_opts, if todo.is_empty() { Some(0) } else { todos.iter().position(|x| ss(x, "id") == todo).map(|i| i + 1) }, &todo, "", rules::GONE);
        }
        let keys = rules::cond_statuses(c, statuses);
        r.status_opts = if todo.is_empty() { keys.iter().map(|x| rules::label(x)).collect() } else { keys.clone() };
        r.status = rules::or_gone(&mut r.status_opts, keys.iter().position(|k| *k == st), &st, "\u{2014} pick status \u{2014}", &rules::label(&st));
        r
    }

    pub(super) fn seg(&mut self, group: &str, v: &str, cx: &mut Context<Self>) {
        self.capture(cx);
        let Some(d) = self.draft.as_mut() else { return };
        match group {
            "kind" => { d["action"]["kind"] = json!(v); self.first_service(); }
            "whenmode" => d["when"]["mode"] = json!(v),
            "hookauth" => d["webhook"]["auth"] = json!(v),
            g => d["action"][g] = json!(v), // mode | session | op | agent
        }
        cx.notify();
    }

    pub(super) fn day(&mut self, i: i64, cx: &mut Context<Self>) {
        self.capture(cx);
        let Some(d) = self.draft.as_mut() else { return };
        let mut days: Vec<i64> = d["when"]["days"].as_array().map(|a| a.iter().filter_map(|x| x.as_i64()).collect()).unwrap_or_default();
        if let Some(p) = days.iter().position(|x| *x == i) { days.remove(p); } else { days.push(i); days.sort(); }
        d["when"]["days"] = json!(days);
        cx.notify();
    }

    pub(super) fn pick(&mut self, field: &str, i: usize, cx: &mut Context<Self>) {
        self.capture(cx);
        match field {
            "project" => {
                let Some(p) = projects(cx).get(i).map(|p| ss(p, "alias")) else { return };
                if self.draft.as_ref().is_some_and(|d| ss(d, "project") == p) { return; }
                // A new project: its board (for kanban conditions) and its first service. The conditions stay.
                if let Some(d) = self.draft.as_mut() { d["project"] = json!(p); d["action"]["serviceKey"] = json!(""); }
                self.first_service();
                self.load_board(&p, cx, |_, _, cx| cx.notify());
            }
            "model" | "effort" => {
                let list: &[&str] = if field == "model" { &rules::MODELS } else { &rules::EFFORTS };
                let v = if i == 0 { String::new() } else { list.get(i - 1).map(|x| x.to_string()).unwrap_or_default() };
                if let Some(d) = self.draft.as_mut() { d["action"][field] = json!(v); }
            }
            "service" => {
                let p = self.draft.as_ref().map(|d| ss(d, "project")).unwrap_or_default();
                let Some(k) = self.project_services(&p).get(i).map(|x| ss(x, "key")) else { return };
                if let Some(d) = self.draft.as_mut() { d["action"]["serviceKey"] = json!(k); }
            }
            _ => return,
        }
        cx.notify();
    }

    pub(super) fn cond_pick(&mut self, ci: usize, field: &str, i: usize, cx: &mut Context<Self>) {
        self.capture(cx);
        if matches!(field, "task" | "todo") && self.board.is_none() {
            if self.board_err.is_empty() { return; }
            let p = self.draft.as_ref().map(|d| ss(d, "project")).unwrap_or_default();
            self.load_board(&p, cx, |_, _, cx| cx.notify());
            cx.notify();
            return;
        }
        let tasks = self.tasks();
        let statuses = self.statuses();
        let Some(c) = self.draft.as_mut().and_then(|d| d["conditions"].get_mut(ci)) else { return };
        // The first entry is none; the one past the end is what is no longer there, and stays.
        let id_at = |list: &[Value]| if i == 0 { Some(String::new()) } else { list.get(i - 1).map(|t| ss(t, "id")) };
        match field {
            "op" => c["op"] = json!(rules::OPS.get(i).copied().unwrap_or("below")),
            // Another card or subtask (the web's): the board's first status, "done" for a subtask.
            "task" => {
                let Some(id) = id_at(&tasks) else { return };
                if id != ss(c, "taskId") { c["taskId"] = json!(id); c["todoId"] = json!(""); c["status"] = json!(statuses.first().cloned().unwrap_or_default()); }
            }
            "todo" => {
                let todos = tasks.iter().find(|t| ss(t, "id") == ss(c, "taskId")).and_then(|t| t["todos"].as_array().cloned()).unwrap_or_default();
                let Some(id) = id_at(&todos) else { return };
                if id != ss(c, "todoId") {
                    c["status"] = json!(if id.is_empty() { statuses.first().cloned().unwrap_or_default() } else { "done".to_string() });
                    c["todoId"] = json!(id);
                }
            }
            "status" => { let Some(v) = rules::cond_statuses(c, &statuses).get(i).cloned() else { return }; c["status"] = json!(v); }
            _ => {}
        }
        cx.notify();
    }

    pub(super) fn add_cond(&mut self, t: &str, window: &mut Window, cx: &mut Context<Self>) {
        self.capture(cx);
        let first = self.statuses().first().cloned().unwrap_or_default();
        let c = rules::new_cond(t, if self.board.is_some() { &first } else { "" });
        if let Some(a) = self.draft.as_mut().and_then(|d| d["conditions"].as_array_mut()) { a.push(c); }
        self.sync_conds(window, cx);
        cx.notify();
    }

    pub(super) fn remove_cond(&mut self, ci: usize, window: &mut Window, cx: &mut Context<Self>) {
        self.capture(cx);
        if let Some(a) = self.draft.as_mut().and_then(|d| d["conditions"].as_array_mut()) { if ci < a.len() { a.remove(ci); } }
        self.sync_conds(window, cx);
        cx.notify();
    }

    /// saveSchedule: check, then add or update; a new webhook schedule stays
    /// open to show its URL. The answer is for the opening it was pressed
    /// in: for another it only reloads the list. What was typed while it
    /// was on its way stays on show, unsaved.
    pub(super) fn save(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.saving { return; }
        self.capture(cx);
        let Some(mut d) = self.draft.clone() else { return };
        normed(&mut d);
        if let Err(e) = rules::validate(&d, chrono::Local::now().naive_local()) { toast_err(window, cx, e); return; }
        let services = self.project_services(&ss(&d, "project"));
        if let Err(e) = rules::still_there(&d, &projects(cx), (self.state == "ok").then_some(&services[..]), self.board.as_ref()) { toast_err(window, cx, e); return; }
        self.draft = Some(d.clone());
        let hook = ss(&d["when"], "mode") == "webhook";
        let id = ss(&d, "id");
        let sent = payload(&d);
        let body = if id.is_empty() { json!({ "action": "add", "schedule": sent }) } else { json!({ "action": "update", "id": id, "schedule": sent }) };
        let no = self.draft_no;
        self.saving = true;
        cx.notify();
        crundi_shell::call(cx, move |api| api.post("/api/schedules", &body), move |r, cx| {
            in_view(cx, move |s, window, cx| {
                let mine = s.draft_no == no && s.draft.is_some();
                if mine { s.saving = false; cx.notify(); }
                let res = match r {
                    Ok(v) => { if !truthy(&v["ok"]) { let e = ss(&v, "error"); toast_err(window, cx, &format!("Save failed: {}", if e.is_empty() { "unknown" } else { &e })); } v }
                    Err(e) => { toast_err(window, cx, &format!("Error: {e}")); json!({ "ok": false }) }
                };
                if !truthy(&res["ok"]) { return; }
                s.load(cx);
                if !mine { return; }
                s.capture(cx);
                let made = id.is_empty() && res["schedule"].is_object();
                if hook && made {
                    if let Some(d) = s.draft.as_mut() { called::adopt_saved(d, &res["schedule"]); }
                    s.fill(window, cx);
                    toast_ok(window, cx, "Saved. Its URL is below.");
                    cx.notify();
                    return;
                }
                // Typed while it was on its way: it stays open with that (a
                // new one is the saved one now, so the next Save updates it).
                let now = s.draft.clone().map(|mut d| { normed(&mut d); payload(&d) });
                if now.is_some_and(|now| strip_tz(now) != strip_tz(sent.clone())) {
                    if made { if let Some(d) = s.draft.as_mut() { d["id"] = res["schedule"]["id"].clone(); } }
                    toast_ok(window, cx, "Saved. What you changed since is not saved yet.");
                    cx.notify();
                    return;
                }
                s.close_in(window, cx);
            });
        });
    }

    /// provisionChatConversation: save what is on show, then have the server
    /// open a chat, say hello and keep its session id.
    pub(super) fn provision(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(d0) = self.draft.clone() else { return };
        let id = ss(&d0, "id");
        if id.is_empty() { toast_err(window, cx, "Save the schedule first"); return; }
        self.capture(cx);
        let Some(d) = self.draft.clone() else { return };
        let no = self.draft_no;
        self.provisioning = true;
        cx.notify();
        let upd = json!({ "action": "update", "id": id, "schedule": { "name": d["name"], "project": d["project"], "enabled": d["enabled"], "action": d["action"], "when": d["when"], "conditions": d["conditions"] } });
        let pid = id.clone();
        crundi_shell::call(cx, move |api| {
            let sd = api.post("/api/schedules", &upd)?;
            if !truthy(&sd["ok"]) { let e = ss(&sd, "error"); return Ok(json!({ "ok": false, "error": if e.is_empty() { "Could not save first".to_string() } else { e } })); }
            api.post("/api/schedules", &json!({ "action": "provisionChat", "id": pid }))
        }, move |r, cx| {
            in_view(cx, move |s, window, cx| {
                let mine = s.draft_no == no && s.draft.as_ref().map(|d| ss(d, "id")) == Some(id.clone());
                if mine { s.provisioning = false; cx.notify(); }
                let res = match r { Ok(v) => v, Err(e) => json!({ "ok": false, "error": e }) };
                if !truthy(&res["ok"]) { let e = ss(&res, "error"); toast_err(window, cx, if e.is_empty() { "Failed" } else { &e }); return; }
                if !mine { s.load(cx); return; }
                s.capture(cx);
                let sid = ss(&res, "sessionId");
                if let Some(d) = s.draft.as_mut() { d["action"]["session"] = json!("resume"); d["action"]["sessionId"] = json!(sid); }
                s.fill(window, cx);
                toast_ok(window, cx, "Conversation created");
            });
        });
    }
}

// Whether the dialog is on show lives beside the draft (the draft is set
// before its board loads; the dialog shows once it has).
impl Sched {
    pub(super) fn is_open(&self) -> bool { self.open_flag && self.draft.is_some() }
}

// ─── What it draws ───

/// A card's condition while its board has not loaded.
pub(super) const BOARD_WAIT: &str = "Loading the board\u{2026}";
pub(super) const BOARD_FAILED: &str = "The board did not load. Try again";
/// The service box while the list of services has not loaded.
pub(super) const SERVICES_WAIT: &str = "Loading the services\u{2026}";
pub(super) const SERVICES_FAILED: &str = "The services did not load";

/// A field's label (.sm-label) with its hint (.sm-hint, not upper case).
pub(super) fn label(text: &'static str, hint: &str, first: bool) -> Div {
    div().flex().items_center().gap(T::SP_4).when(!first, |d| d.pt(T::SP_12)).pb(T::SP_4)
        .child(w::field_label(text))
        .when(!hint.is_empty(), |d| d.child(div().flex_1().min_w_0().text_size(T::TEXT_11).text_color(T::text_muted()).child(hint.to_string())))
}

/// A note under a field (.sm-note).
pub(super) fn note(text: impl Into<SharedString>) -> Div {
    div().pt(T::SP_6).text_size(T::TEXT_12).line_height(relative(T::LH_COMPOSER)).text_color(T::text_muted()).child(text.into())
}

pub(super) fn opts(v: &[String]) -> Vec<SharedString> { v.iter().map(|s| SharedString::from(s.clone())).collect() }

impl Sched {
    pub(super) fn weak_pick(cx: &mut Context<Self>, f: impl Fn(&mut Sched, usize, &mut Window, &mut Context<Sched>) + 'static) -> impl Fn(usize, &mut Window, &mut App) + 'static {
        let me = cx.entity().downgrade();
        let f = Rc::new(f);
        move |i, window, cx| { let f = f.clone(); let _ = me.update(cx, |s, cx| f(s, i, window, cx)); }
    }

    /// The web's .sm-seg (`w::option_buttons`: they wrap when narrow).
    pub(super) fn seg_ctl(&self, id: &'static str, group: &'static str, labels: &[&'static str], keys: &'static [&'static str], on: usize, cx: &mut Context<Self>) -> Div {
        let me = cx.entity().downgrade();
        let opts: Vec<(&str, &str)> = keys.iter().copied().zip(labels.iter().copied()).collect();
        let cur = keys.get(on).copied().unwrap_or("");
        w::option_buttons(id, &opts, cur, false, move |k, _, cx| {
            let k = keys.iter().copied().find(|x| *x == k).unwrap_or("");
            let _ = me.update(cx, |s, cx| s.seg(group, k, cx));
        })
    }

    pub(super) fn model_effort(&self, m: &Dm, cx: &mut Context<Self>) -> Div {
        let mo: Vec<SharedString> = std::iter::once("Default").chain(rules::MODELS).map(SharedString::from).collect();
        let ef: Vec<SharedString> = std::iter::once("Default").chain(rules::EFFORTS).map(SharedString::from).collect();
        div().flex().gap(T::SP_10)
            .child(div().flex().flex_col().flex_1().child(label("MODEL", "", false))
                .child(w::dropdown_of("sched-model", mo, m.model, false, true, Self::weak_pick(cx, |s, i, _, cx| s.pick("model", i, cx)))))
            .child(div().flex().flex_col().flex_1().child(label("EFFORT", "", false))
                .child(w::dropdown_of("sched-effort", ef, m.effort, false, true, Self::weak_pick(cx, |s, i, _, cx| s.pick("effort", i, cx)))))
    }

    pub(super) fn mode_seg(&self, mode: &str, cx: &mut Context<Self>) -> Div {
        div().flex().flex_col().child(label("MODE", "", false))
            .child(self.seg_ctl("sched-mode", "mode", &["Normal", "Skip permissions"], &["normal", "skip"], if mode == "skip" { 1 } else { 0 }, cx))
    }

    /// An extra condition (.sm-cond): its label, its fields, × to remove.
    pub(super) fn cond_row(&self, i: usize, r: &Row, cx: &mut Context<Self>) -> AnyElement {
        let mut d = w::inset()
            .child(div().text_size(T::TEXT_12).font_weight(T::W_SEMIBOLD).text_color(T::text_secondary()).child(r.title.clone()));
        if r.kind != "kanban" {
            let ops: Vec<SharedString> = rules::OPS.iter().map(|o| SharedString::from(*o)).collect();
            d = d.child(div().w(T::SP_48 * 2.).child(w::dropdown_of(("sched-cop", i), ops, r.op, false, true, Self::weak_pick(cx, move |s, k, _, cx| s.cond_pick(i, "op", k, cx)))));
            if let Some(e) = self.cond_vals.get(i) { d = d.child(div().w(T::SP_48 * 2.).child(w::number_input(e))); }
            if r.kind == "usage" { d = d.child(div().text_size(T::TEXT_13).text_color(T::text_secondary()).child("%")); }
            d = d.child(div().flex_1());
        } else {
            d = d.child(div().flex_1().min_w_0().child(w::dropdown_of(("sched-ctask", i), opts(&r.task_opts), r.task, false, true, Self::weak_pick(cx, move |s, k, _, cx| s.cond_pick(i, "task", k, cx)))))
                .child(div().flex_1().min_w_0().child(w::dropdown_of(("sched-ctodo", i), opts(&r.todo_opts), r.todo, false, true, Self::weak_pick(cx, move |s, k, _, cx| s.cond_pick(i, "todo", k, cx)))))
                .child(div().flex_1().min_w_0().child(w::dropdown_of(("sched-cst", i), opts(&r.status_opts), r.status, false, true, Self::weak_pick(cx, move |s, k, _, cx| s.cond_pick(i, "status", k, cx)))));
        }
        d.child(w::icon_button(("sched-cx", i), IconName::X, "Remove").on_click(cx.listener(move |s, _, window, cx| s.remove_cond(i, window, cx))))
            .into_any_element()
    }

    /// The add/edit dialog (#sched-modal): its head, the body, Cancel and Save.
    pub(super) fn render_dialog(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let m = self.model(cx);
        let Some(d) = self.draft.clone() else { return div().into_any_element() };
        let f = &self.f;
        // The folder's placeholder: the project's path.
        let hint = m.cwd_hint.clone();
        if self.ph.0 != hint { self.ph.0 = hint.clone(); f.cwd.update(cx, |st, cx| st.set_placeholder(hint, window, cx)); }
        let wm = d["when"].clone();
        let a = d["action"].clone();
        let mode = ss(&wm, "mode");
        let hook = mode == "webhook";
        let kind = ss(&a, "kind");
        let session = ss(&a, "session");
        let editing = !ss(&d, "id").is_empty();
        let f = &self.f;
        let mut body = div().flex().flex_col().px(T::SP_16).py(T::SP_12)
            .child(label("NAME", "", true)).child(w::input(&f.name))
            .child(label("PROJECT", "", false))
            .child(w::dropdown_of("sched-project", opts(&m.popts), m.pi, false, true, Self::weak_pick(cx, |s, i, _, cx| s.pick("project", i, cx))))
            .child(label("WHEN", "", false))
            .child(self.seg_ctl("sched-when", "whenmode", &["One-time", "Recurring", "When called"], &["once", "recurring", "webhook"],
                if mode == "once" { 0 } else if hook { 2 } else { 1 }, cx));
        if hook {
            body = body.child(called::section(self, &d, &m, window, cx));
        } else {
            let mut row = div().flex().flex_wrap().items_center().gap(T::SP_10).pt(T::SP_6);
            if mode == "once" {
                row = row.child(div().w(T::SP_48 * 3.).child(w::date_input(&self.f.date)));
            } else {
                let mut days = div().flex().gap(T::SP_4);
                for (i, n) in rules::DAYS.iter().enumerate() {
                    days = days.child(w::day_toggle(("sched-day", i), *n, m.days[i])
                        .on_click(cx.listener(move |s, _, _, cx| s.day(i as i64, cx))));
                }
                row = row.child(days);
            }
            row = row.child(div().w(T::SP_48 * 2.).child(w::time_input(&self.f.time)));
            body = body.child(row);
        }
        body = body.child(label("ACTION", "", false))
            .child(self.seg_ctl("sched-kind", "kind", &["Agent", "Background chat", "CLI command", "Service"], &["agent", "chat", "command", "service"],
                match kind.as_str() { "chat" => 1, "command" => 2, "service" => 3, _ => 0 }, cx));
        let f = &self.f;
        match kind.as_str() {
            "agent" => {
                body = body.child(label("AGENT", "", false))
                    .child(self.seg_ctl("sched-agent", "agent", &["Claude"], &["claude"], 0, cx))
                    .child(self.model_effort(&m, cx))
                    .child(self.mode_seg(&ss(&a, "mode"), cx))
                    .child(label("SESSION", "", false))
                    .child(self.seg_ctl("sched-session", "session", &["New", "Continue last", "Resume id"], &["new", "continue", "resume"],
                        match session.as_str() { "continue" => 1, "resume" => 2, _ => 0 }, cx))
                    .when(session == "resume", |b| b.child(div().pt(T::SP_6).child(w::input(&f.session_id))))
                    .child(label("PROMPT", "", false))
                    .child(w::textarea(&f.prompt))
                    .child(note("Tip: you can include slash commands like /frontend-design or /loop right in the prompt — they run just like typing them in the terminal."));
            }
            "chat" => {
                let sid = ss(&a, "sessionId");
                body = body.child(note("Opens a chat, runs the prompt, and closes itself when the work finishes. It stays open if it needs you or hits an error, and it will not close while it is waiting on a background command."))
                    .child(self.model_effort(&m, cx))
                    .child(self.mode_seg(&ss(&a, "mode"), cx))
                    .child(label("FOLDER", "(blank = the project root)", false)).child(w::input(&self.f.cwd))
                    .child(label("CONVERSATION", "", false))
                    .child(self.seg_ctl("sched-conv", "session", &["Fresh each run", "One ongoing chat"], &["new", "resume"], if session == "resume" { 1 } else { 0 }, cx));
                let busy = self.provisioning;
                if session == "resume" && !sid.is_empty() {
                    body = body.child(div().flex().items_center().gap(T::SP_6).pt(T::SP_6)
                        .child(div().text_size(T::TEXT_12).text_color(T::text_muted()).child("Resuming"))
                        .child(w::tag(sid.chars().take(8).collect::<String>(), "accent"))
                        .child(div().text_size(T::TEXT_12).text_color(T::text_muted()).child("…"))
                        .child(w::disabled(w::button("sched-prov", if busy { "Creating…" } else { "Start a new one" }), busy)
                            .on_click(cx.listener(|s, _, window, cx| s.provision(window, cx)))));
                } else if session == "resume" && editing {
                    body = body.child(div().flex().items_center().gap(T::SP_6).pt(T::SP_6)
                        .child(div().text_size(T::TEXT_12).text_color(T::text_muted()).child("No conversation yet."))
                        .child(w::disabled(w::primary("sched-prov", if busy { "Creating…" } else { "Create it now" }), busy)
                            .on_click(cx.listener(|s, _, window, cx| s.provision(window, cx))))
                        .child(div().flex_1().min_w_0().text_size(T::TEXT_12).text_color(T::text_muted()).child("— this opens a chat, says hello, and keeps its id.")));
                } else if session == "resume" {
                    body = body.child(note("Save the schedule first, then create the conversation."));
                }
                let f = &self.f;
                body = body.child(label("PROMPT", "", false)).child(w::textarea(&f.prompt))
                    .when(hook, |b| b.child(note("Read the call with {{payload.some.field}} (arrays by index: {{payload.alerts.0.labels.alertname}}), {{headers.name}}, {{date}}. Anything a call does not have comes out empty and never stops it, and the chat always gets the full request as well.")))
                    .child(note("The job can rewrite this prompt for its next run with the schedule_update tool, so it can leave notes for itself."));
            }
            "command" => { body = body.child(label("COMMAND", "", false)).child(w::input(&f.command)); }
            "service" => {
                let op = { let o = ss(&a, "op"); if o.is_empty() { "start".to_string() } else { o } };
                body = body.child(label("SERVICE", "", false))
                    .child(w::dropdown_of("sched-service", opts(&m.svcs), m.si, !m.has_services, true, Self::weak_pick(cx, |s, i, _, cx| s.pick("service", i, cx))))
                    .child(label("OPERATION", "", false))
                    .child(self.seg_ctl("sched-op", "op", &["Start if stopped", "Stop if running", "Toggle"], &["start", "stop", "toggle"],
                        match op.as_str() { "stop" => 1, "toggle" => 2, _ => 0 }, cx));
            }
            _ => {}
        }
        // The prompt's placeholder follows the action (the web's).
        let ph = if kind == "chat" { if hook { "Look into this alert: {{payload.message}}" } else { "What should it do each time?" } } else { "What should the agent do?" };
        if self.ph.1 != ph { self.ph.1 = ph; self.f.prompt.update(cx, |st, cx| st.set_placeholder(ph, window, cx)); }

        body = body.child(label("EXTRA CONDITIONS", "(optional — all must be true)", false));
        let mut conds = div().flex().flex_col().gap(T::SP_6);
        for (i, r) in m.rows.iter().enumerate() { conds = conds.child(self.cond_row(i, r, cx)); }
        body = body.child(conds).child(div().flex().flex_wrap().gap(T::SP_6).pt(if m.rows.is_empty() { T::SP_4 } else { T::SP_6 })
            .child(w::button("sched-c-usage", "+ 5h usage").on_click(cx.listener(|s, _, window, cx| s.add_cond("usage", window, cx))))
            .child(w::button("sched-c-week", "+ Weekly usage").on_click(cx.listener(|s, _, window, cx| s.add_cond("usage-week", window, cx))))
            .child(w::button("sched-c-term", "+ Open terminals").on_click(cx.listener(|s, _, window, cx| s.add_cond("terminals", window, cx))))
            .child(w::button("sched-c-kanban", "+ Kanban status").on_click(cx.listener(|s, _, window, cx| s.add_cond("kanban", window, cx)))));

        let foot = w::modal_foot()
            .child(w::button("sched-cancel", "Cancel").on_click(cx.listener(|s, _, window, cx| s.close_in(window, cx))))
            .child(w::disabled(w::primary("sched-save", if self.saving { "Saving\u{2026}" } else { "Save" }), self.saving).on_click(cx.listener(|s, _, window, cx| s.save(window, cx))));
        let me = cx.entity().downgrade();
        let head = w::modal_head("sched-x", if editing { "Edit schedule" } else { "New schedule" }, false, move |_, window, cx| { let _ = me.update(cx, |s, cx| s.close_in(window, cx)); });
        // The head and footer stay in view; the form scrolls (the web's
        // .sm-head / .sm-bodyscroll / .sm-foot). A click outside closes it.
        w::dialog("sched-body", head, body, Some(foot.into_any_element())).track_focus(&self.focus).into_any_element()
    }
}

/// The add / edit dialog's body, in the one modal layer (its head, the
/// form, Cancel and Save): drawn from `Sched`, redrawn when it changes.
pub struct Dialog { sched: Entity<Sched>, _sub: Subscription }

impl Render for Dialog {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.sched.update(cx, |s, cx| s.render_dialog(window, cx))
    }
}
