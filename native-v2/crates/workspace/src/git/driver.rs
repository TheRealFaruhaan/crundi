//! The driver's doors to Git ("workspace:git-<op>"): the acts of the tab, and
//! `git-show`, which shows one of its screens and answers how it is.

use super::{
    acts::{self, Do, File, Now}, asks, branches,
    commit_view::Open,
    screen::{Git, Mode},
    sizes as S, store::GitStore,
};
use gpui::*;
use serde_json::{json, Value};

pub fn act(op: &str, a: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let s = |i: usize| a.get(i).cloned().unwrap_or_default();
    let ok = Some(json!({ "ok": true }));
    super::ensure(window, cx);
    let Some(g) = super::current(cx) else { return Some(json!({ "error": "no project" })) };
    if op == "show" { return Some(show(&g, a, window, cx)); }
    let (store, repo) = (g.read(cx).store.clone(), g.read(cx).repo.clone());
    let changes = g.read(cx).changes.clone();
    let file = |f: &str, staged: bool, cx: &App| {
        let x = store.read(cx).info(&repo).and_then(|v| v["files"].as_array()?.iter().find(|x| x["file"] == *f && (x["staged"] == true) == staged).cloned()).unwrap_or_default();
        File { file: f.into(), from: x["from"].as_str().unwrap_or("").into(), status: x["status"].as_str().unwrap_or("modified").into(), staged }
    };
    let go = |d: Do, window: &mut Window, cx: &mut App| g.update(cx, |g, cx| g.act(&repo, d, Default::default(), window, cx));
    match op {
        "refresh" => GitStore::run(&store, cx, |s| s.refresh(true)),
        "repo" => g.update(cx, |g, cx| g.set_repo(&s(0), window, cx)),
        "mode" => g.update(cx, |g, cx| g.set_mode(if s(0) == "graph" { Mode::Graph } else { Mode::Changes }, window, cx)),
        "back" => { let on = g.update(cx, |g, cx| g.back(window, cx)); return Some(json!({ "ok": true, "back": on })); }
        "stage" => go(Do::Stage(a.to_vec()), window, cx),
        "unstage" => go(Do::Unstage(a.to_vec()), window, cx),
        "stage-all" => changes.update(cx, |c, cx| c.stage_all(&repo, true, cx)),
        "unstage-all" => changes.update(cx, |c, cx| c.stage_all(&repo, false, cx)),
        "discard" => go(Do::Discard(a.to_vec()), window, cx),
        "open" | "diff" => { let staged = s(1) == "1" || s(1) == "true"; let f = file(&s(0), staged, cx); let hot = f.status == "conflicted"; changes.update(cx, |c, cx| c.choose(&repo, f, hot, window, cx)) }
        "window" => { let t = super::diff::pane::Target::of(&repo, &file(&s(0), s(1) == "1", cx)); super::windows::diff(&store, t, cx) }
        "diff-menu" => if let Some(p) = g.read(cx).diff() { p.update(cx, |p, cx| p.open_menu(cx)) },
        "diff-step" => if let Some(v) = view_of(&g, cx) { v.update(cx, |v, cx| v.step(s(0) != "prev", cx)) },
        "lines" => if let Some(v) = view_of(&g, cx) { v.update(cx, |v, cx| v.choose(s(0).parse().unwrap_or(0), s(1).parse().unwrap_or(0), cx)) },
        "layout" => super::keep::set_layout(if s(0) == "split" { super::diff::rows::Layout::Split } else { super::diff::rows::Layout::Unified }, cx),
        "file-menu" => { let c = g.read(cx).changes.clone(); c.update(cx, |c, cx| c.menu_of(&s(0), s(1) == "1", cx)) }
        "whole" => super::keep::set_whole(s(0) != "0", cx),
        "message" => if let Some(b) = changes.read(cx).commit_box(&repo).cloned() { b.update(cx, |b, cx| b.set_text(&s(0), window, cx)) },
        "amend" => if let Some(b) = changes.read(cx).commit_box(&repo).cloned() { b.update(cx, |b, cx| b.set_amend(s(0) != "0", window, cx)) },
        "commit" => if let Some(b) = changes.read(cx).commit_box(&repo).cloned() { b.update(cx, |b, cx| { if !s(0).is_empty() { b.set_text(&s(0), window, cx); } b.commit(window, cx) }) },
        "push" => go(Do::Push(Default::default()), window, cx),
        "pull" => go(Do::Pull { how: "" }, window, cx),
        "conflict" => {
            use super::conflict::model::{Pick, Side};
            let Some(c) = g.read(cx).conflict() else { return Some(json!({ "error": "no conflict on show" })) };
            let n = s(1).parse().unwrap_or(0);
            c.update(cx, |c, cx| match s(0).as_str() {
                "pick" => { let k = match s(2).as_str() { "a" => Some(Pick::A), "b" => Some(Pick::B), "ab" => Some(Pick::Ab), "ba" => Some(Pick::Ba), _ => None }; c.pick(n, k, cx) }
                "edit" => c.set_edit(true, cx), "choose" => c.set_edit(false, cx),
                "text" => { c.set_edit(true, cx); c.set_text(&s(1), window, cx) }
                "mark" => c.mark(cx), "undo" => c.put_back(cx), "keep" => c.file_stays(true, cx), "delete" => c.file_stays(false, cx),
                "whole" => c.whole(if s(1) == "b" { Side::B } else { Side::A }, cx),
                "step" => c.step(s(1) != "prev", cx),
                _ => {}
            });
        }
        // compare <from> <to>, history <file>, blame <file> <rev>; then press <row>, menu <row>, view, swap, side, back.
        "tool" => {
            use super::tool::Show;
            let what = match s(0).as_str() { "compare" => Some(Show::Compare { from: s(1), to: s(2) }), "history" => Some(Show::History { file: s(1) }), "blame" => Some(Show::Blame { file: s(1), rev: s(2) }), _ => None };
            if let Some(w) = what { g.update(cx, |g, cx| g.open_tool(&repo, w, window, cx)); return ok; }
            let Some(t) = g.read(cx).tool() else { return Some(json!({ "error": "no such screen on show" })) };
            let n = s(1).parse().unwrap_or(0);
            t.update(cx, |t, cx| match s(0).as_str() { "press" => t.press(n, window, cx), "menu" => t.menu(n, crundi_widgets::Placement::At(window.viewport_size().center()), true, cx), "view" => t.view(s(1) == "blame", cx), "swap" => t.swap(cx), "side" => t.set_behind(s(1) == "behind", cx), "end" => t.pick_end(s(1) != "to", true, cx), "more" => t.more(cx), _ => {} });
        }
        "answer" => asks::reply(s(0) == "alt", cx),
        "band" => { let b = g.read(cx).bands.clone(); b.update(cx, |b, cx| b.press(&s(0), cx)) }
        _ => return Some(json!({ "error": format!("no git-{op}") })),
    }
    ok
}
fn view_of(g: &Entity<Git>, cx: &App) -> Option<Entity<super::diff::view::DiffView>> { g.read(cx).diff()?.read(cx).view().cloned() }

/// `git-show graph`, then `commit <hash or place>`, `stash <place>`, `close`, `branches`, `stashes`, `remotes`, `tags`,
/// `ask <what> [commit or name]`, `search <words>`, `props`.
fn show(g: &Entity<Git>, a: &[String], window: &mut Window, cx: &mut App) -> Value {
    let s = |i: usize| a.get(i).map(String::as_str).unwrap_or("");
    crundi_shell::stores(cx).nav.update(cx, |n, cx| if n.tab != "git" { n.show_tab("git", cx) });
    let store = g.read(cx).store.clone();
    if s(0) == "graph" && !s(1).is_empty() { g.update(cx, |g, cx| g.set_repo(s(1), window, cx)); }
    if s(0) == "graph" || matches!(s(0), "commit" | "stash" | "search" | "pick" | "menu" | "close") && g.read(cx).mode() != Mode::Graph { g.update(cx, |g, cx| g.set_mode(Mode::Graph, window, cx)); }
    let repo = g.read(cx).repo.clone();
    let at = { let place = Bounds { origin: window.viewport_size().center() - point(S::POP / 2., px(200.)), size: Default::default() }; let mut at = g.update(cx, |g, cx| g.at(&repo, cx)); at.place = place; at };
    let screens = g.read(cx).graph.as_ref().map(|x| x.0.clone());
    let row = |x: &str, cx: &App| { let g = store.read(cx).graph(&repo)?; let i: Option<usize> = x.parse().ok().filter(|_| x.len() < 5); g.rows.iter().enumerate().find(|(k, r)| i == Some(*k) || i.is_none() && r.hash.starts_with(x)).map(|(_, r)| r.clone()) };
    let name = |i: usize, or: &str| if s(i).is_empty() { or.to_string() } else { s(i).to_string() };
    if let Some(sc) = &screens { match s(0) {
        "commit" => if let Some(r) = row(s(1), cx) { sc.update(cx, |v, cx| v.show(Open::Commit(r.hash.clone()), window, cx)) },
        "stash" => {
            let l = store.read(cx).stashes(&repo).and_then(|r| r.held.clone());
            match l { Some(l) => if let Some(x) = l.get(s(1).parse().unwrap_or(0)) { sc.update(cx, |v, cx| v.show(Open::Stash(x.clone()), window, cx)) }, None => GitStore::run(&store, cx, |x| x.read_stashes(&repo)) }
        }
        "against" => if let Some(c) = sc.read(cx).commit.clone() { c.update(cx, |c, cx| c.against(s(1).parse().unwrap_or(0), cx)) },
        "close" => sc.update(cx, |v, cx| v.close(window, cx)),
        "pick" => if let Some(r) = row(s(1), cx) { sc.read(cx).graph.clone().update(cx, |g, cx| g.pick(&r.hash, cx)) },
        "menu" => { let k = s(1).parse().unwrap_or(0); sc.read(cx).graph.clone().update(cx, |g, cx| g.menu_at(k, true, cx)) }
        _ => {}
    } }
    match s(0) {
        "branches" => branches::open(&at, window, cx),
        "stashes" => super::stashes::open(&at, window, cx),
        // The open stashes: its choice (0 Everything, 1 Staged, 2 Not staged) and a name, then Stash.
        "stash-part" => super::stashes::choose(s(1).parse().unwrap_or(0), a.get(2).cloned(), window, cx),
        "stash-save" => super::stashes::save(cx),
        "remotes" => asks::go(Do::Remotes, &at, window, cx),
        "tags" => asks::go(Do::Tags, &at, window, cx),
        "pop-close" => branches::pop_close(cx),
        "search" => { let q = s(1).to_string(); GitStore::run(&store, cx, |x| x.search_graph(&repo, &q)) }
        "ask" => {
            let (n, r) = (Now::of(store.read(cx), &repo), row(&name(2, "1"), cx).unwrap_or_default());
            let d = match s(1) {
                "new-branch" => Do::NewBranch { at: r.hash.clone(), label: r.short.clone() },
                "merge" => Do::Merge { from: name(2, ""), label: String::new(), into: None },
                "reset" => Do::Reset(r),
                "revert" => Do::Revert(r),
                "cherry-pick" => Do::CherryPick(vec![r]),
                "new-tag" => Do::NewTag { at: r.hash.clone(), label: r.short.clone() },
                "rename" => Do::Rename(name(2, n.branch())),
                "upstream" => Do::Upstream { branch: name(2, n.branch()), now: n.info(&name(2, n.branch())).and_then(|b| b.upstream.clone()).unwrap_or_default() },
                "delete" => Do::DeleteBranch { name: name(2, ""), upstream: n.info(&name(2, "")).and_then(|b| b.upstream.clone()).unwrap_or_default() },
                "delete-tag" => Do::TagDelete { name: name(2, ""), remote: s(3).into() },
                "delete-remote" => Do::DeleteRemote(name(2, "")),
                "rebase" => Do::Rebase { onto: name(2, ""), label: String::new(), branch: None },
                "push" => Do::Push(Default::default()),
                "force" => Do::Push(acts::Push { force: true, ..Default::default() }),
                "pull" => Do::Pull { how: "" },
                "push-to" => Do::PushTo,
                "checkout" => Do::Checkout(name(2, "")),
                "checkout-hash" => Do::CheckoutHash { hash: r.hash.clone(), name: String::new() },
                "stash-branch" | "stash-drop" => {
                    let h = store.read(cx).stashes(&repo).and_then(|l| l.held.clone()).and_then(|l| l.first().map(|s| s.hash.clone())).unwrap_or_default();
                    if s(1) == "stash-drop" { Do::StashDrop(h) } else { Do::StashBranch(h) }
                }
                _ => return json!({ "error": "no such question" }),
            };
            asks::go(d, &at, window, cx);
        }
        _ => {}
    }
    let st = store.read(cx);
    json!({ "ok": true, "screens": screens.map(|x| x.read(cx).props(cx)), "ask": asks::props(cx), "stashes": super::stashes::shown(cx), "bands": g.read(cx).bands.read(cx).props(cx), "error": st.error.as_ref().map(|e| e.error.clone()),
        "repos": st.list.iter().flat_map(|l| &l.repos).map(|r| json!({ "repo": r.repo, "branch": r.head.branch, "files": r.counts.files, "stashes": r.stashes })).collect::<Vec<_>>(),
        "ops": st.ops.iter().map(|o| json!([o.act, o.state, o.said])).collect::<Vec<_>>(),
        "refs": st.refs(&repo).and_then(|r| r.held.as_ref()).map(|r| json!({ "branches": r.branches.iter().map(|b| b.name.clone()).collect::<Vec<_>>(), "tags": r.tags.len() })) })
}
