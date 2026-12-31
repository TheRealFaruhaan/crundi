//! The one menu (DS › Menu, Menu item, Select; `.ds-menu`, `.ds-mi`): every
//! menu the client opens is drawn here, by the ask layer (ask.rs), one at a
//! time for the window: `select`, `dropdown*`, `pick_menu*`, `more_menu`,
//! `menu_button`, `menu_at` all open it.
//!
//! The card: `bg2`, a `line_2` edge, radius 12, 6 in, the float shadow, at
//! least 240 wide (a select's at least 160 and its field's width, at most
//! 320 high), kept 8 inside the window. Its rows: a title (13/500) and a
//! one-line description (12 `t2`); items (radius 6, 8 in, 10 apart: a tick
//! column of 16 when any can be ticked, an icon 16 `t3`, the title 13/500, a
//! description 12 `t2`, a value 12 `t3` or a keycap on the right; hover and
//! on `bg3`; unavailable all `t3` and still reachable by key; danger `bad`;
//! armed `bad` on `bad_dim`); separators (a `line` hairline 4 apart); a
//! closing note (12 `t2`).
//!
//! Keys (DS › Keyboard): ↑ ↓ move, Home / End, PageUp / PageDown by eight,
//! letters jump to the next item starting with what was typed, Enter and
//! Space pick, Esc and Tab close (Esc closes this menu only: one layer per
//! press). The keys are taken before anything else hears them (the ask
//! layer's interceptor), so the focus never leaves what opened the menu and
//! is there again when it closes. A menu opened by the pointer shows no
//! ring until an arrow is pressed (F165); a select opens on its choice.
//!
//! Three kinds of row besides a plain one (redesign-8-2.md 3.6; the web's
//! composer menus, `choiceItem` and `openSub` in claude-chat.js):
//! - a row with a value and a chevron (`more(rows)`) opens its rows **in
//!   place**: the menu shows them under their own title, a back row first
//!   (the parent's title with chevron-left), and goes back by that row, ←
//!   or Backspace, on the row that opened them. → and Enter open it too;
//! - a row with a chevron whose rows are a **submenu** (`sub(rows)`, the
//!   web's `sub`: a pane's "…" › Move to): a press, → or Enter opens them
//!   beside the menu, top to top with the row, the menu staying open; they
//!   take the keys (with the ring when opened by one); ← or Esc closes them
//!   alone, a pick closes both;
//! - a row that keeps the menu open (`keep`; a switch always does, and a
//!   `more` row): it is told as any pick, and the menu stays, redrawn;
//! - an unavailable row that says why (`unavailable(why)`): `t3`, its
//!   reason as its second line, reached by the keys, never picked.
//!
//! A menu with a model (`MenuOpts::model`) draws its rows from it and again
//! on `menu_refresh` (a `meta` that arrives, a choice made): the row the keys
//! are on stays, by its id. A keycap of one letter or digit picks its row
//! when that key is typed (the mode menu's 1 to 6).

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;
use std::time::{Duration, Instant};

/// What a row of a menu is.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum RowKind {
    /// Something to pick.
    #[default]
    Item,
    /// The menu's title (13/500), first.
    Title,
    /// The title's one line (12 `t2`).
    Desc,
    /// A heading over a group of items (a separator before it).
    Group,
    /// A line of words, last (12 `t2`).
    Note,
}

/// One row of a menu.
#[derive(Clone, Default, Debug)]
pub struct MenuRow {
    pub id: String,
    pub kind: RowKind,
    pub label: SharedString,
    /// An item's second line.
    pub desc: SharedString,
    pub icon: Option<IconName>,
    /// A Crundi icon in its place (one the lucide set lacks: Icon…'s smile).
    pub ico: Option<crundi_theme::Ico>,
    /// A value on the right (12 `t3`).
    pub value: SharedString,
    /// A keycap on the right ("⌘K").
    pub key: SharedString,
    /// Ticked (a select's choice, a checked item).
    pub on: bool,
    /// The current one of a list, lit without a tick (the web's radio row in
    /// a shell menu: `.ds-mi[aria-checked]` is bg3; its rows have no tick).
    pub current: bool,
    pub danger: bool,
    /// Unavailable: drawn `t3`, reachable by key, not pickable.
    pub off: bool,
    /// A danger item waiting for its second press.
    pub armed: bool,
    /// A separator before it.
    pub sep: bool,
    /// A project's picture before the words (the shell's project menu), 16.
    pub pic: Option<MenuPic>,
    /// A status dot at the end ("ok", "warn", "bad", "parked", "idle"): the
    /// project menu's state of each project.
    pub dot: Option<&'static str>,
    /// A tag after the value (DS Tag: its words and tone), as the shell's chips
    /// menu says "approve" for a widget waiting for it (the web's wf-badge).
    pub tag: Option<(SharedString, &'static str)>,
    /// A switch item (a panel's "Pin size and position", a chat's "Enter
    /// sends"): the row is the control, its switch drawn at the end, on or off.
    pub switch: Option<bool>,
    /// Picked, the menu stays open (a switch, a `more` row).
    pub keep: bool,
    /// Its rows, opened in place (a value and a chevron on the right).
    pub kids: Vec<MenuRow>,
    /// Its rows open as a submenu beside the menu, not in place (`sub`).
    pub beside: bool,
    /// A note's words with figures in mono (`note_words`: the model menu's
    /// token figure); `label` holds them plain.
    pub words: Option<crate::Words>,
}

/// A menu row's project picture: its letters, or its image over them.
#[derive(Clone)]
pub struct MenuPic { pub letters: SharedString, pub image: Option<ImageSource> }
impl std::fmt::Debug for MenuPic {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { f.debug_struct("MenuPic").field("letters", &self.letters).field("image", &self.image.is_some()).finish() }
}

impl MenuRow {
    pub fn item(id: impl Into<String>, label: impl Into<SharedString>) -> Self { MenuRow { id: id.into(), label: label.into(), ..Default::default() } }
    pub fn title(t: impl Into<SharedString>) -> Self { MenuRow { kind: RowKind::Title, label: t.into(), ..Default::default() } }
    pub fn desc_line(t: impl Into<SharedString>) -> Self { MenuRow { kind: RowKind::Desc, label: t.into(), ..Default::default() } }
    pub fn group(t: impl Into<SharedString>) -> Self { MenuRow { kind: RowKind::Group, label: t.into(), sep: true, ..Default::default() } }
    pub fn note(t: impl Into<SharedString>) -> Self { MenuRow { kind: RowKind::Note, label: t.into(), sep: true, ..Default::default() } }
    /// A note with some of its words in mono: `note_words(w::words("Used ").mono("41k").text(" of 200k"))`.
    pub fn note_words(w: crate::Words) -> Self { MenuRow { kind: RowKind::Note, label: w.plain(), words: Some(w), sep: true, ..Default::default() } }
    pub fn icon(mut self, i: IconName) -> Self { self.icon = Some(i); self }
    pub fn ico(mut self, i: crundi_theme::Ico) -> Self { self.ico = Some(i); self }
    pub fn desc(mut self, d: impl Into<SharedString>) -> Self { self.desc = d.into(); self }
    pub fn value(mut self, v: impl Into<SharedString>) -> Self { self.value = v.into(); self }
    pub fn key(mut self, k: impl Into<SharedString>) -> Self { self.key = k.into(); self }
    pub fn on(mut self, on: bool) -> Self { self.on = on; self }
    pub fn current(mut self, c: bool) -> Self { self.current = c; self }
    pub fn danger(mut self) -> Self { self.danger = true; self }
    pub fn off(mut self, off: bool) -> Self { self.off = off; self }
    pub fn armed(mut self, a: bool) -> Self { self.armed = a; self }
    pub fn sep(mut self) -> Self { self.sep = true; self }
    pub fn pic(mut self, letters: impl Into<SharedString>, image: Option<ImageSource>) -> Self { self.pic = Some(MenuPic { letters: letters.into(), image }); self }
    pub fn dot(mut self, tone: &'static str) -> Self { self.dot = Some(tone); self }
    pub fn tag(mut self, text: impl Into<SharedString>, tone: &'static str) -> Self { self.tag = Some((text.into(), tone)); self }
    /// A switch item, on or off (DS › Menu item with a switch): flipped, not
    /// chosen, so the menu stays.
    pub fn switch(mut self, on: bool) -> Self { self.switch = Some(on); self.keep = true; self }
    /// Picked, the menu stays open and is drawn again.
    pub fn keep(mut self) -> Self { self.keep = true; self }
    /// Its rows open in place, with a way back (a value, then a chevron).
    /// The rows may start with their own title and description.
    pub fn more(mut self, rows: Vec<MenuRow>) -> Self { self.kids = rows; self.keep = true; self }
    /// Its rows open as a submenu beside the menu (a chevron on the right;
    /// the web's `sub`, a pane's "…" › Move to).
    pub fn sub(mut self, rows: Vec<MenuRow>) -> Self { self.kids = rows; self.beside = true; self.keep = true; self }
    /// Unavailable, saying why (DS › Menu item: unavailable items stay,
    /// take focus and say why).
    pub fn unavailable(mut self, why: impl Into<SharedString>) -> Self { self.off = true; self.desc = why.into(); self }
    fn reachable(&self) -> bool { self.kind == RowKind::Item }
}

/// The id of the back row of rows opened in place.
pub const BACK: &str = "menu-back";

/// The rows of `top`'s row `id` as they show in place: their own title and
/// description, then the way back (the parent's title, chevron-left), then
/// the rest, a hairline between. None: no such row with rows.
pub fn sub_rows(top: &[MenuRow], id: &str) -> Option<Vec<MenuRow>> {
    let r = top.iter().find(|r| r.id == id && !r.kids.is_empty() && !r.beside)?;
    let parent = top.iter().find(|r| r.kind == RowKind::Title).map(|r| r.label.clone()).unwrap_or_else(|| "Back".into());
    let head = r.kids.iter().take_while(|k| matches!(k.kind, RowKind::Title | RowKind::Desc)).count();
    let mut out: Vec<MenuRow> = r.kids[..head].to_vec();
    out.push(MenuRow::item(BACK, parent).icon(IconName::ChevronLeft).keep());
    out.extend(r.kids[head..].iter().cloned().enumerate().map(|(i, mut k)| { if i == 0 { k.sep = true; } k }));
    Some(out)
}

/// Where a menu opens.
#[derive(Clone, Copy, Debug)]
pub enum Placement {
    /// Under its button or field, 4 below, its left edge on theirs.
    Below(Bounds<Pixels>),
    /// Under its button, 4 below, its right edge on the button's (the web's
    /// `align: 'end'`: More, a button at the bar's right).
    BelowEnd(Bounds<Pixels>),
    /// Beside a row (a submenu), 4 to its right, its first item level with it.
    Beside(Bounds<Pixels>),
    /// A submenu beside its menu (`bounds`: the menu's width at its row's
    /// height and place): 8 from the menu, top to top with the row; on the
    /// left where the right has no room (the web's `place(…, beside)`).
    Sub(Bounds<Pixels>),
    /// Over its button, 4 above, its left edge on theirs (a control at the
    /// window's foot: the composer's pills and Send's chevron).
    Above(Bounds<Pixels>),
    /// Over its button, 4 above, its right edge on the button's.
    AboveEnd(Bounds<Pixels>),
    /// At a point (a right click).
    At(Point<Pixels>),
}

impl Placement {
    /// The menu's top left as asked (before it is kept inside the window).
    pub fn origin(&self) -> Point<Pixels> {
        match *self {
            Placement::Below(b) => point(b.origin.x, b.origin.y + b.size.height + T::S_1),
            Placement::BelowEnd(b) => point(b.right(), b.origin.y + b.size.height + T::S_1),
            Placement::Beside(b) => point(b.origin.x + b.size.width + T::S_1, b.origin.y - px(6.) - px(1.)),
            Placement::Sub(b) => point(b.origin.x + b.size.width + T::S_2, b.origin.y),
            Placement::Above(b) => point(b.origin.x, b.origin.y - T::S_1),
            Placement::AboveEnd(b) => point(b.right(), b.origin.y - T::S_1),
            Placement::At(p) => p,
        }
    }
}

pub(crate) type Picked = Rc<dyn Fn(String, &mut Window, &mut App)>;

/// How a menu opens.
#[derive(Clone, Default)]
pub struct MenuOpts {
    /// A select's menu: at least 160 and its field's width, at most 320 high,
    /// opening on its ticked choice.
    pub select: bool,
    /// Opened by a key: the ring shows from the start.
    pub keyboard: bool,
    /// The opener's id: a press on it while its menu is open closes the menu
    /// (and does not open it again), and it can draw itself open.
    pub opener: Option<SharedString>,
    /// Told when the menu closes, picked or not.
    pub closed: Option<Rc<dyn Fn(&mut Window, &mut App)>>,
    /// A right-click on a row: the menu closes, then this is told the row's id and where (a worktree's own menu from the
    /// 56 rail's list).
    pub secondary: Option<Rc<dyn Fn(&str, Point<Pixels>, &mut Window, &mut App)>>,
    /// Its rows, worked out again on `menu_refresh` and after a pick that
    /// keeps it open: the menu follows what it shows (a model's `meta`).
    pub model: Option<Model>,
}

/// A menu's rows from what they show.
pub type Model = Rc<dyn Fn(&App) -> Vec<MenuRow>>;

/// The menu on show.
pub(crate) struct Open {
    pub rows: Vec<MenuRow>,
    pub place: Placement,
    pub opts: MenuOpts,
    /// The item under the keys (or the pointer).
    pub hi: Option<usize>,
    /// The focus ring shows (a key moved it).
    pub ring: bool,
    typed: String,
    typed_at: Option<Instant>,
    pub then: Picked,
    pub scroll: ScrollHandle,
    /// The menu's own rows (`rows` shows those of `sub` while it is open).
    pub top: Vec<MenuRow>,
    /// The row whose rows are open in place, if any.
    pub sub: Option<String>,
    /// The submenu open beside it (a row's `sub` rows), which has the keys.
    pub side: Option<Box<Open>>,
    /// This is a submenu (← and Esc close it alone), and the row it came from.
    pub is_side: bool,
    pub from: Option<String>,
    /// Where the card and the rows that open a submenu were drawn (cells:
    /// measured as they are drawn, nothing drawn again for them).
    pub(crate) card_at: Rc<std::cell::Cell<Bounds<Pixels>>>,
    pub(crate) rows_at: Rc<std::cell::RefCell<Vec<(String, Bounds<Pixels>)>>>,
    /// Where the card was drawn when its rows were first opened in place: it keeps that corner from then on.
    pub(crate) held: Option<Bounds<Pixels>>,
}

/// A menu that keeps its place scrolls inside when it no longer fits; only where that leaves less than this does it move.
const STAY_MIN: Pixels = px(240.);

impl Open {
    /// Rows opened or closed in place: the card's corner stays where it is (the web's stayPut; owner, 31 Dec).
    fn hold(&mut self) {
        let b = self.scroll.bounds();
        if self.held.is_none() && !self.is_side && b.size.height > px(0.) { self.held = Some(b); }
    }
    pub(crate) fn new(rows: Vec<MenuRow>, place: Placement, opts: MenuOpts, then: Picked) -> Self {
        let first = rows.iter().position(|r| r.reachable());
        let on = rows.iter().position(|r| r.reachable() && r.on);
        // A select opens on its choice; a menu opened by a key on its first item.
        let hi = if opts.select { on.or(first) } else if opts.keyboard { first } else { None };
        let ring = opts.keyboard;
        Open { top: rows.clone(), rows, place, opts, hi, ring, typed: String::new(), typed_at: None, then, scroll: ScrollHandle::new(), sub: None,
            side: None, is_side: false, from: None, card_at: Rc::default(), rows_at: Rc::default(), held: None }
    }
    /// Open row `id`'s `sub` rows beside the card, top to top with the row
    /// (on the first item, ringed, when opened by a key).
    pub(crate) fn open_side(&mut self, id: &str, keyboard: bool) -> bool {
        let Some(r) = self.rows.iter().find(|r| r.id == id && r.beside && !r.kids.is_empty()) else { return false };
        let card = self.card_at.get();
        let row = self.rows_at.borrow().iter().find(|(k, _)| k == id).map(|(_, b)| *b).unwrap_or(card);
        let at = Bounds { origin: point(card.origin.x, row.origin.y), size: size(card.size.width, row.size.height) };
        let mut side = Open::new(r.kids.clone(), Placement::Sub(at), MenuOpts { keyboard, ..Default::default() }, self.then.clone());
        side.is_side = true;
        side.from = Some(id.to_string());
        self.side = Some(Box::new(side));
        true
    }
    /// Open `id`'s rows in place, the keys on the way back: lit only when
    /// keys are in use (a press opens them unlit, as the web's; the first
    /// ↓ then lands on the way back).
    pub(crate) fn open_sub(&mut self, id: &str) -> bool {
        let Some(rows) = sub_rows(&self.top, id) else { return false };
        self.hold();
        self.hi = if self.ring { rows.iter().position(|r| r.id == BACK) } else { None };
        self.rows = rows;
        self.sub = Some(id.to_string());
        true
    }
    /// Back to the menu's own rows, on the row that opened them.
    pub(crate) fn back(&mut self) -> bool {
        let Some(id) = self.sub.take() else { return false };
        self.hold();
        self.rows = self.top.clone();
        self.hi = self.rows.iter().position(|r| r.id == id);
        true
    }
    /// New rows for the menu (its model's): what is open in place stays
    /// open, and the keys stay on the row of the same id.
    pub(crate) fn set_top(&mut self, top: Vec<MenuRow>) {
        let at = self.hi.and_then(|h| self.rows.get(h)).map(|r| r.id.clone());
        self.top = top;
        self.rows = match self.sub.as_deref().and_then(|s| sub_rows(&self.top, s)) {
            Some(r) => r,
            None => { self.sub = None; self.top.clone() }
        };
        self.hi = at.and_then(|id| self.rows.iter().position(|r| r.id == id && r.reachable()))
            .or(self.hi.filter(|&h| self.rows.get(h).is_some_and(|r| r.reachable())));
    }
    /// A row picked that stays: with no model, its switch flips here.
    pub(crate) fn flip(&mut self, id: &str) {
        if self.opts.model.is_some() { return; }
        for r in self.rows.iter_mut().chain(self.top.iter_mut()) { if r.id == id { if let Some(on) = r.switch.as_mut() { *on = !*on; } } }
    }
    fn ticks(&self) -> bool { self.opts.select || self.rows.iter().any(|r| r.on) }
}

/// What a key did to the open menu.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum KeyOut {
    /// Not a menu key: it goes on.
    Pass,
    /// Taken; the highlight may have moved.
    Moved,
    /// Pick this item.
    Pick(String),
    /// Close the menu.
    Close,
    /// Back from rows opened in place.
    Back,
}

/// A key on the open menu (`key` as GPUI names it, `ch` the typed letter).
pub(crate) fn key(m: &mut Open, key: &str, ch: Option<&str>, now: Instant) -> KeyOut {
    let reach: Vec<usize> = m.rows.iter().enumerate().filter(|(_, r)| r.reachable()).map(|(i, _)| i).collect();
    if reach.is_empty() { return if m.is_side && matches!(key, "escape" | "left") { KeyOut::Back } else if matches!(key, "escape" | "tab") { KeyOut::Close } else { KeyOut::Pass }; }
    let at = m.hi.and_then(|h| reach.iter().position(|&i| i == h));
    let go = |m: &mut Open, k: usize| { m.hi = Some(reach[k.min(reach.len() - 1)]); m.ring = true; KeyOut::Moved };
    match key {
        "escape" | "left" | "backspace" if m.is_side => KeyOut::Back,
        "escape" | "tab" => KeyOut::Close,
        "left" | "backspace" if m.sub.is_some() => KeyOut::Back,
        "right" => match m.hi.and_then(|h| m.rows.get(h)) {
            Some(r) if !r.off && !r.kids.is_empty() => KeyOut::Pick(r.id.clone()),
            _ => KeyOut::Pass,
        },
        "down" => go(m, at.map(|a| (a + 1) % reach.len()).unwrap_or(0)),
        "up" => go(m, at.map(|a| (a + reach.len() - 1) % reach.len()).unwrap_or(reach.len() - 1)),
        "home" => go(m, 0),
        "end" => go(m, reach.len() - 1),
        "pagedown" => go(m, at.map(|a| a + 8).unwrap_or(0)),
        "pageup" => go(m, at.map(|a| a.saturating_sub(8)).unwrap_or(0)),
        "enter" | "space" => match m.hi.and_then(|h| m.rows.get(h)) {
            Some(r) if !r.off => KeyOut::Pick(r.id.clone()),
            _ => KeyOut::Moved,
        },
        _ => {
            let Some(c) = ch.filter(|c| c.chars().count() == 1 && !c.chars().all(char::is_whitespace)) else { return KeyOut::Pass };
            // A row's own keycap (1 to 6 in the mode menu) picks it; an
            // unavailable one takes the keys and says why.
            if let Some(i) = reach.iter().copied().find(|&i| m.rows[i].key.as_ref() == c) {
                m.hi = Some(i);
                return if m.rows[i].off { m.ring = true; KeyOut::Moved } else { KeyOut::Pick(m.rows[i].id.clone()) };
            }
            // Letters typed within 0.7 s of each other are one word.
            if m.typed_at.is_none_or(|t| now.duration_since(t) > Duration::from_millis(700)) { m.typed.clear(); }
            m.typed_at = Some(now);
            m.typed.push_str(&c.to_lowercase());
            let n = reach.len();
            // One letter goes on to the next item with it; a word stays while it still fits.
            let from = match at { Some(a) if m.typed.chars().count() == 1 => a + 1, Some(a) => a, None => 0 };
            let hit = (0..n).map(|k| (from + k) % n).find(|&k| m.rows[reach[k]].label.to_lowercase().starts_with(&m.typed));
            match hit { Some(k) => go(m, k), None => KeyOut::Moved }
        }
    }
}

/// The card (drawn by the ask layer, over the window; a press outside closes
/// it and goes on to what it pressed: the web's capturing pointerdown).
pub(crate) fn draw(m: &Open, vp: Size<Pixels>, on_out: impl Fn(&MouseDownEvent, &mut Window, &mut App) + 'static) -> AnyElement {
    let on_out = Rc::new(on_out);
    let menu = card(m, vp, None, on_out.clone());
    match m.side.as_deref() {
        // A press in either card is not outside: the other's press outside goes only when it is outside both.
        Some(s) => div().child(card(m, vp, Some(s.card_at.clone()), on_out.clone())).child(card(s, vp, Some(m.card_at.clone()), on_out)).into_any_element(),
        None => menu,
    }
}

fn card(m: &Open, vp: Size<Pixels>, other: Option<Rc<std::cell::Cell<Bounds<Pixels>>>>, on_out: Rc<dyn Fn(&MouseDownEvent, &mut Window, &mut App)>) -> AnyElement {
    let rows = body_at(&m.rows, m.ticks(), m.hi, m.ring, true, m.is_side, Some(&m.rows_at), None);
    let max_h = if m.opts.select { T::MENU_MAX_H.min(vp.height - T::S_4) } else { vp.height - T::S_4 };
    // Rows opened in place: its corner stays (the bottom one of a card that opened upwards), the rest scrolls inside.
    let up = m.held.is_some_and(|b| match m.place {
        Placement::Below(t) | Placement::BelowEnd(t) => b.bottom() <= t.origin.y + px(1.),
        Placement::Above(t) | Placement::AboveEnd(t) => b.top() < t.origin.y,
        _ => false,
    });
    let max_h = match m.held {
        Some(b) => max_h.min((if up { b.bottom() - T::S_2 } else { vp.height - T::S_2 - b.top() }).max(STAY_MIN)),
        None => max_h,
    };
    let min_w = match (m.opts.select, m.place) {
        (true, Placement::Below(b)) => px(160.).max(b.size.width),
        (true, _) => px(160.),
        _ => T::MENU_W,
    };
    // (A submenu's card and rows have ids of their own: drawn beside the menu's, the same ids would be one element twice.)
    let card = div().id(if m.is_side { "ask-menu-side" } else { "ask-menu-card" }).occlude().min_w(min_w).max_w(T::MENU_MAX_W.max(min_w).min(vp.width - T::S_4)).max_h(max_h)
        .flex().flex_col().p(px(6.)).overflow_y_scroll().track_scroll(&m.scroll)
        .bg(T::bg2()).border_1().border_color(T::line_2()).rounded(T::R_CARD).shadow(T::shadow_float())
        .on_mouse_down_out(move |e, w, cx| if !other.as_ref().is_some_and(|o| o.get().contains(&e.position)) { on_out(e, w, cx) })
        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
        .children(rows)
        .child({ let at = m.card_at.clone(); canvas(move |b, _, _| at.set(b), |_, _, _, _| {}).absolute().inset_0() });
    // Against its button or row: where there is no room (a button near the
    // window's foot, a row near its right edge) it opens on the other side,
    // upwards or to the left, as the web's menus do; then kept 8 inside.
    use gpui::Anchor as A;
    let at = anchored().snap_to_window_with_margin(T::S_2);
    let end = matches!(m.place, Placement::BelowEnd(_) | Placement::AboveEnd(_));
    let at = match m.place {
        _ if m.held.is_some() => {
            let b = m.held.unwrap_or_default();
            at.anchor(match (up, end) { (true, true) => A::BottomRight, (true, false) => A::BottomLeft, (false, true) => A::TopRight, (false, false) => A::TopLeft })
                .position(point(if end { b.right() } else { b.left() }, if up { b.bottom() } else { b.top() }))
        }
        Placement::Below(b) => at.anchor(A::TopLeft).attach(b, A::BottomLeft).offset(point(px(0.), T::S_1)),
        Placement::BelowEnd(b) => at.anchor(A::TopRight).attach(b, A::BottomRight).offset(point(px(0.), T::S_1)),
        Placement::Beside(b) => at.anchor(A::TopLeft).attach(b, A::TopRight).offset(point(T::S_1, -(px(6.) + px(1.)))),
        Placement::Sub(b) => at.anchor(A::TopLeft).attach(b, A::TopRight).offset(point(T::S_2, px(0.))),
        Placement::Above(b) => at.anchor(A::BottomLeft).attach(b, A::TopLeft).offset(point(px(0.), -T::S_1)),
        Placement::AboveEnd(b) => at.anchor(A::BottomRight).attach(b, A::TopRight).offset(point(px(0.), -T::S_1)),
        Placement::At(p) => at.anchor(A::TopLeft).position(p),
    };
    deferred(at.child(card)).with_priority(2).into_any_element()
}

/// The card's rows: titles, lines, groups, notes and items, a hairline
/// before each row that asks for one (not the first).
/// Who hears a pick: the ask layer's open menu (None), or an in-place card's own (`menu_card`).
type Pick = Option<Rc<dyn Fn(&str, &mut Window, &mut App)>>;

fn body(list: &[MenuRow], ticks: bool, hi: Option<usize>, ring: bool, live: bool, pick: Pick) -> Vec<AnyElement> { body_at(list, ticks, hi, ring, live, false, None, pick) }

/// The rows; `side`: a submenu's (its hover is its own); `at`: where the rows
/// that open a submenu are drawn is kept there.
#[allow(clippy::too_many_arguments)]
fn body_at(list: &[MenuRow], ticks: bool, hi: Option<usize>, ring: bool, live: bool, side: bool, at: Option<&Rc<std::cell::RefCell<Vec<(String, Bounds<Pixels>)>>>>, pick: Pick) -> Vec<AnyElement> {
    let mut rows: Vec<AnyElement> = vec![];
    for (i, r) in list.iter().enumerate() {
        if r.sep && i > 0 { rows.push(div().flex_none().h(px(1.)).my(T::S_1).bg(T::line()).into_any_element()); }
        rows.push(match r.kind {
            RowKind::Title => div().pt(px(6.)).px(T::S_2).pb(T::S_05).text_size(T::TX).line_height(relative(1.5)).font_weight(T::W_500).text_color(T::t1()).min_w_0().truncate().child(r.label.clone()).into_any_element(),
            RowKind::Desc => div().px(T::S_2).pb(T::S_2).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).child(r.label.clone()).into_any_element(),
            RowKind::Note => div().pt(px(6.)).px(T::S_2).pb(T::S_1).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2())
                .map(|d| match &r.words { Some(w) => d.child(w.el(None)), None => d.child(r.label.clone()) }).into_any_element(),
            RowKind::Group => div().pt(px(6.)).px(T::S_2).pb(T::S_05).text_size(T::TX_META).font_weight(T::W_500).text_color(T::t3()).child(r.label.clone()).into_any_element(),
            RowKind::Item => {
                let el = item(i, r, ticks, hi == Some(i), ring, live, side, pick.clone());
                match at.filter(|_| r.beside && !r.kids.is_empty()) {
                    Some(at) => { let (at, id) = (at.clone(), r.id.clone()); el.relative().child(canvas(move |b, _, _| { let mut v = at.borrow_mut(); v.retain(|(k, _)| *k != id); v.push((id.clone(), b)); }, |_, _, _, _| {}).absolute().inset_0()).into_any_element() }
                    None => el.into_any_element(),
                }
            }
        });
    }
    rows
}

/// The menu's card drawn in place, not floating and not open (the gallery,
/// and a screen that shows a menu as it would open): `hi` lit, with the ring
/// after a key. Its items answer nothing and light on no hover.
pub fn still_menu(id: impl Into<ElementId>, rows: &[MenuRow], hi: Option<usize>, ring: bool) -> Stateful<Div> {
    let ticks = rows.iter().any(|r| r.on);
    div().id(id).flex_none().w(T::MENU_W).flex().flex_col().p(px(6.))
        .bg(T::bg2()).border_1().border_color(T::line_2()).rounded(T::R_CARD).shadow(T::shadow_float())
        .children(body(rows, ticks, hi, ring, false, None))
}

/// The menu's card in place and live, for a layer the ask layer's menus would open under (Cru's, over every
/// dialog): the same card and rows; hover lights a row, a press tells `pick` its id (a switch row keeps the card,
/// the caller decides). No keys of its own: the caller closes it on Esc or a press outside.
pub fn menu_card(id: impl Into<ElementId>, rows: &[MenuRow], pick: impl Fn(&str, &mut Window, &mut App) + 'static) -> Stateful<Div> {
    let ticks = rows.iter().any(|r| r.on && r.switch.is_none());
    div().id(id).flex_none().w(T::MENU_W).flex().flex_col().p(px(6.))
        .bg(T::bg2()).border_1().border_color(T::line_2()).rounded(T::R_CARD).shadow(T::shadow_float())
        .children(body(rows, ticks, None, false, true, Some(Rc::new(pick))))
}

#[allow(clippy::too_many_arguments)]
fn item(i: usize, r: &MenuRow, ticks: bool, hi: bool, ring: bool, live: bool, side: bool, pick: Pick) -> Stateful<Div> {
    let off = r.off;
    let fg = if off { T::t3() } else if r.danger || r.armed { T::bad() } else { T::t1() };
    let icon_fg = if off { T::t3() } else if r.danger || r.armed { T::bad() } else { T::t3() };
    let id = r.id.clone();
    // For a screen reader: a menu's item, its switch's or tick's state, its
    // words with what it says under them (the reason, when unavailable).
    let role = if r.switch.is_some() { gpui::Role::MenuItemCheckBox } else if ticks && r.kids.is_empty() { gpui::Role::MenuItemRadio } else { gpui::Role::MenuItem };
    let checked = r.switch.or((role == gpui::Role::MenuItemRadio).then_some(r.on));
    let name: SharedString = if r.value.is_empty() { r.label.clone() } else { format!("{}: {}", r.label, r.value).into() };
    div().id((if side { "ask-side" } else { "ask-menu" }, i)).role(role).aria_label(name).when(!r.desc.is_empty(), |d| d.aria_description(r.desc.clone()))
        .when_some(checked, |d, on| d.aria_toggled(if on { gpui::Toggled::True } else { gpui::Toggled::False }))
        .when(!r.kids.is_empty(), |d| d.aria_expanded(false))
        .when(!r.key.is_empty(), |d| d.aria_keyshortcuts(r.key.clone()))
        .flex().flex_none().items_start().gap(px(10.)).p(T::S_2).rounded(T::R_ITEM)
        .text_size(T::TX).line_height(relative(1.5)).text_color(fg)
        .when(r.armed, |d| d.bg(T::bad_dim()))
        .when(!r.armed && !off && (r.on || r.current || hi), |d| d.bg(T::bg3()))
        // The ring inside the item, only after a key (DS: a menu item under
        // keyboard focus shows bg3 and the ring inside it).
        .when(hi && ring, |d| d.border_2().border_color(T::accent()).p(T::S_2 - px(2.)))
        .when(live && !off, |d| d.cursor_pointer().hover(|d| d.bg(T::bg3())))
        .when(ticks, |d| d.child(div().flex_none().w(px(16.)).h(px(19.5)).flex().items_center().text_color(T::t1())
            .when(r.on, |d| d.child(crate::icon(IconName::Check, px(16.))))))
        .when_some(r.ico.map(|i| crate::ico(i, px(16.))).or_else(|| r.icon.clone().map(|i| crate::icon(i, px(16.)))), |d, ic| d.child(div().flex_none().mt(T::S_05).text_color(icon_fg).child(ic)))
        .when_some(r.pic.clone(), |d, p| d.child(div().flex_none().mt(T::S_05).child(crate::project_pic(p.letters, p.image, crate::Pic::S16))))
        .child(div().flex_1().min_w_0().flex().flex_col()
            .child(div().font_weight(T::W_500).min_w_0().truncate().child(r.label.clone()))
            .when(!r.desc.is_empty(), |d| d.child(div().mt(T::S_05).text_size(T::TX_META).line_height(relative(1.45)).text_color(if off { T::t3() } else { T::t2() }).child(r.desc.clone()))))
        .when(!r.value.is_empty() || !r.kids.is_empty(), |d| d.child(div().flex_none().ml_auto().h(px(19.5)).flex().items_center().gap(T::S_1)
            .text_size(T::TX_META).text_color(T::t3()).whitespace_nowrap().child(r.value.clone())
            .when(!r.kids.is_empty(), |d| d.child(crate::icon(IconName::ChevronRight, T::IC_CHEV)))))
        .when_some(r.tag.clone(), |d, (t, tone)| d.child(div().flex_none().when(r.value.is_empty() && r.kids.is_empty(), |d| d.ml_auto()).h(px(19.5)).flex().items_center().child(crate::tag(t, tone))))
        .when(!r.key.is_empty(), |d| d.child(div().flex_none().ml_auto().mt(px(1.)).child(crate::kbd(r.key.clone()))))
        .when_some(r.dot, |d, tone| d.child(div().flex_none().ml_auto().h(px(19.5)).flex().items_center().child(crate::status_dot(tone, false))))
        .when_some(r.switch, |d, on| d.child(div().flex_none().ml_auto().child(crate::switch_face(on, false).when(off, |s| s.opacity(T::O_OFF)))))
        .when(live && pick.is_none(), |d| d.on_hover(move |over, _, cx| if *over { crate::ask::menu_hover(i, side, cx); }))
        // A plain closure: menu_pick updates the layer, so a listener on it
        // would lease it twice (F227).
        .when(live && pick.is_none(), |d| { let id = id.clone(); d.on_mouse_down(MouseButton::Right, move |e, w, cx| if crate::ask::menu_secondary(&id, e.position, w, cx) { cx.stop_propagation(); }) })
        .when(live && !off, |d| d.on_click(move |_, w, cx| match &pick { Some(p) => p(&id, w, cx), None => { crate::ask::menu_pick(&id, w, cx); } }))
}

/// A button or field that opens a menu under itself: it keeps its bounds
/// as it is drawn (no redraw: a cell), so the menu opens below it.
#[derive(Clone, Default)]
pub struct Anchor(Rc<std::cell::Cell<Bounds<Pixels>>>);

impl Anchor {
    /// The anchor of the element with this id (it lives while that is drawn).
    pub fn of(id: impl Into<ElementId>, window: &mut Window, cx: &mut App) -> Anchor {
        window.use_keyed_state(id, cx, |_, _| Anchor::default()).read(cx).clone()
    }
    pub fn bounds(&self) -> Bounds<Pixels> { self.0.get() }
    /// The invisible element that measures: a child of the opener (it fills it).
    pub fn measure(&self) -> impl IntoElement {
        let me = self.0.clone();
        canvas(move |b, _, _| me.set(b), |_, _, _, _| {}).absolute().inset_0()
    }
}

#[cfg(test)]
mod tests {
    use super::{key, KeyOut, MenuOpts, MenuRow, Open, Placement};
    use gpui::{point, px};
    use std::rc::Rc;
    use std::time::{Duration, Instant};

    fn menu(select: bool) -> Open {
        let rows = vec![
            MenuRow::title("Move to"),
            MenuRow::item("a", "Alpha"),
            MenuRow::item("b", "Beta").off(true),
            MenuRow::item("c", "Bravo").on(true),
            MenuRow::item("d", "Delete").danger().sep(),
            MenuRow::note("Three projects"),
        ];
        Open::new(rows, Placement::At(point(px(0.), px(0.))), MenuOpts { select, ..Default::default() }, Rc::new(|_, _, _| {}))
    }

    #[test]
    fn keys_move_pick_and_close() {
        let now = Instant::now();
        // By the pointer: no item and no ring until a key.
        let mut m = menu(false);
        assert_eq!((m.hi, m.ring), (None, false));
        assert_eq!(key(&mut m, "down", None, now), KeyOut::Moved);
        assert_eq!((m.hi, m.ring), (Some(1), true));
        // Unavailable items are reached, never picked.
        key(&mut m, "down", None, now);
        assert_eq!(m.hi, Some(2));
        assert_eq!(key(&mut m, "enter", None, now), KeyOut::Moved);
        key(&mut m, "end", None, now);
        assert_eq!(m.hi, Some(4));
        assert_eq!(key(&mut m, "down", None, now), KeyOut::Moved);
        assert_eq!(m.hi, Some(1), "it wraps");
        key(&mut m, "up", None, now);
        assert_eq!(m.hi, Some(4));
        key(&mut m, "home", None, now);
        assert_eq!(key(&mut m, "space", None, now), KeyOut::Pick("a".into()));
        assert_eq!(key(&mut m, "escape", None, now), KeyOut::Close);
        assert_eq!(key(&mut m, "tab", None, now), KeyOut::Close);
        assert_eq!(key(&mut m, "f5", None, now), KeyOut::Pass);
    }

    #[test]
    fn letters_jump() {
        let now = Instant::now();
        let mut m = menu(false);
        key(&mut m, "b", Some("b"), now);
        assert_eq!(m.hi, Some(2));
        key(&mut m, "b", Some("b"), now + Duration::from_secs(1));
        assert_eq!(m.hi, Some(3), "the same letter again: the next one");
        // "br" typed quickly stays on Bravo.
        let mut m = menu(false);
        key(&mut m, "b", Some("b"), now);
        key(&mut m, "r", Some("r"), now + Duration::from_millis(100));
        assert_eq!(m.hi, Some(3));
    }

    /// The model menu's shape (claude-chat.js `modelMenu`): models, Effort
    /// with its levels in place, a switch, an unavailable row and its reason.
    fn model_menu(effort: &str, uc: bool) -> Vec<MenuRow> {
        let level = |l: &'static str| MenuRow::item(format!("effort-{l}"), l).on(l == effort);
        vec![
            MenuRow::title("Model"),
            MenuRow::desc_line("Now: Opus 5.5, high"),
            MenuRow::item("opus", "Opus 5.5").desc("For complex work and everyday tasks").on(true),
            MenuRow::item("haiku", "Haiku 4.5").unavailable("Not on this plan"),
            MenuRow::item("effort", "Effort").value(effort.to_string()).sep()
                .more(vec![MenuRow::title("Effort"), MenuRow::desc_line("Now: Opus 5.5"), level("low"), level("high"), level("max")]),
            MenuRow::item("ultracode", "Ultracode").switch(uc),
            MenuRow::item("mode-1", "Manual").key("1"),
        ]
    }

    #[test]
    fn rows_open_in_place_and_go_back() {
        let now = Instant::now();
        let mut m = Open::new(model_menu("high", false), Placement::At(point(px(0.), px(0.))), MenuOpts { keyboard: true, ..Default::default() }, Rc::new(|_, _, _| {}));
        // Down to Effort, → opens its rows (the ask layer's pick does `open_sub`).
        while m.hi.map(|h| m.rows[h].id.as_str()) != Some("effort") { key(&mut m, "down", None, now); }
        assert_eq!(key(&mut m, "right", None, now), KeyOut::Pick("effort".into()));
        assert!(m.open_sub("effort"));
        let ids: Vec<&str> = m.rows.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(&ids[..3], &["", "", super::BACK], "its own title and words, then the way back");
        assert_eq!(m.rows[2].label.as_ref(), "Model", "the back row names the menu it goes back to");
        assert!(m.rows[3].sep, "a hairline under the way back");
        assert_eq!(m.hi, Some(2), "the keys start on the way back");
        assert_eq!(key(&mut m, "left", None, now), KeyOut::Back);
        assert!(m.back());
        assert_eq!(m.hi.map(|h| m.rows[h].id.as_str()), Some("effort"), "back on the row that opened them");
        assert_eq!(key(&mut m, "left", None, now), KeyOut::Pass, "← on the menu's own rows is not a way back");
    }

    #[test]
    fn rows_opened_by_a_press_light_nothing_until_a_key() {
        let now = Instant::now();
        let mut m = Open::new(model_menu("high", false), Placement::At(point(px(0.), px(0.))), MenuOpts::default(), Rc::new(|_, _, _| {}));
        assert!(m.open_sub("effort"));
        assert_eq!(m.hi, None, "nothing lit after a press");
        assert_eq!(key(&mut m, "down", None, now), KeyOut::Moved);
        assert_eq!(m.hi.map(|h| m.rows[h].id.as_str()), Some(super::BACK), "the first key lands on the way back");
        assert!(m.ring);
    }

    #[test]
    fn a_menu_follows_its_model_and_keeps_its_row() {
        let mut m = Open::new(model_menu("high", false), Placement::At(point(px(0.), px(0.))), MenuOpts::default(), Rc::new(|_, _, _| {}));
        m.open_sub("effort");
        m.hi = m.rows.iter().position(|r| r.id == "effort-max");
        // A `meta` arrives: the effort is max now; the rows in place stay open, the keys on max.
        m.set_top(model_menu("max", true));
        assert_eq!(m.sub.as_deref(), Some("effort"));
        assert!(m.rows.iter().find(|r| r.id == "effort-max").is_some_and(|r| r.on));
        assert_eq!(m.hi.map(|h| m.rows[h].id.as_str()), Some("effort-max"));
        m.back();
        assert_eq!(m.rows.iter().find(|r| r.id == "effort").map(|r| r.value.to_string()).as_deref(), Some("max"));
    }

    #[test]
    fn a_switch_stays_and_an_unavailable_row_says_why() {
        let rows = model_menu("high", false);
        let uc = rows.iter().find(|r| r.id == "ultracode").unwrap();
        assert!(uc.keep, "a switch is flipped, not chosen: the menu stays");
        let h = rows.iter().find(|r| r.id == "haiku").unwrap();
        assert!(h.off && h.desc.as_ref() == "Not on this plan");
        // With no model, a switch picked flips where it is drawn.
        let mut m = Open::new(rows, Placement::At(point(px(0.), px(0.))), MenuOpts::default(), Rc::new(|_, _, _| {}));
        m.flip("ultracode");
        assert_eq!(m.rows.iter().find(|r| r.id == "ultracode").and_then(|r| r.switch), Some(true));
        // Its keys reach the unavailable row; Enter picks nothing.
        let now = Instant::now();
        m.hi = m.rows.iter().position(|r| r.id == "haiku");
        assert_eq!(key(&mut m, "enter", None, now), KeyOut::Moved);
        // A keycap's key picks its row.
        assert_eq!(key(&mut m, "1", Some("1"), now), KeyOut::Pick("mode-1".into()));
    }

    #[test]
    fn a_select_opens_on_its_choice() {
        let m = menu(true);
        assert_eq!(m.hi, Some(3));
        assert!(!m.ring);
    }
    #[test]
    fn a_row_opens_its_rows_beside_the_menu() {
        let now = Instant::now();
        let rows = vec![
            MenuRow::item("rename", "Rename"),
            MenuRow::item("move", "Move to").sub(vec![MenuRow::item("to-a", "Alpha"), MenuRow::item("to-b", "Beta")]),
        ];
        let mut m = Open::new(rows, Placement::BelowEnd(Default::default()), MenuOpts::default(), Rc::new(|_, _, _| {}));
        // Beside rows never open in place.
        assert!(!m.open_sub("move"));
        assert!(m.open_side("move", true));
        let side = m.side.as_mut().expect("a submenu");
        assert!(side.is_side);
        assert_eq!(side.from.as_deref(), Some("move"));
        assert_eq!(side.rows.len(), 2);
        assert!(matches!(side.place, Placement::Sub(_)));
        // Keys in the submenu: ← and Esc go back to the menu alone.
        // Opened by a key, its first row is lit.
        assert_eq!((side.hi, side.ring), (Some(0), true));
        assert_eq!(key(side, "down", None, now), KeyOut::Moved);
        assert_eq!(key(side, "enter", None, now), KeyOut::Pick("to-b".into()));
        assert_eq!(key(side, "left", None, now), KeyOut::Back);
        assert_eq!(key(side, "escape", None, now), KeyOut::Back);
        // A row without beside rows opens nothing.
        assert!(!m.open_side("rename", false));
    }
}
