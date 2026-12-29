//! A panel in a window of its own (docs/build/redesign-8-windows.md 3.3 to
//! 3.11; DS › Panels in their own window). The same panel moved, never a
//! second copy: its `PanelFrame` (header and body, the kind's views as they
//! stand) leaves the workbench's map and is this window's root view's child;
//! back, it goes into the map again. The old host always lets go first.
//!
//! `PanelWindow` is the root view (in gpui-component's `Root`, as the main
//! window, so its edge, radius and resize edges are the main window's): one
//! row, the panel's header as the title bar, the body under it, the window's
//! own layers (`w::layers`), key context `CrundiWindow` and a focus root.
//! It asks the gate before it draws anything (3.8): Shut draws an empty
//! `bg0`; ReadOnly (the PC locked, its screen visible) draws the panel under
//! a cover that takes every press, wheel and key.
//!
//! Out: the header dragged outside the main window, or "Open in its own
//! window" (the Workbench's `go_out`). Back: ×, the system's close, Alt F4,
//! "Back to the workbench" (`back`: its own place, or where a new panel goes
//! if that is gone), or the icon dragged over the workbench (W1): let go
//! outside this window, X11, Windows and macOS find the main window by the
//! windows' places; on Wayland, which says nobody's place, the main window's
//! next pointer event within 250 ms has the point (`take_dock`).
//!
//! What is remembered (3.5): `crundi_core::panel_windows`, written 500 ms
//! after the last change and at quitting; opened again after sign-in.
//!
//! Keys (3.9), one place, here:
//!
//! | Key | In a panel window |
//! | --- | --- |
//! | Typing, Esc, copy, paste, undo, find, a panel's own keys | the panel, as in the workbench |
//! | Ctrl K (jump) | raises the main window with the list open |
//! | The "+" menu, a project, a tab | nothing: they have no keys |
//! | Alt F4, Cmd W | back to the workbench |
//! | Ctrl Shift L, Super Shift L (lock) | locks, from any window (the desktop's app-wide actions) |
//! | Cru's push to talk | works; Cru answers in the main window, which is not raised |
//! | Notes' and voice's app-wide keys | only for the window that has their view |

use crate::{head::WinHead, Frame, HeadAct, Host, PanelFrame, PanelId};
use crundi_core::panel_windows::{self as pw, Entry};
use crundi_shell::Gate;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::Root;
use std::{rc::Rc, time::{Duration, Instant}};

/// The shadow Root draws round a client-decorated window on Linux, each
/// side: the window is that much larger than the panel it holds.
#[cfg(any(target_os = "linux", target_os = "freebsd"))]
pub const INSET: f32 = 20.;
#[cfg(not(any(target_os = "linux", target_os = "freebsd")))]
pub const INSET: f32 = 0.;

/// How long after a let-go outside a panel window the main window's next
/// pointer event docks the panel (Wayland's "enter", 3.4).
const DOCK_WAIT: Duration = Duration::from_millis(250);
/// Written this long after the last change (3.5).
const SAVE_AFTER: Duration = Duration::from_millis(500);

/// One open panel window.
struct Open { id: PanelId, handle: AnyWindowHandle, view: WeakEntity<PanelWindow>, last: Entry }

/// A window closed by the gate (the PC locked in full, kid mode, the server
/// screen, too old): its panel kept as it stands, opened again after.
struct Hidden { id: PanelId, frame: Entity<PanelFrame>, last: Entry }

#[derive(Default)]
struct Wins {
    open: Vec<Open>,
    hidden: Vec<Hidden>,
    /// A panel let go outside its window, waiting for the main window's pointer.
    dock: Option<(PanelId, Instant)>,
    save: Option<Task<()>>,
    /// The account whose list was opened again (once per sign-in).
    restored: String,
    /// The options every window of the app opens with (the app's id and icon).
    base: Option<Rc<dyn Fn() -> WindowOptions>>,
    /// The gate as last heard.
    gate: Option<Gate>,
}
impl Global for Wins {}

fn wins(cx: &mut App) -> &mut Wins { cx.default_global::<Wins>() }

/// The app gives the options its windows share (`app_id`, icon,
/// decorations), so the desktop groups panel windows with the main one.
pub fn set_base(cx: &mut App, f: impl Fn() -> WindowOptions + 'static) { wins(cx).base = Some(Rc::new(f)); }

/// Running on Wayland (no window says its place there).
fn wayland() -> bool {
    #[cfg(any(target_os = "linux", target_os = "freebsd"))]
    { gpui::guess_compositor() == "Wayland" }
    #[cfg(not(any(target_os = "linux", target_os = "freebsd")))]
    { false }
}

/// The window panel `key` of `project` has of its own (3.10).
pub fn window_of(cx: &App, project: &str, key: &str) -> Option<AnyWindowHandle> {
    cx.try_global::<Wins>()?.open.iter().find(|o| o.id.project == project && o.id.key == key).map(|o| o.handle)
}

/// Every panel window: its panel and its handle.
pub fn all(cx: &App) -> Vec<(PanelId, AnyWindowHandle)> {
    cx.try_global::<Wins>().map(|w| w.open.iter().map(|o| (o.id.clone(), o.handle)).collect()).unwrap_or_default()
}

/// The projects with a panel window (open for `keep`, 3.6), hidden ones too.
pub fn projects(cx: &App) -> Vec<String> {
    let Some(w) = cx.try_global::<Wins>() else { return vec![] };
    let mut v: Vec<String> = w.open.iter().map(|o| o.id.project.clone()).chain(w.hidden.iter().map(|h| h.id.project.clone())).collect();
    v.sort();
    v.dedup();
    v
}

/// The panel window in front, if one of ours is: its panel and its title
/// (for Cru's "looking at", 3.10).
pub fn front(cx: &App) -> Option<(PanelId, String)> {
    let a = cx.active_window()?.window_id();
    let o = cx.try_global::<Wins>()?.open.iter().find(|o| o.handle.window_id() == a)?;
    Some((o.id.clone(), o.view.upgrade().map(|v| v.read(cx).shown.clone()).unwrap_or_default()))
}

/// A panel window's name for the driver ("<project>/<key>") and its panel.
pub fn name_of(cx: &App, id: WindowId) -> Option<PanelId> {
    cx.try_global::<Wins>()?.open.iter().find(|o| o.handle.window_id() == id).map(|o| o.id.clone())
}

/// The frame of panel `key` (of the open project, else any) in a window of its own.
pub(crate) fn frame_of(cx: &App, key: &str) -> Option<Entity<PanelFrame>> {
    let w = cx.try_global::<Wins>()?;
    let open = crundi_shell::project(cx);
    let pick = |o: &&Open| o.id.key == key;
    let o = w.open.iter().filter(pick).find(|o| o.id.project == open).or_else(|| w.open.iter().find(pick))?;
    o.view.upgrade()?.read(cx).frame.clone()
}

/// The panel windows as the driver lists them: name, project, key, title,
/// and what its header says.
pub fn props(cx: &App) -> serde_json::Value {
    let Some(w) = cx.try_global::<Wins>() else { return serde_json::json!({ "open": [], "hidden": [] }) };
    let open: Vec<serde_json::Value> = w.open.iter().map(|o| {
        let v = o.view.upgrade();
        let title = v.as_ref().map(|v| v.read(cx).title.clone()).unwrap_or_default();
        let dragging = v.as_ref().is_some_and(|v| v.read(cx).dragging);
        serde_json::json!({ "name": format!("{}/{}", o.id.project, o.id.key), "project": o.id.project, "key": o.id.key, "title": title, "dragging": dragging,
            "w": o.last.w, "h": o.last.h, "max": o.last.max })
    }).collect();
    let hidden: Vec<serde_json::Value> = w.hidden.iter().map(|h| serde_json::json!({ "project": h.id.project, "key": h.id.key })).collect();
    serde_json::json!({ "open": open, "hidden": hidden, "dock": w.dock.as_ref().map(|d| format!("{}/{}", d.0.project, d.0.key)) })
}

/// Raise panel `key` of `project`'s window (the "+" menu, the jump list, a
/// notification, Cru): true when it has one. Nothing is raised while the
/// gate is shut (S9).
pub fn raise(cx: &mut App, project: &str, key: &str) -> bool {
    let Some(h) = window_of(cx, project, key) else { return false };
    if crundi_shell::gate(cx) == Gate::Shut { return true; }
    let _ = h.update(cx, |_, window, _| window.activate_window());
    true
}

/// The whose-list key: this server and the person signed in there.
fn account(cx: &App) -> Option<String> {
    let s = crundi_shell::try_stores(cx)?;
    let se = s.session.read(cx);
    if !se.signed_in() { return None; }
    let who = if se.who.is_empty() { se.username.clone() } else { se.who.clone() };
    Some(pw::account(&se.server, &who))
}

/// Something about the windows changed: written 500 ms after the last one,
/// only while the gate is open (a locked or signed-out client keeps the
/// list it had).
pub(crate) fn changed(cx: &mut App) {
    crundi_shell::keep::set_windowed(cx, projects(cx));
    if crundi_shell::gate(cx) != Gate::Open { return; }
    let t = cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(SAVE_AFTER).await;
        let _ = cx.update(|cx| { wins(cx).save = None; save_now(cx); });
    });
    wins(cx).save = Some(t);
}

/// Write the list now (at quitting, and 500 ms after a change).
pub fn save_now(cx: &mut App) {
    let Some(acct) = account(cx) else { return };
    if crundi_shell::gate(cx) != Gate::Open { return; }
    let w = wins(cx);
    w.save = None;
    let list: Vec<Entry> = w.open.iter().map(|o| o.last.clone()).chain(w.hidden.iter().map(|h| h.last.clone())).collect();
    pw::set(&acct, list);
}

/// Open a window for `frame` (out of the workbench, or opened again):
/// `size` the window's, `at` its corner on the screens where the system
/// lets it be placed, `front` whether it takes the focus.
pub(crate) fn open(id: PanelId, frame: Entity<PanelFrame>, want: Size<Pixels>, at: Option<Point<Pixels>>, front: bool, max: bool, cx: &mut App) {
    if id.key.starts_with("pend:") { return; }
    let mut opts = cx.try_global::<Wins>().and_then(|w| w.base.clone()).map(|f| f()).unwrap_or_default();
    let min = size(px(pw::MIN_W + 2. * INSET), px(pw::MIN_H + 2. * INSET));
    let mut sz = want.max(&min);
    // At a point: wholly on the screen it is on (or the nearest), at its own size, and that
    // screen named to the system (pw::fit: else Windows gives a whole screen, round 15).
    let at = at.map(|o| {
        let shown = cx.displays();
        let screens: Vec<pw::Screen> = shown.iter().map(|d| { let b = d.visible_bounds(); pw::Screen { name: String::new(), b: (f32::from(b.origin.x), f32::from(b.origin.y), f32::from(b.size.width), f32::from(b.size.height)) } }).collect();
        let Some((i, (x, y), (w, h))) = pw::fit((f32::from(o.x), f32::from(o.y)), (f32::from(sz.width), f32::from(sz.height)), &screens) else { return o };
        opts.display_id = Some(shown[i].id());
        sz = size(px(w), px(h));
        point(px(x), px(y))
    });
    let bounds = match at { Some(o) => Bounds::new(o, sz), None => Bounds::centered(None, sz, cx) };
    opts.window_bounds = Some(if max { WindowBounds::Maximized(bounds) } else { WindowBounds::Windowed(bounds) });
    opts.window_min_size = Some(min);
    opts.titlebar = None;
    opts.window_decorations = Some(WindowDecorations::Client);
    opts.focus = front;
    opts.show = true;
    let last = Entry { project: id.project.clone(), key: id.key.clone(), w: f32::from(sz.width), h: f32::from(sz.height), max, at: at.map(|p| (f32::from(p.x), f32::from(p.y))), screen: String::new() };
    let id2 = id.clone();
    let made = cx.open_window(opts, move |window, cx| {
        let v = cx.new(|cx| PanelWindow::new(id2.clone(), frame, window, cx));
        let handle = window.window_handle();
        wins(cx).open.push(Open { id: id2.clone(), handle, view: v.downgrade(), last });
        // The system's close and Alt F4 put it back (3.3).
        let me = v.downgrade();
        window.on_window_should_close(cx, move |window, cx| { if let Some(m) = me.upgrade() { m.update(cx, |m, cx| m.back(None, window, cx)); } true });
        cx.new(|cx| Root::new(v, window, cx))
    });
    if made.is_err() { log::warn!("a panel window for {}/{} did not open", id.project, id.key); }
    changed(cx);
}

/// Take panel `id` back from its window (the window closes): for the
/// Workbench's dock, which then holds it.
pub(crate) fn give_back(id: &PanelId, cx: &mut App) -> Option<Entity<PanelFrame>> {
    let at = cx.try_global::<Wins>()?.open.iter().position(|o| o.id == *id)?;
    let o = wins(cx).open.remove(at);
    crundi_shell::presence::set_panel_focused(o.handle.window_id(), &o.id.project, false, cx);
    let frame = o.view.upgrade().and_then(|v| v.update(cx, |v, _| v.frame.take()));
    let _ = o.handle.update(cx, |_, window, _| window.remove_window());
    changed(cx);
    frame
}

/// The panel let go outside its window, on Wayland: the main window's
/// pointer within 250 ms docks it (taken once).
pub(crate) fn take_dock(cx: &mut App) -> Option<PanelId> {
    let d = cx.try_global::<Wins>()?.dock.as_ref()?;
    if d.1.elapsed() > DOCK_WAIT { wins(cx).dock = None; return None; }
    wins(cx).dock.take().map(|d| d.0)
}

/// A dock is waiting (the workbench's pointer listener looks only then).
pub(crate) fn dock_waiting(cx: &App) -> bool { cx.try_global::<Wins>().is_some_and(|w| w.dock.is_some()) }

/// The gate moved (3.8): Shut closes every panel window at once, its panel
/// kept to open again after (signed out: dropped with everything else);
/// Open again opens the kept ones, not in front; ReadOnly leaves them in
/// sight under their cover, menus closed, the main window given the focus.
pub fn sync_gate(cx: &mut App) {
    let g = crundi_shell::gate(cx);
    // (Only when it moved: the session changes often, and nothing is drawn for it.
    // Shut with a window still open is put right whatever the last one was.)
    let last = wins(cx).gate.replace(g);
    if last == Some(g) && !(g == Gate::Shut && !wins(cx).open.is_empty()) { return; }
    match g {
        Gate::Shut => {
            let signed_in = crundi_shell::try_stores(cx).is_some_and(|s| s.session.read(cx).signed_in());
            let open = std::mem::take(&mut wins(cx).open);
            if open.is_empty() { return; }
            for o in open {
                crundi_shell::presence::set_panel_focused(o.handle.window_id(), &o.id.project, false, cx);
                let frame = o.view.upgrade().and_then(|v| v.update(cx, |v, _| v.frame.take()));
                let _ = o.handle.update(cx, |_, window, _| window.remove_window());
                match frame {
                    Some(frame) if signed_in => wins(cx).hidden.push(Hidden { id: o.id, frame, last: o.last }),
                    // Signed out (S5): nothing of it is kept; its place stays in the layout.
                    _ => if let Some(wb) = crate::workbench(cx) { wb.update(cx, |w, cx| w.forget_out(&o.id, cx)); },
                }
            }
            crundi_shell::keep::set_windowed(cx, projects(cx));
        }
        Gate::Open => {
            let hidden = std::mem::take(&mut wins(cx).hidden);
            for h in hidden {
                let at = h.last.at.map(|(x, y)| point(px(x), px(y)));
                open(h.id, h.frame, size(px(h.last.w), px(h.last.h)), at, false, h.last.max, cx);
            }
            for o in cx.try_global::<Wins>().map(|w| w.open.iter().map(|o| o.view.clone()).collect::<Vec<_>>()).unwrap_or_default() {
                if let Some(v) = o.upgrade() { v.update(cx, |_, cx| cx.notify()); }
            }
        }
        Gate::ReadOnly => {
            for (h, v) in cx.try_global::<Wins>().map(|w| w.open.iter().map(|o| (o.handle, o.view.clone())).collect::<Vec<_>>()).unwrap_or_default() {
                let _ = h.update(cx, |_, window, cx| w::menu_close(window, cx));
                if let Some(v) = v.upgrade() { v.update(cx, |_, cx| cx.notify()); }
            }
            if let Some(m) = crundi_shell::main_window(cx) { let _ = m.update(cx, |_, window, _| window.activate_window()); }
        }
    }
}

/// After sign-in, once the projects are known: the person's windows on this
/// server opened again (3.5), at most 12, not in front, each panel that is
/// still there (`exists`), placed on the screens there are now.
pub(crate) fn restore(exists: impl Fn(&Entry) -> bool, mut make: impl FnMut(&PanelId, &mut App) -> Option<Entity<PanelFrame>>, cx: &mut App) {
    let Some(acct) = account(cx) else { return };
    if cx.try_global::<Wins>().is_some_and(|w| w.restored == acct) { return; }
    // (Not yet while the gate is not open: tried again when it moves.)
    if crundi_shell::gate(cx) != Gate::Open { return; }
    wins(cx).restored = acct.clone();
    let list = pw::to_open(&pw::list(&acct), exists);
    let screens: Vec<pw::Screen> = cx.displays().iter().map(|d| { let b = d.bounds(); pw::Screen { name: screen_name(d.as_ref()), b: (f32::from(b.origin.x), f32::from(b.origin.y), f32::from(b.size.width), f32::from(b.size.height)) } }).collect();
    let main = cx.primary_display().map(|d| screen_name(d.as_ref())).and_then(|n| screens.iter().find(|s| s.name == n).cloned());
    for e in list {
        let id = PanelId { project: e.project.clone(), key: e.key.clone() };
        if window_of(cx, &id.project, &id.key).is_some() { continue; }
        let Some(frame) = make(&id, cx) else { continue };
        let (at, (w, h)) = pw::place(&e, &screens, main.as_ref());
        let at = if wayland() { None } else { at.map(|(x, y)| point(px(x), px(y))) };
        open(id, frame, size(px(w), px(h)), at, false, e.max, cx);
    }
}

/// Signed out (or another person): the next sign-in opens its own list.
pub(crate) fn signed_out(cx: &mut App) { wins(cx).restored.clear(); }

fn screen_name(d: &dyn PlatformDisplay) -> String { d.uuid().map(|u| u.to_string()).unwrap_or_else(|_| format!("{:?}", d.id())) }

pub struct PanelWindow {
    id: PanelId,
    frame: Option<Entity<PanelFrame>>,
    focus: FocusHandle,
    seen_focus: Option<FocusHandle>,
    /// The icon pressed (window px), and whether it has moved: being dragged back.
    press: Option<Point<Pixels>>,
    dragging: bool,
    /// The title the system has ("<panel>, <project>"), and the panel's part.
    title: String,
    shown: String,
    online: bool,
    /// The panel's width as last laid out (the window less its edge).
    inner: Rc<std::cell::Cell<f32>>,
    ptt_held: bool,
    _subs: Vec<Subscription>,
}

impl PanelWindow {
    fn new(id: PanelId, frame: Entity<PanelFrame>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let me = cx.weak_entity();
        frame.update(cx, |f, cx| f.head().update(cx, |h, cx| h.set_host(Host::Window(me), cx)));
        // Its size, place and screen kept as they change (3.5).
        let mut subs = vec![
            cx.observe_window_bounds(window, |this: &mut PanelWindow, window, cx| { this.note_place(window, cx); changed(cx); }),
            // Somebody is there, in this window's project (presence, 3.10's Seen).
            cx.observe_window_activation(window, |this: &mut PanelWindow, window, cx| crundi_shell::presence::set_panel_focused(window.window_handle().window_id(), &this.id.project, window.is_window_active(), cx)),
        ];
        // The server lost and back (S7): drawn again only when that moved.
        let online = crundi_shell::try_stores(cx).is_none_or(|s| s.session.read(cx).online);
        if let Some(st) = crundi_shell::try_stores(cx) {
            subs.push(cx.observe(&st.session, |this: &mut PanelWindow, s, cx| { let on = s.read(cx).online; if on != this.online { this.online = on; cx.notify(); } }));
        }
        let w0 = f32::from(window.viewport_size().width) - 2. * INSET;
        PanelWindow { id, frame: Some(frame), focus: cx.focus_handle(), seen_focus: None, press: None, dragging: false, title: String::new(), shown: String::new(), online, inner: Rc::new(std::cell::Cell::new(w0)), ptt_held: false, _subs: subs }
    }

    pub fn id(&self) -> &PanelId { &self.id }

    /// The icon is being dragged back (its title's click is then no rename).
    pub(crate) fn dragged(&self) -> bool { self.dragging }

    /// Where it is now, as the list keeps it.
    fn note_place(&self, window: &Window, cx: &mut App) {
        let b = window.bounds();
        let max = window.is_maximized();
        let d = window.display(cx);
        let screen = d.as_ref().map(|d| screen_name(d.as_ref())).unwrap_or_default();
        // (From its screen's corner, so another screen there later takes it as far in: pw::place.)
        let o = d.map(|d| d.bounds().origin).unwrap_or_default();
        let at = (!wayland()).then(|| (f32::from(b.origin.x - o.x), f32::from(b.origin.y - o.y)));
        let id = self.id.clone();
        if let Some(o) = wins(cx).open.iter_mut().find(|o| o.id == id) {
            if !max { o.last.w = f32::from(b.size.width); o.last.h = f32::from(b.size.height); o.last.at = at; }
            o.last.max = max;
            o.last.screen = screen;
        }
    }

    /// What its header asks.
    pub(crate) fn head_act(&mut self, act: HeadAct, window: &mut Window, cx: &mut Context<Self>) {
        match act {
            HeadAct::Press(p) => { self.press = Some(p); self.dragging = false; }
            HeadAct::Back => self.back(None, window, cx),
            HeadAct::Close => self.close_panel(window, cx),
            HeadAct::Maximize => crundi_shell::winctl::toggle_maximize(window),
            HeadAct::TextSize(d) => if let Some(z) = crate::kind_of(cx, &self.id.key).and_then(|k| k.zoom) { z(&self.id.key, d as i32, cx); },
            // About the workbench: nothing here.
            HeadAct::Focus | HeadAct::Pin | HeadAct::Full | HeadAct::SplitRight | HeadAct::SplitDown | HeadAct::MoveLeft | HeadAct::MoveRight | HeadAct::OwnWindow => {}
        }
    }

    /// Back to the workbench (×, the system's close, Alt F4, the row; or
    /// let go over it at `at`, the main window's point): this window lets
    /// go first, then the workbench takes it.
    pub(crate) fn back(&mut self, at: Option<Point<Pixels>>, window: &mut Window, cx: &mut Context<Self>) {
        let Some(frame) = self.frame.take() else { return };
        let id = self.id.clone();
        wins(cx).open.retain(|o| o.id != id);
        crundi_shell::presence::set_panel_focused(window.window_handle().window_id(), &id.project, false, cx);
        window.remove_window();
        cx.defer(move |cx| {
            match crate::workbench(cx) {
                Some(wb) => wb.update(cx, |w, cx| w.take_back(id, frame, at, cx)),
                None => drop(frame),
            }
            changed(cx);
        });
    }

    /// "Close panel": the kind closes it as the workbench's × does (a chat's
    /// server closes the chat); then the window goes and its leaf with it.
    fn close_panel(&mut self, _window: &mut Window, cx: &mut Context<Self>) {
        let id = self.id.clone();
        cx.defer(move |cx| if let Some(wb) = crate::workbench(cx) { wb.update(cx, |w, cx| w.close_out(id, cx)); });
    }

    /// The icon let go at `p` (this window's px). Over itself: nothing. Else
    /// by the windows' places where the system says them; on Wayland the
    /// main window's next pointer has it.
    fn drop_back(&mut self, p: Point<Pixels>, window: &mut Window, cx: &mut Context<Self>) {
        let was = self.dragging;
        self.press = None;
        self.dragging = false;
        cx.notify();
        if !was { return; }
        let vp = window.viewport_size();
        if p.x >= px(0.) && p.y >= px(0.) && p.x < vp.width && p.y < vp.height { return; }
        if wayland() {
            wins(cx).dock = Some((self.id.clone(), Instant::now()));
            return;
        }
        let screen = window.bounds().origin + p;
        let Some(main) = crundi_shell::main_window(cx) else { return };
        let Ok(mb) = main.update(cx, |_, w, _| w.bounds()) else { return };
        if !mb.contains(&screen) { return; }
        // (The main window above it: on X11 a panel window over the main one
        // counts as over the main one only where it is not itself, which the
        // let-go outside this window already says.)
        let at = screen - mb.origin;
        self.back(Some(at), window, cx);
    }

    /// Ctrl K from a panel window: the main window raised, the jump list open there.
    fn jump(&mut self, cx: &mut Context<Self>) {
        let Some(main) = crundi_shell::main_window(cx) else { return };
        let stores = crundi_shell::stores(cx);
        cx.defer(move |cx| { let _ = main.update(cx, |_, window, cx| { window.activate_window(); crundi_shell::jump::open(&stores, cx); }); });
    }

    fn project_name(&self, cx: &App) -> String {
        let p = crundi_shell::stores(cx).projects.read(cx);
        p.list.iter().find(|x| x.alias == self.id.project).map(|x| x.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| self.id.project.clone())
    }
}

impl Render for PanelWindow {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("panel-window");
        let gate = crundi_shell::gate(cx);
        // Shut: nothing of the panel, ever (the gate closes the window too).
        let Some(frame) = self.frame.clone().filter(|_| gate != Gate::Shut) else {
            if gate == Gate::Shut { cx.defer(sync_gate); }
            return div().size_full().bg(T::bg0()).into_any_element();
        };
        if window.focused(cx).is_none() { window.focus(&self.focus, cx); }
        // As the Shell (F137): a focus change draws one more frame, for what its listeners changed.
        let now = window.focused(cx);
        if now != self.seen_focus {
            self.seen_focus = now;
            let me = cx.entity_id();
            window.on_next_frame(move |_, cx| cx.notify(me));
        }
        let project = self.project_name(cx);
        let head = frame.read(cx).head().clone();
        let shown = head.read(cx).title_now(cx);
        let title = format!("{shown}, {project}");
        if title != self.title { window.set_window_title(&title); self.title = title; self.shown = shown; }
        let inner = self.inner.get().max(pw::MIN_W);
        let f = Frame { w: inner, full: false, pinned: false, focused: true, can_left: false, can_right: false, window: true };
        frame.update(cx, |p, cx| p.set_frame(f, cx));
        head.update(cx, |h, cx| h.set_win(WinHead { project, dragging: self.dragging, online: self.online }, cx));
        let locked = gate == Gate::ReadOnly;
        // The panel's width, measured as laid out: a change draws once more.
        let (cell, me) = (self.inner.clone(), cx.entity_id());
        let measure = canvas(move |b, _, cx| { let w = f32::from(b.size.width); if (cell.get() - w).abs() > 0.5 { cell.set(w); cx.defer(move |cx| cx.notify(me)); } }, |_, _, _, _| {}).absolute().inset_0();
        // The icon being dragged back: the pointer anywhere, while pressed.
        let drag = self.press.is_some().then(|| { let me = cx.weak_entity(); canvas(|_, _, _| {}, move |_, _, window, _| {
            let m = me.clone();
            window.on_mouse_event(move |e: &MouseMoveEvent, phase, _, cx| if phase == DispatchPhase::Bubble {
                let _ = m.update(cx, |this, cx| {
                    let Some(from) = this.press else { return };
                    if e.pressed_button != Some(MouseButton::Left) { this.press = None; if this.dragging { this.dragging = false; cx.notify(); } return; }
                    let d = e.position - from;
                    if !this.dragging && (f32::from(d.x).abs() > 6. || f32::from(d.y).abs() > 6.) { this.dragging = true; cx.notify(); }
                });
            });
            let m = me.clone();
            window.on_mouse_event(move |e: &MouseUpEvent, phase, window, cx| if phase == DispatchPhase::Bubble && e.button == MouseButton::Left {
                let _ = m.update(cx, |this, cx| this.drop_back(e.position, window, cx));
            });
        }).absolute().size_0() });
        // (What its modifiers-changed listeners hear, for the driver: next-2.md G.)
        w::heard::listen(div().key_context("CrundiWindow").id("panel-window").relative().size_full().bg(T::bg1()).text_color(T::t1()).text_size(T::TX).font(crundi_theme::ui_font()))
            .when(self.dragging, |d| d.cursor_grabbing())
            .child(div().absolute().size_0().track_focus(&self.focus))
            // Every move of the pointer, for the tips; a press or the wheel is somebody there.
            .child(canvas(|_, _, _| {}, |_, _, window, _| {
                window.on_mouse_event(|_: &MouseMoveEvent, phase, _, cx| if phase == DispatchPhase::Capture { w::tip::pointer_moved(); crundi_shell::presence::note_input(cx); });
                window.on_mouse_event(|_: &MouseDownEvent, phase, _, cx| if phase == DispatchPhase::Capture { crundi_shell::presence::note_input(cx); });
            }).absolute().size_0())
            .capture_key_down(cx.listener(move |this, e: &KeyDownEvent, window, cx| {
                // Locked with the screen in sight: no key reaches the panel (S2).
                if crundi_shell::gate(cx) != Gate::Open { cx.stop_propagation(); return; }
                crundi_shell::presence::note_input(cx);
                if crundi_shell::ptt::matches(&crundi_shell::ptt::get(), &e.keystroke) {
                    cx.stop_propagation();
                    if !this.ptt_held && !e.is_held { this.ptt_held = true; crundi_shell::run_action(&crundi_shell::stores(cx), "cru-ptt", window, cx); }
                }
                let k = &e.keystroke;
                // Alt F4, Cmd W: back to the workbench (3.9).
                if (k.key == "f4" && k.modifiers.alt && !k.modifiers.control) || (k.key == "w" && k.modifiers.platform && cfg!(target_os = "macos")) { cx.stop_propagation(); this.back(None, window, cx); }
            }))
            .capture_key_up(cx.listener(|this, e: &KeyUpEvent, window, cx| {
                if this.ptt_held && crundi_shell::ptt::releases(&crundi_shell::ptt::get(), &e.keystroke.key) { this.ptt_held = false; crundi_shell::run_action(&crundi_shell::stores(cx), "cru-ptt-up", window, cx); }
            }))
            // Ctrl K: the main window's jump list (a page or a terminal that keeps the key keeps it).
            .on_key_down(cx.listener(|this, e: &KeyDownEvent, window, cx| {
                if crundi_shell::jump::is_ctrl_k(&e.keystroke) && crundi_shell::jump::keys_free(window, cx) { cx.stop_propagation(); this.jump(cx); }
            }))
            .child(div().relative().size_full().child(frame.cached(StyleRefinement::default().size_full())).child(measure))
            // Locked, in sight: a cover that takes every press and wheel (S2).
            .when(locked, |d| d.child(div().id("panel-window-locked").absolute().inset_0().occlude()
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation()).on_scroll(|_, _, cx| cx.stop_propagation())))
            .children(drag)
            .child(w::layers(window, cx))
            // (Cru's ring and flash where the panel is: they draw nothing here otherwise.)
            .children(crundi_shell::window_overlays(cx))
            .into_any_element()
    }
}
