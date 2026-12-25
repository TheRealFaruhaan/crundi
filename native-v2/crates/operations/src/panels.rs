//! Panels (widgets: the tab, the widget pane, the inline card, the dock,
//! chips; Slint: src/ops/panels.rs, ui/ops/panels*.slint, specs/ops/panels.md).
//!
//! A panel ("widget") is HTML Claude wrote. The web puts it in a sandboxed
//! iframe and talks to it with postMessage (app/vendor/crundi-widgets.js);
//! here every copy on screen is an off-screen CEF page (crundi-webview's
//! engine panels, drawn by its `PageView`), by frame key
//! "wg|<frame>|<project>|<id>" (frame: tab, cell, inline:<chat>, dock:<chat>,
//! chip, pop). A copy is made when it is first drawn; its document
//! (/api/widgets/doc) and data (/api/widgets/data) are fetched and handed to
//! the page as a data: URL; a copy not drawn for a few seconds gives its
//! browser back, and loads again when it is drawn again.
//!
//! The bridge, as the Slint client's: in, the page is built with its first
//! message (`init`: data, store, context) inside it, answered when the
//! runtime says `ready`; a later change (new data, a store saved elsewhere,
//! a new version) loads the page again with the new values. Out, a small
//! script ahead of the runtime writes the runtime's messages (ready, height,
//! fault, call) into the page's title, read here every tick.
//!
//! Lifetimes (93a92872): a global widget's copies are keyed by "_global",
//! not the open project, so a switch of project keeps the same page. A copy
//! not drawn is hidden after 2 s and its page freed after its grace: the
//! Widgets tab and a pane of its own keep it for the settings' minutes (10),
//! every other place 30 s (CRUNDI_BROWSER_UNLOAD_SECS); at most the
//! settings' pages (5) are live, the one seen longest ago freed first and
//! never one on screen (`plan`, prefs.rs).
//!
//! Everything else is the web's: the list, placement, the tab's bar and
//! panes, grants, the chooser, docks, chips and their popover, events.
//!
//! The parts: this file (the list, placement, the state, events, the
//! driver), `view` (the copies of a page and their bridge), `frame` (one
//! frame, the pane, the inline card, the docks), `chip` (the top bar's
//! chips and their popover), `tab` (the Widgets tab and the chooser),
//! `prefs` (the pages' lifetimes in Settings).

mod chip;
mod frame;
pub mod host;
pub mod prefs;
mod tab;
mod view;
#[cfg(test)]
mod words;
use chip::*;
use frame::*;
use tab::*;
use view::*;
pub use chip::chips;
pub use frame::{dock, dock_beside, dock_side_width, inline_card};
pub use tab::{view, Screen};

use crundi_core::api::ApiError;
use crate::compat::AreaEvent;
use crate::web::PageView;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::{collections::HashMap, rc::Rc, sync::Arc, time::{Duration, Instant}};

// ─── Small readers (the Slint kit's) ───

pub(crate) fn s(v: &Value, k: &str) -> String {
    match v.get(k) { None | Some(Value::Null) => String::new(), Some(Value::String(x)) => x.clone(), Some(o) => o.to_string() }
}
pub(crate) fn n(v: &Value, k: &str) -> f64 {
    match v.get(k) { Some(Value::Number(x)) => x.as_f64().unwrap_or(0.0), Some(Value::String(x)) => x.parse().unwrap_or(0.0), _ => 0.0 }
}
pub(crate) fn truthy(v: &Value) -> bool {
    match v { Value::Null => false, Value::Bool(b) => *b, Value::Number(x) => x.as_f64().unwrap_or(0.0) != 0.0, Value::String(x) => !x.is_empty(), _ => true }
}
fn flag(v: &Value, k: &str) -> bool { v.get(k).is_some_and(truthy) }
/// A query value, percent-encoded.
pub(crate) fn enc(t: &str) -> String {
    t.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// A toast, after the current update (the window is free then).
pub(crate) fn toast(cx: &mut App, text: impl Into<String>, kind: w::Toast) {
    let t: String = text.into();
    with_window(cx, move |window, cx| w::toast(window, cx, t, kind));
}
pub(crate) fn toast_error(cx: &mut App, text: impl Into<String>) { toast(cx, text, w::Toast::Error) }

/// Run `f` with the window, after the current update.
pub(crate) fn with_window(cx: &mut App, f: impl FnOnce(&mut Window, &mut App) + 'static) {
    cx.defer(move |cx| {
        let Some(h) = crundi_widgets::win::here(cx) else { return };
        let _ = h.update(cx, move |_, window, cx| f(window, cx));
    });
}

// ─── Pure rules (unit-tested) ───

/// The web's SLOT_LABEL.
pub const SLOT_LABEL: [(&str, &str); 5] = [("dock", "Docked to chat"), ("cell", "Workbench pane"), ("tab", "Widgets tab only"), ("inline", "Inline in chat"), ("chip", "Top bar chip")];
/// Where a person may move a panel to.
pub const MOVABLE: [&str; 4] = ["dock", "cell", "tab", "chip"];

pub fn slot_label(slot: &str) -> &'static str {
    SLOT_LABEL.iter().find(|(k, _)| *k == slot).map(|(_, l)| *l).unwrap_or("Elsewhere")
}

/// The server's key for a project (widget events carry it): lower case,
/// anything but [a-z0-9._-] as "_", "_global" for none.
pub fn pkey(alias: &str) -> String {
    let k: String = alias.to_lowercase().chars().map(|c| if c.is_ascii_lowercase() || c.is_ascii_digit() || "._-".contains(c) { c } else { '_' }).collect();
    if k.is_empty() { "_global".into() } else { k }
}

/// Where a panel shows right now, given the chats on screen: "dock",
/// "cell", "chip" or "none" (the web's placeOf).
pub fn place_of(w: &Value, live_chats: &[String]) -> &'static str {
    if s(w, "state") != "open" { return "none"; }
    let chat = s(w, "chat");
    match s(w, "slot").as_str() {
        "dock" if chat.is_empty() => "cell",
        "dock" => if live_chats.contains(&chat) { "dock" } else { "none" },
        "cell" => "cell",
        "chip" => "chip",
        _ => "none",
    }
}

/// The slot <select>: labels, values and the current one. Dock only for a
/// panel with a chat; a slot that is not movable (inline) is listed first.
pub fn slot_options(w: &Value) -> (Vec<&'static str>, Vec<String>, usize) {
    let slot = s(w, "slot");
    let chat = s(w, "chat");
    let mut values: Vec<String> = MOVABLE.iter().filter(|x| !(**x == "dock" && chat.is_empty())).map(|x| x.to_string()).collect();
    if !MOVABLE.contains(&slot.as_str()) { values.insert(0, slot.clone()); }
    let labels = values.iter().map(|v| slot_label(v)).collect();
    let i = values.iter().position(|v| *v == slot).unwrap_or(usize::MAX);
    (labels, values, i)
}



/// A frame key's parts: (frame, project, id).
pub fn parse_key(key: &str) -> Option<(String, String, String)> {
    let mut it = key.splitn(4, '|');
    if it.next()? != "wg" { return None; }
    let (f, p, i) = (it.next()?, it.next()?, it.next()?);
    if f.is_empty() || i.is_empty() { return None; }
    Some((f.to_string(), p.to_string(), i.to_string()))
}

pub fn frame_key(frame: &str, project: &str, id: &str) -> String { format!("wg|{frame}|{project}|{id}") }

/// The scope of global widgets (the server's GLOBAL).
pub const GLOBAL: &str = "_global";

/// A copy's key in its place: a global widget's is the same in every
/// project ("_global"), a project's own has its project.
pub fn place_key(frame: &str, project: &str, id: &str, global: bool) -> String {
    frame_key(frame, if global { GLOBAL } else { project }, id)
}

/// The project a widget of the list belongs to: "_global" for a global one
/// (the native host's and the mute's key).
pub(crate) fn alias_of(project: &str, id: &str, cx: &App) -> String {
    if rd(cx, |st| by_id(st, id).is_some_and(|w| flag(&w, "global"))) { GLOBAL.to_string() } else { project.to_string() }
}

/// `place_key` for a widget of the list (global as the list says).
pub(crate) fn key_of(frame: &str, project: &str, id: &str, cx: &App) -> String {
    let global = rd(cx, |st| by_id(st, id).is_some_and(|w| flag(&w, "global")));
    place_key(frame, project, id, global)
}



/// Does a tool call show an inline card under it (widget_open, slot inline)?
pub fn is_inline_card(tool: &str, input: &Value) -> bool { tool.ends_with("widget_open") && s(input, "slot") == "inline" && !s(input, "id").is_empty() }

// ─── State ───


#[derive(Default)]
pub(crate) struct St {
    project: String,
    widgets: Vec<Value>,
    loaded: bool,
    error: String,
    seq: u64,
    selected: String,
    pane: String,
    versions: Vec<Value>,
    versions_state: String,
    shots: Vec<(String, Option<(Arc<Image>, f32, f32)>)>,
    /// Each picture's address (the media viewer reads it large).
    shot_paths: Vec<String>,
    /// What scrolls each native widget's copy where its frame draws it (told to the host once).
    native_scrolls: HashMap<String, gpui::ScrollHandle>,
    /// A native widget's data, by id, for the meta beside its title (its page is the host's, which keeps its own).
    native_data: HashMap<String, Value>,
    checks_state: String,
    checks_seq: u64,
    /// A chooser pane's panel: its key -> (the panel, when picked).
    picked: HashMap<String, (String, Instant)>,
    /// The chip whose widget the popover shows ("" none).
    pop: String,
    /// The popover shows the list of the top bar's widgets.
    pop_list: bool,
    views: HashMap<String, PageCopy>,
    cells_sig: String,
    opened: String,
    last_call: Value,
    ticks: u64,
    /// The driver's look at an inline card: (project, id, chat).
    preview: (String, String, String),
    /// The 250 ms tick runs (while copies exist).
    ticking: bool,
    /// The open project's chats (sync_live).
    live: Vec<String>,
}

// The screen's state is the area's own entity (rule 1), made in init and
// changed only here; the views that show it hold its handle and observe it,
// notified once per change (`bump`), so a change redraws the views that show
// panels and nothing else. A Global holds only the handle, for handlers.
struct StH(Entity<St>);
impl Global for StH {}

/// The state's entity (made in init).
pub(crate) fn state(cx: &App) -> Entity<St> { cx.global::<StH>().0.clone() }

/// A widget's meta read anew while only panes' heads show it: told to those
/// heads alone (`CellTitle`), by the widget's id, so the other panes, their
/// bodies and the frames round them are not drawn again.
pub(crate) struct Metas;
pub(crate) struct MetaMoved(pub String);
impl EventEmitter<MetaMoved> for Metas {}
struct MetasH(Entity<Metas>);
impl Global for MetasH {}
pub(crate) fn metas(cx: &App) -> Entity<Metas> { cx.global::<MetasH>().0.clone() }

/// Change the state (bookkeeping: no redraw; `bump` redraws).
fn with<R>(cx: &mut App, f: impl FnOnce(&mut St) -> R) -> R { state(cx).update(cx, |st, _| f(st)) }

/// Read the state.
fn rd<R>(cx: &App, f: impl FnOnce(&St) -> R) -> R { f(cx.global::<StH>().0.read(cx)) }

fn bump(cx: &mut App) { state(cx).update(cx, |_, cx| cx.notify()); chip::sync_sig(cx); }

fn by_id(st: &St, id: &str) -> Option<Value> { st.widgets.iter().find(|w| s(w, "id") == id).cloned() }

/// The chats of the project on screen (a docked panel needs its chat):
/// kept in the state (`sync_live`, on the server's state and a project
/// change), so drawing never reads the shell's stores (rule 1).
fn live_chats(_project: &str, cx: &App) -> Vec<String> { rd(cx, |st| st.live.clone()) }

/// The project's chats from the session; a change places the panels again.
fn sync_live(cx: &mut App) {
    let p = with(cx, |st| st.project.clone());
    let live: Vec<String> = crate::compat::session::get(cx).terminals.iter()
        .filter(|t| s(t, "kind") == "ui" && s(t, "project").eq_ignore_ascii_case(&p))
        .map(|t| s(t, "id")).collect();
    if with(cx, |st| st.live == live) { return; }
    with(cx, |st| st.live = live);
    sync_cells(cx);
    bump(cx);
}

fn ok_of(v: &Value) -> bool { flag(v, "ok") }
fn err_or(v: &Value, d: &str) -> String { Some(s(v, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| d.to_string()) }

/// The prefix of a workbench pane showing a panel placed in the workbench
/// ("panel:widget:@<id>"); "panel:widget:<n>" is a chooser (the "+" menu's Panel).
const AUTO: &str = "panel:widget:@";

// ─── Public: for the chat side, the workbench, the top bar ───

/// The ids of the panels that are workbench panes now.
pub fn cell_ids(cx: &App) -> Vec<String> {
    let (list, p) = rd(cx, |st| (st.widgets.clone(), st.project.clone()));
    if p.is_empty() { return vec![]; }
    let live = live_chats(&p, cx);
    list.iter().filter(|w| place_of(w, &live) == "cell").map(|w| s(w, "id")).collect()
}

/// A panel's title (a pane's header).
pub fn title_of(id: &str, cx: &App) -> String { rd(cx, |st| by_id(st, id).map(|w| s(&w, "title")).unwrap_or_default()) }

/// Is a panel waiting for the owner's approval (a pane header's "approve")?
pub fn needs_grant(id: &str, cx: &App) -> bool { rd(cx, |st| by_id(st, id).is_some_and(|w| flag(&w, "needsGrant"))) }

/// A pane header's Reload and × (the web's widget-reload, widget-close).
pub fn reload(id: &str, cx: &mut App) { reload_id(id, cx); }
pub fn close(id: &str, cx: &mut App) { user_patch(id, json!({ "closed": true }), cx, |_, _| {}); }

/// A pane header's slot control: the slots as a menu at a window point.
pub fn slot_menu(id: &str, at: Point<Pixels>, cx: &mut App) {
    let Some(wv) = with(cx, |st| by_id(st, id)) else { return };
    let (labels, values, cur) = slot_options(&wv);
    let items = labels.iter().zip(values.iter()).enumerate()
        .map(|(i, (l, v))| { let e = w::MenuEntry::new(v, *l); if i == cur { e.icon(w::IconName::Check) } else { e } }).collect();
    let id = id.to_string();
    w::menu_at(cx, at, items, move |v, _, cx| { user_patch(&id, json!({ "slot": v }), cx, |_, _| {}); });
}

// ─── The list ───

fn refresh(cx: &mut App) {
    let (p, seq) = with(cx, |st| { st.seq += 1; (st.project.clone(), st.seq) });
    if crundi_shell::api(cx).is_none() { return; }
    crundi_shell::call(cx, move |api| api.get(&format!("/api/widgets?project={}", enc(&p))), move |r, cx| {
        if with(cx, |st| st.seq != seq) { return; }
        let moved = with(cx, |st| {
            let was = (st.widgets.clone(), st.loaded, st.error.clone());
            match r {
                Ok(v) => {
                    st.widgets = if ok_of(&v) { v.get("widgets").and_then(|x| x.as_array()).cloned().unwrap_or_default() } else { vec![] };
                    st.loaded = true;
                    st.error.clear();
                }
                // Shown (with Retry) unless panels are on screen already.
                Err(e) => st.error = e,
            }
            was != (st.widgets.clone(), st.loaded, st.error.clone())
        });
        after_list(moved, cx);
    });
}

/// A native widget whose meta reads its data (`{{day.total}} today`).
fn has_meta_template(w: &Value) -> bool { is_native(w) && w.get("meta").and_then(|m| m.as_str()).is_some_and(|m| m.contains("{{")) }

/// Read a native widget's data for its meta (its light copies' too, which
/// the heads read first); drawn again only when the meta's words changed
/// and a head may show them (`meta_shown`; a pane's head alone when only
/// panes show it): new values every 2 s for a meta nobody shows, or one
/// that reads the same, draw nothing.
fn load_native_meta(wv: &Value, cx: &mut App) {
    let id = s(wv, "id");
    let alias = if flag(wv, "global") { GLOBAL.to_string() } else { with(cx, |st| st.project.clone()) };
    if alias.is_empty() { return; }
    let q = format!("/api/widgets/data?project={}&id={}", enc(&alias), enc(&id));
    let wv = wv.clone();
    crundi_shell::call(cx, move |api| api.get(&q), move |r, cx| {
        let Some(d) = r.ok().filter(|d| ok_of(d)).and_then(|d| d.get("data").cloned()).filter(|d| d.is_object()) else { return };
        let now = chrono::Utc::now().timestamp_millis();
        let moved = with(cx, |st| {
            // As `meta_of` reads it: a copy's data first.
            let was = st.views.values().find(|v| v.id == id && v.data.is_object()).map(|v| &v.data).or(st.native_data.get(&id)).map(|o| meta_from(&wv, o, now));
            for v in st.views.values_mut().filter(|v| v.native && v.id == id && pkey(&v.alias) == pkey(&alias)) { v.data = d.clone(); }
            let words = meta_from(&wv, &d, now);
            st.native_data.insert(id.clone(), d);
            was.as_ref() != Some(&words)
        });
        if !moved { return; }
        match meta_shown(&id, cx) {
            Shown::Elsewhere => bump(cx),
            Shown::Panes => metas(cx).update(cx, |_, cx| cx.emit(MetaMoved(id))),
            Shown::Nowhere => {}
        }
    });
}

/// Where a head may show a widget's meta now.
#[derive(Debug, PartialEq)]
enum Shown { Nowhere, Panes, Elsewhere }

/// The tab's own while the tab shows, its popover, a dock in a live chat or
/// an inline card: `Elsewhere`; else a pane that picked it (in the
/// workbench or a window of its own): `Panes`.
fn meta_shown(id: &str, cx: &mut App) -> Shown {
    let tab = crate::compat::current_tab(cx);
    let (p, sel, pop, wv) = rd(cx, |st| (st.project.clone(), st.selected == id, st.pop == id, by_id(st, id)));
    if (tab == "panels" && sel) || pop { return Shown::Elsewhere; }
    let live = live_chats(&p, cx);
    if wv.as_ref().is_some_and(|w| place_of(w, &live) == "dock" || (s(w, "state") == "open" && s(w, "slot") == "inline")) { return Shown::Elsewhere; }
    let panes = crundi_workbench::workbench(cx).is_some_and(|wb| {
        let keys = wb.update(cx, |w, _| w.keys());
        keys.iter().any(|k| k.starts_with("panel:widget:") && picked_of(k, cx) == id)
    });
    if panes { Shown::Panes } else { Shown::Nowhere }
}

/// The list was read again: the selection, the choosers' picks, chips,
/// panes. Redrawn only when something of it moved (`moved`: the list
/// itself), so a server event that changes nothing here draws nothing (the
/// tab and the panes watch this state).
fn after_list(moved: bool, cx: &mut App) {
    let (p, list) = with(cx, |st| (st.project.clone(), st.widgets.clone()));
    let live = live_chats(&p, cx);
    let before = with(cx, |st| (st.selected.clone(), st.pane.clone(), st.picked.len(), st.pop.clone()));
    with(cx, |st| {
        let order = tab_order(&st.widgets);
        if by_id(st, &st.selected).is_none() { st.selected = order.first().map(|w| s(w, "id")).unwrap_or_default(); st.pane.clear(); }
        // A chooser whose panel left the workbench shows the list again
        // (a pick just made waits for the server's answer).
        let gone: Vec<String> = st.picked.iter()
            .filter(|(_, (id, at))| at.elapsed() > Duration::from_secs(5) && by_id(st, id).is_none_or(|w| place_of(&w, &live) != "cell"))
            .map(|(k, _)| k.clone()).collect();
        for k in gone { st.picked.remove(&k); }
        if !st.pop.is_empty() && by_id(st, &st.pop).is_none() { st.pop.clear(); }
    });
    for wv in list.iter().filter(|w| place_of(w, &live) == "chip") { load_chip_value(wv, cx); }
    let unread: Vec<Value> = with(cx, |st| list.iter().filter(|w| has_meta_template(w) && !st.native_data.contains_key(&s(w, "id"))).cloned().collect());
    for wv in &unread { load_native_meta(wv, cx); }
    sync_cells(cx);
    let after = with(cx, |st| (st.selected.clone(), st.pane.clone(), st.picked.len(), st.pop.clone()));
    if moved || before != after { bump(cx); }
}

/// The panels placed in the workbench are panes there (the web's widget
/// cells): one "panel:widget:@<id>" pane each, unless a chooser shows it;
/// a pane whose panel left goes. Only when the set changes, so a pane
/// closed by hand stays closed.
fn sync_cells(cx: &mut App) {
    let p = with(cx, |st| st.project.clone());
    if p.is_empty() { return; }
    let cells = cell_ids(cx);
    let sig = format!("{p}|{}", cells.join(","));
    if with(cx, |st| { let same = st.cells_sig == sig; st.cells_sig = sig; same }) { return; }
    let Some(wb) = crundi_workbench::workbench(cx) else { return };
    let picked: Vec<String> = with(cx, |st| st.picked.values().map(|x| x.0.clone()).collect());
    // (The workbench shows the open project's layout.)
    if !crundi_shell::project(cx).eq_ignore_ascii_case(&p) { return; }
    wb.update(cx, |wb, cx| {
        let keys = wb.mosaic().keys();
        let stale: Vec<String> = keys.iter().filter(|k| k.strip_prefix(AUTO).is_some_and(|id| !cells.iter().any(|c| c == id))).cloned().collect();
        if !stale.is_empty() { wb.retain(move |k| !stale.iter().any(|x| x == k), cx); }
        for id in &cells {
            let k = format!("{AUTO}{id}");
            if !keys.contains(&k) && !picked.contains(id) { wb.place(&k, cx); }
        }
    });
}



// ─── Changes to a widget ───


fn user_patch(id: &str, patch: Value, cx: &mut App, then: impl FnOnce(bool, &mut App) + 'static) {
    let p = with(cx, |st| st.project.clone());
    let body = json!({ "project": p, "id": id, "patch": patch });
    crundi_shell::call(cx, move |api| api.post("/api/widgets/user", &body), move |r, cx| {
        let ok = match r {
            Ok(v) if ok_of(&v) => true,
            Ok(v) => { toast_error(cx, err_or(&v, "Could not update the widget")); false }
            Err(e) => { toast_error(cx, e); false }
        };
        then(ok, cx);
    });
}



fn slot(id: &str, v: &str, cx: &mut App) {
    let in_pop = with(cx, |st| st.pop == id);
    user_patch(id, json!({ "slot": v }), cx, move |_, cx| if in_pop { close_pop(cx); });
}


/// Select a panel in the Panels tab from elsewhere (Cru's show_in_crundi,
/// the web's CrundiWidgets.selectInTab). Added by Desktop (F150).
pub fn show(id: &str, cx: &mut App) { select(id, cx); }




/// A pane's panel: "panel:widget:@<id>" that one; a chooser's pick ("" none yet).
pub(crate) fn picked_of(key: &str, cx: &App) -> String {
    if let Some(id) = key.strip_prefix(AUTO) { return id.to_string(); }
    rd(cx, |st| st.picked.get(key).map(|x| x.0.clone()).unwrap_or_default())
}




// ─── Live events ───

fn on_widget_event(d: &Value, cx: &mut App) {
    let project = s(d, "project");
    let g = project == "_global";
    let mine = with(cx, |st| pkey(&st.project));
    if !g && project != mine { return; }
    let id = s(d, "id");
    let kind = s(d, "kind");
    let matching = |cx: &App| -> Vec<String> {
        rd(cx, |st| st.views.iter().filter(|(_, v)| v.id == id && (g || pkey(&v.alias) == project) && !v.native)
            .map(|(k, _)| k.clone()).collect())
    };
    match kind.as_str() {
        "data" | "store" => {
            // New values are posted to the page (the web's sendData and
            // takeStore), never a reload: what was typed in it stays.
            let keys = matching(cx);
            let source = s(d, "source");
            for k in &keys { if kind == "data" { send_data(k, &source, cx) } else { send_store(k, cx) } }
            if kind == "data" {
                let source = s(d, "source");
                let wv = with(cx, |st| by_id(st, &id));
                if let Some(wv) = wv.as_ref().filter(|w| has_meta_template(w)) { load_native_meta(wv, cx); }
                let live = live_chats(&with(cx, |st| st.project.clone()), cx);
                if let Some(wv) = wv.filter(|w| place_of(w, &live) == "chip") {
                    let cs = wv.get("chip").map(|c| s(c, "source")).unwrap_or_default();
                    if source.is_empty() || cs.is_empty() || cs == source { load_chip_value(&wv, cx); }
                }
            }
        }
        "doc" => {
            // (A native's light copy too: its approval line follows the doc.)
            let lights: Vec<String> = rd(cx, |st| st.views.iter().filter(|(_, v)| v.light && v.id == id && (g || pkey(&v.alias) == project)).map(|(k, _)| k.clone()).collect());
            for k in matching(cx).into_iter().chain(lights) { load(&k, cx); }
            refresh(cx);
        }
        "render" => { if with(cx, |st| st.pane == "checks" && st.selected == id) { load_shots(cx); } }
        _ => {
            refresh(cx);
            if with(cx, |st| st.selected == id && !st.pane.is_empty()) { let p = with(cx, |st| st.pane.clone()); show_pane(&p, cx); }
        }
    }
}

/// The panel panes on the workbench (kind "panel:widget": a chooser
/// "panel:widget:<n>", or a placed panel "panel:widget:@<id>"): each a
/// cached view of its own, redrawn when the panels change.
pub fn init(cx: &mut App) {
    let st = cx.new(|_| St::default());
    cx.set_global(StH(st.clone()));
    let m = cx.new(|_| Metas);
    cx.set_global(MetasH(m));
    prefs::init(cx);
    // Settings › Desktop App: how long and how many widget pages, the warm browser.
    crate::compat::register_settings_part(cx, "device-widgets", prefs::part);
    chip::init(cx);
    let sig = chip::sig(cx);
    crundi_shell::register_top_item(cx, "chips", &sig, chips);
    crundi_workbench::register_kind(cx, crundi_workbench::PaneKind {
        prefix: "panel:widget",
        chat: false,
        make: Rc::new(|pid, _, _window, cx| { let key = pid.key.as_str();
            let sig = state(cx);
            let k = key.to_string();
            let k2 = k.clone();
            let v = cx.new(|cx| PaneView { key: k.clone(), _sub: cx.observe(&sig, |_, _, cx| cx.notify()) });
            crundi_workbench::PaneParts {
                body: Rc::new(move |_| div().size_full().child(v.clone().cached(StyleRefinement::default().size_full())).into_any_element()),
                info: Rc::new(move |cx| {
                    let id = picked_of(&k, cx);
                    let t = if id.is_empty() { String::new() } else { title_of(&id, cx) };
                    crundi_workbench::HeadInfo { title: if t.is_empty() { "Widget".to_string() } else { t }, long: String::new(), state: "idle".into() }
                }),
                watch: Box::new(move |cx| {
                    frame::making(cx.entity_id(), &k2, cx);
                    let sig = state(cx);
                    vec![cx.observe(&sig, |h, _, cx| h.refresh(cx))]
                }),
            }
        }),
        // × on a widget's own pane closes the widget (else the next list
        // would put it back); a chooser's pane just goes.
        close: Some(Rc::new(|key, cx, done| {
            if let Some(id) = key.strip_prefix(AUTO) { close(id, cx); }
            done(true, cx);
        })),
        zoom: None,
    });
    frame::register_cell_head(cx);
}

/// A panel pane's body.
pub struct PaneView { key: String, _sub: Subscription }
impl Render for PaneView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("panel-pane");
        let key = self.key.clone();
        pane(&key, window, cx)
    }
}

/// The empty pane's "Panel" chip, the "+" menu's Panel: a chooser pane.
pub fn place_pane(cx: &mut App) {
    let Some(wb) = crundi_workbench::workbench(cx) else { return };
    wb.update(cx, |w, cx| {
        let n = w.keys().iter().filter_map(|k| k.strip_prefix("panel:widget:").and_then(|n| n.parse::<u32>().ok())).max().unwrap_or(0) + 1;
        w.place(&format!("panel:widget:{n}"), cx);
    });
}


// ─── The spine (lib.rs) ───


pub fn on_event(e: &AreaEvent, cx: &mut App) {
    match e {
        AreaEvent::Server("widget", d) => on_widget_event(d, cx),
        AreaEvent::State(_) => sync_live(cx),
        AreaEvent::Connected(true) => refresh(cx),
        _ => {}
    }
}

pub fn on_project(alias: &str, cx: &mut App) {
    let changed = with(cx, |st| {
        if st.project == alias && st.loaded { return false; }
        st.project = alias.to_string();
        // Global panels belong to every project: they stay while the list loads.
        st.widgets.retain(|w| flag(w, "global"));
        st.pop.clear();
        st.pop_list = false;
        st.selected.clear();
        st.pane.clear();
        st.cells_sig = String::from("\u{0}");
        st.native_data.clear();
        true
    });
    if changed { chip::clear_values(cx); with(cx, |st| st.live.clear()); sync_live(cx); bump(cx); refresh(cx); }
}

pub fn on_signed_in(cx: &mut App) {
    let p = crundi_shell::project(cx);
    with(cx, |st| st.project = p);
    sync_live(cx);
    refresh(cx);
}

pub fn on_signed_out(cx: &mut App) {
    let keys: Vec<String> = with(cx, |st| st.views.keys().cloned().collect());
    for k in &keys { release(k, cx); }
    with(cx, |st| { let ticking = st.ticking; *st = St { ticking, ..Default::default() }; });
    chip::clear_values(cx);
    bump(cx);
}

pub fn on_tab(tab: &str, cx: &mut App) { if tab == "panels" { refresh(cx); } }

/// A driver action (Some(answer) for a name it knows).
pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let ok = json!({ "ok": true });
    Some(match name {
        "panels-refresh" => { refresh(cx); ok }
        // The empty pane's Panel chip (and the "+" menu's Panel): a chooser pane.
        "panels-add-pane" => { place_pane(cx); ok }
        "panels-select" => { select(&a(0), cx); ok }
        "panels-pane" => { show_pane(&a(0), cx); ok }
        "panels-slot" => { slot(&a(0), &a(1), cx); ok }
        // Keep (the stored word stays "pinned"); "panels-pin" is its older name.
        "panels-keep" | "panels-pin" => { keep(&a(0), cx); ok }
        "panels-scope" => { set_scope(&a(0), a(1) == "true", cx); ok }
        "panels-reload" => { show_pane("", cx); reload_id(&a(0), cx); ok }
        "panels-close" => { close(&a(0), cx); ok }
        "panels-reopen" => { reopen(&a(0), cx); ok }
        "panels-delete" => { delete(&a(0), window, cx); ok }
        "panels-restore" => { restore(&a(0), &a(1), cx); ok }
        "panels-approve" => { approve(&a(0), cx); ok }
        "panels-not-now" => { not_now(&a(0), cx); ok }
        "panels-pick" => { pick(&a(0), &a(1), cx); ok }
        "panels-open-tab" => { open_tab(&a(0), cx); ok }
        "panels-chip" => { open_pop(&a(0), cx); ok }
        "panels-pop-close" => { close_pop(cx); ok }
        "panels-pop-list" => { open_list(cx); ok }
        // The driver's look into a copy's page (W7: what was typed stays): its key, the code.
        "panels-eval" => json!({ "ok": eval_in(&a(0), &a(1), cx) }),
        "panels-eval-result" => json!({ "ok": true, "value": view::EVAL.lock().ok().and_then(|e| e.clone()) }),
        // A frame's "…" row: the widget, its place ("tab", "cell", "pop", "dock:<chat>", "inline:<chat>"), the row.
        "panels-more" => {
            let at = match a(1).split_once(':') { Some(("dock", c)) => At::Dock(c.into()), Some(("inline", c)) => At::Inline(c.into()), _ => match a(1).as_str() { "tab" => At::Tab, "pop" => At::Pop, _ => At::Cell } };
            pick_more(&a(0), &at, &a(2), window, cx);
            ok
        }
        "panels-more-rows" => {
            let Some(wv) = rd(cx, |st| by_id(st, &a(0))) else { return Some(json!({ "ok": false })) };
            let p = rd(cx, |st| st.project.clone());
            let rows = more_rows(&wv, &a(1), prefs::muted(&p, &a(0), cx));
            json!({ "ok": true, "rows": rows.iter().map(|r| json!({ "id": r.id, "label": r.label.to_string(), "switch": r.switch, "kids": r.kids.iter().map(|k| json!({ "id": k.id, "label": k.label.to_string(), "on": k.on })).collect::<Vec<_>>() })).collect::<Vec<_>>() })
        }
        "panels-collapse" => { collapse(&a(0), a(1) == "true", cx); ok }
        "panels-slot-menu" => { slot_menu(&a(0), point(crundi_theme::T::DIALOG_W, crundi_theme::T::SP_48 * 4.), cx); ok }
        // The driver's look at an inline card (project, id, chat; no id: hide).
        "panels-card" => { with(cx, |st| st.preview = (a(0), a(1), a(2))); bump(cx); ok }
        // The Settings rows' change (minutes, pages, warm: "-" keeps one).
        "panels-prefs" => {
            let p = prefs::get(cx);
            let num = |i: usize, d: u32| a(i).parse::<u32>().ok().filter(|n| *n >= 1).unwrap_or(d);
            prefs::set(prefs::Prefs { minutes: num(0, p.minutes), pages: num(1, p.pages), warm: if a(2) == "-" || a(2).is_empty() { p.warm } else { a(2) == "true" } }, cx);
            json!({ "ok": true, "prefs": prefs::props(cx) })
        }
        "panels-cells" => json!({ "ok": true, "cells": cell_ids(cx), "swaps": with(cx, |st| st.picked.iter().map(|(k, v)| (k.clone(), Value::from(v.0.clone()))).collect::<serde_json::Map<_, _>>()) }),
        _ => return None,
    })
}

/// The driver's view of this screen (the Slint client's names).
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    let live = live_chats(&rd(cx, |st| st.project.clone()), cx);
    let (chip_values, chip_tones) = chip::values(cx);
    rd(cx, |st| {
        let views: serde_json::Map<String, Value> = st.views.iter().map(|(k, v)| {
            let (lv, pt) = panel_live(v.panel, cx);
            (k.clone(), json!({
                "state": v.state, "error": v.error, "grant": v.grant.is_some() && !v.grant_hidden, "grantItems": v.grant.as_ref().map(|g| g.items.len()).unwrap_or(0),
                "height": v.height, "measured": v.measured, "chipW": v.chip_w, "title": v.title, "loads": v.nonce, "msgs": v.msgs,
                "ready": v.ready, "stalled": v.stalled, "approved": v.approved, "native": v.native, "posts": v.posts, "meta": v.own_meta,
                "live": lv, "painted": pt, "w": v.size.0, "h": v.size.1,
            }))
        }).collect();
        json!({
            "project": st.project, "loaded": st.loaded, "error": st.error, "browser": crate::web::started(cx),
            "widgets": st.widgets.iter().map(|w| json!({ "id": s(w, "id"), "title": s(w, "title"), "slot": s(w, "slot"), "state": s(w, "state"), "place": place_of(w, &live), "global": flag(w, "global"), "needsGrant": flag(w, "needsGrant"), "lifecycle": s(w, "lifecycle"), "collapsed": flag(w, "collapsed") })).collect::<Vec<_>>(),
            "order": tab_order(&st.widgets).iter().map(|w| s(w, "id")).collect::<Vec<_>>(),
            "selected": st.selected, "pane": st.pane,
            "versions": st.versions.iter().map(|v| s(v, "version")).collect::<Vec<_>>(), "versionsState": st.versions_state,
            "shots": st.shots.iter().map(|x| json!({ "caption": x.0, "ready": x.1.is_some() })).collect::<Vec<_>>(), "checksState": st.checks_state,
            "picked": st.picked.iter().map(|(k, v)| (k.clone(), Value::from(v.0.clone()))).collect::<serde_json::Map<_, _>>(),
            "chipValues": chip_values, "chipTones": chip_tones, "pop": st.pop, "popList": st.pop_list,
            "views": views, "opened": st.opened, "lastCall": st.last_call, "prefs": prefs::props(cx),
            "live": st.views.values().filter(|v| v.panel.is_some()).count(),
        })
    })
}

#[cfg(test)]
mod tests {
    use super::{build_html, chip_text, chip_tone, frame_name, image_size, is_inline_card, parse_key, parse_title, path_get, pkey, place_key, place_of, plan, s, n, scope_of, slot_options, tab_order, enc, Look, Plan, TITLE_MARK};
    use serde_json::json;
    use std::time::Duration;

    #[::core::prelude::v1::test]
    fn a_global_widget_has_one_copy_per_place_across_projects() {
        // Global: the same key in project A and B (no second page, no reload on the switch).
        assert_eq!(place_key("tab", "alpha", "clock", true), "wg|tab|_global|clock");
        assert_eq!(place_key("tab", "beta", "clock", true), place_key("tab", "alpha", "clock", true));
        assert_eq!(place_key("inline:c1", "beta", "clock", true), "wg|inline:c1|_global|clock");
        // A project's own: per project, as before.
        assert_eq!(place_key("tab", "alpha", "board", false), "wg|tab|alpha|board");
        assert_ne!(place_key("cell", "alpha", "board", false), place_key("cell", "beta", "board", false));
        // The key reads back; "_global" is the server's scope (its pkey too).
        assert_eq!(parse_key(&place_key("dock:c2", "x", "clock", true)), Some(("dock:c2".into(), "_global".into(), "clock".into())));
        assert_eq!(pkey("_global"), "_global");
    }

    fn look(frame: &str, secs: Option<u64>, live: bool) -> Look { Look { frame: frame.into(), unseen: secs.map(Duration::from_secs), live } }
    const MIN10: Duration = Duration::from_secs(600);
    const S30: Duration = Duration::from_secs(30);

    #[::core::prelude::v1::test]
    fn the_grace_per_place() {
        // 9 minutes away: the tab's and a pane's pages are kept, an inline card's or a dock's freed.
        let l = [look("tab", Some(540), true), look("cell", Some(540), true), look("inline:c", Some(540), true), look("dock:c", Some(540), true), look("pop", Some(540), true)];
        let p = plan(&l, MIN10, S30, 10);
        assert_eq!(p.free, vec![2, 3, 4]);
        // 11 minutes: the tab's page goes too (it loads again when shown).
        let p = plan(&[look("tab", Some(660), true)], MIN10, S30, 10);
        assert_eq!(p.free, vec![0]);
        // Elsewhere 30 s: 29 s kept, 31 s freed.
        assert_eq!(plan(&[look("inline:c", Some(29), true)], MIN10, S30, 10), Plan::default());
        assert_eq!(plan(&[look("inline:c", Some(31), true)], MIN10, S30, 10).free, vec![0]);
        // Forgotten after the grace (30 s at least) and 5 s; a page of its own after its 10 minutes and 5 s.
        assert_eq!(plan(&[look("inline:c", Some(36), false)], MIN10, S30, 10).forget, vec![0]);
        assert!(plan(&[look("tab", Some(599), false)], MIN10, S30, 10).forget.is_empty());
        assert_eq!(plan(&[look("tab", Some(606), false)], MIN10, S30, 10).forget, vec![0]);
        // A short grace (a test's) is 2 s at least: one on screen is never freed.
        assert!(plan(&[look("tab", Some(1), true)], Duration::ZERO, Duration::ZERO, 10).free.is_empty());
    }

    #[::core::prelude::v1::test]
    fn at_most_the_cap_the_oldest_off_screen_first() {
        // Six live pages, cap 5: the one seen longest ago (off screen) goes.
        let l = [look("tab", Some(0), true), look("cell", Some(100), true), look("cell", Some(300), true), look("tab", Some(200), true), look("cell", Some(1), true), look("cell", Some(50), true)];
        assert_eq!(plan(&l, MIN10, S30, 5).free, vec![2]);
        // Cap 2: the oldest three off screen, oldest first; the two on screen stay.
        assert_eq!(plan(&l, MIN10, S30, 2).free, vec![2, 3, 1, 5]);
        // On screen is never freed, even past the cap.
        let on = [look("tab", Some(0), true), look("cell", Some(1), true), look("cell", Some(0), true)];
        assert!(plan(&on, MIN10, S30, 1).free.is_empty());
        // A page freed by its grace counts out first; pages not live do not count.
        let l = [look("inline:c", Some(40), true), look("tab", Some(10), true), look("tab", Some(20), false)];
        assert_eq!(plan(&l, MIN10, S30, 1).free, vec![0]);
    }

    #[::core::prelude::v1::test]
    fn keys_and_names() {
        assert_eq!(pkey("Demo"), "demo");
        assert_eq!(pkey(""), "_global");
        assert_eq!(pkey("my proj!"), "my_proj_");
        assert_eq!(parse_key("wg|tab|demo|task-progress"), Some(("tab".into(), "demo".into(), "task-progress".into())));
        assert_eq!(parse_key("wg|inline:abc|demo|x"), Some(("inline:abc".into(), "demo".into(), "x".into())));
        assert_eq!(parse_key("wg|tab||x"), Some(("tab".into(), "".into(), "x".into())));
        assert_eq!(parse_key("live:x"), None);
        assert_eq!(frame_name("inline:abc"), "inline");
        assert_eq!(frame_name("chip"), "chipbar");
        assert_eq!(frame_name("pop"), "chip");
        assert_eq!(enc("a b/é"), "a%20b%2F%C3%A9");
    }

    #[::core::prelude::v1::test]
    fn placement() {
        let live = vec!["c1".to_string()];
        let w = |slot: &str, chat: &str, state: &str| json!({ "slot": slot, "chat": chat, "state": state });
        assert_eq!(place_of(&w("dock", "", "open"), &live), "cell");
        assert_eq!(place_of(&w("dock", "c1", "open"), &live), "dock");
        assert_eq!(place_of(&w("dock", "c2", "open"), &live), "none");
        assert_eq!(place_of(&w("cell", "", "open"), &live), "cell");
        assert_eq!(place_of(&w("chip", "", "open"), &live), "chip");
        assert_eq!(place_of(&w("inline", "c1", "open"), &live), "none");
        assert_eq!(place_of(&w("tab", "", "open"), &live), "none");
        assert_eq!(place_of(&w("cell", "", "closed"), &live), "none");
    }

    #[::core::prelude::v1::test]
    fn slots() {
        let (l, v, i) = slot_options(&json!({ "slot": "cell", "chat": "" }));
        assert_eq!(v, vec!["cell", "tab", "chip"]);
        assert_eq!(l[0], "Workbench pane");
        assert_eq!(i, 0);
        let (l, v, i) = slot_options(&json!({ "slot": "inline", "chat": "c" }));
        assert_eq!(v, vec!["inline", "dock", "cell", "tab", "chip"]);
        assert_eq!(l[0], "Inline in chat");
        assert_eq!(i, 0);
    }

    #[::core::prelude::v1::test]
    fn order_and_scope() {
        let list = vec![
            json!({ "id": "a", "state": "closed", "updatedAt": 30 }),
            json!({ "id": "b", "state": "open", "updatedAt": 10 }),
            json!({ "id": "c", "state": "open", "updatedAt": 20 }),
        ];
        let ids: Vec<String> = tab_order(&list).iter().map(|w| s(w, "id")).collect();
        assert_eq!(ids, vec!["c", "b", "a"]);
        assert_eq!(scope_of(&json!({}), "demo"), "local");
        assert_eq!(scope_of(&json!({ "global": true, "home": "" }), "demo"), "global");
        assert_eq!(scope_of(&json!({ "global": true, "home": "demo" }), "Demo"), "global");
        assert_eq!(scope_of(&json!({ "global": true, "home": "other" }), "demo"), "other");
        assert_eq!(s(&json!({ "version": 3 }), "version"), "3");
    }

    #[::core::prelude::v1::test]
    fn chip_values() {
        let v = json!({ "build": { "pct": 42, "name": "x" } });
        assert_eq!(chip_text(path_get(&v, "build.pct")), "42");
        assert_eq!(chip_text(path_get(&v, "build.none")), "");
        assert_eq!(chip_text(path_get(&json!("ok"), "")), "ok");
        assert_eq!(chip_text(Some(&json!("x".repeat(80)))).len(), 60);
    }

    #[::core::prelude::v1::test]
    fn chip_tones_as_the_web() {
        let w = json!({ "chip": { "tone": { "path": "state", "map": { "passed": "ok", "failed": "bad" }, "else": "muted" } } });
        assert_eq!(chip_tone(&w, &json!({ "state": "passed" })), "ok");
        assert_eq!(chip_tone(&w, &json!({ "state": "running" })), "muted");
        assert_eq!(chip_tone(&json!({ "chip": { "tone": { "map": { "1": "warn" } } } }), &json!(1)), "warn");
        // Not one of the design system's tones; no map: no dot.
        assert_eq!(chip_tone(&json!({ "chip": { "tone": { "map": { "x": "purple" } } } }), &json!("x")), "");
        assert_eq!(chip_tone(&json!({ "chip": {} }), &json!("x")), "");
    }

    #[::core::prelude::v1::test]
    fn bridge() {
        let html = build_html("<!doctype html><html><head><meta charset=\"utf-8\"></head><body></body></html>", 3, &json!({ "t": "init", "data": { "x": { "value": "</script>" } } }));
        let at = html.find("<script data-crundi>").unwrap();
        assert!(at < html.find("<meta").unwrap(), "the bridge comes before anything else");
        assert!(html.contains("N=3,"));
        assert!(!html.contains("\"</script>\""));
        let title = format!("{TITLE_MARK}wg3 [[1,{{\"t\":\"ready\",\"crundi\":1}}],[2,{{\"t\":\"height\",\"h\":120}}]]");
        let m = parse_title(&title, 3).unwrap();
        assert_eq!(m.len(), 2);
        assert_eq!(m[1].0, 2);
        assert_eq!(n(&m[1].1, "h"), 120.0);
        assert!(parse_title(&title, 4).is_none(), "an older load's title is not read");
        assert!(parse_title("Some page", 3).is_none());
        assert!(is_inline_card("mcp__crundi__widget_open", &json!({ "slot": "inline", "id": "x" })));
        assert!(!is_inline_card("mcp__crundi__widget_open", &json!({ "slot": "cell", "id": "x" })));
        let mut png = vec![0x89, b'P', b'N', b'G', 13, 10, 26, 10, 0, 0, 0, 13, b'I', b'H', b'D', b'R'];
        png.extend_from_slice(&640u32.to_be_bytes());
        png.extend_from_slice(&400u32.to_be_bytes());
        assert_eq!(image_size(&png), (640.0, 400.0));
        assert_eq!(image_size(b"jpeg"), (16.0, 10.0));
    }
}
