//! Workers (the Workers tab): the owner's PCs that do heavy work for this
//! server (docs/build/redesign-8-4b.md 13; the web's
//! app/vendor/crundi-workers.js). Its place in the area, until its job lands:
//! the empty state of a server without the capability `workers`, and with it
//! that the screen is still to come. Nothing is asked of the server here.

use crate::compat::AreaEvent;
use crundi_shell::caps;
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

/// The capability the tab stands on.
const CAP: &str = "workers";

/// The tab's page: drawn again when what the server can do changed.
pub struct Page { _caps: Subscription }

impl Page {
    fn new(cx: &mut Context<Self>) -> Self {
        let caps = caps::entity(cx);
        Page { _caps: cx.observe(&caps, |_, _, cx| cx.notify()) }
    }
}

impl Render for Page {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("workers");
        let page = div().size_full().flex().flex_col().min_h_0().bg(T::bg0());
        match caps::has(cx, CAP) {
            Some(false) => page.child(w::not_loaded("workers-none", "the workers", &w::LoadError::Missing, None).name("workers").icon(Ico::Workers)),
            Some(true) => page.child(w::empty_state("Workers come to this client in a later version").icon(Ico::Workers)),
            // (Not known yet is not "no".)
            None => page,
        }
    }
}

/// This screen's tab.
pub fn view(tab: &str, _window: &mut Window, cx: &mut App) -> Option<AnyView> {
    (tab == "workers").then(|| cx.new(Page::new).into())
}

pub fn on_event(_e: &AreaEvent, _cx: &mut App) {}
pub fn on_project(_alias: &str, _cx: &mut App) {}
pub fn on_signed_in(_cx: &mut App) {}
pub fn on_signed_out(_cx: &mut App) {}
pub fn on_tab(_tab: &str, _cx: &mut App) {}

/// The driver's "ops:workers-*" actions: none yet.
pub fn test_ui(_name: &str, _args: &[String], _window: &mut Window, _cx: &mut App) -> Option<Value> { None }

/// This screen's part of the area's state (`areas.ops.workers`).
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    json!({ "state": match caps::has(cx, CAP) { Some(true) => "later", Some(false) => "unsupported", None => "unknown" } })
}
