//! This PC: the app, its terminals, this PC as a worker, widgets and the browser.

use super::{legacy, pages::PageView};
use gpui::*;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { legacy::page("device", &[("desktop", "App"), ("terminal", "Terminals"), ("pcworker", "Worker"), ("widgets", "Widgets and browser")], cx) }

pub fn news(cx: &App) -> Option<SharedString> {
    super::frame::know(cx, |k| (k.app["available"] == true).then(|| { let v = k.app["version"].as_str().unwrap_or(""); format!("{} of the app is available", if v.is_empty() { "An update" } else { v }).into() }))
}
