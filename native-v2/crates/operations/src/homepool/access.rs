//! Access: who may use homepool, a row a key; its page is `key.rs`.

use super::{editor, networks as net, once, rules, store::{self, Store, View}};
use crate::services::kit;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::json;

const INTRO: &str = "Nothing uses homepool unless you granted it. A chat or a project\u{2019}s chats use their key through Crundi\u{2019}s tools; software gets a proxy login, or a port block of its own.";

pub fn view(s: &Store, window: &mut Window, cx: &mut App) -> Vec<AnyElement> {
    let keys = kit::arr(s.d(), "keys");
    let mut out = vec![net::para(INTRO).into_any_element()];
    if keys.is_empty() {
        out.push(w::empty_state("No access given yet").icon(Ico::Key).body("So nothing can use homepool. Give access to a chat, a project or a piece of software, or approve a request from a chat.")
            .action(w::button("hp-key-first", "Give access").icon(IconName::Plus).on_click(|_, window, cx| editor::open(editor::For::New, window, cx))).into_any_element());
    }
    out.extend(keys.into_iter().map(|k| row(s, &rules::key(s.d(), k, &|a| s.project_name(a), s.now), window, cx)));
    out
}

fn row(s: &Store, k: &rules::Key, window: &mut Window, cx: &mut App) -> AnyElement {
    let id = k.id.clone();
    let m = menu(&k.id, &k.name, "row");
    let mut r = w::lrow("open", k.name.clone()).dot(k.exit.dot.key(), false).note(k.who.clone()).sub(k.sub.clone()).off(!s.on("key", &k.id, k.on))
        .rt(w::mono(&k.today).text(" today"), k.used.clone()).on(move |_, cx| store::open_key(&id, cx));
    if let Some(h) = s.rows.get(&k.id) { r = r.keys(h); }
    let line = div().id(ElementId::Name(format!("hp-key-{}", k.id).into())).flex().items_center().gap(T::S_05).w_full().min_w_0().rounded(T::R_CTL)
        .child(div().flex_1().min_w_0().child(r)).child(div().flex_none().pr(T::S_1).child(m.button(window, cx)));
    m.on(line, window, cx).into_any_element()
}

/// `place`: the row's, or its page's.
pub fn menu(id: &str, name: &str, place: &str) -> w::RowMenu {
    let (id, id2, title) = (id.to_string(), id.to_string(), name.to_string());
    w::row_menu(ElementId::Name(format!("hp-key-menu-{place}-{id}").into()), name, move |cx| store::read(cx, |s| s.one("keys", &id).map(|k| {
        let on = !rules::off(k);
        let mut l = vec![w::MenuRow::title(title.clone()), w::MenuRow::item("edit", "Edit\u{2026}").icon(IconName::Pencil),
            if on { w::MenuRow::item("off", "Switch off").icon(IconName::Pause).desc("Its connections are cut at once") } else { w::MenuRow::item("on", "Switch on").icon(IconName::Play) }];
        if kit::s(k, "kind") == "software" { l.push(w::MenuRow::item("reissue", "New secret\u{2026}").icon(IconName::Key).desc("The old one stops working")); }
        l.push(w::MenuRow::item("remove", "Revoke\u{2026}").icon(IconName::Trash).danger().sep());
        l
    }).unwrap_or_default()), move |what, window, cx| do_it(&id2, &what, window, cx)).tip(format!("More for {name}"))
}

pub fn do_it(id: &str, what: &str, window: &mut Window, cx: &mut App) {
    let Some(name) = store::read(cx, |s| s.one("keys", id).map(rules::name_of)) else { return };
    let id = id.to_string();
    match what {
        "open" => store::open_key(&id, cx),
        "edit" => editor::open(editor::For::Key(id), window, cx),
        "on" | "off" => store::flip("key", &id, what == "on", cx),
        "how" => store::upd(cx, |s| { let open = s.how_open(&id); s.how.insert(id, !open); }),
        "reissue" => {
            let f = w::form::Form { title: format!("New secret for {name}?").into(), intro: "The old one stops working now. The new one is shown once.".into(), ok: "New secret".into(), ..Default::default() };
            w::form(window, cx, f, move |_, reply, _, cx| {
                let name = name.clone();
                store::send(json!({ "action": "key-reissue", "id": id }), cx, move |r, cx| match r {
                    Err(e) => reply.refused(e, None, cx),
                    Ok(v) => {
                        kit::with_window(cx, |window, cx| reply.done(window, cx));
                        if kit::waits(&v) { return store::said(&v, "", cx); }
                        once::secret(&v, &name, cx);
                    }
                });
            }, |_, _, _| {});
        }
        "remove" => net::ask(format!("Revoke {name}?"), "Its open connections end now and it can never be used again.", "Revoke", json!({ "action": "key-remove", "id": id }), "Revoked", window, cx),
        _ => {}
    }
}

/// From a key's page to the list, its row with the keys again.
pub fn back(window: &mut Window, cx: &mut App) {
    let row = store::upd(cx, |s| { let View::Key(id) = std::mem::take(&mut s.view) else { return None }; s.rows.get(&id).cloned() });
    if let Some(h) = row { window.focus(&h, cx); }
}
