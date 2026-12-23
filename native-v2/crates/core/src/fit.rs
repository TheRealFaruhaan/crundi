//! Ports the top bar's fold by fit (shlTopFit, src/webapp-html.js; F236, F243) and the tabs' fold into More
//! (shlTabsFit and shlMoreMarks; redesign-2.md 3.5). Widths are the caller's, measured when a label, a mark or the
//! window changes; nothing here measures or runs on a clock.

/// The top bar's steps, in the web's order (`shl-top--f1` to `f6`), each keeping the ones before it. The project's
/// name is the last to give way: it is not a step.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TopFold {
    /// 1: the widget chips folded into "Widgets n".
    pub chips: bool,
    /// 2: the meters' pace word and reset gone.
    pub pace_word: bool,
    /// 3: the meters stacked, as the phone's pair.
    pub stacked: bool,
    /// 4: the connection's word gone (the dot stays).
    pub conn_word: bool,
    /// 5: the Telegram pill gone (the connection's popover still says it).
    pub telegram: bool,
    /// 6: a stale sample's "last known" words into the dot.
    pub stale_words: bool,
}

/// The last step.
pub const TOP_STEPS: usize = 6;

impl TopFold {
    /// The folds of step `n` (0: nothing folded; past 6 is 6).
    pub fn at(n: usize) -> Self {
        TopFold { chips: n >= 1, pace_word: n >= 2, stacked: n >= 3, conn_word: n >= 4, telegram: n >= 5, stale_words: n >= 6 }
    }
}

/// The step the bar takes: the first whose right side fits. `widths[i]` is what the bar needs at step i (0 to 6;
/// fewer when the later steps change nothing), `room` what it has once the name keeps its least. When even the
/// last step does not fit, the last step (the row then overflows past the name's least, as on the web).
pub fn top_step(widths: &[f32], room: f32) -> usize {
    if widths.is_empty() {
        return 0;
    }
    widths.iter().position(|w| *w <= room + 0.5).unwrap_or(widths.len() - 1).min(TOP_STEPS)
}

/// The tabs that fold, in the web's order: This server's from the right (Settings first), then the project's from
/// the right (Schedule … Git). Workbench and "+" are not in it: they never fold.
pub const FOLD_ORDER: [&str; 17] = [
    "settings", "secrets", "info", "browsers", "workers", "homepool", "docker", "services",
    "schedule", "factories", "widgets", "media", "mindmap", "notes", "kanban", "files", "git",
];

/// One tab as the bar has it: its key, its measured width (with the bar's gap), and its group.
#[derive(Clone, Debug, PartialEq)]
pub struct TabW {
    pub key: String,
    pub w: f32,
    pub server: bool,
}

/// What the tabs' bar has: what never folds ("+" and the drawer's toggle), the "This server" label with its
/// divider, More, and the room.
#[derive(Clone, Copy, Debug, Default)]
pub struct TabsRoom {
    pub fixed: f32,
    pub group: f32,
    pub more: f32,
    pub room: f32,
}

/// The fold: which tabs go into More, whether More shows, and whether the "This server" label stays.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TabsFold {
    /// The folded tabs in the bar's order (as More lists them), whatever order they folded in.
    pub folded: Vec<String>,
    pub more: bool,
    pub group: bool,
}

/// The tabs' fold. `tabs` are the available ones (shown, not absent, not hidden from a collaborator) in the bar's
/// order; `active` never folds (it keeps its place and the next one in the order folds instead). The group's
/// label and divider go with the last of its tabs and give their room back.
pub fn fold_tabs(tabs: &[TabW], r: TabsRoom, active: &str) -> TabsFold {
    let server = tabs.iter().filter(|t| t.server).count();
    let mut used = r.fixed + tabs.iter().map(|t| t.w).sum::<f32>() + if server > 0 { r.group } else { 0.0 };
    let mut folded: Vec<String> = Vec::new();
    if used > r.room {
        used += r.more;
        let mut left = server;
        for name in FOLD_ORDER {
            if used <= r.room {
                break;
            }
            let Some(t) = tabs.iter().find(|t| t.key == name) else { continue };
            if t.key == active {
                continue;
            }
            folded.push(t.key.clone());
            used -= t.w;
            if t.server {
                left -= 1;
                if left == 0 {
                    used -= r.group;
                }
            }
        }
    }
    let group = tabs.iter().any(|t| t.server && !folded.contains(&t.key));
    // They fold from the right, Settings first; More lists them as the bar has them (W shlMoreRows).
    let folded: Vec<String> = tabs.iter().filter(|t| folded.contains(&t.key)).map(|t| t.key.clone()).collect();
    TabsFold { more: !folded.is_empty(), group, folded }
}

/// A tab's mark as More reports it: a count, or the update dot.
#[derive(Clone, Debug, PartialEq)]
pub enum Mark {
    Count(String),
    Update,
}

/// More's own mark and words. `inside`: the open tab is one More holds (More is pressed). `dot`: Some(true) a warn
/// dot (a folded tab has a count), Some(false) an ok dot (only an update), None no dot. `title` is also its label:
/// "More tabs: Factories 3; Settings, update available".
#[derive(Clone, Debug, PartialEq)]
pub struct MoreMarks {
    pub inside: bool,
    pub dot: Option<bool>,
    pub title: String,
}

/// More's marks for the folded tabs (label, mark), in the bar's order.
pub fn more_marks(folded: &[(&str, Option<Mark>)], active_folded: bool) -> MoreMarks {
    let marked: Vec<&(&str, Option<Mark>)> = folded.iter().filter(|(_, m)| m.is_some()).collect();
    let dot = if marked.is_empty() { None } else { Some(marked.iter().any(|(_, m)| matches!(m, Some(Mark::Count(_))))) };
    let words: Vec<String> = marked
        .iter()
        .map(|(l, m)| match m {
            Some(Mark::Count(n)) => format!("{l} {n}"),
            _ => format!("{l}, update available"),
        })
        .collect();
    let title = if words.is_empty() { "More tabs".to_string() } else { format!("More tabs: {}", words.join("; ")) };
    MoreMarks { inside: active_folded, dot, title }
}

/// A row of More's menu.
#[derive(Clone, Debug, PartialEq)]
pub enum MoreRow<'a> {
    Tab(&'a str),
    Sep,
    Group(&'static str),
}

/// More's menu: the project's folded tabs, then (after a divider when there were some) "This server" and its own.
pub fn more_rows<'a>(folded: &[(&'a str, bool)]) -> Vec<MoreRow<'a>> {
    let mut rows: Vec<MoreRow<'a>> = folded.iter().filter(|(_, s)| !s).map(|(k, _)| MoreRow::Tab(k)).collect();
    let srv: Vec<&'a str> = folded.iter().filter(|(_, s)| *s).map(|(k, _)| *k).collect();
    if !srv.is_empty() {
        if !rows.is_empty() {
            rows.push(MoreRow::Sep);
        }
        rows.push(MoreRow::Group("This server"));
        rows.extend(srv.into_iter().map(MoreRow::Tab));
    }
    rows
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn top_bar_steps() {
        assert_eq!(TopFold::at(0), TopFold::default());
        assert_eq!(TopFold::at(3), TopFold { chips: true, pace_word: true, stacked: true, ..TopFold::default() });
        assert!(TopFold::at(9).stale_words);
        let w = [900.0, 780.0, 700.0, 620.0, 580.0, 560.0, 540.0];
        assert_eq!(top_step(&w, 1000.0), 0);
        assert_eq!(top_step(&w, 900.0), 0);
        assert_eq!(top_step(&w, 899.0), 1);
        assert_eq!(top_step(&w, 600.0), 4);
        assert_eq!(top_step(&w, 100.0), 6);
        // Fewer forms (no Telegram pill, nothing stale): the last given is the last step.
        assert_eq!(top_step(&w[..5], 100.0), 4);
        assert_eq!(top_step(&[], 100.0), 0);
    }

    fn bar() -> Vec<TabW> {
        let p = ["workbench", "git", "files", "kanban", "notes", "mindmap", "media", "widgets", "factories", "schedule"];
        let s = ["services", "docker", "homepool", "browsers", "info", "secrets", "settings"];
        p.iter().map(|k| TabW { key: k.to_string(), w: 80.0, server: false }).chain(s.iter().map(|k| TabW { key: k.to_string(), w: 80.0, server: true })).collect()
    }

    #[test]
    fn tabs_fold_from_the_right_server_first() {
        let tabs = bar();
        let room = |room| TabsRoom { fixed: 30.0, group: 90.0, more: 70.0, room };
        // 17 tabs of 80, "+" 30, the group 90: 1480 fits as it is.
        assert_eq!(fold_tabs(&tabs, room(1480.0), "workbench"), TabsFold { folded: vec![], more: false, group: true });
        // 40 short: More comes (70), so two go: Settings and Secrets.
        let f = fold_tabs(&tabs, room(1440.0), "workbench");
        assert_eq!(f.folded, ["secrets", "settings"]);
        assert!(f.more && f.group);
        // The active tab keeps its place; the next one folds instead.
        assert_eq!(fold_tabs(&tabs, room(1440.0), "settings").folded, ["info", "secrets"]);
        // The last of This server's takes the group's label with it.
        let f = fold_tabs(&tabs, room(800.0), "git");
        assert!(!f.group && f.folded.contains(&"services".to_string()));
        // Workbench never folds, even with no room at all; the active one neither.
        let f = fold_tabs(&tabs, room(0.0), "kanban");
        assert!(!f.folded.contains(&"workbench".to_string()) && !f.folded.contains(&"kanban".to_string()));
        // All the others: 16 in the order are on the bar (Workers is not), less the active one.
        assert_eq!(f.folded.len(), 15);
    }

    #[test]
    fn more_lists_the_folded_tabs_in_the_bars_order() {
        let tabs = bar();
        let room = |room| TabsRoom { fixed: 30.0, group: 90.0, more: 70.0, room };
        // Every one of This server's folds (Settings first, Services last); More lists them as the bar does.
        let f = fold_tabs(&tabs, room(1000.0), "workbench");
        assert_eq!(f.folded, ["services", "docker", "homepool", "browsers", "info", "secrets", "settings"]);
        // Deeper, the project's come first in More as on the bar, then This server's.
        let f = fold_tabs(&tabs, room(700.0), "workbench");
        let at = |k: &str| f.folded.iter().position(|x| x == k).unwrap();
        assert!(at("schedule") < at("services") && at("factories") < at("schedule") && at("services") < at("docker") && at("secrets") < at("settings"));
        let rows = more_rows(&f.folded.iter().map(|k| (k.as_str(), tabs.iter().any(|t| t.key == *k && t.server))).collect::<Vec<_>>());
        let ks: Vec<&str> = rows.iter().filter_map(|r| if let MoreRow::Tab(k) = r { Some(*k) } else { None }).collect();
        assert_eq!(ks, f.folded.iter().map(String::as_str).collect::<Vec<_>>());
    }

    #[test]
    fn more_words_and_rows() {
        let m = more_marks(&[("Factories", Some(Mark::Count("3".into()))), ("Info", None), ("Settings", Some(Mark::Update))], true);
        assert_eq!(m, MoreMarks { inside: true, dot: Some(true), title: "More tabs: Factories 3; Settings, update available".into() });
        assert_eq!(more_marks(&[("Settings", Some(Mark::Update))], false).dot, Some(false));
        assert_eq!(more_marks(&[("Info", None)], false), MoreMarks { inside: false, dot: None, title: "More tabs".into() });
        assert_eq!(more_rows(&[("git", false), ("settings", true)]), [MoreRow::Tab("git"), MoreRow::Sep, MoreRow::Group("This server"), MoreRow::Tab("settings")]);
        assert_eq!(more_rows(&[("settings", true)]), [MoreRow::Group("This server"), MoreRow::Tab("settings")]);
    }
}
