//! The table of Settings' pages, the web's `ORDER` (docs/build/redesign-8-4b.md
//! 16.2), and what a page is to the frame. A page is one line here and one
//! file: its `make` stays where it is when its screen is built anew.

use super::{chats, config, device, general, kid, local, notify, phone, pin, prompt, server, sessions, signin, voice};
use crate::compat::AreaEvent;
use crundi_theme::Ico;
use gpui::*;
use serde_json::Value;
use std::time::Duration;

/// A page read longer ago than this is read again when it is opened, if
/// nothing in it is touched.
pub const STALE: Duration = Duration::from_secs(5);

pub struct Page {
    pub id: &'static str,
    /// Its group in the list ("" for the last, which has no name).
    pub group: &'static str,
    pub title: &'static str,
    pub icon: Ico,
    /// Is it there at all, by what is known (`know`) and by the slots?
    pub when: fn(&App) -> bool,
    /// The line under its name: only where there is news.
    pub news: fn(&App) -> Option<SharedString>,
    pub make: fn(&mut Window, &mut App) -> Box<dyn PageView>,
    /// It opens something else than a page (What's new): the row does this.
    pub act: Option<fn(&mut App)>,
}

/// A page, made when it is first opened and kept: its own entity, its own
/// load, its own dirty state. The frame draws what stands round it (the bar
/// with Back, the foot) and asks "Leave this page?"; the page draws its
/// column, `w::view_page(id).form().scroll(&its handle).section(…)`, and
/// notifies itself alone (the frame round it is drawn with it).
pub trait PageView {
    fn view(&self) -> AnyView;
    /// It is on show now: from the list, by `settings::open`, or because the
    /// person came back to the tab (not then where it is `dirty` or in a
    /// `step`). Read it when it was read more than `STALE` ago and nothing in
    /// it is touched; what it shows stays until the answer is there.
    fn opened(&self, cx: &mut App);
    /// Something typed here is not saved: "Leave this page?" comes first.
    fn dirty(&self, cx: &App) -> bool;
    fn save(&self, window: &mut Window, cx: &mut App);
    /// The driver: one of the page's controls by its name (false: not mine).
    /// `ops:settings-do <name> <args>`; a text box is `field <name> <text>`
    /// (`ops:settings-field`). The page on show is asked first.
    fn act(&self, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> bool;
    /// The driver's view of it: `areas.ops.settings.pages.<id>`.
    fn state(&self, cx: &App) -> Value;

    // What only some pages have.

    /// The question's words, where "What you changed here is not saved." is
    /// not what would be lost.
    fn lost(&self, _cx: &App) -> Option<SharedString> { None }
    /// The person left what was typed: it goes back to what is saved.
    fn forget(&self, _cx: &mut App) {}
    /// Another page (or the list alone) took its place: what waits or records stops.
    fn left(&self, _cx: &mut App) {}
    /// The tab went out of sight with this page on it.
    fn hidden(&self, _cx: &mut App) {}
    /// The buttons of its foot, `w::primary("…", "Save")`.
    fn foot(&self, _window: &mut Window, _cx: &mut App) -> Vec<AnyElement> { vec![] }
    /// The buttons at its bar's right.
    fn tools(&self, _window: &mut Window, _cx: &mut App) -> Vec<AnyElement> { vec![] }
    /// One step further in (a skill, a voice): its name in the bar, after the page's.
    fn step(&self, _cx: &App) -> Option<SharedString> { None }
    /// Back out of that step (it asks itself, where words would be lost).
    fn up(&self, _window: &mut Window, _cx: &mut App) {}
    /// What it shows may be old, however fresh it was read.
    fn stale(&self, _cx: &mut App) {}
    /// A live event, for every page made so far.
    fn event(&self, _e: &AreaEvent, _cx: &mut App) {}
    /// Another project was opened.
    fn project(&self, _alias: &str, _cx: &mut App) {}
}

fn always(_: &App) -> bool { true }
fn nothing(_: &App) -> Option<SharedString> { None }

/// The list, in its order.
pub const PAGES: &[Page] = &[
    Page { id: "server", group: "Server", title: "Updates", icon: Ico::Refresh, when: always, news: server::news, make: server::make, act: None },
    Page { id: "config", group: "Server", title: "Configuration", icon: Ico::Server, when: always, news: nothing, make: config::make, act: None },
    Page { id: "backup", group: "Server", title: "Backup and restore", icon: Ico::Archive, when: always, news: nothing, make: crate::skills::make_backup, act: None },
    Page { id: "chats", group: "Claude", title: "New chats", icon: Ico::MessageSquare, when: chats::when, news: nothing, make: chats::make, act: None },
    Page { id: "prompt", group: "Claude", title: "System prompt", icon: Ico::FileText, when: always, news: nothing, make: prompt::make, act: None },
    Page { id: "skills", group: "Claude", title: "Skills", icon: Ico::Book, when: always, news: nothing, make: crate::skills::make_skills, act: None },
    Page { id: "general", group: "Claude", title: "Usage and idle panes", icon: Ico::Clock, when: always, news: nothing, make: general::make, act: None },
    Page { id: "voice", group: "Cru", title: "Voice assistant", icon: Ico::Mic, when: always, news: nothing, make: voice::make, act: None },
    Page { id: "kid", group: "Cru", title: "Kid mode", icon: Ico::Smile, when: kid::when, news: kid::news, make: kid::make, act: None },
    Page { id: "notifications", group: "Notifications", title: "Notifications", icon: Ico::Bell, when: always, news: nothing, make: notify::make, act: None },
    Page { id: "signin", group: "Access", title: "Sign-in", icon: Ico::Key, when: always, news: nothing, make: signin::make, act: None },
    Page { id: "pin", group: "Access", title: "PIN and PC lock", icon: Ico::Lock, when: pin::when, news: pin::news, make: pin::make, act: None },
    Page { id: "sessions", group: "Access", title: "Signed-in devices", icon: Ico::Monitor, when: always, news: nothing, make: sessions::make, act: None },
    Page { id: "phone", group: "Access", title: "Phone app", icon: Ico::Smartphone, when: phone::when, news: nothing, make: phone::make, act: None },
    Page { id: "device", group: "This device", title: "This PC", icon: Ico::Monitor, when: always, news: device::news, make: device::make, act: None },
    Page { id: "whatsnew", group: "", title: "What\u{2019}s new", icon: Ico::Star, when: always, news: nothing, make: local::make_whatsnew, act: Some(local::whatsnew) },
];

pub fn page(id: &str) -> Option<&'static Page> { PAGES.iter().find(|p| p.id == id) }

/// The sections Settings had, by their old names: the page each is on now.
pub const OLD: &[(&str, &str)] = &[
    ("server", "server"), ("cc", "server"), ("whatsnew", "whatsnew"), ("sysprompt", "prompt"), ("skills", "skills"), ("usage", "general"), ("voice", "voice"),
    ("channels", "notifications"), ("notify", "notifications"), ("signin", "signin"), ("phone", "phone"), ("session", "sessions"), ("config", "config"),
    ("terminal", "device"), ("backup", "backup"), ("pcworker", "device"), ("desktop", "device"),
];

/// A page by its name, or by the name of a section that is on it now.
pub fn named(name: &str) -> Option<&'static Page> { page(name).or_else(|| OLD.iter().find(|o| o.0 == name).and_then(|o| page(o.1))) }

#[cfg(test)]
mod tests {
    use super::{named, page, OLD, PAGES};
    use core::prelude::v1::test;

    fn web(file: &str) -> String { std::fs::read_to_string(format!("{}/../../../app/vendor/{file}", env!("CARGO_MANIFEST_DIR"))).unwrap() }
    /// The text of `key: '…'` in a line.
    fn of<'a>(line: &'a str, key: &str) -> Option<&'a str> { line.split_once(&format!("{key}: '"))?.1.split('\'').next() }

    /// The table is the web's: its order, its groups, its names, its icons.
    #[test]
    fn the_pages_are_the_webs() {
        let src = web("crundi-settings.js");
        let list = src.split_once("var ORDER = [").unwrap().1.split_once(']').unwrap().0;
        let order: Vec<&str> = list.split(',').map(|t| t.trim().trim_matches('\'')).collect();
        assert_eq!(PAGES.iter().map(|p| p.id).collect::<Vec<_>>(), order);
        let all = [src.clone(), web("crundi-settings-cru.js"), web("crundi-settings-store.js")].concat();
        for p in PAGES {
            let line = all.lines().find(|l| l.contains(&format!("id: '{}', group: '", p.id))).unwrap_or_else(|| panic!("{} is not on the web", p.id));
            assert_eq!(of(line, "group"), Some(p.group), "{}", p.id);
            // This device's name and icon there depend on where it runs.
            if p.id == "device" { assert!(line.contains("'This PC'") && line.contains("'monitor'")); continue; }
            assert_eq!(of(line, "title"), Some(p.title), "{}", p.id);
            assert_eq!(of(line, "icon"), Some(p.icon.name()), "{}", p.id);
        }
    }

    #[test]
    fn an_old_name_finds_its_page() {
        for (old, id) in OLD { assert_eq!(named(old).map(|p| p.id), Some(*id), "{old}"); }
        for p in PAGES { assert_eq!(named(p.id).map(|x| x.id), Some(p.id)); }
        assert!(page("cc").is_none() && named("nothing-such").is_none());
    }
}
