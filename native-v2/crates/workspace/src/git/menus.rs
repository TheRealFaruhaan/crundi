//! The menus of a file, a commit, a branch, a remote's branch and a tag, and
//! "…" (docs/build/redesign-7b.md 4.3; the web's `MENUS`, in its order and with
//! its words). An item that is not there for this one is left out; one that
//! cannot be done now keeps its place and says why under its name.

use super::{acts::{plural, Do, File, Now, Push, What, NO_BRANCH, NO_REMOTE, ON_IT}, store::Tag};
use crundi_core::git_graph::GraphRow;
use crundi_theme::IconName;
use crundi_widgets as w;
use gpui::*;
use std::rc::Rc;

/// A menu's item.
#[derive(Clone, Debug)]
pub struct Item {
    pub icon: IconName,
    pub label: String,
    pub desc: String,
    pub value: String,
    pub key: &'static str,
    pub danger: bool,
    /// It cannot be done now, and why.
    pub off: Option<String>,
    /// A line over it.
    pub sep: bool,
    pub act: Do,
}

fn it(icon: IconName, label: impl Into<String>, act: Do) -> Item { Item { icon, label: label.into(), desc: String::new(), value: String::new(), key: "", danger: false, off: None, sep: false, act } }

impl Item {
    fn off(mut self, why: Option<String>) -> Self { self.off = self.off.or(why); self }
    /// Off when `yes`, for this reason.
    fn unless(self, yes: bool, why: &str) -> Self { self.off(yes.then(|| why.to_string())) }
    fn desc(mut self, d: impl Into<String>) -> Self { self.desc = d.into(); self }
    fn value(mut self, v: impl Into<String>) -> Self { self.value = v.into(); self }
    fn key(mut self, k: &'static str) -> Self { self.key = k; self }
    fn danger(mut self) -> Self { self.danger = true; self }
    fn sep(mut self) -> Self { self.sep = true; self }
}

/// Items in groups, a line between two groups that have any.
fn groups(g: impl IntoIterator<Item = Vec<Option<Item>>>) -> Vec<Item> {
    let mut out: Vec<Item> = vec![];
    for g in g {
        let mut g = g.into_iter().flatten();
        if let Some(first) = g.next() { out.push(if out.is_empty() { first } else { first.sep() }); }
        out.extend(g);
    }
    out
}

/// The menu's rows, and each one's place in `items` as its id.
pub fn rows(items: &[Item]) -> Vec<w::MenuRow> {
    items.iter().enumerate().map(|(i, x)| {
        let desc = x.off.clone().filter(|o| !o.is_empty()).unwrap_or_else(|| x.desc.clone());
        let r = w::MenuRow::item(i.to_string(), x.label.clone()).icon(x.icon.clone()).desc(desc).value(x.value.clone()).key(x.key).off(x.off.is_some());
        let r = if x.danger { r.danger() } else { r };
        if x.sep { r.sep() } else { r }
    }).collect()
}

/// Open it; what is picked goes to `then`.
pub fn open(items: Vec<Item>, title: Option<SharedString>, place: w::Placement, opts: w::MenuOpts, cx: &mut App, then: impl Fn(Do, &mut Window, &mut App) + 'static) {
    let rows = title.map(w::MenuRow::title).into_iter().chain(rows(&items)).collect();
    w::open_menu(cx, place, rows, opts, move |id, window, cx| {
        if let Some(x) = id.parse::<usize>().ok().and_then(|i| items.get(i)) { then(x.act.clone(), window, cx) }
    });
}

const NEW_FILE: &str = "Git has no history for a new file yet";
/// New commits there belong to no branch.
const ALONE: &str = "New commits there belong to no branch";

/// A file's whole path on the server's machine.
pub fn path_of(n: &Now, file: &str) -> String {
    let d = &n.repo.dir;
    if d.is_empty() { return if n.repo.repo.is_empty() { file.into() } else { format!("{}/{file}", n.repo.repo) }; }
    if d.contains('\\') && !d.contains('/') { format!("{d}\\{}", file.replace('/', "\\")) } else { format!("{d}/{file}") }
}

pub fn file(x: &File, n: &Now) -> Vec<Item> {
    let f = || x.clone();
    let copy = it(IconName::Copy, "Copy the path", Do::Copy { text: path_of(n, &x.file), said: "Copied the path" });
    let folder = n.has.show_in_files.then(|| it(IconName::Folder, "Show in Files", Do::ShowInFiles(f())));
    let open = |gone: bool| (n.has.open_file && !gone).then(|| it(IconName::File, "Open the file", Do::OpenFile(f())));
    if x.status == "conflicted" {
        let first = if n.collab { it(IconName::GitCompare, "Open the diff", Do::OpenDiff(f())) } else { it(IconName::GitMerge, "Choose what to keep", Do::OpenConflict(f())) };
        return groups([vec![Some(first), open(false), folder], vec![Some(copy)]]);
    }
    let (fresh, gone) = (x.status == "untracked", x.status == "deleted");
    let one = vec![x.file.clone()];
    // (No icon of its own for a history in the menus yet: the nearest.)
    let history = it(IconName::RotateCcwClock, "File history", Do::History(x.file.clone())).off(n.off(What::Graph)).unless(fresh, NEW_FILE);
    let blame = it(IconName::User, "Blame", Do::Blame(x.file.clone())).off(n.off(What::Graph)).unless(fresh, NEW_FILE).unless(gone, "The file is deleted");
    groups([
        vec![Some(it(IconName::GitCompare, "Open the diff", Do::OpenDiff(f()))), open(gone), folder],
        vec![Some(if x.staged { it(IconName::Minus, "Unstage", Do::Unstage(one.clone())) } else { it(IconName::Plus, "Stage", Do::Stage(one.clone())) })],
        if n.collab { vec![] } else { vec![Some(history), Some(blame)] },
        vec![Some(copy)],
        // Stash this file, of the part it stands in (`git-stash-parts`), before Discard….
        vec![n.parts.then(|| it(IconName::Archive, "Stash this file", Do::StashPart { staged: x.staged, files: one.clone() }).off(n.stash_off())),
            (!n.collab && !x.staged).then(|| it(IconName::RotateCcw, "Discard…", Do::Discard(one)).danger())],
    ])
}

/// Several files chosen together, all of one part.
pub fn files(l: &[String], staged: bool) -> Vec<Item> {
    let n = plural(l.len(), "file");
    groups([
        vec![Some(if staged { it(IconName::Minus, format!("Unstage {n}"), Do::Unstage(l.to_vec())) } else { it(IconName::Plus, format!("Stage {n}"), Do::Stage(l.to_vec())) })],
        vec![(!staged).then(|| it(IconName::RotateCcw, format!("Discard {n}…"), Do::Discard(l.to_vec())).danger())],
    ])
}

/// `body`: the rest of its message, where that was read (a row of the graph has the subject alone).
pub fn commit(c: &Rc<GraphRow>, body: &str, n: &Now) -> Vec<Item> {
    let (b, onto) = (n.on(), n.off(What::Write));
    let head = &n.repo.head;
    let here = !c.hash.is_empty() && c.hash == head.hash;
    const HERE: &str = "This is the commit you are on";
    let chosen = n.picks.iter().any(|p| p.hash == c.hash);
    let pick = if chosen && n.picks.len() > 1 {
        it(IconName::Copy, format!("Cherry-pick {} commits onto {b}", n.picks.len()), Do::CherryPick(n.picks.clone())).off(onto.clone())
    } else {
        it(IconName::Copy, format!("Cherry-pick onto {b}"), Do::CherryPick(vec![c.clone()])).off(onto.clone()).unless(here, HERE)
    };
    let several = if chosen { it(IconName::X, "Take it out of the choice", Do::Pick(c.hash.clone())) }
        else { it(IconName::SquareCheck, "Choose several…", Do::Pick(c.hash.clone())).desc("Then Ctrl-click the others: one cherry-pick takes them all") };
    let revert = it(IconName::Undo2, "Revert", Do::Revert(c.clone())).desc(if c.is_merge() { "A merge commit: you choose the side it keeps" } else { "" }).off(onto.clone());
    let (hash, short) = (c.hash.clone(), c.short.clone());
    groups([
        vec![
            Some(pick),
            n.has.pick.then_some(several),
            Some(it(IconName::GitBranch, "New branch here…", Do::NewBranch { at: hash.clone(), label: short.clone() }).off(n.off(What::Graph))),
            Some(revert),
        ],
        vec![
            Some(it(IconName::GitMerge, format!("Merge into {b}…"), Do::Merge { from: hash.clone(), label: short.clone(), into: None }).off(onto.clone()).unless(here, HERE)),
            Some(it(IconName::GitMerge, format!("Rebase {b} onto this…"), Do::Rebase { onto: hash.clone(), label: short.clone(), branch: None }).off(onto.clone()).unless(n.branch().is_empty(), NO_BRANCH).unless(here, HERE)),
            Some(it(IconName::RotateCcw, format!("Reset {b} to here…"), Do::Reset(c.clone())).off(onto).unless(here, HERE)),
        ],
        vec![
            Some(it(IconName::Flag, "New tag here…", Do::NewTag { at: hash.clone(), label: short.clone() }).off(n.off(What::Graph))),
            Some(it(IconName::GitCompare, format!("Compare with {b}"), Do::Compare { from: b.into(), to: hash.clone() }).off(n.off(What::Graph)).unless(here, HERE)),
            Some(it(IconName::Check, "Check out this commit", Do::CheckoutHash { hash: hash.clone(), name: String::new() }).desc(ALONE).off(n.off(What::Checkout)).unless(here && head.detached, HERE)),
        ],
        vec![
            Some(it(IconName::Copy, "Copy the hash", Do::Copy { text: hash, said: "Copied the hash" }).value(short)),
            Some(it(IconName::Copy, "Copy the message", Do::Copy { text: if body.is_empty() { c.subject.clone() } else { format!("{}\n\n{body}", c.subject) }, said: "Copied the message" })),
        ],
    ])
}

pub fn branch(name: &str, n: &Now) -> Vec<Item> {
    let (b, here) = (n.on(), name == n.branch());
    let own = || name.to_string();
    // Checked out in another folder: it is not moved, renamed or deleted from here.
    let away = n.elsewhere(name).map(|w| format!("Checked out in {}", w.place()));
    let (write, graph) = (n.off(What::Write), n.off(What::Graph));
    let up = match n.info(name) { Some(i) => i.upstream.as_deref().unwrap_or(""), None if here => n.upstream(), None => "" };
    let remote = n.remote();
    let none = remote == Some("");
    let count = |k: usize| if k > 0 { k.to_string() } else { String::new() };
    let merge = if here {
        let into = n.merge_into(name);
        it(IconName::GitMerge, "Merge into another branch…", Do::Merge { from: own(), label: own(), into: into.clone() }).off(write.clone()).unless(into.is_none(), "There is no other branch to merge it into")
    } else { it(IconName::GitMerge, format!("Merge into {b}…"), Do::Merge { from: own(), label: own(), into: None }).off(write.clone()) };
    // Both ways (owner, 23 Dec): this branch on top of yours, and yours on top of it.
    let it_on_yours = it(IconName::GitMerge, format!("Rebase it onto {b}…"), Do::Rebase { onto: b.into(), label: String::new(), branch: Some(own()) }).off(write.clone()).off(away.clone()).unless(n.branch().is_empty(), NO_BRANCH);
    let yours_on_it = it(IconName::GitMerge, format!("Rebase {b} onto it…"), Do::Rebase { onto: own(), label: own(), branch: None }).unless(here, ON_IT).off(write).unless(n.branch().is_empty(), NO_BRANCH);
    let push = if here { it(IconName::ArrowUp, "Push", Do::Push(Push::default())).value(count(n.repo.ahead)).off(n.off(What::Sync)) } else {
        let new = remote.filter(|r| up.is_empty() && !r.is_empty()).map(|r| format!("It has no upstream yet: this makes {r}/{name}")).unwrap_or_default();
        it(IconName::ArrowUp, "Push", Do::Push(Push { branch: own(), track: up.is_empty(), ..Default::default() })).desc(new).off(graph.clone()).unless(none, NO_REMOTE)
    };
    groups([
        vec![
            Some(it(IconName::Check, "Check out", Do::Checkout(own())).key("Enter").unless(here, ON_IT).off(away.clone()).off(n.off(What::Checkout))),
            Some(merge),
            (!here).then_some(it_on_yours),
            Some(yours_on_it),
        ],
        vec![
            Some(push),
            here.then(|| it(IconName::ArrowDown, "Pull", Do::Pull { how: "" }).value(count(n.repo.behind)).off(n.off(What::Sync))),
            Some(it(IconName::GitCompare, format!("Compare with {b}"), Do::Compare { from: b.into(), to: own() }).unless(here, ON_IT).off(graph.clone())),
            Some(it(IconName::GitBranch, "New branch from it…", Do::NewBranch { at: own(), label: own() }).off(graph.clone())),
        ],
        vec![
            Some(it(IconName::Pencil, "Rename…", Do::Rename(own())).off(graph.clone()).off(away.clone())),
            Some(it(IconName::Server, "Upstream…", Do::Upstream { branch: own(), now: up.into() }).value(up).off(graph.clone()).unless(none, NO_REMOTE).off(away.clone())),
            Some(it(IconName::Copy, "Copy the name", Do::Copy { text: own(), said: "Copied the name" })),
        ],
        vec![Some(it(IconName::Trash, "Delete…", Do::DeleteBranch { name: own(), upstream: up.into() }).danger().unless(here, ON_IT).off(away).off(graph))],
    ])
}

pub fn remote(name: &str, n: &Now) -> Vec<Item> {
    let b = n.on();
    let own = || name.to_string();
    let (write, graph) = (n.off(What::Write), n.off(What::Graph));
    groups([
        vec![
            Some(it(IconName::Check, "Check out", Do::Checkout(own())).off(n.off(What::Checkout))),
            Some(it(IconName::GitMerge, format!("Merge into {b}…"), Do::Merge { from: own(), label: own(), into: None }).off(write.clone())),
            Some(it(IconName::GitMerge, format!("Rebase {b} onto it…"), Do::Rebase { onto: own(), label: own(), branch: None }).off(write).unless(n.branch().is_empty(), NO_BRANCH)),
            Some(it(IconName::GitCompare, format!("Compare with {b}"), Do::Compare { from: b.into(), to: own() }).off(graph.clone())),
        ],
        vec![
            Some(it(IconName::GitBranch, "New branch from it…", Do::NewBranch { at: own(), label: own() }).off(graph.clone())),
            Some(it(IconName::Copy, "Copy the name", Do::Copy { text: own(), said: "Copied the name" })),
        ],
        vec![Some(it(IconName::Trash, "Delete on the remote…", Do::DeleteRemote(own())).danger().off(graph))],
    ])
}

pub fn tag(t: &Tag, n: &Now) -> Vec<Item> {
    let b = n.on();
    let own = || t.name.clone();
    let graph = n.off(What::Graph);
    let remote = n.remote();
    let to = remote.unwrap_or("");
    groups([
        vec![
            Some(it(IconName::Check, "Check out this tag", Do::CheckoutHash { hash: if t.hash.is_empty() { own() } else { t.hash.clone() }, name: own() }).desc(ALONE).off(n.off(What::Checkout))),
            Some(it(IconName::GitBranch, "New branch here…", Do::NewBranch { at: own(), label: own() }).off(graph.clone())),
        ],
        vec![
            Some(it(IconName::ArrowUp, "Push the tag", Do::TagPush(own())).desc(if to.is_empty() { String::new() } else { format!("To {to}") }).off(graph.clone()).unless(remote == Some(""), NO_REMOTE)),
            Some(it(IconName::GitCompare, format!("Compare with {b}"), Do::Compare { from: b.into(), to: own() }).off(graph.clone())),
            Some(it(IconName::Copy, "Copy the name", Do::Copy { text: own(), said: "Copied the name" })),
        ],
        // Git does not know whether the remote has it: the question offers it there too wherever there is a remote.
        vec![Some(it(IconName::Trash, "Delete…", Do::TagDelete { name: own(), remote: to.into() }).danger().off(graph))],
    ])
}

/// "…" beside Push. `now`: the time, for when it was last fetched.
pub fn more(n: &Now, now: i64) -> Vec<Item> {
    let (r, b, up) = (&n.repo, n.branch(), n.upstream());
    let (sync, graph, fetch) = (n.off(What::Sync), n.off(What::Graph), n.off(What::Fetch));
    let older = |i: Item| i.unless(n.older, "Not supported by this server");
    let remote = n.remote();
    let none = remote == Some("");
    // No upstream: it says so; "Push and track" names where it goes.
    let follows = up.is_empty().then(|| if none { NO_REMOTE.into() } else if b.is_empty() { NO_BRANCH.to_string() } else { format!("{b} does not follow a remote branch yet") });
    let fetched = n.fetched(now);
    let last = if fetched.is_empty() { String::new() } else { format!("Last fetched {fetched}") };
    let (remotes, tags) = n.refs.as_ref().map_or((0, 0), |r| (r.remotes.len(), r.tags.len()));
    let count = |k: usize| if k > 0 { k.to_string() } else { String::new() };
    let fetch_do = |prune| Do::Fetch { remote: String::new(), prune };
    let pull = |how, label: &str| older(it(IconName::ArrowDown, label, Do::Pull { how })).off(sync.clone()).off(follows.clone());
    let to = remote.unwrap_or("");
    groups([
        vec![
            (!n.wide).then(|| it(IconName::RefreshCw, "Fetch", fetch_do(false)).desc(last.clone()).off(fetch.clone())),
            (!n.wide).then(|| it(IconName::Archive, "Stashes…", Do::Stashes).value(count(r.stashes.unwrap_or(0)))),
            Some(it(IconName::GitCompare, "Compare…", Do::Compare { from: n.on().into(), to: String::new() }).off(graph.clone())),
        ],
        // (Wide, the web has no line here.)
        vec![
            Some(it(IconName::RefreshCw, if remotes > 1 { "Fetch all and prune" } else { "Fetch and prune" }, fetch_do(true)).desc(if n.wide && !last.is_empty() { last } else { "Also forgets branches deleted on the remote".into() }).off(fetch)),
            Some(pull("rebase", "Pull with a rebase").desc(if r.ahead > 0 { format!("Your {} go on top of theirs", plural(r.ahead, "commit")) } else { String::new() })),
            Some(pull("merge", "Pull with a merge")),
        ],
        vec![
            Some(older(it(IconName::ArrowUp, "Push with the tags", Do::Push(Push { tags: true, ..Default::default() }))).off(sync.clone())),
            (up.is_empty() && !b.is_empty() && !to.is_empty()).then(|| older(it(IconName::ArrowUp, "Push and track", Do::Push(Push { track: true, ..Default::default() })).desc(format!("{to}/{b}"))).off(sync.clone())),
            Some(it(IconName::ArrowUp, "Push to…", Do::PushTo).off(graph.clone()).unless(none, NO_REMOTE)),
            Some(older(it(IconName::TriangleAlert, "Force push…", Do::Push(Push { force: true, ..Default::default() })).danger()).off(sync.clone()).off(follows.clone())),
        ],
        vec![
            Some(it(IconName::RefreshCw, "Refresh", Do::Refresh)),
            Some(it(IconName::Server, "Remotes…", Do::Remotes).value(count(remotes)).off(graph.clone())),
            Some(it(IconName::Flag, "Tags…", Do::Tags).value(count(tags)).off(graph)),
        ],
    ]).into_iter().map(|mut i| { if n.wide && i.label.starts_with("Fetch ") { i.sep = false; } i }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use crate::git::{acts::tests::{now_of, states}, diff::web::fixture, store::Refs};
    use serde_json::{json, Value};
    use std::{io::Write as _, process::{Command, Stdio}};

    /// The web's own table over the same repositories: each item as [label, off, what it says under it, danger], and
    /// "-". None, said aloud, on a machine without Node.
    fn web(input: &Value) -> Option<Value> {
        let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../app/vendor/crundi-git.js");
        let script = format!(r#"
            const src = require('fs').readFileSync({path}, 'utf8');
            const cut = (a, b) => {{ const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not in the web: ' + a); return src.slice(i, j); }};
            const table = cut('  var MENUS = {{', '  // ─── The mount');
            const rules = cut('    function hasRemote(e)', '    // ── The mode, from');
            const targets = cut('    function mergeTargets(repo, ref)', '    /** A merge commit\'s side');
            const remote = cut('    function remoteOf(repo)', '    function loadRefs(repo)');
            const input = {input};
            const make = new Function('S', `
                var OLDER_ONE = 'Not supported by this server', U = {{ repo: '', refs: S.refs ? {{ '': S.refs }} : {{}} }};
                var onPhone = function () {{ return false; }}, plural = function (n, a) {{ return n + ' ' + a + (n === 1 ? '' : 's'); }};
                var st = {{ caps: function () {{ return {{ graph: true }}; }}, collab: function () {{ return false; }} }};
                function entry() {{ return S.repo; }}
                function branchOf(e) {{ e = e || S.repo; return e.head && !e.head.detached ? e.head.branch || '' : ''; }}
                function runningIn() {{ return null; }}
                ` + rules + remote + targets + table + `
                return {{ MENUS: MENUS, V: {{
                  repoEntry: entry, branch: function () {{ return branchOf(); }}, can: can, why: why, collab: function () {{ return false; }}, doing: function () {{ return S.repo.doing; }},
                  has: function () {{ return true; }}, picks: function () {{ return S.picks || []; }}, mode: function () {{ return S.wide ? 'wide' : 'panel'; }}, remote: function () {{ return remoteOf(); }}, fetchedAgo: function () {{ return S.refs && S.refs.remotes.length ? 'now' : ''; }},
                  counts: function (w) {{ var r = U.refs['']; return r && r.ok ? (r[w] || []).length : 0; }}, tagOnRemote: function () {{ return ''; }}, absPath: function (f) {{ return f; }},
                  refInfo: function (name) {{ var r = U.refs['']; return r && r.branches.filter(function (b) {{ return b.name === name; }})[0] || null; }},
                  mergeInto: function (name) {{ var t = mergeTargets('', name); return t.filter(function (x) {{ return x === 'main' || x === 'master'; }})[0] || t[0] || ''; }},
                }} }};`);
            process.stdout.write(JSON.stringify(input.map((c) => {{ const m = make(c); return m.MENUS[c.menu](c.of, m.V).map((x) => x === '-' ? '-' : x.run || x.off ? [x.t, !!x.off, (x.off ? x.why : x.d) || '', !!x.danger, x.v || ''] : null).filter(Boolean); }})));"#, path = json!(path));
        let mut node = match Command::new("node").arg("-").stdin(Stdio::piped()).stdout(Stdio::piped()).spawn() {
            Ok(n) => n,
            Err(e) => { eprintln!("SKIP: the web's menus were not read beside these, no Node here ({e})"); return None; }
        };
        node.stdin.take().unwrap().write_all(script.as_bytes()).unwrap();
        let out = node.wait_with_output().unwrap();
        assert!(out.status.success(), "node failed");
        Some(serde_json::from_slice(&out.stdout).unwrap())
    }
    fn said(items: &[Item]) -> Value {
        items.iter().flat_map(|x| x.sep.then(|| json!("-")).into_iter().chain([json!([x.label, x.off.is_some(), x.off.clone().unwrap_or(x.desc.clone()), x.danger, x.value])])).collect()
    }

    #[test]
    fn the_same_menus_as_the_web() {
        let refs = fixture("refs");
        let row = |hash: &str, parents: usize| json!({ "hash": hash, "short": &hash[..7], "subject": "S", "parents": vec!["p"; parents], "refs": [] });
        let (mut cases, mut ours) = (vec![], vec![]);
        for (repo, r) in states() {
            for wide in [true, false] {
                let n = Now { wide, ..now_of(&repo, r.as_ref()) };
                let mut add = |menu: &str, of: Value, items: Vec<Item>| {
                    cases.push(json!({ "menu": menu, "repo": repo, "refs": r, "wide": wide, "of": of }));
                    ours.push((format!("{menu} {of} of {} {:?} wide {wide}", repo["head"], repo["doing"]), said(&items)));
                };
                for b in refs["branches"].as_array().unwrap() {
                    // A mark or a row brings the worktree along.
                    let name = b["name"].as_str().unwrap();
                    add("branch", json!({ "name": name, "worktree": if r.is_some() { b["worktree"].clone() } else { json!(null) } }), branch(name, &n));
                }
                add("remote", json!({ "name": "origin/feature/x" }), remote("origin/feature/x", &n));
                add("tag", refs["tags"][0].clone(), tag(&Refs::read(&refs).tags[0], &n));
                add("more", json!({}), more(&n, 0));
                for c in [row("1234567890", 1), row("1234567891", 2), row(repo["head"]["hash"].as_str().unwrap(), 1)] { add("commit", c.clone(), commit(&Rc::new(GraphRow::from_json(&c)), "", &n)); }
                for (status, staged) in [("modified", false), ("modified", true), ("untracked", false), ("deleted", false), ("conflicted", false)] {
                    let f = File { file: "a/b".into(), status: status.into(), staged, ..Default::default() };
                    add("file", json!({ "file": "a/b", "status": status, "staged": staged }), file(&f, &n));
                }
            }
        }
        let Some(theirs) = web(&json!(cases)) else { return };
        for ((what, ours), theirs) in ours.iter().zip(theirs.as_array().unwrap()) {
            // (The web names the worktree's whole folder, docs/build/redesign-8-4a.md 11.2 its short one; and a narrow
            // screen has a mouse here.)
            let theirs = theirs.to_string().replace("/home/me/demo-fix", "../demo-fix").replace("Then tap", "Then Ctrl-click");
            assert_eq!(ours.to_string(), theirs, "{what}");
        }
    }

    #[test]
    fn stash_this_file_per_section() {
        let s = states();
        fn labels(i: &[Item]) -> Vec<&str> { i.iter().map(|i| i.label.as_str()).collect() }
        let find = |i: &[Item]| i.iter().find(|i| i.label == "Stash this file").map(|i| (i.act.clone(), i.off.clone(), i.sep));
        let on = Now { parts: true, ..now_of(&s[0].0, s[0].1.as_ref()) };
        for (status, staged) in [("modified", true), ("modified", false), ("untracked", false), ("deleted", true)] {
            let f = File { file: "src/a.js".into(), status: status.into(), staged, ..Default::default() };
            // Without the capability: exactly as today, nothing greyed.
            assert_eq!(find(&file(&f, &now_of(&s[0].0, s[0].1.as_ref()))), None, "{status} {staged}");
            let i = file(&f, &on);
            assert_eq!(find(&i), Some((Do::StashPart { staged, files: vec!["src/a.js".into()] }, None, true)), "{status} {staged}: its section, a line over it");
            let l = labels(&i);
            let at = l.iter().position(|l| *l == "Stash this file").unwrap();
            // The last group: Stash this file, then Discard… for a file not staged.
            assert_eq!(&l[at..], if staged { &["Stash this file"][..] } else { &["Stash this file", "Discard…"][..] }, "{status} {staged}");
        }
        // A conflicted file has none.
        let c = File { file: "x".into(), status: "conflicted".into(), ..Default::default() };
        assert_eq!(find(&file(&c, &on)), None);
        // Off, with the reason, where the plain Stash is off.
        let f = File { file: "src/a.js".into(), status: "modified".into(), ..Default::default() };
        let merging = Now { parts: true, ..now_of(&s[5].0, s[5].1.as_ref()) };
        assert_eq!(find(&file(&f, &merging)).and_then(|x| x.1), Some("Finish the merge first".into()));
        // Hidden, not off, for a collaborator and before the first commit (the web's rule, in Now::of).
        let caps = crate::git::store::Caps { stash_parts: true, ..Default::default() };
        let mut st = crate::git::store::GitStore::new("p");
        st.caps = Some(caps);
        st.list = Some(Rc::new(crate::git::store::Repos { rev: "1".into(), truncated: false, older: false, repos: vec![crate::git::store::Repo::read(&s[0].0), crate::git::store::Repo::read(&{ let mut u = s[4].0.clone(); u["repo"] = serde_json::json!("fresh"); u })] }));
        let (here, fresh) = (st.list.as_ref().unwrap().repos[0].repo.clone(), st.list.as_ref().unwrap().repos[1].repo.clone());
        assert!(Now::of(&st, &here).parts);
        assert!(!Now::of(&st, &fresh).parts, "before the first commit");
        st.collab = true;
        assert!(!Now::of(&st, &here).parts, "a collaborator");
        st.collab = false;
        st.caps = Some(crate::git::store::Caps::default());
        assert!(!Now::of(&st, &here).parts, "without the capability");
        let busy = Now { busy: true, ..on.clone() };
        assert_eq!(find(&file(&f, &busy)).and_then(|x| x.1), Some("Another git operation is running here".into()));
    }

    #[test]
    fn lines_and_choices() {
        let (repo, refs) = states().remove(0);
        let mut n = now_of(&repo, refs.as_ref());
        for items in [branch("dev", &n), tag(&Tag::default(), &n), more(&n, 0)] {
            assert!(!items[0].sep, "no line first");
            assert_eq!(rows(&items).len(), items.len());
        }
        let row = |h: &str| Rc::new(GraphRow { hash: h.into(), ..Default::default() });
        n.picks = vec![row("a"), row("b")];
        assert_eq!(commit(&row("a"), "", &n)[0].label, "Cherry-pick 2 commits onto dev");
        assert_eq!(commit(&row("a"), "", &n)[1].label, "Take it out of the choice");
        assert_eq!(commit(&row("c"), "", &n)[0].act, Do::CherryPick(vec![row("c")]));
        // The whole message is copied, where it is known.
        let said = |body: &str| commit(&Rc::new(GraphRow { subject: "One".into(), ..Default::default() }), body, &n).into_iter().find_map(|i| match i.act { Do::Copy { text, said: "Copied the message" } => Some(text), _ => None });
        assert_eq!((said("").as_deref(), said("Two\nthree").as_deref()), (Some("One"), Some("One\n\nTwo\nthree")));
        // Off: the reason takes the description's place; picked by its place in the list.
        let i = branch("dev", &n);
        let r = &rows(&i)[0];
        assert!(r.off && r.desc.as_ref() == crate::git::acts::ON_IT && r.id == "0");
    }
}
