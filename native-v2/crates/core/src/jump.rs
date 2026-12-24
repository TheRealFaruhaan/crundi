//! Ports the jump list's model: shlJumpItems, shlJumpEmpty and shlJumpGo (src/webapp-html.js, "Jump search
//! (phase 2)") with the grouping of CrundiDS.jump (app/vendor/crundi-ds.js); redesign-2.md 3.9.
//!
//! One list, grouped in this order: Panels (open in this project), Chats (of every project, not open here; live,
//! then parked), Cards (this project's, fetched once when it opens), Projects, Tabs. A match is every word of the
//! query, any case, in the item's hay. Each group shows at most 8, then "Show 12 more". An empty query shows the
//! last five places gone to ("Recent"), then the open panels. The screen gives the items; this has no clock and
//! no store: the recent five are a list the caller keeps (session.json).

/// The groups, in their order.
pub const PANELS: &str = "Panels";
pub const CHATS: &str = "Chats";
pub const CARDS: &str = "Cards";
pub const PROJECTS: &str = "Projects";
pub const TABS: &str = "Tabs";
pub const RECENT: &str = "Recent";
/// At most this many a group before "Show n more".
pub const LIMIT: usize = 8;
/// The recent places kept.
pub const RECENT_MAX: usize = 5;
/// The field's words, also its label.
pub const PLACEHOLDER: &str = "Jump to a panel, card or chat";

/// Where an item goes when chosen.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Go {
    /// A panel of this project's workbench, by its cell key.
    Panel(String),
    /// A chat or terminal not open here, by its id.
    Chat(String),
    /// A Kanban card of this project, by its id.
    Card(String),
    /// A project, by its alias.
    Project(String),
    /// A tab, by its key.
    Tab(String),
}

/// One item. `id` is the web's ("p:<key>", "c:<id>", "k:<id>", "j:<alias>", "t:<tab>"), kept as recent.
#[derive(Clone, Debug, PartialEq)]
pub struct Item {
    pub group: String,
    pub id: String,
    pub title: String,
    pub meta: String,
    /// What a query is matched against.
    pub hay: String,
    pub go: Go,
}

/// An open panel: its cell key, header title and kind as the header says it ("Chat", "Terminal", why a parked pane
/// closed, "" for a new panel, else the header's kind or "Panel").
pub fn panel(key: &str, title: &str, kind: &str) -> Item {
    Item { group: PANELS.into(), id: format!("p:{key}"), title: title.into(), meta: kind.into(), hay: format!("{title} {kind}"), go: Go::Panel(key.into()) }
}

/// A chat or terminal of any project, not open here. `title` "" is "Chat" or "Terminal"; `state` its word
/// (`state_word`); `project` the project's name.
pub fn chat(id: &str, title: &str, is_chat: bool, project: &str, state: &str) -> Item {
    let title = if title.is_empty() { if is_chat { "Chat" } else { "Terminal" } } else { title };
    Item { group: CHATS.into(), id: format!("c:{id}"), title: title.into(), meta: format!("{project} \u{b7} {state}"), hay: format!("{title} {project}"), go: Go::Chat(id.into()) }
}

/// A Kanban card: "Untitled" when it has no title; its column's word as meta.
pub fn card(id: &str, title: &str, column: &str) -> Item {
    let t = if title.is_empty() { "Untitled" } else { title };
    Item { group: CARDS.into(), id: format!("k:{id}"), title: t.into(), meta: column.into(), hay: title.into(), go: Go::Card(id.into()) }
}

/// A project: its name (the alias when it has none), "Open" for the one open.
pub fn project(alias: &str, name: &str, open: bool) -> Item {
    let t = if name.is_empty() { alias } else { name };
    Item { group: PROJECTS.into(), id: format!("j:{alias}"), title: t.into(), meta: if open { "Open".into() } else { String::new() }, hay: format!("{name} {alias}"), go: Go::Project(alias.into()) }
}

/// A tab: "This server" for the machine's.
pub fn tab(key: &str, label: &str, server: bool) -> Item {
    Item { group: TABS.into(), id: format!("t:{key}"), title: label.into(), meta: if server { "This server".into() } else { String::new() }, hay: label.into(), go: Go::Tab(key.into()) }
}

/// A chat's or terminal's state word (the web's): why it was parked (the caller's `parked`), "Exited", then its
/// agent state: "Needs input", "Working", "Waiting", "Running", else "Idle".
pub fn state_word(parked: Option<&str>, status: &str, agent_state: Option<&str>) -> String {
    if let Some(why) = parked {
        return why.into();
    }
    if status == "exited" {
        return "Exited".into();
    }
    match agent_state.unwrap_or("running") {
        "needs-input" | "input" => "Needs input",
        "working" => "Working",
        "waiting" => "Waiting",
        "running" => "Running",
        _ => "Idle",
    }
    .into()
}

/// Chats live first, then parked, each kept in its order (the web's stable sort).
pub fn live_first<T>(list: &mut [T], parked: impl Fn(&T) -> bool) {
    list.sort_by_key(|t| parked(t));
}

fn words(q: &str) -> Vec<String> {
    q.to_lowercase().split_whitespace().map(String::from).collect()
}

/// The items a query keeps: every word of it, any case, in the hay (or the title when there is none).
pub fn matches<'a>(items: &'a [Item], query: &str) -> Vec<&'a Item> {
    let w = words(query.trim());
    items
        .iter()
        .filter(|it| {
            let hay = if it.hay.is_empty() { it.title.to_lowercase() } else { it.hay.to_lowercase() };
            w.iter().all(|x| hay.contains(x.as_str()))
        })
        .collect()
}

/// What an empty query shows: the recent places still there (at most five, as "Recent"), then the open panels
/// not among them.
pub fn empty(all: &[Item], recent: &[String]) -> Vec<Item> {
    let mut out: Vec<Item> = recent
        .iter()
        .filter_map(|id| all.iter().find(|i| &i.id == id))
        .take(RECENT_MAX)
        .map(|i| Item { group: RECENT.into(), ..i.clone() })
        .collect();
    let seen: Vec<String> = out.iter().map(|i| i.id.clone()).collect();
    out.extend(all.iter().filter(|i| i.group == PANELS && !seen.contains(&i.id)).cloned());
    out
}

/// The recent list after going to `id`: it first, the rest after it, five at most.
pub fn went(recent: &[String], id: &str) -> Vec<String> {
    std::iter::once(id.to_string()).chain(recent.iter().filter(|x| x.as_str() != id).cloned()).take(RECENT_MAX).collect()
}

/// One line of the shown list.
#[derive(Clone, Debug, PartialEq)]
pub enum Row<'a> {
    /// A group's heading ("" has none).
    Head(&'a str),
    Item(&'a Item),
    /// "Show n more" under a group cut at the limit; choosing it opens that group.
    More { group: &'a str, count: usize },
}

impl Row<'_> {
    /// Up and Down move over these (not the headings).
    pub fn pickable(&self) -> bool {
        !matches!(self, Row::Head(_))
    }
}

/// "Show 12 more".
pub fn more_words(count: usize) -> String {
    format!("Show {count} more")
}

/// The list for what `source` gives (already matched): groups in the order they first come, each at most `limit`
/// unless it is in `wide` (opened by its "Show n more"; typing again closes them all).
pub fn rows<'a>(source: &[&'a Item], wide: &[String], limit: usize) -> Vec<Row<'a>> {
    let mut order: Vec<&'a str> = Vec::new();
    for it in source {
        if !order.contains(&it.group.as_str()) {
            order.push(it.group.as_str());
        }
    }
    let mut out = Vec::new();
    for g in order {
        let all: Vec<&'a Item> = source.iter().copied().filter(|i| i.group == g).collect();
        if !g.is_empty() {
            out.push(Row::Head(g));
        }
        let cut = if wide.iter().any(|w| w == g) { all.len() } else { all.len().min(limit) };
        out.extend(all[..cut].iter().map(|i| Row::Item(i)));
        if all.len() > cut {
            out.push(Row::More { group: g, count: all.len() - cut });
        }
    }
    out
}

/// What shows when the list is empty: "Nothing matches “foo”", or "Nothing to jump to yet" with no query.
pub fn nothing(query: &str) -> String {
    let q = query.trim();
    if q.is_empty() { "Nothing to jump to yet".into() } else { format!("Nothing matches \u{201c}{q}\u{201d}") }
}

/// The keyboard's place after Up (-1) or Down (+1) among `n` pickable rows: it wraps; -1 when there are none.
pub fn step(active: isize, delta: isize, n: usize) -> isize {
    if n == 0 {
        return -1;
    }
    (active + delta).rem_euclid(n as isize)
}

// ─── A link to a factory's run ───

/// An id as the server makes them (the web's `[A-Za-z0-9_-]+`).
pub fn run_id(id: &str) -> bool { (1..=80).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') }

/// The run a link is of: the web's address of one (`<server>/#factory-run=<id>`)
/// or the Inbox's (`/factories/run/<id>`), and the server it names ("" for
/// none: this one).
pub fn run_link(link: &str) -> Option<(&str, &str)> {
    let link = link.trim();
    let (page, id) = link.split_once("#factory-run=").or_else(|| link.split_once("/factories/run/").map(|(p, id)| (p, id.trim_end_matches('/'))))?;
    let page = page.split('?').next().unwrap_or("").trim_end_matches('/');
    let server = page.is_empty() || ["http://", "https://"].iter().any(|p| page.len() >= p.len() && page.as_bytes()[..p.len()].eq_ignore_ascii_case(p.as_bytes()));
    (server && run_id(id)).then_some((page, id))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Vec<Item> {
        let mut v = vec![panel("live:a", "Atlas chat", "Chat"), panel("live:b", "Build", "Terminal")];
        let mut chats = vec![("p1", "Old", true), ("c1", "Notes", false), ("p2", "", true), ("c2", "Release", false)];
        live_first(&mut chats, |c| c.2);
        for (id, t, parked) in chats {
            v.push(chat(id, t, true, "Atlas", &state_word(parked.then_some("Closed while idle"), "running", Some("working"))));
        }
        for i in 0..20 {
            v.push(card(&format!("k{i}"), &format!("Card {i}"), "To do"));
        }
        v.push(project("atlas", "Atlas", true));
        v.push(project("web", "", false));
        v.push(tab("git", "Git", false));
        v.push(tab("settings", "Settings", true));
        v
    }

    #[test]
    fn groups_order_and_limit() {
        let all = sample();
        let got = matches(&all, "");
        let r = rows(&got, &[], LIMIT);
        let heads: Vec<&str> = r.iter().filter_map(|x| if let Row::Head(g) = x { Some(*g) } else { None }).collect();
        assert_eq!(heads, [PANELS, CHATS, CARDS, PROJECTS, TABS]);
        assert!(r.contains(&Row::More { group: CARDS, count: 12 }));
        assert_eq!(more_words(12), "Show 12 more");
        let wide = rows(&got, &[CARDS.to_string()], LIMIT);
        assert_eq!(wide.iter().filter(|x| matches!(x, Row::Item(i) if i.group == CARDS)).count(), 20);
        // Live chats first, then parked, each in its own order; a parked chat says why.
        let chats: Vec<&str> = all.iter().filter(|i| i.group == CHATS).map(|i| i.title.as_str()).collect();
        assert_eq!(chats, ["Notes", "Release", "Old", "Chat"]);
        assert_eq!(all.iter().find(|i| i.id == "c:p1").unwrap().meta, "Atlas \u{b7} Closed while idle");
        assert_eq!(all.iter().find(|i| i.id == "c:c1").unwrap().meta, "Atlas \u{b7} Working");
        assert_eq!(all.iter().find(|i| i.id == "j:web").unwrap().title, "web");
        assert_eq!(all.iter().find(|i| i.id == "j:atlas").unwrap().meta, "Open");
        assert_eq!(all.iter().find(|i| i.id == "t:settings").unwrap().meta, "This server");
    }

    #[test]
    fn matching_every_word_any_case() {
        let all = sample();
        let t = |q: &str| matches(&all, q).iter().map(|i| i.id.clone()).collect::<Vec<_>>();
        // The panel by its title and kind; the untitled chat ("Chat") by its title and project.
        assert_eq!(t("atlas CHAT"), ["p:live:a", "c:p2"]);
        assert_eq!(t("atlas chat panel"), Vec::<String>::new());
        // A chat matches by its project too.
        assert!(t("release atlas").contains(&"c:c2".to_string()));
        assert_eq!(t("  sett  "), ["t:settings"]);
        assert!(t("zebra").is_empty());
        assert_eq!(nothing(" foo "), "Nothing matches \u{201c}foo\u{201d}");
        assert_eq!(nothing(""), "Nothing to jump to yet");
    }

    #[test]
    fn empty_query_recent_then_panels() {
        let all = sample();
        let mut recent = Vec::new();
        for id in ["t:git", "p:live:b", "k:k3", "j:web", "c:c1", "t:git", "gone"] {
            recent = went(&recent, id);
        }
        assert_eq!(recent, ["gone", "t:git", "c:c1", "j:web", "k:k3"]);
        let e = empty(&all, &recent);
        let ids: Vec<(&str, &str)> = e.iter().map(|i| (i.group.as_str(), i.id.as_str())).collect();
        // "gone" is no longer there; p:live:b fell off the five; the open panels follow.
        assert_eq!(ids, [(RECENT, "t:git"), (RECENT, "c:c1"), (RECENT, "j:web"), (RECENT, "k:k3"), (PANELS, "p:live:a"), (PANELS, "p:live:b")]);
        let refs: Vec<&Item> = e.iter().collect();
        assert_eq!(rows(&refs, &[], LIMIT)[0], Row::Head(RECENT));
    }

    #[test]
    fn keys_wrap() {
        assert_eq!(step(0, -1, 3), 2);
        assert_eq!(step(2, 1, 3), 0);
        assert_eq!(step(0, 1, 0), -1);
        assert!(!Row::Head("x").pickable());
    }

    #[test]
    fn a_link_to_a_run() {
        for (link, want) in [
            ("#factory-run=run_1-a", Some(("", "run_1-a"))),
            ("/#factory-run=r1", Some(("", "r1"))),
            ("/?theme=dark#factory-run=r1", Some(("", "r1"))),
            ("https://crundi.example.com/#factory-run=r1", Some(("https://crundi.example.com", "r1"))),
            ("HTTP://localhost:4780#factory-run=r1", Some(("HTTP://localhost:4780", "r1"))),
            ("/factories/run/r1/", Some(("", "r1"))),
            ("https://crundi.example.com/factories/run/r1", Some(("https://crundi.example.com", "r1"))),
            ("#factory-run=", None),
            ("#factory-run=a b", None),
            ("#factory-run=../x", None),
            ("javascript:x#factory-run=r1", None),
            ("https://crundi.example.com/#factory", None),
            ("\u{e9}t\u{e9}#factory-run=r1", None),
        ] { assert_eq!(run_link(link), want, "{link}"); }
    }
}
