//! The test driver's commands, answered on the UI thread (the protocol is
//! crundi_core::driver's): the window's own actions here, every area's
//! through the registry (unprefixed names are offered to each area in turn,
//! "<area>:<name>" to that area). It reads through the stores' handles and
//! acts through the same methods the views call; it **never** redraws the
//! window (ARCHITECTURE.md, "The test driver"): what an action changes
//! notifies the store it changed, as a click would.

use crundi_core::driver::Request;
use crundi_shell::{registry, Stores};
use gpui::*;
use serde_json::{json, Map, Value};
use std::sync::atomic::Ordering;

/// The gallery's two driver entries, set by main.rs when it opens the
/// gallery (debug builds; the floor's binary has none).
pub struct Gallery { pub show: fn(&str, &mut Window, &mut App) -> bool, pub state: fn(&App) -> Value }
pub static GALLERY: std::sync::OnceLock<Gallery> = std::sync::OnceLock::new();

pub fn handle(r: Request, stores: &Stores, window: &mut Window, cx: &mut App) {
    static KEYS: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if !KEYS.swap(true, Ordering::Relaxed) { give_keys(window); }
    let answer = match r.name() {
        "state" | "props" => json!({ "ok": true, "state": Value::Object(state(stores, window, cx)) }),
        "snapshot" => snapshot(window, &r.str("path")),
        "resize" => { window.resize(size(px(r.num("w") as f32), px(r.num("h") as f32))); json!({ "ok": true }) }
        "mouse" => { mouse(&r, window, cx); json!({ "ok": true }) }
        "key" => { key(&r, window, cx); json!({ "ok": true }) }
        "ui" => ui(&r, stores, window, cx),
        // Several commands in one turn of the UI, answered together: a double press. (A connection's
        // commands are answered one after another, so two sent apart can straddle the first's request.)
        "many" => {
            let cmds = r.cmd.get("cmds").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            let answers: Vec<Value> = cmds.into_iter().map(|cmd| {
                let (reply, got) = std::sync::mpsc::channel();
                handle(Request { cmd, reply }, stores, window, cx);
                got.try_recv().unwrap_or_else(|_| json!({ "ok": false, "error": "no answer" }))
            }).collect();
            json!({ "ok": answers.iter().all(|a| a["ok"] == true), "answers": answers })
        }
        other => json!({ "ok": false, "error": format!("unknown cmd {other}") }),
    };
    r.answer(answer);
}

/// The window a command is for (windows spec 3.10): `"window"` as the
/// `windows` list names it ("main", or a panel window's id); without it the
/// main one, never "the first". None: the main window is closed (Wayland's
/// hide, F127) and none was named. Err: the one named is not there.
pub fn window_for(r: &Request, cx: &App) -> Result<Option<AnyWindowHandle>, String> {
    let want = r.str("window");
    if want.is_empty() || want == "main" { return Ok(crundi_shell::main_window(cx)); }
    cx.windows().into_iter().find(|w| window_name(w.window_id(), cx) == want).map(Some).ok_or_else(|| format!("no window \"{want}\""))
}

/// A window's name in the driver: "main", a panel window's
/// "<project>/<key>", else its id.
fn window_name(id: WindowId, cx: &App) -> String {
    if crundi_shell::main_window(cx).is_some_and(|m| m.window_id() == id) { return "main".into(); }
    match crundi_workbench::window::name_of(cx, id) { Some(p) => format!("{}/{}", p.project, p.key), None => id.as_u64().to_string() }
}

/// Every window of ours, the main one first (windows spec 3.10): its name,
/// whether it is the main one, its project and panel (a panel window's;
/// null for the main one), its title, bounds, whether it is active and
/// visible, and how many frames it has drawn (`draws`: a still window's
/// stands still).
fn windows(window: &mut Window, cx: &mut App) -> Value {
    let here = window.window_handle().window_id();
    let toast_in = crundi_widgets::toast_window(cx);
    let info = |w: &Window, name: String, main: bool, cx: &App| {
        let b = w.bounds();
        let (project, panel) = name.split_once('/').map_or((Value::Null, Value::Null), |(p, k)| (json!(p), json!(k)));
        let toast = if toast_in == Some(w.window_handle().window_id()) { json!(crundi_widgets::toast_text(cx).to_string()) } else { json!("") };
        json!({ "id": name, "main": main, "project": project, "panel": panel, "title": null, "maximized": w.is_maximized(),
            "bounds": { "x": f32::from(b.origin.x) + x11_shift(w), "y": f32::from(b.origin.y), "w": f32::from(b.size.width), "h": f32::from(b.size.height) },
            "active": w.is_window_active(), "visible": w.is_visible(), "draws": w.crundi_frames(), "toast": toast,
            // What its modifiers-changed listener heard (next-2.md G, F38): not `held`, which GPUI sets on every activation.
            "heard": crundi_widgets::heard::props(w.window_handle().window_id()) })
    };
    // (This window is being updated: GPUI leaves it out of `cx.windows()`.)
    let name = window_name(here, cx);
    let main = name == "main";
    let mut all = vec![info(window, name, main, cx)];
    for h in cx.windows() {
        if h.window_id() == here { continue; }
        let name = window_name(h.window_id(), cx);
        let main = name == "main";
        if let Ok(v) = cx.update_window(h, |_, w, cx| info(w, name, main, cx)) { all.push(v); }
    }
    // A panel window's title, "<panel>, <project>", as the system was told it.
    let pws = crundi_workbench::window::props(cx);
    for v in all.iter_mut() {
        if let Some(p) = pws["open"].as_array().and_then(|o| o.iter().find(|p| p["name"] == v["id"])) { v["title"] = p["title"].clone(); }
    }
    all.sort_by_key(|v| !v["main"].as_bool().unwrap_or(false));
    Value::Array(all)
}

/// A window's x on the screen less its bounds' (the state's "window" and
/// the windows list): on X11 gpui makes the window 2 px right of where it
/// was asked (gpui-pre-linux x11/window.rs, create_window's
/// `bounds.origin.x + 2`) and keeps the asked origin as its bounds while no
/// window manager says otherwise, as under the tests' Xvfb. A capture at the
/// asked x took 2 px of the bare screen at the left and lost 2 at the right;
/// a pointer moved by the system landed 2 px short.
fn x11_shift(window: &Window) -> f32 {
    let x11 = cfg!(target_os = "linux") && std::env::var_os("WAYLAND_DISPLAY").is_none() && std::env::var_os("DISPLAY").is_some();
    if x11 && !window.is_maximized() && !window.is_fullscreen() { 2. } else { 0. }
}

/// With the window closed to hide it (Wayland, F127): the tray's state and picks.
pub fn windowless(r: Request) {
    let name = match r.name() { "ui" => r.str("name"), "props" => "state".into(), n => n.to_string() };
    let args = r.args();
    let answer = match crundi_desktop::windowless_driver(&name, &args) {
        Some(v) if name == "state" => json!({ "ok": true, "state": v }),
        Some(v) => v,
        None => json!({ "ok": false, "error": "the window is closed (hidden to the tray)" }),
    };
    r.answer(answer);
}

/// The window's state: the session, the live link's counters, the
/// projects, the tab, and every area's own.
fn state(stores: &Stores, window: &mut Window, cx: &mut App) -> Map<String, Value> {
    let mut m = Map::new();
    let s = stores.session.read(cx);
    let live = s.stats().map(|st| json!({ "connects": st.connects.load(Ordering::Relaxed), "silentDrops": st.silent_drops.load(Ordering::Relaxed), "streams": st.streams.load(Ordering::Relaxed) })).unwrap_or(Value::Null);
    m.insert("signedIn".into(), json!(s.signed_in()));
    // The page id this client sends on /ws and with each of Cru's turns (next-2.md D; CRUNDI_TEST_PAGE_ID names it).
    m.insert("page".into(), json!(crundi_core::api::page_id()));
    m.insert("online".into(), json!(s.online));
    m.insert("signinError".into(), json!(s.signin_error));
    m.insert("signinStep".into(), json!(format!("{:?}", s.step)));
    m.insert("live".into(), live);
    let p = stores.projects.read(cx);
    m.insert("projects".into(), json!(p.list.iter().map(|x| x.alias.clone()).collect::<Vec<_>>()));
    m.insert("worktreeCounts".into(), json!(p.list.iter().map(|x| (x.alias.clone(), Value::from(x.worktrees))).collect::<serde_json::Map<String, Value>>()));
    m.insert("project".into(), json!(p.open));
    m.insert("home".into(), json!(p.open_parent()));
    m.insert("tab".into(), json!(stores.nav.read(cx).tab));
    m.insert("worktrees".into(), crundi_shell::worktrees::props(cx));
    m.insert("menu".into(), crundi_widgets::menu_props(cx));
    m.insert("dialog".into(), crundi_widgets::ask_props(cx));
    m.insert("notices".into(), crundi_shell::notices::props(cx));
    m.insert("toast".into(), json!(crundi_widgets::toast_text(cx).to_string()));
    m.insert("renders".into(), crundi_core::driver::renders());
    if let Some(g) = GALLERY.get() { m.insert("gallery".into(), (g.state)(cx)); }
    // The window as the system has it: active (mapped, in front, with the
    // keys: on Wayland, the compositor's "activated"), its bounds.
    let b = window.bounds();
    // (And the keys it takes for held: next-2.md G, a Ctrl or Shift left held after a window switch.)
    let k = window.modifiers();
    m.insert("window".into(), json!({ "active": window.is_window_active(), "gliding": window.gliding(), "x": f32::from(b.origin.x) + x11_shift(window), "y": f32::from(b.origin.y), "w": f32::from(b.size.width), "h": f32::from(b.size.height),
        "held": { "control": k.control, "shift": k.shift, "alt": k.alt, "platform": k.platform }, "heard": crundi_widgets::heard::props(window.window_handle().window_id()) }));
    m.insert("windows".into(), windows(window, cx));
    for a in registry::list(cx) {
        // Merged one level deep: two areas each giving "areas": {<theirs>}
        // keep both (a plain extend let the last area's replace the others').
        if let Some(f) = &a.state {
            if let Value::Object(o) = f(stores, window, cx) {
                for (k, v) in o {
                    match (m.get_mut(&k), v) {
                        (Some(Value::Object(have)), Value::Object(add)) => have.extend(add),
                        (_, v) => { m.insert(k, v); }
                    }
                }
            }
        }
    }
    m
}

fn ui(r: &Request, stores: &Stores, window: &mut Window, cx: &mut App) -> Value {
    let name = r.str("name");
    let a = |i| r.arg(i);
    let session = stores.session.clone();
    match name.as_str() {
        "check-server" => session.update(cx, |s, cx| s.check_server(&a(0), cx)),
        "sign-in-password" => session.update(cx, |s, cx| s.sign_in_password(&a(0), &a(1), &a(2), cx)),
        "sign-out" => session.update(cx, |s, cx| s.sign_out("", cx)),
        "select-project" => stores.projects.update(cx, |p, cx| p.pick(&a(0), cx)),
        "tab" => stores.nav.update(cx, |n, cx| n.show_tab(&a(0), cx)),
        "drawer" => stores.nav.update(cx, |n, cx| n.set_drawer(a(0) == "true", cx)),
        "stub" => crundi_core::driver::push_stub(&a(0), serde_json::from_str(&a(1)).unwrap_or(Value::Null)),
        "dialog-answer" => { let v = r.args().get(1).cloned(); if !crundi_widgets::ask_answer(a(0) == "true", v, window, cx) { crundi_widgets::close_dialog(window, cx) } }
        // Words into the open dialog's first box, not sent (next-2.md: the side question).
        "dialog-type" => { crundi_widgets::ask_type(&a(0), window, cx); }
        "menu-pick" => { crundi_widgets::menu_pick(&a(0), window, cx); }
        // A press on a question's own button, by its label (Clean up's Keep those, F85).
        "dialog-pick" => { crundi_widgets::ask_pick(&a(0), window, cx); }
        "toasts-clear" => crundi_widgets::clear_toasts(window, cx),
        // Worktrees (next-4.md E): the rail's arrow and groups, a worktree's menu, the project's, its dialogs, opening one.
        "wt-toggle" => crundi_shell::worktrees::toggle(&a(0), cx),
        "wt-group" => crundi_shell::worktrees::toggle_group(&a(0), crundi_core::worktrees::Kind::read(&a(1)), cx),
        "wt-menu" => { let at = crundi_widgets::Placement::At(window.viewport_size().center()); crundi_shell::wt_menu::open_for(stores, &a(0), &a(1), at, cx) }
        "wt-project-menu" => { let at = crundi_widgets::Placement::At(window.viewport_size().center()); crundi_shell::project_menu::open_for(stores, &a(0), at, cx) }
        "wt-new" => crundi_shell::wt_menu::new_worktree(&a(0), window, cx),
        "wt-remove" => crundi_shell::wt_menu::remove(&a(0), &a(1), window, cx),
        "wt-open" => { crundi_shell::wt_menu::open(stores, &a(0), &a(1), cx); }
        "fold" => stores.nav.update(cx, |n, cx| n.toggle_fold(cx)),
        // The updater's state as its status would bring it (the notices strip's pictures).
        "notice-update" => crundi_shell::notices::set_update(cx, &serde_json::from_str(&a(0)).unwrap_or(Value::Null)),
        // The window's × (or the system's close), as a click on it.
        "window-close" => crundi_shell::close_window(window, cx),
        // Where a control is on screen, by its words or tip (a real click's target).
        "find" => return match crundi_widgets::find::find(&a(0), window) {
            Some(b) => json!({ "ok": true, "x": f32::from(b.origin.x), "y": f32::from(b.origin.y), "w": f32::from(b.size.width), "h": f32::from(b.size.height) }),
            None => json!({ "ok": false, "error": "not on screen" }),
        },
        // The top bar's minute tick held ("off") or let go ("on"), F122.
        "usage-clock" => stores.usage.update(cx, |u, cx| u.hold(a(0) == "off", cx)),
        // The gallery's section (debug builds, CRUNDI_GALLERY: gallery.rs).
        "gallery" => if !GALLERY.get().is_some_and(|g| (g.show)(&a(0), window, cx)) { return json!({ "ok": false, "error": format!("no gallery section {}", a(0)) }) },
        "toast" => { let k = match a(0).as_str() { "error" => crundi_widgets::Toast::Error, "success" => crundi_widgets::Toast::Success, _ => crundi_widgets::Toast::Info }; crundi_widgets::toast(window, cx, a(1), k); }
        _ => {
            let (area, short) = match name.split_once(':') { Some((a, n)) => (Some(a.to_string()), n.to_string()), None => (None, name.clone()) };
            for ar in registry::list(cx) {
                if area.as_deref().is_some_and(|x| x != ar.name) { continue; }
                if let Some(f) = &ar.test_ui { if let Some(v) = f(stores, &short, &r.args(), window, cx) { return v; } }
            }
            return json!({ "ok": false, "error": format!("unknown ui action {name}") });
        }
    }
    json!({ "ok": true })
}

fn point_of(r: &Request) -> Point<Pixels> { point(px(r.num("x") as f32), px(r.num("y") as f32)) }

/// The pointer, as a person's: move, click, dblclick, tripleclick, down,
/// up, leave, wheel (dx, dy); drag: down here, moves with the left button
/// held to (toX, toY) in `steps` (default 8), up there (F20). mods: shift,
/// ctrl, alt, meta (a shift-click).
pub fn mouse(r: &Request, window: &mut Window, cx: &mut App) {
    let p = point_of(r);
    let mods: Vec<String> = r.cmd.get("mods").and_then(|m| m.as_array()).map(|m| m.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
    let has = |k: &[&str]| mods.iter().any(|m| k.iter().any(|x| m.eq_ignore_ascii_case(x)));
    let m = Modifiers { control: has(&["ctrl", "control"]), shift: has(&["shift"]), alt: has(&["alt"]), platform: has(&["meta", "cmd", "super"]), ..Default::default() };
    let mv = |w: &mut Window, cx: &mut App, b: Option<MouseButton>| { w.dispatch_event(PlatformInput::MouseMove(MouseMoveEvent { position: p, pressed_button: b, modifiers: m }), cx); };
    let down = |w: &mut Window, cx: &mut App, n: usize| { w.dispatch_event(PlatformInput::MouseDown(MouseDownEvent { button: MouseButton::Left, position: p, modifiers: m, click_count: n, first_mouse: false }), cx); };
    let up = |w: &mut Window, cx: &mut App, n: usize| { w.dispatch_event(PlatformInput::MouseUp(MouseUpEvent { button: MouseButton::Left, position: p, modifiers: m, click_count: n }), cx); };
    match r.str("kind").as_str() {
        "click" => { mv(window, cx, None); down(window, cx, 1); up(window, cx, 1); }
        "dblclick" => { mv(window, cx, None); down(window, cx, 1); up(window, cx, 1); down(window, cx, 2); up(window, cx, 2); }
        "tripleclick" => { mv(window, cx, None); for n in 1..=3 { down(window, cx, n); up(window, cx, n); } }
        "drag" => {
            mv(window, cx, None);
            down(window, cx, 1);
            let to = point(px(r.num("toX") as f32), px(r.num("toY") as f32));
            let steps = (r.num("steps") as usize).clamp(1, 200);
            let steps = if r.cmd.get("steps").is_some() { steps } else { 8 };
            for i in 1..=steps {
                let f = i as f32 / steps as f32;
                let at = point(p.x + (to.x - p.x) * f, p.y + (to.y - p.y) * f);
                window.dispatch_event(PlatformInput::MouseMove(MouseMoveEvent { position: at, pressed_button: Some(MouseButton::Left), modifiers: m }), cx);
            }
            window.dispatch_event(PlatformInput::MouseUp(MouseUpEvent { button: MouseButton::Left, position: to, modifiers: m, click_count: 1 }), cx);
        }
        "down" => { mv(window, cx, None); down(window, cx, 1); }
        "up" => { mv(window, cx, Some(MouseButton::Left)); up(window, cx, 1); }
        "leave" => { window.dispatch_event(PlatformInput::MouseExited(MouseExitEvent { position: p, pressed_button: None, modifiers: m }), cx); }
        "wheel" => {
            mv(window, cx, None);
            // dx: sideways (a touchpad's swipe), pixels as a touchpad sends.
            // precise: a touchpad's step (it glides on when the steps stop);
            // lines: a mouse wheel's notches (never glides). Neither: pixels
            // that never glide, so the suites' offsets stay exact.
            let (dx, dy) = (r.num("dx") as f32, r.num("dy") as f32);
            let flag = |k: &str| r.cmd.get(k).and_then(|v| v.as_bool()).unwrap_or(false);
            let delta = if flag("lines") { ScrollDelta::Lines(point(dx, dy)) } else { ScrollDelta::Pixels(point(px(dx), px(dy))) };
            let ev = ScrollEvent { position: p, delta, modifiers: m, touch_phase: TouchPhase::Moved, source: ScrollSource::Pointer };
            // steps (every ms apart, default 12): a touchpad's burst, sent at
            // once but each timed as the hardware sends them (a driver command
            // per step comes slower than a touchpad under Xvfb).
            let steps = (r.num("steps") as usize).clamp(1, 200);
            if flag("precise") && r.cmd.get("steps").is_some() {
                let every = if r.cmd.get("every").is_some() { r.num("every") as u64 } else { 12 };
                for i in 0..steps {
                    window.set_scroll_age(std::time::Duration::from_millis(every * (steps - 1 - i) as u64));
                    window.dispatch_event(PlatformInput::Scroll(ev.clone()), cx);
                }
                return;
            }
            if !flag("precise") { window.set_no_glide(); }
            window.dispatch_event(PlatformInput::Scroll(ev), cx);
        }
        // A move with buttons: ["left"] is one with the button held.
        _ => { let held = r.cmd.get("buttons").and_then(|b| b.as_array()).is_some_and(|b| b.iter().any(|x| x.as_str() == Some("left"))); mv(window, cx, held.then_some(MouseButton::Left)) }
    }
}

/// A key press and release to the focused element; a named key (Escape,
/// Return, Up…) or text (each character typed); mods: ctrl, shift, alt, meta.
fn key(r: &Request, window: &mut Window, cx: &mut App) {
    let mods: Vec<String> = r.cmd.get("mods").and_then(|m| m.as_array()).map(|m| m.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
    // The Slint client's names ("Control", "Shift", "Alt", "Meta") and short ones.
    let has = |k: &[&str]| mods.iter().any(|m| k.iter().any(|x| m.eq_ignore_ascii_case(x)));
    let modifiers = Modifiers { control: has(&["ctrl", "control"]), shift: has(&["shift"]), alt: has(&["alt"]), platform: has(&["meta", "cmd", "super"]), ..Default::default() };
    let text = r.str("text");
    let named = match text.as_str() {
        "Escape" => Some("escape"), "Return" => Some("enter"), "Backspace" => Some("backspace"), "Tab" => Some("tab"),
        "Backtab" => Some("tab"), "Insert" => Some("insert"), "Up" => Some("up"), "Down" => Some("down"), "Left" => Some("left"),
        "Right" => Some("right"), "Home" => Some("home"), "End" => Some("end"), "Delete" => Some("delete"), "Space" => Some("space"),
        // A row's menu from the keys (Shift+F10, the Menu key).
        "F10" => Some("f10"), "Menu" => Some("menu"),
        _ => None,
    };
    // dispatch_keystroke, as the platform: the key bindings first, then the
    // focused text input's handler gets the typed character (F20).
    // "phase": "down" presses and holds, "up" lets go (a held shortcut: Cru's push to talk); else both.
    let phase = r.str("phase");
    let press = |key: String, ch: Option<String>, modifiers: Modifiers, window: &mut Window, cx: &mut App| {
        let ks = Keystroke { modifiers, key, key_char: ch };
        if phase != "up" { window.dispatch_keystroke(ks.clone(), cx); }
        if phase != "down" { window.dispatch_event(PlatformInput::KeyUp(KeyUpEvent { keystroke: ks }), cx); }
    };
    match named {
        Some(k) => {
            let m = if text == "Backtab" { Modifiers { shift: true, ..modifiers } } else { modifiers };
            let ch = (k == "space" && !modifiers.control && !modifiers.platform).then(|| " ".to_string());
            press(k.into(), ch, m, window, cx)
        }
        None => for c in text.chars() {
            let k = c.to_lowercase().to_string();
            let typed = (!modifiers.control && !modifiers.platform).then(|| c.to_string());
            press(k, typed, Modifiers { shift: modifiers.shift || c.is_uppercase(), ..modifiers }, window, cx);
        },
    }
}

/// The window takes the keys, as a person's window does (F109). Under Xvfb
/// there is no window manager, so nothing ever gives the window the X input
/// focus: GPUI then sees it inactive and sends no focus or blur events (a
/// text box's caret never stops, `watch_focus` never fires), unlike on any
/// display. Once, at the driver's first command (the window is mapped).
#[cfg(target_os = "linux")]
fn give_keys(window: &Window) {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use x11rb::protocol::xproto::{ConnectionExt as _, InputFocus};
    let id = match HasWindowHandle::window_handle(window).map(|h| h.as_raw()) {
        Ok(RawWindowHandle::Xlib(h)) => h.window as u32,
        Ok(RawWindowHandle::Xcb(h)) => h.window.get(),
        _ => return,
    };
    if let Ok((c, _)) = x11rb::connect(None) {
        let _ = c.set_input_focus(InputFocus::PARENT, id, x11rb::CURRENT_TIME).map(|ck| ck.check());
    }
}
#[cfg(not(target_os = "linux"))]
fn give_keys(_: &Window) {}

/// The window's top left on the root, as X has it.
#[cfg(target_os = "linux")]
fn x_place(id: u64) -> Option<(i64, i64)> {
    use x11rb::protocol::xproto::ConnectionExt as _;
    use x11rb::connection::Connection as _;
    let (c, n) = x11rb::connect(None).ok()?;
    let root = c.setup().roots.get(n)?.root;
    let t = c.translate_coordinates(id as u32, root, 0, 0).ok()?.reply().ok()?;
    Some((t.dst_x.max(0) as i64, t.dst_y.max(0) as i64))
}
#[cfg(not(target_os = "linux"))]
fn x_place(_: u64) -> Option<(i64, i64)> { None }

/// The window as drawn: xwd of its X window, as a PNG (ImageMagick's
/// convert; under Xvfb on the server). GPUI draws with wgpu: no snapshot of its own.
pub fn snapshot(window: &mut Window, path: &str) -> Value {
    use raw_window_handle::{HasWindowHandle as _, RawWindowHandle};
    let id = match window.window_handle().map(|h| h.as_raw()) {
        Ok(RawWindowHandle::Xlib(h)) => h.window as u64,
        Ok(RawWindowHandle::Xcb(h)) => h.window.get() as u64,
        _ => return json!({ "ok": false, "error": "snapshots need X11 (Xvfb)" }),
    };
    let cmd = format!("xwd -silent -id {id} | convert xwd:- png:{path}");
    let xwd = match std::process::Command::new("sh").arg("-c").arg(&cmd).stderr(std::process::Stdio::null()).status() {
        Ok(s) if s.success() => return json!({ "ok": true, "path": path }),
        Ok(s) => format!("xwd/convert failed: {s}"),
        Err(e) => e.to_string(),
    };
    // Where xwd or ImageMagick is missing (the owner's PC): the whole
    // virtual display grabbed by ffmpeg (no pointer drawn), cut to the
    // window's place and size in device pixels, kept inside the display (a
    // window reaching past its edge would make a sized grab fail).
    let (b, k) = (window.bounds(), window.scale_factor());
    let at = |v: Pixels| (f32::from(v) * k).round().max(0.) as i64;
    // Where X has it (GPUI's origin was 2 px off it under Xvfb: a strip of
    // the root at the left, and the window's right edge cut).
    let (x, y) = x_place(id).unwrap_or((at(b.origin.x), at(b.origin.y)));
    let display = std::env::var("DISPLAY").unwrap_or_else(|_| ":0".into());
    let grab = std::process::Command::new("ffmpeg")
        .args(["-loglevel", "error", "-y", "-f", "x11grab", "-draw_mouse", "0", "-i"]).arg(&display)
        .arg("-vf").arg(format!("crop=min(iw-{x}\\,{w}):min(ih-{y}\\,{h}):{x}:{y}", w = at(b.size.width), h = at(b.size.height)))
        .args(["-frames:v", "1"]).arg(path)
        .output();
    match grab {
        Ok(o) if o.status.success() => json!({ "ok": true, "path": path, "by": "ffmpeg" }),
        Ok(o) => json!({ "ok": false, "error": format!("{xwd}; ffmpeg failed: {}: {}", o.status, String::from_utf8_lossy(&o.stderr).trim()) }),
        Err(e) => json!({ "ok": false, "error": format!("{xwd}; no ffmpeg: {e}") }),
    }
}
