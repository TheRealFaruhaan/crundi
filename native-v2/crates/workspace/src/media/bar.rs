//! The bar over the tiles: the kinds, the search, whose media, "…" and
//! Upload. By the view's own width: under 760 This project and All go into
//! "…", under 560 the kinds are a select and the search a button, under 400
//! Upload is its icon alone.

use super::*;

const SCOPE_W: Pixels = px(760.);
const KINDS_W: Pixels = px(560.);
const UPLOAD_W: Pixels = px(400.);

impl MediaView {
    pub(super) fn bar(&self, width: Pixels, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let narrow = w::search_narrow(width);
        let one = self.target.is_some();
        let has_project = !self.project.is_empty();
        let on = |k: &str| TYPES.iter().position(|t| t.0 == k).unwrap_or(0);
        let (me, me2) = (cx.entity().downgrade(), cx.entity().downgrade());
        let bar = w::page_bar()
            .when(!self.bare, |d| d.child(div().flex_none().text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child("Media")))
            .when(!one && width >= KINDS_W, |d| d.child(w::segmented("media-kinds", &TYPES.map(|t| t.1), on(&self.kind), move |i, _, cx| { let _ = me.update(cx, |m, cx| m.set_type(TYPES[*i].0, cx)); }).flex_none()))
            .when(!one && width < KINDS_W, |d| d.child(w::select("media-kind", TYPES.iter().map(|t| t.1.into()).collect(), Some(on(&self.kind)), "All", false, move |i, _, cx| { let _ = me2.update(cx, |m, cx| m.set_type(TYPES[i].0, cx)); })))
            .child(w::bar_space())
            .child(w::bar_search(&self.search, narrow));
        let me = cx.entity().downgrade();
        let bar = bar
            .when(!one && has_project && width >= SCOPE_W, |d| d.child(w::segmented("media-scope", &["This project", "All"], self.all() as usize, move |i, _, cx| { let k = if *i == 0 { "project" } else { "all" }; let _ = me.update(cx, |m, cx| m.set_scope(k, cx)); }).flex_none()))
            .when(!one, |d| d.child(self.more(has_project && width < SCOPE_W, window, cx)))
            .child(self.upload_button(width < UPLOAD_W, cx));
        w::search_bar(bar, &self.search, narrow)
    }

    /// "…": what it is linked to, and in a narrow view whose media.
    fn more(&self, folded: bool, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let anchor = w::Anchor::of("media-more-at", window, cx);
        let (me, a) = (cx.entity().downgrade(), anchor.clone());
        div().relative().flex_none().child(anchor.measure()).child(w::icon_button("media-more", IconName::Ellipsis, "More").on_click(move |e, _, cx| {
            let Some(m) = me.upgrade() else { return };
            let (rows, me) = (m.read(cx).more_rows(folded), me.clone());
            w::open_menu(cx, w::Placement::Below(a.bounds()), rows, w::MenuOpts { keyboard: e.is_keyboard(), opener: Some("media-more".into()), ..Default::default() }, move |id, _, cx| { let _ = me.update(cx, |m, cx| m.more_pick(&id, cx)); });
        }))
    }

    pub(super) fn more_rows(&self, folded: bool) -> Vec<w::MenuRow> {
        let mut rows = vec![w::MenuRow::title("Show")];
        if folded { rows.push(w::MenuRow::item("scope:project", "This project").on(!self.all())); rows.push(w::MenuRow::item("scope:all", "All projects").on(self.all())); }
        rows.extend(LINKS.iter().enumerate().map(|(i, (id, label))| { let r = w::MenuRow::item(format!("link:{id}"), *label).on(self.link == *id); if folded && i == 0 { r.sep() } else { r } }));
        rows
    }

    pub(super) fn more_pick(&mut self, id: &str, cx: &mut Context<Self>) {
        match id.split_once(':') { Some(("scope", k)) => self.set_scope(k, cx), Some(("link", k)) => self.set_link(k, cx), _ => {} }
    }

    fn upload_button(&self, icon_alone: bool, cx: &mut Context<Self>) -> AnyElement {
        let tip = if self.target.is_some() { "Upload files here".to_string() } else { format!("Upload{}", self.place_words(cx)) };
        let b = if icon_alone { w::sized(w::look(gpui_component::button::Button::new("media-upload"), w::Kind::Primary), None, Some(IconName::Upload), false, w::Ctl::Small) } else { w::small_button("media-upload", "Upload", Some(IconName::Upload), w::Kind::Primary) };
        w::tip(div().id("media-upload-tip").flex_none().child(b.on_click(cx.listener(|m, _, _, cx| m.upload(cx)))), tip).into_any_element()
    }
}
