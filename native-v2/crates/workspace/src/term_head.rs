//! A terminal's header (docs/build/redesign-8-2.md 8.1; the web's
//! headHtmlLive for a terminal and liveMoreRows): its own icon at 15 (else
//! the terminal's), the title and the person's mark (the workbench's), the
//! kind "Terminal" with the PC it runs on as a chip (it opens Bring changes
//! back), its state, and in "…" after Rename: Let Claude name it, Icon…
//! (not for a shell) and Bring changes back from the PC. Through the
//! workbench's register_head for "term:"; read from the server's list.

use crundi_theme::{Ico, IconName};
use crundi_widgets as w;
use crundi_workbench as wb;
use gpui::App;
use serde_json::Value;

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }

/// The terminal's row in the server's list.
fn listed(id: &str, cx: &App) -> Option<Value> {
    crundi_shell::stores(cx).projects.read(cx).terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id)).cloned()
}

/// Its own icon's name ({ name, color } or a bare name; None: the kind's).
pub fn icon_of(t: &Value) -> Option<String> { crundi_core::chat::listed_icon(t).map(|i| i.0) }

/// Its rows in "…", after the workbench's (Split, Move, Rename).
pub fn more_rows(t: &Value, collab: bool, icons: Option<bool>) -> Vec<w::MenuRow> {
    let mut rows = vec![];
    if wb::name_offered(t, collab) { rows.push(w::MenuRow::item("title-auto", "Let Claude name it").icon(IconName::Zap)); }
    // Icon… (3.13): not for a shell; greyed on a server without chat-icons.
    if !t.get("shellOnly").and_then(|v| v.as_bool()).unwrap_or(false) {
        let row = w::MenuRow::item("chat-icon", "Icon\u{2026}").ico(Ico::Smile);
        rows.push(if icons == Some(false) { row.unavailable("This server does not support it") } else { row });
    }
    if let Some(pc) = t.get("pc").filter(|p| p.is_object() && t.get("where").is_some_and(|w| !w.is_null() && w != "")) {
        let name = Some(s(pc, "name")).filter(|n| !n.is_empty()).unwrap_or_else(|| "the PC".into());
        let pulling = pc.get("pulling").and_then(|v| v.as_bool()).unwrap_or(false);
        rows.push(w::MenuRow::item("chat-pull", if pulling { format!("Bringing changes back from {name}: see how far it is") } else { format!("Bring changes back from {name}") }).icon(IconName::Download));
    }
    rows
}

/// The terminal's head, once at start.
pub fn register(cx: &mut App) {
    wb::register_head(cx, "term:", wb::KindHead::new().icon(IconName::Terminal).kind("Terminal")
        // "Aa": the size now, A− and A+, Reset to 14.
        .size(|key, cx| crate::terms::find(cx, &crate::terms::id_of(key)).map(|p| wb::TextSize {
            now: p.state.read(cx).font, base: crate::terms::FONT_BASE, lo: crate::terms::FONT_LO, hi: crate::terms::FONT_HI,
        }))
        .extra(|key, cx| {
            let id = key.trim_start_matches("term:");
            let t = listed(id, cx);
            let mut e = wb::HeadExtra::chat_from(t.as_ref(), "");
            e.icon = t.as_ref().and_then(icon_of);
            e
        })
        .more(|key, cx| {
            let id = key.trim_start_matches("term:");
            let Some(t) = listed(id, cx) else { return vec![] };
            more_rows(&t, crundi_shell::stores(cx).projects.read(cx).collaborator(), crundi_shell::caps::has(cx, "chat-icons"))
        })
        .on_action(|pid, action, window, cx| { let key = pid.key.as_str();
            let id = key.trim_start_matches("term:").to_string();
            match action {
                "title-auto" => wb::name_it(format!("/api/terminals/{id}"), cx),
                "chat-icon" => wb::open_icon_picker(&id, true, window, cx),
                "chat-pc" | "chat-pull" => {
                    let pc = listed(&id, cx).and_then(|t| t.get("pc").map(|p| s(p, "name"))).unwrap_or_default();
                    wb::pull::open(&id, &pc, window, cx);
                }
                _ => {}
            }
        }));
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rows_as_the_web() {
        let ids = |r: Vec<w::MenuRow>| r.into_iter().map(|r| r.id).collect::<Vec<_>>();
        let t = json!({ "id": "t1", "kind": "terminal", "titleBy": "person" });
        assert_eq!(ids(more_rows(&t, false, Some(true))), ["title-auto", "chat-icon"]);
        // A shell: neither its name nor its icon.
        assert!(ids(more_rows(&json!({ "titleBy": "person", "shellOnly": true }), false, Some(true))).is_empty());
        // A collaborator: no naming; a PC with where: Bring changes back.
        let pc = json!({ "titleBy": "claude", "pc": { "name": "Studio PC" }, "where": "pc" });
        let r = more_rows(&pc, true, None);
        assert_eq!(r.iter().map(|r| r.label.to_string()).collect::<Vec<_>>(), ["Icon\u{2026}", "Bring changes back from Studio PC"]);
        assert_eq!(icon_of(&json!({ "icon": { "name": "bug", "color": "" } })).as_deref(), Some("bug"));
    }
}
