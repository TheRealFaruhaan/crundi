//! The gallery (debug builds only): every shared control of crates/widgets,
//! in the order and with the words of /dev/style's Components and the
//! planning blocks it holds the dialogs, select and picker in, one section
//! at a time, to photograph beside the web's (test/gallery.mjs).
//!
//!   CRUNDI_GALLERY=1          open the gallery instead of the Shell
//!   ui gallery <section>      the driver shows a section (SECTIONS' keys)
//!
//! A state the mouse or the keys would show (hover, focus) is drawn by the
//! same colours the control takes then (looks::colours, looks::ring_box), as the
//! web's forced-state classes draw it. Nothing in it ticks: the spinner and
//! the live dot are drawn in their own sections only, and stop when another
//! section shows.

mod native;

use crundi_theme::{IconName, Ico, T};
use crundi_widgets::{self as w, looks, Ctl, Kind, MenuRow, MenuOpts, Placement};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::Disableable as _;
use std::{rc::Rc, sync::Arc};

mod parts;
mod chat;

/// (key, the web's block title, its id on /dev/style); the page parts' follow (`parts::SECTIONS`).
pub const SECTIONS: &[(&str, &str, &str)] = &[
    ("button", "Button", "c-button"),
    ("ib", "Icon button", "c-ib"),
    ("split", "Split button", "c-split"),
    ("pill", "Pill", "c-pill"),
    ("seg", "Segmented control", "c-seg"),
    ("field", "Text field", "c-field"),
    ("kbd", "Keycap", "c-kbd"),
    ("switch", "Switch", "c-switch"),
    ("check", "Checkbox", "p-check"),
    ("menu", "Menu and menu item", "c-menu"),
    ("select", "Select", "p-select"),
    ("card", "Card", "c-card"),
    ("row", "Row", "c-row"),
    ("tag", "Mono tag", "p-tag"),
    ("dot", "Status dot", "c-dot"),
    ("count", "Count badge and spinner", "c-count"),
    ("ask", "Question", "p-ask"),
    ("form", "Form", "p-form"),
    ("toast", "Toast", "c-toast"),
    ("when", "Date and time", "pg-when"),
    ("meters", "Pacing meters", "c-meters"),
    ("panel", "Panel frame and header", "c-panel"),
    ("rail", "Rail and project picture", "c-rail"),
    ("jump", "Jump list", "c-jump"),
    ("crop", "Crop view", "c-crop"),
    ("conn", "Connection dot and reconnect line", "c-conn"),
    ("mark", "The mark", "c-crumark"),
    ("native", "Native widgets", "native-widgets"),
];

/// The sections that draw something moving (a spinner, a live dot, the
/// reconnect line's sweep): every other one draws no frame while nothing
/// changes.
pub const MOVING: &[&str] = &["button", "split", "dot", "count", "conn", "native"];

/// Every section: the controls', then the page parts'.
fn sections() -> impl Iterator<Item = &'static (&'static str, &'static str, &'static str)> { SECTIONS.iter().chain(parts::SECTIONS).chain(chat::SECTIONS) }
fn section(i: usize) -> &'static (&'static str, &'static str, &'static str) { sections().nth(i).unwrap_or(&SECTIONS[0]) }
fn moving(key: &str) -> bool { MOVING.contains(&key) || parts::MOVING.contains(&key) || chat::MOVING.contains(&key) }

struct Handle(WeakEntity<Gallery>);
impl Global for Handle {}

pub struct Gallery {
    section: usize,
    /// One box per place it is drawn (an entity drawn twice in a frame is
    /// one accessibility node twice).
    /// The form block's two name boxes: filled, and refused.
    filled: Entity<w::InputState>,
    bad: Entity<w::InputState>,
    search: Entity<w::InputState>,
    secret: Entity<w::InputState>,
    area: Entity<w::TextareaState>,
    /// The invalid area (the fields block).
    area_bad: Entity<w::TextareaState>,
    sw: [bool; 2],
    chk: bool,
    seg: [usize; 2],
    pick: usize,
    when: [String; 4],
    split_open: bool,
    pill_open: bool,
    last: SharedString,
    parts: parts::Parts,
    /// The jump list's two fields and lists (one per dialog drawn).
    jump: [Entity<w::InputState>; 2],
    jump_scroll: [ScrollHandle; 2],
    /// The app's icon: a project's picture and the crop's.
    pic: Arc<Image>,
    meters_open: bool,
    conn_open: bool,
    /// The Text field block's boxes: four rows of five, then the two live ones.
    tf: Vec<Entity<w::InputState>>,
    native: Entity<native::Samples>,
    /// The chat controls of delivery 2 (gallery/chat.rs).
    chat: chat::Chat,
}

/// The gallery window's root view.
pub fn open(window: &mut Window, cx: &mut App) -> Entity<Gallery> {
    let g = cx.new(|cx| Gallery::new(window, cx));
    cx.set_global(Handle(g.downgrade()));
    g
}

/// The driver's `ui gallery <key>`: that section (false: no gallery, or no such section).
pub fn show(key: &str, window: &mut Window, cx: &mut App) -> bool {
    let Some(g) = cx.try_global::<Handle>().and_then(|h| h.0.upgrade()) else { return false };
    // "native:table/560": what the native widgets' section shows.
    let (key, what) = key.split_once(':').unwrap_or((key, ""));
    let Some(i) = sections().position(|s| s.0 == key) else { return false };
    g.update(cx, |g, cx| { if key == "native" { g.native.update(cx, |n, cx| n.show(what, cx)); } g.section = i; cx.notify(); });
    window.blur(cx);
    true
}

/// The gallery's part of the driver's state: the section shown, the last
/// answer a control gave, the open menu.
pub fn state(cx: &App) -> serde_json::Value {
    match cx.try_global::<Handle>().and_then(|h| h.0.upgrade()) {
        Some(g) => { let g = g.read(cx); serde_json::json!({ "section": section(g.section).0, "moving": moving(section(g.section).0), "parts": g.parts.state(cx), "last": g.last.to_string(), "seg": g.seg.to_vec(), "when": g.when.to_vec(), "menu": w::menu_props(cx), "chat": g.chat.state() }) }
        None => serde_json::Value::Null,
    }
}

impl Gallery {
    fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let field = |v: &str, ph: &str, window: &mut Window, cx: &mut Context<Self>| {
            let (v, ph) = (v.to_string(), ph.to_string());
            cx.new(|cx| { let mut s = w::InputState::new(window, cx).placeholder(ph); s.set_value(v, window, cx); s })
        };
        let filled = field("restart", "Search the log", window, cx);
        let bad = field("hold.js", "Name", window, cx);
        let search = field("", "Jump to", window, cx);
        let secret = cx.new(|cx| { let mut s = w::secret_state(w::InputState::new(window, cx).placeholder("Its value")); s.set_value("ghp_4e6b90d7c1", window, cx); s });
        let area = cx.new(|cx| { let mut s = w::TextareaState::new(window, cx).auto_grow(3, 6).placeholder("What should change?"); s.set_value("Keep the hold for ten minutes, then let the seat go.", window, cx); s });
        let area_bad = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(3, 6).placeholder("What should change?"));
        let parts = parts::Parts::new(window, cx);
        Gallery {
            section: 0, filled, bad, search, secret, area, area_bad,
            sw: [true, false], chk: true, seg: [0, 1], pick: 0,
            when: ["2026-12-15".into(), "09:30".into(), "2026-12-15T22:00".into(), String::new()],
            split_open: false, pill_open: false, last: SharedString::default(), parts, native: cx.new(|_| native::Samples::new()), chat: chat::Chat::new(cx),
            jump: [field("re", crundi_core::jump::PLACEHOLDER, window, cx), field("relese", crundi_core::jump::PLACEHOLDER, window, cx)],
            jump_scroll: [ScrollHandle::new(), ScrollHandle::new()],
            pic: Arc::new(Image::from_bytes(ImageFormat::Png, include_bytes!("../assets/icon-256.png").to_vec())),
            meters_open: false, conn_open: false,
            tf: [("", "Search cards by title"), ("restart", "Search cards by title"), ("restart", "Search cards by title"), ("two words", "Search cards by title"), ("", "Search cards by title"),
                ("", "Name the secret"), ("GITHUB_TOKEN", "Name the secret"), ("GITHUB_TOKEN", "Name the secret"), ("github token", "Name the secret"), ("", "Name the secret"),
                ("", "Search cards by title"), ("restart", "Search cards by title"), ("restart", "Search cards by title"), ("two words", "Search cards by title"), ("", "Search cards by title"),
                ("", "Jump to"), ("", "Jump to"), ("", "Search cards by title"), ("restart", "Search cards by title")]
                .into_iter().map(|(v, ph)| field(v, ph, window, cx)).collect(),
        }
    }

    /// A callback that changes the gallery and draws it again.
    fn set<A: ?Sized + 'static>(cx: &Context<Self>, f: impl Fn(&mut Gallery, &A) + 'static) -> impl Fn(&A, &mut Window, &mut App) + 'static {
        let e = cx.entity().downgrade();
        move |a, _, cx| { let _ = e.update(cx, |g, cx| { f(g, a); cx.notify(); }); }
    }

    fn said(cx: &Context<Self>) -> Rc<dyn Fn(String, &mut Window, &mut App)> {
        let e = cx.entity().downgrade();
        Rc::new(move |s, _, cx| { let _ = e.update(cx, |g, cx| { g.last = s.into(); cx.notify(); }); })
    }
}

// ─── Layout ───

/// A section: the web's block title, its note, then its body.
fn block(title: &str, note: &str, body: impl IntoElement) -> Div {
    div().flex().flex_col().gap(T::S_3).p(T::S_5).bg(T::bg1()).border_1().border_color(T::line()).rounded(T::R_CARD)
        .child(div().text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(title.to_string()))
        .child(div().text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).max_w(T::FORM_W_WIDE).child(note.to_string()))
        .child(body)
}

/// A grid: a row per variant, a column per state, each cell `cw` wide.
fn grid(cols: &[&str], cw: Pixels, rows: Vec<(&str, Vec<AnyElement>)>) -> Div {
    let label = |t: &str| div().flex_none().w(T::S_8 * 4.).text_size(T::TX_META).text_color(T::t2()).child(t.to_string());
    let cell = || div().flex_none().w(cw).flex().items_center();
    div().flex().flex_col().gap(T::S_3)
        .child(div().flex().items_center().gap(T::S_3).child(label(""))
            .children(cols.iter().map(|c| cell().text_size(TX_SMALL).text_color(T::t3()).child(c.to_string()))))
        .children(rows.into_iter().map(|(name, cells)| div().flex().items_center().gap(T::S_3).child(label(name))
            .children(cells.into_iter().map(|c| cell().child(c)))))
}
const TX_SMALL: Pixels = T::TX_SMALL;

/// A grid whose columns each have their own width, 16 apart, its labels
/// `lw` wide.
fn tight_grid(lw: Pixels, cols: &[(&str, Pixels)], rows: Vec<(&str, Vec<AnyElement>)>) -> Div {
    let label = |t: &str| div().flex_none().w(lw).text_size(T::TX_META).text_color(T::t2()).child(t.to_string());
    let cell = |w: Pixels| div().flex_none().w(w).flex().items_center();
    div().flex().flex_col().gap(T::S_3)
        .child(div().flex().items_center().gap(T::S_4).child(label(""))
            .children(cols.iter().map(|(c, w)| cell(*w).text_size(TX_SMALL).text_color(T::t3()).child(c.to_string()))))
        .children(rows.into_iter().map(|(name, cells)| div().flex().items_center().gap(T::S_4).child(label(name))
            .children(cells.into_iter().zip(cols.iter()).map(|(c, (_, w))| cell(*w).child(c)))))
}

/// A labelled live example under a grid.
fn live(caption: &str, body: impl IntoElement) -> Div {
    div().flex().flex_col().gap(T::S_2).pt(T::S_3).border_t_1().border_color(T::line())
        .child(div().relative().text_size(T::TX_META).text_color(T::t3()).child(caption.to_string()).child(w::find::mark(caption.to_string())))
        .child(div().flex().flex_wrap().items_center().gap(T::S_3).child(body))
}

fn row_of(items: Vec<AnyElement>) -> Div { div().flex().flex_wrap().items_center().gap(T::S_3).children(items) }

/// The colours a control takes on hover (looks::colours), drawn still.
/// A ghost's and an icon's words light to `t1` (looks::init), small ones too.
fn hover<E: Styled>(e: E, k: Kind) -> E {
    let (_, fg, h, _) = looks::colours(k);
    let fg = if matches!(k, Kind::Ghost | Kind::Icon) { T::t1() } else { fg };
    e.bg(h).text_color(fg)
}
/// The focus ring round a control (looks::ring_box), its radius 8.
fn focus(e: impl IntoElement) -> Div { focus_r(e, T::R_CTL) }
fn focus_r(e: impl IntoElement, r: Pixels) -> Div { div().relative().flex_none().child(e).child(looks::ring_box(r)) }

impl Render for Gallery {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let nav = div().id("gallery-nav").flex_none().w(T::S_8 * 7.).h_full().flex().flex_col().gap(T::S_05).p(T::S_3)
            .border_r_1().border_color(T::line()).overflow_y_scroll()
            .child(div().px(T::S_2).pb(T::S_2).text_size(T::TX_META).font_weight(T::W_500).text_color(T::t3()).child("Components"))
            .children(sections().enumerate().map(|(i, (_, title, _))| {
                w::pressable_row(("gallery-sec", i), None, *title, "", "", i == self.section, true)
                    .on_click(cx.listener(move |g, _: &ClickEvent, _, cx| { g.section = i; cx.notify(); }))
            }));
        let (key, title, _) = *section(self.section);
        let body = self.section_body(key, title, window, cx);
        div().size_full().flex().bg(T::bg0()).text_color(T::t1()).font_family(T::SANS).text_size(T::TX)
            .child(nav)
            .child(div().id("gallery-body").flex_1().min_w_0().h_full().overflow_y_scroll().p(T::S_6).child(body))
            .child(w::ask_layer(cx))
    }
}

impl Gallery {
    fn section_body(&mut self, key: &str, title: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        match key {
            "button" => self.buttons(title),
            "ib" => self.icon_buttons(title),
            "split" => self.split(title, window, cx),
            "pill" => self.pills(title, window, cx),
            "seg" => self.segs(title, cx),
            "field" => self.fields(title),
            "kbd" => block(title, "Geist Mono 11, radius 4, a 2 px bottom edge. Never decoration; a clickable one is a button.",
                grid(&["Rest"], T::S_8 * 4., vec![("Static", vec![w::kbd("Ctrl K").into_any_element()])])
                    .child(live("Live", row_of(vec![w::kbd("Esc").into_any_element(), w::kbd("Tab").into_any_element(), w::kbd("Ctrl C").into_any_element(),
                        div().flex().items_center().gap(T::S_1).text_size(T::TX_META).text_color(T::t3()).child("Say").child(w::kbd("Hey Cru")).child("or hold the mic to talk").into_any_element()])))).into_any_element(),
            "switch" => self.switches(title, cx),
            "check" => self.checks(title, cx),
            "menu" => self.menus(title),
            "select" => self.select(title, cx),
            "card" => block(title, "On --bg2 with a hairline. The body clamps to four lines.",
                grid(&["Rest", "Hover", "Focus"], T::S_8 * 9., vec![
                    ("Static", vec![card(0).into_any_element()]),
                    ("Clickable", vec![card(1).cursor_pointer().hover(|d| d.bg(T::bg3())).into_any_element(), card(2).bg(T::bg3()).into_any_element(), focus_r(card(3), T::R_CARD).into_any_element()]),
                ])).into_any_element(),
            "row" => self.rows(title),
            "tag" => block(title, "A tag: mono 11/500 --t2, 2 by 4, radius 4, an edge, no foot.",
                div().flex().flex_col().gap(T::S_3)
                    .child(row_of(vec![w::tag("max 3", "").into_any_element(), w::tag("2 / 3", "").into_any_element(), w::tag("r2", "").into_any_element()]))
                    .child(div().text_size(T::TX_META).text_color(T::t3()).child("In a tone"))
                    .child(row_of(vec![w::tag("passed", "ok").into_any_element(), w::tag("waiting", "warn").into_any_element(), w::tag("failed", "bad").into_any_element()]))
                    .child(div().text_size(T::TX_META).text_color(T::t3()).child("Static pills, a plan's pill"))
                    .child(row_of(vec![w::pill("g-p1", "Server").into_any_element(), w::plan_pill("g-p2", "planning", "Planning").into_any_element(),
                        w::plan_pill("g-p3", "proposed", "Proposed").into_any_element(), w::plan_pill("g-p4", "executing", "Executing").into_any_element()]))).into_any_element(),
            "dot" => block(title, "The signature: green running, amber waiting, red failed, hollow parked. 6 round. Only a working chat pulses.",
                row_of([("ok", "Running, passed"), ("warn", "Waiting"), ("bad", "Failed"), ("idle", "Idle"), ("parked", "Parked")].into_iter()
                    .map(|(t, l)| dot_line(w::status_dot(t, false), l)).chain([dot_line(w::status_dot("ok", true), "Working, live")]).collect())).into_any_element(),
            "count" => block(title, "The count is for the Inbox only. The spinner shows a running step and the busy button.",
                row_of(vec![
                    div().flex().items_center().gap(T::S_2).child(w::count("3")).child(w::count("13")).child(w::count("128")).child("Counts").into_any_element(),
                    div().flex().items_center().gap(T::S_2).child(w::icon_count("g-bell", IconName::Bell, 3, "Inbox, 3", false)).child("Beside an icon").into_any_element(),
                    div().flex().items_center().gap(T::S_2).child(w::spinner(T::IC)).child("Running").into_any_element(),
                    div().flex().items_center().gap(T::S_2).child(w::busy("g-busy-p", "Resuming…", Kind::Primary, Ctl::Normal)).child("In a primary button").into_any_element(),
                ])).into_any_element(),
            "ask" => self.asks(title, cx),
            "form" => self.forms(title, cx),
            "toast" => block(title, "One short message, 3.5 s. A result has a check in --ok or an alert in --bad before it; no coloured edge.",
                row_of(vec![
                    w::button("g-t1", "Path copied").on_click(|_, wn, cx| w::toast(wn, cx, "Path copied", w::Toast::Info)).into_any_element(),
                    w::button("g-t2", "Saved hold.js").on_click(|_, wn, cx| w::toast(wn, cx, "Saved hold.js", w::Toast::Success)).into_any_element(),
                    w::button("g-t3", "Not deleted").on_click(|_, wn, cx| w::toast(wn, cx, "Not deleted. hold.js: Permission denied", w::Toast::Error)).into_any_element(),
                ])).into_any_element(),
            "when" => self.whens(title, cx),
            "meters" => self.meters(title, cx),
            "panel" => self.panels(title),
            "rail" => self.rails(title),
            "jump" => self.jumps(title, window),
            "crop" => self.crops(title),
            "conn" => self.conns(title, cx),
            "mark" => self.marks(title),
            "native" => { self.native.update(cx, |n, cx| n.first(cx)); self.native.clone().into_any_element() }
            k if chat::SECTIONS.iter().any(|s| s.0 == k) => self.chat_body(k, title, window, cx),
            _ => self.part_body(key, title, window, cx),
        }
    }

    fn buttons(&self, title: &str) -> AnyElement {
        let kinds: [(&str, Kind, &str, Option<IconName>, bool); 8] = [
            ("Default", Kind::Default, "Resume", Some(IconName::Play), false),
            ("Primary", Kind::Primary, "Compact and resume", None, false),
            ("Ghost", Kind::Ghost, "New session", None, false),
            ("Danger", Kind::Danger, "Delete the run", Some(IconName::Trash), false),
            ("Small", Kind::Default, "Add a trigger", Some(IconName::Plus), true),
            ("Small primary", Kind::Primary, "Add task", Some(IconName::Plus), true),
            ("Small ghost", Kind::Ghost, "Peek", Some(IconName::Eye), true),
            ("Small danger", Kind::Danger, "Delete", Some(IconName::Trash), true),
        ];
        let make = |n: usize, s: usize, words: &str, k: Kind, ic: Option<IconName>, small: bool| -> gpui_component::button::Button {
            let id = ("g-btn", n * 8 + s);
            if small { w::small_button(id, words.to_string(), ic, k) } else {
                let b = match ic { Some(i) => w::icon_label_button(id, i, words.to_string()), None => w::button(id, words.to_string()) };
                looks::look(b, k)
            }
        };
        let rows = kinds.iter().enumerate().map(|(n, &(name, k, words, ic, small))| (name, vec![
            make(n, 0, words, k, ic, small).into_any_element(),
            hover(make(n, 1, words, k, ic, small), k).into_any_element(),
            focus(make(n, 2, words, k, ic, small)).into_any_element(),
            w::disabled(make(n, 3, words, k, ic, small), true).into_any_element(),
            w::busy(("g-btn-busy", n), if small { "Adding…" } else { "Resuming…" }, k, if small { Ctl::Small } else { Ctl::Normal }).into_any_element(),
        ])).collect();
        block(title, "32 high, 28 small. One primary per view.", grid(&["Rest", "Hover", "Focus", "Disabled", "Busy"], T::S_8 * 6., rows)
            .child(live("Live", row_of(vec![
                w::icon_label_button("g-l1", IconName::Play, "Resume").into_any_element(),
                w::primary("g-l2", "Compact and resume").into_any_element(),
                w::ghost("g-l3", "New session").into_any_element(),
                looks::look(w::icon_label_button("g-l4", IconName::Trash, "Delete the run"), Kind::Danger).into_any_element(),
                w::busy("g-l5", "Resuming…", Kind::Default, Ctl::Normal).into_any_element(),
            ])))).into_any_element()
    }

    fn icon_buttons(&self, title: &str) -> AnyElement {
        let ib = |n: usize, ic: IconName, tip: &str| w::icon_button(("g-ib", n), ic, tip.to_string());
        let rib = |n: usize| w::row_icon_button(("g-rib", n), IconName::X, "Remove");
        let ic = |n: usize, on: bool| w::icon_count(("g-ic", n), IconName::Key, 2, "Secrets, 2", on);
        let pressed = |b: gpui_component::button::Button| b.bg(T::bg3());
        let rows = vec![
            ("Default", vec![ib(0, IconName::Pin, "Pin").into_any_element(), hover(ib(1, IconName::Pin, "Pin"), Kind::Icon).into_any_element(), focus(ib(2, IconName::Pin, "Pin")).into_any_element(),
                pressed(ib(3, IconName::Pin, "Pin")).into_any_element(), w::icon_toggle("g-ib-on", IconName::Pin, "Pinned", true).into_any_element(),
                looks::look(ib(4, IconName::Ellipsis, "More"), Kind::Open).into_any_element(), w::disabled(ib(5, IconName::Pin, "Pin"), true).into_any_element()]),
            ("In a row", vec![rib(0).into_any_element(), hover(rib(1), Kind::Icon).into_any_element(), focus(rib(2)).into_any_element(), pressed(rib(3)).into_any_element(),
                looks::look(rib(4), Kind::IconOn).into_any_element(), looks::look(rib(5), Kind::Open).into_any_element(), w::disabled(rib(6), true).into_any_element()]),
            ("With count", vec![ic(0, false).into_any_element(), hover(ic(1, false), Kind::Icon).into_any_element(), focus(ic(2, false)).into_any_element(), pressed(ic(3, false)).into_any_element(),
                ic(4, true).into_any_element(), looks::look(ic(5, false), Kind::Open).into_any_element(), w::disabled(ic(6, false), true).into_any_element()]),
            ("With count, two figures", vec![w::icon_count("g-ic9", IconName::Key, 12, "Secrets, 12", false).into_any_element()]),
        ];
        block(title, "28 square, 24 in rows. Always a title and an aria-label.", grid(&["Rest", "Hover", "Focus", "Pressed", "On", "Open", "Disabled"], T::S_8 * 2., rows)
            .child(live("Live", row_of(vec![ib(10, IconName::RefreshCw, "Refresh").into_any_element(), w::icon_toggle("g-ib-l", IconName::Pin, "Pinned to the workbench", true).into_any_element(),
                ib(11, IconName::Maximize, "Full screen").into_any_element(), ib(12, IconName::X, "Close").into_any_element()])))).into_any_element()
    }

    fn split(&self, title: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let e = cx.entity().downgrade();
        let said = Self::said(cx);
        let more = move |b: Bounds<Pixels>, _: &ClickEvent, _: &mut Window, cx: &mut App| {
            let _ = e.update(cx, |g, cx| { g.split_open = true; cx.notify(); });
            let e2 = e.clone();
            let s = said.clone();
            let opts = MenuOpts { opener: Some("gal-split".into()), closed: Some(Rc::new(move |_, cx| { let _ = e2.update(cx, |g, cx| { g.split_open = false; cx.notify(); }); })), ..Default::default() };
            w::open_menu(cx, Placement::Below(b), later_rows(), opts, move |id, wn, cx| s(id, wn, cx));
        };
        let s2 = Self::said(cx);
        let main = move |_: &ClickEvent, wn: &mut Window, cx: &mut App| s2("send".into(), wn, cx);
        let open = self.split_open;
        let still = |id: &'static str, open: bool, off: bool, window: &mut Window, cx: &mut App| w::split_button(id, IconName::ArrowUp, "Send", open, off, |_, _, _| {}, |_, _, _, _| {}, window, cx).into_any_element();
        let held = |id: &'static str, icon: IconName, tip: &'static str| w::split(id, icon, tip);
        let rows = vec![
            ("Send", vec![still("g-s0", false, false, window, cx), still("g-s1", true, false, window, cx), still("g-s2", false, true, window, cx)]),
            // While it works: the queue, and its action running (the spinner).
            ("Queue", vec![held("g-s3", IconName::Layers, "Queue: it goes in after this step").into_any_element(), held("g-s4", IconName::Layers, "Queue: it goes in after this step").open(true).into_any_element(),
                held("g-s5", IconName::Layers, "Queue: it goes in after this step").off(true).into_any_element()]),
            ("Busy", vec![held("g-s6", IconName::ArrowUp, "Sending").busy(true).into_any_element()]),
            ("Main only", vec![held("g-s7", IconName::ArrowUp, "Send").only(true).into_any_element(), div().into_any_element(), held("g-s8", IconName::ArrowUp, "Send").only(true).off(true).into_any_element()]),
        ];
        block(title, "One fill, two halves that answer alone: each hovers, takes focus, presses and can be disabled by itself.", grid(&["Rest", "Open", "Disabled"], T::S_8 * 3., rows)
            .child(live("Live: the second half opens Send later", w::split_button("gal-split", IconName::ArrowUp, "Send", open, false, main, more, window, cx)))).into_any_element()
    }

    fn pills(&self, title: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let sel = |n: usize, label: &str, ic: bool, open: bool| w::select_pill(("g-sp", n), ic.then_some(IconName::Shield), label.to_string(), open);
        let rows = vec![
            ("Static", vec![w::pill("g-pl0", "Server").into_any_element()]),
            ("Static, mono", vec![w::pill("g-pl1", "12.4k").font_family(T::MONO_DS).into_any_element()]),
            ("Selectable", vec![sel(0, "Manual", true, false).into_any_element(), sel(1, "Manual", true, false).bg(T::bg2()).text_color(T::t1()).into_any_element(), focus_r(sel(2, "Manual", true, false), T::R_ITEM).into_any_element(),
                sel(10, "Manual", true, false).bg(T::bg3()).text_color(T::t1()).into_any_element(), sel(3, "Manual", true, true).into_any_element(), sel(4, "Manual", true, false).opacity(T::O_OFF).into_any_element()]),
            ("Selectable, no icon", vec![sel(5, "Opus 5.5", false, false).into_any_element(), sel(6, "Opus 5.5", false, false).bg(T::bg2()).text_color(T::t1()).into_any_element(), focus_r(sel(7, "Opus 5.5", false, false), T::R_ITEM).into_any_element(),
                sel(11, "Opus 5.5", false, false).bg(T::bg3()).text_color(T::t1()).into_any_element(), sel(8, "Opus 5.5", false, true).into_any_element(), sel(9, "Opus 5.5", false, false).opacity(T::O_OFF).into_any_element()]),
        ];
        // The second: Bypass checks not offered (a server that cannot switch to it in a running chat).
        let anchor2 = w::Anchor::of("gal-pill-b", window, cx);
        let a2 = anchor2.clone();
        let said2 = Self::said(cx);
        let no_bypass = div().relative().child(w::select_pill("gal-pill2", Some(IconName::Shield), "Manual", false).cursor_pointer().on_click(move |_, _, cx| {
            let s = said2.clone();
            let mut rows = perm_rows();
            if let Some(r) = rows.last_mut() { *r = r.clone().off(true).desc("This server cannot switch to it in a running chat"); }
            w::open_menu(cx, Placement::Below(a2.bounds()), rows, MenuOpts { opener: Some("gal-pill2".into()), ..Default::default() }, move |id, wn, cx| s(id, wn, cx));
        })).child(anchor2.measure());
        let anchor = w::Anchor::of("gal-pill-a", window, cx);
        let a = anchor.clone();
        let e = cx.entity().downgrade();
        let said = Self::said(cx);
        let live_pill = div().relative().child(w::select_pill("gal-pill", Some(IconName::Shield), "Manual", self.pill_open).cursor_pointer().on_click(move |_, _, cx| {
            let _ = e.update(cx, |g, cx| { g.pill_open = true; cx.notify(); });
            let e2 = e.clone();
            let s = said.clone();
            let opts = MenuOpts { opener: Some("gal-pill".into()), closed: Some(Rc::new(move |_, cx| { let _ = e2.update(cx, |g, cx| { g.pill_open = false; cx.notify(); }); })), ..Default::default() };
            w::open_menu(cx, Placement::Below(a.bounds()), perm_rows(), opts, move |id, wn, cx| s(id, wn, cx));
        })).child(anchor.measure());
        block(title, "24 high, radius 6. Static ones name a thing, in mono when it is a figure; selectable ones open a menu.", grid(&["Rest", "Hover", "Focus", "Pressed", "Open", "Disabled"], T::S_8 * 3., rows)
            .child(live("Live: the permission mode menu, and the same menu on a server that cannot switch to Bypass checks in a running chat", div().flex().gap(T::S_3).child(live_pill).child(no_bypass)))).into_any_element()
    }

    fn segs(&self, title: &str, cx: &mut Context<Self>) -> AnyElement {
        // The still pictures, one item in a state (the web's is-hover, is-focus, is-active on that item).
        let n = std::cell::Cell::new(0usize);
        let still = |labels: &[&str], on: usize, at: Option<(usize, &str)>| {
            let k = n.get(); n.set(k + 1);
            let mut t = w::seg::track();
            for (i, l) in labels.iter().enumerate() {
                let st = at.filter(|a| a.0 == i).map(|a| a.1);
                let it = w::seg::look(div().id(("g-sgs", k * 8 + i)), i == on).relative()
                    .when(st == Some("hover"), |d| d.text_color(T::t1()))
                    .when(st == Some("pressed"), |d| d.bg(T::bg3()))
                    .when(st == Some("focus"), |d| d.child(looks::ring_box(T::R_ITEM)))
                    .child(l.to_string());
                t = t.child(it);
            }
            t
        };
        let row = |name: &'static str, labels: &'static [&'static str], on: usize, h: usize, f: usize, p: usize| (name, vec![
            still(labels, on, None).into_any_element(), still(labels, on, Some((h, "hover"))).into_any_element(), still(labels, on, Some((f, "focus"))).into_any_element(),
            still(labels, on, Some((p, "pressed"))).into_any_element(), still(labels, on, None).opacity(T::O_OFF).into_any_element()]);
        let rows = vec![
            row("Two", &["Board", "List"], 0, 1, 1, 1),
            row("Three", &["Day", "Week", "Month"], 1, 2, 1, 0),
            row("Four", &["All", "Open", "Done", "Mine"], 3, 1, 1, 1),
        ];
        block(title, "Two to four options. Left and Right move focus; the screen chooses.", grid(&["Rest", "Hover", "Focus", "Pressed", "Disabled"], T::S_8 * 7., rows)
            .child(live("Live", row_of(vec![
                w::segmented("g-sgl0", &["Board", "List"], self.seg[0], Self::set(cx, |g, i: &usize| g.seg[0] = *i)).into_any_element(),
                w::segmented("g-sgl1", &["Day", "Week", "Month", "All"], self.seg[1], Self::set(cx, |g, i: &usize| g.seg[1] = *i)).into_any_element(),
            ])))).into_any_element()
    }

    fn fields(&self, title: &str) -> AnyElement {
        // The web's c-field: 40 high, a 14 --t3 icon or a tool or a keycap
        // inside, 8 apart. Invalid is the --bad edge; disabled the box at 40%.
        let at = |e: AnyElement| div().w(T::S_8 * 6.875).child(e).into_any_element();
        let f = |n: usize| w::field(&self.tf[n]);
        let icon = |i: w::IconName| div().flex().flex_none().text_color(T::t3()).child(w::icon(i, T::IC));
        // A disabled box fades its tool with it, once (the web's rule), so the
        // tool is not faded again.
        let clear = |n: usize| w::row_icon_button(("g-tf-x", n), w::IconName::X, "Clear");
        let state = |e: w::InFocus<w::Input>, k: usize, n: usize| match k {
            2 => focus(e).w_full().into_any_element(),
            3 => w::invalid(e, true).into_any_element(),
            4 => e.disabled(true).into_any_element(),
            _ => { let _ = n; e.into_any_element() }
        };
        let row = |name: &'static str, base: usize, make: &dyn Fn(usize, usize) -> w::InFocus<w::Input>| (name, (0..5).map(|k| at(state(make(base + k, k), k, base + k))).collect::<Vec<_>>());
        let rows = vec![
            row("Plain", 0, &|n, _| f(n)),
            row("With icon", 5, &|n, _| f(n).prefix(icon(w::IconName::Key))),
            row("With a tool", 10, &|n, _| f(n).suffix(clear(n))),
            ("With a keycap", vec![at(f(15).prefix(icon(w::IconName::Search)).suffix(w::kbd("Ctrl K")).into_any_element()), div().into_any_element(),
                at(focus(f(16).prefix(icon(w::IconName::Search)).suffix(w::kbd("Ctrl K"))).w_full().into_any_element())]),
        ];
        block(title, "40 high. The placeholder says what happens.", grid(&["Rest", "Filled", "Focus", "Invalid", "Disabled"], T::S_8 * 6.875, rows)
            .child(live("Live: Tab from the text to its tool moves the ring from the box to the tool", row_of(vec![
                div().w(T::S_8 * 8.).child(f(17)).into_any_element(),
                div().w(T::S_8 * 8.).child(f(18).suffix(clear(18))).into_any_element(),
            ])))
            .child(live("The search and secret boxes of a form (32)", row_of(vec![at(w::search_field(&self.search).into_any_element()), at(w::secret_field(&self.secret).into_any_element())])))
            .child(live("Text area: at least 120 high", div().w(T::FORM_W).child(w::textarea(&self.area))))
            // Invalid: the `bad` edge (ds.css 211, 1607, 1621), the reason under it.
            .child(live("Invalid: a select and a text area, the reason under each", row_of(vec![
                div().flex().flex_col().w(T::FORM_W).child(div().flex().flex_col().gap(T::S_1).child(w::field_label("Runs on")).child(w::dropdown("g-sel-bad", &["Choose a PC", "farhan-RP-15"], 0, false, |_, _, _| {}).invalid(true)))
                    .child(w::field_msg("g-sel-bad-msg", "Choose where it runs")).into_any_element(),
                div().flex().flex_col().w(T::FORM_W).child(div().flex().flex_col().gap(T::S_1).child(w::field_label("What should change")).child(w::invalid(w::textarea(&self.area_bad), true)))
                    .child(w::field_msg("g-area-bad-msg", "Say what should change")).into_any_element(),
            ])))).into_any_element()
    }

    fn switches(&self, title: &str, cx: &mut Context<Self>) -> AnyElement {
        let sw = |n: usize, on: bool| w::switch(("g-sw", n), on, |_, _, _| {});
        let on_ground = |g: Hsla, e: AnyElement| div().p(T::S_2).rounded(T::R_CTL).bg(g).child(e).into_any_element();
        let rows = vec![
            ("On --bg1", vec![sw(0, false).into_any_element(), sw(1, true).into_any_element(), focus_r(sw(2, false), T::SWITCH_H / 2.).into_any_element(), focus_r(sw(3, true), T::SWITCH_H / 2.).into_any_element(), sw(4, false).disabled(true).into_any_element(), sw(5, true).disabled(true).into_any_element()]),
            ("On --bg2", vec![on_ground(T::bg2(), sw(6, false).into_any_element()), on_ground(T::bg2(), sw(7, true).into_any_element()),
                on_ground(T::bg2(), focus_r(sw(10, false), T::SWITCH_H / 2.).into_any_element()), on_ground(T::bg2(), focus_r(sw(11, true), T::SWITCH_H / 2.).into_any_element()),
                on_ground(T::bg2(), sw(12, false).disabled(true).into_any_element()), on_ground(T::bg2(), sw(13, true).disabled(true).into_any_element())]),
            ("On --bg3", vec![on_ground(T::bg3(), sw(8, false).into_any_element()), on_ground(T::bg3(), sw(9, true).into_any_element())]),
        ];
        block(title, "36 by 22, knob 16. Off: the --bg3 track with a --line-2 edge and a --t3 knob. On: the --t1 track and a --bg0 knob.", grid(&["Off", "On", "Focus, off", "Focus, on", "Disabled, off", "Disabled, on"], T::S_8 * 3., rows)
            .child(live("Live", row_of(vec![
                w::switch("g-swl0", self.sw[0], Self::set(cx, |g, v: &bool| g.sw[0] = *v)).into_any_element(),
                div().flex().items_center().gap(T::S_2).child(w::switch("g-swl1", self.sw[1], Self::set(cx, |g, v: &bool| g.sw[1] = *v))).child("Enter sends").into_any_element(),
            ])))).into_any_element()
    }

    fn checks(&self, title: &str, cx: &mut Context<Self>) -> AnyElement {
        let ck = |n: usize, on: bool| w::check(("g-ck", n), "Follow", on, |_, _, _| {});
        block(title, "16, radius 4, a 1 px --line-2 edge; on, --t1 with a 12 check in --bg0. Its label 8 away.",
            grid(&["Off", "On", "Disabled", "Disabled on"], T::S_8 * 3., vec![("Checkbox", vec![ck(0, false).into_any_element(), ck(1, true).into_any_element(), ck(2, false).disabled(true).into_any_element(), ck(3, true).disabled(true).into_any_element()])])
                .child(live("Live", w::check("g-ckl", "Follow", self.chk, Self::set(cx, |g, v: &bool| g.chk = *v))))).into_any_element()
    }

    fn menus(&self, title: &str) -> AnyElement {
        let item_rows: Vec<(&str, Vec<MenuRow>)> = vec![
            ("With keycap", vec![MenuRow::item("a", "Accept edits").desc("Edits and deletes project files without asking").key("2")]),
            ("With value", vec![MenuRow::item("a", "Tonight").value("22:00")]),
            ("Destructive", vec![MenuRow::item("a", "Delete").icon(IconName::Trash).danger()]),
            // A switch item: the row is the control, its switch drawn (a panel's Pin, a chat's Enter sends).
            ("With a switch", vec![MenuRow::item("a", "Enter sends").switch(true)]),
        ];
        let still = |id: (&'static str, usize), rows: &[MenuRow], hi: Option<usize>, ring: bool| w::still_menu(id, rows, hi, ring).w(T::S_8 * 5.5).shadow(vec![]).into_any_element();
        let mut n = 0;
        let grid_rows = item_rows.iter().map(|(name, r)| {
            n += 1;
            (*name, vec![still(("g-mi", n * 8), r, None, false), still(("g-mi", n * 8 + 1), r, Some(0), false), still(("g-mi", n * 8 + 2), r, Some(0), true),
                still(("g-mi", n * 8 + 3), &[r[0].clone().on(true)], None, false), still(("g-mi", n * 8 + 4), &[r[0].clone().off(true)], None, false)])
        }).collect();
        block(title, "Opened in place here: permission mode, Send later, the model menu, and the project menu (a picture before, a status dot after). The live ones are on the pills and the split button.",
            div().flex().flex_col().gap(T::S_5)
                .child(div().flex().items_start().gap(T::S_4)
                    .child(w::still_menu("g-m1", &perm_rows(), None, false))
                    .child(w::still_menu("g-m2", &later_rows(), None, false))
                    .child(w::still_menu("g-m3", &model_rows(), None, false))
                    .child(w::still_menu("g-m4", &[
                        MenuRow::item("p1", "Crundi redesign").pic("CR", Some(ImageSource::from(self.pic.clone()))).on(true).dot("ok"),
                        MenuRow::item("p2", "atlas").pic("AT", None).dot("warn"),
                        MenuRow::item("p3", "dev-box").pic(w::letters("dev-box"), None).dot("parked"),
                        MenuRow::item("p4", "relay").pic("RE", None),
                    ], None, false)))
                .child(div().text_size(T::TX_TITLE).font_weight(T::W_500).child("Item states"))
                .child(grid(&["Rest", "Hover", "Focus", "Selected", "Unavailable"], T::S_8 * 5.5, grid_rows))).into_any_element()
    }

    fn select(&self, title: &str, cx: &mut Context<Self>) -> AnyElement {
        let items: Vec<SharedString> = vec!["Finish onward".into(), "Crundi redesign".into(), "Weekly clean-up".into()];
        let pick = { let e = cx.entity().downgrade(); move |i: usize, _: &mut Window, cx: &mut App| { let _ = e.update(cx, |g, cx| { g.pick = i; cx.notify(); }); } };
        block(title, "A field that opens a list to choose one from: the menu as wide as the field with a tick on the chosen item, 320 high at most, then it scrolls.",
            div().flex().flex_col().gap(T::S_3).w(T::S_8 * 12.)
                .child(w::field_label("Factory"))
                .child(w::dropdown_of("gal-select", items.clone(), self.pick, false, true, pick))
                .child(w::field_label("Disabled"))
                .child(w::dropdown_of("gal-select-off", items.clone(), 0, true, true, |_, _, _| {}))
                .child(w::field_label("One choice not pickable"))
                .child(w::dropdown_off("gal-select-some", items, &[false, true, false], 0, false, true, |_, _, _| {}))).into_any_element()
    }

    fn rows(&self, title: &str) -> AnyElement {
        let r = |n: usize, small: bool, on: bool| if small { w::row(("g-row", n), Some(IconName::Key), "GITHUB_TOKEN", "", "github", on, true).w_full() } else { w::row(("g-row", n), Some(IconName::Play), "Nightly build", "", "02:00", on, false).w_full() };
        let rows = vec![
            ("Default", vec![r(0, false, false).into_any_element(), r(1, false, false).bg(T::bg2()).into_any_element(), focus(r(2, false, false).w_full()).w_full().into_any_element(), r(3, false, true).into_any_element()]),
            ("Small", vec![r(4, true, false).into_any_element(), r(5, true, false).bg(T::bg2()).into_any_element(), focus(r(6, true, false).w_full()).w_full().into_any_element(), r(7, true, true).into_any_element()]),
            ("With sub line", vec![w::list_row("g-lr0", IconName::CircleAlert, "Replace Electron", "stopped at Build", "22 Nov", false).into_any_element(),
                w::list_row("g-lr1", IconName::CircleAlert, "Replace Electron", "stopped at Build", "22 Nov", false).bg(T::bg2()).into_any_element(),
                focus(w::list_row("g-lr2", IconName::CircleAlert, "Replace Electron", "stopped at Build", "22 Nov", false).w_full()).w_full().into_any_element(),
                w::list_row("g-lr3", IconName::CircleAlert, "Replace Electron", "stopped at Build", "22 Nov", true).into_any_element()]),
        ];
        block(title, "32 high, 28 small. Runs, triggers, secrets, tool calls.", grid(&["Rest", "Hover", "Focus", "Selected"], T::S_8 * 6., rows)).into_any_element()
    }

    fn asks(&self, title: &str, cx: &mut Context<Self>) -> AnyElement {
        let said = Self::said(cx);
        let s1 = said.clone();
        let discard = move |_: &ClickEvent, wn: &mut Window, cx: &mut App| {
            let s = s1.clone();
            let f = w::Form { title: "Discard 8 files?".into(), intro: "Their changes are lost for good.".into(), ok: "Discard".into(), danger: true,
                lose: vec![w::Lose::file("M", "src/seats/hold.js", 12, 4), w::Lose::file("A", "src/seats/sweep.js", 31, 0), w::Lose::file("U", "notes.txt", 0, 0),
                    w::Lose::file("D", "src/seats/old.js", 0, 88), w::Lose::file("R", "src/seats/map.js", 0, 0)], more: 3, ..Default::default() };
            w::form(wn, cx, f, |_, reply, wn, cx| reply.done(wn, cx), move |ok, wn, cx| s(if ok { "discard".into() } else { "cancel".into() }, wn, cx));
        };
        let s2 = said.clone();
        let reset = move |_: &ClickEvent, wn: &mut Window, cx: &mut App| {
            let s = s2.clone();
            let f = w::Form { title: "Reset main to 4e6b90d?".into(), intro: "These commits leave the branch:".into(), ok: "Reset".into(), danger: true,
                lose: vec![w::Lose::commit("a7704de1", "Refund the card that paid, not the newest one"), w::Lose::commit("91c2f0a3", "Hold a seat for ten minutes")], ..Default::default() };
            // The first press finds it changed: the question again, with the alert.
            w::form(wn, cx, f, |_, reply, _, cx| reply.stale("Reset main to 4e6b90d?", "These commits leave the branch now:", cx), move |ok, wn, cx| s(if ok { "reset".into() } else { "cancel".into() }, wn, cx));
        };
        let s3 = said.clone();
        let leave = move |_: &ClickEvent, wn: &mut Window, cx: &mut App| { let s = s3.clone(); w::leave(wn, cx, None, move |go, wn, cx| s(if go { "leave".into() } else { "stay".into() }, wn, cx)); };
        block(title, "Before anything is lost: a title that asks, what happens, and the files or commits it is about (8, then \"and N more\"). 440 wide. The focus is on Cancel.",
            div().flex().flex_col().gap(T::S_4)
                .child(div().w(T::ASK_W).child(w::lose_list(&[w::Lose::file("M", "src/seats/hold.js", 12, 4), w::Lose::file("A", "src/seats/sweep.js", 31, 0), w::Lose::file("D", "src/seats/old.js", 0, 88)], 3)))
                .child(div().w(T::ASK_W).child(w::alert_line("This changed since you were asked. Check it again")))
                .child(live("Live", row_of(vec![
                    w::danger("g-ask1", "Discard 8 files").on_click(discard).into_any_element(),
                    w::button("g-ask2", "Reset main").on_click(reset).into_any_element(),
                    w::ghost("g-ask3", "Leave the page").on_click(leave).into_any_element(),
                ])))).into_any_element()
    }

    fn forms(&self, title: &str, cx: &mut Context<Self>) -> AnyElement {
        let said = Self::said(cx);
        let new_file = move |_: &ClickEvent, wn: &mut Window, cx: &mut App| {
            let s = said.clone();
            let f = w::Form { title: "New file in src/seats".into(), ok: "Create".into(),
                fields: vec![w::FormField::new("name", "Name", "sweep.js").required()], ..Default::default() };
            // hold.js is there already: refused under its field; "stale": asked again; else done.
            w::form(wn, cx, f, |vals, reply, wn, cx| {
                let v = vals.iter().find(|(k, _)| k == "name").map(|(_, v)| v.clone()).unwrap_or_default();
                match v.as_str() {
                    "hold.js" => reply.refused("hold.js is already here", Some("name"), cx),
                    "stale" => reply.stale("New file in src/seats", "The folder changed since you opened this.", cx),
                    _ => reply.done(wn, cx),
                }
            }, move |ok, wn, cx| s(if ok { "created".into() } else { "cancel".into() }, wn, cx));
        };
        let s4 = Self::said(cx);
        // A radio group with second lines, a check (BD6: the drawer's Clear data).
        let clear = move |_: &ClickEvent, wn: &mut Window, cx: &mut App| {
            let s = s4.clone();
            let f = w::Form { title: "Clear browsing data".into(), ok: "Clear".into(), ok_icon: Some(w::IconName::Trash), danger: true,
                fields: vec![
                    w::FormField::radio("what", "What", "site", &[("site", "Only this site", "harbour.local: its cookies, storage and cache"), ("all", "Every site", "Everything the browser kept, on this PC")]),
                    w::FormField::check("history", "Clear the history too", false).desc("The pages you opened, from every site."),
                ], ..Default::default() };
            w::form(wn, cx, f, |vals, reply, wn, cx| { let _ = vals; reply.done(wn, cx); }, move |ok, wn, cx| s(if ok { "cleared".into() } else { "cancel".into() }, wn, cx));
        };
        let s5 = Self::said(cx);
        // A PIN (BD8, Settings' PIN): digits only, hidden.
        let pin = move |_: &ClickEvent, wn: &mut Window, cx: &mut App| {
            let s = s5.clone();
            let f = w::Form { title: "Set a PIN".into(), ok: "Set PIN".into(),
                fields: vec![w::FormField::pin("pin", "PIN").desc("4 to 8 digits. It opens the PC lock and ends kid mode.").required()], ..Default::default() };
            w::form(wn, cx, f, |vals, reply, wn, cx| {
                let v = vals.iter().find(|(k, _)| k == "pin").map(|(_, v)| v.clone()).unwrap_or_default();
                if !(4..=8).contains(&v.len()) { reply.refused("A PIN is 4 to 8 digits", Some("pin"), cx) } else { reply.done(wn, cx) }
            }, move |ok, wn, cx| s(if ok { "pin set".into() } else { "cancel".into() }, wn, cx));
        };
        let at = |e: AnyElement| div().w(T::S_8 * 7.).child(e).into_any_element();
        block(title, "A name to give, a card to edit. 560 wide. A reason under its field keeps the button off; a refusal from the server lands in the same place. Enter saves from a text field.",
            div().flex().flex_col().gap(T::S_4)
                .child(div().flex().flex_col().gap(T::S_1).child(w::field_label("Name")).child(at(w::input(&self.filled).into_any_element())))
                .child(div().flex().flex_col().gap(T::S_1).child(w::field_label("Name")).child(at(w::invalid(w::input(&self.bad), true).into_any_element()))
                    .child(w::field_msg("g-form-bad-msg", "hold.js is already here")))
                .child(live("Live: hold.js is refused, \"stale\" asks again, any other name is made", w::primary("g-form", "New file").on_click(new_file)))
                .child(live("Live: a choice of two with their second lines, and a check", w::danger("g-form-clear", "Clear data").on_click(clear)))
                .child(live("Live: a PIN, digits only and hidden; under 4 is refused", w::button("g-form-pin", "Set a PIN").on_click(pin)))).into_any_element()
    }

    fn whens(&self, title: &str, cx: &mut Context<Self>) -> AnyElement {
        let set = |i: usize| { let e = cx.entity().downgrade(); move |v: String, _: &mut Window, cx: &mut App| { let _ = e.update(cx, |g, cx| { g.when[i] = v; cx.notify(); }); } };
        let field = |label: &str, e: AnyElement| div().flex().flex_col().gap(T::S_1).w(T::S_8 * 8.).child(w::field_label(label.to_string())).child(e).into_any_element();
        let opt = w::WhenOpts { optional: true, ..Default::default() };
        block(title, "Never the system's own: a day, a time of 24 hours, or both. The popover holds a month and the hours; Esc keeps what was there.",
            row_of(vec![
                field("Day", w::when("g-w0", w::WhenKind::Date, &self.when[0], w::WhenOpts::default(), set(0)).full().into_any_element()),
                field("Time", w::when("g-w1", w::WhenKind::Time, &self.when[1], w::WhenOpts::default(), set(1)).full().into_any_element()),
                field("Day and time", w::when("g-w2", w::WhenKind::DateTime, &self.when[2], w::WhenOpts { min: "2026-12-10".into(), ..Default::default() }, set(2)).full().into_any_element()),
                field("Optional", w::when("g-w3", w::WhenKind::DateTime, &self.when[3], opt, set(3)).full().into_any_element()),
            ])).into_any_element()
    }
}

fn card(n: usize) -> Stateful<Div> {
    w::ds_card(("g-card", n), "Replace Electron", "Move the PC client to the native one, keep every feature it has today and drop the old window code when the last screen is done.", "22 Nov · 4 steps").w(T::S_8 * 9.)
}

fn dot_line(dot: AnyElement, label: &str) -> AnyElement {
    div().flex().items_center().gap(T::S_2).text_size(T::TX_META).text_color(T::t2()).child(dot).child(label.to_string()).into_any_element()
}

fn perm_rows() -> Vec<MenuRow> {
    vec![
        MenuRow::title("Permission mode"),
        MenuRow::desc_line("How much Claude does without asking"),
        MenuRow::item("manual", "Manual").desc("Asks before each edit and command").key("1").on(true),
        MenuRow::item("accept", "Accept edits").desc("Edits and deletes project files without asking").key("2"),
        MenuRow::item("plan", "Plan").desc("Reads and plans, changes nothing").key("3"),
        MenuRow::item("bypass", "Bypass checks").desc("Runs everything without asking").key("4"),
    ]
}

fn later_rows() -> Vec<MenuRow> {
    vec![
        MenuRow::title("Send later"),
        MenuRow::item("hour", "In an hour").value("15:20"),
        MenuRow::item("tonight", "Tonight").value("22:00"),
        MenuRow::item("morning", "Tomorrow morning").value("09:00"),
        MenuRow::item("pick", "Pick a time").icon(IconName::Calendar).sep(),
    ]
}

fn model_rows() -> Vec<MenuRow> {
    vec![
        MenuRow::title("Model"),
        MenuRow::desc_line("Now: Opus 5.5, high effort"),
        MenuRow::item("opus", "Opus 5.5").desc("For complex work and everyday tasks").on(true),
        MenuRow::item("sonnet", "Sonnet 5.5").desc("Fast, for most tasks"),
        MenuRow::item("haiku", "Haiku 5.5").desc("The fastest, for quick answers"),
        MenuRow::note_words(w::words("This chat holds ").mono("41.2k").text(" of ").mono("200k").text(" tokens. A change applies from the next message.")),
    ]
}

// ─── The shell's controls (redesign-8.md 6.3), as /dev/style's shell blocks ───

/// The page's clock (/dev/style's STYLE_NOW, 14 Dec 2026 12:00 UTC).
const STYLE_NOW: i64 = 1_797_249_600_000;

/// A meter's model as the page makes it: `used` %, `gone` the share of the
/// window gone (None: no reset known; Some(-1): reset since).
fn model(week: bool, used: f64, gone: Option<f64>) -> crundi_core::pace::Pace {
    use crundi_core::pace::{pace, PaceIn, FIVE_HOURS_MS, WEEK_MS};
    let win = if week { WEEK_MS } else { FIVE_HOURS_MS };
    let resets_at = gone.map(|g| if g < 0. { STYLE_NOW - 60_000 } else { STYLE_NOW + ((1. - g) * win as f64).round() as i64 });
    pace(PaceIn { used, resets_at, window_ms: win, segments: if week { 7 } else { 5 }, now: STYLE_NOW })
}

/// A specimen shown by a bar of the web's look (.dsp-topbar): 44 high,
/// 12 in, a line under it, on bg0, its words 12 t2; the line laid over its foot.
fn topbar(words: &str, line: AnyElement) -> Div {
    div().relative().flex().items_center().h(T::LROW_H).px(T::S_3).border_b_1().border_color(T::line()).bg(T::bg0())
        .text_size(T::TX_META).text_color(T::t2()).child(words.to_string()).child(line)
}

impl Gallery {
    fn meters(&self, title: &str, cx: &mut Context<Self>) -> AnyElement {
        let (five, week) = (model(false, 3., Some(0.16)), model(true, 70., Some(0.51)));
        let m = |open: bool, stale: bool, none: bool| w::Meters { five: Some(&five), week: Some(&week), stale, unavailable: none, open, compact: false };
        let c = |open: bool, stale: bool, none: bool| w::Meters { compact: true, ..m(open, stale, none) };
        let n = std::cell::Cell::new(0usize);
        let id = || { let i = n.get(); n.set(i + 1); ("g-mt", i) };
        let rows = vec![
            ("Rest", vec![w::pace_meters(id(), m(false, false, false)).into_any_element(), w::pace_meters(id(), c(false, false, false)).into_any_element()]),
            ("Hover", vec![w::pace_meters(id(), m(false, false, false)).bg(T::bg2()).into_any_element(), w::pace_meters(id(), c(false, false, false)).bg(T::bg2()).into_any_element()]),
            ("Focus", vec![focus(w::pace_meters(id(), m(false, false, false))).into_any_element(), focus(w::pace_meters(id(), c(false, false, false))).into_any_element()]),
            ("Pressed", vec![w::pace_meters(id(), m(false, false, false)).bg(T::bg2()).into_any_element(), w::pace_meters(id(), c(false, false, false)).bg(T::bg2()).into_any_element()]),
            ("Open", vec![w::pace_meters(id(), m(true, false, false)).into_any_element(), w::pace_meters(id(), c(true, false, false)).into_any_element()]),
            ("Stale", vec![w::pace_meters(id(), m(false, true, false)).into_any_element(), w::pace_meters(id(), c(false, true, false)).into_any_element()]),
            ("No sample", vec![w::pace_meters(id(), m(false, false, true)).into_any_element(), w::pace_meters(id(), c(false, false, true)).into_any_element()]),
        ];
        // The week always says its reset (the page's meterModel); five hours only when asked.
        let one = |week: bool, used: f64, gone: Option<f64>, reset: bool| { let p = model(week, used, gone); vec![
            w::pace_meter(if week { "Week" } else { "5 hours" }, &p, false, week || reset).into_any_element(),
            w::pace_meter_compact(if week { "Wk" } else { "5h" }, &p, false).into_any_element()] };
        let pace_rows = vec![
            ("Under", one(true, 30., Some(0.51), false)),
            ("On pace", one(true, 50., Some(0.5), false)),
            ("A fraction ahead", one(true, 50.4, Some(0.5), false)),
            ("Just ahead", one(true, 51., Some(0.5), false)),
            ("25 ahead", one(true, 75., Some(0.5), false)),
            ("40 ahead", one(true, 90., Some(0.5), false)),
            ("Last segment", one(true, 96., Some(0.95), false)),
            ("Under an hour", one(false, 50., Some(0.86), true)),
            ("No reset known", one(true, 70., None, false)),
            ("Reset since", one(false, 64., Some(-1.), false)),
        ];
        let (title_words, _) = crundi_core::pace::meters_words(
            &crundi_core::pace::Side { label: "5 hours", model: Some(&five) }, &crundi_core::pace::Side { label: "Week", model: Some(&week) }, None,
            &crundi_core::pace::Age { updated_at: Some(STYLE_NOW - 120_000), stale: false, error: None, now: STYLE_NOW, ..Default::default() });
        let open = self.meters_open;
        let live_m = w::pace_meters("g-mt-live", w::Meters { five: Some(&five), week: Some(&week), stale: false, unavailable: false, open, compact: false })
            .tooltip(w::tooltip(title_words)).on_click(cx.listener(|g, _: &ClickEvent, _, cx| { g.meters_open = !g.meters_open; g.last = "meters".into(); cx.notify(); }));
        block(title, "Drawn by CrundiDS.meters (here on the server, at 14 Dec 12:00). One target, 28 high; on the phone the two stack in 44. The tick stands inside its own segment; only the stretch past it takes the over-pace colour.",
            tight_grid(T::S_8 * 4., &[("Desktop", T::S_8 * 20.), ("Phone", T::S_8 * 5.)], rows)
                .child(div().pt(T::S_3).text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child("Pace, one meter at a time"))
                .child(tight_grid(T::S_8 * 4., &[("Desktop", T::S_8 * 10.), ("Phone", T::S_8 * 5.)], pace_rows))
                .child(live("Live: one button for both meters; its title is the two sentences", live_m))).into_any_element()
    }

    fn panels(&self, title: &str) -> AnyElement {
        let aa = |id: &'static str| w::word_button(id, "Aa", "Text size");
        let secrets = |id: &'static str| w::icon_count(id, IconName::Key, 2, "Secrets for this chat, 2", false);
        let body = || div().h(T::PH_H);
        let pn = |wd: f32, focused: bool, full: bool, head: w::PanelHead| div().w(px(wd)).child(w::panel_frame(focused, full).child(head.width(px(wd))).child(body()));
        let cap = |t: &str| div().pt(T::S_2).text_size(T::TX_META).text_color(T::t3()).child(t.to_string());
        let chat = |id: &'static str| w::panel_head(id, IconName::MessageSquare, "Fix the reconnect loop in the relay").mark(true).kind("Chat").state("ok", "Working");
        let term = |id: &'static str| w::panel_head(id, IconName::SquareTerminal, "npm run dev").kind("Terminal").state("idle", "Exited");
        block(title, "One header for every panel kind, 40 high (48 with a 15 title on the phone, where every tool but \"…\" and Close is in the panel's sheet). Tools in a fixed order: per-panel buttons, \"…\", pin, full screen, close. It folds by the panel's width: under 520 the kind goes, under 360 every ds-ph__tool joins the \"…\". Close and \"…\" never fold.",
            div().flex().flex_col().gap(T::S_2)
                .child(cap("A chat, 640 wide and focused"))
                .child(pn(640., true, false, chat("g-ph1").tool(w::plan_pill("g-ph1p", "proposed", "Plan")).tool(secrets("g-ph1s")).tool(aa("g-ph1a"))))
                .child(cap("A chat still working out its plan: \"Planning\" is a plain pill, not a button"))
                .child(pn(640., false, false, chat("g-ph2").tool(w::plan_pill("g-ph2p", "planning", "Planning")).tool(secrets("g-ph2s")).tool(aa("g-ph2a"))))
                .child(cap("A terminal, 519 wide: its kind has gone"))
                .child(pn(519., false, false, term("g-ph3").tool(aa("g-ph3a"))))
                .child(cap("Files, 359 wide: Refresh, Pin and Full screen are in the \"…\""))
                .child(pn(359., false, false, w::panel_head("g-ph4", IconName::Folder, "Files").tool(w::icon_button("g-ph4r", IconName::RefreshCw, "Refresh"))))
                .child(cap("Close asks once: \"Sure?\" for 3 s"))
                .child(pn(520., false, false, term("g-ph5").tool(aa("g-ph5a")).armed(true)))
                .child(cap("A parked chat; the title with keyboard focus"))
                .child(pn(520., false, false, w::panel_head("g-ph6", IconName::MessageSquare, "Release notes for 4.2").kind("Closed while idle").state("parked", "Parked").title_ring(true)))
                .child(cap("Full screen: on --bg0, no frame, Leave full screen, no Close"))
                .child(pn(640., false, true, chat("g-ph7").tool(w::plan_pill("g-ph7p", "proposed", "Plan")).tool(secrets("g-ph7s")).tool(aa("g-ph7a")).full(true)))
                .child(div().pt(T::S_3).text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child("Plan pill"))
                .child({
                    let n = std::cell::Cell::new(0usize);
                    let pp = |st: &'static str, word: &'static str, at: &str| { let k = n.get(); n.set(k + 1); let p = w::plan_pill(("g-pp", k), st, word);
                        match at { "hover" => p.text_color(T::t1()).into_any_element(), "focus" => focus_r(p, T::R_ITEM).into_any_element(),
                            "pressed" => p.bg(T::bg2()).text_color(T::t1()).into_any_element(), _ => p.into_any_element() } };
                    let all = |st: &'static str| vec![pp(st, "Plan", ""), pp(st, "Plan", "hover"), pp(st, "Plan", "focus"), pp(st, "Plan", "pressed")];
                    grid(&["Rest", "Hover", "Focus", "Pressed"], T::S_8 * 3., vec![
                        ("Planning", vec![pp("planning", "Planning", "")]), ("Proposed", all("proposed")), ("Executing", all("executing")), ("Rejected", all("rejected"))])
                })
                .child(div().text_size(T::TX_META).text_color(T::t2()).max_w(T::FORM_W).child("Today's words and colours: planning sky (--cru-listen) while Claude works one out; then Plan, proposed --warn, executing --ok, sent back --t3. A plan to read is a button that opens it."))
                .child(live("Live: \"Aa\" opens the text size, \"…\" the panel's menu; Tab reaches every tool", pn(560., false, false, term("g-ph8").tool(aa("g-ph8a"))
                    .on_more(|_, _, _| {}).on_close(|_, _, _| {}))))).into_any_element()
    }

    fn rails(&self, title: &str) -> AnyElement {
        let pic = |l: &str| w::project_pic(l.to_string(), None, w::Pic::Rail);
        let img = || Some(ImageSource::Image(self.pic.clone()));
        let rail = w::rail()
            .child(w::rail_item("g-r1", pic("AT"), true, Some("ok")).tooltip(w::tooltip("Atlas · 2 of 3 services running")))
            .child(w::rail_item("g-r2", pic("CR"), false, Some("warn")).bg(T::bg2()).text_color(T::t1()))
            .child(focus_r(w::rail_item("g-r3", pic("DH"), false, Some("parked")), T::RAIL_R))
            .child(w::rail_item("g-r4", pic("BA"), false, None).bg(T::bg3()))
            .child(w::rail_item("g-r5", w::project_pic("CR", img(), w::Pic::Rail), false, Some("ok")))
            .child(w::rail_add("g-r6").tooltip(w::tooltip("Add project")))
            .child(w::rail_foot_box()
                .child(w::rail_foot("g-r7", IconName::Settings, None).tooltip(w::tooltip("App settings")))
                .child(w::rail_foot("g-r8", w::icon(IconName::ChevronsLeft, T::RAIL_FOOT_IC).rotate(radians(std::f32::consts::PI)), None).tooltip(w::tooltip("Show project names")))
                .child(w::rail_foot("g-r9", IconName::Mail, Some("3".into())).tooltip(w::tooltip("Inbox, 3 new"))));
        let pics = |image: bool| [w::Pic::S16, w::Pic::S24, w::Pic::S36, w::Pic::S64].into_iter()
            .map(|s| w::project_pic("AT", if image { img() } else { None }, s).into_any_element()).collect::<Vec<_>>();
        block(title, "The rail, 56: a 36 square per project (radius 10), its picture 34 inside, the status dot at its corner ringed in the rail's --bg1; selected: --bg3, --line-2 and a 2 × 20 bar. A project is drawn the same everywhere: its picture, or its two letters in mono on --bg2.",
            div().flex().items_start().gap(T::S_4)
                .child(rail)
                .child(div().flex().flex_col().gap(T::S_3)
                    .child(tight_grid(T::S_8 * 2.25, &[("16", T::PIC_16), ("24", T::PIC_24), ("36", T::PIC_36), ("64", T::PIC_64)], vec![("Letters", pics(false)), ("Picture", pics(true))]))
                    .child(div().text_size(T::TX_META).text_color(T::t2()).max_w(T::FORM_W).child("In the rail, top to bottom: selected and running, hover and needs you, focus and parked, pressed, a picture, add project; at the foot App settings, Show project names and the Inbox.")))).into_any_element()
    }

    fn jumps(&self, title: &str, window: &mut Window) -> AnyElement {
        use crundi_core::jump::{rows, Go, Item, CARDS, CHATS, PANELS, PROJECTS};
        let it = |g: &str, t: &str, meta: &str, hay: &str, go: Go| Item { group: g.into(), id: t.into(), title: t.into(), meta: meta.into(), hay: if hay.is_empty() { t.into() } else { hay.into() }, go };
        let mut items = vec![
            it(PANELS, "Fix the reconnect loop in the relay", "Chat", "", Go::Panel("1".into())),
            it(PANELS, "npm run dev", "Terminal", "", Go::Panel("2".into())),
            it(CHATS, "Release notes for 4.2", "atlas · Closed while idle", "Release notes for 4.2 atlas", Go::Chat("3".into())),
            it(CHATS, "Write the build spec", "crundi · Working", "Write the build spec crundi", Go::Chat("4".into())),
        ];
        for (i, t) in ["Redesign phase 2: Shell", "Restyle the Kanban cards", "Retire Mini", "Remove the old usage bars", "Reorder projects on Android"].iter().enumerate() {
            items.push(it(CARDS, t, if i == 0 { "In progress" } else { "Backlog" }, "", Go::Card(t.to_string())));
        }
        items.push(it(PROJECTS, "Relay", "Project", "", Go::Project("relay".into())));
        items.push(it(PROJECTS, "Crundi redesign", "Project", "Crundi redesign", Go::Project("crundi".into())));
        let pic = self.pic.clone();
        let lead = move |i: &Item| match i.group.as_str() {
            PROJECTS => w::Lead::Pic { letters: w::letters(&i.title), image: (i.title == "Crundi redesign").then(|| ImageSource::Image(pic.clone())) },
            CHATS => w::Lead::Icon(IconName::MessageSquare),
            CARDS => w::Lead::Icon(IconName::Kanban),
            _ => w::Lead::Icon(if i.meta == "Terminal" { IconName::SquareTerminal } else { IconName::MessageSquare }),
        };
        let mut out = Vec::new();
        for (k, limit) in [(0usize, 2usize), (1, crundi_core::jump::LIMIT)] {
            let q = if k == 0 { "re" } else { "relese" };
            let got = crundi_core::jump::matches(&items, q);
            let r = rows(&got, &[], limit);
            let list = w::jump_list(&r, 0, q, &lead, Rc::new(|_, _, _| {}));
            out.push(div().id(("g-jump", k)).child(w::jump_dialog(w::jump_field(&self.jump[k], |_, _, _| {}), list, &self.jump_scroll[k], window)).into_any_element());
        }
        block(title, "Ctrl K. A dialog 560 wide, 12 under the top bar; groups in order, at most 8 each, then \"Show n more\". On the phone it is the whole screen, square at the top, with Back before the field and no Esc keycap. CrundiDS.jump keeps its keys: Up and Down move, Enter goes, Esc closes.",
            div().flex().flex_col().gap(T::S_3)
                .child(div().flex().flex_wrap().items_start().gap(T::S_4).children(out))
                .child(div().text_size(T::TX_META).text_color(T::t2()).child("Drawn by CrundiDS.jump, with a limit of 2 a group here so \"Show n more\" shows (the screens use 8)."))).into_any_element()
    }

    fn crops(&self, title: &str) -> AnyElement {
        use crundi_core::crop::Place;
        let img = || ImageSource::Image(self.pic.clone());
        let side = 208.;
        block(title, "Icon… for a project: a square stage (240; on the phone the sheet's width less 32, at most 320), --scrim outside the frame. CrundiDS.crop draws each move in its own handler; nothing runs between moves.",
            div().flex().flex_col().gap(T::S_3)
                .child(div().flex().flex_wrap().items_start().gap(T::S_4)
                    .child(w::crop_view("g-cr1", img(), Place { x: 16., y: 16., w: side, h: side }, 1.))
                    .child(w::crop_view("g-cr2", img(), Place { x: -60., y: -40., w: side * 2., h: side * 2. }, 2.).zoom_ring(true))
                    .child(w::crop_view("g-cr3", img(), Place { x: 16., y: 16., w: side, h: side }, 1.).disabled(true)))
                .child(div().text_size(T::TX_META).text_color(T::t2()).child("At rest; zoomed 2× and moved, the range with focus; the range disabled while saving."))).into_any_element()
    }

    fn conns(&self, title: &str, cx: &mut Context<Self>) -> AnyElement {
        use w::Conn;
        let n = std::cell::Cell::new(0usize);
        let id = || { let i = n.get(); n.set(i + 1); ("g-cn", i) };
        let tip = || w::tooltip("Connected to dev.faruhaan.com");
        let rows = [("Connected", Conn::Connected), ("Reconnecting", Conn::Reconnecting), ("Offline", Conn::Offline)].into_iter().map(|(name, c)| (name, vec![
            w::conn_dot(id(), c, true, false).tooltip(tip()).into_any_element(),
            w::conn_dot(id(), c, true, false).bg(T::bg2()).into_any_element(),
            focus(w::conn_dot(id(), c, true, false)).into_any_element(),
            w::conn_dot(id(), c, true, false).bg(T::bg3()).into_any_element(),
            w::conn_dot(id(), c, true, true).into_any_element(),
        ])).collect();
        let open = self.conn_open;
        block(title, "A still dot and its word (the word goes under 740 and on the phone); a button that opens the connection popover or sheet. The line is 2 high at the foot of the top bar: a 30% --warn sweep while reconnecting (the one loop, only while it lasts), still --bad offline, --ok fading once when back.",
            grid(&["Rest", "Hover", "Focus", "Pressed", "Open"], T::S_8 * 4., rows)
                .child(div().flex().flex_col().gap(T::S_3).pt(T::S_4)
                    .child(topbar("Reconnecting", w::reconn_line("g-rc1", w::Reconn::Busy)))
                    .child(topbar("This device is offline", w::reconn_line("g-rc2", w::Reconn::Off)))
                    .child(topbar("Connected again (held at its start here; it fades in 1.6 s)", w::reconn_still(w::Reconn::Back, 0.))))
                .child(live("Live", w::conn_dot("g-cn-live", Conn::Connected, true, open).tooltip(tip())
                    .on_click(cx.listener(|g, _: &ClickEvent, _, cx| { g.conn_open = !g.conn_open; g.last = "conn".into(); cx.notify(); }))))).into_any_element()
    }

    fn marks(&self, title: &str) -> AnyElement {
        let line = |b: Stateful<Div>, words: &str| div().flex().items_center().gap(T::S_3).text_size(T::TX_META).text_color(T::t2()).child(b.tooltip(w::tooltip(words.to_string()))).child(words.to_string()).into_any_element();
        block(title, "Cru's button, top left: the head 26 in a 36 square. A click opens Cru in its form and closes it again; hovering opens it floating only. Unheard reports: the 6 sky dot ringed in --bg0, the count in the title. Open: --bg3; floating adds a 1 px --cru-listen ring.",
            div().flex().flex_col().gap(T::S_4)
                .child(row_of(vec![
                    line(w::mark_button("g-mk1", false, false, false, false), "At rest"),
                    line(w::mark_button("g-mk2", false, false, true, false), "Talk to Cru, 3 unheard"),
                    line(w::mark_button("g-mk3", true, false, false, false), "Open, docked"),
                    line(w::mark_button("g-mk4", true, true, false, false), "Open, floating"),
                ]))
                .child(div().text_size(T::TX_META).text_color(T::t3()).child("In the top bar (44), the mark and the name; at its end the window's own buttons, whose Close hovers --bad"))
                .child(div().flex().items_center().h(T::SHL_TOP).pr(T::S_2).border_b_1().border_color(T::line()).bg(T::bg0())
                    .child(div().mx(T::S_2).child(w::mark_button("g-mk5", false, false, false, false))).child(w::brand_word())
                    .child(div().flex_1())
                    .child(w::win_row()
                        .child(w::win_button("g-win-min", Ico::Minus, "Minimize", false))
                        .child(w::win_button("g-win-max", Ico::Square, "Maximize", false))
                        .child(w::win_button("g-win-x", Ico::X, "Close", true))))
                .child(row_of(vec![
                    w::win_button("g-win-x2", Ico::X, "Close", true).bg(T::bad()).text_color(T::t1()).into_any_element(),
                    div().text_size(T::TX_META).text_color(T::t2()).child("Close, hovered").into_any_element(),
                ]))
                .child(div().text_size(T::TX_META).text_color(T::t3()).child("A side column's splitter: 6 on --bg0, its line --accent while hovered or dragged (the right one is dragged)"))
                .child(div().flex().h(T::S_8 * 3.).border_1().border_color(T::line()).rounded(T::R_CTL).overflow_hidden()
                    .child(div().flex_1().bg(T::bg1()))
                    .child(w::col_split("g-split-1", false))
                    .child(div().flex_1().bg(T::bg1()))
                    .child(w::col_split("g-split-2", true))
                    .child(div().w(T::S_8 * 4.).bg(T::bg1())))
                .child(div().text_size(T::TX_META).text_color(T::t3()).child("Start-up, signing in, and signing in on a short window"))
                .child(div().flex().items_end().gap(T::S_8).p(T::S_4).bg(T::bg0()).rounded(T::R_CARD)
                    .child(w::boot_mark()).child(w::sign_in_mark()).child(w::sign_in_mark_with(true)))).into_any_element()
    }
}
