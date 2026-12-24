//! The access keys.

use super::*;

pub(super) fn access(m: &Model) -> Vec<AnyElement> {
    if m.keys.is_empty() { return vec![meta("No access given yet, so nothing can use homepool. Add access for a chat, a project or a piece of software, or approve a request from a chat.").into_any_element()]; }
    m.keys.iter().map(|k| {
        let mut head = vec![hp_title(k.name.clone())];
        head.extend(k.nets.iter().map(|n| chip(n.clone(), "").into_any_element()));
        head.push(chip(k.state.clone(), k.tone).into_any_element());
        head.push(spacer());
        let id = k.id.clone();
        head.push(w::switch(eid("key-on", &k.id), k.on, move |on, _, cx| toggle("key", &id, *on, cx)).tone("green").into_any_element());
        let (a, b, c, e) = (k.id.clone(), k.id.clone(), k.id.clone(), k.id.clone());
        let mut btns = div().flex().flex_wrap().gap(T::SP_6)
            .child(w::button(eid("key-use", &k.id), if k.open { "Hide" } else { "How to use" }).on_click(move |_, window, cx| action("key-use", &a, window, cx)))
            .child(w::button(eid("key-edit", &k.id), "Change").icon(IconName::Pencil).on_click(move |_, window, cx| action("key-edit", &b, window, cx)));
        if k.software { btns = btns.child(w::button(eid("key-reissue", &k.id), "New secret").on_click(move |_, window, cx| action("key-reissue", &c, window, cx))); }
        btns = btns.child(w::danger(eid("key-remove", &k.id), "Revoke").icon(IconName::Trash).on_click(move |_, window, cx| action("key-remove", &e, window, cx)));
        let mut body = div().flex().flex_col().gap(T::SP_6).child(meta(k.meta.clone())).child(btns);
        if k.open {
            body = body.child(div().flex().flex_col().pt(T::SP_4).gap(T::SP_6).children(k.uses.iter().enumerate().map(|(i, u)| use_el(format!("{}-{i}", k.id), u))));
        }
        hp_card(head, body).into_any_element()
    }).collect()
}
