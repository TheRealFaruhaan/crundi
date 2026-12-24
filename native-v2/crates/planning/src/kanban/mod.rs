//! Kanban (the board and the list, cards, subtasks, drag to move, Trash,
//! History) and the task's form: the web's loadKanban, renderKanban,
//! setupKanbanHandlers and kanbanPost (src/webapp-html.js), in the design
//! system's parts (src/design-system/kanban.css; sizes.rs).
//!
//! - `KStore` (an entity, one a project: `store_of`) holds the board as the
//!   server sent it and what the screen keeps (the view, the blank card, the
//!   attachments open); it derives the columns' cards (`board::columns`)
//!   once per change and notifies once.
//! - `Here`: one place that shows a board (the tab, a workbench pane): its
//!   store, its `Drag` (its own entity: a pointer move redraws the dragged
//!   card's clone and the columns whose drop line moved, nothing else) and
//!   its `Boxes`. Everything under a host is given it; only the hooks
//!   (`tab`, a pane's `make`, the driver, `show_card`) ask which project is
//!   open.
//! - view.rs: the host that places the cached views: the toolbar (bar.rs),
//!   one view per column or one list for the stacked board (cols.rs), the
//!   List (list.rs), the Trash and History (pages.rs), and the layers over
//!   them (over.rs: the drag's clone, the attachments). A card is card_el.rs
//!   (painted, at rest) or live.rs (under the pointer or with the keys).
//! - acts.rs: the posts and the actions; menus.rs, dlg.rs, media.rs,
//!   drag.rs; drive.rs: the test driver's.
//! - board.rs: the pure rules (unit-tested).

mod acts;
mod bar;
pub mod board;
mod card_el;
mod cols;
pub mod dlg;
mod drag;
mod drive;
mod list;
mod live;
mod media;
mod menus;
mod over;
mod pages;
mod sizes;
mod view;

use crate::util::{self, enc, prefs, s, truthy};
pub(crate) use acts::{act, cancel_line, click_control, control_box, toggle_todo};
use board::{Box4, Col, Row, Target};
pub(crate) use drag::{own_edge, pointer_move, pointer_up, press, release};
pub use drive::{state, test_ui};
pub(crate) use media::{clip_close, load_thumbs, media_task, media_todo, open_media};
use crundi_core::{api::ApiError, live::Event};
use crundi_shell::{keep::Kept, Stores};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::{cell::RefCell, collections::{BTreeSet, HashMap}, rc::Rc, sync::Arc, time::Instant};

pub use view::Host;

/// A press on a card that may become a drag.
pub(crate) struct Press { pub id: String, pub title: String, pub at: Point<Pixels>, pub card: Box4 }

/// A drag on its way: the card, where it was taken, the pointer.
#[derive(Clone)]
pub(crate) struct DragNow { pub id: String, pub title: String, pub grab: (f32, f32), pub w: f32, pub h: f32, pub x: f32, pub y: f32 }

/// The drag's state (its own entity: a move notifies its watchers only).
#[derive(Default)]
pub struct Drag {
    pub(crate) press: Option<Press>,
    pub(crate) drag: Option<DragNow>,
    pub(crate) target: Option<Target>,
}

/// A card's attachments, open against its paperclip (`btn`: the button's box
/// on the window), in the host whose drag is `host`.
#[derive(Clone, PartialEq)]
pub(crate) struct Clip { pub task: String, pub btn: Box4, pub host: EntityId }

/// A menu open on a card ("menu") or a subtask ("more:<id>"): the button it
/// stands at, if a button opened it, and by a key or not.
#[derive(Clone)]
pub(crate) struct MenuNow { pub task: String, pub name: String, pub at: Option<Box4>, pub keys: bool, drag: Entity<Drag>, boxes: Rc<RefCell<Boxes>> }

/// Every column's and card's box on the window, as last painted (for the
/// drop target, the menus and the driver). Written while painting, never
/// notified. A column is named by its key ("col:todo", "col:other").
#[derive(Default)]
pub(crate) struct Boxes {
    /// (column, box): a column's, or each of its rows' in one list.
    pub cols: Vec<(String, Box4)>,
    /// (column, id, box).
    pub cards: Vec<(String, String, Box4)>,
    /// A card's controls and its subtasks' rows ("row:<id>"): (card id, name, box).
    pub controls: Vec<(String, String, Box4)>,
    /// A press began on a card at rest: it stays at rest until the release
    /// (its click is its own, card_el.rs).
    pub pressing: bool,
    /// The control of a card at rest the press began on: (card id, control).
    /// Kept here, not in the painted card, so a frame drawn between the press
    /// and the release (the column redrawn by the pointer's move) keeps it.
    pub rest_press: Option<(String, String)>,
    /// Its columns stand side by side: none is folded (their folds are the
    /// stacked board's and the List's).
    pub cols_wide: bool,
    /// A drag ended then: the click it ends with opens nothing.
    pub drag_ended: Option<Instant>,
    /// The window it is on, as last drawn.
    pub window: Option<AnyWindowHandle>,
}

/// One place that shows a board. Cheap to clone.
#[derive(Clone)]
pub(crate) struct Here { pub st: Entity<KStore>, pub drag: Entity<Drag>, pub boxes: Rc<RefCell<Boxes>> }

impl Here {
    /// With its window (a server call's answer comes with the App only).
    pub fn in_window(&self, cx: &mut App, f: impl FnOnce(&mut Window, &mut App) + 'static) {
        let win = self.boxes.borrow().window;
        match win { Some(h) => { let _ = h.update(cx, |_, window, cx| f(window, cx)); } None => util::in_window(cx, f) }
    }
}

pub struct KStore {
    /// The project whose board it is ("" for none open), for good.
    pub(crate) project: String,
    pub(crate) board: Option<Value>,
    /// "board" (the Board or the List), "trash", "history".
    pub(crate) view: String,
    /// "board" or "list", as kept on this PC.
    pub(crate) layout: String,
    /// The board for this visit, though the List is what is kept.
    pub(crate) visit: bool,
    /// The folded sections, as kept on this PC.
    pub(crate) folds: Rc<BTreeSet<String>>,
    /// "none" (no project), "loading", "ok", "error".
    pub(crate) state: String,
    pub(crate) error: w::LoadError,
    pub(crate) adding_task: Option<String>,
    pub(crate) adding_todo: Option<String>,
    pub(crate) media_task: HashMap<String, Vec<Value>>,
    pub(crate) media_todo: HashMap<String, Vec<Value>>,
    pub(crate) thumbs: HashMap<String, Option<Arc<Image>>>,
    load_gen: u64,
    pub(crate) clip: Option<Clip>,
    pub(crate) menu: Option<MenuNow>,
    pub(crate) task_input: Option<Entity<w::InputState>>,
    pub(crate) todo_input: Option<Entity<w::InputState>>,
    subs: Vec<Subscription>,
    // What the views draw, derived once per change.
    pub(crate) cols: Vec<Rc<Col>>,
    pub(crate) trash: Rc<(Vec<Row>, Vec<Row>)>,
    pub(crate) history: Rc<Vec<Row>>,
    /// The host drawn last (for the driver, and Cru's spot).
    pub(crate) boxes: Rc<RefCell<Boxes>>,
    pub(crate) drag: Entity<Drag>,
    /// The driver's "kanban-all-live": every card with its live controls
    /// (to check that a card at rest looks the same as a live one).
    pub(crate) all_live: bool,
    /// A card shown from elsewhere (Cru's show_in_crundi): its id and the
    /// flash's count (each show flashes again), until the flash is over.
    pub(crate) flash: Option<(String, u64)>,
    /// The shows so far: only goes up, so each show has its own count, even
    /// after the last flash is over (F173: the views reveal each count once).
    flash_seq: u64,
    /// The last load that came back (its load_gen).
    loaded_gen: u64,
}

impl KStore {
    fn new(project: &str, cx: &mut Context<Self>) -> Self {
        let layout = prefs::get("crundi_kanban_layout");
        KStore {
            board: None, project: project.into(), view: "board".into(), layout: if layout == "list" { layout } else { "board".into() }, visit: false,
            folds: Rc::new(board::folds_of(&prefs::get("crundi_kanban_fold"))),
            state: if project.is_empty() { "none" } else { "loading" }.into(), error: w::LoadError::Said("".into()),
            adding_task: None, adding_todo: None, media_task: HashMap::new(), media_todo: HashMap::new(),
            thumbs: HashMap::new(), load_gen: 0, clip: None, menu: None, task_input: None, todo_input: None, subs: vec![],
            cols: vec![], trash: Rc::default(), history: Rc::default(), boxes: Rc::default(), drag: cx.new(|_| Drag::default()), all_live: false, flash: None, flash_seq: 0, loaded_gen: 0,
        }
    }

    /// What shows: "board", "list", "trash" or "history".
    pub(crate) fn shows(&self) -> &str { if self.view == "board" { if self.visit { "board" } else { &self.layout } } else { &self.view } }

    /// The columns, the Trash and the History from the board and what the
    /// screen keeps (once per change; a column that did not change keeps its
    /// Rc, so a list splices only the cards that did).
    fn derive(&mut self) {
        let Some(b) = self.board.as_ref() else { self.cols.clear(); self.trash = Rc::default(); self.history = Rc::default(); return };
        let mt: HashMap<String, usize> = self.media_task.iter().map(|(a, v)| (a.clone(), v.len())).collect();
        let mtd: HashMap<String, usize> = self.media_todo.iter().map(|(a, v)| (a.clone(), v.len())).collect();
        let ui = board::Ui { adding_task: self.adding_task.as_deref(), adding_todo: self.adding_todo.as_deref(), media_task: Some(&mt), media_todo: Some(&mtd) };
        let cols = board::columns(b, &ui);
        self.cols = cols.into_iter().enumerate().map(|(i, c)| match self.cols.get(i) { Some(old) if **old == c => old.clone(), _ => Rc::new(c) }).collect();
        let now = chrono::Utc::now().timestamp_millis();
        let t = board::trash(b, &chrono::Local, now);
        if *self.trash != t { self.trash = Rc::new(t); }
        let h = board::history(b, &chrono::Local, now);
        if *self.history != h { self.history = Rc::new(h); }
    }

    pub(crate) fn task(&self, id: &str) -> Option<Value> {
        self.board.as_ref()?.get("tasks").and_then(|t| t.as_array()).and_then(|a| a.iter().find(|t| s(t, "id") == id)).cloned()
    }

    /// The column a card is in.
    pub(crate) fn col_of(&self, id: &str) -> Option<&Rc<Col>> { self.cols.iter().find(|c| c.cards.iter().any(|x| x.id == id)) }
}

/// Each project's board, while it is kept (redesign-8-2.md 7.4): a switch
/// back draws it at once, and the board read again replaces it. One still
/// held by a view after its project was let go is found again by `all`.
struct KeptBoards { kept: Kept<Entity<KStore>>, all: Vec<WeakEntity<KStore>>, tabs: Vec<WeakEntity<view::Tab>> }
impl Global for KeptBoards {}

fn boards(cx: &mut App) -> &mut KeptBoards {
    if !cx.has_global::<KeptBoards>() { let kept = Kept::new(cx); cx.set_global(KeptBoards { kept, all: vec![], tabs: vec![] }); }
    cx.global_mut::<KeptBoards>()
}

/// A project's store.
pub(crate) fn store_of(project: &str, cx: &mut App) -> Entity<KStore> {
    let g = boards(cx);
    if let Some(e) = g.kept.get(project) { return e; }
    let held: Vec<Entity<KStore>> = g.all.iter().filter_map(|e| e.upgrade()).collect();
    let e = match held.into_iter().find(|e| e.read(cx).project == project) { Some(e) => e, None => { let e = cx.new(|cx| KStore::new(project, cx)); boards(cx).all.push(e.downgrade()); e } };
    boards(cx).kept.put(project, e.clone());
    e
}

/// Every store there is.
fn all(cx: &mut App) -> Vec<Entity<KStore>> { let g = boards(cx); g.all.retain(|e| e.upgrade().is_some()); g.all.iter().filter_map(|e| e.upgrade()).collect() }

/// The open project's store (the hooks and the driver only).
fn store(cx: &mut App) -> Entity<KStore> { let p = crundi_shell::project(cx); store_of(&p, cx) }
/// The open project's board, where it was drawn last.
pub(crate) fn here(cx: &mut App) -> Here { let st = store(cx); let k = st.read(cx); Here { drag: k.drag.clone(), boxes: k.boxes.clone(), st: st.clone() } }
pub(crate) fn with<R>(st: &Entity<KStore>, cx: &mut App, f: impl FnOnce(&mut KStore) -> R) -> R { st.update(cx, |k, _| f(k)) }
/// What changed is drawn: derive once, notify once; a menu or the
/// attachments open on a card go with it.
pub(crate) fn refresh(st: &Entity<KStore>, cx: &mut App) { st.update(cx, |k, cx| { k.derive(); cx.notify(); }); menus::follow(st, cx); }
/// The layout or a fold changed: it is this PC's, so every board has it.
pub(crate) fn everywhere(cx: &mut App, f: impl Fn(&mut KStore)) { for st in all(cx) { st.update(cx, |k, cx| { f(k); cx.notify(); }); } }

/// At start: the workbench pane kind panel:kanban.
pub fn init(cx: &mut App) {
    crundi_workbench::register_kind(cx, crundi_workbench::PaneKind {
        prefix: "panel:kanban",
        chat: false,
        make: Rc::new(|id, stores, _, cx| {
            // The pane is its project's for as long as it is there.
            let st = store_of(&id.project, cx);
            let host = Host::new(stores, st.clone(), cx);
            // The board now (a pane opened, or restored with the layout).
            load_store(&st, cx);
            crundi_workbench::PaneParts {
                body: Rc::new(move |cx| host.body(cx)),
                info: Rc::new(|_| crundi_workbench::HeadInfo { title: "Kanban".into(), long: String::new(), state: "idle".into() }),
                watch: Box::new(|_| vec![]),
            }
        }),
        close: None,
        zoom: None,
    });
    // The pane's head as the web's headHtmlPanel: its icon, Refresh.
    crundi_workbench::register_head(cx, "panel:kanban", crundi_workbench::KindHead::new().icon(crundi_theme::IconName::Kanban)
        .button(crundi_workbench::HeadButton::icon("refresh", crundi_theme::IconName::RefreshCw, "Refresh"))
        .on_action(|id, action, _, cx| if action == "refresh" { let st = store_of(&id.project, cx); load_store(&st, cx); }));
}

/// The Kanban tab's view (layout: its body places the cached parts).
pub fn tab(stores: &Stores, _: &mut Window, cx: &mut App) -> AnyView {
    let st = store(cx);
    let hosts = Kept::new(cx);
    let tab = cx.new(|cx| view::Tab::new(stores.clone(), hosts, st, cx));
    boards(cx).tabs.push(tab.downgrade());
    load(cx);
    tab.into()
}

/// This project's board is on show: the open project's tab or its pane on
/// the workbench, or a panel of a project open in a window of its own.
fn seen(project: &str, cx: &mut App) -> bool {
    if project.is_empty() { return false; }
    if crundi_shell::project(cx) != project { return crundi_shell::keep::open(cx).iter().any(|p| p == project); }
    let tab = util::current_tab(cx);
    tab == "kanban" || (tab == "workbench" && util::pane_shown(cx, "panel:kanban"))
}

pub fn on_batch(_: &Stores, batch: &[Event], cx: &mut App) {
    let (mut again, mut each) = (vec![], false);
    for e in batch {
        match e {
            Event::Server(n, v) if n == "kanban" => again.push(s(v, "project").to_lowercase()),
            Event::Connected(true) => each = true,
            _ => {}
        }
    }
    if again.is_empty() && !each { return; }
    // (One not on show is read again as it comes into view.)
    for st in all(cx) {
        let p = st.read(cx).project.clone();
        if (each || again.contains(&p.to_lowercase())) && seen(&p, cx) { load_store(&st, cx); }
    }
}

/// The project switched: the tab takes its board (as it was, at once), and
/// the board is read again.
pub fn on_project(_: &Stores, alias: &str, cx: &mut App) {
    // What was open on the one left does not stay over the new one.
    for st in all(cx) {
        if st.read(cx).project == alias { continue; }
        // (A line being typed on stays: it is there again on the way back.)
        let left = with(&st, cx, |k| { let had = k.clip.take().is_some(); k.visit = false; had });
        if left { refresh(&st, cx); }
    }
    let st = store_of(alias, cx);
    let tabs = boards(cx).tabs.clone();
    for t in tabs.iter().filter_map(|t| t.upgrade()) { let st = st.clone(); t.update(cx, |t, cx| t.show(st, cx)); }
    load(cx);
}

pub fn on_signed_in(stores: &Stores, cx: &mut App) { let p = crundi_shell::project(cx); on_project(stores, &p, cx); }

pub fn on_signed_out(_: &Stores, cx: &mut App) {
    for st in all(cx) {
        with(&st, cx, |k| {
            k.board = None; k.adding_task = None; k.adding_todo = None; k.media_task.clear(); k.media_todo.clear();
            k.thumbs.clear(); k.view = "board".into(); k.visit = false; k.state = if k.project.is_empty() { "none" } else { "loading" }.into(); k.clip = None; k.menu = None;
            // (An answer still on its way is for the account that left.)
            k.load_gen += 1;
        });
        let d = st.read(cx).drag.clone();
        d.update(cx, |d, cx| { *d = Drag::default(); cx.notify(); });
        refresh(&st, cx);
    }
    if dlg::is_open(cx) { cx.defer(|cx| util::in_window(cx, dlg::cancel)); }
}

/// Load the board now; its load's number (for `show_card`'s `after`).
pub fn load_now(cx: &mut App) -> u64 { load(cx); store(cx).read(cx).load_gen }

/// The open project's board again, from the server (with its media).
pub fn load(cx: &mut App) { let st = store(cx); load_store(&st, cx); }

/// Why the server did not give the board.
fn why(status: u64, error: &str) -> w::LoadError {
    if status == 0 { return w::LoadError::Said(if error.is_empty() { "the server did not say why".into() } else { error.to_string().into() }); }
    w::LoadError::of(status as u16, error)
}

pub(crate) fn load_store(st: &Entity<KStore>, cx: &mut App) {
    let (p, trash) = { let k = st.read(cx); (k.project.clone(), k.view == "trash") };
    if p.is_empty() { return; }
    let lg = with(st, cx, |k| { k.load_gen += 1; k.load_gen });
    let path = format!("/api/kanban?project={}{}", enc(&p), if trash { "&includeDeleted=1" } else { "" });
    let mpath = format!("/api/media/list?project={}&includeGeneral=1&kind=kanban", enc(&p));
    let st = st.clone();
    crundi_shell::call(cx, move |api| {
        let b = match api.get(&path) {
            Ok(v) => v,
            Err(ApiError::SignedOut) => return Err(ApiError::SignedOut),
            Err(ApiError::Status(code, m)) => json!({ "ok": false, "status": code, "error": m }),
            Err(e) => json!({ "ok": false, "error": e.to_string() }),
        };
        // (Extra: a board whose media list fails still shows, without its counts.)
        let m = if truthy(&b["ok"]) { api.get(&mpath).unwrap_or(Value::Null) } else { Value::Null };
        Ok(json!({ "b": b, "m": m }))
    }, move |r, cx| {
        if st.read(cx).load_gen != lg { return; }
        let v = r.unwrap_or_else(|e| json!({ "b": { "ok": false, "error": e } }));
        let b = &v["b"];
        let was = st.read(cx).state.clone();
        if !truthy(&b["ok"]) || !b["board"].is_object() {
            let e = why(b["status"].as_u64().unwrap_or(0), &s(b, "error"));
            with(&st, cx, |k| k.loaded_gen = lg);
            // A board already on screen stays where it is; the failure is said once.
            if was == "ok" {
                if seen(&p, cx) { let e = match e { w::LoadError::Said(t) => t.to_string(), w::LoadError::Missing => "this server does not support it".into() }; util::toast(cx, &format!("Could not refresh the board: {e}"), w::Toast::Error); }
                return;
            }
            let same = with(&st, cx, |k| { let same = k.state == "error" && k.error == e; k.error = e; k.state = "error".into(); same });
            if !same { refresh(&st, cx); }
            return;
        }
        let items = v["m"].get("items").and_then(|x| x.as_array()).cloned().unwrap_or_default();
        let (bt, btd) = board::media_groups(&items);
        // An answer that says what is there already tells nobody.
        let same = with(&st, cx, |k| {
            k.loaded_gen = lg;
            let same = k.state == "ok" && k.board.as_ref() == Some(&b["board"]) && k.media_task == bt && k.media_todo == btd;
            if !same { k.board = Some(b["board"].clone()); k.media_task = bt; k.media_todo = btd; k.state = "ok".into(); }
            same
        });
        if same { return; }
        load_thumbs(&st, cx);
        refresh(&st, cx);
    });
}

/// Show a card from elsewhere (Cru's show_in_crundi, the web's cruUiGo card:
/// flashKanbanTarget, then its Edit dialog when `open`). None: the board of
/// this project is not loaded yet (ask again); Some(false): no such card.
/// Added by Desktop (F150), for the Kanban tab already on show.
/// `after`: a load from `load_now` that must have come back first (the
/// web's `await loadKanban()`: a card made a moment ago is on the board).
pub fn show_card(id: &str, open: bool, after: u64, window: &mut Window, cx: &mut App) -> Option<bool> {
    let h = here(cx);
    let (loaded, col) = { let k = h.st.read(cx); (k.board.is_some() && k.loaded_gen >= after, k.col_of(id).map(|c| c.key.clone())) };
    if !loaded { return None; }
    let Some(col) = col else { return Some(false) };
    // Its section open, on the board or in the list: never behind the Trash.
    if h.st.read(cx).folds.contains(&col) { acts::fold(&col, cx); }
    let n = h.st.update(cx, |k, cx| { k.view = "board".into(); k.flash_seq += 1; let n = k.flash_seq; k.flash = Some((id.to_string(), n)); cx.notify(); n });
    let st = h.st.clone();
    util::after(cx, 2400, move |_, cx| { st.update(cx, |k, cx| if k.flash.as_ref().is_some_and(|f| f.1 == n) { k.flash = None; cx.notify(); }); });
    if open { act(&h, "edit-task", id, "", window, cx); }
    Some(true)
}
