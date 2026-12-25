//! A small form over a page of Settings, where `w::form` is not enough: hidden
//! boxes (a key, a password) with a rule that is said as it is typed, and more
//! than words above the fields (an address to copy, a link). Refused, it stays
//! with what was typed and says why.
//!
//! 4a: it goes once `w::form` takes such fields.

use super::kit::{link, with_window};
use crundi_theme::T;
use crundi_widgets::{self as w, form::FormField, InputEvent, InputState};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::FocusTrapElement as _;
use serde_json::{json, Map, Value};
use std::{cell::RefCell, rc::Rc};

#[derive(Clone)]
pub struct Field { pub f: FormField, secret: bool, check: fn(&str) -> &'static str }
impl Field {
    pub fn text(f: FormField) -> Self { Field { f, secret: false, check: |_| "" } }
    /// A hidden box, with an eye at its end.
    pub fn secret(f: FormField) -> Self { Field { secret: true, ..Self::text(f) } }
    /// What is wrong with it as typed ("" for nothing).
    pub fn check(mut self, f: fn(&str) -> &'static str) -> Self { self.check = f; self }
}

/// What stands above the fields, under one another.
#[derive(Clone)]
pub enum Above { Words(SharedString), Small(SharedString), Address { text: SharedString, copy: bool }, Link(SharedString, String) }

#[derive(Clone, Default)]
pub struct Form { pub title: SharedString, pub above: Vec<Above>, pub fields: Vec<Field>, pub ok: &'static str }

pub type Values = Vec<(String, String)>;
/// A field's words.
pub fn of(v: &Values, k: &str) -> String { v.iter().find(|x| x.0 == k).map(|x| x.1.clone()).unwrap_or_default() }

#[derive(Clone)]
pub struct Reply(WeakEntity<Sheet>);
impl Reply {
    pub fn done(&self, cx: &mut App) { close(self.0.clone(), cx) }
    pub fn refused(&self, why: impl Into<SharedString>, cx: &mut App) { let _ = self.0.update(cx, |s, cx| { s.busy = false; s.alert = why.into(); cx.notify(); }); }
}

struct Sheet {
    form: Form,
    at: Vec<Entity<InputState>>,
    submit: Rc<dyn Fn(Values, Reply, &mut App)>,
    no: FocusHandle,
    trap: FocusHandle,
    alert: SharedString,
    busy: bool,
    gone: bool,
    _subs: Vec<Subscription>,
}

thread_local! { static LAST: RefCell<WeakEntity<Sheet>> = RefCell::new(WeakEntity::new_invalid()); }
fn last() -> Option<Entity<Sheet>> { LAST.with(|l| l.borrow().upgrade()) }

/// Open it: `submit` with its values, the dialog busy until the reply says
/// done (it closes) or why not (it stays).
pub fn open(form: Form, submit: impl Fn(Values, Reply, &mut App) + 'static, window: &mut Window, cx: &mut App) {
    let back = window.focused(cx);
    let sheet = cx.new(|cx| Sheet::new(form, Rc::new(submit), window, cx));
    LAST.with(|l| *l.borrow_mut() = sheet.downgrade());
    let first = sheet.read(cx).at.first().cloned();
    lay(sheet, back, window, cx);
    if let Some(e) = first { e.update(cx, |e, cx| { e.focus(window, cx); e.select_all(window, cx); }); }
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
    });
    w::modal_asks(cx, move |cx| d.upgrade().filter(|s| !s.read(cx).busy).map(|s| s.read(cx).changed(cx)).unwrap_or_default());
}

fn close(s: WeakEntity<Sheet>, cx: &mut App) {
    cx.defer(move |cx| with_window(cx, move |window, cx| if s.update(cx, |s, _| { s.busy = false; !s.gone }).unwrap_or(false) { w::close_dialog(window, cx); }));
}

/// Signed out: a form for that server is no more.
pub fn shut(cx: &mut App) { if let Some(s) = last() { close(s.downgrade(), cx); } }

impl Sheet {
    fn new(form: Form, submit: Rc<dyn Fn(Values, Reply, &mut App)>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let at: Vec<_> = form.fields.iter().map(|f| cx.new(|cx| {
            let s = InputState::new(window, cx).placeholder(f.f.placeholder.clone()).default_value(f.f.value.clone());
            if f.secret { w::secret_state(s) } else { s }
        })).collect();
        let subs = at.iter().map(|e| cx.subscribe(e, |s: &mut Sheet, _, e: &InputEvent, cx| match e {
            InputEvent::PressEnter { .. } => s.answer(cx),
            InputEvent::Change => cx.notify(),
            _ => {}
        })).collect();
        Sheet { at, form, submit, no: cx.focus_handle().tab_index(0).tab_stop(true), trap: cx.focus_handle(), alert: "".into(), busy: false, gone: false, _subs: subs }
    }
    fn values(&self, cx: &App) -> Values { self.form.fields.iter().zip(&self.at).map(|(f, e)| (f.f.name.clone(), e.read(cx).value().to_string())).collect() }
    fn why(&self, i: usize, cx: &App) -> &'static str { let v = self.at[i].read(cx).value(); if v.trim().is_empty() { "" } else { (self.form.fields[i].check)(&v) } }
    /// The yes waits for what must be there, and for what will do.
    fn waits(&self, cx: &App) -> bool { self.form.fields.iter().enumerate().any(|(i, f)| (f.f.required && self.at[i].read(cx).value().trim().is_empty()) || !self.why(i, cx).is_empty()) }
    fn changed(&self, cx: &App) -> w::Dirty { w::Dirty { changed: self.form.fields.iter().zip(&self.at).filter(|(f, e)| e.read(cx).value().as_ref() != f.f.value).count(), of: self.at.len() } }
    fn answer(&mut self, cx: &mut Context<Self>) {
        if self.busy || self.gone || self.waits(cx) { return; }
        (self.busy, self.alert) = (true, "".into());
        cx.notify();
        let (f, v, me) = (self.submit.clone(), self.values(cx), Reply(cx.weak_entity()));
        cx.defer(move |cx| f(v, me, cx));
    }
}

fn para(t: SharedString) -> Div { div().text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t2()).child(t) }
fn small(t: impl Into<SharedString>) -> Div { div().text_size(T::TX_META).line_height(relative(1.45)).text_color(T::t3()).child(t.into()) }

impl Render for Sheet {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-form");
        let above = self.form.above.iter().enumerate().map(|(i, a)| match a.clone() {
            Above::Words(t) => para(t).into_any_element(),
            Above::Small(t) => super::kit::words(t).into_any_element(),
            Above::Address { text, copy } => { let r = w::kv_row("Address", text); w::list_card().block(w::kv(("settings-form-kv", i), [if copy { r.copy() } else { r }])).into_any_element() }
            Above::Link(t, url) => link(("settings-form-link", i), t, url).into_any_element(),
        });
        let fields = self.form.fields.iter().enumerate().map(|(i, f)| {
            let (e, why) = (&self.at[i], self.why(i, cx));
            let look = |b: Input_| w::invalid(b.when(f.f.mono, |b| b.font_family(T::MONO_DS)), !why.is_empty());
            div().flex().flex_col().min_w_0().child(w::field_label(f.f.label.clone()).mb(T::S_2)).child(look(if f.secret { w::secret_field(e) } else { w::input(e) }))
                .map(|d| if !why.is_empty() { d.child(w::field_msg(("settings-form-why", i), why)) } else if f.f.desc.is_empty() { d } else { d.child(small(f.f.desc.clone()).mt(T::S_2)) })
        }).collect::<Vec<_>>();
        let ok = if self.busy { w::busy("settings-form-ok", self.form.ok, w::Kind::Primary, w::Ctl::Normal) } else {
            w::disabled(w::primary("settings-form-ok", self.form.ok), self.waits(cx)).on_click(cx.listener(|s, _, _, cx| s.answer(cx)))
        };
        let foot = div().flex().flex_none().flex_wrap().justify_end().items_center().gap(T::S_2).pt(T::S_3).px(T::S_3)
            .child(w::disabled(w::button("settings-form-no", "Cancel"), self.busy).track_focus(&self.no).on_click(|_, window, cx| window.defer(cx, w::modal_leave))).child(ok);
        // The title and the buttons stay in view; what is between them scrolls.
        div().id("settings-form").flex().flex_col().w_full().min_h_0().max_h_full().pt(T::S_3).px(T::S_2).pb(T::S_4)
            .child(div().flex_none().px(T::S_3).py(T::S_1).text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(w::find::mark(self.form.title.clone())).child(self.form.title.clone()))
            .child(div().id("settings-form-body").flex().flex_col().flex_1().min_h_0().overflow_y_scroll().gap(T::S_3).px(T::S_3).py(T::S_1)
                .when(!self.alert.is_empty(), |d| d.child(w::alert_line(self.alert.clone()))).children(above).children(fields))
            .child(foot).focus_trap("settings-form-trap", &self.trap)
    }
}
type Input_ = w::InFocus<gpui_component::input::Input>;

// ─── For the driver ───

/// The one that is open, or Null. (Of a hidden box only that something is in it.)
pub fn props(cx: &App) -> Value {
    let Some(s) = last().filter(|s| !s.read(cx).gone) else { return Value::Null };
    let s = s.read(cx);
    json!({ "title": s.form.title.to_string(), "ok": s.form.ok, "busy": s.busy, "waits": s.waits(cx), "alert": s.alert.to_string(),
        "above": s.form.above.iter().map(|a| match a { Above::Words(t) | Above::Small(t) | Above::Address { text: t, .. } | Above::Link(t, _) => t.to_string() }).collect::<Vec<_>>(),
        "fields": s.values(cx).into_iter().enumerate().map(|(i, (k, v))| (k, json!({ "text": if s.form.fields[i].secret { "\u{2022}".repeat(v.chars().count().min(3)) } else { v }, "why": s.why(i, cx) }))).collect::<Map<_, _>>() })
}

/// Type into one of its boxes (false: none such).
pub fn type_into(name: &str, v: &str, window: &mut Window, cx: &mut App) -> bool {
    let Some(s) = last().filter(|s| !s.read(cx).gone) else { return false };
    let Some(e) = ({ let s = s.read(cx); s.form.fields.iter().position(|f| f.f.name == name).map(|i| s.at[i].clone()) }) else { return false };
    let v = v.to_string();
    e.update(cx, |e, cx| e.set_value(v, window, cx));
    s.update(cx, |_, cx| cx.notify());
    true
}

pub fn is_open(cx: &App) -> bool { last().is_some_and(|s| !s.read(cx).gone) }

/// "form-ok" and "form-cancel" press its buttons.
pub fn press(ok: bool, window: &mut Window, cx: &mut App) -> bool {
    let Some(s) = last().filter(|s| !s.read(cx).gone) else { return false };
    if ok { s.update(cx, |s, cx| s.answer(cx)); } else { w::modal_leave(window, cx); }
    true
}
