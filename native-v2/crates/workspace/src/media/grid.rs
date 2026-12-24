//! What stands under the bar: the tiles, or why there are none. Only the rows
//! on the screen are made, and each tile is a view of its own that is drawn
//! again when its own item or picture changes, not when another's does.

use super::*;
use std::collections::{HashMap, HashSet};

/// Where the tiles on the screen stand and which have their picture: the driver's.
#[derive(Default)]
pub struct Drawn { pub at: HashMap<String, Bounds<Pixels>>, pub pics: HashSet<String> }

/// Whose tile it is.
#[derive(Clone)]
pub enum Whose { View(WeakEntity<MediaView>), Strip(WeakEntity<Strip>) }

/// A tile, or a strip's square.
pub struct TileView { pub it: Value, whose: Whose, all: bool, ring: bool, narrow: bool, drawn: Rc<RefCell<Drawn>> }

/// Kept by what draws it, for as long as it is on the screen; its own changes
/// are not the drawer's (a keyed state that changes draws its place again).
struct Held(Entity<TileView>);

/// The tiles on the screen, to hand each its new item.
#[derive(Clone, Default)]
pub struct Tiles { by: Rc<RefCell<HashMap<String, WeakEntity<TileView>>>>, pub drawn: Rc<RefCell<Drawn>> }

impl Tiles {
    /// The view of `it`'s tile where it is drawn now.
    pub fn view(&self, it: &Value, whose: Whose, all: bool, ring: bool, narrow: bool, window: &mut Window, cx: &mut App) -> Entity<TileView> {
        // A tile with the ring, and one in a narrow grid, are others: what changes with the frame is never told to a view while it is drawn.
        let key = format!("{}:{}{}", s(it, "id"), ring as u8, narrow as u8);
        let k = window.use_keyed_state(SharedString::from(key.clone()), cx, |_, cx| Held(cx.new(|_| TileView { it: it.clone(), whose, all, ring, narrow, drawn: self.drawn.clone() })));
        let v = k.read(cx).0.clone();
        self.by.borrow_mut().insert(key, v.downgrade());
        v
    }

    /// The list is another: those that differ are drawn again, the others are not.
    pub fn put(&self, items: &[Value], all: bool, cx: &mut App) {
        let mut by = self.by.borrow_mut();
        by.retain(|_, v| v.upgrade().is_some());
        if by.is_empty() { return; }
        let new: HashMap<&str, &Value> = items.iter().filter_map(|i| Some((i.get("id")?.as_str()?, i))).collect();
        for v in by.values().filter_map(|v| v.upgrade()) {
            v.update(cx, |t, cx| {
                let Some(it) = new.get(s(&t.it, "id").as_str()) else { return };
                if t.it != **it || t.all != all { (t.it, t.all) = ((*it).clone(), all); cx.notify(); }
            });
        }
    }
}

pub fn kind_icon(kind: &str) -> Ico { match kind { "video" => Ico::Film, "audio" => Ico::Music, "pdf" => Ico::FileText, "image" => Ico::Image, _ => Ico::File } }

/// The widest a tile gets with four across, as three then become four: a picture is made for it.
const PIC_SIDE: Pixels = px(230.);
/// A picture's corners, inside its square's line (a box cuts what is in it straight).
const PIC_R: Pixels = px(7.);
/// A strip's square and what is in it (`.md-strip__t`).
pub const SQUARE: Pixels = px(56.);
const SQUARE_ICON: Pixels = px(16.);
const SQUARE_TX: Pixels = px(11.);

impl TileView {
    /// Its picture, asked for by being drawn.
    fn face(&self, side: Pixels, window: &Window, cx: &mut Context<Self>) -> Option<Option<Arc<RenderImage>>> {
        if s(&self.it, "kind") != "image" { return None; }
        let id = s(&self.it, "id");
        let f = pics::pic(&id, &ext_of(&self.it), (f32::from(side) * window.scale_factor()).ceil() as u32, cx.entity_id(), cx);
        match f { pics::Face::Here(p) => { self.drawn.borrow_mut().pics.insert(id); Some(Some(p)) } pics::Face::Wait => Some(None), pics::Face::None => None }
    }

    fn square(&self, window: &Window, cx: &mut Context<Self>) -> AnyElement {
        let (name, id, whose) = (name_of(&self.it), s(&self.it, "id"), self.whose.clone());
        let d = div().id("square").relative().flex().flex_none().items_center().justify_center().size(SQUARE).overflow_hidden().border_1().border_color(T::line()).rounded(T::R_CTL).bg(T::bg0()).text_color(T::t3())
            .role(Role::Button).aria_label(format!("Open {name}")).tab_index(0).cursor_pointer().hover(|s| s.border_color(T::line_2())).focus_visible(|s| s.border_color(T::accent()))
            .on_click(move |_, _, cx| whose.open(&id, cx));
        let ext = ext_of(&self.it);
        w::tip(match self.face(SQUARE, window, cx) {
            Some(p) => d.children(p.map(|p| img(p).size_full().rounded(PIC_R).object_fit(ObjectFit::Cover))),
            None => d.child(div().flex().flex_col().items_center().gap(T::S_1).max_w_full().child(w::ico(kind_icon(&s(&self.it, "kind")), SQUARE_ICON))
                .when(!ext.is_empty(), |d| d.child(div().max_w_full().truncate().font_family(T::MONO_DS).text_size(SQUARE_TX).line_height(relative(1.)).child(ext)))),
        }, name).into_any_element()
    }
}

impl Whose {
    fn open(&self, id: &str, cx: &mut App) {
        let (me, id) = (self.clone(), id.to_string());
        cx.defer(move |cx| match me { Whose::View(v) => { let _ = v.update(cx, |m, cx| m.open(&id, cx)); } Whose::Strip(v) => { let _ = v.update(cx, |m, cx| m.open(&id, cx)); } });
    }
}

impl Render for TileView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("media-tile");
        let view = match &self.whose { Whose::Strip(_) => return self.square(window, cx), Whose::View(v) => v.clone() };
        let (id, name, path) = (s(&self.it, "id"), name_of(&self.it), s(&self.it, "path"));
        let size = size_of(&self.it).map(crundi_core::files::size).unwrap_or_default();
        let sub = w::mono(&size);
        let sub = if self.all { let p = [s(&self.it, "projectName"), s(&self.it, "project")].into_iter().find(|p| !p.is_empty()).unwrap_or_else(|| "No project".into()); sub.text(format!("{}{p}", if size.is_empty() { "" } else { " \u{b7} " })) } else { sub };
        let menu = menu_of(&self.it, &view);
        let whose = self.whose.clone();
        let tile = w::tile("picture", name.clone(), sub).ring(self.ring).narrow(self.narrow).more(menu.button(window, cx)).on({ let id = id.clone(); w::act(move |_, cx| whose.open(&id, cx)) });
        let tile = match self.face(PIC_SIDE, window, cx) {
            Some(Some(p)) => tile.picture(img(p).size_full().rounded(PIC_R).object_fit(ObjectFit::Cover)),
            // Its square is empty until it comes.
            Some(None) => tile,
            None => tile.face(kind_icon(&s(&self.it, "kind")), ext_of(&self.it)),
        };
        let row = div().id("tile").size_full();
        // Dragged onto a chat or a terminal it puts in the file's path.
        let row = if path.is_empty() { row } else { w::drag_ref(row, "media", &path, name) };
        let at = self.drawn.clone();
        menu.on(row, window, cx).child(tile).child(canvas(move |b, _, _| { at.borrow_mut().at.insert(id.clone(), b); }, |_, _, _, _| {}).absolute().inset_0()).into_any_element()
    }
}

/// A tile's menu: its "…", a right click, the menu's keys.
pub fn menu_of(it: &Value, view: &WeakEntity<MediaView>) -> w::RowMenu {
    let (it2, id, view) = (it.clone(), s(it, "id"), view.clone());
    w::row_menu("tile-menu", name_of(it), move |_| rows(&it2), move |pick, window, cx| {
        let Some(v) = view.upgrade() else { return };
        v.update(cx, |m, cx| match pick.as_str() { "download" => m.get(&id, cx), "copy" => m.copy(&id, cx), "go" => m.jump(&id, window, cx), "delete" => m.delete(&id, window, cx), _ => {} });
    })
}

pub fn rows(it: &Value) -> Vec<w::MenuRow> {
    let mut rows = vec![w::MenuRow::item("download", "Download").icon(IconName::Download)];
    if !s(it, "path").is_empty() { rows.push(w::MenuRow::item("copy", "Copy path").icon(IconName::Copy)); }
    if let Some(l) = link_of(it) { let r = w::MenuRow::item("go", l.go()).icon(l.menu_icon()); rows.push(if l.gone { w::cannot(r, l.text.clone()) } else { r }); }
    rows.push(w::MenuRow::item("delete", "Delete").icon(IconName::Trash).danger().sep());
    rows
}

impl MediaView {
    pub(super) fn body(&self, cx: &mut Context<Self>) -> AnyElement {
        let notices = self.notices(cx);
        let n = notices.len();
        let notices = (n > 0).then(|| div().flex().flex_col().flex_none().gap(T::S_2).children(notices));
        if !self.shown.is_empty() {
            let (shown, tiles, whose, all) = (self.shown.clone(), self.tiles.clone(), Whose::View(cx.entity().downgrade()), self.all());
            let (ids, open, menus) = (shown.clone(), whose.clone(), (shown.clone(), cx.entity().downgrade()));
            let open_ids = shown.clone();
            let grid = w::tile_grid("media-grid", shown.len(), move |i| s(&ids[i], "id").into(), w::TileLook::media(), &self.grid, w::tile_h, move |i, at, ring, window, cx| {
                tiles.view(&shown[i], whose.clone(), all, ring, at.narrow, window, cx).cached(StyleRefinement::default().size_full())
            }).open(move |i, _, cx| if let Some(it) = open_ids.get(i) { open.open(&s(it, "id"), cx) })
              .menu(move |i, b, _, cx| if let Some(it) = menus.0.get(i) { menu_of(it, &menus.1).open(w::Placement::Below(b), true, cx) })
              .name("Media").pad(T::S_4);
            // While a tile is dragged near its edges, the grid scrolls.
            let grid = w::edge_scroll::<w::RefDrag>(div().id("media-body"), w::Scroller::Uniform(self.grid.clone()), false, true, cx.entity_id()).relative().flex_1().min_h_0().child(grid);
            return div().flex_1().min_h_0().flex().flex_col()
                // (12 from the last notice to the tiles, whose own room is 16.)
                .children(notices.map(|d| d.px(T::S_4).pt(T::S_4).mb(-T::S_1))).child(grid).into_any_element();
        }
        let st = self.store.read(cx);
        let state: Option<AnyElement> = match (&st.items, &st.err) {
            (None, Some(e)) => Some(w::not_loaded("media-not-loaded", "the media", e, Some(self.retry())).name("media").icon(Ico::Images).into_any_element()),
            (None, None) => st.slow.then(|| w::spinner(T::SPINNER).into_any_element()),
            (Some(i), _) if i.is_empty() => {
                let e = if self.target.is_some() { w::empty_state("Nothing attached here yet").icon(Ico::Paperclip).body("Upload files, or drop them here, to attach them.") }
                    else { w::empty_state(if self.all() { "No media yet" } else { "No media in this project yet" }).icon(Ico::Images).body("Upload files, or drop them here. Pictures put on a card or an idea show here too.") };
                Some(e.action(w::button("media-first", "Upload").icon(IconName::Upload).on_click(cx.listener(|m, _, _, cx| m.upload(cx)))).into_any_element())
            }
            _ if !self.q.is_empty() => Some(w::empty_state(format!("Nothing matches \u{201c}{}\u{201d}", self.q)).icon(Ico::Search).into_any_element()),
            _ => Some(w::empty_state(none_left(&self.kind, &self.link)).icon(match self.kind.as_str() { "image" => Ico::Image, "video" => Ico::Film, "audio" => Ico::Music, _ => Ico::Images }).into_any_element()),
        };
        div().id("media-body").flex_1().min_h_0().overflow_y_scroll().child(div().flex().flex_col().min_h_full().gap(T::S_3).p(T::S_4).children(notices)
            .child(div().flex().flex_1().items_center().justify_center().min_h(STATE_H).children(state))).into_any_element()
    }

    /// Files held over it: where they would go.
    pub(super) fn drop_words(&self, cx: &App) -> String { if self.target.is_some() { "Drop to attach here".into() } else { format!("Drop to upload{}", self.place_words(cx)) } }

    pub(super) fn drop_box(&self, group: &SharedString, cx: &App) -> impl IntoElement {
        div().id("media-drop").absolute().inset(T::S_2).flex().flex_col().items_center().justify_center().gap(T::S_2).border_1().border_dashed().border_color(T::line_2()).rounded(T::R_CARD).bg(T::bg1())
            .text_size(T::TX).line_height(relative(T::LH)).text_color(T::t2()).text_align(TextAlign::Center)
            .invisible().group_drag_over::<ExternalPaths>(group.clone(), |s| s.visible()).drag_over::<ExternalPaths>(|s, _, _, _| s.visible())
            .child(div().flex().text_color(T::t3()).child(w::ico(Ico::Upload, T::IC_EMPTY))).child(self.drop_words(cx))
    }
}

/// The room of a state without tiles (`.md-state`).
const STATE_H: Pixels = px(240.);
