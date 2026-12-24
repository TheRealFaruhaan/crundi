//! Schedules (the list, the add / edit dialog) and webhooks: the web's
//! loadSchedules, renderSchedules, openSchedModal, renderSchedModal,
//! captureSchedForm, saveSchedule, provisionChatConversation
//! (src/webapp-html.js), as native-gpui's planning/schedule.rs has them.
//!
//! One entity (`Sched`) holds the list, the dialog's draft (a JSON object, as
//! the web's scheduleDraft) and the dialog's text boxes; the boxes are read
//! back into the draft (`capture`) before any change to it, as the web does.
//! The list loads whole on show, after every change and on the server's
//! `schedule` event. On v2's rules: `Sched` is the tab's cached leaf (the
//! list, a virtualised one); the dialog is drawn in the one modal layer by
//! `Dialog`, a view that observes `Sched`.

mod called;
mod draft;
mod list;
mod page;
pub(crate) mod rules;

use crundi_core::live::Event;
use crundi_shell::Stores;
use crundi_theme::T;
use crundi_widgets as w;
use draft::*;
use gpui::*;
use serde_json::{json, Value};

// ─── Small helpers ───

/// The projects as the server lists them (alias, name, path).
fn projects(cx: &App) -> Vec<Value> {
    let p = crundi_shell::stores(cx).projects.read(cx);
    p.list.iter().map(|x| json!({ "alias": x.alias, "name": x.name, "path": p.path_of(&x.alias) })).collect()
}
fn base(cx: &App) -> String { crundi_shell::api(cx).map(|a| a.base().to_string()).unwrap_or_default() }

fn toast_err(window: &mut Window, cx: &mut App, t: &str) { w::toast(window, cx, t.to_string(), w::Toast::Error); }
fn toast_ok(window: &mut Window, cx: &mut App, t: &str) { w::toast(window, cx, t.to_string(), w::Toast::Success); }

/// The window, later (a server's answer), with the screen.
fn in_view(cx: &mut App, f: impl FnOnce(&mut Sched, &mut Window, &mut Context<Sched>) + 'static) {
    let Some(e) = get(cx) else { return };
    if let Some(h) = cx.windows().first().copied() {
        let _ = cx.update_window(h, move |_, window, cx| e.update(cx, |s, cx| f(s, window, cx)));
    }
}

// ─── The state ───

struct Fields {
    name: Entity<w::InputState>,
    /// The web's `type="date"` and `type="time"` boxes.
    date: Entity<gpui_component::date_picker::DatePickerState>,
    time: Entity<gpui_component::time_field::TimeFieldState>,
    session_id: Entity<w::InputState>,
    cwd: Entity<w::InputState>,
    command: Entity<w::InputState>,
    sig: Entity<w::InputState>,
    ts: Entity<w::InputState>,
    idem: Entity<w::InputState>,
    /// Read-only, selected whole on a click (the web's `readonly onfocus="this.select()"`).
    url: Entity<w::ReadOnly>,
    secret: Entity<w::ReadOnly>,
    prompt: Entity<w::TextareaState>,
}

pub struct Sched {
    schedules: Vec<Value>,
    services: Vec<Value>,
    /// The toolbar's filter off (the web's scheduleFilter, on by default).
    all: bool,
    load_gen: u64,
    /// "loading", "error", "ok".
    state: &'static str,
    error: String,
    /// The schedule on the dialog (None: closed) and its project's board (kanban conditions).
    draft: Option<Value>,
    board: Option<Value>,
    /// Why the board did not load ("" while it does, and once it has).
    board_err: String,
    /// The board asked for last (an answer for the one before is old news).
    board_gen: u64,
    /// The dialog on show (once the draft's board has loaded).
    open_flag: bool,
    /// The folder's and the prompt's placeholders on show.
    ph: (String, &'static str),
    provisioning: bool,
    /// The opening of the dialog on show: an answer carries the one it was
    /// asked from, and for another it only reloads the list.
    draft_no: u64,
    /// Save pressed and not answered yet (a second press is refused).
    saving: bool,
    f: Fields,
    /// One number box per extra condition (used by usage and terminals rows).
    cond_vals: Vec<Entity<w::InputState>>,
    focus: FocusHandle,
    /// The list (virtualised; reset when a load replaces it).
    list: ListState,
}

struct Handle(Entity<Sched>);
impl Global for Handle {}

fn get(cx: &App) -> Option<Entity<Sched>> { cx.try_global::<Handle>().map(|h| h.0.clone()) }

fn ensure(window: &mut Window, cx: &mut App) -> Entity<Sched> {
    if let Some(e) = get(cx) { return e; }
    let e = cx.new(|cx| Sched::new(window, cx));
    cx.set_global(Handle(e.clone()));
    e.update(cx, |s, cx| s.load(cx));
    e
}

impl Sched {
    fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let inp = |ph: &str, window: &mut Window, cx: &mut Context<Self>| { let ph = ph.to_string(); cx.new(|cx| w::InputState::new(window, cx).placeholder(ph)) };
        let f = Fields {
            name: inp("My scheduled task", window, cx),
            date: w::date_state(window, cx, ""),
            time: w::time_state(window, cx, "09:00"),
            session_id: inp("session id e.g. 8441d374-fd1a-...", window, cx),
            cwd: inp("/absolute/path", window, cx),
            command: inp("e.g. npm run build", window, cx),
            sig: inp("", window, cx),
            ts: inp("X-Grafana-Alerting-Signature-Timestamp", window, cx),
            idem: inp("{{payload.messageId}}", window, cx),
            url: cx.new(|cx| w::ReadOnly::new(window, cx, "")),
            secret: cx.new(|cx| w::ReadOnly::new(window, cx, "")),
            prompt: cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(3, 10).placeholder("What should the agent do?")),
        };
        Sched {
            schedules: vec![], services: vec![], all: false, load_gen: 0, state: "loading", error: String::new(),
            draft: None, board: None, board_err: String::new(), board_gen: 0, open_flag: false, ph: (String::new(), ""), provisioning: false, draft_no: 0, saving: false, f, cond_vals: vec![],
            focus: cx.focus_handle(), list: ListState::new(0, ListAlignment::Top, T::SP_48 * 4.),
        }
    }
}

impl Render for Sched {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("schedule");
        let main = match self.state {
            // Loading: nothing yet; an error: its words (the web's .git-empty).
            "loading" => div().into_any_element(),
            "error" => w::empty(self.error.clone()).into_any_element(),
            _ => self.render_list(cx),
        };
        div().flex().flex_col().size_full().bg(T::bg()).child(main)
    }
}

/// The Schedule tab's view (layout: the list is the cached leaf).
pub struct Tab(Entity<Sched>);
impl Render for Tab {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.0.clone().cached(StyleRefinement::default().size_full()))
    }
}

// ─── The part's hooks (lib.rs) ───

/// The Schedule tab's view (Schedules has no workbench panel).
pub fn tab(_: &Stores, window: &mut Window, cx: &mut App) -> AnyView {
    let e = ensure(window, cx);
    e.update(cx, |s, cx| s.load(cx));
    cx.new(|_| Tab(e)).into()
}

/// The list again (its tab came into view).
pub fn reload(cx: &mut App) { if let Some(h) = get(cx) { h.update(cx, |s, cx| s.load(cx)); } }

fn shown(cx: &App) -> bool { crate::util::current_tab(cx) == "schedule" }

pub fn on_batch(_: &Stores, batch: &[Event], cx: &mut App) {
    // Any change to a schedule (here, another client, a tool) reloads the list.
    let again = batch.iter().any(|e| matches!(e, Event::Server(n, _) if n == "schedule") || matches!(e, Event::Connected(true)));
    if !again || !shown(cx) { return; }
    if let Some(h) = get(cx) { h.update(cx, |s, cx| s.load(cx)); }
}

/// Each project's last list, while it is kept (redesign-8-2.md 7.4), and the project it is of: a switch
/// back draws it at once, and the list read again replaces it. (All projects' list is the same for all.)
struct KeptLists { kept: crundi_shell::keep::Kept<(Vec<Value>, Vec<Value>)>, of: String }
impl Global for KeptLists {}

pub fn on_project(_: &Stores, alias: &str, cx: &mut App) {
    if cx.try_global::<KeptLists>().is_none() { let kept = crundi_shell::keep::Kept::new(cx); cx.set_global(KeptLists { kept, of: String::new() }); }
    let (kept, of) = { let k = cx.global_mut::<KeptLists>(); (k.kept.clone(), std::mem::replace(&mut k.of, alias.to_string())) };
    let on = shown(cx);
    if let Some(h) = get(cx) {
        h.update(cx, |s, cx| {
            if of != alias && !s.all {
                if s.state == "ok" && !of.is_empty() { kept.put(&of, (std::mem::take(&mut s.schedules), std::mem::take(&mut s.services))); }
                match kept.take(alias) {
                    Some((l, svc)) => { s.list.reset(l.len()); s.schedules = l; s.services = svc; s.state = "ok"; }
                    // (Never the project left's list under the new one's name.)
                    None => { s.schedules.clear(); s.services.clear(); s.list.reset(0); s.state = "loading"; }
                }
            }
            if on { s.load(cx); }
            cx.notify();
        });
    }
}

pub fn on_signed_in(_: &Stores, cx: &mut App) {
    let on = shown(cx);
    if let Some(h) = get(cx) { h.update(cx, |s, cx| if on { s.load(cx) }); }
}

pub fn on_signed_out(_: &Stores, cx: &mut App) {
    if let Some(h) = get(cx) {
        let open = h.read(cx).open_flag;
        h.update(cx, |s, cx| { s.close(cx); s.schedules.clear(); s.services.clear(); s.list.reset(0); s.state = "loading"; cx.notify(); });
        if open { cx.defer(|cx| crate::util::in_window(cx, |window, cx| if w::modal_open(cx) { w::close_dialog(window, cx) })); }
    }
}

/// The driver's "planning:schedule-*" actions (the Slint client's names).
pub fn test_ui(_: &Stores, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    if !name.starts_with("schedule-") { return None; }
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let n = |i: usize| a(i).parse::<usize>().unwrap_or(0);
    // The confirm's answer (until the driver's dialog-answer answers the ask layer).
    if name == "schedule-ask-answer" { return Some(json!({ "ok": w::ask_answer(a(0) == "true", None, window, cx) })); }
    let h = ensure(window, cx);
    let known = h.update(cx, |s, cx| {
        match name {
            "schedule-act" => s.act(&a(0), &a(1), window, cx),
            "schedule-seg" => s.seg(&a(0), &a(1), cx),
            "schedule-day" => s.day(n(0) as i64, cx),
            "schedule-pick" => s.pick(&a(0), n(1), cx),
            "schedule-cond-pick" => s.cond_pick(n(0), &a(1), n(2), cx),
            "schedule-cond-value" => { if let Some(e) = s.cond_vals.get(n(0)).cloned() { Sched::set(&e, &a(1), window, cx); } }
            "schedule-add-cond" => s.add_cond(&a(0), window, cx),
            "schedule-remove-cond" => s.remove_cond(n(0), window, cx),
            // Type into a field of the dialog: name, date, time, prompt, command, cwd, session-id, sig-header, ts-header, idem.
            "schedule-type" => {
                let v = a(1);
                let f = &s.f;
                let e = match a(0).as_str() {
                    "name" => Some(&f.name), "command" => Some(&f.command),
                    "cwd" => Some(&f.cwd), "session-id" => Some(&f.session_id), "sig-header" => Some(&f.sig), "ts-header" => Some(&f.ts),
                    "idem" => Some(&f.idem), _ => None,
                }.cloned();
                if let Some(e) = e { Sched::set(&e, &v, window, cx); }
                if a(0) == "prompt" { s.f.prompt.clone().update(cx, |st, cx| st.set_value(v.clone(), window, cx)); }
                if a(0) == "date" { let e = s.f.date.clone(); w::set_date(&e, &v, window, cx); }
                if a(0) == "time" { let e = s.f.time.clone(); w::set_time(&e, &v, window, cx); }
            }
            "schedule-save" => s.save(window, cx),
            "schedule-close" => s.close_in(window, cx),
            "schedule-provision" => s.provision(window, cx),
            "schedule-rotate" => called::rotate(s, window, cx),
            "schedule-reload" => s.load(cx),
            _ => return false,
        }
        cx.notify();
        true
    });
    known.then(|| json!({ "ok": true }))
}

/// planningArea.schedule for the driver (native-gpui's names).
pub fn state(_: &Stores, _window: &mut Window, cx: &mut App) -> Value {
    let Some(h) = get(cx) else { return Value::Null };
    let ask = w::ask_props(cx);
    let has_project = !crundi_shell::project(cx).is_empty();
    h.update(cx, |s, cx| {
        let dialog = if s.is_open() {
            let m = s.model(cx);
            let d = s.draft.clone().unwrap_or(Value::Null);
            let f = &s.f;
            let v = |e: &Entity<w::InputState>| Sched::val(e, cx);
            let a = &d["action"];
            let wh = &d["webhook"];
            let mut o = serde_json::Map::new();
            let mut put = |k: &str, x: Value| { o.insert(k.to_string(), x); };
            put("title", json!(if ss(&d, "id").is_empty() { "New schedule" } else { "Edit schedule" }));
            put("name", json!(v(&f.name))); put("projects", json!(m.popts)); put("project", json!(m.pi));
            put("when", json!(ss(&d["when"], "mode"))); put("date", json!(w::date_value(&f.date, cx))); put("time", json!(w::time_value(&f.time, cx))); put("days", json!(m.days));
            put("hookAuth", json!(if ss(wh, "auth") == "signature" { "signature" } else { "key" }));
            put("sigHeader", json!(v(&f.sig))); put("tsHeader", json!(v(&f.ts))); put("idem", json!(v(&f.idem)));
            put("hookUrl", json!(m.url)); put("hookSecret", json!(m.secret));
            put("kind", json!(ss(a, "kind"))); put("agent", json!((|| { let x = ss(a, "agent"); if x.is_empty() { "claude".to_string() } else { x } })()));
            put("model", json!(m.model)); put("effort", json!(m.effort)); put("mode", json!(ss(a, "mode")));
            put("session", json!(ss(a, "session"))); put("sessionId", json!(v(&f.session_id))); put("provisioning", json!(s.provisioning)); put("saving", json!(s.saving));
            put("prompt", json!(f.prompt.read(cx).value().to_string())); put("cwd", json!(v(&f.cwd))); put("cwdHint", json!(m.cwd_hint)); put("command", json!(v(&f.command)));
            put("services", json!(m.svcs)); put("hasServices", json!(m.has_services)); put("service", json!(m.si));
            put("op", json!((|| { let o = ss(a, "op"); if o.is_empty() { "start".to_string() } else { o } })()));
            put("tasks", json!(m.task_opts));
            let conds: Vec<Value> = m.rows.iter().enumerate().map(|(i, r)| {
                let mut c = serde_json::Map::new();
                c.insert("kind".into(), json!(r.kind)); c.insert("title".into(), json!(r.title)); c.insert("op".into(), json!(r.op));
                c.insert("value".into(), json!(s.cond_vals.get(i).map(|e| Sched::val(e, cx)).unwrap_or_default()));
                c.insert("task".into(), json!(r.task)); c.insert("todo".into(), json!(r.todo)); c.insert("todos".into(), json!(r.todo_opts));
                c.insert("tasks".into(), json!(r.task_opts));
                c.insert("status".into(), json!(r.status)); c.insert("statuses".into(), json!(r.status_opts));
                Value::Object(c)
            }).collect();
            put("conds", Value::Array(conds));
            put("draft", d.clone());
            Value::Object(o)
        } else { Value::Null };
        let items: Vec<Value> = s.schedules.iter().map(|x| json!({
            "id": ss(x, "id"), "name": ss(x, "name"), "project": ss(x, "project"), "enabled": truthy(&x["enabled"]),
            "summary": rules::action_summary(&x["action"], &s.services),
            "when": rules::when_summary(rules::effective_when(x).as_ref()),
            "conds": x["conditions"].as_array().map(|a| a.iter().filter(|c| ss(c, "type") != "time").map(rules::cond_summary).collect::<Vec<_>>()).unwrap_or_default(),
            "last": list::last_run(&ss(x, "lastRun")),
        })).collect();
        let filtered = !s.all && has_project;
        json!({
            "state": s.state, "error": s.error, "hasProject": has_project, "filter": !s.all,
            "empty": if filtered { "No scheduled tasks for this project" } else { "No scheduled tasks" },
            "items": items, "dialog": dialog,
            // The dialog's scrim takes the pointer (the Slint client's top-level pointerModal).
            "pointerModal": s.is_open(),
            // The open confirm (the Slint client's top-level "dialog"), until the driver reports the ask layer.
            "ask": ask,
        })
    })
}

#[cfg(test)]
mod tests {
    use super::{ensure, state, Sched};
    use crate::mindmap::testkit;
    use crundi_widgets as w;
    use gpui::{Context, TestAppContext, VisualTestContext, Window};
    use serde_json::{json, Value};

    /// A server with two projects' services, demo's board (one task, one
    /// subtask; `board` false: it does not load), and a schedule that points at
    /// a service, a card and a subtask that are gone.
    fn server(board: bool) -> testkit::Fake {
        testkit::Fake::start(move |path, body| match path {
            "/api/kanban?project=demo" if !board => json!({ "error": "The disk is full" }),
            "/api/kanban?project=demo" => json!({ "ok": true, "board": { "statuses": ["todo", "done"], "tasks": [{ "id": "t1", "title": "Ship it", "todos": [{ "id": "d1", "text": "Tests pass" }] }] } }),
            "/api/kanban?project=other" => json!({ "ok": true, "board": { "statuses": ["todo", "done"], "tasks": [] } }),
            "/api/schedules" if body["action"] == "add" => json!({ "ok": true, "schedule": { "id": "n1", "webhook": { "auth": "key", "key": "K1", "secret": "S1" } } }),
            "/api/schedules" if body["action"] == "rotateHook" => json!({ "ok": true, "schedule": { "webhook": { "key": "K2", "secret": "S2" } } }),
            p if p.starts_with("/api/schedules") => json!({ "ok": true,
                "services": [{ "key": "demo:web", "name": "web", "alias": "demo" }, { "key": "other:api", "name": "api", "alias": "other" }],
                "schedules": [{
                    "id": "s1", "name": "Nightly", "project": "demo", "enabled": true,
                    "action": { "kind": "service", "serviceKey": "demo:old", "op": "start" },
                    "when": { "mode": "recurring", "time": "09:00", "days": [1] },
                    "conditions": [
                        { "type": "kanban", "taskId": "gone", "todoId": "", "status": "review" },
                        { "type": "kanban", "taskId": "t1", "todoId": "gone", "status": "pending" },
                        { "type": "kanban", "taskId": "t1", "todoId": "d1", "status": "done" },
                    ],
                }] }),
            _ => json!({ "ok": true }),
        })
    }
    fn on(cx: &mut VisualTestContext, f: impl FnOnce(&mut Sched, &mut Window, &mut Context<Sched>)) {
        cx.update(|window, cx| ensure(window, cx).update(cx, |s, cx| f(s, window, cx)));
        cx.run_until_parked();
    }
    /// The schedule's editor, open and drawn.
    fn edit<'a>(cx: &'a mut TestAppContext, f: &testkit::Fake) -> &'a mut VisualTestContext {
        let cx = testkit::window(cx, f);
        cx.update(|_, cx| crundi_shell::stores(cx).projects.update(cx, |p, cx| p.set_projects(vec![json!({ "alias": "other", "name": "Other" }), json!({ "alias": "demo", "name": "Demo" })], cx)));
        on(cx, |_, _, _| {});
        on(cx, |s, window, cx| s.act("edit", "s1", window, cx));
        let view = cx.update(|_, cx| w::modal_layer(cx));
        testkit::show(cx, view.into());
        cx
    }
    fn dialog(cx: &mut VisualTestContext) -> Value { cx.update(|window, cx| { let s = crundi_shell::stores(cx); state(&s, window, cx)["dialog"].clone() }) }
    /// Everything of the draft that a list could change.
    fn chosen(cx: &mut VisualTestContext) -> Value { let d = dialog(cx)["draft"].clone(); json!([d["project"], d["action"]["serviceKey"], d["conditions"]]) }
    fn saved() -> Value {
        json!(["demo", "demo:old", [
            { "type": "kanban", "taskId": "gone", "todoId": "", "status": "review" },
            { "type": "kanban", "taskId": "t1", "todoId": "gone", "status": "pending" },
            { "type": "kanban", "taskId": "t1", "todoId": "d1", "status": "done" },
        ]])
    }

    // H11
    #[gpui::test]
    fn drawing_the_editor_never_changes_the_draft(cx: &mut TestAppContext) {
        let f = server(true);
        let cx = edit(cx, &f);
        assert_eq!(chosen(cx), saved());
        let d = dialog(cx);
        let shown = |list: &Value, i: &Value| list[i.as_u64().unwrap() as usize].clone();
        assert_eq!(shown(&d["services"], &d["service"]), "No longer there");
        assert_eq!(shown(&d["conds"][0]["tasks"], &d["conds"][0]["task"]), "No longer there");
        assert_eq!(shown(&d["conds"][0]["statuses"], &d["conds"][0]["status"]), "review");
        assert_eq!(shown(&d["conds"][1]["todos"], &d["conds"][1]["todo"]), "No longer there");
        assert_eq!(shown(&d["conds"][2]["todos"], &d["conds"][2]["todo"]), "Tests pass");
        // Save asks for others, and sends nothing until they are picked.
        on(cx, |s, window, cx| s.save(window, cx));
        assert!(cx.update(|_, cx| w::toast_text(cx)).contains("service is no longer there"));
        on(cx, |s, window, cx| { s.pick("service", 0, cx); s.save(window, cx); });
        assert!(cx.update(|_, cx| w::toast_text(cx)).contains("card is no longer there"));
        on(cx, |s, window, cx| { s.cond_pick(0, "task", 1, cx); s.save(window, cx); });
        assert!(cx.update(|_, cx| w::toast_text(cx)).contains("subtask is no longer there"));
        assert!(f.posts("/api/schedules").is_empty());
        on(cx, |s, window, cx| { s.cond_pick(1, "todo", 1, cx); s.save(window, cx); });
        let sent = f.posts("/api/schedules");
        assert_eq!((sent.len(), &sent[0]["schedule"]["action"]["serviceKey"]), (1, &json!("demo:web")));
        assert_eq!(sent[0]["schedule"]["conditions"][0], json!({ "type": "kanban", "taskId": "t1", "todoId": "", "status": "todo" }));
        // B11: another subtask waits for "done" (the web's), whatever was picked before.
        assert_eq!(sent[0]["schedule"]["conditions"][1], json!({ "type": "kanban", "taskId": "t1", "todoId": "d1", "status": "done" }));
    }

    // H11
    #[gpui::test]
    fn a_board_that_did_not_load_says_so_and_changes_nothing(cx: &mut TestAppContext) {
        let f = server(false);
        let cx = edit(cx, &f);
        assert_eq!(chosen(cx), saved());
        assert!(dialog(cx)["conds"][0]["tasks"][0].as_str().unwrap().contains("did not load"));
        on(cx, |s, _, cx| { s.cond_pick(1, "todo", 0, cx); s.pick("service", 0, cx); });
        on(cx, |s, window, cx| s.save(window, cx));
        assert_eq!(f.posts("/api/schedules")[0]["schedule"]["conditions"], saved()[2], "what cannot be told is saved as it was");
    }

    // H11
    #[gpui::test]
    fn another_project_keeps_the_conditions(cx: &mut TestAppContext) {
        let f = server(true);
        let cx = edit(cx, &f);
        on(cx, |s, _, cx| s.pick("project", 0, cx));
        assert_eq!(chosen(cx), json!(["other", "other:api", saved()[2]]));
        on(cx, |s, _, cx| s.pick("project", 1, cx));
        assert_eq!(chosen(cx), json!(["demo", "demo:web", saved()[2]]));
    }

    // H11: what drawing used to put in is put in by the press that asks for it.
    #[gpui::test]
    fn a_new_one_starts_with_what_its_lists_show(cx: &mut TestAppContext) {
        let f = server(true);
        let cx = edit(cx, &f);
        on(cx, |s, window, cx| s.close_in(window, cx));
        on(cx, |s, window, cx| s.act("add", "", window, cx));
        on(cx, |s, window, cx| { s.pick("project", 1, cx); s.seg("kind", "service", cx); s.add_cond("kanban", window, cx); });
        on(cx, |s, _, cx| { s.cond_pick(0, "task", 1, cx); s.cond_pick(0, "todo", 1, cx); });
        assert_eq!(chosen(cx), json!(["demo", "demo:web", [{ "type": "kanban", "taskId": "t1", "todoId": "d1", "status": "done" }]]));
        // B11: back to the whole card, the board's first status (not the subtask's "done").
        on(cx, |s, _, cx| s.cond_pick(0, "todo", 0, cx));
        assert_eq!(chosen(cx)[2][0], json!({ "type": "kanban", "taskId": "t1", "todoId": "", "status": "todo" }));
        on(cx, |s, _, cx| { s.cond_pick(0, "status", 1, cx); s.cond_pick(0, "task", 0, cx); });
        assert_eq!(chosen(cx)[2][0], json!({ "type": "kanban", "taskId": "", "todoId": "", "status": "todo" }), "another card: the first status again");
    }

    /// s1 made savable: a service that is there, a card and a subtask that are.
    fn savable(cx: &mut VisualTestContext) {
        on(cx, |s, _, cx| { s.pick("service", 0, cx); s.cond_pick(0, "task", 1, cx); s.cond_pick(1, "todo", 1, cx); });
    }
    /// Without waiting for answers (a press, then the next before anything comes back).
    fn now(cx: &mut VisualTestContext, f: impl FnOnce(&mut Sched, &mut Window, &mut Context<Sched>)) {
        cx.update(|window, cx| ensure(window, cx).update(cx, |s, cx| f(s, window, cx)));
    }
    fn toast(cx: &mut VisualTestContext) -> String { cx.update(|_, cx| w::toast_text(cx)).to_string() }

    // A2: an answer is for the opening it was asked from.
    #[gpui::test]
    fn a_late_save_closes_only_its_own_dialog(cx: &mut TestAppContext) {
        let f = server(true);
        let cx = edit(cx, &f);
        savable(cx);
        // Save, then Esc and another one opened before the answer.
        now(cx, |s, window, cx| { s.save(window, cx); s.close_in(window, cx); });
        on(cx, |s, window, cx| s.act("add", "", window, cx));
        let d = dialog(cx);
        assert_eq!((d["title"].as_str(), d["draft"]["id"].is_null()), (Some("New schedule"), true), "{d}");
        assert_eq!(f.posts("/api/schedules").len(), 1);
    }

    // A2: two quick presses make one.
    #[gpui::test]
    fn a_second_press_on_save_is_refused(cx: &mut TestAppContext) {
        let f = server(true);
        let cx = edit(cx, &f);
        savable(cx);
        now(cx, |s, window, cx| { s.save(window, cx); s.save(window, cx); });
        assert_eq!(dialog(cx)["saving"], json!(true));
        cx.run_until_parked();
        assert_eq!(f.posts("/api/schedules").len(), 1);
    }

    // A2: words typed while it is on its way stay.
    #[gpui::test]
    fn what_is_typed_during_a_save_stays(cx: &mut TestAppContext) {
        let f = server(true);
        let cx = edit(cx, &f);
        savable(cx);
        on(cx, |s, window, cx| { s.save(window, cx); Sched::set(&s.f.name, "Nightly, later", window, cx); });
        let d = dialog(cx);
        assert_eq!((d["name"].as_str(), d["saving"].as_bool()), (Some("Nightly, later"), Some(false)), "{d}");
        assert!(toast(cx).contains("not saved yet"), "{}", toast(cx));
        // Saved again: nothing more since, so it closes.
        on(cx, |s, window, cx| s.save(window, cx));
        assert!(dialog(cx).is_null());
        assert_eq!(f.posts("/api/schedules")[1]["schedule"]["name"], json!("Nightly, later"));
    }

    // A2: a new webhook's id and key go to it, not to the one open now.
    #[gpui::test]
    fn a_new_webhook_answer_does_not_adopt_another_draft(cx: &mut TestAppContext) {
        let f = server(true);
        let cx = edit(cx, &f);
        on(cx, |s, window, cx| s.close_in(window, cx));
        on(cx, |s, window, cx| s.act("add", "", window, cx));
        on(cx, |s, window, cx| {
            Sched::set(&s.f.name, "Hook", window, cx);
            s.f.prompt.update(cx, |st, cx| st.set_value("Look", window, cx));
            s.seg("whenmode", "webhook", cx);
            s.seg("kind", "chat", cx);
        });
        now(cx, |s, window, cx| { s.save(window, cx); s.close_in(window, cx); });
        on(cx, |s, window, cx| s.act("edit", "s1", window, cx));
        let d = dialog(cx)["draft"].clone();
        assert_eq!((d["id"].as_str(), d["webhook"]["key"].as_str()), (Some("s1"), None), "{d}");
        // Its own: it stays open with its URL.
        on(cx, |s, window, cx| s.close_in(window, cx));
        on(cx, |s, window, cx| s.act("add", "", window, cx));
        on(cx, |s, window, cx| {
            Sched::set(&s.f.name, "Hook", window, cx);
            s.f.prompt.update(cx, |st, cx| st.set_value("Look", window, cx));
            s.seg("whenmode", "webhook", cx);
            s.seg("kind", "chat", cx);
        });
        on(cx, |s, window, cx| s.save(window, cx));
        let d = dialog(cx)["draft"].clone();
        assert_eq!((d["id"].as_str(), d["webhook"]["key"].as_str()), (Some("n1"), Some("K1")), "{d}");
    }

    // A2: a new key for one schedule is not put in another.
    #[gpui::test]
    fn a_late_new_key_stays_with_its_schedule(cx: &mut TestAppContext) {
        let f = server(true);
        let cx = edit(cx, &f);
        on(cx, |s, window, cx| super::called::rotate(s, window, cx));
        cx.update(|window, cx| {
            assert!(w::ask_answer(true, None, window, cx));
            ensure(window, cx).update(cx, |s, cx| s.close_in(window, cx));
        });
        on(cx, |s, window, cx| s.act("add", "", window, cx));
        assert_eq!(f.posts("/api/schedules").len(), 1, "the key was asked for");
        let d = dialog(cx)["draft"].clone();
        assert_eq!((d["id"].is_null(), d["webhook"]["key"].as_str()), (true, None), "{d}");
    }

    // B10: a list that has not loaded does not say the service is gone.
    #[gpui::test]
    fn lists_not_loaded_say_so(cx: &mut TestAppContext) {
        let f = server(true);
        let cx = edit(cx, &f);
        let shown = |d: &Value| d["services"][d["service"].as_u64().unwrap() as usize].clone();
        on(cx, |s, _, cx| { s.state = "loading"; cx.notify(); });
        assert_eq!(shown(&dialog(cx)), json!("old"), "its own name");
        on(cx, |s, _, cx| { if let Some(d) = s.draft.as_mut() { d["action"]["serviceKey"] = json!(""); } cx.notify(); });
        assert_eq!(shown(&dialog(cx)), json!("Loading the services\u{2026}"));
        on(cx, |s, _, cx| { s.state = "error"; cx.notify(); });
        assert_eq!(shown(&dialog(cx)), json!("The services did not load"));
        cx.update(|_, cx| crundi_shell::stores(cx).projects.update(cx, |p, cx| p.set_projects(vec![], cx)));
        let d = dialog(cx);
        assert_eq!(d["projects"][d["project"].as_u64().unwrap() as usize], json!("demo"));
    }
}
