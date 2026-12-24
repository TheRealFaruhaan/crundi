//! What is typed in a form of the factories: a text box per field, made the
//! first time it is drawn, by the field's name. A value may be put in before
//! that (a draft, a driver); it is what `text` gives from then on.

use crundi_widgets as w;
use gpui::*;
use std::collections::HashMap;

/// A view with such boxes.
pub trait Typed: Sized + 'static {
    fn boxes(&mut self) -> &mut Boxes;
    /// The person typed in the box `key`.
    fn typed(&mut self, key: &str, cx: &mut Context<Self>);
    /// Enter in a box of one line.
    fn entered(&mut self, _key: &str, _window: &mut Window, _cx: &mut Context<Self>) {}
}

#[derive(Clone)]
enum Box_ { Line(Entity<w::InputState>), Area(Entity<w::TextareaState>) }

#[derive(Default)]
pub struct Boxes {
    made: HashMap<String, (Box_, Subscription)>,
    want: HashMap<String, String>,
    /// The box that gets the keys at the next draw.
    focus: Option<String>,
}

impl Boxes {
    pub fn text(&self, key: &str, cx: &App) -> String {
        if let Some(t) = self.want.get(key) { return t.clone(); }
        match self.made.get(key).map(|m| &m.0) { Some(Box_::Line(e)) => e.read(cx).value().to_string(), Some(Box_::Area(e)) => e.read(cx).value().to_string(), None => String::new() }
    }
    /// Another text in the box, not typed by the person.
    pub fn put(&mut self, key: &str, text: impl Into<String>, cx: &App) {
        let text = text.into();
        if self.text(key, cx) != text { self.want.insert(key.to_string(), text); }
    }
    /// The keys go there at the next draw.
    pub fn focus(&mut self, key: &str) { self.focus = Some(key.to_string()); }
    /// The box is let go, with what is in it.
    pub fn forget(&mut self, key: &str) { self.made.remove(key); self.want.remove(key); }
}

/// The box of one line `key`; `make` gives it its hint.
pub fn line<V: Typed>(v: &mut V, key: &str, make: impl FnOnce(w::InputState) -> w::InputState, window: &mut Window, cx: &mut Context<V>) -> Entity<w::InputState> {
    let e = match v.boxes().made.get(key) {
        Some((Box_::Line(e), _)) => e.clone(),
        _ => {
            let e = cx.new(|cx| make(w::InputState::new(window, cx)));
            let k = key.to_string();
            let sub = cx.subscribe_in(&e, window, move |v: &mut V, _, ev: &w::InputEvent, window, cx| match ev {
                w::InputEvent::Change => { v.typed(&k, cx); cx.notify(); }
                w::InputEvent::PressEnter { .. } => v.entered(&k, window, cx),
                _ => {}
            });
            v.boxes().made.insert(key.to_string(), (Box_::Line(e.clone()), sub));
            e
        }
    };
    if let Some(t) = v.boxes().want.remove(key) { e.update(cx, |e, cx| e.set_value(t, window, cx)); }
    if v.boxes().focus.as_deref() == Some(key) { v.boxes().focus = None; let f = e.focus_handle(cx); window.defer(cx, move |window, cx| window.focus(&f, cx)); }
    e
}

/// The box of several lines `key`, `rows` high and growing with its text.
pub fn area<V: Typed>(v: &mut V, key: &str, rows: usize, hint: &str, window: &mut Window, cx: &mut Context<V>) -> Entity<w::TextareaState> {
    let e = match v.boxes().made.get(key) {
        Some((Box_::Area(e), _)) => e.clone(),
        _ => {
            let hint = SharedString::from(hint.to_string());
            let e = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(rows, super::super::sizes::ROWS_MAX).placeholder(hint));
            let k = key.to_string();
            let sub = cx.subscribe_in(&e, window, move |v: &mut V, _, ev: &w::InputEvent, _, cx| if matches!(ev, w::InputEvent::Change) { v.typed(&k, cx); cx.notify(); });
            v.boxes().made.insert(key.to_string(), (Box_::Area(e.clone()), sub));
            e
        }
    };
    if let Some(t) = v.boxes().want.remove(key) { e.update(cx, |e, cx| e.set_value(t, window, cx)); }
    if v.boxes().focus.as_deref() == Some(key) { v.boxes().focus = None; let f = e.focus_handle(cx); window.defer(cx, move |window, cx| window.focus(&f, cx)); }
    e
}
