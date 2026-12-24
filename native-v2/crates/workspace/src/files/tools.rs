//! An open file's tools (the web's docTools and docMenu): the same set in a tab, in a narrow Files and in a window. Which
//! there are is pure; a press runs `run`, the menu's rows and the driver the same.

use super::{git_link::{self, GitView}, menus, *};
use crate::wins::{self, FileWin, Host, Shown};
use crundi_core::files as rules;
use crundi_theme::Ico;

/// Where they stand: over a tab, in the narrow head, in a window's head, or in that of a window too narrow for them.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Room { Tab, Narrow, Window, Least }

/// What of a file its tools depend on.
#[derive(Clone, Copy, Debug, Default)]
struct About { svg: bool, source: bool, text: bool, edit: bool, can: bool, save: bool, dirty: bool, saving: bool, git: bool, in_git: bool, win: bool, home: bool, read: bool }

fn about(w: &FileWin, cx: &App) -> About {
    let d = w.doc.as_ref();
    About {
        svg: rules::is_source_picture(&w.file), source: w.source, text: w.text.is_some(), edit: w.edit, can: w.editable(), save: d.is_some_and(|d| d.can_save()), dirty: d.is_some_and(|d| d.dirty || d.gone), saving: d.is_some_and(|d| d.saving),
        git: w.shown != Shown::Loading && git_link::can(&w.project, &w.file, cx), in_git: w.in_git, win: w.host == Host::Win, home: w.project == crundi_shell::project(cx), read: w.kind == "view",
    }
}

type Tool = (&'static str, Ico, &'static str);

/// The icon buttons, in order; "save" is where Save stands.
fn tools(a: &About, room: Room) -> Vec<Tool> {
    let (more, save) = (("more", Ico::More, "More"), ("save", Ico::Check, "Save"));
    let shows_save = a.can && (a.dirty || a.saving || (a.win && a.edit));
    let mut t: Vec<Tool> = vec![];
    match room {
        Room::Tab | Room::Window => {
            if a.svg && !a.source { t.push(("source", Ico::Pencil, "Edit the source")); }
            if a.git { t.push(("history", Ico::History, "File history")); t.push(("blame", Ico::User, "Blame")); }
            t.push(("download", Ico::Download, "Download"));
            if !a.win { t.push(("window", Ico::Window, "Open in a window")); } else if a.home { t.push(("dock", Ico::Dock, "Put it back in the Files tab")); }
            t.push(more);
            if shows_save { t.push(save); }
        }
        // "..." has them all, so Fill and Close stay.
        Room::Least => { t.push(more); if shows_save { t.push(save); } }
        Room::Narrow => {
            if a.can && !a.edit { t.push(("edit", Ico::Pencil, "Edit")); } else if a.svg && !a.source { t.push(("source", Ico::Pencil, "Edit the source")); }
            if a.read { t.push(("download", Ico::Download, "Download")); }
            if shows_save { t.push(save); }
            t.push(more);
        }
    }
    t
}

fn rows(name: &str, a: &About) -> Vec<w::MenuRow> {
    let item = |id: &str, label: &'static str, icon: IconName| w::MenuRow::item(id, label).icon(icon);
    let mut out = vec![w::MenuRow::title(name.to_string())];
    if a.text { out.push(item("find", "Find", IconName::Search).key("Ctrl F")); }
    if a.svg { out.push(if a.source { item("picture", "Show the picture", IconName::Image) } else { item("source", "Edit the source", IconName::Pencil) }); }
    let mut g = vec![];
    if a.git && a.in_git { g.push(item("git", "Open in Git", IconName::GitCompare)); }
    if a.git { g.push(item("history", "File history", IconName::Clock)); g.push(item("blame", "Blame", IconName::User)); }
    let n = out.len();
    for (i, r) in g.into_iter().enumerate() { out.push(if i == 0 && n > 1 { r.sep() } else { r }); }
    let path = item("path", "Copy the path", IconName::Copy);
    out.push(if out.len() > 1 { path.sep() } else { path });
    out.push(item("download", "Download", IconName::Download));
    if !a.win { out.push(item("window", "Open in a window", IconName::Square)); } else if a.home { out.push(item("dock", "Put it back in the Files tab", IconName::Dock)); }
    out.push(item("again", "Read it again", IconName::RefreshCw));
    out
}

/// The menu's rows for a file, now.
pub fn menu(id: u32, cx: &App) -> Vec<w::MenuRow> {
    wins::layer(cx).and_then(|l| l.read(cx).get(id).map(|wn| rows(&base_name(&wn.file), &about(wn, cx)))).unwrap_or_default()
}

/// A tool or a row of the menu.
pub fn run(id: u32, what: &str, window: &mut Window, cx: &mut App) {
    let Some(l) = wins::layer(cx) else { return };
    let Some((project, file, size)) = l.read(cx).get(id).map(|w| (w.project.clone(), w.file.clone(), w.size)) else { return };
    match what {
        "edit" => { l.update(cx, |l, cx| l.set_edit(id, cx)); wins::give_keys(id, cx); }
        "save" => l.update(cx, |l, cx| l.save(id, cx)),
        "source" => wins::as_source(id, true, cx),
        "picture" => l.update(cx, |l, cx| l.ask_picture(id, cx)),
        "find" => if let Some(b) = l.read(cx).get(id).and_then(|w| w.body.clone()) { b.update(cx, |b, cx| b.open_find(window, cx)) },
        "history" => git_link::go(&project, &file, GitView::History, cx),
        "blame" => git_link::go(&project, &file, GitView::Blame, cx),
        "git" => git_link::go(&project, &file, GitView::Diff, cx),
        "download" => download(&project, &file, size, cx),
        "path" => menus::copy_paths(&project, &[file], cx),
        "window" => { l.update(cx, |l, cx| l.undock(id, cx)); wins::give_keys(id, cx); }
        "dock" => wins::dock(id, cx),
        "again" => l.update(cx, |l, cx| l.ask_read_again(id, cx)),
        _ => {}
    }
}

/// The tools drawn.
pub fn row(id: u32, room: Room, window: &mut Window, cx: &mut App) -> Div {
    let d = div().flex().flex_none().items_center().gap(if matches!(room, Room::Window | Room::Least) { T::S_05 } else { T::S_1 });
    let Some((a, word)) = wins::layer(cx).and_then(|l| l.read(cx).get(id).map(|w| (about(w, cx), w.word()))) else { return d };
    let mut d = d;
    for (what, icon, label) in tools(&a, room) {
        d = match what {
            "more" => {
                let at = w::Anchor::of(ElementId::from(("doc-more", id as usize)), window, cx);
                let opener = SharedString::from(format!("doc-more-{id}"));
                let a2 = at.clone();
                d.child(div().relative().child(at.measure()).child(w::ico_button("tool-more", icon, label).on_click(move |e, _, cx| {
                    let rows = menu(id, cx);
                    w::open_menu(cx, w::Placement::BelowEnd(a2.bounds()), rows, w::MenuOpts { keyboard: e.is_keyboard(), opener: Some(opener.clone()), ..Default::default() }, move |what, window, cx| run(id, &what, window, cx));
                })))
            }
            "save" if a.saving => d.child(w::busy("tool-save", "Saving\u{2026}", w::Kind::Primary, w::Ctl::Small).ml(T::S_1)),
            "save" => d.child(w::disabled(w::small_button("tool-save", word.trim_end_matches(" \u{2713}").to_string(), None, w::Kind::Primary), !a.save).tooltip("Ctrl S").ml(T::S_1).on_click(move |_, window, cx| run(id, "save", window, cx))),
            _ => d.child(w::ico_button(SharedString::from(format!("tool-{what}")), icon, label).on_click(move |_, window, cx| run(id, what, window, cx))),
        };
    }
    d
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn ids(t: &[Tool]) -> String { t.iter().map(|t| t.0).collect::<Vec<_>>().join(" ") }
    fn menu_ids(a: &About) -> String { rows("a", a).iter().map(|r| format!("{}{}", if r.sep { "| " } else { "" }, if r.id.is_empty() { "#" } else { &r.id })).collect::<Vec<_>>().join(" ") }

    #[test]
    fn the_tools_of_a_file_by_where_it_is() {
        let a = About { text: true, edit: true, can: true, home: true, ..Default::default() };
        assert_eq!(ids(&tools(&a, Room::Tab)), "download window more", "nothing to save: no Save");
        let typed = About { dirty: true, save: true, git: true, ..a };
        assert_eq!(ids(&tools(&typed, Room::Tab)), "history blame download window more save");
        assert_eq!(ids(&tools(&About { win: true, ..a }, Room::Window)), "download dock more save", "a window has it always");
        assert_eq!(ids(&tools(&About { win: true, home: false, ..typed }, Room::Least)), "more save");
        assert_eq!(ids(&tools(&About { edit: false, ..a }, Room::Narrow)), "edit more", "read first");
        assert_eq!(ids(&tools(&typed, Room::Narrow)), "save more");
        let svg = About { svg: true, read: true, home: true, ..Default::default() };
        assert_eq!((ids(&tools(&svg, Room::Tab)), ids(&tools(&svg, Room::Narrow))), ("source download window more".into(), "source download more".into()));
        // Read only: nothing that writes.
        assert_eq!(ids(&tools(&About { can: false, ..a }, Room::Narrow)), "more");
    }

    #[test]
    fn a_files_menu() {
        let a = About { text: true, can: true, home: true, ..Default::default() };
        assert_eq!(menu_ids(&a), "# find | path download window again");
        assert_eq!(menu_ids(&About { git: true, in_git: true, win: true, ..a }), "# find | git history blame | path download dock again");
        assert_eq!(menu_ids(&About { svg: true, text: false, win: true, home: false, ..a }), "# source | path download again");
        assert_eq!(menu_ids(&About { svg: true, source: true, ..a }), "# find picture | path download window again");
    }
}
