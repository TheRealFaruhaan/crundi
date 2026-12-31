//! The projects store (the shell's): the projects, the open one, the
//! event stream's terminals (chats and Claude terminals) and each project's
//! dot, and the projects' icons. It changes from the live hub (the "state"
//! event, at most once a frame) and from a pick in the sidebar; it notifies
//! only when what it holds changed.

use crundi_core::{project::{self, Facts, St}, store};
use gpui::*;
use serde_json::Value;
use std::{collections::HashMap, sync::Arc};

/// A state as the rail's dot names it.
fn dot_word(st: St) -> &'static str {
    match st { St::Input => "needs-input", St::Working => "working", St::Waiting => "waiting", St::Running => "running", St::Parked => "parked", St::None => "" }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Project {
    pub alias: String,
    pub name: String,
    /// GET /api/project-icon?… (the server's pick of the repo's icon), or "".
    pub icon: String,
    /// Where the icon comes from (the state's `iconSource`): "own", "found", or "" (letters,
    /// or an older server, which sends `icon` alone: found).
    pub icon_source: String,
    /// Where a found icon is in the project (`iconFoundAt`), or "".
    pub icon_found_at: String,
    /// The rail's facts (`core::project::facts`, the one rule for a project's
    /// dot and line: redesign-8.md, the pure modules' ruling).
    pub facts: Facts,
    /// The sidebar's dot as today's controls name it, from `facts`:
    /// needs-input | working | waiting | running | parked | "".
    pub dot: &'static str,
    /// Its registered services: (running, all); None when it has none (the heartbeat).
    pub heart: Option<(usize, usize)>,
    /// It has upcoming scheduled tasks (the clock).
    pub sched: bool,
    /// A factory running in it: (its name, it needs you, its status).
    pub factory: Option<(String, bool, String)>,
    /// Its linked worktrees (the state's `worktrees`; 0 from an older server): over 0, the rail's arrow.
    pub worktrees: usize,
}

impl Project {
    /// The heartbeat's tooltip (renderProjects).
    pub fn heart_tip(&self) -> String {
        match self.heart {
            Some((r, n)) if r > 0 => format!("{r} of {n} service(s) running"),
            Some((_, n)) => format!("{n} service(s), all stopped"),
            None => String::new(),
        }
    }
    /// The rail item's whole line (W 3133): "Atlas · 2 of 3 services running ·
    /// Has scheduled tasks · Factory sprint: needs you".
    pub fn line(&self) -> String { project::line(&self.name, &self.facts, true) }
    /// The factory mark's tooltip.
    pub fn factory_tip(&self) -> String {
        self.factory.as_ref().map(|(n, needs, st)| format!("Factory {n}: {}", if *needs { "needs you" } else { st })).unwrap_or_default()
    }
}

/// A factory run needs the owner (the web's factoryNeedsYou).
pub fn factory_needs_you(r: &Value) -> bool {
    let st = r.get("status").and_then(|s| s.as_str()).unwrap_or("");
    let waiting = r.get("waitingOn").is_some_and(|w| !(w.is_null() || *w == Value::Bool(false) || w.as_str() == Some("")));
    matches!(st, "crashed" | "finishing" | "waiting") || waiting
}

/// The open project changed (the areas hear it once the update is over).
pub struct ProjectPicked(pub String);

#[derive(Default)]
pub struct Projects {
    pub list: Vec<Project>,
    /// The folder on show: a project's alias, or a worktree's (from the server, never taken apart).
    pub open: String,
    /// The project `open` belongs to: itself, or a worktree's project.
    home: String,
    /// The event stream's last terminals.
    pub terminals: Vec<Value>,
    raw: Vec<Value>,
    /// Who is signed in: "owner" or "collaborator" (the state's role).
    pub role: String,
    /// A collaborator's own access as the state gives it (`collab`: invitations, expiresAt, usage); null for the owner.
    pub collab: Value,
    /// "multi" (projects added by hand: they can be removed) or "single"
    /// (GET /api/projects/config).
    pub mode: String,
    services: Vec<Value>,
    scheduled: Vec<String>,
    factory_runs: Vec<Value>,
    /// The icons that have arrived, by their address.
    icons: HashMap<String, Option<Arc<Image>>>,
}
impl EventEmitter<ProjectPicked> for Projects {}

impl Projects {
    /// The open project's name ("" for none); a worktree's is its project's (next-4.md E: the top bar reads
    /// `crundi / <branch>`).
    pub fn open_name(&self) -> String {
        let alias = self.open_parent();
        self.list.iter().find(|p| p.alias == alias).map(|p| p.name.clone()).unwrap_or_default()
    }

    /// The project the open folder belongs to: the open alias, or a worktree's project.
    pub fn open_parent(&self) -> &str { if self.home.is_empty() { &self.open } else { &self.home } }
    /// A worktree is open.
    pub fn open_is_worktree(&self) -> bool { !self.home.is_empty() && self.home != self.open }

    /// A worktree's dot (its folder's chats), as a project's: "needs-input", "working", … or "".
    pub fn folder_dot(&self, alias: &str) -> &'static str { dot_word(project::facts(alias, &self.terminals, &[], false, None).st) }

    /// The event stream's last services and active factory runs (every project's).
    pub fn services(&self) -> &[Value] { &self.services }
    pub fn factory_runs(&self) -> &[Value] { &self.factory_runs }

    /// The projects as the server sent them (Operations: a project's settings, Homepool's lists).
    pub fn raw(&self) -> &[Value] { &self.raw }

    /// A project's folder on the server ("" when unknown).
    pub fn path_of(&self, alias: &str) -> String {
        self.raw.iter().find(|p| p.get("alias").and_then(|a| a.as_str()) == Some(alias)).and_then(|p| p.get("path").and_then(|v| v.as_str())).unwrap_or("").to_string()
    }

    /// Every project's alias and folder (a path from a chat finds its project).
    pub fn paths(&self) -> Vec<(String, String)> {
        self.raw.iter().map(|p| (p.get("alias").and_then(|a| a.as_str()).unwrap_or("").to_string(), p.get("path").and_then(|v| v.as_str()).unwrap_or("").to_string())).collect()
    }

    /// The picture of a project's icon, if it has arrived.
    pub fn icon_of(&self, alias: &str) -> Option<Arc<Image>> {
        // A worktree shows its project's picture (the open one's project is known).
        let alias = if alias == self.open { self.open_parent() } else { alias };
        let p = self.list.iter().find(|p| p.alias == alias)?;
        self.icons.get(&p.icon).cloned().flatten()
    }

    fn derive(&mut self) -> Vec<Project> {
        self.raw.iter().map(|p| {
            let alias = p.get("alias").and_then(|a| a.as_str()).unwrap_or("").to_string();
            let name = p.get("name").and_then(|n| n.as_str()).filter(|n| !n.is_empty()).unwrap_or(&alias).to_string();
            let icon = p.get("icon").and_then(|u| u.as_str()).unwrap_or("").to_string();
            let low = alias.to_lowercase();
            let of = |v: &Value, k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
            let (icon_source, icon_found_at) = (of(p, "iconSource"), of(p, "iconFoundAt"));
            let sched = self.scheduled.iter().any(|x| *x == low);
            let run = self.factory_runs.iter().find(|r| of(r, "project").to_lowercase() == low).map(|r| (of(r, "factoryName"), of(r, "status"), factory_needs_you(r)));
            let facts = project::facts(&alias, &self.terminals, &self.services, sched, run.as_ref().map(|(n, s, y)| (n.as_str(), s.as_str(), *y)));
            let dot = dot_word(facts.st);
            let heart = (facts.svcs > 0).then_some((facts.svc_run, facts.svcs));
            let factory = run.map(|(n, s, y)| (n, y, s));
            let worktrees = crundi_core::worktrees::count(p);
            Project { alias, name, icon, icon_source, icon_found_at, facts, dot, heart, sched, factory, worktrees }
        }).collect()
    }

    /// A project's icon as Icon… left it (saved, removed), before the state says so:
    /// its address, its source and where a found one is ("" for none).
    pub fn set_icon(&mut self, alias: &str, icon: &str, source: &str, found_at: &str, cx: &mut Context<Self>) {
        let Some(p) = self.raw.iter_mut().find(|p| p.get("alias").and_then(|a| a.as_str()) == Some(alias)) else { return };
        let Some(o) = p.as_object_mut() else { return };
        for (k, v) in [("icon", icon), ("iconSource", source), ("iconFoundAt", found_at)] {
            if v.is_empty() { o.remove(k); } else { o.insert(k.into(), Value::String(v.into())); }
        }
        self.rederive(cx);
    }

    /// A project's count of worktrees from the `worktrees` event (`count`), its arrow drawn from it with nothing read
    /// (step 3, F60 d). False when it was that already.
    pub fn set_worktree_count(&mut self, alias: &str, n: usize, cx: &mut Context<Self>) -> bool {
        let Some(p) = self.raw.iter_mut().find(|p| p.get("alias").and_then(|a| a.as_str()) == Some(alias)) else { return false };
        if crundi_core::worktrees::count(p) == n { return false; }
        let Some(o) = p.as_object_mut() else { return false };
        o.insert("worktrees".into(), Value::from(n));
        self.rederive(cx);
        true
    }

    /// The projects list (GET /api/projects, or the state event's).
    pub fn set_projects(&mut self, raw: Vec<Value>, cx: &mut Context<Self>) {
        if raw == self.raw { return; }
        self.raw = raw;
        self.rederive(cx);
    }

    /// The event stream's state: its projects (when it has them) and terminals.
    pub fn apply_state(&mut self, st: &Value, cx: &mut Context<Self>) {
        let mut changed = false;
        if let Some(p) = st.get("projects").and_then(|p| p.as_array()) { if !p.is_empty() && *p != self.raw { self.raw = p.clone(); changed = true; } }
        if let Some(t) = st.get("terminals").and_then(|t| t.as_array()) {
            // A chat's title, long title or state is read from the terminals
            // (the heads, through their `watch`): a change there notifies
            // even when the derived list stays the same (F29: a rename came
            // in and no head redrew). Observers compare what they show.
            if *t != self.terminals { self.terminals = t.clone(); changed = true; cx.notify(); }
        }
        // The sidebar's marks: services (the heartbeat), schedules, factory runs.
        if let Some(v) = st.get("services").and_then(|x| x.as_array()) { if *v != self.services { self.services = v.clone(); changed = true; } }
        if let Some(v) = st.get("scheduled").and_then(|x| x.as_array()) {
            let v: Vec<String> = v.iter().filter_map(|x| x.as_str().map(|s| s.to_lowercase())).collect();
            if v != self.scheduled { self.scheduled = v; changed = true; }
        }
        if let Some(v) = st.get("factoryRuns").and_then(|x| x.as_array()) { if *v != self.factory_runs { self.factory_runs = v.clone(); changed = true; } }
        if let Some(r) = st.get("role").and_then(|x| x.as_str()) { if r != self.role { self.role = r.to_string(); cx.notify(); } }
        let c = st.get("collab").cloned().unwrap_or(Value::Null);
        if c != self.collab { self.collab = c; cx.notify(); }
        if changed { self.rederive(cx); }
    }

    fn rederive(&mut self, cx: &mut Context<Self>) {
        let list = self.derive();
        if list != self.list { self.list = list; cx.notify(); }
        self.fetch_icons(cx);
    }

    /// Open a project (the sidebar, the driver); the areas hear it.
    pub fn pick(&mut self, alias: &str, cx: &mut Context<Self>) { self.pick_in(alias, alias, cx) }

    /// Open a worktree of project `home` (its alias from the server): its own workbench, Files, Git, services and
    /// terminals; the project's tabs stay the project's (next-4.md E).
    pub fn pick_worktree(&mut self, alias: &str, home: &str, cx: &mut Context<Self>) { self.pick_in(alias, home, cx) }

    fn pick_in(&mut self, alias: &str, home: &str, cx: &mut Context<Self>) {
        if self.open == alias && self.open_parent() == home { return; }
        self.open = alias.to_string();
        self.home = home.to_string();
        let keep = if alias == home { String::new() } else { home.to_string() };
        store::update(|s| { s.project = alias.to_string(); s.project_home = keep; });
        cx.emit(ProjectPicked(alias.to_string()));
        cx.notify();
    }

    /// How many icons have arrived (a view drawing them redraws when one did).
    pub fn icons_ready(&self) -> usize { self.icons.values().filter(|i| i.is_some()).count() }

    /// Who is signed in is a collaborator (the web's userRole).
    pub fn collaborator(&self) -> bool { self.role == "collaborator" }

    /// The project mode (GET /api/projects/config).
    pub fn set_mode(&mut self, mode: &str, cx: &mut Context<Self>) {
        if self.mode != mode { self.mode = mode.to_string(); cx.notify(); }
    }

    /// The projects in a new order (a drag in the sidebar), at once; the
    /// caller tells the server.
    pub fn reorder(&mut self, order: &[String], cx: &mut Context<Self>) {
        let pos = |v: &Value| { let a = v.get("alias").and_then(|a| a.as_str()).unwrap_or(""); order.iter().position(|x| x == a).unwrap_or(usize::MAX) };
        self.raw.sort_by_key(pos);
        self.rederive(cx);
    }

    /// A project removed (the server said so): gone from the list; the open
    /// one closes ("No project").
    pub fn removed(&mut self, alias: &str, cx: &mut Context<Self>) {
        self.raw.retain(|p| p.get("alias").and_then(|a| a.as_str()) != Some(alias));
        if self.open == alias { self.open.clear(); store::update(|s| s.project.clear()); cx.emit(ProjectPicked(String::new())); }
        self.rederive(cx);
        cx.notify();
    }

    pub fn clear(&mut self, cx: &mut Context<Self>) {
        *self = Projects::default();
        cx.notify();
    }

    /// Each project's icon, fetched once (the web's projIconSrc); the project
    /// keeps its dot and letters until it arrives, and for good if it can't.
    fn fetch_icons(&mut self, cx: &mut Context<Self>) {
        let want: Vec<String> = self.list.iter().map(|p| p.icon.clone()).filter(|u| u.starts_with("/api/project-icon?") && !self.icons.contains_key(u)).collect();
        for url in want {
            self.icons.insert(url.clone(), None);
            let Some(api) = crate::api(cx) else { return };
            let u = url.clone();
            let task = cx.background_spawn(async move { api.get_bytes(&u).ok() });
            cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| {
                let Some((200, bytes)) = task.await else { return };
                let Some(format) = sniff(&bytes) else { return };
                let _ = this.update(cx, |p, cx| { p.icons.insert(url, Some(Arc::new(Image::from_bytes(format, bytes)))); cx.notify(); });
            }).detach();
        }
    }
}

/// The picture's format from its first bytes.
pub(crate) fn sniff(b: &[u8]) -> Option<ImageFormat> {
    if b.starts_with(&[0x89, b'P', b'N', b'G']) { return Some(ImageFormat::Png); }
    if b.starts_with(&[0xFF, 0xD8]) { return Some(ImageFormat::Jpeg); }
    if b.starts_with(b"GIF8") { return Some(ImageFormat::Gif); }
    if b.len() > 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP" { return Some(ImageFormat::Webp); }
    if b.starts_with(&[0, 0, 1, 0]) { return Some(ImageFormat::Ico); }
    if b.starts_with(b"BM") { return Some(ImageFormat::Bmp); }
    let head = String::from_utf8_lossy(&b[..b.len().min(512)]).to_ascii_lowercase();
    if head.contains("<svg") { return Some(ImageFormat::Svg); }
    None
}

/// A collaborator pushes her branch (the web's collabPush; the top bar's Push, and Git's on a narrow screen):
/// what the server said is a toast; `done` once it answered.
pub fn collab_push(cx: &mut App, done: impl FnOnce(&mut App) + 'static) {
    let project = crate::stores(cx).projects.read(cx).open.clone();
    crate::call(cx, move |api| api.post("/api/collab/push", &serde_json::json!({ "project": project })), move |r, cx| {
        done(cx);
        match r {
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(true) => crate::toast(cx, format!("Pushed {}", v.get("branch").and_then(|b| b.as_str()).unwrap_or("")), crundi_widgets::Toast::Success),
            Ok(v) => crate::toast(cx, v.get("error").and_then(|e| e.as_str()).unwrap_or("Push failed").to_string(), crundi_widgets::Toast::Error),
            Err(e) => crate::toast(cx, if e.is_empty() { "Push failed".to_string() } else { e }, crundi_widgets::Toast::Error),
        }
    });
}

/// A collaborator asks the owner to merge her branch (collabAskMerge): what the owner should know first, then sent;
/// `started` once she said it (not when she cancelled), `done` once the server answered.
pub fn collab_ask_merge(window: &mut Window, cx: &mut App, started: impl FnOnce(&mut App) + 'static, done: impl FnOnce(&mut App) + 'static) {
    let once = std::cell::Cell::new(Some((started, done)));
    crundi_widgets::ask(window, cx, crundi_widgets::Ask { title: "Anything the owner should know before merging?".into(), prompt: Some(String::new()), ..Default::default() }, move |msg, _, cx| {
        let Some(msg) = msg else { return };   // cancelled, as opposed to deliberately blank
        let Some((started, done)) = once.take() else { return };
        let project = crate::stores(cx).projects.read(cx).open.clone();
        started(cx);
        crate::call(cx, move |api| api.post("/api/collab/request", &serde_json::json!({ "kind": "merge", "project": project, "message": msg })), move |r, cx| {
            done(cx);
            match r {
                Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(true) => crate::toast(cx, "Sent to the owner", crundi_widgets::Toast::Success),
                Ok(v) => crate::toast(cx, v.get("error").and_then(|e| e.as_str()).unwrap_or("Could not send that").to_string(), crundi_widgets::Toast::Error),
                Err(_) => crate::toast(cx, "Could not send that", crundi_widgets::Toast::Error),
            }
        });
    });
}

#[cfg(test)]
mod tests {
    use super::Projects;
    use gpui::{AppContext as _, TestAppContext};
    use serde_json::json;

    #[gpui::test]
    fn the_rows_marks_follow_the_state(cx: &mut TestAppContext) {
        let p = cx.new(|_| Projects::default());
        p.update(cx, |p, cx| p.apply_state(&json!({
            "projects": [{ "alias": "demo", "name": "Demo" }, { "alias": "Other", "name": "Other" }, { "alias": "z" }],
            "role": "collaborator",
            "services": [{ "alias": "DEMO", "status": "running" }, { "alias": "demo", "status": "stopped" }, { "alias": "other", "status": "stopped" }],
            "scheduled": ["other"],
            "factoryRuns": [{ "project": "demo", "factoryName": "Ship", "status": "running" }, { "project": "other", "factoryName": "Fix", "status": "running", "waitingOn": "you" }],
        }), cx));
        p.read_with(cx, |p, _| {
            let (d, o, z) = (&p.list[0], &p.list[1], &p.list[2]);
            assert_eq!(d.heart, Some((1, 2)));
            assert_eq!(d.heart_tip(), "1 of 2 service(s) running");
            assert_eq!(o.heart_tip(), "1 service(s), all stopped");
            assert_eq!(z.heart, None);
            assert!(!d.sched && o.sched);
            assert_eq!(d.factory_tip(), "Factory Ship: running");
            assert_eq!(o.factory_tip(), "Factory Fix: needs you");
            assert!(p.collaborator());
            // One rule for the dot and the line (project::facts): the alias in any case.
            assert_eq!(d.line(), "Demo \u{b7} 1 of 2 services running \u{b7} Factory Ship: running");
            assert_eq!(o.line(), "Other \u{b7} 1 service, all stopped \u{b7} Has scheduled tasks \u{b7} Factory Fix: needs you");
        });
        // A chat of another case's alias that needs input, and a parked one (facts knows parked).
        p.update(cx, |p, cx| p.apply_state(&json!({ "terminals": [
            { "project": "DEMO", "status": "running", "agentState": "needs-input" },
            { "project": "other", "status": "running", "kind": "parked" } ] }), cx));
        p.read_with(cx, |p, _| assert_eq!((p.list[0].dot, p.list[1].dot, p.list[2].dot), ("needs-input", "parked", "")));
        // A drag's new order; a removal (of a project not open: no saved login touched).
        p.update(cx, |p, cx| p.reorder(&["z".into(), "demo".into(), "Other".into()], cx));
        p.read_with(cx, |p, _| assert_eq!(p.list.iter().map(|x| x.alias.as_str()).collect::<Vec<_>>(), ["z", "demo", "Other"]));
        p.update(cx, |p, cx| p.removed("demo", cx));
        p.read_with(cx, |p, _| assert_eq!(p.list.len(), 2));
    }
}
