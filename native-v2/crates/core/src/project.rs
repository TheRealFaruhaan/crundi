//! Ports the rail's project facts, status dot and line (shlProjectFacts, shlDotCls, shlStateWord and
//! shlProjectLine, src/webapp-html.js "The rail"; redesign-2.md Q4). A project's letters are the web's
//! projectInitials, already in core as `head::project_initials`, re-exported here as `letters`.
//!
//! `head::project_dot` stays for today's callers; this is the redesign's rule, which also knows a parked chat.

use serde_json::Value;

pub use crate::head::project_initials as letters;

fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("")
}

/// A project's state over its terminals and chats.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum St {
    /// Nothing running and nothing parked.
    #[default]
    None,
    Input,
    Working,
    Waiting,
    Running,
    Parked,
}

/// What the rail says of a project.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Facts {
    pub st: St,
    /// Its services, and how many run.
    pub svcs: usize,
    pub svc_run: usize,
    /// It has scheduled tasks.
    pub sched: bool,
    /// Its factory run: the factory's name and the run's status, and whether it needs you.
    pub factory: Option<(String, String)>,
    pub factory_needs: bool,
}

/// The facts of project `alias` (any case) over the state's terminals and services. `scheduled` and the factory
/// run are what the caller has (the scheduled projects, the first run of this project and whether it needs you).
pub fn facts(alias: &str, terminals: &[Value], services: &[Value], scheduled: bool, factory: Option<(&str, &str, bool)>) -> Facts {
    let k = alias.to_lowercase();
    // A project's entries keep its alias with their worktree beside it, so its worktrees' chats count on its dot
    // (next-4.md E); a worktree's (its alias as `alias`) are the ones of that folder.
    let ours = |t: &Value| s(t, "project").to_lowercase() == k || crate::worktrees::folder(t).to_lowercase() == k;
    let mine: Vec<&Value> = terminals.iter().filter(|t| ours(t)).collect();
    let running: Vec<&&Value> = mine.iter().filter(|t| s(t, "status") == "running" && s(t, "kind") != "parked").collect();
    let has = |st: &str| running.iter().any(|t| s(t, "agentState") == st);
    let st = if has("needs-input") {
        St::Input
    } else if has("working") {
        St::Working
    } else if has("waiting") {
        St::Waiting
    } else if !running.is_empty() {
        St::Running
    } else if mine.iter().any(|t| s(t, "kind") == "parked") {
        St::Parked
    } else {
        St::None
    };
    let svcs: Vec<&Value> = services.iter().filter(|x| s(x, "alias").to_lowercase() == k).collect();
    Facts {
        st,
        svcs: svcs.len(),
        svc_run: svcs.iter().filter(|x| s(x, "status") == "running").count(),
        sched: scheduled,
        factory: factory.map(|(n, st, _)| (n.to_string(), st.to_string())),
        factory_needs: factory.is_some_and(|f| f.2),
    }
}

/// The dot's tone (Q4): needs input and waiting `warn`; working `ok` and live; running `ok` and still; parked
/// hollow; none drawn otherwise. The colours are the theme's.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dot {
    None,
    Warn,
    OkLive,
    Ok,
    Parked,
}

pub fn dot(st: St) -> Dot {
    match st {
        St::Input | St::Waiting => Dot::Warn,
        St::Working => Dot::OkLive,
        St::Running => Dot::Ok,
        St::Parked => Dot::Parked,
        St::None => Dot::None,
    }
}

/// The state's words: "Needs input", "Working", "Waiting", "Running", "Closed while idle".
pub fn state_word(st: St) -> &'static str {
    match st {
        St::Input => "Needs input",
        St::Working => "Working",
        St::Waiting => "Waiting",
        St::Running => "Running",
        St::Parked => "Closed while idle",
        St::None => "",
    }
}

/// The rail item's tooltip, only the parts that apply: "Atlas · 2 of 3 services running · Has scheduled tasks ·
/// Factory sprint: needs you". Running says nothing (the dot does).
pub fn line(name: &str, f: &Facts, with_name: bool) -> String {
    let mut parts: Vec<String> = Vec::new();
    if with_name {
        parts.push(name.into());
    }
    if f.st != St::None && f.st != St::Running {
        parts.push(state_word(f.st).into());
    }
    if f.svcs > 0 {
        let pl = if f.svcs == 1 { "" } else { "s" };
        parts.push(if f.svc_run > 0 { format!("{} of {} service{pl} running", f.svc_run, f.svcs) } else { format!("{} service{pl}, all stopped", f.svcs) });
    }
    if f.sched {
        parts.push("Has scheduled tasks".into());
    }
    if let Some((n, st)) = &f.factory {
        let st = if f.factory_needs { "needs you" } else if st.is_empty() { "running" } else { st.as_str() };
        parts.push(format!("Factory {n}: {st}"));
    }
    parts.join(" \u{b7} ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_state_and_its_dot() {
        let t = |v: Value| facts("Atlas", v.as_array().unwrap(), &[], false, None).st;
        assert_eq!(t(json!([])), St::None);
        assert_eq!(t(json!([{ "project": "atlas", "status": "running", "agentState": "idle" }])), St::Running);
        assert_eq!(t(json!([{ "project": "atlas", "status": "running", "agentState": "waiting" }, { "project": "atlas", "status": "running", "agentState": "working" }])), St::Working);
        assert_eq!(t(json!([{ "project": "atlas", "status": "running", "agentState": "working" }, { "project": "ATLAS", "status": "running", "agentState": "needs-input" }])), St::Input);
        // A parked chat is not running, even with its last state; with nothing running the project is parked.
        assert_eq!(t(json!([{ "project": "atlas", "status": "running", "kind": "parked", "agentState": "working" }])), St::Parked);
        assert_eq!(t(json!([{ "project": "atlas", "status": "exited" }])), St::None);
        assert_eq!(t(json!([{ "project": "web", "status": "running" }])), St::None);
        assert_eq!([St::Input, St::Waiting, St::Working, St::Running, St::Parked, St::None].map(dot), [Dot::Warn, Dot::Warn, Dot::OkLive, Dot::Ok, Dot::Parked, Dot::None]);
        assert_eq!(letters("crundi factory"), "CF");
    }

    /// next-4.md E: the project's own dot counts its worktrees' chats; a worktree's dot is its own.
    #[test]
    fn a_worktrees_chat_shows_on_its_project() {
        let t = json!([{ "project": "crundi", "status": "running", "agentState": "needs-input", "worktree": { "alias": "crundi@login-page-3fa91c", "id": "login-page" } }, { "project": "crundi", "status": "running", "agentState": "idle" }]);
        let t = t.as_array().unwrap();
        assert_eq!(facts("crundi", t, &[], false, None).st, St::Input);
        assert_eq!(facts("crundi@login-page-3fa91c", t, &[], false, None).st, St::Input);
        assert_eq!(facts("crundi@other-000000", t, &[], false, None).st, St::None);
        assert_eq!(facts("dhivo", t, &[], false, None).st, St::None);
    }

    #[test]
    fn the_whole_line() {
        let svcs = json!([{ "alias": "atlas", "status": "running" }, { "alias": "Atlas", "status": "running" }, { "alias": "atlas", "status": "stopped" }, { "alias": "web", "status": "running" }]);
        let f = facts("atlas", &[], svcs.as_array().unwrap(), true, Some(("sprint", "running", true)));
        assert_eq!(line("Atlas", &f, true), "Atlas \u{b7} 2 of 3 services running \u{b7} Has scheduled tasks \u{b7} Factory sprint: needs you");
        let one = json!([{ "alias": "atlas", "status": "stopped" }]);
        let term = json!([{ "project": "atlas", "status": "running", "agentState": "needs-input" }]);
        let f = facts("atlas", term.as_array().unwrap(), one.as_array().unwrap(), false, Some(("night", "", false)));
        assert_eq!(line("Atlas", &f, false), "Needs input \u{b7} 1 service, all stopped \u{b7} Factory night: running");
        assert_eq!(line("Atlas", &Facts { st: St::Running, ..Facts::default() }, false), "");
    }
}
