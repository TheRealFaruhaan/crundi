//! What the Services tab holds and asks the server for.

use super::*;

/// The stats poll (ensureStatsPolling: 2s).
pub(super) const POLL: Duration = Duration::from_millis(2000);

#[derive(Default)]
pub struct Services {
    pub(super) shown: bool,
    pub(super) loaded: bool,
    pub(super) loading: bool,
    pub(super) error: String,
    pub(super) services: Vec<Value>,
    pub(super) forwards: Vec<Value>,
    pub(super) opts: Option<Value>,
    /// The last /api/stats "services" map.
    pub(super) stats: Option<Value>,
    pub(super) edit: Option<Edit>,
    /// Open logs: key → text.
    pub(super) logs: HashMap<String, String>,
    pub(super) log_scroll: HashMap<String, ScrollHandle>,
    pub(super) poll: Option<Task<()>>,
    /// What the last "state" said about the services (a change reloads).
    pub(super) sig: String,
    pub(super) last_url: String,
    pub(super) reg_open: bool,
    /// Name, command, working directory, stop command, tunnel port.
    pub(super) reg: [Option<Entity<w::InputState>>; 5],
    pub(super) edit_name: Option<Entity<w::InputState>>,
    /// The open project, every project's alias (sync_projects).
    pub(super) project: String,
    pub(super) aliases: Vec<String>,
}

pub(super) struct Handle(Entity<Services>);
impl Global for Handle {}

pub(super) fn ent(cx: &mut App) -> Entity<Services> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(|_| Services::default());
    cx.set_global(Handle(e.clone()));
    e
}

pub(super) fn upd<R>(cx: &mut App, f: impl FnOnce(&mut Services, &mut Context<Services>) -> R) -> R {
    let e = ent(cx);
    e.update(cx, |s, cx| { let r = f(s, cx); cx.notify(); r })
}

/// Change what the screen does not draw (no redraw).
pub(super) fn quiet<R>(cx: &mut App, f: impl FnOnce(&mut Services) -> R) -> R { let e = ent(cx); e.update(cx, |s, _| f(s)) }

/// The open project and every project's alias, kept here for drawing
/// (ARCHITECTURE.md rule 1: the view never reads the shell's stores);
/// a redraw only when they changed.
pub(super) fn sync_projects(cx: &mut App) {
    let (p, al) = (crundi_shell::project(cx), aliases(cx));
    if read(cx, |s, _| s.project == p && s.aliases == al) { return; }
    upd(cx, |s, _| { s.project = p; s.aliases = al; });
}

pub(super) fn read<R>(cx: &mut App, f: impl FnOnce(&Services, &App) -> R) -> R {
    let e = ent(cx);
    f(e.read(cx), cx)
}

// ─── Loading ───

/// loadServices: the services, then the forwards (and their options, once).
pub(super) fn load(cx: &mut App) {
    if crundi_shell::api(cx).is_none() { return; }
    let need_opts = upd(cx, |s, _| { s.loading = true; s.opts.is_none() });
    crundi_shell::call(cx, move |api| {
        let svc = api.get("/api/services")?;
        // The forwards are best effort: the card falls back to tunnel-only.
        let fwd = api.get("/api/forwards").unwrap_or(Value::Null);
        let opts = if need_opts { api.get("/api/forwards/options").unwrap_or(Value::Null) } else { Value::Null };
        let stats = api.get("/api/stats").unwrap_or(Value::Null);
        Ok(json!({ "svc": svc, "fwd": fwd, "opts": opts, "stats": stats }))
    }, |r, cx| {
        let mut failed = None;
        upd(cx, |s, _| {
            s.loading = false;
            match r {
                Ok(mut v) => {
                    s.services = v["svc"].get("services").and_then(|x| x.as_array()).cloned().unwrap_or_default();
                    s.loaded = true;
                    s.error.clear();
                    let fwd = v["fwd"].take();
                    if fwd.is_object() { s.forwards = fwd.get("forwards").and_then(|x| x.as_array()).cloned().unwrap_or_default(); }
                    let o = v["opts"].take();
                    if o.is_object() && t(&o, "ok") { s.opts = Some(o); }
                    let st = v["stats"].take();
                    if st.is_object() && st.get("error").is_none() { s.stats = st.get("services").cloned(); }
                }
                Err(e) => {
                    if s.loaded { failed = Some(format!("Failed to load services: {e}")); }
                    s.error = e;
                }
            }
            // Logs of a service that is gone close.
            let keys: Vec<String> = s.services.iter().map(|x| s_(x, "key")).collect();
            s.logs.retain(|k, _| keys.contains(k));
            if s.edit.as_ref().is_some_and(|e| !keys.contains(&e.key)) { s.edit = None; }
        });
        if let Some(e) = failed { kit::err(cx, &e); }
    });
}

pub(super) fn s_(v: &Value, k: &str) -> String { s(v, k) }

pub(super) fn reload_soon(ms: u64, cx: &mut App) {
    cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(Duration::from_millis(ms)).await;
        let _ = cx.update(|cx| load(cx));
    }).detach();
}

/// The 2s stats poll, only while the tab is on show.
pub(super) fn polling(on: bool, cx: &mut App) {
    if !on { quiet(cx, |s| s.poll = None); return; }
    if read(cx, |s, _| s.poll.is_some()) { return; }
    let task = cx.spawn(async move |cx: &mut AsyncApp| loop {
        cx.background_executor().timer(POLL).await;
        let _ = cx.update(|cx| poll_stats(cx));
    });
    quiet(cx, |s| s.poll = Some(task));
}

pub(super) fn poll_stats(cx: &mut App) {
    if crundi_shell::api(cx).is_none() { return; }
    crundi_shell::call(cx, |api| api.get("/api/stats"), |r, cx| {
        // A refused or failed poll says nothing about the services: keep the strips.
        let Ok(d) = r else { return };
        if !d.is_object() || d.get("error").is_some() { return; }
        set_stats(d.get("services").cloned(), cx);
    });
}

/// The poll's numbers: a poll that brings nothing new draws nothing.
pub(super) fn set_stats(stats: Option<Value>, cx: &mut App) -> bool {
    if read(cx, |s, _| s.stats == stats) { return false; }
    upd(cx, |s, _| s.stats = stats);
    true
}

/// The services' state in a line, for noticing a change in "state".
pub(super) fn signature(list: &[Value]) -> String {
    list.iter()
        .map(|x| format!("{}|{}|{}|{}|{}", s(x, "key"), s(x, "status"), s(x, "tunnelPort"), s(x, "tunnelEnabled"),
            x.pointer("/tunnel/status").and_then(|v| v.as_str()).map(String::from).unwrap_or_else(|| s(x, "tunnelStatus"))))
        .collect::<Vec<_>>()
        .join(";")
}

// ─── Pure rules ───

/// fmtBytes: "—" for nothing, B under a KB, then one decimal under 100.
pub(crate) fn fmt_bytes(n: Option<f64>) -> String {
    let Some(n) = n.filter(|n| n.is_finite()) else { return "\u{2014}".into() };
    if n < 1024.0 { return format!("{} B", n.round() as i64); }
    let units = ["KB", "MB", "GB", "TB"];
    let (mut v, mut i) = (n / 1024.0, 0);
    while v >= 1024.0 && i < units.len() - 1 { v /= 1024.0; i += 1; }
    if v >= 100.0 { format!("{} {}", v.round() as i64, units[i]) } else { format!("{:.1} {}", v, units[i]) }
}

/// fmtPct: "—" for nothing, whole from 100.
pub(crate) fn fmt_pct(n: Option<f64>) -> String {
    match n.filter(|n| n.is_finite()) {
        None => "\u{2014}".into(),
        Some(n) if n >= 100.0 => format!("{}%", n.round() as i64),
        Some(n) => format!("{n:.1}%"),
    }
}

/// lvl: the tone for a load (green until it matters).
pub(crate) fn level(pct: f64) -> &'static str {
    if pct >= 85.0 { "error" } else if pct >= 60.0 { "warn" } else { "ok" }
}

pub(super) fn nums(v: Option<&Value>) -> Vec<f64> {
    v.and_then(|x| x.as_array()).map(|a| a.iter().map(|x| x.as_f64().unwrap_or(0.0)).collect()).unwrap_or_default()
}

pub(super) fn max_of(vals: &[f64], floor: f64) -> f64 { vals.iter().fold(floor, |m, v| m.max(*v)) }

pub(super) fn opt_num(v: &Value, k: &str) -> Option<f64> { v.get(k).and_then(|x| x.as_f64()) }

pub(super) fn aliases(cx: &App) -> Vec<String> {
    crate::compat::session::get(cx).projects.iter().map(|p| s(p, "alias")).filter(|a| !a.is_empty()).collect()
}

// ─── Actions ───

pub(super) fn service(key: &str, cx: &mut App) -> Option<Value> {
    read(cx, |st, _| st.services.iter().find(|x| s(x, "key") == key).cloned())
}

pub(super) fn act(key: &str, action: &str, window: &mut Window, cx: &mut App) {
    match action {
        "start" | "stop" | "restart" => {
            let (k, a) = (key.to_string(), action.to_string());
            let path = format!("/api/services/{}/{}", kit::enc(&k), a);
            crundi_shell::call(cx, move |api| api.post(&path, &json!({})), move |r, cx| {
                match kit::refused(r, "Failed") {
                    Ok(_) => kit::ok(cx, &format!("{a} {k}")),
                    Err(e) => kit::err(cx, &e),
                }
                reload_soon(500, cx);
            });
        }
        "logs" => logs(key, cx),
        "port" => set_port(key, window, cx),
        "delete" => delete(key, window, cx),
        _ => {}
    }
}

/// svcDelete: asks first.
pub(super) fn delete(key: &str, window: &mut Window, cx: &mut App) {
    let k = key.to_string();
    w::ask_confirm(window, cx, w::Ask { title: "Delete service".into(), message: format!("Delete service \"{key}\"?").into(), ok: "Delete".into(), danger: true, ..Default::default() }, move |ok, _, cx| {
        if !ok { return; }
        let k = k.clone();
        let path = format!("/api/services/{}/delete", kit::enc(&k));
        crundi_shell::call(cx, move |api| api.post(&path, &json!({})), move |r, cx| {
            match kit::refused(r, "Failed") {
                Ok(_) => kit::ok(cx, &format!("Deleted {k}")),
                Err(e) => kit::err(cx, &e),
            }
            reload_soon(500, cx);
        });
    });
}
