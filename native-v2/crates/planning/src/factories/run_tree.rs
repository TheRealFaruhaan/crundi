//! A run as its tree of departments and branches, with what waits for the
//! person over it and what stands still under it (10.2; the web's
//! `treeBody`): one view for each part of the run (`run_store::RunParts`), so
//! a change draws its own part. The clocks and the live dots are the shared
//! ones, and only those of rows in view move. Each part is placed cached
//! (`panel::fit`): a tick in one replays the others.
//!
//! - `WaitingCard`, "Waiting for you": a row a thing, with its first answer;
//!   a permission's and a question's row opens its whole card under it
//!   (`cards.rs`);
//! - `Tiles`: Time, Handoffs, Cost;
//! - `RunTree`, "Departments and branches": the rows of the run's
//!   `view.tree`, their folds kept per run on this PC (`store::Folds`);
//! - `Extra`: why it is paused or stopped, its Wait steps, its findings.

use super::{cards::{self, Cards}, panel::{self, fit::{self, Fit, Fits}, pops::RunPop}, run_store::{self, Answer, Run, RunParts, Said}, store};
use crundi_core::flow::live::{self, Row, WaitItem};
use crundi_theme::{Ico, T};
use crundi_widgets::{self as w, TreeKind, TreeRow};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::json;
use std::{cell::Cell, collections::HashMap, rc::Rc};

/// Where something was drawn last, for what opens beside it.
type Spot = Rc<Cell<Bounds<Pixels>>>;
pub(super) fn spot(at: &Spot) -> impl IntoElement { let at = at.clone(); canvas(move |b, _, _| at.set(b), |_, _, _, _| {}).absolute().inset_0() }

fn parts(run: &Entity<Run>, cx: &App) -> RunParts { run.read(cx).parts.clone() }

// ─── Waiting for you ───

pub(super) struct WaitingCard {
    run: Entity<Run>,
    /// The whole card open under its row.
    open: Option<(String, Entity<Cards>)>,
    pop: Entity<RunPop>,
    spots: HashMap<String, Spot>,
    fit: Fit,
    _subs: [Subscription; 2],
}

impl WaitingCard {
    pub(super) fn new(run: &Entity<Run>, pop: &Entity<RunPop>, cx: &mut App) -> Entity<WaitingCard> {
        let (run, pop, p) = (run.clone(), pop.clone(), parts(run, cx));
        cx.new(|cx| WaitingCard { run, open: None, pop, spots: HashMap::new(), fit: Fit::default(), _subs: [
            cx.observe(&p.waiting, |v: &mut WaitingCard, p, cx| {
                // Answered, here or elsewhere: its card goes with its row.
                let now = p.read(cx).get();
                if v.open.as_ref().is_some_and(|(k, _)| !now.items.iter().any(|w| w.key() == *k)) { v.open = None; }
                v.spots.retain(|k, _| now.items.iter().any(|w| w.key() == *k));
                v.changed(cx);
            }),
            cx.observe(&p.said, |v: &mut WaitingCard, _, cx| v.changed(cx)),
        ] })
    }
    fn changed(&mut self, cx: &mut Context<Self>) { self.fit.changed(); cx.notify(); }

    /// Is a thing's whole card open under its row?
    pub(super) fn opened(&self) -> Option<&str> { self.open.as_ref().map(|(k, _)| k.as_str()) }
    #[cfg(test)]
    pub(super) fn card(&self) -> Option<Entity<Cards>> { self.open.as_ref().map(|(_, c)| c.clone()) }

    /// Open a thing's whole card, or shut the one that is open.
    pub(super) fn show(&mut self, key: &str, open: bool, window: &mut Window, cx: &mut Context<Self>) {
        if !open { if self.open.take().is_some() { self.changed(cx); } return; }
        if self.opened() == Some(key) { return; }
        let card = Cards::one(&self.run, key, cx);
        // Once it is drawn, the keys are on it.
        let c = card.downgrade();
        window.defer(cx, move |window, cx| if let Some(c) = c.upgrade() { c.update(cx, |c, cx| c.take_keys(window, cx)); });
        self.open = Some((key.into(), card));
        self.changed(cx);
    }

    fn press(&mut self, item: &WaitItem, window: &mut Window, cx: &mut Context<Self>) {
        // A crash asks for a note first.
        if item.kind == "crash" { let at = self.spots.get(&item.key()).map(|s| s.get()).unwrap_or_default(); let pop = self.pop.clone(); window.defer(cx, move |window, cx| pop.update(cx, |p, cx| p.recover(at, window, cx))); return; }
        let a = if item.kind == "permission" { Answer::Allow { run: false } } else { Answer::Act(live::line_act(item).action) };
        let (run, item) = (self.run.clone(), item.clone());
        window.defer(cx, move |window, cx| cards::answer(&run, &item, a, window, cx));
    }
}
impl Fits for WaitingCard { fn fit(&mut self) -> &mut Fit { &mut self.fit } }

impl Render for WaitingCard {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("factory-waiting");
        let now = parts(&self.run, cx).waiting.read(cx).get();
        if now.items.is_empty() { return fit::frame(div(), cx); }
        let mut card = w::list_card().warn().head("Waiting for you", now.items.len().to_string());
        for item in &now.items {
            let key = item.key();
            let said = run_store::said(&self.run, &key, cx);
            let open = self.opened() == Some(&key);
            let full = matches!(item.kind.as_str(), "ask" | "permission");
            let t = live::row_title(item);
            // (A question's line says where it is answered, as the web's does.)
            let sub = if item.kind == "ask" { format!("{}. Answer in the Director’s chat", if item.sub.is_empty() { "Ask me" } else { item.sub.as_str() }) } else { item.sub.clone() };
            let icon = Ico::from_name(live::row_icon(&item.kind)).unwrap_or(Ico::AlertTriangle);
            let mut row = w::card_row(SharedString::from(format!("fw-{key}")), icon, w::words(t.before).mono(t.mono).text(t.after)).sub(sub);
            // Its first answer; a question's are in its card, and an open card has its own.
            let mut act = div().relative().flex().items_center().gap(T::S_2);
            if item.kind != "ask" && !open {
                let label = if item.kind == "permission" { "Allow once".to_string() } else { live::line_act(item).label };
                let k = if item.kind == "permission" { "allow-once".to_string() } else { live::line_act(item).action };
                let id = SharedString::from(format!("fw-act-{key}"));
                let at = self.spots.entry(key.clone()).or_default().clone();
                let it = item.clone();
                act = act.child(match &said {
                    Some(Said::Busy(b)) if *b == k => w::busy(id, live::busy(&k), w::Kind::Default, w::Ctl::Small),
                    _ => w::disabled(w::small_button(id, label, None, w::Kind::Default), matches!(said, Some(Said::Busy(_) | Said::Done))).on_click(cx.listener(move |v, _, window, cx| { cx.stop_propagation(); v.press(&it, window, cx); })),
                }).child(spot(&at));
            }
            if full {
                // (The arrow on a question alone: a request's row has its Allow once, as on the web.)
                if item.kind == "ask" { act = act.child(div().flex_none().text_color(T::t3()).child(w::ico(if open { Ico::ChevronDown } else { Ico::ChevronRight }, T::IC_CHEV))); }
                let (me, k) = (cx.entity().downgrade(), key.clone());
                // (Out of the click: the card is made with the window.)
                row = row.on(move |window, cx| { let (me, k) = (me.clone(), k.clone()); window.defer(cx, move |window, cx| { let _ = me.update(cx, |v, cx| v.show(&k, !open, window, cx)); }); });
            }
            card = card.row(row.act(act));
            if let Some((_, c)) = self.open.as_ref().filter(|_| open) { card = card.block(div().p(T::S_2).child(c.clone())); }
            else if let Some(Said::Refused(why)) = &said {
                let (run, k) = (self.run.clone(), key.clone());
                card = card.block(div().p(T::S_2).child(w::notice(SharedString::from(format!("fw-no-{key}")), w::Tone::Bad, why.clone()).close(move |_, cx| run_store::say(&run, &k, None, cx))));
            }
        }
        fit::frame(div().pb(T::S_3).child(card), cx)
    }
}

// ─── Time, Handoffs, Cost ───

pub(super) struct Tiles { run: Entity<Run>, narrow: bool, fit: Fit, _sub: Subscription }
impl Tiles {
    pub(super) fn new(run: &Entity<Run>, cx: &mut App) -> Entity<Tiles> { let (run, p) = (run.clone(), parts(run, cx).figures); cx.new(|cx| Tiles { run, narrow: false, fit: Fit::default(), _sub: cx.observe(&p, |_, _, cx| cx.notify()) }) }
    /// Under 480 the time's limit stands under the time.
    /// (Notified: it is placed cached, so a width that crosses 480 alone would leave the old row.)
    pub(super) fn set_narrow(&mut self, on: bool, cx: &mut Context<Self>) { if self.narrow != on { self.narrow = on; self.fit.changed(); cx.notify(); } }
}
#[cfg(test)]
impl Tiles { pub(super) fn narrow(&self) -> bool { self.narrow } }
impl Fits for Tiles { fn fit(&mut self) -> &mut Fit { &mut self.fit } }
impl Render for Tiles {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("factory-tiles");
        let f = parts(&self.run, cx).figures.read(cx).get().of.clone();
        let x = live::figures(&f, w::elapsed::now_ms());
        let time = w::stat("Time", x.time).of(x.time_of);
        let time = match f.since { Some(s) => time.since(s), None => time };
        fit::frame(div().w_full().pb(T::S_3).child(w::stats([if self.narrow { time.stack() } else { time }, w::stat("Handoffs", x.handoffs).of(x.handoffs_of), w::stat("Cost", x.cost)])), cx)
    }
}

// ─── Departments and branches ───

pub(super) struct RunTree { run: Entity<Run>, tree: Entity<w::Tree>, fit: Fit, _subs: [Subscription; 2] }
impl RunTree {
    pub(super) fn new(run: &Entity<Run>, scroll: &ScrollHandle, cx: &mut App) -> Entity<RunTree> {
        let id = run.read(cx).id.clone();
        let (r2, scroll) = (run.downgrade(), scroll.clone());
        let tree = cx.new(|cx| w::Tree::new("Departments and branches", cx).in_scroll(&scroll)
            .on_fold({ let id = id.clone(); move |row, open, _, cx| { store::handles(cx).folds.update(cx, |f, cx| f.set_row(&id, row, open, cx)); } })
            .on_pick(move |row, window, cx| if let Some(run) = r2.upgrade() { pick(&run, &row.id, window, cx); }));
        let (run, p) = (run.clone(), parts(run, cx).tree);
        let t = cx.new(|cx| RunTree { _subs: [
            cx.observe(&p, |v: &mut RunTree, _, cx| { v.lay(cx); cx.notify(); }),
            // (Folded or opened by hand: as high as its rows are now.)
            cx.observe(&tree, |v: &mut RunTree, _, cx| { v.fit.changed(); cx.notify(); }),
        ], run, tree, fit: Fit::default() });
        t.update(cx, |t, cx| t.lay(cx));
        t
    }
    /// The rows with the words they have now, and the folds kept for this run.
    fn lay(&mut self, cx: &mut Context<Self>) {
        let rows = parts(&self.run, cx).tree.read(cx).get();
        let id = self.run.read(cx).id.clone();
        let folds: HashMap<SharedString, bool> = store::handles(cx).folds.update(cx, |f, _| live::foldable(&rows).into_iter().filter_map(|k| f.row(&id, k).map(|on| (SharedString::from(k.to_string()), on))).collect());
        let rows = rows.iter().map(row_of).collect();
        self.tree.update(cx, |t, cx| { t.set_folds(folds, cx); t.set_rows(rows, cx); });
    }
    pub(super) fn all(&mut self, open: bool, cx: &mut Context<Self>) {
        let rows = parts(&self.run, cx).tree.read(cx).get();
        let id = self.run.read(cx).id.clone();
        store::handles(cx).folds.update(cx, |f, cx| for k in live::foldable(&rows) { f.set_row(&id, k, open, cx); });
        self.lay(cx);
    }
    /// The rows shown now (the driver, the tests).
    pub(super) fn ids(&self, cx: &App) -> Vec<SharedString> { self.tree.read(cx).ids() }
}

/// A row of the server's tree as the shared tree draws it.
fn row_of(r: &Row) -> TreeRow {
    let kind = match r.kind.as_str() { "director" => TreeKind::Director, "manager" => TreeKind::Manager, "department" => TreeKind::Department, "branch" => TreeKind::Branch, "after" => TreeKind::After, "ask" => TreeKind::Ask, _ => TreeKind::Step };
    let mut t = w::tree_row(r.id.clone(), r.name.clone(), r.level.max(0) as usize, kind).under(r.parent.clone()).k(r.k.clone()).sub(r.sub.clone()).sub_tone(match r.sub_tone { live::Tone::Warn => "warn", live::Tone::Bad => "bad", _ => "" });
    if let Some(i) = Ico::from_name(&r.icon) { t = t.icon(i); }
    if !r.open { t = t.folded(); }
    if let Some(s) = &r.state {
        t = t.dot(match s.dot.as_str() { "live" => "live", "ok" => "ok", "warn" => "warn", "bad" => "bad", "idle" | "done" => "idle", "parked" => "parked", "unread" => "unread", _ => "" }).says(s.text.clone()).tag(s.tag.clone());
        if let Some(ms) = s.since { t = t.since(ms); }
        if s.tick { t = t.tick(); }
    }
    if r.kind == "director" || r.target.as_ref().is_some_and(|x| !x.chat_id.is_empty() || !x.token_id.is_empty() || !x.node_id.is_empty()) { t = t.target(); }
    t
}

/// A row pressed: the Director's chat, the question's card, the person's
/// transcript, or else its step on the canvas.
pub(super) fn pick(run: &Entity<Run>, id: &str, window: &mut Window, cx: &mut App) {
    let p = parts(run, cx);
    let Some(row) = p.tree.read(cx).get().iter().find(|r| r.id == id).cloned() else { return };
    let t = row.target.unwrap_or_default();
    let director = p.ctl.read(cx).get().director.clone();
    if row.kind == "director" || (!t.chat_id.is_empty() && t.chat_id == director) { return panel::open_chat(if director.is_empty() { &t.chat_id } else { &director }, cx); }
    let project = run.read(cx).project.clone();
    if row.kind == "ask" && !t.token_id.is_empty() { return panel::show_card(&project, &format!("a:{}", t.token_id), window, cx); }
    if !t.chat_id.is_empty() { return panel::open_person(&project, &t.chat_id, &row.name, "Tree", cx); }
    if !t.node_id.is_empty() { panel::show_step(&project, &t.node_id, cx); }
}

impl Fits for RunTree { fn fit(&mut self) -> &mut Fit { &mut self.fit } }
impl Render for RunTree {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("factory-tree");
        // (No count of its own: a row's clock or dot draws it, the rows count nothing.)
        let n = live::dept_count(&parts(&self.run, cx).tree.read(cx).get());
        let tool = |id: &'static str, icon: Ico, words: &'static str, open: bool, cx: &mut Context<Self>| w::ico_button(id, icon, words).size(T::H_PILL).on_click(cx.listener(move |t, _, _, cx| t.all(open, cx)));
        let tools = div().flex().items_center().gap(T::S_05).child(tool("ft-open", Ico::Max, "Open all", true, cx)).child(tool("ft-close", Ico::Min, "Close all", false, cx));
        fit::frame(div().w_full().min_w_0().flex().flex_col().child(w::sect("ft-head", "Departments and branches").n(n).right(tools)).child(self.tree.clone()), cx)
    }
}

// ─── What stands still ───

/// A Wait that goes on: what it waits for, when it gives up, its address, and the buttons that end it.
pub(super) fn wait_card(run: &Entity<Run>, i: usize, x: &run_store::Wait, cx: &mut App) -> Div {
    let end = |id: &'static str, words: &'static str, kind, outcome: &'static str, cx: &mut App| {
        let key = format!("ctl:wait:{}:{outcome}", x.token);
        let busy = matches!(run_store::said(run, &key, cx), Some(Said::Busy(_)));
        let (token, run) = (x.token.clone(), run.clone());
        if busy { return w::busy((id, i), words, kind, w::Ctl::Small); }
        w::small_button((id, i), words, None, kind).on_click(move |_, _, cx| { let (run, key, token) = (run.clone(), key.clone(), token.clone()); cx.defer(move |cx| run_store::control(&run, &key, json!({ "action": "endWait", "tokenId": token, "outcome": outcome }), cx)); })
    };
    let note = |t: String| div().text_size(T::TX_META).text_color(T::t3()).child(t);
    div().w_full().min_w_0().flex().flex_col().gap(T::S_2).p(T::S_3).rounded(T::R_CARD).border_1().border_color(T::line()).bg(T::bg2()).text_size(T::TX).line_height(relative(T::LH))
        .child(div().flex().items_center().gap(T::S_2).min_w_0().child(div().flex_none().text_color(T::t3()).child(w::ico(Ico::Clock, T::IC)))
            .child(div().min_w_0().truncate().font_weight(T::W_500).child(x.label.clone())).child(div().flex_1().min_w_0().truncate().text_size(T::TX_META).text_color(T::t2()).child(x.head.clone())))
        .when(!x.gives.is_empty(), |d| d.child(note(x.gives.clone())))
        .when(!x.last.is_empty(), |d| d.child(div().w_full().min_w_0().py(T::S_2).px(T::S_3).rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg0()).font_family(T::MONO_DS).text_size(T::TX_META).child(x.last.clone())))
        .when(!x.url.is_empty(), |d| {
            let curl = format!("curl -X POST '{}'", x.url);
            d.child(note("POST to this address to end it (body optional: {\"note\": \"…\"}, or {\"outcome\": \"failed\"}):".into()))
                .child(div().flex().items_center().gap(T::S_1).min_w_0().child(div().flex_1().min_w_0().truncate().font_family(T::MONO_DS).text_size(T::TX_META).child(x.url.clone())).child(w::copy_button(("fx-curl", i), "Copy the curl command", move |_| curl.clone())))
        })
        .child(div().flex().flex_wrap().gap(T::S_2).child(end("fx-end", "End the wait now", w::Kind::Default, "done", cx)).when(x.two, |d| d.child(end("fx-out", "Treat as timed out", w::Kind::Ghost, "timeout", cx))))
}

pub(super) struct Extra { run: Entity<Run>, open: bool, fit: Fit, _subs: [Subscription; 2] }
impl Extra {
    pub(super) fn new(run: &Entity<Run>, cx: &mut App) -> Entity<Extra> {
        let (run, p) = (run.clone(), parts(run, cx));
        cx.new(|cx| Extra { run, open: false, fit: Fit::default(), _subs: [cx.observe(&p.extra, |v: &mut Extra, _, cx| { v.fit.changed(); cx.notify(); }), cx.observe(&p.said, |v: &mut Extra, p, cx| if v.waits(cx) || p.read(cx).get().keys().any(|k| k.starts_with("ctl:wait")) { cx.notify(); })] })
    }
    fn waits(&self, cx: &App) -> bool { !parts(&self.run, cx).extra.read(cx).get().waits.is_empty() }
}
impl Fits for Extra { fn fit(&mut self) -> &mut Fit { &mut self.fit } }
impl Render for Extra {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("factory-extra");
        let x = parts(&self.run, cx).extra.read(cx).get();
        if x.line.is_none() && x.waits.is_empty() && x.findings.is_empty() { return fit::frame(div(), cx); }
        let mut d = div().w_full().min_w_0().flex().flex_col().gap(T::S_2).pt(T::S_3);
        if let Some((words, crashed)) = &x.line { d = d.child(w::notice("fx-why", w::Tone::Bad, words.clone()).icon(if *crashed { Ico::AlertTriangle } else { Ico::Pause })); }
        for (i, one) in x.waits.iter().enumerate() { d = d.child(wait_card(&self.run, i, one, cx)); }
        if !x.findings.is_empty() {
            let me = cx.entity().downgrade();
            d = d.child(div().child(w::sect("fx-findings", "Review findings").n(format!("{} of {}", x.open, x.findings.len())).folds(self.open, move |_, cx| { let _ = me.update(cx, |v, cx| { v.open = !v.open; v.fit.changed(); cx.notify(); }); }))
                .when(self.open, |d| d.children(x.findings.iter().enumerate().map(|(i, f)| w::lrow(("fx-finding", i), f.id.clone()).sub(f.sub.clone()).dot(if f.open { "warn" } else { "idle" }, false).quiet(true)))));
        }
        fit::frame(d, cx)
    }
}

