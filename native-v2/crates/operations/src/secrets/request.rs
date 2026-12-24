//! What Claude asks of a secret: allowed or refused.

use super::*;

pub(super) fn approve(req_id: &str, window: &mut Window, cx: &mut App) {
    let Some(r) = handle(cx).read(cx).requests.iter().find(|x| s(x, "id") == req_id).cloned() else { return };
    let lock = lock_of(&r);
    let name = s(&r, "secretName");
    let job = PinJob::Approve { req: req_id.into(), secret: s(&r, "secretId"), name: name.clone(), upgrade: truthy(&r, "needsUpgrade") };
    pin_open(job, lock, "Approve access", format!("Enter the {} for \"{name}\" to release it to Claude.", ask_word(lock)), "Approve", window, cx);
}

pub(super) fn deny(id: &str, cx: &mut App) {
    post(cx, json!({ "action": "deny", "reqId": id }), |_, cx| load(cx));
}

impl Vault {
    pub(super) fn requests_box(&self) -> Div {
        let mut d = div().flex().flex_col().gap(T::SP_8).p(T::SP_12).rounded(T::R_CARD).bg(T::yellow_dim()).border_1().border_color(T::yellow())
            .child(sec_title("PENDING ACCESS REQUESTS"));
        for (i, r) in self.requests.iter().enumerate() {
            let (id1, id2) = (s(r, "id"), s(r, "id"));
            d = d.child(div().flex().items_center().gap(T::SP_10).when(i > 0, |d| d.pt(T::SP_8).border_t_1().border_color(T::vault_yellow_edge()))
                .child(div().flex().flex_col().flex_1().min_w_0().gap(T::SP_2)
                    .child(div().text_size(T::TEXT_14).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(s(r, "secretName")))
                    .child(div().text_size(T::TEXT_12).text_color(T::text_secondary()).child(req_meta(r))))
                .child(w::primary(("vault-approve", i), "Approve").on_click(move |_, window, cx| approve(&id1, window, cx)))
                .child(w::button(("vault-deny", i), "Deny").on_click(move |_, _, cx| deny(&id2, cx))));
        }
        d
    }
}
