//! The run open in the Factories tab: which point of it is on show, Live or
//! Detail, the step chosen, the transcript over the canvas and the docked
//! chat; and what each part of the screen draws, worked out from the run's
//! store (`run_store`) when something of it changed. A part that says the
//! same tells nobody. Detail's parts are worked out only while Detail is on
//! show.

use super::{say, sizes as z};
use crate::factories::{answers::{self, arr, s}, cards::Card, detail, run_store::{self, Control, Run, Said}, seen, store::{prefs, with, Part, Shared}, transcript::Who};
use crundi_core::flow::{live::{self, Figures}, replay, tree};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

#[derive(Clone, Copy, PartialEq, Eq, Default, Debug)]
pub enum View { #[default] Live, Detail }

/// The bar.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Top {
    pub bar: say::Bar,
    /// The time's: its clock runs from `since` (none at a past moment).
    pub time: Figures,
    pub past: bool,
    pub view: View,
    /// How many of its words are folded.
    pub narrow: u8,
    /// The docked chat is put away: "…" brings it back.
    pub hidden: bool,
    pub busy: Option<&'static str>,
}
/// The lines under the bar: what the server refused, what needs the person; at a past moment, what waited then.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Lines { pub refused: String,
    /// Pause was pressed: how it pauses is asked; whether it carries on when usage resets.
    pub ask: Option<bool>,
    pub need: Option<say::Need>, pub busy: bool, pub waited: Vec<say::Waited> }
/// The replay's bar: the line shown (`n` of `total`), its time; `live`: the last one, as it is now.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Replay { pub n: usize, pub total: usize, pub at: String, pub live: bool }
/// What the canvas draws.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Drawn { pub graph: Shared<run_store::Graph>, pub live: bool, pub past: bool }

/// The Director's chat at the canvas's right.
#[derive(Clone, PartialEq, Debug)]
pub struct Dock { pub hidden: bool, pub width: Pixels, pub pinned: bool }

/// What the layout places.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Frame {
    /// Nothing of the run yet: "" while it is read, or why it did not come.
    pub first: Option<String>,
    pub view: View,
    pub lines: bool,
    pub strip: bool,
    pub replay: bool,
    pub step: bool,
    pub diff: bool,
    pub talk: Option<Who>,
    /// The docked chat: the Director's (its chat "" while the run names none), its width, whether that is held.
    pub dock: Option<(Who, Pixels, bool)>,
    pub live: bool,
}

#[derive(Clone)]
pub struct Parts {
    pub frame: Entity<Part<Frame>>,
    pub top: Entity<Part<Top>>,
    pub lines: Entity<Part<Lines>>,
    pub strip: Entity<Part<Vec<say::Worker>>>,
    pub replay: Entity<Part<Replay>>,
    pub step: Entity<Part<Option<say::Step>>>,
    pub drawn: Entity<Part<Drawn>>,
}

/// What the page asks of its views (they have the window's things: the canvas, the popovers, the chats).
#[derive(Clone, PartialEq, Debug)]
pub enum Do { FoldAll(bool), Step(String), Unpick, Card(String), Press(Control), Stop, Move(String) }
impl EventEmitter<Do> for Page {}

pub struct Page {
    pub id: String,
    pub run: Entity<Run>,
    /// The history lines shown; None: the run as it is.
    pub at: Option<usize>,
    pub view: View,
    pub pick: Option<String>,
    pub talk: Option<Who>,
    pub dock: Dock,
    pub refused: String,
    /// The card of the band that takes the keys as it comes ("" the first).
    pub card: Option<String>,
    pub narrow: u8,
    /// The screen's width, once it is laid out.
    pub wide: Pixels,
    /// How to pause is asked: whether it carries on when usage resets.
    asking: Option<bool>,
    pub parts: Parts,
    pub detail: detail::State,
    /// The run's changes, over Detail.
    pub diff: Option<Entity<detail::diff::DiffPage>>,
    /// The Director's chat, as the cards' band was told of it.
    told: String,
    /// The run's time as the person went to a past moment.
    stood: Option<i64>,
    /// The run at the point shown, kept while neither changes.
    seen: Option<(Shared<Value>, usize, Value)>,
    _subs: [Subscription; 2],
}

/// The web's names.
const HIDDEN: &str = "crundi.facRun.chatHidden";
const WIDTH: &str = "crundi.facRun.chatW";
const PINNED: &str = "crundi.facRun.chatPin";
/// The controls that say they are on their way, each under its name.
const BUSY: [&str; 10] = ["ctl:pause", "ctl:resume", "ctl:stop", "ctl:recover", "ctl:move", "ctl:finish", "ctl:limits", "ctl:runLimits", "ctl:managerMode", "ctl:teamMode"];
/// Where the tab shows its run, for the store.
const PLACE: &str = "tab";

impl Page {
    pub fn new(id: &str, project: &str, card: Option<Card>, cx: &mut App) -> Entity<Page> {
        let run = run_store::open(id, project, cx);
        run.update(cx, |r, _| r.shown_at(PLACE, on_show));
        let parts = Parts { frame: Part::new(cx), top: Part::new(cx), lines: Part::new(cx), strip: Part::new(cx), replay: Part::new(cx), step: Part::new(cx), drawn: Part::new(cx) };
        let detail = detail::State::new(cx);
        let (said, news) = { let p = &run.read(cx).parts; (p.said.clone(), p.news.clone()) };
        let dock = Dock { hidden: prefs::get(HIDDEN) == "true", width: prefs::get(WIDTH).parse::<f32>().ok().filter(|w| *w >= f32::from(z::CHAT_MIN)).map_or(z::CHAT_W, px), pinned: prefs::get(PINNED) == "true" };
        let p = cx.new(|cx| Page { _subs: [cx.observe(&news, |p: &mut Page, _, cx| p.work(cx)), cx.observe(&said, |p: &mut Page, _, cx| p.work(cx))],
            id: id.into(), run, at: None, view: View::Live, pick: None, talk: None, dock, refused: String::new(), card: card.map(|c| c.0), narrow: 0, wide: px(0.), asking: None, parts, detail, diff: None, told: String::new(), stood: None, seen: None });
        p.update(cx, |p, cx| { if p.card.is_some() { p.dock.hidden = false; } p.work(cx); });
        p
    }

    /// The run as it is now.
    pub fn value(&self, cx: &App) -> Shared<Value> { self.run.read(cx).value() }
    /// How many lines its history has.
    pub fn total(&self, cx: &App) -> usize { arr(&self.value(cx), "history").len() }
    pub fn live(&self) -> bool { self.at.is_none() }

    /// The run at the point shown.
    fn shown(&mut self, v: &Shared<Value>, n: usize) -> Value {
        if self.at.is_none() { return (**v).clone(); }
        if let Some((of, m, x)) = &self.seen && *m == n && of == v { return x.clone(); }
        let x = replay::replay_run(v, n);
        self.seen = Some((v.clone(), n, x.clone()));
        x
    }

    /// What every part of the screen says now.
    pub fn work(&mut self, cx: &mut Context<Self>) {
        let (v, p) = (self.value(cx), self.parts.clone());
        let r = self.run.read(cx);
        let first = (*r.parts.first.read(cx).get()).clone();
        if first.is_some() || !r.came() { Part::set(&p.frame, Frame { first, view: self.view, ..Default::default() }, cx); return; }
        let (graph, figures, now) = (r.parts.graph.read(cx).get(), r.parts.figures.read(cx).get(), answers::now_ms() as i64);
        let total = arr(&v, "history").len();
        // (A shorter run than the point shown: as it is.)
        if self.at.is_some_and(|n| n >= total) { self.at = None; }
        let (past, n) = (self.at.is_some(), self.at.unwrap_or(total));
        let at = self.shown(&v, n);
        if self.pick.as_ref().is_some_and(|k| tree::node(&v["snapshot"], k).is_none()) { self.pick = None; }

        let bar = say::bar(&v, now);
        let mut time = figures.of.clone();
        if past {
            // (No clock runs at a past moment: the time as it was when the person went there.)
            let t = time.since.take().map_or(time.elapsed_ms, |s| 0.max(now - s));
            time.elapsed_ms = *self.stood.get_or_insert(t);
        } else { self.stood = None; }
        let busy = |k: &str| matches!(run_store::said(&self.run, k, cx), Some(Said::Busy(_)));
        let what = BUSY.into_iter().find(|k| busy(k)).map(|k| k.trim_start_matches("ctl:"));
        let director = bar.director.clone();
        // (The state may not name it any more: the run is over.)
        if self.told != director { self.told = director.clone(); let chat = director.clone(); cx.defer(move |cx| super::band::came(&chat, cx)); }
        let name = bar.name.clone();
        let short = bar.short.clone();
        let bar_pauses = bar.pause;
        Part::set(&p.top, Top { bar, time, past, view: self.view, narrow: self.narrow, hidden: self.dock.hidden && self.view == View::Live, busy: what }, cx);

        let journal = self.run.read(cx).journal().to_vec();
        if past || !bar_pauses { self.asking = None; }
        let lines = Lines { refused: self.refused.clone(), ask: self.asking, need: if past { None } else { say::needs(&v) }, busy: what.is_some(), waited: if past { say::waited(&v, &journal, n) } else { vec![] } };
        let strip = if past || self.view == View::Detail { vec![] } else { say::workers(&v) };
        let times = &graph.times;
        let shown_at = arr(&v, "history").get(n.wrapping_sub(1)).and_then(|h| times.get(&(answers::n(h, "seq") as i64))).copied().unwrap_or(0);
        let step = self.pick.as_ref().and_then(|k| say::step(&at, k, !past));
        let who = |chat: String| Who { chat, project: self.run.read(cx).project.clone(), name: "Director".into(), sub: format!("{name}, {short}"), back: "", director: true };
        let frame = Frame {
            first: None, view: self.view, lines: lines != Lines { busy: lines.busy, ..Default::default() }, strip: !strip.is_empty(), replay: total > 1 && self.view == View::Live, step: step.is_some(), diff: self.diff.is_some() && self.view == View::Detail,
            talk: self.talk.clone().filter(|_| self.view == View::Live), dock: (!self.dock.hidden && self.view == View::Live).then(|| (who(director), self.dock.width, self.dock.pinned)), live: say::alive(&v),
        };
        let drawn = Drawn { graph: if past { run_store::Graph { run: at, times: graph.times.clone() }.into() } else { graph.clone() }, live: say::alive(&v) && !past, past };
        Part::set(&p.lines, lines, cx);
        Part::set(&p.strip, strip, cx);
        Part::set(&p.replay, Replay { n, total, at: say::hm(shown_at), live: !past }, cx);
        Part::set(&p.step, step, cx);
        Part::set(&p.drawn, drawn, cx);
        if self.view == View::Detail { self.detail.work(&v, &journal, &graph.times, what, cx); }
        Part::set(&p.frame, frame, cx);
    }

    // ─── What the person does ───

    pub fn show(&mut self, view: View, cx: &mut Context<Self>) { if self.view != view { self.view = view; self.pick = None; self.work(cx); } }
    /// The point after the `n`th line of its history; its last: the run as it is.
    pub fn go(&mut self, n: usize, cx: &mut Context<Self>) {
        let total = self.total(cx);
        let at = (n < total).then_some(n.max(1));
        if self.at != at { self.at = at; self.work(cx); }
    }
    /// Pause: how, is asked under the bar (its button again, or None: put away).
    pub fn ask_pause(&mut self, reset: Option<bool>, cx: &mut Context<Self>) { if self.asking != reset { self.asking = reset; self.work(cx); } }
    pub fn asks(&self) -> Option<bool> { self.asking }
    /// Its answer: "finish" the steps that go on, or stop them "now".
    pub fn pause(&mut self, mode: &'static str, cx: &mut Context<Self>) {
        let reset = self.asking.take().unwrap_or(false);
        self.act("ctl:pause", json!({ "action": "pause", "mode": mode, "resumeOnReset": reset }), cx);
        self.work(cx);
    }
    pub fn back_to_live(&mut self, cx: &mut Context<Self>) { if self.at.take().is_some() { self.work(cx); } }
    /// A row of Detail: the run at that point, on the canvas (`n` 0: older than the lines there are).
    pub fn jump(&mut self, n: usize, cx: &mut Context<Self>) { if n == 0 { return; } self.view = View::Live; self.at = (n < self.total(cx)).then_some(n); self.pick = None; self.work(cx); }

    pub fn set_diff(&mut self, d: Option<Entity<detail::diff::DiffPage>>, cx: &mut Context<Self>) { if self.diff != d { self.diff = d; self.work(cx); } }

    pub fn choose(&mut self, step: Option<String>, cx: &mut Context<Self>) { if self.pick != step { self.pick = step; self.work(cx); } }

    /// Somebody's transcript over the canvas; the Director's is the docked chat.
    pub fn open_talk(&mut self, chat: &str, name: &str, cx: &mut Context<Self>) {
        if chat.is_empty() { return; }
        if chat == s(&self.value(cx), "managerChatId") { return self.open_chat(None, cx); }
        self.view = View::Live;
        self.talk = Some(Who { chat: chat.into(), project: self.run.read(cx).project.clone(), name: name.into(), back: "Canvas", ..Default::default() });
        self.work(cx);
    }
    pub fn close_talk(&mut self, cx: &mut Context<Self>) { if self.talk.take().is_some() { self.work(cx); } }
    /// The Director's chat, at a card of its band ("" the first; None: as it is).
    pub fn open_chat(&mut self, card: Option<&str>, cx: &mut Context<Self>) {
        self.view = View::Live;
        self.talk = None;
        self.hide_chat(false, cx);
        if let Some(c) = card { self.card = Some(c.into()); cx.emit(Do::Card(c.into())); }
        self.work(cx);
    }
    pub fn hide_chat(&mut self, hide: bool, cx: &mut Context<Self>) { if self.dock.hidden != hide { self.dock.hidden = hide; prefs::set(HIDDEN, if hide { "true" } else { "false" }); self.work(cx); } }
    pub fn chat_width(&mut self, width: Pixels, cx: &mut Context<Self>) {
        let width = if self.wide > px(0.) { width.min(self.wide * z::CHAT_MOST).max(z::CHAT_MIN) } else { width };
        if !self.dock.pinned && self.dock.width != width { self.dock.width = width; prefs::set(WIDTH, &f32::from(width).round().to_string()); self.work(cx); }
    }
    pub fn pin_chat(&mut self, on: bool, cx: &mut Context<Self>) { if self.dock.pinned != on { self.dock.pinned = on; prefs::set(PINNED, if on { "true" } else { "false" }); self.work(cx); } }
    pub fn set_narrow(&mut self, n: u8, cx: &mut Context<Self>) { if self.narrow != n { self.narrow = n; self.work(cx); } }

    /// A person at work (or who stands at that step), as a press on the canvas opens them.
    pub fn press_step(&mut self, id: &str, cx: &mut Context<Self>) {
        let v = self.value(cx);
        if self.live() && let Some(w) = say::workers(&v).into_iter().find(|w| !w.chat.is_empty() && at_step(&v, &w.key) == id) && !w.quiet { return self.open_talk(&w.chat, &w.name, cx); }
        self.choose(Some(id.into()), cx);
    }
    /// The same pressed twice: their transcript, at work or not.
    pub fn open_step(&mut self, id: &str, cx: &mut Context<Self>) {
        if !self.live() { return; }
        if let Some(x) = say::step(&self.value(cx), id, true).filter(|x| !x.chat.is_empty()) { self.open_talk(&x.chat, &x.person, cx); }
    }

    /// The one action of the line that needs the person.
    pub fn need(&mut self, a: say::Act, cx: &mut Context<Self>) {
        match a {
            say::Act::Recover => cx.emit(Do::Press(Control::Recover)),
            say::Act::CarryOn | say::Act::Resume => cx.emit(Do::Press(Control::Resume)),
            say::Act::Chat(card) => self.open_chat(Some(&card), cx),
            say::Act::Answer => { self.pick = None; self.show(View::Detail, cx) }
            say::Act::Move(id) => cx.emit(Do::Move(id)),
        }
    }

    /// Tell the server; what it refuses stands under the bar in its own words.
    pub fn act(&mut self, key: &'static str, body: Value, cx: &mut Context<Self>) {
        self.refused.clear();
        let run = self.run.clone();
        let me = cx.weak_entity();
        cx.defer(move |cx| run_store::control_or(&run, key, body, cx, move |r, cx| {
            let _ = me.update(cx, |p, cx| {
                match r {
                    Err(e) => p.refused = if e.is_empty() { "That did not work".into() } else { e },
                    // (Applied: the limits' fields are put away.)
                    Ok(()) => if matches!(key, "ctl:limits" | "ctl:runLimits") { p.detail.change = false; },
                }
                p.work(cx);
            });
        }));
    }

    pub fn state(&self, cx: &App) -> Value {
        let p = &self.parts;
        let (f, t, l, r) = (p.frame.read(cx).get(), p.top.read(cx).get(), p.lines.read(cx).get(), p.replay.read(cx).get());
        let working = p.strip.read(cx).get().iter().map(|w| json!({ "id": w.key, "name": w.name, "what": w.what, "dot": w.dot, "chat": w.chat, "quiet": w.quiet })).collect::<Vec<_>>();
        let step = p.step.read(cx).get().as_ref().as_ref().map(|x| {
            let visits = x.visits.iter().map(|v| json!({ "who": v.who, "no": v.no, "summary": v.summary, "answers": v.answers, "skills": v.skills })).collect::<Vec<_>>();
            json!({ "id": x.id, "name": x.name, "facts": x.facts, "chat": x.chat, "director": x.director, "visits": visits })
        });
        let mut v = json!({
            "id": self.id, "project": self.run.read(cx).project, "came": self.run.read(cx).came(), "first": f.first, "view": if self.view == View::Detail { "detail" } else { "live" }, "title": t.bar.name, "short": t.bar.short, "task": t.bar.title,
            "state": if t.past { say::replay_word(&t.bar.short) } else { t.bar.word.clone() }, "dot": t.bar.dot, "live": self.live(), "running": f.live, "clock": t.time.since.is_some(), "narrow": t.narrow,
            "pause": t.bar.pause, "resume": t.bar.resume, "stop": t.bar.stop, "busy": t.busy, "handoffs": t.bar.handoffs, "cost": t.bar.cost, "started": t.bar.started, "from": t.bar.from, "branch": t.bar.branch,
            "need": l.need.as_ref().map(|n| json!({ "text": n.whole(), "tone": n.tone, "act": n.act.as_ref().map(|a| a.1) })), "waited": l.waited.iter().map(|w| format!("{}: {} {}", w.icon, w.head, w.mono).trim().to_string()).collect::<Vec<_>>(), "asking": l.ask, "refused": l.refused,
            "working": working, "step": step,
        });
        let more = json!({
            "slider": { "n": r.n, "total": r.total, "at": r.at, "live": r.live }, "history": arr(&self.value(cx), "history").len(),
            "transcript": self.talk.as_ref().map(|t| json!({ "chat": t.chat, "name": t.name })), "director": f.dock.as_ref().map(|d| d.0.chat.clone()).filter(|c| !c.is_empty()), "chatHidden": self.dock.hidden, "chatW": f32::from(self.dock.width), "chatPin": self.dock.pinned,
            "nodes": arr(&self.value(cx)["snapshot"], "nodes").iter().map(|n| json!({ "id": s(n, "id"), "kind": s(n, "type"), "who": s(n, "employeeId") })).collect::<Vec<_>>(),
            "detail": self.detail.state(cx), "diff": self.diff.as_ref().map(|d| d.read(cx).state()),
        });
        if let (Some(v), Value::Object(more)) = (v.as_object_mut(), more) { v.extend(more); }
        v
    }
}

/// The step a token of the run stands at.
fn at_step(run: &Value, token: &str) -> String { arr(run, "tokens").iter().find(|t| s(t, "id") == token).map(|t| s(t, "nodeId")).unwrap_or_default() }

/// The run is on show in the tab.
fn on_show(cx: &mut App) -> bool { seen::front(cx).0 && seen::tab_visible(cx) && with(cx, |s| s.tab.sub == "viewer") }

/// The tab leaves it: its chats go with its views, its reads stop.
pub fn left(page: &Entity<Page>, cx: &mut App) { let run = page.read(cx).run.clone(); run.update(cx, |r, _| r.left(PLACE)); }

/// The workbench's own pane of a chat of the run.

/// The words of the time, its limit, the handoffs and the cost (the canvas's figures).
pub fn time_words(t: &Figures) -> live::FigureWords { live::figures(t, w::elapsed::now_ms()) }
