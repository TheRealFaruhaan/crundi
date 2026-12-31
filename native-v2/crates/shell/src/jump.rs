//! The jump list's data (redesign-8.md 8.4; the web's shlJumpItems,
//! shlJumpEmpty, shlJumpGo and shlJumpOpen, W 10100 to 10226): the items
//! gathered when it opens, the query, the keyboard's place, the last five
//! places (session.json's `jump_recent`) and where a choice goes. Matching,
//! grouping and the words are `core::jump`'s; this keeps the state and
//! notifies only when what it shows changed.
//!
//! Panels are the areas' (`Area::jump`: the workbench's open panels); chats
//! come from the live state (every project's, not open here; live, then
//! parked); cards are this project's, fetched once each time it opens (the
//! item under the keyboard stays chosen when they arrive); then the projects
//! and the tabs the bar has.

use crate::{registry, Stores};
use crundi_core::jump::{self, Go, Item, Row};
use crundi_theme::T;
use gpui::*;
use serde_json::{json, Value};

/// A Kanban column's word (the web's KANBAN_STATUS_LABELS).
pub fn column_word(status: &str) -> String {
    match status { "backlog" => "Backlog", "todo" => "To do", "in_progress" | "in-progress" => "In progress", "done" => "Done", s => s }.to_string()
}

/// A shown line, owned (the view draws these).
#[derive(Clone, Debug, PartialEq)]
pub enum Line {
    Head(String),
    Item(Item),
    More { group: String, count: usize },
}

#[derive(Default)]
pub struct Jump {
    pub open: bool,
    pub query: String,
    /// The items gathered when it opened (the cards join when they come).
    items: Vec<Item>,
    cards: Vec<Item>,
    /// Groups opened by their "Show n more" (typing again closes them).
    wide: Vec<String>,
    /// The keyboard's place among the pickable lines.
    pub active: isize,
    /// The project whose cards are on their way (a late answer for another is dropped).
    cards_for: String,
    /// The shown lines, worked out when something they come from changed.
    lines: Vec<Line>,
    /// The last five places (read from session.json the first time).
    recent: Option<Vec<String>>,
    /// Not written to session.json (the tests).
    no_save: bool,
}

/// Every item there is now, cards apart (shlJumpItems).
pub fn gather(stores: &Stores, cx: &App) -> Vec<Item> {
    let mut out: Vec<Item> = Vec::new();
    for a in registry::list(cx) { if let Some(f) = &a.jump_items { out.extend(f(stores, cx)); } }
    // A chat in a panel here is a panel, not a chat ("p:live:<id>", as the web's cell keys).
    let in_grid: Vec<String> = out.iter().filter_map(|i| match &i.go { Go::Panel(k) => k.strip_prefix("live:").map(String::from), _ => None }).collect();
    let p = stores.projects.read(cx);
    let pname = |a: &str| p.list.iter().find(|x| x.alias.eq_ignore_ascii_case(a)).map(|x| x.name.clone()).unwrap_or_else(|| a.to_string());
    let s = |t: &Value, k: &str| t.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let mut chats: Vec<&Value> = p.terminals.iter().filter(|t| !in_grid.contains(&s(t, "id"))).collect();
    jump::live_first(&mut chats, |t| s(t, "kind") == "parked");
    for t in chats {
        let is_chat = s(t, "kind") == "ui" || s(t, "paneKind") == "ui";
        let parked = (s(t, "kind") == "parked").then(|| crundi_core::parked::why(&s(t, "reason")).to_string());
        let agent = t.get("agentState").and_then(|x| x.as_str());
        let st = jump::state_word(parked.as_deref(), &s(t, "status"), agent);
        out.push(jump::chat(&s(t, "id"), &s(t, "title"), is_chat, &pname(&s(t, "project")), &st));
    }
    out.extend(p.list.iter().map(|x| jump::project(&x.alias, &x.name, x.alias == p.open)));
    let n = stores.nav.read(cx);
    for id in crate::tabs::available(!p.open.is_empty(), n.docker, p.collaborator()) {
        out.push(jump::tab(id, registry::tab_label(id), registry::server_tab(id)));
    }
    out
}

impl Jump {
    /// Every item: the gathered ones with the cards where the web puts them (after the chats).
    fn all(&self) -> Vec<Item> {
        let at = self.items.iter().position(|i| i.group == jump::PROJECTS || i.group == jump::TABS).unwrap_or(self.items.len());
        let mut v = self.items[..at].to_vec();
        v.extend(self.cards.iter().cloned());
        v.extend(self.items[at..].iter().cloned());
        v
    }

    /// The lines for the query (or the empty list), each group cut at the limit.
    fn recent(&mut self) -> Vec<String> { self.recent.get_or_insert_with(|| crundi_core::store::load().jump_recent).clone() }

    fn work_out(&mut self) {
        let recent = self.recent();
        let recent = &recent[..];
        let all = self.all();
        let empty_list;
        let src: Vec<&Item> = if self.query.trim().is_empty() { empty_list = jump::empty(&all, recent); empty_list.iter().collect() } else { jump::matches(&all, &self.query) };
        self.lines = jump::rows(&src, &self.wide, jump::LIMIT).into_iter().map(|r| match r {
            Row::Head(g) => Line::Head(g.to_string()),
            Row::Item(i) => Line::Item(i.clone()),
            Row::More { group, count } => Line::More { group: group.to_string(), count },
        }).collect();
    }

    pub fn lines(&self) -> &[Line] { &self.lines }

    fn pickable(&self) -> Vec<usize> { self.lines.iter().enumerate().filter(|(_, l)| !matches!(l, Line::Head(_))).map(|(i, _)| i).collect() }

    /// The line under the keyboard.
    pub fn active_line(&self) -> Option<&Line> { let p = self.pickable(); usize::try_from(self.active).ok().and_then(|a| p.get(a)).map(|&i| &self.lines[i]) }

    /// What shows when there are no lines: "Nothing matches “foo”".
    pub fn nothing(&self) -> Option<String> { self.lines.is_empty().then(|| jump::nothing(&self.query)) }

    /// Open with these items (the view: Ctrl K); the cards are asked for.
    pub fn show(&mut self, items: Vec<Item>, cx: &mut Context<Self>) {
        self.open = true;
        self.query.clear();
        self.wide.clear();
        self.items = items;
        self.cards.clear();
        self.active = 0;
        self.work_out();
        cx.notify();
    }

    pub fn close(&mut self, cx: &mut Context<Self>) {
        if !self.open { return; }
        self.open = false;
        self.cards_for.clear();
        cx.notify();
    }

    /// The query changed: the wide groups close, the first line is chosen.
    pub fn set_query(&mut self, q: &str, cx: &mut Context<Self>) {
        if self.query == q { return; }
        self.query = q.to_string();
        self.wide.clear();
        self.active = 0;
        self.work_out();
        cx.notify();
    }

    /// Up (-1) or Down (+1), wrapping.
    pub fn step(&mut self, delta: isize, cx: &mut Context<Self>) {
        let a = jump::step(self.active, delta, self.pickable().len());
        if a != self.active { self.active = a; cx.notify(); }
    }

    pub fn set_active(&mut self, a: isize, cx: &mut Context<Self>) { if a != self.active { self.active = a; cx.notify(); } }

    /// The cards came (this project's): they join where the list is, the
    /// chosen line stays the one chosen (ds:1442).
    pub fn set_cards(&mut self, project: &str, cards: Vec<Item>, cx: &mut Context<Self>) {
        if !self.open || project != self.cards_for { return; }
        let kept = self.active_line().cloned();
        self.cards = cards;
        self.work_out();
        let p = self.pickable();
        if let Some(k) = kept { if let Some(a) = p.iter().position(|&i| self.lines[i] == k) { self.active = a as isize; } }
        cx.notify();
    }

    /// Enter or a click on the line at the keyboard's place: Some(item) to go
    /// to (the list closes and it becomes recent); "Show n more" opens its group
    /// with the keyboard on the row after the last one shown before (ds:1342).
    pub fn choose(&mut self, cx: &mut Context<Self>) -> Option<Item> {
        match self.active_line().cloned()? {
            Line::Item(it) => {
                let r = jump::went(&self.recent(), &it.id);
                self.recent = Some(r.clone());
                if !self.no_save { crundi_core::store::update(|s| s.jump_recent = r); }
                self.open = false;
                cx.notify();
                Some(it)
            }
            Line::More { group, .. } => {
                let at = self.active;
                self.wide.push(group);
                self.work_out();
                self.active = at;
                cx.notify();
                None
            }
            Line::Head(_) => None,
        }
    }

    pub fn props(&self) -> Value {
        let line = |l: &Line| match l {
            Line::Head(g) => json!({ "head": g }),
            Line::Item(i) => json!({ "group": i.group, "id": i.id, "title": i.title, "meta": i.meta }),
            Line::More { group, count } => json!({ "more": group, "count": count, "words": jump::more_words(*count) }),
        };
        json!({ "open": self.open, "query": self.query, "active": self.active, "lines": self.lines.iter().map(line).collect::<Vec<_>>(), "nothing": self.nothing(), "cards": self.cards.len(), "recent": self.recent })
    }
}

struct JumpHandle(Entity<Jump>);
impl Global for JumpHandle {}

/// The jump list's state (made on first use).
pub fn jump(cx: &mut App) -> Entity<Jump> {
    if let Some(h) = cx.try_global::<JumpHandle>() { return h.0.clone(); }
    let e = cx.new(|_| Jump::default());
    cx.set_global(JumpHandle(e.clone()));
    e
}

/// For the driver: the state, if made.
pub fn props(cx: &App) -> Value { cx.try_global::<JumpHandle>().map(|h| h.0.read(cx).props()).unwrap_or(Value::Null) }

/// Open it (Ctrl K): the items now, then this project's cards, fetched once.
pub fn open(stores: &Stores, cx: &mut App) {
    let items = gather(stores, cx);
    let j = jump(cx);
    j.update(cx, |j, cx| j.show(items, cx));
    let p = stores.projects.read(cx);
    let (proj, collab) = (p.open.clone(), p.collaborator());
    if proj.is_empty() || collab { return; }
    j.update(cx, |j, _| j.cards_for = proj.clone());
    let path = format!("/api/kanban?project={}", crate::rail::enc(&proj));
    crate::call(cx, move |api| api.get(&path), move |r, cx| {
        let Ok(d) = r else { return };
        if d.get("ok").and_then(|o| o.as_bool()) != Some(true) { return; }
        let cards: Vec<Item> = d.pointer("/board/tasks").and_then(|t| t.as_array()).map(|ts| ts.iter().map(|t| {
            let s = |k: &str| t.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
            jump::card(&s("id"), &s("title"), &column_word(&s("status")))
        }).collect()).unwrap_or_default();
        let j = jump(cx);
        j.update(cx, |j, cx| j.set_cards(&proj, cards, cx));
    });
}

/// Ctrl K: open, or close when open.
pub fn toggle(stores: &Stores, cx: &mut App) {
    let j = jump(cx);
    if j.read(cx).open { j.update(cx, |j, cx| j.close(cx)); } else { open(stores, cx); }
}

/// Go where an item says (shlJumpGo): an area's own (a panel, a card) first,
/// else the shell's: a chat's project and the workbench, a project, a tab.
pub fn go(stores: &Stores, it: &Item, window: &mut Window, cx: &mut App) {
    for a in registry::list(cx) { if let Some(f) = &a.jump_go { if f(stores, &it.go, window, cx) { return; } } }
    match &it.go {
        Go::Panel(_) => stores.nav.update(cx, |n, cx| n.show_tab("workbench", cx)),
        Go::Card(_) => stores.nav.update(cx, |n, cx| n.show_tab("kanban", cx)),
        Go::Chat(id) => {
            // Where it shows: what is open when it shows there (a worktree's chat in its worktree or its project), else its project.
            let project = { let p = stores.projects.read(cx); p.terminals.iter().find(|t| t.get("id").and_then(|x| x.as_str()) == Some(id)).and_then(|t| crundi_core::worktrees::chat_home(t, &p.open, p.open_parent())).unwrap_or_default() };
            if !project.is_empty() {
                let alias = stores.projects.read(cx).list.iter().find(|p| p.alias.eq_ignore_ascii_case(&project)).map(|p| p.alias.clone()).unwrap_or(project);
                stores.projects.update(cx, |p, cx| p.pick(&alias, cx));
            }
            stores.nav.update(cx, |n, cx| n.show_tab("workbench", cx));
        }
        Go::Project(a) => { let a = a.clone(); stores.projects.update(cx, |p, cx| p.pick(&a, cx)); }
        Go::Tab(t) => { let t = t.clone(); stores.nav.update(cx, |n, cx| n.show_tab(&t, cx)); }
    }
}

/// Ctrl K belongs to the jump list here: not while a dialog is open (a page
/// in the drawer and a terminal's own screen keep their keys before it comes
/// here: they stop it).
pub fn keys_free(window: &mut Window, cx: &mut App) -> bool { !crundi_widgets::dialog_open(window, cx) }

// ─── The view (DS › Jump list: w::jump_dialog) ───

/// The jump list on screen: an overlay that draws nothing while closed; open,
/// the dialog 56 from the top, its field holding the keys (Up, Down, Enter,
/// Esc), a press outside it closing it. The keys go back where they were.
pub struct JumpView {
    stores: Stores,
    field: Option<Entity<gpui_component::input::InputState>>,
    scroll: ScrollHandle,
    shown: bool,
    back: Option<FocusHandle>,
    _subs: Vec<Subscription>,
}

impl JumpView {
    pub fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        let j = jump(cx);
        let _subs = vec![cx.observe(&j, |_, _, cx| cx.notify())];
        JumpView { stores, field: None, scroll: ScrollHandle::new(), shown: false, back: None, _subs }
    }

    fn field(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Entity<gpui_component::input::InputState> {
        if let Some(f) = &self.field { return f.clone(); }
        use gpui_component::input::{InputEvent, InputState};
        let f = cx.new(|cx| InputState::new(window, cx).placeholder("Jump to a panel, card or chat"));
        self._subs.push(cx.subscribe_in(&f, window, |this, f, e: &InputEvent, window, cx| match e {
            InputEvent::Change => { let q = f.read(cx).value().to_string(); jump(cx).update(cx, |j, cx| j.set_query(&q, cx)); }
            InputEvent::PressEnter { .. } => this.choose(window, cx),
            _ => {}
        }));
        self.field = Some(f.clone());
        f
    }

    fn choose(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let j = jump(cx);
        if let Some(it) = j.update(cx, |j, cx| j.choose(cx)) { go(&self.stores, &it, window, cx); }
    }
}

/// An item's lead: a project's picture, else its group's icon.
fn lead_of(stores: &Stores, it: &Item, cx: &App) -> crundi_widgets::Lead {
    use crundi_widgets::Lead;
    let tab_icon = |t: &str| registry::TABS.iter().find(|x| x.0 == t).map(|x| x.2.clone());
    match &it.go {
        Go::Project(a) => Lead::Pic { letters: crundi_widgets::letters(&it.title), image: stores.projects.read(cx).icon_of(a).map(ImageSource::from) },
        Go::Chat(id) => chat_lead(stores, id, true, cx),
        Go::Card(_) => Lead::Icon(crundi_theme::IconName::SquareKanban),
        // A panel: the icon its header draws (a chat's own, else its kind's).
        Go::Panel(k) => match k.split_once(':') {
            Some(("live", id)) => chat_lead(stores, id, true, cx),
            Some(("term", id)) => chat_lead(stores, id, false, cx),
            Some(("pend", _)) => Lead::Icon(crundi_theme::IconName::Plus),
            Some(("panel", r)) => tab_icon(r.split(':').next().unwrap_or("")).map(Lead::Icon).unwrap_or(Lead::Icon(crundi_theme::IconName::LayoutGrid)),
            _ => Lead::Icon(crundi_theme::IconName::LayoutGrid),
        },
        Go::Tab(t) => tab_icon(t).map(Lead::Icon).unwrap_or(Lead::None),
    }
}

/// A chat's or terminal's lead: its own icon (`listed_icon`), else its kind's
/// (a chat's message square, a terminal's prompt), as the web's chatIconEl
/// or the kind's icon. `chat`: what to take it for when it is not listed.
fn chat_lead(stores: &Stores, id: &str, chat: bool, cx: &App) -> crundi_widgets::Lead {
    use crundi_widgets::Lead;
    let p = stores.projects.read(cx);
    let row = p.terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id));
    if let Some((name, color)) = row.and_then(crundi_core::chat::listed_icon) { return Lead::Chat { name: name.into(), color: color.into() }; }
    let kind = |t: &Value, k: &str| t.get(k).and_then(|x| x.as_str()) == Some("ui");
    let is_chat = row.map_or(chat, |t| kind(t, "kind") || kind(t, "paneKind"));
    Lead::Icon(if is_chat { crundi_theme::IconName::MessageSquare } else { crundi_theme::IconName::Terminal })
}

impl Render for JumpView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("jump");
        let j = jump(cx).read(cx);
        let open = j.open;
        if !open {
            if self.shown {
                self.shown = false;
                if let Some(b) = self.back.take() { window.focus(&b, cx); }
            }
            return div().into_any_element();
        }
        let (lines, active, query) = (j.lines.clone(), j.active, j.query.clone());
        let field = self.field(window, cx);
        if !self.shown {
            self.shown = true;
            self.back = window.focused(cx);
            field.update(cx, |s, cx| s.set_value("", window, cx));
            let fh = field.read(cx).focus_handle(cx);
            window.focus(&fh, cx);
        }
        let rows: Vec<Row> = lines.iter().map(|l| match l { Line::Head(g) => Row::Head(g.as_str()), Line::Item(i) => Row::Item(i), Line::More { group, count } => Row::More { group: group.as_str(), count: *count } }).collect();
        let stores = self.stores.clone();
        let me = cx.entity().downgrade();
        let pick: std::rc::Rc<dyn Fn(usize, &mut Window, &mut App)> = std::rc::Rc::new(move |i, window, cx| {
            jump(cx).update(cx, |j, cx| j.set_active(i as isize, cx));
            let _ = me.update(cx, |v, cx| v.choose(window, cx));
        });
        let list = crundi_widgets::jump_list(&rows, active, &query, |it| lead_of(&stores, it, cx), pick);
        let close = |_: &ClickEvent, _: &mut Window, cx: &mut App| { jump(cx).update(cx, |j, cx| j.close(cx)); };
        let f = crundi_widgets::jump_field(&field, close);
        let dialog = crundi_widgets::jump_dialog(f, list, &self.scroll, window).id("jump-dialog").occlude()
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .capture_key_down(cx.listener(|this, e: &KeyDownEvent, _, cx| {
                let j = jump(cx);
                match e.keystroke.key.as_str() {
                    "up" => { j.update(cx, |j, cx| j.step(-1, cx)); }
                    "down" => { j.update(cx, |j, cx| j.step(1, cx)); }
                    "escape" => { j.update(cx, |j, cx| j.close(cx)); }
                    _ => return,
                }
                // The keyboard's row in view.
                let a = j.read(cx).active.max(0) as usize;
                this.scroll.scroll_to_item(a);
                cx.stop_propagation();
            }));
        div().id("jump-layer").absolute().inset_0().occlude()
            .on_mouse_down(MouseButton::Left, |_, _, cx| { jump(cx).update(cx, |j, cx| j.close(cx)); })
            .child(div().absolute().top(T::JUMP_TOP).left_0().right_0().flex().justify_center().child(dialog))
            .into_any_element()
    }
}

/// Ctrl K from anywhere the shell hears it (bubbling: a drawer page and a
/// terminal's own screen keep it before it comes here).
pub fn is_ctrl_k(k: &Keystroke) -> bool { k.modifiers.control && !k.modifiers.alt && !k.modifiers.shift && !k.modifiers.platform && k.key == "k" }

// ─── A link to a factory's run (the web's `#factory-run=<id>`) ───

type RunLink = fn(&str, Option<&str>, &mut App) -> bool;
struct OnRunLink(RunLink);
impl Global for OnRunLink {}

/// The Factories area opens the runs: `f(id, elsewhere)`, true when it took
/// it. `elsewhere`: the link, when it names another server than the one
/// signed in to (which can be this one by its other name).
pub fn on_run_link(cx: &mut App, f: RunLink) { cx.set_global(OnRunLink(f)); }

/// Follow a link inside the client, if it leads there: a factory's run of
/// this server, or why it is not there. False: it is for the browser.
pub fn open_link(link: &str, cx: &mut App) -> bool {
    let Some((server, id)) = jump::run_link(link) else { return false };
    let Some(open) = cx.try_global::<OnRunLink>().map(|o| o.0) else { return false };
    let ours = server.is_empty() || crate::api(cx).is_some_and(|a| a.base().trim_end_matches('/').eq_ignore_ascii_case(server));
    open(id, (!ours).then_some(link), cx)
}

#[cfg(test)]
mod tests {
    // (Not `super::*`: gpui's `test` macro would shadow the standard one.)
    use super::{Jump, Line, column_word};
    use crundi_core::jump::{self, Go, Item};
    use gpui::{AppContext as _, TestAppContext};

    fn items() -> Vec<Item> {
        let mut v = vec![jump::panel("live:c1", "Fix login", "Chat"), jump::panel("t1", "Shell", "Terminal")];
        v.extend((0..10).map(|i| jump::chat(&format!("c{i}x"), &format!("Talk {i}"), true, "Atlas", "Idle")));
        v.push(jump::project("atlas", "Atlas", true));
        v.push(jump::tab("kanban", "Kanban", false));
        v.push(jump::tab("settings", "Settings", true));
        v
    }

    #[gpui::test]
    fn the_list_its_keys_late_cards_and_the_recent_five(cx: &mut TestAppContext) {
        // (Nothing written to session.json here: the recent list is kept in memory.)
        let j = cx.new(|_| Jump { recent: Some(vec![]), no_save: true, ..Jump::default() });
        j.update(cx, |j, cx| { j.show(items(), cx); j.cards_for = "atlas".into(); });
        // Empty: no recent yet, then the open panels.
        j.read_with(cx, |j, _| assert_eq!(j.lines().iter().filter(|l| matches!(l, Line::Item(_))).count(), 2));
        // A query: every word, any case; the chats cut at 8, then "Show 2 more".
        j.update(cx, |j, cx| j.set_query("talk", cx));
        j.read_with(cx, |j, _| {
            assert!(matches!(j.lines().last(), Some(Line::More { count: 2, .. })));
            assert_eq!(j.lines().iter().filter(|l| matches!(l, Line::Item(_))).count(), 8);
        });
        // Down past the end wraps; Up from the first goes to the last ("Show 2 more").
        j.update(cx, |j, cx| j.step(-1, cx));
        j.read_with(cx, |j, _| assert!(matches!(j.active_line(), Some(Line::More { .. }))));
        // "Show 2 more" opens the group, the keyboard on the first row it adds.
        assert!(j.update(cx, |j, cx| j.choose(cx)).is_none());
        j.read_with(cx, |j, _| { assert_eq!(j.lines().iter().filter(|l| matches!(l, Line::Item(_))).count(), 10); assert!(matches!(j.active_line(), Some(Line::Item(i)) if i.title == "Talk 8")); });
        // Late cards keep the chosen line.
        j.update(cx, |j, cx| j.set_query("a", cx));
        j.update(cx, |j, cx| j.step(2, cx));
        let before = j.read_with(cx, |j, _| j.active_line().cloned());
        j.update(cx, |j, cx| j.set_cards("atlas", vec![jump::card("k1", "Add a login page", "To do")], cx));
        j.read_with(cx, |j, _| { assert_eq!(j.active_line().cloned(), before); assert!(j.lines().iter().any(|l| matches!(l, Line::Item(i) if i.group == jump::CARDS))); });
        // Cards for another project are dropped.
        j.update(cx, |j, cx| j.set_cards("web", vec![jump::card("k2", "Other", "Done")], cx));
        j.read_with(cx, |j, _| assert!(!j.lines().iter().any(|l| matches!(l, Line::Item(i) if i.id == "k:k2"))));
        // Nothing found says so.
        j.update(cx, |j, cx| j.set_query("zzz", cx));
        j.read_with(cx, |j, _| assert_eq!(j.nothing().as_deref(), Some("Nothing matches \u{201c}zzz\u{201d}")));
        // Enter goes and remembers: the Settings tab first among the recent, in session.json.
        j.update(cx, |j, cx| j.set_query("sett", cx));
        let it = j.update(cx, |j, cx| j.choose(cx)).unwrap();
        assert_eq!((it.go.clone(), j.read_with(cx, |j, _| j.open)), (Go::Tab("settings".into()), false));
        assert_eq!(j.read_with(cx, |j, _| j.recent.clone()), Some(vec!["t:settings".to_string()]));
        // Reopened empty: Recent first, then the panels.
        j.update(cx, |j, cx| j.show(items(), cx));
        j.read_with(cx, |j, _| { assert_eq!(j.lines()[0], Line::Head("Recent".into())); assert!(matches!(&j.lines()[1], Line::Item(i) if i.id == "t:settings")); });
        assert_eq!((column_word("in_progress").as_str(), column_word("todo").as_str()), ("In progress", "To do"));
    }
}
