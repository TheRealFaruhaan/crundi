//! The secrets: the rows and what is done to one.

use super::*;

// ─── The list ───

pub(super) fn reveal(id: &str, window: &mut Window, cx: &mut App) {
    let Some(sec) = handle(cx).read(cx).secret(id) else { return };
    let (lock, name) = (lock_of(&sec), s(&sec, "name"));
    pin_open(PinJob::Reveal { id: id.into(), name: name.clone() }, lock, "Reveal secret", format!("Enter the {} for \"{name}\".", ask_word(lock)), "Reveal", window, cx);
}

pub(super) fn hide(id: &str, cx: &mut App) { let id = id.to_string(); with(cx, |s, _| { s.revealed.remove(&id); }); }

pub(super) fn copy(id: &str, window: &mut Window, cx: &mut App) {
    let Some(text) = handle(cx).read(cx).revealed.get(id).cloned() else { return };
    cx.write_to_clipboard(ClipboardItem::new_string(text.clone()));
    with(cx, |s, _| s.copied = text);
    w::toast(window, cx, "Copied", w::Toast::Success);
}

pub(super) fn delete(id: &str, window: &mut Window, cx: &mut App) {
    let Some(sec) = handle(cx).read(cx).secret(id) else { return };
    let name = s(&sec, "name");
    let id = id.to_string();
    w::ask_confirm(window, cx, w::Ask { title: "Delete secret".into(), message: format!("Delete secret \"{name}\"? This cannot be undone.").into(), ok: "Delete".into(), danger: true, ..Default::default() }, move |yes, _, cx| {
        if !yes { return; }
        let id = id.clone();
        post(cx, json!({ "action": "delete", "id": id }), move |d, cx| {
            if ok(&d) { with(cx, |s, _| { s.revealed.remove(&id); }); toast(cx, "Deleted", w::Toast::Success); load(cx); }
            else { toast(cx, err_or(&d, "Failed to delete"), w::Toast::Error); }
        });
    });
}

impl Vault {
    pub(super) fn list(&self) -> Div {
        let mut d = div().flex().flex_col().gap(T::SP_8).child(sec_title(format!("SECRETS ({})", self.secrets.len())));
        if self.secrets.is_empty() {
            return d.child(div().flex().justify_center().py(T::SP_24).text_size(T::TEXT_13).text_color(T::text_muted()).child("No secrets yet."));
        }
        for (n, x) in self.secrets.iter().enumerate() {
            let id = s(x, "id");
            let (tag, tip) = tag_of(x);
            let desc = s(x, "description");
            let val = self.revealed.get(&id).cloned();
            let revealed = val.is_some();
            let (a, b, c, e) = (id.clone(), id.clone(), id.clone(), id.clone());
            let mut actions = div().flex().flex_none().items_center().gap(T::SP_6);
            if revealed {
                actions = actions
                    .child(w::button(("vault-copy", n), "Copy").on_click(move |_, window, cx| copy(&a, window, cx)))
                    .child(w::button(("vault-hide", n), "Hide").on_click(move |_, _, cx| hide(&b, cx)));
            } else {
                actions = actions.child(w::button(("vault-reveal", n), "Reveal").on_click(move |_, window, cx| reveal(&a, window, cx)));
            }
            actions = actions
                .child(w::button(("vault-edit", n), "Edit").on_click(move |_, _, cx| edit(&c, cx)))
                .child(w::danger(("vault-delete", n), "Delete").on_click(move |_, window, cx| delete(&e, window, cx)));
            d = d.child(div().id(("vault-row", n)).flex().items_center().gap(T::SP_10).px(T::SP_12).py(T::SP_10)
                .rounded(T::R_CONTROL).bg(T::bg_card()).border_1().border_color(T::border()).hover(|d| d.bg(T::bg_hover()))
                .child(div().flex().flex_col().flex_1().min_w_0().gap(T::SP_2)
                    .child(div().flex().items_center().gap(T::SP_6)
                        .child(div().text_size(T::TEXT_14).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(s(x, "name")))
                        .when(!tag.is_empty(), |d| d.child(w::tip(div().id(("vault-tag", n)).child(w::tag(tag, "warn")), tip))))
                    .when(!desc.is_empty(), |d| d.child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child(desc)))
                    .children(val.map(|v| div().text_size(T::TEXT_12).font_family(T::MONO).text_color(T::green()).child(v))))
                .child(actions));
        }
        d
    }
}
