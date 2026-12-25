//! The panels in a window of their own, remembered between runs
//! (docs/build/redesign-8-windows.md 3.5): `windows.json` in the config
//! folder, by server and person, never in session.json (an older client
//! writes that back without the fields it does not know). For each window:
//! its project and panel, its size, maximised, and its position and screen
//! where the system tells them. An older client never reads it; a file that
//! cannot be read is empty.
//!
//! `place` puts a remembered window on the screens there are now: on its own
//! screen if it is still there, else on the main window's; never larger than
//! the screen, its header always in reach.

use serde::{Deserialize, Serialize};
use std::{collections::HashMap, path::PathBuf};

/// At most this many windows are opened again at a start.
pub const MOST: usize = 12;
/// The smallest panel window (DS › Panels in their own window).
pub const MIN_W: f32 = 360.;
pub const MIN_H: f32 = 240.;
/// How much of a header must stay on the screen, across and down.
const REACH_W: f32 = 120.;
const REACH_H: f32 = 40.;

/// One panel window as it was last seen.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Entry {
    pub project: String,
    pub key: String,
    pub w: f32,
    pub h: f32,
    #[serde(default)]
    pub max: bool,
    /// Where it was from its screen's top left corner, when the system said
    /// (not on Wayland).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<(f32, f32)>,
    /// The screen it was on, by name, when the system said.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub screen: String,
}

/// The file: each server and person's list, in the order they were opened.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct File {
    #[serde(default)]
    pub by: HashMap<String, Vec<Entry>>,
}

/// Whose list: the server and the person signed in there (S5: nobody else's).
pub fn account(server: &str, who: &str) -> String { format!("{}|{}", server.trim_end_matches('/'), who) }

fn path() -> PathBuf { crate::store::config_dir().join("windows.json") }

/// The file as it is (empty when missing or broken).
pub fn load() -> File { load_from(&path()) }

fn load_from(p: &std::path::Path) -> File { read(&std::fs::read_to_string(p).unwrap_or_default()) }

/// The file's text read (anything broken: empty).
pub fn read(text: &str) -> File { serde_json::from_str(text).unwrap_or_default() }

/// `account`'s list.
pub fn list(account: &str) -> Vec<Entry> { list_in(&path(), account) }

fn list_in(p: &std::path::Path, account: &str) -> Vec<Entry> { load_from(p).by.remove(account).unwrap_or_default() }

/// `account`'s list written (an empty one is taken out of the file).
pub fn set(account: &str, entries: Vec<Entry>) { set_in(&path(), account, entries) }

fn set_in(p: &std::path::Path, account: &str, entries: Vec<Entry>) {
    let mut f = load_from(p);
    if entries.is_empty() { f.by.remove(account); } else { f.by.insert(account.to_string(), entries); }
    write(p, &f);
}

fn write(p: &std::path::Path, f: &File) {
    if let Some(dir) = p.parent() { let _ = std::fs::create_dir_all(dir); }
    let tmp = p.with_extension("tmp");
    let Ok(text) = serde_json::to_string_pretty(f) else { return };
    if std::fs::write(&tmp, text).is_err() { return; }
    let _ = std::fs::rename(&tmp, p);
}

/// The entries to open again: those whose panel is still there (`exists`),
/// once each, at most `MOST`.
pub fn to_open(list: &[Entry], exists: impl Fn(&Entry) -> bool) -> Vec<Entry> {
    let mut out: Vec<Entry> = Vec::new();
    for e in list {
        if out.len() >= MOST { break; }
        if out.iter().any(|o| o.project == e.project && o.key == e.key) || !exists(e) { continue; }
        out.push(e.clone());
    }
    out
}

/// A screen: its name and its box (x, y, w, h).
#[derive(Clone, Debug, PartialEq)]
pub struct Screen { pub name: String, pub b: (f32, f32, f32, f32) }

/// Where a remembered window opens, on the screens there are now: its own
/// screen if there, else the main window's (`main`, the screen it is on);
/// never larger than that screen nor smaller than the least; moved so its
/// header stays in reach. Without a position (Wayland, or never told): the
/// size alone, the system places it.
pub fn place(e: &Entry, screens: &[Screen], main: Option<&Screen>) -> (Option<(f32, f32)>, (f32, f32)) {
    let screen = screens.iter().find(|s| !e.screen.is_empty() && s.name == e.screen).or(main).or(screens.first());
    let (mut w, mut h) = (e.w.max(MIN_W), e.h.max(MIN_H));
    let Some(s) = screen else { return (e.at, (w, h)) };
    let (sx, sy, sw, sh) = s.b;
    w = w.min(sw.max(MIN_W));
    h = h.min(sh.max(MIN_H));
    let Some((x, y)) = e.at else { return (None, (w, h)) };
    // Where it was from its screen's corner (`at` is kept so): on its own
    // screen where it was, on another as far from that one's corner; pulled
    // in until the header can be reached.
    let (x, y) = (sx + x, sy + y);
    let x = x.clamp(sx - w + REACH_W, sx + sw - REACH_W);
    let y = y.clamp(sy, sy + sh - REACH_H);
    (Some((x, y)), (w, h))
}

/// A window opened at a point (let go there, or a leaf's corner): on the
/// screen that point is on, else the nearest; at its own size, no larger
/// than that screen; moved until it is wholly on it. The screen's index
/// too: the system is told which screen (one that does not hold the
/// window's middle gets the system's default size and place, the whole
/// screen on Windows: round 15's VM start).
pub fn fit(at: (f32, f32), size: (f32, f32), screens: &[Screen]) -> Option<(usize, (f32, f32), (f32, f32))> {
    let dist = |s: &Screen| {
        let (sx, sy, sw, sh) = s.b;
        let dx = if at.0 < sx { sx - at.0 } else if at.0 > sx + sw { at.0 - sx - sw } else { 0. };
        let dy = if at.1 < sy { sy - at.1 } else if at.1 > sy + sh { at.1 - sy - sh } else { 0. };
        dx * dx + dy * dy
    };
    let (i, s) = screens.iter().enumerate().min_by(|a, b| dist(a.1).total_cmp(&dist(b.1)))?;
    let (sx, sy, sw, sh) = s.b;
    let (w, h) = (size.0.min(sw), size.1.min(sh));
    let x = at.0.clamp(sx, sx + sw - w);
    let y = at.1.clamp(sy, sy + sh - h);
    Some((i, (x, y), (w, h)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn e(project: &str, key: &str) -> Entry { Entry { project: project.into(), key: key.into(), w: 600., h: 400., ..Default::default() } }

    #[test]
    fn a_broken_file_is_empty() {
        assert_eq!(read(""), File::default());
        assert_eq!(read("{not json"), File::default());
        assert_eq!(read("[1,2]"), File::default());
        let f = read(r#"{"by":{"https://s|owner":[{"project":"crundi","key":"live:a","w":600,"h":400}]}}"#);
        assert_eq!(f.by["https://s|owner"][0].key, "live:a");
        assert!(!f.by["https://s|owner"][0].max);
    }

    #[test]
    fn each_person_on_each_server_has_their_own() {
        let dir = std::env::temp_dir().join(format!("crundi-pw-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let p = dir.join("windows.json");
        let (a, b) = (account("https://s/", "owner"), account("https://s", "collab:aisha"));
        assert_eq!(a, "https://s|owner");
        set_in(&p, &a, vec![e("crundi", "live:a")]);
        set_in(&p, &b, vec![e("site", "term:t")]);
        assert_eq!(list_in(&p, &a), vec![e("crundi", "live:a")]);
        assert_eq!(list_in(&p, &b)[0].project, "site");
        assert!(list_in(&p, &account("https://other", "owner")).is_empty(), "another server: none");
        set_in(&p, &a, vec![]);
        assert!(!load_from(&p).by.contains_key(&a), "an empty list leaves the file");
        assert_eq!(list_in(&p, &b).len(), 1);
        // Broken on disk: empty, and written over whole by the next change.
        std::fs::write(&p, "{oops").unwrap();
        assert!(list_in(&p, &b).is_empty());
        set_in(&p, &a, vec![e("crundi", "live:z")]);
        assert_eq!(list_in(&p, &a)[0].key, "live:z");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn what_is_opened_again() {
        let mut l: Vec<Entry> = (0..20).map(|i| e("crundi", &format!("live:{i}"))).collect();
        l.insert(1, e("crundi", "live:0"));
        let open = to_open(&l, |e| e.key != "live:3");
        assert_eq!(open.len(), MOST);
        assert_eq!(open[0].key, "live:0");
        assert!(open.iter().filter(|o| o.key == "live:0").count() == 1, "once each");
        assert!(!open.iter().any(|o| o.key == "live:3"), "a panel no longer there is dropped");
    }

    #[test]
    fn placed_on_the_screens_there_are() {
        let left = Screen { name: "DP-1".into(), b: (0., 0., 1920., 1080.) };
        let right = Screen { name: "HDMI-1".into(), b: (1920., 0., 1280., 720.) };
        // Its own screen, where it was.
        let mut w = Entry { at: Some((80., 100.)), screen: "HDMI-1".into(), ..e("p", "live:a") };
        assert_eq!(place(&w, &[left.clone(), right.clone()], Some(&left)), (Some((2000., 100.)), (600., 400.)));
        // Its screen gone: the main window's, at the same offset.
        assert_eq!(place(&w, &[left.clone()], Some(&left)), (Some((80., 100.)), (600., 400.)));
        // Larger than a smaller screen: as large as it.
        w.w = 3000.; w.h = 2000.;
        let (_, s) = place(&w, &[right.clone()], None);
        assert_eq!(s, (1280., 720.));
        // Far off: pulled in so the header can be reached.
        let off = Entry { at: Some((5000., -300.)), screen: "DP-1".into(), ..e("p", "live:b") };
        assert_eq!(place(&off, &[left.clone()], Some(&left)).0, Some((1920. - REACH_W, 0.)));
        let low = Entry { at: Some((100., 1079.)), screen: "DP-1".into(), ..e("p", "live:b") };
        assert_eq!(place(&low, &[left.clone()], Some(&left)).0, Some((100., 1080. - REACH_H)));
        // No position (Wayland): the size alone; never under the least.
        let tiny = Entry { w: 100., h: 50., ..e("p", "live:c") };
        assert_eq!(place(&tiny, &[left], None), (None, (MIN_W, MIN_H)));
    }

    #[test]
    fn a_window_let_go_near_an_edge_stays_wholly_on_that_screen_at_its_size() {
        let one = [Screen { name: "a".into(), b: (0., 0., 1280., 752.) }];
        // Round 15: let go left of the screen, a 399x656 panel.
        assert_eq!(fit((-38., 120.), (399., 656.), &one), Some((0, (0., 96.), (399., 656.))));
        // Inside: where it was let go.
        assert_eq!(fit((300., 50.), (400., 300.), &one), Some((0, (300., 50.), (400., 300.))));
        // Past the right and the bottom: pulled in.
        assert_eq!(fit((1200., 700.), (400., 300.), &one), Some((0, (880., 452.), (400., 300.))));
        // Larger than the screen: the screen's size, at its corner.
        assert_eq!(fit((10., 10.), (2000., 900.), &one), Some((0, (0., 0.), (1280., 752.))));
        assert_eq!(fit((10., 10.), (400., 300.), &[]), None);
    }

    #[test]
    fn a_window_goes_to_the_screen_it_was_let_go_on_or_the_nearest() {
        let two = [Screen { name: "a".into(), b: (0., 0., 1920., 1040.) }, Screen { name: "b".into(), b: (1920., 0., 1280., 1000.) }];
        assert_eq!(fit((2500., 100.), (500., 400.), &two), Some((1, (2500., 100.), (500., 400.))));
        // Near the second's right edge: kept on the second.
        assert_eq!(fit((3150., 900.), (500., 400.), &two), Some((1, (2700., 600.), (500., 400.))));
        // Off both, nearer the first.
        assert_eq!(fit((-300., 500.), (500., 400.), &two), Some((0, (0., 500.), (500., 400.))));
    }
}
