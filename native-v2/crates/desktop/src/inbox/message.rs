//! A message of the Inbox: what it says, its pictures and files.

use super::*;

/// A message kind's glyph and colour (IBX_KIND; .ibx-mh .k-*).
fn kind_look(k: &str) -> (IconName, Hsla) {
    let tint = match k { "alert" | "permission" => T::amber(), "question" => T::sky(), _ => T::text_muted() };
    let icon = match k {
        "photo" => IconName::Image, "file" => IconName::File, "alert" => IconName::Bell, "question" => IconName::CircleQuestionMark,
        "permission" => IconName::ShieldAlert, "report" => IconName::Mic, "schedule" => IconName::Clock, "system" => IconName::Info, _ => IconName::MessageSquare,
    };
    (icon, tint)
}

/// A message's card (ibxMsgHtml): kind, title, time, ×; the text; its pictures and files.
pub(super) fn message(ix: usize, m: &Msg) -> Div {
    let (icon, tint) = kind_look(&m.kind);
    let id = m.id.clone();
    // (.ibx-msg.new: an accent line on its left edge only; the other edges stay subtle.)
    let mut card = w::card().relative().overflow_hidden().max_w(T::INBOX_MSG_W).px(T::SP_16).pt(T::SP_10).pb(T::SP_12).gap(T::SP_6).border_color(T::border_subtle())
        .when(m.fresh, |d| d.child(div().absolute().left_0().top_0().bottom_0().w(px(3.)).bg(T::accent())))
        .child(div().flex().items_center().gap(T::SP_8)
            .child(div().id(("ibx-kind", ix)).text_size(T::ICON_MD).text_color(tint).child(icon).tooltip(w::tooltip(kind_label(&m.kind))))
            .child(div().flex_1().min_w_0().font_weight(T::W_SEMIBOLD).text_size(T::TEXT_14).text_color(T::text()).child(m.title.clone()))
            .child(div().flex_none().text_size(T::TEXT_11).text_color(T::text_muted()).child(m.at.clone()))
            .child(w::icon_button(("ibx-del", ix), IconName::X, "Delete this message").on_click(move |_, _, _| delete_item(&id))));
    if !m.text.is_empty() { card = card.child(div().text_size(T::TEXT_14).line_height(relative(1.55)).text_color(T::text_secondary()).child(m.text.clone())); }
    if !m.media.is_empty() {
        let mut media = div().flex().flex_col().items_start().gap(T::SP_8).mt(T::SP_4);
        for (k, x) in m.media.iter().enumerate() {
            let url = x.url.clone();
            let el = match &x.pic {
                Some(Pic::Ready(img)) => div().id(("ibx-pic", ix * 100 + k)).cursor_pointer().rounded(T::R_CONTROL).border_1().border_color(T::border_subtle()).overflow_hidden()
                    .child(gpui::img(ImageSource::Render(img.clone())).max_h(T::INBOX_PIC_H).object_fit(ObjectFit::Contain))
                    .on_click(move |_, _, _| store::media(&url, true)).into_any_element(),
                Some(Pic::Loading) => div().h(T::INBOX_PIC_H / 4.).w(T::INBOX_PIC_H).rounded(T::R_CONTROL).bg(T::bg_tertiary()).into_any_element(),
                // Not kept on the server: its name, muted.
                _ if url.is_empty() => div().flex().items_center().gap(T::SP_10).px(T::SP_12).py(T::SP_8).rounded(T::R_CONTROL).border_1().border_color(T::border())
                    .bg(T::bg_tertiary()).text_size(T::TEXT_13).text_color(T::text_muted())
                    .child(div().text_size(T::ICON_MD).child(IconName::File)).child(div().truncate().child(x.name.clone())).child(div().text_size(T::TEXT_12).child("not kept"))
                    .into_any_element(),
                _ => w::button(("ibx-file", ix * 100 + k), format!("{}  {}", x.name, x.size)).icon(IconName::Download)
                    .on_click(move |_, _, _| store::media(&url, false)).into_any_element(),
            };
            media = media.child(el);
        }
        card = card.child(media);
    }
    card
}
