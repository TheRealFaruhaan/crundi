//! Going to the card or the idea a thing is on (the web's `mediaJump`): its
//! project, its tab, and there the card is flashed, or the idea opened.

use super::*;
use std::time::Duration;

/// How long the board or the map may take to load before it is let be.
const TRIES: usize = 40;
const EVERY: Duration = Duration::from_millis(100);

pub fn go(it: &Value, cx: &mut App) {
    let Some(l) = link_of(it) else { return };
    if l.gone { return toast(cx, "The original was deleted".into(), w::Toast::Error); }
    let p = s(it, "project");
    let stores = crundi_shell::stores(cx);
    if !p.is_empty() && p != crundi_shell::project(cx) {
        if !stores.projects.read(cx).paths().iter().any(|(a, _)| *a == p) { return toast(cx, "Source project not available".into(), w::Toast::Error); }
        stores.projects.update(cx, |x, cx| x.pick(&p, cx));
    }
    stores.nav.update(cx, |n, cx| n.show_tab(if l.idea() { "mindmap" } else { "kanban" }, cx));
    let id = s(&it["link"], if l.idea() { "nodeId" } else { "taskId" });
    let idea = l.idea();
    let project = crundi_shell::project(cx);
    cx.spawn(async move |cx: &mut AsyncApp| {
        for _ in 0..TRIES {
            cx.background_executor().timer(EVERY).await;
            let done = cx.update(|cx| {
                // Another project or tab was opened meanwhile: nothing more is done there.
                if crundi_shell::project(cx) != project || crundi_shell::stores(cx).nav.read(cx).tab != if idea { "mindmap" } else { "kanban" } { return true; }
                show(&id, idea, cx)
            });
            if done { return; }
        }
    }).detach();
}

/// Ask Planning to show it (its own words for Cru and the driver: this crate is
/// under it and cannot call it). False: not loaded yet.
fn show(id: &str, idea: bool, cx: &mut App) -> bool {
    let Some(area) = crundi_shell::registry::list(cx).into_iter().find(|a| a.name == "planning") else { return true };
    let Some(win) = cx.active_window().or_else(|| cx.windows().first().copied()) else { return true };
    let id = id.to_string();
    win.update(cx, |_, window, cx| {
        let st = crundi_shell::stores(cx);
        let ask = |name: &str, a: &[String], window: &mut Window, cx: &mut App| area.test_ui.as_ref().and_then(|f| f(&st, name, a, window, cx)).unwrap_or(Value::Null);
        if !idea { return !ask("kanban-show", std::slice::from_ref(&id), window, cx)["ok"].is_null(); }
        let there = area.state.as_ref().map(|f| f(&st, window, cx)).is_some_and(|v| v["planningArea"]["mindmap"]["nodes"].as_array().is_some_and(|n| n.iter().any(|n| s(n, "id") == id)));
        if there { ask("mindmap-flash", &[id.clone(), "true".into()], window, cx); }
        there
    }).unwrap_or(true)
}
