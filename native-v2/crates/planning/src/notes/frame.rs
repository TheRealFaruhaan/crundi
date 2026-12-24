//! The Notes tab's frame: the list of pages and the page beside it where both
//! have room (`w::cols`), else one at a time; and the page's bar.
//!
//! The frame is a layout over three cached leaves (the list, the page's bar,
//! the page). It keeps its own copy of the little it lays out by (`follow`) and
//! is told by the store when that changes, never by every change of a page.

use super::{list_view::SideView, place_view::PlaceView, sizes, store::*};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::*;

/// The tab's view, over its cached list, bar and page.
pub(crate) fn tab_view(window: &mut Window, cx: &mut App) -> Entity<TabView> {
    let st = store(cx);
    let place = super::place_view::place_view("", "", window, cx);
    let side = match st.read(cx).side.clone() { Some(s) => s, None => { let s = cx.new(|cx| SideView::new(st.clone(), window, cx)); st.update(cx, |x, _| x.side = Some(s.clone())); s } };
    let bar = match st.read(cx).bar.clone() { Some(b) => b, None => { let b = cx.new(|_| PageBar { store: st.clone() }); st.update(cx, |x, _| x.bar = Some(b.clone())); b } };
    let (project, open) = { let s = st.read(cx); (s.tab_project, s.tab.page_open) };
    let v = cx.new(|_| TabView { place, side, bar, project, open, scroll: ScrollHandle::new() });
    let weak = v.downgrade();
    st.update(cx, |s, _| { s.frames.retain(|f| f.upgrade().is_some()); s.frames.push(weak); });
    v
}

pub(crate) struct TabView {
    place: Entity<PlaceView>,
    side: Entity<SideView>,
    bar: Entity<PageBar>,
    project: bool,
    open: bool,
    /// (The list scrolls itself: `w::cols` asks for one.)
    scroll: ScrollHandle,
}

impl TabView {
    /// The store changed what is laid out here, perhaps.
    pub(super) fn follow(&mut self, cx: &mut Context<Self>) {
        let now = { let s = store(cx); let s = s.read(cx); (s.tab_project, s.tab.page_open) };
        if now != (self.project, self.open) { (self.project, self.open) = now; cx.notify(); }
    }
}

impl Render for TabView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("notes-tab");
        let root = div().relative().size_full().flex().flex_col().bg(T::bg0()).font_family(T::SANS).text_color(T::t1());
        if !self.project {
            return root.child(w::empty_state("Choose a project to see its notes").icon(Ico::FileText));
        }
        let full = || StyleRefinement::default().size_full();
        let (side, bar, place) = (self.side.clone(), self.bar.clone(), self.place.clone());
        let row = side.read(cx).current_row(cx);
        let cols = w::cols("notes-cols", self.open, &self.scroll,
            move |_, _, _| side.clone().cached(full()),
            move |both, _, _| {
                let page = w::view_page("notes-page")
                    .bar(bar.clone().cached(StyleRefinement::default().w_full().flex_none().h(T::H_ROW)))
                    .body(div().flex_1().min_h_0().child(place.clone().cached(full())))
                    .alone(!both);
                if both { page } else { page.back(|_, cx| super::list::set_open(false, cx)) }
            }).list_scrolls();
        root.child(canvas(|b, _, cx| {
                // Two side by side, or one at a time; the bar with the text size or without.
                let (wide, small) = (w::cols_beside(b.size.width), f32::from(b.size.width) <= sizes::BAR_SMALL);
                if rd(cx, |s| (s.tab.wide, s.tab.small) != (wide, small)) { cx.defer(move |cx| super::list::set_shape(wide, small, cx)); }
            }, |_, _, _, _| {}).absolute().size_full())
            .child(match row { Some(r) => cols.back_to(&r), None => cols })
    }
}

/// The page's bar (a cached leaf): its title, whether it is saved, the text
/// size, and what can be done with the page.
pub(crate) struct PageBar { store: Entity<S> }

impl Render for PageBar {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("notes-bar");
        let s = self.store.read(cx);
        let (wide, small) = (s.tab.wide, s.tab.small);
        let page = idx(s, "").and_then(|i| s.places[i].ed.as_ref()).map(|e| (named(&e.title), e.save_state == "err", e.save_text.clone(), e.loaded));
        let title = match (&page, s.tab.current.as_ref()) {
            (Some((_, _, _, false)), Some(id)) => s.tab.pages.iter().find(|p| s_id(p) == *id).map(|p| jstr(p, "title")).map(|t| named(&t)).unwrap_or_else(|| "Untitled".into()),
            (Some((t, ..)), _) => t.clone(),
            _ => "Notes".into(),
        };
        let mut bar = w::page_bar().gap(T::S_2);
        if !wide { bar = bar.child(w::icon_button("nt-back", IconName::ArrowLeft, "Back to the pages").on_click(|_, _, cx| super::list::set_open(false, cx))); }
        bar = bar.child(w::crumbs("nt-crumb", None, vec![w::crumb_here(title.clone())])).child(w::bar_space());
        let Some((_, bad, said, _)) = page else { return bar };
        bar = bar.child(div().id("nt-state").role(Role::Status).flex_none().text_size(T::TX_META).line_height(relative(T::LH)).whitespace_nowrap().text_color(if bad { T::bad() } else { T::t3() }).child(said));
        if !small {
            bar = bar.child(div().flex().flex_none()
                .child(w::ico_button("nt-smaller", Ico::ZoomOut, "Smaller text (all notes)").on_click(|_, _, cx| set_font(-1, cx)))
                .child(w::ico_button("nt-larger", Ico::ZoomIn, "Larger text (all notes)").on_click(|_, _, cx| set_font(1, cx))));
        }
        let anchor = w::Anchor::of("nt-more-at", window, cx);
        let at = anchor.clone();
        bar.child(div().relative().flex_none().child(anchor.measure())
            .child(w::icon_button("nt-more", IconName::Ellipsis, "More for this page").on_click(move |e, _, cx| super::menus::page_menu(w::Placement::BelowEnd(at.bounds()), e.is_keyboard(), cx))))
    }
}
