//! "When called" (`drawHook`): a schedule that runs when its address is
//! called. The server makes its key and its secret; both are hidden until
//! the eye shows them, and a new one asks first.

use super::{fields::{field, hint}, page::{act, Page}, rules, store};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::*;

/// Under "When": what it is, how a call proves itself, and once it is saved
/// its address, its secret and "New key" or "New secret".
pub fn part(p: &mut Page, cx: &mut Context<Page>) -> Vec<AnyElement> {
    let signed = p.d.signed();
    let mut out: Vec<AnyElement> = vec![
        hint("Runs a background chat or a service action when its address is called (POST, a JSON body). Calls that come while it is still working go into the same chat, marked Mid-run, so it can tell whether it is the same issue. With One ongoing chat, every run comes back to the same conversation.").text_color(T::t2()).into_any_element(),
        field("Security", p.seg_of("sched-hookauth", "hookauth", &[("key", "Key in the address"), ("signature", "Signed with a secret")], cx), "").into_any_element(),
    ];
    let mono = |e: &Entity<w::InputState>| w::input(e).font_family(T::MONO_DS);
    if signed {
        out.push(div().grid().grid_cols(2).gap(T::S_3).w_full()
            .child(field("Signature header", mono(&p.t.sig), ""))
            .child(field("Timestamp header", mono(&p.t.ts), "Optional")).into_any_element());
    }
    out.push(field("Idempotency key", mono(&p.t.idem), "A call with a key already seen is not run again.").into_any_element());
    if rules::hook_url("", &p.d.v).is_empty() { out.push(hint("Its address is made when you save.").into_any_element()); return out; }
    let copy = |id: &'static str, press: w::Act| w::icon_button(id, IconName::Copy, "Copy").on_click(move |_, window, cx| press(window, cx));
    let hidden = |e: &Entity<w::InputState>, b| div().flex().items_center().gap(T::S_2).min_w_0().child(div().flex_1().min_w_0().child(w::secret_field(e).readonly(true).font_family(T::MONO_DS))).child(b);
    out.push(field("Address", hidden(&p.t.address, copy("sched-copy-address", act(cx, |p, _, cx| store::copy_address(&p.d.v, cx)))), "POST, with a JSON body.").into_any_element());
    if signed {
        if p.d.hook("secret").is_empty() { out.push(hint("Its secret is made when you save.").into_any_element()); }
        else {
            let of = if p.d.hook("timestampHeader").is_empty() { "HMAC-SHA256 of the raw body; hex or sha256=hex." } else { "HMAC-SHA256 of the raw body, or of time:body with the timestamp header, as Grafana does; hex or sha256=hex." };
            out.push(field("Secret", hidden(&p.t.secret, copy("sched-copy-secret", act(cx, |p, _, cx| w::copy_text(p.d.hook("secret"), "Secret copied", cx)))), of).into_any_element());
        }
    }
    let new = act(cx, |p, window, cx| p.rotate(window, cx));
    out.push(div().flex().child(w::small_button("sched-rotate", if signed { "New secret" } else { "New key" }, Some(IconName::RotateCcw), w::Kind::Default).on_click(move |_, window, cx| new(window, cx))).into_any_element());
    out
}

/// Asks before the old one stops working; `make` gets "key" or "secret".
pub fn ask_new(signed: bool, window: &mut Window, cx: &mut Context<Page>, make: impl Fn(&'static str, w::FormReply, WeakEntity<Page>, &mut App) + 'static) {
    let (title, intro, ok) = if signed { ("Make a new secret?", "Calls signed with the old secret stop working.", "Make a new secret") } else { ("Make a new key?", "The old address stops working.", "Make a new key") };
    let me = cx.entity().downgrade();
    w::form(window, cx, w::Form { title: title.into(), intro: intro.into(), ok: ok.into(), danger: true, ..Default::default() },
        move |_, reply, _, cx| make(if signed { "secret" } else { "key" }, reply, me.clone(), cx), |_, _, _| {});
}
