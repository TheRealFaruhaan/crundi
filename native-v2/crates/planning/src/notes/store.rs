//! What the Notes screens hold: a page being written (`Ed`), a place that shows
//! one (`Place`), the tab, what floats, and the one store of them all.

use super::*;

/// The web's (NOTES_FONT_BASE).
pub(super) const FONT_BASE: i32 = 14;
/// The least and the most of it.
pub(super) const FONT_LO: i32 = 11;
pub(super) const FONT_HI: i32 = 26;

/// What stands where a page would be.
#[derive(Clone, Debug, Default, PartialEq, Eq, Hash)]
pub(crate) enum Say {
    #[default]
    Nothing,
    Loading,
    /// It could not be read, and why.
    NotLoaded(String),
    /// The server has it no more, in its words.
    Gone(String),
    Trashed,
    NoPages,
    AllBusy,
}

impl Say {
    /// Its (first) words, as the driver reads them.
    pub(super) fn words(&self) -> String {
        match self {
            Say::Nothing => String::new(),
            Say::Loading => "Loading\u{2026}".into(),
            Say::NotLoaded(why) => failed_words("the page", why, false),
            Say::Gone(e) => e.clone(),
            Say::Trashed => "This page is in the trash".into(),
            Say::NoPages => "No pages yet".into(),
            Say::AllBusy => "Every page is open in a workbench pane".into(),
        }
    }
}

#[derive(Default)]
pub(super) struct Ed {
    /// Whose page it is: every request for it names this project and page,
    /// whatever is open by then.
    pub(super) at: save::Key,
    pub(super) page_id: String,
    pub(super) title: String,
    pub(super) blocks: Vec<Block>,
    /// The page is here and can be typed in.
    pub(super) loaded: bool,
    /// Typed, and not yet handed to the page's line of saves.
    pub(super) dirty: bool,
    pub(super) save_gen: u64,
    pub(super) load_gen: u64,
    /// The block selection: its anchor and focus blocks.
    pub(super) sel: Option<(String, String)>,
    /// The block (and table cell) with the caret.
    pub(super) focus: Option<String>,
    pub(super) cell: (usize, usize),
    pub(super) save_state: String,
    pub(super) save_text: String,
    /// The server refused to save it, and why: over the page until it is saved.
    pub(super) refused: Option<String>,
    /// Where the caret was last: the block, its cell, the selection (source
    /// offsets). Duplicate from the menu takes it into the copy.
    pub(super) spot: Option<(String, i32, i32, usize, usize)>,
}

/// One place: the tab ("") or a pane.
pub(super) struct Place {
    pub(super) key: String,
    /// The project it was made for.
    pub(super) project: String,
    /// A pane's page (None: the picker). The tab's is `tab.current`.
    pub(super) page: Option<String>,
    pub(super) title: String,
    pub(super) mode: String,
    /// What stands there while no page does (`mode` is not "editor").
    pub(super) say: Say,
    pub(super) ed: Option<Ed>,
    pub(super) fresh: bool,
    // The picker's list.
    pub(super) pages: Vec<Value>,
    /// The list was read once.
    pub(super) read: bool,
    pub(super) search: String,
    /// Why the list could not be read ("": it was).
    pub(super) list_err: String,
    pub(super) new_busy: bool,
    // What the view is told: a focus request (block, cell row and column,
    // the selection), bumped each time; the title to show again.
    pub(super) focus: (String, i32, i32, i32, i32),
    pub(super) focus_gen: i32,
    /// The focus hands a held drag-selection to the box: it opens the format bar (F187).
    pub(super) focus_fmt: bool,
    pub(super) title_gen: i32,
    pub(super) drop_y: Option<f32>,
    pub(super) cur_id: String,
    pub(super) focus_n: u64,
    /// Each block's top and height (window px), from the last frame.
    pub(super) boxes: Vec<(String, f32, f32)>,
    /// The page's box (x, y, w, h), from the last frame.
    pub(super) page_box: (f32, f32, f32, f32),
    /// Each block's "+" (its centre, window px), from the last frame (the driver).
    pub(super) plus: Vec<(String, f32, f32)>,
}

/// The tab's list (mountManager).
pub(super) struct Tab {
    pub(super) open: bool,
    pub(super) project: String,
    pub(super) view: String,
    pub(super) pages: Vec<Value>,
    pub(super) read: bool,
    pub(super) search: String,
    /// Counts up when the words of the search are taken away here (another view).
    pub(super) search_gen: u32,
    pub(super) current: Option<String>,
    /// The page has the place, where only one of the two has room.
    pub(super) page_open: bool,
    /// The list and the page stand side by side; the bar has no room for the text size.
    pub(super) wide: bool,
    pub(super) small: bool,
    /// Pages on their way back from the trash.
    pub(super) restoring: HashSet<String>,
    pub(super) list_err: String,
    pub(super) new_busy: bool,
    pub(super) list_gen: u64,
    /// With no page open: the first page the server said was created, which
    /// opens when the list arrives (the web's first reload, made
    /// deterministic: a second page made a moment later doesn't take its place).
    pub(super) arrived: Option<String>,
}

impl Default for Tab {
    fn default() -> Self {
        Tab { open: false, project: String::new(), view: "pages".into(), pages: vec![], read: false, search: String::new(), search_gen: 0, current: None, page_open: false, wide: true, small: false,
            restoring: HashSet::new(), list_err: String::new(), new_busy: false, list_gen: 0, arrived: None }
    }
}

/// What floats over the page (one at a time, as the web's `floating`).
#[derive(Clone)]
pub(super) enum Float {
    Slash { key: String, id: String, start: Option<usize>, query: String },
    Block { key: String, id: String },
    Lang { key: String, id: String, query: String },
    Fmt { key: String, id: String, r: i32, c: i32, a: usize, b: usize, link: bool },
}

impl Float {
    /// The place it floats over.
    pub(super) fn key(&self) -> &str {
        match self { Float::Slash { key, .. } | Float::Block { key, .. } | Float::Lang { key, .. } | Float::Fmt { key, .. } => key }
    }
}

#[derive(Clone)]
pub(super) struct Drag { pub(super) key: String, pub(super) ids: Vec<String>, pub(super) spot: Option<(usize, bool)> }

/// A row of the "/" menu or the languages: its name, the signs that make it, a tick.
#[derive(Clone, Default)]
pub(crate) struct Mi { pub id: String, pub name: String, pub d: String, pub check: bool }

/// The menu on show (one at a time).
#[derive(Clone, Default)]
pub(crate) struct MenuUi { pub open: bool, pub x: f32, pub y: f32, pub label: String, pub items: Vec<Mi>, pub act: i32, pub query_on: bool, pub query: String, pub empty: String, pub gen_n: u64 }

/// The format bar on show.
#[derive(Clone, Default)]
pub(crate) struct FmtUi { pub open: bool, pub x: f32, pub y: f32, pub link: bool, pub link_value: String, pub has_link: bool, pub gen_n: u64 }

/// A page in a list: `at` when it was changed (in the trash: when it went
/// there, `tip` the day in full), `busy` open in a workbench pane (`waits`:
/// on its way back from the trash), `cur` the page open in the tab.
#[derive(Clone, Default, PartialEq, Hash)]
pub(crate) struct Item { pub id: String, pub title: String, pub preview: String, pub at: String, pub tip: String, pub busy: bool, pub waits: bool, pub cur: bool }

/// A block as drawn: the block, its number, in the selection (and the ends
/// of that run), its grip's menu open.
#[derive(Clone, Hash)]
pub(crate) struct BlockRow { pub b: Block, pub num: String, pub sel: bool, pub sel_top: bool, pub sel_bottom: bool, pub menu_open: bool, pub kids: bool }

/// One place as the view draws it (the Slint PlanningNotesPane).
#[derive(Clone, Default)]
pub(crate) struct PlaceRow {
    pub key: String, pub mode: String, pub say: Say, pub page_id: String, pub title: String, pub title_gen: i32,
    pub save_state: String, pub save_text: String, pub refused: Option<String>,
    pub blocks: Vec<BlockRow>, pub sel_count: usize,
    pub focus: (String, i32, i32, i32, i32), pub focus_gen: i32, pub focus_fmt: bool, pub cur_id: String, pub drop_y: Option<f32>,
    pub items: Vec<Item>, pub bare: Option<Bare>, pub new_busy: bool,
    /// The list could not be read: why, and whether some of it is shown.
    pub list_err: String, pub list_again: bool,
}

/// Why a list has no rows.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) enum Bare { Reading, Nothing(String), Trash, Pages }

impl Bare {
    pub(super) fn words(&self) -> String {
        match self {
            Bare::Reading => "Loading pages".into(),
            Bare::Nothing(q) => format!("Nothing matches \u{201c}{q}\u{201d}"),
            Bare::Trash => "The trash is empty".into(),
            Bare::Pages => "No pages yet".into(),
        }
    }
}

#[derive(Default)]
pub(crate) struct S {
    pub(super) client_id: String,
    pub(super) project: String,
    /// Signed in: who (the server and the person) and their API.
    pub(super) me: Option<(String, Api)>,
    pub(super) lines: save::Lines,
    /// Requests on their way, for quitting: their answers as they arrive.
    pub(super) flying: HashMap<save::Key, std::sync::mpsc::Receiver<save::Answer>>,
    /// Who waits for a line to be saved, or stuck (the trash, quitting).
    pub(super) waits: Vec<(save::Key, Wait)>,
    pub(super) font: i32,
    /// A window was seen (none now: closed to the tray, not a test).
    pub(super) had_window: bool,
    pub(super) places: Vec<Place>,
    pub(super) tab: Tab,
    pub(super) tab_project: bool,
    pub(super) float: Option<Float>,
    pub(super) menu_ids: Vec<String>,
    pub(super) menu: MenuUi,
    pub(super) fmt: FmtUi,
    pub(super) drag: Option<Drag>,
    pub(super) drag_label: String,
    pub(super) press: Option<(String, String, bool)>,
    /// A press held in a block's words while it has no caret: the drag
    /// selects them as it goes (the browser's own drag-select in the web).
    pub(crate) tsel: Option<TSel>,
    /// Where a reference dragged over a page would go in (dropSpot).
    pub(crate) dspot: Option<DropSpot>,
    pub(super) caret_xy: (f32, f32),
    /// Where the caret was when nothing was selected (the selection's
    /// other end: the format bar centres between the two).
    pub(super) sel_anchor: (f32, f32),
    pub(super) hint_at: Option<Instant>,
    pub(super) last_tab: String,
    pub(super) seen: HashSet<String>,
    /// The last text this screen put on the clipboard (the driver's state).
    pub(super) clipboard: String,
    pub(super) ready: bool,
    /// The views that draw a place (by its key), the tab's list and bar.
    pub(super) views: HashMap<String, Entity<place_view::PlaceView>>,
    pub(super) side: Option<Entity<list_view::SideView>>,
    pub(super) bar: Option<Entity<frame::PageBar>>,
    /// The tab's layout, wherever it is shown.
    pub(super) frames: Vec<WeakEntity<frame::TabView>>,
    /// The workbench is watched (panes closed there let their page go).
    pub(super) wb_watch: Option<Subscription>,
}

/// A drag-select in a block without the caret: the place, the block (and
/// cell), and the selection's ends as offsets in the words drawn.
#[derive(Clone, PartialEq)]
pub(crate) struct TSel { pub key: String, pub id: String, pub r: i32, pub c: i32, pub a: usize, pub b: usize }

/// Where something dragged over a page would be typed in (the web's
/// dropSpot): the block (and cell), a source offset, and where in the words
/// drawn the caret shows (None: the block has the text box, whose own
/// caret is moved there).
#[derive(Clone, PartialEq)]
pub(crate) struct DropSpot { pub key: String, pub id: String, pub r: i32, pub c: i32, pub at: usize, pub ix: Option<usize> }

/// Told whether everything a line held was saved.
pub(super) type Wait = Box<dyn FnOnce(bool, &mut App)>;

pub(super) struct Handle(pub(super) Entity<S>);
impl Global for Handle {}

/// The store (handlers only; a view holds its handle).
pub(crate) fn store(cx: &App) -> Entity<S> { cx.global::<Handle>().0.clone() }
pub(super) fn with<R>(cx: &mut App, f: impl FnOnce(&mut S) -> R) -> R { store(cx).update(cx, |s, _| f(s)) }
pub(super) fn rd<R>(cx: &App, f: impl FnOnce(&S) -> R) -> R { f(store(cx).read(cx)) }

pub(super) fn place_new(key: &str, project: &str) -> Place {
    Place {
        key: key.into(), project: project.into(), page: None, title: String::new(), mode: if key.is_empty() { "empty".into() } else { "picker".into() }, say: Say::Nothing, ed: None, fresh: false,
        pages: vec![], read: false, search: String::new(), list_err: String::new(), new_busy: false,
        focus: (String::new(), -1, -1, 0, 0), focus_gen: 0, focus_fmt: false, title_gen: 0, drop_y: None, cur_id: String::new(), focus_n: 0,
        boxes: vec![], page_box: (0.0, 0.0, 0.0, 0.0), plus: vec![],
    }
}

// ─── Small helpers ───

pub(super) fn jstr(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }
pub(super) fn truthy(v: &Value) -> bool { v.as_bool().unwrap_or(false) }
pub(super) fn project(cx: &App) -> String { crundi_shell::project(cx) }
pub(super) fn enc(t: &str) -> String { util::enc(t) }
pub(super) fn now() -> f64 { crundi_core::time::now_secs() }

/// Redraw the place that changed (the tab's: its list and bar too): only its
/// views are notified (rule 2).
pub(super) fn render(key: &str, cx: &mut App) {
    let ids: Vec<EntityId> = rd(cx, |s| {
        let mut v: Vec<EntityId> = s.views.get(key).map(|e| e.entity_id()).into_iter().collect();
        if key.is_empty() { v.extend(s.side.as_ref().map(|e| e.entity_id())); v.extend(s.bar.as_ref().map(|e| e.entity_id())); }
        v
    });
    for id in ids { cx.notify(id); }
}

/// Redraw every place (the text size, a page's busy state in the pickers).
pub(super) fn render_all(cx: &mut App) {
    let ids: Vec<EntityId> = rd(cx, |s| s.views.values().map(|e| e.entity_id()).chain(s.side.as_ref().map(|e| e.entity_id())).chain(s.bar.as_ref().map(|e| e.entity_id())).collect());
    for id in ids { cx.notify(id); }
}

/// Redraw only the words of a page's state: in the tab they are its bar's.
pub(super) fn render_state(key: &str, cx: &mut App) {
    if !key.is_empty() { return render(key, cx); }
    // (What was refused stands over the page.)
    if let Some(id) = rd(cx, |s| s.bar.as_ref().map(|e| e.entity_id())) { cx.notify(id); }
    if let Some(id) = rd(cx, |s| s.views.get("").map(|e| e.entity_id())) { cx.notify(id); }
}

/// The tab's layout again: there is a project now or none, or the page stands
/// in the list's place or no more.
pub(super) fn frame_changed(cx: &mut App) {
    for f in rd(cx, |s| s.frames.clone()) { let _ = f.update(cx, |f, cx| f.follow(cx)); }
}

/// Redraw the place a menu or the format bar floats over.
pub(super) fn render_float(cx: &mut App) {
    if let Some(k) = rd(cx, |s| s.float.as_ref().map(|f| f.key().to_string())) { render(&k, cx); }
}

/// Run `f` after `ms` on the UI thread.
pub(super) fn after(cx: &mut App, ms: u64, f: impl FnOnce(&mut App) + 'static) {
    let t = cx.background_executor().timer(Duration::from_millis(ms));
    cx.spawn(async move |cx: &mut AsyncApp| { t.await; let _ = cx.update(f); }).detach();
}

pub(super) fn toast(cx: &mut App, text: &str) { util::toast(cx, text, w::Toast::Info); }
pub(super) fn toast_error(cx: &mut App, text: &str) { util::toast(cx, text, w::Toast::Error); }

// ─── Places ───

/// No page in place `key`: `mode` ("msg": there will be one, or was; "empty":
/// the tab with none open) and what stands there.
pub(super) fn say(s: &mut S, key: &str, mode: &str, what: Say) {
    if let Some(i) = idx(s, key) { let p = &mut s.places[i]; p.mode = mode.into(); p.say = what; }
}

pub(super) fn idx(s: &S, key: &str) -> Option<usize> { s.places.iter().position(|p| p.key == key) }

pub(super) fn panes_key(project: &str) -> String { format!("notes_panes_{}", project.to_lowercase()) }

/// The page a pane showed last, kept under its own project.
pub(super) fn saved_pane(key: &str, cx: &App) -> Option<(String, String)> {
    let own = rd(cx, |s| idx(s, key).map(|i| s.places[i].project.clone()))?;
    let v: Value = serde_json::from_str(&prefs::get(&panes_key(&own))).unwrap_or(Value::Null);
    let p = v.get(key)?;
    let id = jstr(p, "id");
    (!id.is_empty()).then(|| (id, jstr(p, "title")))
}

pub(super) fn save_pane(key: &str, page: Option<(&str, &str)>, cx: &App) {
    if key.is_empty() { return; }
    // (Under its own project; a key with no place has nothing to keep.)
    let Some(own) = rd(cx, |s| idx(s, key).map(|i| s.places[i].project.clone())) else { return };
    let k = panes_key(&own);
    let mut v: Value = serde_json::from_str(&prefs::get(&k)).unwrap_or(json!({}));
    if !v.is_object() { v = json!({}); }
    match page { Some((id, t)) => v[key] = json!({ "id": id, "title": t }), None => { if let Some(o) = v.as_object_mut() { o.remove(key); } } }
    prefs::set(&k, &v.to_string());
}

/// A view came on show (the tab, or a pane by its key), of the open project.
pub(super) fn attach(key: &str, cx: &mut App) { let p = project(cx); attach_in(key, &p, cx); }

/// A pane came on show, of its own project.
pub(super) fn attach_in(key: &str, p: &str, cx: &mut App) {
    if key.is_empty() { load_tab(cx); render("", cx); return; }
    let fresh = with(cx, |s| {
        s.seen.insert(key.to_string());
        if idx(s, key).is_some() { return false; }
        s.places.push(place_new(key, p));
        true
    });
    if fresh {
        if let Some((id, title)) = saved_pane(key, cx) {
            with(cx, |s| { let i = idx(s, key).unwrap(); s.places[i].page = Some(id.clone()); s.places[i].title = title; });
            open_editor(key, &id, false, cx);
        } else {
            reload_picker(key, cx);
        }
    }
    render(key, cx);
}

/// Panes that left the workbench save and close.
pub(super) fn prune(cx: &mut App) {
    if util::current_tab(cx) != "workbench" { return; }
    let Some(wb) = crundi_workbench::workbench(cx) else { return };
    let keys: HashSet<String> = wb.update(cx, |w, _| w.keys()).into_iter().collect();
    let gone: Vec<String> = rd(cx, |s| s.places.iter().filter(|p| !p.key.is_empty() && s.seen.contains(&p.key) && !keys.contains(&p.key)).map(|p| p.key.clone()).collect());
    for k in gone {
        flush(&k, cx);
        save_pane(&k, None, cx);
        drop_ed(&k, cx);
        with(cx, |s| { s.places.retain(|p| p.key != k); s.seen.remove(&k); s.views.remove(&k); });
        refresh_pickers(cx);
    }
}

/// Pages open somewhere else (notesBusyIds): the panes' pages but `except`'s,
/// and the tab's page when `with_tab`.
pub(super) fn busy_ids(except: &str, with_tab: bool, cx: &mut App) -> HashSet<String> {
    with(cx, |s| {
        let mut out: HashSet<String> = s.places.iter().filter(|p| !p.key.is_empty() && p.key != except).filter_map(|p| p.page.clone()).collect();
        if with_tab && s.tab.open { if let Some(c) = &s.tab.current { out.insert(c.clone()); } }
        out
    })
}

pub(super) fn busy_ids_in(s: &S, except: &str, with_tab: bool) -> HashSet<String> {
    let mut out: HashSet<String> = s.places.iter().filter(|p| !p.key.is_empty() && p.key != except).filter_map(|p| p.page.clone()).collect();
    if with_tab && s.tab.open && !except.is_empty() { if let Some(c) = &s.tab.current { out.insert(c.clone()); } }
    out
}

/// The pane header's title for a notes pane: the page's ("Untitled" when it
/// has none), or "Notes" with no page.
pub(crate) fn pane_title_in(s: &S, key: &str) -> String {
    (s.places.iter().find(|p| p.key == key).and_then(|p| p.page.as_ref().map(|_| if p.title.trim().is_empty() { "Untitled".to_string() } else { p.title.clone() }))).unwrap_or_else(|| "Notes".into())
}

/// A page's title, or "Untitled".
pub(super) fn named(t: &str) -> String { if t.trim().is_empty() { "Untitled".into() } else { t.to_string() } }

/// When, by the clock, so that it stays true while the screen stands:
/// "14:05" today, else the day, "20 Dec" (the web's `when`).
pub(super) fn when_of<Tz: chrono::TimeZone>(tz: &Tz, v: &Value, now: i64) -> String {
    use crundi_core::day::{date_text_of, DateOpts};
    let clock = date_text_of(tz, v, now, DateOpts::default());
    if clock.chars().count() > 5 { date_text_of(tz, v, now, DateOpts { clock: false, ..Default::default() }) } else { clock }
}

pub(super) fn item_of(v: &Value, busy: bool, cur: bool) -> Item {
    let now = (now() * 1000.) as i64;
    let trashed = truthy(&v["deleted"]);
    let day = &v[if trashed { "deletedAt" } else { "updatedAt" }];
    let tip = if trashed && !day.is_null() { format!("Moved to the trash {}", crundi_core::day::date_text_of(&chrono::Local, day, now, crundi_core::day::DateOpts { today: true, ..Default::default() })) } else { String::new() };
    Item { id: jstr(v, "id"), title: named(&jstr(v, "title")), preview: jstr(v, "preview").replace('\n', " "), at: when_of(&chrono::Local, day, now), tip, busy, waits: false, cur }
}

/// Why a list of `shown` rows is empty, if it is: `all` of its kind there are.
pub(super) fn bare_of(read: bool, failed: bool, shown: usize, trash: bool, q: &str) -> Option<Bare> {
    if !read { return (!failed).then_some(Bare::Reading); }
    if shown > 0 { return None; }
    let q = q.trim();
    Some(if !q.is_empty() { Bare::Nothing(q.to_string()) } else if trash { Bare::Trash } else { Bare::Pages })
}

/// One place as drawn (pane_row).
pub(crate) fn place_row(s: &S, key: &str) -> Option<PlaceRow> {
    {
        let i = idx(s, key)?;
        let float_menu = match &s.float { Some(Float::Block { key: k, id }) if k == key => Some(id.clone()), _ => None };
        let p = &s.places[i];
        let (blocks, sel_count, save) = match p.ed.as_ref() {
            Some(ed) => {
                let nums = doc::numbers(&ed.blocks);
                let (lo, hi) = sel_range(ed).unwrap_or((usize::MAX, 0));
                // The children of a folded block are not drawn.
                let hid = doc::hidden(&ed.blocks);
                let rows: Vec<BlockRow> = ed.blocks.iter().enumerate().filter(|(k, _)| !hid[*k]).map(|(k, b)| {
                    let inn = k >= lo && k <= hi;
                    BlockRow { b: b.clone(), num: nums[k].clone(), sel: inn, sel_top: inn && k == lo, sel_bottom: inn && k == hi, menu_open: float_menu.as_deref() == Some(b.id.as_str()), kids: doc::has_kids(&ed.blocks, k) }
                }).collect();
                let n = if lo == usize::MAX { 0 } else { hi - lo + 1 };
                (rows, n, (ed.save_state.clone(), ed.save_text.clone(), ed.refused.clone()))
            }
            None => (vec![], 0, Default::default()),
        };
        let busy = busy_ids_in(s, &p.key, true);
        let items: Vec<Item> = doc::filter(&p.pages, None, &p.search).iter().map(|v| item_of(v, busy.contains(&s_id(v)), false)).collect();
        let bare = (!p.key.is_empty() && p.mode == "picker").then(|| bare_of(p.read, !p.list_err.is_empty(), items.len(), false, &p.search)).flatten();
        Some(PlaceRow {
            key: p.key.clone(), mode: p.mode.clone(), say: p.say.clone(), page_id: p.ed.as_ref().map(|e| e.page_id.clone()).unwrap_or_default(),
            title: p.ed.as_ref().map(|e| e.title.clone()).unwrap_or_default(), title_gen: p.title_gen,
            save_state: save.0, save_text: save.1, refused: save.2,
            blocks, sel_count, focus: p.focus.clone(), focus_gen: p.focus_gen, focus_fmt: p.focus_fmt, cur_id: p.cur_id.clone(), drop_y: p.drop_y,
            items, bare, new_busy: p.new_busy, list_err: p.list_err.clone(), list_again: p.read,
        })
    }
}

pub(super) fn s_id(v: &Value) -> String { jstr(v, "id") }

pub(super) fn refresh_pickers(cx: &mut App) { render_all(cx); }

// ─── The text size (shared by every page) ───

pub(super) fn set_font(dir: i32, cx: &mut App) {
    let f = with(cx, |s| { s.font = if dir == 0 { FONT_BASE } else { (s.font + dir.signum()).clamp(FONT_LO, FONT_HI) }; s.font });
    prefs::set("crundi_notes_font", &if f == FONT_BASE { String::new() } else { f.to_string() });
    render_all(cx);
}

pub(crate) fn scale_of(s: &S) -> f32 { s.font as f32 / FONT_BASE as f32 }
