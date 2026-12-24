//! The file windows (docs/build/redesign-8-4a.md section 12, F9; the web's windows in app/vendor/crundi-files.js): they
//! float over the whole window, a layer the shell draws (`crundi_shell::register_overlay`). The layer holds every open
//! file, one of each, and where it is shown (`Host`): in a tab of Files, or in a window here; a file moves between the
//! two with its text, undo, scroll and caret, since its editor moves with it. A window can also hold another screen's
//! view (`open_view`) or a Git diff.
//!
//! A window drags by its head and snaps to the edges and corners (halves, quarters, all of it), sizes by eight edges,
//! fills by a double click on its head. While one is moved, and 3.5 s after, the bar that arranges them stands at the
//! foot.
//!
//! What is drawn: the layer draws only where the windows stand; each window (`frame.rs`) and each file (`files/doc_view.rs`) is
//! a cached view of its own, so moving one draws that one. `Said` tells what changed in a file, so a window moved tells
//! Files nothing. What a file's text goes through is wins/edit.rs, how one opens wins/open.rs.

mod edit;
mod frame;
mod open;

pub use open::*;

use crate::{diffview::DiffWin, files::{doc::Doc, doc_view::DocView, kept::Kept}};
use crundi_core::files::{arrange_rects, dragged, max_rect, new_rect, resized, snap_rect, zone_at, Rect, WIN_MIN_H as MIN_H, WIN_MIN_W as MIN_W, WIN_TOP as TOP, WIN_ZONE};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use frame::Frame;
use gpui::*;
use serde_json::{json, Value};
use std::{collections::HashMap, time::Duration};

// The windows' measures are the theme's; the rules that use them are core's.
const _: () = assert!(TOP == T::WS_WIN_TOP && MIN_W == T::WS_WIN_MIN_W && MIN_H == T::WS_WIN_MIN_H && WIN_ZONE == T::WS_WIN_ZONE);
/// How far the pointer goes before a press on a head moves its window (the web's).
const MOVES_AT: f32 = 4.;

/// Where a file is shown.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Host { Tab, Win }

/// What is there of it.
#[derive(Clone, PartialEq, Debug)]
pub enum Shown {
    Loading,
    Text,
    Picture,
    Page,
    /// Another screen's view.
    View,
    /// It is there, and cannot be shown here: why (F11).
    Cannot(String),
    /// It is not there (F13), or was not read: why.
    Gone(String),
    Failed(String),
}

/// What changed, for who draws a file or the tabs.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Said {
    /// This file: its text's state, its name, its tools.
    Doc(u32),
    /// Which files are in tabs, or which of them is on show. `show`: it was asked for.
    Tabs { show: bool },
}

pub struct FileWin {
    pub id: u32,
    /// edit | view | diff | own (another screen's view: `open_view`)
    pub kind: &'static str,
    pub host: Host,
    pub shown: Shown,
    pub project: String,
    pub file: String,
    /// In bytes, -1 while it is not known.
    pub size: i64,
    /// An editor's file: what was read, what was typed, what is on disk.
    pub doc: Option<Doc>,
    /// "Edit the source" (an SVG).
    pub source: bool,
    /// It can be typed in: at once beside the list and in a window, after Edit in a narrow screen.
    pub edit: bool,
    /// The line a link asked for (from 1), until the text is there.
    pub line: Option<usize>,
    /// The keys go to its text once that is there.
    pub keys: bool,
    /// Git has it as changed.
    pub in_git: bool,
    /// Moves on with each reading: a late answer is dropped.
    pub seq: u64,
    /// Save's word: "Save", or "Saved ✓" a moment.
    pub save_label: String,
    /// Closes once the save under way is through.
    pub close_after: bool,
    /// Shows the picture again once the save under way is through (an SVG's source).
    pub picture_after: bool,
    pub text: Option<Entity<w::EditorState>>,
    /// A kept text on its way into this window's editor (made a moment later): kept until the editor has it.
    pub pending: Option<Kept>,
    pub zoom: Option<Entity<w::ZoomView>>,
    /// A PDF's address (shown as a page).
    pub page: Option<String>,
    pub diff: Option<Entity<DiffWin>>,
    /// Another screen's view (`open_view`; a diff's too), and the icon before its title.
    pub view: Option<AnyView>,
    pub icon: Option<IconName>,
    /// The file drawn, wherever it is; and its window.
    pub body: Option<Entity<DocView>>,
    frame: Option<Entity<Frame>>,
    pub r: Rect,
    pub max: bool,
}

impl FileWin {
    pub fn value(&self, cx: &App) -> String { self.text.as_ref().map(|t| t.read(cx).value().to_string()).unwrap_or_default() }
    /// Edited since opened or saved.
    pub fn dirty(&self) -> bool { self.doc.as_ref().is_some_and(|d| d.dirty) }
    /// A file (not a diff, nor another screen's view).
    pub fn is_file(&self) -> bool { matches!(self.kind, "edit" | "view") }
    /// Its text can be changed and saved.
    pub fn editable(&self) -> bool { self.text.is_some() && self.shown == Shown::Text && self.doc.as_ref().is_some_and(|d| d.locked().is_none()) }
}

/// What a pointer is doing to a window: moving it by its head (`on`: past the first 4 px), or sizing it.
#[derive(Clone, Copy)]
enum Grab { Move { id: u32, sx: f32, sy: f32, r: Rect, on: bool }, Size { id: u32, edge: &'static str, sx: f32, sy: f32, r: Rect } }

/// The layer: every open file, the windows' front one last; a drag in progress and its snap zone; the bar that arranges
/// them; each project's tab on show.
pub struct WinLayer {
    pub wins: Vec<FileWin>,
    next: u32,
    /// How many windows were opened: each a little further down and right.
    placed: u32,
    grab: Option<Grab>,
    zone: Option<&'static str>,
    pub arrange: bool,
    arrange_gen: u64,
    vw: f32,
    vh: f32,
    at: HashMap<String, u32>,
    _keys: Option<[Subscription; 1]>,
    keep: edit::Keep,
}

impl EventEmitter<Said> for WinLayer {}

pub struct LayerHandle(pub Entity<WinLayer>);
impl Global for LayerHandle {}
pub fn layer(cx: &App) -> Option<Entity<WinLayer>> { cx.try_global::<LayerHandle>().map(|h| h.0.clone()) }

impl WinLayer {
    pub fn get(&self, id: u32) -> Option<&FileWin> { self.wins.iter().find(|w| w.id == id) }
    fn find(&mut self, id: u32) -> Option<&mut FileWin> { self.wins.iter_mut().find(|w| w.id == id) }
    pub fn has(&self, id: u32) -> bool { self.get(id).is_some() }
    fn floating(&self) -> impl Iterator<Item = &FileWin> { self.wins.iter().filter(|w| w.host == Host::Win) }
    /// The window in front.
    pub fn front_id(&self) -> Option<u32> { self.floating().last().map(|w| w.id) }
    /// A project's files in tabs, as they were opened.
    pub fn tabs(&self, project: &str) -> Vec<u32> { let mut l: Vec<u32> = self.wins.iter().filter(|w| w.host == Host::Tab && w.project == project).map(|w| w.id).collect(); l.sort(); l }
    /// The tab on show.
    pub fn at(&self, project: &str) -> Option<u32> { self.at.get(project).copied().filter(|id| self.get(*id).is_some_and(|w| w.host == Host::Tab)) }
    /// Something of this file changed: who draws it draws again, nobody else.
    fn told(&mut self, id: u32, cx: &mut Context<Self>) { cx.emit(Said::Doc(id)); }

    pub fn front(&mut self, id: u32, cx: &mut Context<Self>) {
        if self.front_id() == Some(id) { return; }
        if let Some(i) = self.wins.iter().position(|w| w.id == id && w.host == Host::Win) {
            let was = self.front_id();
            let w = self.wins.remove(i);
            self.wins.push(w);
            cx.notify();
            if let Some(w) = was { self.told(w, cx); }
            self.told(id, cx);
            // Come back to: is it still the file on disk?
            self.recheck(id, cx);
        }
    }

    /// Close it, whatever is in it (`ask_close` asks first).
    pub fn close(&mut self, id: u32, cx: &mut Context<Self>) {
        let Some(i) = self.wins.iter().position(|w| w.id == id) else { return };
        let (dirty, host, project) = { let w = &self.wins[i]; (w.dirty(), w.host, w.project.clone()) };
        if host == Host::Tab { self.leave_tab(id, &project); }
        self.wins.remove(i);
        if dirty { self.keep_soon(cx); }
        self.fewer(cx);
        cx.notify();
        if host == Host::Tab { cx.emit(Said::Tabs { show: false }); }
    }

    /// The tab on show goes: the one in its place is shown, or the last.
    fn leave_tab(&mut self, id: u32, project: &str) {
        if self.at(project) != Some(id) { return; }
        let tabs = self.tabs(project);
        let i = tabs.iter().position(|t| *t == id).unwrap_or(0);
        let left: Vec<u32> = tabs.into_iter().filter(|t| *t != id).collect();
        match left.get(i).or(left.last()) { Some(n) => { self.at.insert(project.into(), *n); } None => { self.at.remove(project); } }
    }

    /// No window is left: nothing to arrange, nor to drag.
    fn fewer(&mut self, cx: &mut Context<Self>) {
        match self.front_id() { None => (self.arrange, self.grab, self.zone) = (false, None, None), Some(f) => self.told(f, cx) }
    }

    /// Edit, where a file opened to be read first.
    pub fn set_edit(&mut self, id: u32, cx: &mut Context<Self>) { if let Some(w) = self.find(id) { w.edit = true; } self.told(id, cx); }

    /// Show a tab.
    pub fn choose(&mut self, id: u32, cx: &mut Context<Self>) {
        let Some(p) = self.get(id).filter(|w| w.host == Host::Tab).map(|w| w.project.clone()) else { return };
        self.at.insert(p, id);
        cx.emit(Said::Tabs { show: true });
        self.recheck(id, cx);
    }

    /// Out of the tabs into a window, whole.
    pub fn undock(&mut self, id: u32, cx: &mut Context<Self>) {
        let Some(p) = self.get(id).filter(|w| w.host == Host::Tab).map(|w| w.project.clone()) else { return };
        self.leave_tab(id, &p);
        let r = self.place();
        let me = cx.entity();
        let Some(i) = self.wins.iter().position(|w| w.id == id) else { return };
        let mut wn = self.wins.remove(i);
        (wn.host, wn.r, wn.max, wn.edit) = (Host::Win, r, false, true);
        wn.frame = Some(cx.new(|cx| Frame::new(id, &me, cx)));
        self.wins.push(wn);
        self.opened(cx);
        self.told(id, cx);
        cx.emit(Said::Tabs { show: false });
        cx.notify();
    }

    /// Back into its project's tabs, on show there.
    pub fn dock(&mut self, id: u32, cx: &mut Context<Self>) {
        let Some(wn) = self.find(id).filter(|w| w.host == Host::Win && w.is_file()) else { return };
        (wn.host, wn.frame, wn.max) = (Host::Tab, None, false);
        let p = wn.project.clone();
        self.at.insert(p, id);
        self.fewer(cx);
        self.told(id, cx);
        cx.emit(Said::Tabs { show: true });
        cx.notify();
    }

    /// The next window's place.
    fn place(&mut self) -> Rect {
        self.placed += 1;
        new_rect(self.placed - 1, self.vw.max(MIN_W * 2.), self.vh.max(MIN_H * 3.))
    }
    /// A window more: with two of them, how to arrange them is offered.
    fn opened(&mut self, cx: &mut Context<Self>) { if self.floating().count() > 1 { self.show_arrange(cx); self.hide_arrange_soon(T::WS_WIN_ARRANGE_MS, cx); } }

    /// Fill the screen, or back to its size.
    pub fn expand(&mut self, id: u32, cx: &mut Context<Self>) {
        if let Some(w) = self.find(id) { w.max = !w.max; }
        self.front(id, cx);
        self.told(id, cx);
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
        let n = self.floating().count();
        if n == 0 { return; }
        self.show_arrange(cx);
        self.hide_arrange_soon(T::WS_WIN_ARRANGE_MS, cx);
        let rects = arrange_rects(mode, n, self.vw, self.vh);
        for (w, r) in self.wins.iter_mut().filter(|w| w.host == Host::Win).zip(rects) { w.r = r; w.max = false; }
        cx.notify();
    }

    pub fn set_text(&mut self, id: u32, text: &str, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(t) = self.find(id).and_then(|w| w.text.clone()) { t.update(cx, |st, cx| st.set_value(text.to_string(), window, cx)); }
        self.typed(id, cx);
        self.told(id, cx);
    }

    /// The window's rect as shown (filling or not).
    fn shown_rect(&self, wn: &FileWin) -> Rect { if wn.max { max_rect(self.vw, self.vh) } else { wn.r } }

    /// A drag by the head: 0 start, 1 move, 2 release (window px).
    pub fn drag(&mut self, id: u32, phase: u8, x: f32, y: f32, cx: &mut Context<Self>) {
        let (vw, vh) = (self.vw, self.vh);
        match phase {
            0 => {
                let Some(r) = self.get(id).map(|w| self.shown_rect(w)) else { return };
                self.grab = Some(Grab::Move { id, sx: x, sy: y, r, on: false });
                self.zone = None;
                self.front(id, cx);
            }
            1 => {
                let Some(Grab::Move { id: did, sx, sy, r, on }) = self.grab else { return };
                if did != id || (!on && (x - sx).abs() + (y - sy).abs() < MOVES_AT) { return; }
                if !on {
                    // One that fills the screen comes off it at its own size, still under the pointer.
                    let mut r = r;
                    if let Some(w) = self.find(id).filter(|w| w.max) { w.max = false; let at = (sx - r.x).min(w.r.w - 40.); r = Rect { x: sx - at, y: r.y, ..w.r }; }
                    self.grab = Some(Grab::Move { id, sx, sy, r, on: true });
                    self.show_arrange(cx);
                    self.told(id, cx);
                    return self.drag(id, 1, x, y, cx);
                }
                if let Some(w) = self.find(id) { w.r = dragged(r, r.x + x - sx, r.y + y - sy, vw, vh); }
                self.zone = zone_at(x, y, vw, vh);
            }
            _ => {
                let on = matches!(self.grab.take(), Some(Grab::Move { on: true, .. }));
                if let Some(r) = self.zone.take().and_then(|z| snap_rect(z, vw, vh)) { if let Some(w) = self.find(id) { w.r = r; w.max = false; } }
                if !on { return; }
                self.hide_arrange_soon(T::WS_WIN_ARRANGE_MS, cx);
            }
        }
        cx.notify();
    }

    /// A resize by one of the eight edges: 0 start, 1 move, 2 release.
    pub fn size(&mut self, id: u32, edge: &'static str, phase: u8, x: f32, y: f32, cx: &mut Context<Self>) {
        match phase {
            0 => {
                let Some(r) = self.get(id).map(|w| self.shown_rect(w)) else { return };
                if let Some(w) = self.find(id) { w.max = false; w.r = r; }
                self.grab = Some(Grab::Size { id, edge, sx: x, sy: y, r });
                self.front(id, cx);
            }
            1 => {
                let Some(Grab::Size { id: did, edge, sx, sy, r }) = self.grab else { return };
                if did != id { return; }
                if let Some(w) = self.find(id) { w.r = resized(r, edge, x - sx, y - sy); }
            }
            _ => { self.grab = None; }
        }
        cx.notify();
    }

    /// The pointer moved or was let go anywhere (a drag or resize in progress).
    fn pointer(&mut self, phase: u8, x: f32, y: f32, cx: &mut Context<Self>) {
        match self.grab {
            Some(Grab::Move { id, .. }) => self.drag(id, phase, x, y, cx),
            Some(Grab::Size { id, edge, .. }) => self.size(id, edge, phase, x, y, cx),
            None => {}
        }
    }

    /// Back in Crundi's window: the files on show may have changed meanwhile.
    fn watch_keys(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self._keys.is_some() { return; }
        let back = cx.observe_window_activation(window, |l, window, cx| if window.is_window_active() { l.recheck_all(cx); });
        self._keys = Some([back]);
    }

    /// The file the keys are in.
    pub fn focused(&self, window: &Window, cx: &App) -> Option<u32> { self.wins.iter().find(|w| w.body.as_ref().is_some_and(|b| b.read(cx).has_keys(window, cx))).map(|w| w.id) }
}

/// Esc anywhere closes the front window; Ctrl S saves the file the keys are in, else the front window's, else the tab on
/// show; Ctrl F finds in the file the keys are in. Before the focused element (an editor would keep Esc to itself), and
/// made at start, before the ask layer's own: so it sees a menu that is open still, which that one closes on the same Esc
/// (review 20: else the window under it closed too). One Esc closes one layer: Find first, then what is chosen or typed in
/// Files, then the window.
fn watch_keys(l: &Entity<WinLayer>, cx: &mut App) {
    let me = l.downgrade();
    cx.intercept_keystrokes(move |e: &KeystrokeEvent, window, cx| {
        let k = &e.keystroke;
        let (esc, ctrl) = (k.key == "escape" && !k.modifiers.modified(), (k.modifiers.control || k.modifiers.platform) && !k.modifiers.shift && !k.modifiers.alt);
        if !esc && !(ctrl && (k.key == "s" || k.key == "f")) { return; }
        // Signed out, the windows are not on show.
        if crundi_shell::api(cx).is_none() { return; }
        let Some(l) = me.upgrade() else { return };
        // A dialog or menu over the windows takes the keys itself.
        if w::modal_open(cx) || !w::ask_props(cx).is_null() { return; }
        let keys = l.read(cx).focused(window, cx);
        let body = |id: Option<u32>, cx: &App| id.and_then(|id| l.read(cx).get(id).and_then(|w| w.body.clone()));
        if esc {
            if !w::menu_props(cx).is_null() { return; }
            if let Some(b) = body(keys, cx).filter(|b| b.read(cx).finding()) { b.update(cx, |b, cx| b.close_find(window, cx)); return cx.stop_propagation(); }
            if crate::files::keeps_esc(window, cx) { return; }
            let Some(id) = l.read(cx).front_id() else { return };
            l.update(cx, |l, cx| l.ask_close(id, cx));
            cx.stop_propagation();
        } else if k.key == "s" {
            let mut id = keys.or(l.read(cx).front_id());
            if id.is_none() { id = crate::files::on_show(cx).and_then(|p| l.read(cx).at(&p)); }
            let Some(id) = id else { return };
            l.update(cx, |l, cx| l.save(id, cx));
            cx.stop_propagation();
        } else if let Some(b) = body(keys, cx).filter(|b| b.read(cx).can_find(cx)) {
            b.update(cx, |b, cx| b.open_find(window, cx));
            cx.stop_propagation();
        }
    }).detach();
}

/// The bar that arranges the windows: at the foot, in the middle.
fn arrange_bar(cx: &mut Context<WinLayer>) -> AnyElement {
    let act = |id: &'static str, label: &'static str, icon: IconName, cx: &mut Context<WinLayer>| w::small_button(SharedString::from(format!("fe-{id}")), label, Some(icon), w::Kind::Ghost).h(T::H_CTL).px(T::S_3).text_size(T::TX)
        .on_click(cx.listener(move |l, _, _, cx| l.arrange(id, cx)));
    div().absolute().bottom(T::S_4).left_0().w_full().flex().justify_center()
        .child(div().id("fe-arrange").role(Role::Toolbar).aria_label("Arrange the windows").occlude().flex().items_center().gap(T::S_05).p(T::S_1).rounded(T::R_CARD)
            .bg(T::bg2()).border_1().border_color(T::line_2()).shadow(T::shadow_float())
            .on_hover(cx.listener(|l, over: &bool, _, cx| if *over { l.show_arrange(cx) } else { l.hide_arrange_soon(T::WS_WIN_ARRANGE_LEAVE_MS, cx) }))
            .child(act("tile", "Side by side", IconName::LayoutPanelLeft, cx))
            .child(act("grid", "Grid", IconName::LayoutGrid, cx))
            .child(act("cascade", "Cascade", IconName::Layers, cx)))
        .into_any_element()
}

impl Render for WinLayer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("wins");
        let vs = window.viewport_size();
        (self.vw, self.vh) = (f32::from(vs.width), f32::from(vs.height));
        self.watch_keys(window, cx);
        if self.floating().next().is_none() { return div().into_any_element(); }
        let me = cx.entity().downgrade();
        let mut root = div().absolute().top_0().left_0().size_full()
            .child(canvas(|_, _, _| {}, move |_, _, window, _| {
                let m = me.clone();
                window.on_mouse_event(move |e: &MouseMoveEvent, phase, _, cx| if phase == DispatchPhase::Bubble {
                    let _ = m.update(cx, |l, cx| if l.grab.is_some() { l.pointer(if e.pressed_button == Some(MouseButton::Left) { 1 } else { 2 }, f32::from(e.position.x), f32::from(e.position.y), cx) });
                });
                let m = me.clone();
                window.on_mouse_event(move |e: &MouseUpEvent, phase, _, cx| if phase == DispatchPhase::Bubble {
                    let _ = m.update(cx, |l, cx| if l.grab.is_some() { l.pointer(2, f32::from(e.position.x), f32::from(e.position.y), cx) });
                });
            }).absolute().top_0().left_0().size_full());
        // Each window is its own cached view: only the one that moved, or whose file changed, is drawn again.
        for wn in self.floating() {
            let r = self.shown_rect(wn);
            root = root.children(wn.frame.clone().map(|f| AnyView::from(f).cached(StyleRefinement::default().absolute().left(px(r.x)).top(px(r.y)).w(px(r.w)).h(px(r.h)))));
        }
        // While dragging into a zone: where the window will land.
        if let Some(r) = self.zone.and_then(|z| snap_rect(z, self.vw, self.vh)) {
            root = root.child(div().absolute().left(px(r.x)).top(px(r.y)).w(px(r.w)).h(px(r.h)).rounded(T::R_PANEL).border_1().border_color(T::accent()).bg(T::accent().opacity(crate::files::sizes::HINT_O)));
        }
        if self.arrange { root = root.child(arrange_bar(cx)); }
        root.into_any_element()
    }
}

pub fn init(cx: &mut App) {
    let l = cx.new(|_| WinLayer { wins: vec![], next: 0, placed: 0, grab: None, zone: None, arrange: false, arrange_gen: 0, vw: 0., vh: 0., at: HashMap::new(), _keys: None, keep: edit::Keep::default() });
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

/// One more in the layer: a window (where the next one stands) or a tab.
fn add(kind: &'static str, host: Host, project: &str, file: &str, cx: &mut App) -> Option<u32> {
    let l = layer(cx)?;
    Some(l.update(cx, |l, cx| {
        l.next += 1;
        let id = l.next;
        let me = cx.entity();
        let file_view = matches!(kind, "edit" | "view");
        let r = if host == Host::Win { l.place() } else { Rect::default() };
        let was = l.front_id();
        l.wins.push(FileWin {
            id, kind, host, shown: if file_view { Shown::Loading } else { Shown::View }, project: project.into(), file: file.into(), size: -1, doc: None, source: false, edit: true, line: None, keys: false, in_git: false, seq: 0, save_label: "Save".into(),
            close_after: false, picture_after: false, text: None, pending: None, zoom: None, page: None, diff: None, view: None, icon: None,
            body: file_view.then(|| cx.new(|cx| DocView::new(id, &me, cx))), frame: (host == Host::Win).then(|| cx.new(|cx| Frame::new(id, &me, cx))), r, max: false,
        });
        if host == Host::Win { if let Some(w) = was { l.told(w, cx); } l.opened(cx); } else { l.at.insert(project.into(), id); cx.emit(Said::Tabs { show: true }); }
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
    let id = add(kind, Host::Win, project, title, cx)?;
    let (view, diff) = make(id, cx);
    layer(cx)?.update(cx, |l, cx| { if let Some(wn) = l.find(id) { (wn.view, wn.diff, wn.icon) = (Some(view), diff, icon); } l.told(id, cx); cx.notify(); });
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

/// One open file, as the driver sees it.
pub(crate) fn doc_props(w: &FileWin, cx: &App) -> Value {
    let d = w.doc.as_ref();
    let (state, why) = match &w.shown { Shown::Loading => ("loading", ""), Shown::Text => ("text", ""), Shown::Picture => ("picture", ""), Shown::Page => ("page", ""), Shown::View => ("view", ""), Shown::Cannot(w) => ("cannot", w.as_str()), Shown::Gone(w) => ("gone", w.as_str()), Shown::Failed(w) => ("failed", w.as_str()) };
    json!({
        "id": w.id, "kind": w.kind, "title": w.file, "dirty": w.dirty(), "save": w.word(), "state": state, "why": why, "source": w.source, "edit": w.edit && w.editable(),
        "gone": d.is_some_and(|d| d.gone), "changed": d.is_some_and(|d| d.changed), "failed": d.map(|d| d.failed.clone()).unwrap_or_default(), "locked": d.and_then(|d| d.locked()).map(|l| l.words()).unwrap_or_default(),
        "loading": match &w.shown { Shown::Loading => "Loading\u{2026}", Shown::Cannot(w) | Shown::Gone(w) | Shown::Failed(w) => w, _ => "" }, "img": w.zoom.is_some(), "page": w.page.is_some(),
        "zoom": w.zoom.as_ref().map(|z| z.read(cx).percent_words()), "lines": w.text.as_ref().map(|_| w.value(cx).split('\n').count()).unwrap_or(0),
        "line": w.text.as_ref().map(|t| t.read(cx).cursor_position().line + 1), "scroll": w.text.as_ref().map(|t| f32::from(t.read(cx).scroll_offset().y)),
        "find": w.body.as_ref().and_then(|b| b.read(cx).find_props(cx)),
    })
}

pub fn props(cx: &App) -> Vec<Value> {
    layer(cx).map(|l| { let l = l.read(cx); l.floating().filter(|w| w.diff.is_none()).map(|w| { let r = l.shown_rect(w); let mut v = doc_props(w, cx); for (k, x) in [("x", json!(r.x)), ("y", json!(r.y)), ("w", json!(r.w)), ("h", json!(r.h)), ("max", json!(w.max)), ("front", json!(l.front_id() == Some(w.id))), ("arrange", json!(l.arrange))] { v[k] = x; } v }).collect() }).unwrap_or_default()
}

/// The driver's actions on the windows ("workspace:win-<op>", "workspace:diff-<op>"); those of a file work on one in a
/// tab too.
pub fn act(name: &str, a: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let s = |i: usize| a.get(i).cloned().unwrap_or_default();
    let id: u32 = s(0).parse().unwrap_or(0);
    let body = |cx: &App| layer(cx)?.read(cx).get(id)?.body.clone();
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
        "win-dock" => dock(id, cx),
        "win-undock" => { layer(cx)?.update(cx, |l, cx| l.undock(id, cx)); }
        "win-choose" => { layer(cx)?.update(cx, |l, cx| l.choose(id, cx)); }
        // A row of the file's menu, by its id.
        "win-tool" => { let t = s(1); crate::files::tools::run(id, &t, window, cx); }
        // Find: the words, what takes their place, and "case word regex" as wanted.
        "win-find" => { let (q, put, by) = (s(1), s(2), s(3)); body(cx)?.update(cx, |b, cx| b.find_as(&q, &put, &by, window, cx)); }
        "win-find-step" => { let d: isize = s(1).parse().unwrap_or(1); body(cx)?.update(cx, |b, cx| b.find_step(d, cx)); }
        "win-find-replace" => { let all = s(1) == "all"; body(cx)?.update(cx, |b, cx| b.replace(all, window, cx)); }
        "win-arrange" => { let m = s(0); layer(cx)?.update(cx, |l, cx| l.arrange(&m, cx)); }
        // A resize by an edge (n s e w ne nw se sw; c: the corner se): from (x0, y0) to (x1, y1).
        "win-resize" => {
            let n = |i: usize| s(i).parse::<f32>().unwrap_or(0.);
            let e = crundi_core::files::EDGES.into_iter().find(|e| *e == s(1)).unwrap_or("se");
            layer(cx)?.update(cx, |l, cx| { l.size(id, e, 0, n(2), n(3), cx); l.size(id, e, 1, n(4), n(5), cx); l.size(id, e, 2, n(4), n(5), cx); });
        }
        // A drag by the head: from (x0, y0) to (x1, y1), dropped there.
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
