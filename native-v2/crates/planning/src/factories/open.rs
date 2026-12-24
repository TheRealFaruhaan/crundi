//! A run opened from outside its tab, as on the web: a notification, a link
//! (`#factory-run=<id>`), the Inbox, a Kanban card. Its project is opened
//! first when it is another one's, and a run that is gone says so where the
//! person is. Every way in ends at `open_run`. The owner's only.

use super::{answers::s, cards::Card, editor, list, run, store};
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
/// asked for first; one that is gone, or not this person's to see, says so in
/// the server's words, as on the web.
pub fn open_run(id: &str, cx: &mut App) { find(id, None, None, cx); }

/// The same with its Director's chat at a card of the band: what a chat's
/// wait line on a factory opens (the web's chatWaitOpen, kind "factory").
pub(crate) fn open_run_at_card(id: &str, card: Option<Card>, cx: &mut App) { find(id, None, card, cx); }

/// `else_web`: the address it came with, another server's by its name; it is
/// the browser's when this server has no such run.
fn find(id: &str, else_web: Option<String>, card: Option<Card>, cx: &mut App) {
    if crundi_shell::api(cx).is_none() || !crundi_core::jump::run_id(id) { return; }
    let turn = turn(cx);
    let theirs = !crundi_shell::collaborator(cx);
    let project = if theirs { run::project_of(id, cx) } else { String::new() };
    if !project.is_empty() { return go(id, &project, card, cx); }
    let (path, id) = (format!("/api/factory-runs/get?id={id}"), id.to_string());
    // (Its own words for a 404 too, which `call` would lose.)
    crundi_shell::call(cx, move |api| match api.get(&path) {
        Err(ApiError::Status(_, why)) => Ok(json!({ "ok": false, "error": why })),
        r => r,
    }, move |r, cx| {
        if cx.default_global::<Asked>().0 != turn { return; }
        let why = match r {
            Ok(v) if v["run"].is_object() => if theirs { return go(&id, &s(&v["run"], "project"), card, cx) } else { NOT_THEIRS.into() },
            Ok(v) => s(&v, "error"),
            Err(e) => e,
        };
        if let Some(link) = else_web { if let Err(e) = crundi_shell::session::open_url(&link) { log::warn!("open {link}: {e}"); } return; }
        util::toast(cx, if why.is_empty() || why == "Not found" { "The run could not be read" } else { &why }, w::Toast::Error);
    });
}
/// What the server says to a collaborator (src/webapp.js, `mayAccess`).
const NOT_THEIRS: &str = "Not available to collaborator access.";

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
        match run { Some((id, project)) if crundi_core::jump::run_id(&id) => go(&id, &project, None, cx), _ => other(cx) }
    });
}

/// A run's link was followed (`crundi_shell::jump::open_link`). `elsewhere`:
/// the whole link, when it names another server, which can be this one by its
/// other name: opened here when the run is this one's.
pub(super) fn linked(id: &str, elsewhere: Option<&str>, cx: &mut App) -> bool {
    if crundi_shell::api(cx).is_none() || (elsewhere.is_some() && crundi_shell::collaborator(cx)) { return false; }
    let (id, link) = (id.to_string(), elsewhere.map(str::to_string));
    cx.defer(move |cx| find(&id, link, None, cx));
    true
}

fn allowed(cx: &App) -> bool { crundi_shell::api(cx).is_some() && !crundi_shell::collaborator(cx) }
fn of_chat(l: &[Value], chat: &str) -> Option<String> { l.iter().find(|r| s(r, "managerChatId") == chat).map(|r| s(r, "id")) }

/// Its project, then its screen: once the factory that is being edited is
/// saved or let go.
fn go(id: &str, project: &str, card: Option<Card>, cx: &mut App) {
    let (id, project) = (id.to_string(), project.to_string());
    editor::leave(cx, move |cx| {
        if let Some(st) = crundi_shell::try_stores(cx) { st.projects.update(cx, |p, cx| {
            // (A project that is not in the list any more: the run alone.)
            if let Some(alias) = p.list.iter().find(|x| x.alias.eq_ignore_ascii_case(&project)).map(|x| x.alias.clone()) { p.pick(&alias, cx); }
        }); }
        list::open_run_at(&id, card, cx);
    });
}

#[cfg(test)]
#[path = "open_tests.rs"]
mod tests;
