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

/// Ask Planning to show it, through its area's own words (planning/src/media.rs,
/// "media-show": this crate is under it and cannot call it). False: not loaded yet.
fn show(id: &str, idea: bool, cx: &mut App) -> bool {
    let Some(ask) = crundi_shell::registry::list(cx).into_iter().find(|a| a.name == "planning").and_then(|a| a.test_ui.clone()) else { return true };
    let Some(win) = cx.active_window().or_else(|| cx.windows().first().copied()) else { return true };
    let args = [if idea { "idea" } else { "card" }.to_string(), id.to_string()];
    win.update(cx, |_, window, cx| {
        let st = crundi_shell::stores(cx);
        !ask(&st, "media-show", &args, window, cx).unwrap_or_default()["ok"].is_null()
    }).unwrap_or(true)
}
