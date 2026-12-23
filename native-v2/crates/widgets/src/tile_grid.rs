//! Tiles in columns as many as fit (Media's `.md-grid`, the browsers'
//! `.br-grid`): by the grid's own width, only the rows on the screen made
//! (`uniform_list`). The grid is one stop of Tab; the arrows, Home, End,
//! Page Up and Page Down go over the tiles, Enter and Space open one, and
//! the menu's keys open its menu. `tile` is Media's tile.

use crate::{part::{ico, one_line, ring_on, Act, Show, Words}, row_menu::is_menu_key, sizes::*};
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

/// How a grid lays its tiles out.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct TileLook { pub min: Pixels, pub gap_x: Pixels, pub gap_y: Pixels, pub most: usize, pub max_w: Option<Pixels> }

impl TileLook {
    /// Media: 160 at least, 12 between, 16 from row to row.
    pub fn media() -> Self { TileLook { min: TILE_MIN, gap_x: T::S_3, gap_y: T::S_4, most: usize::MAX, max_w: None } }
    /// Browsers: 300 at least, three in a row at most, 16 apart, 1320 wide at most.
    pub fn wide() -> Self { TileLook { min: TILE_WIDE_MIN, gap_x: T::S_4, gap_y: T::S_4, most: TILE_WIDE_COLS, max_w: Some(TILE_WIDE_MAX_W) } }
    /// How many columns a width holds, and how wide each is.
    pub fn cols(&self, width: Pixels) -> (usize, Pixels) {
        let w = self.max_w.map_or(width, |m| width.min(m));
        let n = (((w + self.gap_x) / (self.min + self.gap_x)).floor() as usize).clamp(1, self.most);
        (n, ((w - self.gap_x * (n - 1) as f32) / n as f32).max(px(0.)))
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

type DrawTile = Rc<dyn Fn(usize, Pixels, bool, &mut Window, &mut App) -> AnyElement>;
type OnTile = Rc<dyn Fn(usize, &mut Window, &mut App)>;

/// `n` tiles, each as high as `height` says for its width; `draw(ix, width,
/// ring)` makes one, `ring` while the keys are on it.
pub fn tile_grid<E: IntoElement>(
    key: impl Into<ElementId>, n: usize, look: TileLook, scroll: &UniformListScrollHandle,
    height: impl Fn(Pixels) -> Pixels + 'static, draw: impl Fn(usize, Pixels, bool, &mut Window, &mut App) -> E + 'static,
) -> TileGrid {
    TileGrid { key: key.into(), n, look, scroll: scroll.clone(), height: Rc::new(height), draw: Rc::new(move |i, w, f, window, cx| draw(i, w, f, window, cx).into_any_element()), open: None, menu: None, name: "".into(), pad: px(0.) }
}

#[derive(IntoElement)]
pub struct TileGrid { key: ElementId, n: usize, look: TileLook, scroll: UniformListScrollHandle, height: Rc<dyn Fn(Pixels) -> Pixels>, draw: DrawTile, open: Option<OnTile>, menu: Option<OnTile>, name: SharedString, pad: Pixels }

impl TileGrid {
    /// Enter and Space on a tile.
    pub fn open(mut self, f: impl Fn(usize, &mut Window, &mut App) + 'static) -> Self { self.open = Some(Rc::new(f)); self }
    /// Shift F10 and the Menu key on a tile.
    pub fn menu(mut self, f: impl Fn(usize, &mut Window, &mut App) + 'static) -> Self { self.menu = Some(Rc::new(f)); self }
    pub fn name(mut self, n: impl Into<SharedString>) -> Self { self.name = n.into(); self }
    /// The room round the tiles, inside what scrolls (a page's 16).
    pub fn pad(mut self, p: Pixels) -> Self { self.pad = p; self }
}

/// The tile the keys are on, and the grid's focus.
struct Keys { at: usize, focus: FocusHandle }

impl RenderOnce for TileGrid {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let TileGrid { key, n, look, scroll, height, draw, open, menu, name, pad } = self;
        div().id(key).flex_1().size_full().min_w_0().min_h_0().child(container_query(move |s, window, cx| {
            let keys = window.use_keyed_state("keys", cx, |_, cx| Keys { at: 0, focus: cx.focus_handle() });
            let (cols, w) = look.cols(s.width - pad * 2.);
            let row_h = height(w) + look.gap_y;
            let rows = n.div_ceil(cols);
            let page = ((s.height / row_h).floor() as usize).max(1);
            let focus = keys.read(cx).focus.clone();
            let at = keys.read(cx).at.min(n.saturating_sub(1));
            let ring = focus.is_focused(window) && window.last_input_was_keyboard();
            let to = scroll.clone();
            div().id("grid").size_full().track_focus(&focus).tab_index(0).role(Role::Grid).aria_label(name)
                // The ring shows on a tile, not round the grid.
                .on_key_down(move |e, window, cx| {
                    let k = &e.keystroke;
                    if n == 0 || !focus.is_focused(window) { return; }
                    if is_menu_key(k) { if let Some(f) = &menu { cx.stop_propagation(); f(at, window, cx); } return; }
                    if k.modifiers.modified() { return; }
                    if matches!(k.key.as_str(), "enter" | "space") { if let (Some(f), false) = (&open, e.is_held) { cx.stop_propagation(); f(at, window, cx); } return; }
                    let Some(next) = tile_key(&k.key, at, n, cols, page) else { return };
                    cx.stop_propagation();
                    to.scroll_to_item(next / cols, ScrollStrategy::Nearest);
                    keys.update(cx, |s, cx| { s.at = next; cx.notify(); });
                })
                .child(uniform_list("rows", rows, move |range, window, cx| range.map(|r| {
                    let from = r * cols;
                    let tiles: Vec<AnyElement> = (from..(from + cols).min(n)).map(|i| div().flex_none().w(w).h(row_h - look.gap_y).child(draw(i, w, ring && i == at, window, cx)).into_any_element()).collect();
                    div().flex().h(row_h).px(pad).gap(look.gap_x).children(tiles)
                }).collect::<Vec<_>>()).track_scroll(&scroll).size_full().pt(pad))
        }))
    }
}

/// How high Media's tile is at a width: its picture, 8, a name and a line.
pub fn tile_h(w: Pixels) -> Pixels { w + T::S_2 + T::TX_DESC * T::LH + T::TX_META * T::LH }

/// Media's tile (`.md-tile`): a square picture, its name and a line under it.
pub fn tile(key: impl Into<ElementId>, name: impl Into<SharedString>, sub: impl Into<Words>) -> Tile {
    Tile { key: key.into(), name: name.into(), sub: sub.into(), face: None, more: None, ring: false, show: Show::Live, on: None }
}

#[derive(IntoElement)]
pub struct Tile { key: ElementId, name: SharedString, sub: Words, face: Option<AnyElement>, more: Option<AnyElement>, ring: bool, show: Show, on: Option<Act> }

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
    pub fn show(mut self, s: Show) -> Self { self.show = s; self }
    pub fn on(mut self, f: Act) -> Self { self.on = Some(f); self }
}

impl RenderOnce for Tile {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let Tile { key, name, sub, face, more, ring, show, on } = self;
        let ground = T::bg0();
        div().flex().flex_col().w_full().min_w_0().gap(T::S_2)
            .child(div().id(key).relative().flex().items_center().justify_center().w_full().aspect_square().overflow_hidden().border_1().border_color(T::line()).rounded(T::R_CTL).bg(ground).text_color(T::t3())
                .role(Role::Button).aria_label(name.clone())
                .when(matches!(show, Show::Hover | Show::Press), |d| d.border_color(T::line_2()))
                .when(ring || show == Show::Focus, |mut d| { let s = std::mem::take(d.style()); *d.style() = ring_on(s, ground); d })
                .children(face)
                .when_some(on, |d, on| d.cursor_pointer().hover(|s| s.border_color(T::line_2())).on_click(move |_, w, cx| on(w, cx))))
            .child(div().flex().items_start().min_w_0().gap(T::S_1)
                .child(div().flex_1().min_w_0()
                    .child(one_line(div(), T::TX_DESC).text_color(T::t1()).child(crate::find::mark(name.clone())).child(name))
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
        let m = TileLook::media();
        assert_eq!(m.cols(px(332.)), (2, px(160.)));
        assert_eq!(m.cols(px(331.)).0, 1);
        assert_eq!(m.cols(px(40.)), (1, px(40.)));
        let b = TileLook::wide();
        assert_eq!(b.cols(px(3000.)), (3, px((1320. - 32.) / 3.)));
        assert_eq!((b.cols(px(616.)).0, b.cols(px(615.)).0), (2, 1));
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

    struct Grid { made: Rc<RefCell<Vec<usize>>>, opened: Rc<RefCell<Vec<usize>>>, scroll: UniformListScrollHandle }
    impl Render for Grid {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let (made, opened) = (self.made.clone(), self.opened.clone());
            div().w(px(332.)).h(px(500.)).child(tile_grid("g", 1000, TileLook::media(), &self.scroll, |_| px(200.), move |i, _, _, _, _| { made.borrow_mut().push(i); div() }).open(move |i, _, _| opened.borrow_mut().push(i)))
        }
    }

    #[gpui::test]
    fn only_the_rows_on_the_screen_are_made(cx: &mut TestAppContext) {
        let (made, opened): (Rc<RefCell<Vec<usize>>>, Rc<RefCell<Vec<usize>>>) = Default::default();
        let (v, cx) = cx.add_window_view(|_, _| Grid { made: made.clone(), opened: opened.clone(), scroll: Default::default() });
        cx.run_until_parked();
        assert!(made.borrow().iter().max().unwrap() < &8, "{:?}", made.borrow());
        cx.simulate_click(point(px(5.), px(5.)), Modifiers::default());
        cx.simulate_keystrokes("end enter");
        cx.run_until_parked();
        assert_eq!(*opened.borrow(), vec![999]);
        made.borrow_mut().clear();
        v.update(cx, |_, cx| cx.notify());
        cx.run_until_parked();
        assert!(made.borrow().contains(&999) && made.borrow().iter().filter(|i| **i > 7).min().unwrap() > &980, "{:?}", made.borrow());
    }
}
