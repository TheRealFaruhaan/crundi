//! What Cru's pages, the PIN's, Skills and Backup share in Settings: the
//! parts of a page as the web's `CrundiSettings.kit` makes them, and what a
//! page holds beside its own state (`Hold`): whether it was read, and the
//! rows being saved. A row that saves at once shows the choice while the
//! server is asked, and goes back with the reason under it when it is refused.

pub use crate::services::kit::{arr, enc, n, s, strs, t, why, with_window};
use crate::services::kit as net;
use crate::settings::pages::STALE;
use crundi_core::{api::{Api, ApiError, ApiResult}, day::{date_text_of, DateOpts}};
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::Disableable as _;
use serde_json::{json, Value};
use std::{cell::RefCell, collections::{HashMap, VecDeque}, rc::Rc, sync::Arc, time::{Duration, Instant}};

// ─── The parts of a page ───

/// A part (`.st-part`): its head, what it holds 8 apart, a line of words under it.
pub fn part(key: impl Into<ElementId>, title: impl Into<SharedString>) -> Part { Part { key: key.into(), title: title.into(), tip: "".into(), n: None, right: None, tall: false, folds: None, body: vec![] } }

type Fold = (bool, Box<dyn Fn(&mut Window, &mut App)>);

#[derive(IntoElement)]
pub struct Part { key: ElementId, title: SharedString, tip: SharedString, n: Option<usize>, right: Option<AnyElement>, tall: bool, folds: Option<Fold>, body: Vec<AnyElement> }

impl Part {
    pub fn n(mut self, n: usize) -> Self { self.n = Some(n); self }
    /// Said of its name when it is rested on.
    pub fn tip(mut self, t: impl Into<SharedString>) -> Self { self.tip = t.into(); self }
    /// At the head's right. A button there: what the part holds keeps 8 off it.
    pub fn right(mut self, e: impl IntoElement) -> Self { self.right = Some(e.into_any_element()); self.tall = true; self }
    pub fn right_slim(mut self, e: impl IntoElement) -> Self { self.right = Some(e.into_any_element()); self }
    pub fn folds(mut self, open: bool, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.folds = Some((open, Box::new(f))); self }
    pub fn child(mut self, e: impl IntoElement) -> Self { self.body.push(e.into_any_element()); self }
    pub fn children(mut self, l: Vec<AnyElement>) -> Self { self.body.extend(l); self }
    pub fn some(self, e: Option<impl IntoElement>) -> Self { match e { Some(e) => self.child(e), None => self } }
    pub fn words(self, text: impl Into<SharedString>) -> Self { let text = text.into(); if text.is_empty() { self } else { self.child(words(text)) } }
}

impl RenderOnce for Part {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let Part { key, title, tip, n, right, tall, folds, body } = self;
        let headed = !title.is_empty();
        let mut head = headed.then(|| w::sect(key, title));
        if let Some(n) = n { head = head.map(|h| h.n(n)); }
        if let Some((open, f)) = folds { head = head.map(|h| h.folds(open, f)); }
        if let Some(r) = right { head = head.map(|h| h.right(r)); }
        // (The shared head has 8 under it; without a button what it is over stands right under it.)
        div().w_full().min_w_0().flex().flex_none().flex_col().children(head.map(|h| w::tip(div().id("head").w_full().child(h), tip)))
            .children(body.into_iter().enumerate().map(|(i, e)| div().w_full().min_w_0().flex().flex_col().map(|d| if i > 0 { d.mt(T::S_2) } else if headed && !tall { d.mt(-T::S_2) } else { d }).child(e)))
    }
}

/// `.st-words`: a line under a card.
pub fn words(text: impl Into<SharedString>) -> Div { div().w_full().min_w_0().text_size(T::TX_DESC).line_height(relative(T::LH)).text_color(T::t2()).child(text.into()) }
/// `.st-quiet`.
pub fn quiet(text: impl Into<SharedString>) -> Div { div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(text.into()) }
/// `.st-acts`: buttons in a row, 8 apart.
pub fn acts() -> Div { div().w_full().flex().flex_wrap().items_center().gap(T::S_2) }
/// `.st-ctls`: more than one control at a row's right.
pub fn ctls() -> Div { div().flex().flex_wrap().items_center().justify_end().gap(T::S_2).min_w_0() }

/// A row that belongs to the one over it (`.st-in`): its words 12 further in.
pub struct In(pub w::SetRow);
impl w::CardLine for In { fn line(self, ends: w::list_card::Ends) -> AnyElement { div().w_full().flex().flex_col().flex_grow_1().pl(T::S_3).child(self.0.line(ends)).into_any_element() } }

/// A button (or a tool) that opens a menu under itself, its right edge on the button's.
pub fn opens(id: &'static str, button: impl FnOnce(w::Anchor) -> AnyElement, window: &mut Window, cx: &mut App) -> Div {
    let a = w::Anchor::of(ElementId::Name(id.into()), window, cx);
    div().relative().flex().flex_none().child(button(a.clone())).child(a.measure())
}
pub fn menu(a: &w::Anchor, keyboard: bool, rows: Vec<w::MenuRow>, cx: &mut App, then: impl Fn(String, &mut Window, &mut App) + 'static) {
    w::open_menu(cx, w::Placement::BelowEnd(a.bounds()), rows, w::MenuOpts { keyboard, ..Default::default() }, then);
}

/// A moment: "14:02" today, else "21 Dec, 14:02" ("" for none).
pub fn at(v: &Value) -> String { date_text_of(&chrono::Local, v, crate::skills::common::now_ms() as i64, DateOpts::default()) }
/// Its day alone. "2027-01-01" is that day wherever it is read.
pub fn day(v: &Value) -> String {
    let o = DateOpts { clock: false, ..Default::default() };
    let alone = v.as_str().and_then(|t| chrono::NaiveDate::parse_from_str(t, "%Y-%m-%d").ok()).and_then(|d| d.and_hms_opt(12, 0, 0)).and_then(|d| d.and_local_timezone(chrono::Local).earliest());
    let v = alone.map_or_else(|| v.clone(), |d| json!(d.timestamp_millis()));
    date_text_of(&chrono::Local, &v, crate::skills::common::now_ms() as i64, o)
}
/// "n file", "n files".
pub fn many(n: usize, one: &str, more: &str) -> String { format!("{n} {}", if n == 1 { one } else { more }) }
/// The web's `bytes` here: "512 B", "1.2 MB", "18 KB".
pub fn bytes(n: f64) -> String {
    let (mut n, mut i) = (if n.is_finite() { n.max(0.) } else { 0. }, 0);
    let u = ["B", "KB", "MB", "GB", "TB"];
    while n >= 1000. && i < u.len() - 1 { n /= 1024.; i += 1; }
    if i > 0 && n < 10. { format!("{n:.1} {}", u[i]) } else { format!("{} {}", n.round() as i64, u[i]) }
}

// ─── What a page holds ───

/// Was it read?
#[derive(Clone, Default, PartialEq, Debug)]
pub enum Read { #[default] Wait, Ready, Failed(w::LoadError) }

pub struct Hold {
    pub read: Read,
    pub scroll: ScrollHandle,
    /// What it asks for, for "Could not load …".
    what: &'static str,
    /// It takes long enough to say so.
    slow: bool,
    at: Option<Instant>,
    turn: u64,
    /// Rows on their way to the server: what they show meanwhile.
    asked: HashMap<SharedString, (u64, Value)>,
    wrong: HashMap<SharedString, SharedString>,
    n: u64,
    line: Line,
}

type Job = Box<dyn FnOnce(&mut App)>;

/// A page's saves, one after the other as they were chosen: two at once can
/// come to the server the other way round, and the older choice would stay.
/// It is not the page's own, so what was chosen is still sent once that is closed.
#[derive(Clone, Default)]
pub struct Line(Rc<RefCell<(bool, VecDeque<Job>)>>);

impl Line {
    /// Run `job` now, or once those before it are through. It ends with `next`.
    pub fn add(&self, job: impl FnOnce(&mut App) + 'static, cx: &mut App) {
        {
            let mut l = self.0.borrow_mut();
            if l.0 { l.1.push_back(Box::new(job)); return; }
            l.0 = true;
        }
        job(cx);
    }
    pub fn next(&self, cx: &mut App) {
        let job = { let mut l = self.0.borrow_mut(); let job = l.1.pop_front(); l.0 = job.is_some(); job };
        if let Some(job) = job { job(cx); }
    }
}

impl Hold {
    pub fn new(what: &'static str) -> Self { Hold { read: Read::Wait, scroll: ScrollHandle::new(), what, slow: false, at: None, turn: 0, asked: HashMap::new(), wrong: HashMap::new(), n: 0, line: Line::default() } }
    /// It was read long enough ago to be read again as it is opened.
    pub fn stale(&self) -> bool { self.at.is_none_or(|t| t.elapsed() > STALE) }
    pub fn ready(&self) -> bool { self.read == Read::Ready }
    /// What was read is no longer true: the next opening reads it again.
    pub fn old(&mut self) { self.at = None; }
    pub fn busy(&self, row: &str) -> bool { self.asked.contains_key(row) }
    /// What went wrong with a row ("" for nothing).
    pub fn wrong(&self, row: &str) -> SharedString { self.wrong.get(row).cloned().unwrap_or_default() }
    pub fn say(&mut self, row: impl Into<SharedString>, why: impl Into<SharedString>) { let (row, why) = (row.into(), why.into()); if why.is_empty() { self.wrong.remove(&row); } else { self.wrong.insert(row, why); } }
    pub fn on(&self, row: &str, now: bool) -> bool { self.asked.get(row).and_then(|v| v.1.as_bool()).unwrap_or(now) }
    pub fn text(&self, row: &str, now: &str) -> String { self.asked.get(row).and_then(|v| v.1.as_str()).unwrap_or(now).to_string() }
    /// The same in the frame's words, for the driver.
    pub fn word(&self) -> &'static str { match self.read { Read::Wait => "loading", Read::Ready => "data", Read::Failed(_) => "error" } }
    pub fn state(&self) -> Value {
        json!({ "read": match &self.read { Read::Wait => "wait", Read::Ready => "ready", Read::Failed(w::LoadError::Missing) => "missing", Read::Failed(_) => "failed" },
            "errors": self.wrong.iter().map(|(k, v)| (k.to_string(), json!(v.to_string()))).collect::<serde_json::Map<_, _>>(), "busy": self.asked.keys().map(|k| k.to_string()).collect::<Vec<_>>() })
    }
}

/// A page with a `Hold`. `choose` is every control of it by its name, for the
/// person's press and for the driver's.
pub trait Held: Render + Sized + 'static {
    fn hold(&self) -> &Hold;
    fn hold_mut(&mut self) -> &mut Hold;
    fn choose(me: &Entity<Self>, name: &str, v: &str, window: &mut Window, cx: &mut App) -> bool;
}

pub fn load_error(e: &ApiError) -> w::LoadError {
    match e { ApiError::Status(code, m) => w::LoadError::of(*code, m), e => w::LoadError::Said(e.to_string().into()) }
}

/// Read the page. The first time a spinner (after 200 ms) and a failure with
/// Retry; again, what is shown stays. `got` says whether anything is new.
pub fn read<P: Held>(me: &Entity<P>, work: impl FnOnce(&Api) -> ApiResult + Send + 'static, got: impl FnOnce(&mut P, Value, &mut Context<P>) -> bool + 'static, cx: &mut App) {
    let turn = me.update(cx, |p, cx| {
        let h = p.hold_mut();
        h.turn += 1;
        h.at = Some(Instant::now());
        let turn = h.turn;
        if matches!(h.read, Read::Failed(_)) { h.read = Read::Wait; h.slow = false; cx.notify(); }
        if h.read == Read::Wait && !h.slow {
            cx.spawn(async move |me, cx| {
                cx.background_executor().timer(Duration::from_millis(200)).await;
                let _ = me.update(cx, |p, cx| { let h = p.hold_mut(); if h.turn == turn && h.read == Read::Wait { h.slow = true; cx.notify(); } });
            }).detach();
        }
        turn
    });
    let me = me.downgrade();
    net::go(cx, work, move |r, cx| {
        let said = me.update(cx, |p, cx| {
            if p.hold().turn != turn { return None; }
            match net::meant(r) {
                Ok(v) => {
                    let first = !p.hold().ready();
                    p.hold_mut().read = Read::Ready;
                    if got(p, v, cx) || first { cx.notify(); }
                    None
                }
                Err(e) if p.hold().ready() => { p.hold_mut().old(); Some(format!("Could not refresh {}: {}", p.hold().what, why(&e))) }
                Err(e) => { p.hold_mut().read = Read::Failed(load_error(&e)); cx.notify(); None }
            }
        });
        if let Ok(Some(t)) = said { net::err(cx, &t); }
    });
}

/// What stands in a page's place until it was read.
pub fn waiting<P: Held>(p: &P, icon: Ico, again: impl Fn(&mut Window, &mut App) + 'static) -> Option<AnyElement> {
    let h = p.hold();
    match &h.read {
        Read::Ready => None,
        Read::Wait => Some(div().when(h.slow, |d| d.child(w::loading("Loading\u{2026}"))).into_any_element()),
        Read::Failed(w::LoadError::Missing) => Some(w::empty_state("Not supported by this server").icon(icon).body("Update the server to use it.").into_any_element()),
        Read::Failed(e) => Some(w::not_loaded("not-loaded", h.what, e, Some(w::act(again))).into_any_element()),
    }
}

/// Save a row at once: it shows `shown` while the server is asked. Refused,
/// it goes back, with the reason under it; taken, `done` puts it in the state.
/// Saves of one page wait for each other (`Line`).
pub fn save<P: Held>(me: &Entity<P>, row: impl Into<SharedString>, shown: Value, work: impl FnOnce(&Api) -> ApiResult + Send + 'static, done: impl FnOnce(&mut P, Value, &mut Context<P>) + 'static, cx: &mut App) {
    let row = row.into();
    let (n, line) = me.update(cx, |p, cx| {
        let h = p.hold_mut();
        h.n += 1;
        h.asked.insert(row.clone(), (h.n, shown));
        h.wrong.remove(&row);
        cx.notify();
        (h.n, h.line.clone())
    });
    let (me, then) = (me.downgrade(), line.clone());
    line.add(move |cx| {
        // (Signed out meanwhile: nothing to ask, and nobody answers.)
        if crundi_shell::api(cx).is_none() { return then.next(cx); }
        net::go(cx, work, move |r, cx| {
            let _ = me.update(cx, |p, cx| {
                let h = p.hold_mut();
                // (A later choice in the same row shows on.)
                if h.asked.get(&row).is_some_and(|a| a.0 == n) { h.asked.remove(&row); }
                match net::meant(r) { Ok(v) => done(p, v, cx), Err(e) => p.hold_mut().say(row, why(&e)) }
                cx.notify();
            });
            then.next(cx);
        });
    }, cx);
}

/// Work a button `name` waits for (it spins meanwhile), and what it came to.
pub fn work<P: Held>(me: &Entity<P>, name: &'static str, work: impl FnOnce(&Api) -> ApiResult + Send + 'static, done: impl FnOnce(&Entity<P>, ApiResult, &mut App) + 'static, cx: &mut App) {
    let n = me.update(cx, |p, cx| { let h = p.hold_mut(); h.n += 1; h.asked.insert(name.into(), (h.n, Value::Null)); cx.notify(); h.n });
    let me = me.downgrade();
    net::go(cx, work, move |r, cx| {
        let Some(me) = me.upgrade() else { return };
        me.update(cx, |p, cx| { let h = p.hold_mut(); if h.asked.get(name).is_some_and(|a| a.0 == n) { h.asked.remove(name); } cx.notify(); });
        done(&me, net::meant(r), cx);
    });
}

// ─── Its rows ───

/// A press in the page's own view, once that is let go.
fn go<P: Held>(me: WeakEntity<P>, name: SharedString, v: String, window: &mut Window, cx: &mut App) {
    window.defer(cx, move |window, cx| if let Some(me) = me.upgrade() { P::choose(&me, &name, &v, window, cx); });
}

/// A control's press: `choose(name, v)`.
pub fn press<P: Held>(cx: &Context<P>, name: impl Into<SharedString>, v: impl Into<String>) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static {
    let (me, name, v) = (cx.weak_entity(), name.into(), v.into());
    move |_, window, cx| go(me.clone(), name.clone(), v.clone(), window, cx)
}
/// The same for a row.
pub fn act<P: Held>(cx: &Context<P>, name: impl Into<SharedString>, v: impl Into<String>) -> impl Fn(&mut Window, &mut App) + 'static {
    let (me, name, v) = (cx.weak_entity(), name.into(), v.into());
    move |window, cx| go(me.clone(), name.clone(), v.clone(), window, cx)
}

/// A switch that saves at once, for the row `name`.
pub fn switch<P: Held>(p: &P, cx: &Context<P>, name: impl Into<SharedString>, on: bool, off: bool) -> w::Switch {
    let name = name.into();
    let (me, on) = (cx.weak_entity(), p.hold().on(&name, on));
    let busy = p.hold().busy(&name);
    let id = ElementId::Name(name.clone());
    w::switch(id, on, move |v, window, cx| if !busy { go(me.clone(), name.clone(), v.to_string(), window, cx) }).disabled(off)
}
pub fn switch_row<P: Held>(p: &P, cx: &Context<P>, name: impl Into<SharedString>, label: impl Into<SharedString>, desc: impl Into<SharedString>, on: bool, off: bool) -> w::SetRow {
    let name = name.into();
    let now = p.hold().on(&name, on);
    w::set_row(row_id(&name), label).desc(desc).error(p.hold().wrong(&name)).off(off).press(act(cx, name.clone(), (!now).to_string())).control(switch(p, cx, name, on, off))
}
pub fn row_id(name: &str) -> ElementId { ElementId::Name(format!("row-{name}").into()) }

/// A select that saves what is chosen, for the row `name`: its choices by value.
pub fn pick<P: Held>(p: &P, cx: &Context<P>, name: impl Into<SharedString>, opts: Vec<(String, SharedString)>, now: &str, off: bool) -> w::SelectField {
    let name = name.into();
    let now = p.hold().text(&name, now);
    let on = opts.iter().position(|o| o.0 == now);
    let (ids, labels): (Vec<String>, Vec<SharedString>) = opts.into_iter().unzip();
    let me = cx.weak_entity();
    let shown = on.and_then(|i| labels.get(i).cloned()).unwrap_or_else(|| now.clone().into());
    let id = ElementId::Name(name.clone());
    // (A value no choice stands for shows as it is.)
    match on {
        Some(on) => w::dropdown_of(id, labels, on, off, true, move |i, window, cx| if ids[i] != now { go(me.clone(), name.clone(), ids[i].clone(), window, cx) }),
        None => {
            let mut all = labels;
            all.insert(0, shown);
            w::dropdown_of(id, all, 0, off, true, move |i, window, cx| if i > 0 { go(me.clone(), name.clone(), ids[i - 1].clone(), window, cx) })
        }
    }
}
pub fn pick_row<P: Held>(p: &P, cx: &Context<P>, name: impl Into<SharedString>, label: impl Into<SharedString>, desc: impl Into<SharedString>, opts: Vec<(String, SharedString)>, now: &str, off: bool) -> w::SetRow {
    let name = name.into();
    w::set_row(row_id(&name), label).desc(desc).error(p.hold().wrong(&name)).off(off).field(pick(p, cx, name, opts, now, off))
}
/// Choices of numbers, with the one that is there now among them (`withNow`).
pub fn numbers(list: &[f64], now: f64, label: impl Fn(f64) -> String) -> Vec<(String, SharedString)> {
    let mut l = list.to_vec();
    if now.is_finite() && !l.iter().any(|x| (x - now).abs() < 1e-9) { l.push(now); }
    l.sort_by(f64::total_cmp);
    l.into_iter().map(|x| (num(x), label(x).into())).collect()
}
/// A number as JavaScript writes it: "2", "1.15".
pub fn num(x: f64) -> String { if x.fract() == 0. && x.abs() < 1e15 { format!("{}", x as i64) } else { format!("{x}") } }

/// A button: greyed when `off`, spinning while `busy`.
pub fn button<P: Held>(p: &P, cx: &Context<P>, name: &'static str, label: impl Into<SharedString>, kind: w::Kind, small: bool, icon: Option<w::IconName>, off: bool) -> gpui_component::button::Button {
    let label = label.into();
    let ctl = if small { w::Ctl::Small } else { w::Ctl::Normal };
    if p.hold().busy(name) { return w::busy(name, label, kind, ctl); }
    let b = w::sized(w::look(gpui_component::button::Button::new(name), kind), Some(label), icon, false, ctl);
    if off { w::disabled(b, true) } else { b.on_click(press(cx, name, "")) }
}

// ─── Questions ───

/// A question whose yes is work with the server: the dialog waits for it,
/// says why it was refused, and `done` hears of what it gave.
pub fn sure(title: impl Into<SharedString>, body: impl Into<SharedString>, ok: &'static str, danger: bool, work: impl Fn(&Api) -> ApiResult + Send + Sync + 'static, done: impl Fn(Value, &mut App) + 'static, window: &mut Window, cx: &mut App) {
    // The action's icon as the web's `ask` gives it (the store's, Cru's and the kid games' questions).
    let (ok_icon, ok_ico) = match ok {
        "Delete" | "Clear" | "Reset" | "Forget it" => (Some(crundi_theme::IconName::Trash), None),
        "Update" => (Some(crundi_theme::IconName::RefreshCw), None),
        "Roll back" => (None, Some(crundi_theme::Ico::Undo)),
        "Stop everything" => (None, Some(crundi_theme::Ico::Stop)),
        _ => (None, None),
    };
    let f = w::Form { title: title.into(), intro: body.into(), ok: ok.into(), ok_icon, ok_ico, danger, ..Default::default() };
    let (work, done) = (Arc::new(work), std::rc::Rc::new(done));
    w::form(window, cx, f, move |_, reply, _, cx| {
        let (work, done) = (work.clone(), done.clone());
        net::go(cx, move |api| work(api), move |r, cx| match net::meant(r) {
            Ok(v) => { net::with_window(cx, |window, cx| reply.done(window, cx)); done(v, cx); }
            Err(e) => reply.refused(why(&e), None, cx),
        });
    }, |_, _, _| {});
}

/// A question that only asks.
pub fn ask(title: impl Into<SharedString>, body: impl Into<SharedString>, ok: &'static str, danger: bool, yes: impl Fn(&mut Window, &mut App) + 'static, window: &mut Window, cx: &mut App) {
    let f = w::Form { title: title.into(), intro: body.into(), ok: ok.into(), danger, ..Default::default() };
    w::form(window, cx, f, |_, reply, window, cx| reply.done(window, cx), move |on, window, cx| if on { yes(window, cx) });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn sizes_days_and_numbers_as_the_web() {
        assert_eq!([0., 512., 999., 1536., 18_432., 52_428_800.].map(bytes), ["0 B", "512 B", "999 B", "1.5 KB", "18 KB", "50 MB"]);
        assert_eq!([1., 1.15, 0.85, 2000.].map(num), ["1", "1.15", "0.85", "2000"]);
        assert_eq!((many(1, "file", "files"), many(2, "file", "files")), ("1 file".into(), "2 files".into()));
        assert!(day(&json!("2031-01-01")).starts_with("1 Jan 2031"));
        assert_eq!((at(&Value::Null), day(&json!(""))), (String::new(), String::new()));
    }

    #[::core::prelude::v1::test]
    fn the_value_that_is_there_is_among_the_choices() {
        let l = numbers(&[5., 10., 30.], 12., |n| format!("{n} min"));
        assert_eq!(l.iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), ["5", "10", "12", "30"]);
        assert_eq!(numbers(&[1., 1.15], 1.15, |n| n.to_string()).len(), 2);
    }
}
