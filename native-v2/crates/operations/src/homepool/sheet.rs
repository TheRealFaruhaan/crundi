//! A form over the window with more in it than boxes of words: a select, a
//! number, checks, two fields side by side, a line that follows what is typed
//! (`CrundiDS.form`). Homepool's and Info's. Refused, it stays with what was
//! typed and says why; one that works is not closed by a press outside.
//!
//! Drawn here from the shared parts: `w::form` has fields of words alone.
//! 4a: it moves there once that one takes selects, numbers and checks.

use super::sizes;
use crate::services::kit;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::FocusTrapElement as _;
use serde_json::{json, Value};
use std::{cell::RefCell, collections::BTreeMap, rc::Rc};

/// What each field holds, by its name (checks: their ids with a line between).
pub(crate) type Values = BTreeMap<&'static str, String>;
/// An id and its words.
pub(crate) type Choice = (String, String);

pub(crate) enum Kind {
    Words { hint: &'static str },
    /// A whole number, from 1 or from 0.
    Number { min: f64, max: f64 },
    Select(Vec<Choice>),
    /// A list of its own that scrolls, so forty of them do not push the buttons away.
    Checks(Vec<Choice>),
    /// Words that follow what the others hold ("" for none).
    Line(fn(&Values) -> String),
}

pub(crate) struct Field {
    pub name: &'static str,
    label: &'static str,
    kind: Kind,
    value: String,
    desc: &'static str,
    /// What is wrong with it, as it is typed ("" when nothing is).
    check: Option<fn(&Values) -> String>,
    /// On one row with the field before it.
    beside: bool,
    /// OK waits until something is in it.
    required: bool,
}

impl Field {
    pub fn new(name: &'static str, label: &'static str, kind: Kind, value: impl Into<String>) -> Field { Field { name, label, kind, value: value.into(), desc: "", check: None, beside: false, required: false } }
    pub fn desc(mut self, d: &'static str) -> Self { self.desc = d; self }
    pub fn check(mut self, f: fn(&Values) -> String) -> Self { self.check = Some(f); self }
    pub fn beside(mut self) -> Self { self.beside = true; self }
    pub fn required(mut self) -> Self { self.required = true; self }
}

pub(crate) struct Opts { pub title: String, pub intro: &'static str, pub ok: &'static str, pub icon: Option<crundi_theme::IconName>, pub fields: Vec<Field>, /** Said over the fields from the start. */ pub alert: String }

/// What the form's answer gives back once it is there.
#[derive(Clone)]
pub(crate) struct Reply(WeakEntity<Sheet>);
impl Reply {
    /// It worked: the form closes, and then `then`.
    pub fn done(&self, cx: &mut App, then: impl FnOnce(&mut Window, &mut App) + 'static) {
        let s = self.0.clone();
        cx.defer(move |cx| kit::with_window(cx, move |window, cx| {
            if s.update(cx, |s, _| { s.busy = false; !s.gone }).unwrap_or(false) { w::close_dialog(window, cx); }
            window.defer(cx, then);
        }));
    }
    /// Refused: the reason over the fields.
    pub fn refused(&self, why: impl Into<SharedString>, cx: &mut App) { let _ = self.0.update(cx, |s, cx| { s.busy = false; s.alert = why.into(); cx.notify(); }); }
}
type Submit = Rc<dyn Fn(&Values, Reply, &mut Window, &mut App)>;

/// One field as it stands.
struct Item { f: Field, first: String, text: Option<Entity<w::InputState>>, at: FocusHandle }

pub(crate) struct Sheet { title: String, intro: &'static str, ok: &'static str, icon: Option<crundi_theme::IconName>, items: Vec<Item>, submit: Submit, alert: SharedString, busy: bool, gone: bool, no: FocusHandle, trap: FocusHandle, scroll: ScrollHandle, _subs: Vec<Subscription> }

thread_local! {
    /// The one that is open, for the driver and for a sign-out.
    static LAST: RefCell<WeakEntity<Sheet>> = RefCell::new(WeakEntity::new_invalid());
}
fn open_one(cx: &App) -> Option<Entity<Sheet>> { LAST.with(|l| l.borrow().upgrade()).filter(|s| !s.read(cx).gone) }

/// Open it; `submit` when OK is pressed and nothing in it is wrong.
pub(crate) fn open(o: Opts, submit: impl Fn(&Values, Reply, &mut Window, &mut App) + 'static, window: &mut Window, cx: &mut App) {
    let back = window.focused(cx);
    let sheet = cx.new(|cx| Sheet::new(o, Rc::new(submit), window, cx));
    LAST.with(|l| *l.borrow_mut() = sheet.downgrade());
    let (first, text) = { let s = sheet.read(cx); let i = s.items.iter().find(|i| !matches!(i.f.kind, Kind::Line(_))); (i.map(|i| i.text.as_ref().map_or_else(|| i.at.clone(), |e| e.focus_handle(cx))), i.and_then(|i| i.text.clone())) };
    lay(sheet, back, window, cx);
    if let Some(f) = first { window.focus(&f, cx); }
    // What it holds is chosen: a letter takes its place.
    if let Some(e) = text { e.update(cx, |e, cx| e.select_all(window, cx)); }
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
    w::modal_asks(cx, move |cx| d.upgrade().filter(|s| !s.read(cx).busy).map(|s| s.read(cx).dirty()).unwrap_or_default());
}

/// Signed out: a form for that server is no more.
pub(crate) fn shut(cx: &mut App) {
    if let Some(s) = open_one(cx) { Reply(s.downgrade()).done(cx, |_, _| {}); }
}

impl Sheet {
    fn new(o: Opts, submit: Submit, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let stop = || cx.focus_handle().tab_index(0).tab_stop(true);
        let (no, trap) = (stop(), stop().tab_stop(false));
        let mut subs = vec![];
        let items = o.fields.into_iter().map(|f| {
            let text = match &f.kind {
                Kind::Words { hint } => Some(cx.new(|cx| w::InputState::new(window, cx).placeholder(*hint).default_value(f.value.clone()))),
                Kind::Number { min, max } => Some(w::number_state(window, cx, &f.value, Some(*min), Some(*max), 1.)),
                _ => None,
            };
            if let Some(e) = &text {
                let name = f.name;
                subs.push(cx.subscribe_in(e, window, move |s: &mut Sheet, e, ev: &w::InputEvent, window, cx| match ev {
                    w::InputEvent::PressEnter { .. } => s.answer(window, cx),
                    w::InputEvent::Change => { let v = e.read(cx).value().to_string(); s.set(name, v, cx) }
                    _ => {}
                }));
            }
            Item { first: f.value.clone(), text, at: cx.focus_handle().tab_index(0).tab_stop(true), f }
        }).collect();
        Sheet { title: o.title, intro: o.intro, ok: o.ok, icon: o.icon, items, submit, alert: o.alert.into(), busy: false, gone: false, no, trap, scroll: ScrollHandle::new(), _subs: subs }
    }

    fn values(&self) -> Values { self.items.iter().filter(|i| !matches!(i.f.kind, Kind::Line(_))).map(|i| (i.f.name, i.f.value.clone())).collect() }
    fn dirty(&self) -> w::Dirty { w::Dirty { changed: self.items.iter().filter(|i| i.f.value != i.first).count(), of: self.items.len() } }
    fn why(&self, i: &Item, v: &Values) -> String {
        let t = i.f.value.trim();
        if let (Kind::Number { min, .. }, false) = (&i.f.kind, t.is_empty()) {
            match t.parse::<f64>() { Ok(n) if n.fract() != 0. => return "Enter a whole number".into(), Ok(n) if n < *min => return format!("At least {min}"), Err(_) => return "Enter a number".into(), _ => {} }
        }
        if t.is_empty() { return String::new(); }
        i.f.check.map(|f| f(v)).unwrap_or_default()
    }
    /// OK waits for what is needed, and for what is wrong to be put right.
    fn waits(&self) -> bool { let v = self.values(); self.items.iter().any(|i| i.f.required && i.f.value.trim().is_empty() || !self.why(i, &v).is_empty()) }
    fn set(&mut self, name: &str, v: String, cx: &mut Context<Self>) {
        if self.busy { return; }
        if let Some(i) = self.items.iter_mut().find(|i| i.f.name == name) && i.f.value != v { i.f.value = v; cx.notify(); }
    }
    fn flip(&mut self, name: &str, id: &str, cx: &mut Context<Self>) {
        let Some(i) = self.items.iter().find(|i| i.f.name == name) else { return };
        let mut on = picked(&i.f.value);
        if let Some(at) = on.iter().position(|x| x == id) { on.remove(at); } else { on.push(id.into()); }
        self.set(name, on.join("\n"), cx);
    }
    fn answer(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy || self.gone || self.waits() { return; }
        (self.alert, self.busy) = ("".into(), true);
        let (f, v, me) = (self.submit.clone(), self.values(), Reply(cx.weak_entity()));
        cx.notify();
        window.defer(cx, move |window, cx| f(&v, me, window, cx));
    }

    fn field(&self, n: usize, v: &Values, window: &Window, cx: &mut Context<Self>) -> Div {
        let i = &self.items[n];
        let (name, why) = (i.f.name, self.why(i, v));
        let bad = !why.is_empty();
        let body = match &i.f.kind {
            Kind::Line(f) => { let t = f(v); return div().when(!t.is_empty(), |d| d.child(small(t, T::t3()))); }
            Kind::Words { .. } => w::input(i.text.as_ref().unwrap()).disabled(self.busy).when(bad, |i| i.border_color(T::bad())).into_any_element(),
            Kind::Number { .. } => w::number_input(i.text.as_ref().unwrap()).disabled(self.busy).into_any_element(),
            Kind::Select(l) => {
                let me = cx.weak_entity();
                select(name, i.f.label, l, &i.f.value, self.busy, &i.at, move |v, _, cx| { let v = v.to_string(); let _ = me.update(cx, |s, cx| s.set(name, v, cx)); }, window).into_any_element()
            }
            Kind::Checks(l) => {
                let on = picked(&i.f.value);
                div().id(name).flex().flex_col().max_h(sizes::PICK_MAX_H).overflow_y_scroll().py(T::S_1).px(T::S_3).rounded(T::R_CTL).border_1().border_color(T::line_2()).role(Role::Group).aria_label(i.f.label)
                    .children(l.iter().enumerate().map(|(k, (id, words))| {
                        let (id2, on) = (id.clone(), on.contains(id));
                        div().flex().flex_none().items_center().h(T::H_CTL).child(w::find::mark(words.clone())).child(w::check((name, k), words.clone(), on, cx.listener(move |s, _: &bool, _, cx| s.flip(name, &id2, cx))))
                    })).into_any_element()
            }
        };
        div().flex().flex_col().min_w_0()
            // (The second of two on a row is named by the first.)
            .child(div().mb(T::S_2).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).when(i.f.beside, |d| d.invisible()).child(i.f.label)).child(body)
            .when(bad, |d| d.child(small(why, T::bad()).mt(T::S_2))).when(!i.f.desc.is_empty(), |d| d.child(small(i.f.desc, T::t3()).mt(T::S_2)))
    }
}

/// The ids of a list of checks that are on.
pub(crate) fn picked(v: &str) -> Vec<String> { v.lines().filter(|l| !l.is_empty()).map(String::from).collect() }

fn small(t: impl Into<SharedString>, c: Hsla) -> Div { div().text_size(T::TX_META).line_height(relative(1.45)).text_color(c).child(t.into()) }

/// The shared select, which Tab reaches here and the arrows choose in.
#[allow(clippy::too_many_arguments)]
pub(crate) fn select(id: &'static str, label: &'static str, list: &[Choice], on: &str, off: bool, at: &FocusHandle, pick: impl Fn(&str, &mut Window, &mut App) + 'static, window: &Window) -> Stateful<Div> {
    let ids: Rc<Vec<String>> = Rc::new(list.iter().map(|c| c.0.clone()).collect());
    let labels = list.iter().map(|c| c.1.clone().into()).collect();
    let on = ids.iter().position(|i| i == on).unwrap_or(0);
    let pick = Rc::new(pick);
    let (p, keys) = (pick.clone(), ids.clone());
    let list = w::dropdown_of(id, labels, on, off, true, move |i, window, cx| if let Some(v) = ids.get(i) { p(v, window, cx) });
    div().id((id, 1usize)).relative().w_full().rounded(T::R_CTL).role(Role::ComboBox).aria_label(label).when(!off, |d| d.track_focus(at)
        .on_key_down(move |e: &KeyDownEvent, window, cx| {
            let last = keys.len().saturating_sub(1);
            let to = match e.keystroke.key.as_str() { "down" => (on + 1).min(last), "up" => on.saturating_sub(1), "home" => 0, "end" => last, _ => return };
            cx.stop_propagation();
            pick(&keys[to], window, cx);
        }))
        .when(w::looks::key_focused(at, window), |d| d.child(ring())).child(list)
}

/// The focus ring round a control with a fill, 2 out.
fn ring() -> Div { let o = -sizes::RING; div().absolute().top(o).left(o).right(o).bottom(o).rounded(T::R_CTL + sizes::RING).border_2().border_color(T::accent()) }

impl Render for Sheet {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("homepool-sheet");
        let v = self.values();
        let mut parts: Vec<Div> = vec![];
        if !self.intro.is_empty() { parts.push(div().text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t2()).child(self.intro)); }
        let mut n = 0;
        while n < self.items.len() {
            let one = self.field(n, &v, window, cx);
            n += 1;
            if self.items.get(n).is_some_and(|i| i.f.beside) {
                parts.push(div().flex().items_start().gap(T::S_2).child(one.flex_none().w(sizes::LASTS_W)).child(self.field(n, &v, window, cx).flex_1()));
                n += 1;
            } else { parts.push(one); }
        }
        let ok = if self.busy { w::busy("sheet-ok", self.ok, w::Kind::Primary, w::Ctl::Normal) } else {
            w::disabled(w::primary("sheet-ok", self.ok).when_some(self.icon.clone(), |b, i| b.icon(gpui_component::Icon::new(i))), self.waits()).on_click(cx.listener(|s, _, window, cx| s.answer(window, cx)))
        };
        let foot = div().flex().flex_none().flex_wrap().justify_end().items_center().gap(T::S_2).pt(T::S_3).px(T::S_3)
            .child(w::disabled(w::button("sheet-no", "Cancel"), self.busy).track_focus(&self.no).on_click(|_, window, cx| window.defer(cx, w::modal_leave))).child(ok);
        // The title and the buttons stay in view; the fields between them scroll.
        div().id("sheet").flex().flex_col().w_full().min_h_0().max_h_full().pt(T::S_3).px(T::S_2).pb(T::S_4)
            .on_key_down(cx.listener(|s, e: &KeyDownEvent, window, cx| if e.keystroke.key == "enter" { cx.stop_propagation(); s.answer(window, cx) }))
            .child(div().flex_none().px(T::S_3).py(T::S_1).text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child(w::find::mark(self.title.clone())).child(self.title.clone()))
            .child(div().id("sheet-body").track_scroll(&self.scroll).flex().flex_col().flex_1().min_h_0().overflow_y_scroll().gap(T::S_3).px(T::S_3).py(T::S_1)
                .when(!self.alert.is_empty(), |d| d.child(w::alert_line(self.alert.clone()))).children(parts))
            .child(foot).focus_trap("sheet-trap", &self.trap)
    }
}

// ─── For the driver ───

/// The one that is open, or Null.
pub(crate) fn props(cx: &App) -> Value {
    let Some(s) = open_one(cx) else { return Value::Null };
    let s = s.read(cx);
    let v = s.values();
    let of = |f: &dyn Fn(&Item) -> Option<String>| s.items.iter().filter_map(|i| Some((i.f.name.to_string(), json!(f(i)?)))).collect::<serde_json::Map<String, Value>>();
    json!({ "title": s.title, "ok": s.ok, "busy": s.busy, "waits": s.waits(), "alert": s.alert.to_string(), "values": v, "errors": of(&|i| Some(s.why(i, &v)).filter(|w| !w.is_empty())),
        "choices": of(&|i| match &i.f.kind { Kind::Select(l) | Kind::Checks(l) => Some(l.iter().map(|c| c.1.clone()).collect::<Vec<_>>().join(", ")), _ => None }),
        "lines": of(&|i| match &i.f.kind { Kind::Line(f) => Some(f(&v)), _ => None }) })
}

/// Put `v` in one of its fields; "ok" and "cancel" press its buttons. False: none is open, or it has no such field.
pub(crate) fn drive(what: &str, v: &str, window: &mut Window, cx: &mut App) -> bool {
    let Some(s) = open_one(cx) else { return false };
    match what {
        "ok" => s.update(cx, |s, cx| s.answer(window, cx)),
        "cancel" => w::modal_leave(window, cx),
        _ => {
            let Some((name, text)) = s.read(cx).items.iter().find(|i| i.f.name == what).map(|i| (i.f.name, i.text.clone())) else { return false };
            let v = v.to_string();
            if let Some(e) = text { let v = v.clone(); e.update(cx, |e, cx| e.set_value(v, window, cx)); }
            s.update(cx, |s, cx| s.set(name, v, cx));
        }
    }
    true
}
