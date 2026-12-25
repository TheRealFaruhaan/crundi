//! The browser host's executable, `crundi-browser-host`: Chromium (CEF) and
//! every web view of the app, in a process of its own (README, "The browser
//! host"). The app (crates/webview) starts it with `--browser-host` when a
//! page is first needed; CEF starts it again for each of its helper
//! processes (`--type=…`), which run and leave in `main`.
//!
//! Only this executable links libcef: the app never maps it.
//!
//! `cef::*` and the link's types share names (Rect, Cursor…): CEF's code is
//! in `host`, `views`, `mac`.

mod host;
#[cfg(target_os = "macos")]
mod mac;
mod slots;
mod views;

pub(crate) use crundi_browser_link::{common, gpu, halves, ipc, proc, shm};

mod cef_app {
    use cef::*;
    wrap_browser_process_handler! {
        pub struct Pump;
        impl BrowserProcessHandler {
            // The external message pump (host.rs): CEF says when it has work.
            fn on_schedule_message_pump_work(&self, delay_ms: i64) { crate::host::schedule_pump(delay_ms); }
        }
    }
    wrap_app! {
        pub struct NativeApp;
        impl App {
            fn browser_process_handler(&self) -> Option<BrowserProcessHandler> { Some(Pump::new()) }
            fn on_before_command_line_processing(&self, process_type: Option<&CefString>, command_line: Option<&mut CommandLine>) {
                if process_type.map(|t| !t.to_string().is_empty()).unwrap_or(false) { return; }
                let Some(cl) = command_line else { return };
                // The CPU path by default (the Slint client's): software
                // compositing, frames to on_paint as buffers. The GPU path
                // (gpu.rs, slots/mod.rs: the mode the check decided) keeps
                // the GPU: frames come to on_accelerated_paint as shared
                // textures.
                let gpu = crate::slots::mode() != crate::gpu::Mode::Cpu;
                let switches: &[&str] = if gpu { &["enable-begin-frame-scheduling"] } else { &["disable-gpu", "disable-gpu-compositing", "enable-begin-frame-scheduling"] };
                for s in switches { cl.append_switch(Some(&CefString::from(*s))); }
                // Linux's GPU mode (redesign-8-gpu.md 3.3): ANGLE on EGL and
                // X11, as CEF's own sample adds them (CEF issue 3953); on
                // Wayland CEF gives no frame at all (5.1 finding 3).
                if gpu && cfg!(target_os = "linux") {
                    cl.append_switch_with_value(Some(&CefString::from("use-angle")), Some(&CefString::from("gl-egl")));
                    cl.append_switch_with_value(Some(&CefString::from("ozone-platform")), Some(&CefString::from("x11")));
                }
                // Windows' GPU mode: Chromium on the app's adapter (3.3, 3.5:
                // the LUID settles it), "high,low" as Chromium reads it. A
                // texture from another adapter fails the check or its first
                // frame, which is 3.6's fallback.
                #[cfg(windows)]
                if crate::slots::mode() == crate::gpu::Mode::Gpu {
                    if let Some(luid) = crate::slots::with(|s| s.app.as_ref().map(|a| a.adapter)).filter(|l| *l != 0) {
                        let v = format!("{},{}", (luid >> 32) as u32 as i32, luid as u32);
                        cl.append_switch_with_value(Some(&CefString::from("use-adapter-luid")), Some(&CefString::from(v.as_str())));
                    }
                }
                // Sign-ins to CEF's GetAuthCredentials (views.rs: the Server
                // and homepool proxies answer there). Without it CEF 156
                // hands them to Chrome's own prompt, which a windowless view
                // never shows: the proxy's sign-in failed
                // (ERR_INVALID_AUTH_CREDENTIALS) and no Server tab loaded
                // (aeefa9cb).
                cl.append_switch(Some(&CefString::from("disable-chrome-login-prompt")));
                // Under the test driver no keyring: cookies' key in the
                // profile itself. A suite's private session bus has no
                // secret service, and the first page that needs cookies
                // waited 25 s and more on the portal's RetrieveSecret
                // (FINDINGS-ELECTRON 2); nor is the person's keyring read.
                if std::env::var_os("CRUNDI_TEST_PORT").is_some() {
                    cl.append_switch_with_value(Some(&CefString::from("password-store")), Some(&CefString::from("basic")));
                    // A suite runs on its own X server (xvfb-run): never on the
                    // person's Wayland desktop, which Chromium otherwise finds
                    // by XDG_SESSION_TYPE and the default socket even with
                    // WAYLAND_DISPLAY unset (round 10). The GPU mode adds it above.
                    if cfg!(target_os = "linux") && !gpu {
                        cl.append_switch_with_value(Some(&CefString::from("ozone-platform")), Some(&CefString::from("x11")));
                    }
                    // Never the PC's own camera or microphone under the test
                    // driver: Chromium's fake ones (a moving test picture and
                    // a beep), or a video file's frames (CRUNDI_TEST_CAMERA_FILE,
                    // a .y4m or .mjpeg); CRUNDI_TEST_CAMERA=none: no camera at all.
                    match std::env::var("CRUNDI_TEST_CAMERA").as_deref() {
                        Ok("none") => {}
                        _ => cl.append_switch(Some(&CefString::from("use-fake-device-for-media-stream"))),
                    }
                    if let Ok(f) = std::env::var("CRUNDI_TEST_CAMERA_FILE") { cl.append_switch_with_value(Some(&CefString::from("use-file-for-fake-video-capture")), Some(&CefString::from(f.as_str()))); }
                    // Nor its speakers: a page's sound (a video, a widget's
                    // audio) is played to nobody.
                    cl.append_switch(Some(&CefString::from("mute-audio")));
                }
            }
        }
    }
}

/// A panic in the host (a CEF callback aborts on one): its words and where,
/// on stderr and in host-panic.log beside the profiles, before the abort
/// (the app's log may lose the host's last lines).
fn panic_hook() {
    std::panic::set_hook(Box::new(|info| {
        let bt = std::backtrace::Backtrace::force_capture();
        let text = format!("[browser host] panic: {info}\n{bt}\n");
        eprintln!("{text}");
        let _ = std::fs::write(common::cef_root().join("host-panic.log"), text);
    }));
}

fn main() {
    let host = std::env::args().any(|a| a == proc::FLAG);
    if host { panic_hook(); }
    let helper = std::env::args().any(|a| a.starts_with("--type="));
    #[cfg(target_os = "macos")]
    {
        let loader = mac::load_framework(helper);
        std::mem::forget(loader);
    }
    let _ = cef::api_hash(cef::sys::CEF_API_VERSION_LAST, 0);
    let args = cef::args::Args::new();
    let mut app = cef_app::NativeApp::new();
    let code = cef::execute_process(Some(args.as_main_args()), Some(&mut app), std::ptr::null_mut());
    if code >= 0 { std::process::exit(code); }
    if host { host::run(); }
    if !helper { eprintln!("crundi-browser-host: the app starts this (with {}); it waits for the app's Hello on its link", proc::FLAG); }
    std::process::exit(2);
}
