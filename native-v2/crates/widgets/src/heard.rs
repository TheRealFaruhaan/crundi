//! For the test driver (next-2.md G, F38): what a window's modifiers-changed
//! listeners heard, as a view's own listener hears it: how many reports
//! reached the window and the last. `window.modifiers()` cannot tell (GPUI
//! sets it from the system on every activation, the report or none); a
//! listener hears only the reports that reached it, and a Ctrl or Shift let
//! go in another window and never reported here stays held for it.
//!
//! On the root of the main window (`Shell`) and of a panel window, only
//! while the test driver runs (`CRUNDI_TEST_PORT`): nothing otherwise. No
//! frame of its own: a listener is a part of the frames the window draws.

use gpui::{InteractiveElement, Modifiers, Window, WindowId};
use std::{cell::RefCell, collections::HashMap, sync::OnceLock};

thread_local! { static HEARD: RefCell<HashMap<WindowId, (u64, Modifiers)>> = RefCell::new(HashMap::new()); }

fn on() -> bool { static ON: OnceLock<bool> = OnceLock::new(); *ON.get_or_init(|| crundi_core::driver::port().is_some()) }

/// One report heard by `window` (the listener's own body; a test calls it too).
pub fn hear(window: WindowId, m: Modifiers) { HEARD.with_borrow_mut(|h| { let e = h.entry(window).or_insert((0, Modifiers::default())); e.0 += 1; e.1 = m; }); }

/// How many reports `window`'s listener heard and the last (none: 0 and nothing held).
pub fn heard(window: WindowId) -> (u64, Modifiers) { HEARD.with_borrow(|h| h.get(&window).copied().unwrap_or_default()) }

/// The listener on a window's root (while the driver runs).
pub fn listen<E: InteractiveElement>(root: E) -> E {
    if !on() && !cfg!(test) { return root; }
    root.on_modifiers_changed(|e, window: &mut Window, _| hear(window.window_handle().window_id(), e.modifiers))
}

/// The driver's words for it: `{ count, last: { control, shift, alt, platform } }`.
pub fn props(window: WindowId) -> serde_json::Value {
    let (n, m) = heard(window);
    serde_json::json!({ "count": n, "last": { "control": m.control, "shift": m.shift, "alt": m.alt, "platform": m.platform } })
}


#[cfg(test)]
mod tests {
    use gpui::{div, prelude::*, Context, FocusHandle, Modifiers, TestAppContext, Window};

    struct Root(FocusHandle);
    impl Render for Root {
        fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            if window.focused(cx).is_none() { window.focus(&self.0, cx); }
            super::listen(div().key_context("CrundiWindow").size_full().child(div().size_0().track_focus(&self.0)))
        }
    }

    /// The root's listener hears each report the window dispatches, and keeps the last.
    #[gpui::test]
    fn a_windows_listener_counts_the_reports_and_keeps_the_last(cx: &mut TestAppContext) {
        let (_, vcx) = cx.add_window_view(|_, cx| Root(cx.focus_handle()));
        vcx.run_until_parked();
        let id = vcx.update(|w, _| w.window_handle().window_id());
        assert_eq!(super::heard(id), (0, Modifiers::default()));
        vcx.simulate_modifiers_change(Modifiers { control: true, ..Default::default() });
        assert_eq!(super::heard(id), (1, Modifiers { control: true, ..Default::default() }));
        vcx.simulate_modifiers_change(Modifiers { control: true, shift: true, ..Default::default() });
        vcx.simulate_modifiers_change(Modifiers::default());
        assert_eq!(super::heard(id), (3, Modifiers::default()));
        assert_eq!(super::props(id)["count"], 3);
        assert_eq!(super::props(id)["last"]["control"], false);
    }
}
