//! The file windows (the web's feBuildWindow, feOpen, feOpenViewer,
//! feOpenDiff, feWireDrag, feWireResize, feArrange): floating over the whole
//! window (a layer the shell draws, crundi_shell::register_overlay). Each
//! window's header is the web's: the path, expand / restore, Save (green, a
//! file in the editor only) and Close. A file in the editor (one window a
//! file; Save and Ctrl+S, "Saving…", then "Saved ✓" a moment), a picture or
//! a PDF in the viewer, a Git diff (diffview.rs). A window drags by its
//! header and snaps to the edges and corners (36px zones); its right edge,
//! bottom edge and corner resize it; a press brings it to the front; Esc
//! closes the front one (text that is not saved is asked about first: what a
//! window's text goes through is wins/edit.rs). While a window is dragged (and a moment after) the
//! Arrange bar floats at the top: Tile, Grid, Cascade.
//!
//! The layer is one cached view over the window (`register_overlay`); a key
//! in an editor redraws the layer only when it turns Save on or off; a diff
//! is its own cached view inside its window.

mod edit;

use crate::{diffview::DiffWin, files::{doc::{self, Disk, Doc, Fault}, kept::Kept}, toast};
use crundi_core::files::{arrange_rects, ext_of, kind, max_rect, new_rect, resized, snap_rect, zone_at, Kind, Rect, WIN_MIN_H as MIN_H, WIN_MIN_W as MIN_W, WIN_TOP as TOP, WIN_ZONE};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{sync::Arc, time::Duration};

// The windows' measures are the theme's; the rules that use them are core's.
const _: () = assert!(TOP == T::WS_WIN_TOP && MIN_W == T::WS_WIN_MIN_W && MIN_H == T::WS_WIN_MIN_H && WIN_ZONE == T::WS_WIN_ZONE);

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }
fn ok(v: &Value) -> bool { v.get("ok").and_then(|o| o.as_bool()).unwrap_or(false) }

pub struct FileWin {
    pub id: u32,
    /// edit | view | diff | own (another screen's view: `open_view`)
    pub kind: &'static str,
    pub project: String,
    pub file: String,
    /// An editor's file: what was read, what was typed, what is on disk.
    pub doc: Option<Doc>,
    /// "Edit the source" (an SVG).
    pub source: bool,
    /// Save's word: "Save", or "Saved ✓" a moment.
    pub save_label: String,
    /// Closes once the save under way is through.
    pub close_after: bool,
    pub text: Option<Entity<w::EditorState>>,
    /// A kept text on its way into this window's editor (made a moment later): kept until the editor has it.
    pub pending: Option<Kept>,
    pub img: Option<Arc<Image>>,
    /// The picture's own size in pixels (None for SVG): it is shown at most this big.
    pub nat: Option<(u32, u32)>,
    /// A PDF's address (shown as a page).
    pub page: Option<String>,
    pub diff: Option<Entity<DiffWin>>,
    /// Another screen's view (`open_view`; a diff's too), and the icon before its title.
    pub view: Option<AnyView>,
    pub icon: Option<IconName>,
    pub loading: String,
    pub r: Rect,
    pub max: bool,
}

impl FileWin {
    pub fn value(&self, cx: &App) -> String { self.text.as_ref().map(|t| t.read(cx).value().to_string()).unwrap_or_default() }
    /// Edited since opened or saved.
    pub fn dirty(&self) -> bool { self.doc.as_ref().is_some_and(|d| d.dirty) }
}

/// What a pointer is doing to a window: moving it by its header, or sizing it.
#[derive(Clone, Copy)]
enum Grab { Move { id: u32, sx: f32, sy: f32, r: Rect }, Size { id: u32, dir: char, sx: f32, sy: f32, r: Rect } }

/// The layer: every window, front last; a drag in progress and its snap
/// zone; the Arrange bar (shown while dragging, and a moment after).
pub struct WinLayer {
    pub wins: Vec<FileWin>,
    next: u32,
    grab: Option<Grab>,
    zone: Option<&'static str>,
    pub arrange: bool,
    arrange_gen: u64,
    vw: f32,
    vh: f32,
    _keys: Option<[Subscription; 1]>,
    keep: edit::Keep,
}

pub struct LayerHandle(pub Entity<WinLayer>);
impl Global for LayerHandle {}
pub fn layer(cx: &App) -> Option<Entity<WinLayer>> { cx.try_global::<LayerHandle>().map(|h| h.0.clone()) }

impl WinLayer {
    fn find(&mut self, id: u32) -> Option<&mut FileWin> { self.wins.iter_mut().find(|w| w.id == id) }
    pub fn has(&self, id: u32) -> bool { self.wins.iter().any(|w| w.id == id) }
    pub fn front_id(&self) -> Option<u32> { self.wins.last().map(|w| w.id) }

    pub fn front(&mut self, id: u32, cx: &mut Context<Self>) {
        if let Some(i) = self.wins.iter().position(|w| w.id == id) {
            if i + 1 == self.wins.len() { return; }
            let w = self.wins.remove(i);
            self.wins.push(w);
            cx.notify();
            // Come back to: is it still the file on disk?
            self.recheck(id, cx);
        }
    }

    /// Close it, whatever is in it (`ask_close` asks first).
    pub fn close(&mut self, id: u32, cx: &mut Context<Self>) {
        let dirty = self.find(id).is_some_and(|w| w.dirty());
        self.wins.retain(|w| w.id != id);
        if dirty { self.keep_soon(cx); }
        if self.wins.is_empty() { self.arrange = false; self.grab = None; self.zone = None; }
        cx.notify();
    }

    /// Expand / restore (feExpandWin).
    pub fn expand(&mut self, id: u32, cx: &mut Context<Self>) {
        if let Some(w) = self.find(id) { w.max = !w.max; }
        self.front(id, cx);
        cx.notify();
    }

    /// The Arrange bar on (cancelling a hide under way).
    fn show_arrange(&mut self, cx: &mut Context<Self>) {
        self.arrange_gen += 1;
        if !self.arrange { self.arrange = true; cx.notify(); }
    }

    /// The Arrange bar off after `ms`, unless shown again meanwhile.
    fn hide_arrange_soon(&mut self, ms: u64, cx: &mut Context<Self>) {
        self.arrange_gen += 1;
        let g = self.arrange_gen;
        cx.spawn(async move |this: WeakEntity<WinLayer>, cx: &mut AsyncApp| {
            cx.background_executor().timer(Duration::from_millis(ms)).await;
            let _ = this.update(cx, |l, cx| if l.arrange_gen == g && l.arrange { l.arrange = false; cx.notify(); });
        }).detach();
    }

    pub fn arrange(&mut self, mode: &str, cx: &mut Context<Self>) {
        if self.wins.is_empty() { return; }
        self.show_arrange(cx);
        self.hide_arrange_soon(T::WS_WIN_ARRANGE_MS, cx);
        let rects = arrange_rects(mode, self.wins.len(), self.vw, self.vh);
        for (w, r) in self.wins.iter_mut().zip(rects) { w.r = r; w.max = false; }
        cx.notify();
    }

    pub fn set_text(&mut self, id: u32, text: &str, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(t) = self.find(id).and_then(|w| w.text.clone()) { t.update(cx, |st, cx| st.set_value(text.to_string(), window, cx)); }
        self.typed(id, cx);
        cx.notify();
    }

    /// The window's rect as shown (expanded or not).
    fn shown_rect(&self, wn: &FileWin) -> Rect { if wn.max { max_rect(self.vw, self.vh) } else { wn.r } }

    /// A drag by the header: 0 start, 1 move, 2 release (window px).
    pub fn drag(&mut self, id: u32, phase: u8, x: f32, y: f32, cx: &mut Context<Self>) {
        let (vw, vh) = (self.vw, self.vh);
        match phase {
            0 => {
                let Some(r) = self.wins.iter().find(|w| w.id == id).map(|w| self.shown_rect(w)) else { return };
                if let Some(w) = self.find(id) { w.max = false; w.r = r; }
                self.grab = Some(Grab::Move { id, sx: x, sy: y, r });
                self.zone = None;
                self.front(id, cx);
                self.show_arrange(cx);
            }
            1 => {
                let Some(Grab::Move { id: did, sx, sy, r }) = self.grab else { return };
                if did != id { return; }
                if let Some(w) = self.find(id) { w.r.x = r.x + x - sx; w.r.y = (r.y + y - sy).max(TOP); }
                self.zone = zone_at(x, y, vw, vh);
            }
            _ => {
                self.grab = None;
                if let Some(r) = self.zone.take().and_then(|z| snap_rect(z, vw, vh)) { if let Some(w) = self.find(id) { w.r = r; w.max = false; } }
                self.hide_arrange_soon(T::WS_WIN_ARRANGE_MS, cx);
            }
        }
        cx.notify();
    }

    /// A resize by a handle: 0 start, 1 move, 2 release.
    pub fn size(&mut self, id: u32, dir: char, phase: u8, x: f32, y: f32, cx: &mut Context<Self>) {
        match phase {
            0 => {
                let Some(r) = self.wins.iter().find(|w| w.id == id).map(|w| self.shown_rect(w)) else { return };
                if let Some(w) = self.find(id) { w.max = false; w.r = r; }
                self.grab = Some(Grab::Size { id, dir, sx: x, sy: y, r });
                self.front(id, cx);
            }
            1 => {
                let Some(Grab::Size { id: did, dir, sx, sy, r }) = self.grab else { return };
                if did != id { return; }
                if let Some(w) = self.find(id) { w.r = resized(r, dir, x - sx, y - sy); }
            }
            _ => { self.grab = None; }
        }
        cx.notify();
    }

    /// The pointer moved or was let go anywhere (a drag or resize in progress).
    fn pointer(&mut self, phase: u8, x: f32, y: f32, cx: &mut Context<Self>) {
        match self.grab {
            Some(Grab::Move { id, .. }) => self.drag(id, phase, x, y, cx),
            Some(Grab::Size { id, dir, .. }) => self.size(id, dir, phase, x, y, cx),
            None => {}
        }
    }

    /// Back in Crundi's window: the files on show may have changed meanwhile.
    fn watch_keys(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self._keys.is_some() { return; }
        let back = cx.observe_window_activation(window, |l, window, cx| if window.is_window_active() { l.recheck_all(cx); });
        self._keys = Some([back]);
    }
}

/// Esc anywhere closes the front window; Ctrl+S saves it (the web's
/// document keydown: feClose, feSave). Before the focused element (an editor
/// would keep Esc to itself), and made at start, before the ask layer's own:
/// so it sees a menu that is open still, which that one closes on the same Esc
/// (review 20: else the window under it closed too).
fn watch_keys(l: &Entity<WinLayer>, cx: &mut App) {
    let me = l.downgrade();
    cx.intercept_keystrokes(move |e: &KeystrokeEvent, _, cx| {
        let k = &e.keystroke;
        // Signed out, the windows are not on show.
        if crundi_shell::api(cx).is_none() { return; }
        let Some(l) = me.upgrade() else { return };
        let Some(id) = l.read(cx).front_id() else { return };
        // A dialog or menu over the windows takes the keys itself.
        if w::modal_open(cx) || !w::ask_props(cx).is_null() { return; }
        if k.key == "escape" && !k.modifiers.modified() {
            if !w::menu_props(cx).is_null() { return; }
            l.update(cx, |l, cx| l.ask_close(id, cx));
            cx.stop_propagation();
        } else if k.key == "s" && (k.modifiers.control || k.modifiers.platform) && !k.modifiers.shift {
            l.update(cx, |l, cx| l.save(id, cx));
            cx.stop_propagation();
        }
    }).detach();
}

impl WinLayer {
    fn window(&self, wn: &FileWin, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let id = wn.id;
        let r = self.shown_rect(wn);
        let body: AnyElement = if !wn.loading.is_empty() {
            w::empty(wn.loading.clone()).into_any_element()
        } else if let Some(v) = &wn.view {
            v.clone().cached(StyleRefinement::default().size_full()).into_any_element()
        } else if let Some(u) = &wn.page {
            div().relative().size_full().bg(T::bg()).child(crate::frames::page(&format!("win-{id}"), u, window, cx)).into_any_element()
        } else if let Some(img) = &wn.img {
            // As the web's .fe-viewer-img: at its own size, scaled down only
            // to fit (contain, never enlarged past 1:1), centred.
            let pic = gpui::img(img.clone()).object_fit(ObjectFit::Contain).max_w_full().max_h_full();
            let pic = match wn.nat { Some((w_, h_)) => pic.w(px(w_ as f32)).h(px(h_ as f32)), None => pic.size_full() };
            div().size_full().min_h_0().min_w_0().bg(T::bg_secondary()).p(T::SP_16).flex().items_center().justify_center()
                .child(pic).into_any_element()
        } else if let Some(t) = &wn.text {
            // Read only here (1e): nothing can be typed in it (the editor takes it from here at each draw).
            let locked = wn.doc.as_ref().is_some_and(|d| d.locked().is_some());
            div().size_full().font_family(T::MONO).text_size(T::TEXT_13).child(w::code_editor(t).readonly(locked).size_full()).into_any_element()
        } else { div().into_any_element() };
        // The header (.fe-header): the path, expand, Save (an editor's), Close.
        let mut tools = div().flex().flex_none().items_center().gap(T::SP_8).on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation());
        tools = tools.child(w::icon_button(("win-max", id as usize), IconName::Maximize2, "Expand / restore").on_click(cx.listener(move |l, _, _, cx| l.expand(id, cx))));
        if let Some(d) = wn.doc.as_ref().filter(|_| wn.text.is_some()) {
            tools = tools.child(w::disabled(w::success(("win-save", id as usize), wn.word()), !d.can_save()).on_click(cx.listener(move |l, _, _, cx| l.save(id, cx))));
        }
        tools = tools.child(w::button(("win-x", id as usize), "Close").on_click(cx.listener(move |l, _, _, cx| l.ask_close(id, cx))));
        let head = div().id(("win-head", id as usize)).flex().flex_none().items_center().gap(T::SP_8).h(T::CONTROL).px(T::SP_12)
            .bg(T::bg_secondary()).border_b_1().border_color(T::border()).cursor_move()
            .on_mouse_down(MouseButton::Left, cx.listener(move |l, e: &MouseDownEvent, _, cx| { cx.stop_propagation(); l.drag(id, 0, f32::from(e.position.x), f32::from(e.position.y), cx); }))
            .when_some(wn.icon.clone(), |d, i| d.child(div().flex_none().text_color(T::text_secondary()).child(w::icon(i, T::ICON_MD))))
            .child(div().flex_1().min_w_0().truncate().text_size(T::TEXT_12).font_family(T::MONO).text_color(T::text_secondary()).child(wn.file.clone()))
            .child(tools);
        // The resize handles (.fe-resize-e, -s, -se), not while expanded.
        let handle = |dir: char| div().id((SharedString::from(format!("win-rs-{dir}")), id as usize)).absolute()
            .on_mouse_down(MouseButton::Left, cx.listener(move |l, e: &MouseDownEvent, _, cx| { cx.stop_propagation(); l.size(id, dir, 0, f32::from(e.position.x), f32::from(e.position.y), cx); }));
        let edge = T::WS_WIN_EDGE;
        let corner = T::WS_WIN_CORNER;
        div().id(("win", id as usize)).occlude().absolute().left(px(r.x)).top(px(r.y)).w(px(r.w)).h(px(r.h))
            .on_mouse_down(MouseButton::Left, cx.listener(move |l, _, _, cx| l.front(id, cx)))
            .child(div().size_full().flex().flex_col().bg(T::bg()).border_1().border_color(T::border()).rounded(T::R_CARD).overflow_hidden().shadow_lg()
                .child(head)
                .children(self.bands(wn, cx))
                .child(div().flex_1().min_h_0().child(body)))
            .when(!wn.max, |d| d
                .child(handle('e').top_0().right(-px(2.)).w(edge).h_full().cursor_ew_resize())
                .child(handle('s').left_0().bottom(-px(2.)).h(edge).w_full().cursor_ns_resize())
                .child(handle('c').right(-px(2.)).bottom(-px(2.)).size(corner).cursor_nwse_resize()
                    .child(div().absolute().right(T::SP_4).bottom(T::SP_4).size(T::SP_6 + px(1.)).border_r_2().border_b_2().border_color(T::text_muted()).rounded_br(T::SP_4))))
            .into_any_element()
    }

    /// The Arrange bar (#fe-arrange): top centre, a pill of three.
    fn arrange_bar(&self, cx: &mut Context<Self>) -> AnyElement {
        div().absolute().top(T::WS_WIN_ARRANGE_TOP).left_0().w_full().flex().justify_center()
            .child(div().id("fe-arrange").occlude().flex().items_center().gap(T::SP_6).px(T::SP_8).py(T::SP_4).rounded(T::R_PILL)
                .bg(T::bg_secondary()).border_1().border_color(T::border()).shadow_lg()
                .on_hover(cx.listener(|l, over: &bool, _, cx| if *over { l.show_arrange(cx) } else { l.hide_arrange_soon(T::WS_WIN_ARRANGE_LEAVE_MS, cx) }))
                .child(div().px(T::SP_4).text_size(T::TEXT_11).text_color(T::text_muted()).child("Arrange"))
                .child(w::pill_button("fe-tile", "Tile", "Tile windows side by side").on_click(cx.listener(|l, _, _, cx| l.arrange("tile", cx))))
                .child(w::pill_button("fe-grid", "Grid", "Tile windows in a grid").on_click(cx.listener(|l, _, _, cx| l.arrange("grid", cx))))
                .child(w::pill_button("fe-cascade", "Cascade", "Cascade windows").on_click(cx.listener(|l, _, _, cx| l.arrange("cascade", cx)))))
            .into_any_element()
    }
}

impl Render for WinLayer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("wins");
        let vs = window.viewport_size();
        (self.vw, self.vh) = (f32::from(vs.width), f32::from(vs.height));
        if self.wins.is_empty() { return div().into_any_element(); }
        self.watch_keys(window, cx);
        let me = cx.entity().downgrade();
        let mut root = div().absolute().top_0().left_0().size_full()
            .child(canvas(|_, _, _| {}, move |_, _, window, _| {
                let m = me.clone();
                window.on_mouse_event(move |e: &MouseMoveEvent, phase, _, cx| if phase == DispatchPhase::Bubble {
                    let _ = m.update(cx, |l, cx| if l.grab.is_some() { l.pointer(1, f32::from(e.position.x), f32::from(e.position.y), cx) });
                });
                let m = me.clone();
                window.on_mouse_event(move |e: &MouseUpEvent, phase, _, cx| if phase == DispatchPhase::Bubble {
                    let _ = m.update(cx, |l, cx| if l.grab.is_some() { l.pointer(2, f32::from(e.position.x), f32::from(e.position.y), cx) });
                });
            }).absolute().top_0().left_0().size_full());
        // While dragging into a zone: where the window will land (.fe-snap-hint).
        if let Some(r) = self.zone.and_then(|z| snap_rect(z, self.vw, self.vh)) {
            root = root.child(div().absolute().left(px(r.x)).top(px(r.y)).w(px(r.w)).h(px(r.h)).rounded(T::R_CARD).border_2().border_color(T::accent()).bg(T::accent_dim()));
        }
        let els: Vec<AnyElement> = self.wins.iter().map(|wn| self.window(wn, window, cx)).collect();
        root = root.children(els);
        if self.arrange { root = root.child(self.arrange_bar(cx)); }
        root.into_any_element()
    }
}

fn placeholder() -> FileWin {
    FileWin { id: 0, kind: "edit", project: String::new(), file: String::new(), doc: None, source: false, save_label: String::new(), close_after: false, text: None, pending: None, img: None, nat: None, page: None, diff: None, view: None, icon: None, loading: String::new(), r: Rect { x: 0., y: 0., w: 0., h: 0. }, max: false }
}

pub fn init(cx: &mut App) {
    let l = cx.new(|_| WinLayer { wins: vec![], next: 0, grab: None, zone: None, arrange: false, arrange_gen: 0, vw: 0., vh: 0., _keys: None, keep: edit::Keep::default() });
    // At quit what is not saved is kept, and is back at the next start.
    let l2 = l.clone();
    cx.on_app_quit(move |cx| { l2.update(cx, |l, cx| l.keep_now(cx)); async {} }).detach();
    // Leaving (a quit, his own sign-out: the shell's one gate, B12) keeps it first; the question names a text only
    // if it could not be kept (1d). Keeping is on this PC and at once: nothing to wait for.
    let (l3, l4) = (l.clone(), l.clone());
    crundi_shell::session::add_keeper(cx, crundi_shell::session::Keeper {
        send: std::rc::Rc::new(move |cx, _| { l3.update(cx, |l, cx| l.keep_now(cx)); false }),
        left: std::rc::Rc::new(move |cx| edit::lost_words(&l4.read(cx).keep.lost)),
    });
    watch_keys(&l, cx);
    cx.set_global(LayerHandle(l.clone()));
    crundi_shell::register_overlay(cx, l.into());
}

fn add(kind: &'static str, project: &str, file: &str, cx: &mut App) -> Option<u32> {
    let l = layer(cx)?;
    Some(l.update(cx, |l, cx| {
        l.next += 1;
        let id = l.next;
        let r = new_rect(l.next - 1, l.vw.max(MIN_W * 2.), l.vh.max(MIN_H * 3.));
        let mut wn = placeholder();
        (wn.id, wn.kind, wn.project, wn.file, wn.save_label, wn.r) = (id, kind, project.into(), file.into(), "Save".into(), r);
        l.wins.push(wn);
        cx.notify();
        id
    }))
}

/// Any screen's view in a window of its own, drawn cached and filling it: its icon and title in the head, moved, sized
/// and arranged as every other. The same project and title comes to the front as it is, and the view given now is let
/// go (`view_open` says so beforehand). The window's id; None before `init`. The layer holds the view until its window
/// closes. Not from inside an update of the layer.
pub fn open_view(project: &str, title: &str, icon: IconName, view: impl Into<AnyView>, cx: &mut App) -> Option<u32> {
    if let Some(id) = view_open(project, title, cx) {
        layer(cx)?.update(cx, |l, cx| l.front(id, cx));
        return Some(id);
    }
    let view = view.into();
    put_view("own", project, title, Some(icon), cx, |_, _| (view, None))
}

/// A new window holding the view `make` gives for its id.
fn put_view(kind: &'static str, project: &str, title: &str, icon: Option<IconName>, cx: &mut App, make: impl FnOnce(u32, &mut App) -> (AnyView, Option<Entity<DiffWin>>)) -> Option<u32> {
    let id = add(kind, project, title, cx)?;
    let (view, diff) = make(id, cx);
    layer(cx)?.update(cx, |l, cx| { if let Some(wn) = l.find(id) { (wn.view, wn.diff, wn.icon) = (Some(view), diff, icon); } cx.notify(); });
    Some(id)
}

/// The window `open_view` would bring to the front for this project and title.
pub fn view_open(project: &str, title: &str, cx: &App) -> Option<u32> {
    layer(cx)?.read(cx).wins.iter().find(|w| w.kind == "own" && w.project == project && w.file == title).map(|w| w.id)
}

/// A diff in a new window (feOpenDiff): `make` builds its view. (Until Git's screens open theirs with `open_view`. A
/// diff is what the file was at one moment, so a second one of a file has a window of its own, as before.)
pub fn add_diff(project: &str, file: &str, cx: &mut App, make: impl FnOnce(u32, &mut App) -> Entity<DiffWin>) {
    put_view("diff", project, file, None, cx, |id, cx| { let v = make(id, cx); (v.clone().into(), Some(v)) });
}

/// Open a file: a picture or a PDF in the viewer, anything else in the
/// editor (one window a file: an open one comes to the front). `source`:
/// straight to the editor (an SVG's "Edit the source").
pub fn open_file(project: &str, file: &str, cx: &mut App) { open(project, file, false, cx) }
pub fn open_source(project: &str, file: &str, cx: &mut App) { open(project, file, true, cx) }

fn open(project: &str, file: &str, source: bool, cx: &mut App) {
    if !source && kind(file) != Kind::Text { return open_viewer(project, file, &ext_of(file), cx); }
    let Some(l) = layer(cx) else { return };
    // One file, one path: from the project's folder, as the web's open (review 5: a row's path and a chat's link).
    let root = root_of(project, cx);
    let file = full_path(&root, file);
    if let Some(id) = l.read(cx).editing(project, &file) {
        // Come to the front, it is looked at again; already there, it is looked at now (once: review 17).
        return l.update(cx, |l, cx| if l.front_id() == Some(id) { l.recheck(id, cx) } else { l.front(id, cx) });
    }
    let Some(api) = crundi_shell::api(cx) else { return };
    let path = format!("/api/files/read?project={}&file={}", crate::enc(project), crate::enc(&file));
    let project = project.to_string();
    crundi_shell::run(cx, move || api.get(&path), move |r, cx| {
        let size = r.as_ref().ok().and_then(|v| v.get("size")).and_then(|n| n.as_f64());
        match doc::disk_of(r) {
            Ok(Disk::Is { content, rev }) => {
                // Asked for twice in a row: the first answer's window.
                if let Some(id) = l.read(cx).editing(&project, &file) { return l.update(cx, |l, cx| l.front(id, cx)); }
                let doc = Doc::new(content, rev);
                // What was typed in it before a restart comes with it; said only when it is not what the file holds
                // by now, and the kept list without it either way (review 10).
                let kept = l.update(cx, |l, _| l.take_kept(&project, &file, &root));
                let took = kept.is_some();
                if show_editor(&project, &file, source, doc, kept, true, cx) { toast(cx, crate::files::kept::said(&[crate::files::base_name(&file)]), w::Toast::Info); }
                if took { l.update(cx, |l, cx| l.keep_soon(cx)); }
            }
            // The web's words (review 14).
            Ok(Disk::Gone) => toast(cx, "This file is not there".into(), w::Toast::Error),
            Ok(Disk::TooLarge { .. }) => toast(cx, format!("It is larger than 1 MB{}.", size.map(|n| format!(": {}", crate::files::fmt_size(n))).unwrap_or_default()), w::Toast::Error),
            Err(Fault::SignedOut) => crate::signed_out(cx),
            Err(Fault::Said(e)) => toast(cx, e, w::Toast::Error),
        }
    });
}

/// The project's folder ("" when it is not known).
pub(crate) fn root_of(project: &str, cx: &App) -> String {
    crundi_shell::stores(cx).projects.read(cx).path_of(project).trim_end_matches(['/', '\\']).to_string()
}

/// A file's path from the project's folder; one that is absolute already, or with no folder known, as it is.
pub(crate) fn full_path(root: &str, file: &str) -> String {
    if root.is_empty() || crundi_core::files::is_absolute(file) { file.to_string() } else { crundi_core::files::join(root, file.trim_start_matches(['/', '\\'])) }
}

/// What stood at `from` in `project` stands at `to` now (a move in Files: 1f): the windows on it, and the texts kept
/// for it, follow.
pub fn follow(project: &str, from: &str, to: &str, cx: &mut App) {
    let Some(l) = layer(cx) else { return };
    l.update(cx, |l, cx| {
        let mut n = 0;
        for wn in l.wins.iter_mut().filter(|w| w.project == project && w.kind != "own") {
            if let Some(q) = crundi_core::files::moved(&wn.file, from, to) {
                if q != wn.file { wn.file = q; n += 1; }
                if let Some(d) = &mut wn.doc { d.gone = false; }
            }
        }
        n += crundi_core::files::follow(l.keep.waiting.iter_mut().filter(|k| k.project == project).map(|k| &mut k.path), from, to);
        if n > 0 { l.keep_soon(cx); cx.notify(); }
    });
}

/// The names of the files open under these paths with text that is not saved (the delete question's note).
pub fn unsaved_under(project: &str, paths: &[String], cx: &App) -> Vec<String> {
    layer(cx).map(|l| l.read(cx).wins.iter().filter(|w| w.project == project && w.dirty() && paths.iter().any(|p| crundi_core::files::under(p, &w.file))).map(|w| crate::files::base_name(&w.file)).collect()).unwrap_or_default()
}

/// These paths were deleted (review 18): a window on one with text not saved says it is no longer on disk; the others
/// close.
pub fn deleted(project: &str, paths: &[String], cx: &mut App) {
    let Some(l) = layer(cx) else { return };
    l.update(cx, |l, cx| {
        let on = |w: &FileWin| w.project == project && w.kind != "own" && paths.iter().any(|p| crundi_core::files::under(p, &w.file));
        let close: Vec<u32> = l.wins.iter().filter(|w| on(w) && !w.dirty()).map(|w| w.id).collect();
        for wn in l.wins.iter_mut().filter(|w| on(w) && w.dirty()) { if let Some(d) = &mut wn.doc { (d.gone, d.changed) = (true, false); } }
        for id in close { l.close(id, cx); }
        cx.notify();
    });
}

/// A file in a new editor window; `kept`: with the text typed before a
/// restart, over what is on disk now (`doc`). True when a kept text came back
/// into it (it was not what the file holds by now).
fn show_editor(project: &str, file: &str, source: bool, doc: Doc, kept: Option<Kept>, focus: bool, cx: &mut App) -> bool {
    let root = root_of(project, cx);
    let file = full_path(&root, file);
    let (Some(l), Some(id)) = (layer(cx), add("edit", project, &file, cx)) else { return false };
    let (mut doc, typed, pending) = match kept { Some(k) => { let (d, t) = edit::over(doc, k.clone()); let p = t.is_some().then_some(k); (d, t, p) } None => (doc, None, None) };
    // Outside the project: read only here (1e).
    doc.outside(&root, &file);
    let back = typed.is_some();
    // (At once, so that a second one of the same file finds it; the kept text held until the editor has it.)
    l.update(cx, |l, _| if let Some(wn) = l.find(id) { (wn.doc, wn.source, wn.pending) = (Some(doc), source, pending); });
    crate::with_window(cx, move |window, cx| {
        let text = l.read(cx).wins.iter().find(|w| w.id == id).and_then(|w| w.doc.as_ref()).map(|d| d.text().to_string());
        let Some(text) = text else { return };
        // Undo goes back to the file as it is on disk.
        let st = cx.new(|cx| { let mut st = w::code_state(&file, window, cx); st.set_value(text, window, cx); if let Some(t) = typed { st.replace_all(t, window, cx); } st });
        let l2 = l.clone();
        cx.subscribe(&st, move |_, e: &w::InputEvent, cx| if let w::InputEvent::Change = e { l2.update(cx, |l, cx| l.typed(id, cx)) }).detach();
        l.update(cx, |l, cx| { if let Some(wn) = l.find(id) { wn.text = Some(st.clone()); wn.pending = None; } l.typed(id, cx); cx.notify(); });
        // The editor takes the keys (the web focuses it).
        if focus { st.update(cx, |st, cx| st.focus(window, cx)); }
    });
    back
}

/// A picture or a PDF: a short-lived link (served inline), then the
/// picture's bytes, or the PDF as a page.
fn open_viewer(project: &str, file: &str, ext: &str, cx: &mut App) {
    let Some(id) = add("view", project, file, cx) else { return };
    if let Some(l) = layer(cx) { l.update(cx, |l, _| if let Some(wn) = l.find(id) { wn.loading = "Loading…".into(); }); }
    let body = json!({ "project": project, "file": file });
    // A PDF (and an AVIF, which the renderer cannot decode) is a page.
    let pdf = ext == "pdf" || ext == "avif";
    let format = match ext { "jpg" | "jpeg" => ImageFormat::Jpeg, "gif" => ImageFormat::Gif, "webp" => ImageFormat::Webp, "svg" => ImageFormat::Svg, "bmp" => ImageFormat::Bmp, "ico" => ImageFormat::Ico, _ => ImageFormat::Png };
    let Some(api) = crundi_shell::api(cx) else { return };
    enum Got { Pic(Vec<u8>), Page(String) }
    crundi_shell::run(cx, move || -> Result<Got, String> {
        let d = api.post("/api/files/download-link", &body).map_err(|e| format!("Error: {e}"))?;
        if !ok(&d) { let e = s(&d, "error"); return Err(if e.is_empty() { "Cannot open file".into() } else { e }); }
        let url = format!("{}?inline=1", s(&d, "url"));
        if pdf { return Ok(Got::Page(format!("{}{url}", api.base().trim_end_matches('/')))); }
        let (st, bytes) = api.get_bytes(&url).map_err(|e| format!("Error: {e}"))?;
        if st != 200 { return Err("Cannot open file".into()); }
        Ok(Got::Pic(bytes))
    }, move |r, cx| if let Some(l) = layer(cx) { l.update(cx, |l, cx| {
        if let Some(wn) = l.find(id) {
            match r {
                Ok(Got::Page(u)) => { wn.page = Some(u); wn.loading.clear(); }
                Ok(Got::Pic(b)) => {
                    wn.nat = image::ImageReader::new(std::io::Cursor::new(&b)).with_guessed_format().ok().and_then(|r| r.into_dimensions().ok());
                    wn.img = Some(Arc::new(Image::from_bytes(format, b)));
                    wn.loading.clear();
                }
                Err(e) => wn.loading = e,
            }
        }
        cx.notify();
    }); });
}

pub fn props(cx: &App) -> Vec<Value> {
    layer(cx).map(|l| { let l = l.read(cx); l.wins.iter().filter(|w| w.diff.is_none()).map(|w| { let r = if w.max { max_rect(l.vw, l.vh) } else { w.r }; json!({
        "id": w.id, "kind": w.kind, "title": w.file, "dirty": w.dirty(), "save": w.word(),
        "gone": w.doc.as_ref().is_some_and(|d| d.gone), "changed": w.doc.as_ref().is_some_and(|d| d.changed), "failed": w.doc.as_ref().map(|d| d.failed.clone()).unwrap_or_default(), "locked": w.doc.as_ref().and_then(|d| d.locked()).map(|l| l.words()).unwrap_or_default(), "loading": w.loading, "img": w.img.is_some(), "page": w.page.is_some(),
        "lines": w.text.as_ref().map(|_| w.value(cx).split('\n').count()).unwrap_or(0),
        "x": r.x, "y": r.y, "w": r.w, "h": r.h, "max": w.max, "front": l.front_id() == Some(w.id), "arrange": l.arrange,
    }) }).collect() }).unwrap_or_default()
}

/// The driver's actions on the windows ("workspace:win-<op>", "workspace:diff-<op>").
pub fn act(name: &str, a: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let s = |i: usize| a.get(i).cloned().unwrap_or_default();
    let id: u32 = s(0).parse().unwrap_or(0);
    match name {
        "diff-step" => { let d: i32 = s(1).parse().unwrap_or(0); crate::diffview::find(cx, id)?.update(cx, |w, cx| w.step(d, cx)); }
        "diff-stage" => { let c: usize = s(1).parse().unwrap_or(0); crate::diffview::find(cx, id)?.update(cx, |w, cx| w.stage(c, cx)); }
        "win-close" => { let l = layer(cx)?; if !l.read(cx).has(id) { return None; } l.update(cx, |l, cx| l.ask_close(id, cx)); }
        "win-recheck" => { layer(cx)?.update(cx, |l, cx| l.recheck(id, cx)); }
        "win-read-again" => { layer(cx)?.update(cx, |l, cx| l.ask_read_again(id, cx)); }
        "win-keep-mine" => { layer(cx)?.update(cx, |l, cx| l.keep_mine(id, cx)); }
        "win-edit" => { let t = s(1); layer(cx)?.update(cx, |l, cx| l.set_text(id, &t, window, cx)); }
        "win-save" => { let t = s(1); layer(cx)?.update(cx, |l, cx| { if !t.is_empty() { l.set_text(id, &t, window, cx); } l.save(id, cx) }); }
        "win-expand" => { layer(cx)?.update(cx, |l, cx| l.expand(id, cx)); }
        "win-front" => { layer(cx)?.update(cx, |l, cx| l.front(id, cx)); }
        "win-arrange" => { let m = s(0); layer(cx)?.update(cx, |l, cx| l.arrange(&m, cx)); }
        // A resize by a handle (e, s or c): from (x0, y0) to (x1, y1).
        "win-resize" => {
            let n = |i: usize| s(i).parse::<f32>().unwrap_or(0.);
            let d = s(1).chars().next().unwrap_or('c');
            layer(cx)?.update(cx, |l, cx| { l.size(id, d, 0, n(2), n(3), cx); l.size(id, d, 1, n(4), n(5), cx); l.size(id, d, 2, n(4), n(5), cx); });
        }
        // A drag by the title bar: from (x0, y0) to (x1, y1), dropped there.
        "win-drag" => {
            let n = |i: usize| s(i).parse::<f32>().unwrap_or(0.);
            layer(cx)?.update(cx, |l, cx| { l.drag(id, 0, n(1), n(2), cx); l.drag(id, 1, n(3), n(4), cx); l.drag(id, 2, n(3), n(4), cx); });
        }
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::*;
    // (gpui's own `test`, from `super::*`, would take its place.)
    use core::prelude::v1::test;
    use gpui::TestAppContext;

    struct Mark(&'static str);
    impl Render for Mark {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().child(self.0) }
    }

    /// Any view in a window: one for a project and title, which comes to the front with the view it has.
    #[gpui::test]
    fn a_view_has_one_window(cx: &mut TestAppContext) {
        cx.update(|cx| {
            gpui_component::init(cx);
            crundi_theme::init(cx);
            w::init(cx);
            crundi_shell::init(cx);
            init(cx);
        });
        let open = |project: &str, title: &str, word: &'static str, cx: &mut TestAppContext| cx.update(|cx| {
            let v = cx.new(|_| Mark(word));
            let held = v.entity_id();
            (open_view(project, title, IconName::GitCompare, v, cx).unwrap(), held)
        });
        let (a, first) = open("p", "Blame a.rs", "one", cx);
        let (b, _) = open("p", "a.rs", "two", cx);
        let (c, _) = open("q", "Blame a.rs", "three", cx);
        assert!(a != b && b != c && a != c, "another title, another project: windows of their own");
        let l = cx.update(|cx| layer(cx).unwrap());
        assert_eq!(l.read_with(cx, |l, _| l.front_id()), Some(c));
        let (again, second) = open("p", "Blame a.rs", "four", cx);
        assert_eq!((again, cx.update(|cx| view_open("p", "Blame a.rs", cx))), (a, Some(a)));
        l.read_with(cx, |l, _| {
            assert_eq!((l.wins.len(), l.front_id()), (3, Some(a)), "to the front, no fourth");
            let held = l.wins.last().unwrap().view.as_ref().unwrap().entity_id();
            assert!(held == first && held != second, "with the view it had");
        });
        // A file deleted or moved in Files is none of theirs; Close closes at once.
        cx.update(|cx| deleted("p", &["a.rs".into()], cx));
        cx.update(|cx| follow("p", "a.rs", "b.rs", cx));
        assert_eq!(l.read_with(cx, |l, _| l.wins.iter().map(|w| w.file.clone()).collect::<Vec<_>>()), ["a.rs", "Blame a.rs", "Blame a.rs"]);
        l.update(cx, |l, cx| l.ask_close(a, cx));
        assert_eq!((l.read_with(cx, |l, _| l.wins.len()), cx.update(|cx| view_open("p", "Blame a.rs", cx))), (2, None));
    }
}
