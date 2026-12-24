//! The chats' requests.

use super::*;

pub(super) fn requests(m: &Model) -> Vec<AnyElement> {
    if m.reqs.is_empty() { return vec![meta("No requests. A chat asks with the MCP tool homepool_request, and nothing is made until you approve it here.").into_any_element()]; }
    m.reqs.iter().map(|r| {
        let mut head = vec![hp_title(r.title.clone())];
        head.extend(r.nets.iter().map(|n| chip(n.clone(), "").into_any_element()));
        head.push(chip(r.status.clone(), r.tone).into_any_element());
        head.push(spacer());
        let mut body = div().flex().flex_col().gap(T::SP_6).child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child(r.meta.clone()));
        if !r.reason.is_empty() { body = body.child(div().text_size(T::TEXT_13).text_color(T::text()).child(r.reason.clone())); }
        if r.pending {
            let (a, b, c) = (r.id.clone(), r.id.clone(), r.id.clone());
            body = body.child(div().flex().flex_wrap().gap(T::SP_6)
                .child(w::primary(eid("req-approve", &r.id), "Approve").icon(IconName::Check).on_click(move |_, window, cx| action("req-approve", &a, window, cx)))
                .child(w::button(eid("req-change", &r.id), "Change and approve").on_click(move |_, window, cx| action("req-change", &b, window, cx)))
                .child(w::danger(eid("req-refuse", &r.id), "Refuse").on_click(move |_, window, cx| action("req-refuse", &c, window, cx))));
        }
        hp_card(head, body).when(!r.pending, |d| d.opacity(T::HOMEPOOL_O_SOFT)).into_any_element()
    }).collect()
}
