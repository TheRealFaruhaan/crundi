//! Crundi's native PC client v2 (ARCHITECTURE.md): makes the shared stores,
//! registers every area, opens the window and answers the test driver.
//! Thin: everything else is in the crates. Nothing here polls: the live
//! link and the driver each wake the UI thread through a channel it awaits.
//!
//!   CRUNDI_CONFIG_DIR=<dir>   where the login is saved (crundi_core::store)
//!   CRUNDI_TEST_PORT=<port>   the test driver (driver.rs)
//!   --gallery, CRUNDI_GALLERY=1  debug builds: the shared controls' gallery
//!                             (gallery.rs) instead of the Shell
//!   ZED_MEASUREMENTS=1        gpui prints each drawn frame's duration on
//!                             stderr ("frame duration: …"): tools/frames.mjs

// A windowed app on Windows: no console opens beside it (release builds;
// a debug build keeps its console for development). Everything printed also
// goes to crundi.log, and a parent that pipes stdout/stderr (the test driver,
// CI) still gets them.
#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod driver;
#[cfg(debug_assertions)]
mod gallery;
#[cfg(feature = "frame-journal")]
mod journal;

use crundi_theme::T;
use futures::StreamExt as _;
use gpui::*;
use gpui_component::Root;

fn main() {
    // Started as the browser host or a CEF helper: become the host (never returns).
    crundi_webview::init_process();
    // The log: stderr and crundi.log in the config folder (Electron's), with the boot lines.
    crundi_shell::lifecycle::init_log("info,wgpu_core=warn,wgpu_hal=warn,naga=warn,zbus=off");
    // A panic is written to crundi.log before the process ends: a windowed
    // app on Windows has no console, so its message would otherwise be lost
    // (only "exception 0xc0000409" in the Event Viewer).
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let at = info.location().map(|l| format!(" at {}:{}", l.file(), l.line())).unwrap_or_default();
        let what = info.payload().downcast_ref::<&str>().map(|s| s.to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned()).unwrap_or_else(|| "(no message)".into());
        let bt = std::backtrace::Backtrace::force_capture();
        // Straight to the file, not through log_line's lock (the panic may be under it).
        use std::io::Write as _;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(crundi_shell::lifecycle::log_path()) {
            let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
            let _ = writeln!(f, "[unix ms {ms}] [panic] {what}{at}\n{bt}");
        }
        default_hook(info);
    }));
    // One copy at a time (requestSingleInstanceLock): a second launch shows the first's window and goes.
    if !crundi_shell::lifecycle::claim() {
        crundi_shell::lifecycle::log_line("[lifecycle] Another instance is running; showing it");
        return;
    }
    // The app quits when asked (Quit, the × without a tray), never because its
    // window closed: on Wayland the × closes it to hide it in the tray (F127).
    gpui_platform::application().with_assets(crundi_theme::AllAssets).with_quit_mode(QuitMode::Explicit).run(move |cx: &mut App| {
        gpui_component::init(cx);
        #[cfg(feature = "frame-journal")]
        journal::start(cx);
        // A chat code block's colours: the syntax set loads off the UI thread.
        crundi_core::syntax::warm();
        crundi_theme::init(cx);
        crundi_widgets::init(cx);
        let stores = crundi_shell::init(cx);
        // The areas, before the session starts (they hear sign-in).
        crundi_workbench::init(cx);
        crundi_chat::init(cx);
        crundi_planning::init(cx);
        crundi_workspace::init(cx);
        crundi_operations::init(cx);
        // The desktop area (the browser drawer, Inbox, tray, Cru…). The
        // browser host is not started here: it starts with the first page.
        crundi_webview::start(&crundi_core::store::config_dir());
        crundi_desktop::init(cx);
        // The downloads tray, over the viewer (its layer after it); Open's
        // private folder emptied of what a crash left.
        crundi_shell::downloads::init(cx);

        // Centred on the display when there is one; Xvfb reports none, so a
        // window centred on "nothing" would come out 10x10: place it instead.
        let wsize = start_size(crundi_core::driver::port().is_some());
        let bounds = if cx.primary_display().is_some() { Bounds::centered(None, wsize, cx) } else { Bounds { origin: point(px(0.), px(0.)), size: wsize } };
        #[cfg(debug_assertions)]
        if std::env::args().any(|a| a == "--gallery") || std::env::var_os("CRUNDI_GALLERY").is_some_and(|v| !v.is_empty()) {
            let _ = driver::GALLERY.set(driver::Gallery { show: gallery::show, state: gallery::state });
            let handle = open_gallery(bounds, cx);
            let _ = handle.update(cx, |_, window, _| window.activate_window());
            serve_driver(&stores, cx);
            return;
        }
        // A panel's window of its own (the workbench's window.rs): the main
        // window's identity and icon, so the desktop groups them.
        crundi_workbench::window::set_base(cx, || WindowOptions { app_id: Some(crundi_shell::lifecycle::window_class(on_wayland()).into()), icon: app_icon(), ..Default::default() });
        let handle = open_main(&stores, bounds, cx);
        // In front with the keys, as Electron's mainWindow.show() and focus().
        let _ = handle.update(cx, |_, window, _| window.activate_window());
        // The tray's Open after Wayland's hide: the window again, on the same entities.
        let s = stores.clone();
        crundi_desktop::set_reopen(cx, move |b, cx| { let h = open_main(&s, b, cx); let _ = h.update(cx, |_, window, _| window.activate_window()); });
        stores.session.update(cx, |s, cx| s.start(cx));

        serve_driver(&stores, cx);
    });
    crundi_webview::shutdown();
    // An update installed: the new version starts (or its installer runs) now the app is gone.
    crundi_desktop::updater::after_quit();
    crundi_shell::lifecycle::log_line("[lifecycle] Quit");
}

/// The test driver: its commands arrive on a channel the UI thread
/// awaits, and are answered in the window.
fn serve_driver(stores: &crundi_shell::Stores, cx: &mut App) {
    if let Some(port) = crundi_core::driver::port() {
        let (tx, mut rx) = futures::channel::mpsc::unbounded::<crundi_core::driver::Request>();
        crundi_core::driver::start(port, move |r| { let _ = tx.unbounded_send(r); });
        let s = stores.clone();
        cx.spawn(async move |cx: &mut AsyncApp| {
            while let Some(r) = rx.next().await {
                let s = s.clone();
                // The window named (`"window"`), else the main one there is now
                // (another after Wayland's hide opened it again); none while hidden
                // that way: the driver answers for the tray.
                match cx.update(|cx| driver::window_for(&r, cx)) {
                    Ok(Some(w)) => { let _ = cx.update_window(w, move |_, window, cx| driver::handle(r, &s, window, cx)); }
                    Ok(None) => driver::windowless(r),
                    Err(e) => r.answer(serde_json::json!({ "ok": false, "error": e })),
                }
            }
        }).detach();
    }
}

/// The window's size at launch: Electron's 1100x750; under the test driver
/// the harness's 1400x860 (the size every screen in screens/ is taken at).
fn start_size(driven: bool) -> Size<Pixels> {
    if driven { size(T::WINDOW_W, T::WINDOW_H) } else { size(T::APP_W, T::APP_H) }
}

/// Open the window (at start, and again after Wayland's hide closed it):
/// the Shell over the shared stores, the desktop area's views.
fn open_main(stores: &crundi_shell::Stores, bounds: Bounds<Pixels>, cx: &mut App) -> WindowHandle<Root> {
    // Frameless, as the PC client: the top bar draws the window's buttons and moves it.
    let wayland = on_wayland();
    let opts = WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(bounds)),
        window_min_size: Some(size(T::WINDOW_MIN_W, T::WINDOW_MIN_H)),
        titlebar: None,
        window_decorations: Some(WindowDecorations::Client),
        app_id: Some(crundi_shell::lifecycle::window_class(wayland).into()),
        icon: app_icon(),
        ..Default::default()
    };
    let s = stores.clone();
    cx.open_window(opts, move |window, cx| {
        // The main window (windows spec 3.10): its layers are `Slot::Main`'s,
        // and `crundi_shell::main_window` finds it; named before anything in it is made.
        crundi_widgets::set_main_window(window.window_handle(), cx);
        // The system's close goes the ×'s way (crundi_shell::close_window).
        window.on_window_should_close(cx, |window, cx| { crundi_shell::close_window(window, cx); false });
        let shell = cx.new(|cx| crundi_shell::Shell::new(s.clone(), window, cx));
        crundi_desktop::init_window(&shell, window, cx);
        cx.new(|cx| Root::new(shell, window, cx))
    }).expect("window")
}

/// Running on Wayland (the window's identity is the .desktop id there).
fn on_wayland() -> bool {
    #[cfg(any(target_os = "linux", target_os = "freebsd"))]
    { gpui::guess_compositor() == "Wayland" }
    #[cfg(not(any(target_os = "linux", target_os = "freebsd")))]
    { false }
}

/// The gallery's window (debug builds, CRUNDI_GALLERY): the controls over
/// no Shell, the same frame and size as the main window.
#[cfg(debug_assertions)]
fn open_gallery(bounds: Bounds<Pixels>, cx: &mut App) -> WindowHandle<Root> {
    let opts = WindowOptions { window_bounds: Some(WindowBounds::Windowed(bounds)), titlebar: None, window_decorations: Some(WindowDecorations::Client), icon: app_icon(), ..Default::default() };
    cx.open_window(opts, |window, cx| {
        let g = gallery::open(window, cx);
        cx.new(|cx| Root::new(g, window, cx))
    }).expect("window")
}

/// The app's icon, 256 px (assets/icon-256.png, the PC client's).
fn app_icon() -> Option<std::sync::Arc<image::RgbaImage>> {
    let png = include_bytes!("../assets/icon-256.png");
    image::load_from_memory_with_format(png, image::ImageFormat::Png).ok().map(|i| std::sync::Arc::new(i.to_rgba8()))
}

#[cfg(test)]
mod tests {
    use super::start_size;
    use crundi_theme::T;

    /// Electron's createWindow: 1100x750, at least 800x500 (PARITY-ELECTRON.md, the main window).
    #[test]
    fn electron_window_size() {
        let s = start_size(false);
        assert_eq!((f32::from(s.width), f32::from(s.height)), (1100., 750.));
        assert_eq!((f32::from(T::WINDOW_MIN_W), f32::from(T::WINDOW_MIN_H)), (800., 500.));
        let d = start_size(true);
        assert_eq!((f32::from(d.width), f32::from(d.height)), (1400., 860.));
    }
}
