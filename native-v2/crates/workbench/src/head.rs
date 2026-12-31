//! The panel header (DS › Panel header; the web's panelHeadHtml through
//! headHtmlLive and headHtmlPanel; `redesign-2.md` 3.6): `w::panel_head` for
//! every kind. The kind's icon (the drag handle), the title (a chat's or a
//! terminal's: click to rename), the kind's word, the state (Q12's words);
//! then the kind's tools (the plan pill, Secrets, its buttons, "Aa"), "…",
//! pin, full screen and close ("Sure?" for 3 s for a chat or a terminal).
//!
//! It folds by the panel's width (`folds`): under 520 the kind, under 360
//! every tool but "…" and close; a chat by its own steps (591 Text size,
//! Pin and Full screen; 531 the kind; 496 the state's word; 439 Secrets).
//! What folded is listed first in "…", then Split right, Split down, Move
//! left, Move right, Rename and the kind's own rows (`menu_rows`).
//!
//! A cached leaf view of its own, redrawn only when what it shows changes:
//! its info and extra (the kind's `watch` observes what they read and calls
//! `refresh`, which notifies only on a change), its frame (set from outside
//! by its host, `set_frame`, which notifies only on a change), its own menu
//! state, "Sure?" and rename box. What it does goes through `host_act` to
//! its host (`Host`): the workbench, or a window of its own (window.rs,
//! `redesign-8-windows.md` 3.3); no other line of it names the workbench.
//!
//! In a window of its own the header is the window's title bar: the
//! project's name where the kind stands (the kind in the icon's tooltip), no
//! pin and no Full screen, the window's own buttons after "…" (× puts the
//! panel back, nothing asked); its empty part moves the window (a double
//! click maximises), its icon is dragged over the workbench to put it back
//! there ("Let go over the workbench" while it is). "…" there: what folded,
//! Back to the workbench, Rename, the kind's rows, Close panel last.

use crate::extra::{self, HeadExtra, KindHead, TextSize};
use crundi_core::head as rules;
use crundi_shell::Projects;
use crundi_theme::{IconName, T};
use crundi_widgets::{self as w, HeadTagLook, MenuRow};
use gpui::{prelude::FluentBuilder as _, *};
use std::{cell::Cell, collections::HashMap, rc::Rc, time::Duration};

/// Where each panel's header and its Secrets key were last drawn, by the
/// panel's key: a kind's popover opens under its button (the web's
/// `openPop(trigger, { align: 'end' })`), under the header's end when the
/// button is folded into "…". Cells set as they are drawn (no redraw).
#[derive(Default)]
struct Spots(HashMap<String, Spot>);
impl Global for Spots {}

/// One header's: its bounds, its key's, whether the key is drawn, whether
/// its popover is open (the key in its open look), and the header to redraw.
struct Spot { head: Rc<Cell<Bounds<Pixels>>>, key: w::Anchor, drawn: Rc<Cell<bool>>, open: Rc<Cell<bool>>, who: EntityId }

/// Where a popover from panel `key`'s Secrets key goes: the key's bounds
/// while it is drawn, else None with the header's bounds (its "…" end).
pub fn secrets_spot(cx: &App, key: &str) -> Option<(Bounds<Pixels>, Option<Bounds<Pixels>>)> {
    let s = cx.try_global::<Spots>()?.0.get(key)?;
    Some((s.head.get(), s.drawn.get().then(|| s.key.bounds())))
}

/// Panel `key`'s Secrets popover opened or closed: its key in the open look
/// (the web's `aria-expanded`), that header redrawn only on a change.
pub fn secrets_open(cx: &mut App, key: &str, on: bool) {
    let Some(who) = cx.try_global::<Spots>().and_then(|sp| sp.0.get(key)).filter(|s| s.open.get() != on).map(|s| { s.open.set(on); s.who }) else { return };
    cx.notify(who);
}

/// A pane's title, its long title (wide panes) and its state.
#[derive(Clone, Default, PartialEq)]
pub struct HeadInfo { pub title: String, pub long: String, pub state: String }

/// What the host decides about a head: the panel's width (its folds), full
/// screen, pinned, focused, whether it can move left or right, and whether
/// it is a window of its own (its edge is then the window's).
#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub struct Frame { pub w: f32, pub full: bool, pub pinned: bool, pub focused: bool, pub can_left: bool, pub can_right: bool, pub window: bool }

/// Where a panel is hosted: the workbench, or a window of its own.
#[derive(Clone)]
pub enum Host { Workbench(WeakEntity<crate::Workbench>), Window(WeakEntity<crate::window::PanelWindow>) }

/// What a header asks its host to do. `Back`: a panel window's ×, its
/// "Back to the workbench".
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum HeadAct { Focus, Press(Point<Pixels>), Close, Pin, Full, SplitRight, SplitDown, MoveLeft, MoveRight, Maximize, TextSize(i8), OwnWindow, Back }

/// What a panel window tells its header: the project's name (drawn where
/// the kind stands) and whether its icon is being dragged back.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct WinHead { pub project: String, pub dragging: bool, pub online: bool }

/// What folds at a panel's width (the web's container queries on `.ds-ph`).
#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub struct Folds {
    /// The kind's word.
    pub kind: bool,
    /// The state's word (its dot stays): a chat's.
    pub word: bool,
    /// Text size ("Aa").
    pub size: bool,
    /// Pin and Full screen.
    pub controls: bool,
    /// Secrets.
    pub secrets: bool,
    /// Every tool of the kind (the plan pill, its buttons).
    pub tools: bool,
}

/// The folds of a panel `w` wide: DS › Panels for all (520, 360), a chat's
/// own steps (591, 531, 496, 439; Web chat's numbers, Q13).
pub fn folds(chat: bool, w: f32) -> Folds {
    let narrow = w < f32::from(T::PH_FOLD_TOOLS);
    if chat {
        let size = w < T::PH_CHAT_FOLD_SIZE;
        Folds { size, controls: size, kind: w < T::PH_CHAT_FOLD_KIND, word: w < T::PH_CHAT_FOLD_WORD, secrets: w < T::PH_CHAT_FOLD_SECRETS, tools: narrow }
    } else {
        Folds { kind: w < f32::from(T::PH_FOLD_KIND), word: false, size: narrow, controls: narrow, secrets: narrow, tools: narrow }
    }
}

/// A state as the header says it (Q12, the web's liveState and
/// shlStateWord): the dot's tone, the word, and whether the dot breathes.
/// Idle is the green dot alone.
pub fn state_word(state: &str) -> (&'static str, &'static str, bool) {
    match state {
        "working" => ("ok", "Working", true),
        "needs-input" => ("warn", "Needs input", false),
        "waiting" => ("warn", "Waiting", false),
        "exited" => ("idle", "Exited", false),
        "starting" => ("idle", "Starting", false),
        _ => ("ok", "", false),
    }
}

/// The state as the header says it with what the pane waits on (the web's
/// liveState, chatWaitState): exited first, then a wait ("Needs input" on
/// you, "Waiting" on a background command or the usage limit, the warn dot,
/// no timer), else `state_word`.
pub fn shown_state(state: &str, e: &HeadExtra) -> (&'static str, &'static str, bool) {
    if state == "exited" { return state_word(state); }
    match &e.waiting {
        Some((true, _)) => ("warn", "Needs input", false),
        Some((false, _)) => ("warn", "Waiting", false),
        None => state_word(state),
    }
}

/// The kind's icon by its key, where the kind registered none.
fn icon_by_key(key: &str) -> IconName {
    if key.starts_with("live:") { IconName::MessageSquare }
    else if key.starts_with("term:") { IconName::Terminal }
    else if key.starts_with("pend:") { IconName::Plus }
    else { crate::add_menu::icon_of(key.strip_prefix("panel:").and_then(|r| r.split(':').next()).unwrap_or("")) }
}

/// The kind's word: the kind's own, else "Chat" ("Chat, Aisha" for a
/// collaborator's; "Director" for a factory's), "Terminal", "Widget".
/// A chat of a worktree shown in its project's workbench (not the worktree's own): the branch beside its title.
pub(crate) fn branch_beside(t: &serde_json::Value, open: &str) -> Option<SharedString> {
    let of = crundi_core::worktrees::Of::read(t)?;
    (of.alias != open).then(|| SharedString::from(of.tag().to_string()))
}

pub(crate) fn kind_word(key: &str, own: Option<&str>, tags: &[extra::HeadTag]) -> Option<String> {
    if let Some(k) = own { return Some(k.to_string()); }
    if tags.iter().any(|t| t.look == HeadTagLook::Factory) { return Some("Director".into()); }
    if key.starts_with("live:") {
        return Some(match tags.iter().find(|t| t.look == HeadTagLook::Collab) { Some(c) => format!("Chat, {}", c.text), None => "Chat".into() });
    }
    if key.starts_with("term:") { return Some("Terminal".into()); }
    if key.starts_with("panel:widget") { return Some("Widget".into()); }
    None
}

/// A plan pill's state word for `w::plan_pill`, and whether it opens a plan.
fn plan_of(t: &extra::HeadTag) -> Option<(&'static str, bool)> {
    match t.look { HeadTagLook::Proposed => Some(("proposed", true)), HeadTagLook::Executing => Some(("executing", true)), HeadTagLook::Rejected => Some(("rejected", true)), HeadTagLook::Planning => Some(("planning", false)), _ => None }
}

/// One row of a header's "…", by what it is (the ids `menu_pick` reads).
#[derive(Clone, PartialEq, Debug)]
pub struct MoreRow { pub id: String, pub label: String, pub value: String, pub off: bool, pub sep: bool, /** Why it is off (under it). */ pub desc: String }

/// The rows of a header's "…" in the web's one order: what folded (the
/// kind's word, the plan, Secrets, the kind's buttons, Text size, Pin,
/// Full screen), then Split right, Split down, Move left, Move right, Open
/// in its own window, Rename, the kind's own rows.
#[cfg(test)]
pub fn menu_rows(fo: Folds, f: Frame, kind: Option<&str>, plan: Option<(&str, bool)>, secrets: Option<usize>, buttons: &[(String, String)], size: Option<String>, rename: bool, own: usize) -> Vec<MoreRow> {
    menu_rows_top(0, fo, f, kind, plan, secrets, buttons, size, rename, own, true)
}

/// The same with `top` of the kind's rows first (a chat's session row), a
/// line under them: their ids "top:<i>".
#[allow(clippy::too_many_arguments)]
pub fn menu_rows_top(top: usize, fo: Folds, f: Frame, kind: Option<&str>, plan: Option<(&str, bool)>, secrets: Option<usize>, buttons: &[(String, String)], size: Option<String>, rename: bool, own: usize, out: bool) -> Vec<MoreRow> {
    let r = row;
    let mut rows = folded_rows(top, fo, kind, plan, secrets, buttons, size);
    let tops = top;
    if fo.controls {
        rows.push(r("pin", "Pin size and position"));
        rows.push(r("full", if f.full { "Leave full screen" } else { "Full screen" }));
    }
    if tops > 0 && rows.len() > tops { rows[tops].sep = true; }
    let first = rows.len();
    rows.push(r("split-right", "Split right"));
    rows.push(r("split-down", "Split down"));
    // (Off, with the web's reason under it.)
    rows.push(if f.can_left { r("move-left", "Move left") } else { MoreRow { off: true, desc: "Nothing to its left".into(), ..r("move-left", "Move left") } });
    rows.push(if f.can_right { r("move-right", "Move right") } else { MoreRow { off: true, desc: "Nothing to its right".into(), ..r("move-right", "Move right") } });
    if first > 0 { rows[first].sep = true; }
    // Every kind but a new panel's launcher can go out (redesign-8-windows 3.4).
    if out { rows.push(r("own-window", "Open in its own window")); }
    if rename { rows.push(MoreRow { sep: true, ..r("rename", "Rename") }); }
    for i in 0..own { rows.push(MoreRow { sep: i == 0, ..r(&format!("own:{i}"), "") }); }
    rows
}

fn row(id: &str, label: &str) -> MoreRow { MoreRow { id: id.into(), label: label.into(), value: String::new(), off: false, sep: false, desc: String::new() } }

/// The kind's top rows and what folded (the plan, Secrets, the kind's
/// buttons, Text size), as both hosts list them first.
fn folded_rows(top: usize, fo: Folds, kind: Option<&str>, plan: Option<(&str, bool)>, secrets: Option<usize>, buttons: &[(String, String)], size: Option<String>) -> Vec<MoreRow> {
    let r = row;
    let mut rows: Vec<MoreRow> = (0..top).map(|i| r(&format!("top:{i}"), "")).collect();
    // (The kind's word, folded, is not listed: the web's "…" leaves it out.)
    let _ = kind;
    if fo.tools { if let Some((st, read)) = plan { rows.push(if read { r("fold-plan", "Show the plan") } else { MoreRow { off: true, ..r("info-plan", if st == "planning" { "Planning" } else { "Plan" }) } }); } }
    if fo.secrets { if let Some(n) = secrets { rows.push(MoreRow { value: if n > 0 { n.to_string() } else { String::new() }, ..r("fold-secrets", "Secrets for this chat") }); } }
    if fo.tools { for (a, label) in buttons { rows.push(r(&format!("fold-btn:{a}"), label)); } }
    if fo.size { if let Some(v) = size { rows.push(MoreRow { value: v, ..r("fold-size", "Text size") }); } }
    rows
}

/// A panel window's "…" (DS › Panels in their own window): what folded,
/// Back to the workbench, Rename, the kind's own rows, and last Close panel
/// ("Sure?" in its row, as the workbench's × asks it, when `armed`). No
/// splits, no moves, no pin and no Full screen.
#[allow(clippy::too_many_arguments)]
pub fn menu_rows_window(top: usize, fo: Folds, plan: Option<(&str, bool)>, secrets: Option<usize>, buttons: &[(String, String)], size: Option<String>, rename: bool, own: usize, armed: bool) -> Vec<MoreRow> {
    let r = row;
    let mut rows = folded_rows(top, fo, None, plan, secrets, buttons, size);
    if top > 0 && rows.len() > top { rows[top].sep = true; }
    let first = rows.len();
    rows.push(r("back", "Back to the workbench"));
    if first > 0 { rows[first].sep = true; }
    if rename { rows.push(r("rename", "Rename")); }
    for i in 0..own { rows.push(MoreRow { sep: i == 0, ..r(&format!("own:{i}"), "") }); }
    rows.push(MoreRow { sep: true, ..r("close-panel", if armed { "Sure?" } else { "Close panel" }) });
    rows
}

pub struct PaneHead {
    key: String,
    /// A chat's or a terminal's head (its state, two-step close, folds).
    chat: bool,
    /// The kind has a text size (the "Aa" button).
    zoom: bool,
    info: Rc<dyn Fn(&App) -> HeadInfo>,
    /// The kind's head (icon, word, buttons, extra, rows, actions).
    kind: Option<KindHead>,
    projects: Entity<Projects>,
    host: Host,
    /// The frame its host set (`set_frame`).
    frame: Frame,
    /// The info and extra as last drawn (`refresh` compares with them).
    last: Option<(HeadInfo, HeadExtra)>,
    /// "…" or "Aa" open (drawn open while its menu shows).
    more_open: bool,
    size_open: bool,
    /// Where its "…" is drawn (its menu's right edge on it, as the web's `align: 'end'`).
    more_at: w::Anchor,
    /// Close armed ("Sure?"), and the arming's number (its 3 s timer).
    armed: bool,
    arm_gen: u64,
    /// The rename box while renaming.
    renaming: Option<(Entity<w::InputState>, Subscription)>,
    /// A rename just made: (the new title, the title it replaced). Shown
    /// until the server's title changes (the web sets it at once).
    renamed: Option<(String, String)>,
    /// The header's box as last laid out (its menus open under its right end).
    bounds: Rc<Cell<Bounds<Pixels>>>,
    /// In a window of its own: what the window tells it, a press on the
    /// empty part (it moves the window once it moves), and "Close panel"
    /// armed in "…" (and the arming's number, its 3 s timer).
    win: Option<WinHead>,
    win_press: Option<Point<Pixels>>,
    close_armed: bool,
    close_gen: u64,
    _subs: Vec<Subscription>,
}

/// Where a pane's rename goes (the web's cellApiBase + '/rename'): a chat's
/// or a Claude terminal's; None: its title can't be renamed.
pub(crate) fn rename_path(key: &str) -> Option<String> {
    if let Some(id) = key.strip_prefix("live:") { return Some(format!("/api/ui-sessions/{id}/rename")); }
    key.strip_prefix("term:").map(|id| format!("/api/terminals/{id}/rename"))
}

/// A working chat's "since" (ms), from the server's list (workingSince).
/// "You named this": the person gave its title (the web's tbyMarked).
fn named_by_person(p: &Projects, key: &str) -> bool {
    let Some(id) = key.strip_prefix("live:").or_else(|| key.strip_prefix("term:")) else { return false };
    p.terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id)).and_then(|t| t.get("titleBy")).and_then(|v| v.as_str()) == Some("person")
}

fn working_since(p: &Projects, key: &str) -> Option<i64> {
    let id = key.strip_prefix("live:").or_else(|| key.strip_prefix("term:"))?;
    let t = p.terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id))?;
    t.get("workingSince").and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))).map(|v| v as i64).filter(|v| *v > 0)
}

/// The folds of a pane `w` wide that asks for its own (`HeadExtra::fold`).
fn folds_with(chat: bool, w: f32, e: &HeadExtra) -> Folds {
    let (f, own) = (folds(chat, w), e.fold.is_some_and(|at| w < at));
    Folds { controls: f.controls || own, tools: f.tools || own, ..f }
}

impl PaneHead {
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn new(key: String, chat: bool, zoom: bool, info: Rc<dyn Fn(&App) -> HeadInfo>, projects: Entity<Projects>, host: Host, watch: Box<dyn FnOnce(&mut Context<PaneHead>) -> Vec<Subscription>>, cx: &mut Context<Self>) -> Self {
        let mut subs = watch(cx);
        let kind = extra::head_of(cx, &key).map(|k| match k.each.clone() { Some(own) => own(cx.entity_id(), cx), None => k });
        if let Some(w) = kind.as_ref().and_then(|k| k.watch.clone()) { subs.extend(w(&key, cx)); }
        // Its spot goes with it (another header of the same key keeps its own).
        cx.on_release(|this: &mut PaneHead, cx| if cx.has_global::<Spots>() { let sp = cx.global_mut::<Spots>();
            if sp.0.get(&this.key).is_some_and(|s| Rc::ptr_eq(&s.head, &this.bounds)) { sp.0.remove(&this.key); }
        }).detach();
        PaneHead { key, chat, zoom, info, kind, projects, host, frame: Frame::default(), last: None, more_open: false, size_open: false, more_at: w::Anchor::default(), armed: false, arm_gen: 0,
            renaming: None, renamed: None, bounds: Rc::default(), win: None, win_press: None, close_armed: false, close_gen: 0, _subs: subs }
    }

    /// Its host changed (out to a window of its own, or back): the old host
    /// let go of it first.
    pub(crate) fn set_host(&mut self, host: Host, cx: &mut Context<Self>) {
        if matches!(host, Host::Workbench(_)) { self.win = None; }
        self.host = host;
        self.armed = false;
        self.close_armed = false;
        self.win_press = None;
        cx.notify();
    }

    /// What its window tells it (redrawn only on a change).
    pub(crate) fn set_win(&mut self, w: WinHead, cx: &mut Context<Self>) {
        if self.win.as_ref() != Some(&w) { self.win = Some(w); cx.notify(); }
    }

    /// In a window of its own.
    fn windowed(&self) -> bool { matches!(self.host, Host::Window(_)) }

    /// The title as it shows now (a rename just made, else the kind's).
    pub(crate) fn title_now(&self, cx: &App) -> String { let t = (self.info)(cx).title; self.shown_title(&t).to_string() }

    /// The host sets the frame; the head redraws only when it changed.
    pub(crate) fn set_frame(&mut self, f: Frame, cx: &mut Context<Self>) {
        if self.frame != f { self.frame = f; cx.notify(); }
    }

    /// What the title or the extra reads may have changed (the kind's
    /// `watch`): redraw only if the info or the extra did.
    pub fn refresh(&mut self, cx: &mut Context<Self>) {
        let now = ((self.info)(cx), self.extra(cx));
        if self.last.as_ref() != Some(&now) { self.last = Some(now); cx.notify(); }
    }

    fn extra(&self, cx: &App) -> HeadExtra {
        let listed = |cx: &App| {
            let id = self.key.strip_prefix("live:")?;
            let p = self.projects.read(cx);
            p.terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id)).cloned()
        };
        let mut e = match self.kind.as_ref().and_then(|k| k.extra.clone()) {
            Some(f) => f(&self.key, cx),
            None if self.key.starts_with("live:") => HeadExtra::chat_from(listed(cx).as_ref(), ""),
            None => HeadExtra::default(),
        };
        // A worktree's chat in its project's workbench: its branch beside the title, whichever kind gave the rest
        // (the chat area's own extra too).
        if e.branch.is_none() { e.branch = listed(cx).and_then(|t| branch_beside(&t, &self.projects.read(cx).open)); }
        e
    }

    /// The title as last drawn (the driver's "heads").
    pub fn drawn_title(&self) -> Option<String> {
        let (i, _) = self.last.as_ref()?;
        Some(self.shown_title(&i.title).to_string())
    }

    /// The kind's word as the header says it (the jump list's meta).
    pub(crate) fn kind_shown(&self, cx: &App) -> Option<String> {
        match &self.last { Some((_, e)) => self.kind_of(e), None => self.kind_of(&self.extra(cx)) }
    }

    /// "Sure?" is showing.
    pub(crate) fn armed(&self) -> bool { self.armed }

    /// A chat (not a terminal): its own fold widths (591, 531, 496, 439);
    /// a terminal folds as every panel (520, 360), as the web's.
    fn is_chat(&self) -> bool { self.key.starts_with("live:") }

    fn size_of(&self, cx: &App) -> Option<TextSize> { self.kind.as_ref().and_then(|k| k.size.clone()).and_then(|f| f(&self.key, cx)) }

    fn buttons(&self, e: &HeadExtra) -> Vec<extra::HeadButton> {
        self.kind.as_ref().map(|k| k.buttons.clone()).unwrap_or_default().into_iter().chain(e.buttons.iter().cloned()).collect()
    }

    fn rows_all(&self, cx: &App) -> (Vec<MoreRow>, Vec<MenuRow>, Vec<MenuRow>) {
        let (_, e) = self.last.clone().unwrap_or_else(|| ((self.info)(cx), self.extra(cx)));
        let fo = folds_with(self.is_chat(), self.frame.w, &e);
        let kind = self.kind_of(&e);
        let plan = e.tags.iter().find_map(plan_of);
        let buttons: Vec<(String, String)> = self.buttons(&e).iter().map(|b| (b.action.to_string(), b.tip.to_string())).collect();
        // (A parked pane has no tools, as the web's headHtmlParked: no Text size.)
        let size = (self.zoom && e.parked.is_none()).then(|| self.size_of(cx).map(|s| format!("{} px", s.now)).unwrap_or_default());
        let own = self.kind.as_ref().and_then(|k| k.more.clone()).map(|f| f(&self.key, cx)).unwrap_or_default();
        let top = self.kind.as_ref().and_then(|k| k.more_top.clone()).map(|f| f(&self.key, cx)).unwrap_or_default();
        let rename = rename_path(&self.key).is_some();
        if self.windowed() { return (menu_rows_window(top.len(), fo, plan, e.secrets, &buttons, size, rename, own.len(), self.close_armed), own, top); }
        (menu_rows_top(top.len(), fo, self.frame, kind.as_deref(), plan, e.secrets, &buttons, size, rename, own.len(), !self.key.starts_with("pend:")), own, top)
    }

    /// The kind's word: a parked chat's why (the web's parkedHeadWord), else its kind.
    fn kind_of(&self, e: &HeadExtra) -> Option<String> {
        match e.parked.as_ref() { Some((k, _)) => Some(k.clone()), None => kind_word(&self.key, self.kind.as_ref().and_then(|k| k.kind.as_deref()), &e.tags) }
    }

    /// The driver's view of the head: its kind, state, tools, folds, "…"
    /// rows, menus and rename box.
    pub(crate) fn props(&self, cx: &App) -> serde_json::Value {
        let (i, e) = self.last.clone().unwrap_or_default();
        let fo = folds_with(self.is_chat(), self.frame.w, &e);
        let (more, own, top) = self.rows_all(cx);
        let kind = self.kind_of(&e);
        let (_, word, _) = shown_state(&i.state, &e);
        let word = if e.parked.is_some() { "" } else { word };
        let b = self.bounds.get();
        serde_json::json!({
            // (In a window of its own the project's name stands there.)
            "kind": if fo.kind { None } else if let Some(w) = self.win.as_ref().filter(|_| self.windowed()) { Some(w.project.clone()) } else { kind },
            // (The server lost, in a window of its own: the word drawn, S7.)
            "state": if self.win.as_ref().is_some_and(|w| !w.online && self.windowed()) { Some("Reconnecting") } else if self.chat { Some(if fo.word { "" } else { word }) } else { None },
            "tags": e.tags.iter().filter(|t| plan_of(t).is_some()).map(|t| t.text.to_string()).collect::<Vec<_>>(),
            "branch": e.branch.as_ref().map(|b| b.to_string()),
            "secrets": e.secrets, "secretsOpen": cx.try_global::<Spots>().and_then(|sp| sp.0.get(&self.key)).is_some_and(|s| s.open.get()), "buttons": self.buttons(&e).iter().map(|b| b.action).collect::<Vec<_>>(),
            "kindIcon": self.kind.as_ref().and_then(|k| k.icon).is_some(),
            "size": self.zoom && e.parked.is_none(), "folds": { "kind": fo.kind, "word": fo.word, "size": fo.size, "controls": fo.controls, "secrets": fo.secrets, "tools": fo.tools },
            "parked": e.parked.as_ref().map(|(_, why)| why.clone()), "closeTip": if e.parked.is_some() { "Close this pane for good" } else { "Close" },
            "icon": e.icon, "waiting": e.waiting.as_ref().map(|w| w.1.clone()),
            "counts": e.counts.iter().map(|c| serde_json::json!({ "action": c.action, "n": c.n, "running": c.running, "tip": c.tip.to_string(), "open": c.open })).collect::<Vec<_>>(),
            "pc": e.pc.as_ref().map(|p| serde_json::json!({ "name": p.name.to_string(), "away": p.away, "busy": p.busy })),
            "more": more.iter().map(|r| { let label = r.id.strip_prefix("own:").and_then(|i| i.parse::<usize>().ok()).and_then(|i| own.get(i))
                .or_else(|| r.id.strip_prefix("top:").and_then(|i| i.parse::<usize>().ok()).and_then(|i| top.get(i))).map(|o| o.label.to_string()).unwrap_or_else(|| r.label.clone());
                serde_json::json!({ "id": r.id, "label": label, "value": r.value, "off": r.off, "desc": r.desc }) }).collect::<Vec<_>>(),
            "mark": self.renaming.is_none() && (self.renamed.is_some() || named_by_person(self.projects.read(cx), &self.key)),
            "menu": self.more_open, "sizeMenu": self.size_open, "armed": self.armed, "renaming": self.renaming.is_some(),
            "window": self.win.as_ref().map(|w| serde_json::json!({ "project": w.project, "dragging": w.dragging, "online": w.online, "closeArmed": self.close_armed })),
            "rect": { "x": f32::from(b.origin.x), "y": f32::from(b.origin.y), "w": f32::from(b.size.width), "h": f32::from(b.size.height) },
        })
    }

    fn shown_title<'a>(&'a self, title: &'a str) -> &'a str {
        match &self.renamed { Some((new, old)) if old == title => new, _ => title }
    }

    /// Ask the host: the one way out of the header.
    pub(crate) fn host_act(&self, act: HeadAct, window: &mut Window, cx: &mut App) {
        match &self.host {
            Host::Workbench(wb) => { if let Some(wb) = wb.upgrade() { let key = self.key.clone(); wb.update(cx, |wb, cx| wb.head_act(&key, act, window, cx)); } }
            Host::Window(pw) => { if let Some(pw) = pw.upgrade() { pw.update(cx, |pw, cx| pw.head_act(act, window, cx)); } }
        }
    }

    /// The host's own state: the last press became a drag (its title's click
    /// is then no rename).
    fn dragged(&self, cx: &App) -> bool {
        match &self.host { Host::Workbench(wb) => wb.upgrade().is_some_and(|wb| wb.read(cx).dragged()), Host::Window(pw) => pw.upgrade().is_some_and(|pw| pw.read(cx).dragged()) }
    }

    /// A tag's, a button's or Secrets' action: the kind's.
    fn run(&self, action: &str, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.kind.as_ref().and_then(|k| k.on_action.clone()) { f(&self.key, action, window, cx); }
    }

    /// Close: a chat's or a terminal's asks once ("Sure?" for 3 s), other
    /// kinds' go at once.
    pub(crate) fn press_close(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        // A panel window's ×: back to the workbench, nothing stopped, nothing asked.
        if self.windowed() { return self.host_act(HeadAct::Back, window, cx); }
        if !self.chat || self.armed {
            if self.armed { self.armed = false; cx.notify(); }
            return self.host_act(HeadAct::Close, window, cx);
        }
        self.armed = true;
        self.arm_gen += 1;
        let g = self.arm_gen;
        cx.spawn(async move |this: WeakEntity<PaneHead>, cx: &mut AsyncApp| {
            cx.background_executor().timer(Duration::from_millis(3000)).await;
            let _ = this.update(cx, |h, cx| if h.armed && h.arm_gen == g { h.armed = false; cx.notify(); });
        }).detach();
        cx.notify();
    }

    /// "Close panel" in a panel window's "…": a chat's or a terminal's asks
    /// "Sure?" in its row first (for 3 s, the menu staying open), as the
    /// workbench's ×; other kinds' close at once.
    fn close_panel(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.chat || self.close_armed {
            self.close_armed = false;
            cx.notify();
            return self.host_act(HeadAct::Close, window, cx);
        }
        self.close_armed = true;
        self.close_gen += 1;
        let g = self.close_gen;
        cx.spawn(async move |this: WeakEntity<PaneHead>, cx: &mut AsyncApp| {
            cx.background_executor().timer(Duration::from_millis(3000)).await;
            let _ = this.update(cx, |h, cx| if h.close_armed && h.close_gen == g { h.close_armed = false; cx.notify(); });
        }).detach();
        cx.notify();
    }

    /// Where the header's menus open: under its right end.
    /// "…"'s menu: under it, its right edge on the button's (the header's
    /// right end until the button is drawn).
    fn more_place(&self) -> w::Placement {
        let b = self.more_at.bounds();
        if b.size.width > px(0.) { w::Placement::BelowEnd(b) } else { self.menu_place() }
    }

    fn menu_place(&self) -> w::Placement {
        let b = self.bounds.get();
        let x = (b.right() - T::S_1 - T::MENU_W).max(b.left());
        w::Placement::Below(Bounds::new(point(x, b.top()), size(T::MENU_W, b.size.height)))
    }

    /// The "…" menu's rows as they show now (drawn again from here after a
    /// row that keeps it open, a chat's Stop Claude armed).
    fn menu_now(&self, cx: &App) -> (Vec<MenuRow>, Vec<MoreRow>, Vec<String>) {
        let (rows, own, top) = self.rows_all(cx);
        let menu: Vec<MenuRow> = rows.iter().map(|r| {
            let kinds = r.id.strip_prefix("own:").and_then(|i| i.parse::<usize>().ok()).and_then(|i| own.get(i))
                .or_else(|| r.id.strip_prefix("top:").and_then(|i| i.parse::<usize>().ok()).and_then(|i| top.get(i)));
            let base = match kinds {
                Some(o) => o.clone(),
                None if r.id == "back" => MenuRow::item(r.id.clone(), r.label.clone()).ico(crundi_theme::Ico::Undo),
                // Close panel in `bad`; its first press keeps the menu, now "Sure?".
                None if r.id == "close-panel" => { let m = MenuRow::item(r.id.clone(), r.label.clone()).icon(IconName::X).danger().armed(self.close_armed); if self.chat && !self.close_armed { m.keep() } else { m } }
                None => MenuRow::item(r.id.clone(), r.label.clone()).icon(row_icon(&r.id, self.frame)).value(r.value.clone()).desc(r.desc.clone()).off(r.off),
            };
            // Pin is a switch item, as the web's.
            let base = if r.id == "pin" { base.switch(self.frame.pinned) } else { base };
            if r.sep { base.sep() } else { base }
        }).collect();
        // (With the rows a kind's row opens beside the menu: picked, they are the kind's too.)
        let own_ids: Vec<String> = own.iter().chain(top.iter()).flat_map(|o| std::iter::once(o.id.clone()).chain(o.kids.iter().filter(|_| o.beside).map(|k| k.id.clone()))).collect();
        (menu, rows, own_ids)
    }

    /// "…": the menu of `rows_now`.
    pub(crate) fn open_more(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let _ = window;
        let (menu, rows, own_ids) = self.menu_now(cx);
        let me = cx.entity().downgrade();
        let opener: SharedString = format!("ph-{}-more", self.key).into();
        // (Closed, unless its own menu came back meanwhile.)
        let closed = { let (me, o) = (me.clone(), opener.clone()); Rc::new(move |_: &mut Window, cx: &mut App| { let still = w::menu_opener(cx).as_ref() == Some(&o); let _ = me.update(cx, |h, cx| if h.more_open && !still { h.more_open = false; cx.notify(); }); }) as Rc<dyn Fn(&mut Window, &mut App)> };
        let model = { let me = me.clone(); Rc::new(move |cx: &App| me.upgrade().map(|h| h.read(cx).menu_now(cx).0).unwrap_or_default()) };
        let picked_rows = rows.clone();
        let place = self.more_place();
        // Opened after this update: the menu reads its rows from the model,
        // which reads this head (read while updated, it would panic).
        cx.defer(move |cx| {
            let me2 = me.clone();
            w::open_menu(cx, place, menu, w::MenuOpts { opener: Some(opener.clone()), closed: Some(closed), model: Some(model), ..Default::default() }, move |id, window, cx| {
                let Some(h) = me2.upgrade() else { return };
                // A kind's own row: its id is the kind's.
                let own_pick = own_ids.iter().any(|o| *o == id) && !picked_rows.iter().any(|r| r.id == id);
                h.update(cx, |h, cx| h.more_pick(&id, own_pick, window, cx));
            });
            // (A press on "…" just after its menu shut opens nothing.)
            let open = w::menu_opener(cx).as_ref() == Some(&opener);
            let _ = me.update(cx, |h, cx| { h.more_open = open; cx.notify(); });
        });
    }

    fn more_pick(&mut self, id: &str, own: bool, window: &mut Window, cx: &mut Context<Self>) {
        // What a row opens (the icon picker, a popover) stands under "…".
        if let w::Placement::Below(b) = self.menu_place() { extra::set_anchor(cx, b); }
        if own { return self.run(id, window, cx); }
        match id {
            "fold-plan" => self.run("chat-plan", window, cx),
            "fold-secrets" => self.run("chat-secrets", window, cx),
            "fold-size" => { let me = cx.entity(); window.defer(cx, move |window, cx| me.update(cx, |h, cx| h.open_size(window, cx))); }
            "pin" => self.host_act(HeadAct::Pin, window, cx),
            "full" => self.host_act(HeadAct::Full, window, cx),
            "split-right" => self.host_act(HeadAct::SplitRight, window, cx),
            "split-down" => self.host_act(HeadAct::SplitDown, window, cx),
            "move-left" => self.host_act(HeadAct::MoveLeft, window, cx),
            "move-right" => self.host_act(HeadAct::MoveRight, window, cx),
            "own-window" => self.host_act(HeadAct::OwnWindow, window, cx),
            "back" => self.host_act(HeadAct::Back, window, cx),
            "close-panel" => self.close_panel(window, cx),
            "rename" => self.start_rename(window, cx),
            _ => if let Some(a) = id.strip_prefix("fold-btn:") { let a = a.to_string(); self.run(&a, window, cx); },
        }
    }

    /// "Aa": A− and A+ with the size each gives, Reset (the web's
    /// liveFontRows). A− and A+ keep it open, showing the new sizes.
    pub(crate) fn open_size(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let _ = window;
        let s = self.size_of(cx);
        let (lo_ok, hi_ok) = s.map_or((true, true), |s| (s.now > s.lo, s.now < s.hi));
        let v = |d: i32| s.map(|s| format!("{} px", (s.now + d).clamp(s.lo, s.hi))).unwrap_or_default();
        let reset = s.map(|s| format!("Reset to {} px", s.base)).unwrap_or_else(|| "Reset text size".into());
        let mut rows = vec![MenuRow::title("Text size")];
        // The size now under the title, when the kind says it.
        if let Some(s) = s { rows.push(MenuRow::desc_line(format!("{} px", s.now))); }
        rows.extend([
            MenuRow::item("a-", "A\u{2212}").icon(IconName::Minus).value(v(-1)).off(!lo_ok),
            MenuRow::item("a+", "A+").icon(IconName::Plus).value(v(1)).off(!hi_ok),
            MenuRow::item("a0", reset).icon(IconName::RotateCcw).sep(),
        ]);
        let me = cx.entity().downgrade();
        let opener: SharedString = format!("ph-{}-size", self.key).into();
        let closed = { let (me, o) = (me.clone(), opener.clone()); Rc::new(move |_: &mut Window, cx: &mut App| { let still = w::menu_opener(cx).as_ref() == Some(&o); let _ = me.update(cx, |h, cx| if h.size_open && !still { h.size_open = false; cx.notify(); }); }) as Rc<dyn Fn(&mut Window, &mut App)> };
        w::open_menu(cx, self.menu_place(), rows, w::MenuOpts { opener: Some(opener.clone()), closed: Some(closed), ..Default::default() }, move |id, window, cx| {
            let Some(h) = me.upgrade() else { return };
            let d: i8 = match id.as_str() { "a-" => -1, "a+" => 1, _ => 0 };
            h.update(cx, |h, cx| h.host_act(HeadAct::TextSize(d), window, cx));
            // A− and A+ stay open on the new sizes (the web's keep).
            if d != 0 { window.defer(cx, move |window, cx| h.update(cx, |h, cx| h.open_size(window, cx))); }
        });
        self.size_open = w::menu_opener(cx).as_ref() == Some(&opener);
        cx.notify();
    }

    /// Click on the title: the box, its text all selected, focused.
    pub(crate) fn start_rename(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.renaming.is_some() || rename_path(&self.key).is_none() { return; }
        let current = (self.info)(cx).title;
        let current = self.shown_title(&current).to_string();
        let st = cx.new(|cx| w::InputState::new(window, cx));
        st.update(cx, |s, cx| { s.set_value(current, window, cx); s.select_all(window, cx); s.focus(window, cx); });
        let sub = cx.subscribe_in(&st, window, |this, _, ev: &w::InputEvent, _, cx| match ev {
            w::InputEvent::PressEnter { .. } | w::InputEvent::Blur => this.end_rename(true, cx),
            _ => {}
        });
        self.renaming = Some((st, sub));
        cx.notify();
    }

    /// Enter or a click away saves; Escape puts the title back.
    fn end_rename(&mut self, save: bool, cx: &mut Context<Self>) {
        let Some((st, _)) = self.renaming.take() else { return };
        let text = st.read(cx).value().to_string();
        if save { self.rename_to(&text, cx); }
        cx.notify();
    }

    /// Rename: trimmed ("Terminal" when empty), shown at once, then told to
    /// the server; an unchanged title sends nothing (the web's renameTerminal).
    pub(crate) fn rename_to(&mut self, input: &str, cx: &mut Context<Self>) {
        let Some(path) = rename_path(&self.key) else { return };
        let server = (self.info)(cx).title;
        let Some(title) = rules::rename_value(input, self.shown_title(&server)) else { return };
        self.renamed = Some((title.clone(), server));
        cx.notify();
        crundi_shell::call(cx, move |api| api.post(&path, &serde_json::json!({ "title": title })), |_, _| {});
    }
}

/// A "…" row's icon (the web's: split-right, split-down, chevrons, pencil).
fn row_icon(id: &str, f: Frame) -> IconName {
    match id {
        "split-right" => IconName::Columns2, "split-down" => IconName::Rows2,
        "move-left" => IconName::ChevronLeft, "move-right" => IconName::ChevronRight,
        "rename" => IconName::Pencil, "pin" => IconName::Pin, "own-window" => IconName::ExternalLink,
        "full" => { let _ = f; IconName::Maximize }
        "fold-secrets" => IconName::Key, "fold-size" => IconName::Type, "fold-plan" => IconName::List,
        "info-plan" => IconName::Info,
        _ => IconName::Square,
    }
}

impl Render for PaneHead {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("head");
        let f = self.frame;
        let info = (self.info)(cx);
        let e = self.extra(cx);
        self.last = Some((info.clone(), e.clone()));
        // A rename shows until the server's title moves on.
        if self.renamed.as_ref().is_some_and(|(_, old)| *old != info.title) { self.renamed = None; }
        let fo = folds_with(self.is_chat(), f.w, &e);
        let id: SharedString = format!("ph-{}", self.key).into();
        let shown = self.shown_title(&info.title).to_string();
        let (title, _) = rules::title_shown(&shown, if self.renamed.is_some() { "" } else { &info.long }, f.w);
        let icon = self.kind.as_ref().and_then(|k| k.icon).unwrap_or_else(|| icon_by_key(&self.key));
        let win = self.win.clone().filter(|_| self.windowed());
        // In a window of its own, while its icon is dragged back: what letting go does.
        let title = if win.as_ref().is_some_and(|w| w.dragging) { "Let go over the workbench".to_string() } else { title.to_string() };
        let mut head = w::panel_head(id.clone(), icon, title).width(px(f.w)).fold(fo.kind, fo.controls)
            .full(f.full).armed(self.armed).pinned(f.pinned).more_open(self.more_open).more_at(self.more_at.clone());
        head = match &win {
            // The icon takes the panel back (W1): its press goes to the window.
            Some(_) => head.icon_tip(match self.kind_of(&e) { Some(k) => format!("{k}. Drag over the workbench to put it back"), None => "Drag over the workbench to put it back".into() })
                .on_icon_down(cx.listener(|this, e: &MouseDownEvent, window, cx| { cx.stop_propagation(); if this.renaming.is_none() { this.host_act(HeadAct::Press(e.position), window, cx); } }))
                .window(|_, window, _| window.minimize_window(), |_, window, _| crundi_shell::winctl::toggle_maximize(window)),
            None => head.icon_tip("Drag to move").on_icon_down(|_, _, _| {}),
        };
        // Its own icon at 15, in the words' colour (else the kind's).
        if let Some(n) = e.icon.as_deref().filter(|n| crundi_theme::Ico::from_name(n).is_some()) { head = head.icon_el(w::chat_icon(n, "", 15)); }
        // The project's name where the kind stands, in a window of its own.
        match &win { Some(w) => { head = head.kind(w.project.clone()); } None => if let Some(k) = self.kind_of(&e) { head = head.kind(k); } }
        if e.parked.is_some() { head = head.close_tip("Close this pane for good"); }
        let mut chips: Vec<AnyElement> = vec![];
        // A worktree's chat in its project's list: its branch (next-4.md E), at every width (it is cut, never folded:
        // which worktree it is matters more than the kind's word).
        if let Some(b) = e.branch.clone() {
            head = head.tag(div().id(SharedString::from(format!("{id}-branch"))).flex().flex_initial().min_w_0().items_center().gap(T::S_1).max_w(T::WT_TAG_MAX).overflow_hidden()
                .text_size(T::TX_META).font_family(T::MONO_DS).whitespace_nowrap().text_color(T::t3())
                .child(w::ico(crundi_theme::Ico::GitBranch, T::IC_CHEV).flex_none()).child(div().min_w_0().truncate().child(b.clone())).child(w::find::mark(b.clone()))
                .tooltip(w::tooltip(SharedString::from(format!("In the worktree {b}")))));
        }
        // The PC it runs on: its chip opens Bring changes back.
        if let Some(pc) = e.pc.clone() {
            let chip = div().id(SharedString::from(format!("{id}-pc"))).flex().flex_none().items_center().gap(T::S_1).max_w(px(170.)).overflow_hidden().rounded(T::R_CTL)
                .text_size(T::TX_META).whitespace_nowrap().text_color(if pc.away { T::t3() } else { T::t2() })
                .when(pc.busy, |d| d.opacity(0.6)).when(!pc.away, |d| d.hover(|d| d.text_color(T::t1()))).cursor_pointer()
                .child(w::icon(IconName::HardDrive, px(12.))).child(div().truncate().child(pc.name.clone())).child(w::find::mark(pc.name.clone()))
                .tooltip(w::tooltip(pc.tip.clone()))
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .on_click(cx.listener(|this, _, window, cx| this.run("chat-pc", window, cx)));
            chips.push(chip.into_any_element());
        }
        if !chips.is_empty() { head = head.chip(div().flex().flex_none().items_center().gap(T::S_2).min_w_0().children(chips)); }
        // The pencil after a title the person gave (or just gave here).
        if self.renaming.is_none() && (self.renamed.is_some() || named_by_person(self.projects.read(cx), &self.key)) { head = head.mark(true); }
        if let Some((_, why)) = e.parked.as_ref() {
            // Parked: the hollow dot alone, why and when as its tooltip.
            head = head.state("parked", "").state_tip(why.clone());
        } else if self.chat {
            let (tone, word, live) = shown_state(&info.state, &e);
            head = head.state(tone, if fo.word { "" } else { word }).live(live);
            if let Some((_, words)) = e.waiting.as_ref().filter(|_| info.state != "exited") { head = head.state_tip(words.clone()); }
            else if info.state == "working" { if let Some(ms) = working_since(self.projects.read(cx), &self.key) { head = head.since(ms); } }
        }
        // The server lost, in a window of its own (S7): the last content stays, a grey dot and the word say so.
        if win.as_ref().is_some_and(|w| !w.online) { head = head.state("idle", "Reconnecting").live(false); }
        // The pane's own parts: in the title's place, before the tools.
        if let Some(p) = self.kind.as_ref().and_then(|k| k.parts.clone()) {
            let (title, tool) = p(f.w, cx);
            if let Some(e) = title { head = head.title_el(e); }
            if let Some(e) = tool { head = head.tool(e); }
        }
        // The kind's tools, in the web's order: the plan pill, the kind's
        // buttons, Secrets, Text size.
        if !fo.tools {
            for t in e.tags.iter() {
                let Some((st, read)) = plan_of(t) else { continue };
                let pill = w::plan_pill(SharedString::from(format!("{id}-plan")), st, if st == "planning" { "Planning" } else { "Plan" }).tooltip(w::tooltip(t.tip.clone()));
                head = head.tool(if read { pill.on_click(cx.listener(|this, _, window, cx| this.run("chat-plan", window, cx))).into_any_element() } else { pill.into_any_element() });
            }
        }
        // Agents, then Background commands: hidden at 0, the live dot while
        // one runs; never folded on a desktop (the web's). Its popover opens
        // under it (`take_head_anchor`).
        for c in e.counts.iter().filter(|c| c.n > 0) {
            let a = c.action;
            let bid = SharedString::from(format!("{id}-count-{a}"));
            let anchor = w::Anchor::of(SharedString::from(format!("{bid}-at")), window, cx);
            let at = anchor.clone();
            let b = w::icon_count_open(bid, c.icon, c.n, c.tip.clone(), false, c.open)
                // (Agents at work breathe; a background task, a dev server
                // running for hours, stands still: nothing drawn while idle.)
                .when(c.running > 0, |b| b.child(w::status_dot("ok", a != "chat-tasks")))
                .on_click(cx.listener(move |this, _, window, cx| { extra::set_anchor(cx, at.bounds()); this.run(a, window, cx); }));
            head = head.tool(div().relative().flex().flex_none().items_center().child(b).child(anchor.measure()));
        }
        if !fo.tools {
            for b in self.buttons(&e) {
                let a = b.action;
                let bid = SharedString::from(format!("{id}-btn-{a}"));
                let btn = match (b.icon, b.ico) { (Some(i), _) => w::icon_button(bid, i, b.tip.clone()), (None, Some(i)) => w::ico_button(bid, i, b.tip.clone()), _ => w::word_button(bid, b.text.clone(), b.tip.clone()) };
                head = head.tool(btn.on_click(cx.listener(move |this, _, window, cx| this.run(a, window, cx))));
            }
        }
        // The key's place, for its popover (`secrets_spot`).
        let spot = {
            let who = cx.entity_id();
            let spots = &mut cx.default_global::<Spots>().0;
            let s = spots.entry(self.key.clone()).or_insert_with(|| Spot { head: self.bounds.clone(), key: w::Anchor::default(), drawn: Rc::default(), open: Rc::default(), who });
            (s.key.clone(), s.drawn.clone(), s.open.get())
        };
        spot.1.set(false);
        if let (Some(n), false) = (e.secrets, fo.secrets) {
            spot.1.set(true);
            head = head.tool(div().relative().flex_none().child(w::icon_count_open(SharedString::from(format!("{id}-secrets")), IconName::Key, n, "Secrets for this chat", false, spot.2)
                .on_click(cx.listener(|this, _, window, cx| this.run("chat-secrets", window, cx)))).child(spot.0.measure()));
        }
        if self.zoom && !fo.size && e.parked.is_none() {
            let open = self.size_open;
            let b = w::word_button(SharedString::from(format!("{id}-size")), "Aa", "Text size");
            let b = if open { w::looks::look(b, w::Kind::Open) } else { b };
            head = head.tool(b.on_click(cx.listener(|this, _, window, cx| this.open_size(window, cx))));
        }
        let head = head
            .on_more(cx.listener(|this, _, window, cx| this.open_more(window, cx)))
            .on_pin(cx.listener(|this, _, window, cx| this.host_act(HeadAct::Pin, window, cx)))
            .on_full(cx.listener(|this, _, window, cx| this.host_act(HeadAct::Full, window, cx)))
            .on_close(cx.listener(|this, _, window, cx| this.press_close(window, cx)));
        let head = if let Some((st, _)) = &self.renaming {
            head.title_el(div().id(SharedString::from(format!("{id}-rename"))).flex_1().min_w_0()
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .capture_key_down(cx.listener(|this, e: &KeyDownEvent, _, cx| if e.keystroke.key == "escape" { cx.stop_propagation(); this.end_rename(false, cx); }))
                .child(w::title_input(st)))
        } else if rename_path(&self.key).is_some() {
            head.on_title(cx.listener(|this, e: &ClickEvent, window, cx| {
                // (Not the end of a drag that began on the title.)
                if e.click_count() == 1 && !this.dragged(cx) { this.start_rename(window, cx); }
            }))
        } else { head };
        let bounds = self.bounds.clone();
        let full = f.full;
        // The header's box: a press on its empty part (or the icon) picks the
        // panel up once it moves; a double click maximises it. In a window of
        // its own the empty part is the title bar: it moves the window once it
        // moves 4 (as the top bar), a double click maximises the window.
        let windowed = win.is_some();
        let el = div().id(id).relative().size_full().bg(if full { T::bg0() } else { T::bg1() })
            .on_mouse_down(MouseButton::Left, cx.listener(move |this, e: &MouseDownEvent, window, cx| {
                if this.renaming.is_some() { return; }
                if e.click_count == 2 { this.win_press = None; return this.host_act(HeadAct::Maximize, window, cx); }
                if windowed { this.win_press = Some(e.position); return; }
                this.host_act(if full { HeadAct::Focus } else { HeadAct::Press(e.position) }, window, cx);
            }))
            .when(windowed, |d| d
                .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, window, _| {
                    let Some(from) = this.win_press else { return };
                    if e.pressed_button != Some(MouseButton::Left) { this.win_press = None; return; }
                    let d = e.position - from;
                    if f32::from(d.x).abs() + f32::from(d.y).abs() >= 4. { this.win_press = None; crundi_shell::winctl::start_move(window); }
                }))
                .on_mouse_up(MouseButton::Left, cx.listener(|this, _, _, _| this.win_press = None)))
            .child(head)
            .child(canvas(move |b, _, _| bounds.set(b), |_, _, _, _| {}).absolute().inset_0());
        let _ = window;
        // One paint layer (w::layer): every pane's head is replayed each
        // frame. Not while renaming: the box's caret would go under its text.
        if self.renaming.is_some() { el.into_any_element() } else { w::layer(el).into_any_element() }
    }
}

#[cfg(test)]
mod tests {
    use super::{folds, menu_rows, state_word, Frame};

    #[test]
    fn folds_by_width_as_the_web() {
        let p = |w| folds(false, w);
        assert!(!p(520.).kind && p(519.).kind);
        assert!(!p(360.).tools && p(359.).tools && p(359.).controls);
        assert!(!p(400.).controls && !p(400.).size);
        let c = |w| folds(true, w);
        assert!(!c(591.).size && c(590.).size && c(590.).controls && !c(590.).kind);
        assert!(!c(531.).kind && c(530.).kind && !c(530.).word);
        assert!(!c(496.).word && c(495.).word && !c(495.).secrets);
        assert!(!c(439.).secrets && c(438.).secrets && !c(438.).tools);
        assert!(c(359.).tools);
    }

    #[test]
    fn state_words_as_the_web() {
        assert_eq!(state_word("working"), ("ok", "Working", true));
        assert_eq!(state_word("needs-input").1, "Needs input");
        assert_eq!(state_word("waiting").1, "Waiting");
        assert_eq!(state_word("idle"), ("ok", "", false));
        assert_eq!(state_word("").1, "");
        assert_eq!(state_word("exited").1, "Exited");
        assert_eq!(state_word("starting").1, "Starting");
    }

    #[test]
    fn more_rows_in_the_web_order() {
        let ids = |r: Vec<super::MoreRow>| r.into_iter().map(|r| r.id).collect::<Vec<_>>();
        let f = Frame { w: 900., can_left: false, can_right: true, ..Default::default() };
        // Wide: nothing folded; Split, Move, Rename, the kind's rows.
        let r = menu_rows(folds(true, 900.), f, Some("Chat"), None, Some(2), &[], Some("13 px".into()), true, 2);
        assert_eq!(ids(r.clone()), ["split-right", "split-down", "move-left", "move-right", "own-window", "rename", "own:0", "own:1"]);
        assert!(r[2].off && !r[3].off, "nothing to its left");
        assert_eq!((r[2].desc.as_str(), r[3].desc.as_str()), ("Nothing to its left", ""), "the reason under it, as the web's");
        assert!(!r[4].sep && r[5].sep && r[6].sep && !r[7].sep);
        // A chat under 591: Text size, Pin and Full first.
        let r = menu_rows(folds(true, 580.), f, Some("Chat"), None, Some(2), &[], Some("13 px".into()), true, 0);
        assert_eq!(ids(r.clone())[..4], ["fold-size", "pin", "full", "split-right"]);
        assert!(r[3].sep && r[0].value == "13 px");
        // Under 360 (the kind's word not listed): the plan, Secrets, the buttons, Text size, Pin, Full.
        let r = menu_rows(folds(true, 340.), f, Some("Chat, Aisha"), Some(("proposed", true)), Some(3), &[("help".into(), "Shortcuts".into())], Some(String::new()), true, 0);
        assert_eq!(ids(r.clone())[..7], ["fold-plan", "fold-secrets", "fold-btn:help", "fold-size", "pin", "full", "split-right"]);
        assert_eq!(r[1].value, "3");
        // A panel: no rename, no size.
        let r = menu_rows(folds(false, 700.), f, None, None, None, &[], None, false, 0);
        assert_eq!(ids(r), ["split-right", "split-down", "move-left", "move-right", "own-window"]);
        // A new panel's launcher cannot go out.
        let r = super::menu_rows_top(0, folds(false, 700.), f, None, None, None, &[], None, false, 0, false);
        assert_eq!(ids(r), ["split-right", "split-down", "move-left", "move-right"]);
    }

    #[test]
    fn a_panel_windows_more_rows() {
        let ids = |r: Vec<super::MoreRow>| r.into_iter().map(|r| r.id).collect::<Vec<_>>();
        // Wide: Back, Rename, the kind's rows, Close panel last; no splits, moves, pin or full.
        let r = super::menu_rows_window(0, folds(true, 900.), None, Some(1), &[], Some("13 px".into()), true, 2, false);
        assert_eq!(ids(r.clone()), ["back", "rename", "own:0", "own:1", "close-panel"]);
        assert!(r[2].sep && !r[3].sep && r[4].sep);
        assert_eq!(r[4].label, "Close panel");
        // Narrow: what folded first (Text size, not Pin or Full), then Back; armed, "Sure?".
        let r = super::menu_rows_window(1, folds(true, 340.), None, Some(0), &[("help".into(), "Shortcuts".into())], Some(String::new()), false, 0, true);
        assert_eq!(ids(r.clone()), ["top:0", "fold-secrets", "fold-btn:help", "fold-size", "back", "close-panel"]);
        assert!(r[1].sep && r[4].sep);
        assert_eq!(r.last().unwrap().label, "Sure?");
    }
}
