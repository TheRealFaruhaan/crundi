//! The side panel's text boxes: their words, which are typed here and are the model's after every key; the "/" menu
//! of the skills under one. One set for each factory opened, of one selection at a time (`Fields::scope`).

use super::sizes as z;
use super::with;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::{cell::Cell, collections::HashMap, rc::Rc};

type Tidy = Rc<dyn Fn(&str) -> String>;

#[derive(Clone)]
enum Box_ { Line(Entity<w::InputState>), Area(Entity<w::TextareaState>) }
impl Box_ {
    fn text(&self, cx: &App) -> String { match self { Box_::Line(e) => e.read(cx).value().to_string(), Box_::Area(e) => e.read(cx).value().to_string() } }
    fn focused(&self, window: &Window, cx: &App) -> bool { match self { Box_::Line(e) => e.read(cx).focus_handle(cx).is_focused(window), Box_::Area(e) => e.read(cx).focus_handle(cx).is_focused(window) } }
    fn set(&self, v: String, window: &mut Window, cx: &mut App) { match self { Box_::Line(e) => e.update(cx, |s, cx| s.set_value(v, window, cx)), Box_::Area(e) => e.update(cx, |s, cx| s.set_value(v, window, cx)) } }
    fn focus(&self, window: &mut Window, cx: &mut App) { match self { Box_::Line(e) => e.update(cx, |s, cx| s.focus(window, cx)), Box_::Area(e) => e.update(cx, |s, cx| s.focus(window, cx)) } }
}

/// `synced`: the text the box and the model last agreed on. `seen`: the model's value when last drawn.
struct Field { b: Box_, synced: String, seen: String, hint: String, _sub: Subscription }

/// What drawing keeps between two draws. It never notifies: what of it shows (the "/" menu) is in the side's part.
#[derive(Default)]
pub(super) struct Fields {
    scope: String,
    all: HashMap<String, Field>,
    tidy: HashMap<String, Tidy>,
    /// The skills "/" offers (name, description).
    known: super::Shared<Vec<(String, String)>>,
    pub slash: Option<Slash>,
    /// A box that asked for the keys on its first draw.
    wants: Option<String>,
    /// Reports to: where its keys are, and whether it was pressed (the panel it opens takes them on).
    pub reports: Option<FocusHandle>,
    pub jumped: bool,
    /// A dry run is on: every box is read only, its words whole (side_view sets it each draw).
    pub held: bool,
}

/// The "/" menu: under which box, where the query starts (a byte offset), the skills it offers and the one the keys are on.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Slash { pub key: String, pub start: usize, pub items: Vec<(String, String)>, pub at: usize }

/// How a box looks.
#[derive(Clone, Copy, Default)]
pub(super) struct Look { pub mono: bool, pub off: bool, pub slash: bool }
pub(super) const PLAIN: Look = Look { mono: false, off: false, slash: false };
pub(super) const MONO: Look = Look { mono: true, ..PLAIN };
pub(super) const SKILLS: Look = Look { slash: true, ..PLAIN };

/// The boxes, from a handler.
pub(super) fn of<R>(cx: &mut App, f: impl FnOnce(&mut Fields) -> R) -> R {
    let e = super::area::handles(cx).edit.read(cx).fields.clone();
    e.update(cx, |p, _| f(p))
}

impl Fields {
    /// The boxes of another selection are let go: the same key stands for another value there.
    pub fn scope(&mut self, scope: &str, known: super::Shared<Vec<(String, String)>>) {
        self.known = known;
        if self.scope == scope { return; }
        self.scope = scope.to_string();
        self.all.clear();
        self.tidy.clear();
        self.slash = None;
    }
    /// The next box drawn for `key` takes the keys.
    pub fn want(&mut self, key: &str) { self.wants = Some(key.to_string()); }
}

/// The text of a box is the model's from now on.
fn fire(key: &str, v: String, cx: &mut App) {
    of(cx, |p| if let Some(x) = p.all.get_mut(key) { x.synced = v.clone(); });
    super::set(key, &v, cx);
}

/// A one-line box for `key`, showing `value` (the model's) unless typed over.
pub(super) fn line(p: &mut Fields, key: &str, value: &str, placeholder: &str, look: Look, window: &mut Window, cx: &mut App) -> AnyElement {
    let have = p.all.get(key).and_then(|x| match &x.b { Box_::Line(e) => Some(e.clone()), _ => None });
    let e = match have {
        Some(e) => e,
        None => {
            let ph = placeholder.to_string();
            let e = cx.new(|cx| { let mut s = w::InputState::new(window, cx).placeholder(ph); s.set_value(value.to_string(), window, cx); s });
            let k = key.to_string();
            let sub = window.subscribe(&e, cx, move |st, ev: &w::InputEvent, window, cx| match ev {
                w::InputEvent::Change => { let v = st.read(cx).value().to_string(); fire(&k, v, cx); }
                w::InputEvent::Blur => { tidy_up(&k, window, cx); super::side::left(&k, cx); }
                w::InputEvent::PressEnter { .. } => super::side::left(&k, cx),
                _ => {}
            });
            p.all.insert(key.to_string(), Field { b: Box_::Line(e.clone()), synced: value.to_string(), seen: value.to_string(), hint: placeholder.to_string(), _sub: sub });
            e
        }
    };
    sync(p, key, value, window, cx);
    if p.wants.as_deref() == Some(key) { p.wants = None; let e = e.clone(); window.defer(cx, move |window, cx| e.update(cx, |s, cx| s.focus(window, cx))); }
    // ("As the person: Office PC".)
    if let Some(x) = p.all.get_mut(key).filter(|x| x.hint != placeholder) { x.hint = placeholder.to_string(); e.update(cx, |s, cx| s.set_placeholder(placeholder.to_string(), window, cx)); }
    div().w_full().when(look.mono, |d| d.font_family(T::MONO_DS)).child(w::input(&e).disabled(look.off || p.held)).into_any_element()
}

/// A box of several lines, `rows` high at least and as high as its words up to 12. `look.slash`: "/" offers the skills
/// (fields.jsx SkillText): those that start with what follows the slash, eight at most; the arrows move, Enter or Tab
/// picks, Esc closes; a press picks too.
#[allow(clippy::too_many_arguments)]
pub(super) fn area(p: &mut Fields, key: &str, value: &str, placeholder: &str, rows: usize, look: Look, window: &mut Window, cx: &mut App) -> AnyElement {
    let have = p.all.get(key).and_then(|x| match &x.b { Box_::Area(e) => Some(e.clone()), _ => None });
    let e = match have {
        Some(e) => e,
        None => {
            let (ph, rows, slash) = (placeholder.to_string(), rows.max(1), look.slash);
            let e = cx.new(|cx| { let mut s = w::TextareaState::new(window, cx).auto_grow(rows, rows.max(12)).placeholder(ph); s.set_value(value.to_string(), window, cx); s });
            let k = key.to_string();
            let sub = window.subscribe(&e, cx, move |st, ev: &w::InputEvent, window, cx| match ev {
                w::InputEvent::Change => { let v = st.read(cx).value().to_string(); fire(&k, v, cx); if slash { look_for(&k, cx); } }
                w::InputEvent::Focus if slash => look_for(&k, cx),
                w::InputEvent::Blur => {
                    tidy_up(&k, window, cx);
                    // A press on a row picks before the box loses the keys: closed a moment later (the web's 150 ms).
                    if slash { let k = k.clone(); super::after(cx, 150, move |cx| close_slash(&k, cx)); }
                }
                _ => {}
            });
            p.all.insert(key.to_string(), Field { b: Box_::Area(e.clone()), synced: value.to_string(), seen: value.to_string(), hint: placeholder.to_string(), _sub: sub });
            e
        }
    };
    sync(p, key, value, window, cx);
    let off = look.off || p.held;
    e.update(cx, |s, cx| s.set_disabled(off, cx));
    let menu = p.slash.clone().filter(|m| m.key == key && !off);
    use gpui_component::input::{Enter, Escape, IndentInline, MoveDown, MoveUp};
    let k = key.to_string();
    let (k1, k2, k3, k4, k5) = (k.clone(), k.clone(), k.clone(), k.clone(), k.clone());
    let mut d = div().w_full().relative().when(look.mono, |d| d.font_family(T::MONO_DS))
        // The menu takes its keys first (before the box's own), only while open.
        .when(menu.is_some(), |d| d
            .capture_action(move |_: &MoveDown, _, cx| { slash_move(&k1, 1, cx); cx.stop_propagation(); })
            .capture_action(move |_: &MoveUp, _, cx| { slash_move(&k2, -1, cx); cx.stop_propagation(); })
            .capture_action(move |_: &Enter, window, cx| { slash_pick(&k3, None, window, cx); cx.stop_propagation(); })
            .capture_action(move |_: &IndentInline, window, cx| { slash_pick(&k4, None, window, cx); cx.stop_propagation(); })
            .capture_action(move |_: &Escape, _, cx| { close_slash(&k5, cx); cx.stop_propagation(); }))
        .child(w::textarea(&e).px(z::AREA_PAD.0).py(z::AREA_PAD.1)).child(again(key, window, cx));
    if let Some(m) = menu {
        let mut panel = w::menu_panel("ed-slash").min_w(z::SLASH_W);
        for (i, (name, desc)) in m.items.iter().enumerate() {
            let (k, name2) = (k.clone(), name.clone());
            panel = panel.child(w::list_row(("ed-slash-item", i), IconName::BookOpen, format!("/{name}"), desc.clone(), "", i == m.at)
                // Picked on the press, before the box hears it lose the keys.
                .on_mouse_down(MouseButton::Left, move |_, window, cx| { cx.stop_propagation(); slash_pick(&k, Some(&name2), window, cx); }));
        }
        d = d.child(div().w_full().h(px(0.)).child(deferred(anchored().snap_to_window_with_margin(T::S_2).child(div().pt(T::S_05).child(panel))).with_priority(2)));
    }
    d.into_any_element()
}

/// The box learns how wide it is only while it is painted, and counts its lines by that width; its own word that it
/// grew is not heard then, and it stood one line short until something else was drawn. So: a new width draws the panel
/// once more, after the frame.
fn again(key: &str, window: &mut Window, cx: &mut App) -> impl IntoElement {
    let was = window.use_keyed_state(ElementId::from((SharedString::from(format!("{key}:width")), 0usize)), cx, |_, _| Rc::new(Cell::new(px(0.)))).read(cx).clone();
    let view = window.current_view();
    canvas(move |b, _, cx| if was.replace(b.size.width) != b.size.width { cx.defer(move |cx| cx.notify(view)); }, |_, _, _, _| {}).absolute().top_0().left_0().size_full()
}

/// The box's text and caret (a byte offset).
fn text_and_caret(key: &str, cx: &mut App) -> Option<(Entity<w::TextareaState>, String, usize)> {
    let e = of(cx, |p| p.all.get(key).and_then(|x| match &x.b { Box_::Area(e) => Some(e.clone()), _ => None }))?;
    let (v, c) = { let st = e.read(cx); (st.value().to_string(), st.cursor()) };
    Some((e, v, c))
}

/// What is typed before the caret opens, follows or closes the menu.
fn look_for(key: &str, cx: &mut App) {
    let Some((_, v, caret)) = text_and_caret(key, cx) else { return };
    let known = with(cx, |e| e.known.clone());
    let found = slash_query(&v, caret).and_then(|(start, q)| {
        let items: Vec<(String, String)> = known.iter().filter(|s| s.0.starts_with(&q)).take(8).cloned().collect();
        (!items.is_empty()).then_some((start, items))
    });
    let changed = of(cx, |p| {
        let was = p.slash.clone();
        p.slash = match found {
            Some((start, items)) => Some(Slash { key: key.to_string(), start, items, at: 0 }),
            None => was.clone().filter(|m| m.key != key),
        };
        was != p.slash
    });
    if changed { crate::factories::publish(cx); }
}

/// The query of a "/skill" being typed before the caret: (where it starts, what it is so far).
/// The web's /(^|[\s(\[{,;"'`])\/([a-z0-9:-]*)$/.
fn slash_query(text: &str, caret: usize) -> Option<(usize, String)> {
    let before = text.get(..caret.min(text.len()))?;
    let slash = before.rfind('/')?;
    let q = &before[slash + 1..];
    if !q.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == ':' || c == '-') { return None; }
    before[..slash].chars().next_back().is_none_or(|c| c.is_whitespace() || "([{,;\"'`".contains(c)).then(|| (slash + 1, q.to_string()))
}

/// /skill-name mentions in a text (src/factory-skills.js findMentions).
pub(super) fn find_mentions(text: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    let mut from = 0;
    while let Some(at) = text[from..].find('/').map(|i| from + i) {
        let before = text[..at].chars().next_back();
        let end = text[at + 1..].find(|c: char| !(c.is_ascii_lowercase() || c.is_ascii_digit() || c == ':' || c == '-')).map_or(text.len(), |i| at + 1 + i);
        let (name, next) = (text[at + 1..end].trim_end_matches(['-', ':']), text[end..].chars().next());
        if before.is_none_or(|c| c.is_whitespace() || "([{,;\"'`".contains(c)) && name.starts_with(|c: char| c.is_ascii_alphanumeric()) && next.is_none_or(|c| c != '/' && !c.is_alphanumeric()) && !out.iter().any(|x| x == name) { out.push(name.to_string()); }
        from = end.max(at + 1);
    }
    out
}

fn close_slash(key: &str, cx: &mut App) {
    if of(cx, |p| { let open = p.slash.as_ref().is_some_and(|m| m.key == key); if open { p.slash = None; } open }) { crate::factories::publish(cx); }
}

fn slash_move(key: &str, by: i32, cx: &mut App) {
    of(cx, |p| if let Some(m) = p.slash.as_mut().filter(|m| m.key == key) { let n = m.items.len() as i32; m.at = ((m.at as i32 + by).rem_euclid(n.max(1))) as usize; });
    crate::factories::publish(cx);
}

/// The skill's name (and a space) in place of what was typed after the slash. No name: the one the keys are on.
pub(super) fn slash_pick(key: &str, name: Option<&str>, window: &mut Window, cx: &mut App) -> bool {
    let Some(m) = of(cx, |p| p.slash.clone()).filter(|m| m.key == key) else { return false };
    let Some(name) = name.map(String::from).or_else(|| m.items.get(m.at).map(|x| x.0.clone())) else { return false };
    let Some((e, v, caret)) = text_and_caret(key, cx) else { return false };
    let end = caret.max(m.start).min(v.len());
    let next = format!("{}{} {}", &v[..m.start.min(v.len())], name, &v[end..]);
    let at = m.start + name.len() + 1;
    of(cx, |p| { p.slash = None; if let Some(x) = p.all.get_mut(key) { x.synced = next.clone(); } });
    e.update(cx, |s, cx| { s.set_value(next.clone(), window, cx); s.set_selected_range(at..at, cx); s.focus(window, cx); });
    fire(key, next, cx);
    true
}

/// The driver: `text` in the box `key` (the caret at its end), as if typed.
pub(super) fn slash_type(key: &str, text: &str, window: &mut Window, cx: &mut App) -> bool {
    let Some((e, _, _)) = text_and_caret(key, cx) else { return false };
    let t = text.to_string();
    of(cx, |p| if let Some(x) = p.all.get_mut(key) { x.synced = t.clone(); });
    e.update(cx, |s, cx| { s.set_value(t.clone(), window, cx); let n = t.len(); s.set_selected_range(n..n, cx); });
    fire(key, t, cx);
    look_for(key, cx);
    true
}

/// The model keeps `f` of the text typed in the box `key`, not the text itself. While the box has the keys its own words
/// stand ("8" on the way to "80", a new line in a list); they become the model's when it is left.
pub(super) fn tidy(p: &mut Fields, key: &str, f: impl Fn(&str) -> String + 'static) { p.tidy.insert(key.to_string(), Rc::new(f)); }

/// The box is left: it shows what the model made of its text.
fn tidy_up(key: &str, window: &mut Window, cx: &mut App) {
    let Some((b, f)) = of(cx, |p| Some((p.all.get(key)?.b.clone(), p.tidy.get(key)?.clone()))) else { return };
    let (was, v) = { let t = b.text(cx); let v = f(&t); (t, v) };
    if was == v { return; }
    of(cx, |p| if let Some(x) = p.all.get_mut(key) { x.synced = v.clone(); });
    b.set(v, window, cx);
}

/// The model's value changed from elsewhere (a reload, undo): show it.
fn sync(p: &mut Fields, key: &str, value: &str, window: &mut Window, cx: &mut App) {
    let Some(x) = p.all.get_mut(key) else { return };
    let news = x.seen != value;
    if news { x.seen = value.to_string(); }
    if x.synced == value { return; }
    // (What the model made of these very words, which are still being typed; or it has not heard of the last of them
    // yet, and is as it was.)
    if p.tidy.get(key).is_some_and(|f| x.b.focused(window, cx) && (!news || f(&x.b.text(cx)) == value)) { return; }
    x.synced = value.to_string();
    x.b.set(value.to_string(), window, cx);
}

/// Give the box `key` the keys, from outside a render.
#[cfg_attr(not(test), allow(dead_code))]
pub(super) fn focus_key(key: &str, window: &mut Window, cx: &mut App) { if let Some(b) = of(cx, |p| p.all.get(key).map(|x| x.b.clone())) { b.focus(window, cx); } }

/// What the box `key` shows now.
#[cfg(test)]
pub(super) fn shown(key: &str, cx: &mut App) -> String { let b = of(cx, |p| p.all[key].b.clone()); b.text(cx) }


/// How the box `key` stands: a line's height, the box's own, and how many lines its words take at its width.
#[cfg(test)]
pub(super) fn lines_of(key: &str, cx: &mut App) -> (Pixels, Pixels, usize) {
    let Some((e, ..)) = text_and_caret(key, cx) else { panic!("no box {key}") };
    let st = e.read(cx);
    (st.cursor_layout().map_or(px(0.), |x| x.1), st.input_bounds().size.height, st.display_map().wrap_row_count())
}
