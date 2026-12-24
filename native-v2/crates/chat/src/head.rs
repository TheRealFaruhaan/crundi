//! The chat's header (docs/build/redesign-8-2.md 8.1): its tags, its
//! actions, its icon, its timer. Filled by N4; P2c moved here what
//! chat/src/lib.rs registered for it.

use gpui::App;
use crundi_workbench as wb;

/// The chat's head (the workbench's register_head), once at start.
pub fn register(cx: &mut App) {
    // The chat's head (the workbench's register_head): the web's tags (the
    // plan pill with the chat's own plan status, collaborator, factory,
    // CHAT) and the "Secrets for this chat" lock; the pill toggles the plan
    // panel, the lock opens the secrets dialog. Read from the chat's meta
    // and the secrets entity, both observed by the head (the kind's watch in lib.rs).
    let projects = crundi_shell::stores(cx).projects.clone();
    wb::register_head(cx, "live:", wb::KindHead::new()
        .extra(move |key, cx| {
            let id = key.trim_start_matches("live:");
            let p = projects.read(cx);
            let listed = p.terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id));
            let plan = crate::log::goal::plan_status(id, cx).map(|(st, _)| st).unwrap_or_default();
            let mut e = wb::HeadExtra::chat_from(listed, &plan);
            // A parked chat's head has no key (the web's headHtmlParked): its composer, which draws the popover, is shut.
            e.secrets = if crate::log::parked::item(cx, id).is_some() { None } else { crate::composer::secrets::secrets_count(id, cx) };
            e
        })
        .on_action(|key, action, window, cx| {
            let id = key.trim_start_matches("live:").to_string();
            match action { "chat-plan" => crate::log::goal::open_plan(&id, window, cx), "chat-secrets" => crate::composer::secrets::open_secrets(&id, window, cx), _ => {} }
        }));
}
