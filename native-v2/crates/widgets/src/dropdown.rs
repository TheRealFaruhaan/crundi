//! A dropdown (the web's <select>): DS › Select, a field showing the current
//! choice and a chevron, opening the one menu with the current one ticked;
//! a click picks one, Esc or a press outside closes it. Disabled: at 40%
//! and not clickable. (The secret-request dock's "For how long",
//! 2.12b.)

use crundi_theme::{IconName, T};
use gpui::*;
use crate::menu::{Anchor, MenuOpts, MenuRow, Placement};
use gpui::prelude::FluentBuilder as _;

pub fn dropdown(
    id: impl Into<ElementId>,
    items: &[&'static str],
    on: usize,
    disabled: bool,
    pick: impl Fn(usize, &mut Window, &mut App) + 'static,
) -> SelectField {
    dropdown_of(id, items.iter().map(|s| SharedString::from(*s)).collect(), on, disabled, false, pick)
}

/// The same dropdown over choices known only at run time (a schedule's
/// projects, a board's tasks); `full`: as wide as its parent, the label
/// left and the chevron right (a form's select). Added by Planning
/// (schedules, 4.5); `dropdown` is this with fixed items.
pub fn dropdown_of(
    id: impl Into<ElementId>,
    items: Vec<SharedString>,
    on: usize,
    disabled: bool,
    full: bool,
    pick: impl Fn(usize, &mut Window, &mut App) + 'static,
) -> SelectField {
    dropdown_off(id, items, &[], on, disabled, full, pick)
}

/// The same, with some choices shown but not pickable (`off[i]`: the web's
/// `<option disabled>`, a draft factory in the start form). Added by
/// Planning (Factories, F92).
pub fn dropdown_off(
    id: impl Into<ElementId>,
    items: Vec<SharedString>,
    off: &[bool],
    on: usize,
    disabled: bool,
    full: bool,
    pick: impl Fn(usize, &mut Window, &mut App) + 'static,
) -> SelectField {
    let label = items.get(on).cloned().unwrap_or_default();
    choices(id, label, items, off.to_vec(), Some(on), disabled, full, pick)
}

/// The one <select> every form uses (`dropdown*` and `select`): DS ›
/// Select, a field 32 high (`bg2`, a `line_2` edge, radius 8, the choice in
/// 13 `t1`, a 12 chevron in `t3`) opening the one menu (menu.rs) under it,
/// at least as wide, on its choice; `off[i]` shown but not pickable.
/// Enter, Space, ↓ or ↑ open it from the keys (its ring shows only then).
#[allow(clippy::too_many_arguments)]
pub(crate) fn choices(
    id: impl Into<ElementId>,
    label: SharedString,
    items: Vec<SharedString>,
    off: Vec<bool>,
    on: Option<usize>,
    disabled: bool,
    full: bool,
    pick: impl Fn(usize, &mut Window, &mut App) + 'static,
) -> SelectField {
    let rows = items.iter().enumerate().map(|(i, l)| MenuRow::item(i.to_string(), l.clone()).on(Some(i) == on).off(off.get(i).copied().unwrap_or(false))).collect();
    SelectField { id: id.into(), label, rows, disabled, full, invalid: false, focus: None, pick: std::rc::Rc::new(move |s: String, w: &mut Window, cx: &mut App| if let Ok(i) = s.parse() { pick(i, w, cx) }) }
}

/// A dropdown whose choices come in named groups (a <select> with
/// <optgroup>s: the Browsers tab's devices by maker). `on` and `pick` count
/// the choices in order across the groups; the field shows the choice.
pub fn dropdown_groups(
    id: impl Into<ElementId>,
    groups: Vec<(SharedString, Vec<SharedString>)>,
    on: usize,
    full: bool,
    pick: impl Fn(usize, &mut Window, &mut App) + 'static,
) -> SelectField {
    let label = groups.iter().flat_map(|g| g.1.iter()).nth(on).cloned().unwrap_or_default();
    let mut rows = vec![];
    let mut n = 0;
    for (g, items) in &groups {
        rows.push(MenuRow::group(g.clone()));
        for l in items { rows.push(MenuRow::item(n.to_string(), l.clone()).on(n == on)); n += 1; }
    }
    SelectField { id: id.into(), label, rows, disabled: false, full, invalid: false, focus: None, pick: std::rc::Rc::new(move |s: String, w: &mut Window, cx: &mut App| if let Ok(i) = s.parse() { pick(i, w, cx) }) }
}

/// The select's field (DS › Select; a stateful element: its focus and where
/// it is drawn are kept between frames, nothing redrawn for them).
/// `.invalid(on)` gives it the `bad` edge.
#[derive(IntoElement)]
pub struct SelectField {
    id: ElementId,
    label: SharedString,
    rows: Vec<MenuRow>,
    disabled: bool,
    full: bool,
    invalid: bool,
    /// The keys' handle its owner keeps (a form's field), else its own.
    focus: Option<FocusHandle>,
    pick: std::rc::Rc<dyn Fn(String, &mut Window, &mut App)>,
}

impl SelectField {
    /// Invalid (ds.css `.ds-field--select[aria-invalid]`): the `bad` edge;
    /// its message goes under it (`field_msg`).
    pub fn invalid(mut self, on: bool) -> Self { self.invalid = on; self }
    /// Its keys go by this handle (made with `tab_stop(true)`), kept by its owner.
    pub fn focus(mut self, h: FocusHandle) -> Self { self.focus = Some(h); self }
}

impl RenderOnce for SelectField {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let key: SharedString = format!("{}", self.id).into();
        let anchor = Anchor::of(ElementId::from((SharedString::from(format!("{key}:anchor")), 0usize)), window, cx);
        // Tab reaches it; Space or Enter opens it (a click by key), ↓ ↑ too.
        let focus = match self.focus.clone() { Some(h) => h, None => window.use_keyed_state(ElementId::from((SharedString::from(format!("{key}:focus")), 0usize)), cx, |_, cx| cx.focus_handle().tab_stop(true)).read(cx).clone() };
        let ring = !self.disabled && crate::looks::key_focused(&focus, window);
        let open = crate::ask::menu_opener(cx).as_ref() == Some(&key);
        let (rows, pick, off) = (std::rc::Rc::new(self.rows), self.pick, self.disabled);
        let opener = move |keyboard: bool, a: &Anchor, cx: &mut App| {
            let (pick, rows) = (pick.clone(), (*rows).clone());
            crate::ask::open_menu(cx, Placement::Below(a.bounds()), rows, MenuOpts { select: true, keyboard, opener: Some(key.clone()), closed: None, model: None }, move |id, w, cx| pick(id, w, cx));
        };
        let opener = std::rc::Rc::new(opener);
        let (a1, a2, o1, o2) = (anchor.clone(), anchor.clone(), opener.clone(), opener);
        div().id(self.id).relative().flex().flex_none().items_center().gap(T::S_2).h(T::INPUT_H).px(T::INPUT_PAD_X).rounded(T::R_CTL)
            .bg(if open { T::bg3() } else { T::bg2() }).border_1().border_color(if self.invalid { T::bad() } else { T::line_2() })
            .text_size(T::TX).text_color(T::t1())
            .when(self.full, |d| d.w_full())
            .when(off, |d| d.opacity(T::O_OFF))
            .when(!off, |d| d.cursor_pointer().track_focus(&focus)
                .on_click(move |e, _, cx| o1(e.is_keyboard(), &a1, cx))
                .on_key_down(move |e, _, cx| if matches!(e.keystroke.key.as_str(), "down" | "up") { cx.stop_propagation(); o2(true, &a2, cx); }))
            .child(div().flex_1().min_w_0().truncate().child(crate::find::mark(self.label.clone())).child(self.label))
            .child(div().flex().flex_none().text_color(T::t3()).child(crate::icon_of(IconName::ChevronDown, T::IC_CHEV)))
            .child(anchor.measure())
            // The ring after a key (ds.css: 2 accent, 2 out), not a pointer's.
            .when(ring, |d| d.child(crate::looks::ring_box(T::R_CTL)))
    }
}
