//! Kanban (columns, cards, subtasks, drag to move, Trash, History) and the
//! card dialog: the web's loadKanban, renderKanban, setupKanbanHandlers and
//! kanbanPost (src/webapp-html.js), as native-gpui's planning/kanban.rs has
//! them, on v2's rules.
//!
//! - `KStore` (an entity) holds the board as the server sent it and what the
//!   screen keeps (the view, the open menus, the blank card, the attachments
//!   strip); it derives the columns' cards (`board::columns`) once per change
//!   and notifies once. `Drag` (its own entity) holds a press and a drag on
//!   their way, so a pointer move redraws the dragged card's clone and the
//!   columns whose drop line moved, nothing else.
//! - view.rs: the host (the tab, a workbench pane) that places the cached
//!   views: the toolbar (bar.rs), one view per column (cols.rs: a virtualised
//!   list of its cards) or one list for the stacked board, the Trash and
//!   History (pages.rs), and the layers over them (over.rs: the drag's clone,
//!   the attachments strip). A card is card_el.rs (painted, at rest) or
//!   live.rs (under the pointer). ask.rs: the card dialog.
//! - acts.rs: the posts and the actions; menus.rs, media.rs, drag.rs; drive.rs:
//!   the test driver's.
//! - board.rs: the pure rules (unit-tested).

mod acts;
pub mod ask;
mod bar;
pub mod board;
mod card_el;
mod cols;
mod drag;
mod drive;
mod live;
mod media;
mod menus;
mod over;
mod pages;
mod view;

use crate::util::{self, enc, s, truthy};
pub(crate) use acts::{act, cancel_line, click_control, control_box, toggle_todo};
use board::{Box4, Col, Row};
pub(crate) use drag::{own_edge, pointer_move, pointer_up, press, release};
pub use drive::{state, test_ui};
pub(crate) use media::{clip_close, clip_open, load_thumbs, media_task, media_todo, open_media};
pub(crate) use menus::todo_menu;
use crundi_core::live::Event;
use crundi_shell::Stores;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};
use std::{cell::RefCell, collections::{HashMap, HashSet}, rc::Rc, sync::Arc};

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
    /// Where it would land: (status, index, the card the line goes before).
    pub(crate) target: Option<(String, usize, String)>,
}

/// A card's attachments strip, against its paperclip (`btn`: the button's
/// box on the window; `w`: the card's width), as the web's placePop.
#[derive(Clone, PartialEq)]
pub(crate) struct Clip { pub task: String, pub btn: Box4, pub w: f32 }

/// Every column's and card's box on the window, as last painted (for the
/// drop target and the driver). Written while painting, never notified.
#[derive(Default)]
pub(crate) struct Boxes {
    /// (status, box): a column's, or in the stacked board each of its rows'.
    pub cols: Vec<(String, Box4)>,
    /// (status, id, box).
    pub cards: Vec<(String, String, Box4)>,
    /// A card at rest's controls: (card id, control, box) (for the driver).
    pub controls: Vec<(String, String, Box4)>,
    /// A press began on a card at rest: it stays at rest until the release
    /// (its click is its own, card_el.rs).
    pub pressing: bool,
    /// The control of a card at rest the press began on: (card id, control).
    /// Kept here, not in the painted card, so a frame drawn between the press
    /// and the release (the column redrawn by the pointer's move) keeps it.
    pub rest_press: Option<(String, String)>,
    /// A press began on a subtask row (its own drag; the card's press skips it).
    pub sub_press: bool,
}

pub struct KStore {
    pub(crate) board: Option<Value>,
    pub(crate) project: String,
    /// "board", "trash", "history".
    pub(crate) view: String,
    /// "none" (no project), "loading", "ok", "error".
    pub(crate) state: String,
    pub(crate) error: String,
    pub(crate) menu_open: HashSet<String>,
    pub(crate) adding_task: Option<String>,
    pub(crate) adding_todo: Option<String>,
    pub(crate) media_task: HashMap<String, Vec<Value>>,
    pub(crate) media_todo: HashMap<String, Vec<Value>>,
    pub(crate) thumbs: HashMap<String, Option<Arc<Image>>>,
    load_gen: u64,
    pub(crate) clip: Option<Clip>,
    pub(crate) task_input: Option<Entity<w::InputState>>,
    pub(crate) todo_input: Option<Entity<w::InputState>>,
    subs: Vec<Subscription>,
    // What the views draw, derived once per change.
    pub(crate) cols: Vec<Rc<Col>>,
    pub(crate) trash: Rc<(Vec<Row>, Vec<Row>)>,
    pub(crate) history: Rc<Vec<Row>>,
    pub(crate) boxes: Rc<RefCell<Boxes>>,
    pub drag: Entity<Drag>,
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
    fn new(cx: &mut Context<Self>) -> Self {
        KStore {
            board: None, project: String::new(), view: "board".into(), state: "loading".into(), error: String::new(),
            menu_open: HashSet::new(), adding_task: None, adding_todo: None, media_task: HashMap::new(), media_todo: HashMap::new(),
            thumbs: HashMap::new(), load_gen: 0, clip: None, task_input: None, todo_input: None, subs: vec![],
            cols: vec![], trash: Rc::default(), history: Rc::default(), boxes: Rc::default(), drag: cx.new(|_| Drag::default()), all_live: false, flash: None, flash_seq: 0, loaded_gen: 0,
        }
    }

    /// The columns, the Trash and the History from the board and what the
    /// screen keeps (once per change; a card that did not change keeps its
    /// Rc, so a column's list splices only the cards that did).
    fn derive(&mut self) {
        let Some(b) = self.board.as_ref() else { self.cols.clear(); self.trash = Rc::default(); self.history = Rc::default(); return };
        let mt: HashMap<String, usize> = self.media_task.iter().map(|(a, v)| (a.clone(), v.len())).collect();
        let mtd: HashMap<String, usize> = self.media_todo.iter().map(|(a, v)| (a.clone(), v.len())).collect();
        let ui = board::Ui { menu_open: Some(&self.menu_open), adding_task: self.adding_task.as_deref(), adding_todo: self.adding_todo.as_deref(), media_task: Some(&mt), media_todo: Some(&mtd) };
        let cols = board::columns(b, &ui);
        self.cols = cols.into_iter().enumerate().map(|(i, c)| match self.cols.get(i) { Some(old) if **old == c => old.clone(), _ => Rc::new(c) }).collect();
        let t = board::trash(b);
        if *self.trash != t { self.trash = Rc::new(t); }
        let h = board::history(b, board::local_time);
        if *self.history != h { self.history = Rc::new(h); }
    }

    fn task(&self, id: &str) -> Option<Value> {
        self.board.as_ref()?.get("tasks").and_then(|t| t.as_array()).and_then(|a| a.iter().find(|t| s(t, "id") == id)).cloned()
    }
}

struct Handle(Entity<KStore>);
impl Global for Handle {}

/// The store (handlers only; a view holds its handle).
pub fn store(cx: &App) -> Entity<KStore> { cx.global::<Handle>().0.clone() }
pub(crate) fn with<R>(cx: &mut App, f: impl FnOnce(&mut KStore) -> R) -> R { store(cx).update(cx, |k, _| f(k)) }
/// What changed is drawn: derive once, notify once.
pub(crate) fn refresh(cx: &mut App) { store(cx).update(cx, |k, cx| { k.derive(); cx.notify(); }); }
fn drag_with<R>(cx: &mut App, f: impl FnOnce(&mut Drag) -> R) -> R { let d = store(cx).read(cx).drag.clone(); d.update(cx, |d, cx| { let r = f(d); cx.notify(); r }) }

/// At start: the store and the workbench pane kind panel:kanban.
pub fn init(cx: &mut App) {
    let st = cx.new(KStore::new);
    cx.set_global(Handle(st));
    crundi_workbench::register_kind(cx, crundi_workbench::PaneKind {
        prefix: "panel:kanban",
        chat: false,
        make: Rc::new(|_, stores, window, cx| {
            let host = Host::new(stores, true, window, cx);
            // The board now (a pane opened, or restored with the layout).
            load(cx);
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
        .on_action(|_, action, _, cx| if action == "refresh" { load(cx); }));
}

/// The Kanban tab's view (layout: its body places the cached parts).
pub fn tab(stores: &Stores, window: &mut Window, cx: &mut App) -> AnyView {
    let host = Host::new(stores, false, window, cx);
    load(cx);
    cx.new(|cx| view::Tab::new(host, cx)).into()
}

/// The board is on show: its tab, or a pane on the workbench.
fn visible(cx: &mut App) -> bool {
    let tab = util::current_tab(cx);
    tab == "kanban" || (tab == "workbench" && util::pane_shown(cx, "panel:kanban"))
}

pub fn on_batch(_: &Stores, batch: &[Event], cx: &mut App) {
    let p = crundi_shell::project(cx).to_lowercase();
    let mut again = false;
    for e in batch {
        match e {
            Event::Server(n, v) if n == "kanban" => { if !p.is_empty() && s(v, "project").to_lowercase() == p { again = true; } }
            Event::Connected(true) => again = true,
            _ => {}
        }
    }
    if again && visible(cx) { load(cx); }
}

/// Each project's last board, while it is kept (redesign-8-2.md 7.4): a switch back draws it at once,
/// and the board read again replaces it.
struct KeptBoards(crundi_shell::keep::Kept<(Value, HashMap<String, Vec<Value>>, HashMap<String, Vec<Value>>)>);
impl Global for KeptBoards {}

pub fn on_project(_: &Stores, alias: &str, cx: &mut App) {
    if cx.try_global::<KeptBoards>().is_none() { let k = crundi_shell::keep::Kept::new(cx); cx.set_global(KeptBoards(k)); }
    let kept = cx.global::<KeptBoards>().0.clone();
    let changed = with(cx, |k| {
        let c = k.project != alias;
        if c {
            // The board left is put away (as it was shown: the trash's is not), the new one's taken back.
            if let (Some(b), true, false) = (k.board.take(), k.state == "ok", k.project.is_empty() || k.view == "trash") { kept.put(&k.project, (b, std::mem::take(&mut k.media_task), std::mem::take(&mut k.media_todo))); }
            k.menu_open.clear(); k.adding_task = None; k.adding_todo = None; k.clip = None;
            match kept.take(alias).filter(|_| k.view != "trash") {
                Some((b, mt, mtd)) => { k.board = Some(b); k.media_task = mt; k.media_todo = mtd; k.state = "ok".into(); }
                None => { k.board = None; k.media_task.clear(); k.media_todo.clear(); k.state = if alias.is_empty() { "none".into() } else { "loading".into() }; }
            }
        }
        k.project = alias.to_string();
        c
    });
    if changed { refresh(cx); }
    load(cx);
}

pub fn on_signed_in(stores: &Stores, cx: &mut App) { let p = crundi_shell::project(cx); on_project(stores, &p, cx); }

pub fn on_signed_out(_: &Stores, cx: &mut App) {
    with(cx, |k| {
        k.board = None; k.menu_open.clear(); k.adding_task = None; k.adding_todo = None; k.media_task.clear(); k.media_todo.clear();
        k.thumbs.clear(); k.view = "board".into(); k.state = "loading".into(); k.clip = None; k.project.clear();
    });
    drag_with(cx, |d| { d.drag = None; d.press = None; d.target = None; });
    if ask::is_open(cx) { cx.defer(|cx| util::in_window(cx, ask::cancel)); }
    refresh(cx);
}

/// Load the board now; its load's number (for `show_card`'s `after`).
pub fn load_now(cx: &mut App) -> u64 { load(cx); store(cx).read(cx).load_gen }

/// The board again, from the server (with its media).
pub fn load(cx: &mut App) {
    let p = crundi_shell::project(cx);
    if p.is_empty() { with(cx, |k| { k.board = None; k.state = "none".into(); }); return refresh(cx); }
    let trash = with(cx, |k| k.view == "trash");
    let lg = with(cx, |k| { k.load_gen += 1; k.load_gen });
    let path = format!("/api/kanban?project={}{}", enc(&p), if trash { "&includeDeleted=1" } else { "" });
    let mpath = format!("/api/media/list?project={}&includeGeneral=1&kind=kanban", enc(&p));
    crundi_shell::call(cx, move |api| {
        let b = api.get(&path)?;
        let m = api.get(&mpath).unwrap_or(Value::Null);
        Ok(json!({ "b": b, "m": m }))
    }, move |r, cx| {
        if with(cx, |k| k.load_gen != lg) || crundi_shell::project(cx) != p { return; }
        with(cx, |k| k.loaded_gen = lg);
        match r {
            Err(e) => with(cx, |k| { k.board = None; k.error = format!("Failed to load board: {e}"); k.state = "error".into(); }),
            Ok(v) => {
                let b = &v["b"];
                if !truthy(&b["ok"]) {
                    let e = s(b, "error");
                    with(cx, |k| { k.error = if e.is_empty() { "Failed to load".into() } else { e }; k.state = "error".into(); });
                } else {
                    let items = v["m"].get("items").and_then(|x| x.as_array()).cloned().unwrap_or_default();
                    let (bt, btd) = board::media_groups(&items);
                    with(cx, |k| { k.board = Some(b["board"].clone()); k.media_task = bt; k.media_todo = btd; k.state = "ok".into(); });
                    load_thumbs(cx);
                }
            }
        }
        refresh(cx);
    });
}

/// Show a card from elsewhere (Cru's show_in_crundi, the web's cruUiGo card:
/// flashKanbanTarget, then its Edit dialog when `open`). None: the board of
/// this project is not loaded yet (ask again); Some(false): no such card.
/// Added by Desktop (F150), for the Kanban tab already on show.
/// `after`: a load from `load_now` that must have come back first (the
/// web's `await loadKanban()`: a card made a moment ago is on the board).
pub fn show_card(id: &str, open: bool, after: u64, window: &mut Window, cx: &mut App) -> Option<bool> {
    let project = crundi_shell::project(cx);
    let (loaded, has) = { let k = store(cx).read(cx); (k.board.is_some() && k.project == project && k.loaded_gen >= after, k.task(id).is_some()) };
    if !loaded { return None; }
    if !has { return Some(false); }
    let n = store(cx).update(cx, |k, cx| { k.flash_seq += 1; let n = k.flash_seq; k.flash = Some((id.to_string(), n)); cx.notify(); n });
    crate::util::after(cx, 2400, move |_, cx| { store(cx).update(cx, |k, cx| if k.flash.as_ref().is_some_and(|f| f.1 == n) { k.flash = None; cx.notify(); }); });
    if open { act("edit-task", id, "", window, cx); }
    Some(true)
}
