//! The form fields the web takes from the browser (F83): `<input
//! type="number">` (`number_state` / `number_input`), `type="date"`,
//! `type="time"` and `type="datetime-local"` (`date_state` / `date_input`,
//! `time_state` / `time_input`, `datetime_state`), the web's wrapping
//! option buttons (`.sm-seg` / `.sm-segb`: `option_buttons`) and a
//! read-only box whose text is selected whole on a click (the web's
//! `<input readonly onclick="this.select()">` for a URL or a secret:
//! `ReadOnly` / `readonly_box`). Values go in and out as the web's strings
//! ("12", "2026-11-20", "09:00", "2026-11-20T09:00"), so an area needs no
//! date types of its own.

use chrono::{NaiveDate, NaiveDateTime, NaiveTime};
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::input::{InputEvent, InputState, NumberInput};
use gpui_component::date_picker::{DatePickerState, DateTime};
use crundi_core::when::WhenKind;
use gpui_component::time_field::{TimeFieldState, TimePrecision};
use gpui_component::Sizable as _;

pub use gpui_component::date_picker::DatePickerEvent;
pub use gpui_component::time_field::TimeFieldEvent;

// ─── Numbers ───

/// A number box's state: `value` ("" for none), its `min` / `max` (None:
/// unbounded) and `step` (the arrows and ↑ / ↓).
pub fn number_state(window: &mut Window, cx: &mut App, value: &str, min: Option<f64>, max: Option<f64>, step: f64) -> Entity<InputState> {
    let v = value.to_string();
    cx.new(|cx| {
        let mut s = InputState::new(window, cx).step(step).default_value(v);
        if let Some(m) = min { s = s.min(m); }
        if let Some(m) = max { s = s.max(m); }
        s
    })
}

/// The number box (the web's `<input type="number">`: typed, or stepped
/// with its arrows and ↑ / ↓). Its height and text are the text box's.
pub fn number_input(state: &Entity<InputState>) -> crate::InFocus<NumberInput> {
    use gpui_component::FocusableExt as _;
    crate::in_focus(NumberInput::new(state).focus_ring(false).with_size(gpui_component::Size::Size(T::INPUT_TEXT)).h(T::INPUT_H).bg(T::bg2()), state)
}

/// A number box's value (None when empty or not a number).
pub fn number_value(state: &Entity<InputState>, cx: &App) -> Option<f64> { state.read(cx).value().trim().parse().ok() }

// ─── Dates and times ───

fn parse_date(v: &str) -> Option<NaiveDate> { NaiveDate::parse_from_str(v.trim(), "%Y-%m-%d").ok() }
fn parse_time(v: &str) -> Option<NaiveTime> {
    let v = v.trim();
    NaiveTime::parse_from_str(v, "%H:%M").or_else(|_| NaiveTime::parse_from_str(v, "%H:%M:%S")).ok()
}

/// A date box's state (the web's `type="date"`), from "YYYY-MM-DD" ("" for none).
pub fn date_state(window: &mut Window, cx: &mut App, value: &str) -> Entity<DatePickerState> {
    let d = parse_date(value);
    cx.new(|cx| {
        let mut s = DatePickerState::new(window, cx).date_format("%Y-%m-%d");
        if let Some(d) = d { s.set_date(d, window, cx); }
        s
    })
}

/// A date-and-time box's state (the web's `type="datetime-local"`), from
/// "YYYY-MM-DDTHH:MM" ("" for none).
pub fn datetime_state(window: &mut Window, cx: &mut App, value: &str) -> Entity<DatePickerState> {
    let v = NaiveDateTime::parse_from_str(value.trim(), "%Y-%m-%dT%H:%M").ok();
    cx.new(|cx| {
        let mut s = DatePickerState::new(window, cx).date_format("%Y-%m-%d").time_precision(TimePrecision::Minute);
        if let Some(v) = v { s.set_date_time(v, window, cx); }
        s
    })
}

/// The date box: DS's picker (when.rs) over the state, which keeps the
/// value (`date_value`, `set_date`); as wide as its parent.
pub fn date_input(state: &Entity<DatePickerState>) -> impl IntoElement { StateBox::Date(state.clone(), WhenKind::Date) }

/// The date-and-time box (a `datetime_state`): the picker with its time.
pub fn datetime_input(state: &Entity<DatePickerState>) -> impl IntoElement { StateBox::Date(state.clone(), WhenKind::DateTime) }

/// A picker over a kit state that keeps its value.
#[derive(IntoElement)]
enum StateBox { Date(Entity<DatePickerState>, WhenKind), Time(Entity<TimeFieldState>) }

impl RenderOnce for StateBox {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        match self {
            StateBox::Date(st, kind) => {
                let v = if kind == WhenKind::DateTime { datetime_value(&st, cx) } else { date_value(&st, cx) };
                let id = ElementId::from(("date-input", st.entity_id()));
                crate::when::when(id, kind, &v, crate::when::WhenOpts { optional: true, ..Default::default() }, move |v, window, cx| {
                    if kind == WhenKind::DateTime {
                        let t = NaiveDateTime::parse_from_str(&v, "%Y-%m-%dT%H:%M").ok();
                        st.update(cx, |s, cx| match t { Some(t) => s.set_date_time(t, window, cx), None => s.set_date(gpui_component::calendar::Date::Single(None), window, cx) });
                    } else { set_date(&st, &v, window, cx); }
                }).full()
            }
            StateBox::Time(st) => {
                let v = time_value(&st, cx);
                let id = ElementId::from(("time-input", st.entity_id()));
                crate::when::when(id, WhenKind::Time, &v, crate::when::WhenOpts::default(), move |v, window, cx| set_time(&st, &v, window, cx)).full()
            }
        }
    }
}

/// A date box's value: "YYYY-MM-DD" ("" for none).
pub fn date_value(state: &Entity<DatePickerState>, cx: &App) -> String {
    match state.read(cx).date_time() { DateTime::Single(Some(v)) => v.format("%Y-%m-%d").to_string(), _ => String::new() }
}

/// A date-and-time box's value: "YYYY-MM-DDTHH:MM" ("" for none).
pub fn datetime_value(state: &Entity<DatePickerState>, cx: &App) -> String {
    match state.read(cx).date_time() { DateTime::Single(Some(v)) => v.format("%Y-%m-%dT%H:%M").to_string(), _ => String::new() }
}

/// A time box's state (the web's `type="time"`), from "HH:MM" (none: 00:00).
pub fn time_state(window: &mut Window, cx: &mut App, value: &str) -> Entity<TimeFieldState> {
    let t = parse_time(value);
    cx.new(|cx| {
        let mut s = TimeFieldState::new(window, cx).precision(TimePrecision::Minute);
        if let Some(t) = t { s.set_time(t, window, cx); }
        s
    })
}

/// The time box: DS's picker (when.rs) for a time, over the state.
pub fn time_input(state: &Entity<TimeFieldState>) -> impl IntoElement { StateBox::Time(state.clone()) }

/// Put a date in a date box ("YYYY-MM-DD"; "" or a date that does not
/// read empties it).
pub fn set_date(state: &Entity<DatePickerState>, value: &str, window: &mut Window, cx: &mut App) {
    let d = parse_date(value);
    if date_value(state, cx) == d.map(|d| d.format("%Y-%m-%d").to_string()).unwrap_or_default() { return; }
    state.update(cx, |s, cx| match d {
        Some(d) => s.set_date(d, window, cx),
        None => s.set_date(gpui_component::calendar::Date::Single(None), window, cx),
    });
}

/// Put a time in a time box ("HH:MM"; one that does not read leaves it).
pub fn set_time(state: &Entity<TimeFieldState>, value: &str, window: &mut Window, cx: &mut App) {
    let Some(t) = parse_time(value) else { return };
    if time_value(state, cx) == t.format("%H:%M").to_string() { return; }
    state.update(cx, |s, cx| s.set_time(t, window, cx));
}

/// A time box's value: "HH:MM".
pub fn time_value(state: &Entity<TimeFieldState>, cx: &App) -> String { state.read(cx).time().format("%H:%M").to_string() }

// ─── Option buttons ───

/// The web's wrapping option buttons (`.sm-seg` of `.sm-segb`: one on, in
/// the accent; they wrap onto the next line when the row is too narrow).
/// `options`: (value, label); `on`: the value that is on; `off`: the whole
/// row disabled (`.sm-segb[disabled]`).
pub fn option_buttons(id: impl Into<SharedString>, options: &[(&str, &str)], on: &str, off: bool, pick: impl Fn(&str, &mut Window, &mut App) + 'static) -> Div {
    // Retired: drawn as the segmented control's items, wrapping (seg.rs).
    let id: SharedString = id.into();
    let pick = std::rc::Rc::new(pick);
    let mut d = div().flex().flex_wrap().gap(T::S_05).p(T::S_05).rounded(T::R_CTL).bg(T::bg0()).border_1().border_color(T::line())
        .when(off, |d| d.opacity(T::O_OFF));
    for (i, (value, label)) in options.iter().enumerate() {
        let v = value.to_string();
        let p = pick.clone();
        d = d.child(crate::seg::look(div().id(ElementId::NamedInteger(id.clone(), i as u64)), *value == on)
            .when(!off, |d| d.cursor_pointer().on_click(move |_, window, cx| p(&v, window, cx)))
            .child(label.to_string()));
    }
    d
}

// ─── A read-only box ───

/// A read-only text box whose text is selected whole on a click (the web's
/// `readonly onclick="this.select()"`): typing into it changes nothing.
pub struct ReadOnly { state: Entity<InputState>, value: SharedString, _sub: Subscription }

impl ReadOnly {
    pub fn new(window: &mut Window, cx: &mut Context<Self>, value: impl Into<SharedString>) -> Self {
        let value: SharedString = value.into();
        let v = value.clone();
        let state = cx.new(|cx| InputState::new(window, cx).default_value(v));
        let sub = cx.subscribe_in(&state, window, |me: &mut ReadOnly, st, e: &InputEvent, window, cx| {
            if matches!(e, InputEvent::Change) && st.read(cx).value() != me.value {
                let v = me.value.clone();
                st.update(cx, |s, cx| s.set_value(v, window, cx));
            }
        });
        ReadOnly { state, value, _sub: sub }
    }

    /// Show another value.
    pub fn set(&mut self, value: impl Into<SharedString>, window: &mut Window, cx: &mut Context<Self>) {
        let v: SharedString = value.into();
        if v == self.value { return; }
        self.value = v.clone();
        self.state.update(cx, |s, cx| s.set_value(v, window, cx));
        cx.notify();
    }

    pub fn value(&self) -> &SharedString { &self.value }
}

impl Render for ReadOnly {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let st = self.state.clone();
        div().w_full().on_mouse_up(MouseButton::Left, move |_, window, cx| st.update(cx, |s, cx| s.select_all(window, cx)))
            .child(crate::input(&self.state).font_family(T::MONO))
    }
}

/// A read-only box (make it once with `cx.new(|cx| ReadOnly::new(window, cx, value))`).
pub fn readonly_box(e: &Entity<ReadOnly>) -> AnyView { e.clone().into() }

