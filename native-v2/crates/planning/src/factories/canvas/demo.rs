//! The canvas by itself, in the driver's hands: until the editor (N7) and the run screen (N8) take it, this is how it
//! is looked at in the client. `factories-canvas open <mode> <file>` shows it in a window of its own, over the
//! client's (the file: `{ factory, validation, run, live, events, dry, onward }`), the other actions press,
//! read and close it. Only the driver reaches this: no button of the client opens it.

use super::{edit::Edit, CanvasView, Mode, Source};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

struct Shown { view: Entity<CanvasView>, source: Entity<Source>, window: AnyWindowHandle }
impl Global for Shown {}

/// The canvas filling a window, under the client's menus and toasts.
struct Frame { view: Entity<CanvasView>, ask: AnyView, toast: Entity<w::ToastLayer> }
impl Render for Frame {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().relative().size_full().bg(T::bg0()).font_family(T::SANS).text_color(T::t1()).child(self.view.clone()).child(self.ask.clone()).child(self.toast.clone())
    }
}

/// One driver action, by its first word.
pub fn drive(args: &[String], cx: &mut App) -> Value {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let num = |i: usize| a(i).parse::<f32>().unwrap_or(0.0);
    if a(0) == "open" { return open(&a(1), &a(2), num(3), num(4), cx); }
    let Some((view, source, window)) = cx.try_global::<Shown>().map(|s| (s.view.clone(), s.source.clone(), s.window)) else { return json!({ "error": "no canvas" }) };
    let (act, key) = (a(0), Keystroke::parse_with_os(&a(1), OperatingSystem::Linux).ok());
    let done = window.update(cx, |_, window, cx| {
        match act.as_str() {
            "fit" => view.update(cx, |v, cx| v.fit(false, cx)),
            "zoom" => view.update(cx, |v, cx| v.zoom_at(num(1), num(2), num(3), cx)),
            "pan" => view.update(cx, |v, cx| v.pan_by(num(1), num(2), cx)),
            "select" => view.update(cx, |v, cx| v.show_step(&a(1), cx)),
            "line" => view.update(cx, |v, cx| v.select(Some(super::Pick::Edge(a(1))), cx)),
            "none" => view.update(cx, |v, cx| v.select(None, cx)),
            "fold" => view.update(cx, |v, cx| v.fold(&[a(1)], a(2) != "open", cx)),
            "fold-all" => view.update(cx, |v, cx| v.fold_all(a(1) != "open", cx)),
            "follow" => view.update(cx, |v, cx| v.set_follow(a(1) != "off", cx)),
            "tidy" => view.update(cx, |v, cx| v.tidy(cx)),
            "undo" => view.update(cx, |v, cx| v.undo(cx)),
            "redo" => view.update(cx, |v, cx| v.redo(cx)),
            "connect" => { view.update(cx, |v, cx| v.edit(Edit::Connect { source: a(1), handle: a(2), target: a(3) }, cx)); }
            "place" => return view.read(cx).place_of(&a(1), &a(2), cx).map_or(Value::Null, |p| json!({ "x": f32::from(p.x), "y": f32::from(p.y) })),
            // The pointer: press, move, release at a place of the window ("down", "move", "up"; "right" for the menu).
            "mouse" => {
                let at = point(px(num(2)), px(num(3)));
                let (b, m) = (if a(1) == "right" { MouseButton::Right } else { MouseButton::Left }, Modifiers::default());
                let e = match a(1).as_str() {
                    "move" => PlatformInput::MouseMove(MouseMoveEvent { position: at, pressed_button: None, modifiers: m }),
                    "drag" => PlatformInput::MouseMove(MouseMoveEvent { position: at, pressed_button: Some(b), modifiers: m }),
                    "up" => PlatformInput::MouseUp(MouseUpEvent { button: b, position: at, modifiers: m, click_count: 1 }),
                    _ => PlatformInput::MouseDown(MouseDownEvent { button: b, position: at, modifiers: m, click_count: 1, first_mouse: false }),
                };
                window.dispatch_event(e, cx);
            }
            "key" => if let Some(k) = key { window.dispatch_keystroke(k, cx); },
            "run" => { let run = read(&a(1)); let live = a(2) != "then"; source.update(cx, |s, cx| s.set_run(run, live, cx)); }
            "close" => window.remove_window(),
            _ => {}
        }
        json!({ "ok": true, "state": view.read(cx).state(cx) })
    });
    if act == "close" { cx.remove_global::<Shown>(); return json!({ "ok": true }); }
    done.unwrap_or_else(|e| json!({ "error": e.to_string() }))
}

fn read(path: &str) -> Value { std::fs::read_to_string(path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null) }

fn open(mode: &str, file: &str, wide: f32, high: f32, cx: &mut App) -> Value {
    let v = read(file);
    let mode = match mode { "run" => Mode::Run, "panel" => Mode::Panel, "dry" => Mode::Dry, _ => Mode::Edit };
    let part = |k: &str| v.get(k).filter(|x| !x.is_null()).cloned();
    let mut s = match (part("run"), part("factory")) { (Some(r), _) => Source::of_run(r, v.get("live") != Some(&json!(false))), (None, Some(f)) => Source::of_factory(f), _ => return json!({ "error": "no factory in the file" }) };
    if let Some(x) = part("validation") { s.validation = std::sync::Arc::new(x); }
    s.onward = v.get("onward") == Some(&json!(true));
    if let (Some(run), Some(Value::Array(e))) = (&s.run, part("events")) { s.times = std::sync::Arc::new(crundi_core::flow::replay::times(&crundi_core::flow::replay::Line::of_run(run), &e)); }
    if let Some(d) = part("dry") { s.take_dry(&d); }
    if let Some(old) = cx.try_global::<Shown>().map(|s| s.window) { let _ = old.update(cx, |_, window, _| window.remove_window()); }
    let source = cx.new(|_| s);
    let view = cx.new(|cx| CanvasView::new(source.clone(), mode, cx));
    let (bounds, inner) = (Bounds { origin: point(px(0.), px(0.)), size: size(px(if wide > 0.0 { wide } else { 1440.0 }), px(if high > 0.0 { high } else { 900.0 })) }, view.clone());
    match cx.open_window(WindowOptions { window_bounds: Some(WindowBounds::Windowed(bounds)), titlebar: None, ..Default::default() }, |_, cx| { let (ask, toast) = (w::ask_layer(cx), w::toast_layer(cx)); cx.new(|_| Frame { view: inner, ask, toast }) }) {
        Ok(window) => { cx.set_global(Shown { view, source, window: window.into() }); json!({ "ok": true }) }
        Err(e) => json!({ "error": e.to_string() }),
    }
}
