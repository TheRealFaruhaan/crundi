//! The grid of cards: only the rows on screen are drawn.

use super::*;

impl MediaView {
    /// What stands under the bar: the cards, or why there are none.
    pub(super) fn body(&self, cx: &mut Context<Self>) -> AnyElement {
        let has_project = !self.project.is_empty();
        match self.state.as_str() {
            // Before the first answer: nothing yet, as the web's.
            "loading" => div().into_any_element(),
            _ if self.scope == "project" && !has_project => media_empty(div().flex().justify_center().gap(T::SP_4).child("Select a project, or switch to").child(div().font_weight(T::W_BOLD).child("All projects")).child(".")).into_any_element(),
            _ if self.items.is_empty() => media_empty(div().child("No media here yet. Upload files, or attach them to a Kanban task/subtask or a Mindmap idea.")).into_any_element(),
            _ if self.shown.is_empty() => media_empty(div().child(format!("No media matches \u{201c}{}\u{201d}.", self.q))).into_any_element(),
            _ => {
                // The width decides how many cards a row holds and how wide
                // each is (minmax(150px, 1fr); measured; a change re-lays
                // the rows out once).
                let me = cx.entity();
                let measure = canvas(move |b, _, cx| {
                    let wd = f32::from(b.size.width);
                    if (me.read(cx).width - wd).abs() > 0.5 { let me = me.clone(); cx.defer(move |cx| me.update(cx, |m, cx| { m.width = wd; m.cols = cols_for(wd); cx.notify(); })); }
                }, |_, _, _, _| {}).absolute().top_0().left_0().size_full();
                let cols = self.cols.max(1);
                let cw = card_width(self.width, cols);
                let rows = self.shown.len().div_ceil(cols);
                let grid = uniform_list("media-grid", rows, cx.processor(move |m, range: std::ops::Range<usize>, _, cx| {
                    range.map(|r| {
                        let mut row = div().w_full().flex().gap(T::SP_12).px(T::SP_12).pt(T::SP_12);
                        for i in r * cols..((r + 1) * cols).min(m.shown.len()) { let it = m.shown[i].clone(); row = row.child(m.card(&it, i, px(cw), cx)); }
                        row.into_any_element()
                    }).collect::<Vec<_>>()
                })).track_scroll(&self.grid).size_full();
                // While a card is dragged near its edges, the grid scrolls.
                w::edge_scroll::<w::RefDrag>(div().id("media-body"), w::Scroller::Uniform(self.grid.clone()), false, true, cx.entity_id())
                    .relative().flex_1().min_h_0().child(measure).child(grid).into_any_element()
            }
        }
    }

    /// A card (mediaCardHtml): the thumbnail with the kind's badge, the
    /// name, the project and the link to the source, the actions.
    fn card(&self, it: &Value, i: usize, cw: Pixels, cx: &mut Context<Self>) -> AnyElement {
        let id = s(it, "id");
        let kind = s(it, "kind");
        let ext = { let e = s(it, "ext").trim_start_matches('.').to_string(); if e.is_empty() { kind.clone() } else { e } }.to_uppercase();
        let thumb = self.thumbs.get(&id).cloned().flatten();
        let linked = it.get("link").is_some_and(|l| !l.is_null());
        let deleted = s(it, "linkStatus") == "deleted";
        let path = s(it, "path");
        let glyph = kind_icon(&kind);
        let name = s(it, "originalName");
        let (a, b, c, d) = (id.clone(), id.clone(), id.clone(), id.clone());
        // The source (mediaLinkSubHtml): a link to it, or struck through once deleted.
        let word = link_word(it);
        let link: AnyElement = if !linked { div().child("Unlinked").into_any_element() }
            else if deleted { div().flex().items_center().gap(T::SP_2).line_through().child(w::icon(IconName::ExternalLink, T::TEXT_10)).child(format!("{word} (deleted)")).into_any_element() }
            else {
                let label = { let l = s(it, "linkLabel"); trunc(if l.is_empty() { &word } else { &l }, 22) };
                let j = id.clone();
                w::tip(div().id(("media-link", i)).flex().items_center().gap(T::SP_2).text_color(T::green()).cursor_pointer().hover(|d| d.underline())
                    .child(w::icon(IconName::ExternalLink, T::TEXT_10)).child(label)
                    .on_click(cx.listener(move |m, _, window, cx| m.jump(&j, window, cx))), format!("Jump to {}", word.to_lowercase())).into_any_element()
            };
        let project = s(it, "projectName");
        let thumb_box = div().id(("media-thumb", i)).relative().h(T::WS_MEDIA_THUMB).w_full().flex().items_center().justify_center().overflow_hidden().bg(T::bg_secondary()).cursor_pointer()
            .on_click(cx.listener(move |m, _, _, cx| m.open(&a, cx)))
            .child(match thumb {
                Some(img) => gpui::img(img).size_full().object_fit(ObjectFit::Cover).into_any_element(),
                None => div().flex().flex_col().items_center().gap(T::SP_6).text_color(T::text_muted())
                    .child(w::icon(glyph.clone(), T::ICON_XL)).child(div().text_size(T::TEXT_10).child(ext)).into_any_element(),
            })
            // The kind's badge (.media-kindbadge), top left.
            .child(div().absolute().top(T::SP_6).left(T::SP_6).px(T::SP_4).py(T::SP_2).rounded(T::SP_6).bg(T::ws_ml_scrim().opacity(T::WS_MEDIA_BADGE_O)).text_color(T::white()).child(w::icon(glyph, T::TEXT_13)));
        let card = w::card().id(("media-card", i)).w(cw).overflow_hidden().bg(T::bg_card());
        let card = if path.is_empty() { card } else { w::tip(w::drag_ref(card.cursor_grab(), "media", &path, name.clone()), "Drag onto a terminal to insert this path") };
        let (at, k) = (self.card_at.clone(), id.clone());
        card.relative().child(thumb_box)
            .child(div().flex().flex_col().gap(T::SP_2).px(T::SP_8).py(T::SP_6)
                .child(w::tip(div().id(("media-name", i)).text_size(T::TEXT_12).font_weight(T::W_SEMIBOLD).text_color(T::text()).line_clamp(2).child(name.clone()), name))
                .child(div().flex().flex_wrap().items_center().gap(T::SP_6).text_size(T::TEXT_10).text_color(T::text_muted())
                    .when(!project.is_empty(), |d| d.child(trunc(&project, 16)))
                    .child(link)))
            .child(div().flex().gap(T::SP_4).px(T::SP_8).pb(T::SP_8)
                .child(div().flex_1().child(if kind == "other" {
                    w::inner(w::icon_label_button(("media-view", i), IconName::Download, "Get").tooltip("Download")).w_full().on_click(cx.listener(move |m, _, _, cx| m.open(&b, cx)))
                } else {
                    w::inner(w::icon_label_button(("media-view", i), IconName::Image, "View").tooltip("Preview")).w_full().on_click(cx.listener(move |m, _, _, cx| m.open(&b, cx)))
                }))
                .when(!path.is_empty(), |d0| d0.child(w::icon_button(("media-copy", i), IconName::Copy, "Copy file path").on_click(cx.listener(move |m, _, _, cx| m.copy(&c, cx)))))
                .when(linked, |d0| { let j = id.clone(); d0.child(w::disabled(w::icon_button(("media-jump", i), IconName::ExternalLink, "Jump to source"), deleted).on_click(cx.listener(move |m, _, window, cx| m.jump(&j, window, cx)))) })
                .child(w::icon_button(("media-del", i), IconName::Trash, "Delete").on_click(cx.listener(move |m, _, window, cx| m.delete(&d, window, cx)))))
            .child(canvas(move |b, _, _| { at.borrow_mut().insert(k.clone(), b); }, |_, _, _, _| {}).absolute().top_0().left_0().size_full())
            .into_any_element()
    }
}

fn kind_icon(kind: &str) -> IconName { match kind { "video" => IconName::Film, "audio" => IconName::Music, "pdf" => IconName::FileText, "image" => IconName::Image, _ => IconName::File } }

/// A label cut to n characters with an ellipsis (mtrunc).
fn trunc(t: &str, n: usize) -> String { if t.chars().count() > n { format!("{}…", t.chars().take(n - 1).collect::<String>()) } else { t.to_string() } }

/// The grid's lone line (.media-empty).
fn media_empty(d: Div) -> Div {
    div().w_full().flex().justify_center().px(T::SP_12).py(T::SP_40).text_size(T::TEXT_14).text_color(T::text_muted()).child(d)
}

/// A card's width in a row of `cols` across `width` (12 in from each side, 12 apart).
pub fn card_width(width: f32, cols: usize) -> f32 {
    let gap = f32::from(T::SP_12);
    ((width - 2. * gap - gap * (cols as f32 - 1.)) / cols as f32).max(f32::from(T::WS_MEDIA_CARD))
}

/// How many cards a row of this width holds (the web's wrapping grid:
/// cards of a fixed width, 12 apart, 12 in from each side).
pub fn cols_for(width: f32) -> usize {
    let (card, gap) = (f32::from(T::WS_MEDIA_CARD), f32::from(T::SP_12));
    // auto-fill, minmax(card, 1fr)
    (((width - 2. * gap + gap) / (card + gap)).floor() as usize).max(1)
}
