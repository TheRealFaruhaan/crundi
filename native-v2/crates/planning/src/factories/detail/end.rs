//! What a run cost, what its reviewers found, and what became of its work:
//! the decision over a finished run, the merges, Undo, the diff.

use super::{block, cols, diff, hint, meter, rows::HRow, rrow, sizes as z, Cost, Found, Merged};
use crate::factories::run::{self, bar::to_page, page::Page, say::hm};
use crundi_core::flow::live;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

pub fn cost_view(d: &Cost, window: &mut Window, _: &mut App) -> AnyElement {
    let head = w::sect("run-cost", "Cost and usage").folds(d.open, to_page(|p, cx| p.fold("cost", cx)));
    if !d.open { return block(head).into_any_element(); }
    let figures: Vec<(String, String)> = d.rows.iter().chain(&d.models).map(|r| (r.name.clone(), live::money(r.cost))).collect();
    let room = cols(figures.iter().map(|(a, b)| (a.as_str(), b.as_str())), window);
    let line = |r: &super::rounds::CostRow| meter(r.name.clone(), room, w::meter_line(r.share, None, ""), live::money(r.cost));
    block(head)
        .child(div().flex().flex_col().gap(T::S_05).pb(T::S_2).child(div().font_family(T::MONO_DS).text_size(z::BIG).font_weight(T::W_500).line_height(relative(1.2)).child(d.total.clone())).child(hint(d.words.clone())))
        .children(d.rows.iter().map(line))
        .when(!d.models.is_empty(), |b| b.child(div().pt(T::S_2).text_size(T::TX_META).text_color(T::t2()).child("By model")).children(d.models.iter().map(line)))
        .into_any_element()
}

pub fn found_view(d: &Found, _: &mut Window, _: &mut App) -> AnyElement {
    let head = w::sect("run-findings", "Review findings").n(d.left).folds(d.open, to_page(|p, cx| p.fold("findings", cx)));
    let last = d.rows.len().saturating_sub(1);
    block(head).when(d.open, |b| b.child(div().w_full().min_w_0().flex().flex_col().children(d.rows.iter().enumerate().map(|(i, f)| rrow(("run-finding", i), f.dot, f.head.clone(), f.sub.clone(), "", i == last))))).into_any_element()
}

/// A button of the merge result; the pointer and the driver press the same.
pub fn press(what: &'static str, window: &mut Window, cx: &mut App) {
    let Some(page) = run::page(cx) else { return };
    let m = page.read(cx).detail.parts.merged.read(cx).get().m.clone();
    let then = |choice: &'static str| move |yes: Option<String>, _: &mut Window, cx: &mut App| if let Some(note) = yes { run::with_page(cx, |p: &mut Page, cx| p.finish(choice, &note, cx)); };
    match what {
        "changes" => {
            let done = then("changes");
            w::ask(window, cx, w::Ask { title: "What should change?".into(), ok: "Request changes".into(), prompt: Some(String::new()), placeholder: "The changes the Director should make".into(), ..Default::default() }, move |yes, window, cx| done(yes.filter(|t| !t.trim().is_empty()), window, cx));
        }
        "discard" => w::ask(window, cx, w::Ask { title: "Discard this run\u{2019}s work?".into(), message: "The worktree and its branch are deleted".into(), ok: "Discard".into(), danger: true, ..Default::default() }, then("discard")),
        "undo" => w::ask(window, cx, w::Ask { title: "Undo the merge?".into(), message: format!("{} goes back where it was; the work stays on {}", if m.parent.is_empty() { "The branch" } else { &m.parent }, m.branch).into(), ok: "Undo".into(), ..Default::default() }, then("undo")),
        "diff" => diff::open(&page, cx),
        x => page.update(cx, |p, cx| p.finish(if x == "merge" { "merge" } else { "keep" }, "", cx)),
    }
}

pub fn merged_view(d: &Merged, _: &mut Window, _: &mut App) -> AnyElement {
    let mut head = w::sect("run-merge", "Merge result").folds(d.open, to_page(|p, cx| p.fold("merge", cx)));
    if !d.rows.is_empty() { head = head.n(d.rows.len()); }
    if !d.open { return block(head).into_any_element(); }
    let m = &d.m;
    let button = |what: &'static str, words: SharedString, icon: Option<IconName>, kind: w::Kind| w::disabled(w::small_button(what, words, icon, kind), d.busy).on_click(move |_, window, cx| window.defer(cx, move |window, cx| press(what, window, cx)));
    let row = |i: usize, r: &HRow| rrow(("run-merged", i), if r.k == "escalate" { "bad" } else { "ok" }, r.words(), r.under(), r.at.map(hm).unwrap_or_default(), m.finishing && i + 1 == d.rows.len());
    let buttons = || div().flex().flex_wrap().gap(T::S_2);
    block(head)
        .when(m.finishing, |b| {
            let mut n = w::notice("run-finishing", w::Tone::Warn, "Done. Merge it, ask for changes, keep the branch or discard it: the result is in the Director\u{2019}s chat.").icon(Ico::Flag);
            if d.director { n = n.action("Open the result", None, to_page(|p, cx| p.open_chat(Some(""), cx))); }
            b.child(n).child(buttons()
                .child(button("merge", format!("Merge into {}", if m.parent.is_empty() { "the base" } else { &m.parent }).into(), None, w::Kind::Primary)).child(button("changes", "Request changes".into(), None, w::Kind::Default))
                .child(button("keep", "Keep the branch".into(), None, w::Kind::Ghost)).child(button("discard", "Discard".into(), None, w::Kind::Danger)))
        })
        .child(div().w_full().min_w_0().flex().flex_col().children(d.rows.iter().enumerate().map(|(i, r)| row(i, r)))
            .when(!m.finishing, |b| b.child(rrow("run-end", m.dot, format!("Run branch into {}", if m.parent.is_empty() { "its branch" } else { &m.parent }), m.end.clone(), "", true))))
        .when(!m.summary.is_empty(), |b| b.child(hint(m.summary.clone())))
        .when(m.undo || m.diff, |b| b.child(buttons().when(m.undo, |x| x.child(button("undo", "Undo".into(), Some(IconName::RotateCcw), w::Kind::Default))).when(m.diff, |x| x.child(button("diff", "Open the diff".into(), Some(IconName::GitBranch), w::Kind::Ghost)))))
        .when(!m.branch.is_empty(), |b| b.child(div().flex().flex_wrap().gap(T::S_1).child(hint("Worktree branch")).child(hint(m.branch.clone()).font_family(T::MONO_DS))))
        .into_any_element()
}
