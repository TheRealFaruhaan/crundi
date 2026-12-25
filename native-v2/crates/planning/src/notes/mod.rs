//! Notes: the tab and the Notes panes (app/vendor/crundi-notes.js:
//! mountManager, mountPicker, mountEditor; their host in src/webapp-html.js:
//! loadNotesTab, mountNotesCell, notesBusyIds, the text size, the SSE `notes`
//! event), ported from native-gpui's planning/notes.rs with its rules as they
//! were. doc.rs is the page model and the pure rules (with their unit tests);
//! save.rs decides how a page is saved (one line of saves for each page, which
//! outlives its editor) and lines.rs carries it out; store.rs holds the state,
//! list.rs the lists, page.rs the page being written, blocks.rs, keys.rs,
//! select.rs and menus.rs what is done to it, driver.rs is for the tests.
//! Drawn by: frame.rs (the tab, the page's bar), list_view.rs (the lists),
//! place_view.rs (a page, a pane's chooser), block_view.rs, float_view.rs and
//! rich.rs (a block, what floats over it, its words); sizes.rs has what no
//! token says.
//!
//! One place shows a page: the tab (key "") or a workbench pane (its key,
//! panel:notes:<n>). A page is open in one place at a time ("one page, one
//! pane"). Each place has its own state here, keyed by its key.
//!
//! On v2's rules (ARCHITECTURE.md): the state lives in one entity (`S`, the
//! store; a Global holds only its handle, read in handlers). A change
//! notifies only the view of the place it touched (`render(key)`); the views
//! read the store through the handle they hold. The tab's view is a layout
//! (its bar, the page list and the page are cached leaves side by side); a
//! pane's body places its page's view cached. A page's blocks, the page list
//! and a pane's picker are virtualised lists (only what is on screen is
//! drawn), spliced for the blocks an edit touched.

mod block_view;
mod blocks;
#[allow(dead_code)]
pub mod doc;
mod driver;
mod float_view;
mod frame;
mod keys;
mod lines;
mod list;
mod list_view;
mod menus;
mod page;
mod place_view;
mod rich;
pub mod save;
mod select;
mod sizes;
mod store;
#[cfg(test)]
mod tests;

pub use driver::{state, test_ui};
use {blocks::*, keys::*, lines::*, list::*, menus::*, page::*, select::*, store::*};

use crate::util;
use crundi_core::{api::{Api, ApiError}, live::Event};
use crundi_shell::Stores;
use crundi_theme::{Ico, IconName};
use crundi_widgets as w;
use doc::{Block, Mark, Run};
use gpui::*;
use serde_json::{json, Value};
use util::prefs;
use std::{collections::{HashMap, HashSet}, rc::Rc, time::{Duration, Instant}};

// ─── The registry's functions ───

/// At start: the store, the workbench pane kind (panel:notes:<n>), the keys.
pub fn init(cx: &mut App) {
    let font = prefs::get("crundi_notes_font").parse::<i32>().ok().filter(|f| (FONT_LO..=FONT_HI).contains(f)).unwrap_or(FONT_BASE);
    let st = cx.new(|_| {
        let mut s = S { client_id: doc::gen_id(), font, ready: true, ..Default::default() };
        s.places.push(place_new("", ""));
        s
    });
    cx.set_global(Handle(st));
    crundi_workbench::register_kind(cx, crundi_workbench::PaneKind {
        prefix: "panel:notes",
        chat: false,
        make: Rc::new(|pid, _, window, cx| { let key = pid.key.as_str();
            watch_workbench(cx);
            let v = place_view::place_view(key, &pid.project, window, cx);
            let (v2, v3) = (v.clone(), v.clone());
            let k = key.to_string();
            let st = store(cx);
            crundi_workbench::PaneParts {
                body: Rc::new(move |_| div().size_full().child(v2.clone().cached(StyleRefinement::default().size_full())).into_any_element()),
                info: Rc::new(move |cx| crundi_workbench::HeadInfo { title: pane_title_in(st.read(cx), &k), long: String::new(), state: "idle".into() }),
                // The head's title follows its page's (its view is notified when the place changes).
                watch: Box::new(move |cx| vec![cx.observe(&v3, |h, _, cx| h.refresh(cx))]),
            }
        }),
        close: None,
        zoom: Some(Rc::new(|_, d, cx| set_font(d, cx))),
    });
    // A pane's head (the web's headHtmlNotes): the way back to its pages while one is open, then the text size,
    // all notes', as three buttons: smaller, back to the usual, larger.
    crundi_workbench::register_head(cx, "panel:notes", crundi_workbench::KindHead::new().icon(IconName::FileText)
        .extra(|key, cx| {
            use crundi_workbench::HeadButton as B;
            let open = rd(cx, |s| idx(s, key).is_some_and(|i| s.places[i].page.is_some()));
            let mut buttons = if open { vec![B::icon("notes-pages", IconName::Files, "Pages: open another page here")] } else { vec![] };
            buttons.extend([B::ico("notes-font-less", Ico::ZoomOut, "Smaller text (all notes)"), B::icon("notes-font-reset", IconName::RotateCcw, "Reset text size"), B::ico("notes-font-more", Ico::ZoomIn, "Larger text (all notes)")]);
            crundi_workbench::HeadExtra { buttons, ..Default::default() }
        })
        .on_action(|pid, what, _, cx| match what {
            "notes-pages" => switch_to_picker(&pid.key, cx),
            "notes-font-less" => set_font(-1, cx),
            "notes-font-reset" => set_font(0, cx),
            "notes-font-more" => set_font(1, cx),
            _ => {}
        }));
    // The editor's keys come before the text box's own.
    cx.intercept_keystrokes(|e, window, cx| {
        let name = place_view::key_name(&e.keystroke);
        if name.is_empty() { return; }
        if place_view::key(&name, window, cx) { cx.stop_propagation(); }
    }).detach();
    // Leaving (a quit, his own sign-out) waits for the server and asks
    // first (B12: the shell's one gate).
    crundi_shell::session::add_keeper(cx, keeper());
    // Whatever else ends the client: what is not saved is sent, for 2 s at
    // most, unless he chose to quit without it.
    cx.on_app_quit(|cx| { quit_send(cx); async {} }).detach();
}

/// Panes closed in the workbench: their page is saved and let go (on the
/// workbench's change, no timer).
fn watch_workbench(cx: &mut App) {
    if rd(cx, |s| s.wb_watch.is_some()) { return; }
    let Some(wb) = crundi_workbench::workbench(cx) else { return };
    let sub = cx.observe(&wb, |_, cx| cx.defer(prune));
    with(cx, |s| s.wb_watch = Some(sub));
}

/// The Notes tab's view (a layout: the bar, the list and the page, cached).
pub fn tab(_: &Stores, window: &mut Window, cx: &mut App) -> AnyView {
    frame::tab_view(window, cx).into()
}

/// A Notes pane for the workbench ("+" and an empty pane's chip): a new
/// key each time (panel:notes:<n>, one more than the highest).
pub fn add_pane(cx: &mut App) {
    if let Some(key) = next_pane(cx) { crate::place(cx, &key); }
}

fn next_pane(cx: &mut App) -> Option<String> {
    let keys = crundi_workbench::workbench(cx)?.update(cx, |w, _| w.keys());
    let n = keys.iter().filter_map(|k| k.strip_prefix("panel:notes:").and_then(|n| n.parse::<u32>().ok())).max().unwrap_or(0) + 1;
    Some(format!("panel:notes:{n}"))
}

pub fn on_batch(_: &Stores, batch: &[Event], cx: &mut App) {
    for e in batch {
        match e {
            Event::Server(n, v) if n == "notes" => on_notes(v, cx),
            Event::Connected(true) => {
                let keys: Vec<String> = rd(cx, |s| s.places.iter().filter(|p| !p.key.is_empty() && p.ed.is_none()).map(|p| p.key.clone()).collect());
                for k in keys { reload_picker(&k, cx); }
                if rd(cx, |s| s.tab.open) { tab_reload(cx); }
                // What found no server is tried now, and a page that could not be read.
                retry_offline(cx);
                let keys: Vec<String> = rd(cx, |s| s.places.iter().filter(|p| p.mode == "msg" && p.ed.as_ref().is_some_and(|e| e.save_text == NOT_LOADED)).map(|p| p.key.clone()).collect());
                for k in keys { load_page(&k, cx); }
            }
            _ => {}
        }
    }
}

fn on_notes(v: &Value, cx: &mut App) {
    // Each pane hears its own project's notes; the tab, the open project's.
    let ev = jstr(v, "project").to_lowercase();
    if ev.is_empty() { return; }
    let keys: Vec<(String, bool)> = rd(cx, |s| s.places.iter().filter(|x| x.project.to_lowercase() == ev).map(|x| (x.key.clone(), x.ed.is_some())).collect());
    for (k, has_ed) in keys {
        if k.is_empty() { continue; }
        if has_ed { remote_change(&k, v, cx); } else { reload_picker(&k, cx); }
    }
    if project(cx).to_lowercase() == ev && rd(cx, |s| s.tab.open) {
        if jstr(v, "action") == "create" && !jstr(v, "id").is_empty() {
            let id = jstr(v, "id");
            with(cx, |s| if s.tab.current.is_none() && s.tab.arrived.is_none() { s.tab.arrived = Some(id); });
        }
        remote_change("", v, cx);
        // Our own typing saves often: refresh the list once it settles.
        let mine = jstr(v, "by") == rd(cx, |s| s.client_id.clone()) && jstr(v, "action") == "save";
        if mine {
            let g = with(cx, |s| { s.tab.list_gen += 1; s.tab.list_gen });
            after(cx, 1500, move |cx| { if rd(cx, |s| s.tab.list_gen == g) { tab_reload(cx); } });
        } else { tab_reload(cx); }
    }
}

pub fn on_project(_: &Stores, alias: &str, cx: &mut App) {
    let old = rd(cx, |s| s.project.clone());
    if old == alias { return; }
    with(cx, |s| s.project = alias.to_string());
    // Save what waits (for the project it was typed in), then every place
    // of the project left starts again for the new project; a pane of
    // another project (in a window of its own) stays as it is.
    let keys: Vec<String> = rd(cx, |s| s.places.iter().filter(|p| p.key.is_empty() || p.project.is_empty() || p.project == old).map(|p| p.key.clone()).collect());
    for k in &keys { flush(k, cx); }
    close_float(cx);
    close_tab(cx);
    for k in &keys { drop_ed(k, cx); }
    with(cx, |s| for p in s.places.iter_mut().filter(|p| keys.contains(&p.key)) { let key = p.key.clone(); *p = place_new(&key, alias); });
    for k in keys.iter().filter(|k| !k.is_empty()) {
        if let Some((id, title)) = saved_pane(k, cx) {
            with(cx, |s| if let Some(i) = idx(s, k) { s.places[i].page = Some(id.clone()); s.places[i].title = title; });
            open_editor(k, &id, false, cx);
        } else {
            reload_picker(k, cx);
        }
    }
    if util::current_tab(cx) == "notes" { load_tab(cx); }
    with(cx, |s| s.tab_project = !alias.is_empty());
    frame_changed(cx);
    render_all(cx);
}

pub fn on_signed_in(stores: &Stores, cx: &mut App) {
    // Whose lines: the server and who really signed in (A1: not the form's
    // mode, not the last saved name).
    let me = crundi_shell::api(cx).map(|api| (stores.session.read(cx).person(), api)).filter(|(who, _)| !who.is_empty());
    with(cx, |s| s.me = me);
    // What this person typed before a sign-out that could not be saved then.
    retry_offline(cx);
    let p = project(cx);
    on_project(stores, &p, cx);
}

pub fn on_signed_out(_: &Stores, cx: &mut App) {
    close_float(cx);
    // Sent with the sign-in that just ended: the server may have closed it
    // already (the shell tells it before it tells the areas). Then the words
    // stay here, and go when the same person signs in again.
    let keys: Vec<String> = rd(cx, |s| s.places.iter().map(|p| p.key.clone()).collect());
    for k in &keys { flush(k, cx); }
    for k in &keys { drop_ed(k, cx); }
    with(cx, |s| {
        s.me = None;
        for p in s.places.iter_mut() { let k = p.key.clone(); *p = place_new(&k, ""); }
        let (wide, small) = (s.tab.wide, s.tab.small);
        s.tab = Tab { wide, small, ..Default::default() };
        s.project.clear();
        s.drag = None;
    });
    render_all(cx);
}

/// The project tab on show changed (lib.rs's tab watch).
pub fn on_tab(tab: &str, cx: &mut App) {
    let was = with(cx, |s| std::mem::replace(&mut s.last_tab, tab.to_string()));
    if tab == "notes" { load_tab(cx); }
    else if was == "notes" { close_tab(cx); }
    if tab == "workbench" { prune(cx); }
    // A page back on screen that waits for the server does not wait on.
    if tab == "workbench" || tab == "notes" { retry_offline(cx); }
}
