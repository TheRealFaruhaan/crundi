//! The desktop area (AREAS.md): the browser drawer (beside the whole project
//! area, below the top bar, as the PC client's app/vendor/crundi-browser-drawer.js)
//! on the webview crate's pages, the native host's full browser protocol
//! (the server's browser_* tools drive this client's pages), the Browsers
//! tab, notifications and the tray, the Inbox, saved
//! passwords, the homepool node and Cru.
//!
//! - `drawer`: tabs per project, the address bar, devices, networks,
//!   annotating, history, clearing, sleep (the Slint client's logic);
//! - `ui`: the drawer's view;
//! - `host`: the native host (the Slint client's src/server.rs);
//! - `marks`, `pointer`: a chat's marks and pointer on a page;
//! - `rules`: the pure rules, unit-tested;
//! - `ctx`: what the logic reads of the window and asks of it.
//!
//! **How it runs (ARCHITECTURE.md rules 1, 2, 6).** The logic is native-gpui's
//! (the Slint client's before it): plain state on the UI thread, no GPUI.
//! Nothing polls. Whatever has work for it (the browser host's frames and
//! events, the native host's requests, a deferred call, a timer, an effect
//! asked through `ctx`, a microphone's thread) wakes the area's pump task
//! (`crundi_webview::wake`), which runs `pump` at most once a frame and then
//! sleeps until the next wake or the next deadline (`next_due`). The views
//! render from their own copies, taken in the pump when the logic said
//! something changed (`ctx::dirty`, a panel's `changed`), and notify
//! themselves only when their copy moved. A page's new frame notifies its
//! `PageView` alone.
mod browsers;
mod ctx;
mod cru;
mod cru_blocks;
mod cru_bar;
mod cru_dock;
mod cru_field;
mod cru_frame;
mod cru_kid;
mod cru_kid_ui;
mod cru_mic;
mod cru_news;
mod cru_screen;
mod cru_ui;
mod downloads;
pub mod cru_spot;
pub mod homepool;
pub mod drawer;
mod host;
mod hosts;
mod hotkeys;
mod hpdrawer;
mod idle;
mod kid_card;
mod inbox;
mod kidlock;
// Local mode, the edition, the setup wizard, Electron's settings taken over, this PC as a worker.
pub mod local;
mod inbox_ui;
mod notify;
mod marks;
mod page_wake;
mod passwords;
mod panels;
mod pclock;
mod pointer;
mod pwstore;
mod rpa;
pub mod rules;
mod sizes;
mod tray;
pub mod updater;
mod ui;
pub mod wake;

use crundi_shell::{Area, Drawer, Stores};
use crundi_core::live::Event;
use crundi_webview as web;
use crundi_widgets as w;
use futures::StreamExt as _;
use gpui::*;
use serde_json::{json, Value};
use std::{cell::RefCell, time::{Duration, Instant}};

pub use ui::BrowserDrawer;
thread_local! { static TEST_MENU_PICK: std::cell::RefCell<String> = const { std::cell::RefCell::new(String::new()) }; }

/// The area's views (handles only, set once when the window opens).
#[derive(Clone)]
pub struct Views {
    pub drawer: Entity<BrowserDrawer>,
    pub browsers: Entity<browsers::BrowsersPage>,
    pub inbox: Entity<inbox_ui::InboxPage>,
    pub cru: Entity<cru_ui::CruScreen>,
    pub lock: Entity<pclock::PcLockScreen>,
}
struct ViewsHandle(Views);
/// Cru's screen, made at init (an overlay: registered before the Shell is made).
struct CruView(Entity<cru_ui::CruScreen>, Entity<pclock::PcLockScreen>);
impl Global for CruView {}

actions!(crundi_desktop, [LockVisible, LockFull]);

/// Opens the window again with these bounds (the app's: Wayland's hide closes it).
type Reopen = std::rc::Rc<dyn Fn(Bounds<Pixels>, &mut App)>;
struct ReopenHook(Reopen);
impl Global for ReopenHook {}
/// The app gives the way to open its window again (the × on Wayland closes it, F127).
pub fn set_reopen(cx: &mut App, f: impl Fn(Bounds<Pixels>, &mut App) + 'static) { cx.set_global(ReopenHook(std::rc::Rc::new(f))); }
impl Global for ViewsHandle {}
fn views(cx: &App) -> Option<Views> { cx.try_global::<ViewsHandle>().map(|v| v.0.clone()) }

/// The pump's channel's sending half (`crundi_webview::wake` sends on it).
static WAKE: std::sync::OnceLock<futures::channel::mpsc::UnboundedSender<()>> = std::sync::OnceLock::new();

thread_local! {
    /// The microphone a test took (mic-take): kept until it gives it back.
    static TEST_MIC: std::cell::RefCell<Option<crundi_core::voiceio::mic::Hold>> = const { std::cell::RefCell::new(None) };
}

/// A file dialog of Cru's live page: none while the PC is locked or in kid mode (then or by the time it is
/// answered); else the system's, as a page's own (the driver's pick first).
fn cru_files(a: web::frames::FilesAsked) {
    let shut = || pclock::on() || cru_kid::on();
    if shut() { return web::frames::files_chosen(&a.key, a.req, vec![]); }
    let (key, req) = (a.key.clone(), a.req);
    ctx::bg(move |_| {
        if let Some(p) = crundi_core::driver::take_pick() { return vec![p]; }
        let exts: Vec<String> = a.accept.iter().filter_map(|t| t.strip_prefix('.')).map(str::to_string).collect();
        let mut d = rfd::FileDialog::new();
        if !a.title.is_empty() { d = d.set_title(&a.title); }
        if !exts.is_empty() { d = d.add_filter("", &exts); }
        let start = std::path::Path::new(&a.path);
        match a.mode {
            1 => d.pick_files().unwrap_or_default(),
            2 => d.pick_folder().into_iter().collect(),
            3 => { if let Some(n) = start.file_name() { d = d.set_file_name(n.to_string_lossy()); } d.save_file().into_iter().collect() }
            _ => d.pick_file().into_iter().collect(),
        }
    }, move |paths: Vec<std::path::PathBuf>| {
        let paths = if shut() { vec![] } else { paths.into_iter().map(|p| p.to_string_lossy().into_owned()).collect() };
        web::frames::files_chosen(&key, req, paths);
    });
}

/// Register the area (before the window opens): its tabs, the shell's
/// actions, the live events it hears, the driver's actions and state.
pub fn init(cx: &mut App) {
    // Leaving asks in the window: shown first if it is hidden to the tray,
    // opened again if it was closed to it (B12).
    crundi_shell::session::set_window_opener(cx, |cx| if ctx::closed().is_some() { reopen(cx) } else if ctx::hidden() { ctx::raise() });
    // Escape after a press on the page closes floating Cru, as the web's.
    crundi_shell::set_esc_anywhere(cx, |_, _| cru::esc_anywhere());
    // Cru's live page: its file dialogs are ours, and it opens no window and no dialog while the PC is locked or in kid mode.
    web::frames::set_rule(web::frames::Rule { asks: |k| k == cru_screen::FRAME, held: |k| k == cru_screen::FRAME && (pclock::on() || cru_kid::on()), files: cru_files });
    // What a crash left switched off on the desktop (the kid lock's) comes back.
    kidlock::restore_left_over();
    // The kid screen and the PC lock: nobody is there (the shell's presence report).
    crundi_shell::presence::register_away(cx, |_| cru_kid::on() || pclock::on());
    // Under the kid screen nobody can press the start-up screen's Try again: the saved login is asked again by itself.
    crundi_shell::session::retry_while(|_| cru_kid::on());
    // The server is told this is the PC app, at this build's version (D11).
    crundi_core::api::set_version(&crundi_shell::lifecycle::version());
    // Electron's settings taken over (once) before anything reads its own;
    // the edition, local mode and its server; the worker.
    local::init(cx);
    web::engine::set_hooks(web::Hooks {
        changed: |i| drawer::panel_changed(i),
        visited: |i, u| { drawer::visited(i, u); if let Some(t) = drawer::tab_of_panel(i) { passwords::visited(&t.id, u); } },
        popup: |i, u| drawer::popup(i, u),
        load_failed,
        annotating: || drawer::with(|d| d.annotating),
        ask_note: |i, n| drawer::ask_note(i, n),
        console: passwords::console,
        reload: drawer::reload_panel,
        download: downloads::asked,
        downloaded: downloads::ended,
    });
    // The browser host stays while the drawer is open, even with no page.
    web::set_keep_alive(|| drawer::with(|d| d.open));
    web::net::set_link(host::send_binary, || host::features().iter().any(|f| f == "net-tunnel"));
    crundi_core::host::set(Box::new(host::Host));
    let (tx, rx) = futures::channel::mpsc::unbounded::<()>();
    let _ = WAKE.set(tx);
    web::set_waker(|| { if let Some(t) = WAKE.get() { let _ = t.unbounded_send(()); } });
    PUMP_RX.with(|r| *r.borrow_mut() = Some(rx));
    // The pages' frames: a task of their own, not the pump (page_wake.rs).
    page_wake::init();
    passwords::init();
    hosts::init(cx);
    drawer::init();
    homepool::init();
    crundi_operations::homepool::set_node_host(cx, std::rc::Rc::new(homepool::Host));
    wake::init();
    // The client's one microphone changed hands (Cru, a chat, a widget): the wake word looks again.
    crundi_core::voiceio::mic::on_change(|| ctx::main_thread(wake::resume));
    // Settings › Voice assistant › On this device: "Hey Cru" on this PC (F129).
    crundi_operations::register_settings_part(cx, "voice-device", wake::settings_part);
    crundi_operations::register_settings_busy(cx, "voice-device", |_| wake::training());
    // Widgets in a chat (the chat crate does not depend on Operations): the
    // card under a widget_open whose slot is inline, the dock above or beside
    // the chat, and a change of the widgets' store to draw them again.
    crundi_chat::widgets::on_widgets(cx, crundi_chat::widgets::Hooks {
        is_inline: std::rc::Rc::new(crundi_operations::panels::is_inline_card),
        inline: std::rc::Rc::new(crundi_operations::panels::inline_card),
        dock: std::rc::Rc::new(crundi_operations::panels::dock),
        beside: std::rc::Rc::new(crundi_operations::panels::dock_beside),
        side_width: std::rc::Rc::new(crundi_operations::panels::dock_side_width),
    });
    crundi_operations::on_widgets_change(cx, crundi_chat::widgets::changed);
    // Settings › Claude › New chats (the chat crate's rows, 9.8).
    crundi_operations::register_settings_part(cx, "chats", crundi_chat::settings::part);
    // Settings › This PC as a worker (the PC client only).
    crundi_operations::register_settings_part(cx, "pc-worker", local::worker_part);
    // Settings › PIN and PC lock: which keys lock this PC.
    crundi_operations::register_settings_part(cx, "pin-keys", hotkeys::settings_part);
    tray::start(false);
    // The app's own updates (8 s after launch, then daily) and the lock's system-wide keys.
    updater::start();
    hotkeys::start();
    // A second launch shows this copy's window (second-instance).
    crundi_shell::lifecycle::on_second_instance(|| tray::test_pick("open"));
    // Cru's screen: a layer over the window (the shell reads its overlays when it makes the Shell,
    // before the window's views are made); its typing box comes with the window (init_window).
    // The PC lock's screen under Cru's ("Hey Cru" works while locked).
    let lock_view = cx.new(pclock::PcLockScreen::new);
    crundi_shell::register_top_overlay(cx, lock_view.clone().into());
    // Floating she is this layer; docked the shell's column draws the same screen (cru_dock.rs).
    let cru_view = cx.new(cru_ui::CruScreen::new);
    let cru_layer = { let v = cru_view.clone(); cx.new(|_| cru_dock::CruLayer(v)) };
    crundi_shell::register_top_overlay(cx, cru_layer.clone().into());
    cru_dock::set_layer(cx, cru_layer);
    cru::load_dock_prefs();
    cx.set_global(CruView(cru_view, lock_view));
    // Cru's ring and the chat's flash (show_in_crundi), over everything.
    cru_spot::init(cx);
    // Kid mode's card in the side bar (kid_card.rs).
    kid_card::register(cx);
    // The PC lock's keys while the window has them (app/main.js wirePcLockKeys):
    // Ctrl+Shift+L the visible lock, Super+Shift+L the full one.
    cx.bind_keys([KeyBinding::new("ctrl-shift-l", LockVisible, None), KeyBinding::new("super-shift-l", LockFull, None)]);
    cx.on_action(|_: &LockVisible, _| pclock::ask("visible", "shortcut"));
    cx.on_action(|_: &LockFull, _| pclock::ask("full", "shortcut"));
    crundi_shell::register(cx, Area::new("desktop")
        .tab("browsers", |_, _, cx| views(cx).map(|v| v.browsers.into()).expect("the desktop's views"))
        // (The page loads as it comes on show: InboxPage hears the tab.)
        .tab("inbox", |_, _, cx| views(cx).map(|v| v.inbox.into()).expect("the desktop's views"))
        // The project bar's Browser button: the drawer's own open (page and host).
        .action("browser", |_, _, _| { if ctx::project().is_empty() { ctx::toast_error("Select a project first") } else { drawer::open() } })
        .action("cru", |_, _, _| cru::click())
        // Settings, Kid mode started it: its screen opens on this PC.
        .action("kid-here", |_, _, _| { cru_kid::test_mark(true); cru_kid::load(); })
        // The window's × (crundi_shell::close_window, F113): kept while the kid
        // screen is locked; hidden to the tray while it is up; else quit.
        .action("window-close", |_, window, cx| {
            if crate::cru_kid::on() || pclock::on() { return; }
            if tray::up() { ctx::hide_window(window, cx) } else { crundi_shell::session::quit(cx) }
        })
        // The top bar's Cru mark: rested on (a moment), left; push to talk held and let go.
        // (A chat's voice holding the mic would keep a hover from opening Cru: v2's chats have none yet.)
        // Docked never opens by a hover (6.1): only where she would float.
        .action("cru-hover", |_, window, cx| { cru::load_dock_prefs(); if cru_dock::form_now(window, cx).form != crundi_core::cru_forms::Form::Dock { cru::hover(cru_mic::elsewhere()) } })
        .action("cru-leave", |_, _, _| cru::leave())
        .action("cru-ptt", |_, _, _| cru::ptt_down())
        .action("cru-ptt-up", |_, _, _| cru::ptt_up())
        .on_project(|_, alias, _| drawer::set_project(alias))
        .on_signed_in(|s, cx| signed_in(s, cx))
        .on_signed_out(|_, _| { drawer::close(); inbox::signed_out(); })
        .on_batch(|_, batch, _| {
            for e in batch { match e {
                Event::Connected(true) => { drawer::render(); hpdrawer::refresh(); inbox::load(); cru::load_unread(); cru::keep_settings(); cru::resend_waiting(); tray::set_online(true); }
                Event::Connected(false) => tray::set_online(false),
                Event::Ws(t, v) if t == "voice-report" => cru::report(v),
                // Cru moving this window (show_in_crundi): only the page the owner talked from acts.
                Event::Server(t, v) if t == "cru-ui" => cru::ui_go(v),
                // Cru's settings changed (5.4 step 4: the last known, for an opening that never waits).
                Event::Server(t, _) if t == "voice-settings" => cru::keep_settings(),
                // Cru's unread messages (C15): the dot, read only when her chat view shows them.
                // A step of the turn she is answering (C10, capability cru-workings): her Workings row moves on.
                Event::Server(t, v) if t == "voice-step" => cru::step_event(v),
                Event::Server(t, v) if t == "voice-unread" => cru::set_unread(v.get("count").and_then(|n| n.as_i64()).unwrap_or(0)),
                Event::Server(t, v) | Event::Ws(t, v) if t == "voice-kid" => cru_kid::state(v),
                // The desktop socket's { kid } (the server's kidBroadcast), as the event stream's.
                Event::Ws(t, v) if t == "kid-mode" && v.get("kid").is_some_and(|k| k.is_object()) => cru_kid::state(&v["kid"]),
                // The PC lock: the event stream's state, the desktop socket's { lock }.
                Event::Server(t, v) if t == "pc-lock" => pclock::apply(v),
                Event::Ws(t, v) if t == "pc-lock" => pclock::apply(&v["lock"]),
                _ => {}
            } }
            // The batch's inbox events, as one (one reload, one copy).
            let ibx: Vec<&Value> = batch.iter().filter_map(|e| if let Event::Inbox(v) = e { Some(v) } else { None }).collect();
            inbox::events(&ibx);
        })
        .test_ui(|_, name, args, window, cx| {
            if name == "drawer-focus" {
                let d = views(cx)?.drawer;
                let ok = d.update(cx, |d, cx| d.focus_address(window, cx));
                return Some(json!({ "ok": ok }));
            }
            // A Browsers card's menu row, picked as the person picks it (Close asks first).
            if name == "browsers-menu" { let ok = browsers::menu_pick(args.first().map(String::as_str).unwrap_or(""), args.get(1).map(String::as_str).unwrap_or(""), window, cx); return Some(json!({ "ok": ok })); }
            // Settings › This PC as a worker: its switch and its folder's Save, pressed.
            if name == "worker-toggle" { local::worker_toggle(args.first().is_some_and(|a| a != "off"), cx); return Some(json!({ "ok": true })); }
            if name == "worker-dir" { local::worker_dir(args.first().cloned().unwrap_or_default(), cx); return Some(json!({ "ok": true })); }
            if name == "test-menu" {
                // The shared context menu at a point (its press-outside, F221).
                let n = |i: usize| args.get(i).and_then(|v| v.parse::<f32>().ok()).unwrap_or(40.);
                // Its pick kept for the suite (a real pointer's click on an item, F227).
                w::menu_at(cx, point(px(n(0)), px(n(1))), vec![w::MenuEntry::new("left-open", "Left open")], |id, _, _| TEST_MENU_PICK.with(|p| *p.borrow_mut() = id));
                return Some(json!({ "ok": true }));
            }
            // The clipboard and the page's presses (389cbd68, f1731062): the
            // suite's own display's clipboard (Xvfb), never a person's.
            if let Some(r) = test_input(name, args, window, cx) { return Some(r); }
            // A message box's button, by its label (the updater's prompts).
            if name == "dialog-pick" { return Some(json!({ "ok": w::ask_pick(&args.first().cloned().unwrap_or_default(), window, cx) })); }
            let r = test_ui(name, args);
            // The driver's action runs now, as a click would: its effects too.
            if r.is_some() { pump(window, cx); }
            r
        })
        .state(|_, window, cx| { let mut p = props(); p["win"] = ctx::window_props(Some(window)); p["lock"]["pinFocused"] = json!(views_global().map(|l| l.read(cx).pin_focused(window, cx))); p["chatFrames"] = hosts::props(); p["cruSpot"] = cru_spot::state(cx); p["menu"] = w::menu_props(cx); p["menuPicked"] = json!(TEST_MENU_PICK.with(|p| p.borrow().clone())); json!({ "areas": { "desktop": p } }) }));
    // Browser-only mode (test/drive.mjs): a socket of its own to a server.
    if let Ok(url) = std::env::var("CRUNDI_SERVER") { if !url.is_empty() { host::start(url); } }
}

/// The window opened (the app calls this with the Shell made): the views,
/// the drawer in the shell's place, and the pump task.
pub fn init_window(shell: &Entity<crundi_shell::Shell>, window: &mut Window, cx: &mut App) {
    let drawer = cx.new(|cx| BrowserDrawer::new(window, cx));
    drawer.update(cx, |d, _| d.set_shell(shell.downgrade()));
    let browsers = cx.new(|cx| browsers::BrowsersPage::new(window, cx));
    let inbox = cx.new(inbox_ui::InboxPage::new);
    let (cru, lock) = { let g = cx.global::<CruView>(); (g.0.clone(), g.1.clone()) };
    cru.update(cx, |c, cx| c.attach(window, cx));
    lock.update(cx, |l, cx| l.attach(window, cx));
    LOCK_VIEW.with(|l| *l.borrow_mut() = Some(lock.clone()));
    cx.set_global(ViewsHandle(Views { drawer: drawer.clone(), browsers, inbox, cru, lock: lock.clone() }));
    let left = drawer::with(|d| d.side == "left");
    shell.update(cx, |s, cx| s.set_drawer_view(Some(Drawer { view: drawer.into(), left }), cx));
    // While kid mode or the PC lock holds the window, it comes straight back
    // to the front when it loses the keys (app/main.js wireKidLock's blur).
    let _ = lock.update(cx, |_, cx| cx.observe_window_activation(window, |_, window, cx| {
        if ctx::window_locked() && !window.is_window_active() { window.activate_window(); }
        // Brought to the front: the server's new pages come here (several PCs attached).
        if window.is_window_active() { host::window_active(cx); }
    }).detach());
    WINDOW.with(|w| w.set(Some(window.window_handle())));
    // The GPU this window draws with: the browser host's frames come
    // straight to it when the GPU path is on (webview page.rs, 3.5).
    web::page::set_gpu_window(window);
    // The kid screen was up when this client last stopped (killed, crashed, the PC restarted): up again at
    // once, locked, before anything can be used (F16); the server's state, once it answers, goes on from there.
    cru_kid::resume();
    // A server that answers and takes no login: the kid screen steps aside for the sign-in page (F36).
    let session = crundi_shell::stores(cx).session;
    if session.read(cx).needs_sign_in { cru_kid::sign_in_first(); }
    if !ONCE.with(|o| o.get()) { cx.observe(&session, |s, cx| if s.read(cx).needs_sign_in { cru_kid::sign_in_first(); }).detach(); }
    // Opened again (Wayland's hide closed it): the same entities, the same pump.
    if ONCE.with(|o| o.replace(true)) { web::wake(); return; }
    // The drawer's width is the person's and is kept across relaunches
    // (VD st.width in localStorage): the shell's split moves Nav's, which
    // is kept here half a second after the last move.
    let nav = crundi_shell::stores(cx).nav;
    let saved = px(drawer::with(|d| d.width));
    nav.update(cx, |n, cx| if n.drawer_w != saved { n.drawer_w = saved; cx.notify(); });
    cx.observe(&nav, |nav, cx| {
        // Leaving Settings stops "Hey Cru" training.
        let tab = nav.read(cx).tab.clone();
        if LAST_TAB.with(|t| t.replace(tab.clone())) == "settings" && tab != "settings" { wake::left_settings(); }
        let w = f32::from(nav.read(cx).drawer_w);
        if (drawer::with(|d| d.width) - w).abs() < 0.5 { return; }
        drawer::with(|d| { d.width = w; d.width_chosen = true; });
        WIDTH_SEQ.with(|s| s.set(s.get() + 1));
        let seq = WIDTH_SEQ.with(|s| s.get());
        web::later(Duration::from_millis(500), move || if WIDTH_SEQ.with(|s| s.get()) == seq { drawer::persist(); });
    }).detach();
    page_wake::start(cx);
    let Some(mut rx) = PUMP_RX.with(|r| r.borrow_mut().take()) else { return };
    cx.spawn(async move |cx: &mut AsyncApp| loop {
        // Asleep until woken or until something falls due; never a tick.
        let due = next_due();
        match due {
            Some(at) => {
                let wait = at.saturating_duration_since(Instant::now());
                let t = cx.background_executor().timer(wait);
                futures::pin_mut!(t);
                if let futures::future::Either::Left((None, _)) = futures::future::select(rx.next(), t).await { break; }
            }
            None => if rx.next().await.is_none() { break },
        }
        while rx.try_recv().is_ok() {}
        let handle = WINDOW.with(|w| w.get());
        let shown = handle.is_some_and(|h| cx.update_window(h, |_, window, cx| pump(window, cx)).is_ok());
        web::pump_task_ran(handle.is_some(), shown);
        // No window (closed to hide it), or one that could not be reached:
        // the browser host's messages are still taken (never left waiting
        // on the window), the tray's picks with the App alone.
        if !shown { cx.update(|cx| { web::pump(); windowless(cx) }); }
        // At most one pump a frame, however fast the host sends.
        cx.background_executor().timer(FRAME).await;
    }).detach();
    web::wake();
}

/// The pump with the window closed (Wayland's hide, F127): Quit and "Hey
/// Cru" act here; anything that needs the window (Open, Kid mode, Server…,
/// a lock, a notification's click) opens it again first and is done there.
fn windowless(cx: &mut App) {
    sync_gate(cx);
    for f in ctx::take_app_effects() { f(cx); }
    let picks = tray::take_picks();
    let mut need = ctx::has_effects();
    let mut keep = vec![];
    for p in picks {
        match p.as_str() {
            // (The question, if one is needed, opens the window: set_window_opener.)
            "quit" => if !cru_kid::on() && !pclock::on() { crundi_shell::session::quit(cx); return; },
            "start" | "stop" => tray::act(&p),
            "wake" => tray::act("wake"),
            _ => { need = true; keep.push(p); }
        }
    }
    for f in ctx::take_main() { f(); }
    local::pump(cx);
    if need { tray::requeue(keep); reopen(cx); }
}

/// The lock's part of the panel windows' gate (windows spec 3.8, S1 to S4):
/// kid mode and the full lock shut it (the panel windows close, to open
/// again after); the visible lock leaves them in sight, nothing reaching
/// them. Told once the lock's state is first known, so that a client
/// started locked opens none before (S4). Only a change moves anything.
fn sync_gate(cx: &mut App) {
    use crundi_shell::Gate;
    let g = if cru_kid::on() || (pclock::on() && pclock::with(|l| l.mode != "visible")) { Gate::Shut } else if pclock::on() { Gate::ReadOnly } else { Gate::Open };
    crundi_shell::gate::set_lock(g, cx);
    if pclock::known() { crundi_shell::gate::set_known(cx); }
}

/// Open the window again where it was (the app's hook), shown.
pub fn reopen(cx: &mut App) {
    let Some(b) = ctx::closed() else { return };
    let Some(f) = cx.try_global::<ReopenHook>().map(|h| h.0.clone()) else { return };
    ctx::reopened();
    WINDOW.with(|w| w.set(None));
    f(b, cx);
}

/// The window is closed to hide it (the app's driver answers for it then).
pub fn window_closed() -> bool { ctx::closed().is_some() }

/// The test driver with the window closed: the tray's state, and its picks.
pub fn windowless_driver(name: &str, args: &[String]) -> Option<Value> {
    match name {
        "state" => Some(json!({ "areas": { "desktop": { "tray": tray::props(), "window": false, "local": local::props() } } })),
        "desktop:tray-pick" => { tray::test_pick(args.first().map(String::as_str).unwrap_or("")); Some(json!({ "ok": true })) }
        _ => None,
    }
}

thread_local! {
    /// The window the pump draws in (another after Wayland's hide opened it again).
    static WINDOW: std::cell::Cell<Option<AnyWindowHandle>> = const { std::cell::Cell::new(None) };
    /// The window's first opening done (the observers and the pump are made once).
    static ONCE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// Counts the drawer's width changes: the last one in half a second is kept.
    static WIDTH_SEQ: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
    /// The tab shown last (to see Settings left).
    static LAST_TAB: RefCell<String> = const { RefCell::new(String::new()) };
}

/// One frame at 144 Hz, rounded up (the live hub's).
const FRAME: Duration = crundi_shell::live_hub::FRAME;

/// When the pump must run with nothing waking it: the webview's timers and
/// deadlines, and the area's own (Cru's, the voice's).
fn next_due() -> Option<Instant> {
    [web::next_due(), cru::next_due(), wake::next_due(), notify::next_due(), drawer::next_due(), updater::next_due(), local::worker::next_due(), ctx::watch_due()].into_iter().flatten().min()
}

/// The pump (woken, at most once a frame): CEF's deferred calls and the
/// host's events, the native host's requests, the effects the logic asked
/// for, and the views' copies.
pub fn pump(window: &mut Window, cx: &mut App) {
    PUMPS.with(|p| p.set(p.get() + 1));
    // The panel windows' gate first, before anything hears of a lock (3.8).
    sync_gate(cx);
    // Why this pump ran (the driver's "pumpWhy": the last few), so an idle
    // check that sees pumps can say what woke them (F155).
    static DRIVEN: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    if *DRIVEN.get_or_init(|| crundi_core::driver::port().is_some()) {
        let mut why = web::waiting();
        if ctx::has_effects() { why.push("effects".into()); }
        if ctx::is_dirty() { why.push("dirty".into()); }
        if ctx::has_main() { why.push("main".into()); }
        if host::waiting() { why.push("host".into()); }
        if tray::has_picks() { why.push("tray".into()); }
        if hotkeys::has_presses() { why.push("keys".into()); }
        if local::waiting() { why.push("local".into()); }
        for (k, d) in [("cru", cru::next_due()), ("wake", wake::next_due()), ("notify", notify::next_due()), ("drawer", drawer::next_due()), ("updater", updater::next_due()), ("worker", local::worker::next_due()), ("kidwatch", ctx::watch_due())] { if d.is_some_and(|t| t <= Instant::now()) { why.push(format!("{k}-due")); } }
        if why.is_empty() { why.push("?".into()); }
        PUMP_WHY.with(|w| { let mut w = w.borrow_mut(); w.push_back(why.join(",")); while w.len() > 24 { w.pop_front(); } });
    }
    refresh(cx);
    local::pump(cx);
    if local::worker::take_changed() { crundi_operations::settings_part_changed(cx); }
    web::pump();
    hosts::pump(window, cx);
    crundi_operations::extras::pump(cx);
    host::pump();
    passwords::pump();
    cru_screen::pump();
    wake::tick();
    cru::tick();
    // The top bar's Cru mark: live, unread (it redraws only when they changed).
    let (live, unread) = cru::mark();
    crundi_shell::set_cru_mark(cx, live, unread);
    for p in tray::take_picks() { tray::act(&p); }
    // The lock's system-wide keys (pcLockAsk from globalShortcut).
    for m in hotkeys::take() { pclock::ask(m, "shortcut"); }
    updater::pump(window, cx);
    // The tray's menu follows the kid lock and "Hey Cru" (told only of a change).
    tray::refresh();
    for f in ctx::take_app_effects() { f(cx); }
    for f in ctx::take_effects() { f(window, cx); }
    sync_gate(cx);
    // The sidebar's Inbox button: its count (notifies only on a change).
    let (supported, unread) = inbox::with(|i| (i.supported, i.unread));
    crundi_shell::set_inbox_badge(cx, supported, unread);
    notify::pump();
    ctx::watchdog(window);
    for f in ctx::take_main() { f(); }
    // The drawer open or closed: the shell's place for it.
    let open = drawer::with(|d| d.open);
    let s = crundi_shell::stores(cx);
    if s.nav.read(cx).drawer_open != open { s.nav.update(cx, |n, cx| n.set_drawer(open, cx)); }
    let running = !open && drawer::with(|d| d.projects.get(&d.project.to_lowercase()).is_some_and(|p| !p.tabs.is_empty()));
    if s.nav.read(cx).drawer_running != running { s.nav.update(cx, |n, cx| n.set_drawer_running(running, cx)); }
    // Cru's form of the moment (opened, closed, the lock): her column or her layer.
    cru_dock::refit(window, cx);
    if let Some(v) = views(cx) {
        let dirty = ctx::take_dirty();
        v.drawer.update(cx, |d, cx| d.pump(dirty, window, cx));
        v.cru.update(cx, |c, cx| c.pump(dirty, window, cx));
        if dirty { v.lock.update(cx, |l, cx| l.pump(window, cx)); }
        if dirty {
            v.browsers.update(cx, |b, cx| b.pump(window, cx));
            v.inbox.update(cx, |i, cx| i.pump(cx));
        }
    }
}

/// The session as the logic reads it (ctx), each pump: cheap reads only.
fn refresh(cx: &mut App) {
    let s = crundi_shell::stores(cx);
    let sess = s.session.read(cx);
    let api = sess.api.clone();
    let p = s.projects.read(cx);
    let mut c = ctx::Ctx {
        signed_in: api.is_some(),
        // The API's own base: normalised, with its scheme (https://…).
        base: api.as_ref().map(|a| a.base().to_string()).unwrap_or_else(|| sess.server.clone()),
        project: p.open.clone(),
        projects: p.list.iter().map(|x| json!({ "alias": x.alias, "name": x.name })).collect(),
        terminals: p.terminals.clone(),
        tab: s.nav.read(cx).tab.clone(),
        api,
        ..Default::default()
    };
    let (panes, focused) = crundi_workbench::workbench(cx).map(|wb| wb.update(cx, |wb, _| {
        let keys = wb.keys();
        let f = wb.focused_key().and_then(|k| k.strip_prefix("live:").map(str::to_string)).unwrap_or_default();
        (keys, f)
    })).unwrap_or_default();
    c.panes = panes;
    c.focused = focused;
    c.front = crundi_workbench::window::front(cx).map(|(id, t)| (id.project, id.key, t));
    if c.project != ctx::project() { let p = c.project.clone(); ctx::set(c); drawer::set_project(&p); } else { ctx::set(c); }
}

fn signed_in(s: &Stores, cx: &mut App) {
    let base = s.session.read(cx).server.clone();
    // The token refreshed ahead, never on the way to a socket (Cru's wake, 5.4).
    if let Some(api) = s.session.read(cx).api.as_ref() { api.keep_fresh(); }
    let local = base.contains("://localhost") || base.contains("://127.0.0.1") || base.contains("://[::1]");
    web::net::set_local(local);
    // A frame's https or loopback page carries the server's origin as its referrer.
    web::frames::set_origin(&s.session.read(cx).api.as_ref().map(|a| a.base().to_string()).unwrap_or(base.clone()));
    drawer::with(|d| { d.mode = if local { "local".into() } else { "remote".into() }; d.status = if local { "direct".into() } else { "offline".into() }; });
    drawer::render();
    // The kid screen, aside for the sign-in, up again before the app is drawn (F36).
    cru_kid::signed_in();
    cru_kid::load();
    pclock::load();
}

thread_local! {
    /// Pumps run so far (the driver's state: an idle window pumps nothing).
    static PUMPS: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
    /// The last pumps' reasons (driver only).
    static PUMP_WHY: RefCell<std::collections::VecDeque<String>> = const { RefCell::new(std::collections::VecDeque::new()) };
    static PUMP_RX: RefCell<Option<futures::channel::mpsc::UnboundedReceiver<()>>> = const { RefCell::new(None) };
}

// ─── What the host and the pages tell the area ───

/// Registered: the server's features are known (the drawer's network labels).
fn host_up() {
    let tunnel = host::features().iter().any(|f| f == "net-tunnel");
    drawer::with(|d| if d.mode == "remote" { d.status = if tunnel { "tunnel".into() } else { "unsupported".into() }; });
    drawer::render();
}

fn host_down() {
    web::net::dropped();
    drawer::with(|d| if d.mode == "remote" { d.status = "offline".into(); });
    drawer::render();
}

/// A hidden browser opened or closed: the Browsers tab, when shown, loads again.
fn hidden_changed() { browsers::reload_soon(); }

/// The server's notification for this PC: the system's (notify.rs).
fn notify(p: &Value) { notify::from_server(p); }

/// Go to a chat (a notification's click, the Inbox's Open chat): its
/// project, the workbench. (Focusing its composer waits for the chats'
/// focus_composer, shared/requests.md.)
fn go_to_chat(chat: &str) {
    // Where it shows (worktrees::chat_home): what is open when that shows it, else its project.
    let chat = chat.to_string();
    ctx::on_app(move |_, cx| {
        let s = crundi_shell::stores(cx);
        let pick = { let p = s.projects.read(cx); p.terminals.iter().find(|t| t.get("id").and_then(Value::as_str) == Some(chat.as_str())).and_then(|t| crundi_core::worktrees::chat_home(t, &p.open, p.open_parent())) };
        if let Some(a) = pick { s.projects.update(cx, |p, cx| p.pick(&a, cx)); }
    });
    ctx::show_tab("workbench");
}

thread_local! {
    /// The driver's evals: the last token, and the answers by token.
    static EVALS: RefCell<(u64, serde_json::Map<String, Value>)> = RefCell::new((0, serde_json::Map::new()));
}

/// A page's load failed: a drawer tab shows why.
fn load_failed(i: usize) {
    let e = web::engine::with(|st| st.panels[i].load_error.clone()).unwrap_or_default();
    if let Some(t) = drawer::tab_of_panel(i) {
        drawer::with(|d| if let Some(x) = d.projects.values_mut().flat_map(|p| p.tabs.iter_mut()).find(|x| x.id == t.id) { x.diag = e; });
        drawer::render();
    }
}

// ─── Homepool and Cru for the drawer (phase 6) ───

fn hp_name(id: &str) -> Option<String> { hpdrawer::name(id) }
fn hp_refresh() { hpdrawer::refresh() }
fn hp_offered() -> Vec<(String, String, bool)> { hpdrawer::offered() }
fn hp_available() -> bool { hpdrawer::available() }
fn hp_has_key() -> bool { hpdrawer::has_key() }
fn hp_exit_up(net: &str) -> bool { hpdrawer::exit_up(net) }
fn exit_text(net: &str) -> String { hpdrawer::exit_text(net) }
fn cru_available() -> bool { cru::available() }

// ─── The test driver ───

/// The driver's "desktop:<name>" actions (the Slint client's names).
/// A 2x2 PNG (the suite's image to paste).
const TEST_PNG: &[u8] = &[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x02, 0x08, 0x02, 0x00, 0x00, 0x00, 0xfd, 0xd4, 0x9a, 0x73, 0x00, 0x00, 0x00, 0x10, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x44, 0x0c, 0x10, 0x0a, 0x00, 0x1f, 0xee, 0x03, 0xfd, 0x8b, 0x5f, 0x14, 0xd4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];

/// The driver's clipboard and page presses: `clipboard-set <text>`,
/// `clipboard-set-image`, `clipboard-get`, `primary-set <text>`,
/// `page-button <x> <y> <left|middle|right> [click|down|up|move] [shift]`
/// (page px of the drawer's page, as real pointer events there), `net-retry <tab>`.
fn test_input(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    match name {
        "clipboard-set" => { cx.write_to_clipboard(ClipboardItem::new_string(a(0))); Some(json!({ "ok": true })) }
        "clipboard-set-image" => { cx.write_to_clipboard(ClipboardItem::new_image(&gpui::Image::from_bytes(gpui::ImageFormat::Png, TEST_PNG.to_vec()))); Some(json!({ "ok": true })) }
        "clipboard-get" => {
            let c = cx.read_from_clipboard();
            let image = c.as_ref().and_then(|c| c.entries().iter().find_map(|e| if let ClipboardEntry::Image(i) = e { Some(json!({ "type": i.format.mime_type(), "bytes": i.bytes.len() })) } else { None }));
            Some(json!({ "ok": true, "text": c.and_then(|c| c.text()), "image": image }))
        }
        #[cfg(target_os = "linux")]
        "primary-set" => { cx.write_to_primary(ClipboardItem::new_string(a(0))); Some(json!({ "ok": true })) }
        "page-button" => {
            let page = views(cx)?.drawer.read(cx).page().clone();
            let at = page.read(cx).window_point(a(0).parse().unwrap_or(0.), a(1).parse().unwrap_or(0.));
            let button = match a(2).as_str() { "middle" => MouseButton::Middle, "right" => MouseButton::Right, _ => MouseButton::Left };
            let modifiers = Modifiers { shift: args.iter().any(|x| x == "shift"), ..Default::default() };
            let kind = a(3);
            window.dispatch_event(PlatformInput::MouseMove(MouseMoveEvent { position: at, pressed_button: (kind == "up").then_some(button), modifiers }), cx);
            if kind != "up" && kind != "move" { window.dispatch_event(PlatformInput::MouseDown(MouseDownEvent { button, position: at, modifiers, click_count: 1, first_mouse: false }), cx); }
            if kind != "down" && kind != "move" { window.dispatch_event(PlatformInput::MouseUp(MouseUpEvent { button, position: at, modifiers, click_count: 1 }), cx); }
            pump(window, cx);
            Some(json!({ "ok": true, "at": [f32::from(at.x), f32::from(at.y)] }))
        }
        // The picture is right (redesign-8-gpu.md 7.1): the tab's page
        // texture read back here, its colours at the points asked
        // (fractions "x,y"), with its size, whichever path drew it.
        "page-colors" => {
            let i = drawer::find(&a(0)).and_then(|(_, t)| t.panel)?;
            let at: Vec<(f32, f32)> = args.iter().skip(1).filter_map(|p| { let (x, y) = p.split_once(',')?; Some((x.parse().ok()?, y.parse().ok()?)) }).collect();
            Some(match web::engine::colors_at(i, window, &at) { Some(v) => json!({ "ok": true, "picture": v }), None => json!({ "ok": false, "error": "no picture" }) })
        }
        "net-retry" => {
            let i = drawer::find(&a(0)).and_then(|(_, t)| t.panel)?;
            web::engine::retry_network(i);
            Some(json!({ "ok": true }))
        }
        _ => None,
    }
}

fn test_ui(name: &str, args: &[String]) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let ok = || Some(json!({ "ok": true }));
    match name {
        "ping" => Some(json!({ "ok": true, "area": "desktop" })),
        // Opening goes through the shell's Browser button, as a click does.
        "browser" => { if drawer::with(|d| d.open) { drawer::close() } else if ctx::project().is_empty() { ctx::toast_error("Select a project first") } else { drawer::open() }; ok() }
        "drawer" => { if a(0) == "true" { drawer::open() } else { drawer::close() }; ok() }
        "new-tab" => match drawer::new_tab(&ctx::project(), &Some(a(0)).filter(|u| !u.is_empty()).unwrap_or_else(|| drawer::START.into()), &Some(a(1)).filter(|u| !u.is_empty()).unwrap_or_else(|| "client".into()), true, true) {
            Ok(id) => { drawer::show_active(); Some(json!({ "ok": true, "id": id })) }
            Err(e) => Some(json!({ "ok": false, "error": e })),
        },
        "close-tab" => { drawer::close_tab(&a(0)); ok() }
        "activate" => { drawer::activate(&a(0)); ok() }
        "go" => { drawer::go(&a(0)); ok() }
        "pop" => { drawer::pop_open(&a(0)); ok() }
        "pick" => { drawer::pop_pick(&a(0)); ok() }
        "annotate" => { drawer::annotate(a(0) != "false"); ok() }
        "tool" => { drawer::set_tool(&a(0)); ok() }
        "note" => { drawer::note(&a(0), a(1) != "false"); ok() }
        "send" => { drawer::send(a(0) == "shot"); ok() }
        "panel" => { drawer::open_panel(&a(0)); ok() }
        "panel-close" => { drawer::panel_close(); ok() }
        "history-query" => { drawer::history_query(&a(0)); ok() }
        "clear-run" => { drawer::clear_run(); ok() }
        "hide" => { drawer::close(); ok() }
        "close-all" => { drawer::close_all(); ok() }
        "url-typed" => { drawer::url_typed(&a(0)); ok() }
        // A real click on a tab's page, at page px.
        "click" => {
            let Some(i) = drawer::find(&a(0)).and_then(|(_, t)| t.panel) else { return Some(json!({ "ok": false, "error": "no page" })) };
            let r = web::engine::mouse(i, a(1).parse().unwrap_or(0.0), a(2).parse().unwrap_or(0.0), "click");
            Some(json!({ "ok": r.is_ok() }))
        }
        // The browser host: its state; stopped now (the idle stop's path).
        "browser-host" => Some(json!({ "ok": true, "host": web::host_props() })),
        "browser-host-stop" => { web::stop_host(); ok() }
        // The next browser host start slowed (ms), once: the booting overlay's 10 s line.
        "browser-host-delay" => { web::test_delay_next_start(a(0).parse().unwrap_or(0)); ok() }
        // A drawer tab's Reload (its page crashed).
        "reload" => match drawer::find(&a(0)).and_then(|(_, t)| t.panel) { Some(i) => { web::engine::reload(i); ok() } None => Some(json!({ "ok": false, "error": "no page" })) },
        "inbox" => { inbox::open_page(); ok() }
        "inbox-open" => { inbox::open_thread(&a(0)); ok() }
        "inbox-mark-all" => { inbox::mark_all(); ok() }
        "inbox-mark-read" => { inbox::mark_read(); ok() }
        "inbox-delete-thread" => { inbox::delete_thread(); ok() }
        "inbox-delete" => { inbox::delete_item(&a(0)); ok() }
        "inbox-open-chat" => { inbox::open_chat(); ok() }
        "notify-click" => { notify::clicked(&a(0)); ok() }
        // The server's notice as the Desktop app channel brings it (title, body, url).
        "notify-show" => { notify::from_server(&json!({ "title": a(0), "body": a(1), "url": a(2) })); ok() }
        "cru" => { cru::toggle(); ok() }
        "cru-keyboard" => { cru::set_keyboard(a(0) != "false"); ok() }
        "cru-send" => { cru::utter(&a(0), true); ok() }
        "cru-utter" => { cru::utter(&a(0), false); ok() }
        "cru-type" => { cru::utter(&a(0), true); ok() }
        "cru-cancel" => { cru::cancel_words(); ok() }
        "cru-drop" => { cru::drop_live(&a(0)); ok() }
        "cru-menu" => { cru::menu_pick(&a(0)); ok() }
        // The ⋯ menu shown or hidden; words as the microphone hears them; the mic tapped; the history again.
        "cru-menu-open" => { cru::with(|c| c.menu = a(0) != "false"); cru::render(); ok() }
        "cru-hear" => { cru::test_hear(&a(0)); ok() }
        // The owner's "Hey Cru" heard; a message for him, as /ws's voice-report and her socket's report bring it (5.2).
        "wake-heard" => { wake::test_heard(); ok() }
        // Any message as her voice socket brings it (update, screen, game-command, kid, say, report…).
        "cru-event" => { cru::test_event(&a(0)); ok() }
        "cru-report" => { cru::report(&serde_json::from_str(&a(0)).unwrap_or_default()); ok() }
        // A state as the microphone and the server would bring it (the blocked notice cleared).
        "cru-state" => { cru::test_state(&a(0)); ok() }
        "cru-mic" => { cru::mic(); ok() }
        // A step of the turn under way, as the event stream's voice-step brings it; a Workings row opened or folded.
        "cru-step" => { cru::step_event(&serde_json::from_str(&a(0)).unwrap_or_default()); ok() }
        "cru-workings" => { cru::toggle_workings(&a(0)); ok() }
        // A step of a Workings row opened ("<key>:<i>"); Stop listening; her Details unfolded.
        "cru-step-open" => { cru::toggle_step(&a(0)); ok() }
        "cru-sleep" => { cru::stop_listening(); ok() }
        "cru-details" => { cru::detail_toggle(); ok() }
        "cru-reset" => { cru::test_reset(); ok() }
        // The header's Dock or Float, as a press on it (cru_dock::toggle); "hover" rests on the mark (docked never opens so).
        // Cru's screen takes the keys (as a press on it).
        // Words in Cru's typing box, not sent, the caret after them (next-2.md F's pictures).
        "cru-input" => { let t = a(0); ctx::on_app(move |window, cx| if let Some(v) = views(cx) && let Some(i) = v.cru.read(cx).input.clone() { i.update(cx, |s, cx| { s.set_value(t.clone(), window, cx); let n = s.value().len(); s.set_selected_range(n..n, cx); }); }); ok() }
        "cru-focus" => { ctx::on_app(|window, cx| if let Some(v) = views(cx) { v.cru.update(cx, |s, cx| window.focus(&s.focus, cx)); }); ok() }
        "cru-dock" => { ctx::on_app(|window, cx| cru_dock::toggle(window, cx)); ok() }
        "cru-hover" => { ctx::on_app(|window, cx| { cru::load_dock_prefs(); if cru_dock::form_now(window, cx).form != crundi_core::cru_forms::Form::Dock { cru::hover(cru_mic::elsewhere()) } }); ok() }
        // The field held still at "level,spin" for a picture (as the web's test page), or let go ("").
        "cru-freeze" => { let v: Vec<f32> = a(0).split(',').filter_map(|x| x.trim().parse().ok()).collect(); crate::cru_field::freeze((v.len() == 2).then(|| (v[0], v[1]))); cru::render(); ok() }
        "cru-attach" => { cru::attach(); ok() }
        // A reference dropped on Cru (a card, a row…), a chip taken off, and a show_in_crundi move for this window.
        "cru-ref" => { cru::add_ref(&a(0)); ok() }
        "cru-unattach" => { cru::unattach(a(0).parse().unwrap_or(0)); ok() }
        "cru-ui-go" => { if let Ok(mut v) = serde_json::from_str::<Value>(&a(0)) { v["page"] = json!(cru::page_id()); cru::ui_go(&v); } ok() }
        "cru-history" => { cru::history(None); ok() }
        // Her unread count read again (as at a connect).
        "cru-unread" => { cru::load_unread(); ok() }
        // A paste of copied files into Cru's typing box; the conversation as the history gives it.
        "cru-paste" => { let took = cru_ui::test_paste(args.iter().map(std::path::PathBuf::from).collect()); Some(json!({ "ok": took })) }
        "cru-turns" => { cru::test_turns(&a(0)); ok() }
        // The client's one microphone taken as a chat's recorder or a widget would ("chat", "widget"), or given back ("").
        "mic-take" => {
            use crundi_core::voiceio::mic::{take, Who};
            let who = match a(0).as_str() { "chat" => Some(Who::Chat), "widget" => Some(Who::Widget), "cru" => Some(Who::Cru), _ => None };
            TEST_MIC.with(|m| { let mut m = m.borrow_mut(); *m = None; *m = who.map(|w| take(w, |_| {})); });
            ok()
        }
        // The drawer's homepool panel: a network's check, the fallback, the key on, Save / Make, Remove.
        "hp-net" => { hpdrawer::toggle_net(&a(0)); ok() }
        "hp-fallback" => { hpdrawer::toggle_fallback(); ok() }
        "hp-on" => { hpdrawer::toggle_on(); ok() }
        "hp-save" => { hpdrawer::save(); ok() }
        "hp-refresh" => { hpdrawer::refresh(); ok() }
        "pw-save" => { if let Some(t) = drawer::active_tab() { passwords::save(&t.id, &a(0)); } ok() }
        "pw-never" => { if let Some(t) = drawer::active_tab() { passwords::never(&t.id); } ok() }
        "pw-dismiss" => { if let Some(t) = drawer::active_tab() { passwords::dismiss(&t.id); } ok() }
        "pw-fill" => { if let Some(t) = drawer::active_tab() { passwords::fill(&t.id, &a(0)); } ok() }
        "pw-site" => { passwords::site_menu(); ok() }
        "pw-show" => { passwords::show(&a(0)); ok() }
        "pw-unlock" => { passwords::unlock(&a(0)); ok() }
        "pw-remove" => { passwords::remove(&a(0)); ok() }
        "pw-unnever" => { passwords::unnever(&a(0)); ok() }
        "tray-pick" => { tray::test_pick(&a(0)); ok() }
        // The window's ×'s way here ("close": Wayland's, tried on X11 too).
        "hide-how" => { ctx::force_hide(&a(0)); ok() }
        // The PC lock: asked (as a shortcut or the tray), a key of its pad, a PIN typed.
        "lock-ask" => { pclock::ask(&a(0), "shortcut"); ok() }
        "lock-pin" => { pclock::try_pin(&a(0)); ok() }
        "lock-key" => { if let Some(v) = views_global() { let k: &'static str = pin_key(&a(0)); ctx::on_app(move |win, cx| v.update(cx, |l, cx| l.press(k, win, cx))); } ok() }
        // The auto lock's idle reading (seconds, screen locked) instead of the OS's, and a look now.
        "lock-idle" => { idle::fake(a(0).parse().ok().map(|s: u64| (s, a(1) == "true"))); idle::check(); ok() }
        // Launch at startup (crundi_shell::lifecycle: Electron's names): read, or set to on/off.
        "startup" => {
            if !a(0).is_empty() { if let Err(e) = crundi_shell::lifecycle::set_launch(a(0) == "true") { return Some(json!({ "ok": false, "error": e })); } }
            Some(json!({ "ok": true, "enabled": crundi_shell::lifecycle::launch_enabled(), "entry": crundi_shell::lifecycle::launch_entry().to_string_lossy() }))
        }
        // The updater: a check now (manual), the automatic one due now, a Settings command.
        "update-check" => { updater::check(true); ok() }
        "update-due" => { updater::test_due_now(); ok() }
        "update-cmd" => { updater::command(&a(0)); ok() }
        // The window brought to the front, as the platform's activation tells the area
        // (gpui hears no X focus change under Xvfb, with no window manager).
        "window-activated" => { ctx::on_app(|_, cx| host::window_active(cx)); ok() }
        // The windows' power and screen lock as this OS reads them (wake/mod.rs), and the RDP task (rpa.rs).
        "power" => Some(json!({ "ok": true, "onBattery": wake::read_power(), "locked": wake::read_locked() })),
        "rdp-status" => Some(rpa::status()),
        "rdp-setup" => Some(rpa::setup()),
        "cru-screen-close" => { cru_screen::close_screen(); ok() }
        "cru-screen-full" => { cru_screen::full_view(); ok() }
        "cru-screen-normal" => { cru_screen::normal_view(); ok() }
        "cru-fold" => { cru_screen::fold(); ok() }
        // A press at (x, y) of Cru's page, as the person's (a page's file input asks for one).
        "cru-frame-press" => { let (x, y) = (a(0).parse().unwrap_or(0.), a(1).parse().unwrap_or(0.)); for k in [1, 2] { web::frames::pointer(cru_screen::FRAME, k, x, y, MouseButton::Left, 1); } ok() }
        // A message as Cru's page posts it.
        "cru-frame-message" => { if let Ok(v) = serde_json::from_str::<Value>(&a(0)) { cru_screen::message(&v); } ok() }
        // A confirm left open (as a dialog over the window would be), for the kid screen and the
        // lock to close (F212).
        // A confirm left open: "Left open", or the one given ({"title","message","ok","danger"}, a picture's).
        "test-ask" => {
            let v: Value = serde_json::from_str(&a(0)).unwrap_or_default();
            let s = |k: &str, d: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or(d).to_string();
            let ask = w::Ask { title: s("title", "Left open").into(), message: s("message", "A dialog").into(), ok: s("ok", "").into(), danger: v["danger"] == json!(true), ..Default::default() };
            ctx::on_app(move |win, cx| w::ask_confirm(win, cx, ask, |_, _, _| {}));
            ok()
        }
        "kid-start" => { cru_kid::start(&Some(a(0)).filter(|x| !x.is_empty()).unwrap_or_else(|| "tray".into())); ok() }
        "kid-device" => { cru_kid::test_mark(a(0) != "false"); ok() }
        "kid-state" => { if let Ok(v) = serde_json::from_str::<Value>(&a(0)) { cru_kid::state(&v); } ok() }
        "kid-pin" => { cru_kid::pin_open(); ok() }
        "kid-key" => { cru_kid::pin_key(&a(0)); ok() }
        "kid-mute" => { cru_kid::mute(); ok() }
        // The kid screen's keyboard button (true: typing; false: back to the voice).
        "kid-keyboard" => { cru::kid_keyboard(a(0) != "false"); ok() }
        // "Hey Cru": the status, the setting, training from recordings, a recording heard, the conditions.
        "wake-status" => Some(json!({ "ok": true, "status": wake::status() })),
        "wake-set" => { wake::set(a(0) != "false"); ok() }
        "wake-train-start" => { wake::train_start(); ok() }
        "wake-train-stop" => { wake::train_stop(); ok() }
        "wake-take" => match std::fs::read(a(0)).ok().and_then(|b| wake::engine::read_wav(&b)) { Some(s) => { wake::take(s); ok() } None => Some(json!({ "ok": false, "error": "no such recording" })) },
        "wake-hear" => match std::fs::read(a(0)).ok().and_then(|b| wake::engine::read_wav(&b)) { Some(s) => Some(json!({ "ok": wake::hear(s) })), None => Some(json!({ "ok": false, "error": "no such recording" })) },
        "wake-cond" => { let b = |x: String| match x.as_str() { "true" => Some(true), "false" => Some(false), _ => None }; wake::test_conditions(b(a(0)), b(a(1))); ok() }
        "wake-forget" => { wake::forget(); ok() }
        "homepool-status" => Some(json!({ "ok": true, "status": homepool::status() })),
        // This PC's node, as the Homepool tab's "This PC" card asks (share with a node key, stop, forget).
        "homepool-share" => match homepool::share(&a(0), &a(1)) { Ok(()) => ok(), Err(e) => Some(json!({ "ok": false, "error": e })) },
        "homepool-stop" => { homepool::stop(); ok() }
        "homepool-forget" => { homepool::forget(); ok() }
        "browsers-open" => { browsers::open(&a(0)); ok() }
        "browsers-shot" => { browsers::shot(&a(0)); ok() }
        "browsers-go" => { browsers::go(&a(0), &a(1)); ok() }
        "browsers-close" => { browsers::close(&a(0)); ok() }
        // Run code in a tab's page; the answer comes in props.evals[token].
        "eval" => {
            let Some(i) = drawer::find(&a(0)).and_then(|(_, t)| t.panel) else { return Some(json!({ "ok": false, "error": "no page" })) };
            let token = EVALS.with(|e| { let mut e = e.borrow_mut(); e.0 += 1; e.0 });
            web::engine::eval(i, &a(1), Box::new(move |r| {
                let v = match r { Ok(v) => json!({ "ok": true, "result": v }), Err(e) => json!({ "ok": false, "error": e }) };
                EVALS.with(|e| { e.borrow_mut().1.insert(token.to_string(), v); });
            }));
            Some(json!({ "ok": true, "token": token.to_string() }))
        }
        _ => None,
    }
}

/// Each part's next deadline in ms from now (the driver's state).
fn due_ms() -> Value {
    let ms = |d: Option<Instant>| d.map(|t| t.saturating_duration_since(Instant::now()).as_millis() as u64);
    json!({ "web": ms(web::next_due()), "cru": ms(cru::next_due()), "wake": ms(wake::next_due()), "notify": ms(notify::next_due()), "drawer": ms(drawer::next_due()), "updater": ms(updater::next_due()), "worker": ms(local::worker::next_due()), "kidwatch": ms(ctx::watch_due()) })
}

/// What the test driver sees of the area (the Slint client's names).
fn props() -> Value {
    let active = drawer::active_tab().and_then(|t| t.panel).map(|i| i as i64).unwrap_or(-1);
    let hidden: Vec<Value> = web::engine::with(|st| st.panels.iter().enumerate().filter(|(_, p)| !p.closed && p.key.is_some()).map(|(i, p)| json!({ "key": p.key, "panel": i, "url": p.url, "frames": p.frames, "paused": p.hidden_sent == Some(true) })).collect());
    json!({
        "pumps": PUMPS.with(|p| p.get()),
        "pumpWhy": PUMP_WHY.with(|w| w.borrow().iter().cloned().collect::<Vec<_>>()),
        // Each part's next deadline, in ms from now (null: none): what may still wake the pump.
        "due": due_ms(),
        "drawer": drawer::props(), "drawerActive": active, "evals": EVALS.with(|e| Value::Object(e.borrow().1.clone())),
        "browsers": browsers::props(),
        "inbox": inbox::props(), "cru": cru::props(), "cruScreen": cru_screen::props(), "kid": cru_kid::props(), "lock": pclock::props(), "windowLocked": ctx::window_locked(), "hideHow": ctx::hide_how_name(), "wake": wake::status(), "homepool": homepool::status(), "hp": hpdrawer::props(), "tray": tray::props(), "updater": updater::props(), "globalKeys": hotkeys::props(), "downloads": downloads::props(), "logFile": crundi_shell::lifecycle::log_path().to_string_lossy(), "local": local::props(), "passwords": passwords::props(), "notifications": notify::props(), "hidden": hidden,
        "host": { "features": host::features(), "activeSent": host::active_sent(), "kind": host::CLIENT_KIND },
        "browserHost": web::host_props(),
        // The networks' proxies (port, requests taken): a Server tab really goes out through its own.
        "networks": web::net::props(),
    })
}

/// The PC lock's screen (the driver's keys).
fn views_global() -> Option<Entity<pclock::PcLockScreen>> { LOCK_VIEW.with(|l| l.borrow().clone()) }
thread_local! { static LOCK_VIEW: RefCell<Option<Entity<pclock::PcLockScreen>>> = const { RefCell::new(None) }; }

fn pin_key(k: &str) -> &'static str {
    w::pin_pad::KEYS.iter().find(|x| **x == k).copied().unwrap_or("")
}

/// The layer the kid screen, the PC lock and Cru's ring draw in: over the dialogs
/// (overlay.rs priority 1, ask.rs priority 2), floating Cru and the toasts, as the web's
/// z-order (the kid screen 2147483000, the lock 8990 over its dialogs) (F212).
pub(crate) fn top_layer(window: &Window, el: AnyElement) -> AnyElement { layer_at(window, el, LOCK_LAYER) }

/// The deferred layers over the page, as the web's z-order: dialogs and menus 1 and 2 (overlay.rs, ask.rs, menu.rs,
/// the viewer), floating Cru 3 (1900), a toast 4 (toast.rs, 2000), the PC lock and Cru's ring 5 (8990), and Cru while
/// the lock is up, the last of those.
pub(crate) const CRU_LAYER: usize = 3;
pub(crate) const LOCK_LAYER: usize = 5;
pub(crate) fn layer_at(window: &Window, el: AnyElement, priority: usize) -> AnyElement {
    let vp = window.viewport_size();
    deferred(anchored().position(point(px(0.), px(0.))).child(div().w(vp.width).h(vp.height).child(el)))
        .with_priority(priority).into_any_element()
}
