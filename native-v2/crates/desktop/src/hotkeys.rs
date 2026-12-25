//! The PC lock's system-wide keys (app/main.js 401-406, globalShortcut):
//! Ctrl+Shift+L the visible lock, Super+Shift+L the full one, wherever the
//! keys are. Linux under X11: a key grab on the root window (not under
//! Wayland, as Electron); Windows: RegisterHotKey. A key that another app
//! holds is logged ("taken by another app") and the in-window binding
//! (lib.rs bind_keys) still works.
//!
//! The keys are heard on a thread of their own; each press is queued and
//! the area's pump acts on it (`take`), as the tray's picks.

use std::sync::Mutex;

static PRESSED: Mutex<Vec<&'static str>> = Mutex::new(Vec::new());
/// (accelerator, registered) for the driver.
static REGISTERED: Mutex<Vec<(&'static str, bool)>> = Mutex::new(Vec::new());

fn pressed(mode: &'static str) { PRESSED.lock().unwrap().push(mode); crundi_webview::wake(); }

/// The presses since the last pump: "visible" or "full".
pub fn take() -> Vec<&'static str> { std::mem::take(&mut *PRESSED.lock().unwrap()) }
pub fn has_presses() -> bool { !PRESSED.lock().unwrap().is_empty() }

fn registered(acc: &'static str, ok: bool) {
    if !ok { crundi_shell::lifecycle::log_line(&format!("[lock] {acc} is taken by another app")); }
    REGISTERED.lock().unwrap().push((acc, ok));
}

/// What the driver sees: each accelerator and whether it is held.
pub fn props() -> serde_json::Value {
    serde_json::json!(REGISTERED.lock().unwrap().iter().map(|(a, ok)| serde_json::json!({ "accelerator": a, "registered": ok })).collect::<Vec<_>>())
}

// ─── Settings › PIN and PC lock: the words under it (the slot `pin-keys`) ───

/// The web's words, true for this PC: a key another program holds is left out,
/// and where neither can be had at all (Wayland, macOS) the keys of Crundi's own window are named.
fn words(keys: &[(&'static str, bool)]) -> String {
    const REST: &str = "from here or the phone you can unlock it at once. Hey Cru still works while it is locked.";
    if keys.is_empty() { return format!("In Crundi's own window: Ctrl + Shift + L locks it with the screen visible, Super + Shift + L in full. Elsewhere, lock it from here, the tray or the phone. There only the PIN opens it; {REST}"); }
    let name = |a: &str| if a.starts_with("Super") { "Super + Shift + L" } else { "Ctrl + Shift + L" };
    let does = |a: &str| if a.starts_with("Super") { "in full" } else { "with the screen visible" };
    let (held, taken): (Vec<&(&str, bool)>, Vec<&(&str, bool)>) = keys.iter().partition(|k| k.1);
    let taken = if taken.is_empty() { String::new() } else { format!("Another program uses {}. ", taken.iter().map(|k| name(k.0)).collect::<Vec<_>>().join(" and ")) };
    match held.as_slice() {
        [] => format!("{taken}Lock it from here, the tray or the phone. On the PC only the PIN opens it; {REST}"),
        [a] => format!("On the PC: {} locks it {}. {taken}There only the PIN opens it; {REST}", name(a.0), does(a.0)),
        [a, b, ..] => format!("On the PC: {} locks it {}, {} {}. There only the PIN opens it; {REST}", name(a.0), does(a.0), name(b.0), does(b.0)),
    }
}

pub fn settings_part(_: &mut gpui::Window, _: &mut gpui::App) -> gpui::AnyElement {
    use crundi_theme::T;
    use gpui::{IntoElement as _, ParentElement as _, Styled as _};
    let text = words(&REGISTERED.lock().unwrap());
    gpui::div().w_full().text_size(T::TX_DESC).line_height(gpui::relative(T::LH)).text_color(T::t2()).child(text).into_any_element()
}

/// Register both (once, at start).
pub fn start() { platform::start(); }

#[cfg(target_os = "linux")]
mod platform {
    use x11rb::connection::Connection;
    use x11rb::protocol::xproto::{ConnectionExt as _, GrabMode, ModMask};
    use x11rb::protocol::Event;

    const XK_L: u32 = 0x006c;

    pub fn start() {
        // Not under Wayland (no global keys there); nor with no X display.
        if std::env::var("XDG_SESSION_TYPE").is_ok_and(|t| t == "wayland") && std::env::var_os("WAYLAND_DISPLAY").is_some() { return; }
        if std::env::var_os("DISPLAY").is_none() { return; }
        std::thread::Builder::new().name("global-keys".into()).spawn(run).ok();
    }

    fn run() {
        let Ok((conn, screen)) = x11rb::connect(None) else { return };
        let root = conn.setup().roots[screen].root;
        let (min, max) = (conn.setup().min_keycode, conn.setup().max_keycode);
        let Some(map) = conn.get_keyboard_mapping(min, max - min + 1).ok().and_then(|c| c.reply().ok()) else { return };
        let per = map.keysyms_per_keycode as usize;
        let Some(code) = map.keysyms.chunks(per.max(1)).position(|k| k.contains(&XK_L)).map(|i| min + i as u8) else { return };
        // Each also with Caps Lock and Num Lock on (they are modifiers to X).
        let extra = [ModMask::from(0u16), ModMask::LOCK, ModMask::M2, ModMask::LOCK | ModMask::M2];
        for (acc, mods) in [("CommandOrControl+Shift+L", ModMask::CONTROL | ModMask::SHIFT), ("Super+Shift+L", ModMask::M4 | ModMask::SHIFT)] {
            let ok = extra.iter().all(|e| conn.grab_key(true, root, mods | *e, code, GrabMode::ASYNC, GrabMode::ASYNC).ok().and_then(|c| c.check().ok()).is_some());
            super::registered(acc, ok);
        }
        let _ = conn.flush();
        while let Ok(ev) = conn.wait_for_event() {
            if let Event::KeyPress(k) = ev {
                if k.detail != code { continue; }
                let st = u16::from(k.state);
                let (ctrl, sup) = (st & u16::from(ModMask::CONTROL) != 0, st & u16::from(ModMask::M4) != 0);
                if sup && !ctrl { super::pressed("full"); } else if ctrl && !sup { super::pressed("visible"); }
            }
        }
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, MOD_WIN};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY};

    pub fn start() {
        std::thread::Builder::new().name("global-keys".into()).spawn(|| unsafe {
            let l = 'L' as u32;
            let a = RegisterHotKey(std::ptr::null_mut(), 1, MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT, l) != 0;
            super::registered("CommandOrControl+Shift+L", a);
            let b = RegisterHotKey(std::ptr::null_mut(), 2, MOD_WIN | MOD_SHIFT | MOD_NOREPEAT, l) != 0;
            super::registered("Super+Shift+L", b);
            if !a && !b { return; }
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                if msg.message == WM_HOTKEY { super::pressed(if msg.wParam == 2 { "full" } else { "visible" }); }
            }
        }).ok();
    }
}

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
mod platform {
    pub fn start() {}
}

#[cfg(test)]
mod tests {
    use super::words;
    use core::prelude::v1::test;
    const C: &str = "CommandOrControl+Shift+L";
    const S: &str = "Super+Shift+L";

    #[test]
    fn a_key_is_named_only_where_it_can_be_had() {
        assert_eq!(words(&[(C, true), (S, true)]), "On the PC: Ctrl + Shift + L locks it with the screen visible, Super + Shift + L in full. There only the PIN opens it; from here or the phone you can unlock it at once. Hey Cru still works while it is locked.");
        assert!(words(&[(C, false), (S, true)]).starts_with("On the PC: Super + Shift + L locks it in full. Another program uses Ctrl + Shift + L. There only the PIN"));
        assert!(words(&[(C, false), (S, false)]).starts_with("Another program uses Ctrl + Shift + L and Super + Shift + L. Lock it from here, the tray or the phone."));
        // Wayland, macOS: no key for the whole system, so those of Crundi's own window (they stay).
        assert!(words(&[]).starts_with("In Crundi's own window: Ctrl + Shift + L locks it with the screen visible, Super + Shift + L in full. Elsewhere, lock it from here, the tray or the phone. There only the PIN"));
    }
}
