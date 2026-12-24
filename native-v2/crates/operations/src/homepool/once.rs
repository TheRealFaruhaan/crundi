//! What is shown once: a node's code, a key's secret.

use super::*;

pub(super) fn show_node_setup(node: &Value, title: &str, cx: &mut App) {
    let code = { let c = ss(node, "code"); if c.is_empty() { ss(node, "key") } else { c } };
    let mut items = vec![use_line("CODE (SCAN OR PASTE IN THE HOMEPOOL NODE APP OR THE CRUNDI APP)", "code", &code)];
    let docker = ss(node, "docker");
    if !docker.is_empty() { items.push(use_line("OR ON ANY MACHINE WITH DOCKER", "code", &docker)); }
    let qr = rules::qr_runs(&ss(node, "qr"));
    let warn2 = if ss(node, "server").is_empty() { "This server has no public address set, so the code has none. Set one (TLS domain or tunnel) for nodes outside this machine." } else { "" };
    let title = title.to_string();
    with(cx, |h, _| {
        h.show_warn = "The key is shown this once. Whoever has it can lend their connection to this server as this node (and nothing else). Give it only to the person running the node.".into();
        h.show_items = items;
        h.qr = qr;
        h.show_warn2 = warn2.into();
        set_dlg(h, Dlg::Show, &title, "");
    });
}

pub(super) fn show_secret(r: &Value, name: &str, cx: &mut App) {
    let u = r.get("use").cloned().unwrap_or_default();
    let mut items = vec![use_line("LOGIN", "code", &format!("user: {}\npassword: {}", ss(&r["key"], "id"), ss(r, "secret")))];
    if !ss(&u, "socks").is_empty() { items.push(use_line("SOCKS5", "code", &ss(&u, "socks"))); }
    if !ss(&u, "http").is_empty() { items.push(use_line("HTTP PROXY", "code", &ss(&u, "http"))); }
    if let Some(b) = u.get("block").filter(|b| b.is_object()) {
        items.push(use_line("PORT BLOCK (NO LOGIN)", "code", &arr(b, "compose").iter().map(|x| x.as_str().unwrap_or("")).collect::<Vec<_>>().join("\n")));
    }
    let title = format!("Access \"{name}\"");
    with(cx, |h, _| {
        h.show_warn = "The secret is shown this once. Keep it with the software (its .env or a Crundi secret), never in a file you commit.".into();
        h.show_items = items;
        h.qr = None;
        h.show_warn2 = String::new();
        set_dlg(h, Dlg::Show, &title, "");
    });
}
