//! A run's Detail (9.4): the handoffs, a department's history with its
//! lanes, the limits, what waits for the person, cost and usage, the
//! findings, the merge result. Three columns, two under 1280 of the tab's
//! width.
//!
//! `State` is what the page keeps of it and works out (`work`, only while
//! Detail is on show): a `Part` for each block. The blocks' views are in
//! `detail/`: `handoffs`, `history` (with `lanes`), `limits`, `needs`, `end`
//! (cost, findings, merge), `diff`. The words and numbers are `rows`,
//! `rounds` and `say`, which draw nothing.

pub(super) mod diff;
mod end;
mod handoffs;
mod history;
mod lanes;
mod limits;
mod needs;
pub(super) mod rounds;
pub(super) mod rows;
pub(super) mod say;
mod sizes;

use super::{answers::{self, arr, n, s}, run::{page::Page, say as words}, store::{Leaf, Part}};
use crundi_core::flow::live::{self, Figures};
use gpui::{prelude::FluentBuilder as _, *};
use crundi_theme::T;
use rows::{Filter, HRow};
use serde_json::{json, Value};
use sizes as z;
use std::collections::{HashMap, HashSet};

/// The handoffs that show, newest first.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Hand { pub rows: Vec<HRow>, pub total: usize, pub filter: Filter }

/// A department's history.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct History {
    /// (its step, its name); empty: the factory has none.
    pub options: Vec<(String, String)>,
    pub on: String,
    pub line: String,
    pub out: usize,
    pub branches: usize,
    pub unread: usize,
    pub cost: String,
    pub lanes: rounds::Lanes,
    pub rounds: Vec<RoundRow>,
    pub open: bool,
}
/// A round, newest first.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct RoundRow { pub head: String, pub sub: String, pub time: String, pub dot: &'static str }

/// The limits.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Lims {
    pub l: say::Limits,
    /// The time, at the last answer; it runs from its `since`.
    pub time: Figures,
    pub elapsed: i64,
    pub open: bool,
    pub change: bool,
    /// Its loops, time and handoffs can be changed here ('factory-run-limits').
    pub own: bool,
    pub busy: bool,
}

/// What waits for the person.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Needs {
    /// Why it stopped.
    pub crash: Option<String>,
    /// The limit it reached, in words.
    pub cap: Option<String>,
    /// Something is asked, or a Wait goes on.
    pub asked: bool,
    pub waits: bool,
    pub busy: Option<String>,
}

#[derive(Clone, Default, PartialEq, Debug)]
pub struct Cost { pub total: String, pub words: String, pub rows: Vec<rounds::CostRow>, pub models: Vec<rounds::CostRow>, pub open: bool }
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Found { pub rows: Vec<say::Finding>, pub left: usize, pub open: bool }
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Merged { pub m: say::Merge, pub rows: Vec<HRow>, pub director: bool, pub open: bool, pub busy: bool }

#[derive(Clone)]
pub struct Parts {
    pub hand: Entity<Part<Hand>>,
    pub history: Entity<Part<History>>,
    pub lims: Entity<Part<Lims>>,
    pub needs: Entity<Part<Needs>>,
    pub cost: Entity<Part<Cost>>,
    pub found: Entity<Part<Found>>,
    pub merged: Entity<Part<Merged>>,
}

/// What the person chose in Detail, and what its blocks say.
pub struct State {
    pub filter: Filter,
    /// The department chosen ("" the first with a round).
    pub dept: String,
    pub change: bool,
    /// The blocks that are open.
    open: HashSet<&'static str>,
    pub parts: Parts,
}

impl State {
    pub fn new(cx: &mut App) -> State {
        let parts = Parts { hand: Part::new(cx), history: Part::new(cx), lims: Part::new(cx), needs: Part::new(cx), cost: Part::new(cx), found: Part::new(cx), merged: Part::new(cx) };
        State { filter: Filter::All, dept: String::new(), change: false, open: ["rounds", "limits", "cost", "merge"].into(), parts }
    }
    pub fn toggle(&mut self, what: &'static str) { if !self.open.remove(what) { self.open.insert(what); } }

    /// What every block says of the run now. `busy`: the control that is on its way.
    pub fn work(&mut self, run: &Value, journal: &[Value], times: &HashMap<i64, i64>, busy: Option<&str>, cx: &mut App) {
        let p = self.parts.clone();
        let (status, alive) = (s(run, "status"), words::alive(run));
        let all = rows::rows(run, journal);
        Part::set(&p.hand, Hand { total: all.len(), filter: self.filter, rows: all.iter().rev().filter(|r| self.filter.takes(r)).cloned().collect() }, cx);

        // (The run's last change is "now" for the lanes: a run that stands still draws the same each time.)
        let now = [s(run, "updatedAt"), journal.last().map(|e| s(e, "at")).unwrap_or_default()].iter().filter_map(|t| answers::iso_ms(t)).map(|t| t as i64).find(|t| *t > 0).unwrap_or(answers::now_ms() as i64);
        let f = &run["snapshot"];
        let (rs, turns) = rounds::rounds_of(run, times);
        let options = rounds::dept_options(f);
        let on = rounds::dept_shown(&options, &rs, &self.dept);
        let mine: Vec<&rounds::Round> = rs.iter().filter(|r| r.home == on).collect();
        let name = options.iter().find(|o| o.0 == on).map(|o| o.1.clone()).unwrap_or_default();
        let history = if options.is_empty() { History::default() } else { History {
            line: rounds::dept_line(&if name.starts_with("The Director") { "Director".to_string() } else { name }, &mine, alive), out: if alive { mine.iter().filter(|r| r.to.is_none()).count() } else { 0 },
            branches: crundi_core::flow::tree::branches_of(crundi_core::flow::tree::node(f, &on)).len(), unread: mine.iter().filter(|r| r.to.is_some() && r.unread).count(),
            cost: live::money(rounds::dept_cost(run, &on)), lanes: rounds::lanes(run, &on, &rs, &turns, now), open: self.open.contains("rounds"),
            rounds: mine.iter().rev().map(|r| RoundRow {
                head: format!("{}, round {}", r.name, r.round),
                sub: format!("{}{}", if r.failed { "Escalated" } else if r.to.is_some() { if r.unread { "Back, unread" } else { "Back, read" } } else if alive { "Out now" } else { "Was out when the run ended" }, if r.message.is_empty() { String::new() } else { format!(": {}", r.message) }),
                time: format!("{}{}", words::hm(r.from), r.to.map(|t| format!(" {}", live::work_time(t - r.from))).unwrap_or_default()),
                dot: if r.to.is_none() { if alive { "ok" } else { "parked" } } else if r.failed { "bad" } else if r.unread { "unread" } else { "parked" },
            }).collect(), options, on,
        } };
        Part::set(&p.history, history, cx);

        let time = super::words::run_figures(run, answers::now_ms());
        let own = crundi_shell::caps::has(cx, "factory-run-limits") == Some(true) && run["caps"].is_object();
        let l = say::limits(run);
        if !l.alive { self.change = false; }
        Part::set(&p.lims, Lims { elapsed: time.elapsed_ms, time, open: self.open.contains("limits"), change: self.change, own, busy: busy.is_some(), l }, cx);

        let answers_ = live::takes_answers(&status);
        let cap = &run["capHit"];
        let needs = Needs {
            crash: (status == "crashed").then(|| s(&run["crash"], "reason")),
            cap: (answers_ && cap.is_object()).then(|| format!("It reached its limit ({} {}){}", n(cap, "limit"), if s(cap, "which") == "maxMinutes" { "minutes" } else { "handoffs" }, if own { ". Or raise it under Run limits." } else { "" })),
            asked: live::open_waiting(run).iter().any(|w| super::cards::asks(w)), waits: answers_ && arr(run, "tokens").iter().any(|t| t["wait"].is_object()), busy: busy.map(Into::into),
        };
        Part::set(&p.needs, needs, cx);

        let cost = Cost { total: live::money(n(&run["usage"], "costUsd")), words: say::cost_words(run), rows: rounds::cost_rows(run), models: rounds::model_rows(run), open: self.open.contains("cost") };
        Part::set(&p.cost, cost, cx);
        let (rows_, left) = say::findings(run);
        Part::set(&p.found, Found { rows: rows_, left, open: self.open.contains("findings") }, cx);
        Part::set(&p.merged, Merged { m: say::merge(run), rows: all.into_iter().rev().filter(|r| r.merge).collect(), director: !s(run, "managerChatId").is_empty(), open: self.open.contains("merge"), busy: busy.is_some() }, cx);
    }

    pub fn state(&self, cx: &App) -> Value {
        let p = &self.parts;
        let (h, d, l, nd, c, f, m) = (p.hand.read(cx).get(), p.history.read(cx).get(), p.lims.read(cx).get(), p.needs.read(cx).get(), p.cost.read(cx).get(), p.found.read(cx).get(), p.merged.read(cx).get());
        let row = |r: &HRow| json!({ "key": r.key, "k": r.k, "main": r.words(), "sub": r.under(), "tone": r.icon_tone(), "replay": r.replay, "whole": r.whole });
        json!({
            "filter": h.filter.label(), "total": h.total, "rows": h.rows.iter().take(60).map(row).collect::<Vec<_>>(),
            "dept": d.on, "depts": d.options.iter().map(|o| &o.1).collect::<Vec<_>>(), "deptLine": d.line, "out": format!("{} of {}", d.out, d.branches), "unread": d.unread, "deptCost": d.cost,
            "lanes": d.lanes.rows.iter().map(|r| json!({ "name": r.name, "turns": r.turns.len(), "bars": r.bars.len() })).collect::<Vec<_>>(), "rounds": d.rounds.iter().map(|r| format!("{} · {} · {}", r.head, r.sub, r.time)).collect::<Vec<_>>(),
            "limits": l.l.rows.iter().map(|r| format!("{}: {}", r.name, r.words)).collect::<Vec<_>>(), "change": l.change, "own": l.own, "trusts": l.l.trusts, "teamBypass": l.l.team_bypass,
            "crash": nd.crash, "cap": nd.cap, "asked": nd.asked, "waits": nd.waits,
            "cost": c.total, "costWords": c.words, "costs": c.rows.iter().map(|r| format!("{}: {}", r.name, live::money(r.cost))).collect::<Vec<_>>(), "models": c.models.iter().map(|r| format!("{}: {}", r.name, live::money(r.cost))).collect::<Vec<_>>(),
            "findings": f.rows.iter().map(|r| format!("{} · {}", r.head, r.sub)).collect::<Vec<_>>(), "merge": { "end": m.m.end, "finishing": m.m.finishing, "undo": m.m.undo, "diff": m.m.diff, "rows": m.rows.iter().map(|r| r.words()).collect::<Vec<_>>() },
        })
    }
}

/// What the driver does in Detail ("factories-run <what> <a> <b>"). True: it knew it.
impl Page {
    pub fn detail_drive(&mut self, what: &str, a: &str, b: &str, cx: &mut Context<Page>) -> bool {
        match what {
            "filter" => self.filter(Filter::ALL.into_iter().find(|f| f.label().eq_ignore_ascii_case(a)).unwrap_or_default(), cx),
            // (By its id, or as the select names it.)
            "dept" => { let id = self.detail.parts.history.read(cx).get().options.iter().find(|o| o.1 == a).map_or(a.to_string(), |o| o.0.clone()); self.dept(&id, cx) }
            "jump" => self.jump(a.parse().unwrap_or(0), cx),
            "fold" => self.fold(["rounds", "limits", "cost", "findings", "merge"].into_iter().find(|x| *x == a).unwrap_or("merge"), cx),
            "change" => self.change(!self.detail.change, cx),
            "mode" => self.mode(a == "director", b == "bypass", cx),
            "finish" => self.finish(["merge", "keep", "changes", "discard", "undo"].into_iter().find(|x| *x == a).unwrap_or("keep"), b, cx),
            _ => return false,
        }
        true
    }
    pub fn filter(&mut self, f: Filter, cx: &mut Context<Page>) { self.detail.filter = f; self.work(cx); }
    pub fn dept(&mut self, id: &str, cx: &mut Context<Page>) { self.detail.dept = id.into(); self.work(cx); }
    pub fn fold(&mut self, what: &'static str, cx: &mut Context<Page>) { self.detail.toggle(what); self.work(cx); }
    pub fn change(&mut self, on: bool, cx: &mut Context<Page>) { self.detail.change = on; self.work(cx); }
    /// Whose actions ask first.
    pub fn mode(&mut self, director: bool, bypass: bool, cx: &mut Context<Page>) {
        if director { self.act("ctl:managerMode", json!({ "action": "managerMode", "mode": if bypass { "bypass" } else { "normal" } }), cx) }
        else { self.act("ctl:teamMode", json!({ "action": "teamMode", "mode": if bypass { "bypass" } else { "ask" } }), cx) }
    }
    /// What becomes of the finished run's work.
    pub fn finish(&mut self, choice: &'static str, note: &str, cx: &mut Context<Page>) {
        let mut body = json!({ "action": "finish", "choice": choice });
        if !note.trim().is_empty() { body["note"] = json!(note.trim()); }
        self.act("ctl:finish", body, cx);
    }
}

// ─── The layout ───

pub struct DetailView {
    page: Entity<Page>,
    hand: Entity<handoffs::HandView>,
    history: Entity<Leaf<History>>,
    lims: Entity<limits::LimitsView>,
    needs: Entity<needs::NeedsView>,
    cost: Entity<Leaf<Cost>>,
    found: Entity<Leaf<Found>>,
    merged: Entity<Leaf<Merged>>,
    parts: Parts,
    three: bool,
    long: bool,
    any: (bool, bool),
    cols: [ScrollHandle; 3],
    _subs: [Subscription; 3],
}

impl DetailView {
    pub fn new(page: &Entity<Page>, window: &mut Window, cx: &mut App) -> Entity<DetailView> {
        let p = page.read(cx).detail.parts.clone();
        let (hand, lims, needs) = (handoffs::HandView::new(&p.hand, cx), limits::LimitsView::new(page, &p.lims, window, cx), needs::NeedsView::new(page, &p.needs, window, cx));
        let (history, cost) = (Leaf::plain("fx-run-history", &p.history, history::view, cx), Leaf::plain("fx-run-cost", &p.cost, end::cost_view, cx));
        let (found, merged) = (Leaf::plain("fx-run-findings", &p.found, end::found_view, cx), Leaf::plain("fx-run-merge", &p.merged, end::merged_view, cx));
        let page = page.clone();
        cx.new(|cx| {
            let mut v = DetailView { _subs: [cx.observe(&p.hand, Self::again), cx.observe(&p.needs, Self::again), cx.observe(&p.found, Self::again)], page, hand, history, lims, needs, cost, found, merged, parts: p, three: true, long: false, any: (false, false), cols: Default::default() };
            (v.long, v.any) = v.shape(cx);
            v
        })
    }
    /// What the layout goes by: the handoffs are a list of their own; something is needed; something was found.
    fn shape(&self, cx: &App) -> (bool, (bool, bool)) {
        let n = self.parts.needs.read(cx).get();
        (self.parts.hand.read(cx).get().rows.len() > z::PLAIN_MOST, (n.crash.is_some() || n.cap.is_some() || n.asked || n.waits, !self.parts.found.read(cx).get().rows.is_empty()))
    }
    fn again<T: 'static>(&mut self, _: Entity<Part<T>>, cx: &mut Context<Self>) { let now = self.shape(cx); if now != (self.long, self.any) { (self.long, self.any) = now; cx.notify(); } }
    #[cfg(test)]
    pub fn limits(&self) -> Entity<limits::LimitsView> { self.lims.clone() }
    pub fn drive(&mut self, what: &str, a: &str, b: &str, window: &mut Window, cx: &mut Context<Self>) -> Option<Value> {
        match what {
            "limit" => Some(json!({ "ok": self.lims.update(cx, |l, cx| l.put(a, b, window, cx)) })),
            "apply" => Some(json!({ "ok": self.lims.update(cx, |l, cx| l.apply(a, cx)) })),
            "limit-state" => Some(self.lims.read(cx).state(cx)),
            "note" => { self.needs.update(cx, |n, cx| n.put(a, window, cx)); Some(json!({ "ok": true })) }
            "recover-note" => { self.needs.update(cx, |n, cx| n.recover(cx)); Some(json!({ "ok": true })) }
            "whole" => { self.hand.update(cx, |h, cx| h.toggle(a, cx)); Some(json!({ "ok": true })) }
            "press" => { window.defer(cx, { let a: &'static str = ["merge", "changes", "discard", "undo", "keep", "diff"].into_iter().find(|x| *x == a).unwrap_or("keep"); move |window, cx| end::press(a, window, cx) }); Some(json!({ "ok": true })) }
            _ => None,
        }
    }
}

impl Render for DetailView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("fx-run-detail");
        let _ = &self.page;
        let (me, was) = (cx.entity().downgrade(), self.three);
        let probe = canvas(move |b, _, cx| { let on = b.size.width >= z::THREE_FROM; if on != was { let me = me.clone(); cx.defer(move |cx| { let _ = me.update(cx, |v, cx| { v.three = on; cx.notify(); }); }); } }, |_, _, _, _| {}).absolute().top_0().left_0().size_full();
        let col = |id: &'static str, s: &ScrollHandle| div().id(id).h_full().min_h_0().min_w_0().py(T::S_4).flex().flex_col().gap(T::S_4).overflow_y_scroll().track_scroll(s);
        let hand = if self.long { div().flex_1().min_w_0().h_full().min_h_0().py(T::S_4).child(self.hand.clone().cached(StyleRefinement::default().size_full())).into_any_element() } else { col("run-col-1", &self.cols[0]).flex_1().child(crate::factories::panel::fit::place(&self.hand, cx)).into_any_element() };
        let history = Leaf::fit(&self.history, cx);
        let side: Vec<AnyElement> = [Some(div().flex_none().w_full().child(self.lims.clone()).into_any_element()), Some(Leaf::fit(&self.cost, cx)), self.any.1.then(|| Leaf::fit(&self.found, cx)), Some(Leaf::fit(&self.merged, cx))].into_iter().flatten().collect();
        let needs = self.any.0.then(|| div().flex_none().w_full().child(self.needs.clone()));
        let root = div().id("run-detail").relative().size_full().min_h_0().bg(T::bg0()).flex().gap(T::S_4).px(T::S_4).child(probe).child(hand);
        if self.three {
            root.child(col("run-col-2", &self.cols[1]).flex_1().child(history)).child(col("run-col-3", &self.cols[2]).flex_none().w(z::SIDE_W).children(needs).children(side))
        } else {
            root.child(col("run-col-2", &self.cols[1]).flex_1().children(needs).child(history).children(side))
        }
    }
}

/// A block (.ff-dpanel): its head stands 8 further out than what is in it.
fn block(head: impl IntoElement) -> Div {
    div().w_full().min_w_0().flex().flex_col().gap(T::S_2).pt(T::S_2).pb(T::S_4).px(T::S_4).rounded(T::R_PANEL).border_1().border_color(T::line()).bg(T::bg1()).text_size(T::TX).line_height(relative(T::LH))
        .child(self::head(head))
}
/// (The shared head keeps 8 under it for a page's sections; a block's own gap is in its place.)
fn head(e: impl IntoElement) -> Div { div().mx(-T::S_2).mb(-T::S_2).child(e) }
/// A quiet line (.ff-hint).
fn hint(t: impl Into<SharedString>) -> Div { div().min_w_0().text_size(T::TX_META).line_height(relative(z::LINE_H)).text_color(T::t3()).child(t.into()) }
/// A row of a block: its dot, its words over a line, its time (.ff-rrow).
fn rrow(key: impl Into<ElementId>, dot: &'static str, head: impl Into<SharedString>, sub: impl Into<SharedString>, time: impl Into<SharedString>, last: bool) -> Stateful<Div> {
    let (sub, time): (SharedString, SharedString) = (sub.into(), time.into());
    let mark = if dot == "unread" { div().size(T::DOT_DS).rounded_full().bg(T::accent()).into_any_element() } else { crundi_widgets::status_dot(dot, false).into_any_element() };
    div().id(key).w_full().min_w_0().flex().items_start().gap(T::S_2).py(T::S_2).when(!last, |d| d.border_b_1().border_color(T::line()))
        .child(div().flex_none().w(z::DOT_W).pt(z::DOT_DOWN).child(mark))
        .child(div().flex_1().min_w_0().flex().flex_col().text_size(T::TX).child(div().font_weight(T::W_500).child(head.into())).when(!sub.is_empty(), |d| d.child(div().text_size(T::TX_DESC).text_color(T::t2()).child(sub))))
        .when(!time.is_empty(), |d| d.child(div().flex_none().whitespace_nowrap().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(time)))
}
/// The room of the names and of the figures of such lines, so that their bars stand under each other (.ff-lims): the
/// widest of each, the bar keeps 48 at least and a name wraps before that.
fn cols<'a>(rows: impl Iterator<Item = (&'a str, &'a str)>, window: &mut Window) -> (Pixels, Pixels) {
    let (mut name, mut words) = (z::NAME_MIN, px(0.));
    for (n, w) in rows { name = name.max(wide(n, T::TX_DESC, T::SANS, window)); words = words.max(wide(w, T::TX_META, T::MONO_DS, window)); }
    (name.min(z::NAME_MOST).min(z::SIDE_W - 2. * (T::S_4 + px(1.)) - 2. * T::S_3 - z::BAR_MIN_W - words).max(z::NAME_MIN), words)
}
/// How wide words stand on one line.
pub(super) fn wide(t: &str, size: Pixels, family: &'static str, window: &mut Window) -> Pixels {
    let run = TextRun { len: t.len(), font: Font { family: family.into(), ..crundi_theme::ui_font() }, color: T::t1(), background_color: None, underline: None, strikethrough: None };
    window.text_system().shape_line(t.to_string().into(), size, &[run], None).width.ceil()
}
/// A limit's or a cost's line: its name, its bar, its figure.
fn meter(name: impl Into<SharedString>, room: (Pixels, Pixels), bar: impl IntoElement, words: impl IntoElement) -> Div {
    div().w_full().min_w_0().flex().items_center().gap(T::S_3).child(div().flex_none().w(room.0).text_size(T::TX_DESC).text_color(T::t2()).child(name.into())).child(div().flex_1().min_w_0().child(bar))
        .child(div().flex_none().w(room.1).flex().justify_end().whitespace_nowrap().font_family(T::MONO_DS).text_size(T::TX_META).child(words))
}
