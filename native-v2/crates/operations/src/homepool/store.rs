//! Loading, the actions and their questions.

use super::*;

// ─── Data ───

pub(super) fn load(cx: &mut App) {
    crundi_shell::call(cx, |api| api.get("/api/homepool"), |r, cx| {
        // The 3 s refresh that brings nothing new draws nothing.
        if let Ok(d) = &r { if handle(cx).read(cx).error.is_empty() && handle(cx).read(cx).data.as_ref() == Some(d) { return; } }
        with(cx, |h, _| match r {
        Err(e) if e == "Not supported by this server" => h.error = "This server does not support homepool yet. Update the server to use it.".into(),
        Err(e) if e.starts_with("Cannot reach") => h.error = "Could not reach the server.".into(),
        Err(e) => h.error = if e.is_empty() { "Could not load homepool.".into() } else { e },
        Ok(d) if d.get("ok") == Some(&Value::Bool(false)) => h.error = { let e = ss(&d, "error"); if e.is_empty() { "Could not load homepool.".into() } else { e } },
        Ok(d) => { h.error.clear(); h.data = Some(d); }
    })});
}

/// POST /api/homepool: the answer's overview redraws; `ok` is toasted.
pub(super) fn act(cx: &mut App, payload: Value, ok: &str, then: impl FnOnce(Option<Value>, &mut App) + 'static) {
    let ok = ok.to_string();
    crundi_shell::call(cx, move |api| api.post("/api/homepool", &payload), move |r, cx| {
        let r = match r {
            Ok(d) if d.get("ok") == Some(&Value::Bool(false)) => Err(ss(&d, "error")),
            Err(e) if e.starts_with("Cannot reach") => Err("Could not reach the server".into()),
            x => x,
        };
        match r {
            Err(e) => { toast(cx, if e.is_empty() { "That did not work" } else { &e }, w::Toast::Error); then(None, cx); }
            Ok(d) => {
                if let Some(ov) = d.get("overview").filter(|x| x.is_object()) {
                    let mut ov = ov.clone();
                    ov["ok"] = json!(true);
                    with(cx, |h, _| h.data = Some(ov));
                }
                if !ok.is_empty() { toast(cx, &ok, w::Toast::Success); }
                then(Some(d), cx);
            }
        }
    });
}

pub(super) fn data(cx: &mut App) -> Value { handle(cx).read(cx).data.clone().unwrap_or_default() }

pub(super) fn copy(text: &str, cx: &mut App) {
    with(cx, |h, _| h.copied = text.to_string());
    cx.write_to_clipboard(ClipboardItem::new_string(text.to_string()));
    toast(cx, "Copied", w::Toast::Success);
}

// ─── Actions (the Slint client's OpsHomepool.act and friends) ───

// An answer runs once the dialog's own press is over (`cx.defer`): it may come
// while this screen is being changed, and it changes this screen.
pub(super) fn prompt(window: &mut Window, cx: &mut App, title: &str, message: &str, value: &str, then: impl Fn(String, &mut App) + 'static) {
    let then = Rc::new(then);
    w::ask(window, cx, w::Ask { title: title.to_string().into(), message: message.to_string().into(), ok: "Save".into(), prompt: Some(value.into()), ..Default::default() }, move |v, _, cx| {
        if let Some(v) = v.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()) { let then = then.clone(); cx.defer(move |cx| then(v, cx)); }
    });
}

pub(super) fn confirm(window: &mut Window, cx: &mut App, title: String, message: &str, ok: &str, danger: bool, then: impl Fn(&mut App) + 'static) {
    let then = Rc::new(then);
    w::ask_confirm(window, cx, w::Ask { title: title.into(), message: message.to_string().into(), ok: ok.to_string().into(), danger, ..Default::default() }, move |ok, _, cx| if ok { let then = then.clone(); cx.defer(move |cx| then(cx)); });
}

pub(super) fn set_tab(tab: &str, cx: &mut App) { let t = tab.to_string(); with(cx, |h, _| h.tab = t); }

pub(super) fn action(a: &str, id: &str, window: &mut Window, cx: &mut App) {
    let d = data(cx);
    let find = |k: &str| arr(&d, k).into_iter().find(|x| ss(x, "id") == id).cloned().unwrap_or_default();
    let (node, key, req) = (find("nodes"), find("keys"), find("requests"));
    let id = id.to_string();
    match a {
        "net-add" => prompt(window, cx, "Add a network", "Name (where it is: Home, Ali\u{2019}s place, Office)", "", |v, cx| act(cx, json!({ "action": "network-add", "name": v }), "Network added", |_, _| {})),
        "net-rename" => prompt(window, cx, "Rename network", "Name", &rules::net_name(&d, &id), move |v, cx| act(cx, json!({ "action": "network-rename", "id": id, "name": v }), "", |_, _| {})),
        "net-remove" => confirm(window, cx, format!("Remove \"{}\"?", rules::net_name(&d, &id)), "Its nodes stay, but carry nothing until you put them in another network. Keys lose this network.", "Remove", true,
            move |cx| act(cx, json!({ "action": "network-remove", "id": id }), "Removed", |_, _| {})),
        "node-add" => open_node_dialog(window, cx),
        "node-rename" => prompt(window, cx, "Rename node", "Name", &ss(&node, "name"), move |v, cx| act(cx, json!({ "action": "node-update", "id": id, "name": v }), "", |_, _| {})),
        "node-reissue" => {
            let name = ss(&node, "name");
            confirm(window, cx, format!("New key for \"{name}\"?"), "The old key stops working now and the node disconnects. Set it up again with the new code.", "New key", false, move |cx| {
                let (id, name) = (id.clone(), name.clone());
                act(cx, json!({ "action": "node-reissue", "id": id }), "", move |r, cx| { if let Some(r) = r { show_node_setup(&r["node"], &format!("New key for \"{name}\""), cx); } });
            })
        }
        "node-remove" => confirm(window, cx, format!("Remove \"{}\"?", ss(&node, "name")), "It disconnects now and its key stops working for good.", "Remove", true,
            move |cx| act(cx, json!({ "action": "node-remove", "id": id }), "Removed", |_, _| {})),
        "key-add" => open_key_dialog(None, None, window, cx),
        "key-edit" => open_key_dialog(Some(key), None, window, cx),
        "key-use" => with(cx, |h, _| h.open_key = if h.open_key == id { String::new() } else { id.clone() }),
        "key-reissue" => {
            let name = ss(&key, "name");
            confirm(window, cx, format!("New secret for \"{name}\"?"), "The old one stops working now.", "New secret", false, move |cx| {
                let (id, name) = (id.clone(), name.clone());
                act(cx, json!({ "action": "key-reissue", "id": id }), "", move |r, cx| { if let Some(r) = r { show_secret(&r, &name, cx); } });
            })
        }
        "key-remove" => confirm(window, cx, format!("Revoke \"{}\"?", ss(&key, "name")), "Its open connections end now and it can never be used again.", "Revoke", true,
            move |cx| act(cx, json!({ "action": "key-remove", "id": id }), "Revoked", |_, _| {})),
        "req-approve" => act(cx, json!({ "action": "request-decide", "id": id, "approve": true }), "Approved", |_, _| {}),
        "req-refuse" => {
            let who = ss(&req, "chatId").chars().take(8).collect::<String>();
            let from = if who.is_empty() { String::new() } else { format!("From chat {who}. ") };
            confirm(window, cx, "Refuse this request?".into(), &format!("{from}Nothing is made; the chat is told."), "Refuse", true,
                move |cx| act(cx, json!({ "action": "request-decide", "id": id, "approve": false }), "Refused", |_, _| {}))
        }
        "req-change" => {
            if req.is_null() { return; }
            let k = json!({ "kind": ss(&req, "kind"), "name": ss(&req, "name"), "project": ss(&req, "project"), "chatId": ss(&req, "chatId"), "networks": req.get("networks").cloned().unwrap_or(json!([])), "slots": 8 });
            open_key_dialog(Some(k), Some(id), window, cx);
        }
        _ => {}
    }
}

pub(super) fn node_move(id: &str, i: usize, cx: &mut App) {
    let net = if i == 0 { String::new() } else { home_nets(&data(cx)).get(i - 1).map(|n| ss(n, "id")).unwrap_or_default() };
    act(cx, json!({ "action": "node-update", "id": id, "network": net }), "Moved", |_, _| {});
}

pub(super) fn toggle(kind: &str, id: &str, on: bool, cx: &mut App) {
    match kind {
        "pool" => act(cx, json!({ "action": "settings", "settings": { "poolBridge": { "enabled": on } } }), if on { "Standalone homepool on" } else { "Standalone homepool off" }, |_, _| {}),
        "node" => act(cx, json!({ "action": "node-update", "id": id, "enabled": on }), "", |_, _| {}),
        _ => act(cx, json!({ "action": "key-update", "id": id, "key": { "enabled": on } }), if on { "Switched on" } else { "Switched off: its connections are cut" }, |_, _| {}),
    }
}

// ─── Dialogs ───
