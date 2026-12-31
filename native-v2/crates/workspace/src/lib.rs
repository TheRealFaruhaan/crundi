//! The workspace area (AREAS.md; ARCHITECTURE.md's rules): the Claude
//! terminal panes, Git, Files (and the floating file windows) and Media, as
//! tabs and as workbench panels. Each screen in its own file, registered
//! through `init`: its tabs and pane kinds, the live hub's frame (terminal
//! output), the launcher's terminal buttons, the empty pane's chips, and the
//! test driver's actions and state ("workspace:<name>").
//!
//!   terms.rs     3.2 the Claude terminal panes (term:<id>): state, screen, cursor, input bar
//!   vt.rs        their terminal emulator (native-gpui's, unchanged)
//!   git/         3.3 Git: status, staging, discard, commit, pull, push
//!   frames.rs    pages shown live (a PDF, a video, audio): the Desktop area's browser hook
//!   files/       3.4 Files: browse, search, the row menu, upload, download
//!   wins.rs      the floating file windows: the editor, the viewer, another screen's view (a diff); the Arrange bar
//!   media.rs     3.5 Media: the library, its cards and the lightbox

pub mod files;
pub mod frames;
pub mod git;
pub mod media;
pub mod parked_screen;
// A terminal's header (8.1; N4).
pub mod term_head;
pub mod terms;
pub mod vt;
pub mod wins;

use crundi_core::live::Event;
use crundi_shell::Area;
use crundi_theme::IconName;
use crundi_widgets as w;
use crundi_workbench::{self as wb, HeadInfo, PaneHead, PaneKind, PaneParts};
use gpui::*;
use serde_json::{json, Value};
use std::rc::Rc;

/// What the server can do, for `files/doc.rs`, which asks off the UI thread. (Everything else asks
/// `crundi_shell::caps`; this goes with it.)
pub(crate) mod caps {
    use crundi_core::api::Api;
    use std::sync::Mutex;
    static KNOWN: Mutex<Option<(String, Vec<String>)>> = Mutex::new(None);

    /// Blocking when it is not known yet: off the UI thread. A server that does not answer has none, and is asked again.
    pub fn has(api: &Api, name: &str) -> bool {
        let known = KNOWN.lock().unwrap_or_else(|e| e.into_inner()).clone().filter(|(b, _)| b == api.base());
        let list = match known {
            Some((_, l)) => l,
            None => {
                let Ok(h) = crundi_core::api::handshake(api.base()) else { return false };
                let l: Vec<String> = h.pointer("/server/capabilities").and_then(|c| c.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
                *KNOWN.lock().unwrap_or_else(|e| e.into_inner()) = Some((api.base().to_string(), l.clone()));
                l
            }
        };
        list.iter().any(|c| c == name)
    }
    pub fn forget() { *KNOWN.lock().unwrap_or_else(|e| e.into_inner()) = None; }
}

/// The server ended the sign-in.
pub(crate) fn signed_out(cx: &mut App) {
    let s = crundi_shell::stores(cx);
    s.session.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx));
}

/// A query-string value.
pub(crate) fn enc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Run with the window, after the current update (a server call's answer,
/// or code already inside the window's own update).
pub(crate) fn with_window(cx: &mut App, f: impl FnOnce(&mut Window, &mut App) + 'static) {
    cx.defer(move |cx| {
        let Some(win) = crundi_widgets::win::here(cx) else { return };
        let _ = win.update(cx, move |_, window, cx| f(window, cx));
    });
}

/// Whether Crundi's window is the active one.
pub(crate) fn window_active(cx: &App) -> bool { cx.active_window().is_some() }

/// The Workbench, with a new terminal in it to start.
pub(crate) fn open_terminal(cx: &mut App) {
    crundi_shell::stores(cx).nav.update(cx, |n, cx| n.show_tab("workbench", cx));
    cx.defer(|cx| chip("terminal", cx));
}

/// What the area last put on the clipboard (the driver's "copied": the
/// test machine may have no clipboard).
#[derive(Default)]
pub(crate) struct Copied(pub(crate) String);
impl Global for Copied {}

pub(crate) fn note_copy(cx: &mut App, text: String) { cx.set_global(Copied(text)); }

/// A toast from anywhere.
pub(crate) fn toast(cx: &mut App, text: String, kind: w::Toast) { with_window(cx, move |window, cx| w::toast(window, cx, text, kind)); }

/// A tab's root (layout, not cached by the shell): the screen's view placed
/// cached, so a redraw of the shell never redraws the screen (rule 3).
struct Tab(AnyView);
impl Render for Tab {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.0.clone().cached(StyleRefinement::default().size_full()))
    }
}

/// A panel kind (Git, Files, Media in a pane): its view, cached, as the body.
/// Made for the panel's own project (`PanelId`).
fn panel_kind(prefix: &'static str, title: &'static str, make: fn(&str, &mut Window, &mut App) -> AnyView) -> PaneKind {
    PaneKind {
        prefix,
        chat: false,
        make: Rc::new(move |id, _, window, cx| {
            let v = make(&id.project, window, cx);
            PaneParts {
                body: Rc::new(move |_| v.clone().cached(StyleRefinement::default().size_full()).into_any_element()),
                info: Rc::new(move |_| HeadInfo { title: title.into(), long: String::new(), state: String::new() }),
                watch: Box::new(|_| vec![]),
            }
        }),
        close: None,
        zoom: None,
    }
}

/// A panel's Refresh (refreshWbCell): the list of its own project again.
fn refresh(prefix: &str, project: &str, cx: &mut App) {
    match prefix {
        "panel:git" => git::refresh(project, cx),
        "panel:files" => if let Some(f) = files::panel_of(project, cx) { f.update(cx, |f, cx| f.load(None, cx)); },
        _ => if let Some(m) = media::panel_of(project, cx) { m.update(cx, |m, cx| m.load(cx)); },
    }
}

/// The tab last on show, as the reload on a switch saw it (the shell's nav
/// is also notified for the drawer and the sidebar: only a change of tab
/// reloads).
struct ShownTab { last: String }
impl Global for ShownTab {}

/// Reload Files (the folder on show) and Media each time their tab is
/// shown, as the web's switchTab (loadFiles, loadMedia); Git watches for
/// itself (git/poll.rs).
/// Watched from the first workspace tab made; that first show loads in ensure.
fn watch_tab_switch(stores: &crundi_shell::Stores, cx: &mut App) {
    if cx.has_global::<ShownTab>() { return; }
    let last = stores.nav.read(cx).tab.clone();
    cx.set_global(ShownTab { last });
    cx.observe(&stores.nav, |nav, cx| {
        let tab = nav.read(cx).tab.clone();
        if cx.global::<ShownTab>().last == tab { return; }
        cx.global_mut::<ShownTab>().last = tab.clone();
        match tab.as_str() {
            "files" => if let Some(f) = files::view(cx) { f.update(cx, |f, cx| f.load(None, cx)); },
            "media" => if let Some(m) = media::view(cx) { m.update(cx, |m, cx| m.load(cx)); },
            // The Workbench shown again: each panel in its layout reloads,
            // as the web's embedWbPanels -> wbLoad(kind).
            "workbench" => {
                let Some(w) = wb::workbench(cx) else { return };
                let keys = w.update(cx, |w, _| w.keys());
                let open = crundi_shell::project(cx);
                for p in ["panel:files", "panel:media"] {
                    if keys.iter().any(|k| k == p) { refresh(p, &open, cx); }
                }
            }
            _ => {}
        }
    }).detach();
}

fn git_view(window: &mut Window, cx: &mut App) -> AnyView { git::ensure(window, cx).into() }
fn files_view(project: &str, window: &mut Window, cx: &mut App) -> AnyView { files::panel(project, window, cx).into() }
fn media_view(project: &str, window: &mut Window, cx: &mut App) -> AnyView { media::panel(project, window, cx).into() }

/// An empty pane's chip (the web's emptyLeafHtml): a panel in the
/// workbench (one of each: a second says so), or a new terminal launcher.
fn chip(kind: &str, cx: &mut App) {
    let Some(w) = wb::workbench(cx) else { return };
    if kind == "terminal" {
        w.update(cx, |w, cx| {
            let n = w.keys().iter().filter_map(|k| k.strip_prefix("pend:")?.parse::<u32>().ok()).max().unwrap_or(0) + 1;
            w.place(&format!("pend:{n}"), cx);
        });
        return;
    }
    let key = format!("panel:{kind}");
    let label = match kind { "git" => "Git", "files" => "Files", _ => "Media" };
    if w.update(cx, |w, _| w.keys().contains(&key)) { return toast(cx, format!("{label} is already in the workbench"), w::Toast::Info); }
    w.update(cx, |w, cx| { w.place(&key, cx); w.focus_key(&key, cx); });
}

pub fn init(cx: &mut App) {
    kept(cx);
    wins::init(cx);
    media::init(cx);
    // (A PDF, a video or a sound says it cannot be shown here while the browser cannot draw it.)
    crundi_shell::viewer::set_pages_live(cx, frames::live);
    wb::register_kind(cx, panel_kind("panel:git", "Git", |p, window, cx| git::panel(p, window, cx)));
    wb::register_kind(cx, panel_kind("panel:files", "Files", files_view));
    wb::register_kind(cx, panel_kind("panel:media", "Media", media_view));
    // The panels' heads as the web's headHtmlPanel: the kind's icon, Refresh.
    for (prefix, icon) in [("panel:git", IconName::GitBranch), ("panel:files", IconName::Folder), ("panel:media", IconName::Images)] {
        wb::register_head(cx, prefix, wb::KindHead::new().icon(icon)
            .button(wb::HeadButton::icon("refresh", IconName::RefreshCw, "Refresh"))
            .on_action(move |id, action, _, cx| if action == "refresh" { refresh(prefix, &id.project, cx); }));
    }
    // The Claude terminal panes (3.2): a chat's head (dot, A- ↺ A+, the
    // two-click ×), the screen and its input bar.
    wb::register_kind(cx, PaneKind {
        prefix: "term:",
        chat: true,
        make: Rc::new(|pid, stores, window, cx| { let key = pid.key.as_str();
            let id = terms::id_of(key);
            let parts = terms::ensure(&id, window, cx);
            let (s2, id2, projects) = (stores.clone(), id.clone(), stores.projects.clone());
            PaneParts {
                body: Rc::new(move |cx| parts.body(cx)),
                info: Rc::new(move |cx| terms::head_info(&s2, &id2, cx)),
                // The head redraws on the event stream's list (its title and
                // state), never on its output.
                watch: Box::new(move |cx| vec![cx.observe(&projects, |h: &mut PaneHead, _, cx| h.refresh(cx))]),
            }
        }),
        close: Some(Rc::new(|key, cx, done| terms::close(key, cx, done))),
        zoom: Some(Rc::new(|key, d, cx| if let Some(p) = terms::find(cx, &terms::id_of(key)) { p.state.update(cx, |s, cx| s.set_zoom(d, cx)); })),
    });
    term_head::register(cx);
    // A parked terminal's last screen behind its card (P2e).
    parked_screen::init(cx);
    // The launcher's Empty shell and Terminal.
    wb::launcher::set_terminal_launcher(cx, Rc::new(|l, _, cx| terms::launch(l, cx)));
    let mut area = Area::new("workspace")
        .tab("git", |stores, window, cx| { watch_tab_switch(stores, cx); let v = git_view(window, cx); cx.new(|_| Tab(v)).into() })
        .tab("files", |stores, window, cx| { watch_tab_switch(stores, cx); let v: AnyView = files::ensure(window, cx).into(); cx.new(|_| Tab(v)).into() })
        .tab("media", |stores, window, cx| { watch_tab_switch(stores, cx); let v: AnyView = media::ensure(window, cx).into(); cx.new(|_| Tab(v)).into() })
        .on_batch(|stores, batch, cx| {
            terms::route(batch, cx);
            if batch.iter().any(|e| matches!(e, Event::Connected(true))) { caps::forget(); terms::resubscribe(cx); wb::launcher::reconnected(cx); }
            if batch.iter().any(|e| matches!(e, Event::State(_))) { terms::sync(stores, cx); }
            // A repository moved, or an operation went on: the store of its project hears it.
            for e in batch { if let Event::Server(n, v) = e && matches!(n.as_str(), "git" | "git-op") { git::store::event(n, v, cx); } }
            // The PCs came or went: the launchers' Runs on asks again.
            if batch.iter().any(|e| matches!(e, Event::Ws(t, _) if t == "workers")) { wb::launcher::places_changed(cx); }
            // Bring changes back, as it goes (from a PC's chat or terminal).
            for e in batch { if let Event::Ws(t, v) = e { if t == "pc-pull" { wb::pull::event(v, cx); } } }
        })
        .on_project(|stores, alias, cx| {
            let k = kept(cx);
            // The project left: a file open with text not saved keeps it (Working) while it is not open (7.4).
            if !k.left.is_empty() && k.left != alias {
                let root = stores.projects.read(cx).path_of(&k.left);
                let unsaved = !root.is_empty() && !wins::unsaved_under(&k.left, &[root], cx).is_empty();
                crundi_shell::keep::set_unsaved(cx, &k.left, unsaved);
            }
            cx.global_mut::<Kept>().left = alias.to_string();
            if let Some(l) = wins::layer(cx) { l.update(cx, |l, cx| l.reopen(alias, cx)); }
            git::project_switched(&k.git, cx);
            if let Some(f) = files::view(cx) { f.update(cx, |f, cx| f.switched(&k.files, cx)); }
            if let Some(m) = media::view(cx) { m.update(cx, |m, cx| m.switched(&k.media, cx)); }
            // The project left keeps its terminals while it is kept (P2d).
            terms::sync(stores, cx);
        })
        .on_signed_in(|_, cx| { caps::forget(); if let Some(l) = wins::layer(cx) { l.update(cx, |l, cx| l.signed_in(cx)); } })
        .on_signed_out(|_, cx| {
            if let Some(l) = wins::layer(cx) { l.update(cx, |l, cx| l.keep_now(cx)); }
            terms::clear(cx);
        })
        // Bring changes back's "Open the folder" (the web's openPcPullPlace):
        // that folder in Files, in its project.
        .action("pull-open-folder", |stores, _, cx| {
            let d = wb::pull::dest(cx);
            if d.path.is_empty() { return; }
            let (s, path) = (stores.clone(), d.path.clone());
            let open = move |cx: &mut App| {
                s.nav.update(cx, |n, cx| n.show_tab("files", cx));
                let path = path.clone();
                cx.defer(move |cx| if let Some(f) = files::view(cx) { f.update(cx, |f, cx| f.load(Some(path), cx)); });
            };
            let here = stores.projects.read(cx).open.clone();
            if !d.project.is_empty() && d.project != here {
                if !stores.projects.read(cx).paths().iter().any(|(a, _)| *a == d.project) { return; }
                stores.projects.update(cx, |p, cx| p.pick(&d.project, cx));
                cx.defer(open);
            } else { open(cx); }
        })
        // A path clicked in a chat: in the file viewer (the web's openPathFromChat).
        // A worktree's Merge back (crundi_shell::wt_menu): the project's Git tab on the compare of its branch
        // with the worktree's, where Merge is (next-4.md E).
        .action("worktree-merge-back", |stores, window, cx| {
            let Some(m) = cx.try_global::<crundi_shell::wt_menu::MergeBack>() else { return };
            let (into, branch) = (m.2.clone(), m.1.clone());
            stores.nav.update(cx, |n, cx| n.show_tab("git", cx));
            let h = window.window_handle();
            cx.defer(move |cx| { let _ = h.update(cx, |_, window, cx| {
                git::ensure(window, cx);
                let Some(g) = git::current(cx) else { return };
                let repo = g.read(cx).repo.clone();
                g.update(cx, |g, cx| g.open_tool(&repo, git::tool::Show::Compare { from: into, to: branch }, window, cx));
            }); });
        })
        .action("open-path", |_, _, cx| {
            let p = cx.try_global::<crundi_shell::OpenPath>().map(|o| o.0.clone()).unwrap_or_default();
            // (In the chat's own project; "" is the open one.)
            let chat = cx.try_global::<crundi_shell::OpenPathChat>().map(|c| c.0.clone()).unwrap_or_default();
            let project = crundi_shell::project_of_chat(&chat, cx).unwrap_or_default();
            files::open_path(&project, &p, cx);
        })
        .test_ui(|stores, name, a, window, cx| test_ui(stores, name, a, window, cx))
        .state(|_, window, cx| state(window, cx));
    for k in ["git", "files", "media", "terminal"] {
        area = area.action(match k { "git" => "wb-chip:git", "files" => "wb-chip:files", "media" => "wb-chip:media", _ => "wb-chip:terminal" }, move |_, _, cx| chip(k, cx));
    }
    crundi_shell::register(cx, area);
}

/// What Git, Files and Media showed of each project left, while it is kept
/// (redesign-8-2.md 7.4; emptied when the project is let go), and the project
/// open before the switch.
#[derive(Clone)]
struct Kept {
    git: crundi_shell::keep::Kept<git::Shown>,
    files: crundi_shell::keep::Kept<files::Place>,
    media: crundi_shell::keep::Kept<(String, Vec<Value>)>,
    left: String,
}
impl Global for Kept {}

fn kept(cx: &mut App) -> Kept {
    if let Some(k) = cx.try_global::<Kept>() { return k.clone(); }
    // A kept project let go: its terminals go with it.
    crundi_shell::keep::on_release(cx, |p, cx| terms::release(p, cx));
    let k = Kept { git: crundi_shell::keep::Kept::new(cx), files: crundi_shell::keep::Kept::new(cx), media: crundi_shell::keep::Kept::new(cx), left: crundi_shell::project(cx) };
    cx.set_global(k.clone());
    k
}

/// The driver's actions ("workspace:<name>").
fn test_ui(stores: &crundi_shell::Stores, name: &str, a: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let s = |i: usize| a.get(i).cloned().unwrap_or_default();
    let ok = Some(json!({ "ok": true }));
    match name {
        "ping" => return Some(json!({ "ok": true, "area": "workspace" })),
        // The file the next picker answers with (the system's dialog can't be driven).
        "pick-next" => { crundi_core::driver::set_pick(Some(s(0).into())); return ok; }
        // An empty pane's chip, as clicked (git, files, media, terminal).
        "chip" => { chip(&s(0), cx); return ok; }
        // A launcher's Empty shell / Terminal: its pane key (else the first
        // launcher), mode shell | normal (the old "skip" is Terminal), and the
        // PC it runs on ("worker:<id>"; none: the launcher's Runs on).
        "launch" => {
            let key = if s(0).starts_with("pend:") { s(0) } else { wb::workbench(cx)?.update(cx, |w, _| w.keys().into_iter().find(|k| k.starts_with("pend:")))? };
            let kind = if s(1) == "shell" { wb::launcher::LaunchKind::Shell } else { wb::launcher::LaunchKind::Terminal };
            let mut l = wb::launcher::launch_of(&key, kind, cx).unwrap_or(wb::launcher::Launch { id: wb::PanelId { project: crundi_shell::project(cx), key: key.clone() }, kind, place: None, session: wb::launcher::LaunchSession::New });
            if !s(2).is_empty() { l.place = Some(s(2)); }
            terms::launch(&l, cx);
            return ok;
        }
        "open-path" => { files::open_path(&s(1), &s(0), cx); return ok; }
        "lb-close" => { if let Some(m) = media::on_screen(cx) { m.update(cx, |m, cx| if m.lb.is_some() { m.close_lightbox(cx) }); } return ok; }
        // A panel's Refresh in its pane head (git, files, media).
        "panel-refresh" => { let p = crundi_shell::project(cx); refresh(&format!("panel:{}", s(0)), &p, cx); return ok; }
        _ => {}
    }
    if name.starts_with("term-") { return terms::act(name, a, window, cx); }
    if let Some(op) = name.strip_prefix("git-") { return git::act(op, a, window, cx); }
    if let Some(op) = name.strip_prefix("files-") { return files::act(op, a, window, cx); }
    if let Some(op) = name.strip_prefix("media-") {
        let m = match media::on_screen(cx) { Some(m) => m, None => media::ensure(window, cx) };
        m.update(cx, |m, cx| match op {
            "upload" => m.upload(cx),
            "search" => m.set_search(&s(0), window, cx),
            "kind" => m.set_kind(&s(0), cx),
            "scope" => m.set_scope(&s(0), cx),
            "reload" => m.load(cx),
            "open" => m.open(&s(0), cx),
            "get" => m.get(&s(0), cx),
            "copy" => m.copy(&s(0), cx),
            "jump" => m.jump(&s(0), window, cx),
            "delete" => m.delete(&s(0), window, cx),
            _ => {}
        });
        return ok;
    }
    let _ = stores;
    wins::act(name, a, window, cx)
}

/// The area's part of the driver's state ("workspace").
fn state(window: &mut Window, cx: &mut App) -> Value {
    let vs = f32::from(window.viewport_size().width);
    json!({ "workspace": {
        "git": git::props(cx),
        "files": files::on_screen(cx).map(|f| f.read(cx).props(cx)).unwrap_or(json!({ "state": "loading", "rows": [] })),
        "media": media::on_screen(cx).map(|m| m.read(cx).props()).unwrap_or(json!({ "state": "loading", "cards": [] })),
        "wins": wins::props(cx),
        "terms": terms::props(cx),
        "copied": cx.try_global::<Copied>().map(|c| c.0.clone()).unwrap_or_default(),
        "menu": w::menu_props(cx),
        "pointerModal": w::modal_open(cx),
        "tip": w::tip::last_drawn(),
        "windowW": vs,
    } })
}
