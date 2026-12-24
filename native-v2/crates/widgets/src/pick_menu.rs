//! A button opening a menu whose items are made when it opens (their labels
//! and ids known only then): the browser drawer's Network, Device, its "…"
//! menu and the chat to send marks to (.brd-pop). Items can be ticked, carry
//! an icon, or be a group heading or a note (not clickable). Added by
//! Desktop (AREAS.md, "A new control").

use crate::icon_button;
use crate::menu::{Anchor, MenuOpts, MenuRow, Placement};
use crundi_theme::{IconName, T};
use gpui::*;
use std::rc::Rc;

/// One row of a pick menu.
#[derive(Clone, Default, Debug)]
pub struct PickItem {
    pub id: String,
    pub label: SharedString,
    /// "item" (clickable), "group" (a heading), "note" (a line of text).
    pub kind: &'static str,
    pub on: bool,
    pub icon: Option<IconName>,
}

/// An icon button with a menu of `items()` (called each time it opens), its
/// `title` on top when not empty; `pick(id)` on a click.
pub fn pick_menu(
    id: impl Into<ElementId>,
    icon: IconName,
    tip: impl Into<SharedString>,
    title: impl Into<SharedString>,
    items: impl Fn() -> Vec<PickItem> + 'static,
    pick: impl Fn(&str, &mut Window, &mut App) + 'static,
) -> impl IntoElement {
    pick_menu_open(id, icon, tip, title, items, pick, |_, _, _| {})
}

/// `pick_menu`, told when its menu opens and closes (`open(true)` as it
/// shows): the drawer keeps which popover is open for its driver state.
pub fn pick_menu_open(
    id: impl Into<ElementId>,
    icon: IconName,
    tip: impl Into<SharedString>,
    title: impl Into<SharedString>,
    items: impl Fn() -> Vec<PickItem> + 'static,
    pick: impl Fn(&str, &mut Window, &mut App) + 'static,
    open: impl Fn(bool, &mut Window, &mut App) + 'static,
) -> impl IntoElement {
    pick_menu_toned(id, icon, tip, title, None, false, items, pick, open)
}

/// `pick_menu_open` whose button can be in a tone (`.brd-netbtn.server`,
/// `.hp`, `.bad`, `.brd-devbtn.on`: the icon and an edge in that colour, the
/// icon itself unchanged) and off (no tab: `nb.disabled = db.disabled = !t`).
/// The menu is the one menu (menu.rs), under the button; the button draws
/// itself open (`bg3`, `t1`) while its menu shows.
#[allow(clippy::too_many_arguments)]
pub fn pick_menu_toned(
    id: impl Into<ElementId>,
    icon: IconName,
    tip: impl Into<SharedString>,
    title: impl Into<SharedString>,
    tone: Option<Hsla>,
    off: bool,
    items: impl Fn() -> Vec<PickItem> + 'static,
    pick: impl Fn(&str, &mut Window, &mut App) + 'static,
    open: impl Fn(bool, &mut Window, &mut App) + 'static,
) -> impl IntoElement {
    let title: SharedString = title.into();
    PickMenu { id: id.into(), icon, tip: tip.into(), tone, off, rows: Rc::new(move || pick_rows(&title, items())), pick: Rc::new(pick), open: Rc::new(open), end: false }
}

/// The rows of a pick menu, in the one menu's terms.
pub fn pick_rows(title: &SharedString, items: Vec<PickItem>) -> Vec<MenuRow> {
    let mut rows = vec![];
    if !title.is_empty() { rows.push(MenuRow::title(title.clone())); }
    let mut sep = false;
    for it in items {
        match it.kind {
            "group" if it.label.is_empty() => sep = true,
            "group" => { rows.push(MenuRow::group(it.label.clone())); sep = false; }
            "note" => { rows.push(MenuRow::note(it.label.clone())); sep = false; }
            _ => {
                let mut r = MenuRow::item(it.id.clone(), it.label.clone()).on(it.on);
                r.icon = it.icon; r.sep = std::mem::take(&mut sep);
                rows.push(r);
            }
        }
    }
    rows
}

/// An icon button opening the one menu of `rows()` (made each time it
/// opens) under itself: `pick_menu*` and `more_menu`.
#[derive(IntoElement)]
pub(crate) struct PickMenu {
    pub(crate) id: ElementId,
    pub(crate) icon: IconName,
    pub(crate) tip: SharedString,
    pub(crate) tone: Option<Hsla>,
    pub(crate) off: bool,
    pub(crate) rows: Rc<dyn Fn() -> Vec<MenuRow>>,
    pub(crate) pick: Rc<dyn Fn(&str, &mut Window, &mut App)>,
    pub(crate) open: Rc<dyn Fn(bool, &mut Window, &mut App)>,
    /// Its menu's right edge on the button's (a "…": the web's `align: 'end'`).
    pub(crate) end: bool,
}

impl RenderOnce for PickMenu {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        use gpui_component::Disableable as _;
        let key: SharedString = format!("{}", self.id).into();
        let anchor = Anchor::of(ElementId::from((SharedString::from(format!("{key}:anchor")), 0usize)), window, cx);
        let is_open = crate::ask::menu_opener(cx).as_ref() == Some(&key);
        let mut b = icon_button(self.id, self.icon, self.tip).disabled(self.off);
        if is_open { b = crate::look(b, crate::Kind::Open); }
        if let Some(c) = self.tone { b = b.text_color(c).border_color(c); }
        if self.off { b = b.opacity(T::O_OFF); }
        let (rows, pick, open, a, end) = (self.rows, self.pick, self.open, anchor.clone(), self.end);
        let b = b.on_click(move |e, window, cx| {
            let rows = rows();
            let (pick, shut) = (pick.clone(), open.clone());
            open(true, window, cx);
            crate::ask::open_menu(cx, if end { Placement::BelowEnd(a.bounds()) } else { Placement::Below(a.bounds()) }, rows,
                MenuOpts { select: false, keyboard: e.is_keyboard(), opener: Some(key.clone()), closed: Some(Rc::new(move |w, cx| shut(false, w, cx))), model: None },
                move |id, w, cx| pick(&id, w, cx));
        });
        div().relative().flex_none().child(b).child(anchor.measure())
    }
}
