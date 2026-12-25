//! A container's numbers: CPU, memory, network and disk, a sample every 2
//! seconds while Stats is looked at, kept while the tab lives.

use super::{fmt::{self, bytes, num, pct, plural}, kit::{self, enc, n, s as ss, t}, sizes, store::Docker, system::help};
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;
use std::time::Duration;

const EVERY: Duration = Duration::from_secs(2);
/// Four minutes of them.
const KEPT: usize = 120;

#[derive(Clone, PartialEq, Debug, Default)]
pub enum State { #[default] Measuring, On, Off, Missing, Failed(String) }

pub struct Numbers { pub id: String, pub samples: Vec<Value>, pub state: State }

/// A container's own, kept from the last time it was open.
pub fn of(id: &str, hub: &Entity<Docker>, cx: &mut App) -> Entity<Numbers> {
    if let Some(n) = hub.read(cx).numbers.get(id) { return n.clone(); }
    let n = cx.new(|_| Numbers { id: id.into(), samples: vec![], state: State::Measuring });
    let k = n.clone();
    hub.update(cx, |s, _| s.numbers.insert(id.into(), k));
    n
}

impl Numbers {
    /// True when there is something new to draw.
    pub fn take(&mut self, r: Result<Value, w::LoadError>) -> bool {
        let state = match &r {
            Err(w::LoadError::Missing) => State::Missing,
            Err(w::LoadError::Said(e)) => State::Failed(e.to_string()),
            Ok(d) if !t(d, "running") => State::Off,
            Ok(_) => State::On,
        };
        let mut new = self.state != state;
        if state == State::Off { self.samples.clear(); }
        if state == State::On && let Some(x) = r.ok().and_then(|d| d.get("stats").filter(|x| !x.is_null()).cloned()) {
            self.samples.push(x);
            if self.samples.len() > KEPT { self.samples.remove(0); }
            new = true;
        }
        self.state = state;
        new
    }
}

fn ask(e: &Entity<Numbers>, one: Option<w::Asked>, cx: &mut App) {
    if e.read(cx).state == State::Missing { return; }
    let (e, path) = (e.clone(), format!("/api/docker/containers/stats?id={}", enc(&e.read(cx).id)));
    kit::go(cx, move |api| kit::meant(api.get(&path)), move |r, cx| {
        drop(one);
        let r = r.map_err(|e| if kit::missing(&e) { w::LoadError::Missing } else { w::LoadError::Said(kit::why(&e).into()) });
        e.update(cx, |n, cx| if n.take(r) { cx.notify(); });
    });
}

/// A chart, in words and lines.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Chart { pub title: &'static str, pub value: String, pub of: String, pub a: Vec<f32>, pub b: Vec<f32>, pub max: f32, pub over: bool, pub legend: Vec<String> }

pub fn charts(samples: &[Value]) -> (Vec<Chart>, String) {
    let Some(last) = samples.last() else { return (vec![], String::new()) };
    let col = |k: &str| samples.iter().map(|x| num(x, k)).collect::<Vec<_>>();
    let (cpu, mem) = (col("cpuPct"), col("memory"));
    let [rx, tx, br, bw] = ["netRx", "netTx", "blkRead", "blkWrite"].map(|k| fmt::rates(samples, k));
    let now = |a: &[Option<f64>]| format!("{}/s", bytes(Some(a.last().copied().flatten().unwrap_or(0.))));
    let all = |k: &str| bytes(num(last, k));
    let cpus = n(last, "cpus");
    let (used, limit) = (num(last, "memory"), num(last, "memoryLimit").filter(|l| *l > 0.));
    let share = used.zip(limit).map(|(m, l)| m / l * 100.);
    let top = |a: &[&[Option<f64>]], floor: f64| fmt::chart_max(a, floor) as f32;
    let list = vec![
        Chart { title: "CPU", value: pct(num(last, "cpuPct")), of: if cpus > 0. { format!("of one core, {} available", ss(last, "cpus")) } else { "of one core".into() }, a: fmt::series(&cpu), max: top(&[&cpu], 100.), over: num(last, "cpuPct").unwrap_or(0.) > cpus.max(1.) * 90., ..Default::default() },
        Chart { title: "Memory", value: bytes(used), of: limit.map(|l| format!("of {} ({})", bytes(Some(l)), pct(share))).unwrap_or_default(), a: fmt::series(&mem), max: limit.map(|l| l as f32).unwrap_or_else(|| top(&[&mem], 0.)), over: share.is_some_and(|s| s > 90.), ..Default::default() },
        Chart { title: "Network", value: now(&rx), of: "in".into(), a: fmt::series(&rx), b: fmt::series(&tx), max: top(&[&rx, &tx], 0.), legend: vec![format!("in {}, {} in all", now(&rx), all("netRx")), format!("out {}, {} in all", now(&tx), all("netTx"))], ..Default::default() },
        Chart { title: "Disk", value: now(&br), of: "read".into(), a: fmt::series(&br), b: fmt::series(&bw), max: top(&[&br, &bw], 0.), legend: vec![format!("read {} in all", all("blkRead")), format!("written {} in all", all("blkWrite"))], ..Default::default() },
    ];
    let (secs, pids) = (samples.len() * 2, n(last, "pids") as usize);
    let mins = (secs as f64 / 60. * 10.).round() / 10.;
    let span = if secs < 60 { plural(secs, "second") } else if mins == 1. { "1 minute".into() } else { format!("{mins} minutes") };
    (list, format!("{} · a sample every 2 seconds, the last {span}", if pids == 1 { "1 process".into() } else { format!("{pids} processes") }))
}

/// The tab: a leaf, so a sample redraws it alone.
pub struct Stats { numbers: Entity<Numbers>, hub: Entity<Docker>, scroll: ScrollHandle, watch: w::Watch, _subs: [Subscription; 2] }

impl Stats {
    pub fn new(numbers: Entity<Numbers>, hub: Entity<Docker>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let subs = [cx.observe(&numbers, |_, _, cx| cx.notify()), cx.observe(&hub, |_, _, cx| cx.notify())];
        let e = numbers.clone();
        Stats { watch: w::watch(EVERY, window, cx, move |one, cx| ask(&e, Some(one), cx)), numbers, hub, scroll: ScrollHandle::new(), _subs: subs }
    }
}

fn card(c: Chart) -> Div {
    let leg = |i: usize, t: String| div().flex().items_center().gap(sizes::STATE_GAP).min_w_0().child(div().flex_none().w(sizes::LEG_W).h(sizes::LEG_H).bg(if i == 0 { T::t2() } else { T::t3() })).child(t);
    div().flex().flex_col().flex_1().min_w_0().gap(T::S_2).p(T::S_3).rounded(T::R_CARD).border_1().border_color(T::line()).bg(T::bg2())
        .child(div().flex().items_baseline().justify_between().gap(T::S_2).min_w_0()
            .child(div().flex_none().text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t3()).child(c.title))
            .child(div().flex().items_baseline().min_w_0().overflow_hidden().whitespace_nowrap().text_size(T::TX).line_height(relative(T::LH))
                .child(div().font_family(T::MONO_DS).font_weight(T::W_500).text_color(if c.over { T::warn() } else { T::t1() }).child(c.value))
                .when(!c.of.is_empty(), |d| d.child(div().ml(T::S_1).text_size(T::TX_META).text_color(T::t3()).child(c.of)))))
        .child(w::chart(c.a, c.b, c.max, c.over))
        .when(!c.legend.is_empty(), |d| d.child(div().flex().flex_wrap().gap_x(T::S_3).gap_y(T::S_1).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t3()).children(c.legend.into_iter().enumerate().map(|(i, t)| leg(i, t)))))
}

impl Render for Stats {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("docker-stats");
        let n = self.numbers.read(cx);
        let page = w::view_page("docker-stats").scroll(&self.scroll);
        let full = |e: AnyElement| div().flex().flex_col().flex_1().min_h_0().p(T::S_4).child(e);
        let e = self.numbers.clone();
        let page = match &n.state {
            State::Missing => page.body(full(w::empty_state("This server does not support a container’s numbers").icon(Ico::BarChart).into_any_element())),
            State::Off => page.body(full(w::empty_state("Not running").icon(Ico::BarChart).body("The container is not running, so there is nothing to measure.").into_any_element())),
            State::Failed(why) if n.samples.is_empty() => page.body(full(w::failed("docker-stats-err", if why.is_empty() { "No numbers".to_string() } else { why.clone() }, Some(w::act(move |_, cx| ask(&e, None, cx)))).into_any_element())),
            _ if n.samples.is_empty() => page.body(full(w::loading("Measuring").into_any_element())),
            state => {
                let (list, note) = charts(&n.samples);
                let per = if self.hub.read(cx).wide(sizes::CHARTS_FROM) { 2 } else { 1 };
                let rows = list.chunks(per).map(|r| div().flex().gap(T::S_3).children(r.iter().cloned().map(card)).into_any_element()).collect::<Vec<_>>();
                // One read that failed leaves what is drawn, and says so.
                let page = match state { State::Failed(why) => page.notice(w::failed("docker-stats-err", why.clone(), None)), _ => page };
                page.section(div().flex().flex_col().gap(T::S_3).children(rows).child(help(note)))
            }
        };
        div().relative().size_full().child(self.watch.mark()).child(page)
    }
}
