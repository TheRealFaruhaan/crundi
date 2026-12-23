//! The project menu and the switcher (redesign-8.md 8.3; the web's
//! shlProjectRows, shlProjectMenu, shlSwitcher and shlRemoveProject, W 3216
//! to 3270).
//!
//! - A right-click on a rail item: Open, then (the owner's) Icon… and, in
//!   multi mode, Remove project…, beside the item.
//! - `Project ▾` in the top bar: every project with a tick on the open one,
//!   then the open project's own rows, then Add project (the owner's).
//! - Remove asks "Remove Atlas?" with "Its files stay where they are": the
//!   rail's hover × went, Remove is here.
//!
//! Icon… is offered where the server says it can keep a project's own icon
//! (its handshake's `project-icon-own`), asked once a sign-in; until it has
//! said, the row is there and unavailable.

use crate::{registry, Stores};
use crundi_theme::IconName;
use crundi_widgets as w;
use gpui::*;
use serde_json::Value;

/// What the server can do (its handshake's capabilities), once a sign-in.
#[derive(Default)]
struct Caps(Option<Vec<String>>);
impl Global for Caps {}

/// Ask the server what it can do (at sign-in); forget it at sign-out.
pub fn load_caps(cx: &mut App) {
    cx.set_global(Caps(None));
    crate::call(cx, |api| api.get("/api/handshake"), |r, cx| {
        let list = r.ok().and_then(|hs| hs.pointer("/server/capabilities").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()));
        cx.set_global(Caps(Some(list.unwrap_or_default())));
    });
}

/// The server keeps a project's own icon: Some(yes or no), None not known yet.
pub fn can_icon(cx: &App) -> Option<bool> { cx.try_global::<Caps>().and_then(|c| c.0.as_ref()).map(|c| c.iter().any(|x| x == "project-icon-own")) }

/// One row of a project's menu: its id ("open", "icon", "remove", "add", "pick:<alias>"), words, icon.
#[derive(Clone, Debug, PartialEq)]
pub struct Row { pub id: String, pub title: String, pub icon: Option<IconName>, pub danger: bool, pub sep: bool, pub disabled: bool, pub ticked: bool }

fn row(id: &str, title: &str, icon: Option<IconName>) -> Row { Row { id: id.into(), title: title.into(), icon, danger: false, sep: false, disabled: false, ticked: false } }

/// A project's own rows (shlProjectRows): Open from the rail; the owner's Icon…
/// (unavailable until the server has said it can) and, in multi mode, Remove project….
pub fn project_rows(from_rail: bool, collab: bool, multi: bool, icon: Option<bool>) -> Vec<Row> {
    let mut rows = Vec::new();
    if from_rail { rows.push(row("open", "Open", Some(IconName::Folder))); }
    if !collab {
        rows.push(Row { disabled: icon != Some(true), ..row("icon", "Icon\u{2026}", Some(IconName::Image)) });
        if multi { rows.push(Row { danger: true, ..row("remove", "Remove project\u{2026}", Some(IconName::Trash)) }); }
    }
    rows
}

/// The switcher's rows (shlSwitcher): every project, the open one ticked; the
/// open project's own rows; Add project (the owner's).
pub fn switcher_rows(projects: &[(String, String)], open: &str, collab: bool, multi: bool, icon: Option<bool>) -> Vec<Row> {
    // (The menu draws the tick of the open one: its row has no icon of its own.)
    let mut rows: Vec<Row> = projects.iter().map(|(a, n)| Row { ticked: a == open, ..row(&format!("pick:{a}"), if n.is_empty() { a } else { n }, None) }).collect();
    if !open.is_empty() {
        let own = project_rows(false, collab, multi, icon);
        for (i, mut r) in own.into_iter().enumerate() { r.sep = i == 0; rows.push(r); }
    }
    if !collab { rows.push(Row { sep: true, ..row("add", "Add project", Some(IconName::Plus)) }); }
    rows
}

/// The menu's rows (menu.rs): its title and line, then the rows.
fn menu_rows(title: &str, line: &str, rows: &[Row]) -> Vec<w::MenuRow> {
    let mut out = vec![w::MenuRow::title(title.to_string())];
    if !line.is_empty() { out.push(w::MenuRow::desc_line(line.to_string())); }
    out.extend(rows.iter().map(|r| {
        let mut m = w::MenuRow::item(r.id.clone(), r.title.clone()).off(r.disabled).on(r.ticked);
        if let Some(i) = &r.icon { m = m.icon(i.clone()); }
        if r.danger { m = m.danger(); }
        if r.sep { m = m.sep(); }
        // Icon… unavailable says why (as the web's reason).
        if r.id == "icon" && r.disabled { m = m.desc("Not supported by this server"); }
        m
    }));
    out
}

fn opts(opener: &'static str) -> w::MenuOpts { w::MenuOpts { opener: Some(opener.into()), ..Default::default() } }

/// What a row does, for the project `alias`.
fn act(stores: &Stores, alias: &str, id: &str, window: &mut Window, cx: &mut App) {
    match id {
        "open" => { let a = alias.to_string(); stores.projects.update(cx, |p, cx| p.pick(&a, cx)); stores.nav.update(cx, |n, cx| if n.tab == "inbox" { n.show_tab("workbench", cx); }); }
        "icon" => crate::icon_dlg::open(alias, window, cx),
        "remove" => remove(stores, alias, window, cx),
        "add" => { registry::run_action(stores, "add-project", window, cx); }
        p if p.starts_with("pick:") => { let a = p[5..].to_string(); stores.projects.update(cx, |p, cx| p.pick(&a, cx)); stores.nav.update(cx, |n, cx| if n.tab == "inbox" { n.show_tab("workbench", cx); }); }
        _ => {}
    }
}

/// The rail item's menu, beside it: its name, its line, its rows.
pub fn open_for(stores: &Stores, alias: &str, place: w::Placement, cx: &mut App) {
    let p = stores.projects.read(cx);
    let Some(pr) = p.list.iter().find(|x| x.alias == alias) else { return };
    let (title, line) = (pr.name.clone(), crundi_core::project::line(&pr.name, &pr.facts, false));
    let rows = project_rows(true, p.collaborator(), p.mode != "single", can_icon(cx));
    let (s, a) = (stores.clone(), alias.to_string());
    w::open_menu(cx, place, menu_rows(&title, &line, &rows), w::MenuOpts::default(), move |id, window, cx| act(&s, &a, &id, window, cx));
}

/// `Project ▾`: the switcher, under it ("Switch project").
pub fn open_switcher(stores: &Stores, place: w::Placement, closed: Option<std::rc::Rc<dyn Fn(&mut Window, &mut App)>>, cx: &mut App) {
    let p = stores.projects.read(cx);
    let list: Vec<(String, String)> = p.list.iter().map(|x| (x.alias.clone(), x.name.clone())).collect();
    let open = p.open.clone();
    let (title, line) = p.list.iter().find(|x| x.alias == open).map(|x| (x.name.clone(), crundi_core::project::line(&x.name, &x.facts, false))).unwrap_or_else(|| ("Projects".into(), String::new()));
    let rows = switcher_rows(&list, &open, p.collaborator(), p.mode != "single", can_icon(cx));
    let s = stores.clone();
    w::open_menu(cx, place, menu_rows(&title, &line, &rows), w::MenuOpts { closed, ..opts("shl-proj") }, move |id, window, cx| act(&s, &open, &id, window, cx));
}

/// Remove a project (removeProject), asked first: "Remove Atlas?", its files stay.
pub fn remove(stores: &Stores, alias: &str, window: &mut Window, cx: &mut App) {
    let name = stores.projects.read(cx).list.iter().find(|p| p.alias == alias).map(|p| p.name.clone()).unwrap_or_else(|| alias.to_string());
    let (s, alias) = (stores.clone(), alias.to_string());
    w::ask_confirm(window, cx, w::Ask { title: format!("Remove {name}?").into(), message: "Its files stay where they are".into(), ok: "Remove".into(), danger: true, ..Default::default() }, move |ok, _, cx| {
        if !ok { return; }
        let (s, alias, name) = (s.clone(), alias.clone(), name.clone());
        let path = format!("/api/projects/{}", crate::rail::enc(&alias));
        crate::call(cx, move |api| api.delete(&path), move |r, cx| match r {
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()) != Some(false) => {
                s.projects.update(cx, |p, cx| p.removed(&alias, cx));
                crate::load_projects(&s, cx);
                let n = v.get("servicesRemoved").and_then(|n| n.as_u64()).unwrap_or(0);
                crate::toast(cx, format!("Removed \"{name}\"{}", if n > 0 { format!(" and {n} service(s)") } else { String::new() }), w::Toast::Success);
            }
            Ok(v) => crate::toast(cx, format!("Failed to remove project: {}", v.get("error").and_then(|e: &Value| e.as_str()).unwrap_or("Unknown error")), w::Toast::Error),
            Err(e) => crate::toast(cx, format!("Failed to remove project: {e}"), w::Toast::Error),
        });
    });
}

#[cfg(test)]
mod tests {
    use super::{project_rows, switcher_rows};

    #[test]
    fn the_rows_as_the_web_has_them() {
        let ids = |r: &[super::Row]| r.iter().map(|x| x.id.clone()).collect::<Vec<_>>();
        // The rail's: Open, Icon… (unavailable until the server says), Remove project… in multi mode.
        let r = project_rows(true, false, true, None);
        assert_eq!(ids(&r), ["open", "icon", "remove"]);
        assert!(r[1].disabled && r[2].danger && r[1].title == "Icon\u{2026}");
        assert!(!project_rows(true, false, false, Some(true))[1].disabled);
        assert_eq!(ids(&project_rows(true, false, false, Some(true))), ["open", "icon"]);
        // A collaborator: Open alone.
        assert_eq!(ids(&project_rows(true, true, true, Some(true))), ["open"]);
        // The switcher: the projects (the open one ticked), its own rows, Add project.
        let list = vec![("atlas".to_string(), "Atlas".to_string()), ("web".to_string(), String::new())];
        let s = switcher_rows(&list, "atlas", false, true, Some(true));
        assert_eq!(ids(&s), ["pick:atlas", "pick:web", "icon", "remove", "add"]);
        assert!(s[0].ticked && !s[1].ticked && s[1].title == "web" && s[2].sep && s[4].sep);
        // No project open: the projects and Add project; a collaborator has no Add.
        assert_eq!(ids(&switcher_rows(&list, "", false, true, None)), ["pick:atlas", "pick:web", "add"]);
        assert_eq!(ids(&switcher_rows(&list, "atlas", true, true, None)), ["pick:atlas", "pick:web"]);
    }
}
