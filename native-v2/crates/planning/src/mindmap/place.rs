//! One place that shows the map: the tab, or a panel. Its own zoom, scroll,
//! folds, filter, selection and what is typed in it; the ideas are the one
//! copy of store.rs. A place knows its window, and a panel its project.

use super::*;
use crundi_widgets as w;
use gpui::*;
use std::{cell::RefCell, collections::{HashMap, HashSet}, ops::{Deref, DerefMut}, rc::Rc, time::{Duration, Instant}};
use tree::{Draft, DropAt, Hide, Layout, Target};

pub(super) type At = Entity<M>;

/// A press on an idea, not yet a click or a drag (window coordinates).
#[derive(Clone)]
pub(super) struct Press { pub(super) id: String, pub(super) x: f32, pub(super) y: f32, pub(super) moved: bool }

/// The text boxes and the map's own place for the keys.
pub(super) struct Ui {
    pub(super) draft: Entity<w::TextareaState>,
    pub(super) edit: Entity<w::TextareaState>,
    pub(super) search: Entity<w::BarSearch>,
    pub(super) canvas: FocusHandle,
    _subs: Vec<Subscription>,
}

/// The ideas on their way to their new places (MM20): since when, and from where.
pub(super) struct Glide { pub(super) at: Instant, pub(super) from: HashMap<String, (f32, f32)> }

pub struct M {
    win: AnyWindowHandle,
    /// A panel's project; None: the tab, which is always the open one's.
    pub(super) project: Option<String>,
    pub(super) ui: Ui,
    pub(super) pan: Entity<Pan>,
    /// What of the data is laid out; it changed while this place was out of sight.
    pub(super) seen: u64,
    pub(super) stale: bool,

    // What is in view.
    pub(super) collapsed: HashSet<String>,
    pub(super) saved_collapsed: Option<HashSet<String>>,
    pub(super) hide: Hide,
    pub(super) query: String,
    query_gen: u64,
    pub(super) projects: Vec<Project>,
    pub(super) out: usize,
    pub(super) found: usize,

    // The map laid out.
    pub(super) lay: Layout,
    pub(super) rows: Vec<Row>,
    pub(super) heights: HashMap<String, f32>,
    /// What each idea's height estimate was made from (its words, its tags).
    pub(super) est_sig: HashMap<String, u64>,
    /// Bumped each time the map is laid out (for the driver).
    pub(crate) lay_gen: u64,
    /// How many times a drawn idea's height differed from its estimate and
    /// laid the map out again (for the driver).
    pub(super) relayouts: u64,
    pub(super) relayout: bool,
    pub(super) glide: Option<Glide>,
    pub(super) base_w: f32,
    pub(super) base_h: f32,
    pub(super) zoom: f32,
    pub(super) zoom_init: bool,
    pub(super) view_w: f32,
    pub(super) view_h: f32,
    /// The canvas's top left in the window.
    pub(super) canvas_x: f32,
    pub(super) canvas_y: f32,

    // Typing.
    pub(super) draft: Option<Draft>,
    pub(super) draft_on: bool,
    pub(super) edit: Option<String>,
    /// The words the edit began with (deleted elsewhere: were they changed?).
    pub(super) edit_was: String,
    // Bumped when a box opens (a late "lost the keys" from the one before is old news).
    pub(super) draft_gen: u64,
    pub(super) edit_gen: u64,

    // Choosing.
    pub(super) sel: String,
    pub(super) anchor: String,
    pub(super) del_armed: String,
    pub(super) del_msg: String,
    pub(super) del_gen: u64,
    pub(super) flash: String,
    pub(super) flash_gen: u64,
    pub(super) detail: Option<Entity<Details>>,

    // A drag: where it would land, the place shown open, and the one wanted
    // (held a moment before the map makes room for it).
    pub(super) press: Option<Press>,
    pub(super) drag_id: String,
    pub(super) drag_x: f32,
    pub(super) drag_y: f32,
    pub(super) grab_x: f32,
    pub(super) grab_y: f32,
    pub(super) drag_text: String,
    pub(super) drop: Option<DropAt>,
    pub(super) target: Option<Target>,
    pub(super) want: String,
    pub(super) want_gen: u64,
    pub(super) last_drag: Option<Instant>,
    pub(super) click_gen: u64,

    /// The ideas as drawn, and the one drawn open under the pointer (idea_el.rs).
    pub(super) ideas: idea_el::Cache,
    pub(super) opened: idea_el::Opened,
    /// Where the view that shows it is on the window, its bar and details in it.
    pub(super) place: RefCell<Bounds<Pixels>>,

    /// The ideas the map drew in its last frame (for the driver).
    pub(crate) drawn: Rc<RefCell<Vec<String>>>,
    /// The last press the map took (window point, what its hit test said),
    /// for the driver (F260).
    pub(crate) last_press: Rc<RefCell<Option<(f32, f32, String)>>>,
    /// How many drags of an idea have started (for the driver, F260).
    pub(super) drags: u32,
}

/// A project some idea is in ("" is General), for the bar's menu.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Project { pub(super) key: String, pub(super) name: String, pub(super) off: bool }

/// The map's pan (its scroll, in canvas pixels): its own entity, so a
/// scroll redraws the map alone.
#[derive(Default)]
pub struct Pan { pub x: f32, pub y: f32 }

impl M {
    pub(crate) fn pan(&self) -> Entity<Pan> { self.pan.clone() }
    /// How wide the view is: the bar folds by it, and the details are beside
    /// the map or over it.
    pub(super) fn width(&self) -> Pixels { self.place.borrow().size.width }

    /// A new idea has its real id: what this place says of it goes with it.
    pub(super) fn renamed(&mut self, tmp: &str, id: &str) {
        let one = |s: &mut String| if s == tmp { *s = id.to_string(); };
        for s in [&mut self.sel, &mut self.anchor, &mut self.del_armed, &mut self.drag_id] { one(s); }
        if let Some(e) = self.edit.as_mut() { one(e); }
        if let Some(d) = self.draft.as_mut() { for s in [&mut d.parent, &mut d.after] { if let Some(s) = s { one(s); } } }
        if self.collapsed.remove(tmp) { self.collapsed.insert(id.to_string()); }
        if let Some(h) = self.heights.remove(tmp) { self.heights.insert(id.to_string(), h); }
        if let Some(h) = self.est_sig.remove(tmp) { self.est_sig.insert(id.to_string(), h); }
    }
}

/// A place and the ideas together (a handler changes both).
pub(super) struct Here<'a> { pub(super) m: &'a mut M, pub(super) d: &'a mut Data }
impl Deref for Here<'_> { type Target = M; fn deref(&self) -> &M { self.m } }
impl DerefMut for Here<'_> { fn deref_mut(&mut self) -> &mut M { self.m } }

pub(super) fn with<R>(at: &At, cx: &mut App, f: impl FnOnce(&mut Here) -> R) -> R {
    let d = data(cx);
    at.update(cx, |m, cx| d.update(cx, |d, _| f(&mut Here { m, d })))
}

/// What the place shows changed: its views draw again, nothing else.
pub(crate) fn redraw(at: &At, cx: &mut App) { at.update(cx, |_, cx| cx.notify()); }

/// In the place's own window (not from a handler, which has it).
pub(super) fn in_place(at: &At, cx: &mut App, f: impl FnOnce(&At, &mut Window, &mut App) + 'static) {
    let (win, at) = (at.read(cx).win, at.clone());
    let _ = cx.update_window(win, move |_, window, cx| f(&at, window, cx));
}

/// The same once this event is done.
pub(super) fn soon(at: &At, cx: &mut App, f: impl FnOnce(&At, &mut Window, &mut App) + 'static) {
    let at = at.clone();
    cx.defer(move |cx| in_place(&at, cx, f));
}

/// The same after a while, if the place is still there.
pub(super) fn after(at: &At, cx: &mut App, ms: u64, f: impl FnOnce(&At, &mut Window, &mut App) + 'static) {
    let at = at.downgrade();
    cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(Duration::from_millis(ms)).await;
        let _ = cx.update(|cx| if let Some(at) = at.upgrade() { in_place(&at, cx, f); });
    }).detach();
}

/// A place in this window: the tab's (`project` None), or a panel's.
pub(super) fn make(project: Option<String>, window: &mut Window, cx: &mut App) -> At {
    let draft = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(1, sizes::EDIT_LINES).placeholder("New idea"));
    let edit = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(1, sizes::EDIT_LINES));
    let search = cx.new(|cx| w::BarSearch::new("Filter ideas\u{2026}", window, cx));
    let pan = cx.new(|_| Pan::default());
    let canvas = cx.focus_handle();
    let (win, window_w) = (window.window_handle(), window.viewport_size().width);
    let at = cx.new(|cx| {
        let me = cx.entity().downgrade();
        let up = |f: fn(&At, &mut App)| { let me = me.clone(); move |cx: &mut App| if let Some(at) = me.upgrade() { f(&at, cx) } };
        let (said, draft_left, edit_left) = (up(|at, cx| soon(at, cx, search_said)), up(draft_left), up(edit_left));
        let app: &mut App = cx;
        let subs = vec![
            app.subscribe(&search, move |_, _: &w::SearchSaid, cx| said(cx)),
            // Clicked elsewhere (the filter, a dialog): the box closes; an edit saves.
            app.subscribe(&draft, move |_, e: &w::InputEvent, cx| if matches!(e, w::InputEvent::Blur) { draft_left(cx) }),
            app.subscribe(&edit, move |_, e: &w::InputEvent, cx| if matches!(e, w::InputEvent::Blur) { edit_left(cx) }),
        ];
        M {
            win, project, ui: Ui { draft, edit, search, canvas, _subs: subs }, pan, seen: 0, stale: true,
            collapsed: HashSet::new(), saved_collapsed: None, hide: Hide::default(), query: String::new(), query_gen: 0, projects: vec![], out: 0, found: 0,
            lay: Layout::default(), rows: vec![], heights: HashMap::new(), est_sig: HashMap::new(), lay_gen: 0, relayouts: 0, relayout: false, glide: None,
            base_w: 0., base_h: 0., zoom: 1., zoom_init: false, view_w: 0., view_h: 0., canvas_x: 0., canvas_y: 0.,
            draft: None, draft_on: false, edit: None, edit_was: String::new(), draft_gen: 0, edit_gen: 0,
            sel: String::new(), anchor: String::new(), del_armed: String::new(), del_msg: String::new(), del_gen: 0, flash: String::new(), flash_gen: 0, detail: None,
            press: None, drag_id: String::new(), drag_x: 0., drag_y: 0., grab_x: 0., grab_y: 0., drag_text: String::new(),
            drop: None, target: None, want: String::new(), want_gen: 0, last_drag: None, click_gen: 0,
            ideas: Rc::default(), opened: Rc::default(), place: RefCell::new(Bounds { origin: point(px(0.), px(0.)), size: size(window_w, px(0.)) }), drawn: Rc::default(), last_press: Rc::default(), drags: 0,
        }
    });
    quiet(cx, |d| { d.places.retain(|p| p.upgrade().is_some()); d.places.push(at.downgrade()); });
    render(&at, window, cx);
    at
}

/// The tab's place, made once a window.
pub(super) fn tab_place(window: &mut Window, cx: &mut App) -> At {
    if let Some(at) = of(cx, |d| d.tab.clone()).filter(|p| p.read(cx).win == window.window_handle()) { return at; }
    let at = make(None, window, cx);
    quiet(cx, |d| d.tab = Some(at.clone()));
    at
}

/// The project this place works in: a panel's own, the tab's the open one.
pub(super) fn project_of(at: &At, cx: &App) -> String { at.read(cx).project.clone().unwrap_or_else(|| crundi_shell::project(cx)) }

/// Is it on the screen: the tab, or its panel on its project's workbench.
pub(super) fn on_show(at: &At, cx: &mut App) -> bool {
    let tab = crate::util::current_tab(cx);
    match at.read(cx).project.clone() {
        None => tab == "mindmap",
        Some(p) => tab == "workbench" && p == crundi_shell::project(cx) && crate::util::pane_shown(cx, PANEL),
    }
}

/// The place on the screen, for what comes from outside (Cru, the driver);
/// none is: the tab's.
pub(super) fn front(window: &mut Window, cx: &mut App) -> At {
    for at in places(cx) { if on_show(&at, cx) { return at; } }
    tab_place(window, cx)
}

/// It came into view again: what changed meanwhile is laid out, and the map
/// has the keys back when an idea was chosen (unless something else has them).
pub(super) fn shown(at: &At, window: &mut Window, cx: &mut App) {
    if at.read(cx).stale { render_still(at, window, cx); }
    let (sel, canvas) = { let m = at.read(cx); (!m.sel.is_empty(), m.ui.canvas.clone()) };
    let typing = window.context_stack().iter().any(|c| c.contains("Input") || c.contains("Terminal"));
    if sel && !typing && !w::modal_open(cx) { canvas.focus(window, cx); }
}

/// A sign-in ended: this place starts anew.
pub(super) fn forget_place(at: &At, cx: &mut App) {
    close_detail(at, cx);
    at.update(cx, |m, cx| {
        (m.draft, m.draft_on, m.edit, m.drop, m.target, m.press, m.glide, m.saved_collapsed) = (None, false, None, None, None, None, None, None);
        for s in [&mut m.sel, &mut m.anchor, &mut m.del_armed, &mut m.drag_id, &mut m.flash] { s.clear(); }
        m.heights.clear(); m.est_sig.clear(); m.rows.clear(); m.collapsed.clear(); m.projects.clear();
        (m.hide, m.lay, m.zoom_init, m.out) = (Hide::default(), Layout::default(), false, 0);
        cx.notify();
    });
}

/// The words of the search changed: matches show when nothing was typed for a moment.
fn search_said(at: &At, window: &mut Window, cx: &mut App) {
    let q = at.read(cx).ui.search.read(cx).value().to_string();
    if q == at.read(cx).query { return; }
    set_query(at, &q, window, cx);
    let mine = at.update(cx, |m, _| { m.query_gen += 1; m.query_gen });
    if !q.is_empty() { after(at, cx, 250, move |at, _, cx| if at.read(cx).query_gen == mine { go_to_match(at, cx); }); }
}
