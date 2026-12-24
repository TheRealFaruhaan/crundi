//! Pages Workspace shows live (the web's `<iframe>`, `<video>` and `<audio>`):
//! a PDF in a file window (feOpenViewer), and a PDF, video or audio in the
//! media lightbox (openMediaLightbox). The browser is the Desktop area's
//! (crates/desktop, crates/webview): it registers a host at its init
//! (`set_host`, the same hook as crundi_chat's live frames and
//! crundi_operations::web::set_host). The host makes the page's view the
//! first time a box is drawn (kept by `key`), and drops it when the box is
//! no longer drawn. Without a host (the browser not built in, or not
//! started), the box shows "Open" centred, which opens the address in the
//! system's browser (as the chat's frames do without one).
//!
//! A Global holds only this hook (ARCHITECTURE.md rule 1), read in render
//! of the window or lightbox that shows the page.

use crundi_theme::T;
use gpui::*;
use std::rc::Rc;

pub trait PageHost {
    /// The browser can show pages.
    fn started(&self) -> bool;
    /// An element drawing `url` live (it fills the box it is put in), its
    /// view kept by `key` across frames.
    fn frame(&self, key: &str, url: &str, window: &mut Window, cx: &mut App) -> AnyElement;
}

struct Host(Rc<dyn PageHost>);
impl Global for Host {}

/// The Desktop area's browser (at its init).
pub fn set_host(cx: &mut App, host: Rc<dyn PageHost>) { cx.set_global(Host(host)); }

/// Whether a page host is set and started (the driver's).
pub fn live(cx: &App) -> bool { cx.try_global::<Host>().is_some_and(|h| h.0.started()) }

/// The page live in a box (absolute, filling it), or "Open".
pub fn page(key: &str, url: &str, window: &mut Window, cx: &mut App) -> AnyElement {
    if let Some(h) = cx.try_global::<Host>().map(|h| h.0.clone()).filter(|h| h.started()) {
        return div().absolute().inset_0().child(h.frame(key, url, window, cx)).into_any_element();
    }
    let u = url.to_string();
    div().absolute().inset_0().flex().items_center().justify_center()
        .child(crundi_widgets::link(SharedString::from(format!("page-open-{key}")), "Open").text_size(T::TEXT_13)
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(move |_, _, cx| open(&u, cx)))
        .into_any_element()
}

/// "Open": an address with the sign-in in it never goes to the system's
/// browser (it would stay in its history); the file is fetched with the
/// sign-in and given to the system's program (shell's downloads::open).
fn open(url: &str, cx: &mut App) {
    let base = crundi_shell::api(cx).map(|a| a.base().trim_end_matches('/').to_string()).unwrap_or_default();
    match url.strip_prefix(base.as_str()).filter(|p| !base.is_empty() && p.starts_with('/')).and_then(|p| signed_in_path(p)) {
        Some(path) => { let name = path.split('?').next().unwrap_or("").rsplit('/').next().unwrap_or("").to_string(); crundi_shell::downloads::open(&path, &name, 0, cx) }
        None => cx.open_url(url),
    }
}

/// An /api path whose query carries `token=`, without it (None: no token in it).
fn signed_in_path(p: &str) -> Option<String> {
    let (path, q) = p.split_once('?')?;
    let kept: Vec<&str> = q.split('&').filter(|kv| !kv.starts_with("token=")).collect();
    if kept.len() == q.split('&').count() { return None; }
    Some(if kept.is_empty() { path.to_string() } else { format!("{path}?{}", kept.join("&")) })
}

#[cfg(test)]
mod tests {
    use core::prelude::v1::test;

    #[test]
    fn the_sign_in_never_leaves_in_an_address() {
        assert_eq!(super::signed_in_path("/api/media/raw/a1?token=x.y"), Some("/api/media/raw/a1".into()));
        assert_eq!(super::signed_in_path("/api/media/raw/a1?inline=1&token=x&b=2"), Some("/api/media/raw/a1?inline=1&b=2".into()));
        assert_eq!(super::signed_in_path("/api/files/dl/abc?inline=1"), None, "a download link has no sign-in in it");
        assert_eq!(super::signed_in_path("/api/x"), None);
    }
}
