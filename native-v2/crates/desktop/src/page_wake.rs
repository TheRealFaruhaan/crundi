//! Shown on arrival (docs/build/redesign-8-gpu.md section 4): the pages'
//! frames reach the screen without waiting for the pump.
//!
//! The link's reader thread (webview client.rs) checks each frame and wakes
//! this task on the UI thread (webview page.rs `set_waker`). It takes every
//! waiting frame (`page::take`): the changed rectangles into each page's
//! texture, the half given back, and the view that draws the page notified,
//! nothing else. It sleeps until the next wake: no timer, no rest after
//! itself (GPUI still draws at most once a display refresh). Titles,
//! cursors, dialogs and network events stay with the pump and its 8 ms rest.

use crundi_webview as web;
use futures::{channel::mpsc, StreamExt};
use gpui::{App, AsyncApp};
use std::{cell::RefCell, sync::OnceLock};

static TX: OnceLock<mpsc::UnboundedSender<()>> = OnceLock::new();

thread_local! {
    static RX: RefCell<Option<mpsc::UnboundedReceiver<()>>> = const { RefCell::new(None) };
}

/// At the area's init, before any page: the reader wakes this task, not the pump.
pub(crate) fn init() {
    let (tx, rx) = mpsc::unbounded::<()>();
    let _ = TX.set(tx);
    RX.with(|r| *r.borrow_mut() = Some(rx));
    web::page::set_waker(|| if let Some(t) = TX.get() { let _ = t.unbounded_send(()); });
}

/// Once the window is up (once a run): the task.
pub(crate) fn start(cx: &mut App) {
    let Some(mut rx) = RX.with(|r| r.borrow_mut().take()) else { return };
    cx.spawn(async move |cx: &mut AsyncApp| {
        while rx.next().await.is_some() {
            // Every wake that came meanwhile is this take's.
            while rx.try_recv().is_ok() {}
            cx.update(|cx| web::page::take(None, cx));
        }
    }).detach();
}
