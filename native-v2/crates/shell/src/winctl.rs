//! Moving and maximising the window from Crundi's own bar. GPUI's
//! `start_window_move` does nothing on Windows and its `zoom_window` only
//! maximises there (it never restores), so on Windows these go to the
//! window directly: the move is handed to Windows as a press on the caption
//! (posted, so it starts after GPUI's handler returns), and a maximised
//! window is restored. Elsewhere GPUI's own calls.

use gpui::Window;

/// Start moving the window with the mouse (the bar was pressed and dragged).
pub fn start_move(window: &mut Window) {
    #[cfg(windows)]
    if let Some(h) = hwnd(window) {
        use windows_sys::Win32::Foundation::POINT;
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::ReleaseCapture;
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetCursorPos, PostMessageW, HTCAPTION, WM_NCLBUTTONDOWN};
        unsafe {
            let mut p = POINT { x: 0, y: 0 };
            GetCursorPos(&mut p);
            // The screen point, packed as WM_NCLBUTTONDOWN carries it.
            let lp = ((p.y as u16 as u32) << 16 | (p.x as u16 as u32)) as isize;
            ReleaseCapture();
            PostMessageW(h, WM_NCLBUTTONDOWN, HTCAPTION as usize, lp);
        }
        return;
    }
    window.start_window_move();
}

/// Maximise the window, or restore it when it is maximised.
pub fn toggle_maximize(window: &mut Window) {
    #[cfg(windows)]
    if window.is_maximized() {
        if let Some(h) = hwnd(window) {
            use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindowAsync, SW_RESTORE};
            unsafe { ShowWindowAsync(h, SW_RESTORE); }
            return;
        }
    }
    window.zoom_window();
}

#[cfg(windows)]
fn hwnd(window: &Window) -> Option<windows_sys::Win32::Foundation::HWND> {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    match HasWindowHandle::window_handle(window).map(|h| h.as_raw()) {
        Ok(RawWindowHandle::Win32(h)) => Some(h.hwnd.get() as windows_sys::Win32::Foundation::HWND),
        _ => None,
    }
}
