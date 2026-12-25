//! The host's views: one off-screen CEF browser per view the app opened,
//! with CEF's handlers turned into events (ipc.rs `Ev`) and the app's
//! commands (`Cmd`) turned into CEF calls. Ported from the in-process
//! engine.rs (drawer pages, hidden browsers, widget panels) and frames.rs
//! (a chat's live frames, Cru's, What's new): one kind of view, `frame`
//! choosing a frame's differences (transparent, no menus or dialogs, new
//! windows to the app, the referrer on its first request).
//!
//! Every CEF callback here runs on the host's main thread (it pumps CEF),
//! apart from the auth and resource handlers (CEF's IO thread), which hold
//! what they need or read a lock.

use crate::halves::{Halves, R};
use crate::host::{emit, emit_fd};
use crate::ipc::{self, Cmd, Ev, Proxy};
use crate::shm::Segment;
use cef::*;
use serde_json::{json, Value};
use std::{cell::{Cell, RefCell}, collections::HashMap, sync::Mutex};

struct HView {
    browser: Option<Browser>,
    /// The address it was opened at (the camera's page: its page, `Cmd::Camera`).
    url: String,
    frame: bool,
    /// Its network ("" for a frame).
    network: String,
    w: i32,
    h: i32,
    dpr: f32,
    /// The frame segment, its epoch (a bigger frame makes a new one), and
    /// its two halves (browser-link's halves.rs: which the app holds, what
    /// each is behind by).
    seg: Option<Segment>,
    seg_epoch: u32,
    halves: Halves,
    /// Epochs given so far: segments and slot sets share them, so a
    /// `Release` names exactly one.
    epochs: u32,
    /// The GPU path's slots (slots/mod.rs), and whether a GPU frame of
    /// this view was sent yet (then the person may have seen it).
    #[cfg(any(target_os = "linux", windows, target_os = "macos"))]
    slots: crate::slots::ViewSlots,
    sent_gpu: bool,
    /// Not on screen (`Cmd::Hidden`): no frames sent. `hide_gen` tells
    /// the hide its 10 s timer was set at (slots freed: 3.2).
    hidden: bool,
    hide_gen: u64,
    /// How the browser was made, to make it again without shared textures
    /// (3.6: its first frame could not be opened).
    origin: String,
    _obs: Option<Registration>,
}

/// The host's frame counters (`Ev::Stats`).
#[derive(Default, Clone, PartialEq)]
struct Stats { sent: u64, unchanged: u64, hidden: u64, copied: u64, gpu: u64, slots: u64, no_free: u64, scaled: u64, longest_ms: f64, error: String, events: u64, written: u64, write_ms: u64 }

thread_local! {
    static VIEWS: RefCell<HashMap<u64, HView>> = RefCell::new(HashMap::new());
    /// The camera's pages (`Cmd::Camera`): the only views that may have the
    /// camera and the microphone, for as long as they are open.
    static CAMERAS: RefCell<std::collections::HashSet<u64>> = RefCell::new(std::collections::HashSet::new());
    /// The views whose file dialogs are the app's (`Cmd::AskFiles`).
    static ASKS_FILES: RefCell<std::collections::HashSet<u64>> = RefCell::new(std::collections::HashSet::new());
    /// One profile per network (the drawer's partitions): "client" is CEF's
    /// own; "server", each homepool network and each hidden browser ("mem:")
    /// their own.
    static CONTEXTS: RefCell<HashMap<String, RequestContext>> = RefCell::new(HashMap::new());
    /// A profile is usable once CEF has initialised it (it does so
    /// asynchronously): its proxy can be set and its browsers made only then.
    /// Until then the opens wait here, by network (V4).
    static WAITING: RefCell<HashMap<String, Vec<PendingOpen>>> = RefCell::new(HashMap::new());
    /// The proxy each profile has (to set it again if the app's changes).
    static CTX_PROXY: RefCell<HashMap<String, Option<Proxy>>> = RefCell::new(HashMap::new());
    /// Browsers made and not yet gone (on_before_close).
    static LIVE: Cell<usize> = const { Cell::new(0) };
    static STATS: RefCell<(Stats, Stats)> = RefCell::new(Default::default());
    #[cfg(any(windows, target_os = "macos"))]
    static READER: RefCell<crate::gpu::Reader> = RefCell::new(crate::gpu::Reader::new());
}

fn count(f: impl FnOnce(&mut Stats)) { STATS.with(|s| f(&mut s.borrow_mut().0)); }

/// A GPU frame given up: counted, and said once per new reason.
fn gpu_error(id: u64, e: String) {
    if STATS.with(|s| s.borrow().0.error != e) { eprintln!("[browser host] view {id}: a GPU frame was not shown: {e}"); }
    count(|s| s.error = e);
}

/// The counters to the app when they moved.
pub fn send_stats() {
    let (events, written, write_ms) = crate::host::link_counts();
    let now = STATS.with(|s| {
        let mut s = s.borrow_mut();
        (s.0.events, s.0.written, s.0.write_ms) = (events, written, write_ms);
        if s.0 == s.1 { None } else { s.1 = s.0.clone(); Some(s.0.clone()) }
    });
    if let Some(s) = now {
        let (mode, why) = crate::slots::words();
        emit(&Ev::Stats { sent: s.sent, unchanged: s.unchanged, hidden: s.hidden, copied: s.copied, gpu: s.gpu, slots: s.slots, no_free: s.no_free, scaled: s.scaled, longest_ms: s.longest_ms, mode, why, error: s.error, events: s.events, written: s.written, write_ms: s.write_ms });
    }
}

/// The app's network proxies' sign-ins, by port (CEF asks on its IO thread).
static PROXIES: Mutex<Vec<(u16, String, String)>> = Mutex::new(Vec::new());

/// Networks whose proxy could not be set, with what the tab says: every
/// request on their profile is cancelled (CEF's IO thread asks), so a page
/// never goes out on this PC's own network instead (aeefa9cb).
static BLOCKED: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

fn with<R>(f: impl FnOnce(&mut HashMap<u64, HView>) -> R) -> R { VIEWS.with(|v| f(&mut v.borrow_mut())) }
fn host_of(id: u64) -> Option<BrowserHost> { with(|v| v.get(&id).and_then(|x| x.browser.as_ref()).and_then(|b| b.host())) }
fn browser_of(id: u64) -> Option<Browser> { with(|v| v.get(&id).and_then(|x| x.browser.clone())) }

/// Browsers still there (the host waits for them to go before it shuts CEF down).
pub fn live() -> usize { LIVE.with(|l| l.get()) }

/// A DevTools window is open on some view (the loop then wakes every 8 ms:
/// its window's events come outside CEF's pump calls on some systems).
pub fn devtools_open() -> bool {
    let hosts: Vec<BrowserHost> = with(|v| v.values().filter_map(|x| x.browser.as_ref().and_then(|b| b.host())).collect());
    hosts.iter().any(|h| h.has_dev_tools() != 0)
}

/// Close every view (the host is leaving).
pub fn close_all() {
    let all: Vec<u64> = with(|v| v.keys().copied().collect());
    for id in all { close(id); }
}

fn close(id: u64) {
    let Some(v) = with(|v| v.remove(&id)) else { return };
    #[cfg(any(target_os = "linux", windows, target_os = "macos"))]
    drop(v.slots);
    if let Some(h) = v.browser.and_then(|b| b.host()) { h.close_browser(1); }
    drop(v.seg);
    emit(&Ev::Closed { id });
}

/// One command from the app. False: leave.
pub fn handle(c: Cmd) -> bool {
    match c {
        Cmd::Hello { .. } | Cmd::Frames { shared: true, .. } => {}
        // The app gave up its side of the GPU path (its device lost twice): read back from now on.
        Cmd::Frames { shared: false, why } => if crate::slots::mode() == crate::gpu::Mode::Gpu {
            crate::slots::set_mode(crate::gpu::Mode::Readback, &why);
            to_readback();
        },
        Cmd::SlotFailed { id, epoch, slot, why } => {
            let _ = slot;
            #[cfg(any(target_os = "linux", windows, target_os = "macos"))]
            {
                let before = crate::slots::mode();
                let renewed = with(|v| v.get_mut(&id).filter(|x| x.slots.epoch == epoch).map(|x| { x.slots.renew(&format!("the app could not take a slot: {why}")); x.slots.halves.all(); }).is_some());
                if before != crate::slots::mode() { to_readback(); } else if renewed { if let Some(hh) = host_of(id) { hh.invalidate(PaintElementType::VIEW); } }
            }
            #[cfg(not(any(target_os = "linux", windows, target_os = "macos")))]
            let _ = (id, epoch, why);
        }
        Cmd::Quit => return false,
        Cmd::Open { id, url, frame, network, proxy, origin, w, h, dpr } => open(id, &url, frame, &network, proxy, &origin, w, h, dpr),
        Cmd::Close { id } => { WAITING.with(|p| for v in p.borrow_mut().values_mut() { v.retain(|o| o.id != id); }); CAMERAS.with(|c| c.borrow_mut().remove(&id)); ASKS_FILES.with(|a| a.borrow_mut().remove(&id)); cam_pages().remove(&id); close(id) }
        Cmd::Camera { id } => { CAMERAS.with(|c| c.borrow_mut().insert(id)); camera_address(id); }
        Cmd::AskFiles { id } => { ASKS_FILES.with(|a| a.borrow_mut().insert(id)); }
        Cmd::FilesChosen { id: _, req, paths } => files_chosen(req, &paths),
        Cmd::Size { id, w, h, dpr, screen } => {
            let known = with(|v| v.get_mut(&id).map(|x| { x.w = w.max(1); x.h = h.max(1); x.dpr = dpr.max(0.5); }).is_some());
            if known { with(|v| if let Some(x) = v.get_mut(&id) { behind_all(x); }); if let Some(hh) = host_of(id) { if screen { hh.notify_screen_info_changed(); } hh.was_resized(); } }
        }
        Cmd::Navigate { id, url } => if let Some(f) = browser_of(id).and_then(|b| b.main_frame()) { f.load_url(Some(&CefString::from(url.as_str()))); },
        Cmd::History { id, h } => if let Some(b) = browser_of(id) { match h { -1 => b.go_back(), 1 => b.go_forward(), _ => b.reload() } },
        Cmd::Mouse { id, kind, x, y, button, clicks, modifiers } => if let Some(hh) = host_of(id) {
            let ev = MouseEvent { x, y, modifiers };
            let b = match button { 1 => MouseButtonType::MIDDLE, 2 => MouseButtonType::RIGHT, _ => MouseButtonType::LEFT };
            match kind {
                0 => hh.send_mouse_move_event(Some(&ev), 0),
                1 => hh.send_mouse_click_event(Some(&ev), b, 0, clicks.max(1)),
                2 => hh.send_mouse_click_event(Some(&ev), b, 1, clicks.max(1)),
                _ => hh.send_mouse_move_event(Some(&ev), 1),
            }
        },
        Cmd::Wheel { id, x, y, dx, dy } => if let Some(hh) = host_of(id) { hh.send_mouse_wheel_event(Some(&MouseEvent { x, y, modifiers: 0 }), dx, dy); },
        Cmd::Key { id, kind, modifiers, code, ch } => if let Some(hh) = host_of(id) {
            let t = match kind { 1 => KeyEventType::KEYDOWN, 2 => KeyEventType::KEYUP, 3 => KeyEventType::CHAR, _ => KeyEventType::RAWKEYDOWN };
            hh.send_key_event(Some(&KeyEvent { type_: t, modifiers, windows_key_code: code, character: ch, unmodified_character: ch, ..Default::default() }));
        },
        Cmd::Ime { id, text } => if let Some(hh) = host_of(id) { hh.ime_commit_text(Some(&CefString::from(text.as_str())), None, 0); },
        Cmd::Focus { id, on } => if let Some(hh) = host_of(id) { hh.set_focus(on as i32); },
        Cmd::Hidden { id, on } => {
            let ch = with(|v| v.get_mut(&id).map(|x| { let ch = x.hidden != on; x.hidden = on; if on { behind_all(x); } if ch { x.hide_gen += 1; } ch }).unwrap_or(false));
            // Hidden: its slots go after 10 s, from a timer set now that runs once (3.2).
            #[cfg(any(target_os = "linux", windows, target_os = "macos"))]
            if ch && on {
                let hide = with(|v| v.get(&id).map(|x| x.hide_gen)).unwrap_or(0);
                post_delayed_task(ThreadId::UI, Some(&mut FreeSlots::new(id, hide)), 10_000);
            }
            if let (true, Some(hh)) = (ch, host_of(id)) {
                // Hidden: Chromium stops drawing (and throttles the page as a
                // background tab); the frame rate down besides. Shown: the
                // rate back and a whole frame at once.
                hh.was_hidden(on as i32);
                hh.set_windowless_frame_rate(if on { 1 } else { FPS });
                if !on { hh.invalidate(PaintElementType::VIEW); }
            }
        }
        Cmd::Cdp { id, call, method, params } => match host_of(id) {
            Some(hh) => { let m = json!({ "id": call, "method": method, "params": params }).to_string(); hh.send_dev_tools_message(Some(m.as_bytes())); }
            None => emit(&Ev::CdpResult { id, call, ok: false, result: json!({ "message": "no browser in this panel yet" }) }),
        },
        Cmd::Js { id, code } => if let Some(f) = browser_of(id).and_then(|b| b.main_frame()) { f.execute_java_script(Some(&CefString::from(code.as_str())), None, 0); },
        Cmd::DevTools { id } => if let Some(hh) = host_of(id) {
            if hh.has_dev_tools() != 0 { hh.close_dev_tools(); } else { {
                // A window of its own, in the pages' (windowless) runtime style: a Chrome-style
                // DevTools for an Alloy page is refused, and no window opened.
                let wi = WindowInfo { runtime_style: RuntimeStyle::ALLOY, bounds: Rect { x: 80, y: 80, width: 1000, height: 700 }, ..WindowInfo::default() };
                hh.show_dev_tools(Some(&wi), None, Some(&BrowserSettings::default()), None);
            } }
        },
        // A half back: a frame that found none free is drawn again now (one repaint).
        Cmd::Release { id, epoch, slot } => {
            let redraw = with(|v| v.get_mut(&id).map(|x| {
                if x.seg_epoch == epoch { return x.halves.release(slot as usize); }
                #[cfg(any(target_os = "linux", windows, target_os = "macos"))]
                { x.slots.release(epoch, slot) }
                #[cfg(not(any(target_os = "linux", windows, target_os = "macos")))]
                false
            }).unwrap_or(false));
            if redraw { if let Some(hh) = host_of(id) { hh.invalidate(PaintElementType::VIEW); } }
        }
        Cmd::Repaint { id } => {
            with(|v| if let Some(x) = v.get_mut(&id) { behind_all(x); });
            if let Some(hh) = host_of(id) { hh.invalidate(PaintElementType::VIEW); }
        }
        Cmd::ClearCookies { site } => clear_cookies(site.as_deref()),
        Cmd::DownloadTo { dl, path, .. } => download_to(dl, &path),
        Cmd::Edit { id, op } => if let Some(b) = browser_of(id) {
            if let Some(f) = b.focused_frame().or_else(|| b.main_frame()) {
                match op.as_str() { "selectAll" => f.select_all(), "undo" => f.undo(), "redo" => f.redo(), "delete" => f.del(), _ => {} }
            }
        },
    }
    true
}

#[allow(clippy::too_many_arguments)]
fn open(id: u64, url: &str, frame: bool, network: &str, proxy: Option<Proxy>, origin: &str, w: i32, h: i32, dpr: f32) {
    if with(|v| v.contains_key(&id)) { return; }
    // V4: a profile of its own not ready yet: made (or still being made) by
    // CEF, this open waits for it (ContextInit below).
    if !frame && !ready(network, proxy.as_ref()) {
        WAITING.with(|p| p.borrow_mut().entry(network.to_string()).or_default().push(PendingOpen { id, url: url.to_string(), network: network.to_string(), proxy, origin: origin.to_string(), w, h, dpr }));
        return;
    }
    with(|v| v.insert(id, HView {
        browser: None, frame, network: if frame { String::new() } else { network.to_string() }, w: w.max(1), h: h.max(1), dpr: dpr.max(0.5),
        seg: None, seg_epoch: 0, halves: Halves::new(0, 0), epochs: 0,
        #[cfg(any(target_os = "linux", windows, target_os = "macos"))]
        slots: Default::default(),
        sent_gpu: false, hidden: false, hide_gen: 0, origin: origin.to_string(), _obs: None, url: url.to_string(),
    }));
    make_browser(id, url);
}

/// View `id`'s browser at `url`, with or without shared textures as the
/// GPU path stands (slots/mod.rs).
fn make_browser(id: u64, url: &str) {
    let Some((frame, network, origin)) = with(|v| v.get(&id).map(|x| (x.frame, x.network.clone(), x.origin.clone()))) else { return };
    let referrer = if frame && !origin.is_empty() { origin.to_string() } else { String::new() };
    let mut client = ViewClient::new(
        ViewRender::new(id), ViewLife::new(id), ViewLoad::new(id), ViewDisplay::new(id),
        ViewDialogs::new(frame), ViewMenu::new(id, frame), ViewRequests::new(id, frame, ViewResource::new(url.to_string(), referrer)),
        ViewDownloads::new(id), ViewPermissions::new(id), ViewFiles::new(id),
    );
    let mut window_info = WindowInfo::default().set_as_windowless(Default::default());
    // The GPU path (gpu.rs, slots/mod.rs): frames as shared textures.
    window_info.shared_texture_enabled = crate::slots::shared_textures() as i32;
    // A frame is transparent: a page without a background shows its box's colour.
    let settings = BrowserSettings { windowless_frame_rate: FPS, background_color: if frame { 0x0000_0000 } else { 0xffff_ffff }, ..Default::default() };
    let mut ctx = if frame { None } else { context_for(&network, None) };
    match browser_host_create_browser_sync(Some(&window_info), Some(&mut client), Some(&CefString::from(url)), Some(&settings), None, ctx.as_mut()) {
        Some(b) => {
            let mut obs = ViewDevTools::new(id);
            let reg = b.host().and_then(|h| h.add_dev_tools_message_observer(Some(&mut obs)));
            LIVE.with(|l| l.set(l.get() + 1));
            with(|v| if let Some(x) = v.get_mut(&id) { x.browser = Some(b); x._obs = reg; });
        }
        None => {
            eprintln!("[browser host] view {id}: CEF did not create the browser");
            with(|v| v.remove(&id));
            emit(&Ev::Gone { id, status: -1 });
        }
    }
}

/// An open waiting for its network's profile (V4).
struct PendingOpen { id: u64, url: String, network: String, proxy: Option<Proxy>, origin: String, w: i32, h: i32, dpr: f32 }

/// Is [network]'s profile ready for a browser? "client" (CEF's own) always
/// is; another network's is made on first use, asynchronously, and is ready
/// once ContextInit has run (its proxy set). A ready profile whose proxy
/// the app changed gets the new one.
fn ready(network: &str, proxy: Option<&Proxy>) -> bool {
    if !network.starts_with("mem:") && crate::common::profile_dir(network).is_empty() { return true; }
    if let Some(ctx) = CONTEXTS.with(|c| c.borrow().get(network).cloned()) {
        let have = CTX_PROXY.with(|c| c.borrow().get(network).cloned());
        match have {
            // Initialised: the proxy again if it changed.
            Some(had) => {
                // (A blocked profile tries again: it may take now.)
                if had.as_ref() != proxy || blocked(network).is_some() { set_proxy(network, &ctx, proxy); CTX_PROXY.with(|c| c.borrow_mut().insert(network.to_string(), proxy.cloned())); }
                true
            }
            None => false,
        }
    } else {
        make_context(network, proxy);
        false
    }
}

/// A network's profile, made: on disk ("server", homepool) or in memory
/// (a hidden browser, "mem:"); ContextInit finishes it.
fn make_context(network: &str, proxy: Option<&Proxy>) {
    let settings = if network.starts_with("mem:") { RequestContextSettings::default() } else {
        let path = crate::common::cef_root().join(crate::common::profile_dir(network));
        RequestContextSettings { cache_path: CefString::from(path.to_string_lossy().as_ref()), persist_session_cookies: 1, ..Default::default() }
    };
    let mut init = ContextInit::new(network.to_string(), proxy.cloned(), ViewBlock::new(network.to_string()));
    match request_context_create_context(Some(&settings), Some(&mut init)) {
        Some(ctx) => { CONTEXTS.with(|c| c.borrow_mut().insert(network.to_string(), ctx)); }
        None => {
            eprintln!("[browser host] the {network} network's profile could not be made");
            for o in WAITING.with(|p| p.borrow_mut().remove(network)).unwrap_or_default() { emit(&Ev::Gone { id: o.id, status: -1 }); }
        }
    }
}

fn context_for(network: &str, _proxy: Option<&Proxy>) -> Option<RequestContext> {
    // (open() has waited for it: ready.)
    CONTEXTS.with(|c| c.borrow().get(network).cloned())
}

wrap_request_context_handler! {
    pub struct ContextInit {
        network: String,
        proxy: Option<Proxy>,
        block: ResourceRequestHandler,
    }
    impl RequestContextHandler {
        // A blocked profile's requests (its proxy did not take): cancelled,
        // the drawer's and its service workers' alike (CEF's IO thread; a
        // drawer view's own request handler gives none, so this one is asked).
        fn resource_request_handler(&self, _browser: Option<&mut Browser>, _frame: Option<&mut Frame>, _request: Option<&mut Request>, _is_navigation: ::std::os::raw::c_int, _is_download: ::std::os::raw::c_int, _request_initiator: Option<&CefString>, _disable_default_handling: Option<&mut ::std::os::raw::c_int>) -> Option<ResourceRequestHandler> {
            blocked(&self.network).map(|_| self.block.clone())
        }
        // CEF has made the profile: its proxy, then the browsers that waited (V4).
        fn on_request_context_initialized(&self, request_context: Option<&mut RequestContext>) {
            if let Some(ctx) = request_context {
                if self.proxy.is_some() { set_proxy(&self.network, ctx, self.proxy.as_ref()); }
            } else if self.proxy.is_some() {
                let mut b = BLOCKED.lock().unwrap();
                b.retain(|b| b.0 != self.network);
                b.push((self.network.clone(), crate::common::network_failed(&self.network, "CEF gave no profile")));
            }
            CTX_PROXY.with(|c| c.borrow_mut().insert(self.network.clone(), self.proxy.clone()));
            for o in WAITING.with(|p| p.borrow_mut().remove(&self.network)).unwrap_or_default() {
                open(o.id, &o.url, false, &o.network, o.proxy, &o.origin, o.w, o.h, o.dpr);
            }
        }
    }
}

/// A network's profile goes out through the app's proxy (net.rs), which
/// asks for the sign-in the app gave (auth_credentials below); `None`: no
/// proxy any more (the server is this PC). The preference is read back: a
/// profile whose proxy did not take is blocked (`BLOCKED`), never left to
/// go out on this PC's own network.
fn set_proxy(network: &str, ctx: &RequestContext, p: Option<&Proxy>) {
    match apply_proxy(ctx, p) {
        Ok(()) => BLOCKED.lock().unwrap().retain(|b| b.0 != network),
        Err(why) => {
            eprintln!("[browser host] the {network} network's proxy was not set: {why}");
            let mut b = BLOCKED.lock().unwrap();
            b.retain(|b| b.0 != network);
            b.push((network.to_string(), crate::common::network_failed(network, &why)));
        }
    }
}

fn apply_proxy(ctx: &RequestContext, p: Option<&Proxy>) -> Result<(), String> {
    let s = |x: &str| CefString::from(x);
    let name = s("proxy");
    // The suites' refused proxy (only with the test driver on): while the
    // named file exists, a proxy is refused as CEF would refuse it.
    if std::env::var_os("CRUNDI_TEST_PORT").is_some() && std::env::var_os("CRUNDI_TEST_PROXY_FAIL").is_some_and(|f| std::path::Path::new(&f).exists()) {
        return Err("refused for the test".into());
    }
    if ctx.can_set_preference(Some(&name)) == 0 { return Err("this profile's proxy preference cannot be changed".into()); }
    let Some(p) = p else {
        // Back to going out directly (the server is this PC: its network is ours).
        let mut err = out_string();
        return if ctx.set_preference(Some(&name), None, Some(&mut err)) == 0 { Err(reason(&err)) } else { Ok(()) };
    };
    {
        let mut ps = PROXIES.lock().unwrap();
        ps.retain(|x| x.0 != p.port);
        ps.push((p.port, p.user.clone(), p.pass.clone()));
    }
    let want = crate::common::proxy_pref(p.port);
    let mut v = to_value(&want).ok_or("the proxy setting could not be made")?;
    let mut err = out_string();
    if ctx.set_preference(Some(&name), Some(&mut v), Some(&mut err)) == 0 { return Err(reason(&err)); }
    // What the profile holds now: ours, or it did not take.
    let have = ctx.preference(Some(&name)).and_then(|v| v.dictionary()).map(|d| CefString::from(&d.string(Some(&s("server")))).to_string()).unwrap_or_default();
    if have != want["server"].as_str().unwrap_or_default() { return Err(format!("the profile kept another proxy ({})", if have.is_empty() { "none" } else { &have })); }
    // WebRTC would still find this PC's own address (an IP check page asks
    // it): only through the proxy. Not fatal: pages still go out through it.
    let rtc = s("webrtc.ip_handling_policy");
    if ctx.can_set_preference(Some(&rtc)) != 0 {
        if let Some(v) = value_create() {
            v.set_string(Some(&s("disable_non_proxied_udp")));
            let mut v = v;
            let mut err = out_string();
            if ctx.set_preference(Some(&rtc), Some(&mut v), Some(&mut err)) == 0 { eprintln!("[browser host] WebRTC not kept to the proxy: {}", reason(&err)); }
        }
    }
    Ok(())
}

/// A string CEF writes into (an out-parameter, `CefString&`). CEF's C side
/// refuses a null one and returns at once (so set_preference "failed" with
/// no reason and never tried: the Server network's proxy was never set), and
/// `CefString::default()` is null: this one holds a space until CEF writes.
fn out_string() -> CefString { CefString::from(" ") }

/// The reason CEF wrote (none: it did not say).
fn reason(err: &CefString) -> String {
    let r = err.to_string();
    if r.trim().is_empty() { "CEF refused it without a reason".into() } else { r.trim().to_string() }
}

/// A JSON value as CEF's (objects, strings, numbers, booleans).
fn to_value(j: &Value) -> Option<cef::Value> {
    let v = value_create()?;
    let s = |x: &str| CefString::from(x);
    match j {
        Value::Object(m) => {
            let d = dictionary_value_create()?;
            for (k, x) in m {
                let mut xv = to_value(x)?;
                d.set_value(Some(&s(k)), Some(&mut xv));
            }
            let mut d = d;
            v.set_dictionary(Some(&mut d));
        }
        Value::String(x) => { v.set_string(Some(&s(x))); }
        Value::Bool(b) => { v.set_bool(*b as i32); }
        Value::Number(n) => { match n.as_i64() { Some(i) if i32::try_from(i).is_ok() => { v.set_int(i as i32); } _ => { v.set_double(n.as_f64().unwrap_or(0.0)); } } }
        _ => { v.set_null(); }
    }
    Some(v)
}

/// Is `network`'s profile blocked (its proxy did not take)? Its reason.
fn blocked(network: &str) -> Option<String> { BLOCKED.lock().unwrap().iter().find(|b| b.0 == network).map(|b| b.1.clone()) }

/// Cookies in every profile made so far, and CEF's global one.
fn clear_cookies(site: Option<&str>) {
    let mut all: Vec<RequestContext> = CONTEXTS.with(|c| c.borrow().values().cloned().collect());
    if let Some(g) = request_context_get_global_context() { all.push(g); }
    for ctx in all {
        if let Some(cm) = ctx.cookie_manager(None) {
            match site {
                None => { cm.delete_cookies(None, None, None); }
                Some(s) => for o in [format!("https://{s}"), format!("http://{s}")] { cm.delete_cookies(Some(&CefString::from(o.as_str())), None, None); },
            }
        }
    }
}

/// A view's frame rate while shown (1 while hidden).
// 60, as Electron's: an animating page ran at 30 (the owner, 18 Nov: embeds
// laggy, low fps). Chromium paints only what changes, so a still page costs
// nothing more; a hidden view drops to 1 (above).
const FPS: i32 = 60;

/// A frame from CEF (the CPU path), into a free half of the view's segment
/// (browser-link's halves.rs), then `Paint` with the rectangles copied. Only
/// rows that differ from the newest half count as changed: a frame whose
/// dirty rects hold the same pixels as before is not sent at all. With both
/// halves the app's, the frame is noted (its damage added up) and drawn
/// again on the next `Release`. A hidden view's frames are not sent.
fn paint(id: u64, buffer: *const u8, width: i32, height: i32, dirty: &[Rect]) {
    if buffer.is_null() || width <= 0 || height <= 0 { return; }
    let (w, h) = (width as u32, height as u32);
    let (_, need) = ipc::frame_at(w, h, 0);
    with(|v| {
        let Some(x) = v.get_mut(&id) else { return };
        if x.hidden { x.halves.all(); count(|s| s.hidden += 1); return; }
        if !segment_for(id, x, w, h) { return; }
        if x.halves.size() != (w, h) { x.halves.resize(w, h); }
        let Some(seg) = x.seg.as_mut() else { return };
        let src = unsafe { std::slice::from_raw_parts(buffer, need) };
        let row = w as usize * 4;
        // What changed: by row, against the newest half; everything when there is none.
        let changed: Vec<R> = match x.halves.newest() {
            None => vec![R::whole(w, h)],
            Some(n) => {
                let (at, _) = ipc::frame_at(w, h, n as u32);
                let old = &seg.bytes()[at..at + need];
                let rects: Vec<Rect> = if dirty.is_empty() { vec![Rect { x: 0, y: 0, width, height }] } else { dirty.to_vec() };
                rects.iter().filter_map(|r| {
                    let (x0, y0) = (r.x.clamp(0, width) as usize, r.y.clamp(0, height) as usize);
                    let (x1, y1) = ((r.x + r.width).clamp(0, width) as usize, (r.y + r.height).clamp(0, height) as usize);
                    if x1 <= x0 || y1 <= y0 { return None; }
                    let differs = |y: &usize| { let (a, b) = (y * row + x0 * 4, y * row + x1 * 4); old[a..b] != src[a..b] };
                    let top = (y0..y1).find(differs)?;
                    let bottom = (y0..y1).rev().find(differs)? + 1;
                    Some(R { x0: x0 as u32, y0: top as u32, x1: x1 as u32, y1: bottom as u32 })
                }).collect()
            }
        };
        if changed.is_empty() { count(|s| s.unchanged += 1); return; }
        x.halves.changed(&changed);
        let Some(t) = x.halves.pick() else { x.halves.want = true; return; };
        let rects = x.halves.write(t);
        let (at, _) = ipc::frame_at(w, h, t as u32);
        let dst = &mut seg.bytes_mut()[at..at + need];
        let mut copied = 0usize;
        for r in &rects {
            for y in r.y0 as usize..r.y1 as usize {
                let (a, b) = (y * row + r.x0 as usize * 4, y * row + r.x1 as usize * 4);
                dst[a..b].copy_from_slice(&src[a..b]);
                copied += b - a;
            }
        }
        count(|s| { s.copied += copied as u64; s.sent += 1; });
        emit(&Ev::Paint { id, epoch: x.seg_epoch, half: t as u32, w, h, rects: rects.iter().map(|r| r.xywh()).collect() });
    });
}

/// Everything behind by everything (the next frame goes whole): the
/// segment's halves and the slots.
fn behind_all(x: &mut HView) {
    x.halves.all();
    #[cfg(any(target_os = "linux", windows, target_os = "macos"))]
    x.slots.halves.all();
}

/// The view's segment holds two `w` x `h` frames (a new one made and sent
/// when it doesn't: its halves start free and behind by everything).
fn segment_for(id: u64, x: &mut HView, w: u32, h: u32) -> bool {
    let (_, need) = ipc::frame_at(w, h, 0);
    if x.seg.as_ref().is_some_and(|s| s.cap() >= 2 * need) { return true; }
    x.epochs += 1;
    x.seg_epoch = x.epochs;
    x.halves = Halves::new(w, h);
    match Segment::create(2 * need, id, x.seg_epoch) {
        Ok((s, fd, name)) => { x.seg = Some(s); emit_fd(&Ev::Shm { id, cap: 2 * need, name, epoch: x.seg_epoch }, fd); true }
        Err(e) => { eprintln!("[browser host] view {id}: no frame segment: {e}"); x.seg = None; false }
    }
}

/// A frame from CEF's GPU read back into a free half of the view's
/// segment inside the callback (the texture is CEF's only until it
/// returns), then `Paint`, as a CPU frame: Windows and macOS (gpu.rs
/// `Reader`), and Linux's readback fallback (slots/mod.rs). `read(place)`
/// reads it into what `place(w, h)` gives (None: skip it).
#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
fn paint_read(id: u64, read: impl FnOnce(&mut HView, &mut dyn FnMut(&mut HView, u32, u32) -> Option<*mut [u8]>) -> Result<(u32, u32), String>) {
    with(|v| {
        let Some(x) = v.get_mut(&id) else { return };
        if x.hidden { behind_all(x); count(|s| s.hidden += 1); return; }
        // Read back whole into a free half; the other is then behind by everything.
        let mut placed = None;
        let r = read(x, &mut |x, w, h| {
            if !segment_for(id, x, w, h) { return None; }
            if x.halves.size() != (w, h) { x.halves.resize(w, h); }
            let Some(t) = x.halves.pick() else { x.halves.want = true; return None };
            placed = Some(t);
            let (at, need) = ipc::frame_at(w, h, t as u32);
            x.seg.as_mut().map(|s| &mut s.bytes_mut()[at..at + need] as *mut [u8])
        });
        match (r, placed) {
            (Ok((w, h)), Some(t)) => {
                x.halves.all();
                x.halves.write(t);
                count(|s| { s.sent += 1; s.gpu += 1; s.copied += (w as u64) * (h as u64) * 4; });
                emit(&Ev::Paint { id, epoch: x.seg_epoch, half: t as u32, w, h, rects: vec![[0, 0, w, h]] });
            }
            (Ok(_), None) => {}
            (Err(e), placed) => {
                // A half taken for nothing is free again.
                if let Some(t) = placed { x.halves.release(t); }
                gpu_error(id, e);
            }
        }
    });
}

#[cfg(any(windows, target_os = "macos"))]
fn paint_gpu(id: u64, tex: *mut std::ffi::c_void) {
    if tex.is_null() { return; }
    paint_read(id, |x, place| READER.with(|r| unsafe { r.borrow_mut().read(tex, &mut |w, h| place(x, w, h)) }));
}

/// A frame of CEF's, through a slot to the app's GPU (slots/mod.rs), or
/// read back into the segment (the fallback: Linux through its slots'
/// device, Windows and macOS with gpu.rs's `Reader` as before the slots).
#[cfg(any(target_os = "linux", windows, target_os = "macos"))]
fn paint_shared(id: u64, info: &AcceleratedPaintInfo) {
    use crate::gpu::Mode;
    use crate::slots::Outcome;
    let t0 = std::time::Instant::now();
    // (Windows and macOS: the readback as before, straight from CEF's texture.)
    #[cfg(any(windows, target_os = "macos"))]
    if crate::slots::mode() == crate::gpu::Mode::Readback {
        #[cfg(windows)]
        paint_gpu(id, info.shared_texture_handle as *mut std::ffi::c_void);
        #[cfg(target_os = "macos")]
        paint_gpu(id, info.shared_texture_io_surface);
        return;
    }
    let f = match crate::slots::sys::parse(info) { Ok(f) => f, Err(e) => return gpu_error(id, e) };
    match with(|v| v.get_mut(&id).map(|x| { if x.hidden { behind_all(x); } x.hidden })) {
        None => return,
        Some(true) => return count(|s| s.hidden += 1),
        Some(false) => {}
    }
    // CEF's drawing done: the dma-buf's fence, 100 ms at most.
    if let Err(e) = f.wait() { return gpu_error(id, e); }
    let before = crate::slots::mode();
    match before {
        Mode::Gpu => {
            let made = with(|v| v.get_mut(&id).map(|x| {
                let first = !x.sent_gpu;
                let (s0, out) = (x.slots.epoch, x.slots.frame(id, &mut x.epochs, &f, first));
                if matches!(out, Outcome::Sent) { x.sent_gpu = true; }
                (out, x.slots.epoch != s0)
            }));
            match made {
                None => {}
                Some((Outcome::Sent, new_set)) => count(|s| { s.sent += 1; s.gpu += 1; if new_set { s.slots += 3; } }),
                Some((Outcome::Noted, _)) => count(|s| s.no_free += 1),
                Some((Outcome::Scaled, _)) => count(|s| s.scaled += 1),
                Some((Outcome::Failed(e), _)) => gpu_error(id, e),
                Some((Outcome::OpenFailed(e), _)) => remake_without_shared(id, &e),
            }
            if crate::slots::mode() != before { to_readback(); }
        }
        #[cfg(target_os = "linux")]
        Mode::Readback => {
            if f.scaled() { return count(|s| s.scaled += 1); }
            let (w, h) = f.size();
            paint_read(id, |x, place| {
                let Some(dst) = place(x, w, h) else { return Ok((w, h)) };
                x.slots.read_back(&f, unsafe { &mut *dst }).map(|_| (w, h))
            });
        }
        _ => {}
    }
    let ms = t0.elapsed().as_secs_f64() * 1000.0;
    count(|s| if ms > s.longest_ms { s.longest_ms = (ms * 100.0).round() / 100.0; });
}

/// 3.6: CEF's texture could not be opened at view `id`'s first frame, so
/// nothing was shown: its browser is made again without shared textures,
/// at its address, and so is every later view.
#[cfg(any(target_os = "linux", windows, target_os = "macos"))]
fn remake_without_shared(id: u64, why: &str) {
    crate::slots::with(|s| s.no_shared = true);
    crate::slots::set_mode(crate::gpu::Mode::Cpu, &format!("CEF's texture could not be opened at a view's first frame ({why}): browsers are made without shared textures"));
    let Some(old) = with(|v| v.get_mut(&id).and_then(|x| { x.slots.free(); x.browser.take() })) else { return };
    let url = old.main_frame().map(|f| CefString::from(&f.url()).to_string()).filter(|u| !u.is_empty()).unwrap_or_default();
    if let Some(h) = old.host() { h.close_browser(1); }
    eprintln!("[browser host] view {id}: made again without shared textures at {url}");
    make_browser(id, &url);
}

/// The GPU path became the readback (3.6): every view's slots go (the
/// app's imports with them), and each view draws one whole frame again.
#[cfg(any(target_os = "linux", windows, target_os = "macos"))]
fn to_readback() {
    let ids: Vec<u64> = with(|v| v.iter_mut().map(|(id, x)| {
        if let Some(e) = x.slots.free() { emit(&Ev::Unslot { id: *id, epoch: e }); }
        behind_all(x);
        *id
    }).collect());
    for id in ids { if let Some(hh) = host_of(id) { hh.invalidate(PaintElementType::VIEW); } }
}

#[cfg(not(any(target_os = "linux", windows, target_os = "macos")))]
fn to_readback() {}

// A hidden view's slots, 10 s after the hide (3.2): freed if it is still
// hidden since that hide.
#[cfg(any(target_os = "linux", windows, target_os = "macos"))]
wrap_task! {
    pub struct FreeSlots {
        id: u64,
        hide: u64,
    }
    impl Task {
        fn execute(&self) {
            let (id, hide) = (self.id, self.hide);
            with(|v| if let Some(x) = v.get_mut(&id) {
                if x.hidden && x.hide_gen == hide {
                    if let Some(e) = x.slots.free() { emit(&Ev::Unslot { id, epoch: e }); }
                }
            });
        }
    }
}

fn cursor_index(t: CursorType) -> i32 {
    use crate::common::cursor as c;
    match t {
        CursorType::HAND => c::HAND,
        CursorType::IBEAM | CursorType::VERTICALTEXT => c::IBEAM,
        CursorType::CROSS | CursorType::CELL => c::CROSS,
        CursorType::MOVE => c::MOVE,
        CursorType::WAIT | CursorType::PROGRESS => c::WAIT,
        CursorType::NOTALLOWED | CursorType::NODROP => c::NOT_ALLOWED,
        CursorType::EASTRESIZE | CursorType::WESTRESIZE | CursorType::EASTWESTRESIZE | CursorType::COLUMNRESIZE => c::EW,
        CursorType::NORTHRESIZE | CursorType::SOUTHRESIZE | CursorType::NORTHSOUTHRESIZE | CursorType::ROWRESIZE => c::NS,
        CursorType::NORTHEASTRESIZE | CursorType::SOUTHWESTRESIZE | CursorType::NORTHEASTSOUTHWESTRESIZE => c::NESW,
        CursorType::NORTHWESTRESIZE | CursorType::SOUTHEASTRESIZE | CursorType::NORTHWESTSOUTHEASTRESIZE => c::NWSE,
        CursorType::GRAB => c::GRAB,
        CursorType::GRABBING => c::GRABBING,
        CursorType::HELP => c::HELP,
        CursorType::NONE => c::NONE,
        _ => c::ARROW,
    }
}

#[cfg(target_os = "macos")]
type PageCursor = *mut u8;
#[cfg(not(target_os = "macos"))]
type PageCursor = CursorHandle;

fn is_frame(id: u64) -> bool { with(|v| v.get(&id).is_some_and(|x| x.frame)) }

// ─── CEF's handlers ───

wrap_render_handler! {
    pub struct ViewRender {
        id: u64,
    }
    impl RenderHandler {
        fn view_rect(&self, _browser: Option<&mut Browser>, rect: Option<&mut Rect>) {
            if let Some(r) = rect {
                let (w, h) = with(|v| v.get(&self.id).map(|x| (x.w, x.h)).unwrap_or((1, 1)));
                *r = Rect { x: 0, y: 0, width: w.max(1), height: h.max(1) };
            }
        }
        fn screen_info(&self, _browser: Option<&mut Browser>, info: Option<&mut ScreenInfo>) -> ::std::os::raw::c_int {
            match info {
                Some(s) => {
                    let (w, h, k) = with(|v| v.get(&self.id).map(|x| (x.w, x.h, x.dpr)).unwrap_or((1, 1, 1.0)));
                    s.device_scale_factor = k;
                    s.rect = Rect { x: 0, y: 0, width: w.max(1), height: h.max(1) };
                    s.available_rect = s.rect.clone();
                    1
                }
                None => 0,
            }
        }
        fn on_scroll_offset_changed(&self, _browser: Option<&mut Browser>, _x: f64, _y: f64) {
            if is_frame(self.id) { emit(&Ev::Scrolled { id: self.id }); }
        }
        fn on_paint(&self, _browser: Option<&mut Browser>, type_: PaintElementType, dirty: Option<&[Rect]>, buffer: *const u8, width: ::std::os::raw::c_int, height: ::std::os::raw::c_int) {
            if type_ != PaintElementType::VIEW { return; }
            paint(self.id, buffer, width, height, dirty.unwrap_or(&[]));
        }
        fn on_accelerated_paint(&self, _browser: Option<&mut Browser>, type_: PaintElementType, _dirty: Option<&[Rect]>, info: Option<&AcceleratedPaintInfo>) {
            if type_ != PaintElementType::VIEW { return; }
            let Some(_info) = info else { return };
            #[cfg(any(target_os = "linux", windows, target_os = "macos"))]
            paint_shared(self.id, _info);
        }
    }
}

wrap_life_span_handler! {
    pub struct ViewLife {
        id: u64,
    }
    impl LifeSpanHandler {
        // No popup windows off-screen: the app decides (a new drawer tab,
        // the same page, the system's browser).
        fn on_before_popup(&self, _browser: Option<&mut Browser>, _frame: Option<&mut Frame>, _popup_id: ::std::os::raw::c_int, target_url: Option<&CefString>, _target_frame_name: Option<&CefString>, _target_disposition: WindowOpenDisposition, _user_gesture: ::std::os::raw::c_int, _popup_features: Option<&PopupFeatures>, _window_info: Option<&mut WindowInfo>, _client: Option<&mut Option<Client>>, _settings: Option<&mut BrowserSettings>, _extra_info: Option<&mut Option<DictionaryValue>>, _no_javascript_access: Option<&mut ::std::os::raw::c_int>) -> ::std::os::raw::c_int {
            if let Some(u) = target_url { emit(&Ev::Popup { id: self.id, url: u.to_string() }); }
            1
        }
        fn on_before_close(&self, _browser: Option<&mut Browser>) {
            LIVE.with(|l| l.set(l.get().saturating_sub(1)));
        }
    }
}

wrap_load_handler! {
    pub struct ViewLoad {
        id: u64,
    }
    impl LoadHandler {
        fn on_load_error(&self, _browser: Option<&mut Browser>, frame: Option<&mut Frame>, error_code: Errorcode, error_text: Option<&CefString>, _failed_url: Option<&CefString>) {
            if frame.map(|f| f.is_main() == 0).unwrap_or(false) { return; }
            let code = *error_code.as_ref() as i32;
            if code == -3 { return; } // ERR_ABORTED: a navigation replaced it
            emit(&Ev::LoadError { id: self.id, code, text: error_text.map(|t| t.to_string()).unwrap_or_default() });
        }
        fn on_loading_state_change(&self, _browser: Option<&mut Browser>, is_loading: ::std::os::raw::c_int, back: ::std::os::raw::c_int, fwd: ::std::os::raw::c_int) {
            emit(&Ev::Loading { id: self.id, loading: is_loading != 0, back: back != 0, fwd: fwd != 0 });
            // A page on a blocked network was not loaded: the tab says why
            // (after Loading, which clears a tab's error).
            if is_loading == 0 {
                let net = with(|v| v.get(&self.id).map(|x| x.network.clone())).unwrap_or_default();
                if let Some(why) = blocked(&net) { emit(&Ev::LoadError { id: self.id, code: 0, text: why }); }
            }
        }
        fn on_load_end(&self, _browser: Option<&mut Browser>, frame: Option<&mut Frame>, http_status_code: ::std::os::raw::c_int) {
            if frame.map(|f| f.is_main() == 0).unwrap_or(false) { return; }
            emit(&Ev::LoadEnd { id: self.id, status: http_status_code });
        }
    }
}

wrap_display_handler! {
    pub struct ViewDisplay {
        id: u64,
    }
    impl DisplayHandler {
        fn on_title_change(&self, _browser: Option<&mut Browser>, title: Option<&CefString>) {
            emit(&Ev::Title { id: self.id, title: title.map(|t| t.to_string()).unwrap_or_default() });
        }
        fn on_cursor_change(&self, _browser: Option<&mut Browser>, _cursor: PageCursor, type_: CursorType, _custom_cursor_info: Option<&CursorInfo>) -> ::std::os::raw::c_int {
            emit(&Ev::Cursor { id: self.id, kind: cursor_index(type_) });
            1
        }
        fn on_console_message(&self, _browser: Option<&mut Browser>, level: LogSeverity, message: Option<&CefString>, source: Option<&CefString>, line: ::std::os::raw::c_int) -> ::std::os::raw::c_int {
            let lv = match level { LogSeverity::ERROR | LogSeverity::FATAL => "error", LogSeverity::WARNING => "warning", LogSeverity::VERBOSE => "debug", _ => "log" };
            emit(&Ev::Console { id: self.id, level: lv.into(), text: message.map(|m| m.to_string()).unwrap_or_default(), source: source.map(|m| m.to_string()).unwrap_or_default(), line });
            1
        }
        fn on_address_change(&self, _browser: Option<&mut Browser>, frame: Option<&mut Frame>, url: Option<&CefString>) {
            if frame.map(|f| f.is_main() == 0).unwrap_or(false) { return; }
            emit(&Ev::Address { id: self.id, url: url.map(|u| u.to_string()).unwrap_or_default() });
        }
    }
}

wrap_dev_tools_message_observer! {
    pub struct ViewDevTools {
        id: u64,
    }
    impl DevToolsMessageObserver {
        // The whole message, read here, and 1 so CEF calls neither
        // on_dev_tools_method_result nor on_dev_tools_event: its split can
        // pass a result size it never set, and cef-rs's slice of it aborted
        // the host (aeefa9cb, after a proxied profile's first page).
        fn on_dev_tools_message(&self, _browser: Option<&mut Browser>, message: Option<&[u8]>) -> ::std::os::raw::c_int {
            match crate::common::devtools_message(message.unwrap_or_default()) {
                crate::common::Devtools::Result { call, ok, result } => emit(&Ev::CdpResult { id: self.id, call, ok, result }),
                crate::common::Devtools::Event { method, params } if method.starts_with("Network.") => emit(&Ev::Net { id: self.id, method, params }),
                _ => {}
            }
            1
        }
    }
}

// No page dialogs. A drawer page (a chat drives it): alert dismissed,
// confirm yes, prompt nothing, leaving a page always allowed (main.js's
// overrides). A frame: none at all.
wrap_jsdialog_handler! {
    pub struct ViewDialogs {
        frame: bool,
    }
    impl JsdialogHandler {
        fn on_jsdialog(&self, _browser: Option<&mut Browser>, _origin_url: Option<&CefString>, dialog_type: JsdialogType, _message_text: Option<&CefString>, _default_prompt_text: Option<&CefString>, callback: Option<&mut JsdialogCallback>, suppress_message: Option<&mut ::std::os::raw::c_int>) -> ::std::os::raw::c_int {
            if self.frame || dialog_type == JsdialogType::ALERT { if let Some(s) = suppress_message { *s = 1; } return 0; }
            if let Some(cb) = callback { cb.cont(if dialog_type == JsdialogType::CONFIRM { 1 } else { 0 }, None); }
            1
        }
        fn on_before_unload_dialog(&self, _browser: Option<&mut Browser>, _message_text: Option<&CefString>, _is_reload: ::std::os::raw::c_int, callback: Option<&mut JsdialogCallback>) -> ::std::os::raw::c_int {
            if let Some(cb) = callback { cb.cont(1, None); }
            1
        }
    }
}

wrap_context_menu_handler! {
    pub struct ViewMenu {
        id: u64,
        frame: bool,
    }
    impl ContextMenuHandler {
        // A frame: no menu on a right click (Electron shows none in a frame).
        // A drawer page: the app draws the menu (Cut, Copy, Paste as the
        // page allows: 389cbd68), so CEF shows none of its own.
        fn on_before_context_menu(&self, _browser: Option<&mut Browser>, _frame: Option<&mut Frame>, params: Option<&mut ContextMenuParams>, model: Option<&mut MenuModel>) {
            if !self.frame {
                if let Some(p) = params {
                    let image = if *p.media_type().as_ref() as i32 == 1 { CefString::from(&p.source_url()).to_string() } else { String::new() };
                    emit(&Ev::Menu { id: self.id, x: p.xcoord(), y: p.ycoord(), edit: p.edit_state_flags().as_ref().0 as u32,
                        editable: p.is_editable() != 0, link: CefString::from(&p.link_url()).to_string(), image, selection: CefString::from(&p.selection_text()).to_string() });
                }
            }
            if let Some(m) = model { m.clear(); }
        }
    }
}

// A frame's first request of an https or loopback page carries the server's
// origin as its referrer (strict-origin-when-cross-origin), as the web's
// iframe sends it: YouTube's player refuses a load without one. On CEF's IO
// thread: the handler holds what it needs.
wrap_resource_request_handler! {
    pub struct ViewResource {
        url: String,
        origin: String,
    }
    impl ResourceRequestHandler {
        fn on_before_resource_load(&self, _browser: Option<&mut Browser>, frame: Option<&mut Frame>, request: Option<&mut Request>, _callback: Option<&mut Callback>) -> ReturnValue {
            if let (Some(fr), Some(req)) = (frame, request) {
                let main = fr.is_main() != 0;
                let url = CefString::from(&req.url()).to_string();
                let has = !CefString::from(&req.referrer_url()).to_string().is_empty();
                if main && !self.origin.is_empty() && !has && url == self.url {
                    req.set_referrer(Some(&CefString::from(format!("{}/", self.origin).as_str())), ReferrerPolicy::REDUCE_REFERRER_GRANULARITY_ON_TRANSITION_CROSS_ORIGIN);
                }
            }
            ReturnValue::CONTINUE
        }
    }
}

// A blocked network's requests (its proxy did not take): every one
// cancelled but a page made here (data:, about:), so nothing goes out on
// this PC's network in the Server's place. Asked again per request: a
// profile whose proxy takes later is let through.
wrap_resource_request_handler! {
    pub struct ViewBlock {
        network: String,
    }
    impl ResourceRequestHandler {
        fn on_before_resource_load(&self, _browser: Option<&mut Browser>, _frame: Option<&mut Frame>, request: Option<&mut Request>, _callback: Option<&mut Callback>) -> ReturnValue {
            let url = request.map(|r| CefString::from(&r.url()).to_string()).unwrap_or_default();
            if blocked(&self.network).is_some() && !crate::common::local_page(&url) { ReturnValue::CANCEL } else { ReturnValue::CONTINUE }
        }
    }
}

wrap_request_handler! {
    pub struct ViewRequests {
        id: u64,
        frame: bool,
        resource: ResourceRequestHandler,
    }
    impl RequestHandler {
        fn resource_request_handler(&self, _browser: Option<&mut Browser>, _frame: Option<&mut Frame>, request: Option<&mut Request>, _is_navigation: ::std::os::raw::c_int, _is_download: ::std::os::raw::c_int, _request_initiator: Option<&CefString>, _disable_default_handling: Option<&mut ::std::os::raw::c_int>) -> Option<ResourceRequestHandler> {
            // The camera's page, served here (its own address, this view's only).
            if self.frame {
                let url = request.map(|r| CefString::from(&r.url()).to_string()).unwrap_or_default();
                if url.starts_with(CAM_ORIGIN) {
                    let page = (url == cam_url(self.id)).then(|| cam_pages().get(&self.id).cloned()).flatten();
                    return Some(CamRequest::new(page.unwrap_or_default()));
                }
            }
            if self.frame { Some(self.resource.clone()) } else { None }
        }
        // The drawer's network proxies ask for their sign-in (net.rs).
        fn auth_credentials(&self, _browser: Option<&mut Browser>, _origin_url: Option<&CefString>, is_proxy: ::std::os::raw::c_int, host: Option<&CefString>, port: ::std::os::raw::c_int, _realm: Option<&CefString>, _scheme: Option<&CefString>, callback: Option<&mut AuthCallback>) -> ::std::os::raw::c_int {
            if is_proxy == 0 { return 0; }
            if host.map(|h| h.to_string()).as_deref() != Some("127.0.0.1") { return 0; }
            let creds = PROXIES.lock().unwrap().iter().find(|p| p.0 as i32 == port).map(|p| (p.1.clone(), p.2.clone()));
            match (creds, callback) {
                (Some((u, p)), Some(cb)) => { cb.cont(Some(&CefString::from(u.as_str())), Some(&CefString::from(p.as_str()))); 1 }
                _ => 0,
            }
        }
        fn on_render_process_terminated(&self, _browser: Option<&mut Browser>, status: TerminationStatus, _error_code: ::std::os::raw::c_int, _error_string: Option<&CefString>) {
            emit(&Ev::Gone { id: self.id, status: *status.as_ref() as i32 });
        }
    }
}

// ─── Downloads (app/main.js wireDownloads: one Save dialog per download) ───

thread_local! {
    /// Downloads waiting for the app's answer (where to save), by CEF's id.
    static PENDING: RefCell<HashMap<u32, BeforeDownloadCallback>> = RefCell::new(HashMap::new());
}

/// The app's answer: continue into `path` without CEF's own dialog, or
/// cancel ("": the callback let go unrun cancels the download).
fn download_to(dl: u32, path: &str) {
    let Some(cb) = PENDING.with(|p| p.borrow_mut().remove(&dl)) else { return };
    if !path.is_empty() { cb.cont(Some(&CefString::from(path)), 0); }
}

wrap_download_handler! {
    pub struct ViewDownloads {
        id: u64,
    }
    impl DownloadHandler {
        fn can_download(&self, _browser: Option<&mut Browser>, _url: Option<&CefString>, _request_method: Option<&CefString>) -> ::std::os::raw::c_int { 1 }
        // Held: the app asks the person where (Ev::Download), then Cmd::DownloadTo.
        fn on_before_download(&self, _browser: Option<&mut Browser>, download_item: Option<&mut DownloadItem>, suggested_name: Option<&CefString>, callback: Option<&mut BeforeDownloadCallback>) -> ::std::os::raw::c_int {
            let (Some(item), Some(cb)) = (download_item, callback) else { return 0 };
            let dl = item.id();
            let url = CefString::from(&item.url()).to_string();
            let name = suggested_name.map(|n| n.to_string()).filter(|n| !n.is_empty()).unwrap_or_else(|| "download".into());
            PENDING.with(|p| p.borrow_mut().insert(dl, cb.clone()));
            emit(&Ev::Download { id: self.id, dl, name, url });
            1
        }
        fn on_download_updated(&self, _browser: Option<&mut Browser>, download_item: Option<&mut DownloadItem>, _callback: Option<&mut DownloadItemCallback>) {
            let Some(item) = download_item else { return };
            let done = item.is_complete() != 0;
            if done || item.is_canceled() != 0 || item.is_interrupted() != 0 {
                let path = CefString::from(&item.full_path()).to_string();
                emit(&Ev::Downloaded { id: self.id, dl: item.id(), path, ok: done });
            }
        }
    }
}

// ─── File dialogs: a view that asks (`Cmd::AskFiles`) has the app's ───

thread_local! {
    /// File dialogs waiting for the app's answer, by request.
    static FILES_WAITING: RefCell<HashMap<u32, FileDialogCallback>> = RefCell::new(HashMap::new());
    static FILES_NEXT: Cell<u32> = const { Cell::new(0) };
}

/// The app's answer: the files picked, or none (cancelled).
fn files_chosen(req: u32, paths: &[String]) {
    let Some(cb) = FILES_WAITING.with(|w| w.borrow_mut().remove(&req)) else { return };
    if paths.is_empty() { cb.cancel(); return; }
    let mut list = CefStringList::new();
    for p in paths { list.append(p); }
    cb.cont(Some(&mut list));
}

wrap_dialog_handler! {
    pub struct ViewFiles {
        id: u64,
    }
    impl DialogHandler {
        // 0: CEF's own dialog (every view that does not ask).
        fn on_file_dialog(&self, _browser: Option<&mut Browser>, mode: FileDialogMode, title: Option<&CefString>, default_file_path: Option<&CefString>, accept_filters: Option<&mut CefStringList>, _accept_extensions: Option<&mut CefStringList>, _accept_descriptions: Option<&mut CefStringList>, callback: Option<&mut FileDialogCallback>) -> ::std::os::raw::c_int {
            if !ASKS_FILES.with(|a| a.borrow().contains(&self.id)) { return 0; }
            let Some(cb) = callback else { return 0 };
            let req = FILES_NEXT.with(|n| { let r = n.get().wrapping_add(1); n.set(r); r });
            FILES_WAITING.with(|w| w.borrow_mut().insert(req, cb.clone()));
            let accept = accept_filters.map(|f| f.clone().into_iter().collect()).unwrap_or_default();
            emit(&Ev::Files { id: self.id, req, mode: *mode.as_ref() as i32, title: title.map(|t| t.to_string()).unwrap_or_default(), path: default_file_path.map(|p| p.to_string()).unwrap_or_default(), accept });
            1
        }
    }
}

/// The camera's page at an address of its own (D13). The app hands it as a
/// data: URL, whose opaque origin is no secure context: Chromium gives such a
/// page no `navigator.mediaDevices` at all. Served here at an https address
/// nobody can own (.invalid), it is one, and it never touches the network.
const CAM_ORIGIN: &str = "https://camera.crundi.invalid/";
fn cam_url(id: u64) -> String { format!("{CAM_ORIGIN}{id}") }

/// The camera pages' HTML by view (read on CEF's IO thread, hence a lock).
static CAM_PAGES: std::sync::LazyLock<Mutex<HashMap<u64, std::sync::Arc<Vec<u8>>>>> = std::sync::LazyLock::new(Default::default);
fn cam_pages() -> std::sync::MutexGuard<'static, HashMap<u64, std::sync::Arc<Vec<u8>>>> { CAM_PAGES.lock().unwrap_or_else(|e| e.into_inner()) }

/// The HTML of a `data:text/html[;charset=…];base64,…` address (None: another kind).
fn data_page(url: &str) -> Option<Vec<u8>> {
    use base64::Engine as _;
    let rest = url.strip_prefix("data:text/html")?;
    let (meta, body) = rest.split_once(',')?;
    if !meta.split(';').any(|m| m == "base64") { return None; }
    base64::engine::general_purpose::STANDARD.decode(body).ok()
}

/// View `id` became the camera's page (right after its open, before its page
/// could run): the same page again, at its own secure address.
fn camera_address(id: u64) {
    let Some(page) = with(|v| v.get(&id).map(|x| x.url.clone())).as_deref().and_then(data_page) else { return };
    cam_pages().insert(id, std::sync::Arc::new(page));
    if let Some(f) = browser_of(id).and_then(|b| b.main_frame()) { f.load_url(Some(&CefString::from(cam_url(id).as_str()))); }
}

wrap_resource_request_handler! {
    pub struct CamRequest {
        page: std::sync::Arc<Vec<u8>>,
    }
    impl ResourceRequestHandler {
        // cef-rs's default here is RV_CANCEL: the page would never load.
        fn on_before_resource_load(&self, _browser: Option<&mut Browser>, _frame: Option<&mut Frame>, _request: Option<&mut Request>, _callback: Option<&mut Callback>) -> ReturnValue { ReturnValue::CONTINUE }
        fn resource_handler(&self, _browser: Option<&mut Browser>, _frame: Option<&mut Frame>, _request: Option<&mut Request>) -> Option<ResourceHandler> {
            Some(CamPage::new(self.page.clone(), std::sync::Arc::new(Mutex::new(0))))
        }
    }
}

wrap_resource_handler! {
    pub struct CamPage {
        page: std::sync::Arc<Vec<u8>>,
        at: std::sync::Arc<Mutex<usize>>,
    }
    impl ResourceHandler {
        fn open(&self, _request: Option<&mut Request>, handle_request: Option<&mut ::std::os::raw::c_int>, _callback: Option<&mut Callback>) -> ::std::os::raw::c_int {
            if let Some(h) = handle_request { *h = 1; }
            1
        }
        fn response_headers(&self, response: Option<&mut Response>, response_length: Option<&mut i64>, _redirect_url: Option<&mut CefString>) {
            if let Some(r) = response {
                r.set_status(200);
                r.set_status_text(Some(&CefString::from("OK")));
                r.set_mime_type(Some(&CefString::from("text/html")));
                r.set_charset(Some(&CefString::from("utf-8")));
            }
            if let Some(n) = response_length { *n = self.page.len() as i64; }
        }
        fn read(&self, data_out: *mut u8, bytes_to_read: ::std::os::raw::c_int, bytes_read: Option<&mut ::std::os::raw::c_int>, _callback: Option<&mut ResourceReadCallback>) -> ::std::os::raw::c_int {
            let mut at = self.at.lock().unwrap_or_else(|e| e.into_inner());
            let n = (self.page.len() - *at).min(bytes_to_read.max(0) as usize);
            if n > 0 && !data_out.is_null() { unsafe { std::ptr::copy_nonoverlapping(self.page[*at..].as_ptr(), data_out, n); } }
            *at += n;
            if let Some(b) = bytes_read { *b = n as ::std::os::raw::c_int; }
            (n > 0) as ::std::os::raw::c_int
        }
    }
}

/// The camera's page may have what it asks of the camera and the
/// microphone (getUserMedia: all of it or none); every other view is answered
/// as before (CEF's own answer, which a windowless view never shows: no).
fn camera_page(id: u64) -> bool { CAMERAS.with(|c| c.borrow().contains(&id)) }

wrap_permission_handler! {
    pub struct ViewPermissions {
        id: u64,
    }
    impl PermissionHandler {
        fn on_request_media_access_permission(&self, _browser: Option<&mut Browser>, _frame: Option<&mut Frame>, _requesting_origin: Option<&CefString>, requested_permissions: u32, callback: Option<&mut MediaAccessCallback>) -> ::std::os::raw::c_int {
            let media = sys::cef_media_access_permission_types_t::CEF_MEDIA_PERMISSION_DEVICE_AUDIO_CAPTURE as u32 | sys::cef_media_access_permission_types_t::CEF_MEDIA_PERMISSION_DEVICE_VIDEO_CAPTURE as u32;
            if !camera_page(self.id) { return 0; }
            let Some(cb) = callback else { return 0 };
            if requested_permissions != 0 && requested_permissions & !media == 0 { cb.cont(requested_permissions); } else { cb.cancel(); }
            1
        }
        fn on_show_permission_prompt(&self, _browser: Option<&mut Browser>, _prompt_id: u64, _requesting_origin: Option<&CefString>, requested_permissions: u32, callback: Option<&mut PermissionPromptCallback>) -> ::std::os::raw::c_int {
            let media = sys::cef_permission_request_types_t::CEF_PERMISSION_TYPE_CAMERA_STREAM as u32 | sys::cef_permission_request_types_t::CEF_PERMISSION_TYPE_MIC_STREAM as u32;
            if !camera_page(self.id) { return 0; }
            let Some(cb) = callback else { return 0 };
            let ok = requested_permissions != 0 && requested_permissions & !media == 0;
            cb.cont(PermissionRequestResult::from(if ok { sys::cef_permission_request_result_t::CEF_PERMISSION_RESULT_ACCEPT } else { sys::cef_permission_request_result_t::CEF_PERMISSION_RESULT_DENY }));
            1
        }
    }
}

wrap_client! {
    pub struct ViewClient {
        render: RenderHandler,
        life: LifeSpanHandler,
        load: LoadHandler,
        display: DisplayHandler,
        dialogs: JsdialogHandler,
        menu: ContextMenuHandler,
        requests: RequestHandler,
        downloads: DownloadHandler,
        permissions: PermissionHandler,
        files: DialogHandler,
    }
    impl Client {
        fn render_handler(&self) -> Option<RenderHandler> { Some(self.render.clone()) }
        fn life_span_handler(&self) -> Option<LifeSpanHandler> { Some(self.life.clone()) }
        fn load_handler(&self) -> Option<LoadHandler> { Some(self.load.clone()) }
        fn display_handler(&self) -> Option<DisplayHandler> { Some(self.display.clone()) }
        fn jsdialog_handler(&self) -> Option<JsdialogHandler> { Some(self.dialogs.clone()) }
        fn context_menu_handler(&self) -> Option<ContextMenuHandler> { Some(self.menu.clone()) }
        fn request_handler(&self) -> Option<RequestHandler> { Some(self.requests.clone()) }
        fn download_handler(&self) -> Option<DownloadHandler> { Some(self.downloads.clone()) }
        fn permission_handler(&self) -> Option<PermissionHandler> { Some(self.permissions.clone()) }
        fn dialog_handler(&self) -> Option<DialogHandler> { Some(self.files.clone()) }
    }
}

#[cfg(test)]
mod cam_tests {
    use super::{cam_url, data_page, CAM_ORIGIN};

    #[test]
    fn the_camera_page_comes_out_of_its_data_address() {
        // As the app makes it (operations panels/host/camera.rs page_url).
        assert_eq!(data_page("data:text/html;base64,PGI+aGk8L2I+").as_deref(), Some(&b"<b>hi</b>"[..]));
        assert_eq!(data_page("data:text/html;charset=utf-8;base64,PGI+aGk8L2I+").as_deref(), Some(&b"<b>hi</b>"[..]));
        // Not base64, not HTML, not data: none.
        assert_eq!(data_page("data:text/html,<b>hi</b>"), None);
        assert_eq!(data_page("data:image/png;base64,AAAA"), None);
        assert_eq!(data_page("https://example.com/"), None);
        // An address nobody can own, secure, one per view.
        assert!(CAM_ORIGIN.starts_with("https://") && CAM_ORIGIN.contains(".invalid/"));
        assert_ne!(cam_url(1), cam_url(2));
    }
}
