//! The bar over the map (MM1 to MM5) and what it does: the filter, the
//! projects, Show finished, the map's media, the zoom, the shortcuts, Add
//! idea. It folds by the view's own width, as the web's container queries.

use super::{sizes::*, *};
use crundi_core::driver::rendered;
use crundi_theme::{Ico, T};
use crundi_widgets::{self as w, IconName, Kind};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::button::Button;

pub(super) fn act(at: &At, a: &str, id: &str, window: &mut Window, cx: &mut App) {
    match a {
        "add-root" => start_draft(at, None, None, window, cx),
        "media" => crate::media::open("Media \u{b7} Mindmap", crate::media::Scope::kind("mindmap"), None, None, cx),
        "help" => open_help(window, cx),
        "toggle" => fold(at, id, window, cx),
        "retry" => retry(id, cx),
        "ghost" => start_draft(at, Some(id.to_string()), None, window, cx),
        "zoom-in" => zoom_step(at, true, cx),
        "zoom-out" => zoom_step(at, false, cx),
        "fit" => fit(at, cx),
        // A project out of view, or back in it; the finished ones.
        "project" => hide(at, |h| if !h.projects.remove(id) { h.projects.insert(id.to_string()); }, window, cx),
        "projects-all" => hide(at, |h| h.projects.clear(), window, cx),
        "finished" => hide(at, |h| h.finished = !h.finished, window, cx),
        "show-all" => hide(at, |h| *h = Default::default(), window, cx),
        _ => {}
    }
}

fn hide(at: &At, f: impl FnOnce(&mut tree::Hide), window: &mut Window, cx: &mut App) {
    with(at, cx, |s| f(&mut s.m.hide));
    render(at, window, cx);
}

/// The filter: starting one opens every folded idea (so matches show);
/// clearing it folds them back as they were.
pub(super) fn set_query(at: &At, q: &str, window: &mut Window, cx: &mut App) {
    let search = with(at, cx, |s| {
        let m = &mut *s.m;
        let (had, has) = (!m.query.trim().is_empty(), !q.trim().is_empty());
        m.query = q.to_string();
        if has && !had { m.saved_collapsed = Some(std::mem::take(&mut m.collapsed)); }
        else if !has && had { if let Some(c) = m.saved_collapsed.take() { m.collapsed.extend(c); } }
        m.ui.search.clone()
    });
    if search.read(cx).value().as_ref() != q { search.update(cx, |s, cx| s.set_value(q, window, cx)); }
    render(at, window, cx);
}

/// What is folded at a width: "N ideas hidden" in the bar (else on a line
/// under it); Show finished, Media, the zoom and the shortcuts in it (else in
/// "…"); the projects by their words (else an icon).
pub(super) fn folds(width: Pixels) -> (bool, bool, bool) { (width >= HIDDEN_IN_BAR, width >= WIDE, width >= PROJECTS_WORDS) }

/// "All projects", or "2 of 3 projects".
pub(super) fn projects_words(list: &[Project]) -> String {
    let off = list.iter().filter(|p| p.off).count();
    if off == 0 { "All projects".into() } else { format!("{} of {} projects", list.len() - off, list.len()) }
}

/// "3 ideas", "None found"; none without words in the filter.
pub(super) fn found_words(m: &M) -> Option<String> { (!m.query.trim().is_empty()).then(|| if m.found == 0 { "None found".into() } else { plural(m.found, "idea") }) }

pub(super) fn hidden_words(n: usize) -> String { format!("{} hidden", plural(n, "idea")) }

/// What the bar shows of its place (it draws again when that changed).
#[derive(Clone, PartialEq)]
struct Shows { projects: Vec<Project>, finished: bool, out: usize, found: Option<String>, folds: (bool, bool, bool), narrow: bool }

pub struct Toolbar { at: At, shows: Shows, _subs: Vec<Subscription> }

fn shows(m: &M) -> Shows {
    // (No project in any idea: nothing to choose.)
    let projects = if m.projects.iter().any(|p| !p.key.is_empty()) { m.projects.clone() } else { vec![] };
    Shows { projects, finished: !m.hide.finished, out: m.out, found: found_words(m), folds: folds(m.width()), narrow: w::search_narrow(m.width()) }
}

impl Toolbar {
    pub(super) fn new(at: At, cx: &mut Context<Self>) -> Self {
        let search = at.read(cx).ui.search.clone();
        let subs = vec![
            cx.observe(&at, |t: &mut Self, at, cx| { let s = shows(at.read(cx)); if s != t.shows { t.shows = s; cx.notify(); } }),
            // (Its row under a narrow bar opens and closes.)
            cx.observe(&search, |_, _, cx| cx.notify()),
        ];
        let shows = shows(at.read(cx));
        Toolbar { at, shows, _subs: subs }
    }

    /// As high as it is: the bar, the search's row while a narrow one has it
    /// open, "N ideas hidden" under a bar with no room for it.
    pub(super) fn height(&self, cx: &App) -> Pixels {
        let search = self.shows.narrow && self.at.read(cx).ui.search.read(cx).is_open();
        T::H_ROW + if search { T::H_ROW } else { px(0.) } + if self.note() { NOTE_H } else { px(0.) }
    }
    fn note(&self) -> bool { self.shows.out > 0 && !self.shows.folds.0 }

    fn go(&self, a: &'static str) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static { let at = self.at.clone(); move |_, window, cx| act(&at, a, "", window, cx) }

    fn show_all(&self) -> Button { w::small_button("mm-show-all", "Show all", None, Kind::Ghost).on_click(self.go("show-all")) }

    /// The projects: which are in view, a tick each.
    fn projects(&self, words: bool, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let list = self.shows.projects.clone();
        let some_off = list.iter().any(|p| p.off);
        let said = projects_words(&list);
        let lead = move |i: gpui_component::Icon| if some_off { i.text_color(T::accent()) } else { i };
        let anchor = w::Anchor::of("mm-projects-at", window, cx);
        let (a, at) = (anchor.clone(), self.at.clone());
        let open = move |e: &ClickEvent, _: &mut Window, cx: &mut App| {
            let mut rows = vec![w::MenuRow::title("Projects")];
            rows.extend(list.iter().map(|p| w::MenuRow::item(format!("p:{}", p.key), p.name.clone()).icon(if p.key.is_empty() { IconName::Network } else { IconName::Folder }).on(!p.off)));
            rows.push(w::MenuRow::item("all", "Show all").icon(IconName::Eye).off(!some_off).sep());
            let at = at.clone();
            w::open_menu(cx, w::Placement::Below(a.bounds()), rows, w::MenuOpts { keyboard: e.is_keyboard(), opener: Some("mm-projects".into()), ..Default::default() },
                move |id, window, cx| match id.strip_prefix("p:") { Some(k) => act(&at, "project", k, window, cx), None => act(&at, "projects-all", "", window, cx) });
        };
        let tip = format!("Projects: {said}");
        let b = if words {
            // (Its icon has a colour of its own, so it goes in by hand.)
            w::look(Button::new("mm-projects"), Kind::Default).h(T::H_SM).px(PROJECTS_X).gap(T::S_2).rounded(T::R_CTL).flex_none().tooltip(tip)
                .child(w::find::mark(said.clone())).child(lead(w::ico(Ico::Filter, T::IC))).child(div().whitespace_nowrap().text_size(T::TX_META).font_weight(T::W_500).child(said))
        } else {
            w::sized(w::look(Button::new("mm-projects"), Kind::Icon), None, None, false, w::Ctl::Normal).child(lead(w::ico(Ico::Filter, T::IC))).child(w::find::label_mark(tip.clone())).tooltip(tip)
        };
        div().relative().flex_none().child(anchor.measure()).child(b.on_click(open))
    }

    /// "…": what a narrow bar has no room for.
    fn more(&self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let anchor = w::Anchor::of("mm-more-at", window, cx);
        let (a, at, finished) = (anchor.clone(), self.at.clone(), self.shows.finished);
        div().relative().flex_none().child(anchor.measure()).child(w::icon_button("mm-more", IconName::Ellipsis, "More").on_click(move |e, _, cx| {
            let rows = vec![w::MenuRow::title("Mindmap"), w::MenuRow::item("finished", "Show finished").on(finished), w::MenuRow::item("media", "Media").icon(IconName::Images).sep(), w::MenuRow::item("help", "Mindmap shortcuts").icon(IconName::CircleQuestionMark)];
            let at = at.clone();
            w::open_menu(cx, w::Placement::BelowEnd(a.bounds()), rows, w::MenuOpts { keyboard: e.is_keyboard(), opener: Some("mm-more".into()), ..Default::default() }, move |id, window, cx| act(&at, &id, "", window, cx));
        }))
    }
}

fn zoom_out(at: &At) -> Button { let at = at.clone(); w::ico_button("mm-zoom-out", Ico::ZoomOut, "Zoom out").on_click(move |_, window, cx| act(&at, "zoom-out", "", window, cx)) }
fn zoom_in(at: &At) -> Button { let at = at.clone(); w::ico_button("mm-zoom-in", Ico::ZoomIn, "Zoom in").on_click(move |_, window, cx| act(&at, "zoom-in", "", window, cx)) }
fn fit_button(at: &At) -> Button { let at = at.clone(); w::ico_button("mm-fit", Ico::Fit, "Fit the map").on_click(move |_, window, cx| act(&at, "fit", "", window, cx)) }

impl Render for Toolbar {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("mindmap-toolbar");
        let s = self.shows.clone();
        let (hidden_here, wide, words) = s.folds;
        let search = self.at.read(cx).ui.search.clone();
        let group = || div().flex().flex_none().items_center().gap(T::S_2);
        let meta = |t: String| div().flex_none().whitespace_nowrap().text_size(T::TX_META).text_color(T::t3()).child(t);
        let a = self.at.clone();
        let flip = move |window: &mut Window, cx: &mut App| act(&a, "finished", "", window, cx);
        let f2 = flip.clone();
        let left = group()
            .children(s.found.clone().map(|t| meta(t).font_family(T::MONO_DS)))
            .when(!s.projects.is_empty(), |d| d.child(self.projects(words, window, cx)))
            .when(wide, |d| d.child(group().child(w::switch("mm-finished", s.finished, move |_, window, cx| flip(window, cx)))
                .child(div().id("mm-finished-words").flex_none().whitespace_nowrap().cursor_pointer().text_size(FIN_TEXT).text_color(T::t2()).child("Show finished").on_click(move |_, window, cx| f2(window, cx)))))
            .when(hidden_here && s.out > 0, |d| d.child(group().child(meta(hidden_words(s.out))).child(self.show_all())));
        let right = group()
            .when(wide, |d| d.child(w::small_button("mm-media", "Media", Some(IconName::Images), Kind::Default).on_click(self.go("media")))
                .child(zoom_out(&self.at)).child(zoom_in(&self.at)).child(fit_button(&self.at))
                .child(w::ico_button("mm-help", Ico::HelpCircle, "Mindmap shortcuts").on_click(self.go("help"))))
            .when(!wide, |d| d.child(self.more(window, cx)))
            .child(w::small_button("mm-add", "Add idea", Some(IconName::Plus), Kind::Primary).on_click(self.go("add-root")));
        // Its buttons in paint layers (w::layer: the bar is replayed every
        // frame); the search is not (its caret).
        let bar = w::page_bar().gap(T::S_2).child(w::bar_search(&search, s.narrow)).child(w::layer(left)).child(w::bar_space()).child(w::layer(right));
        let note = self.note().then(|| w::layer(div().w_full().h(NOTE_H).flex().items_center().gap(T::S_2).pl(T::S_4).pr(T::S_3).border_b_1().border_color(T::line()).text_size(T::TX_META).text_color(T::t2())
            .child(hidden_words(s.out)).child(self.show_all())));
        let at = self.at.clone();
        zoom_keys(div().id("mm-bar").w_full().flex().flex_col(), &self.at)
            // A press here gives the map the keys, unless it went to the filter.
            .on_mouse_down(MouseButton::Left, move |_, window, cx| {
                let (field, canvas) = { let m = at.read(cx); (m.ui.search.read(cx).input().clone(), m.ui.canvas.clone()) };
                if !field.focus_handle(cx).is_focused(window) { canvas.focus(window, cx); }
            })
            .child(w::search_bar(bar, &search, s.narrow)).children(note)
    }
}

/// The zoom at the map's corner, where the bar has no room for it.
pub struct Corner(pub(super) At);

impl Render for Corner {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        rendered("mindmap-corner");
        w::layer(div().size_full().occlude().flex().flex_col().rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg1())
            .child(zoom_in(&self.0)).child(zoom_out(&self.0)).child(fit_button(&self.0)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn folds_as_the_webs_container_queries() {
        assert_eq!(folds(px(1000.)), (true, true, true));
        assert_eq!(folds(px(999.)), (false, true, true));
        assert_eq!(folds(px(760.)), (false, true, true));
        assert_eq!(folds(px(759.)), (false, false, true));
        assert_eq!(folds(px(560.)), (false, false, true));
        assert_eq!(folds(px(559.)), (false, false, false));
    }

    #[test]
    fn its_words() {
        let p = |key: &str, off| Project { key: key.into(), name: key.into(), off };
        assert_eq!(projects_words(&[p("a", false), p("", false)]), "All projects");
        assert_eq!(projects_words(&[p("a", false), p("b", true), p("", false)]), "2 of 3 projects");
        assert_eq!((hidden_words(1), hidden_words(4)), ("1 idea hidden".into(), "4 ideas hidden".into()));
    }
}
