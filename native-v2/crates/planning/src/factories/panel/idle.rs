//! The panel with no run going (the web's `idle()`): what a factory is, Start
//! a factory, the earlier runs, the triggers with Add a trigger.

use super::{fold, load, run_store::tone_of, sizes as z, Bench, Rest, Show};
use super::super::{list, answers::{self, arr, b, s}, start, store::Part, triggers, words};
use chrono::{Datelike, Local, TimeZone as _, Timelike};
use crundi_core::{flow::live, time};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets::{self as w, RtLine};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;

/// How many earlier runs are listed (the tab has them all).
pub(super) const EARLIER: usize = 8;

/// The area's `Screen` still makes these two for the panel; its own view draws it now, so they are empty.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Idle;
pub struct PanelLeaf;
impl PanelLeaf { pub fn new(cx: &mut App) -> Entity<PanelLeaf> { cx.new(|_| PanelLeaf) } }
impl Render for PanelLeaf { fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div() } }

pub(super) struct IdleView { bench: Entity<Bench>, rest: Entity<Part<Rest>>, scroll: ScrollHandle, _subs: [Subscription; 2] }
impl IdleView {
    pub(super) fn new(bench: &Entity<Bench>, cx: &mut App) -> Entity<IdleView> {
        let (bench, rest) = (bench.clone(), bench.read(cx).rest.clone());
        cx.new(|cx| IdleView { _subs: [cx.observe(&bench, |_, _, cx| cx.notify()), cx.observe(&rest, |_, _, cx| cx.notify())], bench, rest, scroll: ScrollHandle::new() })
    }
}

impl Render for IdleView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("factory-idle");
        let page = div().id("factory-idle").size_full().min_h_0().overflow_y_scroll().track_scroll(&self.scroll);
        let project = self.bench.read(cx).project.clone();
        let retry = { let p = project.clone(); move || { let p = p.clone(); w::act(move |_, cx| { let p = p.clone(); cx.defer(move |cx| load(&p, cx)); }) } };
        if let Show::Failed(why) = &self.bench.read(cx).show { return page.child(div().p(T::S_3).child(w::failed("fi-failed", format!("Could not load the runs: {why}"), Some(retry())))); }
        let r = self.rest.read(cx).get();
        let now = answers::now_ms();
        let folds = |runs: bool| { let b = self.bench.clone(); move |_: &mut Window, cx: &mut App| { let b = b.clone(); cx.defer(move |cx| fold(&b, runs, None, cx)); } };
        let (start_p, add_p) = (project.clone(), project.clone());
        let mut d = div().w_full().min_w_0().flex().flex_col().p(T::S_3)
            .child(div().max_w(z::LEDE_W).mb(T::S_3).text_size(z::LEDE_TX).line_height(relative(z::LEDE_LH)).text_color(T::t2()).child("A team you designed takes one change request to a merged result in its own worktree. One runs at a time per project."))
            .child(div().w_full().mb(T::S_4).child(w::primary_icon("fi-start", IconName::Play, "Start a factory").w_full().on_click(move |_, _, cx| { let p = start_p.clone(); cx.defer(move |cx| start::open(&p, "", start::Then::Panel, cx)); })));
        if !r.runs.is_empty() {
            d = d.child(w::sect("fi-past", "Earlier runs").n(r.runs.len().min(EARLIER)).folds(r.runs_open, folds(true)));
            d = d.when(r.runs_open, |d| d.child(div().w_full().min_w_0().flex().flex_col().mb(T::S_4).children(r.runs.iter().take(EARLIER).enumerate().map(|(i, r)| run_row(i, r, now)))));
        }
        let failed = !r.triggers_failed.is_empty();
        let mut head = w::sect("fi-trig", "Triggers").folds(r.triggers_open, folds(false))
            .right(w::small_button("fi-add", "Add a trigger", Some(IconName::Plus), w::Kind::Ghost).on_click(move |_, _, cx| { let p = add_p.clone(); cx.stop_propagation(); cx.defer(move |cx| triggers::open(&p, "", cx)); }));
        if !failed { head = head.n(r.triggers.len()); }
        d = d.child(head);
        if r.triggers_open {
            d = d.child(div().w_full().min_w_0().flex().flex_col().mb(T::S_4)
                .when(failed, |d| d.child(w::failed("fi-trig-failed", format!("Could not load the triggers: {}", r.triggers_failed), Some(retry()))))
                .when(!failed && r.triggers.is_empty(), |d| d.child(div().mb(T::S_1).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child("Start a factory at a time of day, when a kanban card enters a column, or when a webhook is called. The change request is filled in from the card or the call.")))
                .children(r.triggers.iter().enumerate().map(|(i, t)| trigger_row(i, t, &project, now))));
        }
        page.child(d)
    }
}

/// The run's row: its line, when it was started, how long it took and what it cost.
fn run_row(i: usize, r: &Value, now: f64) -> AnyElement {
    let ((dot, live_), (line, tone)) = (words::run_dot(r), words::run_line(r));
    let at = answers::iso_ms(&s(r, "createdAt")).map(|t| time::when(&Local, t as i64, now as i64)).unwrap_or_default();
    let f = words::run_figures(r, now);
    let cost = words::run_cost(r).map(|c| w::words(" · ").mono(live::money(c))).unwrap_or_default();
    let took = match f.since { Some(ms) => RtLine::both(RtLine::since(ms), cost), None => RtLine::both(w::part::mono(live::work_time(f.elapsed_ms)), cost) };
    let (id, name) = (s(r, "id"), s(r, "factoryName"));
    w::lrow(("fi-run", i), if name.is_empty() { "Factory".into() } else { name }).id(live::short(r)).note(s(r, "task")).sub(line).sub_tone(match tone { live::Tone::Warn => "warn", live::Tone::Bad => "bad", _ => "" })
        .rt(w::part::mono(at), took).dot(tone_of(dot), live_).tip(s(r, "task")).on(move |_, cx| { let id = id.clone(); cx.defer(move |cx| list::open_run_in_tab(&id, cx)); }).into_any_element()
}

/// The trigger's row: what fires it, and when it does next or did last.
fn trigger_row(i: usize, t: &Value, project: &str, now: f64) -> AnyElement {
    let (on, name, when) = (b(t, "enabled"), s(t, "name"), answers::trigger_when(t));
    let waiting = arr(t, "queue").len();
    let sub = if waiting > 0 { format!("{when}, {waiting} waiting") } else { when.clone() };
    let icon = match s(t, "kind").as_str() { "schedule" => Ico::Calendar, "kanban" => Ico::Kanban, "webhook" => Ico::Link, "tag" => Ico::Branch, _ => Ico::Zap };
    let (id, p) = (s(t, "id"), project.to_string());
    let right = div().flex().items_center().gap(T::GAP_6).child(w::status_dot(if on { "ok" } else { "idle" }, false)).child(fires(t, now as i64).el(None)).into_any_element();
    w::lrow(("fi-trigger", i), if name.is_empty() { when } else { name }).sub(sub).icon(icon).off(!on).rt(RtLine::El(right), "").on(move |_, cx| { let (p, id) = (p.clone(), id.clone()); cx.defer(move |cx| triggers::open(&p, &id, cx)); }).into_any_element()
}

/// "Paused", "Next 09:00", "Last 12 Dec", "Never fired".
pub(super) fn fires(t: &Value, now: i64) -> w::Words {
    if !b(t, "enabled") { return w::words("Paused"); }
    // (A time of today is its hour; a day to come reads as the web's dayWord says it: "Today" too, so its hour.)
    let word = |at: i64| match (time::day_word(&Local, at, now).as_str(), Local.timestamp_millis_opt(at).earliest()) { ("Today", Some(d)) => format!("{:02}:{:02}", d.hour(), d.minute()), (x, _) => x.to_string() };
    if let Some(at) = next(t, now) { return w::words("Next ").mono(word(at)); }
    match arr(t, "history").first().and_then(|h| answers::iso_ms(&s(h, "at"))) { Some(at) => w::words("Last ").mono(word(at as i64)), None => w::words("Never fired") }
}

/// When a schedule fires next (the web's `nextAt`); its days are the week's, Sunday 0; none said is every day.
fn next(t: &Value, now: i64) -> Option<i64> {
    if s(t, "kind") != "schedule" { return None; }
    let at = s(&t["schedule"], "at");
    let (h, m) = at.split_once(':').filter(|(h, m)| h.len() == 2 && m.len() == 2)?;
    let (h, m) = (h.parse().ok()?, m.parse().ok()?);
    let days: Vec<i64> = arr(&t["schedule"], "days").iter().filter_map(|d| d.as_i64()).collect();
    let today = Local.timestamp_millis_opt(now).earliest()?.date_naive();
    (0..8).filter_map(|i| {
        let d = today + chrono::Days::new(i);
        let at = Local.from_local_datetime(&d.and_hms_opt(h, m, 0)?).earliest()?.timestamp_millis();
        (at > now && (days.is_empty() || days.contains(&(d.weekday().num_days_from_sunday() as i64)))).then_some(at)
    }).next()
}
