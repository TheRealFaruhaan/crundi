//! The inputs (docs/design-system.md, "Native widgets: inputs"): each saves
//! to the widget's store by itself, 800 ms after the last key, at once on
//! blur, Enter or a pick. Saving shows nothing unless it takes over 400 ms;
//! a save that failed is the field's error line with Retry, the value kept.
//! What is saved elsewhere replaces what a field shows unless the person is
//! at it.

use crate::calendar::day_in;
use crate::capture::Cap;
use crate::eval::{n, s, yes, Eval};
use crate::host::Done;
use crate::keys::Group;
use crate::leaf::Leaf;
use crate::look::{self, body, icon, mono, small};
use crate::model::Env;
use crate::sizes::*;
use crundi_core::nw_bind::same;
use crundi_core::nw_format::{js_number, to_number, to_text};
use crundi_core::nw_layout::{self, WidthClass};
use crundi_core::nw_view::{Kind, View};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets::{self as w, InputEvent, InputState, MenuOpts, MenuRow, Placement, TextareaState, WhenKind, WhenOpts};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::{input::{Input, Textarea}, Icon, Sizable as _, Size};
use serde_json::Value;
use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::time::{Duration, Instant};

// ─── What it is ───

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum What { Text, Number, Email, Url, Lines, Choice, Switch, Slider, Stepper, Rating, Color, Date, Time, DateTime, File, Draw, Mic, Camera }

#[derive(Clone, Debug, PartialEq)]
pub struct Opt { value: Value, label: SharedString, icon: Option<Ico> }

/// A field as its data has it.
#[derive(Clone, Debug, PartialEq)]
pub struct FieldM {
    pub what: What,
    label: SharedString,
    sub: Option<SharedString>,
    hint: SharedString,
    label_at: Option<Value>,
    /// The key it saves: its own, its form's, or the one it names.
    pub path: Option<String>,
    /// Its name in its form's object (it names no key of its own).
    pub in_form: Option<String>,
    /// What the key holds.
    pub value: Value,
    pub off: bool,
    opts: Rc<Vec<Opt>>,
    /// Its fields as written, for its limits and its checks.
    pub p: Rc<Value>,
    shown: Option<SharedString>,
    lo: String,
    hi: String,
}

impl FieldM {
    pub fn read(view: &View, kind: Kind, p: &Value, ev: &Eval, env: Env) -> FieldM {
        let what = match (kind, s(p, "kind")) {
            (Kind::Input, Some("number")) => What::Number,
            (Kind::Input, Some("email")) => What::Email,
            (Kind::Input, Some("url")) => What::Url,
            (Kind::Input, Some("multiline")) => What::Lines,
            (Kind::Input, _) => What::Text,
            (Kind::Date, Some("time")) => What::Time,
            (Kind::Date, Some("datetime")) => What::DateTime,
            (Kind::Date, _) => What::Date,
            (Kind::Choice, _) => What::Choice,
            (Kind::Switch, _) => What::Switch,
            (Kind::Slider, _) => What::Slider,
            (Kind::Stepper, _) => What::Stepper,
            (Kind::Rating, _) => What::Rating,
            (Kind::File, _) => What::File,
            (Kind::Draw, _) => What::Draw,
            (Kind::Mic, _) => What::Mic,
            (Kind::Camera, _) => What::Camera,
            _ => What::Color,
        };
        let id = s(p, "id");
        let form = env.form.map(|f| s(&view.nodes[f].props, "id").unwrap_or("form").to_string());
        let path = match (s(p, "bind"), &form, id) { (Some(b), ..) => Some(b.to_string()), (_, Some(f), Some(i)) => Some(format!("store.{f}.{i}")), (_, None, Some(i)) => Some(format!("store.{i}")), _ => None };
        let in_form = (s(p, "bind").is_none() && form.is_some()).then(|| id.map(str::to_string)).flatten();
        let opts = match (p.get("options"), p.get("from")) {
            (Some(Value::Array(a)), _) => a.iter().filter(|o| o.is_object()).map(|o| Opt { value: o.get("value").cloned().unwrap_or(Value::Null), label: ev.text(o.get("label")), icon: s(o, "icon").and_then(Ico::from_name) }).collect(),
            (_, Some(f)) => ev.rows(f.get("items"), None, false).iter().filter(|r| r.v.is_object()).map(|r| Opt {
                value: s(f, "value").and_then(|k| r.v.get(k)).cloned().unwrap_or(Value::Null), label: s(f, "label").and_then(|k| r.v.get(k)).map_or(String::new(), |v| to_text(v, "")).into(), icon: None,
            }).collect(),
            _ => vec![],
        };
        let value = path.as_deref().and_then(|b| ev.path(b)).unwrap_or(Value::Null);
        let shown = (what == What::Slider && p.get("showValue") != Some(&Value::Bool(false))).then(|| slid(p, &value, ev));
        let limit = |k: &str| ev.value(p.get(k)).and_then(|v| match what { What::Date | What::DateTime => day_in(&v, &ev.world.zone).map(crate::calendar::iso), _ => v.as_str().map(str::to_string) }).unwrap_or_default();
        let dated = matches!(what, What::Date | What::Time | What::DateTime);
        FieldM {
            what, label: ev.text(p.get("label")), sub: p.get("description").map(|d| ev.text(Some(d))), hint: ev.text(p.get("placeholder")), label_at: p.get("labelAt").cloned(), path, in_form, value,
            off: p.get("disabled").is_some_and(|c| ev.cond(c)), opts: Rc::new(opts), shown, lo: if dated { limit("min") } else { String::new() }, hi: if dated { limit("max") } else { String::new() }, p: Rc::new(p.clone()),
        }
    }
    pub fn many(&self) -> bool { yes(&self.p, "multiple") }
    fn num(&self, k: &str) -> Option<f64> { n(&self.p, k) }
    fn local(&self) -> bool { self.path.as_deref().is_some_and(|p| p.starts_with("state.")) }
    fn style(&self) -> &'static str {
        match s(&self.p, "style") {
            Some("segmented") if !self.many() => "segments",
            Some("pills") => "pills",
            Some("menu") => "menu",
            _ if self.many() => if self.opts.len() <= 8 { "pills" } else { "menu" },
            _ => if self.opts.len() <= 4 { "segments" } else { "menu" },
        }
    }
    fn chosen(&self, v: &Value, o: &Opt) -> bool {
        if self.many() { list_of(v).iter().any(|x| same(Some(x), Some(&o.value))) } else { same(Some(v), Some(&o.value)) && !v.is_null() }
    }
    /// Which of its items Tab reaches when none has the keys, the chosen
    /// one: None for what is one control, or a box.
    fn group_at(&self, v: &Value) -> Option<usize> {
        let first = |on: Option<usize>| Some(on.unwrap_or(0));
        match self.what {
            What::Choice if self.style() != "menu" => first(self.opts.iter().position(|o| self.chosen(v, o))),
            What::Rating => Some(self.stars(v).0.max(1) - 1),
            What::Color => first(v.as_str().and_then(|c| colours(&self.p).iter().position(|o| o.eq_ignore_ascii_case(c)))),
            _ => None,
        }
    }
    /// How many stars are on, of how many.
    fn stars(&self, v: &Value) -> (usize, usize) {
        let most = self.num("max").unwrap_or(5.).round().clamp(3., 10.) as usize;
        (to_number(v).unwrap_or(0.).round().clamp(0., most as f64) as usize, most)
    }
    /// What a value reads as in a text box.
    fn words(&self, v: &Value) -> String { to_text(v, "") }
    /// What is typed, as it is kept: a number where it is one.
    fn typed(&self, t: &str) -> Value {
        if !matches!(self.what, What::Number | What::Stepper) { return Value::from(t.to_string()); }
        if t.trim().is_empty() { return Value::Null; }
        to_number(&Value::from(t.replace(',', ""))).map_or_else(|| Value::from(t.to_string()), figure)
    }
    /// A figure kept to the stepper's limits and steps.
    fn bound(&self, x: f64) -> f64 {
        let x = x.max(self.num("min").unwrap_or(f64::NEG_INFINITY)).min(self.num("max").unwrap_or(f64::INFINITY));
        let step = self.num("step").filter(|s| *s != 0.).unwrap_or(1.);
        let on = (x / step).round() * step;
        (on * 1e6).round() / 1e6
    }
    /// What a stepper makes of the words in it.
    fn stepped(&self, t: &str) -> Value { to_number(&Value::from(t.to_string())).map_or(Value::Null, |x| figure(self.bound(x))) }
    fn empty(&self) -> Value { match self.what { What::Choice | What::File if self.many() => Value::Array(vec![]), What::Switch => Value::Bool(false), _ => Value::Null } }
}

/// A number as JSON has it: whole where it is.
pub fn figure(x: f64) -> Value { if x.fract() == 0. && x.abs() < 9e15 { Value::from(x as i64) } else { serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number) } }
pub fn list_of(v: &Value) -> Vec<Value> { match v { Value::Array(a) => a.clone(), Value::Null => vec![], v => vec![v.clone()] } }
fn slid(p: &Value, v: &Value, ev: &Eval) -> SharedString {
    let x = figure(to_number(v).unwrap_or(n(p, "min").unwrap_or(0.)));
    match s(p, "format") { Some(f) => ev.fmt(Some(&x), f), None => to_text(&x, "").into() }
}

// ─── Its check ───

/// The words under a field that is not right yet (the web's checkValue).
pub fn check(m: &FieldM, v: &Value) -> Option<String> {
    let p = &*m.p;
    let own = |w: String| Some(s(p, "error").map_or(w, str::to_string));
    let blank = v.is_null() || v == "" || v == &Value::Bool(false) || v.as_array().is_some_and(Vec::is_empty) || (m.what == What::Rating && to_number(v).unwrap_or(0.) == 0.);
    if blank {
        if !yes(p, "required") { return None; }
        return own(match m.what { What::Choice | What::Rating | What::Color | What::Date | What::Time | What::DateTime | What::Switch => "Choose one first", What::File | What::Draw | What::Mic | What::Camera => "Add one first", _ => "Fill this in first" }.into());
    }
    match m.what {
        What::Number | What::Stepper | What::Slider => {
            let Some(x) = to_number(v) else { return own("Enter a number".into()) };
            let (lo, hi) = (n(p, "min"), n(p, "max"));
            if lo.is_none_or(|l| x >= l) && hi.is_none_or(|h| x <= h) { return None; }
            own(match (lo, hi) {
                (Some(a), Some(b)) => format!("Enter a number from {} to {}", js_number(a), js_number(b)),
                (Some(a), None) => format!("Enter a number of at least {}", js_number(a)),
                (_, Some(b)) => format!("Enter a number of at most {}", js_number(b)),
                _ => return None,
            })
        }
        What::Text | What::Email | What::Url | What::Lines => {
            let t = to_text(v, "");
            let count = t.chars().count() as f64;
            if let Some(a) = n(p, "minLength").filter(|a| count < *a) { return own(format!("At least {} characters", js_number(a))); }
            if let Some(b) = n(p, "maxLength").filter(|b| count > *b) { return own(format!("At most {} characters", js_number(b))); }
            let is = |r: &str| regex::Regex::new(r).is_ok_and(|r| r.is_match(&t));
            if m.what == What::Email && !is(r"^[^\s@]+@[^\s@]+\.[^\s@]+$") { return own("Enter an email address".into()); }
            if m.what == What::Url && !is(r"(?i)^https?://[^\s]+$") { return own("Enter a web address (https://…)".into()); }
            // A pattern this engine does not read is not held against the person.
            if let Some(r) = s(p, "pattern").and_then(|r| regex::Regex::new(&format!("^(?:{r})$")).ok()) && !r.is_match(&t) { return own("This is not in the right form".into()); }
            None
        }
        _ => None,
    }
}

// ─── What the person has in it ───

#[derive(Clone)]
enum TextBox { One(Entity<InputState>), Many(Entity<TextareaState>) }

pub struct Field {
    pub value: Value,
    /// What the store has, as last sent or told.
    sent: Option<Value>,
    pub dirty: bool,
    editing: bool,
    pub error: Option<SharedString>,
    retry: bool,
    pub status: &'static str,
    seq: u64,
    later: Option<Task<()>>,
    /// Who waits for the save under way.
    going: Option<Waiting>,
    clock: Option<Task<()>>,
    text: Option<TextBox>,
    /// The words the box was given last, so its own change is told from ours.
    given: String,
    push: bool,
    /// The hint the box was given last.
    pub hint: SharedString,
    /// Where the caret stands once the box has its words back.
    caret: Option<usize>,
    /// A colour's own box, once "Other" was pressed.
    hex: Option<Entity<InputState>>,
    subs: Vec<Subscription>,
    pub focus: FocusHandle,
    /// A choice's segments or pills, the stars, the swatches.
    keys: Group,
    want: bool,
    drag: Rc<Cell<Option<Bounds<Pixels>>>>,
    anchor: Rc<Cell<Bounds<Pixels>>>,
    /// The files of a field that takes them, on their way.
    pub cap: Option<Box<Cap>>,
}

impl Field {
    pub fn new(m: &FieldM, cx: &mut App) -> Field {
        Field {
            value: m.value.clone(), sent: Some(m.value.clone()), dirty: false, editing: false, error: None, retry: false, status: "", seq: 0, later: None, going: None, clock: None, text: None, given: String::new(), push: true, hint: SharedString::default(), caret: None, hex: None,
            subs: vec![], focus: cx.focus_handle().tab_stop(true), keys: Group::default(), want: false, drag: Rc::default(), anchor: Rc::default(), cap: matches!(m.what, What::File | What::Draw | What::Mic | What::Camera).then(Box::default),
        }
    }
    pub(crate) fn has_keys(&self, window: &Window) -> bool { self.focus.is_focused(window) || self.keys.focused(window).is_some() }
    /// It has the keys, in its box too, or is about to.
    fn wants_keys(&self, window: &Window, cx: &App) -> bool {
        let boxed = match &self.text { Some(TextBox::One(st)) => st.focus_handle(cx).is_focused(window), Some(TextBox::Many(st)) => st.focus_handle(cx).is_focused(window), None => false };
        self.want || boxed || self.has_keys(window) || self.hex.as_ref().is_some_and(|st| st.focus_handle(cx).is_focused(window))
    }
    /// What the person made is still on its way to its key.
    fn stays(&self) -> bool { self.cap.as_ref().is_some_and(|c| c.stays()) }
    /// A value from the store or from us, not from the person's keys.
    fn put(&mut self, v: Value) { self.sent = Some(v.clone()); self.value = v; self.push = true; }
}

/// `new` came of `old` by putting something in: as much of that as leaves no
/// more than `most` characters, and where the caret stands behind it. None:
/// all of it fits, or nothing was put in.
fn fits(old: &str, new: &str, most: usize) -> Option<(String, usize)> {
    let (a, b): (Vec<char>, Vec<char>) = (old.chars().collect(), new.chars().collect());
    if b.len() <= most { return None; }
    let head = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let tail = a[head..].iter().rev().zip(b[head..].iter().rev()).take_while(|(x, y)| x == y).count();
    let put = b.len() - head - tail;
    if put == 0 { return None; }
    let some = put.min(most.saturating_sub(head + tail));
    let front: String = b[..head + some].iter().collect();
    let caret = front.len();
    Some((front + &b[b.len() - tail..].iter().collect::<String>(), caret))
}

/// Those told how a save ended.
type Waiting = Rc<RefCell<Vec<Done>>>;

/// When a change is saved.
#[derive(Clone, Copy, PartialEq)]
pub enum How { Now, Later }

const SAVE_AFTER: Duration = Duration::from_millis(800);
const SLOW: Duration = Duration::from_millis(400);
const SAVED_FOR: Duration = Duration::from_secs(3);

impl Leaf {
    pub(crate) fn meta(&self) -> Option<Rc<FieldM>> { match &self.model { crate::model::Model::Field(m) => Some(m.clone()), _ => None } }

    /// The data has another value: shown unless the person is at the field.
    pub(crate) fn field_told(&mut self) {
        let Some(m) = self.meta() else { return };
        if let Some(f) = self.field.as_mut() && !f.dirty && !f.editing && !f.stays() && f.value != m.value { f.put(m.value.clone()); }
    }

    /// The person left it with nothing of theirs in it: it shows what its key
    /// holds, which may have come while they were there.
    pub(crate) fn catch_key(&mut self, cx: &mut Context<Self>) {
        let Some(m) = self.meta().filter(|m| !m.local()) else { return };
        if let Some(f) = self.field.as_mut() && !f.dirty && !f.editing && !f.stays() && f.value != m.value { f.put(m.value.clone()); self.changed(cx); }
    }

    /// The person changed it.
    pub(crate) fn changes(&mut self, v: Value, how: How, cx: &mut Context<Self>) {
        let (Some(m), form) = (self.meta(), self.env.form.is_some()) else { return };
        let Some(f) = self.field.as_mut() else { return };
        f.value = v.clone();
        (f.error, f.retry, f.status, f.clock, f.later) = (None, false, "", None, None);
        if let Some(path) = m.path.clone() {
            if m.local() {
                let native = self.hand.native.clone();
                cx.defer(move |cx| { native.update(cx, |n, cx| n.set_key(&path, v, Box::new(|_, _| {}), cx)).ok(); });
            } else {
                f.dirty = true;
                if !form { match how {
                    How::Now => self.save_field(None, cx),
                    How::Later => f.later = Some(cx.spawn(async move |me, cx| { cx.background_executor().timer(SAVE_AFTER).await; me.update(cx, |me, cx| me.save_field(None, cx)).ok(); })),
                } }
            }
        }
        self.changed(cx);
    }

    /// What is typed and not a value yet: a stepper's figure and a colour's
    /// own box say so on blur, which a press on a button does not bring.
    pub(crate) fn take_typed(&mut self, cx: &mut Context<Self>) {
        let (Some(m), Some(f)) = (self.meta(), self.field.as_mut()) else { return };
        let v = if m.what == What::Stepper {
            let Some(TextBox::One(st)) = &f.text else { return };
            let t = st.read(cx).value().to_string();
            if t == m.words(&f.value) { return; }
            f.push = true;
            m.stepped(&t)
        } else {
            let Some(t) = f.hex.as_ref().map(|st| st.read(cx).value().trim().to_lowercase()).filter(|t| hex_of(t).is_some()) else { return };
            Value::from(t)
        };
        // Not sent here: who asks for it knows where to.
        if self.field.as_ref().is_some_and(|f| f.value != v) { self.changes(v, How::Later, cx); }
    }
    /// What its key does not have yet: where it goes and what it is. A
    /// form's field waits for its form.
    pub(crate) fn due(&self) -> Option<(String, Value)> {
        let (m, f) = (self.meta()?, self.field.as_ref()?);
        if self.env.form.is_some() || m.local() || !f.dirty || f.sent.as_ref() == Some(&f.value) { return None; }
        Some((m.path.clone()?, f.value.clone()))
    }
    /// An action set its key: that is what it shows, whatever was typed.
    pub(crate) fn overrule(&mut self, cx: &mut Context<Self>) {
        let (Some(m), Some(f)) = (self.meta(), self.field.as_mut()) else { return };
        (f.dirty, f.later, f.clock, f.going, f.status, f.error, f.retry) = (false, None, None, None, "", None, false);
        // A save still under way has nothing more to say here.
        f.seq += 1;
        f.put(m.value.clone());
        self.empty_cap(cx);
        self.changed(cx);
    }

    /// Save what is not saved yet.
    pub(crate) fn save_now(&mut self, done: Option<Done>, cx: &mut Context<Self>) {
        let due = self.env.form.is_none() && self.field.as_ref().is_some_and(|f| f.dirty);
        if due { self.save_field(done, cx) } else { self.wait_for(done, cx) }
    }
    /// Told when the save under way ends, or now when there is none.
    fn wait_for(&mut self, done: Option<Done>, cx: &mut Context<Self>) {
        let Some(d) = done else { return };
        match self.field.as_ref().and_then(|f| f.going.as_ref()) { Some(g) => g.borrow_mut().push(d), None => d(Ok(Value::Null), cx) }
    }
    fn save_field(&mut self, done: Option<Done>, cx: &mut Context<Self>) {
        let (Some(m), Some(f)) = (self.meta(), self.field.as_mut()) else { return self.wait_for(done, cx) };
        f.later = None;
        let Some(path) = m.path.clone().filter(|_| !m.local()) else { return self.wait_for(done, cx) };
        // A blur and a change ask for the same save: it goes once.
        if f.sent.as_ref() == Some(&f.value) { f.dirty = f.going.is_some(); return self.wait_for(done, cx); }
        f.sent = Some(f.value.clone());
        f.seq += 1;
        let going: Waiting = Rc::new(RefCell::new(done.into_iter().collect()));
        f.going = Some(going.clone());
        let (mine, at, v) = (f.seq, Instant::now(), f.value.clone());
        f.clock = Some(cx.spawn(async move |me, cx| {
            cx.background_executor().timer(SLOW).await;
            me.update(cx, |me, cx| { if let Some(f) = me.field.as_mut().filter(|f| f.seq == mine) { f.status = "Saving…"; me.changed(cx); } }).ok();
        }));
        let (me, native) = (cx.weak_entity(), self.hand.native.clone());
        let key = path.clone();
        let told: Done = Box::new(move |out, cx| cx.defer(move |cx| {
            // Its field may be gone: the failure is at least in the log.
            if me.update(cx, |me, cx| me.saved(mine, at, &out, cx)).is_err() && let Err(e) = &out { log::warn!("{key} not saved: {e}"); }
            for d in going.take() { d(out.clone(), cx); }
        }));
        cx.defer(move |cx| { native.update(cx, |n, cx| n.set_key(&path, v, told, cx)).ok(); });
    }
    fn saved(&mut self, mine: u64, at: Instant, out: &Result<Value, String>, cx: &mut Context<Self>) {
        let Some(f) = self.field.as_mut().filter(|f| f.seq == mine) else { return };
        let had = (f.error.clone(), f.status);
        let slow = f.status == "Saving…" || at.elapsed() > SLOW;
        (f.clock, f.status, f.going) = (None, "", None);
        match out {
            Err(e) => { f.sent = None; f.error = Some(format!("Not saved: {e}").into()); f.retry = true; }
            Ok(_) => {
                (f.dirty, f.error, f.retry) = (f.editing && f.sent.as_ref() != Some(&f.value), None, false);
                if slow {
                    f.status = "Saved";
                    f.clock = Some(cx.spawn(async move |me, cx| { cx.background_executor().timer(SAVED_FOR).await; me.update(cx, |me, cx| { if let Some(f) = me.field.as_mut() { f.status = ""; } me.changed(cx); }).ok(); }));
                }
            }
        }
        if had != (f.error.clone(), f.status) { self.changed(cx); }
    }

    /// Its check: the words show under it. Whether it is right.
    pub(crate) fn check(&mut self, cx: &mut Context<Self>) -> bool {
        let (Some(m), Some(f)) = (self.meta(), self.field.as_mut()) else { return true };
        let bad = check(&m, &f.value).map(SharedString::from);
        let ok = bad.is_none();
        if f.error != bad { (f.error, f.retry) = (bad, false); self.changed(cx); }
        ok
    }
    /// Its form saved this: what was typed since is still to be saved.
    pub(crate) fn sent(&mut self, v: &Value) {
        if let Some(f) = self.field.as_mut().filter(|f| f.value == *v) { (f.dirty, f.sent) = (false, Some(v.clone())); }
    }
    /// Empty it, as a form that sent `v` does; not when more was typed since.
    pub(crate) fn clear(&mut self, v: &Value, cx: &mut Context<Self>) {
        let (Some(m), Some(f)) = (self.meta(), self.field.as_mut().filter(|f| f.value == *v)) else { return };
        f.dirty = false;
        f.put(m.empty());
        self.empty_cap(cx);
        self.changed(cx);
    }
    /// Type this into it, without the keys.
    #[cfg(test)]
    pub(crate) fn type_in(&mut self, t: &str, cx: &mut Context<Self>) { self.heard(t.into(), &InputEvent::Change, cx) }
    #[cfg(test)]
    pub(crate) fn box_of(&self) -> Option<Entity<InputState>> { match self.field.as_ref()?.text.as_ref()? { TextBox::One(st) => Some(st.clone()), TextBox::Many(_) => None } }
    /// What its box shows.
    #[cfg(test)]
    pub(crate) fn shown_words(&self, cx: &App) -> String { match self.field.as_ref().and_then(|f| f.text.as_ref()) { Some(TextBox::One(st)) => st.read(cx).value().to_string(), Some(TextBox::Many(st)) => st.read(cx).value().to_string(), None => String::new() } }
    #[cfg(test)]
    pub(crate) fn put_in(&mut self, v: Value, cx: &mut Context<Self>) { if let Some(f) = self.field.as_mut() { f.push = true; } self.changes(v, How::Now, cx) }
    /// It is to stay built where it is not seen: it has the keys, or is to
    /// be brought into view.
    pub(crate) fn held(&self, window: &Window, cx: &App) -> bool { self.bring || self.days.is_focused(window) || self.field.as_ref().is_some_and(|f| f.wants_keys(window, cx)) }
    /// Take the keys in the next frame, and be brought into view.
    pub(crate) fn go_to(&mut self, cx: &mut Context<Self>) { self.bring = true; self.take_focus(cx); }
    /// Take the keys in the next frame.
    pub(crate) fn take_focus(&mut self, cx: &mut Context<Self>) { if let Some(f) = self.field.as_mut() { f.want = true; } cx.notify(); }

    /// In its render, with the window at hand: the box's words, the focus.
    pub(crate) fn settle_field(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(m) = self.meta() else { return };
        let Some(f) = self.field.as_mut() else { return };
        if matches!(m.what, What::Text | What::Number | What::Email | What::Url | What::Stepper | What::Lines) && f.text.is_none() {
            let b = if m.what == What::Lines {
                let st = cx.new(|cx| TextareaState::new(window, cx).auto_grow(2, 6));
                f.subs.push(cx.subscribe(&st, |me: &mut Leaf, st, e: &InputEvent, cx| { let t = st.read(cx).value().to_string(); me.heard(t, e, cx) }));
                TextBox::Many(st)
            } else {
                let st = cx.new(|cx| InputState::new(window, cx));
                f.subs.push(cx.subscribe(&st, |me: &mut Leaf, st, e: &InputEvent, cx| { let t = st.read(cx).value().to_string(); me.heard(t, e, cx) }));
                TextBox::One(st)
            };
            f.text = Some(b);
            f.push = true;
        }
        // A hint may read data.
        if f.hint != m.hint && let Some(b) = f.text.clone() {
            f.hint = m.hint.clone();
            let hint = m.hint.clone();
            match b { TextBox::One(st) => st.update(cx, |st, cx| st.set_placeholder(hint, window, cx)), TextBox::Many(st) => st.update(cx, |st, cx| st.set_placeholder(hint, window, cx)) }
        }
        if std::mem::take(&mut f.push) && let Some(b) = f.text.clone() {
            let (t, caret) = (m.words(&f.value), f.caret.take());
            f.given = t.clone();
            macro_rules! put { ($st:expr) => { $st.update(cx, |st, cx| if st.value().as_ref() != t { st.set_value(t, window, cx); if let Some(c) = caret { st.set_selected_range(c..c, cx); } }) } }
            match b { TextBox::One(st) => put!(st), TextBox::Many(st) => put!(st) }
        }
        // A colour of its own that is none of those offered shows its box.
        let f = self.field.as_mut().expect("above");
        if m.what == What::Color && yes(&m.p, "other") && f.hex.is_none() && f.value.as_str().is_some_and(|c| hex_of(c).is_some() && !colours(&m.p).iter().any(|o| o.eq_ignore_ascii_case(c))) { self.open_hex(window, cx); }
        let f = self.field.as_mut().expect("above");
        if std::mem::take(&mut f.want) {
            let h = match &f.text { Some(TextBox::One(st)) => st.focus_handle(cx), Some(TextBox::Many(st)) => st.focus_handle(cx), None => match m.group_at(&f.value) { Some(i) => f.keys.at(i, cx), None => f.focus.clone() } };
            window.defer(cx, move |window, cx| h.focus(window, cx));
        }
    }

    /// A text box's own news.
    fn heard(&mut self, t: String, e: &InputEvent, cx: &mut Context<Self>) {
        let (Some(m), form) = (self.meta(), self.env.form) else { return };
        let Some(f) = self.field.as_mut() else { return };
        let step = m.what == What::Stepper;
        match e {
            InputEvent::Focus => f.editing = true,
            InputEvent::Change => {
                if t == f.given { return; }
                // No more than it may hold: what was put in is cut, not what
                // stands after it, and the caret stays behind it.
                if let Some((kept, caret)) = m.num("maxLength").and_then(|x| fits(&f.given, &t, x.max(0.) as usize)) {
                    f.value = Value::from(kept);
                    (f.push, f.caret) = (true, Some(caret));
                    let v = f.value.clone();
                    return self.changes(v, How::Later, cx);
                }
                f.given = t.clone();
                if step { return; }
                self.changes(m.typed(&t), How::Later, cx);
            }
            InputEvent::Blur | InputEvent::PressEnter { .. } => {
                let blur = matches!(e, InputEvent::Blur);
                if blur { f.editing = false; }
                if step {
                    let v = m.stepped(&t);
                    f.push = true;
                    if v != f.value { self.changes(v, How::Now, cx) } else { cx.notify() }
                } else if form.is_none() && (blur || m.what != What::Lines) { self.save_now(None, cx) }
                if blur { self.catch_key(cx); }
                if form.is_some() && !blur && m.what != What::Lines {
                    let (native, key, env) = (self.hand.native.clone(), self.hand.key.clone(), self.env);
                    cx.defer(move |cx| { native.update(cx, |n, cx| if let Some(f) = n.form_at(&key, env) { n.submit(f, cx) }).ok(); });
                }
            }
        }
    }

    fn open_hex(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(f) = self.field.as_mut().filter(|f| f.hex.is_none()) else { return };
        let v = f.value.as_str().filter(|c| hex_of(c).is_some()).unwrap_or_default().to_string();
        let st = cx.new(|cx| { let mut st = InputState::new(window, cx).placeholder("#rrggbb"); st.set_value(v, window, cx); st });
        f.subs.push(cx.subscribe(&st, |me: &mut Leaf, st, e: &InputEvent, cx| {
            if !matches!(e, InputEvent::Blur | InputEvent::PressEnter { .. }) { return; }
            let t = st.read(cx).value().trim().to_string();
            let Some(f) = me.field.as_mut() else { return };
            if t.is_empty() || f.value.as_str().is_some_and(|c| c.eq_ignore_ascii_case(&t)) { return; }
            if hex_of(&t).is_some() { me.changes(Value::from(t.to_lowercase()), How::Now, cx) } else { f.error = Some("This is not in the right form".into()); me.changed(cx) }
        }));
        f.hex = Some(st);
    }

    // ─── How it is drawn ───

    /// The field: its label (its saving at the end), its control, its error.
    pub(crate) fn draw_field(&mut self, m: &Rc<FieldM>, wide: f32, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let Some(f) = self.field.as_ref() else { return div().into_any_element() };
        let (status, error, retry) = (f.status, f.error.clone(), f.retry);
        let cls = nw_layout::width_class(self.hand.base as f64);
        let beside = cls != WidthClass::Narrow && nw_layout::resolve_str(m.label_at.as_ref(), cls) == Some("start") && m.what != What::Switch;
        let room = if beside { (wide - f32::from(LABEL_MAX) - 12.).max(1.) } else { wide };
        let control = self.control(m, room, error.is_some(), window, cx);
        let said = (!status.is_empty()).then(|| small(status, T::t3()).flex_none().ml_auto());
        let shown = self.slid_words(m, window, cx);
        let line = |e: SharedString| div().w_full().flex().items_center().gap(GAP_6).child(icon("alert-triangle", T::IC_ROW, T::bad())).child(small(e, T::bad()).min_w_0().flex_1());
        let refused: Vec<Div> = self.refused().into_iter().map(line).collect();
        let bad = error.map(|e| line(e)
            .when(retry, |d| d.child(w::small_button("retry", "Retry", Some(IconName::RefreshCw), w::Kind::Default).on_click(cx.listener(|me, _: &ClickEvent, _, cx| { if let Some(f) = me.field.as_mut() { f.dirty = true; } me.save_field(None, cx) })))));
        let head = (m.what != What::Switch).then(|| div().w_full().flex().items_center().gap(T::S_2).child(small(m.label.clone(), T::t2()).min_w_0().truncate()).children(said).children(shown.map(|t| mono(t, T::t1()).flex_none().when(status.is_empty(), |d| d.ml_auto()))));
        let d = if beside {
            // The web keeps the error's gap under the control, error or not.
            div().w_full().flex().items_start().gap(T::S_3).when(bad.is_none(), |d| d.pb(T::S_1)).children(head.map(|h| h.w(LABEL_MAX).flex_none().min_h(T::H_CTL))).child(div().flex_1().min_w_0().flex().flex_col().gap(T::S_1).child(control).children(refused).children(bad))
        } else { div().w_full().flex().flex_col().gap(T::S_1).children(head).child(control).children(refused).children(bad) };
        look::own(d.when(m.off, |d| d.opacity(T::O_OFF))).into_any_element()
    }

    /// A slider's figure: the drag's own while it lasts.
    fn slid_words(&self, m: &FieldM, _: &mut Window, _: &mut Context<Self>) -> Option<SharedString> {
        let (told, f) = (m.shown.clone()?, self.field.as_ref()?);
        if f.value == m.value { return Some(told); }
        let v = figure(to_number(&f.value).unwrap_or(m.num("min").unwrap_or(0.)));
        Some(match s(&m.p, "format") { Some(x) => crundi_core::nw_format::format(&v, x, 0, &crate::eval::Zone::utc()), None => to_text(&v, "") }.into())
    }

    fn control(&mut self, m: &Rc<FieldM>, wide: f32, bad: bool, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let Some(f) = self.field.as_ref() else { return div().into_any_element() };
        let (v, focus, off, keys) = (f.value.clone(), f.focus.clone(), m.off, f.keys.clone());
        let stop = m.group_at(&v).filter(|_| !off).map(|on| keys.stop(on, window));
        // On `bg2` a field is a step up, so it is seen.
        let fill = if look::ground(self.hand.place) == T::bg2() { T::bg3() } else { T::bg2() };
        let edge = if bad { T::bad() } else { T::line_2() };
        let me = cx.weak_entity();
        let set = move |v: Value| { let me = me.clone(); move |_: &ClickEvent, _: &mut Window, cx: &mut App| { me.update(cx, |me, cx| me.changes(v.clone(), How::Now, cx)).ok(); } };
        match m.what {
            What::Text | What::Number | What::Email | What::Url => {
                let Some(TextBox::One(st)) = &f.text else { return div().h(T::H_CTL).into_any_element() };
                w::input(st).min_h(T::H_CTL).disabled(off).bg(fill).border_color(edge).when(m.what == What::Number, |i| i.font_family(T::MONO_DS))
                    .when_some(m.num("width"), |i, x| i.max_w(px(x.clamp(24., 960.) as f32))).into_any_element()
            }
            What::Lines => {
                let Some(TextBox::Many(st)) = &f.text else { return div().h(px(53.)).into_any_element() };
                // The kit pads its small one 2 and 8; the rest makes the web's 6 and 12.
                Textarea::new(st).with_size(Size::Small).disabled(off).bg(fill).border_color(edge).rounded(T::R_CTL).p(T::S_1).text_size(T::TX).line_height(relative(T::LH))
                    .when_some(m.num("width"), |i, x| i.max_w(px(x.clamp(24., 960.) as f32))).into_any_element()
            }
            What::Stepper => {
                let Some(TextBox::One(st)) = &f.text else { return div().h(T::H_CTL).into_any_element() };
                let cur = to_number(&v);
                let step = m.num("step").filter(|s| *s != 0.).unwrap_or(1.);
                let to = |d: f64| figure(m.bound(cur.map_or(m.num("min").unwrap_or(0.), |c| c + d)));
                let end = |k: &str, up: bool| cur.is_some_and(|c| m.num(k).is_some_and(|l| if up { c >= l } else { c <= l }));
                let go = |v: Value| cx.listener(move |me: &mut Leaf, _: &ClickEvent, _, cx| { if let Some(f) = me.field.as_mut() { f.push = true; } me.changes(v.clone(), How::Now, cx) });
                div().w(FIELD_W).h(T::H_CTL).px(T::S_05).flex().items_center().rounded(T::R_CTL).border_1().border_color(edge).bg(fill)
                    .child(w::disabled(w::icon_button("less", IconName::Minus, "Less").on_click(go(to(-step))), off || end("min", false)))
                    .child(div().flex_1().min_w_0().font_family(T::MONO_DS).text_center().child(Input::new(st).appearance(false).disabled(off).px(px(0.)).h(T::H_SM).text_size(T::TX).text_center()))
                    .child(w::disabled(w::icon_button("more", IconName::Plus, "More").on_click(go(to(step))), off || end("max", true)))
                    .into_any_element()
            }
            What::Choice => match m.style() {
                "segments" => {
                    let on = m.opts.iter().position(|o| m.chosen(&v, o));
                    let me = cx.weak_entity();
                    let opts = m.opts.clone();
                    div().id("seg").w_full().flex().overflow_x_scroll().restrict_scroll_to_axis().child(segments("opt", m.opts.iter().map(|o| (o.icon, o.label.clone(), SharedString::default())).collect(), on, bad, &keys, stop, move |i, _, cx| {
                        let v = opts[i].value.clone();
                        me.update(cx, |me, cx| me.changes(v, How::Now, cx)).ok();
                    }, cx)).into_any_element()
                }
                "pills" => div().w_full().flex().flex_wrap().gap(GAP_6).children(m.opts.iter().enumerate().map(|(i, o)| {
                    let on = m.chosen(&v, o);
                    let next = if m.many() {
                        let mut l = list_of(&v);
                        let had = l.len();
                        l.retain(|x| !same(Some(x), Some(&o.value)));
                        if l.len() == had { l.push(o.value.clone()); }
                        Value::Array(l)
                    } else { o.value.clone() };
                    keys.item(pill(("opt", i), on, o.icon, o.label.clone()), i, m.opts.len(), stop, cx).when(!off, |d| d.on_click(set(next)))
                })).into_any_element(),
                _ => {
                    let on: Vec<&Opt> = m.opts.iter().filter(|o| m.chosen(&v, o)).collect();
                    let label: SharedString = match (on.len(), m.many()) { (0, _) => "Choose".into(), (n, true) if n > 1 => format!("{n} chosen").into(), _ => on[0].label.clone() };
                    let (none, anchor) = (on.is_empty(), f.anchor.clone());
                    let me = cx.weak_entity();
                    let measure = anchor.clone();
                    div().flex().child(ring(w::select_pill("choose", None, label, false).track_focus(&focus).relative()).max_w_full().when(none, |d| d.text_color(T::t3())).when(bad, |d| d.border_color(T::bad()))
                        .child(canvas(move |b, _, _| measure.set(b), |_, _, _, _| {}).absolute().inset_0())
                        .when(!off, |d| d.on_click(move |_, _, cx| { let me = me.clone(); let b = anchor.get(); cx.defer(move |cx| { me.update(cx, |me, cx| me.choose(b, cx)).ok(); }); }))).into_any_element()
                }
            },
            What::Switch => {
                let on = crundi_core::nw_bind::truthy(Some(&v));
                let f = self.field.as_ref().expect("above");
                outline(div().id("switch").track_focus(&focus), &focus, T::R_ITEM, window).w_full().min_h(T::H_CTL).flex().items_center().gap(T::S_3).rounded(T::R_ITEM)
                    .when(!off, |d| d.cursor_pointer().on_click(set(Value::Bool(!on))))
                    .child(div().flex_1().min_w_0().flex().flex_col()
                        .child(div().w_full().flex().items_center().gap(T::S_2).child(body(m.label.clone(), T::t1()).min_w_0()).when(!f.status.is_empty(), |d| d.child(small(f.status, T::t3()).ml_auto().flex_none())))
                        .children(m.sub.as_ref().map(|t| small(t.clone(), T::t2()))))
                    // The row is the control: the switch only shows it.
                    .child(w::switch("sw", on, |_, _, _| {})).into_any_element()
            }
            What::Slider => self.slider(m, &v, wide, &focus, window, cx),
            What::Rating => {
                let (cur, most) = m.stars(&v);
                div().w_full().flex().flex_wrap().gap(T::S_1).children((1..=most).map(|i| {
                    outline(keys.item(div().id(("star", i)), i - 1, most, stop, cx), &keys.at(i - 1, cx), T::R_KEY, window).flex_none().size(STAR).rounded(T::R_KEY).child(star(i <= cur))
                        .when(!off, |d| d.cursor_pointer().on_click(set(Value::from(i))))
                })).into_any_element()
            }
            What::Color => {
                let cur = v.as_str().unwrap_or_default().to_string();
                let hex = f.hex.clone();
                let (all, other) = (colours(&m.p), yes(&m.p, "other"));
                let n = all.len() + other as usize;
                let row = div().w_full().flex().flex_wrap().items_center().gap(T::S_2).children(all.into_iter().enumerate().map(|(i, c)| {
                    let on = cur.eq_ignore_ascii_case(&c);
                    swatch(keys.item(w::tip(div().id(("sw", i)), c.clone()), i, n, stop, cx), &keys.at(i, cx), on, paint(&c), window)
                        .when(!off, |d| d.cursor_pointer().on_click(set(Value::from(c))))
                })).when(other, |d| d.child(keys.item(pill("other", false, None, "Other".into()), n - 1, n, stop, cx).when(!off, |d| d.on_click(cx.listener(|me: &mut Leaf, _: &ClickEvent, window, cx| {
                    me.open_hex(window, cx);
                    if let Some(st) = me.field.as_ref().and_then(|f| f.hex.clone()) { let h = st.focus_handle(cx); window.defer(cx, move |window, cx| h.focus(window, cx)); }
                    me.changed(cx);
                })))));
                div().w_full().flex().flex_col().gap(T::S_2).child(row).children(hex.map(|h| w::input(&h).min_h(T::H_CTL).w(FIELD_W).font_family(T::MONO_DS).bg(fill).border_color(edge))).into_any_element()
            }
            What::File | What::Draw | What::Mic | What::Camera => self.capture(m, wide, bad, window, cx),
            What::Date | What::Time | What::DateTime => {
                let me = cx.weak_entity();
                let kind = match m.what { What::Time => WhenKind::Time, What::DateTime => WhenKind::DateTime, _ => WhenKind::Date };
                let _ = (window, wide);
                // The one date and time picker (DS › Date and time), empty where the web says "Choose a date".
                let d = w::when("when", kind, v.as_str().unwrap_or_default(), WhenOpts { min: m.lo.clone(), max: m.hi.clone(), optional: true }, move |t, _, cx| {
                    let v = if t.is_empty() { Value::Null } else { Value::from(t) };
                    let me = me.clone();
                    cx.defer(move |cx| { me.update(cx, |me, cx| me.changes(v, How::Now, cx)).ok(); });
                }).full();
                div().w_full().track_focus(&focus.clone().tab_stop(false)).when(bad, |d| d.rounded(T::R_CTL).border_1().border_color(T::bad())).child(d).into_any_element()
            }
        }
    }

    /// A choice's menu, its picks ticked; of several, it stays for the next.
    fn choose(&mut self, at: Bounds<Pixels>, cx: &mut Context<Self>) {
        let (Some(m), Some(f)) = (self.meta(), self.field.as_ref()) else { return };
        let rows = m.opts.iter().enumerate().map(|(i, o)| MenuRow::item(i.to_string(), o.label.clone()).on(m.chosen(&f.value, o))).collect();
        let me = cx.weak_entity();
        // A press on its opener while it is open closes it: known by the copy
        // too, for two widgets have parts of one key.
        let opts = MenuOpts { select: true, opener: Some(format!("{}:{}", self.hand.native.entity_id(), self.hand.key).into()), ..Default::default() };
        // What is picked is what the menu showed: the options may be others by then.
        let shown = m.opts.clone();
        w::open_menu(cx, Placement::Below(at), rows, opts, move |id, _, cx| {
            let (me, Some(o)) = (me.clone(), id.parse::<usize>().ok().and_then(|i| shown.get(i).cloned())) else { return };
            cx.defer(move |cx| { me.update(cx, |me, cx| {
                let (Some(m), Some(f)) = (me.meta(), me.field.as_ref()) else { return };
                if !m.many() { return me.changes(o.value, How::Now, cx); }
                let mut l = list_of(&f.value);
                let had = l.len();
                l.retain(|x| !same(Some(x), Some(&o.value)));
                if l.len() == had { l.push(o.value); }
                me.changes(Value::Array(l), How::Now, cx);
                me.choose(at, cx);
            }).ok(); });
        });
    }

    /// The track, what is up to the value filled, a knob of 16, and a tick a
    /// step where they are few. It saves once let go.
    fn slider(&self, m: &Rc<FieldM>, v: &Value, _wide: f32, focus: &FocusHandle, window: &Window, cx: &mut Context<Self>) -> AnyElement {
        let Some(f) = self.field.as_ref() else { return div().into_any_element() };
        let (lo, hi, step) = (m.num("min").unwrap_or(0.), m.num("max").unwrap_or(100.), m.num("step").filter(|s| *s > 0.).unwrap_or(1.));
        let at = to_number(v).unwrap_or(lo).clamp(lo.min(hi), hi.max(lo));
        let part = |x: f64| (((x - lo) / if hi != lo { hi - lo } else { 1. }) as f32).clamp(0., 1.);
        let steps = ((hi - lo) / step).round();
        let (share, off, drag) = (part(at), m.off, f.drag.clone());
        let snap = move |x: f64| { let x = lo + ((x - lo) / step).round() * step; ((x * 1e6).round() / 1e6).clamp(lo, hi.max(lo)) };
        let of = move |x: Pixels, b: Bounds<Pixels>| snap(lo + (hi - lo) * ((f32::from(x - b.left()) - 8.) / (f32::from(b.size.width) - 16.).max(1.)).clamp(0., 1.) as f64);
        let me = cx.weak_entity();
        let hear = canvas(|b, window, _| window.insert_hitbox(b, HitboxBehavior::Normal), move |b, hit, window, _| {
            if off { return; }
            let (d, m1) = (drag.clone(), me.clone());
            window.on_mouse_event(move |e: &MouseDownEvent, phase, window, cx| {
                if !phase.bubble() || e.button != MouseButton::Left || !hit.is_hovered(window) { return; }
                d.set(Some(b));
                let v = of(e.position.x, b);
                m1.update(cx, |me, cx| me.slide(v, cx)).ok();
            });
            let (d, m2) = (drag.clone(), me.clone());
            window.on_mouse_event(move |e: &MouseMoveEvent, phase, _, cx| {
                let Some(b) = d.get().filter(|_| phase.bubble()) else { return };
                // Let go where the window did not hear it.
                if e.pressed_button != Some(MouseButton::Left) { d.set(None); m2.update(cx, |me, cx| me.let_go(cx)).ok(); return; }
                let v = of(e.position.x, b);
                m2.update(cx, |me, cx| me.slide(v, cx)).ok();
            });
            window.on_mouse_event(move |_: &MouseUpEvent, phase, _, cx| if phase.bubble() && drag.take().is_some() { me.update(cx, |me, cx| me.let_go(cx)).ok(); });
        }).absolute().inset_0();
        let keys = cx.listener(move |me: &mut Leaf, e: &KeyDownEvent, _, cx| {
            let v = match e.keystroke.key.as_str() { "left" | "down" => at - step, "right" | "up" => at + step, "home" => lo, "end" => hi, "pageup" => at + 10. * step, "pagedown" => at - 10. * step, _ => return };
            cx.stop_propagation();
            me.changes(figure(snap(v)), How::Now, cx);
        });
        let inside = |d: Div| d.absolute().left(T::S_2).right(T::S_2).top_0().bottom_0();
        outline(div().id("slider").track_focus(focus), focus, T::R_KEY, window).w_full().h(T::S_6).rounded(T::R_KEY).when(!off, |d| d.cursor_pointer().on_key_down(keys))
            .child(div().absolute().left_0().right_0().top(px(10.)).h(TRACK).rounded(px(2.)).bg(T::bg3()))
            .when(steps > 0. && steps < 12., |d| d.child(inside(div()).children((0..=steps as usize).map(|i| div().absolute().top(px(17.)).left(relative(i as f32 / steps as f32)).ml(px(-1.)).w(px(2.)).h(px(6.)).rounded(px(1.)).bg(T::line_2())))))
            .child(inside(div()).left_0().child(div().absolute().left_0().top(px(10.)).h(TRACK).rounded(px(2.)).bg(T::t2()).w(relative(share)).min_w(px(0.))))
            .child(inside(div()).child(div().absolute().top(T::S_1).left(relative(share)).ml(-T::S_2).size(KNOB).rounded_full().bg(T::t1())))
            .child(hear).into_any_element()
    }
    fn slide(&mut self, v: f64, cx: &mut Context<Self>) {
        let Some(f) = self.field.as_mut() else { return };
        f.editing = true;
        let v = figure(v);
        if f.value != v { (f.value, f.dirty) = (v, true); cx.notify(); }
    }
    fn let_go(&mut self, cx: &mut Context<Self>) {
        let Some(f) = self.field.as_mut() else { return };
        f.editing = false;
        let v = f.value.clone();
        if f.sent.as_ref() != Some(&v) || f.dirty { self.changes(v, How::Now, cx); }
        self.catch_key(cx);
    }
}

// ─── The controls of its own ───

/// The keyboard's ring round a control with no fill: an edge laid over it, as
/// a shadow lies under the whole of it and would fill it. `f`: its handle.
fn outline(d: Stateful<Div>, f: &FocusHandle, radius: Pixels, window: &Window) -> Stateful<Div> {
    let on = w::looks::key_focused(f, window);
    d.relative().when(on, |d| d.child(w::looks::ring_box(radius)))
}

/// The keyboard's ring round a filled control.
fn ring(d: Stateful<Div>) -> Stateful<Div> { d.focusable().tab_stop(true).focus_visible(|s| s.shadow(vec![BoxShadow { color: T::accent(), offset: point(px(0.), px(0.)), blur_radius: px(0.), spread_radius: T::S_05, inset: false }])) }

/// A segmented control whose words come from the widget (DS › Segmented
/// control). Each: an icon, its words, a count. `stop`: which of them Tab
/// reaches; none, it is off.
#[allow(clippy::too_many_arguments)]
pub fn segments(id: &'static str, items: Vec<(Option<Ico>, SharedString, SharedString)>, on: Option<usize>, bad: bool, keys: &Group, stop: Option<usize>, pick: impl Fn(usize, &mut Window, &mut App) + 'static, cx: &mut App) -> Div {
    let pick = Rc::new(pick);
    let n = items.len();
    div().flex().flex_none().items_center().p(T::S_05).gap(T::S_05).rounded(T::R_CTL).bg(T::bg0()).border_1().border_color(if bad { T::bad() } else { T::line() })
        .children(items.into_iter().enumerate().map(|(i, (ic, label, count))| {
            let (sel, p) = (on == Some(i), pick.clone());
            keys.item(look::own(div().id((id, i))), i, n, stop, cx).focus_visible(|s| s.shadow(look::inner_ring())).flex().flex_none().items_center().gap(GAP_6).h(T::H_PILL).px(T::SP_10).rounded(T::R_ITEM)
                .text_size(T::TX_META).whitespace_nowrap().text_color(if sel { T::t1() } else { T::t2() })
                .map(|d| if sel { d.bg(T::bg3()) } else { d.hover(|s| s.text_color(T::t1())) })
                .when(stop.is_some(), |d| d.cursor_pointer().on_click(move |_, window, cx| p(i, window, cx)))
                .children(ic.map(|ic| Icon::new(ic).size(T::IC_ROW).flex_none()))
                .child(label)
                .when(!count.is_empty(), |d| d.child(div().font_family(T::MONO_DS).text_color(T::t3()).child(count)))
        }))
}

/// A colour to pick (`.wv-sw`), `f` its handle.
pub fn swatch(d: Stateful<Div>, f: &FocusHandle, on: bool, color: Hsla, window: &Window) -> Stateful<Div> {
    outline(d, f, T::R_ITEM, window).flex_none().size(SWATCH).flex().items_center().justify_center().rounded(T::R_ITEM).border_2()
        .border_color(if on { T::t1() } else { transparent_black() })
        .child(if on { div().size(px(14.)).rounded(px(3.)) } else { div().size_full().rounded(T::R_KEY) }.bg(color))
}

/// A pill that stays on (`.wv-pill`).
fn pill(id: impl Into<ElementId>, on: bool, ic: Option<Ico>, label: SharedString) -> Stateful<Div> {
    ring(div().id(id)).flex().flex_none().items_center().gap(GAP_6).h(T::H_PILL).px(T::S_2).rounded(T::R_ITEM).border_1().border_color(if on { T::line_2() } else { transparent_black() })
        .bg(T::bg3()).text_size(T::TX_META).whitespace_nowrap().cursor_pointer().text_color(if on { T::t1() } else { T::t2() }).hover(|s| s.text_color(T::t1()))
        .when(on, |d| d.child(Icon::new(Ico::Check).size(T::IC_CHEV))).children(ic.map(|i| Icon::new(i).size(T::IC_CHEV))).child(label)
}

/// The star of the set, filled when on.
fn star(on: bool) -> AnyElement {
    const P: [(f32, f32); 10] = [(12., 2.), (15.09, 8.26), (22., 9.27), (17., 14.14), (18.18, 21.02), (12., 17.77), (5.82, 21.02), (7., 14.14), (2., 9.27), (8.91, 8.26)];
    let color = if on { T::t1() } else { T::line_2() };
    div().relative().size(STAR).child(icon("star", STAR, color)).when(on, |d| d.child(canvas(|_, _, _| {}, move |b, _, window, _| {
        let k = f32::from(b.size.width) / 24.;
        let at = |p: (f32, f32)| point(b.left() + px(p.0 * k), b.top() + px(p.1 * k));
        let mut pb = PathBuilder::fill();
        pb.move_to(at(P[0]));
        for p in &P[1..] { pb.line_to(at(*p)); }
        pb.close();
        if let Ok(p) = pb.build() { window.paint_path(p, color); }
    }).absolute().inset_0())).into_any_element()
}

/// "#e7e8eb" as a colour.
pub fn hex_of(c: &str) -> Option<Hsla> {
    let h = c.strip_prefix('#').filter(|h| h.len() == 6 && h.bytes().all(|b| b.is_ascii_hexdigit()))?;
    Some(rgb(u32::from_str_radix(h, 16).ok()?).into())
}
fn paint(c: &str) -> Hsla { hex_of(c).unwrap_or_else(|| crate::chart::spark::colour(c)) }
const COLOURS: [&str; 11] = ["series-1", "series-2", "series-3", "series-4", "series-5", "series-6", "series-7", "series-8", "t1", "t2", "t3"];
/// The colours a field offers: its own, those that are colours, else the set.
fn colours(p: &Value) -> Vec<String> {
    let own: Vec<String> = p.get("colors").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).filter(|c| COLOURS.contains(c) || ["ok", "warn", "bad"].contains(c) || hex_of(c).is_some()).map(str::to_string).collect();
    if own.is_empty() { COLOURS.iter().map(|c| c.to_string()).collect() } else { own }
}

/// Every input kind this crate draws.
pub fn is_field(k: Kind) -> bool { matches!(k, Kind::Input | Kind::Choice | Kind::Switch | Kind::Slider | Kind::Stepper | Kind::Rating | Kind::Color | Kind::Date | Kind::File | Kind::Draw | Kind::Mic | Kind::Camera) }

#[cfg(test)]
mod tests {
    use super::*;
    use crate::eval::{World, Zone};
    use core::prelude::v1::test;
    use serde_json::json;

    fn field(p: Value) -> FieldM {
        let v = View::parse(&json!({ "sources": {}, "view": p }));
        let world = World { data: json!({}), store: json!({}), defaults: json!({}), state: json!({}), now: 0, fixed: true, zone: Zone::utc() };
        let next = Cell::new(None);
        FieldM::read(&v, v.nodes[0].kind, &v.nodes[0].props, &Eval::new(&world, None, &next), Env::default())
    }

    #[test]
    fn checks_say_what_is_wrong() {
        let says = |p: Value, v: Value| check(&field(p), &v);
        let t = |s: &str| Some(s.to_string());
        assert_eq!(says(json!({ "type": "input", "required": true }), json!("")), t("Fill this in first"));
        assert_eq!(says(json!({ "type": "input" }), json!("")), None);
        assert_eq!(says(json!({ "type": "choice", "required": true, "multiple": true }), json!([])), t("Choose one first"));
        assert_eq!(says(json!({ "type": "rating", "required": true }), json!(0)), t("Choose one first"));
        assert_eq!(says(json!({ "type": "input", "kind": "number", "min": 1, "max": 10 }), json!(11)), t("Enter a number from 1 to 10"));
        assert_eq!(says(json!({ "type": "input", "kind": "number", "min": 1 }), json!(0)), t("Enter a number of at least 1"));
        assert_eq!(says(json!({ "type": "input", "kind": "number" }), json!("x")), t("Enter a number"));
        assert_eq!(says(json!({ "type": "input", "minLength": 2 }), json!("a")), t("At least 2 characters"));
        assert_eq!(says(json!({ "type": "input", "kind": "email" }), json!("a@b")), t("Enter an email address"));
        assert_eq!(says(json!({ "type": "input", "kind": "url" }), json!("ftp://x")), t("Enter a web address (https://…)"));
        assert_eq!(says(json!({ "type": "input", "pattern": "[a-z]+" }), json!("a1")), t("This is not in the right form"));
        assert_eq!(says(json!({ "type": "input", "pattern": "[a-z]+", "error": "Letters only" }), json!("a1")), t("Letters only"));
        assert_eq!(says(json!({ "type": "input", "pattern": "[a-z]+" }), json!("ab")), None);
    }

    #[test]
    fn what_is_typed_and_stepped() {
        let f = field(json!({ "type": "input", "kind": "number" }));
        assert_eq!(f.typed("1,200"), json!(1200));
        assert_eq!(f.typed(" "), json!(null));
        assert_eq!(f.typed("x"), json!("x"));
        let f = field(json!({ "type": "stepper", "min": 1, "max": 2, "step": 0.1 }));
        assert_eq!(f.bound(1.2000000001), 1.2);
        assert_eq!(f.bound(9.), 2.);
    }

    #[test]
    fn the_style_follows_the_options() {
        let o = |n: usize| (0..n).map(|i| json!({ "value": i, "label": "x" })).collect::<Vec<_>>();
        assert_eq!(field(json!({ "type": "choice", "options": o(4) })).style(), "segments");
        assert_eq!(field(json!({ "type": "choice", "options": o(5) })).style(), "menu");
        assert_eq!(field(json!({ "type": "choice", "options": o(8), "multiple": true })).style(), "pills");
        assert_eq!(field(json!({ "type": "choice", "options": o(9), "multiple": true })).style(), "menu");
        assert_eq!(field(json!({ "type": "choice", "options": o(2), "style": "segmented", "multiple": true })).style(), "pills");
    }
}
