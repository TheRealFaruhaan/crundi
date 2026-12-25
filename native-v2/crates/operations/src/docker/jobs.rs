//! What compose and pull say while they run, in a drawer at the tab's foot.
//! It folds, and a job goes on without it: every 0.7 s while the drawer is
//! looked at, else every 5 s, and its end is said wherever one is.

use super::{kit::{self, enc, n, s as ss, t}, sizes, store::{self, Docker}};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::time::Duration;

const LOOKED_AT: Duration = Duration::from_millis(700);
const UNSEEN: Duration = Duration::from_secs(5);

pub struct Job { pub id: String, pub title: String, next: i64, pub done: bool, pub code: i64, pub folded: bool, pub log: Entity<w::LogView>, out: bool, _slow: Option<Task<()>> }

impl Job {
    /// Its state in words, and its dot ("" while it runs).
    pub fn word(&self) -> (String, &'static str) { match (self.done, self.code) { (false, _) => ("Running".into(), ""), (true, 0) => ("Done".into(), "ok"), (true, c) => (format!("Failed, exit {c}"), "bad") } }
    pub fn fold_tip(&self) -> &'static str { if self.folded { "Show the output" } else if self.done { "Hide the output" } else { "Hide the output (the job keeps running)" } }
}

/// A job that began: its drawer opens, in the place of the last one's.
pub fn watch(id: &str, title: &str, cx: &mut App) {
    let log = cx.new(|cx| w::LogView::new("Job output", cx));
    let e = cx.new(|cx: &mut Context<Job>| Job {
        id: id.into(), title: title.into(), next: 0, done: false, code: 0, folded: false, log, out: false,
        _slow: Some(cx.spawn(async move |me: WeakEntity<Job>, cx: &mut AsyncApp| loop {
            cx.background_executor().timer(UNSEEN).await;
            let Some(e) = me.upgrade() else { return };
            if cx.update(|cx| { ask(&e, None, cx); e.read(cx).done }) { return; }
        })),
    });
    store::upd(cx, |s| s.job = Some(e.clone()));
    ask(&e, None, cx);
}

/// What it said since. One request at a time.
fn ask(e: &Entity<Job>, one: Option<w::Asked>, cx: &mut App) {
    if e.read(cx).done || e.read(cx).out { return; }
    let (e, path) = e.update(cx, |j, cx| { j.out = true; (cx.entity(), format!("/api/docker/job?id={}&from={}", enc(&j.id), j.next)) });
    kit::go(cx, move |api| kit::meant(api.get(&path)), move |r, cx| {
        drop(one);
        let log = e.read(cx).log.clone();
        e.update(cx, |j, cx| {
            j.out = false;
            match &r {
                Err(_) => (j.done, j.code) = (true, -1),
                Ok(d) => (j.next, j.done, j.code) = (n(d, "next") as i64, t(d, "done"), n(d, "code") as i64),
            }
            if j.done { cx.notify(); }
        });
        log.update(cx, |l, cx| match &r { Err(_) => l.append("\n(lost track of this job)\n", w::LineKind::Bad, cx), Ok(d) => l.append(&ss(d, "text"), w::LineKind::Plain, cx) });
        let j = e.read(cx);
        if !j.done { return; }
        let (title, code) = (j.title.clone(), j.code);
        if code == 0 { kit::ok(cx, &format!("{title} finished")) } else { kit::err(cx, &format!("{title} failed (exit {code})")) }
        // (Closed, or another began: that one draws.)
        if store::read(cx, |s| s.open.is_none()) { store::reload(cx); }
    });
}

pub fn fold(cx: &mut App) {
    let Some(j) = store::read(cx, |s| s.job.clone()) else { return };
    j.update(cx, |j, cx| {
        j.folded = !j.folded;
        // It opens at its newest line.
        if !j.folded { j.log.update(cx, |l, cx| l.set_follow(true, cx)); }
        cx.notify();
    });
}
pub fn close(cx: &mut App) { store::upd(cx, |s| s.job = None); }

pub struct Drawer { hub: Entity<Docker>, job: Option<Entity<Job>>, watch: w::Watch, _hub: Subscription, _job: Vec<Subscription> }

impl Drawer {
    pub fn new(hub: Entity<Docker>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let watch = w::watch(LOOKED_AT, window, cx, |one, cx| if let Some(j) = store::read(cx, |s| s.job.clone()) { ask(&j, Some(one), cx) });
        let sub = cx.observe(&hub, |d: &mut Drawer, _, cx| d.told(cx));
        let mut d = Drawer { hub, job: None, watch, _hub: sub, _job: vec![] };
        d.told(cx);
        d
    }
    fn told(&mut self, cx: &mut Context<Self>) {
        let now = self.hub.read(cx).job.clone();
        if now == self.job { return; }
        self._job = match &now { Some(j) => vec![cx.observe(j, |_, _, cx| cx.notify()), cx.observe(&j.read(cx).log.clone(), |_, _, cx| cx.notify())], None => vec![] };
        self.job = now;
        cx.notify();
    }
}

impl Render for Drawer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("docker-job");
        let Some(e) = &self.job else { return div() };
        let j = e.read(cx);
        let (word, dot) = j.word();
        let running = !j.done;
        let mark = running.then(|| self.watch.mark());
        let state = if running { w::spinner(T::IC_CHEV).into_any_element() } else { w::status_dot(dot, false) };
        let head = div().flex().flex_none().items_center().gap(T::S_2).min_h(sizes::JOB_HEAD_H).pl(T::S_4).pr(T::S_3)
            .child(div().flex_none().flex().text_color(T::t3()).child(w::ico(Ico::Terminal, T::IC)))
            .child(div().flex_1().min_w_0().truncate().text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1()).child(w::find::mark(j.title.clone())).child(j.title.clone()))
            .child(div().flex().flex_none().items_center().gap(sizes::STATE_GAP).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).child(state).child(w::find::mark(word.clone())).child(word))
            .child(w::icon_button("docker-job-fold", if j.folded { IconName::ChevronUp } else { IconName::ChevronDown }, j.fold_tip()).on_click(|_, _, cx| fold(cx)))
            .when(j.done, |d| d.child(w::icon_button("docker-job-close", IconName::X, "Close").on_click(|_, _, cx| close(cx))));
        let d = div().relative().flex().flex_col().flex_none().w_full().min_w_0().border_t_1().border_color(T::line()).bg(T::bg1()).children(mark).child(head);
        if j.folded { return d; }
        // As high as its lines, up to 240 (4a: `w::output_box` with a height of its own).
        let rows = j.log.read(cx).buf().rows();
        let h = (sizes::JOB_LINE_H * rows as f32 + T::S_2 * 2.).clamp(sizes::JOB_OUT_MIN_H, sizes::JOB_OUT_MAX_H);
        // Its lines are cut once it is laid out: more of them, and it is laid out again.
        let (log, me) = (j.log.clone(), window.current_view());
        let again = canvas(move |_, _, cx| if log.read(cx).buf().rows() != rows { cx.defer(move |cx| cx.notify(me)); }, |_, _, _, _| {}).absolute().size_0();
        d.child(div().flex().flex_none().h(h).mx(T::S_4).mb(T::S_3).child(w::output_box(&j.log).fill())).child(again)
    }
}
