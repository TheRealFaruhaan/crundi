//! Git's bar (G2; the web's `barHtml`, `viewsHtml`, `noteHtml`): the
//! repository and the branch, Fetch, Pull and Push with what waits on each
//! side, Stashes, Changes or Graph, and "…". Narrow: Pull, Push and "…" as
//! icons, and the two views across a row of their own. A collaborator's: her
//! branch as words, Changes or History; narrow, her Push and Ask to merge.

use super::{
    acts::{plural, Do, Now, What},
    button, graph::note, menus, sizes as S, spot,
    screen::{Git, Mode},
    store::{GitStore, Repo},
    Face, Spot,
};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

/// Where the bar's buttons stand, for what opens under them.
#[derive(Clone, Default)]
pub struct Spots { pub repo: Spot, pub branch: Spot, pub stashes: Spot, pub more: Spot }

fn name(r: &Repo, project: &str) -> String { [&r.label, &r.name, &r.repo].into_iter().find(|s| !s.is_empty()).cloned().unwrap_or_else(|| project.into()) }
pub fn now_ms() -> i64 { super::acts::now() }

impl Git {
    fn repo_and_branch(&self, r: &Repo, many: bool, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let mut out = vec![];
        if many {
            let b = button("git-repo", Face { words: name(r, &self.project).into(), chevron: true, max: Some(S::BRANCH_MAX), ..Default::default() }, w::Kind::Ghost).text_color(T::t1()).px(T::S_2).tooltip("Choose a repository")
                .on_click(cx.listener(|g, _, window, cx| g.pick_repo(window.last_input_was_keyboard(), cx)));
            out.push(spot(&self.spots.repo, b).flex_shrink(1.).min_w_0().into_any_element());
            out.push(div().flex_none().mx(-T::S_1).text_color(T::t3()).child("/").into_any_element());
        }
        // Detached: the words give way, never the hash.
        let h = &r.head;
        let words = if h.detached { format!("No branch, at {}", h.short) } else if h.branch.is_empty() { if h.unborn { "main".into() } else { "…".into() } } else { h.branch.clone() };
        if self.store.read(cx).collab {
            // Hers is the one branch: its name, nothing to switch (.gt-branch--still).
            let tip = if h.detached { words.clone() } else if h.branch.is_empty() { "HEAD".to_string() } else { h.branch.clone() };
            out.push(w::tip(div().id("git-branch").flex().items_center().gap(T::S_2).px(T::S_1).min_w_0().max_w(S::BRANCH_MAX).text_size(T::TX_META).font_weight(T::W_500).text_color(T::t1())
                .child(w::ico(if h.detached { Ico::GitCommit } else { Ico::GitBranch }, T::IC).flex_none().text_color(T::t3()))
                .child(div().min_w_0().truncate().child(words.clone())).child(w::find::mark(words)), tip).flex_shrink(1.).into_any_element());
            return out;
        }
        let b = button("git-branch", Face { icon: Some(if h.detached { Ico::GitCommit } else { Ico::GitBranch }), faint: true, words: words.into(), chevron: true, max: (!h.detached).then_some(S::BRANCH_MAX), ..Default::default() }, w::Kind::Default).tooltip("Switch branch")
            .when(h.detached, |b| b.border_color(T::warn().opacity(0.35)))
            .on_click(cx.listener(|g, _, window, cx| g.branches(window, cx)));
        out.push(spot(&self.spots.branch, b).flex_shrink(1.).min_w_0().into_any_element());
        out
    }

    pub(super) fn bar(&self, wide: bool, cx: &mut Context<Self>) -> Div {
        let s = self.store.read(cx);
        let Some(r) = s.repo(&self.repo).cloned() else { return div() };
        let n = Now::of(s, &self.repo);
        let many = s.list.as_ref().is_some_and(|l| l.repos.len() > 1);
        let run = s.running(&self.repo).map(|o| o.act.clone()).unwrap_or_default();
        let up = n.upstream().to_string();
        let files = r.counts.files as usize;
        let pull = if r.behind > 0 { format!("{} on {up} that you do not have", plural(r.behind as usize, "commit")) } else if up.is_empty() { "Pull".into() } else { format!("Pull from {up}") };
        let push = if r.ahead > 0 { format!("{} that {} does not have", plural(r.ahead as usize, "commit"), if up.is_empty() { "the remote" } else { &up }) } else { "Push".into() };
        let fetch = format!("Fetch from {}", up.split_once('/').map_or("the remotes", |u| u.0));
        let (sync, sw) = (n.can(What::Sync), n.why(What::Sync));
        let (fetches, fw) = (n.can(What::Fetch), n.why(What::Fetch));
        let bar = div().flex().flex_none().items_center().gap(T::S_2).w_full().min_w_0().pl(T::S_3).pr(if wide { T::S_3 } else { T::S_2 }).h(if wide { T::H_ROW } else { S::SUB }).border_b_1().border_color(T::line())
            .children(self.repo_and_branch(&r, many, cx));
        let me = cx.weak_entity();
        let act = |d: Do| { let me = me.clone(); move |_: &ClickEvent, window: &mut Window, cx: &mut App| { let _ = me.update(cx, |g, cx| { let r = g.repo.clone(); g.act(&r, d.clone(), Default::default(), window, cx) }); } };
        let more = spot(&self.spots.more, w::icon_button("git-more", IconName::Ellipsis, "More").on_click(cx.listener(|g, _, window, cx| g.more(window.last_input_was_keyboard(), cx))));
        if n.collab {
            // Hers: no fetch, pull, stashes or "…"; Changes or History. Push and Ask to merge are in the top bar,
            // and here too on a narrow screen (the web's barHtml).
            if !wide {
                return bar.child(div().flex_1())
                    .child(button("git-collab-push", Face { icon: Some(Ico::ArrowUp), words: "Push".into(), ..Default::default() }, w::Kind::Ghost).tooltip("Push your branch")
                        .on_click(|_, _, cx| crundi_shell::projects::collab_push(cx, |_| {})))
                    .child(button("git-collab-merge", Face { icon: Some(Ico::GitMerge), words: "Ask to merge".into(), ..Default::default() }, w::Kind::Default).tooltip("Ask the owner to merge")
                        .on_click(|_, window, cx| crundi_shell::projects::collab_ask_merge(window, cx, |_| {}, |_| {})));
            }
            return bar.child(div().flex_1().min_w_0()).child(self.view_tabs(files, cx));
        }
        if !wide {
            let ib = |id: &'static str, i, k: usize, tip: String| w::disabled(w::icon_count(id, i, k, if sync || sw.is_empty() { tip } else { sw.clone() }, false), !sync);
            return bar.child(div().flex_1()).when(!r.head.unborn, |d| d.child(ib("git-pull", IconName::ArrowDown, r.behind as usize, pull).on_click(act(Do::Pull { how: "" }))).child(ib("git-push", IconName::ArrowUp, r.ahead as usize, push).on_click(act(Do::Push(Default::default()))))).child(more);
        }
        let one = |id: &'static str, icon: Ico, words: &'static str, k: usize, act_: &str, can: bool, why: &str, tip: String| {
            if run == act_ { return w::busy(id, words, w::Kind::Ghost, w::Ctl::Small); }
            w::disabled(button(id, Face { icon: Some(icon), words: words.into(), n: k, ..Default::default() }, w::Kind::Ghost), !can).tooltip(if can || why.is_empty() { tip } else { why.to_string() })
        };
        let stashes = r.stashes.filter(|_| !r.head.unborn);
        bar.child(div().flex().flex_none().gap(T::S_05).ml(T::S_1)
                .child(one("git-fetch", Ico::Refresh, "Fetch", 0, "fetch", fetches, &fw, fetch).on_click(act(Do::Fetch { remote: String::new(), prune: false })))
                .child(one("git-pull", Ico::ArrowDown, "Pull", r.behind as usize, "pull", sync, &sw, pull).on_click(act(Do::Pull { how: "" })))
                .child(one("git-push", Ico::ArrowUp, "Push", r.ahead as usize, "push", sync, &sw, push).on_click(act(Do::Push(Default::default())))))
            .child(div().flex_1().min_w_0())
            .when_some(stashes, |d, k| d.child(spot(&self.spots.stashes, button("git-stashes", Face { icon: Some(Ico::Archive), words: "Stashes".into(), n: k as usize, ..Default::default() }, w::Kind::Ghost)
                .on_click(cx.listener(|g, _, window, cx| { let (r, at) = (g.repo.clone(), g.spots.stashes.get()); g.act(&r, Do::Stashes, at, window, cx) })))))
            .child(self.view_tabs(files, cx))
            .child(more)
    }

    /// The second view's name: a collaborator's is her branch's History, the owner's the Graph.
    fn graph_word(&self, cx: &App) -> &'static str { if self.store.read(cx).collab { "History" } else { "Graph" } }

    /// Changes or Graph (History), in the wide bar.
    fn view_tabs(&self, files: usize, cx: &mut Context<Self>) -> impl IntoElement {
        let me = cx.weak_entity();
        let tab = |l: &'static str, k: usize| w::SegTab { label: l.into(), count: if k > 0 { k.to_string().into() } else { "".into() }, ..Default::default() };
        w::seg_tabs("git-view", vec![tab("Changes", files), tab(self.graph_word(cx), 0)], (self.mode == Mode::Graph) as usize, move |i, window, cx| { let _ = me.update(cx, |g, cx| g.set_mode(if i == 1 { Mode::Graph } else { Mode::Changes }, window, cx)); })
    }

    /// Narrow: Changes and Graph (History) across a row.
    pub(super) fn views(&self, cx: &mut Context<Self>) -> Div {
        let files = self.store.read(cx).repo(&self.repo).map_or(0, |r| r.counts.files);
        let second = self.graph_word(cx);
        let item = |id: &'static str, l: &'static str, n: u64, m: Mode, cx: &mut Context<Self>| w::seg::look(div().id(id), self.mode == m).flex_1().cursor_pointer().tab_index(0).role(Role::Tab).aria_label(l).focus_visible(|s| s.border_1().border_color(T::accent()))
            .child(w::find::mark(l)).child(l).when(n > 0, |d| d.child(div().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(n.to_string()))).on_click(cx.listener(move |g, _, window, cx| g.set_mode(m, window, cx)));
        div().flex_none().w_full().p(T::S_2).border_b_1().border_color(T::line())
            .child(w::seg::track().w_full().child(item("git-view-changes", "Changes", files as u64, Mode::Changes, cx)).child(item("git-view-graph", second, 0, Mode::Graph, cx)))
    }

    /// What is to be known of the repository: under the bar.
    pub(super) fn notes(&self, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let s = self.store.read(cx);
        let Some(r) = s.repo(&self.repo).cloned() else { return vec![] };
        let l = s.list.clone();
        let n = Now::of(s, &self.repo);
        let mut out = vec![];
        if self.mode == Mode::Changes && r.head.detached {
            let last = self.last_branch.get(&self.repo).cloned();
            let (hash, short) = (r.head.hash.clone(), r.head.short.clone());
            out.push(note(Ico::AlertTriangle, true, "No branch is checked out. A commit made here is on no branch until you give it one.").flex_wrap()
                .child(w::disabled(w::small_button("git-note-branch", "New branch here…", None, w::Kind::Default), !n.can(What::Graph)).tooltip(n.why(What::Graph)).on_click(cx.listener(move |g, _, window, cx| { let r = g.repo.clone(); g.act(&r, Do::NewBranch { at: hash.clone(), label: short.clone() }, Default::default(), window, cx) })))
                .child(match last {
                    Some(b) => w::small_button("git-note-last", format!("Check out {b}"), None, w::Kind::Ghost).on_click(cx.listener(move |g, _, window, cx| { let r = g.repo.clone(); g.act(&r, Do::Checkout(b.clone()), Default::default(), window, cx) })),
                    None => w::small_button("git-note-last", "Switch branch", None, w::Kind::Ghost).on_click(cx.listener(|g, _, window, cx| g.branches(window, cx))),
                }).into_any_element());
        }
        let quiet = |i: Ico, words: &str, dir: &str| note(i, false, format!("{words}{dir}")).into_any_element();
        if let Some(t) = &r.linked_to { out.push(quiet(Ico::Layers, "This is a worktree of ", t["dir"].as_str().unwrap_or(""))); }
        if r.above { out.push(quiet(Ico::Layers, "Part of a larger repository: ", &r.dir)); }
        if l.is_some_and(|l| l.truncated && l.repos.len() > 1) { out.push(quiet(Ico::Info, "Only the first 50 are shown", "")); }
        out
    }

    /// The repositories: the one on show has its tick.
    pub(super) fn pick_repo(&mut self, keyboard: bool, cx: &mut Context<Self>) {
        let Some(l) = self.store.read(cx).list.clone() else { return };
        let mut rows: Vec<w::MenuRow> = l.repos.iter().enumerate().map(|(i, r)| {
            let n = name(r, &self.project);
            let on = if r.head.detached { &r.head.short } else { &r.head.branch };
            let desc = if r.error.is_empty() { [if r.repo != n { r.repo.as_str() } else { "" }, on].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ") } else { r.error.clone() };
            let v = [(r.behind > 0).then(|| format!("↓{}", r.behind)), (r.ahead > 0).then(|| format!("↑{}", r.ahead)), (r.counts.files > 0).then(|| r.counts.files.to_string())].into_iter().flatten().collect::<Vec<_>>().join(" ");
            let row = w::MenuRow::item(i.to_string(), n).desc(desc).value(v).on(r.repo == self.repo);
            // (The web's ds-tag after the name; the shared menu puts a tag at the row's end.)
            if r.kind == "submodule" { row.tag("submodule", "") } else { row }
        }).collect();
        if l.truncated { rows.push(w::MenuRow::note("Only the first 50 are shown")); }
        let (me, at) = (cx.weak_entity(), self.spots.repo.get());
        cx.defer(move |cx| w::open_menu(cx, w::Placement::Below(at), rows, w::MenuOpts { keyboard, opener: Some("git-repo".into()), ..Default::default() }, move |i, window, cx| {
            if let Some(r) = i.parse::<usize>().ok().and_then(|i| l.repos.get(i)) { let _ = me.update(cx, |g, cx| g.set_repo(&r.repo, window, cx)); }
        }));
    }
    pub(super) fn branches(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let mut at = self.at(&self.repo.clone(), cx);
        at.place = self.spots.branch.get();
        window.defer(cx, move |window, cx| super::branches::open(&at, window, cx));
    }
    pub(super) fn more(&mut self, keyboard: bool, cx: &mut Context<Self>) {
        let mut n = Now::of(self.store.read(cx), &self.repo);
        n.wide = self.wide();
        let (me, repo, at) = (cx.weak_entity(), self.repo.clone(), self.spots.more.get());
        // (When it was last fetched, and whether there is a remote: read now if they never were.)
        if n.refs.is_none() && !n.older { let (s, r) = (self.store.clone(), repo.clone()); cx.defer(move |cx| GitStore::run(&s, cx, |s| s.read_refs(&r))); }
        cx.defer(move |cx| menus::open(menus::more(&n, now_ms()), None, w::Placement::BelowEnd(at), w::MenuOpts { keyboard, opener: Some("git-more".into()), ..Default::default() }, cx, move |d, window, cx| { let _ = me.update(cx, |g, cx| g.act(&repo, d, at, window, cx)); }));
    }
}
