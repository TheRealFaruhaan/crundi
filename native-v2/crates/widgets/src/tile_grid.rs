//! Tiles in columns as many as fit (Media's `.md-grid`, the browsers'
//! `.br-grid`): by the grid's own width, only the rows on the screen made
//! (`uniform_list`). The grid is one stop of Tab; the arrows, Home, End,
//! Page Up and Page Down go over the tiles, Enter and Space open one, and
//! the menu's keys open its menu. The tile the keys are on is the one last
//! pressed or gone to, and stays that one when others come before it (by its
//! id, not its place). `tile` is Media's tile.

use crate::{part::{ico, one_line, ring_on, whole_tip, Act, Show, Words}, row_menu::is_menu_key, sizes::*};
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

/// How a grid lays its tiles out. `narrow`: so many across, so far apart,
/// where the grid is under 560 wide.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct TileLook { pub min: Pixels, pub gap_x: Pixels, pub gap_y: Pixels, pub most: usize, pub max_w: Option<Pixels>, pub narrow: Option<(usize, Pixels)> }

/// A tile's width, and whether it stands in a narrow grid.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct TileAt { pub w: Pixels, pub narrow: bool }

/// The columns a width has, and what is between them.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct TileCols { pub n: usize, pub tile: TileAt, pub gap_x: Pixels, pub gap_y: Pixels }

impl TileLook {
    /// Media: 160 at least, 12 between, 16 from row to row; under 560 three across, 8 apart.
    pub fn media() -> Self { TileLook { min: TILE_MIN, gap_x: T::S_3, gap_y: T::S_4, most: usize::MAX, max_w: None, narrow: Some((TILE_NARROW_COLS, T::S_2)) } }
    /// Browsers: 300 at least, three in a row at most, 16 apart, 1320 wide at most.
    pub fn wide() -> Self { TileLook { min: TILE_WIDE_MIN, gap_x: T::S_4, gap_y: T::S_4, most: TILE_WIDE_COLS, max_w: Some(TILE_WIDE_MAX_W), narrow: None } }
    /// The columns of a grid `width` wide, `pad` of it at each side.
    pub fn cols(&self, width: Pixels, pad: Pixels) -> TileCols {
        let (room, narrow) = (width - pad * 2., self.narrow.filter(|_| width <= NARROW));
        let w = self.max_w.map_or(room, |m| room.min(m));
        let (n, gap_x, gap_y) = match narrow {
            Some((n, gap)) => (n, gap, gap),
            None => ((((w + self.gap_x) / (self.min + self.gap_x)).floor() as usize).clamp(1, self.most), self.gap_x, self.gap_y),
        };
        TileCols { n, tile: TileAt { w: ((w - gap_x * (n - 1) as f32) / n as f32).max(px(0.)), narrow: narrow.is_some() }, gap_x, gap_y }
    }
}

/// Where a key takes the ring from tile `at` (`cols` a row, `page` rows shown); None: not a key of the grid.
pub fn tile_key(key: &str, at: usize, n: usize, cols: usize, page: usize) -> Option<usize> {
    let last = n.checked_sub(1)?;
    Some(match key {
        "left" => at.saturating_sub(1),
        "right" => (at + 1).min(last),
        // Up from the first row and down from the last stay where they are.
        "up" => if at >= cols { at - cols } else { at },
        "down" => if at + cols <= last { at + cols } else if at / cols < last / cols { last } else { at },
        "home" => 0,
        "end" => last,
        "pageup" => at - (at / cols).min(page.max(1)) * cols,
        "pagedown" => (at + (last / cols - at / cols).min(page.max(1)) * cols).min(last),
        _ => return None,
    })
}

type DrawTile = Rc<dyn Fn(usize, TileAt, bool, &mut Window, &mut App) -> AnyElement>;
type OnTile = Rc<dyn Fn(usize, &mut Window, &mut App)>;
type OnMenu = Rc<dyn Fn(usize, Bounds<Pixels>, &mut Window, &mut App)>;
type TileId = Rc<dyn Fn(usize) -> SharedString>;

/// `n` tiles, `id(ix)` naming each for good (a file's path), each as high as
/// `height` says for its width; `draw(ix, at, ring)` makes one, `ring` while
/// the keys are on it.
pub fn tile_grid<E: IntoElement>(
    key: impl Into<ElementId>, n: usize, id: impl Fn(usize) -> SharedString + 'static, look: TileLook, scroll: &UniformListScrollHandle,
    height: impl Fn(TileAt) -> Pixels + 'static, draw: impl Fn(usize, TileAt, bool, &mut Window, &mut App) -> E + 'static,
) -> TileGrid {
    TileGrid { key: key.into(), n, id: Rc::new(id), look, scroll: scroll.clone(), height: Rc::new(height), draw: Rc::new(move |i, w, f, window, cx| draw(i, w, f, window, cx).into_any_element()), open: None, menu: None, name: "".into(), pad: px(0.) }
}

#[derive(IntoElement)]
pub struct TileGrid { key: ElementId, n: usize, id: TileId, look: TileLook, scroll: UniformListScrollHandle, height: Rc<dyn Fn(TileAt) -> Pixels>, draw: DrawTile, open: Option<OnTile>, menu: Option<OnMenu>, name: SharedString, pad: Pixels }

impl TileGrid {
    /// Enter and Space on a tile.
    pub fn open(mut self, f: impl Fn(usize, &mut Window, &mut App) + 'static) -> Self { self.open = Some(Rc::new(f)); self }
    /// Shift F10 and the Menu key on a tile; it is told where the tile stands
    /// on the window (`Placement::Below`).
    pub fn menu(mut self, f: impl Fn(usize, Bounds<Pixels>, &mut Window, &mut App) + 'static) -> Self { self.menu = Some(Rc::new(f)); self }
    pub fn name(mut self, n: impl Into<SharedString>) -> Self { self.name = n.into(); self }
    /// The room round the tiles, inside what scrolls (a page's 16).
    pub fn pad(mut self, p: Pixels) -> Self { self.pad = p; self }
}

/// The tile the keys are on, by its id and where that was last, and the
/// grid's focus.
struct Keys { at: usize, id: Option<SharedString>, focus: FocusHandle }

impl Keys {
    fn set(&mut self, at: usize, id: &TileId) { self.at = at; self.id = Some(id(at)); }
    /// Where its tile is among `n` now; gone, its place is the next one's.
    fn find(&mut self, n: usize, id: &TileId) -> usize {
        self.at = self.at.min(n.saturating_sub(1));
        let Some(want) = &self.id else { return self.at };
        if n > 0 && id(self.at) != *want {
            // Most often a few files came before it.
            match (1..n).flat_map(|d| [self.at + d, self.at.wrapping_sub(d)]).find(|i| *i < n && id(*i) == *want) { Some(i) => self.at = i, None => self.id = Some(id(self.at)) }
        }
        self.at
    }
}

impl RenderOnce for TileGrid {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let TileGrid { key, n, id, look, scroll, height, draw, open, menu, name, pad } = self;
        div().id(key).flex_1().size_full().min_w_0().min_h_0().child(container_query(move |s, window, cx| {
            let keys = window.use_keyed_state("keys", cx, |_, cx| Keys { at: 0, id: None, focus: cx.focus_handle().tab_stop(true).tab_index(0) });
            let c = look.cols(s.width, pad);
            let (cols, w) = (c.n, c.tile.w);
            let row_h = height(c.tile) + c.gap_y;
            let rows = n.div_ceil(cols);
            let page = ((s.height / row_h).floor() as usize).max(1);
            let focus = keys.read(cx).focus.clone();
            let at = keys.update(cx, |k, _| k.find(n, &id));
            let ring = focus.is_focused(window) && window.last_input_was_keyboard();
            let (to, keys2, id2) = (scroll.clone(), keys.clone(), id.clone());
            // A tile's place on the window, by the list's own offset.
            let place = { let scroll = scroll.clone(); move |i: usize| {
                let h = scroll.0.borrow().base_handle.clone();
                let b = h.bounds();
                Bounds::new(point(b.left() + pad + (w + c.gap_x) * (i % cols) as f32, b.top() + pad + h.offset().y + row_h * (i / cols) as f32), size(w, row_h - c.gap_y))
            } };
            let bar = crate::bar_over::bar_over_list("tiles-y", &scroll);
            div().id("grid").relative().size_full().track_focus(&focus).role(Role::Grid).aria_label(name)
                // The ring shows on a tile, not round the grid.
                .on_key_down(move |e, window, cx| {
                    let k = &e.keystroke;
                    if n == 0 || !focus.is_focused(window) { return; }
                    // A press may have moved it since this was drawn.
                    let at = keys.read(cx).at.min(n - 1);
                    if is_menu_key(k) {
                        let Some(f) = &menu else { return };
                        cx.stop_propagation();
                        if !e.is_held { f(at, place(at), window, cx); }
                        return;
                    }
                    if k.modifiers.modified() { return; }
                    if matches!(k.key.as_str(), "enter" | "space") { if let (Some(f), false) = (&open, e.is_held) { cx.stop_propagation(); f(at, window, cx); } return; }
                    let Some(next) = tile_key(&k.key, at, n, cols, page) else { return };
                    cx.stop_propagation();
                    to.scroll_to_item(next / cols, ScrollStrategy::Nearest);
                    keys.update(cx, |s, cx| { s.set(next, &id); cx.notify(); });
                })
                .child(uniform_list("rows", rows, move |range, window, cx| range.map(|r| {
                    let from = r * cols;
                    let tiles: Vec<AnyElement> = (from..(from + cols).min(n)).map(|i| {
                        let (keys, id) = (keys2.clone(), id2.clone());
                        // The keys go on from the tile that was pressed.
                        div().flex_none().w(w).h(row_h - c.gap_y).capture_any_mouse_down(move |_, _, cx| keys.update(cx, |k, _| k.set(i, &id)))
                            .child(draw(i, c.tile, ring && i == at, window, cx)).into_any_element()
                    }).collect();
                    div().flex().h(row_h).px(pad).gap(c.gap_x).children(tiles)
                }).collect::<Vec<_>>()).track_scroll(&scroll).size_full().pt(pad))
                .child(bar)
        }))
    }
}

/// How high Media's tile is at a width: its picture, 8, a name and a line.
pub fn tile_h(at: TileAt) -> Pixels { at.w + tile_gap(at.narrow) + T::TX_DESC * T::LH + T::TX_META * T::LH }

/// From the picture to its name.
fn tile_gap(narrow: bool) -> Pixels { if narrow { T::S_1 } else { T::S_2 } }

/// Media's tile (`.md-tile`): a square picture, its name and a line under it.
pub fn tile(key: impl Into<ElementId>, name: impl Into<SharedString>, sub: impl Into<Words>) -> Tile {
    Tile { key: key.into(), name: name.into(), sub: sub.into(), face: None, more: None, ring: false, narrow: false, show: Show::Live, on: None }
}

#[derive(IntoElement)]
pub struct Tile { key: ElementId, name: SharedString, sub: Words, face: Option<AnyElement>, more: Option<AnyElement>, ring: bool, narrow: bool, show: Show, on: Option<Act> }

impl Tile {
    /// The picture, filling the square (its caller's `img`, covering it).
    pub fn picture(mut self, p: impl IntoElement) -> Self { self.face = Some(div().size_full().child(p).into_any_element()); self }
    /// What has no picture: its kind's icon and its ending ("mp3").
    pub fn face(mut self, icon: Ico, ext: impl Into<SharedString>) -> Self {
        let ext: SharedString = ext.into();
        self.face = Some(div().flex().flex_col().items_center().gap(T::S_2).max_w_full().text_color(T::t3()).child(ico(icon, T::IC_EMPTY))
            .when(!ext.is_empty(), |d| d.child(div().max_w_full().truncate().font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(1.)).child(ext))).into_any_element());
        self
    }
    /// Its "…" (`RowMenu::button`).
    pub fn more(mut self, b: impl IntoElement) -> Self { self.more = Some(b.into_any_element()); self }
    /// The keys are on it (`tile_grid` says so).
    pub fn ring(mut self, on: bool) -> Self { self.ring = on; self }
    /// In a narrow grid (`TileAt::narrow`): its name nearer the picture.
    pub fn narrow(mut self, on: bool) -> Self { self.narrow = on; self }
    pub fn show(mut self, s: Show) -> Self { self.show = s; self }
    pub fn on(mut self, f: Act) -> Self { self.on = Some(f); self }
}

impl RenderOnce for Tile {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let Tile { key, name, sub, face, more, ring, narrow, show, on } = self;
        let ground = T::bg0();
        div().flex().flex_col().w_full().min_w_0().gap(tile_gap(narrow))
            .child(div().id(key).relative().flex().items_center().justify_center().w_full().aspect_square().overflow_hidden().border_1().border_color(T::line()).rounded(T::R_CTL).bg(ground).text_color(T::t3())
                .role(Role::Button).aria_label(name.clone())
                .when(matches!(show, Show::Hover | Show::Press), |d| d.border_color(T::line_2()))
                .when(ring || show == Show::Focus, |mut d| { let s = std::mem::take(d.style()); *d.style() = ring_on(s, ground); d })
                .children(face)
                .when_some(on, |d, on| d.cursor_pointer().hover(|s| s.border_color(T::line_2())).on_click(move |_, w, cx| on(w, cx))))
            .child(div().flex().items_start().min_w_0().gap(T::S_1)
                .child(div().flex_1().min_w_0()
                    .child(whole_tip(one_line(div(), T::TX_DESC), "name", name.clone()).text_color(T::t1()).child(crate::find::mark(name.clone())).child(name))
                    .child(one_line(div(), T::TX_META).text_color(T::t3()).child(sub.el(None))))
                .children(more.map(|m| div().flex_none().mt(-T::S_05).mr(-T::S_1).child(m))))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use std::cell::RefCell;

    #[test]
    fn as_many_columns_as_fit() {
        let of = |l: TileLook, w: f32, pad: f32| { let c = l.cols(px(w), px(pad)); (c.n, c.tile.w, c.gap_x, c.tile.narrow) };
        let m = TileLook::media();
        assert_eq!(of(m, 676., 0.), (4, px(160.), px(12.), false));
        assert_eq!((of(m, 675., 0.).0, of(m, 708., 16.).0), (3, 4));
        // Three across, 8 apart, where the grid with its room is 560 or less.
        assert_eq!(of(m, 560., 16.), (3, px((528. - 16.) / 3.), px(8.), true));
        assert!(!of(m, 561., 16.).3);
        let b = TileLook::wide();
        assert_eq!(of(b, 3000., 0.), (3, px((1320. - 32.) / 3.), px(16.), false));
        assert_eq!((of(b, 616., 0.).0, of(b, 615., 0.).0), (2, 1));
    }

    #[test]
    fn the_keys_go_over_the_tiles() {
        // 10 tiles, four a row: 0-3, 4-7, 8-9.
        let k = |key, at| tile_key(key, at, 10, 4, 2).unwrap();
        assert_eq!((k("left", 0), k("right", 9), k("right", 3)), (0, 9, 4));
        assert_eq!((k("up", 2), k("up", 6), k("down", 1), k("down", 7), k("down", 8)), (2, 2, 5, 9, 8));
        assert_eq!((k("home", 7), k("end", 0)), (0, 9));
        assert_eq!((k("pagedown", 1), k("pagedown", 3), k("pageup", 9), k("pageup", 5)), (9, 9, 1, 1));
        assert_eq!((tile_key("x", 0, 10, 4, 2), tile_key("left", 0, 0, 4, 2)), (None, None));
    }

    type Seen<T> = Rc<RefCell<Vec<T>>>;
    /// A grid of two across; the files are numbered down from `top`.
    #[derive(Default)]
    struct Grid { top: usize, made: Seen<usize>, opened: Seen<String>, menus: Seen<(usize, Bounds<Pixels>)>, scroll: UniformListScrollHandle }
    impl Render for Grid {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let (made, opened, menus, top) = (self.made.clone(), self.opened.clone(), self.menus.clone(), self.top);
            let look = TileLook { narrow: None, ..TileLook::media() };
            div().w(px(332.)).h(px(500.)).child(tile_grid("g", self.top + 1, move |i| format!("f{}", top - i).into(), look, &self.scroll, |_| px(200.), move |i, _, _, _, _| { made.borrow_mut().push(i); div().size_full() })
                .open(move |i, _, _| opened.borrow_mut().push(format!("f{}", top - i))).menu(move |i, b, _, _| menus.borrow_mut().push((i, b))))
        }
    }

    #[gpui::test]
    fn only_the_rows_on_the_screen_are_made(cx: &mut TestAppContext) {
        let (v, cx) = cx.add_window_view(|_, _| Grid { top: 999, ..Default::default() });
        let (made, opened) = v.read_with(cx, |v, _| (v.made.clone(), v.opened.clone()));
        cx.run_until_parked();
        assert!(made.borrow().iter().max().unwrap() < &8, "{:?}", made.borrow());
        cx.simulate_click(point(px(5.), px(5.)), Modifiers::default());
        cx.simulate_keystrokes("end enter");
        cx.run_until_parked();
        assert_eq!(*opened.borrow(), vec!["f0"]);
        made.borrow_mut().clear();
        v.update(cx, |_, cx| cx.notify());
        cx.run_until_parked();
        assert!(made.borrow().contains(&999) && made.borrow().iter().filter(|i| **i > 7).min().unwrap() > &980, "{:?}", made.borrow());
    }

    #[gpui::test]
    fn the_keys_go_on_from_the_tile_pressed_and_stay_on_it(cx: &mut TestAppContext) {
        let (v, cx) = cx.add_window_view(|_, _| Grid { top: 19, ..Default::default() });
        let opened = v.read_with(cx, |v, _| v.opened.clone());
        // The second row's second tile: 2 rows of 216, two across at 172.
        cx.simulate_click(point(px(200.), px(230.)), Modifiers::default());
        cx.simulate_keystrokes("enter left enter");
        assert_eq!(opened.take(), vec!["f16", "f17"]);
        // Three new files at the front: the keys are still on f17.
        v.update(cx, |v, cx| { v.top += 3; cx.notify(); });
        cx.run_until_parked();
        cx.simulate_keystrokes("enter");
        assert_eq!(opened.take(), vec!["f17"]);
        // The menu is told where that tile stands.
        cx.simulate_keystrokes("shift-f10");
        v.read_with(cx, |v, _| assert_eq!(*v.menus.borrow(), vec![(5, Bounds::new(point(px(172.), px(432.)), size(px(160.), px(200.))))]));
    }
}
