//! The tab's one dialog: a secret's lock typed (`ask`), a secret added or
//! changed, a new lock for an old one (`crundi-secret-lock.js`). Refused, it
//! stays with what was typed and says why; much typed, it asks before it goes.
//! What is typed into it lives in its boxes and in a request's body only.
//!
//! 4a: it moves to `w::form` once that takes hidden boxes, areas and checks.

use super::{hidden::Hidden, lock, rules::*, sizes, store};
use crate::services::kit;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::FocusTrapElement as _;
use serde_json::{json, Map, Value};
use std::cell::RefCell;

const LOST: &str = "It is never stored: lost, the secret can only be deleted and made again.";
const SEARCHED: &str = "Claude searches names and descriptions";

/// What it is for.
#[derive(Clone, Debug, PartialEq)]
pub enum Job {
    /// A secret's lock typed, for its value: shown, or to the clipboard.
    Unlock { id: String, name: String, lock: Lock, copy: bool },
    /// `pass`: this server takes a passphrase (an older one a 6-digit PIN).
    Add { pass: bool },
    Edit(Secret),
    /// An old lock was just accepted: `old` is what was typed, kept here only.
    Relock { id: String, name: String, lock: Lock, old: String },
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Id { Name, Value, Desc, Relock, New, Again, Lock }

impl Id {
    pub fn of(w: &str) -> Option<Id> { Some(match w { "name" => Id::Name, "value" => Id::Value, "desc" => Id::Desc, "relock" => Id::Relock, "pin" | "new" => Id::New, "pin2" | "new2" => Id::Again, "lock" | "cur" => Id::Lock, _ => return None }) }
    fn key(self) -> &'static str { match self { Id::Name => "name", Id::Value => "value", Id::Desc => "desc", Id::Relock => "relock", Id::New => "new", Id::Again => "new2", Id::Lock => "lock" } }
}

enum Box_ { Line(Entity<w::InputState>), Area(Entity<w::TextareaState>), Value(Entity<Hidden>), Check(FocusHandle) }
struct Part { id: Id, label: SharedString, desc: SharedString, first: String, required: bool, at: Box_ }

pub struct Sheet {
    job: Job,
    parts: Vec<Part>,
    relock: bool,
    no: FocusHandle,
    trap: FocusHandle,
    alert: SharedString,
    /// A refusal under its field, until that changes.
    wrong: Option<(Id, SharedString)>,
    busy: bool,
    gone: bool,
    _subs: Vec<Subscription>,
}

thread_local! { static LAST: RefCell<WeakEntity<Sheet>> = RefCell::new(WeakEntity::new_invalid()); }
fn last(cx: &App) -> Option<Entity<Sheet>> { LAST.with(|l| l.borrow().upgrade()).filter(|s| !s.read(cx).gone) }
/// One of them is up.
pub fn is_open(cx: &App) -> bool { last(cx).is_some() }

pub fn open(job: Job, window: &mut Window, cx: &mut App) {
    let back = window.focused(cx);
    let sheet = cx.new(|cx| Sheet::new(job, window, cx));
    LAST.with(|l| *l.borrow_mut() = sheet.downgrade());
    lay(sheet.clone(), back, window, cx);
    sheet.update(cx, |s, cx| s.to_first(window, cx));
}

/// On the shared layer. Nothing closes one that works: a press outside puts it back.
fn lay(sheet: Entity<Sheet>, back: Option<FocusHandle>, window: &mut Window, cx: &mut App) {
    let (me, d) = (sheet.downgrade(), sheet.downgrade());
    w::modal_pinned(window, cx, T::FORM_W, sheet.into(), move |window, cx| {
        if let Some(s) = me.upgrade().filter(|s| s.read(cx).busy && crundi_shell::api(cx).is_some()) {
            let no = s.read(cx).no.clone();
            lay(s, back.clone(), window, cx);
            return window.focus(&no, cx);
        }
        let _ = me.update(cx, |s, _| s.gone = true);
        if let Some(b) = &back { window.focus(b, cx); }
        // An old lock that was accepted meanwhile is asked about now.
        cx.defer(lock::next);
    });
    w::modal_asks(cx, move |cx| d.upgrade().filter(|s| !s.read(cx).busy).map(|s| s.read(cx).dirty(cx)).unwrap_or_default());
}

/// It goes, and then what came of it is done.
fn close(s: WeakEntity<Sheet>, then: impl FnOnce(&mut Window, &mut App) + 'static, cx: &mut App) {
    cx.defer(move |cx| kit::with_window(cx, move |window, cx| {
        if s.update(cx, |s, _| { s.busy = false; !s.gone }).unwrap_or(false) { w::close_dialog(window, cx); }
        then(window, cx);
    }));
}
/// Signed out: a dialog for that server is no more.
pub fn shut(cx: &mut App) { if let Some(s) = last(cx) { close(s.downgrade(), |_, _| {}, cx); } }

impl Sheet {
    fn new(job: Job, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let mut s = Sheet { parts: vec![], relock: false, no: cx.focus_handle().tab_index(0).tab_stop(true), trap: cx.focus_handle(), alert: "".into(), wrong: None, busy: false, gone: false, _subs: vec![], job };
        match s.job.clone() {
            Job::Unlock { lock, .. } => s.line(Id::Lock, lock.label(), "", "", true, Some(lock), window, cx),
            Job::Add { pass } => {
                s.line(Id::Name, "Name", "", "AWS access key", true, None, window, cx);
                s.value("Value", "", true, window, cx);
                s.area("", window, cx);
                if pass { s.new_lock("Passphrase", window, cx); } else { s.line(Id::Lock, Lock::Pin.label(), "", "", true, Some(Lock::Pin), window, cx); s.desc(LOST); }
            }
            Job::Edit(x) => {
                s.line(Id::Name, "Name", &x.name, "", true, None, window, cx);
                s.value("New value", "Leave empty to keep it", false, window, cx);
                s.area(&x.desc, window, cx);
                let words = if x.lock == Lock::Pin { "Replace the 6-digit PIN with a passphrase" } else { "Change the passphrase" };
                s.parts.push(Part { id: Id::Relock, label: words.into(), desc: "".into(), first: String::new(), required: false, at: Box_::Check(cx.focus_handle().tab_index(0).tab_stop(true)) });
                s.new_lock("New passphrase", window, cx);
                s.line(Id::Lock, if x.lock == Lock::Pin { "Its PIN now" } else { "Its passphrase now" }, "", "", true, Some(x.lock), window, cx);
            }
            Job::Relock { .. } => s.new_lock("New passphrase", window, cx),
        }
        s
    }

    #[allow(clippy::too_many_arguments)]
    fn line(&mut self, id: Id, label: &'static str, first: &str, ph: &'static str, required: bool, lock: Option<Lock>, window: &mut Window, cx: &mut Context<Self>) {
        let v = first.to_string();
        let e = cx.new(|cx| { let s = w::InputState::new(window, cx).placeholder(ph).default_value(v); if lock.is_some() { w::secret_state(s) } else { s } });
        self._subs.push(cx.subscribe_in(&e, window, move |s: &mut Sheet, e, ev: &w::InputEvent, window, cx| match ev {
            w::InputEvent::PressEnter { .. } => s.answer(window, cx),
            w::InputEvent::Change => { if let Some(l) = lock { keep(e, l, window, cx); } s.changed(id, cx) }
            _ => {}
        }));
        self.parts.push(Part { id, label: label.into(), desc: "".into(), first: first.into(), required, at: Box_::Line(e) });
    }
    fn desc(&mut self, words: impl Into<SharedString>) { if let Some(p) = self.parts.last_mut() { p.desc = words.into(); } }
    fn new_lock(&mut self, label: &'static str, window: &mut Window, cx: &mut Context<Self>) {
        self.line(Id::New, label, "", "", true, Some(Lock::Pass), window, cx);
        self.desc(format!("{RULE}. {LOST}"));
        self.line(Id::Again, "The same again", "", "", true, Some(Lock::Pass), window, cx);
    }
    fn value(&mut self, label: &'static str, ph: &'static str, required: bool, window: &mut Window, cx: &mut Context<Self>) {
        let e = cx.new(|cx| Hidden::new(ph, window, cx));
        let state = e.read(cx).state.clone();
        self._subs.push(cx.subscribe(&state, |s: &mut Sheet, _, ev: &w::InputEvent, cx| if let w::InputEvent::Change = ev { s.changed(Id::Value, cx) }));
        self.parts.push(Part { id: Id::Value, label: label.into(), desc: "".into(), first: String::new(), required, at: Box_::Value(e) });
    }
    fn area(&mut self, first: &str, window: &mut Window, cx: &mut Context<Self>) {
        let v = first.to_string();
        let e = cx.new(|cx| w::TextareaState::new(window, cx).rows(2).default_value(v));
        self._subs.push(cx.subscribe(&e, |s: &mut Sheet, _, ev: &w::InputEvent, cx| if let w::InputEvent::Change = ev { s.changed(Id::Desc, cx) }));
        self.parts.push(Part { id: Id::Desc, label: "Description".into(), desc: SEARCHED.into(), first: first.into(), required: false, at: Box_::Area(e) });
    }

    fn part(&self, id: Id) -> Option<&Part> { self.parts.iter().find(|p| p.id == id) }
    fn text(&self, id: Id, cx: &App) -> String {
        match self.part(id).map(|p| &p.at) {
            Some(Box_::Line(e)) => e.read(cx).value().to_string(),
            Some(Box_::Area(e)) => e.read(cx).value().to_string(),
            Some(Box_::Value(e)) => e.read(cx).state.read(cx).value().to_string(),
            Some(Box_::Check(_)) => if self.relock { "true".into() } else { String::new() },
            None => String::new(),
        }
    }
    /// An edit asks for a new lock once it is to be changed, and for the one
    /// it has now once that or the value changes.
    fn on_show(&self, id: Id, cx: &App) -> bool {
        match (&self.job, id) {
            (Job::Edit(_), Id::New | Id::Again) => self.relock,
            (Job::Edit(_), Id::Lock) => self.relock || !self.text(Id::Value, cx).is_empty(),
            _ => true,
        }
    }
    fn why(&self, id: Id, cx: &App) -> SharedString {
        if let Some((_, why)) = self.wrong.as_ref().filter(|w| w.0 == id) { return why.clone(); }
        let v = if matches!(id, Id::New | Id::Again) { self.text(id, cx) } else { return "".into() };
        match id {
            _ if v.trim().is_empty() => "".into(),
            Id::New if !passphrase_ok(&v) => format!("{RULE}.").into(),
            Id::Again if v != self.text(Id::New, cx) => NOT_SAME.into(),
            _ => "".into(),
        }
    }
    /// The yes waits for what must be there, and for what will do.
    fn waits(&self, cx: &App) -> bool {
        self.parts.iter().filter(|p| self.on_show(p.id, cx)).any(|p| (p.required && self.text(p.id, cx).trim().is_empty()) || (matches!(p.id, Id::New | Id::Again) && !self.why(p.id, cx).is_empty()))
    }
    fn dirty(&self, cx: &App) -> w::Dirty {
        w::Dirty { changed: self.parts.iter().filter(|p| self.on_show(p.id, cx) && self.text(p.id, cx) != p.first).count(), of: self.parts.len() }
    }

    fn changed(&mut self, id: Id, cx: &mut Context<Self>) {
        // (A Change can be heard after the refusal it came before: the box says whether it is another word now.)
        if !self.busy && self.wrong.as_ref().is_some_and(|w| w.0 == id) { self.wrong = None; }
        cx.notify();
    }
    fn set_relock(&mut self, on: bool, cx: &mut Context<Self>) { if !self.busy { self.relock = on; cx.notify(); } }

    /// The keys to a field, what it holds chosen.
    fn to(&self, id: Id, window: &mut Window, cx: &mut Context<Self>) {
        match self.part(id).map(|p| &p.at) {
            Some(Box_::Line(e)) => e.update(cx, |e, cx| { e.focus(window, cx); e.select_all(window, cx); }),
            Some(Box_::Area(e)) => e.update(cx, |e, cx| e.focus(window, cx)),
            Some(Box_::Value(e)) => e.read(cx).state.clone().update(cx, |e, cx| e.focus(window, cx)),
            _ => {}
        }
    }
    fn to_first(&self, window: &mut Window, cx: &mut Context<Self>) { if let Some(p) = self.parts.first() { self.to(p.id, window, cx); } }

    fn refuse(&mut self, why: impl Into<SharedString>, id: Option<Id>, cx: &mut Context<Self>) {
        self.busy = false;
        match id { Some(id) => self.wrong = Some((id, why.into())), None => self.alert = why.into() }
        cx.notify();
        let me = cx.weak_entity();
        if let Some(id) = id { cx.defer(move |cx| kit::with_window(cx, |window, cx| { let _ = me.update(cx, |s, cx| if !s.gone { s.to(id, window, cx) }); })); }
    }

    /// Its button, or Enter.
    fn answer(&mut self, _: &mut Window, cx: &mut Context<Self>) {
        if self.busy || self.gone || self.waits(cx) { return; }
        // A PIN that is not whole is asked for in words.
        if let Job::Unlock { lock, .. } = &self.job { if let Err(ask) = lock.check(&self.text(Id::Lock, cx)) { return self.refuse(ask, Some(Id::Lock), cx); } }
        (self.alert, self.wrong) = ("".into(), None);
        let t = |id: Id| self.text(id, cx);
        let (typed, new) = (t(Id::Lock), t(Id::New));
        let body = match &self.job {
            Job::Unlock { id, .. } => json!({ "action": "reveal", "id": id, "pin": typed }),
            Job::Add { pass } => {
                if let (false, Err(ask)) = (*pass, Lock::Pin.check(&typed)) { return self.refuse(ask, Some(Id::Lock), cx); }
                json!({ "action": "add", "name": t(Id::Name).trim(), "description": t(Id::Desc), "value": t(Id::Value), "pin": if *pass { &new } else { &typed } })
            }
            Job::Edit(was) => match (Edit { was, name: &t(Id::Name), desc: &t(Id::Desc), value: &t(Id::Value), relock: self.relock, new: &new, lock: &typed }).send() {
                Send::Nothing => return close(cx.weak_entity(), |_, _| {}, cx),
                Send::Ask(ask) => return self.refuse(ask, Some(Id::Lock), cx),
                Send::Post(b) => b,
            },
            Job::Relock { id, old, .. } => json!({ "action": "edit", "id": id, "pin": old, "newPin": new }),
        };
        self.busy = true;
        cx.notify();
        let (me, job) = (cx.weak_entity(), self.job.clone());
        cx.defer(move |cx| store::post(cx, body, move |r, cx| said(me, job, typed, r, cx)));
    }
}

/// What the server said of it.
fn said(me: WeakEntity<Sheet>, job: Job, typed: String, r: Result<Value, String>, cx: &mut App) {
    let d = match r {
        Ok(d) => d,
        Err(why) => {
            let (id, else_) = match &job {
                Job::Unlock { .. } => (Some(Id::Lock), "That did not unlock it"),
                Job::Add { .. } => (None, "Could not add it."),
                Job::Edit(_) => (of_the_lock(&why).then_some(Id::Lock), "Could not save it."),
                Job::Relock { .. } => (None, "Could not update it."),
            };
            let why = if why.is_empty() { else_.to_string() } else { why };
            let _ = me.update(cx, |s, cx| { let id = id.filter(|id| s.on_show(*id, cx)); s.refuse(why, id, cx) });
            return;
        }
    };
    close(me, move |_, cx| match job {
        Job::Unlock { id, name, lock, copy } => {
            let value = kit::s(&d, "value");
            if copy { w::copy_text(value, "", cx); } else { store::show_value(&id, value, cx); }
            if kit::t(&d, "needsUpgrade") { lock::offer(&id, &name, lock, &typed, cx); }
        }
        Job::Add { .. } => { kit::ok(cx, "Secret added"); store::load(cx); }
        Job::Edit(x) => { kit::ok(cx, "Secret saved"); store::hide(&x.id, cx); store::load(cx); }
        Job::Relock { .. } => { kit::ok(cx, "Lock updated"); store::load(cx); }
    }, cx);
}

/// A PIN's field keeps digits, six at most.
pub fn keep(e: &Entity<w::InputState>, lock: Lock, window: &mut Window, cx: &mut App) {
    let t = e.read(cx).value().to_string();
    let k = crundi_core::secrets::typed(lock.key(), &t);
    if k != t { e.update(cx, |s, cx| s.set_value(k, window, cx)); }
}

// ─── How it looks ───

fn para(t: impl Into<SharedString>) -> Div { div().text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t2()).child(t.into()) }
fn small(t: impl Into<SharedString>) -> Div { div().text_size(T::TX_META).line_height(relative(1.45)).text_color(T::t3()).child(t.into()) }

/// Six dots that fill as a PIN is typed.
fn dots(n: usize) -> Div {
    div().flex().justify_center().gap(T::S_3).children((0..6).map(|i| div().flex_none().size(sizes::PIN_DOT).rounded_full().bg(if i < n { T::t1() } else { T::bg3() })))
}

impl Sheet {
    fn title(&self) -> String {
        match &self.job {
            Job::Unlock { copy, .. } => if *copy { "Copy the value".into() } else { "Show the value".into() },
            Job::Add { .. } => "Add a secret".into(),
            Job::Edit(_) => "Edit secret".into(),
            Job::Relock { name, .. } => format!("A new lock for {}", if name.is_empty() { "this secret" } else { name }),
        }
    }
    fn intro(&self) -> String {
        match &self.job {
            Job::Unlock { name, lock, .. } => format!("Enter the {} of {name}.", lock.word()),
            Job::Relock { lock: Lock::Pin, .. } => "It uses an old 6-digit PIN. Set a passphrase in its place.".into(),
            Job::Relock { .. } => "It uses an older, weaker lock. Set a passphrase to seal it again; it may be the same one.".into(),
            _ => String::new(),
        }
    }
    fn yes(&self) -> &'static str { match &self.job { Job::Unlock { copy: true, .. } => "Copy", Job::Unlock { .. } => "Show", Job::Add { .. } => "Add", Job::Edit(_) => "Save", Job::Relock { .. } => "Update" } }

    fn draw(&self, p: &Part, window: &Window, cx: &mut Context<Self>) -> AnyElement {
        let why = self.why(p.id, cx);
        let at = match &p.at {
            Box_::Check(keys) => return self.check(&p.label, keys, window, cx).into_any_element(),
            Box_::Line(e) if p.id == Id::Name => w::invalid(w::input(e).font_family(T::MONO_DS), !why.is_empty()).into_any_element(),
            Box_::Line(e) => w::invalid(w::secret_field(e), !why.is_empty()).into_any_element(),
            Box_::Area(e) => w::textarea(e).px(sizes::AREA_PX).py(sizes::AREA_PY).into_any_element(),
            Box_::Value(e) => e.clone().into_any_element(),
        };
        div().flex().flex_col().min_w_0().child(w::field_label(p.label.clone()).mb(T::S_2)).child(at)
            .when(!p.desc.is_empty(), |d| d.child(small(p.desc.clone()).mt(T::S_2)))
            .when(!why.is_empty(), |d| d.child(w::field_msg(p.id.key(), why))).into_any_element()
    }
    /// The whole row is the control: a press, or Space on it.
    fn check(&self, label: &SharedString, keys: &FocusHandle, window: &Window, cx: &mut Context<Self>) -> impl IntoElement {
        let on = self.relock;
        w::looks::key_focus(div().id("secret-form-relock"), keys, T::R_KEY, window).flex().items_center().gap(T::S_2).rounded(T::R_KEY).cursor_pointer()
            .role(Role::CheckBox).aria_label(label.clone()).aria_toggled(if on { Toggled::True } else { Toggled::False })
            .on_click(cx.listener(move |s, _, _, cx| s.set_relock(!on, cx)))
            .child(w::check("box", "", on, |_, _, _| {})).child(w::find::mark(label.clone())).child(div().min_w_0().text_size(T::TX_DESC).text_color(T::t2()).child(label.clone()))
    }
}

impl Render for Sheet {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("vault-form");
        let (title, intro, yes) = (self.title(), self.intro(), self.yes());
        let mut parts: Vec<AnyElement> = vec![];
        for p in &self.parts { if self.on_show(p.id, cx) { parts.push(self.draw(p, window, cx)); } }
        let pin = matches!(self.job, Job::Unlock { lock: Lock::Pin, .. }).then(|| dots(self.text(Id::Lock, cx).chars().count()));
        let ok = if self.busy { w::busy("secret-form-ok", yes, w::Kind::Primary, w::Ctl::Normal) } else {
            w::disabled(w::primary("secret-form-ok", yes), self.waits(cx)).on_click(cx.listener(|s, _, window, cx| s.answer(window, cx)))
        };
        let no = if matches!(self.job, Job::Relock { .. }) { "Not now" } else { "Cancel" };
        let foot = div().flex().flex_none().flex_wrap().justify_end().items_center().gap(T::S_2).pt(T::S_3).px(T::S_3)
            .child(w::disabled(w::button("secret-form-no", no), self.busy).track_focus(&self.no).on_click(|_, window, cx| window.defer(cx, w::modal_leave))).child(ok);
        // The title and the buttons stay in view; the fields between them scroll.
        div().id("secret-form").flex().flex_col().w_full().min_h_0().max_h_full().pt(T::S_3).px(T::S_2).pb(T::S_4)
            .child(div().flex_none().px(T::S_3).py(T::S_1).text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(w::find::mark(title.clone())).child(title))
            .child(div().id("secret-form-body").flex().flex_col().flex_1().min_h_0().overflow_y_scroll().gap(T::S_3).px(T::S_3).py(T::S_1)
                .when(!self.alert.is_empty(), |d| d.child(w::alert_line(self.alert.clone()))).when(!intro.is_empty(), |d| d.child(para(intro))).children(parts).children(pin))
            .child(foot).focus_trap("secret-form-trap", &self.trap)
    }
}

// ─── For the driver ───

/// The one that is up, or Null. Of a hidden box only whether something is in it.
pub fn props(cx: &App) -> Value {
    let Some(s) = last(cx) else { return Value::Null };
    let s = s.read(cx);
    let fields: Map<String, Value> = s.parts.iter().filter(|p| s.on_show(p.id, cx)).map(|p| {
        let v = s.text(p.id, cx);
        (p.id.key().to_string(), json!({ "label": p.label.to_string(), "why": s.why(p.id, cx).to_string(), "filled": !v.is_empty(), "text": matches!(p.id, Id::Name | Id::Desc).then_some(v) }))
    }).collect();
    json!({ "title": s.title(), "intro": s.intro(), "ok": s.yes(), "waits": s.waits(cx), "busy": s.busy, "alert": s.alert.to_string(), "relock": s.relock, "fields": fields })
}

/// Type into one of its fields (false: there is none such).
pub fn type_into(what: &str, v: &str, window: &mut Window, cx: &mut App) -> bool {
    let (Some(s), Some(id)) = (last(cx), Id::of(what)) else { return false };
    // An older server's Add has its PIN in the field a lock is typed in.
    let id = if s.read(cx).part(id).is_none() && id == Id::New { Id::Lock } else { id };
    let v = v.to_string();
    let at = match s.read(cx).part(id).map(|p| &p.at) {
        Some(Box_::Line(e)) => { let e = e.clone(); e.update(cx, |e, cx| e.set_value(v, window, cx)); true }
        Some(Box_::Area(e)) => { let e = e.clone(); e.update(cx, |e, cx| e.set_value(v, window, cx)); true }
        Some(Box_::Value(e)) => { let e = e.read(cx).state.clone(); e.update(cx, |e, cx| e.set_value(v, window, cx)); true }
        Some(Box_::Check(_)) => { s.update(cx, |s, cx| s.set_relock(v != "false", cx)); true }
        None => false,
    };
    s.update(cx, |s, cx| s.changed(id, cx));
    at
}

/// Its two buttons.
pub fn press(yes: bool, window: &mut Window, cx: &mut App) -> bool {
    let Some(s) = last(cx) else { return false };
    if yes { s.update(cx, |s, cx| s.answer(window, cx)); } else { w::modal_leave(window, cx); }
    true
}
