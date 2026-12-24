//! Info (the Info tab: the server's facts and its log; Slint: src/ops/info.rs,
//! ui/ops/info.slint, specs/ops/info.md; the web's renderInfo,
//! renderSystemStats, loadMaintenance, loadCollaborators).
//!
//! In the web's order: Project and Status (with a project open), This
//! machine (GET /api/stats every 2 s while Info is on show), Reclaim disk
//! space (GET/POST /api/maintenance), Outside collaborators (GET/POST
//! /api/collaborators, the invite form, the new-passcode and "not a git
//! repository yet" dialogs), Tunnel (GET /api/tunnel), Server Logs (GET
//! /api/server-logs, then live over /ws `server-log` after `subscribe-logs`,
//! sent again on reconnect; Copy). The screen is one entity in a Global.
//!
//! Driver ("ops:<name>", the Slint client's):
//!   info-act <action> <arg>    a button, as a click
//!   info-field <name> <text>   the invite form: name, tg, amount, unit (0 days, 1 hours), limit
//!   info-log <text> [level]    a live log line, as /ws brings it

mod now;
mod people;
mod reclaim;
mod rules;
use {now::*, people::*, reclaim::*};

use crundi_core::api::{Api, ApiError, ApiResult};
use crate::compat::{session, AreaEvent};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use crate::rows::{parts, shift, slice, Parts, Want};
use gpui::{prelude::FluentBuilder as _, *};
use rules::{SysRow, Person};
use serde_json::{json, Value};
use std::{collections::HashSet, rc::Rc, time::Duration};

/// Lines of the log kept (the web keeps them all; this keeps the newest).
const LOG_KEEP: usize = 2000;
/// A two-click button stays armed this long (the Slint confirm-arm).
const ARM: Duration = Duration::from_secs(3);

#[derive(PartialEq)]
struct Sys { cpu: String, overall: f64, cores: Vec<f64>, hist: Vec<(f32, f32)>, rows: Vec<SysRow> }
struct Tunnel { url: String, status: String, cf: String }
struct Cred { title: String, url: String, name: String, pass: String, projects: String, ends: String, block: String }
struct Git { project: String, title: String, commit: String, kept: String, risky: String, tail: String, busy: bool }
struct Inputs { name: Entity<w::InputState>, tg: Entity<w::InputState>, amount: Entity<w::InputState>, limit: Entity<w::InputState>, _subs: Vec<Subscription> }

pub struct InfoView {
    shown: bool,
    rendered: bool,
    services: Vec<Value>,
    /// What the page shows of the session, kept here (rule 1): the open
    /// project's facts and whether the server is reachable (`sync`).
    facts: Option<(String, String, String, String, String)>,
    online: bool,
    logs: Vec<(String, String)>,
    logs_loading: bool,
    /// The server log, virtualised (only the lines on screen are laid out;
    /// an appended line is one splice), following its end.
    log_list: ListState,
    /// The page's sections as a virtual list (`kinds`, `relist`).
    page_list: ListState,
    page_kinds: Vec<&'static str>,
    sys: Option<Sys>,
    maint: Vec<Value>,
    maint_state: String,
    maint_busy: String,
    armed: String,
    arm_gen: u64,
    collab_state: String,
    sb_ok: bool,
    sb_problems: Vec<String>,
    sb_fix: bool,
    /// False when the server cannot host collaborators at all (not Linux): no install hint then.
    sb_supported: bool,
    people: Vec<Person>,
    picked: HashSet<String>,
    inv_name: String,
    inv_tg: String,
    inv_amount: String,
    inv_unit: usize,
    inv_limit: String,
    inputs: Option<Inputs>,
    tunnel: Option<Tunnel>,
    cred: Option<Cred>,
    git: Option<Git>,
    copied: String,
    poll: Option<Task<()>>,
    focus: FocusHandle,
    dlg_scroll: ScrollHandle,
    /// The page's sections' parts as cached rows (F62): which part of which
    /// section each is ((kind, j, n)), and whether what they show changed.
    rows: Option<crate::rows::Rows>,
    slots: Vec<(&'static str, usize, usize)>,
    stale: bool,
    /// What is stale: every section, or only these (`with_only`).
    stale_all: bool,
    stale_kinds: Vec<&'static str>,
    /// The server log's lines as cached rows, and whether they moved up.
    log_rows: Option<crate::rows::Rows>,
    logs_moved: bool,
}

struct Handle(Entity<InfoView>);
impl Global for Handle {}

fn fresh(cx: &mut Context<InfoView>) -> InfoView {
    InfoView {
        shown: false, rendered: false, services: vec![], logs: vec![], logs_loading: true, page_list: ListState::new(0, ListAlignment::Top, T::INFO_LOGS_H), page_kinds: vec![], log_list: { let l = ListState::new(0, ListAlignment::Top, T::INFO_LOGS_H); l.set_follow_mode(FollowMode::Tail); l },
        facts: None, online: true, sys: None, maint: vec![], maint_state: "loading".into(), maint_busy: String::new(), armed: String::new(), arm_gen: 0,
        collab_state: "loading".into(), sb_ok: false, sb_problems: vec![], sb_fix: false, sb_supported: true, people: vec![], picked: HashSet::new(),
        inv_name: String::new(), inv_tg: String::new(), inv_amount: "7".into(), inv_unit: 0, inv_limit: String::new(), inputs: None,
        tunnel: None, cred: None, git: None, copied: String::new(), poll: None, focus: cx.focus_handle(), dlg_scroll: ScrollHandle::new(), rows: None, slots: vec![], stale: false, stale_all: false, stale_kinds: vec![], log_rows: None, logs_moved: false,
    }
}

fn ent(cx: &mut App) -> Entity<InfoView> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(fresh);
    cx.set_global(Handle(e.clone()));
    e
}

/// The session's part of the page again; a redraw only when it changed.
fn sync(cx: &mut App) {
    if !cx.has_global::<Handle>() { return; }
    let services = ent(cx).read(cx).services.clone();
    let facts = project_facts(&services, cx);
    let online = session::get(cx).online;
    let same = { let v = ent(cx); let v = v.read(cx); v.facts == facts && v.online == online };
    if !same { with(cx, |s, _| { s.facts = facts; s.online = online; }); }
}

/// Change what the page does not draw (no redraw).
fn hush<R>(cx: &mut App, f: impl FnOnce(&mut InfoView) -> R) -> R { let e = ent(cx); e.update(cx, |v, _| f(v)) }

fn with<R>(cx: &mut App, f: impl FnOnce(&mut InfoView, &mut Context<InfoView>) -> R) -> R {
    let e = ent(cx);
    e.update(cx, |v, cx| { let r = f(v, cx); v.relist(); cx.notify(); r })
}

/// A change to one section only (the machine's figures, a log line): only
/// its rows are built again.
fn with_only<R>(cx: &mut App, kind: &'static str, f: impl FnOnce(&mut InfoView, &mut Context<InfoView>) -> R) -> R {
    let e = ent(cx);
    e.update(cx, |v, cx| { let r = f(v, cx); v.stale_only(kind); cx.notify(); r })
}

/// A toast from a server's answer (no window at hand: the window's).
fn toast(cx: &mut App, text: impl Into<SharedString>, kind: w::Toast) {
    let text: SharedString = text.into();
    let Some(h) = cx.active_window().or_else(|| cx.windows().first().copied()) else { return };
    let _ = cx.update_window(h, |_, window, cx| w::toast(window, cx, text, kind));
}

/// POST JSON and keep the answer whatever its status (a 400 carries its words, a 409 what to ask next).
fn post_raw(api: &Api, path: &str, body: &Value) -> ApiResult {
    let bytes = serde_json::to_vec(body).unwrap_or_default();
    let (st, text) = api.post_with_progress(path, &bytes, &|_, _| {})?;
    if st == 404 { return Err(ApiError::Status(404, String::new())); }
    if st == 0 { return Err(ApiError::Net("Could not reach the server".into())); }
    Ok(serde_json::from_str(&text).unwrap_or_else(|_| json!({ "ok": false, "error": format!("The server answered {st}") })))
}

fn post(cx: &mut App, path: &'static str, body: Value, done: impl FnOnce(Value, &mut App) + 'static) {
    crundi_shell::call(cx, move |api| post_raw(api, path, &body), move |r, cx| done(r.unwrap_or_else(|e| json!({ "ok": false, "error": e })), cx));
}

// ─── The hooks ───

/// This screen's tab: its page.
pub fn view(tab: &str, window: &mut Window, cx: &mut App) -> Option<AnyView> {
    if tab != "info" { return None; }
    let e = ent(cx);
    e.update(cx, |v, cx| v.ensure_inputs(window, cx));
    Some(e.into())
}

pub fn on_event(e: &AreaEvent, cx: &mut App) {
    match e {
        AreaEvent::State(v) => {
            if !cx.has_global::<Handle>() { return; }
            if let Some(sv) = v.get("services").and_then(|x| x.as_array()).cloned() { hush(cx, |s| s.services = sv); }
            sync(cx);
        }
        AreaEvent::Ws("server-log", m) => {
            let m = (*m).clone();
            if cx.has_global::<Handle>() && ent(cx).read(cx).rendered { with_only(cx, "logs", |s, _| s.append_log(&m)); }
        }
        AreaEvent::Connected(true) => {
            sync(cx);
            if cx.has_global::<Handle>() && ent(cx).read(cx).shown { session::ws_send(cx, &json!({ "type": "subscribe-logs" })); render_all(cx); }
        }
        AreaEvent::Connected(false) => sync(cx),
        _ => {}
    }
}

pub fn on_project(_alias: &str, cx: &mut App) {
    // Project and Status show the open project.
    sync(cx);
}

pub fn on_signed_in(_cx: &mut App) {}

pub fn on_signed_out(cx: &mut App) {
    if !cx.has_global::<Handle>() { return; }
    with(cx, |s, cx| {
        let inputs = s.inputs.take();
        *s = fresh(cx);
        s.inputs = inputs;
    });
}

pub fn on_tab(tab: &str, cx: &mut App) {
    let on = tab == "info";
    if !on && !cx.has_global::<Handle>() { return; }
    hush(cx, |s| { s.shown = on; if !on { s.poll = None; } });
    if on { sync(cx); render_all(cx); poll_start(cx); }
}

// ─── Loading ───

fn render_all(cx: &mut App) {
    with(cx, |s, _| s.rendered = true);
    crundi_shell::call(cx, |api| api.get("/api/tunnel"), |r, cx| with(cx, |s, _| {
        s.tunnel = r.ok().map(|t| {
            let url = rules::s(&t, "tunnelUrl");
            let tunnels = t.get("tunnels").and_then(|x| x.as_object()).cloned().unwrap_or_default();
            let active = tunnels.values().filter(|x| rules::s(x, "status") == "active").count();
            let target = rules::s(&t, "target");
            Tunnel {
                url: if url.is_empty() { "—".into() } else { url },
                status: if active > 0 { "Connected".into() } else if !tunnels.is_empty() { "Connecting...".into() } else { "Not configured".into() },
                cf: if rules::flag(&t, "named") && !target.is_empty() { format!("HTTP → {target}") } else { String::new() },
            }
        });
    }));
    crundi_shell::call(cx, |api| api.get("/api/server-logs"), |r, cx| {
        if let Ok(d) = r {
            let mut lines: Vec<(String, String)> = d.get("logs").and_then(|x| x.as_array()).cloned().unwrap_or_default().iter().map(rules::log_line).collect();
            if lines.len() > LOG_KEEP { lines.drain(..lines.len() - LOG_KEEP); }
            with(cx, |s, _| { s.logs = lines; s.logs_loading = false; s.logs_moved = true; s.log_list.reset(s.logs.len()); s.log_list.scroll_to_end(); });
        }
    });
    session::ws_send(cx, &json!({ "type": "subscribe-logs" }));
    load_maint(cx);
    load_collab(cx);
    poll(cx);
}

// ─── The screen's state ───

impl InfoView {
    fn ensure_inputs(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.inputs.is_some() { return; }
        let mk = |ph: &'static str, v: &str, window: &mut Window, cx: &mut Context<Self>| {
            let v = v.to_string();
            cx.new(|cx| { let mut s = w::InputState::new(window, cx).placeholder(ph); s.set_value(v, window, cx); s })
        };
        let name = mk("e.g. Sam", &self.inv_name, window, cx);
        let tg = mk("without the @", &self.inv_tg, window, cx);
        let amount = mk("", &self.inv_amount, window, cx);
        let limit = mk("e.g. 2M or 500k — blank for no limit", &self.inv_limit, window, cx);
        let sub = |e: &Entity<w::InputState>, k: u8, window: &mut Window, cx: &mut Context<Self>| {
            cx.subscribe_in(e, window, move |this: &mut Self, inp: &Entity<w::InputState>, ev: &w::InputEvent, _, cx| {
                if !matches!(ev, w::InputEvent::Change) { return; }
                let v = inp.read(cx).value().to_string();
                match k { 0 => this.inv_name = v, 1 => this.inv_tg = v, 2 => this.inv_amount = v, _ => this.inv_limit = v }
                this.stale_only("collab");
                cx.notify();
            })
        };
        let subs = vec![sub(&name, 0, window, cx), sub(&tg, 1, window, cx), sub(&amount, 2, window, cx), sub(&limit, 3, window, cx)];
        self.inputs = Some(Inputs { name, tg, amount, limit, _subs: subs });
    }

    fn append_log(&mut self, m: &Value) {
        self.logs.push(rules::log_line(m));
        let n = self.logs.len();
        self.log_list.splice(n - 1..n - 1, 1);
        if n > LOG_KEEP { self.logs.remove(0); self.log_list.splice(0..1, 0); self.logs_moved = true; }
        self.logs_loading = false;
    }

    fn expiry(&self) -> String { rules::expiry_text(&self.inv_amount, self.inv_unit == 1, rules::now_ms(), &rules::ends) }

    fn copy_text(&self, what: &str) -> String {
        match (&self.cred, what) {
            (Some(c), "url") => c.url.clone(), (Some(c), "name") => c.name.clone(), (Some(c), "pass") => c.pass.clone(),
            (Some(c), _) => c.block.clone(), (None, _) => String::new(),
        }
    }
}

/// The open project's facts (alias, name, path, terminal, services), None without one.
fn project_facts(services: &[Value], cx: &App) -> Option<(String, String, String, String, String)> {
    let ss = session::get(cx);
    let alias = ss.project.clone();
    if alias.is_empty() { return None; }
    let p = ss.projects.iter().find(|x| rules::s(x, "alias") == alias)?;
    let (name, path) = (rules::s(p, "name"), rules::s(p, "path"));
    let active = ss.terminals.iter().any(|t| rules::s(t, "project") == alias && rules::s(t, "kind") != "parked");
    let mine: Vec<&Value> = services.iter().filter(|x| rules::s(x, "alias") == alias).collect();
    let running = mine.iter().filter(|x| rules::s(x, "status") == "running").count();
    Some((alias.clone(), if name.is_empty() { alias } else { name }, if path.is_empty() { "—".into() } else { path },
        if active { "Active".into() } else { "Not started".into() }, format!("{} registered, {running} running", mine.len())))
}

/// The projects to tick in the invite form: (alias, label).
fn invite_projects(cx: &App) -> Vec<(String, String)> {
    session::get(cx).projects.iter().map(|p| { let a = rules::s(p, "alias"); let n = rules::s(p, "name"); (a.clone(), if n.is_empty() { a } else { n }) }).collect()
}

// ─── Actions ───

fn act(action: &str, arg: &str, window: &mut Window, cx: &mut App) {
    let arg = arg.to_string();
    match action {
        "open-url" => { if arg.starts_with("http://") || arg.starts_with("https://") { if std::env::var_os("CRUNDI_TEST_PORT").is_none() { cx.open_url(&arg); } } }
        "copy-logs" => {
            let text = ent(cx).read(cx).logs.iter().map(|(t, _)| t.clone()).collect::<Vec<_>>().join("\n");
            cx.write_to_clipboard(ClipboardItem::new_string(text));
            w::toast(window, cx, "Logs copied", w::Toast::Info);
        }
        "maint-run" => maint_click(arg, cx),
        "inv-project" => with(cx, |s, _| { if !s.picked.remove(&arg) { s.picked.insert(arg); } }),
        "inv-edit" => with(cx, |_, _| {}),
        "collab-create" => collab_create(Some(window), cx),
        "collab-sandbox-setup" => ask(window, cx, w::Ask {
            title: "Set up the collaborator sandbox?".into(),
            message: "This uses sudo on the server to install bubblewrap and socat, and adds an AppArmor profile that lets bubblewrap create sandboxes.".into(),
            ok: "Set up".into(), ..Default::default()
        }, |_, cx| {
            post(cx, "/api/collaborators", json!({ "action": "sandboxSetup" }), |r, cx| {
                if rules::ok(&r) { toast(cx, "Sandbox ready", w::Toast::Success); } else { toast(cx, rules::err_of(&r, "Setup failed"), w::Toast::Error); }
                load_collab(cx);
            });
        }),
        a if a.starts_with("collab-") => collab_action(a, arg, window, cx),
        "cred-copy" => {
            let text = ent(cx).read(cx).copy_text(&arg);
            cx.write_to_clipboard(ClipboardItem::new_string(text));
            with(cx, |s, _| s.copied = arg.clone());
            cx.spawn(async move |cx: &mut AsyncApp| {
                cx.background_executor().timer(Duration::from_millis(1400)).await;
                cx.update(|cx| with(cx, |s, _| if s.copied == arg { s.copied.clear(); }));
            }).detach();
        }
        "cred-close" => with(cx, |s, _| { s.cred = None; s.copied.clear(); }),
        "git-cancel" => with(cx, |s, _| s.git = None),
        "git-go" => {
            let project = with(cx, |s, _| { if let Some(g) = &mut s.git { g.busy = true; g.project.clone() } else { String::new() } });
            if project.is_empty() { return; }
            post(cx, "/api/collaborators", json!({ "action": "initGit", "project": project }), move |r, cx| {
                with(cx, |s, _| if let Some(g) = &mut s.git { g.busy = false; });
                if !rules::ok(&r) { toast(cx, rules::err_of(&r, "git init failed"), w::Toast::Error); return; }
                with(cx, |s, _| s.git = None);
                toast(cx, format!("Set up git in {project}"), w::Toast::Success);
                collab_create(None, cx);
            });
        }
        _ => {}
    }
}

/// A button's click: the action with its argument.
fn on(a: &'static str, arg: impl ToString) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static {
    let arg = arg.to_string();
    move |_, window, cx| act(a, &arg, window, cx)
}

/// A section card's title (.info-section: muted, upper case). The card
/// (padded 16, its parts 10 apart) is drawn in slices, a part each (`item`).
fn title(text: &'static str) -> Div { div().text_size(T::TEXT_12).font_weight(T::W_SEMIBOLD).text_color(T::text_muted()).child(text) }

/// A two-sided row (.info-row): the label left, the value right (mono), a hairline under it.
fn kv(label: impl Into<SharedString>, value: impl Into<SharedString>, rule: bool) -> Div {
    div().flex().items_center().gap(T::SP_8).py(T::SP_6).when(rule, |d| d.border_b_1().border_color(T::border_subtle()))
        .child(div().flex_none().text_size(T::TEXT_13).text_color(T::text_secondary()).child(label.into()))
        .child(div().flex_1().min_w_0())
        .child(div().max_w(relative(T::INFO_VALUE_SHARE)).text_right().font_family(T::MONO).text_size(T::TEXT_12).text_color(T::text()).child(value.into()))
}

/// A line of the machine panel (.sys-line): no padding of its own (the
/// block's 6 px gap spaces them), the value mono at the line's size.
fn sys_line(k: impl Into<SharedString>, v: impl Into<SharedString>) -> Div {
    div().flex().items_baseline().gap(T::SP_8).text_size(T::TEXT_13)
        .child(div().flex_none().text_color(T::text_secondary()).child(k.into()))
        .child(div().flex_1().min_w_0())
        .child(div().text_right().font_family(T::MONO).text_color(T::text()).child(v.into()))
}

fn quiet(t: impl Into<SharedString>) -> Div { div().text_size(T::TEXT_13).text_color(T::text_muted()).child(t.into()) }
fn hint(t: impl Into<SharedString>) -> Div { div().text_size(T::TEXT_11).text_color(T::text_muted()).child(t.into()) }
fn label(t: impl Into<SharedString>) -> Div { div().pt(T::SP_4).text_size(T::TEXT_12).text_color(T::text_secondary()).child(t.into()) }
fn note(warn: bool) -> Div {
    div().flex().flex_col().gap(T::SP_4).p(T::SP_8).rounded(T::R_CONTROL).border_1()
        .border_color(if warn { T::info_yellow_edge() } else { T::border() }).when(warn, |d| d.bg(T::yellow_dim()))
}

impl InfoView {
    fn log_box(&self, cx: &mut Context<Self>) -> impl IntoElement {
        div().id("server-logs-area").h(T::INFO_LOGS_H).flex_none().flex().flex_col().p(T::SP_2).bg(T::bg()).rounded(T::R_CONTROL).border_1().border_color(T::border())
            .when(self.logs_loading, |d| d.child(div().p(T::SP_6).font_family(T::MONO).text_size(T::TEXT_11).text_color(T::text_muted()).child("(loading...)")))
            .child(list(self.log_list.clone(), cx.processor(|v: &mut InfoView, i: usize, _, _| v.log_rows.as_ref().map(|r| r.el(i)).unwrap_or_else(|| div().into_any_element()))).flex_1().min_h_0())
    }

    fn dialogs(&self, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let (close, body): (&'static str, Vec<AnyElement>) = if let Some(c) = &self.cred {
            let field = |lbl: &str, v: &str, id: &'static str, big: bool, _cx: &mut Context<Self>| div().flex().flex_col().gap(T::SP_4).child(label(lbl.to_string()))
                .child(div().flex().items_center().gap(T::SP_6)
                    .child(div().flex_1().min_w_0().px(T::SP_8).py(T::SP_6).rounded(T::R_FIELD).border_1().border_color(T::border()).bg(T::bg())
                        .text_size(T::TEXT_13).text_color(T::text()).when(big, |d| d.font_family(T::MONO)).child(v.to_string()))
                    .child(if self.copied == id { w::primary(ElementId::Name(format!("cred-copy-{id}").into()), "Copied") } else { w::button(ElementId::Name(format!("cred-copy-{id}").into()), "Copy") }.on_click(on("cred-copy", id))));
            ("cred-close", vec![
                w::modal_head("cred-x", c.title.clone(), false, on("cred-close", "")).into_any_element(),
                div().flex().flex_col().gap(T::SP_10).p(T::SP_8)
                    .child(hint("Send these three things to them however you like."))
                    .child(field("Sign in at", &c.url, "url", false, cx))
                    .child(field("Name", &c.name, "name", false, cx))
                    .child(field("Passcode", &c.pass, "pass", true, cx))
                    .child(note(true).child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child("The passcode is shown only here. It is stored hashed, so it cannot be looked up later — only replaced with a new one.")))
                    .when(!c.projects.is_empty(), |d| d.child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child(format!("Projects: {}", c.projects))))
                    .when(!c.ends.is_empty(), |d| d.child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child(format!("Access ends: {}", c.ends))))
                    .child(div().flex().justify_end().gap(T::SP_8)
                        .child(if self.copied == "all" { w::primary("cred-all", "Copied") } else { w::button("cred-all", "Copy everything") }.on_click(on("cred-copy", "all")))
                        .child(w::primary("cred-done", "Done").on_click(on("cred-close", ""))))
                    .into_any_element(),
            ])
        } else if let Some(g) = &self.git {
            ("git-cancel", vec![
                w::modal_head("git-x", g.title.clone(), false, on("git-cancel", "")).into_any_element(),
                div().flex().flex_col().gap(T::SP_10).p(T::SP_8)
                    .child(hint("Sharing gives each person their own branch, so it needs one. Setting it up makes a first commit of what is in the folder now."))
                    .child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child(g.commit.clone()))
                    .when(!g.kept.is_empty(), |d| d.child(div().font_family(T::MONO).text_size(T::TEXT_11).text_color(T::text_secondary()).child(g.kept.clone())))
                    .when(!g.risky.is_empty(), |d| d.child(note(true).child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child(g.risky.clone()))))
                    .child(hint(g.tail.clone()))
                    .child(div().flex().justify_end().gap(T::SP_8)
                        .child(w::button("git-cancel", "Cancel").on_click(on("git-cancel", "")))
                        .child(w::disabled(w::primary("git-go", if g.busy { "Setting up…" } else { "Set up git and share" }), g.busy).on_click(on("git-go", ""))))
                    .into_any_element(),
            ])
        } else { return None };
        let m = w::Modal {
            id: "info-dialog", width: T::DIALOG_W_LG, focus: self.focus.clone(), scroll: self.dlg_scroll.clone(),
            on_close: Rc::new(move |window, cx| act(close, "", window, cx)),
            on_key: Rc::new(move |e, window, cx| if e.keystroke.key == "escape" { act(close, "", window, cx) }),
        };
        Some(w::overlay_modal(m, window, body).into_any_element())
    }
}

impl InfoView {
    /// The page's rows, as the page shows them now.
    fn kinds(&self) -> Vec<&'static str> {
        let mut k = vec![];
        if !self.online { k.push("offline"); }
        if self.facts.is_some() { k.push("project"); k.push("status"); }
        k.extend(["machine", "reclaim", "collab"]);
        if self.tunnel.is_some() { k.push("tunnel"); }
        k.push("logs");
        k
    }

    /// After a change: the rows laid out again (`relayout`, on the next frame).
    fn relist(&mut self) { self.stale = true; self.stale_all = true; }

    /// One section changed (its rows only are built again).
    fn stale_only(&mut self, kind: &'static str) { self.stale = true; if !self.stale_kinds.contains(&kind) { self.stale_kinds.push(kind); } }

    /// A section's parts (its title the first), or None for a row that is
    /// not a card (the offline notice).
    fn sec_parts(&mut self, kind: &str, want: Want, cx: &mut Context<Self>) -> Option<Parts> {
        Some(match kind {
            "offline" => return None,
            "project" => { let (alias, name, path, _, _) = self.facts.clone().unwrap_or_default(); parts(px(0.)).child(title("PROJECT")).child(kv("Alias", alias, true)).child(kv("Name", name, true)).child(kv("Path", path, false)) }
            "status" => { let (_, _, _, term, svc) = self.facts.clone().unwrap_or_default(); parts(px(0.)).child(title("STATUS")).child(kv("Claude Terminal", term, true)).child(kv("Services", svc, false)) }
            "machine" => parts(T::SP_10).child(title("THIS MACHINE")).then(self.sys_panel(shift(want, 1)), T::SP_10),
            "reclaim" => parts(T::SP_10).child(title("RECLAIM DISK SPACE")).then(self.maint_panel(shift(want, 1), cx), T::SP_10),
            "collab" => parts(T::SP_10).child(title("OUTSIDE COLLABORATORS")).then(self.collab_panel(shift(want, 1), cx), T::SP_10),
            "tunnel" => {
                let Some(t) = &self.tunnel else { return Some(parts(px(0.))) };
                let url = t.url.clone();
                let link = url != "—";
                parts(px(0.)).child(title("TUNNEL"))
                    .child(div().flex().items_center().gap(T::SP_8).py(T::SP_6).border_b_1().border_color(T::border_subtle())
                        .child(div().text_size(T::TEXT_13).text_color(T::text_secondary()).child("URL"))
                        .child(div().flex_1().min_w_0())
                        .child(div().id("tunnel-url").max_w(relative(T::INFO_VALUE_SHARE)).font_family(T::MONO).text_size(T::TEXT_12)
                            .text_color(if link { T::accent() } else { T::text() })
                            .when(link, |d| d.cursor_pointer().hover(|d| d.text_color(T::accent_hover())))
                            .child(url.clone())
                            .on_click(move |_, window, cx| if link { act("open-url", &url, window, cx) })))
                    .child(kv("Status", t.status.clone(), !t.cf.is_empty()))
                    .when(!t.cf.is_empty(), |d| d.child(kv("Cloudflare service", t.cf.clone(), false)))
            }
            _ => parts(T::SP_10)
                .child(div().flex().items_center().gap(T::SP_8)
                    .child(div().flex_1().min_w_0().text_size(T::TEXT_12).font_weight(T::W_SEMIBOLD).text_color(T::text_muted()).child("SERVER LOGS"))
                    .child(w::button("copy-logs", "Copy").icon(IconName::Copy).on_click(on("copy-logs", ""))))
                .child(self.log_box(cx)),
        })
    }

    /// The page's rows: each section's parts, one row each (F62), the list
    /// spliced where they changed (the scroll place kept) and every row built
    /// again.
    fn relayout(&mut self, cx: &mut Context<Self>) {
        let kinds = self.kinds();
        let mut new = vec![];
        for k in &kinds {
            let n = self.sec_parts(k, Some(usize::MAX), cx).map(|p| p.len()).unwrap_or(1);
            new.extend((0..n).map(|j| (*k, j, n)));
        }
        let old = std::mem::take(&mut self.slots);
        // The rows to build again: from the first that changed place (to the
        // last, when the count changed: every row after it moved), and the
        // stale sections' rows; every row after a change of everything.
        let mut from = new.len();
        let mut to = new.len();
        if old != new {
            let pre = old.iter().zip(&new).take_while(|(a, b)| a == b).count();
            let most = old.len().min(new.len()) - pre;
            let suf = old.iter().rev().zip(new.iter().rev()).take(most).take_while(|(a, b)| a == b).count();
            self.page_list.splice(pre..old.len() - suf, new.len() - pre - suf);
            from = pre;
            to = if old.len() == new.len() { new.len() - suf } else { new.len() };
        }
        let all = std::mem::take(&mut self.stale_all);
        let kinds_stale = std::mem::take(&mut self.stale_kinds);
        let redo: Vec<usize> = (0..new.len()).filter(|i| all || (from..to).contains(i) || kinds_stale.contains(&new[*i].0)).collect();
        self.slots = new;
        self.page_kinds = kinds;
        let n = self.slots.len();
        match &mut self.rows {
            Some(r) => { r.resize(n, cx); for i in redo { r.changed_one(i, cx); } }
            None => {
                let me = cx.entity().downgrade();
                self.rows = Some(crate::rows::Rows::new(n, move |i, _, cx| me.update(cx, |v, cx| v.item(i, cx)).unwrap_or_else(|_| div().into_any_element()), cx));
            }
        }
        self.page_list.remeasure();
    }

    /// One row of the page: part `j` of a section, drawn as its slice of the
    /// section's card (and the page's gap under the card, but the last).
    fn item(&mut self, i: usize, cx: &mut Context<Self>) -> AnyElement {
        let Some((kind, j, n)) = self.slots.get(i).copied() else { return div().into_any_element() };
        let last_row = i + 1 == self.slots.len();
        let el: AnyElement = match self.sec_parts(kind, Some(j), cx) {
            // A down server: say so over the last figures, with Retry (F66).
            None => w::error_state("info-retry", "Not connected to the server: these figures may be out of date.", |_, _, cx| { render_all(cx); with(cx, |_, _| {}); }).into_any_element(),
            Some(p) => {
                // The section's parts changed without a change saying so: lay out again.
                if p.len() != n { self.stale = true; self.stale_all = true; cx.notify(); }
                let (el, g) = p.take(j).unwrap_or_else(|| (div().into_any_element(), px(0.)));
                slice(j, n, T::R_CONTROL, T::border(), Some(T::bg_secondary())).flex_none().px(T::SP_16)
                    .pt(if j == 0 { T::SP_16 } else { g }).when(j + 1 == n, |d| d.pb(T::SP_16))
                    .child(el).into_any_element()
            }
        };
        div().w_full().when(j + 1 == n && !last_row, |d| d.pb(T::SP_12)).child(el).into_any_element()
    }

    /// A line of the server log (a cached row of its own).
    fn log_line(&self, i: usize) -> AnyElement {
        let Some((t, l)) = self.logs.get(i) else { return div().into_any_element() };
        div().px(T::SP_6).font_family(T::MONO).text_size(T::TEXT_11)
            .text_color(match l.as_str() { "error" => T::red(), "warn" => T::yellow(), _ => T::text_muted() }).child(t.clone()).into_any_element()
    }
}

impl Render for InfoView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("info");
        // The page as a virtual list of its sections' parts, each a cached
        // view (crate::rows), replayed moved while the wheel only scrolls it:
        // a wheel frame builds again only the parts the list's edges cut. A
        // change lays them out and builds them all again.
        if self.slots.is_empty() { self.stale_all = true; }
        if self.slots.is_empty() || std::mem::take(&mut self.stale) { self.relayout(cx); }
        if self.rows.as_ref().is_some_and(|r| r.take_grew()) { self.page_list.remeasure(); }
        // The server log's lines, cached rows too: a line appended is a row
        // more; the lines moved up (the oldest dropped) build them again.
        match &mut self.log_rows {
            Some(r) => { r.resize(self.logs.len(), cx); if std::mem::take(&mut self.logs_moved) { r.changed(cx); self.log_list.remeasure(); } }
            None => {
                let me = cx.entity().downgrade();
                self.log_rows = Some(crate::rows::Rows::new(self.logs.len(), move |i, _, cx| me.update(cx, |v, _| v.log_line(i)).unwrap_or_else(|_| div().into_any_element()), cx));
            }
        }
        if self.log_rows.as_ref().is_some_and(|r| r.take_grew()) { self.log_list.remeasure(); }
        let page = list(self.page_list.clone(), cx.processor(|v: &mut InfoView, i: usize, _, _| v.rows.as_ref().map(|r| r.el(i)).unwrap_or_else(|| div().into_any_element())))
            .size_full().p(T::SP_16).bg(T::bg());
        let dlg = self.dialogs(window, cx);
        div().size_full().flex().flex_col().min_h_0().child(page).children(dlg)
    }
}

// ─── The driver ───

/// A driver action (Some(answer) for a name it knows).
pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    match name {
        "info-act" => { act(&a(0), &a(1), window, cx); Some(json!({ "ok": true })) }
        "info-log" => {
            let m = json!({ "time": rules::now_ms(), "level": if a(1).is_empty() { "info".into() } else { a(1) }, "text": a(0) });
            with_only(cx, "logs", |s, _| s.append_log(&m));
            Some(json!({ "ok": true }))
        }
        "info-field" => {
            let e = ent(cx);
            e.update(cx, |v, cx| v.ensure_inputs(window, cx));
            let (field, val) = (a(0), a(1));
            let ok = e.update(cx, |s, cx| {
                let inp = s.inputs.as_ref().map(|i| match field.as_str() { "name" => Some(i.name.clone()), "tg" => Some(i.tg.clone()), "amount" => Some(i.amount.clone()), "limit" => Some(i.limit.clone()), _ => None });
                match field.as_str() {
                    "name" => s.inv_name = val.clone(), "tg" => s.inv_tg = val.clone(), "amount" => s.inv_amount = val.clone(), "limit" => s.inv_limit = val.clone(),
                    "unit" => s.inv_unit = val.parse().unwrap_or(0),
                    _ => return false,
                }
                if let Some(Some(i)) = inp { i.update(cx, |st, cx| st.set_value(val.clone(), window, cx)); }
                s.stale_only("collab");
                cx.notify();
                true
            });
            Some(if ok { json!({ "ok": true }) } else { json!({ "ok": false, "error": "unknown field" }) })
        }
        _ => None,
    }
}

/// The driver's view of this screen (the Slint client's names).
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    if !cx.has_global::<Handle>() { return json!({ "shown": false, "polling": false, "project": null, "tunnel": null, "logs": 0, "logsLoading": true }); }
    let e = ent(cx);
    let s = e.read(cx);
    let project = project_facts(&s.services, cx).map(|(alias, name, path, terminal, services)| json!({ "alias": alias, "name": name, "path": path, "terminal": terminal, "services": services })).unwrap_or(Value::Null);
    let rows: Vec<Value> = s.sys.as_ref().map(|x| x.rows.iter().filter_map(|r| if let SysRow::Line(k, v) = r { Some(json!([k, v])) } else { None }).collect()).unwrap_or_default();
    let (total, tasks) = rules::maint_rows(&s.maint, &s.maint_busy);
    let projects: Vec<Value> = invite_projects(cx).into_iter().map(|(k, _)| json!({ "key": k, "on": s.picked.contains(&k) })).collect();
    json!({
        "shown": s.shown, "polling": s.poll.is_some(),
        "project": project,
        "sys": { "ready": s.sys.is_some(), "cpu": s.sys.as_ref().map(|x| x.cpu.clone()).unwrap_or_default(), "cores": s.sys.as_ref().map(|x| x.cores.len()).unwrap_or(0),
                 "spark": s.sys.as_ref().is_some_and(|x| x.hist.len() >= 2), "rows": rows },
        "maint": { "state": s.maint_state, "total": if s.maint_state == "data" { total } else { String::new() },
                   "tasks": tasks.iter().map(|t| json!({ "id": t.id, "label": t.label, "size": t.size, "enabled": t.enabled, "armed": s.armed == t.id })).collect::<Vec<_>>() },
        "collab": { "state": s.collab_state, "sandboxOk": s.sb_ok, "people": s.people.len(), "expiry": s.expiry(), "projects": projects },
        "tunnel": s.tunnel.as_ref().map(|t| json!({ "url": t.url, "status": t.status, "cf": t.cf })).unwrap_or(Value::Null),
        "logs": s.logs.len(), "lastLog": s.logs.last().map(|x| x.0.clone()).unwrap_or_default(), "logsLoading": s.logs_loading,
        "cred": s.cred.is_some(), "git": s.git.is_some(), "copied": s.copied, "modal": s.cred.is_some() || s.git.is_some(),
    })
}

#[cfg(test)]
mod gpui_tests {
    use super::{ent, LOG_KEEP};
    use serde_json::json;

    #[gpui::test]
    fn the_server_log_is_a_bounded_virtual_list(cx: &mut gpui::TestAppContext) {
        cx.update(|cx| {
            let e = ent(cx);
            e.update(cx, |v, _| {
                for i in 0..LOG_KEEP + 25 { v.append_log(&json!({ "text": format!("line {i}"), "level": "info" })); }
                assert_eq!(v.logs.len(), LOG_KEEP);
                assert_eq!(v.log_list.item_count(), LOG_KEEP, "the list follows the lines, spliced");
                assert!(v.logs.last().is_some_and(|l| l.0.ends_with(&format!("line {}", LOG_KEEP + 24))));
            });
        });
    }

    use super::{act, load_collab};
    use crate::homepool::testkit;
    use crundi_widgets as w;
    use serde_json::Value;

    /// The server's side of the collaborators, whose branch merges as `preview` says.
    fn people(preview: Value) -> testkit::Fake {
        testkit::Fake::start(move |path, body| match (path, body["action"].as_str()) {
            ("/api/collaborators", None) => json!({ "ok": true, "collaborators": [{ "id": "g1", "name": "Ali", "project": "demo", "branch": "collab/ali", "expiresAt": 4102444800000i64 }] }),
            ("/api/collaborators", Some("mergePreview")) => preview.clone(),
            ("/api/collaborators", Some("merge")) => json!({ "ok": true, "merged": "collab/ali", "into": "main" }),
            _ => json!({ "ok": true }),
        })
    }
    /// The project list as the shell has it: demo is named "Demo app".
    fn named(cx: &mut gpui::VisualTestContext) {
        cx.update(|_, cx| crundi_shell::stores(cx).projects.update(cx, |p, _| p.list = vec![crundi_shell::projects::Project {
            alias: "demo".into(), name: "Demo app".into(), icon: String::new(), icon_source: String::new(), icon_found_at: String::new(), facts: Default::default(), dot: "", heart: None, sched: false, factory: None,
        }]));
    }
    fn sent(f: &testkit::Fake) -> Vec<String> { f.posts("/api/collaborators").iter().map(|b| b["action"].as_str().unwrap_or("").to_string()).collect() }
    fn press(action: &str, cx: &mut gpui::VisualTestContext) -> Value {
        cx.update(|window, cx| act(action, "g1", window, cx));
        cx.run_until_parked();
        cx.update(|_, cx| w::ask_props(cx))
    }
    /// The dialog's answer, given while the screen itself is being changed (as a listener of its own does).
    fn answer(ok: bool, cx: &mut gpui::VisualTestContext) {
        cx.update(|window, cx| ent(cx).update(cx, |_, cx| assert!(w::ask_answer(ok, None, window, cx))));
        cx.run_until_parked();
    }

    // H7
    #[gpui::test]
    fn revoke_and_a_new_passcode_ask_first(cx: &mut gpui::TestAppContext) {
        let f = people(json!({}));
        let cx = testkit::window(cx, &f);
        cx.update(|_, cx| load_collab(cx));
        cx.run_until_parked();
        named(cx);
        for (action, posts, title) in [("collab-revoke", "revoke", "Revoke Ali in Demo app?"), ("collab-reissue", "reissue", "Make a new passcode for Ali?"), ("collab-remove", "remove", "Remove Ali from Demo app?")] {
            let had = sent(&f).len();
            assert_eq!(press(action, cx)["title"], title);
            assert_eq!(sent(&f).len(), had, "{posts}: nothing is sent before the answer");
            answer(false, cx);
            assert_eq!(sent(&f).len(), had, "{posts}: nothing on Cancel");
            press(action, cx);
            answer(true, cx);
            assert_eq!(sent(&f)[had..], [posts.to_string()]);
        }
    }

    // A10: Remove says that work is lost, in the web's words.
    #[gpui::test]
    fn remove_says_what_is_lost(cx: &mut gpui::TestAppContext) {
        let f = people(json!({}));
        let cx = testkit::window(cx, &f);
        cx.update(|_, cx| load_collab(cx));
        cx.run_until_parked();
        named(cx);
        let ask = press("collab-remove", cx);
        assert_eq!((&ask["title"], &ask["ok"], &ask["danger"]), (&json!("Remove Ali from Demo app?"), &json!("Remove"), &json!(true)));
        assert_eq!(ask["message"], "Their access ends and their working copy is deleted: what they did not commit is lost. Commits not merged yet stay on their branch.");
        // A project with no name of its own reads as its alias.
        cx.update(|_, cx| crundi_shell::stores(cx).projects.update(cx, |p, _| p.list.clear()));
        answer(false, cx);
        assert_eq!(press("collab-remove", cx)["title"], "Remove Ali from demo?");
        answer(false, cx);
        assert!(sent(&f).is_empty());
    }

    // H7
    #[gpui::test]
    fn merge_shows_the_commits_and_asks(cx: &mut gpui::TestAppContext) {
        let f = people(json!({ "ok": true, "clean": true, "conflicts": [], "commits": 3, "target": "main", "branch": "collab/ali" }));
        let cx = testkit::window(cx, &f);
        cx.update(|_, cx| load_collab(cx));
        cx.run_until_parked();
        named(cx);
        let ask = press("collab-merge-owner", cx);
        assert_eq!(ask["title"], "Merge Ali into main?");
        assert_eq!(ask["message"], "3 commits from collab/ali in Demo app.", "the project by its name (B12)");
        assert_eq!(sent(&f), ["mergePreview"]);
        answer(true, cx);
        assert_eq!(sent(&f), ["mergePreview", "merge"]);
    }

    // H7
    #[gpui::test]
    fn a_merge_that_conflicts_shows_them_and_cannot_be_pressed(cx: &mut gpui::TestAppContext) {
        let f = people(json!({ "ok": true, "clean": false, "conflicts": ["src/a.js", "README.md"], "commits": 1, "target": "main", "branch": "collab/ali" }));
        let cx = testkit::window(cx, &f);
        cx.update(|_, cx| load_collab(cx));
        cx.run_until_parked();
        let ask = press("collab-merge-owner", cx);
        let words = ask["message"].as_str().unwrap_or("");
        assert!(words.starts_with("1 commit from collab/ali in demo.") && words.contains("src/a.js") && words.contains("README.md") && words.contains("rebase onto main"), "{words}");
        assert_eq!(ask["buttons"], json!(["Close"]));
        answer(true, cx);
        assert_eq!(sent(&f), ["mergePreview"], "no merge is sent");
    }
}
