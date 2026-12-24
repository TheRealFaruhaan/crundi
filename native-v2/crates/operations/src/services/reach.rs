//! How a service is reached: its port, a tunnel, a subdomain or a path.

use super::*;

pub(super) const MODES: [&str; 4] = ["off", "tunnel", "subdomain", "path"];

/// The naming form open in one card (the web's exposeEdit); the name is in
/// the form's text box.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Edit { pub(super) key: String, pub(super) port: i64, pub(super) mode: String, pub(super) public: bool }

/// The defaultForwardName: the key's last part, as a hostname.
pub(crate) fn default_forward_name(svc: &Value) -> String {
    let raw = { let n = s(svc, "name"); if n.is_empty() { s(svc, "key") } else { n } };
    let raw = raw.rsplit(':').next().unwrap_or("").to_lowercase();
    let mut out = String::new();
    let mut dash = false;
    for ch in raw.chars() {
        if ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-' { out.push(ch); dash = false; }
        else if !dash { out.push('-'); dash = true; }
    }
    let t: String = out.trim_matches('-').chars().take(32).collect();
    if t.is_empty() { "app".into() } else { t }
}

/// The forward name rule (the server's NAME_RE).
pub(crate) fn valid_name(n: &str) -> bool {
    let b = n.as_bytes();
    let ok = |c: u8| c.is_ascii_lowercase() || c.is_ascii_digit();
    !b.is_empty() && b.len() <= 32 && ok(b[0]) && ok(b[b.len() - 1]) && b.iter().all(|&c| ok(c) || c == b'-')
}

/// parseInt(v, 10) || 0: the leading digits.
pub(crate) fn parse_int(v: &str) -> i64 {
    let t = v.trim();
    let (neg, rest) = match t.strip_prefix('-') { Some(r) => (true, r), None => (false, t.strip_prefix('+').unwrap_or(t)) };
    let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
    let n: i64 = digits.parse().unwrap_or(0);
    if neg { -n } else { n }
}

pub(super) fn mode_index(m: &str) -> usize { MODES.iter().position(|x| *x == m).unwrap_or(0) }

pub(super) fn port_of(v: &Value, k: &str) -> i64 { n(v, k) as i64 }

/// The forward on a port.
pub(super) fn forward_for(forwards: &[Value], port: i64) -> Option<&Value> {
    if port <= 0 { return None; }
    forwards.iter().find(|f| port_of(f, "port") == port)
}

pub(super) fn sub_domain(opts: Option<&Value>) -> (bool, String) {
    let Some(o) = opts else { return (false, String::new()) };
    let sub = o.get("choices").and_then(|c| c.as_array()).and_then(|c| c.iter().find(|x| s(x, "id") == "subdomain"));
    let avail = sub.is_some_and(|x| t(x, "available"));
    let dom = sub.map(|x| s(x, "suggestedDomain")).filter(|d| !d.is_empty()).unwrap_or_else(|| s(o, "domain"));
    (avail, dom)
}

/// svcTunnelSetPort: the port to expose (0 or blank clears it).
pub(super) fn set_port(key: &str, window: &mut Window, cx: &mut App) {
    let cur = service(key, cx).map(|x| port_of(&x, "tunnelPort")).unwrap_or(0);
    let k = key.to_string();
    w::ask(window, cx, w::Ask {
        title: "Tunnel port".into(),
        message: "Local port to expose via Cloudflare. Enter 0 (or blank) to clear.".into(),
        ok: "OK".into(),
        prompt: Some(if cur > 0 { cur.to_string() } else { String::new() }),
        ..Default::default()
    }, move |v, _, cx| {
        let Some(v) = v else { return };
        let port = parse_int(&v);
        let msg = if port > 0 { format!("Tunnel port set to :{port}") } else { "Tunnel port cleared".into() };
        tunnel_post(&k, json!({ "port": port }), msg, cx);
    });
}

pub(super) fn tunnel_post(key: &str, body: Value, ok_msg: String, cx: &mut App) {
    let path = format!("/api/services/{}/tunnel", kit::enc(key));
    crundi_shell::call(cx, move |api| api.post(&path, &body), move |r, cx| {
        match kit::refused(r, "Failed") {
            Ok(_) => kit::ok(cx, &ok_msg),
            Err(e) => kit::err(cx, &e),
        }
        reload_soon(600, cx);
    });
}

/// The switch: Off and Tunnel act at once; Subdomain and Path open the naming form.
pub(super) fn expose(key: &str, i: usize, window: &mut Window, cx: &mut App) {
    let mode = MODES.get(i).copied().unwrap_or("off");
    let port = service(key, cx).map(|x| port_of(&x, "tunnelPort")).unwrap_or(0);
    if mode == "subdomain" || mode == "path" {
        begin_expose(key, port, mode, window, cx);
    } else {
        upd(cx, |st, _| st.edit = None);
        expose_now(key, port, mode, cx);
    }
}

/// exposeService: off, or a quick tunnel; whatever is there now goes first.
pub(super) fn expose_now(key: &str, port: i64, mode: &str, cx: &mut App) {
    if port <= 0 { kit::err(cx, "Set a port first"); return; }
    let existing = read(cx, |st, _| forward_for(&st.forwards, port).map(|f| s(f, "host")));
    let (k, m) = (key.to_string(), mode.to_string());
    crundi_shell::call(cx, move |api| {
        if let Some(h) = &existing { let _ = api.delete(&format!("/api/forwards/{}", kit::enc(h))); }
        let path = format!("/api/services/{}/tunnel", kit::enc(&k));
        let off = api.post(&path, &json!({ "enabled": false, "port": port }))?;
        if off.get("ok").and_then(|x| x.as_bool()) == Some(false) {
            let e = s(&off, "error");
            return Ok(json!({ "ok": false, "error": if e.is_empty() { "could not turn the tunnel off".to_string() } else { e } }));
        }
        if m == "off" { return Ok(json!({ "ok": true, "off": true })); }
        api.post(&path, &json!({ "enabled": true, "port": port }))
    }, |r, cx| {
        match r {
            Ok(d) if t(&d, "off") => kit::ok(cx, "No longer exposed"),
            Ok(d) if t(&d, "pendingApproval") => kit::ok(cx, "Sent to the owner to approve"),
            Ok(d) if d.get("ok").and_then(|x| x.as_bool()) == Some(false) => kit::err(cx, &{ let e = s(&d, "error"); if e.is_empty() { "Could not start the tunnel".into() } else { e } }),
            Ok(_) => kit::ok(cx, "Starting a tunnel"),
            Err(e) => kit::err(cx, &format!("Failed: {e}")),
        }
        load(cx);
    });
}

/// beginExpose: the naming form in the card; nothing is made until Save.
pub(super) fn begin_expose(key: &str, port: i64, mode: &str, window: &mut Window, cx: &mut App) {
    if port <= 0 { kit::err(cx, "Set a port first"); return; }
    let (avail, _) = read(cx, |st, _| sub_domain(st.opts.as_ref()));
    if mode == "subdomain" && !avail {
        kit::err(cx, "No domain is configured. Set TLS_DOMAIN or FORWARD_DOMAIN, or use Path.");
        return;
    }
    let svc = service(key, cx);
    let (name, input) = upd(cx, |st, _| {
        let existing = forward_for(&st.forwards, port);
        let name = existing.map(|f| s(f, "host")).filter(|h| !h.is_empty())
            .unwrap_or_else(|| svc.as_ref().map(default_forward_name).unwrap_or_else(|| "app".into()));
        // Seeded from the forward: saving must not quietly make a public one private.
        let public = existing.is_some_and(|f| t(f, "public"));
        st.edit = Some(Edit { key: key.into(), port, mode: mode.into(), public });
        (name, st.edit_name.clone())
    });
    kit::set_value(&input, &name, window, cx);
    if let Some(i) = input { i.update(cx, |s, cx| { s.focus(window, cx); s.select_all(window, cx); }); }
}

/// saveExpose: replace what is on the port with the named forward.
pub(super) fn save_expose(key: &str, window: &mut Window, cx: &mut App) {
    let Some((e, raw)) = read(cx, |st, cx| st.edit.clone().filter(|e| e.key == key).map(|e| (e, kit::value(&st.edit_name, cx)))) else { return };
    let name = raw.trim().to_lowercase();
    if name.is_empty() { kit::err(cx, "A name is required"); return; }
    if !valid_name(&name) {
        kit::err(cx, "Lowercase letters, digits and hyphens only, not starting or ending with one.");
        return;
    }
    let k = key.to_string();
    let go = move |cx: &mut App| {
        let existing = read(cx, |st, _| forward_for(&st.forwards, e.port).map(|f| s(f, "host")));
        let project = k.split(':').next().unwrap_or("").to_string();
        let body = json!({ "name": name, "port": e.port, "mode": e.mode, "public": e.public, "project": project });
        let (k, port, name) = (k.clone(), e.port, name.clone());
        crundi_shell::call(cx, move |api| {
            if let Some(h) = &existing { let _ = api.delete(&format!("/api/forwards/{}", kit::enc(h))); }
            // No tunnel to stop is fine: the forward is what matters.
            let _ = api.post(&format!("/api/services/{}/tunnel", kit::enc(&k)), &json!({ "enabled": false, "port": port }));
            api.post("/api/forwards", &body)
        }, move |r, cx| {
            match r {
                Ok(d) if t(&d, "pendingApproval") => { upd(cx, |st, _| st.edit = None); kit::ok(cx, "Sent to the owner to approve"); }
                Ok(d) if d.get("ok").and_then(|x| x.as_bool()) == Some(false) => {
                    let e = s(&d, "error");
                    kit::err(cx, if e.is_empty() { "Could not create the forward" } else { &e });
                    return;
                }
                Ok(d) => {
                    upd(cx, |st, _| st.edit = None);
                    let url = d.pointer("/forward/url").and_then(|u| u.as_str()).unwrap_or(&name).to_string();
                    kit::ok(cx, &format!("Reachable at {url}"));
                }
                Err(e) => { kit::err(cx, &format!("Failed: {e}")); return; }
            }
            load(cx);
        });
    };
    if e.public {
        let msg = format!("Publish {}?\n\nAnyone who knows the address reaches it without signing in to Crundi. Only do this for something that has its own sign-in.", raw.trim().to_lowercase());
        let go = std::rc::Rc::new(std::cell::RefCell::new(Some(go)));
        w::ask_confirm(window, cx, w::Ask { title: "Publish".into(), message: msg.into(), ok: "Publish".into(), danger: true, ..Default::default() }, move |ok, _, cx| {
            if ok { if let Some(g) = go.borrow_mut().take() { g(cx); } }
        });
    } else {
        go(cx);
    }
}
