//! A run opened from outside its tab, as on the web: a notification, a link
//! (`#factory-run=<id>`), the Inbox, a Kanban card. Its project is opened
//! first when it is another one's, and a run that is gone says so where the
//! person is. The owner's only.

use super::{answers::s, editor, list, run, store};
use crate::util;
use crundi_core::api::ApiError;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

/// The last one asked for: the answer for an earlier one opens nothing.
#[derive(Default)]
struct Asked(u64);
impl Global for Asked {}
fn turn(cx: &mut App) -> u64 { let a = cx.default_global::<Asked>(); a.0 += 1; a.0 }

/// The run's screen, in its own project. One nobody here has heard of is
/// asked for first.
pub fn open_run(id: &str, cx: &mut App) {
    if !allowed(cx) || !crundi_core::jump::run_id(id) { return; }
    let turn = turn(cx);
    let project = run::project_of(id, cx);
    if !project.is_empty() { return go(id, &project, cx); }
    let (path, id) = (format!("/api/factory-runs/get?id={id}"), id.to_string());
    crundi_shell::call(cx, move |api| match api.get(&path) {
        Err(ApiError::Status(code, why)) if code == 404 || why == "Run not found" => Ok(json!({ "gone": true })),
        r => r,
    }, move |r, cx| {
        if cx.default_global::<Asked>().0 != turn { return; }
        match r {
            Ok(v) if v["run"].is_object() => go(&id, &s(&v["run"], "project"), cx),
            Ok(v) if v["gone"] == true => util::toast(cx, "That factory run is not there any more", w::Toast::Info),
            Ok(v) => could_not(&s(&v, "error"), cx),
            Err(e) => could_not(&e, cx),
        }
    });
}

/// The run whose Director has this chat (a notification about a factory names
/// only that); `other` when there is none.
pub fn open_run_of_chat(chat: &str, other: impl FnOnce(&mut App) + 'static, cx: &mut App) {
    if !allowed(cx) { return other(cx); }
    let turn = turn(cx);
    let h = store::handles(cx);
    let here = of_chat(&h.place.read(cx).state_runs, chat).or_else(|| h.lists.read(cx).runs.as_ref().and_then(|l| of_chat(l, chat)));
    if let Some(id) = here { return open_run(&id, cx); }
    let chat = chat.to_string();
    crundi_shell::call(cx, |api| api.get("/api/factory-runs"), move |r, cx| {
        if cx.default_global::<Asked>().0 != turn { return; }
        let run = r.ok().and_then(|v| { let l = v["runs"].as_array()?; let r = l.iter().find(|r| s(r, "managerChatId") == chat)?; Some((s(r, "id"), s(r, "project"))) });
        match run { Some((id, project)) if crundi_core::jump::run_id(&id) => go(&id, &project, cx), _ => other(cx) }
    });
}

/// A run's link was followed (`crundi_shell::jump::open_link`). `ours`: it is
/// this server's; else only a run that is known here is opened.
pub(super) fn linked(id: &str, ours: bool, cx: &mut App) -> bool {
    if !allowed(cx) || (!ours && run::project_of(id, cx).is_empty()) { return false; }
    let id = id.to_string();
    cx.defer(move |cx| open_run(&id, cx));
    true
}

fn allowed(cx: &App) -> bool { crundi_shell::api(cx).is_some() && !crundi_shell::collaborator(cx) }
fn of_chat(l: &[Value], chat: &str) -> Option<String> { l.iter().find(|r| s(r, "managerChatId") == chat).map(|r| s(r, "id")) }
fn could_not(why: &str, cx: &mut App) { util::toast(cx, &format!("Could not open the run{}{why}", if why.is_empty() { "" } else { ": " }), w::Toast::Error); }

/// Its project, then its screen: once the factory that is being edited is
/// saved or let go.
fn go(id: &str, project: &str, cx: &mut App) {
    let (id, project) = (id.to_string(), project.to_string());
    editor::leave(cx, move |cx| {
        if let Some(st) = crundi_shell::try_stores(cx) { st.projects.update(cx, |p, cx| {
            // (A project that is not in the list any more: the run alone.)
            if let Some(alias) = p.list.iter().find(|x| x.alias.eq_ignore_ascii_case(&project)).map(|x| x.alias.clone()) { p.pick(&alias, cx); }
        }); }
        list::open_run_at(&id, None, cx);
    });
}

#[cfg(test)]
#[path = "open_tests.rs"]
mod tests;
