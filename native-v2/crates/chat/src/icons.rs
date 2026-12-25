//! A chat's icon (docs/build/redesign-8-2.md 8.1; capability chat-icons;
//! the web's crundi-chat-icons.js, Android's ChatIconSheet.kt): the picker
//! from "Icon…" in the chat's "…". A popover titled "Chat icon" under "…":
//! a search field, the icons used last on this device ("Recent", six), then
//! Work, Topics and Status, a line, and "No icon". Nothing matches: "Nothing
//! matches “foo”". A choice is saved at once (POST …/icon {name, color: ""})
//! and the popover closes; the header follows from the server's `meta`.
//! Refused: "The icon could not be saved" (or the server's words) in the
//! popover, as an alert line; an older server: "This server does not support
//! chat icons". Drawn by the header's popovers (head.rs); nothing on a clock.

use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::json;

/// The picker's ids, in its groups and order (the server's CHAT_ICON_IDS,
/// the web's and Android's).
pub const WORK: &[&str] = &["code", "bug", "rocket", "flask", "book", "pen-tool", "database", "server", "tag", "shield", "git-branch", "terminal", "cpu", "cloud", "package", "tool"];
pub const TOPICS: &[&str] = &["message-square", "lightbulb", "music", "film", "image", "dollar-sign", "shopping-bag", "home", "send", "heart", "smile", "gamepad", "globe", "calendar", "users", "mail"];
pub const STATUS: &[&str] = &["star", "flag", "pin", "alert-triangle", "check", "clock", "eye", "zap"];
pub const GROUPS: &[(&str, &[&str])] = &[("Work", WORK), ("Topics", TOPICS), ("Status", STATUS)];
pub const RECENT_MAX: usize = 6;
pub const UNSUPPORTED: &str = "This server does not support chat icons";
pub const NOT_SAVED: &str = "The icon could not be saved";

/// Each icon's name in words: its tooltip, what a screen reader says, and
/// what the search finds (the web's LABELS).
pub fn label(id: &str) -> &'static str {
    match id {
        "code" => "Code", "bug" => "Bug", "rocket" => "Launch", "flask" => "Test", "book" => "Docs", "pen-tool" => "Design",
        "database" => "Data", "server" => "Server", "tag" => "Release", "shield" => "Security", "git-branch" => "Branch",
        "terminal" => "Terminal", "cpu" => "Hardware", "cloud" => "Cloud", "package" => "Package", "tool" => "Tools",
        "message-square" => "Chat", "lightbulb" => "Idea", "music" => "Music", "film" => "Film", "image" => "Pictures",
        "dollar-sign" => "Money", "shopping-bag" => "Shopping", "home" => "Home", "send" => "Travel", "heart" => "Health",
        "smile" => "Kids", "gamepad" => "Games", "globe" => "Web", "calendar" => "Plans", "users" => "People", "mail" => "Mail",
        "star" => "Star", "flag" => "Flag", "pin" => "Pin", "alert-triangle" => "Warning", "check" => "Done", "clock" => "Waiting",
        "eye" => "Watch", "zap" => "Quick",
        _ => "",
    }
}

/// Every id in the picker's order.
pub fn ids() -> impl Iterator<Item = &'static str> { GROUPS.iter().flat_map(|(_, l)| l.iter().copied()) }

fn group_of(id: &str) -> &'static str { GROUPS.iter().find(|(_, l)| l.contains(&id)).map(|(g, _)| *g).unwrap_or("") }

fn words_of(s: &str) -> Vec<String> { s.to_lowercase().split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()).map(String::from).collect() }

/// The ids a search finds: every word of it begins a word of the icon's
/// name, its id or its group (the web's `matches`), in the picker's order.
pub fn matches(query: &str) -> Vec<&'static str> {
    let q = words_of(query);
    ids().filter(|id| {
        let hay = words_of(&format!("{} {} {}", label(id), id.replace('-', " "), group_of(id)));
        q.iter().all(|w| hay.iter().any(|h| h.starts_with(w.as_str())))
    }).collect()
}

/// The last picked on this device, newest first (client.json
/// "chatIconRecent"; ids not in the set dropped).
pub fn recent() -> Vec<String> {
    let v = crundi_shell::local::client_raw();
    let mut out: Vec<String> = vec![];
    for x in v.get("chatIconRecent").and_then(|a| a.as_array()).into_iter().flatten() {
        if let Some(s) = x.as_str() { if ids().any(|i| i == s) && !out.iter().any(|o| o == s) && out.len() < RECENT_MAX { out.push(s.to_string()); } }
    }
    out
}

/// `id` first in Recent.
pub fn with_recent(list: &[String], id: &str) -> Vec<String> {
    std::iter::once(id.to_string()).chain(list.iter().filter(|x| *x != id).cloned()).take(RECENT_MAX).collect()
}

fn remember(id: &str) {
    if !ids().any(|i| i == id) { return; }
    let list = with_recent(&recent(), id);
    let mut v = crundi_shell::local::client_raw();
    v["chatIconRecent"] = json!(list);
    let p = crundi_core::store::config_dir().join("client.json");
    if let Some(d) = p.parent() { let _ = std::fs::create_dir_all(d); }
    let _ = std::fs::write(&p, serde_json::to_string_pretty(&v).unwrap_or_default());
}

/// What the picker is open for.
pub struct Picker {
    pub chat: String,
    /// A Claude terminal's (POST /api/terminals/<id>/icon).
    pub terminal: bool,
    pub current: String,
    pub query: Entity<w::InputState>,
    pub err: Option<String>,
    pub busy: bool,
    recent: Vec<String>,
    _sub: Subscription,
}

impl Picker {
    pub fn new(chat: &str, terminal: bool, current: &str, window: &mut Window, cx: &mut Context<super::head::Pops>) -> Self {
        let query = cx.new(|cx| w::InputState::new(window, cx).placeholder("Search icons"));
        let _sub = cx.subscribe_in(&query, window, |p: &mut super::head::Pops, _, ev: &w::InputEvent, window, cx| match ev {
            // Enter picks the first icon the search found.
            w::InputEvent::PressEnter { .. } => { if let Some(id) = p.picker.as_ref().and_then(|k| k.found(cx).first().map(|s| s.to_string())) { pick(p, &id, window, cx); } }
            w::InputEvent::Change => cx.notify(),
            _ => {}
        });
        let current = if ids().any(|i| i == current) { current.to_string() } else { String::new() };
        Picker { chat: chat.to_string(), terminal, current, query, err: None, busy: false, recent: recent(), _sub }
    }

    fn found(&self, cx: &App) -> Vec<&'static str> { let q = self.query.read(cx).value(); if q.trim().is_empty() { ids().collect() } else { matches(&q) } }
}

/// A choice: saved, Recent updated, the popover closed; or the reason in it.
pub fn pick(p: &mut super::head::Pops, id: &str, _window: &mut Window, cx: &mut Context<super::head::Pops>) {
    let Some(k) = p.picker.as_mut() else { return };
    if k.busy { return; }
    if id == k.current { p.close(cx); return; }
    k.busy = true;
    k.err = None;
    cx.notify();
    let path = format!("{}{}/icon", if k.terminal { "/api/terminals/" } else { "/api/ui-sessions/" }, k.chat);
    let (name, chat, saved) = (id.to_string(), k.chat.clone(), id.to_string());
    let me = cx.entity().downgrade();
    let Some(api) = crundi_shell::api(cx) else { return };
    crundi_shell::run(cx, move || api.post(&path, &json!({ "name": name, "color": "" })), move |r, cx| {
        use crundi_core::api::ApiError;
        let err = match r {
            Err(ApiError::Status(404 | 405, _)) => Some(UNSUPPORTED.to_string()),
            Err(ApiError::Status(_, m)) if !m.is_empty() => Some(m),
            Err(ApiError::Status(..)) => Some(NOT_SAVED.to_string()),
            Err(_) => Some("The server cannot be reached. Check the connection and try again".to_string()),
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()) != Some(true) => Some(v.get("error").and_then(|e| e.as_str()).unwrap_or(NOT_SAVED).to_string()),
            Ok(_) => None,
        };
        let _ = me.update(cx, |p, cx| {
            let still = p.picker.as_ref().is_some_and(|k| k.chat == chat);
            match err {
                Some(e) if still => { if let Some(k) = p.picker.as_mut() { k.busy = false; k.err = Some(e); } cx.notify(); }
                Some(e) => crundi_shell::toast(cx, e, w::Toast::Error),
                None => { if !saved.is_empty() { remember(&saved); } if still { p.close(cx); } }
            }
        });
    });
}

/// The popover's body (its frame and place are head.rs's).
pub fn body(p: &super::head::Pops, cx: &mut Context<super::head::Pops>) -> Vec<AnyElement> {
    let Some(k) = p.picker.as_ref() else { return vec![] };
    let q = k.query.read(cx).value().trim().to_string();
    let cell = |id: &'static str, n: usize, cur: &str| -> AnyElement {
        let on = id == cur;
        let pick_id = id.to_string();
        div().id(("chic", n)).flex().items_center().justify_center().size(T::S_8).rounded(T::R_CTL).cursor_pointer()
            .text_color(if on { T::t1() } else { T::t2() })
            .when(on, |d| d.bg(T::bg3()).border_1().border_color(T::line_2()))
            .hover(|d| d.bg(T::bg3()).text_color(T::t1()))
            .focus_visible(|d| d.shadow(w::looks::ring(T::bg2())))
            .tab_index(0)
            .child(Ico::from_name(id).map(|i| w::ico(i, px(16.)).into_any_element()).unwrap_or_else(|| div().into_any_element()))
            .child(w::find::mark(label(id)))
            .tooltip(w::tooltip(label(id)))
            .on_click(cx.listener(move |p, _, window, cx| pick(p, &pick_id, window, cx)))
            .on_key_down(cx.listener(move |p, e: &KeyDownEvent, window, cx| if e.keystroke.key == "enter" || e.keystroke.key == "space" { cx.stop_propagation(); pick(p, id, window, cx); }))
            .into_any_element()
    };
    let grid = |list: Vec<&'static str>, base: usize, cur: &str| div().flex().flex_wrap().gap(T::S_1).px(T::S_2).py(T::S_1)
        .children(list.into_iter().enumerate().map(|(i, id)| cell(id, base + i, cur))).into_any_element();
    let grp = |t: &str| div().px(T::S_2).pt(T::S_3).pb(T::S_1).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(t.to_string()).into_any_element();
    let mut out: Vec<AnyElement> = vec![
        div().px(T::S_2).pb(T::S_1).child(w::search_field(&k.query)).into_any_element(),
    ];
    if let Some(e) = k.err.clone() {
        let me = cx.entity().downgrade();
        out.push(div().px(T::S_2).pt(T::S_1).child(w::alert("chic-err", e).dismiss(move |_, cx| { let _ = me.update(cx, |p, cx| { if let Some(k) = p.picker.as_mut() { k.err = None; } cx.notify(); }); })).into_any_element());
    }
    let cur = k.current.clone();
    if !q.is_empty() {
        let found = matches(&q);
        if found.is_empty() {
            out.push(div().px(T::S_2).py(T::S_3).text_size(T::TX_DESC).line_height(relative(1.55)).text_color(T::t2()).child(format!("Nothing matches \u{201c}{q}\u{201d}")).into_any_element());
        } else { out.push(grid(found, 0, &cur)); }
    } else {
        let rec: Vec<&'static str> = k.recent.iter().filter_map(|r| ids().find(|i| i == r)).collect();
        if !rec.is_empty() { out.push(grp("Recent")); out.push(grid(rec, 100, &cur)); }
        let mut base = 200;
        for (g, l) in GROUPS { out.push(grp(g)); out.push(grid(l.to_vec(), base, &cur)); base += 100; }
    }
    out.push(div().flex_none().h(px(1.)).my(T::S_1).bg(T::line()).into_any_element());
    out.push(div().px(T::S_2).pt(T::S_1).child(div().ml(px(-11.)).child(w::small_button("chic-none", "No icon", Some(IconName::X), w::Kind::Ghost)
        .when(cur.is_empty(), |b| w::looks::look(b, w::Kind::Open))
        .on_click(cx.listener(|p, _, window, cx| pick(p, "", window, cx))))).into_any_element());
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn the_set_and_its_search_as_the_web() {
        assert_eq!(ids().count(), 40);
        assert!(ids().all(|i| Ico::from_name(i).is_some()), "every icon of the set is drawn");
        assert!(ids().all(|i| !label(i).is_empty()));
        assert_eq!(matches("launch"), vec!["rocket"]);
        assert_eq!(matches("git"), vec!["git-branch"]);
        // A group's name finds its icons; two words narrow it.
        assert_eq!(matches("status").len(), STATUS.len());
        assert_eq!(matches("status warn"), vec!["alert-triangle"]);
        assert!(matches("harbour").is_empty());
        assert_eq!(matches("  ").len(), 40);
    }

    #[::core::prelude::v1::test]
    fn recent_keeps_six_newest_first() {
        let l: Vec<String> = ["code", "bug", "rocket", "flask", "book", "tag"].map(String::from).to_vec();
        assert_eq!(with_recent(&l, "bug"), ["bug", "code", "rocket", "flask", "book", "tag"]);
        assert_eq!(with_recent(&l, "zap"), ["zap", "code", "bug", "rocket", "flask", "book"]);
    }
}
