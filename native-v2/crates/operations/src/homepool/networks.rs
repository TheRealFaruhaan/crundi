//! The networks with their nodes, and the pieces the cards share.

use super::*;

// ─── Drawing ───

pub(super) fn eid(prefix: &str, id: &str) -> ElementId { ElementId::Name(format!("hp-{prefix}-{id}").into()) }

pub(super) fn meta(text: impl Into<SharedString>) -> Div { div().text_size(T::TEXT_12).text_color(T::text_muted()).child(text.into()) }

pub(super) fn chip(text: impl Into<SharedString>, tone: &str) -> Div { w::tag(text, rules::tag_tone(tone)) }

/// A card (.hp-card): its head (title and chips, the actions on the right) and its body.
pub(super) fn hp_card(head: Vec<AnyElement>, body: Div) -> Div {
    div().flex().flex_col().flex_none().rounded(T::R_FIELD).border_1().border_color(T::border()).bg(T::bg_secondary()).overflow_hidden()
        .child(div().flex().flex_wrap().items_center().gap(T::SP_8).min_h(T::CONTROL + T::SP_4).px(T::SP_12).py(T::SP_8).border_b_1().border_color(T::border_subtle()).children(head))
        .child(body.px(T::SP_12).pt(T::SP_8).pb(T::SP_10))
}
pub(super) fn hp_title(text: impl Into<SharedString>) -> AnyElement { div().text_size(T::TEXT_14).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(text.into()).into_any_element() }
pub(super) fn spacer() -> AnyElement { div().flex_1().min_w_0().into_any_element() }

/// "code": a mono box and its Copy (.hp-code); "quiet": muted words; "warn": the yellow note.
pub(super) fn use_el(key: String, u: &Use) -> Div {
    let mut d = div().flex().flex_col().gap(T::SP_4);
    if !u.label.is_empty() { d = d.child(w::field_label(u.label.clone())); }
    match u.kind {
        "quiet" => d.child(meta(u.text.clone())),
        "warn" => d.child(div().p(T::SP_8).rounded(T::R_FIELD).border_1().border_color(T::yellow()).bg(T::yellow_dim()).text_size(T::TEXT_12).text_color(T::text()).child(u.text.clone())),
        _ => {
            let text = u.text.clone();
            d.child(div().p(T::SP_8).rounded(T::R_CONTROL).border_1().border_color(T::border()).bg(T::bg_tertiary()).font_family(T::MONO).text_size(T::TEXT_12).text_color(T::text()).child(u.text.clone()))
                .child(div().flex().child(w::button(eid("copy", &key), "Copy").icon(IconName::Copy).on_click(move |_, _, cx| copy(&text, cx))))
        }
    }
}

pub(super) fn node_row(n: &rules::Node, move_opts: &[&'static str], first: bool) -> Div {
    let dot = match n.dot { "up" => T::green(), "paused" => T::yellow(), _ => T::text_muted() };
    let (id1, id2, id3, id4, id5) = (n.id.clone(), n.id.clone(), n.id.clone(), n.id.clone(), n.id.clone());
    div().flex().gap(T::SP_10).py(T::SP_8).when(!first, |d| d.border_t_1().border_color(T::border_subtle()))
        .child(div().pt(T::SP_4).child(w::dot(dot)))
        .child(div().flex().flex_col().flex_1().min_w_0().gap(T::SP_4)
            .child(div().flex().items_center().gap(T::SP_6)
                .child(div().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(n.name.clone()))
                .child(chip(n.state.clone(), n.tone)))
            .child(meta(n.meta.clone()))
            .child(div().flex().flex_wrap().items_center().gap(T::SP_6)
                .child(w::dropdown(eid("move", &n.id), move_opts, n.net, false, move |i, _, cx| node_move(&id1, i, cx)))
                .child(w::switch(eid("on", &n.id), n.on, move |on, _, cx| toggle("node", &id2, *on, cx)).tone("green"))
                .child(w::button(eid("rename", &n.id), "Rename").on_click(move |_, window, cx| action("node-rename", &id3, window, cx)))
                .child(w::button(eid("reissue", &n.id), "New key").on_click(move |_, window, cx| action("node-reissue", &id4, window, cx)))
                .child(w::danger(eid("remove", &n.id), "Remove").on_click(move |_, window, cx| action("node-remove", &id5, window, cx)))))
}

pub(super) fn networks(m: &Model) -> Vec<AnyElement> {
    let opts = interned(&m.move_opts);
    let mut out = vec![meta("Traffic leaves only through a network a key was given. Put each node in the network it really is on: two phones on one home Wi-Fi share one address.").into_any_element()];
    for n in &m.nets {
        let mut head = vec![hp_title(n.name.clone()), chip(n.id.clone(), "").into_any_element()];
        if !n.chip.is_empty() { head.push(chip(n.chip.clone(), n.tone).into_any_element()); }
        head.push(spacer());
        if n.kind == "pool" { head.push(w::switch("hp-pool-on", n.on, |on, _, cx| toggle("pool", "pool", *on, cx)).tone("green").into_any_element()); }
        if n.kind == "own" {
            let (a, b) = (n.id.clone(), n.id.clone());
            head.push(w::button(eid("net-rename", &n.id), "Rename").on_click(move |_, window, cx| action("net-rename", &a, window, cx)).into_any_element());
            head.push(w::danger(eid("net-remove", &n.id), "Remove").on_click(move |_, window, cx| action("net-remove", &b, window, cx)).into_any_element());
        }
        let mut body = div().flex().flex_col();
        if !n.body.is_empty() { body = body.child(meta(n.body.clone())); }
        if !n.err.is_empty() { body = body.child(div().text_size(T::TEXT_12).text_color(T::red()).child(n.err.clone())); }
        for (i, x) in n.nodes.iter().enumerate() { body = body.child(node_row(x, &opts, i == 0)); }
        out.push(hp_card(head, body).into_any_element());
    }
    if !m.loose.is_empty() {
        let head = vec![hp_title("Not in a network"), meta("carry nothing until you put them in one").into_any_element(), spacer()];
        let mut body = div().flex().flex_col();
        for (i, x) in m.loose.iter().enumerate() { body = body.child(node_row(x, &opts, i == 0)); }
        out.push(hp_card(head, body).into_any_element());
    }
    out
}
