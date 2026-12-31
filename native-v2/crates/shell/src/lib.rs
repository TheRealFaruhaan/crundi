//! The shell (ARCHITECTURE.md, AREAS.md): the stores every area shares
//! (`Stores`: the session, the projects, the top bar's data, where the
//! window is), the live hub, the areas' registry, and the window's views:
//! the Shell (layout only) with the TopBar, the Sidebar, the ProjectBar, each
//! tab's body and the drawer's place side by side as cached views, and the
//! SignIn view while signed out.

// What the server can do (3.2), read at sign-in and on every reconnect.
pub mod caps;
pub mod downloads;
pub mod gate;
pub use gate::{gate, Gate};
pub mod conn;
pub mod lifecycle;
// The jump list's data (Ctrl K).
pub mod jump;
// Projects kept live, and let go (3.3).
pub mod keep;
pub mod live_hub;
// Local mode (the all-in-one's own server): its state, client.json, its screens.
pub mod local;
pub mod local_ui;
pub mod nav;
// Somebody is there (the web's reportPresence).
pub mod presence;
// The project menu and the switcher.
pub mod project_menu;
pub mod projects;
// The projects sidebar (the rail).
mod rail;
// Cru's push-to-talk shortcut (ptt.json), ported for the Desktop area (additive).
pub mod ptt;
pub mod registry;
pub mod session;
mod signin;
mod signin_marks;
pub mod slots;
// The tabs (the project bar).
pub(crate) mod tabs;
// The top bar's leaves.
mod top;
// The top bar's fold by fit, for the pieces that fold (the chips, the meters, the connection).
pub use top::{flash_name, fold_saves, top_fit, top_fold, TopFit};
pub mod usage;
// Filled by P1b (docs/build/redesign-8.md section 10): the usage history,
// the project's icon, the notices.
pub mod icon_dlg;
pub mod notices;
pub mod usage_dlg;
mod usage_rows;
pub mod viewer;
mod views;
pub mod winctl;
// Worktrees under each project (next-4.md).
pub mod worktrees;
pub mod wt_menu;

pub use nav::Nav;
pub use projects::{Project, ProjectPicked, Projects};
pub use registry::{register, run_action, Area, TABS};
pub use session::{Session, SessionEvent, Step};
pub use slots::{cru_column_width, register_login_restore, register_tab_badge, register_top_item, set_cru_column, CruColumn};
pub use usage::Usage;
pub use views::{cru_room, shell, Drawer, Shell};

/// A toast from code that has no window at hand (a server call's answer):
/// in the window the act came from (`win::here`: `run` hands its answer back
/// as of it), else in the main window (windows spec 3.2, 3.10).
pub fn toast(cx: &mut App, text: impl Into<SharedString>, kind: crundi_widgets::Toast) {
    let text: SharedString = text.into();
    cx.defer(move |cx| {
        let Some(h) = crundi_widgets::win::here(cx) else { return };
        let _ = h.update(cx, move |_, window, cx| crundi_widgets::toast(window, cx, text, kind));
    });
}

/// The main window (windows spec 3.10): the one the app named when it opened
/// it (`crundi_widgets::set_main_window`), never "the first" or "the active"
/// one; with none named (the gallery, a test), the only window there is.
/// None while it is closed (× on Wayland, until Open).
pub fn main_window(cx: &App) -> Option<AnyWindowHandle> {
    crundi_widgets::win::window_of(crundi_widgets::win::Slot::Main, cx)
}

use crundi_core::api::{Api, ApiError, ApiResult};
use gpui::*;
use serde_json::Value;

/// The shared stores' handles, made once by the app and handed to every
/// area's `init` (ARCHITECTURE.md: handles, not lookups). Cheap to clone.
#[derive(Clone)]
pub struct Stores {
    pub session: Entity<Session>,
    pub projects: Entity<Projects>,
    pub usage: Entity<Usage>,
    pub nav: Entity<Nav>,
}

/// The handles for code that has no view to hold them (the driver, hooks
/// run from a server call's answer). Read in handlers only, never in render.
struct StoresHandle(Stores);
impl Global for StoresHandle {}

/// A path clicked in a chat, for the "open-path" action (the Files area
/// opens it in the file viewer, as the web's openPathFromChat).
pub struct OpenPath(pub String);
impl Global for OpenPath {}
/// The chat that path was clicked in: it opens in that chat's project, not
/// the one open now (W-C).
pub struct OpenPathChat(pub String);
impl Global for OpenPathChat {}
/// The folder of a chat (the event stream's list: a worktree's alias, else its project), if it is there.
pub fn project_of_chat(chat: &str, cx: &App) -> Option<String> {
    stores(cx).projects.read(cx).terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(chat))
        .map(crundi_core::worktrees::folder).filter(|x| !x.is_empty()).map(String::from)
}

/// Layers an area draws over the whole window (the Files area's file
/// windows), registered at init, before the window opens. Each is a cached
/// view placed over the signed-in tree; it draws nothing (and takes no
/// pointer) while it has nothing to show.
#[derive(Default)]
pub struct Overlays(pub Vec<AnyView>);
impl Global for Overlays {}
pub fn register_overlay(cx: &mut App, v: AnyView) { cx.default_global::<Overlays>().0.push(v); }
/// Layers drawn over the dialogs too (`modal`, `ask`): the web's kid screen,
/// PC lock and Cru panel sit above any open dialog (z-index 9000 and up
/// against the dialogs' 210), so a dialog left open never covers them (F212).
#[derive(Default)]
pub struct TopOverlays(pub Vec<AnyView>);
impl Global for TopOverlays {}
pub fn register_top_overlay(cx: &mut App, v: AnyView) { cx.default_global::<TopOverlays>().0.push(v); }
/// Layers a panel window of its own draws over its own layers too (windows
/// spec 3.10: Cru's ring and flash where the panel is). Each draws nothing
/// in a window it has nothing for.
#[derive(Default)]
pub struct WindowOverlays(pub Vec<AnyView>);
impl Global for WindowOverlays {}
pub fn register_window_overlay(cx: &mut App, v: AnyView) { cx.default_global::<WindowOverlays>().0.push(v); }
pub fn window_overlays(cx: &App) -> Vec<AnyView> { cx.try_global::<WindowOverlays>().map(|o| o.0.clone()).unwrap_or_default() }

/// What Cru's mark in the top bar shows (Desktop sets it, `set_cru_mark`):
/// Cru live (listening, thinking, talking) and its unread reports. An
/// entity the TopBar observes: it redraws only when this changed.
#[derive(Clone, Default, PartialEq)]
pub struct CruMark { pub live: bool, pub unread: i64, pub float: bool }
struct CruMarkHandle(Entity<CruMark>);
impl Global for CruMarkHandle {}
pub fn cru_mark(cx: &mut App) -> Entity<CruMark> {
    if let Some(h) = cx.try_global::<CruMarkHandle>() { return h.0.clone(); }
    let e = cx.new(|_| CruMark::default());
    cx.set_global(CruMarkHandle(e.clone()));
    e
}
/// Cru floating from the mark (the web's is-float: a 1 px ring on it).
pub fn set_cru_float(cx: &mut App, float: bool) {
    let e = cru_mark(cx);
    if e.read(cx).float != float { e.update(cx, |x, cx| { x.float = float; cx.notify(); }); }
}
pub fn set_cru_mark(cx: &mut App, live: bool, unread: i64) {
    let e = cru_mark(cx);
    let m = CruMark { live, unread, float: e.read(cx).float };
    if *e.read(cx) != m { e.update(cx, |x, cx| { *x = m; cx.notify(); }); }
}

/// The sidebar's Inbox button (the web's ibxBadge; Desktop sets it,
/// `set_inbox_badge`): hidden where the server has no Inbox, its unread
/// count. An entity the Sidebar observes: it redraws only when this changed.
#[derive(Clone, PartialEq)]
pub struct InboxBadge { pub supported: bool, pub unread: i64 }
impl Default for InboxBadge { fn default() -> Self { InboxBadge { supported: true, unread: 0 } } }
struct InboxBadgeHandle(Entity<InboxBadge>);
impl Global for InboxBadgeHandle {}
pub fn inbox_badge(cx: &mut App) -> Entity<InboxBadge> {
    if let Some(h) = cx.try_global::<InboxBadgeHandle>() { return h.0.clone(); }
    let e = cx.new(|_| InboxBadge::default());
    cx.set_global(InboxBadgeHandle(e.clone()));
    e
}
pub fn set_inbox_badge(cx: &mut App, supported: bool, unread: i64) {
    let b = InboxBadge { supported, unread };
    let e = inbox_badge(cx);
    if *e.read(cx) != b { e.update(cx, |x, cx| { *x = b; cx.notify(); }); }
}

/// Escape that nothing else took, from anywhere in the window (the web's
/// escAnywhere): what closes on it says so (Desktop's floating Cru). Not
/// while a field is being typed in or a menu or dialog is open (views.rs).
struct EscAnywhere(std::rc::Rc<dyn Fn(&mut Window, &mut App) -> bool>);
impl Global for EscAnywhere {}
pub fn set_esc_anywhere(cx: &mut App, f: impl Fn(&mut Window, &mut App) -> bool + 'static) { cx.set_global(EscAnywhere(std::rc::Rc::new(f))); }
pub(crate) fn esc_anywhere(window: &mut Window, cx: &mut App) -> bool {
    let Some(f) = cx.try_global::<EscAnywhere>().map(|e| e.0.clone()) else { return false };
    f(window, cx)
}

/// Where Cru's mark was last painted (Cru's screen opens under it, at its
/// right, as the web's anchor). Set in the top bar's paint; read in handlers.
#[derive(Clone, Copy)]
struct CruAnchor(Bounds<Pixels>);
impl Global for CruAnchor {}
pub fn cru_anchor(cx: &App) -> Option<Bounds<Pixels>> { cx.try_global::<CruAnchor>().map(|a| a.0) }
pub(crate) fn set_cru_anchor(cx: &mut App, b: Bounds<Pixels>) { if cru_anchor(cx) != Some(b) { cx.set_global(CruAnchor(b)); } }

/// The server step over the signed-in app (the tray's "Server…", Electron's
/// showServerScreen; F131), its box holding the saved address; `false` goes
/// back to the app (its Cancel). Signed out, it is the sign-in's server step.
pub fn show_server_screen(on: bool, window: &mut Window, cx: &mut App) {
    if on { if let Some(sh) = views::shell(cx) { let si = sh.read(cx).sign_in.clone(); si.update(cx, |v, cx| v.fill_server(window, cx)); } }
    let s = stores(cx);
    s.session.update(cx, |x, cx| x.show_server_over(on, cx));
}

/// The stores (after `init`).
pub fn stores(cx: &App) -> Stores { cx.global::<StoresHandle>().0.clone() }

/// The stores, if `init` ran (a hook that may run in a headless test).
pub fn try_stores(cx: &App) -> Option<Stores> { cx.try_global::<StoresHandle>().map(|h| h.0.clone()) }

/// The window's ×, and the system's close (Alt+F4, the taskbar's Close): an
/// area's "window-close" action decides (the Desktop area's tray: hide to it,
/// as Electron's mainWindow 'close'; kept while the kid screen is locked);
/// with nobody to decide, the app quits (F113).
pub fn close_window(window: &mut Window, cx: &mut App) {
    let s = stores(cx);
    if !registry::run_action(&s, "window-close", window, cx) { session::quit(cx) }
}

/// The API of the signed-in server (None when signed out).
pub fn api(cx: &App) -> Option<Api> { cx.try_global::<StoresHandle>().and_then(|h| h.0.session.read(cx).api.clone()) }

/// A tab a collaborator has no route to (the shell's one list, tabs.rs
/// COLLAB_HIDDEN_TABS): the workbench hides the panels of those tabs too.
pub fn collab_hidden(tab: &str) -> bool { tabs::COLLAB_HIDDEN_TABS.contains(&tab) }

/// Whether the one signed in is a collaborator.
pub fn collaborator(cx: &App) -> bool { cx.try_global::<StoresHandle>().is_some_and(|h| h.0.projects.read(cx).collaborator()) }

/// The open project's alias ("" for none).
pub fn project(cx: &App) -> String { cx.try_global::<StoresHandle>().map(|h| h.0.projects.read(cx).open.clone()).unwrap_or_default() }

/// The alias of what belongs to the project, not the folder (Kanban, mind map, notes, media, schedules, secrets,
/// widgets, factories, the system prompt): the open project's, and a worktree's project's (next-4.md A).
pub fn home(cx: &App) -> String { cx.try_global::<StoresHandle>().map(|h| h.0.projects.read(cx).open_parent().to_string()).unwrap_or_default() }

/// Hold a chat's stream on /ws (its history now, then its events): every
/// holder keeps its guard, and the last one dropped unsubscribes (3.3). The
/// chat's project (from the event stream's list) puts it first after a
/// reconnect when that project is open.
pub fn subscribe(cx: &App, id: &str) -> crundi_core::live::Held {
    let Some(h) = cx.try_global::<StoresHandle>() else { return crundi_core::live::Held::none() };
    let Some(l) = h.0.session.read(cx).live() else { return crundi_core::live::Held::none() };
    let p = h.0.projects.read(cx);
    let project = p.terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id)).map(crundi_core::worktrees::folder).unwrap_or("");
    l.hold(id, project)
}
/// Ask for a held chat's history again (a chat resumed elsewhere: the
/// server replaces the subscription it has).
pub fn resubscribe(cx: &App, id: &str) { if let Some(l) = cx.try_global::<StoresHandle>().and_then(|h| h.0.session.read(cx).live()) { l.resend(id); } }
/// Send a message on /ws (subscribe-style; not resent after a reconnect).
pub fn ws_send(cx: &App, msg: &Value) { if let Some(l) = cx.try_global::<StoresHandle>().and_then(|h| h.0.session.read(cx).live()) { l.send(msg); } }

/// A server call off the UI thread; `done` runs on it with the answer. An
/// ended sign-in signs out (and `done` is not called); a 404 reads "Not
/// supported by this server".
pub fn call(cx: &mut App, work: impl FnOnce(&Api) -> ApiResult + Send + 'static, done: impl FnOnce(Result<Value, String>, &mut App) + 'static) {
    let Some(api) = api(cx) else { return };
    run(cx, move || work(&api), move |r, cx| match r {
        Err(ApiError::SignedOut) => { let s = stores(cx); s.session.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx)); }
        Err(e) => done(Err(e.to_string()), cx),
        Ok(v) => done(Ok(v), cx),
    });
}

/// Blocking work off the UI thread, then `done` on it.
pub fn run<T: Send + 'static>(cx: &mut App, work: impl FnOnce() -> T + Send + 'static, done: impl FnOnce(T, &mut App) + 'static) {
    // (The answer comes back as of the window the work was started from, GPUI
    // patch (k): a toast or a dialog it brings goes there, a panel window too.)
    let from = cx.crundi_window_now();
    let task = cx.background_spawn(async move { work() });
    cx.spawn(async move |cx: &mut AsyncApp| {
        let r = task.await;
        let _ = cx.update(|cx| cx.crundi_as_of(from, |cx| done(r, cx)));
    }).detach();
}

/// Make the stores and wire them (called once by the app, before the areas'
/// init): sign-in and sign-out start and stop the live hub, load the
/// projects and the top bar's data, and tell the areas; a project picked
/// tells the areas once the update is over.
pub fn init(cx: &mut App) -> Stores {
    let stores = Stores {
        session: cx.new(|_| Session::default()),
        projects: cx.new(|_| Projects::default()),
        usage: cx.new(|_| Usage::default()),
        nav: cx.new(|_| Nav { folded: !nav::kept_names(), ..Nav::default() }),
    };
    cx.set_global(StoresHandle(stores.clone()));
    let s = stores.clone();
    cx.subscribe(&stores.session, move |_, e: &SessionEvent, cx| match e {
        SessionEvent::SignedIn => {
            // The live link's channel: one hub per session.
            if let Some(rx) = s.session.update(cx, |x, _| x.take_events()) {
                let hub = live_hub::run(s.clone(), rx, cx);
                cx.set_global(Hub(Some(hub)));
            }
            for a in registry::list(cx) { if let Some(f) = &a.on_signed_in { f(&s, cx); } }
            // This device's network as it is now (then P2a's signal, live_hub).
            if let Some(off) = s.session.read(cx).live().map(|l| l.offline()) { conn::conn(cx).update(cx, |c, cx| c.set_offline(off, cx)); }
            load_projects(&s, cx);
            // The project mode: in "single" a project cannot be removed (it is a folder).
            call(cx, |api| api.get("/api/projects/config"), {
                let s = s.clone();
                move |r, cx| { let m = r.ok().and_then(|v| v.get("mode").and_then(|m| m.as_str()).map(String::from)).unwrap_or_else(|| "multi".into()); s.projects.update(cx, |p, cx| p.set_mode(&m, cx)); }
            });
            call(cx, |api| api.get("/api/usage/latest").or_else(|_| api.get("/api/usage")), {
                let s = s.clone();
                move |r, cx| if let Ok(u) = r { s.usage.update(cx, |x, cx| x.set_usage(u, cx)); }
            });
            load_status(s.clone(), cx);
            // What the server can do (3.2).
            caps::load(cx);
            // The Docker tab only where Docker is installed (the web's
            // checkDockerPresence: one call per sign-in; shown until it answers).
            call(cx, |api| api.get("/api/docker/status"), {
                let s = s.clone();
                move |r, cx| if let Ok(v) = r { let on = v.get("installed").and_then(|i| i.as_bool()).unwrap_or(false); s.nav.update(cx, |n, cx| n.set_docker(on, cx)); }
            });
        }
        SessionEvent::SignedOut => {
            cx.set_global(Hub(None));
            caps::clear(cx);
            keep::release_all(cx);
            let c = conn::conn(cx);
            c.update(cx, |c, cx| c.reset(cx));
            s.projects.update(cx, |p, cx| p.clear(cx));
            worktrees::reset(cx);
            s.usage.update(cx, |u, cx| u.clear(cx));
            for a in registry::list(cx) { if let Some(f) = &a.on_signed_out { f(&s, cx); } }
        }
        SessionEvent::ServerScreen => {}
    }).detach();
    // The connection badge and line follow the live link.
    let c = conn::conn(cx);
    cx.observe(&stores.session, move |s, cx| { let on = s.read(cx).online; c.update(cx, |c, cx| c.link(on, cx)); presence::set_online(on, cx); caps::link(cx, on); }).detach();
    // The meters' usage history ("open-usage"), and its driver hooks.
    usage_dlg::init(cx);
    // The driver's look at the shell's own parts, and its sign-in actions.
    register(cx, Area::new("shell")
        .state(|stores, _, cx| views::driver_state(stores, cx))
        .test_ui(|stores, name, args, window, cx| {
            let a = |i: usize| args.get(i).cloned().unwrap_or_default();
            let session = stores.session.clone();
            match name {
                "signin-collab" => session.update(cx, |s, cx| s.show_collab(a(0) != "false", cx)),
                "sign-in-collab" => session.update(cx, |s, cx| s.sign_in_collab(&a(0), &a(1), cx)),
                "set-up-password" => session.update(cx, |s, cx| s.set_up_password(&a(0), cx)),
                "finish-enrol" => session.update(cx, |s, cx| s.finish_enrol(cx)),
                "login-restore" => match slots::restore(cx) { Some((_, open, _)) => { let b = session.read(cx).signin_base(); open(cx, &b) } None => return Some(serde_json::json!({ "ok": false, "error": "no restore registered" })) },
                // The link as a dropped connection would leave it (the badge's timers run as for real).
                "server-screen" => show_server_screen(a(0) != "false", window, cx),
                "server-screen-save" => session.update(cx, |s, cx| s.save_server_over(&a(0), cx)),
                // The server screen's choice in the all-in-one (a press on its radio).
                "server-mode" => { let si = views::shell(cx)?.read(cx).sign_in.clone(); si.update(cx, |v, cx| v.set_srv_remote(a(0) == "remote", cx)) }
                // The pages before the app, as a person types and presses (signin.rs, test/around.mjs).
                n if n.starts_with("ar-") => { let si = views::shell(cx)?.read(cx).sign_in.clone(); return Some(si.update(cx, |v, cx| v.driver(n, &args, window, cx))); }
                // Local mode's screens: a press on their buttons and links (index.html).
                n if n.starts_with("setup-") || n.starts_with("local-") => {
                    let si = views::shell(cx)?.read(cx).sign_in.clone();
                    let ls = si.read(cx).local_screen.clone();
                    let h = local::hooks(cx);
                    match n {
                        "setup-next" => ls.update(cx, |v, cx| v.next(window, cx)),
                        "setup-back" => ls.update(cx, |v, cx| v.back(cx)),
                        "setup-skip" => ls.update(cx, |v, cx| v.skip(window, cx)),
                        "setup-restore" => ls.update(cx, |v, cx| v.save(true, window, cx)),
                        "setup-mode" => ls.update(cx, |v, cx| v.set_single(a(0) != "multi", cx)),
                        // A click into the step's box (the keys go there).
                        "setup-focus" => ls.update(cx, |v, cx| v.focus_box(cx)),
                        "setup-auto-update" => ls.update(cx, |v, cx| v.set_checks(Some(a(0) != "false"), None, cx)),
                        "setup-auto-launch" => ls.update(cx, |v, cx| v.set_checks(None, Some(a(0) != "false"), cx)),
                        "local-start" => if let Some(h) = h { (h.start)() },
                        "local-stop" => if let Some(h) = h { (h.stop)() },
                        "local-restart" => if let Some(h) = h { (h.restart)() },
                        _ => return None,
                    }
                }
                "conn-link" => { let c = conn::conn(cx); c.update(cx, |c, cx| c.link(a(0) == "true", cx)) }
                // This device's network, as P2a's signal would say it.
                // Usage asked again, as a sign-in asks it (the shots' scenes).
                "usage-refresh" => { let s = stores.clone(); call(cx, |api| api.get("/api/usage/latest").or_else(|_| api.get("/api/usage")), move |r, cx| if let Ok(u) = r { s.usage.update(cx, |x, cx| x.set_usage(u, cx)); }); }
                // A usage sample, as the server's `usage` event brings it.
                "usage-sample" => { let v: Value = serde_json::from_str(&a(0)).unwrap_or(Value::Null); stores.usage.update(cx, |u, cx| u.set_usage(v, cx)) }
                "conn-pop" => conn::open_pop_at_badge(point(px(1200.), T_TOP), cx),
                "conn-offline" => { let c = conn::conn(cx); c.update(cx, |c, cx| c.set_offline(a(0) == "true", cx)) }
                // The jump list's model (its view draws it): open or close, type, Up/Down, Enter.
                "rail-names" => stores.nav.update(cx, |n, cx| n.set_names(a(0) == "true", cx)),
                "jump" => jump::toggle(stores, cx),
                "jump-query" => { let j = jump::jump(cx); j.update(cx, |j, cx| j.set_query(&a(0), cx)) }
                "jump-step" => { let d = a(0).parse().unwrap_or(1); let j = jump::jump(cx); j.update(cx, |j, cx| j.step(d, cx)) }
                "jump-enter" => { let j = jump::jump(cx); if let Some(it) = j.update(cx, |j, cx| j.choose(cx)) { jump::go(stores, &it, window, cx); } }
                "jump-close" => { let j = jump::jump(cx); j.update(cx, |j, cx| j.close(cx)) }
                "remove-project" => project_menu::remove(stores, &a(0), window, cx),
                // The project's menu as a right-click on its rail item opens it, and the switcher (Project ▾).
                "project-menu" => project_menu::open_for(stores, &a(0), crundi_widgets::Placement::At(point(px(240.), px(120.))), cx),
                // The switcher as a press on Project ▾ opens it.
                "switcher" => views::open_switcher(cx),
                "tab-more" => views::open_more(cx),
                // The handshake asked again, as a reconnect asks it (the shots' scenes).
                "caps-refresh" => caps::load(cx),
                // Icon…: open it for a project, and its presses.
                n if n.starts_with("icon-") => return icon_dlg::driver(n, &args, window, cx),
                "name-flash" => top::flash_name(a(0), cx),
                _ => return None,
            }
            Some(serde_json::json!({ "ok": true }))
        }));
    // The tab bar's scope follows whether a project is open.
    let s = stores.clone();
    let mut was: Option<bool> = None;
    cx.observe(&stores.projects, move |p, cx| {
        let open = !p.read(cx).open.is_empty();
        if was != Some(open) { let closed = was == Some(true); was = Some(open); s.nav.update(cx, |n, cx| n.sync_scope(open, closed, cx)); }
    }).detach();
    let s = stores.clone();
    cx.subscribe(&stores.projects, move |_, e: &ProjectPicked, cx| {
        let (alias, s) = (e.0.clone(), s.clone());
        presence::set_project(&alias, cx);
        keep::set_open(cx, if alias.is_empty() { vec![] } else { vec![alias.clone()] });
        cx.defer(move |cx| for a in registry::list(cx) { if let Some(f) = &a.on_project { f(&s, &alias, cx); } });
    }).detach();
    stores
}

/// Under the top bar (the switcher opens there).
const T_TOP: Pixels = crundi_theme::T::TOPBAR_H;

/// The live hub's task (dropped on sign-out: the hub stops).
struct Hub(#[allow(dead_code)] Option<Task<()>>);
impl Global for Hub {}

/// The projects, then the one to show (the saved one, else the first).
pub fn load_projects(stores: &Stores, cx: &mut App) {
    let s = stores.clone();
    call(cx, |api| api.get("/api/projects"), move |r, cx| {
        let list = r.ok().and_then(|v| v.as_array().cloned().or_else(|| v.get("projects").and_then(|p| p.as_array()).cloned())).unwrap_or_default();
        let want = s.session.read(cx).want_project.clone();
        s.projects.update(cx, |p, cx| p.set_projects(list, cx));
        // A worktree open when the client closed opens again in its project (next-4.md E), decided once the server's
        // capabilities are known (F74: /api/projects often answers before the handshake).
        let home = crundi_core::store::load().project_home;
        let decide = { let s = s.clone(); move |cx: &mut App| {
            let has_home = s.projects.read(cx).list.iter().any(|x| x.alias == home);
            let on = if caps::failed(cx) { Some(false) } else { caps::has(cx, crundi_core::worktrees::CAP).map(|c| c && !collaborator(cx)) };
            match reopen(&want, &home, has_home, on) {
                Reopen::Wait => return false,
                Reopen::Worktree => s.projects.update(cx, |p, cx| p.pick_worktree(&want, &home, cx)),
                Reopen::Project(a) => s.projects.update(cx, |p, cx| {
                    let pick = p.list.iter().find(|x| x.alias == a).or_else(|| p.list.first()).map(|x| x.alias.clone());
                    if let Some(a) = pick { p.pick(&a, cx); }
                }),
            }
            // No project to open: the tab bar's global scope, on Info.
            if s.projects.read(cx).open.is_empty() { s.nav.update(cx, |n, cx| n.sync_scope(false, true, cx)); }
            true
        } };
        if decide(cx) { return; }
        // Not known yet: decided when the handshake answers (or fails), unless a project was picked meanwhile.
        let done = std::rc::Rc::new(std::cell::Cell::new(false));
        let s2 = s.clone();
        let caps = caps::entity(cx);
        cx.observe(&caps, move |_, cx| {
            if done.get() { return; }
            if !s2.projects.read(cx).open.is_empty() { done.set(true); return; }
            if decide(cx) { done.set(true); }
        }).detach();
    });
}

/// What opens at sign-in (F74).
#[derive(Debug, PartialEq, Eq)]
pub enum Reopen {
    /// The server's capabilities are not known yet: wait for them.
    Wait,
    /// The worktree kept open (`want` in `home`).
    Worktree,
    /// A project: the one kept (the worktree's project when one was kept), else the first.
    Project(String),
}

/// The worktree `want` kept open in its project `home` opens again only where worktrees are on (`on`: the
/// capability and the owner; None while the handshake is out) and its project is listed: an older server is never
/// sent an @ alias. One gone since is found by its list, read for the top bar, and its project opens then.
pub fn reopen(want: &str, home: &str, has_home: bool, on: Option<bool>) -> Reopen {
    if home.is_empty() || want.is_empty() { return Reopen::Project(want.to_string()); }
    match on {
        None => Reopen::Wait,
        Some(true) if has_home => Reopen::Worktree,
        _ => Reopen::Project(home.to_string()),
    }
}

/// The Telegram bot's status for the top bar (GET /api/status), then again
/// every 15 s while signed in (the web's updateTgBadge).
fn load_status(s: Stores, cx: &mut App) {
    call(cx, |api| api.get("/api/status"), move |r, cx| {
        if let Ok(d) = r {
            let configured = d.get("botConfigured").and_then(|v| v.as_bool()).unwrap_or(true);
            let connected = d.get("botConnected").and_then(|v| v.as_bool()).unwrap_or(false);
            let name = d.get("botUsername").and_then(|v| v.as_str()).unwrap_or("").to_string();
            s.usage.update(cx, |u, cx| u.set_tg((configured, connected, name), cx));
        }
        let t = cx.background_executor().timer(std::time::Duration::from_secs(15));
        cx.spawn(async move |cx: &mut AsyncApp| { t.await; let _ = cx.update(|cx| if s.session.read(cx).signed_in() { load_status(s, cx) }); }).detach();
    });
}

#[cfg(test)]
mod reopen_tests {
    use super::{reopen, Reopen};

    /// F74: a worktree kept open opens again once the server is known to have worktrees; while the handshake is out it
    /// waits (before, it took "not known" for "no" and opened the project); never on a server without them.
    #[test]
    fn a_kept_worktree_waits_for_the_capability() {
        let (want, home) = ("trees@login-page-3ca312", "trees");
        assert_eq!(reopen(want, home, true, None), Reopen::Wait);
        assert_eq!(reopen(want, home, true, Some(true)), Reopen::Worktree);
        assert_eq!(reopen(want, home, true, Some(false)), Reopen::Project("trees".into()), "an older server, or a collaborator");
        assert_eq!(reopen(want, home, false, Some(true)), Reopen::Project("trees".into()), "its project gone: the first then");
        assert_eq!(reopen("trees-quiet", "", true, None), Reopen::Project("trees-quiet".into()), "a project waits for nothing");
    }
}
