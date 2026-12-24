//! A form over the window with what the shared one (`w::form`) has no fields
//! for: a hidden one, digits, a text of many lines, a select, a list to choose
//! one of. As that one: it starts in its first field, waits for what is
//! required and right, is busy while the server is asked, and refused it stays
//! with what was typed and says why.
//!
//! 4a: it goes once `w::form` takes these fields.

use super::kit::{self, words};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::FocusTrapElement as _;
use serde_json::{json, Value};
use std::{cell::RefCell, collections::HashMap, rc::Rc};

pub enum Kind {
    Text,
    /// Hidden, with the eye.
    Secret,
    /// Hidden, digits alone, at most so many.
    Digits(usize),
    /// So many lines.
    Area(usize),
    Pick(Vec<(String, SharedString)>),
    /// (value, words, a line under them)
    Radio(Vec<(String, SharedString, SharedString)>),
}

type Check = Rc<dyn Fn(&str) -> String>;

pub struct Field { name: &'static str, kind: Kind, label: SharedString, value: String, hint: SharedString, desc: SharedString, mono: bool, required: bool, check: Option<Check> }

impl Field {
    pub fn new(name: &'static str, kind: Kind, label: impl Into<SharedString>, value: impl Into<String>) -> Self {
        Field { name, kind, label: label.into(), value: value.into(), hint: "".into(), desc: "".into(), mono: false, required: false, check: None }
    }
    pub fn hint(mut self, t: impl Into<SharedString>) -> Self { self.hint = t.into(); self }
    pub fn desc(mut self, t: impl Into<SharedString>) -> Self { self.desc = t.into(); self }
    pub fn mono(mut self) -> Self { self.mono = true; self }
    pub fn required(mut self) -> Self { self.required = true; self }
    /// What is wrong with it as typed ("" for nothing). Asked only when there is something.
    pub fn check(mut self, f: impl Fn(&str) -> String + 'static) -> Self { self.check = Some(Rc::new(f)); self }
}

pub struct Spec { pub title: SharedString, pub intro: SharedString, pub fields: Vec<Field>, pub ok: &'static str, pub icon: Option<w::IconName>, pub danger: bool, pub wide: bool }
impl Default for Spec { fn default() -> Self { Spec { title: "".into(), intro: "".into(), fields: vec![], ok: "Save", icon: None, danger: false, wide: false } } }

/// What was filled in, by the fields' names.
pub type Vals = HashMap<&'static str, String>;

/// What the work with it came to.
#[derive(Clone)]
pub struct Reply(WeakEntity<Sheet>);
impl Reply {
    pub fn done(&self, cx: &mut App) {
        let s = self.0.clone();
        cx.defer(move |cx| kit::with_window(cx, move |window, cx| if s.update(cx, |s, _| { s.busy = false; !s.gone }).unwrap_or(false) { w::close_dialog(window, cx); }));
    }
    pub fn refused(&self, why: impl Into<SharedString>, cx: &mut App) {
        let _ = self.0.update(cx, |s, cx| { s.busy = false; s.alert = why.into(); cx.notify(); });
    }
}

enum Box_ { Line(Entity<w::InputState>), Area(Entity<w::TextareaState>), Choice(String, FocusHandle) }

struct Part { f: Field, b: Box_ }

pub struct Sheet {
    title: SharedString, intro: SharedString, ok: &'static str, icon: Option<w::IconName>, danger: bool,
    parts: Vec<Part>,
    submit: Rc<dyn Fn(Vals, Reply, &mut App)>,
    alert: SharedString, busy: bool, gone: bool,
    no: FocusHandle, trap: FocusHandle,
    _subs: Vec<Subscription>,
}

thread_local! {
    /// The one that is open, for the driver.
    static LAST: RefCell<WeakEntity<Sheet>> = RefCell::new(WeakEntity::new_invalid());
}

/// Open it. `submit` gets what was filled in; its `Reply` closes it or says why not.
pub fn open(spec: Spec, submit: impl Fn(Vals, Reply, &mut App) + 'static, window: &mut Window, cx: &mut App) {
    let back = window.focused(cx);
    let width = if spec.wide { T::FORM_W_WIDE } else { T::FORM_W };
    let sheet = cx.new(|cx| Sheet::new(spec, Rc::new(submit), window, cx));
    LAST.with(|l| *l.borrow_mut() = sheet.downgrade());
    let first = sheet.read(cx).parts.first().map(|p| p.at(cx));
    lay(sheet.clone(), width, back, window, cx);
    if let Some(f) = first { window.focus(&f, cx); }
    if let Some(Part { b: Box_::Line(e), .. }) = sheet.read(cx).parts.first() { let e = e.clone(); e.update(cx, |e, cx| e.select_all(window, cx)); }
}

/// On the shared layer. Nothing closes one that works: a press outside puts it back.
fn lay(sheet: Entity<Sheet>, width: Pixels, back: Option<FocusHandle>, window: &mut Window, cx: &mut App) {
    let (me, d) = (sheet.downgrade(), sheet.downgrade());
    w::modal_pinned(window, cx, width, sheet.into(), move |window, cx| {
        if let Some(s) = me.upgrade().filter(|s| s.read(cx).busy && crundi_shell::api(cx).is_some()) {
            let no = s.read(cx).no.clone();
            lay(s, width, back.clone(), window, cx);
            return window.focus(&no, cx);
        }
        let _ = me.update(cx, |s, _| s.gone = true);
        if let Some(b) = &back { window.focus(b, cx); }
    });
    w::modal_asks(cx, move |cx| d.upgrade().filter(|s| !s.read(cx).busy).map(|s| s.read(cx).dirty(cx)).unwrap_or_default());
}

/// Signed out: a form for that server is no more, and what was typed in it goes with it.
pub fn shut(cx: &mut App) { Reply(LAST.with(|l| l.borrow().clone())).done(cx); }

impl Part {
    fn text(&self, cx: &App) -> String { match &self.b { Box_::Line(e) => e.read(cx).value().to_string(), Box_::Area(e) => e.read(cx).value().to_string(), Box_::Choice(v, _) => v.clone() } }
    fn at(&self, cx: &App) -> FocusHandle { match &self.b { Box_::Line(e) => e.focus_handle(cx), Box_::Area(e) => e.focus_handle(cx), Box_::Choice(_, f) => f.clone() } }
    fn why(&self, cx: &App) -> String { let v = self.text(cx); if v.trim().is_empty() { String::new() } else { self.f.check.as_ref().map(|c| c(&v)).unwrap_or_default() } }
    fn hidden(&self) -> bool { matches!(self.f.kind, Kind::Secret | Kind::Digits(_)) }
}

impl Sheet {
    fn new(spec: Spec, submit: Rc<dyn Fn(Vals, Reply, &mut App)>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let mut subs = vec![];
        let parts = spec.fields.into_iter().map(|f| {
            let b = match &f.kind {
                Kind::Area(rows) => {
                    let e = cx.new(|cx| { let mut s = w::TextareaState::new(window, cx).rows(*rows).placeholder(f.hint.clone()); s.set_value(f.value.clone(), window, cx); s });
                    subs.push(cx.subscribe_in(&e, window, |s: &mut Sheet, _, e: &w::InputEvent, window, cx| match e {
                        w::InputEvent::PressEnter { secondary: true, .. } => s.answer(window, cx),
                        w::InputEvent::Change => cx.notify(),
                        _ => {}
                    }));
                    Box_::Area(e)
                }
                Kind::Pick(_) | Kind::Radio(_) => Box_::Choice(f.value.clone(), cx.focus_handle().tab_index(0).tab_stop(true)),
                kind => {
                    let (digits, hidden) = match kind { Kind::Digits(n) => (Some(*n), true), Kind::Secret => (None, true), _ => (None, false) };
                    let e = cx.new(|cx| {
                        let s = w::InputState::new(window, cx).placeholder(f.hint.clone()).default_value(f.value.clone());
                        let s = if hidden { w::secret_state(s) } else { s };
                        match digits { Some(n) => s.validate(move |v, _| v.chars().count() <= n && v.chars().all(|c| c.is_ascii_digit())), None => s }
                    });
                    subs.push(cx.subscribe_in(&e, window, |s: &mut Sheet, _, e: &w::InputEvent, window, cx| match e {
                        w::InputEvent::PressEnter { .. } => s.answer(window, cx),
                        w::InputEvent::Change => cx.notify(),
                        _ => {}
                    }));
                    Box_::Line(e)
                }
            };
            Part { f, b }
        }).collect();
        let stop = || cx.focus_handle().tab_index(0).tab_stop(true);
        Sheet { title: spec.title, intro: spec.intro, ok: spec.ok, icon: spec.icon, danger: spec.danger, parts, submit, alert: "".into(), busy: false, gone: false, no: stop(), trap: stop().tab_stop(false), _subs: subs }
    }
    /// The yes waits for what is required, and for what is right.
    fn waits(&self, cx: &App) -> bool { self.parts.iter().any(|p| (p.f.required && p.text(cx).trim().is_empty()) || !p.why(cx).is_empty()) }
    fn dirty(&self, cx: &App) -> w::Dirty { w::Dirty { changed: self.parts.iter().filter(|p| p.text(cx) != p.f.value).count(), of: self.parts.len() } }
    fn set(&mut self, i: usize, v: String, cx: &mut Context<Self>) {
        if self.busy { return; }
        if let Some(Part { b: Box_::Choice(now, _), .. }) = self.parts.get_mut(i) { *now = v; cx.notify(); }
    }
    fn answer(&mut self, _: &mut Window, cx: &mut Context<Self>) {
        if self.busy || self.gone || self.waits(cx) { return; }
        (self.alert, self.busy) = ("".into(), true);
        let vals = self.parts.iter().map(|p| (p.f.name, p.text(cx))).collect();
        let (submit, me) = (self.submit.clone(), Reply(cx.weak_entity()));
        cx.notify();
        cx.defer(move |cx| submit(vals, me, cx));
    }

    /// What the arrows do in a select or a list: to the choice so many further.
    fn keys(i: usize, values: Vec<String>, cx: &Context<Self>) -> impl Fn(&KeyDownEvent, &mut Window, &mut App) + 'static {
        cx.listener(move |s: &mut Sheet, e: &KeyDownEvent, window, cx| {
            let on = s.parts.get(i).and_then(|p| if let Box_::Choice(v, _) = &p.b { values.iter().position(|x| x == v) } else { None }).unwrap_or(0);
            let to = match e.keystroke.key.as_str() { "down" | "right" => (on + 1).min(values.len().saturating_sub(1)), "up" | "left" => on.saturating_sub(1), "home" => 0, "end" => values.len().saturating_sub(1), "enter" => { cx.stop_propagation(); return s.answer(window, cx) } _ => return };
            cx.stop_propagation();
            if let Some(v) = values.get(to) { s.set(i, v.clone(), cx); }
        })
    }

    fn field(&self, i: usize, p: &Part, window: &Window, cx: &mut Context<Self>) -> Div {
        let why = p.why(cx);
        let mono = p.f.mono;
        let body = match (&p.b, &p.f.kind) {
            (Box_::Line(e), _) if p.hidden() => w::invalid(w::secret_field(e), !why.is_empty()).into_any_element(),
            (Box_::Line(e), _) => w::invalid(w::input(e), !why.is_empty()).when(mono, |i| i.font_family(T::MONO_DS)).into_any_element(),
            (Box_::Area(e), _) => w::invalid(w::textarea(e), !why.is_empty()).when(mono, |i| i.font_family(T::MONO_DS)).into_any_element(),
            (Box_::Choice(now, at), Kind::Pick(opts)) => {
                let on = opts.iter().position(|o| o.0 == *now).unwrap_or(0);
                let values: Vec<String> = opts.iter().map(|o| o.0.clone()).collect();
                let (me, v2) = (cx.weak_entity(), values.clone());
                let list = w::dropdown_of(ElementId::Name(format!("sheet-{}", p.f.name).into()), opts.iter().map(|o| o.1.clone()).collect(), on, self.busy, true, move |n, _, cx| if let Some(v) = v2.get(n) { let _ = me.update(cx, |s, cx| s.set(i, v.clone(), cx)); });
                div().id(("sheet-pick", i)).relative().role(Role::ComboBox).aria_label(p.f.label.clone()).track_focus(at).on_key_down(Self::keys(i, values, cx))
                    .when(w::looks::key_focused(at, window), |d| d.child(w::looks::ring_box(T::R_CTL))).child(list).into_any_element()
            }
            (Box_::Choice(now, at), Kind::Radio(opts)) => {
                let keyed = w::looks::key_focused(at, window);
                div().id(("sheet-radio", i)).flex().flex_col().gap(T::S_2).role(Role::RadioGroup).aria_label(if p.f.label.is_empty() { self.title.clone() } else { p.f.label.clone() }).track_focus(at)
                    .on_key_down(Self::keys(i, opts.iter().map(|o| o.0.clone()).collect(), cx))
                    .children(opts.iter().enumerate().map(|(n, (v, label, desc))| {
                        let (on, v) = (v == now, v.clone());
                        div().id(("sheet-choice", n)).relative().min_w_0().flex().flex_col().gap(T::S_05).py(T::S_2).px(T::S_3).rounded(T::R_CTL).border_1().cursor_pointer().role(Role::RadioButton).aria_label(label.clone()).aria_selected(on)
                            .border_color(if on { T::accent() } else { T::line_2() }).bg(if on { T::bg3() } else { T::bg2() }).hover(|d| d.bg(T::bg3()))
                            .on_click(cx.listener(move |s, _, _, cx| s.set(i, v.clone(), cx)))
                            .when(keyed && on, |d| d.child(w::looks::ring_box(T::R_CTL)))
                            .child(w::find::mark(label.clone())).child(div().text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1()).child(label.clone()))
                            .when(!desc.is_empty(), |d| d.child(div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2()).line_clamp(2).text_ellipsis().child(desc.clone())))
                    })).into_any_element()
            }
            _ => div().into_any_element(),
        };
        let small = |t: SharedString, c: Hsla| div().mt(T::S_2).text_size(T::TX_META).line_height(relative(T::LH)).text_color(c).child(t);
        div().flex().flex_none().flex_col().min_w_0()
            .when(!p.f.label.is_empty(), |d| d.child(div().mb(T::S_2).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2()).child(p.f.label.clone())))
            .child(body)
            .when(!p.f.desc.is_empty(), |d| d.child(small(p.f.desc.clone(), T::t3())))
            .when(!why.is_empty(), |d| d.child(small(why.into(), T::bad())))
    }
}

impl Render for Sheet {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-form");
        let fields: Vec<Div> = self.parts.iter().enumerate().map(|(i, p)| self.field(i, p, window, cx)).collect();
        let kind = if self.danger { w::Kind::Danger } else { w::Kind::Primary };
        let ok = if self.busy { w::busy("sheet-ok", self.ok, kind, w::Ctl::Normal) } else {
            w::disabled(w::sized(w::look(gpui_component::button::Button::new("sheet-ok"), kind), Some(self.ok.into()), self.icon.clone(), false, w::Ctl::Normal), self.waits(cx)).on_click(cx.listener(|s, _, window, cx| s.answer(window, cx)))
        };
        let foot = div().flex().flex_none().flex_wrap().justify_end().items_center().gap(T::S_2).pt(T::S_3).px(T::S_3)
            .child(w::disabled(w::button("sheet-no", "Cancel"), self.busy).track_focus(&self.no).on_click(|_, window, cx| window.defer(cx, w::modal_leave))).child(ok);
        // The title and the buttons stay in view; the fields between them scroll.
        div().id("sheet").flex().flex_col().w_full().min_h_0().max_h_full().pt(T::S_3).px(T::S_2).pb(T::S_4)
            .child(div().flex_none().px(T::S_3).py(T::S_1).text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(w::find::mark(self.title.clone())).child(self.title.clone()))
            .child(div().id("sheet-body").flex().flex_col().flex_1().min_h_0().overflow_y_scroll().gap(T::S_3).px(T::S_3).py(T::S_1)
                .when(!self.alert.is_empty(), |d| d.child(w::alert_line(self.alert.clone()))).when(!self.intro.is_empty(), |d| d.child(words(self.intro.clone()))).children(fields))
            .child(foot).focus_trap("sheet-trap", &self.trap)
    }
}

// ─── For the driver ───

fn last(cx: &App) -> Option<Entity<Sheet>> { LAST.with(|l| l.borrow().upgrade()).filter(|s| !s.read(cx).gone) }

/// The one that is open, or Null. A hidden field says only whether it holds something.
pub fn state(cx: &App) -> Value {
    let Some(s) = last(cx) else { return Value::Null };
    let s = s.read(cx);
    json!({ "title": s.title.to_string(), "ok": s.ok, "busy": s.busy, "waits": s.waits(cx), "alert": s.alert.to_string(),
        "fields": s.parts.iter().map(|p| (p.f.name.to_string(), if p.hidden() { json!(!p.text(cx).is_empty()) } else { json!(p.text(cx)) })).collect::<serde_json::Map<_, _>>(),
        "errors": s.parts.iter().map(|p| (p.f.name.to_string(), p.why(cx))).filter(|e| !e.1.is_empty()).map(|(k, v)| (k, json!(v))).collect::<serde_json::Map<_, _>>() })
}

/// Put `v` in one of its fields; "ok" and "cancel" press its buttons. False: none is open, or no such field.
pub fn drive(name: &str, v: &str, window: &mut Window, cx: &mut App) -> bool {
    let Some(s) = last(cx) else { return false };
    match name {
        "ok" => s.update(cx, |s, cx| s.answer(window, cx)),
        "cancel" => w::modal_leave(window, cx),
        _ => {
            let Some(i) = s.read(cx).parts.iter().position(|p| p.f.name == name) else { return false };
            let v = v.to_string();
            match &s.read(cx).parts[i].b {
                Box_::Line(e) => { let e = e.clone(); e.update(cx, |e, cx| e.set_value(v, window, cx)); }
                Box_::Area(e) => { let e = e.clone(); e.update(cx, |e, cx| e.set_value(v, window, cx)); }
                Box_::Choice(..) => s.update(cx, |s, cx| s.set(i, v, cx)),
            }
            s.update(cx, |_, cx| cx.notify());
        }
    }
    true
}
